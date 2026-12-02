// Gợi ý sửa ảnh tự động (lấy cảm hứng từ "Tối ưu thông minh" của các app chỉnh ảnh điện thoại):
// đo ảnh đang hiển thị → phát hiện lỗi (thiếu / cháy sáng, trời cháy hoặc nhạt, ngược sáng, sương mờ, ám màu, màu nhạt,
// tương phản gắt, cảnh đêm) → mỗi lỗi một thẻ với cách sửa cụ thể, áp bằng 1 chạm qua đúng thanh trượt của bảng "Chỉnh"
// gốc (nên Hoàn tác / Làm lại của bản gốc vẫn dùng được). Không dùng model hay mã của app khác.
// Phân tích cảnh dùng lại scene.mjs của AutoColor (da, trời, cây lá, vùng trung tính, tông sáng tối, ám màu).
(() => {
  'use strict';
  const A = window.ACM;
  if (!A) return;
  const { $, $$, el, press } = A;
  const has = (c) => document.body.classList.contains(c);
  const cls = (c, on) => document.body.classList.toggle(c, on);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const SPARK = '<svg class="m-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 13.8 9a2 2 0 0 0 1.2 1.2l5.5 1.8-5.5 1.8a2 2 0 0 0-1.2 1.2L12 20.5 10.2 15A2 2 0 0 0 9 13.8L3.5 12 9 10.2A2 2 0 0 0 10.2 9z"/><path d="M19 3v3M17.5 4.5h3"/></svg>';

  let scene = null, spec = null; // module gốc: scene.mjs (phân tích cảnh), devspec.mjs (danh sách thanh trượt)
  const ready = Promise.all([import('/js/scene.mjs'), import('/js/devspec.mjs')]).then(([s, d]) => { scene = s; spec = d; }).catch((e) => console.warn('ai-suggest', e));

  // ---------- Đọc ảnh đang hiển thị (canvas WebGL giữ bộ đệm: preserveDrawingBuffer) ----------
  function grab() {
    const cv = $('#cv'); if (!cv || !cv.width || !$('#viewer')?.classList.contains('has')) return null;
    const s = Math.min(1, 480 / Math.max(cv.width, cv.height)), w = Math.max(8, Math.round(cv.width * s)), h = Math.max(8, Math.round(cv.height * s));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(cv, 0, 0, w, h);
    return { img: g.getImageData(0, 0, w, h), canvas: c };
  }
  // Khuôn mặt (ML Kit của app, như bản gốc dùng): biết chắc ảnh có người → nhận đúng "chân dung", đo da đúng chỗ
  const faceCache = new Map();
  async function faces(name, canvas) {
    if (faceCache.has(name)) return faceCache.get(name);
    let f = null;
    try {
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
      f = (await (await fetch('/api/faces', { method: 'POST', body: blob })).json()).faces;
    } catch { f = null; }
    if (f !== null) faceCache.set(name, f);
    return f;
  }

  // ---------- Đo ----------
  const LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const x = i / 255; LIN[i] = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }
  function measure(img) {
    const d = img.data, W = img.width, H = img.height, n = W * H, Ys = new Float32Array(n);
    let hi = 0, lo = 0, bright = 0, topN = 0, topWhite = 0, cS = 0, cN = 0, bS = 0, bN = 0;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const k = i * 4, r = d[k], g = d[k + 1], b = d[k + 2];
      const Y = 0.2126 * LIN[r] + 0.7152 * LIN[g] + 0.0722 * LIN[b], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      Ys[i] = Y;
      if (mx >= 250) hi++;
      if (Y < 0.0025) lo++;
      if (Y > 0.6) bright++;
      if (y < H * 0.4) { topN++; if (mx >= 238 && (mx - mn) / mx < 0.08) topWhite++; }
      const cx = x / W, cy = y / H;
      if (cx > 0.3 && cx < 0.7 && cy > 0.3 && cy < 0.8) { cS += Y; cN++; } else if (cx < 0.15 || cx > 0.85 || cy < 0.15) { bS += Y; bN++; }
    }
    // "kênh tối" (dark channel): sương mờ làm điểm tối nhất trong từng ô vẫn sáng
    const P = 8; let dc = 0, dcN = 0;
    for (let y = 0; y + P <= H; y += P) for (let x = 0; x + P <= W; x += P) {
      let m = 255;
      for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) { const k = ((y + j) * W + x + i) * 4; m = Math.min(m, d[k], d[k + 1], d[k + 2]); }
      dc += m / 255; dcN++;
    }
    const sorted = Float32Array.from(Ys).sort(), pct = (p) => sorted[Math.min(n - 1, Math.floor(p * n))];
    return { Y50: pct(0.5), Y95: pct(0.95), hi: hi / n, lo: lo / n, bright: bright / n, skyWhite: topN ? topWhite / topN : 0,
      center: cN ? cS / cN : 0, border: bN ? bS / bN : 0, dark: dcN ? dc / dcN : 0 };
  }

  // ---------- Phát hiện lỗi → thẻ gợi ý (deltas cộng thêm vào bảng "Chỉnh") ----------
  const f2 = (v) => (Math.round(v * 20) / 20).toFixed(2).replace(/\.?0+$/, '');
  const pc = (v) => Math.round(v * 100) + '%';
  function isRawName(n) { return /\.(3fr|arw|cr2|cr3|crw|dcr|dng|erf|iiq|kdc|mef|mos|mrw|nef|nrw|orf|pef|raf|raw|rw2|rwl|sr2|srf|srw|x3f)$/i.test(n || ''); }
  function detect(img, fc = null) {
    const m = measure(img), sc = scene.analyzeScene(img, fc), t = sc.tone, C = sc.classes, out = [];
    sc.faceCount = Array.isArray(fc) ? fc.length : null;
    const skyShare = C.sky.share || 0, skyChroma = C.sky.share ? Math.hypot(C.sky.a, C.sky.b) : 0;
    const night = t.key < 0.33 && m.bright > 0.003;
    const backlit = m.border > 0.18 && m.center < m.border * 0.55 && m.Y95 > 0.45;
    const hazy = m.dark > 0.27 && t.contrast < 0.15 && t.sat < 0.065 && t.shadows > 0.32;
    // Ảnh RAW chưa chuẩn hóa: bước gốc của AutoColor nên làm trước
    const name = $('#mTitle')?.textContent || '';
    if (isRawName(name) && !$('#baseCtl')?.classList.contains('changed') && !$('#btnAuto')?.disabled) {
      out.push({ id: 'raw', sev: 9, title: 'Chuẩn hóa RAW tự động', why: 'File RAW chưa qua bước chuẩn hóa (cân bằng trắng, phơi sáng) của AutoColor. Nên làm trước các gợi ý khác.', action: 'btnAuto' });
    }
    if (night) {
      out.push({ id: 'night', sev: 3, title: 'Cảnh đêm tối', why: `Độ sáng giữa ${pc(t.key)}, có điểm sáng ${(m.bright * 100).toFixed(1)}%. Nâng vùng tối nhẹ, giữ đèn không cháy, giảm nhiễu.`,
        d: { Exposure2012: 0.25, Shadows2012: 30, Highlights2012: -30, Blacks2012: -5, LuminanceSmoothing: 20 } });
    } else if (t.key < 0.45) {
      const ev = clamp(Math.log2(0.18 / Math.max(0.004, m.Y50)) * 0.6, 0.2, 1.5), s = clamp((0.5 - t.key) / 0.2, 0, 1.5);
      out.push({ id: 'under', sev: 4 + s, title: 'Ảnh thiếu sáng', why: `Độ sáng giữa ${pc(t.key)} (cân đối khoảng 50–60%). Tăng phơi sáng ${f2(ev)} EV và mở vùng tối.`,
        d: { Exposure2012: +f2(ev), Shadows2012: Math.round(20 + 20 * Math.min(1, s)) } });
    }
    if ((m.hi > 0.012 || t.key > 0.78) && m.skyWhite <= 0.12) { // trời cháy có thẻ riêng (đã gồm hạ vùng sáng)
      const s = clamp(m.hi / 0.05 + Math.max(0, t.key - 0.7) / 0.2, 0, 1);
      const d = { Highlights2012: -Math.round(30 + 50 * s), Whites2012: -Math.round(10 + 20 * s) };
      if (t.key > 0.75) d.Exposure2012 = -f2(clamp((t.key - 0.68) * 3, 0.2, 0.7));
      out.push({ id: 'over', sev: 4 + 3 * s, title: 'Vùng sáng bị cháy', why: `${(m.hi * 100).toFixed(1)}% điểm ảnh chạm trắng. Kéo vùng sáng và điểm trắng xuống để lấy lại chi tiết.`, d });
    }
    if (m.skyWhite > 0.12) {
      out.push({ id: 'skyBlown', sev: 4 + m.skyWhite * 4, title: 'Bầu trời bị cháy / bệt trắng', why: `${pc(m.skyWhite)} phần trên ảnh gần như trắng, mất màu trời. Hạ vùng sáng, khử mờ nhẹ, làm đậm màu lam.`,
        d: { Highlights2012: -60, Whites2012: -15, Dehaze: 10, LuminanceAdjustmentBlue: -15, SaturationAdjustmentBlue: 15 } });
    } else if (skyShare > 0.06 && skyChroma < 0.07) {
      out.push({ id: 'skyDull', sev: 3, title: 'Bầu trời nhạt màu', why: `Trời chiếm ${pc(skyShare)} khung nhưng màu nhạt. Tăng bão hòa và hạ độ sáng dải lam, xanh ngọc.`,
        d: { SaturationAdjustmentBlue: 20, LuminanceAdjustmentBlue: -15, SaturationAdjustmentAqua: 10 } });
    }
    if (backlit) {
      out.push({ id: 'backlit', sev: 5, title: 'Ngược sáng, chủ thể tối', why: `Giữa ảnh tối hơn xung quanh ${Math.round((1 - m.center / m.border) * 100)}%. Mở vùng tối, hạ vùng sáng của nền.`,
        d: { Shadows2012: 50, Highlights2012: -40, Exposure2012: 0.2 } });
    } else if (m.lo > 0.03 && t.key > 0.3 && !night) {
      out.push({ id: 'crushed', sev: 3 + m.lo * 20, title: 'Vùng tối bị bệt đen', why: `${(m.lo * 100).toFixed(1)}% điểm ảnh gần như đen hẳn. Mở vùng tối, nâng điểm đen.`,
        d: { Shadows2012: 35, Blacks2012: 15 } });
    }
    if (hazy) {
      const s = clamp((m.dark - 0.25) / 0.2, 0, 1);
      out.push({ id: 'haze', sev: 4 + 2 * s, title: 'Sương mờ / ảnh bị đục', why: `Tương phản thấp (${t.contrast.toFixed(2)}), điểm tối nhất vẫn sáng ${pc(m.dark)}. Khử mờ, tăng tương phản, hạ điểm đen.`,
        d: { Dehaze: Math.round(15 + 20 * s), Contrast2012: 10, Blacks2012: -10, Vibrance: 10 } });
    }
    const warmScene = (C.warm.share || 0) > 0.3; // hoàng hôn, đèn vàng: ấm là chủ ý
    if ((Math.abs(t.tint) > 0.01 || Math.abs(t.warmth) > 0.025) && !warmScene) {
      const dt = Math.round(clamp(-t.warmth * 700, -30, 30)), dn = Math.round(clamp(-t.tint * 700, -30, 30));
      const what = [t.warmth > 0.025 ? 'vàng' : t.warmth < -0.025 ? 'xanh lạnh' : '', t.tint > 0.01 ? 'hồng tím' : t.tint < -0.01 ? 'xanh lá' : ''].filter(Boolean).join(', ');
      if (dt || dn) out.push({ id: 'cast', sev: 3 + Math.min(2, (Math.abs(t.warmth) + Math.abs(t.tint)) * 40), title: `Ám màu ${what}`, why: 'Vùng trung tính (tường, áo trắng, mây…) đang lệch màu. Chỉnh nhiệt độ / tint về trung tính.', d: { IncrementalTemperature: dt, IncrementalTint: dn } });
    }
    if (t.sat < 0.04 && !hazy && !backlit && t.key < 0.85) out.push({ id: 'flat', sev: 2, title: 'Màu nhạt', why: `Độ bão hòa trung bình thấp (${t.sat.toFixed(3)}). Tăng Vibrance (ưu tiên vùng nhạt, ít ảnh hưởng da).`, d: { Vibrance: 25, Saturation: 5 } });
    if (t.contrast > 0.27 && !backlit) out.push({ id: 'harsh', sev: 2, title: 'Tương phản quá gắt', why: `Độ lệch sáng tối ${t.contrast.toFixed(2)}. Giảm tương phản, mở vùng tối, hạ vùng sáng.`, d: { Contrast2012: -15, Highlights2012: -20, Shadows2012: 20 } });
    out.sort((a, b) => b.sev - a.sev);
    return { cards: out, kind: sceneKind(sc, night), sc, m };
  }

  // ---------- Loại cảnh → gợi ý bộ preset (kiểu "template" theo cảnh) ----------
  const KIND = {
    portrait: { vi: 'Chân dung', groups: ['NangTho', 'KyYeu', 'Cuoi'] },
    landscape: { vi: 'Phong cảnh / du lịch', groups: ['DuLich', 'Cinema'] },
    night: { vi: 'Cảnh đêm / phố', groups: ['Street', 'HongKong90s', 'Cinema'] },
    daily: { vi: 'Đời thường', groups: ['Street', 'Cinema', 'NangTho'] },
  };
  const GROUP_VI = { NangTho: 'Nắng Thơ', KyYeu: 'Kỷ Yếu', Cuoi: 'Cưới', DuLich: 'Du Lịch', Cinema: 'Cinema', Street: 'Street', HongKong90s: 'Hong Kong 90s', Tet: 'Tết' };
  function sceneKind(sc, night) {
    const C = sc.classes;
    if (night) return 'night';
    if (sc.faceCount != null ? sc.faceCount > 0 : (C.skin.share || 0) > 0.03 && sc.skin) return 'portrait';
    if ((C.sky.share || 0) + (C.foliage.share || 0) > 0.25) return 'landscape';
    return 'daily';
  }
  function openPresetGroup(key) {
    $('.m-nav [data-tab="preset"]')?.click();
    const s = $('#search'); if (s && s.value) { s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); }
    setTimeout(() => {
      const h = $$('#libList .grp-h').find((x) => x.querySelector('.t')?.textContent.replace(/\s+/g, '').toLowerCase().includes(key.toLowerCase()));
      if (!h) return;
      if (!h.parentElement.classList.contains('open')) h.click();
      const list = $('#libList'); list.scrollTo({ top: h.parentElement.offsetTop - list.offsetTop, behavior: 'smooth' });
    }, 250);
  }

  // ---------- Áp qua thanh trượt của bảng "Chỉnh" gốc ----------
  function sliderFor(key) {
    const secs = $$('#devPanel > .dev-sec'); if (!spec || !secs.length) return null;
    const mix = key.match(/^(Hue|Saturation|Luminance)Adjustment(\w+)$/);
    if (mix) { // Trộn màu: chọn đúng thẻ (Sắc độ / Bão hòa / Độ sáng) rồi lấy thanh của dải màu
      const box = secs[spec.SECTIONS.findIndex((s) => s.id === 'mixer')]; if (!box) return null;
      const tab = box.querySelector(`.seg button[data-i="${['Hue', 'Saturation', 'Luminance'].indexOf(mix[1])}"]`); if (!tab) return null;
      if (!tab.classList.contains('on')) tab.click();
      return box.querySelectorAll('.dev-body .sl')[spec.BANDS.indexOf(mix[2])] || null;
    }
    for (let i = 0; i < spec.SECTIONS.length; i++) {
      const s = spec.SECTIONS[i]; if (s.custom || !s.items) continue;
      const sl = s.items.filter((it) => it.k);
      const j = sl.findIndex((it) => it.k === key);
      if (j >= 0) return secs[i] ? secs[i].querySelectorAll('.dev-body > .sl')[j] || null : null;
    }
    return null;
  }
  function applyDeltas(d, k, sign) { // trả về số mục đã đổi
    const keys = Object.keys(d); let done = 0, last = null;
    for (const key of keys) {
      const box = sliderFor(key), r = box && box.querySelector('input[type=range]'); if (!r) continue;
      const v = clamp(+r.value + sign * d[key] * k, +r.min, +r.max);
      r.value = String(v); r.dispatchEvent(new Event('input', { bubbles: true })); last = r; done++;
    }
    if (last) last.dispatchEvent(new Event('change', { bubbles: true })); // 1 bước Hoàn tác của bản gốc
    return done;
  }

  // ---------- Giao diện ----------
  let sheet, chip, last = null, strength = 1, applied = {}; // applied[tên ảnh][id thẻ] = {d, k}
  const LV = [[0.6, 'Nhẹ'], [1, 'Vừa'], [1.4, 'Mạnh']];
  const curName = () => $('#mTitle')?.textContent || '';
  async function analyze() {
    await ready; if (!scene) return null;
    const g = grab(); if (!g) return null;
    const fc = await faces(curName(), g.canvas);
    last = detect(g.img, fc); updateChip(); return last;
  }
  function updateChip() {
    if (!chip) return;
    const ap = applied[curName()] || {}, hid = new Set(Object.values(ap).flatMap((a) => a.ids || []));
    const n = last ? last.cards.filter((c) => !ap[c.id] && !hid.has(c.id)).length : 0;
    chip.hidden = !has('m-has-img') || !last || n === 0;
    chip.querySelector('b').textContent = n;
  }
  async function openSheet() {
    if (!has('m-has-img')) return;
    // cần thấy toàn ảnh: tắt so sánh, về vừa khung
    if ($('#btnCompare')?.classList.contains('active')) press('btnCompare');
    if ($('#viewer').classList.contains('zoomed')) $('#cv').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    sheet.hidden = false; cls('m-aiopen', true);
    sheet.querySelector('.m-x-body').innerHTML = '<p class="m-x-note">Đang phân tích ảnh…</p>';
    await new Promise((r) => setTimeout(r, 60));
    await analyze(); render();
    if (window.ACM_RECIPES) window.ACM_RECIPES.load().then(() => { if (!sheet.hidden) render(); }); // công thức hợp cảnh
  }
  function closeSheet() { if (sheet && !sheet.hidden) { sheet.hidden = true; cls('m-aiopen', false); } }
  function render() {
    const body = sheet.querySelector('.m-x-body');
    if (!last) { body.innerHTML = '<p class="m-x-note">Chưa đọc được ảnh. Hãy đợi ảnh mở xong rồi thử lại.</p>'; return; }
    const ap = applied[curName()] || {}, K = KIND[last.kind], C = last.sc.classes;
    const hidden = new Set(Object.values(ap).flatMap((a) => a.ids || []));
    const cards = [...Object.entries(ap).map(([id, a]) => ({ ...a.card, id, done: true })), ...last.cards.filter((c) => !ap[c.id] && !hidden.has(c.id))];
    body.innerHTML = `
      <div class="m-x-row"><h3>${SPARK} Gợi ý sửa ảnh</h3></div>
      <p class="m-x-note">Cảnh: <b>${K.vi}</b>${last.sc.faceCount ? ` · ${last.sc.faceCount} khuôn mặt` : ''} · da ${Math.round((C.skin.share || 0) * 100)}% · trời ${Math.round((C.sky.share || 0) * 100)}% · cây lá ${Math.round((C.foliage.share || 0) * 100)}%</p>
      <h4>Mức áp</h4>
      <div class="m-chips2">${LV.map(([k, l]) => `<button type="button" data-lv="${k}" class="${strength === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <h4>${cards.length ? 'Phát hiện' : 'Không thấy lỗi rõ'}</h4>
      ${cards.length ? cards.map((c) => `
        <div class="m-ai-card${c.done ? ' done' : ''}">
          <div class="m-ai-t"><b>${esc(c.title)}</b>${c.done ? '<small>Đã áp</small>' : ''}</div>
          <p>${esc(c.why)}</p>
          ${c.d ? `<div class="m-ai-d">${Object.entries(c.d).filter(([, v]) => +v).map(([k, v]) => `<span>${esc(label(k))} ${+v > 0 ? '+' : ''}${v}</span>`).join('')}</div>` : ''}
          <div class="m-ai-acts">${c.done ? `<button type="button" data-undo="${c.id}">Bỏ</button>` : `<button type="button" class="pri" data-apply="${c.id}">${c.action ? 'Chạy' : 'Áp dụng'}</button>`}</div>
        </div>`).join('') : '<p class="m-x-note">Độ sáng, màu và tương phản đang cân đối. Có thể thử một bộ preset hợp với cảnh bên dưới.</p>'}
      ${(() => { const rs = (window.ACM_RECIPES?.list || []).filter((r) => r.kind === last.kind); return rs.length ? `<h4>Công thức của bạn hợp cảnh này</h4>
      <div class="m-chips2">${rs.slice(0, 6).map((r) => `<button type="button" data-recipe="${esc(r.id)}">${esc(r.name)}</button>`).join('')}</div>` : ''; })()}
      <h4>Bộ preset hợp cảnh này</h4>
      <div class="m-chips2">${K.groups.map((g) => `<button type="button" data-grp="${g}">${esc(GROUP_VI[g] || g)}</button>`).join('')}</div>
      <p class="m-x-note">Các gợi ý được tính từ ảnh đang hiển thị (sau các chỉnh hiện tại) và được cộng vào bảng <b>Chỉnh</b>. Mỗi lần áp là 1 bước Hoàn tác.</p>`;
    sheet.querySelector('[data-act="all"]').disabled = !cards.some((c) => !c.done && c.d);
  }
  function label(k) {
    const mix = k.match(/^(Hue|Saturation|Luminance)Adjustment(\w+)$/);
    if (mix && spec) return `${{ Hue: 'Sắc', Saturation: 'Bão hòa', Luminance: 'Sáng' }[mix[1]]} ${spec.BAND_VI[spec.BANDS.indexOf(mix[2])] || mix[2]}`;
    if (spec) for (const s of spec.SECTIONS) for (const it of s.items || []) if (it.k === k) return it.label.replace(/\s*\(.*\)$/, '');
    return k;
  }
  function apply(id) {
    const c = last && last.cards.find((x) => x.id === id); if (!c) return;
    if (c.action) { closeSheet(); press(c.action); setTimeout(() => { analyze(); }, 2500); return; }
    if (!applyDeltas(c.d, strength, 1)) { alertMsg('Không tìm thấy thanh trượt trong bảng Chỉnh.'); return; }
    (applied[curName()] = applied[curName()] || {})[id] = { card: c, k: strength };
  }
  // Áp tất cả: gộp thành 1 bước Hoàn tác; mỗi thanh lấy mức mạnh nhất trong các thẻ (cùng chiều), ngược chiều thì cộng
  function applyAll() {
    const ap = applied[curName()] = applied[curName()] || {}, list = last.cards.filter((x) => !ap[x.id] && x.d);
    if (!list.length) return;
    const d = {};
    for (const c of list) for (const [k, v] of Object.entries(c.d)) {
      const o = d[k]; d[k] = o == null ? +v : Math.sign(o) === Math.sign(+v) ? (Math.abs(+v) > Math.abs(o) ? +v : o) : o + +v;
    }
    if (!applyDeltas(d, strength, 1)) { alertMsg('Không tìm thấy thanh trượt trong bảng Chỉnh.'); return; }
    ap.all = { card: { title: `Đã áp ${list.length} gợi ý: ${list.map((c) => c.title.toLowerCase()).join(', ')}`, why: 'Gộp thành 1 bước, mỗi thanh lấy mức mạnh nhất trong các gợi ý.', d: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Math.round(v * 100) / 100])) }, k: strength, ids: list.map((c) => c.id) };
  }
  function undo(id) {
    const ap = applied[curName()] || {}, a = ap[id]; if (!a) return;
    applyDeltas(a.card.d, a.k, -1); delete ap[id];
  }
  function alertMsg(msg) { const t = $('#toast'); if (!t) return; t.innerHTML = `<span>${esc(msg)}</span>`; t.hidden = false; setTimeout(() => (t.hidden = true), 3500); }
  const rerender = () => setTimeout(async () => { await analyze(); render(); }, 250);

  function build() {
    const viewer = $('#viewer'); if (!viewer || !$('.m-dock')) return;
    chip = el('button', 'm-ai-chip', `${SPARK}<b>0</b> gợi ý`); chip.type = 'button'; chip.hidden = true;
    chip.addEventListener('pointerdown', (e) => e.stopPropagation());
    chip.onclick = openSheet;
    viewer.appendChild(chip);
    sheet = el('div', 'm-menu-wrap m-xsheet m-aisheet', `<div class="m-scrim"></div><div class="m-menu"><div class="m-grab"></div><div class="m-x-body"></div>
      <div class="m-x-acts"><button type="button" data-act="again">Phân tích lại</button><button type="button" data-act="all" class="pri">${SPARK}Áp tất cả</button></div></div>`);
    sheet.hidden = true; document.body.appendChild(sheet);
    sheet.addEventListener('click', (e) => {
      if (e.target.classList.contains('m-scrim')) { closeSheet(); return; }
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.lv) { strength = +b.dataset.lv; render(); return; }
      if (b.dataset.apply) { apply(b.dataset.apply); rerender(); return; }
      if (b.dataset.undo) { undo(b.dataset.undo); rerender(); return; }
      if (b.dataset.grp) { closeSheet(); openPresetGroup(b.dataset.grp); return; }
      if (b.dataset.recipe) { closeSheet(); window.ACM_RECIPES?.openApply(b.dataset.recipe); return; }
      if (b.dataset.act === 'again') { sheet.querySelector('.m-x-body').innerHTML = '<p class="m-x-note">Đang phân tích ảnh…</p>'; rerender(); return; }
      if (b.dataset.act === 'all') { applyAll(); rerender(); }
    });
    // Nút "Gợi ý" trong menu ☰ và đầu mục Chuẩn hóa
    const base = $('.panel-scroll > .card.base h3');
    if (base) { const b = el('button', 'link m-ai-link', `${SPARK}Gợi ý sửa`); b.type = 'button'; b.onclick = openSheet; base.appendChild(b); }
    // Phân tích lại khi đổi ảnh / ảnh mở xong (nhẹ: ảnh 480 px, vài chục ms)
    let tm = 0;
    const later = () => { clearTimeout(tm); tm = setTimeout(() => { if (!$('#busy') || $('#busy').hidden) analyze(); else later(); }, 1500); };
    new MutationObserver(later).observe($('#mTitle'), { childList: true, characterData: true, subtree: true });
    new MutationObserver(later).observe(viewer, { attributes: true, attributeFilter: ['class'] });
    A.backHooks.push(() => { if (sheet && !sheet.hidden) { closeSheet(); return true; } return false; });
    // Hoàn tác / Làm lại của bản gốc có thể gỡ phần đã áp: quên trạng thái "Đã áp" của ảnh này để không lệch
    const forget = () => { delete applied[curName()]; updateChip(); };
    $('#btnUndo')?.addEventListener('click', forget); $('#btnRedo')?.addEventListener('click', forget);
    document.addEventListener('keydown', (e) => { if (e.ctrlKey && /^[zy]$/i.test(e.key)) forget(); }, true);
  }
  window.ACM_AI = { open: openSheet, analyze, detect: (img) => detect(img), get last() { return last; } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
