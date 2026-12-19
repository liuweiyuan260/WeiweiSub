package com.weiweisu.app

import ai.onnxruntime.genai.GenAI
import ai.onnxruntime.genai.Generator
import ai.onnxruntime.genai.GeneratorParams
import ai.onnxruntime.genai.Model
import ai.onnxruntime.genai.Tokenizer
import android.app.Application
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class QwenUnavailableException(message: String) : RuntimeException(message)

/**
 * Local typo/punctuation correction with Qwen3.5-0.8B (ONNX Runtime GenAI 0.20.0).
 *
 * - The model (~755 MB, CPU GenAI format, 13 files) is bundled in assets/qwen and
 *   extracted to filesDir/qwen on first use; correction works fully offline.
 * - Uses the legacy `Generator` API: the Android AAR's `Engine` rejects the
 *   `qwen3_5` model type ("expected a decoder-only model").
 * - Prompt, output parsing, validation and the batch -> per-cue -> original
 *   fallback chain are ported from tests/qwen_proofread.py (see QwenText).
 */
class QwenEngine(
    private val app: Application,
    val qwenDir: File,
) {
    private val tag = "WeiweiSub/Qwen"

    private data class ManifestFile(val name: String, val size: Long) {
        val required: Boolean get() = !name.startsWith("vision.")
    }

    private val extractLock = Any()
    private val engineLock = Any()
    private val runLock = Any()
    @Volatile private var model: Model? = null
    @Volatile private var tokenizer: Tokenizer? = null
    @Volatile private var loadError: String? = null

    private val manifest: List<ManifestFile> by lazy { loadManifest() }
    private val manifestSize: Long by lazy { manifest.sumOf { it.size } }

    private fun loadManifest(): List<ManifestFile> {
        val out = mutableListOf<ManifestFile>()
        try {
            val root = JsonUtil.parseObject(app.assets.open("qwen/qwen_manifest.json").use { String(it.readBytes(), Charsets.UTF_8) })
            val arr = root?.optJSONArray("files")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val name = JsonUtil.optString(o, "name")
                    if (name.isNotBlank()) out.add(ManifestFile(name, JsonUtil.optLong(o, "sizeBytes", 0L)))
                }
            }
        } catch (e: Exception) {
            Log.i(tag, "no bundled qwen manifest: ${e.message}")
        }
        return out
    }

    /** True when Qwen assets are present in the APK (i.e. bundled). */
    fun bundledAvailable(): Boolean = manifest.isNotEmpty()

    /** Size of the bundled model files (from the manifest), in bytes. */
    fun bundledSizeBytes(): Long = manifestSize

    /** True once the model has been extracted to filesDir and passes the manifest check. */
    fun isExtracted(): Boolean {
        if (manifest.isEmpty()) return false
        if (!File(qwenDir, ".ready").isFile) return false
        for (f in manifest) {
            if (!f.required) continue
            val file = File(qwenDir, f.name)
            if (!file.isFile) return false
            if (f.size > 0 && file.length() != f.size) return false
        }
        return true
    }

    fun isReady(): Boolean = isExtracted() || bundledAvailable()

    /** "bundled" in the API means the model ships with the app installation. */
    fun isBundled(): Boolean = bundledAvailable() || isExtracted()

    fun extractedSizeBytes(): Long = if (!qwenDir.isDirectory) 0L else qwenDir.walkTopDown().filter { it.isFile }.sumOf { it.length() }

    /** Extracts assets/qwen -> filesDir/qwen. Safe to call concurrently; proceeds only once. */
    fun ensureExtracted(onProgress: ((Double, String) -> Unit)? = null) {
        if (isExtracted()) return
        if (manifest.isEmpty()) throw QwenUnavailableException("Qwen 纠错模型未随包提供")
        synchronized(extractLock) {
            if (isExtracted()) return
            qwenDir.mkdirs()
            File(qwenDir, ".ready").delete()
            val total = manifest.sumOf { it.size }.coerceAtLeast(1L)
            var done = 0L
            for (f in manifest) {
                val dest = File(qwenDir, f.name)
                val srcSize = f.size
                if (dest.isFile && (srcSize <= 0 || dest.length() == srcSize) && dest.length() > 0) {
                    done += dest.length()
                    onProgress?.invoke(done.toDouble() / total, "正在校验本地模型…")
                    continue
                }
                val tmp = File(qwenDir, f.name + ".tmp")
                tmp.delete()
                try {
                    app.assets.open("qwen/${f.name}").use { ins ->
                        FileOutputStream(tmp).use { fos ->
                            val buf = ByteArray(1024 * 1024)
                            var copied = 0L
                            while (true) {
                                val n = ins.read(buf)
                                if (n < 0) break
                                fos.write(buf, 0, n)
                                copied += n
                                done += n
                                if (onProgress != null && copied % (8 * 1024 * 1024) < buf.size) {
                                    onProgress(done.toDouble() / total, "正在解压本地模型…")
                                }
                            }
                            fos.flush()
                        }
                    }
                    if (srcSize > 0 && tmp.length() != srcSize) {
                        throw IllegalStateException("模型文件解压不完整：${f.name}（${tmp.length()}/$srcSize）")
                    }
                    if (dest.exists()) dest.delete()
                    if (!tmp.renameTo(dest)) {
                        tmp.copyTo(dest, overwrite = true)
                        tmp.delete()
                    }
                } catch (e: Throwable) {
                    tmp.delete()
                    throw e
                }
                onProgress?.invoke(done.toDouble() / total, "正在解压本地模型…")
            }
            for (f in manifest) {
                if (!f.required) continue
                val file = File(qwenDir, f.name)
                if (!file.isFile || (f.size > 0 && file.length() != f.size)) {
                    throw IllegalStateException("本地模型文件不完整：${f.name}")
                }
            }
            File(qwenDir, ".ready").writeText("ok ${System.currentTimeMillis()}\n")
            Log.i(tag, "Qwen model extracted to ${qwenDir.absolutePath} (${manifest.size} files)")
        }
    }

    /** Extracts in the background at startup so the first correction is fast. */
    fun prefetchAsync() {
        if (manifest.isEmpty() || isExtracted()) return
        Thread({
            try {
                ensureExtracted()
                Log.i(tag, "prefetch complete")
            } catch (e: Throwable) {
                Log.w(tag, "prefetch failed: ${JsonUtil.errorMessage(e)}")
            }
        }, "weiwei-qwen-prefetch").apply { isDaemon = true }.start()
    }

    private fun ensureLoaded(): Pair<Model, Tokenizer> {
        synchronized(engineLock) {
            model?.let { m -> tokenizer?.let { t -> return m to t } }
            loadError?.let { throw QwenUnavailableException("Qwen 模型加载失败：$it") }
            try {
                val t0 = System.currentTimeMillis()
                try {
                    GenAI.setTelemetry(false)
                } catch (_: Throwable) {
                }
                val m = Model(qwenDir.absolutePath)
                val t = Tokenizer(m)
                model = m
                tokenizer = t
                Log.i(tag, "Qwen model loaded in ${System.currentTimeMillis() - t0} ms")
                return m to t
            } catch (e: Throwable) {
                val msg = JsonUtil.errorMessage(e)
                loadError = msg
                Log.e(tag, "Qwen model load failed", e)
                throw QwenUnavailableException("Qwen 模型加载失败：$msg")
            }
        }
    }

    /**
     * Builds the ChatML prompt directly. We deliberately do NOT call the native
     * Tokenizer.applyChatTemplate(): the Qwen3.5 tokenizer has no usable template
     * and the x86_64/arm64 GenAI 0.20 JNI aborts with SIGABRT inside
     * tokenizerApplyChatTemplate. Windows uses the same hand-built ChatML
     * (including the empty <think> prefill required by Qwen3.5).
     */
    private fun manualChatMl(messagesJson: String): String {
        val sb = StringBuilder()
        try {
            val arr = JSONArray(messagesJson)
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val role = JsonUtil.optString(o, "role", "user")
                val content = JsonUtil.optString(o, "content")
                sb.append("<|im_start|>").append(role).append('\n').append(content).append("<|im_end|>\n")
            }
        } catch (_: Throwable) {
        }
        sb.append("<|im_start|>assistant\n<think>\n\n</think>\n\n")
        return sb.toString()
    }

    /**
     * Runs one generation. [messagesJson] is the JSON array of chat messages;
     * [stopOnNewline] is used by the one-cue fallback (answer is a single line).
     */
    private fun generate(messagesJson: String, maxNewTokens: Int, job: Job, stopOnNewline: Boolean = false): String {
        val (m, t) = ensureLoaded()
        // Never call native applyChatTemplate here (see manualChatMl): it crashes
        // the process on the GenAI 0.20 Android AAR. Hand-built ChatML matches the
        // Windows implementation and Qwen3.5's expected prompt format.
        val prompt: String = manualChatMl(messagesJson)
        val seqs = t.encode(prompt)
        val promptTokens: IntArray = try {
            seqs.getSequence(0)
        } finally {
            try {
                seqs.close()
            } catch (_: Exception) {
            }
        }
        val params = GeneratorParams(m)
        var gen: Generator? = null
        var stream: ai.onnxruntime.genai.TokenizerStream? = null
        try {
            params.setSearchOption("max_length", (promptTokens.size + maxNewTokens).toDouble())
            params.setSearchOption("do_sample", false)
            try {
                params.setSearchOption("temperature", 0.0)
            } catch (_: Throwable) {
            }
            try {
                params.setSearchOption("repetition_penalty", 1.05)
            } catch (_: Throwable) {
            }
            gen = Generator(m, params)
            gen.appendTokens(promptTokens)
            val outIds = ArrayList<Int>(maxNewTokens)
            val streamed = StringBuilder()
            if (stopOnNewline) stream = t.createStream()
            var steps = 0
            while (!gen.isDone() && outIds.size < maxNewTokens) {
                job.checkCancelled()
                gen.generateNextToken()
                val tok = gen.getLastTokenInSequence(0)
                outIds.add(tok)
                if (stream != null) {
                    try {
                        streamed.append(stream.decode(tok))
                    } catch (_: Throwable) {
                    }
                    if (streamed.contains('\n') && outIds.size > 2) break
                }
                steps++
                if (steps % 8 == 0) job.checkCancelled()
            }
            if (outIds.isEmpty()) return ""
            return if (stopOnNewline && streamed.isNotEmpty()) streamed.toString() else t.decode(outIds.toIntArray())
        } finally {
            try {
                stream?.close()
            } catch (_: Exception) {
            }
            try {
                gen?.close()
            } catch (_: Exception) {
            }
            try {
                params.close()
            } catch (_: Exception) {
            }
        }
    }

    /** One-cue fallback: few-shot single-line answer, validated; null when unusable. */
    private fun lineFallback(cue: CueText, job: Job, onAttempt: (String) -> Unit): String? {
        onAttempt("正在逐条校对「${cue.text.take(12)}…」")
        return try {
            val raw = generate(QwenText.buildLineMessages(cue.text), 64, job, stopOnNewline = true)
            QwenText.parseLine(raw, cue.text)
        } catch (e: CancelledException) {
            throw e
        } catch (e: QwenUnavailableException) {
            throw e
        } catch (e: Throwable) {
            Log.w(tag, "line fallback failed: ${JsonUtil.errorMessage(e)}")
            null
        }
    }

    private data class CueText(val id: String, val text: String)

    /**
     * Runs correction for [cues] (array of objects with id/text). Only text changes;
     * timing is untouched; output preserves cue order and ids.
     */
    fun correct(cues: JSONArray, level: String, job: Job): JSONObject {
        if (!isReady()) throw QwenUnavailableException("Qwen 纠错模型不可用")
        // Serialise correction jobs: one model instance, bounded memory on phones.
        return synchronized(runLock) { correctLocked(cues, level, job) }
    }

    private fun correctLocked(cues: JSONArray, level: String, job: Job): JSONObject {
        job.update("prepare", 0.02, "正在准备本地纠错模型…")
        ensureExtracted { p, msg -> job.update("prepare", 0.02 + p * 0.10, msg) }
        job.checkCancelled()
        job.update("prepare", 0.12, "正在加载本地纠错模型…")
        ensureLoaded()
        job.checkCancelled()

        val items = mutableListOf<CueText>()
        for (i in 0 until cues.length()) {
            val c = cues.optJSONObject(i) ?: continue
            val id = JsonUtil.optString(c, "id").ifBlank { "c${i + 1}" }
            val text = JsonUtil.optString(c, "text")
            items.add(CueText(id, text))
        }
        val total = items.size
        if (total == 0) {
            return JSONObject().put("corrections", JSONArray()).put("changedCount", 0)
        }
        // 8 cues per batch: validated optimum for the 0.8B model (docs/MODELS.md §5.2).
        val batchSize = 8
        val batches = items.chunked(batchSize)
        val corrected = LinkedHashMap<String, String>()
        val before = LinkedHashMap<String, String>()
        items.forEach { before[it.id] = it.text }
        val t0 = System.currentTimeMillis()
        var batchFailures = 0
        var lineFallbacks = 0
        for ((bi, batch) in batches.withIndex()) {
            job.checkCancelled()
            val base = 0.14 + 0.84 * (bi.toDouble() / batches.size)
            job.update("correct", base, "正在校对 ${minOf((bi + 1) * batchSize, total)}/$total 条字幕（第 ${bi + 1}/${batches.size} 批）…")
            if (batch.all { it.text.isBlank() }) {
                batch.forEach { corrected[it.id] = it.text }
                continue
            }
            // Renumber the batch c1..cN (matches the few-shot ids); map results back by position.
            val tmp = batch.mapIndexed { i, c -> "c${i + 1}" to c.text }
            var parsed: List<QwenText.Item>? = null
            var raw: String? = null
            try {
                raw = generate(QwenText.buildBatchMessages(tmp, level), 320, job)
                parsed = QwenText.parseCorrections(raw, tmp)
                if (parsed == null) Log.w(tag, "batch ${bi + 1} parse failed; raw=${raw.take(300)}")
            } catch (e: CancelledException) {
                throw e
            } catch (e: QwenUnavailableException) {
                throw e
            } catch (e: Throwable) {
                Log.w(tag, "batch ${bi + 1} generation failed: ${JsonUtil.errorMessage(e)}")
            }
            if (parsed != null) {
                for ((idx, cue) in batch.withIndex()) {
                    job.checkCancelled()
                    if (cue.text.isBlank()) {
                        corrected[cue.id] = cue.text
                        continue
                    }
                    val candidate = parsed[idx].text
                    val (ok, why) = QwenText.validateItem(cue.text, candidate)
                    if (ok) {
                        corrected[cue.id] = candidate
                    } else {
                        Log.i(tag, "batch ${bi + 1} cue ${cue.id} rejected ($why); line fallback")
                        val fb = lineFallback(cue, job) { msg -> job.update("correct", minOf(base + 0.005, 0.97), msg) }
                        if (fb != null) {
                            corrected[cue.id] = fb
                            lineFallbacks++
                        } else {
                            corrected[cue.id] = cue.text
                        }
                    }
                }
            } else {
                batchFailures++
                for (cue in batch) {
                    job.checkCancelled()
                    if (cue.text.isBlank()) {
                        corrected[cue.id] = cue.text
                        continue
                    }
                    val fb = lineFallback(cue, job) { msg -> job.update("correct", minOf(base + 0.005, 0.97), msg) }
                    if (fb != null) {
                        corrected[cue.id] = fb
                        lineFallbacks++
                    } else {
                        corrected[cue.id] = cue.text
                    }
                }
            }
        }
        job.checkCancelled()
        job.update("correct", 0.98, "正在整理校对结果…")
        val corrections = JSONArray()
        var changedCount = 0
        for (item in items) {
            val b = before[item.id] ?: item.text
            val a = corrected[item.id] ?: item.text
            val changed = a != b
            if (changed) changedCount++
            corrections.put(
                JSONObject()
                    .put("id", item.id)
                    .put("before", b)
                    .put("after", a)
                    .put("changed", changed)
            )
        }
        val result = JSONObject()
            .put("corrections", corrections)
            .put("changedCount", changedCount)
            .put("level", level)
            .put("elapsedMs", System.currentTimeMillis() - t0)
            .put("batchFailures", batchFailures)
            .put("lineFallbacks", lineFallbacks)
        job.update("done", 1.0, "校对完成")
        return result
    }

    fun release() {
        synchronized(engineLock) {
            try {
                tokenizer?.close()
            } catch (_: Exception) {
            }
            try {
                model?.close()
            } catch (_: Exception) {
            }
            tokenizer = null
            model = null
        }
    }
}
