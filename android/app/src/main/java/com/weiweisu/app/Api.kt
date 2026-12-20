package com.weiweisu.app

import android.app.Application
import android.os.Build
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException

class ApiException(val status: Int, message: String, val code: String? = null) : RuntimeException(message)

/** Serves the shared web UI from APK assets (assets/web), injecting host boot hints into index.html. */
class StaticFiles(private val app: Application) {
    private val tag = "WeiweiSub/Static"
    private val bootScript = "<script>(function(){try{window.__WEIWEI_BOOT__={platform:'android',version:'1.0.0',host:'android'};}catch(e){}})();</script>"

    fun serve(req: HttpRequest): HttpResponse? {
        if (req.method != "GET" && req.method != "HEAD") return null
        var rel = req.path.removePrefix("/")
        if (rel.isEmpty()) rel = "index.html"
        if (rel.contains("..") || rel.contains('\\') || rel.startsWith("/")) {
            return Responses.error(400, "非法路径", "bad_path")
        }
        if (rel == "favicon.ico") {
            val ico = readAsset("web/favicon.ico") ?: readAsset("web/assets/favicon.ico")
            if (ico != null) return HttpResponse(200, "image/x-icon", body = ico, headers = mapOf("Cache-Control" to "no-cache"))
            return HttpResponse(204, "image/x-icon", body = ByteArray(0), headers = mapOf("Cache-Control" to "no-cache"))
        }
        val isIndex = rel == "index.html"
        var bytes = readAsset("web/$rel")
        if (bytes == null && !rel.contains('.')) {
            bytes = readAsset("web/index.html")
            if (bytes != null) {
                return htmlResponse(injectBoot(bytes))
            }
        }
        if (bytes == null) {
            // Shared web assets are missing (e.g. a shell-only dev build): serve the built-in fallback page.
            val fb = readAsset("fallback_web/index.html")
            if (fb != null) return htmlResponse(injectBoot(fb))
            return Responses.error(404, "资源不存在：$rel", "not_found")
        }
        if (isIndex || rel.endsWith(".html")) {
            return htmlResponse(injectBoot(bytes))
        }
        val mime = Mime.forName(rel, "application/octet-stream")
        val cache = if (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg")) "no-cache" else "public, max-age=3600"
        return HttpResponse(200, mime, body = bytes, headers = mapOf("Cache-Control" to cache))
    }

    private fun htmlResponse(bytes: ByteArray): HttpResponse =
        HttpResponse(200, "text/html; charset=utf-8", body = bytes, headers = mapOf("Cache-Control" to "no-cache, no-store, must-revalidate"))

    private fun injectBoot(bytes: ByteArray): ByteArray {
        val html = String(bytes, Charsets.UTF_8)
        val idx = html.indexOf("<head>", ignoreCase = true)
        val out = if (idx >= 0) {
            val at = idx + "<head>".length
            html.substring(0, at) + "\n" + bootScript + html.substring(at)
        } else {
            bootScript + html
        }
        return out.toByteArray(Charsets.UTF_8)
    }

    private fun readAsset(path: String): ByteArray? = try {
        app.assets.open(path).use { it.readBytes() }
    } catch (e: IOException) {
        null
    } catch (e: Throwable) {
        null
    }
}

/** Dispatches `/media`, `/api/...` and static assets. */
class AppRouter(private val core: AppCore) {
    private val tag = "WeiweiSub/Router"
    private val api = Api(core)
    private val static = StaticFiles(core.app)

