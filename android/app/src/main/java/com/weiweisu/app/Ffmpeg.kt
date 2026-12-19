package com.weiweisu.app

import android.app.Application
import android.util.Log
import com.arthenica.ffmpegkit.FFmpegKit
import com.arthenica.ffmpegkit.FFmpegKitConfig
import com.arthenica.ffmpegkit.FFmpegSessionCompleteCallback
import com.arthenica.ffmpegkit.FFprobeKit
import com.arthenica.ffmpegkit.LogCallback
import com.arthenica.ffmpegkit.ReturnCode
import com.arthenica.ffmpegkit.StatisticsCallback
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

data class MediaInfo(
    val path: String,
    val name: String,
    val kind: String,
    val sizeBytes: Long,
    val durationMs: Long,
    val width: Int,
    val height: Int,
    val hasVideo: Boolean,
    val hasAudio: Boolean,
    val ext: String,
    val videoCodec: String = "",
    val audioCodec: String = "",
) {
    fun toJson(): JSONObject = JSONObject()
        .put("path", path)
        .put("name", name)
        .put("kind", kind)
        .put("sizeBytes", sizeBytes)
        .put("durationMs", durationMs)
        .put("width", width)
        .put("height", height)
        .put("hasVideo", hasVideo)
        .put("hasAudio", hasAudio)
        .put("ext", ext)
        .put("videoCodec", videoCodec)
        .put("audioCodec", audioCodec)
}

/** Thin synchronous helpers over FFmpegKit (FFmpeg 6.0 / libass / fontconfig). */
object Ffmpeg {
    private const val tag = "WeiweiSub/FFmpeg"
    private val COVER_ART_CODECS = setOf("mjpeg", "png", "bmp", "gif", "webp", "tiff")
    @Volatile private var fontsInit = false
    @Volatile private var versionCache: String? = null
    @Volatile private var initErrorCache: String? = null

    data class ExecResult(val success: Boolean, val cancelled: Boolean, val output: String, val failStack: String?)

    fun version(): String {
        versionCache?.let { return it }
        val v = try {
            FFmpegKitConfig.getFFmpegVersion() ?: "unknown"
        } catch (e: Throwable) {
            initErrorCache = describeFailure(e)
            Log.e(tag, "FFmpegKit initialisation failed: ${describeFailure(e)}", e)
            "unknown"
        }
        versionCache = v
        return v
    }

    fun available(): Boolean = version() != "unknown"

    /** Root cause of a failed FFmpegKit initialisation (null when healthy). */
    fun initError(): String? {
        version()
        return initErrorCache
    }

    private fun describeFailure(e: Throwable): String {
        var t: Throwable = e
        var guard = 0
        while (t.cause != null && t.cause !== t && guard++ < 8) t = t.cause!!
        val msg = t.message?.trim().orEmpty()
        return if (msg.isEmpty()) t.javaClass.name else "${t.javaClass.name}: $msg"
    }

    /** Registers /system/fonts with ffmpeg-kit's fontconfig so libass can find CJK fonts. */
    fun initFonts(app: Application) {
        if (fontsInit) return
        synchronized(this) {
            if (fontsInit) return
            try {
                FFmpegKitConfig.setFontDirectory(app, "/system/fonts", emptyMap())
                Log.i(tag, "fontconfig font directory registered: /system/fonts")
            } catch (e: Throwable) {
                Log.w(tag, "setFontDirectory failed: ${JsonUtil.errorMessage(e)}")
            }
            fontsInit = true
        }
    }

