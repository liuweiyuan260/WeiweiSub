package com.weiweisu.app

import android.app.Application
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

data class ModelFile(val name: String, val size: Long, val sha256: String?, val repoPath: String? = null)

data class ModelSpec(
    val id: String,
    val name: String,
    val subtitle: String,
    val description: String,
    val languages: List<String>,
    val tags: List<String>,
    val sizeBytes: Long,
    val default: Boolean,
    val repo: String,
    val files: List<ModelFile>,
    val source: String,
    val baseUrls: List<String>,
)

/**
 * ASR model catalogue. Authoritative data comes from tools/model_registry.json
 * (copied into assets at build time); this hard-coded copy is the fallback used
 * when the registry is unavailable or incomplete.
 */
object ModelCatalog {
    private const val MIRROR = "https://hf-mirror.com"
    private const val HF = "https://huggingface.co"

    /** Base URLs tried in order; file paths (repoPath) are appended to these. */
    private fun bases(repo: String): List<String> = listOf("$MIRROR/", "$HF/")

    private val SENSEVOICE_REPO = "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17"
    private val PARAFORMER_REPO = "csukuangfj/sherpa-onnx-paraformer-zh-2024-03-09"
    private val WHISPER_REPO = "csukuangfj/sherpa-onnx-whisper-base"

    /** File entries carry `repoPath` so downloads work against any base URL (mirror / huggingface). */
    private fun file(repo: String, name: String, size: Long, sha: String?, repoName: String = name): ModelFile =
        ModelFile(name, size, sha, "$repo/resolve/main/$repoName")

    val FALLBACK: List<ModelSpec> = listOf(
        ModelSpec(
            id = "sensevoice",
            name = "SenseVoice Small",
            subtitle = "主模型 · 中英日韩粤",
            description = "多语种离线识别，速度快、标点完整、自带逐字时间戳；支持中/英/日/韩/粤，适合大多数视频。",
            languages = listOf("zh", "en", "ja", "ko", "yue"),
            tags = listOf("主模型", "推荐"),
            sizeBytes = 239233841L + 315894L,
            default = true,
            repo = SENSEVOICE_REPO,
            files = listOf(
                file(SENSEVOICE_REPO, "model.int8.onnx", 239233841L, "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51"),
                file(SENSEVOICE_REPO, "tokens.txt", 315894L, "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc"),
            ),
            source = "$MIRROR/$SENSEVOICE_REPO",
            baseUrls = bases(SENSEVOICE_REPO),
        ),
        ModelSpec(
            id = "paraformer",
            name = "Paraformer 中文",
            subtitle = "中文/英文 · 语速快",
            description = "阿里达摩院 Paraformer 中文离线模型，中文识别准确、语速快，自带逐字时间戳；支持中英混说，不支持日韩粤。",
            languages = listOf("zh", "en"),
            tags = listOf("中文", "快速"),
            sizeBytes = 227330205L + 75354L,
            default = false,
            repo = PARAFORMER_REPO,
            files = listOf(
                file(PARAFORMER_REPO, "model.int8.onnx", 227330205L, "90bc03034ae1bef9575f8cc798cd1519c8be8aa9e8b458a033e32017ff4d584c"),
                file(PARAFORMER_REPO, "tokens.txt", 75354L, "6c0e3b35cece259829e6cb5b8d90d13db88f61ea3a2953d11898e4b2bfd7a2e2"),
            ),
            source = "$MIRROR/$PARAFORMER_REPO",
            baseUrls = bases(PARAFORMER_REPO),
        ),
        ModelSpec(
            id = "whisper-base",
            name = "Whisper Base",
            subtitle = "多语种 · 通用备选",
            description = "OpenAI Whisper Base 离线模型，支持约 99 种语言、中英混说稳定，适合非中英内容；速度较慢，无逐字时间戳（按比例估算）。",
            languages = listOf("zh", "en", "ja", "ko", "yue", "fr", "de", "es", "ru"),
            tags = listOf("多语种", "备选"),
            sizeBytes = 29120534L + 130672026L + 816730L,
            default = false,
            repo = WHISPER_REPO,
            files = listOf(
                file(WHISPER_REPO, "base-encoder.int8.onnx", 29120534L, "0b8fb1304b6109976038efff5ace81720e00386f3ff6b54ee8c75291ca0a1e11"),
                file(WHISPER_REPO, "base-decoder.int8.onnx", 130672026L, "9759d217388a01b3a4c7c15533201067b48ae819c4daafc8624e64b9409dc02d"),
                file(WHISPER_REPO, "base-tokens.txt", 816730L, "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126"),
            ),
            source = "$MIRROR/$WHISPER_REPO",
            baseUrls = bases(WHISPER_REPO),
        ),
    )