    fun handle(req: HttpRequest): HttpResponse {
        return try {
            when {
                req.path == "/media" -> media(req)
                req.path == "/api" || req.path.startsWith("/api/") -> api.handle(req)
                else -> static.serve(req) ?: Responses.error(404, "资源不存在", "not_found")
            }
        } catch (e: ApiException) {
            Responses.error(e.status, e.message ?: "请求失败", e.code)
        } catch (e: SecurityException) {
            Responses.error(403, e.message ?: "禁止访问", "forbidden")
        } catch (e: java.io.FileNotFoundException) {
            Responses.error(404, e.message ?: "文件不存在", "not_found")
        } catch (e: IllegalArgumentException) {
            Responses.error(400, e.message ?: "参数错误", "bad_request")
        } catch (e: Throwable) {
            Log.e(tag, "unhandled error for ${req.method} ${req.rawTarget.take(160)}", e)
            Responses.error(500, "服务器内部错误：${JsonUtil.errorMessage(e)}", "internal")
        }
    }

    private fun media(req: HttpRequest): HttpResponse {
        if (req.method != "GET" && req.method != "HEAD") throw ApiException(405, "仅支持 GET", "method_not_allowed")
        val path = req.queryParam("path")
        if (path.isNullOrBlank()) throw ApiException(400, "缺少 path 参数", "bad_request")
        if (!core.isAllowedMediaPath(path)) throw ApiException(404, "媒体文件不存在或不可访问", "not_found")
        val f = File(path)
        return Responses.file(f, req.header("range"), Mime.forName(f.name))
    }
}

/** Implements the API contract in docs/API.md for the Android host. */
class Api(private val core: AppCore) {
    private val tag = "WeiweiSub/Api"

    fun handle(req: HttpRequest): HttpResponse {
        return when (req.path) {
            "/api/health" -> {
                requireGet(req)
                health()
            }
            "/api/models" -> {
                requireGet(req)
                modelsList()
            }
            "/api/models/download" -> {
                requirePost(req)
                modelsDownload(req)
            }
            "/api/models/cancel" -> {
                requirePost(req)
                modelsCancel(req)
            }
            "/api/models/remove" -> {
                requirePost(req)
                modelsRemove(req)
            }
            "/api/job" -> {
                requireGet(req)
                jobGet(req)
            }
            "/api/jobs" -> {
                requireGet(req)
                jobList()
            }
            "/api/job/cancel" -> {
                requirePost(req)
                jobCancel(req)
            }
            "/api/media/pick" -> {
                requirePost(req)
                mediaPick(req)
            }
            "/api/media/inspect" -> {
                requirePost(req)
                mediaInspect(req)
            }
            "/api/media/preview" -> {
                requirePost(req)
                mediaPreview(req)
            }
            "/api/media/waveform" -> {
                requirePost(req)
                mediaWaveform(req)
            }
            "/api/record/start" -> {
                requirePost(req)
                recordStart()
            }
            "/api/record/stop" -> {
                requirePost(req)
                recordStop()
            }
            "/api/transcribe" -> {
                requirePost(req)
                transcribe(req)
            }
            "/api/llm/correct" -> {
                requirePost(req)
                correct(req)
            }
            "/api/burn" -> {
                requirePost(req)
                burn(req)
            }
            "/api/export" -> {
                requirePost(req)
                export(req)
            }
            "/api/file" -> {
                requireGet(req)
                fileGet(req)
            }
            "/api/system/open" -> {
                requirePost(req)
                systemOpen(req)
            }
            "/api/system/share" -> {
                requirePost(req)
                systemShare(req)
            }
            "/api/project" -> if (req.method == "GET") projectGet() else {
                requirePost(req)
                projectPost(req)
            }
            "/api/quit" -> {
                requirePost(req)
                Responses.ok()
            }
            "/api/window/action" -> {
                // Window controls are a desktop concern; accept and ignore on Android.
                Responses.ok()
            }
            else -> Responses.error(404, "未知接口：${req.path}", "not_found")
        }
    }

    private fun requireGet(req: HttpRequest) {
        if (req.method != "GET" && req.method != "HEAD") throw ApiException(405, "该接口仅支持 GET", "method_not_allowed")
    }

    private fun requirePost(req: HttpRequest) {
        if (req.method != "POST") throw ApiException(405, "该接口仅支持 POST", "method_not_allowed")
    }

