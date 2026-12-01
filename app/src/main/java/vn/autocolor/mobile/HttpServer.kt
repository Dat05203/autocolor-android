package vn.autocolor.mobile

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/**
 * Máy chủ HTTP/1.1 tối giản chỉ nghe 127.0.0.1 – thay cho node:http của bản Windows.
 * Mỗi kết nối một yêu cầu (Connection: close). Thân yêu cầu đọc theo luồng (RAW, ảnh xuất vài trăm MB).
 */
class HttpServer(private val handler: (Request, Response) -> Unit) {
    private var socket: ServerSocket? = null
    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "ac-http").apply { isDaemon = true } }
    val port: Int get() = socket?.localPort ?: -1

    fun start(preferred: Int): Int {
        val addr = InetAddress.getByName("127.0.0.1")
        val s = try { ServerSocket(preferred, 64, addr) } catch (e: IOException) { ServerSocket(0, 64, addr) }
        socket = s
        Thread({
            while (!s.isClosed) {
                val c = try { s.accept() } catch (e: IOException) { break }
                pool.execute { serve(c) }
            }
        }, "ac-accept").apply { isDaemon = true }.start()
        return s.localPort
    }

    fun stop() { runCatching { socket?.close() } }

    private fun serve(c: Socket) {
        c.use { sock ->
            try {
                sock.soTimeout = 120_000
                val input = BufferedInputStream(sock.getInputStream(), 1 shl 16)
                val output = BufferedOutputStream(sock.getOutputStream(), 1 shl 16)
                val req = Request.parse(input) ?: return
                val res = Response(output)
                handler(req, res)
                if (!res.sent) res.json(500, JSONObject().put("error", "không có phản hồi"))
                output.flush()
            } catch (e: IOException) {
                // cửa sổ đóng giữa chừng – bỏ qua
            } catch (t: Throwable) {
                AppLog.log("LỖI máy chủ: ${t.stackTraceToString()}")
            }
        }
    }
}

