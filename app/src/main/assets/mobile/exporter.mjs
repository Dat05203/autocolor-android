// Lớp bọc bộ xuất gốc của AutoColor (bản gốc được phục vụ ở /js/exporter.orig.mjs, không sửa).
// Thêm cho điện thoại: cắt khung / xoay 90° / lật, cỡ theo nền tảng (Facebook, Instagram…), watermark, nén theo dung lượng.
// Không bật mục nào → gọi thẳng bộ xuất gốc, kết quả y như bản Windows.
// Mã hóa JPEG / PNG / TIFF, EXIF, hồ sơ màu sRGB vẫn do bộ xuất gốc làm: lớp này chỉ đưa vào các dải điểm ảnh đã biến đổi.
export * from './exporter.orig.mjs';
import { exportImage as origExport, unsharp } from './exporter.orig.mjs';

const SHARP = { none: 0, low: 0.5, mid: 0.9, high: 1.5 };

// Gom toàn bộ ảnh từ bộ dựng hình gốc. bits 8 → RGBA Uint8, 16 → RGB Uint16
async function gather(renderer, bits, dither) {
  const W = renderer.imgW, H = renderer.imgH, C = bits === 16 ? 3 : 4;
  const out = bits === 16 ? new Uint16Array(W * H * C) : new Uint8ClampedArray(W * H * C);
  for await (const s of renderer.exportStrips(bits, dither)) out.set(s.data, s.y * W * C);
  return out;
}

// Cắt + xoay + lật, không nội suy (chép nguyên điểm ảnh). Ảnh hiển thị = lật(xoay(gốc)); (x0, y0, cw, ch) tính trên ảnh hiển thị.
function transform(src, W, H, C, rot, flip, x0, y0, cw, ch) {
  const dst = new src.constructor(cw * ch * C), DW = rot % 180 ? H : W;
  if (!rot && !flip) {
    for (let j = 0; j < ch; j++) dst.set(src.subarray(((y0 + j) * W + x0) * C, ((y0 + j) * W + x0 + cw) * C), j * cw * C);
    return dst;
  }
  let o = 0;
  for (let j = 0; j < ch; j++) {
    const v = y0 + j;
    for (let i = 0; i < cw; i++) {
      const u = flip ? DW - 1 - (x0 + i) : x0 + i;
      let sx, sy;
      if (rot === 90) { sx = v; sy = H - 1 - u; } else if (rot === 180) { sx = W - 1 - u; sy = H - 1 - v; } else if (rot === 270) { sx = W - 1 - v; sy = u; } else { sx = u; sy = v; }
      const s = (sy * W + sx) * C;
      for (let c = 0; c < C; c++) dst[o++] = src[s + c];
    }
  }
  return dst;
}

// Thu nhỏ theo trung bình diện tích trên ánh sáng tuyến tính (giống bước thu nhỏ RAW phía máy chủ): không răng cưa, không nhòe
let LIN = null, SRGB = null;
function tables() {
  if (LIN) return;
  LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const x = i / 255; LIN[i] = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }
  SRGB = new Uint8ClampedArray(4097);
  for (let i = 0; i <= 4096; i++) { const x = i / 4096; SRGB[i] = Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)); }
}
function taps(n, m) {
  const s = n / m, idx = [], wt = [];
  for (let k = 0; k < m; k++) {
    const a = k * s, b = a + s, i0 = Math.floor(a), i1 = Math.min(n, Math.ceil(b)), I = [], Wt = [];
    for (let i = i0; i < i1; i++) { const w = Math.min(b, i + 1) - Math.max(a, i); if (w > 1e-6) { I.push(i); Wt.push(w / s); } }
    idx.push(I); wt.push(Wt);
  }
  return [idx, wt];
}
function downscale(src, w, h, ow, oh) {
  if (ow === w && oh === h) return src;
  tables();
  const [hx, hw] = taps(w, ow), [vy, vw] = taps(h, oh), tmp = new Float32Array(ow * h * 3);
  for (let y = 0; y < h; y++) {
    const row = y * w * 4, trow = y * ow * 3;
    for (let k = 0; k < ow; k++) {
      const I = hx[k], Wt = hw[k]; let r = 0, g = 0, b = 0;
      for (let t = 0; t < I.length; t++) { const p = row + I[t] * 4, q = Wt[t]; r += LIN[src[p]] * q; g += LIN[src[p + 1]] * q; b += LIN[src[p + 2]] * q; }
      tmp[trow + k * 3] = r; tmp[trow + k * 3 + 1] = g; tmp[trow + k * 3 + 2] = b;
    }
  }
  const out = new Uint8ClampedArray(ow * oh * 4), acc = new Float32Array(ow * 3);
  for (let j = 0; j < oh; j++) {
    acc.fill(0);
    const I = vy[j], Wt = vw[j];
    for (let t = 0; t < I.length; t++) { const base = I[t] * ow * 3, q = Wt[t]; for (let k = 0; k < ow * 3; k++) acc[k] += tmp[base + k] * q; }
    for (let k = 0, o = j * ow * 4; k < ow; k++, o += 4) {
      out[o] = SRGB[Math.min(4096, Math.max(0, Math.round(acc[k * 3] * 4096)))];
      out[o + 1] = SRGB[Math.min(4096, Math.max(0, Math.round(acc[k * 3 + 1] * 4096)))];
      out[o + 2] = SRGB[Math.min(4096, Math.max(0, Math.round(acc[k * 3 + 2] * 4096)))];
      out[o + 3] = 255;
    }
  }
  return out;
}

