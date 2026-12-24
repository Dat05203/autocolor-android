package vn.autocolor.mobile

import android.content.Context
import android.net.Uri
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.net.URLDecoder
import org.json.JSONArray
import org.json.JSONObject

/**
 * Các đường dẫn /api/… của entry.cjs, giữ nguyên tên, tham số và dạng JSON trả về để giao diện gốc chạy không cần sửa.
 * Phần chỉ có trên Windows được thay bằng tương đương trên Android (ghi rõ ở từng mục).
 */
class Api(private val ctx: Context, private val paths: AppPaths, private val host: () -> HostBridge?) {
    private val library = PresetLibrary(paths)
    private val raw = RawService(paths)
    private val faces = FaceService()
    private val media = MediaStoreIO(ctx)
    private val ort = OrtService(ctx)
    private val store = ProjectStore(ctx, paths.projects)

    fun handle(req: Request, res: Response) {
        try {
            route(req, res)
        } catch (t: Throwable) {
            AppLog.log("LỖI ${req.path}: ${t.stackTraceToString()}")
            if (!res.sent) res.json(500, JSONObject().put("error", t.message ?: t.toString()))
        }
    }

    private fun route(req: Request, res: Response) {
        val p = req.path
        when {
            p == "/api/library" -> {
                if (!req.param("refresh").isNullOrEmpty()) library.invalidate()
                res.json(200, library.listJson())
            }
            p.startsWith("/api/preset/") -> {
                val lib = library.get()
                val id = p.substringAfterLast('/').toIntOrNull()
                val item = if (id != null && id in lib.indices) lib[id] else null
                if (item == null) res.json(404, JSONObject().put("error", "không thấy preset"))
                else res.json(200, library.load(item))
            }
            p == "/api/save" && req.method == "POST" -> {
                // Windows: ghi vào thư mục "Xuat anh" / thư mục tự chọn. Android: thư viện ảnh Pictures/AutoColor.
                val ext = when (req.param("ext")) { "png" -> ".png"; "tif" -> ".tif"; else -> ".jpg" }
                val s = media.save(safeName(req.param("name"), "anh"), ext, req.body)
                res.json(200, JSONObject().put("ok", true).put("file", s.folder + "/" + s.name).put("folder", s.folder).put("size", s.size)
                    .put("uri", s.uri.toString())) // thêm cho điện thoại: để "Chia sẻ" ngay sau khi xuất
            }
            // ---- Thêm cho điện thoại ----
            p == "/api/share" && req.method == "POST" -> { // mở bảng chia sẻ của Android cho các ảnh vừa xuất
                val arr = JSONObject(String(req.readBytes(1L shl 20), Charsets.UTF_8)).optJSONArray("uris") ?: JSONArray()
                val uris = (0 until arr.length()).map { arr.getString(it) }.filter { it.startsWith("content://media/") }
                if (uris.isEmpty()) return res.json(400, JSONObject().put("error", "không có ảnh để chia sẻ"))
                val h = host() ?: return res.json(503, JSONObject().put("error", "app đang chạy nền"))
                h.share(uris)
                res.json(200, JSONObject().put("ok", true))
            }
            // ONNX Runtime gốc thay cho onnxruntime-web (mobile/ort-native.mjs gọi tới đây)
            p == "/api/ort/info" || p == "/api/ort/run" -> {
                val asset = ort.assetFor(req.param("model") ?: "") ?: return res.json(400, JSONObject().put("error", "model không hợp lệ"))
                if (p == "/api/ort/info") res.json(200, ort.info(asset))
                else res.bytes(200, "application/octet-stream", ort.run(asset, req.readBytes(64L shl 20)))
            }
            p == "/api/recipes" -> recipeList(res)
            p == "/api/recipe" -> recipe(req, res)
            p == "/api/inbox" -> { // ảnh nhận từ app khác (Chia sẻ → AutoColor / Mở bằng) chờ nạp vào dải ảnh
                val out = JSONArray()
                for (f in Inbox.take()) out.put(JSONObject().put("name", f.name).put("path", f.path).put("mime", f.mime).put("modified", f.modified))
                res.json(200, out)
            }
            p == "/api/save-lut" && req.method == "POST" -> {
                val body = req.readBytes(50L shl 20)
                val f = uniqueFile(paths.myLuts, safeName(req.param("name"), "look"), ".cube")
                f.writeBytes(body)
                library.invalidate()
                res.json(200, JSONObject().put("ok", true).put("file", f.path))
            }
            p == "/api/add-preset" && req.method == "POST" -> addPreset(req, res)
            p == "/api/open-folder" -> {
                if (req.param("which") == "luts") host()?.toast("Preset của bạn được lưu bên trong app (nhóm \"Preset của tôi\").")
                else host()?.openGallery()
                res.json(200, JSONObject().put("ok", true))
            }
            p == "/api/raw" && req.method == "POST" -> decodeRaw(req, res)
            p == "/api/thumb" && req.method == "POST" -> thumb(req, res)
            p == "/api/faces" && req.method == "POST" -> {
                val body = req.readBytes(50L shl 20)
                val r = try { faces.detect(body, req.param("tiles") == "1") } catch (t: Throwable) { AppLog.log("faces: ${t.message}"); null }
                if (r == null) res.json(200, JSONObject().put("faces", JSONObject.NULL))
                else {
                    val (w, h, list) = r
                    val a = JSONArray()
                    for (b in list) a.put(JSONArray().put(b[0].toDouble() / w).put(b[1].toDouble() / h).put(b[2].toDouble() / w).put(b[3].toDouble() / h))
                    res.json(200, JSONObject().put("faces", a))
                }
            }
            p == "/api/output" -> res.json(200, JSONObject().put("dir", media.folderLabel).put("isDefault", true))
            p == "/api/pick-folder" -> {
                host()?.toast("Trên điện thoại ảnh xuất luôn lưu vào ${media.folderLabel}")
                res.json(200, JSONObject().put("picked", false).put("dir", media.folderLabel).put("isDefault", true))
            }
            p == "/api/projects" -> {
                val a = JSONArray()
                for (f in store.list()) a.put(JSONObject().put("name", if (f.name == AUTOSAVE) AUTOSAVE_KEY else f.name.dropLast(5)).put("mtime", f.mtime).put("size", f.size))
                res.json(200, a)
            }
            p == "/api/project" -> project(req, res)
            p == "/api/session" -> session(req, res)
            p == "/api/locate" && req.method == "POST" -> {
                val j = JSONObject(req.readText(10L shl 20))
                val fa = j.optJSONArray("files") ?: JSONArray()
                val files = (0 until fa.length()).map { fa.getJSONObject(it) }.map { it.optString("name") to it.optLong("size") }
                val found = JSONObject()
                for ((k, v) in media.locate(files)) found.put(k, v)
                res.json(200, JSONObject().put("found", found))
            }
            p == "/api/file" -> serveFile(req, res)
            p == "/api/pick-images-folder" -> res.json(200, JSONObject().put("dir", JSONObject.NULL))
            p == "/api/ping" -> res.json(200, JSONObject().put("app", "AutoColor"))
            p == "/api/bye" -> res.json(200, JSONObject().put("ok", true))
            p == "/api/log" && req.method == "POST" -> {
                val msg = req.readText(64L shl 10).replace(Regex("[\\r\\n]+"), " ").take(2000)
                AppLog.log("cửa sổ: $msg")
                res.json(200, JSONObject().put("ok", true))
            }
            p.startsWith("/models/") -> serveAsset(res, "models/" + p.substringAfterLast('/'))
            else -> serveStatic(req, res)
        }
    }

