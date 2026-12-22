package vn.autocolor.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import java.io.File
import java.lang.ref.WeakReference
import kotlin.concurrent.thread

/** Máy chủ cục bộ dùng chung cho cả tiến trình (thay AutoColor.exe chạy Node). */
object AppServer {
    private var server: HttpServer? = null
    private var hostRef: WeakReference<HostBridge>? = null
    var port = -1
        private set

    @Synchronized
    fun start(ctx: Context): Int {
        server?.let { return port }
        val app = ctx.applicationContext
        val paths = AppPaths(app)
        AppLog.init(paths.log)
        thread(name = "ac-presets") { PresetInstaller.ensure(app, paths); runCatching { Inbox.dir(app) } }
        val api = Api(app, paths) { hostRef?.get() }
        val s = HttpServer(api::handle)
        port = s.start(PREFERRED_PORT)
        server = s
        AppLog.log("AutoColor đang chạy tại http://localhost:$port · LibRaw: ${if (NativeRaw.available) "có" else "không"}")
        return port
    }

    fun attach(h: HostBridge) { hostRef = WeakReference(h) }

    // Giữ cổng cố định: dữ liệu trang (tùy chọn xuất ảnh…) gắn với địa chỉ http://localhost:5178
    private const val PREFERRED_PORT = 5178
}