class Request(
    val method: String,
    val path: String,
    val query: Map<String, String>,
    val headers: Map<String, String>,
    val body: InputStream,
    val contentLength: Long,
) {
    fun param(name: String): String? = query[name]

    /** Đọc toàn bộ thân vào bộ nhớ (chỉ cho yêu cầu nhỏ). Vượt giới hạn → lỗi "quá lớn" như bản gốc. */
    fun readBytes(limit: Long): ByteArray {
        if (contentLength > limit) throw IOException("quá lớn")
        val out = ByteArrayOutputStream(if (contentLength in 1..Int.MAX_VALUE) contentLength.toInt() else 8192)
        val buf = ByteArray(1 shl 16)
        var total = 0L
        while (true) {
            val n = body.read(buf)
            if (n < 0) break
            total += n
            if (total > limit) throw IOException("quá lớn")
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    fun readText(limit: Long): String = String(readBytes(limit), Charsets.UTF_8)

    companion object {
        fun parse(input: InputStream): Request? {
            val line = readLine(input) ?: return null
            val parts = line.split(' ')
            if (parts.size < 2) return null
            val method = parts[0]
            val target = parts[1]
            val headers = HashMap<String, String>()
            while (true) {
                val h = readLine(input) ?: break
                if (h.isEmpty()) break
                val i = h.indexOf(':')
                if (i > 0) headers[h.substring(0, i).trim().lowercase()] = h.substring(i + 1).trim()
            }
            val q = target.indexOf('?')
            val path = if (q >= 0) target.substring(0, q) else target
            val query = HashMap<String, String>()
            if (q >= 0) {
                for (kv in target.substring(q + 1).split('&')) {
                    if (kv.isEmpty()) continue
                    val e = kv.indexOf('=')
                    val k = dec(if (e >= 0) kv.substring(0, e) else kv)
                    val v = if (e >= 0) dec(kv.substring(e + 1)) else ""
                    if (!query.containsKey(k)) query[k] = v
                }
            }
            val len = headers["content-length"]?.toLongOrNull() ?: -1L
            val chunked = headers["transfer-encoding"]?.contains("chunked", true) == true
            val body: InputStream = when {
                chunked -> ChunkedInputStream(input)
                len > 0 -> LimitedInputStream(input, len)
                else -> LimitedInputStream(input, 0)
            }
            return Request(method, path, query, headers, body, if (chunked) -1 else maxOf(0, len))
        }

        private fun dec(s: String): String = try { URLDecoder.decode(s, "UTF-8") } catch (e: Exception) { s }

        private fun readLine(input: InputStream): String? {
            val sb = StringBuilder()
            while (true) {
                val c = input.read()
                if (c < 0) return if (sb.isEmpty()) null else sb.toString()
                if (c == '\n'.code) break
                if (c != '\r'.code) sb.append(c.toChar())
                if (sb.length > 65536) throw IOException("dòng tiêu đề quá dài")
            }
            return sb.toString()
        }
    }
}

class Response(private val out: OutputStream) {
    var sent = false
        private set

    private fun head(code: Int, type: String, length: Long, extra: Map<String, String>) {
        check(!sent) { "đã gửi phản hồi" }
        sent = true
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ").append(code).append(' ').append(reason(code)).append("\r\n")
        // Cho phép AI (wasm) chạy nhiều luồng: trang phải được cách ly nguồn gốc (giống bản Windows)
        sb.append("Cross-Origin-Opener-Policy: same-origin\r\n")
        sb.append("Cross-Origin-Embedder-Policy: require-corp\r\n")
        sb.append("Cross-Origin-Resource-Policy: same-origin\r\n")
        sb.append("Cache-Control: no-store\r\n")
        sb.append("Content-Type: ").append(type).append("\r\n")
        if (length >= 0) sb.append("Content-Length: ").append(length).append("\r\n")
        for ((k, v) in extra) sb.append(k).append(": ").append(v).append("\r\n")
        sb.append("Connection: close\r\n\r\n")
        out.write(sb.toString().toByteArray(Charsets.UTF_8))
    }

    fun bytes(code: Int, type: String, data: ByteArray, extra: Map<String, String> = emptyMap()) {
        head(code, type, data.size.toLong(), extra)
        out.write(data)
        out.flush()
    }

    fun json(code: Int, body: Any) {
        val s = when (body) {
            is JSONObject, is JSONArray -> body.toString()
            is String -> body // đã là JSON
            else -> JSONObject.wrap(body).toString()
        }
        bytes(code, "application/json; charset=utf-8", s.toByteArray(Charsets.UTF_8))
    }

    fun text(code: Int, s: String) = bytes(code, "text/plain", s.toByteArray(Charsets.UTF_8))

    fun stream(code: Int, type: String, length: Long, extra: Map<String, String> = emptyMap(), writer: (OutputStream) -> Unit) {
        head(code, type, length, extra)
        writer(out)
        out.flush()
    }

    private fun reason(c: Int) = when (c) {
        200 -> "OK"; 204 -> "No Content"; 400 -> "Bad Request"; 403 -> "Forbidden"; 404 -> "Not Found"
        413 -> "Payload Too Large"; 422 -> "Unprocessable Entity"; 500 -> "Internal Server Error"; else -> "Status"
    }
}

private class LimitedInputStream(private val src: InputStream, private var left: Long) : InputStream() {
    override fun read(): Int {
        if (left <= 0) return -1
        val c = src.read()
        if (c >= 0) left--
        return c
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (left <= 0) return -1
        val n = src.read(b, off, minOf(len.toLong(), left).toInt())
        if (n > 0) left -= n
        return n
    }
}

private class ChunkedInputStream(private val src: InputStream) : InputStream() {
    private var left = 0L
    private var done = false

    private fun nextChunk() {
        if (left > 0 || done) return
        var line = readLine()
        if (line.isEmpty()) line = readLine() // CRLF sau dữ liệu chunk trước
        val size = line.substringBefore(';').trim().toLongOrNull(16) ?: throw IOException("chunk sai")
        if (size == 0L) { done = true; while (readLine().isNotEmpty()) { }; return }
        left = size
    }

    private fun readLine(): String {
        val sb = StringBuilder()
        while (true) {
            val c = src.read()
            if (c < 0 || c == '\n'.code) break
            if (c != '\r'.code) sb.append(c.toChar())
        }
        return sb.toString()
    }

    override fun read(): Int {
        val b = ByteArray(1)
        return if (read(b, 0, 1) < 0) -1 else b[0].toInt() and 0xff
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        nextChunk()
        if (done) return -1
        val n = src.read(b, off, minOf(len.toLong(), left).toInt())
        if (n > 0) left -= n
        return n
    }
}
