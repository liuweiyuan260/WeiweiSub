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
 * LGPL FFmpegKit builds do not ship libx264; use libopenh264 (software H.264) and
 * fall back to the built-in mpeg4 encoder if OpenH264 cannot be initialized.
 */
class Burner(
    private val app: Application,
    private val outputs: Outputs,
    private val workDir: File,
) {
    private val tag = "WeiweiSub/Burn"

    @Throws(IOException::class)
    fun burn(job: Job, mediaPath: String, cues: List<Cue>, style: StyleSpec, crfIn: Int, presetIn: String, outputName: String): JSONObject {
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
            Log.i(tag, "ASS written: ${assFile.absolutePath} (${ass.length} chars, ${cues.size} cues, ${info.width}x${info.height})")

            val durMs = info.durationMs.coerceAtLeast(1)
            val durSec = durMs / 1000.0
            val vf = "ass=${assFile.absolutePath}:fontsdir=/system/fonts"
            val audioArgs = if (info.hasAudio) "-c:a aac -b:a 192k" else "-an"
            val inputArgs = "-y -hide_banner -loglevel warning -i \"${Ffmpeg.escape(src.absolutePath)}\" " +
                "-vf \"$vf\" "
            val tailArgs = " $audioArgs -movflags +faststart \"${Ffmpeg.escape(outFile.absolutePath)}\""
            val w = if (info.width > 0) info.width else 1920
            val h = if (info.height > 0) info.height else 1080
            val kbps = burnBitrateKbps(w, h, crf, preset)
            // libopenh264 (software H.264 bundled with maintained FFmpegKit) is primary;
            // mpeg4 is a widely available built-in fallback if OpenH264 fails to init.
            val attempts = listOf(
                "libopenh264" to ("-c:v libopenh264 -b:v ${kbps}k -pix_fmt yuv420p -g 60"),
                "mpeg4" to ("-c:v mpeg4 -q:v 3 -pix_fmt yuv420p -g 60"),
            )
            job.update("burn", 0.03, "正在烧录字幕…")
            var lastPct = -1
            var res: Ffmpeg.ExecResult? = null
            var usedEncoder = ""
            var firstError = ""
            var attemptIdx = 0
            for ((enc, vArgs) in attempts) {
                if (job.cancelled) throw CancelledException()
                attemptIdx++
                if (attemptIdx > 1) {
                    lastPct = -1
                    job.update("burn", 0.05, "正在用备用编码器重新烧录（$enc）…")
                    try {
                        outFile.delete()
                    } catch (_: Throwable) {
                    }
                }
                val args = inputArgs + vArgs + tailArgs
                Log.i(tag, "burn attempt $attemptIdx: encoder=$enc bitrate=${kbps}k crf=$crf preset=$preset")
                val r = Ffmpeg.run(args, job) { time, _ ->
                    // FFmpegKit reports statistics time in milliseconds on some builds and
                    // seconds on others; detect using the media duration.
                    val tSec = if (time > durSec * 2.5 + 5.0) time / 1000.0 else time
                    val frac = (tSec / durSec).coerceIn(0.0, 1.0)
                    val p = 0.03 + 0.90 * frac
                    val pct = (frac * 100).toInt()
                    if (pct != lastPct) {
                        lastPct = pct
                        job.update("burn", p, "正在烧录字幕… $pct%")
                    }
                }
                res = r
                usedEncoder = enc
                if (r.success) break
                val detail = (r.failStack ?: "").ifBlank { r.output.takeLast(800) }.trim()
                if (firstError.isEmpty()) firstError = detail.ifBlank { "ffmpeg 执行失败" }
                Log.w(tag, "burn attempt $attemptIdx ($enc) failed: ${detail.take(500)}")
            }
            if (job.cancelled) {
                throw CancelledException()
            }
            if (res == null || !res.success) {
                throw IOException("烧录失败：${firstError.ifBlank { "ffmpeg 执行失败" }}")
            }
            Log.i(tag, "burn succeeded with encoder=$usedEncoder")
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
            result.put("burnMs", 0L)
            Log.i(tag, "burn done: ${saved.publicPath} (${saved.sizeBytes} bytes)")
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
