package vn.autocolor.mobile

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import java.io.InputStream
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Nhận diện khuôn mặt offline (ML Kit, model nằm trong APK) – thay vendor/face-detect.ps1. */
class FaceService {
    private val detector by lazy {
        FaceDetection.getClient(
            FaceDetectorOptions.Builder()
                .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
                .setMinFaceSize(0.02f)
                .build()
        )
    }

    /** Trả (w, h, [[x,y,w,h] theo điểm ảnh]) như face-detect.ps1, hoặc null nếu không đọc được ảnh. */
    fun detect(img: ByteArray, tiles: Boolean): Triple<Int, Int, List<IntArray>>? {
        val bmp = BitmapFactory.decodeByteArray(img, 0, img.size) ?: return null
        try {
            val W = bmp.width; val H = bmp.height
            val list = ArrayList<IntArray>()
            if (!tiles) list += run(bmp, 0, 0, W, H)
            else {
                // Giống -Tiles 1: lưới 3×2 (ngang) hoặc 2×3 (dọc), chồng nhau 25%
                val (nx, ny) = if (W >= H) 3 to 2 else 2 to 3
                val tw = floor(W / (nx - (nx - 1) * 0.25)).toInt(); val th = floor(H / (ny - (ny - 1) * 0.25)).toInt()
                for (j in 0 until ny) for (k in 0 until nx) {
                    val x = min(W - tw, (k * tw * 0.75).toInt()); val y = min(H - th, (j * th * 0.75).toInt())
                    val sub = Bitmap.createBitmap(bmp, x, y, tw, th)
                    list += run(sub, x, y, W, H)
                    if (sub !== bmp) sub.recycle()
                }
            }
            return Triple(W, H, list)
        } finally { bmp.recycle() }
    }

    private fun run(b: Bitmap, ox: Int, oy: Int, W: Int, H: Int): List<IntArray> =
        Tasks.await(detector.process(InputImage.fromBitmap(b, 0))).map { f ->
            val r = f.boundingBox
            val x0 = max(0, r.left + ox); val y0 = max(0, r.top + oy)
            val x1 = min(W, r.right + ox); val y1 = min(H, r.bottom + oy)
            intArrayOf(x0, y0, max(0, x1 - x0), max(0, y1 - y0))
        }
}

/** Lưu ảnh xuất vào thư viện ảnh (Pictures/AutoColor) và tìm lại ảnh gốc – thay các thao tác thư mục của Windows. */
class MediaStoreIO(private val ctx: Context) {
    val folderLabel = Environment.DIRECTORY_PICTURES + "/AutoColor"

    class Saved(val name: String, val folder: String, val size: Long, val uri: Uri)

    fun save(baseName: String, ext: String, input: InputStream): Saved {
        val mime = when (ext) { ".png" -> "image/png"; ".tif" -> "image/tiff"; else -> "image/jpeg" }
        val r = ctx.contentResolver
        fun values(rel: String) = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, baseName + ext)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, rel)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        var folder = folderLabel
        val first: Uri? = try { r.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values(folderLabel)) } catch (e: Exception) { null }
        val uri: Uri = first ?: run { // TIFF có thể bị thư viện ảnh từ chối → để trong Download/AutoColor
            folder = Environment.DIRECTORY_DOWNLOADS + "/AutoColor"
            r.insert(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values(folder))
                ?: throw IllegalStateException("không tạo được file ảnh")
        }
        var size = 0L
        try {
            r.openOutputStream(uri)!!.use { out ->
                val buf = ByteArray(1 shl 16)
                while (true) { val n = input.read(buf); if (n < 0) break; out.write(buf, 0, n); size += n }
            }
            r.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (t: Throwable) {
            runCatching { r.delete(uri, null, null) }
            throw t
        }
        var name = baseName + ext
        r.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) name = c.getString(0) }
        return Saved(name, folder, size, uri)
    }

    /** files: (tên, dung lượng) → { "tên|dung lượng": content://… } – thay quét ổ đĩa của bản Windows. */
    fun locate(files: List<Pair<String, Long>>): Map<String, String> {
        val need = files.map { it.first.lowercase() + "|" + it.second }.toMutableSet()
        val names = files.map { it.first }.distinct()
        val found = LinkedHashMap<String, String>()
        val col = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL)
        for (chunk in names.chunked(400)) {
            if (need.isEmpty()) break
            val sel = MediaStore.MediaColumns.DISPLAY_NAME + " IN (" + chunk.joinToString(",") { "?" } + ")"
            try {
                ctx.contentResolver.query(col, arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE),
                    sel, chunk.toTypedArray(), null)?.use { c ->
                    while (c.moveToNext()) {
                        val key = c.getString(1).lowercase() + "|" + c.getLong(2)
                        if (need.remove(key)) found[key] = Uri.withAppendedPath(col, c.getLong(0).toString()).toString()
                    }
                }
            } catch (e: SecurityException) {
                AppLog.log("Chưa có quyền đọc ảnh – không tìm lại được ảnh gốc")
                break
            }
        }
        return found
    }

    /** Mở một ảnh theo content:// (tên file để kiểm tra đuôi, dung lượng). */
    fun open(uri: Uri): Triple<String, Long, InputStream>? {
        val r = ctx.contentResolver
        var name = ""; var size = -1L
        r.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) { name = c.getString(0) ?: ""; size = c.getLong(1) }
        } ?: return null
        val s = r.openInputStream(uri) ?: return null
        return Triple(name, size, s)
    }
}
