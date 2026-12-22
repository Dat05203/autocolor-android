// Lớp bọc bộ dựng hình gốc (bản gốc phục vụ ở /js/gl.orig.mjs, không sửa): thêm chỉnh theo vùng (mask) và xóa phông.
// Mọi mask được cộng sẵn trên CPU thành 3 bảng thông số (RGBA16F, cạnh dài 640) nên GPU tốn như nhau dù có 1 hay 8 mask.
// Không có mask và không xóa phông → uLM = 0, uBokeh = 0: kết quả y như bản gốc.
// Phần thêm vào shader được chèn theo mốc chữ; thiếu mốc hoặc biên dịch lỗi → dùng shader gốc, tắt mask (this.maskOk = false).
export * from './gl.orig.mjs';
import { Renderer as Base } from './gl.orig.mjs';

const HEAD = `
uniform float uLM, uBokeh, uShowM, uBN;
uniform sampler2D uLA, uLB, uLC;   // A: EV, nhiệt độ, tint, bão hòa · B: sáng, tối, trắng, đen · C: tương phản, nền mờ, lớp phủ
vec3 locGain(vec4 a){
  vec3 g = exp2(vec3(1.2 * a.y, -0.8 * a.z, -1.2 * a.y));
  return g / dot(g, vec3(0.2126,0.7152,0.0722)) * exp2(a.x);
}
float toL(float v){ return v <= 0.04045 ? v/12.92 : pow((v+0.055)/1.055, 2.4); }
`;
const TAIL = `
// Chỉnh theo vùng cho ảnh thường (JPEG…): trên ánh sáng tuyến tính, trước Match / Preset như ảnh RAW
vec3 locTone(vec3 c, vec4 a, vec4 b, float ct){
  vec3 v = vec3(toL(c.r), toL(c.g), toL(c.b)) * locGain(a);
  float s = log2(max(luma(v), 1e-4) / 0.18);
  float ev = b.x * 1.3 * smoothstep(0.0, 2.4, s) + b.y * 1.5 * smoothstep(0.0, 3.2, -s) * smoothstep(-9.0, -6.0, s)
           + b.z * 0.6 * smoothstep(0.8, 2.4, s) + b.w * 1.0 * smoothstep(1.2, 5.0, -s) + ct * 0.9 * tanh(s / 2.0);
  v *= exp2(ev);
  float mx = max(v.r, max(v.g, v.b)), up = smoothstep(0.0, 0.5, a.x + ev);
  if (mx > 0.8 && up > 0.0) { float n = 0.8 + 0.2 * (1.0 - exp(-(mx - 0.8) / 0.2)); v *= mix(1.0, n / mx, up); }
  v = clamp(v, 0.0, 1.0);
  return vec3(toS(v.r), toS(v.g), toS(v.b));
}
// Xóa phông: gom mẫu trên đĩa tròn trong ánh sáng tuyến tính; mẫu rơi vào chủ thể bị bỏ để màu người không lem ra nền
vec3 bokehAt(vec2 p, float amt){
  float R = uBokeh * amt * 0.028 * max(uSize.x, uSize.y), lod = max(0.0, log2(max(R * 1.9 / sqrt(uBN), 1.0)));
  vec3 s = vec3(0.0); float ws = 0.0;
  float rot = hash(floor(p * uSize * 0.5)) * 6.2832;
  for (int i = 0; i < 48; i++) {
    if (float(i) >= uBN) break;
    float r = sqrt((float(i) + 0.5) / uBN), t = float(i) * 2.39996 + rot;
    vec2 q = p + vec2(cos(t), sin(t)) * r * R / uSize;
    float w = i == 0 ? 0.02 : smoothstep(0.25, 0.9, texture(uLC, q).g) + 1e-4;
    vec3 e = textureLod(uImg, q, lod).rgb;
    e = uRaw > 0.5 ? rawLin(e) : e * e;
    w *= 1.0 + 2.0 * smoothstep(0.5, 1.0, luma(e)); // điểm sáng nở thành đốm
    s += e * w; ws += w;
  }
  s /= ws;
  return rawDev(uRaw > 0.5 ? (log2(s + 1.0/512.0) + 9.0) / 14.0 : sqrt(s), p);
}
`;
const APPLY = `
  if (uBokeh > 0.001) {
    float bm = texture(uLC, suv).g;
    if (bm > 0.01) c = mix(c, bokehAt(suv, bm), smoothstep(0.02, 0.35, bm));
  }
  if (uLM > 0.5) {
    vec4 la = texture(uLA, suv);
    if (uRaw < 0.5) { vec4 lb = texture(uLB, suv); float ct = texture(uLC, suv).r;
      if (la.x != 0.0 || la.y != 0.0 || la.z != 0.0 || ct != 0.0 || dot(abs(lb), vec4(1.0)) > 0.0) c = locTone(c, la, lb, ct); }
    if (la.w != 0.0) { float l = luma(c); c = clamp(l + (c - l) * max(0.0, 1.0 + la.w), 0.0, 1.0); }
  }
`;
function patch(fs) {
  const once = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('shader gốc đã đổi: ' + a.slice(0, 40)); return s.replace(a, () => b); };
  let s = once(fs, 'float hash(vec2 p){', HEAD + 'float hash(vec2 p){');
  const i0 = s.indexOf('vec3 rawDev('), i1 = s.indexOf('// Làm mờ nhanh');
  if (i0 < 0 || i1 < i0) throw new Error('không thấy rawDev');
  // RAW: cộng thông số của vùng vào đúng công thức ánh sáng cảnh của bản gốc (kéo sáng xuống vẫn lấy lại được chi tiết RAW)
  let r = s.slice(i0, i1).replaceAll('uRawT', 'lT').replaceAll('uRawU', 'lU').replaceAll('uRawG', 'lG');
  r = once(r, '  vec3 v = rawLin(e);', `  vec4 lT = uRawT, lU = uRawU, lG = uRawG;
  if (uLM > 0.5) {
    vec4 la = texture(uLA, p), lb = texture(uLB, p); vec3 lg = locGain(la);
    lG.rgb *= lg; lG.a = max(1.0, lG.a * max(1.0, max(lg.r, max(lg.g, lg.b))));
    lT.xy += lb.xy * 2.0; lU.xy += lb.zw; lU.z += texture(uLC, p).r;
  }
  vec3 v = rawLin(e);`);
  s = s.slice(0, i0) + r + TAIL + s.slice(i1);
  s = once(s, '  // --- Tối góc do ống kính ---', APPLY + '  // --- Tối góc do ống kính ---');
  return once(s, '  if (uDith > 0.5) {', `  if (uShowM > 0.5) r = mix(r, vec3(0.95, 0.15, 0.12), 0.55 * texture(uLC, suv).b);
  if (uDith > 0.5) {`);
}

