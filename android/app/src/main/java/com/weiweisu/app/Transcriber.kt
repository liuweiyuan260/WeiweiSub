package com.weiweisu.app

import android.app.Application
import android.util.Log
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineParaformerModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineSenseVoiceModelConfig
import com.k2fsa.sherpa.onnx.OfflineWhisperModelConfig
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import kotlin.math.min

/**
 * Offline ASR pipeline: FFmpeg extract (16 kHz mono f32) -> Silero VAD -> per-segment
 * sherpa-onnx offline recognition (SenseVoice / Paraformer / Whisper) -> cue builder.
 * Ported from the validated `weiweiSub/tests/asr_pipeline_ref.py`.
 */
class Transcriber(
    private val app: Application,
    private val models: ModelManager,
    private val vadFile: File,
    private val workDir: File,
) {
    private val tag = "WeiweiSub/ASR"

    private class VadSeg(val startSamples: Long, val samples: FloatArray)

    @Throws(IOException::class)
    fun transcribe(job: Job, mediaPath: String, modelId: String, language: String, maxChars: Int): JSONObject {
        val tAll = System.currentTimeMillis()
        val src = File(mediaPath)
        if (!src.isFile) throw IOException("媒体文件不存在：$mediaPath")
        val spec = models.spec(modelId) ?: throw IOException("未知模型：$modelId")
        if (!models.isReady(modelId)) throw IOException("模型 ${spec.name} 尚未下载，请先在模型中心下载")
        if (!vadFile.isFile) throw IOException("VAD 模型缺失（assets/models/silero_vad.onnx）")

        val work = File(workDir, "tr_" + job.id)
        work.mkdirs()
        val f32 = File(work, "audio16k.f32")
        var recognizer: OfflineRecognizer? = null
        var extractMs = 0L
        var vadMs = 0L
        var asrMs = 0L
        try {
            // 1. extract 16 kHz mono float PCM
            job.update("extract", 0.02, "正在提取音频…")
            val tExtract = System.currentTimeMillis()
            val er = Ffmpeg.decodeToF32(src.absolutePath, f32, job)
            extractMs = System.currentTimeMillis() - tExtract
            if (job.cancelled) throw CancelledException()
            if (!er.success || !f32.isFile) {
                throw IOException("音频提取失败：${er.output.takeLast(300).trim().ifBlank { "ffmpeg 执行失败" }}")
            }
            val samples = Ffmpeg.readF32(f32)
            try {
                f32.delete()
            } catch (_: Exception) {
            }
            if (samples.isEmpty()) throw IOException("音频为空或无法解码")
            val durationSec = samples.size / 16000f
            val durationMs = Math.round(durationSec * 1000.0)

            // 2. Silero VAD
            job.update("vad", 0.08, "正在检测语音活动…")
            val tVad = System.currentTimeMillis()
            val segs = runVad(job, samples)
            vadMs = System.currentTimeMillis() - tVad
            job.checkCancelled()
            val speechSamples = segs.sumOf { it.samples.size.toLong() }
            val speechMs = Math.round(speechSamples * 1000.0 / 16000.0)
            Log.i(tag, "VAD: ${segs.size} segments, speech=${speechMs}ms, audio=${durationMs}ms")

            if (segs.isEmpty()) {
                val res = JSONObject()
                    .put("cues", JSONArray())
                    .put("language", if (language.isBlank()) "auto" else language)
                    .put("modelId", modelId)
                    .put("durationMs", durationMs)
                    .put(
                        "stats",
                        JSONObject()
                            .put("speechMs", 0)
                            .put("segments", 0)
                            .put("elapsedMs", System.currentTimeMillis() - tAll)
                            .put("extractMs", extractMs)
                            .put("vadMs", vadMs)
                            .put("asrMs", 0),
                    )
                job.update("done", 1.0, "未检测到语音")
                return res
            }

            // 3. offline recognizer
            job.update("asr", 0.15, "正在加载识别模型（${spec.name}）…")
            val tAsr = System.currentTimeMillis()
            val (rec, modelHasTs) = createRecognizer(modelId, models.dirFor(modelId), language)
            recognizer = rec
            job.checkCancelled()

            val results = ArrayList<AsrSegmentResult>()
            var detectedLang = ""
            for ((k, seg) in segs.withIndex()) {
                job.checkCancelled()
                val segStart = seg.startSamples / 16000f
                val segEnd = (seg.startSamples + seg.samples.size) / 16000f
                val t0 = System.currentTimeMillis()
                val stream = rec.createStream()
                var text = ""
                var tokens: List<String> = emptyList()
                var timestamps: List<Float> = emptyList()
                var lang = ""
                try {
                    stream.acceptWaveform(seg.samples, 16000)
                    rec.decode(stream)
                    val r = rec.getResult(stream)
                    text = r.text ?: ""
                    tokens = r.tokens?.toList() ?: emptyList()
                    timestamps = r.timestamps?.toList() ?: emptyList()
                    lang = (r.lang ?: "").trim('<', '>', '|').trim()
                } finally {
                    try {
                        stream.release()
                    } catch (_: Throwable) {
                    }
                }
                val segMs = System.currentTimeMillis() - t0
                asrMs += segMs
                if (detectedLang.isBlank() && lang.isNotBlank() && lang != "auto") detectedLang = lang
                results.add(AsrSegmentResult(text, tokens, timestamps, segStart, segEnd, lang))
                Log.i(
                    tag,
                    "seg ${k + 1}/${segs.size} [${"%.2f".format(segStart)}s-${"%.2f".format(segEnd)}s] " +
                        "lang=$lang tokens=${tokens.size} ts=${timestamps.size} asr=${segMs}ms text=${text.take(80)}",
                )
                val p = 0.15 + 0.75 * (k + 1) / segs.size
                job.update("asr", p, "正在识别 ${k + 1}/${segs.size} 段")
            }
            rec.release()
            recognizer = null

            // 4. cue split / align / merge
            job.update("merge", 0.92, "正在切分并合并字幕…")
            job.checkCancelled()
            val opts = CueOptions(maxChars = maxChars.coerceIn(8, 40))
            val finalCues = CueBuilder.build(results, opts, durationSec, modelHasTs)
            val cuesJson = Cues.toJson(finalCues)
            val resultLang = when {
                language.isNotBlank() && language != "auto" -> language
                detectedLang.isNotBlank() -> detectedLang
                else -> "auto"
            }
            val elapsed = System.currentTimeMillis() - tAll
            val res = JSONObject()
                .put("cues", cuesJson)
                .put("language", resultLang)
                .put("modelId", modelId)
                .put("durationMs", durationMs)
                .put(
                    "stats",
                    JSONObject()
                        .put("speechMs", speechMs)
                        .put("segments", segs.size)
                        .put("elapsedMs", elapsed)
                        .put("extractMs", extractMs)
                        .put("vadMs", vadMs)
                        .put("asrMs", asrMs),
                )
                .put(
                    "config",
                    JSONObject()
                        .put("maxChars", opts.maxChars)
                        .put("language", language)
                        .put("align", if (modelHasTs) "token timestamps" else "proportional")
                        .put("vad", JSONObject().put("threshold", 0.5).put("minSilence", 0.3).put("minSpeech", 0.25).put("maxSpeech", 14.0)),
                )
            Log.i(tag, "done: ${finalCues.size} cues, ${segs.size} segments, ${elapsed}ms (extract=${extractMs} vad=${vadMs} asr=${asrMs})")
            job.update("done", 1.0, "识别完成：${finalCues.size} 条字幕")
            return res
        } finally {
            try {
                recognizer?.release()
            } catch (_: Throwable) {
            }
            try {
                work.deleteRecursively()
            } catch (_: Throwable) {
            }
        }
    }

    private fun runVad(job: Job, samples: FloatArray): List<VadSeg> {
        val cfg = VadModelConfig(
            sileroVadModelConfig = SileroVadModelConfig(
                model = vadFile.absolutePath,
                threshold = 0.5f,
                minSilenceDuration = 0.3f,
                minSpeechDuration = 0.25f,
                windowSize = 512,
                maxSpeechDuration = 14f,
            ),
            sampleRate = 16000,
            numThreads = 1,
            provider = "cpu",
            debug = false,
        )
        // Models live in filesDir (downloaded at runtime), not in assets. Passing a
        // non-null AssetManager makes sherpa-onnx validate the absolute model path
        // through the asset manager and fail with "does not exist"; null selects
        // the file-based native constructor.
        val vad = Vad(null, cfg)
        val out = ArrayList<VadSeg>()
        val window = 512
        try {
            fun drain() {
                while (!vad.empty()) {
                    val seg = vad.front()
                    val data = seg.samples ?: FloatArray(0)
                    val start = seg.start
                    out.add(VadSeg(start, data.copyOf()))
                    vad.pop()
                }
            }
            var i = 0
            val n = samples.size
            var lastCheck = 0
            while (i < n) {
                val len = min(window, n - i)
                val chunk = if (len == window) samples.copyOfRange(i, i + window) else {
                    val c = FloatArray(window)
                    System.arraycopy(samples, i, c, 0, len)
                    c
                }
                vad.acceptWaveform(chunk)
                drain()
                i += window
                if (++lastCheck % 200 == 0) job.checkCancelled()
            }
            vad.flush()
            drain()
        } finally {
            try {
                vad.release()
            } catch (_: Throwable) {
            }
        }
        out.sortBy { it.startSamples }
        return out
    }

    private fun createRecognizer(modelId: String, dir: File, language: String): Pair<OfflineRecognizer, Boolean> {
        val threads = Runtime.getRuntime().availableProcessors().coerceIn(1, 4)
        val lang = language.ifBlank { "auto" }
        val feat = FeatureConfig(sampleRate = 16000, featureDim = 80)
        // See runVad(): models are files in filesDir, so pass null AssetManager to
        // use the file-based native constructors (passing app.assets makes
        // sherpa-onnx 2.0.4 look for these absolute paths inside the APK assets).
        return when (modelId) {
            "sensevoice" -> {
                val model = File(dir, "model.int8.onnx")
                val tokens = File(dir, "tokens.txt")
                val svLang = when (lang) {
                    "auto", "zh", "en", "ja", "ko", "yue" -> lang
                    else -> "auto"
                }
                val cfg = OfflineRecognizerConfig(
                    featConfig = feat,
                    modelConfig = OfflineModelConfig(
                        senseVoice = OfflineSenseVoiceModelConfig(
                            model = model.absolutePath,
                            language = svLang,
                            useInverseTextNormalization = true,
                        ),
                        tokens = tokens.absolutePath,
                        numThreads = threads,
                        provider = "cpu",
                        debug = false,
                        modelType = "sensevoice",
                    ),
                    decodingMethod = "greedy_search",
                )
                Log.i(tag, "creating SenseVoice recognizer: lang=$svLang threads=$threads")
                OfflineRecognizer(null, cfg) to true
            }
            "paraformer" -> {
                val cfg = OfflineRecognizerConfig(
                    featConfig = feat,
                    modelConfig = OfflineModelConfig(
                        paraformer = OfflineParaformerModelConfig(model = File(dir, "model.int8.onnx").absolutePath),
                        tokens = File(dir, "tokens.txt").absolutePath,
                        numThreads = threads,
                        provider = "cpu",
                        debug = false,
                        modelType = "paraformer",
                    ),
                    decodingMethod = "greedy_search",
                )
                Log.i(tag, "creating Paraformer recognizer: threads=$threads")
                // Paraformer does not expose token timestamps in sherpa-onnx 2.0.4 -> proportional alignment.
                OfflineRecognizer(null, cfg) to false
            }
            "whisper-base" -> {
                val wlang = when (lang) {
                    "auto", "" -> ""
                    "yue" -> "zh"
                    else -> lang
                }
                val cfg = OfflineRecognizerConfig(
                    featConfig = feat,
                    modelConfig = OfflineModelConfig(
                        whisper = OfflineWhisperModelConfig(
                            encoder = File(dir, "base-encoder.int8.onnx").absolutePath,
                            decoder = File(dir, "base-decoder.int8.onnx").absolutePath,
                            language = wlang,
                            task = "transcribe",
                            tailPaddings = -1,
                            enableTokenTimestamps = true,
                            enableSegmentTimestamps = false,
                        ),
                        tokens = File(dir, "base-tokens.txt").absolutePath,
                        numThreads = threads,
                        provider = "cpu",
                        debug = false,
                        modelType = "whisper",
                    ),
                    decodingMethod = "greedy_search",
                )
                Log.i(tag, "creating Whisper recognizer: lang=${wlang.ifBlank { "auto" }} threads=$threads")
                OfflineRecognizer(null, cfg) to false
            }
            else -> throw IOException("不支持的模型：$modelId")
        }
    }
}
