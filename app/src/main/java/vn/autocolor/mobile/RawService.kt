package vn.autocolor.mobile

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import java.io.File
import java.io.OutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.MappedByteBuffer
import java.nio.channels.FileChannel
import java.util.Locale
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/** Cầu nối tới LibRaw (biên dịch bằng NDK). Thiếu mã nguồn LibRaw lúc build → available = false. */
object NativeRaw {
    val available: Boolean = try { System.loadLibrary("rawbridge"); nativeAvailable() == 1 } catch (t: Throwable) { false }

    @JvmStatic external fun nativeAvailable(): Int
    /** 0 = ổn, 1 = LibRaw báo dữ liệu hỏng (ảnh ra là rác), âm = mã lỗi. Ghi PPM 16-bit như dcraw_emu -w -o 1 -q 2 -H 2 -4. */
    @JvmStatic external fun nativeDecode(inPath: String, outPpm: String): Int
    /** 0 = JPEG, 1 = ảnh bitmap (PPM), âm = không có ảnh xem trước. Giống simple_dcraw -e. */
    @JvmStatic external fun nativeThumb(inPath: String, outPath: String): Int
    @JvmStatic external fun nativeError(code: Int): String
    /** Giải mã giữ ảnh 16-bit trong RAM. Trả con trỏ (>0) hoặc mã lỗi âm; meta = [w, h, bits, colors, lỗi dữ liệu]. */
    @JvmStatic external fun nativeDecodeMem(inPath: String, meta: IntArray, noFlip: Boolean): Long
    @JvmStatic external fun nativeMemBuffer(handle: Long): ByteBuffer
    @JvmStatic external fun nativeMemFree(handle: Long)
}

/**
 * Giải mã RAW – chuyển từ decodeRaw / renderHdrPpm / renderLinearPpm của entry.cjs.
 * Tối ưu cho điện thoại: đọc PPM bằng ánh xạ bộ nhớ, dựng tông theo dải và gửi thẳng ra kết nối
 * (không giữ cả ảnh 8-bit + 10-bit trong RAM như bản Node).
 */
class RawService(private val paths: AppPaths) {
    sealed class Result {
        class Error(val msg: String) : Result()
        class Encoded(val type: String, val data: ByteArray, val via: String) : Result()
        /** RGBA 8-bit (+ bản 10-bit log nếu hdr) gửi theo luồng. */
        class Rgba(val w: Int, val h: Int, val via: String, val headers: Map<String, String>, val length: Long, val writer: (OutputStream) -> Unit, val cleanup: () -> Unit) : Result()
    }

    private val lock = Any() // một ảnh RAW một lúc (RAM điện thoại có hạn) – giống hàng đợi hdrTurn
    private val nThreads = max(1, min(8, Runtime.getRuntime().availableProcessors() - 1))
    private val pool = Executors.newFixedThreadPool(nThreads) { r -> Thread(r, "ac-tone").apply { isDaemon = true } }

    fun tmpFile(ext: String): File =
        File(paths.tmp, "autocolor-${android.os.Process.myPid()}-${System.currentTimeMillis()}-${(Math.random() * 1e6).toInt()}$ext")