    /**
     * Loads the registry from assets if it follows the documented shape, merging
     * each entry over the built-in fallback (so missing/extra fields are harmless).
     * The registry may provide `source`/`baseUrls`/`repo`; all other metadata is
     * taken from the registry when present.
     */
    fun load(app: Application): List<ModelSpec> {
        val raw = try {
            app.assets.open("model_registry.json").use { String(it.readBytes(), Charsets.UTF_8) }
        } catch (e: Exception) {
            Log.i("WeiweiSub/Models", "no model_registry.json in assets; using built-in catalogue")
            return FALLBACK
        }
        val root = JsonUtil.parseObject(raw) ?: return FALLBACK
        val arr = root.optJSONArray("models") ?: return FALLBACK
        val globalBases: List<String> = root.optJSONArray("baseUrls")?.let { a ->
            (0 until a.length()).map { a.optString(it).trim() }.filter { it.isNotEmpty() }.map { if (it.endsWith("/")) it else "$it/" }
        }.orEmpty().ifEmpty { listOf("$MIRROR/", "$HF/") }
        val byId = FALLBACK.associateBy { it.id }.toMutableMap()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = JsonUtil.optString(o, "id")
            if (id.isBlank()) continue
            val fb = byId[id]
            // Files: either explicit list or derived from repo + known names.
            var files = fb?.files ?: emptyList()
            val regFiles = o.optJSONArray("files")
            if (regFiles != null) {
                val parsed = mutableListOf<ModelFile>()
                for (j in 0 until regFiles.length()) {
                    when (val f = regFiles.opt(j)) {
                        is String -> {
                            val known = files.firstOrNull { it.name == f }
                            parsed.add(known ?: ModelFile(f, 0, null))
                        }
                        is JSONObject -> {
                            val name = JsonUtil.optString(f, "path", JsonUtil.optString(f, "name"))
                            if (name.isNotBlank()) {
                                val known = files.firstOrNull { it.name == name }
                                val rp = JsonUtil.optString(f, "repoPath").ifBlank { known?.repoPath ?: "" }.ifBlank { null }
                                parsed.add(
                                    ModelFile(
                                        name = name,
                                        size = JsonUtil.optLong(f, "size", JsonUtil.optLong(f, "sizeBytes", known?.size ?: 0L)),
                                        sha256 = JsonUtil.optString(f, "sha256", known?.sha256 ?: "").ifBlank { known?.sha256 },
                                        repoPath = rp,
                                    )
                                )
                            }
                        }
                    }
                }
                if (parsed.isNotEmpty()) files = parsed
            }
            // repo: string or {repo, ...}
            var repo = fb?.repo ?: ""
            val repoVal = o.opt("repo")
            if (repoVal is String && repoVal.isNotBlank()) repo = repoVal
            else if (repoVal is JSONObject) {
                val r = JsonUtil.optString(repoVal, "repo", JsonUtil.optString(repoVal, "name", JsonUtil.optString(repoVal, "id")))
                if (r.isNotBlank()) repo = r
            }
            var baseUrls = fb?.baseUrls ?: emptyList()
            val regBases = o.optJSONArray("baseUrls") ?: o.optJSONArray("base_urls") ?: o.optJSONArray("sources")
            if (regBases != null) {
                val list = mutableListOf<String>()
                for (j in 0 until regBases.length()) {
                    val b = regBases.optString(j)
                    if (b.isNotBlank()) list.add(if (b.endsWith("/")) b else "$b/")
                }
                if (list.isNotEmpty()) baseUrls = list
            }
            if (baseUrls.isEmpty()) baseUrls = globalBases
            val size = JsonUtil.optLong(o, "sizeBytes", 0L).let { s ->
                if (s > 0) s else files.sumOf { it.size }.let { if (it > 0) it else fb?.sizeBytes ?: 0L }
            }
            val model = ModelSpec(
                id = id,
                name = JsonUtil.optString(o, "name", fb?.name ?: id),
                subtitle = JsonUtil.optString(o, "subtitle", fb?.subtitle ?: ""),
                description = JsonUtil.optString(o, "description", fb?.description ?: ""),
                languages = strings(o.optJSONArray("languages"), fb?.languages ?: emptyList()),
                tags = strings(o.optJSONArray("tags"), fb?.tags ?: emptyList()),
                sizeBytes = size,
                default = JsonUtil.optBoolean(o, "default", fb?.default ?: false),
                repo = repo,
                files = files,
                source = JsonUtil.optString(o, "source", fb?.source ?: (if (repo.isNotBlank()) "$MIRROR/$repo" else "")),
                baseUrls = baseUrls,
            )
            byId[id] = model
        }
        val ordered = orderOf(arr).mapNotNull { byId[it] }.toMutableList()
        for ((id, m) in byId) if (ordered.none { it.id == id }) ordered.add(m)
        if (ordered.none { it.default } && ordered.isNotEmpty()) {
            val idx = ordered.indexOfFirst { it.id == "sensevoice" }
            if (idx >= 0) ordered[idx] = ordered[idx].copy(default = true)
        }
        return ordered
    }

    private fun strings(arr: JSONArray?, def: List<String>): List<String> {
        if (arr == null) return def
        val out = mutableListOf<String>()
        for (i in 0 until arr.length()) {
            val s = arr.optString(i).trim()
            if (s.isNotEmpty()) out.add(s)
        }
        return out.ifEmpty { def }
    }

    private fun orderOf(arr: JSONArray): List<String> {
        val out = mutableListOf<String>()
        for (i in 0 until arr.length()) {
            val id = arr.optJSONObject(i)?.let { JsonUtil.optString(it, "id") } ?: ""
            if (id.isNotBlank()) out.add(id)
        }
        return out
    }
}

