package com.weiweisu.app

import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.OutputStream
import java.net.URLDecoder

/** Minimal HTTP/1.1 request model used by the loopback server. */
class HttpRequest(
    val method: String,
    val rawTarget: String,
    val path: String,
    val query: Map<String, String>,
    val headers: Map<String, String>,
    val body: ByteArray,
) {
    val bodyText: String get() = String(body, Charsets.UTF_8)
    fun json(): JSONObject = JsonUtil.parseObject(bodyText) ?: JSONObject()
    fun queryParam(name: String): String? = query[name]
    fun header(name: String): String? = headers[name.lowercase()]
}

/**
 * A response that is either an in-memory body or a slice of a file (for /media
 * Range streaming). Always closes the connection after writing.
 */
class HttpResponse(
    val status: Int,
    val contentType: String,
    val body: ByteArray? = null,
    val file: File? = null,
    val fileOffset: Long = 0,
    val fileLength: Long = -1,
    val headers: Map<String, String> = emptyMap(),
) {
    fun writeTo(out: OutputStream, headOnly: Boolean = false) {
        val length: Long = when {
            file != null -> if (fileLength >= 0) fileLength else (file.length() - fileOffset).coerceAtLeast(0)
            else -> body?.size?.toLong() ?: 0L
        }
        val sb = StringBuilder(256)
        sb.append("HTTP/1.1 ").append(status).append(' ').append(reasonPhrase(status)).append("\r\n")
        sb.append("Content-Type: ").append(contentType).append("\r\n")
        sb.append("Content-Length: ").append(length).append("\r\n")
        sb.append("Connection: close\r\n")
        for ((k, v) in headers) sb.append(k).append(": ").append(v).append("\r\n")
        sb.append("\r\n")
        out.write(sb.toString().toByteArray(Charsets.UTF_8))
        if (headOnly) {
            out.flush()
            return
        }
        if (file != null) {
            FileInputStream(file).use { fis ->
                var skipped = 0L
                while (skipped < fileOffset) {
                    val n = fis.skip(fileOffset - skipped)
                    if (n <= 0) break
                    skipped += n
                }
                val buf = ByteArray(64 * 1024)
                var remaining = length
                while (remaining > 0) {
                    val want = minOf(buf.size.toLong(), remaining).toInt()
                    val n = fis.read(buf, 0, want)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    remaining -= n
                }
            }
        } else if (body != null) {
            out.write(body)
        }
        out.flush()
    }

    companion object {
        fun reasonPhrase(status: Int): String = when (status) {
            200 -> "OK"
            204 -> "No Content"
            206 -> "Partial Content"
            400 -> "Bad Request"
            403 -> "Forbidden"
            404 -> "Not Found"
            405 -> "Method Not Allowed"
            409 -> "Conflict"
            416 -> "Range Not Satisfiable"
            500 -> "Internal Server Error"
            501 -> "Not Implemented"
            503 -> "Service Unavailable"
            else -> "Status"
        }
    }
}

object Mime {
    private val map = mapOf(
        "html" to "text/html; charset=utf-8",
        "htm" to "text/html; charset=utf-8",
        "css" to "text/css; charset=utf-8",
        "js" to "text/javascript; charset=utf-8",
        "mjs" to "text/javascript; charset=utf-8",
        "json" to "application/json; charset=utf-8",
        "map" to "application/json; charset=utf-8",
        "svg" to "image/svg+xml",
        "png" to "image/png",
        "jpg" to "image/jpeg",
        "jpeg" to "image/jpeg",
        "webp" to "image/webp",
        "gif" to "image/gif",
        "ico" to "image/x-icon",
        "woff" to "font/woff",
        "woff2" to "font/woff2",
        "ttf" to "font/ttf",
        "otf" to "font/otf",
        "txt" to "text/plain; charset=utf-8",
        "md" to "text/markdown; charset=utf-8",
        "xml" to "application/xml; charset=utf-8",
        "wasm" to "application/wasm",
        "mp4" to "video/mp4",
        "m4v" to "video/mp4",
        "mov" to "video/quicktime",
        "webm" to "video/webm",
        "mkv" to "video/x-matroska",
        "avi" to "video/x-msvideo",
        "ts" to "video/mp2t",
        "flv" to "video/x-flv",
        "3gp" to "video/3gpp",
        "mp3" to "audio/mpeg",
        "m4a" to "audio/mp4",
        "aac" to "audio/aac",
        "wav" to "audio/wav",
        "flac" to "audio/flac",
        "ogg" to "audio/ogg",
        "opus" to "audio/ogg",
        "amr" to "audio/amr",
        "srt" to "application/x-subrip; charset=utf-8",
        "vtt" to "text/vtt; charset=utf-8",
        "ass" to "text/x-ssa; charset=utf-8",
        "lrc" to "text/plain; charset=utf-8",
        "bin" to "application/octet-stream",
    )

    fun forName(name: String, default: String = "application/octet-stream"): String {
        val dot = name.lastIndexOf('.')
        if (dot < 0) return default
        return map[name.substring(dot + 1).lowercase()] ?: default
    }

    fun isAudio(name: String): Boolean = forName(name, "").startsWith("audio/")
    fun isVideo(name: String): Boolean = forName(name, "").startsWith("video/")
}

/** Builders for common responses. */
object Responses {
    private val NO_STORE = mapOf("Cache-Control" to "no-store, no-cache, must-revalidate")

