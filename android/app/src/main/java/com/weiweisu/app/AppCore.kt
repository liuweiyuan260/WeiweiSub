package com.weiweisu.app

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Implemented by MainActivity; lets worker threads drive UI-thread things (SAF picker, permissions, intents). */
interface ActivityBridge {
    /** Opens the system document picker and blocks until the user picks a file or cancels. */
    fun pickMediaUri(kind: String, timeoutMs: Long): Uri?

    /** Ensures RECORD_AUDIO is granted (shows the system dialog when needed). */
    fun ensureRecordPermission(timeoutMs: Long): Boolean

    /** Ensures WRITE_EXTERNAL_STORAGE for API < 29. Returns true on API 29+. */
    fun ensureStoragePermission(timeoutMs: Long): Boolean

    /** Starts an activity intent on the UI thread; false when nothing can handle it. */
    fun launchIntent(intent: Intent): Boolean
}

/** Application-wide state: directories, managers and the loopback server. */
class AppCore(val app: Application) {
    private val tag = "WeiweiSub/Core"
    val filesDir: File = app.filesDir
    val mediaDir: File = File(filesDir, "media").apply { mkdirs() }
    val modelsDir: File = File(filesDir, "models").apply { mkdirs() }
    val exportsDir: File = File(filesDir, "exports").apply { mkdirs() }
    val workDir: File = File(filesDir, "work").apply { mkdirs() }
    val qwenDir: File = File(filesDir, "qwen")
    val vadFile: File = File(modelsDir, "silero_vad.onnx")

    val jobs = JobManager()
    val models = ModelManager(app, jobs, modelsDir)
    val outputs = Outputs(app, exportsDir)
    val recorder = Recorder(mediaDir)
    val qwen = QwenEngine(app, qwenDir)
    val transcriber = Transcriber(app, models, vadFile, workDir)
    val burner = Burner(app, outputs, workDir)
    val previewer = Previewer(app, mediaDir, workDir)

    @Volatile var bridge: ActivityBridge? = null
    @Volatile var port: Int = 0
        private set
    private var started = false
    private val lock = Any()
    private val router = AppRouter(this)
    private val server = HttpServer { req -> router.handle(req) }

    init {
        ensureVad()
        try {
            // Touch the model catalogue so the registry is parsed and logged at startup.
            Log.i(tag, "models: " + models.models.joinToString { "${it.id}(${it.sizeBytes})" })
        } catch (e: Throwable) {
            Log.w(tag, "model catalogue init failed: ${JsonUtil.errorMessage(e)}")
        }
    }

    /** Copies the bundled Silero VAD model out of assets to filesDir/models. */
    private fun ensureVad() {
        try {
            if (vadFile.isFile && vadFile.length() == 2243022L) return
            vadFile.parentFile?.mkdirs()
            app.assets.open("models/silero_vad.onnx").use { ins ->
                val tmp = File(vadFile.parentFile, "silero_vad.onnx.tmp")
                tmp.outputStream().use { os -> ins.copyTo(os, 128 * 1024) }
                if (tmp.length() != 2243022L) {
                    Log.w(tag, "bundled silero_vad.onnx has unexpected size ${tmp.length()}")
                }
                if (vadFile.exists()) vadFile.delete()
                if (!tmp.renameTo(vadFile)) {
                    tmp.copyTo(vadFile, overwrite = true)
                    tmp.delete()
                }
            }
            Log.i(tag, "VAD model ready: ${vadFile.absolutePath} (${vadFile.length()} bytes)")
        } catch (e: Throwable) {
            Log.e(tag, "failed to extract bundled VAD model", e)
        }
    }

    /** Starts the loopback HTTP server (idempotent). Returns the bound port. */
    fun start(preferredPort: Int = 0): Int {
        synchronized(lock) {
            if (started) return port
            ensureVad()
            port = server.start(preferredPort)
            started = true
            // Warm up the bundled model extraction and fontconfig in the background.
            qwen.prefetchAsync()
            Thread({
                try {
                    Ffmpeg.initFonts(app)
                } catch (_: Throwable) {
                }
            }, "weiwei-ffmpeg-init").apply { isDaemon = true }.start()
            Log.i(tag, "server started on 127.0.0.1:$port")
            return port
        }
    }

    fun shutdown() {
        synchronized(lock) {
            if (!started) return
            started = false
            try {
                server.stop()
            } catch (_: Throwable) {
            }
            try {
                jobs.shutdown()
            } catch (_: Throwable) {
            }
            try {
                recorder.cancel()
            } catch (_: Throwable) {
            }
            try {
                qwen.release()
            } catch (_: Throwable) {
            }
        }
    }