class MainActivity : Activity(), HostBridge {
    private lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var folderUse: ((Uri) -> Int)? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val port = AppServer.start(this)
        AppServer.attach(this)
        WebView.setWebContentsDebuggingEnabled(true) // gỡ lỗi qua chrome://inspect khi cắm cáp
        web = WebView(this)
        web.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        setContentView(web)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = true
            cacheMode = WebSettings.LOAD_NO_CACHE
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = false
            textZoom = 100
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                val accept = params.acceptTypes.joinToString(",")
                val multiple = params.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    // RAW (.arw, .cr3…) thường không mang MIME image/*: cho chọn mọi file, ưu tiên ảnh
                    type = "*/*"
                    if (accept.contains("image")) putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "application/octet-stream"))
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
                }
                return try { startActivityForResult(i, REQ_FILES); true } catch (e: ActivityNotFoundException) { fileCallback = null; false }
            }

            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) AppLog.log("console: ${m.message()} @${m.sourceId()}:${m.lineNumber()}")
                return true
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest): Boolean {
                val host = r.url.host ?: return false
                if (host == "localhost" || host == "127.0.0.1") return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, r.url)) } // liên kết ngoài: mở trình duyệt
                return true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // Hết RAM khi xử lý ảnh quá lớn: dựng lại cửa sổ (phiên làm việc đã được tự lưu)
                AppLog.log("WebView renderer dừng (crash=${detail.didCrash()}) → mở lại")
                (web.parent as? ViewGroup)?.removeView(web)
                web.destroy()
                recreate()
                return true
            }
        }
        if (savedInstanceState == null || web.url == null) web.loadUrl("http://localhost:$port/")
        askMediaPermission()
        if (savedInstanceState == null) receiveImages(intent)
    }

    // App đang mở mà lại "Chia sẻ → AutoColor" (launchMode singleTask): nhận ảnh vào phiên đang làm
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        receiveImages(intent)
    }

    /** Ảnh từ app khác: chép vào bộ nhớ đệm của app rồi báo giao diện nạp vào dải ảnh (như bấm "Mở ảnh"). */
    private fun receiveImages(intent: Intent?) {
        if (intent == null) return
        val uris = ArrayList<Uri>()
        @Suppress("DEPRECATION")
        when (intent.action) {
            Intent.ACTION_SEND -> (intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri)?.let { uris.add(it) }
            Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.addAll(it) }
                ?: intent.clipData?.let { c -> for (i in 0 until c.itemCount) c.getItemAt(i).uri?.let { uris.add(it) } }
            Intent.ACTION_VIEW -> intent.data?.let { uris.add(it) }
            else -> return
        }
        intent.action = Intent.ACTION_MAIN // không nhận lại khi xoay màn hình / mở lại
        if (uris.isEmpty()) return
        thread(name = "ac-inbox") {
            val dir = Inbox.dir(this)
            val items = ArrayList<Inbox.Item>()
            for ((i, u) in uris.withIndex()) {
                try {
                    var name = ""
                    contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) name = c.getString(0) ?: "" }
                    if (name.isBlank()) name = u.lastPathSegment?.substringAfterLast('/') ?: ""
                    val mime = contentResolver.getType(u) ?: ""
                    name = Api.safeName(name, "anh_${System.currentTimeMillis()}_$i")
                    if (!name.contains('.')) name += extFor(mime)
                    val f = File(dir, "${System.nanoTime()}_$name")
                    (contentResolver.openInputStream(u) ?: throw IllegalStateException("không mở được")).use { inp -> f.outputStream().use { inp.copyTo(it, 1 shl 16) } }
                    items.add(Inbox.Item(name, f.path, mime, System.currentTimeMillis()))
                } catch (t: Throwable) {
                    AppLog.log("nhận ảnh $u: ${t.message}")
                }
            }
            AppLog.log("nhận ${items.size}/${uris.size} ảnh từ app khác")
            if (items.isEmpty()) { toast("Không đọc được ảnh được chia sẻ"); return@thread }
            Inbox.add(items)
            runOnUiThread { runCatching { web.evaluateJavascript("window.__acInbox && window.__acInbox()", null) } }
        }
    }

    private fun extFor(mime: String) = when {
        mime.contains("png") -> ".png"; mime.contains("webp") -> ".webp"; mime.contains("heic") -> ".heic"; mime.contains("heif") -> ".heif"
        mime.contains("tiff") -> ".tif"; mime.contains("arw") -> ".arw"; mime.contains("dng") -> ".dng"; mime.contains("nef") -> ".nef"
        mime.contains("cr2") -> ".cr2"; mime.contains("cr3") -> ".cr3"; mime.contains("raf") -> ".raf"; else -> ".jpg"
    }

    private fun askMediaPermission() {
        val p = if (android.os.Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE
        if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) requestPermissions(arrayOf(p), REQ_PERM)
    }

    @Deprecated("Activity API")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_FOLDER) {
            val use = folderUse; folderUse = null
            val uri = data?.data
            if (resultCode != RESULT_OK || uri == null || use == null) return
            thread(name = "ac-folder") {
                val r = org.json.JSONObject()
                try { r.put("copied", use(uri)).put("ok", true) } catch (t: Throwable) { AppLog.log("nơi lưu phiên: ${t.message}"); r.put("error", t.message ?: "lỗi") }
                runOnUiThread { runCatching { web.evaluateJavascript("window.__acFolder && window.__acFolder($r)", null) } }
            }
            return
        }
        if (requestCode != REQ_FILES) return super.onActivityResult(requestCode, resultCode, data)
        val cb = fileCallback ?: return
        fileCallback = null
        if (resultCode != RESULT_OK || data == null) return cb.onReceiveValue(null)
        val uris = ArrayList<Uri>()
        data.clipData?.let { c -> for (i in 0 until c.itemCount) uris.add(c.getItemAt(i).uri) }
        if (uris.isEmpty()) data.data?.let { uris.add(it) }
        cb.onReceiveValue(uris.toTypedArray())
    }

    @Deprecated("Activity API")
    override fun onBackPressed() {
        // Nút Back: đóng hộp thoại / thoát toàn màn hình / về thẻ Chỉnh màu trước khi thoát app
        web.evaluateJavascript("(window.__acBack && window.__acBack()) ? '1' : '0'") { v ->
            @Suppress("DEPRECATION")
            if (v?.contains("1") != true) super@MainActivity.onBackPressed()
        }
    }

    override fun onDestroy() {
        runCatching { web.destroy() }
        super.onDestroy()
    }

    // ---- HostBridge ----
    override fun toast(msg: String) = runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }

    override fun share(uris: List<String>) = runOnUiThread {
        val list = ArrayList(uris.map(Uri::parse))
        val i = if (list.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, list[0])
        else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, list)
        i.type = list.map { runCatching { contentResolver.getType(it) }.getOrNull() ?: "image/*" }.distinct().singleOrNull() ?: "image/*"
        i.clipData = ClipData.newRawUri("", list[0]).apply { list.drop(1).forEach { addItem(ClipData.Item(it)) } }
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try { startActivity(Intent.createChooser(i, if (list.size == 1) "Chia sẻ ảnh" else "Chia sẻ ${list.size} ảnh")) }
        catch (e: ActivityNotFoundException) { toast("Không có app nào để chia sẻ ảnh") }
    }

    override fun pickFolder(use: (Uri) -> Int) = runOnUiThread {
        folderUse = use
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        try { startActivityForResult(i, REQ_FOLDER) } catch (e: ActivityNotFoundException) { folderUse = null; toast("Máy không có trình chọn thư mục") }
    }

    override fun openFolder(uri: Uri, label: String) = runOnUiThread {
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, android.provider.DocumentsContract.Document.MIME_TYPE_DIR).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try { startActivity(i) } catch (e: Exception) { toast("Dự án nằm ở: $label") }
    }

    override fun openGallery() = runOnUiThread {
        val i = Intent(Intent.ACTION_VIEW, MediaStore.Images.Media.EXTERNAL_CONTENT_URI)
        try { startActivity(i) } catch (e: ActivityNotFoundException) { toast("Ảnh đã xuất nằm trong Pictures/AutoColor") }
    }

    companion object {
        private const val REQ_FILES = 41
        private const val REQ_PERM = 42
        private const val REQ_FOLDER = 43
    }
}
