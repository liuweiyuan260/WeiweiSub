package com.weiweisu.app

import android.app.Application
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * Builds a small, WebView-friendly H.264 8-bit preview proxy for sources that the
 * Android WebView cannot render directly (10-bit / HDR / HEVC / 4:2:2, e.g. DJI
 * Pocket 4P 10-bit originals). On some phones WebView reports duration/readyState=4
 * but videoWidth=0 and shows a black frame; the original is never modified and is
 * still used for ASR, waveform and burn-in.
 *
 * The proxy keeps the source aspect ratio, caps the long edge at 1280 px, copies
 * AAC audio when possible and caches next to the imported media. Hardware H.264
 * encoding is used when the device passed the capability probe; otherwise
 * libopenh264 runs with 8 threads.
 */
class Previewer(
    private val app: Application,
    private val mediaDir: File,
    private val workDir: File,
) {
    private val tag = "WeiweiSub/Preview"
    private val running = HashMap<String, Job>()

    fun needsProxy(info: MediaInfo): Boolean = info.needsPreviewProxy

    /** Cached proxy next to the source, or null when absent/stale. */
    fun cachedProxy(srcPath: String): File? {
        val src = File(srcPath)
        if (!src.isFile) return null
        val out = proxyFile(src)
        if (!out.isFile || out.length() <= 0) return null
        if (out.lastModified() < src.lastModified()) return null
        return out
    }

    private fun proxyFile(src: File): File {
        val base = src.nameWithoutExtension.ifBlank { "media" }
        return File(mediaDir, base + ".preview.mp4")
    }

    fun runningJob(srcPath: String): Job? = synchronized(running) {
        val j = running[srcPath]
        if (j != null && j.state == "running") j else {
            if (j != null) running.remove(srcPath)
            null
        }
    }

    /**
     * Generates (or returns) the preview proxy. [job] receives progress updates.
     * Throws IOException on failure.
     */
    @Throws(IOException::class)
    fun ensureProxy(srcPath: String, job: Job): JSONObject {
        val src = File(srcPath)
        if (!src.isFile) throw IOException("媒体文件不存在：$srcPath")
        val info = Ffmpeg.probe(srcPath)
        if (!info.hasVideo) {
            return JSONObject().put("previewPath", src.absolutePath).put("needed", false)
                .put("fileName", src.name).put("sizeBytes", src.length()).put("cached", false)
        }
        if (!info.needsPreviewProxy) {
            return JSONObject().put("previewPath", src.absolutePath).put("needed", false)
                .put("fileName", src.name).put("sizeBytes", src.length()).put("cached", false)
        }
        cachedProxy(srcPath)?.let { cached ->
            Log.i(tag, "preview proxy cache hit: ${cached.absolutePath}")
            return JSONObject().put("previewPath", cached.absolutePath).put("needed", true)
                .put("fileName", cached.name).put("sizeBytes", cached.length()).put("cached", true)
                .put("encoder", "cached").put("elapsedMs", 0)
        }
        synchronized(running) { running[srcPath] = job }
        try {
            return generate(src, info, job)
        } finally {
            synchronized(running) {
                if (running[srcPath] === job) running.remove(srcPath)
            }
        }
    }

    private fun generate(src: File, info: MediaInfo, job: Job): JSONObject {
        Ffmpeg.initFonts(app)
        workDir.mkdirs()
        val tmp = File(workDir, "preview_" + job.id + ".mp4")
        val out = proxyFile(src)
        val tmpOut = File(mediaDir, out.name + ".part.mp4")
        for (f in listOf(tmp, tmpOut, out)) {
            try {
                if (f.exists()) f.delete()
            } catch (_: Throwable) {
            }
        }
        val durMs = info.durationMs.coerceAtLeast(1)
        val durSec = durMs / 1000.0
        val filter = "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p"
        val audioArgs = when {
            !info.hasAudio -> "-an"
            info.audioCodec == "aac" -> "-c:a copy"
            else -> "-c:a aac -b:a 128k"
        }
        val mapArgs = if (info.hasAudio) "-map 0:v:0 -map 0:a:0" else "-map 0:v:0 -an"
        val head = "-y -hide_banner -loglevel warning -i \"${Ffmpeg.escape(src.absolutePath)}\" " +
            "-map_metadata -1 -sn -dn $mapArgs -vf \"$filter\" "
        val tail = " $audioArgs -movflags +faststart \"${Ffmpeg.escape(tmpOut.absolutePath)}\""

        var lastPct = -1
        val statCb: (Double, Long) -> Unit = { time, _ ->
            val tSec = if (time > durSec * 2.5 + 5.0) time / 1000.0 else time
            val frac = (tSec / durSec).coerceIn(0.0, 1.0)
            val pct = (frac * 100).toInt()
            if (pct != lastPct) {
                lastPct = pct
                job.update("preview", 0.04 + 0.90 * frac, "正在生成兼容预览… $pct%（原片 10-bit/HDR/HEVC，仅用于播放预览）")
            }
        }

        val hw = Ffmpeg.hwH264EncoderAvailable()
        var lastErr = ""
        var used = ""
        var encoded = false
        if (hw) {
            job.update("preview", 0.03, "正在生成兼容预览（硬件编码）…")
            val args = head + "-c:v h264_mediacodec -b:v 2500k -pix_fmt yuv420p -g 60" + tail
            Log.i(tag, "preview attempt: h264_mediacodec (${info.width}x${info.height}, ${durSec}s)")
            val timeout = maxOf(20_000L, minOf(90_000L, (durSec * 1500).toLong()))
            val r = Ffmpeg.run(args, job, statCb, timeoutMs = timeout)
            if (r.success && tmpOut.isFile && tmpOut.length() > 0) {
                used = "h264_mediacodec"
                encoded = true
            } else {
                lastErr = (r.failStack ?: "").ifBlank { r.output.takeLast(500) }.ifBlank { "hardware encode failed" }
                Log.w(tag, "preview hw encode failed: ${lastErr.take(400)}")
                try {
                    tmpOut.delete()
                } catch (_: Throwable) {
                }
            }
        }
        if (!encoded) {
            lastPct = -1
            if (hw) job.update("preview", 0.03, "硬件编码不可用，正在用软件编码生成兼容预览…")
            else job.update("preview", 0.03, "正在生成兼容预览（软件编码）…")
            val args = head + "-c:v libopenh264 -b:v 2000k -pix_fmt yuv420p -g 60 -threads 8" + tail
            Log.i(tag, "preview attempt: libopenh264 (${info.width}x${info.height}, ${durSec}s)")
            val timeout = maxOf(120_000L, durMs * 4L)
            val r = Ffmpeg.run(args, job, statCb, timeoutMs = timeout)
            if (r.success && tmpOut.isFile && tmpOut.length() > 0) {
                used = "libopenh264"
                encoded = true
            } else {
                lastErr = (r.failStack ?: "").ifBlank { r.output.takeLast(700) }.ifBlank { "software encode failed" }
            }
        }
        if (!encoded || !tmpOut.isFile || tmpOut.length() <= 0) {
            try {
                tmpOut.delete()
            } catch (_: Throwable) {
            }
            throw IOException("生成兼容预览失败：${lastErr.take(600)}")
        }
        try {
            if (out.exists()) out.delete()
            if (!tmpOut.renameTo(out)) {
                tmpOut.copyTo(out, overwrite = true)
                tmpOut.delete()
            }
            out.setLastModified(System.currentTimeMillis())
        } catch (e: Throwable) {
            try {
                tmpOut.delete()
            } catch (_: Throwable) {
            }
            if (e is IOException) throw e
            throw IOException("保存兼容预览失败：${JsonUtil.errorMessage(e)}")
        }
        Log.i(tag, "preview ready: ${out.absolutePath} (${out.length()} bytes, encoder=$used)")
        job.update("preview", 0.99, "兼容预览已生成")
        return JSONObject().put("previewPath", out.absolutePath).put("needed", true)
            .put("fileName", out.name).put("sizeBytes", out.length()).put("cached", false)
            .put("encoder", used).put("sourceDurationMs", info.durationMs)
    }
}
