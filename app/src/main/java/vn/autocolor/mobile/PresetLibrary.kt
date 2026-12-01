package vn.autocolor.mobile

import android.util.Base64
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.text.Collator
import java.util.Locale
import java.util.zip.Inflater
import org.json.JSONArray
import org.json.JSONObject

/** Thư viện preset / LUT – chuyển nguyên logic buildLibrary / loadPreset của entry.cjs. */
class PresetLibrary(private val paths: AppPaths) {
    class Item(var id: Int, val name: String, val group: String, val kind: String, val file: File, val section: String)
    private class Root(val dir: File, val label: String?, val section: String)

    // Thứ tự hiển thị: bst1 → mine → 1000 (giống LIB_ROOTS của bản Windows)
    private val roots = listOf(
        Root(File(paths.presets, "Preset BST1"), null, "bst1"),
        Root(paths.myLuts, "Preset của tôi", "mine"),
        Root(File(paths.presets, "Thu vien preset"), null, "1000"),
    )
    private val sectionOrder = mapOf("bst1" to 0, "mine" to 1, "1000" to 2)

    @Volatile private var cache: List<Item>? = null

    fun invalidate() { cache = null }

    @Synchronized
    fun get(): List<Item> {
        cache?.let { return it }
        PresetInstaller.ready.await()
        val l = build()
        cache = l
        return l
    }

    fun listJson(): JSONArray {
        val a = JSONArray()
        for (it in get()) a.put(JSONObject().put("id", it.id).put("name", it.name).put("group", it.group).put("kind", it.kind).put("section", it.section))
        return a
    }

    private fun walk(dir: File, acc: MutableList<File>) {
        val ents = dir.listFiles() ?: return
        ents.sortBy { it.name }
        for (e in ents) {
            if (e.name == "__MACOSX" || e.name.startsWith("._") || e.name.startsWith(".")) continue
            if (e.isDirectory) walk(e, acc) else if (EXT_RE.containsMatchIn(e.name)) acc.add(e)
        }
    }

    private fun build(): List<Item> {
        val items = ArrayList<Item>()
        for (root in roots) {
            val files = ArrayList<File>()
            walk(root.dir, files)
            for (file in files) {
                val rel = file.relativeTo(root.dir).path
                val segs = rel.split(File.separatorChar).filter { it != "BST1" }
                val group = root.label ?: if (segs.size > 1) segs[0] else "Khác"
                val ext = file.extension.lowercase()
                var name = file.nameWithoutExtension
                var kind = if (ext == "cube") "cube" else "preset"
                if (ext == "xmp") {
                    val head = try { file.readText() } catch (e: Exception) { continue }
                    val m = NAME_RE.find(head)
                    if (m != null && m.groupValues[1].trim().isNotEmpty()) name = m.groupValues[1].trim().replace("&amp;", "&")
                    if (LOOK_RE.containsMatchIn(head)) kind = "profile"
                    if (!HAS_SETTINGS_RE.containsMatchIn(head)) continue
                }
                items.add(Item(items.size, name, group, kind, file, root.section))
            }
        }
        val coll = Collator.getInstance(Locale("vi")).apply { strength = Collator.TERTIARY }
        val sorted = items.sortedWith { a, b ->
            val s = (sectionOrder[a.section] ?: 9) - (sectionOrder[b.section] ?: 9)
            if (s != 0) s else {
                val g = coll.compare(a.group, b.group)
                if (g != 0) g else naturalCompare(coll, a.name, b.name)
            }
        }
        sorted.forEachIndexed { i, it -> it.id = i }
        return sorted
    }

    fun load(item: Item): JSONObject {
        val text = item.file.readText()
        if (item.kind == "cube") return JSONObject().put("kind", "cube").put("name", item.name).put("text", text)
        val p = Xmp.parseXmp(text)
        val warnings = JSONArray()
        val out = JSONObject().put("kind", item.kind).put("name", item.name).put("settings", Xmp.toJson(p.settings))
            .put("look", JSONObject.NULL).put("table", JSONObject.NULL)
        fun getTable(hash: Any?): Any {
            if (hash !is String || hash.isEmpty() || !p.tables.containsKey(hash)) return JSONObject.NULL
            return try { Xmp.decodeTable(p.tables[hash]!!) } catch (e: Exception) { warnings.put("Không đọc được bảng màu: " + e.message); JSONObject.NULL }
        }
        out.put("table", getTable(p.settings["RGBTable"]))
        p.look?.let { look ->
            out.put("look", JSONObject().put("name", look.name).put("amount", look.amount)
                .put("settings", Xmp.toJson(look.settings)).put("table", getTable(look.settings["RGBTable"])))
        }
        val s = p.settings
        if (truthy(s["MaskGroupBasedCorrections"]) || text.contains("MaskGroupBasedCorrections")) warnings.put("Có mask cục bộ (bỏ qua)")
        if (text.contains("crs:PointColors")) warnings.put("Có Point Color (bỏ qua)")
        if (s["Temperature"] is Double && !truthy(s["IncrementalTemperature"])) warnings.put("Cân bằng trắng tuyệt đối chỉ dành cho RAW (bỏ qua)")
        out.put("warnings", warnings)
        return out
    }

