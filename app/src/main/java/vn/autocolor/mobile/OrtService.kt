package vn.autocolor.mobile

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import org.json.JSONArray
import org.json.JSONObject

/**
 * Chạy model ONNX bằng ONNX Runtime gốc của Android thay cho onnxruntime-web (WASM 1 luồng trong WebView):
 * nhiều luồng CPU, không bị giới hạn bộ nhớ WASM (SAM và LaMa bị lỗi hết bộ nhớ trong WebView).
 * Model đọc thẳng từ APK bằng ánh xạ bộ nhớ (file .onnx không nén), không chép ra ngoài.
 *
 * Gói nhị phân dùng cho cả yêu cầu và trả lời:
 *   [uint32 LE: độ dài JSON][JSON {"tensors":[{name,type,dims,offset,length}]}][dữ liệu thô, thứ tự byte LE]
 */
class OrtService(private val ctx: Context) {
    private val env: OrtEnvironment by lazy { OrtEnvironment.getEnvironment() }
    private val sessions = HashMap<String, OrtSession>()
    // 4 luồng: đủ nhanh trên máy 8 nhân (2 nhân lớn + 6 nhỏ) mà không nhân đôi bộ nhớ tạm mỗi luồng
    val threads = Runtime.getRuntime().availableProcessors().coerceIn(1, 4)