    // ---------------- Giải mã ----------------
    /** maxSide > 0: dựng thẳng ở cạnh dài tối đa này (giới hạn texture của GPU) – xem downscale(). */
    fun decode(inFile: File, ext: String, legacy: Boolean, previewMed: Double, maxSide: Int = 0, libFlip: Boolean = false): Result {
        val errors = ArrayList<String>()
        val he = isNikonHE(inFile)
        var bad = he
        val tmp = ArrayList<File>()
        var keep = false
        try {
            if (!he) {
                if (NativeRaw.available) {
                    // Bản Windows: dcraw_emu ghi PPM ra đĩa rồi Node đọc lại. Ở đây LibRaw chạy trong app nên giữ ảnh
                    // trong RAM (cùng dữ liệu) – bỏ được ~7 giây ghi/đọc file 200 MB trên điện thoại.
                    // Khi thu nhỏ: lấy ảnh CHƯA xoay (LibRaw chép tuần tự, nhanh hơn ~5 giây với ảnh dọc), app xoay sau khi thu nhỏ.
                    val meta = IntArray(6)
                    val t0 = System.currentTimeMillis()
                    val h = synchronized(lock) { NativeRaw.nativeDecodeMem(inFile.path, meta, maxSide > 0 && !libFlip) }
                    AppLog.log("RAW: LibRaw ${System.currentTimeMillis() - t0} ms (${if (h > 0) "${meta[0]}×${meta[1]}" else "mã $h"})")
                    when {
                        h > 0 && meta[4] == 1 -> { NativeRaw.nativeMemFree(h); bad = true; errors.add("dữ liệu RAW hỏng hoặc kiểu nén chưa hỗ trợ") }
                        h <= 0 -> errors.add("LibRaw: " + NativeRaw.nativeError(h.toInt()))
                        else -> {
                            val img = Ppm(NativeRaw.nativeMemBuffer(h), meta[0], meta[1], 65535, 0, ByteOrder.nativeOrder(), meta[5]) { NativeRaw.nativeMemFree(h) }
                            val out = try { render(img, legacy, previewMed, maxSide) } catch (t: Throwable) { img.close(); throw t }
                            if (out != null) { keep = true; return out }
                        }
                    }
                } else errors.add("LibRaw: chưa được biên dịch vào bản này")
            } else errors.add("NEF nén High Efficiency (HE)")

            if (!bad) {
                // Thay cho codec của Windows: bộ giải mã có sẵn của Android (DNG và một số RAW)
                val a = decodeWithAndroid(inFile)
                if (a != null) return a
                errors.add("Android: không có codec phù hợp")
            }
            // Ảnh JPEG do máy ảnh nhúng trong file
            val prev = extractPreview(inFile)
            if (prev != null && prev.first == "image/jpeg") return Result.Encoded("image/jpeg", prev.second, if (he) "preview-he" else if (bad) "preview-bad" else "preview")
            errors.add("Không có ảnh xem trước")
            return Result.Error(errors.joinToString(" · "))
        } finally {
            if (!keep) tmp.forEach { it.delete() }
        }
    }

    private fun Result.withCleanup(extra: () -> Unit): Result =
        if (this is Result.Rgba) Result.Rgba(w, h, via, headers, length, writer) { cleanup(); extra() } else { extra(); this }

    /** Ảnh xem trước nhúng (thumbnail cho dải ảnh). Trả (MIME, dữ liệu). */
    fun extractPreview(inFile: File): Pair<String, ByteArray>? {
        if (NativeRaw.available) {
            val out = tmpFile(".thumb")
            try {
                val r = NativeRaw.nativeThumb(inFile.path, out.path)
                if (r >= 0 && out.exists() && out.length() > 0) {
                    val b = out.readBytes()
                    return if (b.size > 2 && b[0] == 0xFF.toByte() && b[1] == 0xD8.toByte()) "image/jpeg" to b else "image/x-portable-pixmap" to b
                }
            } finally { out.delete() }
        }
        return JpegScan.largest(inFile)?.let { "image/jpeg" to it }
    }