    /**
     * Runs ffmpeg asynchronously and blocks the calling worker until completion.
     * [onStatistics] receives raw FFmpegKit statistics time (seconds or ms; caller
     * should auto-detect against media duration).
     */
    fun run(args: String, job: Job? = null, onStatistics: ((Double, Long) -> Unit)? = null): ExecResult {
        val latch = CountDownLatch(1)
        val resultRef = AtomicReference<ExecResult?>(null)
        val complete = FFmpegSessionCompleteCallback { session ->
            try {
                val rc = session.returnCode
                val success = ReturnCode.isSuccess(rc)
                val cancelled = ReturnCode.isCancel(rc)
                val out = try {
                    session.output ?: ""
                } catch (e: Throwable) {
                    ""
                }
                val fail = try {
                    session.failStackTrace
                } catch (e: Throwable) {
                    null
                }
                resultRef.set(ExecResult(success, cancelled, out, fail))
            } catch (e: Throwable) {
                resultRef.set(ExecResult(false, false, "session callback error: ${JsonUtil.errorMessage(e)}", null))
            } finally {
                latch.countDown()
            }
        }
        val logCb = LogCallback { _ -> }
        val statCb = StatisticsCallback { stats ->
            try {
                onStatistics?.invoke(stats.time, stats.size)
            } catch (_: Throwable) {
            }
        }
        val session = FFmpegKit.executeAsync(args, complete, logCb, statCb)
        job?.cancelHook = {
            try {
                FFmpegKit.cancel(session.sessionId)
            } catch (_: Throwable) {
            }
        }
        try {
            // Generous cap; ffmpeg burn on a phone can take several minutes for long videos.
            latch.await(2, TimeUnit.HOURS)
        } catch (e: InterruptedException) {
            try {
                FFmpegKit.cancel(session.sessionId)
            } catch (_: Throwable) {
            }
            Thread.currentThread().interrupt()
        } finally {
            job?.cancelHook = null
        }
        val r = resultRef.get() ?: ExecResult(false, false, "ffmpeg session produced no result", null)
        if (job?.cancelled == true && !r.success) return ExecResult(false, true, r.output, r.failStack)
        return r
    }

    /** Probes a media file via FFprobeKit's MediaInformation (duration, streams). */
    @Throws(IOException::class)
    fun probe(path: String): MediaInfo {
        val file = File(path)
        if (!file.isFile) throw IOException("文件不存在：$path")
        val session = FFprobeKit.getMediaInformation(path)
        val info = session.mediaInformation
        if (info == null) {
            val detail = (session.failStackTrace ?: session.output ?: "").take(400)
            throw IOException("无法解析媒体信息${if (detail.isNotBlank()) "：$detail" else ""}")
        }
        val durationSec = info.duration?.toDoubleOrNull() ?: 0.0
        var hasVideo = false
        var hasAudio = false
        var width = 0
        var height = 0
        var vcodec = ""
        var acodec = ""
        val streams = info.streams ?: emptyList()
        for (s in streams) {
            when (s.type) {
                "video" -> {
                    val codec = (s.codec ?: "").lowercase()
                    val w = s.width?.toInt() ?: 0
                    val h = s.height?.toInt() ?: 0
                    // Embedded cover art (e.g. mp3 album art) is reported as a video stream.
                    if (codec in COVER_ART_CODECS && w <= 1600 && h <= 1600 && streams.any { it.type == "audio" }) {
                        continue
                    }
                    hasVideo = true
                    width = maxOf(width, w)
                    height = maxOf(height, h)
                    if (vcodec.isBlank()) vcodec = codec
                }
                "audio" -> {
                    hasAudio = true
                    if (acodec.isBlank()) acodec = (s.codec ?: "").lowercase()
                }
            }
        }
        val size = info.size?.toLongOrNull() ?: file.length()
        val ext = file.extension.lowercase()
        val kind = if (hasVideo) "video" else "audio"
        return MediaInfo(
            path = file.absolutePath,
            name = file.name,
            kind = kind,
            sizeBytes = size,
            durationMs = Math.round(durationSec * 1000.0),
            width = width,
            height = height,
            hasVideo = hasVideo,
            hasAudio = hasAudio,
            ext = ext,
            videoCodec = vcodec,
            audioCodec = acodec,
        )
    }

    /** Reads a raw little-endian float32 PCM file into a FloatArray. */
    fun readF32(file: File): FloatArray {
        val bytes = file.readBytes()
        val n = bytes.size / 4
        val out = FloatArray(n)
        val bb = java.nio.ByteBuffer.wrap(bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        val fb = bb.asFloatBuffer()
        fb.get(out, 0, n)
        return out
    }

    /** Decodes any media file to mono 16 kHz float32 PCM in [out]. */
    fun decodeToF32(input: String, out: File, job: Job? = null): ExecResult {
        if (out.exists()) out.delete()
        val args = "-y -hide_banner -loglevel error -i \"${escape(input)}\" -vn -ac 1 -ar 16000 -f f32le \"${escape(out.absolutePath)}\""
        return run(args, job)
    }

    fun escape(path: String): String = path.replace("\\", "\\\\").replace("\"", "\\\"").replace(":", "\\:")
}