    // -------------------------------------------------------------- health/models
    private fun health(): HttpResponse {
        val qwenReady = core.qwen.isReady()
        val qwenBundled = core.qwen.isBundled()
        val qwenSize = when {
            core.qwen.bundledAvailable() -> core.qwen.bundledSizeBytes()
            core.qwen.isExtracted() -> core.qwen.extractedSizeBytes()
            else -> 0L
        }
        val h = JSONObject()
        h.put("ok", true)
        h.put("app", "WeiweiSub")
        val ffmpegOk = Ffmpeg.available()
        val ffmpegErr = Ffmpeg.initError()
        h.put("version", BuildConfig.VERSION_NAME.substringBefore("-debug"))
        h.put("platform", "android")
        h.put("capabilities", JSONObject()
            .put("asr", true)
            .put("qwen", qwenReady)
            .put("ffmpeg", ffmpegOk)
            .put("record", true)
            .put("share", true))
        h.put("ffmpeg", JSONObject()
            .put("available", ffmpegOk)
            .put("version", Ffmpeg.version())
            .put("error", ffmpegErr ?: JSONObject.NULL))
        h.put("qwen", JSONObject()
            .put("ready", qwenReady)
            .put("name", "Qwen3.5-0.8B")
            .put("bundled", qwenBundled)
            .put("sizeBytes", qwenSize)
            .put("description", "内置 · 错别字与标点校对")
            .put("extracted", core.qwen.isExtracted()))
        h.put("paths", JSONObject()
            .put("dataDir", core.filesDir.absolutePath)
            .put("modelsDir", core.modelsDir.absolutePath)
            .put("mediaDir", core.mediaDir.absolutePath)
            .put("exportsDir", core.outputs.publicDownloadsPath())
            .put("videosDir", core.outputs.publicMoviesPath()))
        h.put("defaultModelId", core.models.defaultModel().id)
        h.put("android", JSONObject()
            .put("port", core.port)
            .put("sdkInt", Build.VERSION.SDK_INT)
            .put("abis", JsonUtil.jsonArrayOfStrings(Build.SUPPORTED_ABIS.toList()))
            .put("buildType", if (BuildConfig.DEBUG) "debug" else "release")
            .put("dataDir", core.filesDir.absolutePath)
            .put("qwenDir", core.qwenDir.absolutePath))
        return Responses.json(h)
    }

    private fun qwenJson(): JSONObject {
        val size = when {
            core.qwen.bundledAvailable() -> core.qwen.bundledSizeBytes()
            core.qwen.isExtracted() -> core.qwen.extractedSizeBytes()
            else -> 0L
        }
        return JSONObject()
            .put("ready", core.qwen.isReady())
            .put("name", "Qwen3.5-0.8B")
            .put("bundled", core.qwen.isBundled())
            .put("sizeBytes", size)
            .put("description", "本地错别字与标点修正，随安装包内置。")
    }

    private fun modelsList(): HttpResponse {
        val o = JSONObject()
        o.put("ok", true)
        o.put("models", core.models.statusJson())
        o.put("qwen", qwenJson())
        val free = try {
            core.filesDir.usableSpace
        } catch (e: Throwable) {
            0L
        }
        o.put("storage", JSONObject().put("modelsBytes", core.models.installedBytes()).put("freeBytes", free))
        return Responses.json(o)
    }

    private fun modelId(req: HttpRequest): String {
        val body = req.json()
        val id = JsonUtil.optString(body, "id").trim()
        if (id.isBlank()) throw ApiException(400, "缺少模型 id", "bad_request")
        if (core.models.spec(id) == null) throw ApiException(404, "未知模型：$id", "model_not_found")
        return id
    }

    private fun modelsDownload(req: HttpRequest): HttpResponse {
        val id = modelId(req)
        val job = core.models.startDownload(id)
            ?: throw ApiException(404, "未知模型：$id", "model_not_found")
        return Responses.ok { put("jobId", job.id) }
    }