    private fun decodeWithAndroid(f: File): Result? {
        val bmp = try {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(f)) { d, _, _ ->
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                d.isMutableRequired = false
            }
        } catch (t: Throwable) { null } ?: return null
        val b = if (bmp.config == Bitmap.Config.ARGB_8888) bmp else bmp.copy(Bitmap.Config.ARGB_8888, false).also { bmp.recycle() }
        val w = b.width; val h = b.height
        val n = w.toLong() * h * 4
        return Result.Rgba(w, h, "windows", emptyMap(), n, { out ->
            val row = ByteBuffer.allocate(w * 4 * 64)
            var y = 0
            val px = IntArray(w * 64)
            while (y < h) {
                val rows = min(64, h - y)
                b.getPixels(px, 0, w, 0, y, w, rows)
                row.clear()
                for (i in 0 until w * rows) {
                    val c = px[i]
                    row.put((c shr 16).toByte()); row.put((c shr 8).toByte()); row.put(c.toByte()); row.put(0xFF.toByte())
                }
                out.write(row.array(), 0, w * rows * 4)
                y += rows
            }
        }, { b.recycle() })
    }

    // ---------------- Dựng tông (ACR3) ----------------
    /** Dữ liệu tuyến tính 16-bit RGB: PPM (big-endian), ảnh LibRaw trong RAM hoặc bản đã thu nhỏ (thứ tự byte của máy). */
    private class Ppm(val buf: ByteBuffer, val w: Int, val h: Int, val max: Int, val off: Int,
                      val order: ByteOrder = ByteOrder.BIG_ENDIAN,
                      /** Hướng xoay còn phải áp (quy ước flip của LibRaw); w/h là kích thước CHƯA xoay. */
                      val flip: Int = 0, val close: () -> Unit) {
        val rw: Int get() = if (flip and 4 != 0) h else w
        val rh: Int get() = if (flip and 4 != 0) w else h
        /** Điểm (row, col) của ảnh ĐÃ xoay → chỉ số điểm trong dữ liệu chưa xoay (LibRaw::flip_index). */
        fun srcIndex(row: Int, col: Int): Int {
            var r = row; var c = col
            if (flip and 4 != 0) { val t = r; r = c; c = t }
            if (flip and 2 != 0) r = h - 1 - r
            if (flip and 1 != 0) c = w - 1 - c
            return r * w + c
        }
    }

    private fun openPpm(f: File): Ppm {
        val raf = RandomAccessFile(f, "r")
        val buf = raf.channel.map(FileChannel.MapMode.READ_ONLY, 0, raf.length())
        buf.order(ByteOrder.BIG_ENDIAN)
        var pos = 0
        fun b(i: Int) = buf.get(i).toInt() and 0xff
        fun tok(): String {
            while (b(pos) == 35 || b(pos) <= 32) {
                if (b(pos) == 35) while (b(pos) != 10) pos++
                pos++
            }
            val sb = StringBuilder()
            while (b(pos) > 32) sb.append(b(pos++).toChar())
            return sb.toString()
        }
        if (tok() != "P6") { raf.close(); throw IllegalStateException("PPM không hợp lệ") }
        val w = tok().toInt(); val h = tok().toInt(); val mx = tok().toInt()
        pos++
        return Ppm(buf, w, h, mx, pos, ByteOrder.BIG_ENDIAN) { raf.close() }
    }

    private fun renderPpm(f: File, legacy: Boolean, previewMed: Double, maxSide: Int): Result? = render(openPpm(f), legacy, previewMed, maxSide)

    private fun render(src: Ppm, legacy: Boolean, previewMed: Double, maxSide: Int): Result? {
        if (src.max < 256) { src.close(); return null }
        val n0 = src.w.toLong() * src.h
        if (src.buf.capacity() - src.off < n0 * 6) { src.close(); throw IllegalStateException("dữ liệu RAW thiếu") }
        val p = src
        val n = n0
        val inv = 1.0 / p.max
        val step = max(1L, n / 200000)
        val cnt = ((n + step - 1) / step).toInt()
        val Ls = DoubleArray(cnt); val Ms = DoubleArray(cnt)
        var j = 0
        var i = 0L
        val sb = p.buf.duplicate().order(p.order)
        val RW = p.rw
        while (i < n && j < cnt) {
            // lấy mẫu theo thứ tự điểm của ảnh đã xoay – đúng các điểm bản Windows lấy
            val o = (p.off + p.srcIndex((i / RW).toInt(), (i % RW).toInt()).toLong() * 6).toInt()
            val r = sb.getShort(o).toInt() and 0xffff
            val g = sb.getShort(o + 2).toInt() and 0xffff
            val b = sb.getShort(o + 4).toInt() and 0xffff
            Ls[j] = (0.2126 * r + 0.7152 * g + 0.0722 * b) * inv
            Ms[j] = max(r, max(g, b)) * inv
            j++; i += step
        }
        Ls.sort(); Ms.sort()
        // Thống kê phơi sáng tính trên ảnh gốc (đúng như bản Windows), sau đó mới thu nhỏ nếu cần.
        val d = rotateIfNeeded(downscaleIfNeeded(src, maxSide))
        val w = d.w; val h = d.h
        val nOut = w.toLong() * h
        if (legacy) {
            val q = { pp: Double -> Ls[min(cnt - 1, (pp * cnt).toInt())] }
            val median = max(1e-5, q(0.5)); val p995 = max(1e-5, q(0.995))
            var gain = 0.09 / median
            gain = min(gain, 1.6 / p995)
            gain = max(0.25, min(gain, 16.0))
            val k = gain * inv
            return Result.Rgba(w, h, "libraw", emptyMap(), nOut * 4, { out -> timed("dựng tông 8-bit") { writeTone(d, out, k, 0.0, false) } }, { d.close() })
        }
        val q = { a: DoubleArray, pp: Double -> max(1e-5, a[min(a.size - 1, (pp * a.size).toInt())]) }
        var gain = if (previewMed > 0.02 && previewMed < 0.97) Tone.acr3Inv(srgbToLinear(previewMed)) / q(Ls, 0.5)
        else min(0.09 / q(Ls, 0.5), 1.6 / q(Ls, 0.995))
        gain = max(0.25, min(gain, 16.0))
        val H = min(32.0, q(Ms, 0.9995) * gain)
        val k = gain * inv
        val log = IntArray(65536) { v -> (max(0.0, min(1022.0, (log2(v * k + 1.0 / 512) + 9) / 14 * 1023)) * 64).toInt() }
        val headers = mapOf(
            "X-Hdr" to "1",
            "X-Head" to String.format(Locale.US, "%.4f", H),
            "X-Gain" to String.format(Locale.US, "%.4f", gain),
        )
        return Result.Rgba(w, h, "libraw", headers, nOut * 8, { out ->
            timed("dựng tông 8-bit") { writeTone(d, out, k, H, true) }
            timed("dựng 10-bit log") { writePacked(d, out, log) }
        }, { d.close() })
    }

    private inline fun timed(what: String, f: () -> Unit) {
        val t = System.currentTimeMillis(); f(); AppLog.log("RAW: $what ${System.currentTimeMillis() - t} ms")
    }

    /**
     * Tối ưu cho điện thoại: GPU (WebGL) chỉ nhận ảnh cạnh dài ≤ maxSide (Mali: 4096). Giao diện gốc vốn sẽ tự thu nhỏ
     * bản 8-bit, nhưng bản 10-bit dải sáng đầy đủ khi đó lệch kích thước nên bị bỏ (gl.mjs setImage: hdr.w === w).
     * Thu nhỏ ở đây – trung bình theo diện tích trên ánh sáng tuyến tính 16-bit – cho cả hai bản cùng kích thước
     * (đúng cách làm tròn Math.round của loadBitmap) và giảm dữ liệu phải dựng / truyền.
     */
    private fun downscaleIfNeeded(p: Ppm, maxSide: Int): Ppm {
        val big = max(p.w, p.h)
        if (maxSide <= 0 || big <= maxSide) return p
        val t0 = System.currentTimeMillis()
        val s = maxSide.toDouble() / big
        val ow = max(1, Math.round(p.w * s).toInt()); val oh = max(1, Math.round(p.h * s).toInt())
        val hx = taps(p.w, ow); val vy = taps(p.h, oh)
        // Gộp luôn bước xoay: mỗi điểm đích ghi thẳng vào vị trí trong ảnh đã xoay (ngược của LibRaw::flip_index)
        val flip = p.flip
        val RW = if (flip and 4 != 0) oh else ow; val RH = if (flip and 4 != 0) ow else oh
        val out = ByteBuffer.allocateDirect(ow * oh * 6).order(ByteOrder.nativeOrder())
        val per = (oh + nThreads - 1) / nThreads
        val jobs = (0 until nThreads).map { t ->
            Callable {
                val y0 = t * per; val y1 = min(oh, y0 + per)
                val src = shorts(p)
                val dst = out.duplicate().order(ByteOrder.nativeOrder()).asShortBuffer()
                val line = ShortArray(p.w * 3)
                val acc = FloatArray(ow * 3)
                val rowA = FloatArray(ow * 3); val rowB = FloatArray(ow * 3)
                var cachedIy = -1; var cached = rowA; var spare = rowB
                for (oy in y0 until y1) {
                    acc.fill(0f)
                    for (q in vy.start[oy] until vy.start[oy + 1]) {
                        val iy = vy.idx[q]; val wy = vy.w[q]
                        if (iy != cachedIy) { // mỗi hàng nguồn chỉ đọc + thu ngang một lần (dùng lại cho hàng đích kế tiếp)
                            val tmp = spare; spare = cached; cached = tmp
                            src.position(iy * p.w * 3); src.get(line, 0, p.w * 3)
                            hRow(line, hx, ow, cached)
                            cachedIy = iy
                        }
                        for (x in 0 until ow * 3) acc[x] += cached[x] * wy
                    }
                    val rr = if (flip and 2 != 0) oh - 1 - oy else oy
                    for (ox in 0 until ow) {
                        val cc = if (flip and 1 != 0) ow - 1 - ox else ox
                        val d = (if (flip and 4 != 0) cc * RW + rr else rr * RW + cc) * 3
                        for (ch in 0 until 3) {
                            val v = (acc[ox * 3 + ch] + 0.5f).toInt()
                            dst.put(d + ch, (if (v < 0) 0 else if (v > 65535) 65535 else v).toShort())
                        }
                    }
                }
            }
        }
        pool.invokeAll(jobs).forEach { it.get() }
        p.close()
        AppLog.log("RAW: thu nhỏ ${p.w}×${p.h} → ${RW}×${RH}${if (flip != 0) " (đã xoay, flip $flip)" else ""} (giới hạn GPU $maxSide) ${System.currentTimeMillis() - t0} ms")
        return Ppm(out, RW, RH, p.max, 0, ByteOrder.nativeOrder()) { }
    }

    /** Dữ liệu 16-bit dạng ShortBuffer đúng thứ tự byte, bắt đầu từ điểm ảnh đầu tiên. */
    private fun shorts(p: Ppm): java.nio.ShortBuffer {
        val d = p.buf.duplicate(); d.position(p.off)
        return d.slice().order(p.order).asShortBuffer()
    }

    /** Trọng số trung bình theo diện tích: điểm đích j phủ đoạn nguồn [j·r, (j+1)·r), tổng trọng số = 1. */
    private class Taps(val start: IntArray, val idx: IntArray, val w: FloatArray)

    private fun taps(inN: Int, outN: Int): Taps {
        val r = inN.toDouble() / outN
        val start = IntArray(outN + 1)
        val idx = ArrayList<Int>(); val wt = ArrayList<Float>()
        for (j in 0 until outN) {
            start[j] = idx.size
            val a = j * r; val b = min(inN.toDouble(), (j + 1) * r)
            var i = a.toInt()
            while (i < b) {
                val cover = min(b, i + 1.0) - max(a, i.toDouble())
                if (cover > 1e-9) { idx.add(i); wt.add((cover / r).toFloat()) }
                i++
            }
        }
        start[outN] = idx.size
        return Taps(start, idx.toIntArray(), wt.toFloatArray())
    }

    private fun hRow(line: ShortArray, hx: Taps, ow: Int, dst: FloatArray) {
        for (x in 0 until ow) {
            var r = 0f; var g = 0f; var b = 0f
            for (q in hx.start[x] until hx.start[x + 1]) {
                val o = hx.idx[q] * 3; val wq = hx.w[q]
                r += (line[o].toInt() and 0xffff) * wq
                g += (line[o + 1].toInt() and 0xffff) * wq
                b += (line[o + 2].toInt() and 0xffff) * wq
            }
            dst[x * 3] = r; dst[x * 3 + 1] = g; dst[x * 3 + 2] = b
        }
    }

    /** Xoay / lật theo flip của máy ảnh (sau khi đã thu nhỏ nên ít dữ liệu), cùng phép ánh xạ với LibRaw. */
    private fun rotateIfNeeded(p: Ppm): Ppm {
        if (p.flip == 0) return p
        val t0 = System.currentTimeMillis()
        val RW = p.rw; val RH = p.rh
        val out = ByteBuffer.allocateDirect(RW * RH * 6).order(ByteOrder.nativeOrder())
        val per = (RH + nThreads - 1) / nThreads
        val jobs = (0 until nThreads).map { t ->
            Callable {
                val src = p.buf.duplicate().order(p.order)
                val dst = out.duplicate().order(ByteOrder.nativeOrder())
                for (row in t * per until min(RH, (t + 1) * per)) {
                    var o = row * RW * 6
                    for (col in 0 until RW) {
                        val s = p.off + p.srcIndex(row, col) * 6
                        dst.putShort(o, src.getShort(s)); dst.putShort(o + 2, src.getShort(s + 2)); dst.putShort(o + 4, src.getShort(s + 4))
                        o += 6
                    }
                }
            }
        }
        pool.invokeAll(jobs).forEach { it.get() }
        p.close()
        AppLog.log("RAW: xoay (flip ${p.flip}) ${p.w}×${p.h} → ${RW}×${RH} ${System.currentTimeMillis() - t0} ms")
        return Ppm(out, RW, RH, p.max, 0, ByteOrder.nativeOrder()) { }
    }

    private fun srgbToLinear(v: Double) = if (v <= 0.04045) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
    private fun log2(x: Double) = ln(x) / LN2

    /** Gửi RGBA 8-bit theo dải hàng, mỗi dải chia cho nhiều luồng. roll = nén mềm vùng sáng (bản dải sáng đầy đủ). */
    private fun writeTone(p: Ppm, out: OutputStream, k: Double, H: Double, roll: Boolean) {
        val w = p.w
        val rowsPer = max(1, (4 shl 20) / (w * 4))
        val stripe = ByteArray(rowsPer * w * 4)
        val KN = 0.8
        val X = max(1e-6, (H - KN) / (1 - KN))
        val doRoll = roll && H > 1
        val TAB = Tone.ACR3_TAB; val ENC = Tone.SRGB8; val N = Tone.CURVE_N
        var y = 0
        while (y < p.h) {
            val rows = min(rowsPer, p.h - y)
            val i0 = y.toLong() * w
            val cnt = rows * w
            val per = (cnt + nThreads - 1) / nThreads
            val jobs = (0 until nThreads).map { t ->
                Callable {
                    val a = t * per; val bEnd = min(cnt, a + per)
                    val buf = p.buf.duplicate().order(p.order)
                    var d = a * 4
                    for (q in a until bEnd) {
                        val o = (p.off + (i0 + q) * 6).toInt()
                        var r = (buf.getShort(o).toInt() and 0xffff) * k
                        var g = (buf.getShort(o + 2).toInt() and 0xffff) * k
                        var b = (buf.getShort(o + 4).toInt() and 0xffff) * k
                        var mx = r; var mn = r
                        if (g > mx) mx = g; if (b > mx) mx = b; if (g < mn) mn = g; if (b < mn) mn = b
                        if (doRoll && mx > KN) {
                            val x = (mx - KN) / (1 - KN)
                            val f = (KN + (1 - KN) * min(1.0, x * (1 + x / (X * X)) / (1 + x))) / mx
                            r *= f; g *= f; b *= f; mx *= f; mn *= f
                        }
                        if (mx == mn) {
                            val v = enc(ENC, curve(TAB, mx, N), N)
                            stripe[d] = v; stripe[d + 1] = v; stripe[d + 2] = v
                        } else {
                            val cmx = curve(TAB, mx, N); val cmn = curve(TAB, mn, N); val f = (cmx - cmn) / (mx - mn)
                            stripe[d] = enc(ENC, cmn + (r - mn) * f, N)
                            stripe[d + 1] = enc(ENC, cmn + (g - mn) * f, N)
                            stripe[d + 2] = enc(ENC, cmn + (b - mn) * f, N)
                        }
                        stripe[d + 3] = -1
                        d += 4
                    }
                }
            }
            pool.invokeAll(jobs).forEach { it.get() }
            out.write(stripe, 0, cnt * 4)
            y += rows
        }
    }

    /** Bản "ánh sáng cảnh" 10-bit log, 14 stop, 3×10 bit trong một uint32 LE (có nhiễu dither như bản gốc). */
    private fun writePacked(p: Ppm, out: OutputStream, LOG: IntArray) {
        val w = p.w
        val rowsPer = max(1, (4 shl 20) / (w * 4))
        val stripe = ByteArray(rowsPer * w * 4)
        var y = 0
        while (y < p.h) {
            val rows = min(rowsPer, p.h - y)
            val i0 = y.toLong() * w
            val cnt = rows * w
            val per = (cnt + nThreads - 1) / nThreads
            val jobs = (0 until nThreads).map { t ->
                Callable {
                    val a = t * per; val bEnd = min(cnt, a + per)
                    val buf = p.buf.duplicate().order(p.order)
                    var seed = (((i0 + a + 1) * 2654435761L) and 0xffffffffL).toInt()
                    if (seed == 0) seed = 1
                    var d = a * 4
                    for (q in a until bEnd) {
                        seed = seed xor (seed shl 13); seed = seed xor (seed ushr 17); seed = seed xor (seed shl 5)
                        val o = (p.off + (i0 + q) * 6).toInt()
                        val r = LOG[buf.getShort(o).toInt() and 0xffff]
                        val g = LOG[buf.getShort(o + 2).toInt() and 0xffff]
                        val b = LOG[buf.getShort(o + 4).toInt() and 0xffff]
                        val pk = ((r + (seed and 63)) shr 6) or (((g + ((seed ushr 8) and 63)) shr 6) shl 10) or
                            (((b + ((seed ushr 16) and 63)) shr 6) shl 20) or (3 shl 30)
                        stripe[d] = pk.toByte(); stripe[d + 1] = (pk shr 8).toByte(); stripe[d + 2] = (pk shr 16).toByte(); stripe[d + 3] = (pk ushr 24).toByte()
                        d += 4
                    }
                }
            }
            pool.invokeAll(jobs).forEach { it.get() }
            out.write(stripe, 0, cnt * 4)
            y += rows
        }
    }

    private fun curve(TAB: FloatArray, v: Double, N: Int): Double = if (v >= 1) 1.0 else TAB[(v * (N - 1)).toInt()].toDouble()
    private fun enc(ENC: ByteArray, v: Double, N: Int): Byte = ENC[((if (v <= 0) 0.0 else if (v >= 1) 1.0 else v) * (N - 1)).toInt()]

    // ---------------- NEF nén High Efficiency (JPEG XS): LibRaw không đọc được ----------------
    private fun isNikonHE(f: File): Boolean = try {
        RandomAccessFile(f, "r").use { raf ->
            val b = raf.channel.map(FileChannel.MapMode.READ_ONLY, 0, raf.length())
            val sig = "" + (b.get(0).toInt().toChar()) + (b.get(1).toInt().toChar())
            if (sig != "II" && sig != "MM") return false
            b.order(if (sig == "II") ByteOrder.LITTLE_ENDIAN else ByteOrder.BIG_ENDIAN)
            val size = b.capacity().toLong()
            fun u16(o: Long): Long { require(o >= 0 && o + 2 <= size); return (b.getShort(o.toInt()).toInt() and 0xffff).toLong() }
            fun u32(o: Long): Long { require(o >= 0 && o + 4 <= size); return b.getInt(o.toInt()).toLong() and 0xffffffffL }
            fun be32(o: Long): Long { require(o >= 0 && o + 4 <= size); return b.duplicate().order(ByteOrder.BIG_ENDIAN).getInt(o.toInt()).toLong() and 0xffffffffL }
            val seen = HashSet<Long>()
            fun go(o: Long): Boolean {
                if (o == 0L || o + 2 > size || seen.contains(o) || seen.size > 40) return false
                seen.add(o)
                val c = u16(o)
                var comp = 0L; var off = 0L; var subs = listOf<Long>()
                for (i in 0 until c) {
                    val e = o + 2 + i * 12
                    val tag = u16(e); val type = u16(e + 2); val cntV = u32(e + 4)
                    if (tag == 259L) comp = if (type == 3L) u16(e + 8) else u32(e + 8)
                    if (tag == 273L) off = if (cntV > 1) u32(u32(e + 8)) else if (type == 3L) u16(e + 8) else u32(e + 8)
                    if (tag == 330L) subs = if (cntV == 1L) listOf(u32(e + 8)) else (0 until min(8L, cntV).toInt()).map { j -> u32(u32(e + 8) + j * 4) }
                }
                if (comp == 34713L && off != 0L && be32(off) == 0xff10ff50L) return true
                return subs.any { go(it) } || go(u32(o + 2 + c * 12))
            }
            go(u32(4))
        }
    } catch (t: Throwable) { false }

    companion object {
        private val LN2 = ln(2.0)
    }
}