    // Model không dùng 45 giây thì nhả RAM (LaMa giữ ~500 MB) – nạp lại từ bản đã tối ưu khi cần
    private val idle = java.util.concurrent.Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "ort-idle").apply { isDaemon = true } }
    private val lastUse = HashMap<String, Long>()
    private fun touch(asset: String) {
        synchronized(this) { lastUse[asset] = System.currentTimeMillis() }
        idle.schedule({
            synchronized(this) {
                val t = lastUse[asset] ?: return@synchronized
                if (System.currentTimeMillis() - t >= IDLE_MS - 100 && sessions.containsKey(asset)) {
                    release(asset); lastUse.remove(asset); AppLog.log("ORT: nhả $asset (không dùng ${IDLE_MS / 1000} giây)")
                }
            }
        }, IDLE_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
    }
    private companion object { const val IDLE_MS = 45_000L }

    /** Đường dẫn web của trang → tài nguyên trong APK. Chỉ cho phép các model đã biết. */
    fun assetFor(url: String): String? = when {
        url.startsWith("/models/") && url.endsWith(".onnx") -> "models/" + url.substringAfterLast('/')
        url == "/vendor/faceparse/face_parsing_resnet18.onnx" -> "public/vendor/faceparse/face_parsing_resnet18.onnx"
        else -> null
    }

    @Synchronized
    fun session(asset: String): OrtSession = sessions[asset] ?: run {
        // máy 3 GB RAM: chỉ giữ 1 model trong bộ nhớ (SAM + LaMa + face parsing cùng lúc có thể làm Android tắt app)
        sessions.keys.toList().forEach { k -> if (k != asset) sessions.remove(k)?.close() }
        val t0 = System.currentTimeMillis()
        val opts = OrtSession.SessionOptions().apply {
            setIntraOpNumThreads(threads)
            setMemoryPatternOptimization(false) // không giữ sẵn vùng nhớ theo mẫu
            setCPUArenaAllocator(false)          // trả RAM ngay sau mỗi lần chạy (máy RAM thấp)
        }
        // Lần đầu: tối ưu đồ thị (chậm, ~30 giây với LaMa) và lưu bản đã tối ưu; các lần sau nạp thẳng bản đó
        val cache = java.io.File(java.io.File(ctx.cacheDir, "ort"), asset.substringAfterLast('/') + ".v${BuildConfigCompat.versionCode(ctx)}.opt.onnx")
        val s = if (cache.isFile && cache.length() > 0) {
            opts.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.NO_OPT)
            env.createSession(cache.path, opts)
        } else {
            cache.parentFile?.apply { mkdirs(); listFiles()?.filter { it.name.startsWith(asset.substringAfterLast('/')) }?.forEach { it.delete() } }
            opts.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
            opts.setOptimizedModelFilePath(cache.path)
            val fd = ctx.assets.openFd(asset)
            val buf = FileInputStream(fd.fileDescriptor).channel.use { it.map(FileChannel.MapMode.READ_ONLY, fd.startOffset, fd.length) }
            fd.close()
            env.createSession(buf, opts)
        }
        sessions[asset] = s
        AppLog.log("ORT: nạp $asset ${System.currentTimeMillis() - t0} ms · $threads luồng")
        s
    }

    /** RAM cần (ước lượng từ đo trên máy 3 GB) – không đủ thì báo lỗi thay vì để Android tắt app. */
    private fun needMb(asset: String) = when {
        asset.endsWith("vision_encoder.onnx") -> 2100L   // SAM 1024 px: đo được trên 1,8 GB
        asset.endsWith("lama_fp32.onnx") -> 600L         // phần chạy (model đã nạp sẵn); cả app đo được ~780 MB
        else -> 450L
    }
    fun checkMemory(asset: String) {
        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
        val mi = android.app.ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        val free = mi.availMem / 1_048_576
        if (free < needMb(asset)) {
            AppLog.log("ORT: không đủ RAM cho $asset (còn $free MB, cần ~${needMb(asset)} MB)")
            throw IllegalStateException(if (asset.endsWith("vision_encoder.onnx"))
                "máy không đủ RAM để AI tự khoanh vật (còn trống $free MB, cần khoảng ${needMb(asset)} MB). Hãy dùng \"Tô tay\" để chọn vật cần xóa."
            else "máy không đủ RAM (còn trống $free MB, cần khoảng ${needMb(asset)} MB). Hãy đóng bớt app khác rồi thử lại.")
        }
    }

    fun info(asset: String): JSONObject {
        val s = session(asset)
        touch(asset)
        return JSONObject().put("inputNames", JSONArray(s.inputNames.toList())).put("outputNames", JSONArray(s.outputNames.toList())).put("threads", threads)
    }

    fun run(asset: String, body: ByteArray): ByteArray {
        checkMemory(asset)
        val s = session(asset)
        val bb = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN)
        val hl = bb.getInt(0)
        val head = JSONObject(String(body, 4, hl, Charsets.UTF_8))
        val base = 4 + hl
        val inputs = LinkedHashMap<String, OnnxTensor>()
        try {
            val arr = head.getJSONArray("tensors")
            for (i in 0 until arr.length()) {
                val t = arr.getJSONObject(i)
                val dims = t.getJSONArray("dims").let { d -> LongArray(d.length()) { d.getLong(it) } }
                val slice = ByteBuffer.allocateDirect(t.getInt("length")).order(ByteOrder.nativeOrder())
                slice.put(body, base + t.getInt("offset"), t.getInt("length")).rewind()
                inputs[t.getString("name")] = when (t.getString("type")) {
                    "float32" -> OnnxTensor.createTensor(env, slice.asFloatBuffer(), dims)
                    "int64" -> OnnxTensor.createTensor(env, slice.asLongBuffer(), dims)
                    "int32" -> OnnxTensor.createTensor(env, slice.asIntBuffer(), dims)
                    else -> throw IllegalArgumentException("kiểu tensor chưa hỗ trợ: ${t.getString("type")}")
                }
            }
            val t0 = System.currentTimeMillis()
            touch(asset)
            s.run(inputs).use { res ->
                AppLog.log("ORT: chạy $asset ${System.currentTimeMillis() - t0} ms")
                touch(asset)
                val metas = JSONArray(); val datas = ArrayList<ByteArray>(); var off = 0
                for ((name, v) in res) {
                    val t = v as OnnxTensor
                    val info = t.info
                    val (type, bytes) = when (info.type) {
                        ai.onnxruntime.OnnxJavaType.FLOAT -> "float32" to toBytes(t.floatBuffer.let { fb -> ByteBuffer.allocate(fb.remaining() * 4).order(ByteOrder.LITTLE_ENDIAN).also { it.asFloatBuffer().put(fb) } })
                        ai.onnxruntime.OnnxJavaType.INT64 -> "int64" to toBytes(t.longBuffer.let { lb -> ByteBuffer.allocate(lb.remaining() * 8).order(ByteOrder.LITTLE_ENDIAN).also { it.asLongBuffer().put(lb) } })
                        ai.onnxruntime.OnnxJavaType.INT32 -> "int32" to toBytes(t.intBuffer.let { ib -> ByteBuffer.allocate(ib.remaining() * 4).order(ByteOrder.LITTLE_ENDIAN).also { it.asIntBuffer().put(ib) } })
                        else -> throw IllegalStateException("kiểu đầu ra chưa hỗ trợ: ${info.type}")
                    }
                    metas.put(JSONObject().put("name", name).put("type", type).put("dims", JSONArray(info.shape.toList())).put("offset", off).put("length", bytes.size))
                    datas.add(bytes); off += bytes.size
                }
                val hj = JSONObject().put("tensors", metas).toString().toByteArray(Charsets.UTF_8)
                val out = ByteArrayOutputStream(4 + hj.size + off)
                DataOutputStream(out).apply { writeInt(Integer.reverseBytes(hj.size)); write(hj); datas.forEach { write(it) } }
                return out.toByteArray()
            }
        } finally { inputs.values.forEach { it.close() } }
    }

    private fun toBytes(b: ByteBuffer): ByteArray = b.array()

    @Synchronized
    fun release(asset: String) { sessions.remove(asset)?.close() }
}