    companion object {
        private val EXT_RE = Regex("\\.(xmp|cube)$", RegexOption.IGNORE_CASE)
        val NAME_RE = Regex("<crs:Name>\\s*<rdf:Alt>\\s*<rdf:li[^>]*>([^<]+)</rdf:li>")
        private val LOOK_RE = Regex("crs:PresetType=\"Look\"")
        private val HAS_SETTINGS_RE = Regex("crs:(PresetType|HasSettings|Exposure2012|ToneCurve)")

        fun truthy(v: Any?): Boolean = when (v) {
            null -> false
            is Boolean -> v
            is Double -> v != 0.0 && !v.isNaN()
            is String -> v.isNotEmpty()
            else -> true
        }

        /** So sánh tên kiểu localeCompare(…, 'vi', { numeric: true }). */
        fun naturalCompare(coll: Collator, a: String, b: String): Int {
            val ra = Regex("\\d+|\\D+").findAll(a).map { it.value }.toList()
            val rb = Regex("\\d+|\\D+").findAll(b).map { it.value }.toList()
            for (i in 0 until minOf(ra.size, rb.size)) {
                val x = ra[i]; val y = rb[i]
                val c = if (x[0].isDigit() && y[0].isDigit()) {
                    val bx = x.trimStart('0').ifEmpty { "0" }; val by = y.trimStart('0').ifEmpty { "0" }
                    if (bx.length != by.length) bx.length - by.length else bx.compareTo(by)
                } else coll.compare(x, y)
                if (c != 0) return c
            }
            return ra.size - rb.size
        }
    }
}

/** Đọc preset Lightroom / Camera Raw (.xmp) – chuyển nguyên từ entry.cjs. */
object Xmp {
    class Look(val name: String, val amount: Double, val settings: LinkedHashMap<String, Any>)
    class Parsed(val settings: LinkedHashMap<String, Any>, val look: Look?, val tables: Map<String, String>)

    private val NUM = Regex("^[+-]?\\d+(\\.\\d+)?$")
    private val ATTR = Regex("crs:(\\w+)=\"([^\"]*)\"")
    private val ELEM = Regex("<crs:(\\w+)>([^<]*)</crs:\\1>")
    private val CURVE = Regex("<crs:(ToneCurve\\w*)>\\s*<rdf:Seq>([\\s\\S]*?)</rdf:Seq>")
    private val CURVE_PT = Regex("<rdf:li>\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*</rdf:li>")
    private val NAME = Regex("<crs:Name>\\s*<rdf:Alt>\\s*<rdf:li[^>]*>([^<]*)</rdf:li>")
    private val GROUP = Regex("<crs:Group>\\s*<rdf:Alt>\\s*<rdf:li[^>]*>([^<]*)</rdf:li>")
    private val LOOK_FULL = Regex("<crs:Look\\b[\\s\\S]*?</crs:Look>")
    private val LOOK_SELF = Regex("<crs:Look\\b[^>]*/>")
    private val TABLE = Regex("crs:Table_([0-9A-Fa-f]+)=\"([^\"]+)\"")

    fun parseBlock(text: String): LinkedHashMap<String, Any> {
        val s = LinkedHashMap<String, Any>()
        for (m in ATTR.findAll(text)) s[m.groupValues[1]] = conv(m.groupValues[2])
        for (m in ELEM.findAll(text)) s[m.groupValues[1]] = conv(m.groupValues[2])
        for (m in CURVE.findAll(text)) {
            val pts = CURVE_PT.findAll(m.groupValues[2]).map { doubleArrayOf(it.groupValues[1].toDouble(), it.groupValues[2].toDouble()) }.toList()
            if (pts.size >= 2) s[m.groupValues[1]] = pts
        }
        NAME.find(text)?.let { s["__name"] = decodeEntities(it.groupValues[1]) }
        GROUP.find(text)?.let { s["__group"] = decodeEntities(it.groupValues[1]) }
        return s
    }

    private fun conv(v: String): Any = when {
        NUM.matches(v) -> v.toDouble()
        v == "True" -> true
        v == "False" -> false
        else -> decodeEntities(v)
    }

    private fun decodeEntities(v: String) = v.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
        .replace("&quot;", "\"").replace(Regex("&#39;|&apos;"), "'")

