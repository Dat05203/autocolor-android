package vn.autocolor.mobile

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.json.JSONObject

/**
 * Nơi lưu dự án + phiên tự lưu. Mặc định: files/Du an (riêng của app, gỡ app là mất).
 * Người dùng có thể chọn một thư mục trên máy (Storage Access Framework): file .json nằm ở đó, còn nguyên khi gỡ app.
 *  - Phiên tự lưu luôn có thêm một bản trong app; lúc đọc lấy bản mới hơn.
 *  - Ghi ra thư mục đã chọn không phải thao tác trọn vẹn (app có thể bị tắt giữa chừng) → trước khi ghi giữ một bản trong app
 *    (files/Du an/cho-ghi), lúc đọc gặp file hỏng thì dùng bản đó. Không ghi được ra thư mục → lưu trong app và báo lại.
 */
class ProjectStore(private val ctx: Context, private val dir: File) {
    class Item(val name: String, val mtime: Long, val size: Long)
    private class Doc(val uri: Uri, val mtime: Long, val size: Long)

    private val prefs = ctx.getSharedPreferences("phien", Context.MODE_PRIVATE)
    private val pending = File(dir, "cho-ghi").apply { mkdirs() }
    private var docs: HashMap<String, Doc>? = null

    var autosave: Boolean
        get() = prefs.getBoolean("autosave", true)
        set(v) { prefs.edit().putBoolean("autosave", v).apply() }

    private val tree: Uri? get() = prefs.getString("tree", null)?.let(Uri::parse)
    val folderUri: Uri? get() = tree?.let { DocumentsContract.buildDocumentUriUsingTree(it, DocumentsContract.getTreeDocumentId(it)) }

    /** "primary:DCIM/AutoColor" → "Bộ nhớ trong/DCIM/AutoColor" */
    val label: String? get() = tree?.let {
        val id = DocumentsContract.getTreeDocumentId(it)
        when {
            id == "downloads" -> "Bộ nhớ trong/Download" // chọn qua mục Downloads của trình chọn thư mục
            id.startsWith("primary:") -> "Bộ nhớ trong/" + id.substringAfter(':')
            else -> id.replace(":", "/")
        }
    }

    @Synchronized fun reachable(): Boolean = tree == null || runCatching { docs = null; scan(); true }.getOrDefault(false)

    /** Dùng thư mục vừa chọn: chép các dự án đang có trong app sang (không đè file trùng tên). Trả số file đã chép. */
    @Synchronized
    fun use(uri: Uri): Int {
        val rw = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        ctx.contentResolver.takePersistableUriPermission(uri, rw)
        val old = tree
        prefs.edit().putString("tree", uri.toString()).apply(); docs = null
        try {
            val there = scan()
            // Thư mục có sẵn phiên tự lưu (máy khác, hoặc trước khi cài lại): giữ thành dự án riêng, kẻo 4 giây sau bị ghi đè
            if (there.containsKey(AUTOSAVE)) valid(readDoc(AUTOSAVE))?.let { d ->
                if (d != valid(readFile(File(dir, AUTOSAVE)))) {
                    val t = JSONObject(d).optLong("savedAt", System.currentTimeMillis())
                    val n = "Phien cu " + SimpleDateFormat("dd-MM-yyyy HH'h'mm", Locale.US).format(Date(t)) + ".json"
                    if (!scan().containsKey(n)) writeDoc(n, d.toByteArray())
                }
            }
            var n = 0
            for (f in internal()) if (f.name != AUTOSAVE && !scan().containsKey(f.name)) { writeDoc(f.name, f.readBytes()); n++ }
            if (old != null && old != uri) runCatching { ctx.contentResolver.releasePersistableUriPermission(old, rw) }
            return n
        } catch (t: Throwable) {
            prefs.edit().putString("tree", old?.toString()).apply(); docs = null
            throw t
        }
    }