/** Đường cong tông mặc định ACR3 của Adobe (DNG SDK) + mã hóa sRGB – cùng bảng với entry.cjs. */
object Tone {
    private val ACR3 = arrayOf(
        doubleArrayOf(0.0, 0.0), doubleArrayOf(1.0 / 64, 0.01485), doubleArrayOf(1.0 / 32, 0.04002), doubleArrayOf(3.0 / 64, 0.07057),
        doubleArrayOf(1.0 / 16, 0.10433), doubleArrayOf(3.0 / 32, 0.17901), doubleArrayOf(1.0 / 8, 0.25961), doubleArrayOf(5.0 / 32, 0.33531),
        doubleArrayOf(3.0 / 16, 0.40389), doubleArrayOf(1.0 / 4, 0.52069), doubleArrayOf(5.0 / 16, 0.61436), doubleArrayOf(3.0 / 8, 0.69035),
        doubleArrayOf(7.0 / 16, 0.75289), doubleArrayOf(1.0 / 2, 0.80486), doubleArrayOf(9.0 / 16, 0.84825), doubleArrayOf(5.0 / 8, 0.88453),
        doubleArrayOf(11.0 / 16, 0.91478), doubleArrayOf(3.0 / 4, 0.93986), doubleArrayOf(13.0 / 16, 0.96042), doubleArrayOf(7.0 / 8, 0.97702),
        doubleArrayOf(15.0 / 16, 0.99009), doubleArrayOf(1.0, 1.0),
    )
    const val CURVE_N = 8192
    val ACR3_TAB: FloatArray = monotoneTable(ACR3, CURVE_N)
    val SRGB8: ByteArray = ByteArray(CURVE_N) { i ->
        val c = i.toDouble() / (CURVE_N - 1)
        (255 * (if (c <= 0.0031308) c * 12.92 else 1.055 * c.pow(1 / 2.4) - 0.055)).roundToInt().toByte()
    }

