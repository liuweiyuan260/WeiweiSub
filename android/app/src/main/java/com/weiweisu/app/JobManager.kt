package com.weiweisu.app

import android.util.Log
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.ThreadFactory
import java.util.concurrent.atomic.AtomicInteger

class CancelledException : RuntimeException("cancelled")

/** A long-running task tracked by the API (`/api/job?id=`, `/api/jobs`, `/api/job/cancel`). */
class Job(
    val id: String,
    val type: String,
    val modelId: String? = null,
) {
    val createdAt: Long = System.currentTimeMillis()
    @Volatile var state: String = "queued"
    @Volatile var stage: String = "prepare"
    @Volatile var progress: Double = 0.0
    @Volatile var message: String = "排队中"
    @Volatile var error: String? = null
    @Volatile var result: JSONObject? = null
    @Volatile var updatedAt: Long = createdAt
    @Volatile var cancelRequested: Boolean = false

    /** Invoked on cancellation so blocking I/O (FFmpegKit session, HTTP download) can abort promptly. */
    @Volatile var cancelHook: (() -> Unit)? = null

    val cancelled: Boolean get() = cancelRequested

    fun checkCancelled() {
        if (cancelRequested) throw CancelledException()
    }

    fun update(stage: String? = null, progress: Double? = null, message: String? = null) {
        if (stage != null) this.stage = stage
        if (progress != null) this.progress = progress.coerceIn(0.0, 1.0)
        if (message != null) this.message = message
        this.updatedAt = System.currentTimeMillis()
    }

    fun toJson(): JSONObject {
        val o = JSONObject()
        o.put("id", id)
        o.put("type", type)
        o.put("state", state)
        o.put("stage", stage)
        o.put("progress", progress)
        o.put("message", message)
        o.put("error", error ?: JSONObject.NULL)
        o.put("result", result ?: JSONObject.NULL)
        if (modelId != null) o.put("modelId", modelId)
        o.put("createdAt", createdAt)
        o.put("updatedAt", updatedAt)
        return o
    }
}

class JobManager {
    private val tag = "WeiweiSub/Jobs"
    private val lock = Any()
    private val jobs = LinkedHashMap<String, Job>()
    private val order = ArrayDeque<String>()
    private val counter = AtomicInteger(0)
    private val threadFactory = ThreadFactory { r ->
        Thread(r, "weiwei-job-${counter.incrementAndGet()}").apply { isDaemon = true }
    }
    private val executor = Executors.newCachedThreadPool(threadFactory)

    fun create(type: String, prefix: String, modelId: String? = null): Job {
        val id = prefix + "_" + randomId(8)
        val job = Job(id, type, modelId)
        synchronized(lock) {
            jobs[id] = job
            order.addLast(id)
            while (order.size > 100) {
                val old = order.removeFirst()
                val oldJob = jobs[old]
                if (oldJob != null && (oldJob.state == "done" || oldJob.state == "error" || oldJob.state == "cancelled")) {
                    jobs.remove(old)
                } else {
                    order.addLast(old)
                    break
                }
            }
        }
        return job
    }

    fun get(id: String?): Job? {
        if (id.isNullOrBlank()) return null
        return synchronized(lock) { jobs[id] }
    }

    fun list(limit: Int = 20): List<Job> = synchronized(lock) {
        jobs.values.sortedByDescending { it.createdAt }.take(limit)
    }

    fun cancel(id: String?): Boolean {
        val job = get(id) ?: return false
        job.cancelRequested = true
        try {
            job.cancelHook?.invoke()
        } catch (e: Exception) {
            Log.w(tag, "cancel hook failed: ${e.message}")
        }
        if (job.state == "queued" || job.state == "running") {
            job.message = "正在取消…"
            job.updatedAt = System.currentTimeMillis()
        }
        return true
    }

    /**
     * Runs [block] on a worker thread and finalizes the job state. The block should
     * call [Job.update] and set [Job.result] on success; throwing marks the job failed
     * (or cancelled when cancellation was requested).
     */
    fun launch(job: Job, block: (Job) -> Unit) {
        job.state = "running"
        job.stage = "prepare"
        job.message = "准备中"
        job.updatedAt = System.currentTimeMillis()
        executor.execute {
            try {
                block(job)
                if (job.state == "running") {
                    if (job.cancelRequested) {
                        job.state = "cancelled"
                        job.stage = "cancelled"
                        job.message = "已取消"
                        job.error = null
                    } else {
                        job.state = "done"
                        job.stage = "done"
                        job.progress = 1.0
                        if (job.message.isBlank() || job.message == "准备中") job.message = "完成"
                    }
                    job.updatedAt = System.currentTimeMillis()
                }
            } catch (e: CancelledException) {
                job.state = "cancelled"
                job.stage = "cancelled"
                job.message = "已取消"
                job.error = null
                job.updatedAt = System.currentTimeMillis()
            } catch (e: Throwable) {
                if (job.cancelRequested) {
                    job.state = "cancelled"
                    job.stage = "cancelled"
                    job.message = "已取消"
                    job.error = null
                } else {
                    Log.e(tag, "job ${job.id} (${job.type}) failed", e)
                    job.state = "error"
                    job.stage = "error"
                    job.error = JsonUtil.errorMessage(e)
                    job.message = "失败：${job.error}"
                }
                job.updatedAt = System.currentTimeMillis()
            }
        }
    }

    fun shutdown() {
        synchronized(lock) {
            for (j in jobs.values) {
                if (j.state == "running" || j.state == "queued") {
                    j.cancelRequested = true
                    try {
                        j.cancelHook?.invoke()
                    } catch (_: Exception) {
                    }
                }
            }
        }
        executor.shutdownNow()
    }

    companion object {
        private val HEX = "0123456789abcdef".toCharArray()
        fun randomId(n: Int): String {
            val rnd = java.util.Random()
            val sb = StringBuilder(n)
            repeat(n) { sb.append(HEX[rnd.nextInt(HEX.size)]) }
            return sb.toString()
        }
    }
}