    private fun modelsCancel(req: HttpRequest): HttpResponse {
        val id = modelId(req)
        core.models.cancelDownload(id)
        return Responses.ok()
    }

    private fun modelsRemove(req: HttpRequest): HttpResponse {
        val id = modelId(req)
        core.models.remove(id)
        return Responses.ok()
    }

    // -------------------------------------------------------------------- jobs
    private fun jobGet(req: HttpRequest): HttpResponse {
        val id = req.queryParam("id")
        if (id.isNullOrBlank()) throw ApiException(400, "缺少任务 id", "bad_request")
        val job = core.jobs.get(id) ?: throw ApiException(404, "任务不存在或已结束", "job_not_found")
        return Responses.json(job.toJson())
    }

    private fun jobList(): HttpResponse {
        val arr = JSONArray()
        for (j in core.jobs.list(20)) arr.put(j.toJson())
        return Responses.ok { put("jobs", arr) }
    }

    private fun jobCancel(req: HttpRequest): HttpResponse {
        val id = JsonUtil.optString(req.json(), "id").trim()
        if (id.isBlank()) throw ApiException(400, "缺少任务 id", "bad_request")
        val job = core.jobs.get(id) ?: throw ApiException(404, "任务不存在或已结束", "job_not_found")
        core.jobs.cancel(job.id)
        return Responses.ok()
    }

    // ------------------------------------------------------------------- media
    private fun mediaPick(req: HttpRequest): HttpResponse {
        val kind = JsonUtil.optString(req.json(), "kind", "media").ifBlank { "media" }
        val bridge = core.bridge ?: throw ApiException(501, "当前环境不支持文件选择", "not_supported")
        val uri = bridge.pickMediaUri(kind, 10 * 60 * 1000L)
            ?: return Responses.json(JSONObject().put("ok", false).put("cancelled", true))
        val media = core.importFromUri(uri, kind)
        return Responses.ok { put("media", media) }
    }

    private fun mediaInspect(req: HttpRequest): HttpResponse {
        val path = JsonUtil.optString(req.json(), "path").trim()
        if (path.isBlank()) throw ApiException(400, "缺少 path 参数", "bad_request")
        if (!core.isAllowedMediaPath(path)) throw ApiException(404, "媒体文件不存在", "not_found")
        val media = Ffmpeg.probe(path).toJson()
        return Responses.ok { put("media", media) }
    }

    /**
     * Ensures a WebView-playable preview for [path]. Plain H.264 8-bit returns the
     * original immediately; 10-bit/HDR/HEVC returns a cached proxy or starts a
     * background "preview" job so the UI can show progress.
     */
    private fun mediaPreview(req: HttpRequest): HttpResponse {
        val body = req.json()
        val path = JsonUtil.optString(body, "path").trim()
        if (path.isBlank()) throw ApiException(400, "缺少 path 参数", "bad_request")
        if (!core.isAllowedMediaPath(path)) throw ApiException(404, "媒体文件不存在", "not_found")
        val info = try {
            Ffmpeg.probe(path)
        } catch (e: Throwable) {
            throw ApiException(400, "无法解析媒体信息：${JsonUtil.errorMessage(e)}", "probe_failed")
        }
        if (!info.hasVideo || !info.needsPreviewProxy) {
            return Responses.ok {
                put("previewPath", path).put("needed", false).put("cached", false)
                put("needsPreviewProxy", false)
            }
        }
        core.previewer.cachedProxy(path)?.let { cached ->
            return Responses.ok {
                put("previewPath", cached.absolutePath).put("needed", true).put("cached", true)
                put("needsPreviewProxy", true)
            }
        }
        core.previewer.runningJob(path)?.let { running ->
            return Responses.ok { put("jobId", running.id).put("needed", true).put("running", true) }
        }
        val job = core.jobs.create("preview", "preview", null)
        core.jobs.launch(job) { j ->
            j.result = core.previewer.ensureProxy(path, j)
        }
        return Responses.ok {
            put("jobId", job.id).put("needed", true).put("running", true)
            put("needsPreviewProxy", true)
        }
    }