    fun monotoneTable(pts: Array<DoubleArray>, size: Int): FloatArray {
        val n = pts.size
        val xs = DoubleArray(n) { pts[it][0] }; val ys = DoubleArray(n) { pts[it][1] }
        val d = DoubleArray(n - 1) { (ys[it + 1] - ys[it]) / (xs[it + 1] - xs[it]) }
        val m = DoubleArray(n)
        m[0] = d[0]; m[n - 1] = d[n - 2]
        for (i in 1 until n - 1) m[i] = if (d[i - 1] * d[i] <= 0) 0.0 else (d[i - 1] + d[i]) / 2
        val tab = FloatArray(size)
        var k = 0
        for (j in 0 until size) {
            val x = j.toDouble() / (size - 1)
            while (k < n - 2 && x > xs[k + 1]) k++
            val h = xs[k + 1] - xs[k]; val t = (x - xs[k]) / h; val t2 = t * t; val t3 = t2 * t
            tab[j] = ((2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1]).toFloat()
        }
        return tab
    }

    fun acr3Inv(y: Double): Double {
        var a = 0; var b = CURVE_N - 1
        while (b - a > 1) { val m = (a + b) shr 1; if (ACR3_TAB[m] < y) a = m else b = m }
        return b.toDouble() / (CURVE_N - 1)
    }
}

