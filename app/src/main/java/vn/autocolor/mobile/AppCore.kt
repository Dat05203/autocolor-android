package vn.autocolor.mobile

import android.content.Context
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.zip.ZipInputStream

/** Thư mục dữ liệu của app – tương ứng các thư mục cạnh AutoColor.exe trên Windows. */
class AppPaths(ctx: Context) {
    val root: File = ctx.filesDir
    val presets = File(root, "presets")            // "Preset BST1" + "Thu vien preset" (giải nén từ APK)
    val myLuts = File(root, "LUT cua toi")         // preset / LUT người dùng thêm
    val projects = File(root, "Du an")             // dự án JSON
    val recipes = File(root, "Cong thuc")          // "Công thức" (thêm cho điện thoại): thông số đã lưu để áp cho ảnh khác
    val tmp = File(ctx.cacheDir, "autocolor-tmp")  // file tạm khi giải mã RAW (đường dẫn ASCII)
    val log = File(root, "autocolor.log")

    init { listOf(myLuts, projects, recipes, tmp).forEach { it.mkdirs() } }
}

/** Nhật ký giống autocolor.log của bản Windows (ghi nối tiếp, quá 1 MB thì giữ phần cuối). */
object AppLog {
    private var file: File? = null
    private val fmt = SimpleDateFormat("HH:mm:ss.SSS", Locale.US)

    fun init(f: File) {
        file = f
        runCatching {
            if (f.exists() && f.length() > 1_048_576) {
                val b = f.readBytes()
                f.writeBytes(b.copyOfRange(b.size - 262_144, b.size))
            }
            f.appendText("\n=== ${Date()} · pid ${android.os.Process.myPid()} ===\n")
        }
    }

    @Synchronized
    fun log(msg: String) {
        Log.i("AutoColor", msg)
        runCatching { file?.appendText("[${fmt.format(Date())}] $msg\n") }
    }
}

/** Giải nén thư viện preset từ APK ra bộ nhớ app ở lần chạy đầu (hoặc khi cài bản mới). */
object PresetInstaller {
    val ready = CountDownLatch(1)

    fun ensure(ctx: Context, paths: AppPaths) {
        try {
            val stamp = File(paths.presets, ".installed")
            val want = "${BuildConfigCompat.versionCode(ctx)}"
            if (stamp.exists() && stamp.readText() == want) return
            AppLog.log("Đang giải nén thư viện preset…")
            paths.presets.deleteRecursively()
            paths.presets.mkdirs()
            val base = paths.presets.canonicalPath + File.separator
            var count = 0
            ZipInputStream(ctx.assets.open("presets.zip").buffered(1 shl 16)).use { zin ->
                while (true) {
                    val e = zin.nextEntry ?: break
                    val out = File(paths.presets, e.name)
                    if (!out.canonicalPath.startsWith(base)) continue // chặn đường dẫn thoát ra ngoài
                    if (e.isDirectory) { out.mkdirs(); continue }
                    out.parentFile?.mkdirs()
                    out.outputStream().use { zin.copyTo(it, 1 shl 16) }
                    count++
                }
            }
            stamp.writeText(want)
            AppLog.log("Đã giải nén $count file preset.")
        } catch (t: Throwable) {
            AppLog.log("LỖI giải nén preset: ${t.stackTraceToString()}")
        } finally {
            ready.countDown()
        }
    }
}

object BuildConfigCompat {
    fun versionCode(ctx: Context): Long =
        ctx.packageManager.getPackageInfo(ctx.packageName, 0).longVersionCode
}

/** Việc cần cửa sổ app làm hộ máy chủ (thông báo, mở thư viện ảnh, chia sẻ). */
interface HostBridge {
    fun toast(msg: String)
    fun openGallery()
    /** Mở bảng chia sẻ của Android cho các ảnh đã xuất (content://media/…). */
    fun share(uris: List<String>)
    /** Hỏi người dùng chọn thư mục; use nhận thư mục, trả số dự án đã chép sang. */
    fun pickFolder(use: (android.net.Uri) -> Int)
    fun openFolder(uri: android.net.Uri, label: String)
}

/**
 * Ảnh nhận từ app khác ("Chia sẻ → AutoColor", "Mở bằng"). Được chép ngay vào bộ nhớ đệm của app
 * (quyền đọc tạm của app gửi có thể hết hạn), rồi giao diện lấy qua /api/inbox + /api/file.
 */
object Inbox {
    class Item(val name: String, val path: String, val mime: String, val modified: Long)
    private val pending = ArrayList<Item>()

    @Synchronized fun add(items: List<Item>) { pending.addAll(items) }
    @Synchronized fun take(): List<Item> { val l = pending.toList(); pending.clear(); return l }

    /** Thư mục chép tạm; xóa bản chép cũ hơn 6 giờ (ảnh đã nằm trong dải ảnh / thư viện ảnh) để không đầy bộ nhớ. */
    fun dir(ctx: Context): File {
        val d = File(ctx.cacheDir, "inbox"); d.mkdirs()
        val old = System.currentTimeMillis() - 6 * 3600_000L
        d.listFiles()?.forEach { if (it.lastModified() < old) it.delete() }
        return d
    }
}