    private fun mediaWaveform(req: HttpRequest): HttpResponse {
        val body = req.json()
        val path = JsonUtil.optString(body, "path").trim()
        if (path.isBlank()) throw ApiException(400, "缺少 path 参数", "bad_request")
        if (!core.isAllowedMediaPath(path)) throw ApiException(404, "媒体文件不存在", "not_found")
        val buckets = JsonUtil.optInt(body, "buckets", 600).coerceIn(32, 2000)
        val res = Waveform.compute(path, buckets, core.workDir)
        return Responses.ok {
            put("peaks", res.getJSONArray("peaks"))
            put("durationMs", res.getLong("durationMs"))
        }
    }

    private fun recordStart(): HttpResponse {
        val bridge = core.bridge ?: throw ApiException(501, "当前环境不支持录音", "not_supported")
        if (!bridge.ensureRecordPermission(120_000L)) {
            throw ApiException(403, "需要麦克风权限，请在系统设置中允许 WeiweiSub 使用麦克风后重试", "permission_denied")
        }
        core.recorder.start()
        return Responses.ok()
    }

    private fun recordStop(): HttpResponse {
        if (!core.recorder.isRecording) throw ApiException(409, "当前没有在录音", "not_recording")
        val file = core.recorder.stop()
        val media = try {
            Ffmpeg.probe(file.absolutePath).toJson()
        } catch (e: Throwable) {
            val dur = ((file.length() - 44).coerceAtLeast(0)) * 1000 / 32000
            JSONObject()
                .put("path", file.absolutePath)
                .put("name", file.name)
                .put("kind", "audio")
                .put("sizeBytes", file.length())
                .put("durationMs", dur)
                .put("width", 0).put("height", 0)
                .put("hasVideo", false).put("hasAudio", true)
                .put("ext", "wav")
        }
        val now = java.util.Calendar.getInstance()
        val name = "录音_%04d%02d%02d_%02d%02d%02d.wav".format(
            now.get(java.util.Calendar.YEAR), now.get(java.util.Calendar.MONTH) + 1, now.get(java.util.Calendar.DAY_OF_MONTH),
            now.get(java.util.Calendar.HOUR_OF_DAY), now.get(java.util.Calendar.MINUTE), now.get(java.util.Calendar.SECOND),
        )
        media.put("name", name)
        media.put("ext", "wav")
        media.put("kind", "audio")
        media.put("hasVideo", false)
        media.put("hasAudio", true)
        media.put("path", file.absolutePath)
        return Responses.ok { put("media", media) }
    }

    // ---------------------------------------------------------------- transcribe
    private fun transcribe(req: HttpRequest): HttpResponse {
        val body = req.json()
        val path = JsonUtil.optString(body, "path").trim()
        if (path.isBlank()) throw ApiException(400, "缺少媒体路径 path", "bad_request")
        val f = File(path)
        if (!f.isFile) throw ApiException(404, "媒体文件不存在：$path", "not_found")
        val modelId = JsonUtil.optString(body, "modelId").ifBlank { core.models.defaultModel().id }
        val spec = core.models.spec(modelId) ?: throw ApiException(400, "未知模型：$modelId", "model_not_found")
        if (!core.models.isReady(modelId)) {
            throw ApiException(400, "模型「${spec.name}」尚未下载，请先在模型中心下载", "model_missing")
        }
        val language = JsonUtil.optString(body, "language", "auto").ifBlank { "auto" }.lowercase()
        val maxChars = JsonUtil.optInt(body, "maxChars", 18).coerceIn(8, 40)
        val job = core.jobs.create("transcribe", "tr", modelId)
        core.jobs.launch(job) { j ->
            j.result = core.transcriber.transcribe(j, path, modelId, language, maxChars)
        }
        return Responses.ok { put("jobId", job.id) }
    }