    /** Về lưu trong app. File trong thư mục cũ giữ nguyên, không xóa. */
    @Synchronized
    fun reset() {
        tree?.let { runCatching { ctx.contentResolver.releasePersistableUriPermission(it, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } }
        prefs.edit().remove("tree").apply(); docs = null
    }

    @Synchronized
    fun list(): List<Item> {
        val out = HashMap<String, Item>()
        for (f in internal()) out[f.name] = Item(f.name, f.lastModified(), f.length())
        if (tree != null) runCatching {
            docs = null // file có thể vừa bị thêm / xóa bằng app khác
            for ((n, d) in scan()) if (n.endsWith(".json") && (out[n]?.mtime ?: 0) <= d.mtime) out[n] = Item(n, d.mtime, d.size)
        }.onFailure { AppLog.log("nơi lưu phiên: không đọc được thư mục: ${it.message}") }
        return out.values.sortedByDescending { it.mtime }
    }

    /** null = đã ghi đúng chỗ; khác null = lời báo (đã lưu tạm trong app). */
    @Synchronized
    fun write(name: String, body: ByteArray): String? {
        if (name == AUTOSAVE && !autosave) return null
        if (tree == null) { writeFile(File(dir, name), body); return null }
        if (name == AUTOSAVE) writeFile(File(dir, name), body) else writeFile(File(pending, name), body)
        return try {
            writeDoc(name, body)
            if (name != AUTOSAVE) File(dir, name).takeIf { it.isFile }?.let { it.renameTo(File(pending, name + ".trong-app")) } // bản cũ trong app: tránh hiện 2 lần
            null
        } catch (t: Throwable) {
            docs = null
            AppLog.log("nơi lưu phiên: ghi $name lỗi: ${t.message}")
            if (name != AUTOSAVE) writeFile(File(dir, name), body)
            "Không ghi được vào thư mục đã chọn, đã lưu tạm trong app. Hãy chọn lại Nơi lưu phiên."
        }
    }

    @Synchronized
    fun read(name: String): String? {
        val inApp = valid(readFile(File(dir, name))) ?: valid(readFile(File(dir, "$name.bak")))
        if (tree == null) return inApp
        val out = valid(runCatching { readDoc(name) }.getOrNull()) ?: valid(readFile(File(pending, name)))
        if (out == null || inApp == null) return out ?: inApp
        return if (JSONObject(inApp).optLong("savedAt") > JSONObject(out).optLong("savedAt")) inApp else out
    }

    // ---- Trong app ----
    private fun internal() = (dir.listFiles() ?: emptyArray()).filter { it.isFile && it.name.endsWith(".json") }
    private fun readFile(f: File): String? = if (f.isFile) runCatching { f.readText() }.getOrNull() else null
    private fun valid(s: String?): String? = s?.takeIf { runCatching { JSONObject(it) }.isSuccess }
    private fun writeFile(file: File, body: ByteArray) {
        val tmp = File(file.path + ".tmp"); tmp.writeBytes(body)
        if (file.exists()) runCatching { file.copyTo(File(file.path + ".bak"), overwrite = true) }
        if (!tmp.renameTo(file)) { file.delete(); tmp.renameTo(file) }
    }

    // ---- Thư mục đã chọn ----
    private fun scan(): HashMap<String, Doc> {
        docs?.let { return it }
        val t = tree ?: throw IllegalStateException("chưa chọn thư mục")
        val kids = DocumentsContract.buildChildDocumentsUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)); val m = HashMap<String, Doc>()
        (ctx.contentResolver.query(kids, arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_LAST_MODIFIED, Document.COLUMN_SIZE, Document.COLUMN_MIME_TYPE), null, null, null)
            ?: throw IllegalStateException("thư mục không còn")).use { c ->
            while (c.moveToNext()) if (c.getString(4) != Document.MIME_TYPE_DIR) m[c.getString(1) ?: continue] = Doc(DocumentsContract.buildDocumentUriUsingTree(t, c.getString(0)), c.getLong(2), c.getLong(3))
        }
        docs = m; return m
    }
    private fun readDoc(name: String): String? {
        docs = null // người dùng có thể vừa chép / xóa file bằng app khác
        val d = scan()[name] ?: return null
        return ctx.contentResolver.openInputStream(d.uri)?.use { String(it.readBytes(), Charsets.UTF_8) }
    }
    private fun writeDoc(name: String, body: ByteArray) {
        fun put(u: Uri) = (ctx.contentResolver.openOutputStream(u, "wt") ?: throw IllegalStateException("không mở được file")).use { it.write(body) }
        val known = scan()[name]?.uri
        val uri = if (known != null && runCatching { put(known) }.isSuccess) known else {
            docs = null
            val u = scan()[name]?.uri ?: DocumentsContract.createDocument(ctx.contentResolver, folderUri!!, "application/json", name) ?: throw IllegalStateException("không tạo được file")
            put(u); u
        }
        scan()[name] = Doc(uri, System.currentTimeMillis(), body.size.toLong())
    }

    companion object { const val AUTOSAVE = "_tu-dong-luu.json" }
}