    fun json(obj: JSONObject, status: Int = 200, headers: Map<String, String> = emptyMap()): HttpResponse {
        val bytes = obj.toString().toByteArray(Charsets.UTF_8)
        return HttpResponse(status, "application/json; charset=utf-8", body = bytes, headers = NO_STORE + headers)
    }

    fun ok(extra: JSONObject.() -> Unit = {}): HttpResponse {
        val o = JSONObject()
        o.put("ok", true)
        o.extra()
        return json(o)
    }

    /**
     * Error response. Built without org.json on purpose: the HTTP layer's error path
     * must be exercisable by JVM unit tests (Android's org.json is a stub there) and
     * must never itself fail while reporting an error.
     */
    fun error(status: Int, message: String, code: String? = null): HttpResponse {
        val body = errorBody(message, code)
        return HttpResponse(status, "application/json; charset=utf-8", body = body, headers = NO_STORE)
    }

    private fun jsonQuote(s: String): String {
        val sb = StringBuilder(s.length + 8)
        sb.append('"')
        for (ch in s) {
            when (ch) {
                '\\' -> sb.append("\\\\")
                '"' -> sb.append("\\\"")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch.code < 0x20) sb.append("\\u%04x".format(ch.code)) else sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
    }

    fun text(content: String, contentType: String = "text/plain; charset=utf-8", status: Int = 200, headers: Map<String, String> = emptyMap()): HttpResponse =
        HttpResponse(status, contentType, body = content.toByteArray(Charsets.UTF_8), headers = NO_STORE + headers)

    fun bytes(content: ByteArray, contentType: String, status: Int = 200, headers: Map<String, String> = emptyMap()): HttpResponse =
        HttpResponse(status, contentType, body = content, headers = NO_STORE + headers)

    /**
     * Serves [file] with optional single-range support (`Range: bytes=a-b`).
     * Returns 200, 206 or 416.
     */
    fun file(file: File, rangeHeader: String?, contentType: String = Mime.forName(file.name)): HttpResponse {
        val total = file.length()
        val baseHeaders = mapOf("Accept-Ranges" to "bytes", "Cache-Control" to "no-store")
        if (rangeHeader.isNullOrBlank()) {
            return HttpResponse(200, contentType, file = file, fileOffset = 0, fileLength = total, headers = baseHeaders)
        }
        val spec = rangeHeader.removePrefix("bytes=").trim().substringBefore(',')
        val dash = spec.indexOf('-')
        if (dash < 0) {
            return HttpResponse(416, "application/json; charset=utf-8", body = errorBody("无效的 Range 请求"), headers = mapOf("Content-Range" to "bytes */$total"))
        }
        val startStr = spec.substring(0, dash).trim()
        val endStr = spec.substring(dash + 1).trim()
        var start: Long
        var end: Long
        try {
            if (startStr.isEmpty()) {
                // suffix range: last N bytes
                val suffix = endStr.toLongOrNull() ?: return HttpResponse(416, "application/json; charset=utf-8", body = errorBody("无效的 Range 请求"))
                if (suffix <= 0) {
                    return HttpResponse(416, "application/json; charset=utf-8", body = errorBody("无效的 Range 请求"), headers = mapOf("Content-Range" to "bytes */$total"))
                }
                start = (total - suffix).coerceAtLeast(0)
                end = total - 1
            } else {
                start = startStr.toLongOrNull() ?: return HttpResponse(416, "application/json; charset=utf-8", body = errorBody("无效的 Range 请求"))
                end = if (endStr.isEmpty()) total - 1 else (endStr.toLongOrNull() ?: return HttpResponse(416, "application/json; charset=utf-8", body = errorBody("无效的 Range 请求")))
            }
        } catch (e: Exception) {
            return HttpResponse(416, "application/json; charset=utf-8", body = errorBody("无效的 Range 请求"))
        }
        if (start < 0 || start >= total || end < start) {
            return HttpResponse(416, "application/json; charset=utf-8", body = errorBody("请求范围超出文件大小"), headers = mapOf("Content-Range" to "bytes */$total"))
        }
        end = minOf(end, total - 1)
        val len = end - start + 1
        return HttpResponse(
            206,
            contentType,
            file = file,
            fileOffset = start,
            fileLength = len,
            headers = baseHeaders + mapOf("Content-Range" to "bytes $start-$end/$total"),
        )
    }

    private fun errorBody(message: String, code: String? = null): ByteArray {
        val sb = StringBuilder("{\"ok\":false,\"error\":").append(jsonQuote(message))
        if (code != null) sb.append(",\"code\":").append(jsonQuote(code))
        sb.append('}')
        return sb.toString().toByteArray(Charsets.UTF_8)
    }
}

object Query {
    fun parse(raw: String): Map<String, String> {
        if (raw.isEmpty()) return emptyMap()
        val out = LinkedHashMap<String, String>()
        for (pair in raw.split('&')) {
            if (pair.isEmpty()) continue
            val idx = pair.indexOf('=')
            val k = if (idx >= 0) pair.substring(0, idx) else pair
            val v = if (idx >= 0) pair.substring(idx + 1) else ""
            try {
                out[URLDecoder.decode(k, "UTF-8")] = URLDecoder.decode(v, "UTF-8")
            } catch (e: Exception) {
                out[k] = v
            }
        }
        return out
    }
}