    // ------------------------------------------------------------------- qwen
    private fun correct(req: HttpRequest): HttpResponse {
        val body = req.json()
        if (!core.qwen.isReady()) {
            throw ApiException(503, "Qwen 纠错模型不可用", "qwen_unavailable")
        }
        val cues = body.optJSONArray("cues") ?: throw ApiException(400, "缺少字幕 cues", "bad_request")
        val level = JsonUtil.optString(body, "level", "standard").lowercase().let { if (it == "strict") "strict" else "standard" }
        val job = core.jobs.create("correct", "llm", "qwen3.5-0.8b")
        core.jobs.launch(job) { j ->
            j.result = core.qwen.correct(cues, level, j)
        }
        return Responses.ok { put("jobId", job.id) }
    }

    // ------------------------------------------------------------------- burn
    private fun burn(req: HttpRequest): HttpResponse {
        val body = req.json()
        val media = JsonUtil.optString(body, "media").trim()
        if (media.isBlank()) throw ApiException(400, "缺少媒体路径 media", "bad_request")
        val src = File(media)
        if (!src.isFile) throw ApiException(404, "媒体文件不存在：$media", "not_found")
        val cues = Cues.parse(body.optJSONArray("cues"))
        if (cues.isEmpty()) throw ApiException(400, "没有可烧录的字幕", "empty_cues")
        val info = try {
            Ffmpeg.probe(media)
        } catch (e: Throwable) {
            throw ApiException(400, "无法解析媒体信息：${JsonUtil.errorMessage(e)}", "probe_failed")
        }
        if (!info.hasVideo) throw ApiException(400, "仅支持含视频轨的文件", "no_video")
        ensureStoragePermission()
        val style = StyleSpec.fromJson(body.optJSONObject("style"))
        val crf = JsonUtil.optInt(body, "crf", 20).coerceIn(16, 28)
        val preset = JsonUtil.optString(body, "preset", "medium").lowercase()
        val outputName = JsonUtil.optString(body, "outputName").trim()
        val job = core.jobs.create("burn", "burn", null)
        core.jobs.launch(job) { j ->
            j.result = core.burner.burn(j, media, cues, style, crf, preset, outputName)
        }
        return Responses.ok { put("jobId", job.id) }
    }

    private fun ensureStoragePermission() {
        if (Build.VERSION.SDK_INT < 29) {
            val bridge = core.bridge ?: throw ApiException(501, "当前环境不支持写入存储", "not_supported")
            if (!bridge.ensureStoragePermission(60_000L)) {
                throw ApiException(403, "需要存储权限才能保存到下载/视频目录", "permission_denied")
            }
        }
    }

    // ----------------------------------------------------------------- export
    private fun export(req: HttpRequest): HttpResponse {
        val body = req.json()
        val format = JsonUtil.optString(body, "format", "srt").lowercase()
        if (format !in setOf("srt", "vtt", "ass", "txt", "lrc")) {
            throw ApiException(400, "不支持的导出格式：$format", "bad_format")
        }
        val cues = Cues.parse(body.optJSONArray("cues"))
        val style = StyleSpec.fromJson(body.optJSONObject("style"))
        val title = JsonUtil.optString(body, "title")
        val includeTimestamps = JsonUtil.optBoolean(body, "includeTimestamps", false)
        val includeSpeakers = JsonUtil.optBoolean(body, "includeSpeakers", false)
        val outputName = JsonUtil.optString(body, "outputName").ifBlank { "字幕" }
        ensureStoragePermission()

        val job = core.jobs.create("export", "exp", null)
        job.state = "running"
        job.stage = "export"
        job.progress = 0.3
        job.message = "正在生成 ${format.uppercase()} 文件…"
        job.updatedAt = System.currentTimeMillis()
        try {
            val text = Exporter.build(format, cues, style, title, includeTimestamps, includeSpeakers)
            val saved = core.outputs.saveExport(format, outputName, text)
            job.result = core.outputs.describeSaved(saved)
            job.state = "done"
            job.stage = "done"
            job.progress = 1.0
            job.message = "导出完成：${saved.fileName}"
            job.updatedAt = System.currentTimeMillis()
            Log.i(tag, "export ok: ${saved.publicPath} (${saved.sizeBytes} bytes)")
            return Responses.ok { put("jobId", job.id) }
        } catch (e: Throwable) {
            job.state = "error"
            job.stage = "error"
            job.error = JsonUtil.errorMessage(e)
            job.message = "导出失败：${job.error}"
            job.updatedAt = System.currentTimeMillis()
            throw ApiException(500, "导出失败：${JsonUtil.errorMessage(e)}", "export_failed")
        }
    }