    // ---------------- Preset người dùng thêm ----------------
    private fun addPreset(req: Request, res: Response) {
        val ext = if (req.param("ext") == "cube") ".cube" else ".xmp"
        val text = req.readText(50L shl 20)
        var name = safeName(req.param("name"), "preset")
        if (ext == ".cube") {
            if (!Regex("LUT_3D_SIZE\\s+\\d+", RegexOption.IGNORE_CASE).containsMatchIn(text))
                return res.json(400, JSONObject().put("error", "File .cube không hợp lệ (không có LUT_3D_SIZE)"))
        } else {
            if (!Regex("crs:(PresetType|HasSettings|Exposure2012|ToneCurve|Temperature|Contrast2012|HueAdjustment)").containsMatchIn(text))
                return res.json(400, JSONObject().put("error", "Không phải preset Lightroom (.xmp không có thông số chỉnh màu)"))
            try { Xmp.parseXmp(text) } catch (e: Exception) { return res.json(400, JSONObject().put("error", "Không đọc được preset: " + e.message)) }
            val m = PresetLibrary.NAME_RE.find(text)
            if (m != null && m.groupValues[1].trim().isNotEmpty()) name = m.groupValues[1].trim().replace("&amp;", "&")
        }
        val f = uniqueFile(paths.myLuts, safeName(req.param("name"), "preset"), ext)
        f.writeText(text)
        library.invalidate()
        res.json(200, JSONObject().put("ok", true).put("file", f.path).put("name", name))
    }

