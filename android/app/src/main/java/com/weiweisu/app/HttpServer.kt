package com.weiweisu.app

import android.util.Log
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URLDecoder
import java.util.concurrent.Executors
import java.util.concurrent.ThreadFactory
import java.util.concurrent.atomic.AtomicInteger

/**
 * Tiny loopback-only HTTP/1.1 server.
 *
 * - Binds to 127.0.0.1 only, random port by default (or a preferred debug port).
 * - One thread per connection from a fixed pool; responses always close the socket.
 * - Handles GET/HEAD/POST/OPTIONS, Content-Length and chunked request bodies,
 *   single-range responses via [Responses.file].
 */
class HttpServer(private val handler: (HttpRequest) -> HttpResponse) {
    private val tag = "WeiweiSub/HTTP"
    @Volatile private var serverSocket: ServerSocket? = null
    @Volatile private var running = false
    @Volatile var port: Int = 0
        private set
    private var acceptThread: Thread? = null

    private val counter = AtomicInteger(0)
    private val threadFactory = ThreadFactory { r ->
        Thread(r, "weiwei-http-${counter.incrementAndGet()}").apply { isDaemon = true }
    }
    private val executor = Executors.newFixedThreadPool(16, threadFactory)

    @Synchronized
    fun start(preferredPort: Int = 0): Int {
        if (running) return port
        val loopback = InetAddress.getByName("127.0.0.1")
        var ss = ServerSocket()
        ss.reuseAddress = true
        try {
            ss.bind(InetSocketAddress(loopback, preferredPort), 64)
        } catch (e: Exception) {
            if (preferredPort != 0) {
                Log.w(tag, "preferred port $preferredPort unavailable: ${e.message}; using a random port")
                try {
                    ss.close()
                } catch (_: Exception) {
                }
                ss = ServerSocket()
                ss.reuseAddress = true
                ss.bind(InetSocketAddress(loopback, 0), 64)
            } else {
                throw e
            }
        }
        serverSocket = ss
        port = ss.localPort
        running = true
        acceptThread = Thread({ acceptLoop(ss) }, "weiwei-http-accept").apply {
            isDaemon = true
            start()
        }
        Log.i(tag, "listening on http://127.0.0.1:$port")
        return port
    }

    @Synchronized
    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        acceptThread?.interrupt()
        acceptThread = null
        executor.shutdownNow()
        Log.i(tag, "stopped")
    }

    private fun acceptLoop(ss: ServerSocket) {
        while (running) {
            val socket = try {
                ss.accept()
            } catch (e: Exception) {
                if (running) Log.w(tag, "accept: ${e.message}")
                break
            }
            try {
                executor.execute { handle(socket) }
            } catch (e: Exception) {
                try {
                    socket.close()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun handle(socket: Socket) {
        try {
            socket.soTimeout = 30_000
            socket.tcpNoDelay = true
            socket.use { s ->
                val input = BufferedInputStream(s.getInputStream(), 16 * 1024)
                val output = BufferedOutputStream(s.getOutputStream(), 32 * 1024)
                val req = try {
                    readRequest(input)
                } catch (e: Exception) {
                    Log.w(tag, "bad request: ${e.message}")
                    Responses.error(400, "请求格式错误").writeTo(output)
                    return
                }
                if (req == null) return
                if (req.method == "OPTIONS") {
                    HttpResponse(204, "text/plain", headers = mapOf("Allow" to "GET, HEAD, POST, OPTIONS")).writeTo(output, true)
                    return
                }
                if (req.method != "GET" && req.method != "HEAD" && req.method != "POST") {
                    Responses.error(405, "不支持的请求方法", "method_not_allowed").writeTo(output)
                    return
                }
                val resp: HttpResponse = try {
                    handler(req)
                } catch (e: Throwable) {
                    Log.e(tag, "handler failed for ${req.method} ${req.rawTarget.take(160)}", e)
                    Responses.error(500, "服务器内部错误：${JsonUtil.errorMessage(e)}", "internal")
                }
                resp.writeTo(output, headOnly = req.method == "HEAD")
                if (req.path.startsWith("/api/") || req.path == "/media") {
                    Log.i(tag, "${req.method} ${req.rawTarget.take(160)} -> ${resp.status}")
                }
            }
        } catch (e: SocketTimeoutException) {
            // idle client; drop silently
        } catch (e: IOException) {
            // client went away (e.g. video seek aborted the connection); normal
        } catch (e: Throwable) {
            Log.e(tag, "connection error", e)
        }
    }

    private fun readRequest(input: InputStream): HttpRequest? {
        val requestLine = readLine(input, 16 * 1024) ?: return null
        if (requestLine.isBlank()) return null
        val parts = requestLine.trim().split(' ')
        if (parts.size < 2) throw IOException("malformed request line")
        val method = parts[0].uppercase()
        val target = parts[1]
        val qIdx = target.indexOf('?')
        val rawPath = if (qIdx >= 0) target.substring(0, qIdx) else target
        val rawQuery = if (qIdx >= 0) target.substring(qIdx + 1) else ""
        val path = try {
            URLDecoder.decode(rawPath, "UTF-8")
        } catch (e: Exception) {
            rawPath
        }
        val query = Query.parse(rawQuery)

        val headers = LinkedHashMap<String, String>()
        var headerCount = 0
        while (true) {
            val line = readLine(input, 32 * 1024) ?: break
            if (line.isEmpty()) break
            if (++headerCount > 100) throw IOException("too many headers")
            val colon = line.indexOf(':')
            if (colon <= 0) continue
            val name = line.substring(0, colon).trim().lowercase()
            val value = line.substring(colon + 1).trim()
            headers[name] = value
        }

        val body = when {
            headers["transfer-encoding"]?.contains("chunked", ignoreCase = true) == true -> readChunkedBody(input)
            headers.containsKey("content-length") -> {
                val len = headers["content-length"]?.trim()?.toLongOrNull() ?: 0L
                if (len < 0 || len > 64L * 1024 * 1024) throw IOException("body too large")
                readN(input, len.toInt())
            }
            else -> ByteArray(0)
        }
        return HttpRequest(method, target, path, query, headers, body)
    }

    private fun readLine(input: InputStream, max: Int): String? {
        val buf = ByteArrayOutputStream(256)
        var any = false
        while (true) {
            val c = input.read()
            if (c < 0) {
                if (!any) return null
                break
            }
            any = true
            if (c == '\n'.code) break
            if (buf.size() >= max) throw IOException("line too long")
            buf.write(c)
        }
        val bytes = buf.toByteArray()
        var len = bytes.size
        if (len > 0 && bytes[len - 1] == '\r'.code.toByte()) len--
        return String(bytes, 0, len, Charsets.ISO_8859_1)
    }

    private fun readN(input: InputStream, n: Int): ByteArray {
        val out = ByteArray(n)
        var off = 0
        while (off < n) {
            val r = input.read(out, off, n - off)
            if (r < 0) throw IOException("unexpected end of body")
            off += r
        }
        return out
    }

    private fun readChunkedBody(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        while (true) {
            val line = readLine(input, 1024) ?: break
            val size = line.substringBefore(';').trim().toIntOrNull(16) ?: throw IOException("bad chunk size")
            if (size == 0) {
                // consume trailer lines
                while (true) {
                    val t = readLine(input, 4096) ?: break
                    if (t.isEmpty()) break
                }
                break
            }
            if (out.size() + size > 64 * 1024 * 1024) throw IOException("body too large")
            out.write(readN(input, size))
            readLine(input, 16) // trailing CRLF
        }
        return out.toByteArray()
    }
}