    fun parseXmp(text: String): Parsed {
        var lookText: String? = null
        var main = text
        val lk = LOOK_FULL.find(text) ?: LOOK_SELF.find(text)
        if (lk != null) { lookText = lk.value; main = text.replaceFirst(lk.value, "") }
        val tables = HashMap<String, String>()
        for (m in TABLE.findAll(text)) tables[m.groupValues[1]] = m.groupValues[2]
        main = TABLE.replace(main, "")
        val settings = parseBlock(main)
        var look: Look? = null
        if (lookText != null) {
            val ls = parseBlock(TABLE.replace(lookText, ""))
            val nm = (ls["Name"] as? String)?.takeIf { it.isNotEmpty() } ?: (ls["__name"] as? String) ?: ""
            look = Look(nm, (ls["Amount"] as? Double) ?: 1.0, ls)
        }
        return Parsed(settings, look, tables)
    }

    fun toJson(s: Map<String, Any>): JSONObject {
        val o = JSONObject()
        for ((k, v) in s) {
            when (v) {
                is List<*> -> {
                    val a = JSONArray()
                    for (p in v) { val d = p as DoubleArray; a.put(JSONArray().put(d[0]).put(d[1])) }
                    o.put(k, a)
                }
                else -> o.put(k, v)
            }
        }
        return o
    }

    // ---- Bảng màu Table_ của Adobe: Base85 biến thể → zlib → lưới RGB 3D ----
    private const val ALPHA = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?`'|()[]{}@%\$#"
    private val MAP = IntArray(128) { -1 }.also { m -> ALPHA.forEachIndexed { i, c -> m[c.code] = i } }

    fun decodeAdobeBase85(s: String): ByteArray {
        val out = ByteArray(((s.length + 4) / 5) * 4)
        var o = 0
        var i = 0
        while (i < s.length) {
            val end = minOf(i + 5, s.length)
            var x = 0L
            var mul = 1L
            for (j in i until end) {
                val c = s[j].code
                x += (if (c < 128) MAP[c] else -1) * mul
                mul *= 85
            }
            val n = if (end - i == 5) 4 else end - i - 1
            for (k in 0 until n) { out[o++] = Math.floorMod(x, 256L).toByte(); x = Math.floorDiv(x, 256L) }
            i += 5
        }
        return out.copyOf(o)
    }

    fun decodeTable(str: String): JSONObject {
        val bytes = decodeAdobeBase85(str)
        val inf = Inflater()
        inf.setInput(bytes, 4, bytes.size - 4)
        val raw = java.io.ByteArrayOutputStream(bytes.size * 4)
        val buf = ByteArray(1 shl 16)
        while (!inf.finished()) {
            val n = inf.inflate(buf)
            if (n == 0 && (inf.needsInput() || inf.needsDictionary())) break
            raw.write(buf, 0, n)
        }
        inf.end()
        return readRgbTable(raw.toByteArray())
    }

    /** Dữ liệu [r][g][b] (b chạy nhanh nhất) như DNG SDK; trả data dạng base64 của Uint16 LE (đúng định dạng frontend đọc). */
    fun readRgbTable(raw: ByteArray): JSONObject {
        val dv = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN)
        val type = dv.getInt(0).toLong() and 0xffffffffL
        val dims = dv.getInt(8).toLong() and 0xffffffffL
        val div = (dv.getInt(12).toLong() and 0xffffffffL).toInt()
        if (type != 1L || dims != 3L || div < 2 || div > 128) throw IllegalArgumentException("Bảng màu không hỗ trợ (type $type, dims $dims)")
        val n = div * div * div
        val data = ByteBuffer.allocate(n * 6).order(ByteOrder.LITTLE_ENDIAN)
        var off = 16
        for (r in 0 until div) {
            val nr = ((r.toLong() * 0xffff + (div shr 1)) / (div - 1)).toInt()
            for (g in 0 until div) {
                val ng = ((g.toLong() * 0xffff + (div shr 1)) / (div - 1)).toInt()
                for (b in 0 until div) {
                    val nb = ((b.toLong() * 0xffff + (div shr 1)) / (div - 1)).toInt()
                    data.putShort(((nr + (dv.getShort(off).toInt() and 0xffff)) and 0xffff).toShort())
                    data.putShort(((ng + (dv.getShort(off + 2).toInt() and 0xffff)) and 0xffff).toShort())
                    data.putShort(((nb + (dv.getShort(off + 4).toInt() and 0xffff)) and 0xffff).toShort())
                    off += 6
                }
            }
        }
        var primaries = 0L; var gamma = 1L; var gamut = 0L; var min = 0.0; var max = 2.0
        if (raw.size >= off + 12) {
            primaries = dv.getInt(off).toLong() and 0xffffffffL
            gamma = dv.getInt(off + 4).toLong() and 0xffffffffL
            gamut = dv.getInt(off + 8).toLong() and 0xffffffffL
        }
        if (raw.size >= off + 28) { min = dv.getDouble(off + 12); max = dv.getDouble(off + 20) }
        return JSONObject().put("div", div).put("primaries", primaries).put("gamma", gamma).put("gamut", gamut)
            .put("min", min).put("max", max).put("data", Base64.encodeToString(data.array(), Base64.NO_WRAP))
    }
}