    // ---------------- RAW ----------------
    private fun rawExt(req: Request): String {
        val n = req.param("name") ?: ""
        val e = if (n.contains('.')) "." + n.substringAfterLast('.').lowercase() else ""
        return if (Regex("^\\.[a-z0-9]{1,5}$").matches(e)) e else ".raw"
    }

    private fun bodyToTemp(req: Request, ext: String, limit: Long): File {
        val f = raw.tmpFile(ext)
        var total = 0L
        f.outputStream().buffered(1 shl 16).use { out ->
            val buf = ByteArray(1 shl 16)
            while (true) {
                val n = req.body.read(buf); if (n < 0) break
                total += n; if (total > limit) { out.close(); f.delete(); throw IllegalStateException("quá lớn") }
                out.write(buf, 0, n)
            }
        }
        return f
    }

    private fun decodeRaw(req: Request, res: Response) {
        val inFile = bodyToTemp(req, rawExt(req), 1L shl 30)
        try {
            val legacy = req.param("legacy") == "1"
            val med = req.param("med")?.toDoubleOrNull() ?: 0.0
            // maxSide: giới hạn texture GPU do lớp mobile.js gửi kèm (bản Windows không có tham số này → 0 = cỡ gốc)
            val maxSide = (req.param("maxSide")?.toIntOrNull() ?: 0).coerceIn(0, 16384)
            val t0 = System.currentTimeMillis()
            // libflip=1: để LibRaw tự xoay như bản gốc (chỉ dùng khi đối chiếu kết quả)
            when (val out = raw.decode(inFile, rawExt(req), legacy, med, maxSide, req.param("libflip") == "1")) {
                is RawService.Result.Error -> res.json(422, JSONObject().put("error", out.msg))
                is RawService.Result.Encoded -> res.bytes(200, out.type, out.data, mapOf("X-Decoder" to out.via))
                is RawService.Result.Rgba -> try {
                    val h = linkedMapOf("X-Decoder" to out.via, "X-Width" to out.w.toString(), "X-Height" to out.h.toString())
                    h.putAll(out.headers)
                    res.stream(200, "application/x-autocolor-rgba", out.length, h, out.writer)
                    AppLog.log("RAW: tổng ${System.currentTimeMillis() - t0} ms · ${out.w}×${out.h} · ${out.length / 1_048_576} MB")
                } finally { out.cleanup() }
            }
        } finally { inFile.delete() }
    }

    private fun thumb(req: Request, res: Response) {
        val inFile = bodyToTemp(req, rawExt(req), 1L shl 30)
        try {
            val t = raw.extractPreview(inFile)
            if (t == null) res.json(404, JSONObject().put("error", "không có ảnh xem trước"))
            else res.bytes(200, t.first, t.second)
        } finally { inFile.delete() }
    }