    // ------------------------------------------------------------- media import
    /** Copies a picked content URI into filesDir/media and probes it. */
    @Throws(IOException::class)
    fun importFromUri(uri: Uri, kind: String = "media"): JSONObject {
        var displayName: String? = null
        try {
            app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) displayName = c.getString(idx)
                }
            }
        } catch (e: Throwable) {
            Log.w(tag, "display name query failed: ${JsonUtil.errorMessage(e)}")
        }
        val mime = try {
            app.contentResolver.getType(uri)
        } catch (_: Throwable) {
            null
        }
        val nameExt = displayName?.substringAfterLast('.', "")?.lowercase()?.takeIf { it.length in 1..8 }
        val ext = nameExt ?: mimeToExt(mime) ?: "bin"
        val local = File(mediaDir, "media_" + JobManager.randomId(12) + "." + ext)
        try {
            app.contentResolver.openInputStream(uri)?.use { ins ->
                local.outputStream().use { os -> ins.copyTo(os, 1024 * 1024) }
            } ?: throw IOException("无法读取所选文件")
            if (!local.isFile || local.length() == 0L) throw IOException("所选文件为空或无法读取")
            val info = Ffmpeg.probe(local.absolutePath)
            val media = info.toJson()
            val shownName = displayName?.takeIf { it.isNotBlank() } ?: local.name
            media.put("name", shownName)
            media.put("ext", ext)
            media.put("sourceName", shownName)
            media.put("path", local.absolutePath)
            media.put("kind", if (info.hasVideo) "video" else "audio")
            Log.i(tag, "imported media: $shownName -> ${local.absolutePath} (${local.length()} bytes, ${info.durationMs} ms, ${info.width}x${info.height})")
            return media
        } catch (e: Throwable) {
            try {
                local.delete()
            } catch (_: Throwable) {
            }
            if (e is IOException) throw e
            throw IOException("导入媒体失败：${JsonUtil.errorMessage(e)}")
        }
    }

    private fun mimeToExt(mime: String?): String? = when (mime?.lowercase()) {
        "video/mp4" -> "mp4"
        "video/quicktime" -> "mov"
        "video/webm" -> "webm"
        "video/x-matroska" -> "mkv"
        "video/3gpp" -> "3gp"
        "video/x-msvideo" -> "avi"
        "audio/mpeg" -> "mp3"
        "audio/mp4", "audio/x-m4a" -> "m4a"
        "audio/wav", "audio/x-wav" -> "wav"
        "audio/flac" -> "flac"
        "audio/ogg" -> "ogg"
        "audio/aac" -> "aac"
        "audio/amr" -> "amr"
        else -> null
    }

    /** Paths the WebView / API may read via /media. */
    fun isAllowedMediaPath(path: String): Boolean {
        val f = File(path)
        if (!f.isFile) return false
        val canonical = try {
            f.canonicalPath
        } catch (e: Exception) {
            return false
        }
        val roots = mutableListOf(
            filesDir.canonicalPath,
            app.cacheDir.canonicalPath,
        )
        (app.getExternalFilesDirs(null) ?: emptyArray()).filterNotNull().forEach { roots.add(it.canonicalPath) }
        roots.add(outputs.publicMoviesPath())
        roots.add(outputs.publicDownloadsPath())
        return roots.any { canonical == it || canonical.startsWith(it + File.separator) }
    }

    /** Reads an export through the output registry (used by /api/file). */
    fun readExport(path: String): String = outputs.readExportText(path)

    // ------------------------------------------------------------ project state
    private val projectPrefs = app.getSharedPreferences("weiweisu_project", android.content.Context.MODE_PRIVATE)

    fun getProject(): JSONObject? {
        val raw = projectPrefs.getString("project", null) ?: return null
        return JsonUtil.parseObject(raw)
    }

    fun setProject(obj: JSONObject) {
        projectPrefs.edit().putString("project", obj.toString()).apply()
    }

    /** Convenience used by MainActivity for "open with" / share intents. */
    fun importIncomingIntent(intent: Intent?): JSONObject? {
        if (intent == null) return null
        val uri: Uri = when (intent.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND -> {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
            }
            else -> null
        } ?: return null
        return try {
            importFromUri(uri, "media")
        } catch (e: Throwable) {
            Log.w(tag, "incoming intent import failed: ${JsonUtil.errorMessage(e)}")
            null
        }
    }
}