/** Tìm ảnh JPEG lớn nhất nhúng trong file RAW (khi không có LibRaw) – đọc đúng cấu trúc đoạn JPEG. */
object JpegScan {
    fun largest(f: File): ByteArray? = try {
        RandomAccessFile(f, "r").use { raf ->
            val b = raf.channel.map(FileChannel.MapMode.READ_ONLY, 0, raf.length())
            val size = b.capacity()
            var best: Pair<Int, Int>? = null
            var bestArea = 0L
            var i = 0
            var tries = 0
            while (i < size - 3 && tries < 64) {
                if ((b.get(i).toInt() and 0xff) == 0xFF && (b.get(i + 1).toInt() and 0xff) == 0xD8 && (b.get(i + 2).toInt() and 0xff) == 0xFF) {
                    tries++
                    val end = jpegEnd(b, i, size)
                    if (end > i) {
                        val arr = ByteArray(end - i)
                        b.position(i); b.get(arr)
                        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                        BitmapFactory.decodeByteArray(arr, 0, arr.size, o)
                        val area = o.outWidth.toLong() * o.outHeight
                        if (area > bestArea) { bestArea = area; best = i to end }
                        i = end
                        continue
                    }
                }
                i++
            }
            best?.let { (s, e) -> ByteArray(e - s).also { b.position(s); b.get(it) } }
        }
    } catch (t: Throwable) { null }

    private fun jpegEnd(b: ByteBuffer, start: Int, size: Int): Int {
        var p = start + 2
        while (p + 4 <= size) {
            if ((b.get(p).toInt() and 0xff) != 0xFF) return -1
            val m = b.get(p + 1).toInt() and 0xff
            if (m == 0xD9) return p + 2
            if (m == 0xFF) { p++; continue }
            if (m in 0xD0..0xD7 || m == 0x01) { p += 2; continue }
            val len = ((b.get(p + 2).toInt() and 0xff) shl 8) or (b.get(p + 3).toInt() and 0xff)
            p += 2 + len
            if (m == 0xDA) {
                // dữ liệu ảnh: chạy tới EOI (bỏ qua FF00 và RSTn)
                while (p + 1 < size) {
                    if ((b.get(p).toInt() and 0xff) == 0xFF) {
                        val n = b.get(p + 1).toInt() and 0xff
                        if (n == 0xD9) return p + 2
                        if (n != 0x00 && n !in 0xD0..0xD7 && n != 0xFF) break // đoạn mới (ảnh progressive)
                    }
                    p++
                }
            }
        }
        return -1
    }
}