    // ---------------- Dự án ----------------
    private fun projName(name: String?) = if (name.isNullOrEmpty() || name == AUTOSAVE_KEY) AUTOSAVE else safeName(name, "du-an") + ".json"

    private fun project(req: Request, res: Response) {
        val name = projName(req.param("name"))
        if (req.method == "POST") {
            val body = req.readBytes(200L shl 20)
            JSONObject(String(body, Charsets.UTF_8)) // chỉ ghi khi dữ liệu hợp lệ
            val warn = store.write(name, body)
            return res.json(200, JSONObject().put("ok", true).put("file", name).apply { if (warn != null) put("warn", warn) })
        }
        if (!req.param("open").isNullOrEmpty()) {
            val u = store.folderUri
            if (u != null) host()?.openFolder(u, store.label ?: "") else host()?.toast("Dự án được lưu bên trong app – mở bằng nút Mở dự án.")
            return res.json(200, JSONObject().put("ok", true))
        }
        res.json(200, store.read(name) ?: return res.json(404, JSONObject().put("error", "không có dự án")))
    }

    /** Nơi lưu phiên (thêm cho điện thoại): xem / chọn thư mục / về mặc định / bật tắt tự lưu. */
    private fun session(req: Request, res: Response) {
        if (req.method == "POST") {
            if (req.param("reset") == "1") store.reset()
            req.param("autosave")?.let { store.autosave = it == "1" }
            if (req.param("pick") == "1") (host() ?: return res.json(503, JSONObject().put("error", "app đang chạy nền"))).pickFolder { store.use(it) }
        }
        res.json(200, JSONObject().put("folder", store.label ?: JSONObject.NULL).put("reachable", store.reachable()).put("autosave", store.autosave))
    }

    // ---------------- "Công thức" (thêm cho điện thoại) ----------------
    // Mỗi công thức là 1 file JSON trong files/Cong thuc: { id, name, created, kind, thumb, summary, settings, ref }.
    private fun recipeFile(id: String?): File? = id?.takeIf { RECIPE_ID.matches(it) }?.let { File(paths.recipes, "$it.json") }

    private fun recipeList(res: Response) {
        val out = JSONArray()
        val files = paths.recipes.listFiles { f -> f.name.endsWith(".json") }?.sortedByDescending { it.lastModified() } ?: emptyList()
        for (f in files) runCatching {
            val j = JSONObject(f.readText())
            j.remove("settings"); j.remove("ref") // danh sách chỉ cần tên, ảnh nhỏ, tóm tắt
            out.put(j)
        }.onFailure { AppLog.log("công thức hỏng ${f.name}: ${it.message}") }
        res.json(200, out)
    }

    private fun recipe(req: Request, res: Response) {
        val f = recipeFile(req.param("id"))
        when {
            req.method == "POST" && req.param("delete") == "1" -> {
                if (f == null) return res.json(400, JSONObject().put("error", "id không hợp lệ"))
                f.delete(); res.json(200, JSONObject().put("ok", true))
            }
            req.method == "POST" -> {
                val text = String(req.readBytes(8L shl 20), Charsets.UTF_8)
                val j = try { JSONObject(text) } catch (e: Exception) { return res.json(400, JSONObject().put("error", "JSON không hợp lệ")) }
                val file = recipeFile(j.optString("id")) ?: return res.json(400, JSONObject().put("error", "id không hợp lệ"))
                val tmp = File(file.path + ".tmp")
                tmp.writeText(text); if (!tmp.renameTo(file)) { file.delete(); tmp.renameTo(file) } // ghi trọn rồi mới thay
                res.json(200, JSONObject().put("ok", true))
            }
            f == null || !f.isFile -> res.json(404, JSONObject().put("error", "không có công thức"))
            else -> res.bytes(200, MIME.getValue(".json"), f.readBytes())
        }
    }

