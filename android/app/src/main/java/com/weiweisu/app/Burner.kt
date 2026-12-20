package com.weiweisu.app

import android.app.Application
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * Burns ASS subtitles into a video with FFmpegKit (H.264 + libass + fontconfig),
 * reporting progress from FFmpeg statistics and saving the result to Movies/WeiweiSub
 * via MediaStore.
 *
 * Speed strategy (important for 10-bit 1080p originals such as DJI Pocket 4P):
 *  1. MediaCodec hardware H.264 encoder (`h264_mediacodec`) when the one-time
 *     capability probe passed — decoding stays in FFmpeg's optimised software HEVC
 *     decoder (FFmpegKit's MediaCodec decoder cannot create a surface on its own).
 *  2. libopenh264 with 8 encoder threads and stream-copied AAC audio. OpenH264 was
 *     single-threaded by default; 8 threads gave a ~1.6x speed-up in emulator tests.
 *  3. mpeg4 as a last-resort fallback.
 * Each attempt is time-boxed and falls through to the next one, so a broken OEM
 * MediaCodec encoder can never leave the burn hanging forever.
 */
class Burner(
    private val app: Application,
    private val outputs: Outputs,
    private val workDir: File,
) {
    private val tag = "WeiweiSub/Burn"

    private data class Attempt(
        val label: String,
        val encoder: String,
        val vArgs: String,
        val timeoutMs: Long,
        val hardware: Boolean,
    )

    @Throws(IOException::class)
    fun burn(job: Job, mediaPath: String, cues: List<Cue>, style: StyleSpec, crfIn: Int, presetIn: String, outputName: String): JSONObject {
        val startedAt = System.currentTimeMillis()
        val src = File(mediaPath)
        if (!src.isFile) throw IOException("媒体文件不存在：$mediaPath")
        val info = Ffmpeg.probe(mediaPath)
        if (!info.hasVideo) throw IOException("仅支持含视频轨的文件")
        if (cues.isEmpty()) throw IOException("没有可烧录的字幕")
        val crf = crfIn.coerceIn(16, 28)
        val preset = when (presetIn.lowercase()) {
            "ultrafast", "fast", "medium", "slow" -> presetIn.lowercase()
            else -> "medium"
        }
        Ffmpeg.initFonts(app)
        val work = File(workDir, "burn_" + job.id)
        work.mkdirs()
        val assFile = File(work, "sub.ass")
        val outFile = File(work, "out.mp4")
        try {
            val ass = Ass.build(cues, style, "", if (info.width > 0) info.width else 1920, if (info.height > 0) info.height else 1080)
            assFile.writeText(ass, Charsets.UTF_8)
            Log.i(tag, "ASS written: ${assFile.absolutePath} (${ass.length} chars, ${cues.size} cues, ${info.width}x${info.height}); " +
                "style fontSize=${style.fontSize} outline=${style.outlineWidth} bg=${style.bgEnabled}/${style.bgColor}@${style.bgOpacity} " +
                "textOpacity=${style.textOpacity} shadow=${style.shadow}")

            val durMs = info.durationMs.coerceAtLeast(1)
            val durSec = durMs / 1000.0
            val vf = "format=yuv420p,ass=${assFile.absolutePath}:fontsdir=/system/fonts"
            // AAC can be stream-copied into MP4 (DJI originals, most cameras); saves an
            // audio encode and keeps the original audio bit-for-bit. Other codecs are
            // re-encoded to AAC.
            val audioArgs = when {
                !info.hasAudio -> "-an"
                info.audioCodec == "aac" -> "-c:a copy"
                else -> "-c:a aac -b:a 192k"
            }
            val mapArgs = if (info.hasAudio) "-map 0:v:0 -map 0:a:0" else "-map 0:v:0 -an"
            val inputArgs = "-y -hide_banner -loglevel warning -i \"${Ffmpeg.escape(src.absolutePath)}\" " +
                "-map_metadata -1 -sn -dn $mapArgs -vf \"$vf\" "
            val tailArgs = " $audioArgs -movflags +faststart \"${Ffmpeg.escape(outFile.absolutePath)}\""
            val w = if (info.width > 0) info.width else 1920
            val h = if (info.height > 0) info.height else 1080
            val kbps = burnBitrateKbps(w, h, crf, preset)
            // OpenH264 defaults to single-threaded encoding; 8 threads was clearly
            // faster even on the 4-core emulator, and phones have 8 cores.
            val threads = 8
            val hw = Ffmpeg.hwH264EncoderAvailable()
            val attempts = ArrayList<Attempt>()
            if (hw) {
                attempts += Attempt(
                    label = "硬件编码（MediaCodec）",
                    encoder = "h264_mediacodec",
                    vArgs = "-c:v h264_mediacodec -b:v ${kbps}k -pix_fmt yuv420p -g 60",
                    timeoutMs = maxOf(20_000L, minOf(90_000L, (durSec * 1500).toLong())),
                    hardware = true,
                )
            }
            // OpenH264 multi-threading: default was effectively single-threaded; 8 threads
            // cut a 5 s 1080p burn from 23.4 s to 14.6 s on the 4-core emulator.
            attempts += Attempt(
                label = "软件编码（OpenH264 ${threads} 线程）",
                encoder = "libopenh264",
                vArgs = "-c:v libopenh264 -b:v ${kbps}k -pix_fmt yuv420p -g 60 -threads $threads",
                timeoutMs = maxOf(120_000L, durMs * 4L),
                hardware = false,
            )
            attempts += Attempt(
                label = "备用编码（mpeg4）",
                encoder = "mpeg4",
                vArgs = "-c:v mpeg4 -q:v 3 -pix_fmt yuv420p -g 60 -threads $threads",
                timeoutMs = maxOf(120_000L, durMs * 4L),
                hardware = false,
            )
            job.update("burn", 0.03, "正在准备烧录…")
            var lastPct = -1
            var res: Ffmpeg.ExecResult? = null
            var usedEncoder = ""
            var usedLabel = ""
            var usedHardware = false
            var firstError = ""
            var attemptIdx = 0
            for (a in attempts) {
                if (job.cancelled) throw CancelledException()
                attemptIdx++
                if (attemptIdx > 1) {
                    lastPct = -1
                    job.update("burn", 0.05, "正在用${a.label}重新烧录…")
                    try {
                        outFile.delete()
                    } catch (_: Throwable) {
                    }
                }
                val args = inputArgs + a.vArgs + tailArgs
                Log.i(tag, "burn attempt $attemptIdx: encoder=${a.encoder} bitrate=${kbps}k crf=$crf preset=$preset timeout=${a.timeoutMs}ms")
                val r = Ffmpeg.run(args, job, { time, _ ->
                    val tSec = if (time > durSec * 2.5 + 5.0) time / 1000.0 else time
                    val frac = (tSec / durSec).coerceIn(0.0, 1.0)
                    val p = 0.03 + 0.90 * frac
                    val pct = (frac * 100).toInt()
                    if (pct != lastPct) {
                        lastPct = pct
                        val mode = if (a.hardware) "硬件编码" else "烧录"
                        job.update("burn", p, "正在烧录字幕（$mode）… $pct%")
                    }
                }, timeoutMs = a.timeoutMs)
                res = r
                usedEncoder = a.encoder
                usedLabel = a.label
                usedHardware = a.hardware
                if (r.success) break
                val detail = when {
                    r.timedOut -> "尝试超时（${a.timeoutMs / 1000}s），已回退"
                    else -> (r.failStack ?: "").ifBlank { r.output.takeLast(800) }.trim()
                }
                if (firstError.isEmpty()) firstError = detail.ifBlank { "ffmpeg 执行失败" }
                Log.w(tag, "burn attempt $attemptIdx (${a.encoder}) failed: ${detail.take(500)}")
                // A failed hardware attempt is not fatal; the next attempt is software.
                try {
                    outFile.delete()
                } catch (_: Throwable) {
                }
            }
            if (job.cancelled) {
                throw CancelledException()
            }
            if (res == null || !res.success) {
                throw IOException("烧录失败：${firstError.ifBlank { "ffmpeg 执行失败" }}")
            }
            val elapsedMs = System.currentTimeMillis() - startedAt
            Log.i(tag, "burn succeeded with encoder=$usedEncoder in ${elapsedMs}ms (${"%.2f".format(durSec / (elapsedMs / 1000.0))}x realtime)")
            if (!outFile.isFile || outFile.length() <= 0) throw IOException("烧录失败：未生成输出文件")
            job.checkCancelled()
            job.update("burn", 0.96, "正在保存到视频目录…")
            val name = outputName.ifBlank { outputs.stripKnownExt(info.name) + "_字幕版" }
            val saved = outputs.saveVideo(outFile, name)
            val result = outputs.describeSaved(saved)
            try {
                val outInfo = Ffmpeg.probe(saved.publicPath)
                result.put("durationMs", outInfo.durationMs).put("width", outInfo.width).put("height", outInfo.height)
            } catch (e: Throwable) {
                result.put("durationMs", info.durationMs)
            }
            result.put("burnMs", elapsedMs)
            result.put("encoder", usedEncoder)
            result.put("encoderLabel", usedLabel)
            result.put("hardwareEncode", usedHardware)
            result.put("decode", "software")
            result.put("threads", threads)
            result.put("speedX", if (elapsedMs > 0) Math.round(durMs * 100.0 / elapsedMs) / 100.0 else 0.0)
            Log.i(tag, "burn done: ${saved.publicPath} (${saved.sizeBytes} bytes, encoder=$usedEncoder, ${elapsedMs}ms)")
            return result
        } finally {
            try {
                assFile.delete()
            } catch (_: Throwable) {
            }
            try {
                outFile.delete()
            } catch (_: Throwable) {
            }
            try {
                work.deleteRecursively()
            } catch (_: Throwable) {
            }
        }
    }
}

/**
 * Converts the UI's CRF/preset choice into a bitrate for libopenh264 (which has
 * no CRF mode). Targets roughly the same visual quality as x264 CRF at 30 fps;
 * clamped to 0.9–12 Mbps.
 */
internal fun burnBitrateKbps(width: Int, height: Int, crf: Int, preset: String): Int {
    val bpp = when (crf.coerceIn(16, 28)) {
        16 -> 0.140; 17 -> 0.125; 18 -> 0.110; 19 -> 0.098; 20 -> 0.088
        21 -> 0.078; 22 -> 0.068; 23 -> 0.060; 24 -> 0.052; 25 -> 0.045
        26 -> 0.039; 27 -> 0.034; else -> 0.030
    }
    val presetFactor = when (preset.lowercase()) {
        "ultrafast" -> 1.25
        "fast" -> 1.12
        "slow" -> 0.88
        else -> 1.0
    }
    val pixels = width.toDouble().coerceAtLeast(320.0) * height.toDouble().coerceAtLeast(240.0)
    val kbps = pixels * 30.0 * bpp * presetFactor / 1000.0
    return kbps.coerceIn(900.0, 12000.0).toInt()
}