class ModelManager(
    private val app: Application,
    private val jobs: JobManager,
    val modelsDir: File,
) {
    private val tag = "WeiweiSub/Models"
    val models: List<ModelSpec> = ModelCatalog.load(app)
    private val byId: Map<String, ModelSpec> = models.associateBy { it.id }

    private data class Dl(val state: String, val progress: Double, val jobId: String?, val error: String?)

    private val states = ConcurrentHashMap<String, Dl>()

    fun spec(id: String): ModelSpec? = byId[id]
    fun defaultModel(): ModelSpec = models.firstOrNull { it.default } ?: models.first()

    fun dirFor(id: String): File = File(modelsDir, id)

    /** A model is ready when every file exists with the expected size (when known). */
    fun isReady(id: String): Boolean {
        val spec = byId[id] ?: return false
        val dir = dirFor(id)
        if (!dir.isDirectory) return false
        for (f in spec.files) {
            val file = File(dir, f.name)
            if (!file.isFile) return false
            if (f.size > 0 && file.length() != f.size) return false
        }
        return spec.files.isNotEmpty()
    }

    fun fileFor(id: String, name: String): File? = byId[id]?.let { File(dirFor(id), name) }

    fun stateOf(id: String): String {
        if (isReady(id)) return "ready"
        val dl = states[id] ?: return "missing"
        return dl.state
    }

    fun progressOf(id: String): Double {
        if (isReady(id)) return 1.0
        return states[id]?.progress ?: 0.0
    }

    fun statusJson(): JSONArray {
        val arr = JSONArray()
        for (m in models) {
            val ready = isReady(m.id)
            val dl = states[m.id]
            val liveJob = dl?.jobId?.let { jobs.get(it) }
            val state = when {
                ready -> "ready"
                dl != null -> {
                    // The worker updates job.progress; keep the model state in sync with it.
                    if (dl.state == "downloading" && liveJob != null && liveJob.state == "error") "error" else dl.state
                }
                else -> "missing"
            }
            val o = JSONObject()
            o.put("id", m.id)
            o.put("name", m.name)
            o.put("subtitle", m.subtitle)
            o.put("description", m.description)
            o.put("languages", JsonUtil.jsonArrayOfStrings(m.languages))
            o.put("tags", JsonUtil.jsonArrayOfStrings(m.tags))
            o.put("sizeBytes", m.sizeBytes)
            o.put("downloaded", ready)
            o.put("state", state)
            val progress = when {
                ready -> 1.0
                liveJob != null -> liveJob.progress
                else -> dl?.progress ?: 0.0
            }
            o.put("progress", progress)
            o.put("default", m.default)
            o.put("source", m.source)
            if (dl?.error != null && !ready) o.put("error", dl.error)
            arr.put(o)
        }
        return arr
    }

    /** Total bytes of all installed ASR model directories. */
    fun installedBytes(): Long {
        if (!modelsDir.isDirectory) return 0L
        return modelsDir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
    }

    /**
     * Starts (or returns the existing) download job for [id]. Returns null for an
     * unknown model. If the model is already installed a completed job is returned
     * (keeps the API shape `{ok:true, jobId}`).
     */
    fun startDownload(id: String): Job? {
        val spec = byId[id] ?: return null
        if (isReady(id)) {
            val existing = states[id]
            if (existing?.state == "ready") {
                jobs.get(existing.jobId)?.let { return it }
            }
            val job = jobs.create("download", "dl", id)
            job.state = "done"
            job.stage = "done"
            job.progress = 1.0
            job.message = "已下载"
            job.result = JSONObject().put("modelId", id).put("sizeBytes", dirSize(dirFor(id)))
            states[id] = Dl("ready", 1.0, job.id, null)
            return job
        }
        val cur = states[id]
        if (cur != null && (cur.state == "downloading" || cur.state == "verifying")) {
            jobs.get(cur.jobId)?.let { if (it.state == "running" || it.state == "queued") return it }
        }
        val job = jobs.create("download", "dl", id)
        states[id] = Dl("downloading", 0.0, job.id, null)
        jobs.launch(job) { j -> runDownload(j, spec) }
        return job
    }

    fun cancelDownload(id: String): Boolean {
        val spec = byId[id] ?: return false
        val cur = states[id]
        var cancelled = false
        if (cur?.jobId != null) cancelled = jobs.cancel(cur.jobId) || cancelled
        // Also cancel any still-running job for this model (safety net).
        for (j in jobs.list(50)) {
            if (j.type == "download" && j.modelId == id && (j.state == "running" || j.state == "queued")) {
                cancelled = jobs.cancel(j.id) || cancelled
            }
        }
        states[id] = Dl(if (isReady(id)) "ready" else "missing", 0.0, null, null)
        if (!cancelled) {
            // Nothing was running; nothing to cancel. Return true: idempotent.
        }
        Log.i(tag, "cancel download $id -> $cancelled")
        return true
    }

    fun remove(id: String): Boolean {
        val spec = byId[id] ?: return false
        cancelDownload(id)
        // Give the worker a moment to release file handles, then remove the directory.
        val dir = dirFor(id)
        try {
            Thread.sleep(150)
        } catch (_: InterruptedException) {
        }
        dir.deleteRecursively()
        states.remove(id)
        return true
    }

    private fun dirSize(dir: File): Long = if (!dir.isDirectory) 0L else dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }

    private fun runDownload(job: Job, spec: ModelSpec) {
        val dir = dirFor(spec.id)
        dir.mkdirs()
        val total = spec.files.sumOf { it.size }.coerceAtLeast(1L)
        var doneBytes = 0L
        val started = System.currentTimeMillis()
        job.update("download", 0.0, "准备下载 ${spec.name}…")
        try {
            for (f in spec.files) {
                job.checkCancelled()
                val dest = File(dir, f.name)
                val part = File(dir, f.name + ".part")
                if (dest.isFile && (f.size <= 0 || dest.length() == f.size)) {
                    doneBytes += dest.length()
                    job.update("download", doneBytes.toDouble() / total, "已存在 ${f.name}")
                    continue
                }
                if (part.isFile && f.size > 0 && part.length() > f.size) part.delete()
                var lastErr: Throwable? = null
                var success = false
                for (base in spec.baseUrls) {
                    job.checkCancelled()
                    val url = urlFor(base, spec, f)
                    try {
                        downloadTo(url, part, f.size, job) { written ->
                            val within = if (f.size > 0) written.coerceAtMost(f.size) else written
                            job.update("download", (doneBytes + within).toDouble() / total, "正在下载 ${f.name}…")
                        }
                        success = true
                        break
                    } catch (e: CancelledException) {
                        throw e
                    } catch (e: Throwable) {
                        lastErr = e
                        Log.w(tag, "download ${f.name} from $base failed: ${JsonUtil.errorMessage(e)}")
                        job.checkCancelled()
                    }
                }
                if (!success) {
                    throw IOException("下载 ${f.name} 失败：${lastErr?.let { JsonUtil.errorMessage(it) } ?: "未知错误"}")
                }
                val got = if (part.isFile) part.length() else 0L
                if (f.size > 0 && got != f.size) {
                    throw IOException("${f.name} 大小不匹配（期望 ${f.size}，实际 $got）")
                }
                if (!f.sha256.isNullOrBlank()) {
                    job.update("verifying", (doneBytes + got).toDouble() / total, "正在校验 ${f.name}…")
                    job.checkCancelled()
                    val actual = sha256Hex(part)
                    if (!actual.equals(f.sha256, ignoreCase = true)) {
                        part.delete()
                        throw IOException("${f.name} 校验失败（SHA-256 不匹配）")
                    }
                }
                if (dest.exists()) dest.delete()
                if (!part.renameTo(dest)) {
                    part.copyTo(dest, overwrite = true)
                    part.delete()
                }
                doneBytes += dest.length()
                job.update("download", doneBytes.toDouble() / total, "已下载 ${f.name}")
            }
            job.update("verifying", 0.99, "正在校验模型文件…")
            for (f in spec.files) {
                val file = File(dir, f.name)
                if (!file.isFile) throw IOException("模型文件缺失：${f.name}")
                if (f.size > 0 && file.length() != f.size) throw IOException("模型文件不完整：${f.name}")
            }
            val sizeBytes = dirSize(dir)
            states[spec.id] = Dl("ready", 1.0, job.id, null)
            job.result = JSONObject()
                .put("modelId", spec.id)
                .put("sizeBytes", sizeBytes)
                .put("elapsedMs", System.currentTimeMillis() - started)
            job.update("done", 1.0, "下载完成")
            Log.i(tag, "model ${spec.id} ready ($sizeBytes bytes, ${System.currentTimeMillis() - started} ms)")
        } catch (e: Throwable) {
            if (job.cancelRequested || e is CancelledException) {
                states[spec.id] = Dl(if (isReady(spec.id)) "ready" else "missing", 0.0, null, null)
            } else {
                states[spec.id] = Dl("error", 0.0, job.id, JsonUtil.errorMessage(e))
            }
            throw e
        }
    }

    private fun encodePath(name: String): String = name.split('/').joinToString("/") { seg ->
        java.net.URLEncoder.encode(seg, "UTF-8").replace("+", "%20")
    }

    /** Builds the download URL for [f] against [base]. */
    private fun urlFor(base: String, spec: ModelSpec, f: ModelFile): String {
        val b = if (base.endsWith("/")) base else "$base/"
        val rp = f.repoPath
        return when {
            !rp.isNullOrBlank() -> b + rp.trimStart('/')
            spec.repo.isNotBlank() -> b + spec.repo + "/resolve/main/" + encodePath(f.name)
            else -> b + encodePath(f.name)
        }
    }

    /**
     * Resumable HTTP download to [part]. Uses `Range: bytes=<existing>-` when a
     * partial file is present and restarts cleanly if the server ignores it.
     */
    private fun downloadTo(url: String, part: File, expected: Long, job: Job, onProgress: (Long) -> Unit) {
        var current = url
        var redirects = 0
        while (true) {
            job.checkCancelled()
            val conn = (URL(current).openConnection() as HttpURLConnection).apply {
                connectTimeout = 20_000
                readTimeout = 30_000
                instanceFollowRedirects = false
                setRequestProperty("User-Agent", "WeiweiSub/1.0 (Android)")
                setRequestProperty("Accept", "*/*")
            }
            val existing = if (part.isFile) part.length() else 0L
            if (existing > 0) conn.setRequestProperty("Range", "bytes=$existing-")
            job.cancelHook = {
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                }
            }
            var code = -1
            try {
                code = conn.responseCode
                if (code in 301..308) {
                    val loc = conn.getHeaderField("Location") ?: throw IOException("HTTP $code 重定向缺少 Location")
                    current = URL(URL(current), loc).toString()
                    if (++redirects > 8) throw IOException("重定向次数过多")
                    continue
                }
                if (code == 416) {
                    if (expected > 0 && existing == expected) {
                        onProgress(existing)
                        return
                    }
                    part.delete()
                    throw IOException("HTTP 416（Range 无效），已清理临时文件")
                }
                if (code != 200 && code != 206) {
                    throw IOException("HTTP $code")
                }
                val append = code == 206 && existing > 0
                if (!append && part.exists()) part.delete()
                var written = if (append) existing else 0L
                conn.inputStream.use { ins ->
                    FileOutputStream(part, append).use { fos ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            job.checkCancelled()
                            val n = try {
                                ins.read(buf)
                            } catch (e: IOException) {
                                if (job.cancelRequested) throw CancelledException()
                                throw e
                            }
                            if (n < 0) break
                            fos.write(buf, 0, n)
                            written += n
                            onProgress(written)
                            if (expected > 0 && written > expected) {
                                throw IOException("服务器返回的数据超出预期大小")
                            }
                        }
                        fos.flush()
                    }
                }
                return
            } catch (e: CancelledException) {
                throw e
            } catch (e: IOException) {
                if (job.cancelRequested) throw CancelledException()
                throw e
            } finally {
                job.cancelHook = null
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    companion object {
        fun sha256Hex(file: File): String {
            val md = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { ins ->
                val buf = ByteArray(1024 * 1024)
                while (true) {
                    val n = ins.read(buf)
                    if (n < 0) break
                    md.update(buf, 0, n)
                }
            }
            return md.digest().joinToString("") { "%02x".format(it.toInt() and 0xFF) }
        }
    }
}
