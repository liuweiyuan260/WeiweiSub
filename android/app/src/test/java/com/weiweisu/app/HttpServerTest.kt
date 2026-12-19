package com.weiweisu.app

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.net.HttpURLConnection
import java.net.Socket
import java.net.URL
import java.nio.file.Files
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Exercises the loopback HTTP server (the exact code the WebView and API clients talk to)
 * without an Android device: request parsing, JSON responses, POST bodies, Range/206
 * streaming, 416 handling, HEAD and concurrent requests. `android.util.Log` is a stub
 * (unitTests.isReturnDefaultValues = true), everything else is plain JVM.
 */
class HttpServerTest {
    private lateinit var server: HttpServer
    private lateinit var tmp: File
    private var port: Int = 0

    private fun json(vararg pairs: Pair<String, String>): HttpResponse {
        val body = "{" + pairs.joinToString(",") { "\"${it.first}\":\"${it.second.replace("\\", "\\\\").replace("\"", "\\\"")}\"" } + "}"
        return HttpResponse(200, "application/json; charset=utf-8", body = body.toByteArray(Charsets.UTF_8))
    }

    @Before
    fun setUp() {
        tmp = Files.createTempFile("weiwei-range", ".mp4").toFile()
        tmp.writeBytes(ByteArray(1000) { (it % 251).toByte() })
        server = HttpServer { req ->
            when (req.path) {
                "/api/echo" -> json(
                    "method" to req.method,
                    "path" to req.path,
                    "q" to (req.queryParam("q") ?: ""),
                    "body" to req.bodyText,
                )
                "/api/text" -> Responses.text("hello 世界")
                "/api/error" -> Responses.error(400, "参数错误", "bad_request")
                "/api/range" -> Responses.file(tmp, req.header("range"), "video/mp4")
                "/media" -> Responses.file(tmp, req.header("range"), Mime.forName("clip.mp4"))
                "/api/unknown" -> Responses.error(404, "未知接口", "not_found")
                else -> Responses.error(404, "not found", "not_found")
            }
        }
        port = server.start(0)
    }

    @After
    fun tearDown() {
        server.stop()
        tmp.delete()
    }

    private data class Resp(val code: Int, val headers: Map<String, String>, val body: ByteArray)

    private fun request(
        method: String,
        path: String,
        body: ByteArray? = null,
        headers: Map<String, String> = emptyMap(),
    ): Resp {
        val c = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 5000
        c.readTimeout = 5000
        c.instanceFollowRedirects = false
        for ((k, v) in headers) c.setRequestProperty(k, v)
        if (body != null) {
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body) }
        }
        val code = c.responseCode
        val ins = if (code in 200..299) c.inputStream else c.errorStream
        val bytes = ins?.use { it.readBytes() } ?: ByteArray(0)
        val hdrs = HashMap<String, String>()
        for ((k, v) in c.headerFields) {
            if (k != null) hdrs[k.lowercase()] = v.joinToString(",")
        }
        c.disconnect()
        return Resp(code, hdrs, bytes)
    }

    @Test
    fun getDecodesQueryAndPath() {
        val r = request("GET", "/api/echo?q=%E4%BD%A0%E5%A5%BD%20a%2Bb&x=1")
        assertEquals(200, r.code)
        val body = String(r.body, Charsets.UTF_8)
        assertTrue(body, body.contains("\"method\":\"GET\""))
        assertTrue(body, body.contains("\"path\":\"/api/echo\""))
        assertTrue(body, body.contains("\"q\":\"你好 a+b\""))
        assertTrue(r.headers["content-type"]!!.startsWith("application/json"))
    }

    @Test
    fun postJsonBodyReachesHandler() {
        val payload = "{\"id\":\"c1\",\"text\":\"你好，世界\"}".toByteArray(Charsets.UTF_8)
        val r = request("POST", "/api/echo?q=post", payload)
        assertEquals(200, r.code)
        val body = String(r.body, Charsets.UTF_8)
        assertTrue(body, body.contains("\"method\":\"POST\""))
        assertTrue(body, body.contains("\"q\":\"post\""))
        assertTrue(body, body.contains("\"body\":\"{\\\"id\\\":\\\"c1\\\",\\\"text\\\":\\\"你好，世界\\\"}\""))
    }

    @Test
    fun errorResponseUsesHttpStatusAndJsonContract() {
        val r = request("GET", "/api/error")
        assertEquals(400, r.code)
        val body = String(r.body, Charsets.UTF_8)
        assertTrue(body, body.contains("\"ok\":false"))
        assertTrue(body, body.contains("\"error\":\"参数错误\""))
        assertTrue(body, body.contains("\"code\":\"bad_request\""))
    }

    @Test
    fun unknownPathCanReturn404Json() {
        val r = request("GET", "/api/unknown")
        assertEquals(404, r.code)
        assertTrue(String(r.body, Charsets.UTF_8).contains("\"code\":\"not_found\""))
    }

    @Test
    fun fullFileGets200WithAcceptRanges() {
        val r = request("GET", "/media")
        assertEquals(200, r.code)
        assertEquals(1000, r.body.size)
        assertEquals("bytes", r.headers["accept-ranges"])
        assertEquals("video/mp4", r.headers["content-type"])
        assertEquals("1000", r.headers["content-length"])
        assertTrue(r.body.contentEquals(tmp.readBytes()))
    }

    @Test
    fun closedRangeGets206WithCorrectSlice() {
        val r = request("GET", "/media", headers = mapOf("Range" to "bytes=100-199"))
        assertEquals(206, r.code)
        assertEquals("bytes 100-199/1000", r.headers["content-range"])
        assertEquals("100", r.headers["content-length"])
        assertEquals("bytes", r.headers["accept-ranges"])
        val all = tmp.readBytes()
        assertTrue(r.body.contentEquals(all.copyOfRange(100, 200)))
    }

    @Test
    fun openEndedRangeGets206ToEnd() {
        val r = request("GET", "/media", headers = mapOf("Range" to "bytes=900-"))
        assertEquals(206, r.code)
        assertEquals("bytes 900-999/1000", r.headers["content-range"])
        assertEquals(100, r.body.size)
        assertTrue(r.body.contentEquals(tmp.readBytes().copyOfRange(900, 1000)))
    }

    @Test
    fun suffixRangeGetsLastBytes() {
        val r = request("GET", "/api/range", headers = mapOf("Range" to "bytes=-50"))
        assertEquals(206, r.code)
        assertEquals("bytes 950-999/1000", r.headers["content-range"])
        assertEquals(50, r.body.size)
        assertTrue(r.body.contentEquals(tmp.readBytes().copyOfRange(950, 1000)))
    }

    @Test
    fun outOfBoundsRangeGets416() {
        val r = request("GET", "/media", headers = mapOf("Range" to "bytes=5000-6000"))
        assertEquals(416, r.code)
        assertEquals("bytes */1000", r.headers["content-range"])
        assertTrue(String(r.body, Charsets.UTF_8).contains("\"ok\":false"))
    }

    @Test
    fun headHasHeadersButNoBody() {
        val r = request("HEAD", "/api/text")
        assertEquals(200, r.code)
        assertEquals(0, r.body.size)
        assertEquals("12", r.headers["content-length"])
        assertEquals("text/plain; charset=utf-8", r.headers["content-type"])
    }

    @Test
    fun concurrentRequestsAllSucceed() {
        val pool = Executors.newFixedThreadPool(12)
        try {
            val futures = (0 until 24).map {
                pool.submit<Resp> { request("GET", "/api/text?n=$it") }
            }
            for (f in futures) {
                val r = f.get(15, TimeUnit.SECONDS)
                assertEquals(200, r.code)
                assertEquals("hello 世界", String(r.body, Charsets.UTF_8))
            }
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun unsupportedMethodIsRejected() {
        // Raw socket: the server only allows GET/HEAD/POST/OPTIONS.
        Socket("127.0.0.1", port).use { s ->
            s.soTimeout = 5000
            s.getOutputStream().write("BREW /api/text HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n".toByteArray())
            s.getOutputStream().flush()
            val text = s.getInputStream().readBytes().toString(Charsets.UTF_8)
            assertTrue(text, text.startsWith("HTTP/1.1 405 "))
            assertTrue(text, text.contains("\"method_not_allowed\""))
        }
    }

    @Test
    fun keepAliveIsClosedAfterResponse() {
        val r = request("GET", "/api/text")
        assertFalse(r.headers.containsKey("connection") && r.headers["connection"] != "close")
    }
}
