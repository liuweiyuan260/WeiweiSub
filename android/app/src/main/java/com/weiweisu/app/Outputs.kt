package com.weiweisu.app

import android.app.Application
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException

/**
 * Output storage + system integration.
 *
 * - Exports go to public `Download/WeiweiSub` through MediaStore (API 29+) or the
 *   public Downloads directory (API < 29); a private copy is kept in filesDir/exports
 *   so `/api/file` can always preview the text.
 * - Burn results go to public `Movies/WeiweiSub` (MediaStore).
 * - A path -> content-URI registry (SharedPreferences) lets `/api/system/open`,
 *   `/api/system/share` and `/api/file` work with the public path returned by the API.
 */
class Outputs(private val app: Application, val exportsDir: File) {
    private val tag = "WeiweiSub/Outputs"
    private val prefs = app.getSharedPreferences("weiweisu_outputs", Context.MODE_PRIVATE)

    data class Saved(val publicPath: String, val uri: String?, val sizeBytes: Long, val fileName: String, val localPath: String?)

    val publicDownloadsDir: File
        get() = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "WeiweiSub")
    val publicMoviesDir: File
        get() = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "WeiweiSub")

    fun publicDownloadsPath(): String = publicDownloadsDir.absolutePath
    fun publicMoviesPath(): String = publicMoviesDir.absolutePath

    private fun register(path: String, uri: String?, isExport: Boolean = false) {
        val e = prefs.edit()
        if (uri != null) e.putString("uri:$path", uri) else e.remove("uri:$path")
        if (isExport) e.putBoolean("export:$path", true)
        e.apply()
    }

    fun uriFor(path: String): String? = prefs.getString("uri:$path", null)

    private fun isRegisteredExport(path: String): Boolean = prefs.getBoolean("export:$path", false)

    // ------------------------------------------------------------------ naming
    fun sanitizeBase(name: String, fallback: String = "字幕"): String {
        var s = name.trim()
        // Strip any directory components and characters invalid on common filesystems.
        s = s.substringAfterLast('/').substringAfterLast('\\')
        s = s.replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1F]"), "_").trim().trim('.')
        s = s.replace(Regex("\\s+"), " ")
        if (s.length > 80) s = s.substring(0, 80).trim()
        return s.ifBlank { fallback }
    }

    fun stripKnownExt(name: String): String {
        val known = listOf(".mp4", ".mkv", ".mov", ".webm", ".avi", ".m4v", ".srt", ".vtt", ".ass", ".txt", ".lrc")
        val lower = name.lowercase()
        for (k in known) {
            if (lower.endsWith(k)) return name.substring(0, name.length - k.length).trim().trimEnd('.')
        }
        return name
    }

    private fun mediaStoreExists(collection: Uri, relativePath: String, displayName: String): Boolean {
        if (Build.VERSION.SDK_INT < 29) return false
        return try {
            app.contentResolver.query(
                collection,
                arrayOf(MediaStore.MediaColumns._ID),
                "${MediaStore.MediaColumns.RELATIVE_PATH}=? AND ${MediaStore.MediaColumns.DISPLAY_NAME}=?",
                arrayOf(relativePath, displayName),
                null,
            )?.use { c -> c.moveToFirst() } ?: false
        } catch (e: Throwable) {
            false
        }
    }

    /**
     * Reads the DISPLAY_NAME MediaStore actually stored. Android's
     * FileUtils.splitFileName() may rewrite the extension to match the MIME
     * type (e.g. text/plain turns "foo.srt" into "foo.srt.txt"); callers must
     * use the stored name instead of assuming the requested one.
     */
    private fun mediaStoreDisplayName(uri: Uri): String? = try {
        app.contentResolver.query(
            uri,
            arrayOf(MediaStore.MediaColumns.DISPLAY_NAME),
            null,
            null,
            null,
        )?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
    } catch (e: Throwable) {
        Log.w(tag, "query stored display name failed: ${JsonUtil.errorMessage(e)}")
        null
    }

    private fun uniqueTextName(base: String, ext: String): String {
        val rel = Environment.DIRECTORY_DOWNLOADS + "/WeiweiSub/"
        var n = 1
        while (n < 1000) {
            val candidate = if (n == 1) "$base.$ext" else "$base ($n).$ext"
            val publicExists = if (Build.VERSION.SDK_INT >= 29) {
                mediaStoreExists(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), rel, candidate)
            } else {
                File(publicDownloadsDir, candidate).exists()
            }
            val localExists = File(exportsDir, candidate).exists()
            if (!publicExists && !localExists) return candidate
            n++
        }
        return "$base-${System.currentTimeMillis()}.$ext"
    }

    private fun uniqueVideoName(base: String): String {
        val rel = Environment.DIRECTORY_MOVIES + "/WeiweiSub/"
        var n = 1
        while (n < 1000) {
            val candidate = if (n == 1) "$base.mp4" else "$base ($n).mp4"
            val publicExists = if (Build.VERSION.SDK_INT >= 29) {
                mediaStoreExists(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), rel, candidate)
            } else {
                File(publicMoviesDir, candidate).exists()
            }
            if (!publicExists) return candidate
            n++
        }
        return "$base-${System.currentTimeMillis()}.mp4"
    }

    // --------------------------------------------------------------- exports
    @Throws(IOException::class)
    fun saveExport(format: String, outputName: String, content: String): Saved {
        val ext = Exporter.extension(format)
        val base = sanitizeBase(stripKnownExt(sanitizeBase(outputName, "WeiweiSub")), "WeiweiSub")
        val unique = uniqueTextName(base, ext)
        val bytes = content.toByteArray(Charsets.UTF_8)
        exportsDir.mkdirs()
        val local = File(exportsDir, unique)
        local.writeBytes(bytes)
        val publicPath: String
        val uri: String?
        var storedName = unique
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                val rel = Environment.DIRECTORY_DOWNLOADS + "/WeiweiSub/"
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, unique)
                    put(MediaStore.MediaColumns.MIME_TYPE, Exporter.mime(format))
                    put(MediaStore.MediaColumns.RELATIVE_PATH, rel)
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                // VOLUME_EXTERNAL_PRIMARY: on Android 11+ the legacy "external"
                // volume rejects Download/ inserts ("allowed directories are
                // [Music, Movies]"), which broke exports on API 30.
                val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                val inserted = app.contentResolver.insert(collection, values)
                    ?: throw IOException("无法在下载目录创建文件（MediaStore insert 失败）")
                try {
                    app.contentResolver.openOutputStream(inserted, "w")?.use { it.write(bytes) }
                        ?: throw IOException("无法写入下载目录")
                    val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
                    app.contentResolver.update(inserted, done, null, null)
                } catch (e: Throwable) {
                    try {
                        app.contentResolver.delete(inserted, null, null)
                    } catch (_: Throwable) {
                    }
                    throw e
                }
                val actual = mediaStoreDisplayName(inserted)
                if (!actual.isNullOrBlank() && actual != unique) {
                    Log.w(tag, "MediaStore renamed export: requested=$unique actual=$actual")
                    storedName = actual
                }
                publicPath = File(publicDownloadsDir, storedName).absolutePath
                uri = inserted.toString()
                register(publicPath, uri, isExport = true)
                register(local.absolutePath, uri, isExport = true)
            } else {
                val dir = publicDownloadsDir
                if (!dir.isDirectory && !dir.mkdirs()) throw IOException("无法创建下载目录：${dir.absolutePath}")
                val out = File(dir, unique)
                out.writeBytes(bytes)
                publicPath = out.absolutePath
                uri = fileProviderUri(out)?.toString()
                register(publicPath, uri, isExport = true)
                register(local.absolutePath, uri, isExport = true)
                try {
                    android.media.MediaScannerConnection.scanFile(app, arrayOf(publicPath), null, null)
                } catch (_: Throwable) {
                }
            }
        } catch (e: Throwable) {
            Log.w(tag, "export to public dir failed: ${JsonUtil.errorMessage(e)}")
            // Keep the private copy usable: report it so the UI can still preview/share via FileProvider.
            val u = fileProviderUri(local)?.toString()
            register(local.absolutePath, u, isExport = true)
            if (e is IOException) throw e
            throw IOException("导出到下载目录失败：${JsonUtil.errorMessage(e)}")
        }
        Log.i(tag, "export saved: $publicPath ($uri)")
        return Saved(publicPath, uri, bytes.size.toLong(), storedName, local.absolutePath)
    }

    // ---------------------------------------------------------------- burn output
    @Throws(IOException::class)
    fun saveVideo(source: File, outputName: String): Saved {
        if (!source.isFile) throw IOException("烧录输出文件不存在")
        val base = sanitizeBase(stripKnownExt(sanitizeBase(outputName, "WeiweiSub")), "WeiweiSub")
        val unique = uniqueVideoName(base)
        val mime = "video/mp4"
        val size = source.length()
        if (Build.VERSION.SDK_INT >= 29) {
            val rel = Environment.DIRECTORY_MOVIES + "/WeiweiSub/"
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, unique)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, rel)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val collection = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            val inserted = app.contentResolver.insert(collection, values)
                ?: throw IOException("无法在视频目录创建文件（MediaStore insert 失败）")
            try {
                app.contentResolver.openOutputStream(inserted, "w")?.use { out ->
                    source.inputStream().use { ins -> ins.copyTo(out, 256 * 1024) }
                } ?: throw IOException("无法写入视频目录")
                val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
                app.contentResolver.update(inserted, done, null, null)
            } catch (e: Throwable) {
                try {
                    app.contentResolver.delete(inserted, null, null)
                } catch (_: Throwable) {
                }
                if (e is IOException) throw e
                throw IOException("保存视频失败：${JsonUtil.errorMessage(e)}")
            }
            val actual = mediaStoreDisplayName(inserted)
            val storedName = if (!actual.isNullOrBlank() && actual != unique) {
                Log.w(tag, "MediaStore renamed video: requested=$unique actual=$actual")
                actual
            } else {
                unique
            }
            val publicPath = File(publicMoviesDir, storedName).absolutePath
            val uri = inserted.toString()
            register(publicPath, uri)
            Log.i(tag, "video saved: $publicPath ($uri)")
            return Saved(publicPath, uri, size, storedName, publicPath)
        } else {
            val dir = publicMoviesDir
            if (!dir.isDirectory && !dir.mkdirs()) throw IOException("无法创建视频目录：${dir.absolutePath}")
            val out = File(dir, unique)
            source.inputStream().use { ins -> out.outputStream().use { os -> ins.copyTo(os, 256 * 1024) } }
            val publicPath = out.absolutePath
            val uri = fileProviderUri(out)?.toString()
            register(publicPath, uri)
            try {
                android.media.MediaScannerConnection.scanFile(app, arrayOf(publicPath), null, null)
            } catch (_: Throwable) {
            }
            Log.i(tag, "video saved (legacy): $publicPath")
            return Saved(publicPath, uri, out.length(), unique, publicPath)
        }
    }

    // ------------------------------------------------------------ open / share
    private fun fileProviderUri(file: File): Uri? = try {
        FileProvider.getUriForFile(app, app.packageName + ".fileprovider", file)
    } catch (e: Throwable) {
        Log.w(tag, "FileProvider uri failed for ${file.absolutePath}: ${JsonUtil.errorMessage(e)}")
        null
    }

    /** Resolves an API path (or content:// URI) to a shareable/readable content URI. */
    fun resolveUri(pathOrUri: String): Uri? {
        if (pathOrUri.startsWith("content://")) return Uri.parse(pathOrUri)
        uriFor(pathOrUri)?.let { return Uri.parse(it) }
        val f = File(pathOrUri)
        if (!f.isFile) return null
        val filesDir = app.filesDir.canonicalPath
        val cacheDir = app.cacheDir.canonicalPath
        val extDirs = (app.getExternalFilesDirs(null) ?: emptyArray()).filterNotNull().map { it.canonicalPath }
        val canonical = try {
            f.canonicalPath
        } catch (e: Exception) {
            f.absolutePath
        }
        val inApp = canonical.startsWith(filesDir) || canonical.startsWith(cacheDir) || extDirs.any { canonical.startsWith(it) }
        return if (inApp) fileProviderUri(f) else fileProviderUri(f)
    }

    fun mimeFor(pathOrUri: String, hint: String? = null): String {
        // Intent types must be bare MIME types (no "; charset=utf-8" parameters).
        fun bare(m: String): String = m.substringBefore(';').trim()
        if (hint != null) return bare(hint)
        if (pathOrUri.startsWith("content://")) {
            try {
                app.contentResolver.getType(Uri.parse(pathOrUri))?.let { return bare(it) }
            } catch (_: Throwable) {
            }
        }
        val name = if (pathOrUri.startsWith("content://")) pathOrUri else File(pathOrUri).name
        return bare(Mime.forName(name, "application/octet-stream"))
    }

    /**
     * Maps a public output directory path to an ExternalStorageProvider document id so
     * `/api/system/open` on a folder (the web UI's "打开文件夹" action) opens the system
     * Files app at that folder.
     */
    private fun directoryDocId(path: String): String? {
        val p = path.trimEnd('/', '\\')
        val dl = publicDownloadsPath().trimEnd('/', '\\')
        val mv = publicMoviesPath().trimEnd('/', '\\')
        return when (p) {
            dl -> "Download/WeiweiSub"
            mv -> "Movies/WeiweiSub"
            dl.substringBeforeLast('/') -> "Download"
            mv.substringBeforeLast('/') -> "Movies"
            else -> null
        }
    }

    fun buildOpenIntent(path: String): Intent? {
        val dirId = directoryDocId(path)
        if (dirId != null) {
            return try {
                val uri = android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:$dirId")
                Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, android.provider.DocumentsContract.Document.MIME_TYPE_DIR)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            } catch (e: Throwable) {
                Log.w(tag, "directory intent failed: ${JsonUtil.errorMessage(e)}")
                null
            }
        }
        val uri = resolveUri(path) ?: return null
        val mime = mimeFor(uri.toString(), Mime.forName(File(path).name, "application/octet-stream").takeIf { !path.startsWith("content://") })
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mime)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }

    fun buildShareIntent(path: String): Intent? {
        val uri = resolveUri(path) ?: return null
        val mime = mimeFor(uri.toString(), Mime.forName(File(path).name, "application/octet-stream").takeIf { !path.startsWith("content://") })
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mime
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return Intent.createChooser(send, "分享").apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
    }

    // -------------------------------------------------------------- /api/file
    /** Only exports (private exportsDir, registered export paths, or their content URIs) are readable. */
    fun readExportText(path: String): String {
        val f = File(path)
        if (!path.startsWith("content://")) {
            val exportsRoot = exportsDir.canonicalPath
            val canonical = try {
                f.canonicalPath
            } catch (e: Exception) {
                f.absolutePath
            }
            if (canonical.startsWith(exportsRoot) && f.isFile) {
                return f.readText(Charsets.UTF_8)
            }
            if (!isRegisteredExport(path)) {
                throw SecurityException("仅允许读取导出目录内的文件")
            }
        } else {
            // content URI: only allowed if it belongs to a registered export.
            val known = prefs.all.entries.any { (k, v) ->
                k.startsWith("export:") && v == true && prefs.getString("uri:" + k.removePrefix("export:"), null) == path
            }
            if (!known) throw SecurityException("仅允许读取导出目录内的文件")
        }
        val uri = resolveUri(path) ?: throw FileNotFoundException("导出文件不存在：$path")
        return app.contentResolver.openInputStream(uri)?.use { String(it.readBytes(), Charsets.UTF_8) }
            ?: throw FileNotFoundException("无法读取导出文件：$path")
    }

    /** Simple storage stats for health: bytes of private exports + public output names. */
    fun describeSaved(saved: Saved): JSONObject = JSONObject()
        .put("outputPath", saved.publicPath)
        .put("fileName", saved.fileName)
        .put("sizeBytes", saved.sizeBytes)
        .put("shareUri", saved.uri ?: JSONObject.NULL)
        .put("localPath", saved.localPath ?: JSONObject.NULL)
}