    // ---------------- Đọc ảnh gốc theo đường dẫn ----------------
    private fun serveFile(req: Request, res: Response) {
        val f = req.param("path") ?: ""
        if (f.startsWith("content://")) {
            val o = try { media.open(Uri.parse(f)) } catch (e: Exception) { null }
                ?: return res.json(404, JSONObject().put("error", "không thấy file"))
            val (name, size, input) = o
            input.use {
                if (!IMAGE_FILE.containsMatchIn(name)) return res.json(403, JSONObject().put("error", "không hỗ trợ"))
                res.stream(200, "application/octet-stream", size) { out -> input.copyTo(out, 1 shl 16) }
            }
            return
        }
        if (!IMAGE_FILE.containsMatchIn(f)) return res.json(403, JSONObject().put("error", "không hỗ trợ"))
        val file = File(f)
        if (!file.isFile) return res.json(404, JSONObject().put("error", "không thấy file"))
        file.inputStream().use { input -> res.stream(200, "application/octet-stream", file.length()) { out -> input.copyTo(out, 1 shl 16) } }
    }

    // ---------------- Tệp tĩnh (giao diện gốc nằm trong APK: assets/public) ----------------
    private fun serveStatic(req: Request, res: Response) {
        val rel = try { URLDecoder.decode(if (req.path == "/") "/index.html" else req.path, "UTF-8") } catch (e: Exception) { req.path }
        if (rel.split('/', '\\').any { it == ".." }) return res.text(403, "forbidden")
        if (rel.startsWith("/mobile/")) return serveAsset(res, rel.removePrefix("/"))
        // bộ xuất: lớp bọc cho điện thoại (cắt khung, cỡ nền tảng, watermark…) → bản gốc nằm ở /js/exporter.orig.mjs
        if (rel == "/js/exporter.mjs") return serveAsset(res, "mobile/exporter.mjs")
        if (rel == "/js/exporter.orig.mjs") return serveAsset(res, "public/js/exporter.mjs")
        // onnxruntime-web → lớp thay thế gọi ONNX Runtime gốc; bản gốc vẫn ở ort.webgpu.orig.mjs để dự phòng
        if (rel == "/vendor/ort/ort.webgpu.min.mjs") return serveAsset(res, "mobile/ort-native.mjs")
        if (rel == "/vendor/ort/ort.webgpu.orig.mjs") return serveAsset(res, "public/vendor/ort/ort.webgpu.min.mjs")
        // bộ dựng hình: lớp bọc thêm chỉnh theo vùng + xóa phông; MediaPipe: ép tách người chạy CPU
        if (rel == "/js/gl.mjs") return serveAsset(res, "mobile/gl-mask.mjs")
        if (rel == "/js/gl.orig.mjs") return serveAsset(res, "public/js/gl.mjs")
        if (rel == "/vendor/mediapipe/vision_bundle.mjs") return serveAsset(res, "mobile/mp-vision.mjs")
        if (rel == "/vendor/mediapipe/vision_bundle.orig.mjs") return serveAsset(res, "public/vendor/mediapipe/vision_bundle.mjs")
        // app.mjs gốc + đoạn cầu nối (mobile/app-bridge.js) nối vào cuối: đưa ra các hàm lưu / áp thông số cho "Công thức"
        if (rel == "/js/app.mjs") {
            val src = ctx.assets.open("public/js/app.mjs").use { String(it.readBytes(), Charsets.UTF_8) }
            val bridge = ctx.assets.open("mobile/app-bridge.js").use { String(it.readBytes(), Charsets.UTF_8) }
            return res.bytes(200, MIME.getValue(".mjs"), (src + "\n" + bridge).toByteArray(Charsets.UTF_8))
        }
        if (rel == "/index.html") {
            val html = ctx.assets.open("public/index.html").use { String(it.readBytes(), Charsets.UTF_8) }
            return res.bytes(200, MIME.getValue(".html"), MobileShell.inject(html, totalRamMb()).toByteArray(Charsets.UTF_8))
        }
        serveAsset(res, "public$rel")
    }