const NAMES = ['uLM', 'uBokeh', 'uShowM', 'uBN', 'uLA', 'uLB', 'uLC'];
export class Renderer extends Base {
  _program(vs, fs) {
    try { const p = super._program(vs, patch(fs)); this.maskOk = true; return p; }
    catch (e) { console.error('mask: dùng shader gốc –', e.message); this.maskOk = false; return super._program(vs, fs); }
  }
  constructor(canvas) {
    super(canvas);
    this.loc = { on: false, bokeh: 0, show: false, live: false };
    if (!this.maskOk) return;
    this.mu = {}; for (const n of NAMES) this.mu[n] = this.gl.getUniformLocation(this.prog, n);
    // mỗi bảng 2 texture luân phiên + số 16-bit: đo trên Mali-G71, nạp 1 bảng rồi vẽ 156 → 71 ms (không nạp: 64 ms)
    this.locPair = [0, 1, 2].map(() => [this.gl.createTexture(), this.gl.createTexture()]);
    this.locTex = this.locPair.map((p) => p[0]); this.locKey = [null, null, null]; this.half = null;
    this.setLocal(null);
  }
  // t: { w, h, A, B, C } mỗi bảng { key, fill() → Float32Array RGBA }, chỉ nạp khi key đổi; hoặc null = tắt. o: { bokeh 0..1, show }
  setLocal(t, o = {}) {
    if (!this.maskOk) return;
    const gl = this.gl;
    this.loc.on = !!t && o.tone !== false; this.loc.bokeh = t ? o.bokeh || 0 : 0; this.loc.show = !!t && !!o.show;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.locPair.forEach((pair, i) => {
      if (!t && this.locTex[i]._w) return; // tắt: giữ bảng cũ, shader không đọc tới
      const src = t && [t.A, t.B, t.C][i], w = t ? t.w : 1, h = t ? t.h : 1;
      if (src && this.locKey[i] === src.key) return;
      const tex = pair[this.locTex[i] === pair[0] ? 1 : 0], f = src ? src.fill() : new Float32Array(4);
      let d = f, type = gl.FLOAT;
      if (self.Float16Array) { // WebView mới; bản cũ vẫn nạp số 32-bit
        if (!this.half || this.half.length !== f.length) this.half = new Float16Array(f.length);
        this.half.set(f); d = new Uint16Array(this.half.buffer); type = gl.HALF_FLOAT;
      }
      gl.activeTexture(gl.TEXTURE8 + i); gl.bindTexture(gl.TEXTURE_2D, tex);
      if (tex._w === w && tex._h === h) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, type, d);
      else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, type, d); tex._w = w; tex._h = h;
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      }
      this.locTex[i] = tex; this.locKey[i] = src ? src.key : null;
    });
    gl.activeTexture(gl.TEXTURE0);
  }
  setImage(source, w, h, hdr) {
    super.setImage(source, w, h, hdr);
    this.source = source;
    this.onImage && this.onImage(source); // mask người / nền phải tính lại cho ảnh mới (kể cả khi xuất hàng loạt)
  }
  _draw(w, h, flip, split, showOrig, y0, dith) {
    if (this.maskOk) {
      const gl = this.gl, u = this.mu, L = this.loc;
      gl.useProgram(this.prog);
      this.locTex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE8 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
      gl.uniform1i(u.uLA, 8); gl.uniform1i(u.uLB, 9); gl.uniform1i(u.uLC, 10);
      gl.uniform1f(u.uLM, L.on ? 1 : 0); gl.uniform1f(u.uBokeh, L.bokeh);
      gl.uniform1f(u.uShowM, L.show && !flip ? 1 : 0);  // lớp phủ đỏ không bao giờ vào ảnh xuất
      gl.uniform1f(u.uBN, flip ? 48 : L.live ? 12 : 24); // xem trước ít mẫu cho mượt, xuất đủ 48
    }
    super._draw(w, h, flip, split, showOrig, y0, dith);
  }
}