// "Bộ dựng hình" giả: trả các dải từ bộ đệm đã biến đổi để bộ xuất gốc mã hóa như bình thường
const fake = (w, h, data, C) => ({
  imgW: w, imgH: h,
  async *exportStrips() { for (let y = 0; y < h; y += 256) { const n = Math.min(256, h - y); yield { y, h: n, data: data.slice(y * w * C, (y + n) * w * C) }; } },
});

export async function exportImage(renderer, opt, file, edited) {
  if (window.ACM_MASK) await window.ACM_MASK.ready(); // chờ AI tách người của đúng ảnh này rồi mới xuất
  const M = window.ACM_EXPORT;
  const W = renderer.imgW, H = renderer.imgH;
  const job = M && M.job ? M.job(file, W, H, opt) : null;
  if (!job) return origExport(renderer, opt, file, edited);
  const tif = opt.format === 'tif';
  const cr = job.crop || null, rot = cr ? cr.rot || 0 : 0, flip = !!(cr && cr.flip);
  const DW = rot % 180 ? H : W, DH = rot % 180 ? W : H;
  // khung trên ảnh hiển thị (đã xoay / lật), đơn vị điểm ảnh
  const r = cr ? { x: cr.x * DW, y: cr.y * DH, w: cr.w * DW, h: cr.h * DH } : { x: 0, y: 0, w: DW, h: DH };
  const size = tif ? null : job.size;
  if (size && size.w) { // cắt giữa khung theo đúng tỉ lệ nền tảng
    const t = size.w / size.h, cur = r.w / r.h;
    if (Math.abs(cur / t - 1) > 0.002) {
      if (cur > t) { const nw = r.h * t; r.x += (r.w - nw) / 2; r.w = nw; } else { const nh = r.w / t; r.y += (r.h - nh) / 2; r.h = nh; }
    }
  }
  const x0 = Math.max(0, Math.min(DW - 1, Math.round(r.x))), y0 = Math.max(0, Math.min(DH - 1, Math.round(r.y)));
  const cw = Math.max(1, Math.min(DW - x0, Math.round(r.w))), ch = Math.max(1, Math.min(DH - y0, Math.round(r.h)));
  const info = { srcW: cw, srcH: ch, rot, flip, tag: job.tag || '' };

  if (tif) { // TIFF 16-bit: chỉ cắt / xoay / lật (để in ấn, không đổi cỡ, không watermark)
    const src = await gather(renderer, 16, false);
    const d = transform(src, W, H, 3, rot, flip, x0, y0, cw, ch);
    const res = await origExport(fake(cw, ch, d, 3), opt, file, false);
    M.report && M.report({ ...info, w: res.w, h: res.h });
    return res;
  }

  const src = await gather(renderer, 8, edited);
  let d = transform(src, W, H, 4, rot, flip, x0, y0, cw, ch), w = cw, h = ch;
  // cỡ đích: nền tảng (đúng w×h, hoặc giới hạn cạnh dài) hoặc "Kích thước" trong cài đặt xuất gốc. Không phóng to.
  let ow = w, oh = h;
  if (size && size.w) { if (w >= size.w && h >= size.h) { ow = size.w; oh = size.h; } else info.small = true; }
  else {
    const L = (size && size.long) || opt.long || 0;
    if (L > 0 && Math.max(w, h) > L) { const s = L / Math.max(w, h); ow = Math.max(1, Math.round(w * s)); oh = Math.max(1, Math.round(h * s)); }
  }
  const scaled = ow !== w || oh !== h;
  d = downscale(d, w, h, ow, oh); w = ow; h = oh;
  // làm nét sau thu nhỏ: theo cài đặt gốc; nền tảng có bật "làm nét cho mạng xã hội" thì ít nhất mức Nhẹ
  const amt = Math.max(SHARP[opt.sharpen] || 0, job.sharpen && scaled ? SHARP.low : 0);
  if (amt) unsharp(d, w, h, amt);
  if (job.wm && M.drawWatermark) {
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
    g.putImageData(new ImageData(d, w, h), 0, 0);
    await M.drawWatermark(g, w, h);
    d = g.getImageData(0, 0, w, h).data;
  }
  const f = fake(w, h, d, 4), o2 = { ...opt, long: 0, sharpen: 'none' };
  let res = await origExport(f, o2, file, false);
  // nén theo dung lượng tối đa: tìm chất lượng JPEG cao nhất còn vừa (60…chất lượng đang đặt)
  const limit = job.kb ? job.kb * 1024 : 0;
  info.q = opt.format === 'jpg' ? opt.quality : 0;
  if (limit && opt.format === 'jpg' && res.blob.size > limit) {
    let lo = 60, hi = Math.min(100, opt.quality) - 1, best = null;
    while (lo <= hi) {
      const q = (lo + hi) >> 1, t = await origExport(f, { ...o2, quality: q }, file, false);
      if (t.blob.size <= limit) { best = t; info.q = q; lo = q + 1; } else hi = q - 1;
    }
    if (best) res = best; else { res = await origExport(f, { ...o2, quality: 60 }, file, false); info.q = 60; info.over = true; }
  }
  M.report && M.report({ ...info, w: res.w, h: res.h, bytes: res.blob.size });
  return res;
}