    private fun serveAsset(res: Response, path: String) {
        val type = MIME[path.substringAfterLast('/').let { n -> if (n.contains('.')) "." + n.substringAfterLast('.').lowercase() else "" }]
            ?: "application/octet-stream"
        // file không nén trong APK: biết trước dung lượng → gửi theo luồng (model 200 MB không phải nạp vào RAM)
        val len = try { ctx.assets.openFd(path).use { it.length } } catch (e: Exception) { -1L }
        val input: InputStream = try { ctx.assets.open(path) } catch (e: FileNotFoundException) {
            return res.text(404, "not found")
        }
        input.use {
            if (len >= 0) res.stream(200, type, len) { out -> input.copyTo(out, 1 shl 16) }
            else res.bytes(200, type, input.readBytes())
        }
    }

    /** RAM thật của máy (MB, phần hệ thống nhìn thấy: máy 4 GB ≈ 3700, máy 6 GB ≈ 5600). */
    private fun totalRamMb(): Long {
        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
        return android.app.ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }.totalMem / 1_048_576
    }

    companion object {
        private const val AUTOSAVE_KEY = "__autosave"
        private const val AUTOSAVE = ProjectStore.AUTOSAVE
        private val RECIPE_ID = Regex("^[a-z0-9-]{1,40}$")
        private val IMAGE_FILE = Regex("\\.(jpe?g|png|webp|bmp|gif|avif|tiff?|heic|heif|hif|3fr|ari|arw|bay|cap|cr2|cr3|crw|dcr|dcs|dng|drf|eip|erf|fff|gpr|iiq|k25|kdc|mdc|mef|mos|mrw|nef|nrw|orf|ori|pef|ptx|pxn|raf|raw|rw2|rwl|rwz|sr2|srf|srw|sti|x3f)$", RegexOption.IGNORE_CASE)
        private val MIME = mapOf(
            ".html" to "text/html; charset=utf-8", ".js" to "text/javascript; charset=utf-8", ".mjs" to "text/javascript; charset=utf-8",
            ".css" to "text/css; charset=utf-8", ".svg" to "image/svg+xml", ".png" to "image/png", ".jpg" to "image/jpeg",
            ".ico" to "image/x-icon", ".wasm" to "application/wasm", ".txt" to "text/plain; charset=utf-8",
            ".json" to "application/json; charset=utf-8",
        )

        fun safeName(name: String?, fallback: String): String {
            val n = (name ?: "").replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]"), "_").trim().take(120)
            return n.ifEmpty { fallback }
        }

        fun uniqueFile(dir: File, base: String, ext: String): File {
            var f = File(dir, base + ext); var i = 1
            while (f.exists()) f = File(dir, "$base (${i++})$ext")
            return f
        }
    }
}

/** Chèn lớp giao diện điện thoại vào index.html lúc phục vụ (file gốc trong APK giữ nguyên). */
object MobileShell {
    /** ramMb: navigator.deviceMemory của WebView làm tròn máy 6 GB xuống 4 nên không phân biệt được với máy 4 GB → đưa số thật vào trang. */
    fun inject(html: String, ramMb: Long): String {
        var h = html.replace(
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover\">"
        )
        val tag = "<link rel=\"stylesheet\" href=\"style.css\">"
        val add = "$tag\n<script>window.__acRamMb=$ramMb</script>\n<link rel=\"stylesheet\" href=\"/mobile/mobile.css\">\n<script src=\"/mobile/mobile.js\"></script>\n<script src=\"/mobile/export-ui.js\"></script>\n<script src=\"/mobile/ai-suggest.js\"></script>\n<script src=\"/mobile/recipes.js\"></script>\n<script src=\"/mobile/presets-fav.js\"></script>\n<script src=\"/mobile/mask.js\"></script>\n<script src=\"/mobile/session.js\"></script>"
        h = if (h.contains(tag)) h.replace(tag, add) else h.replace("</head>", "$add\n</head>")
        return h
    }
}