    private fun fileGet(req: HttpRequest): HttpResponse {
        val path = req.queryParam("path")
        if (path.isNullOrBlank()) throw ApiException(400, "缺少 path 参数", "bad_request")
        val text = core.readExport(path)
        return Responses.text(text)
    }

    // ---------------------------------------------------------------- system
    private fun systemOpen(req: HttpRequest): HttpResponse {
        val body = req.json()
        val path = JsonUtil.optString(body, "path").trim()
        if (path.isBlank()) throw ApiException(400, "缺少 path 参数", "bad_request")
        val bridge = core.bridge ?: throw ApiException(501, "当前环境不支持打开文件", "not_supported")
        val forcePicker = JsonUtil.optString(body, "mode", "").lowercase() == "picker"
        val isDir = core.outputs.isDirectoryTarget(path)
        if (!forcePicker) {
            val intent = core.outputs.buildOpenIntent(path)
            if (intent == null && !isDir) throw ApiException(404, "文件不存在或无法访问", "not_found")
            if (intent != null && bridge.launchIntent(intent)) {
                return Responses.ok { put("mode", if (isDir) "directory" else "file") }
            }
            Log.i(tag, "direct open failed/unavailable for $path (isDir=$isDir); trying picker fallback")
        }
        if (isDir || forcePicker) {
            // OEM folder URIs can be rejected by the stock file manager. The SAF picker
            // is used for importing media anyway, so it is available on these phones; open
            // it at the output folder so the user still sees the exported files.
            val picker = core.outputs.buildPickerIntent(path)
            if (picker != null && bridge.launchIntent(picker)) {
                return Responses.ok { put("mode", "picker") }
            }
        }
        if (!isDir) {
            throw ApiException(400, "没有可打开该文件的应用，可尝试分享，或用「打开所在文件夹」查看", "no_activity")
        }
        throw ApiException(
            400,
            "系统文件管理器和文件选择器都无法打开该目录；文件仍保存在：" + core.outputs.openTargetDescription(path) + "，可在系统「文件管理」中进入 Download/WeiweiSub 或 Movies/WeiweiSub 查看",
            "no_activity",
        )
    }

    private fun systemShare(req: HttpRequest): HttpResponse {
        val path = JsonUtil.optString(req.json(), "path").trim()
        if (path.isBlank()) throw ApiException(400, "缺少 path 参数", "bad_request")
        val bridge = core.bridge ?: throw ApiException(501, "当前环境不支持分享", "not_supported")
        val intent = core.outputs.buildShareIntent(path)
            ?: throw ApiException(404, "文件不存在或无法访问", "not_found")
        if (!bridge.launchIntent(intent)) {
            throw ApiException(400, "没有可分享该文件的应用", "no_activity")
        }
        return Responses.ok()
    }

    // --------------------------------------------------------------- project
    private fun projectGet(): HttpResponse {
        val p = core.getProject()
        val o = JSONObject().put("ok", true)
        if (p != null) o.put("project", p) else o.put("project", JSONObject.NULL)
        return Responses.json(o)
    }

    private fun projectPost(req: HttpRequest): HttpResponse {
        val body = req.json()
        val p = body.optJSONObject("project") ?: body
        core.setProject(p)
        return Responses.ok()
    }
}
