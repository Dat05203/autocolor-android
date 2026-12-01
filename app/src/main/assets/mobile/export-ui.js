// Xuất cho điện thoại: cắt khung / xoay 90° / lật, cỡ theo nền tảng (Facebook, Instagram…), nén theo dung lượng,
// watermark, đặt tên file, chia sẻ sau khi xuất, nhận ảnh "Chia sẻ → AutoColor" từ app khác.
// Chạy sau mobile.js. Phần biến đổi điểm ảnh nằm ở mobile/exporter.mjs (bọc bộ xuất gốc).
(() => {
  'use strict';
  const A = window.ACM;
  if (!A) return;
  const { $, $$, el, ic, press, relayout } = A;
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('lưu cài đặt', e); } },
  };
  const cls = (c, on) => document.body.classList.toggle(c, on);
  const has = (c) => document.body.classList.contains(c);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- Cài đặt (nhớ giữa các lần mở app) ----------
  const DEF = { platform: 'goc', size: '', kb: 0, sharpen: true, name: 'autocolor' };
  const S = Object.assign({}, DEF, store.get('ac.m.export', {}));
  const WM = Object.assign({ on: false, type: 'text', text: '', logo: '', pos: 'br', size: 4, opacity: 80, color: '#ffffff', shadow: true, margin: 3 }, store.get('ac.m.wm', {}));
  let CROPS = store.get('ac.m.crops', {});
  const saveS = () => store.set('ac.m.export', S);
  const saveWM = () => store.set('ac.m.wm', WM);
  const saveCrops = () => {
    const keys = Object.keys(CROPS);
    if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete CROPS[k];
    store.set('ac.m.crops', CROPS);
  };

  let PLAT = { platforms: [{ id: 'goc', name: 'Gốc', sizes: [] }] };
  fetch('/mobile/platforms.json').then((r) => r.json()).then((j) => { PLAT = j; if (xsheet && !xsheet.hidden) renderExport(); }).catch(() => {});
  const platformOf = (id) => PLAT.platforms.find((p) => p.id === id) || PLAT.platforms[0];
  function sizeNow() {
    const p = platformOf(S.platform);
    if (!p || !p.sizes.length) return null;
    return p.sizes.find((s) => s.id === S.size) || p.sizes[0];
  }
  const sizeText = (z) => (z.w ? `${z.w}×${z.h}` : `cạnh dài ${z.long}`);

  // ---------- Ảnh đang xem ----------
  function curName() {
    const n = $('#stripList .asset.cur .nm');
    if (n && n.textContent) return n.textContent;
    const info = $('#info')?.textContent || '';
    return info.split(' · ')[0] || '';
  }
  const ID = { x: 0, y: 0, w: 1, h: 1, rot: 0, flip: false };
  const isId = (c) => !c || (!c.rot && !c.flip && c.x <= 0.0005 && c.y <= 0.0005 && c.w >= 0.999 && c.h >= 0.999);
  const cropOf = (name) => (name && CROPS[name] && !isId(CROPS[name]) ? CROPS[name] : null);

  // Khung trên ảnh hiển thị (đã xoay / lật) → khung trên ảnh gốc chưa xoay (đơn vị 0…1)
  function dispToSrc(r, rot, flip) {
    const x = flip ? 1 - r.x - r.w : r.x;
    if (rot === 90) return { x: r.y, y: 1 - (x + r.w), w: r.h, h: r.w };
    if (rot === 180) return { x: 1 - (x + r.w), y: 1 - (r.y + r.h), w: r.w, h: r.h };
    if (rot === 270) return { x: 1 - (r.y + r.h), y: x, w: r.h, h: r.w };
    return { x, y: r.y, w: r.w, h: r.h };
  }
  // cắt giữa khung cho đúng tỉ lệ t (tỉ lệ điểm ảnh); DA = rộng/cao của ảnh hiển thị
  function fitRatio(r, t, DA) {
    const cur = (r.w * DA) / r.h, o = { ...r };
    if (Math.abs(cur / t - 1) < 0.002) return o;
    if (cur > t) { const nw = (r.h * t) / DA; o.x += (r.w - nw) / 2; o.w = nw; } else { const nh = (r.w * DA) / t; o.y += (r.h - nh) / 2; o.h = nh; }
    return o;
  }

  // ---------- Cầu nối với bộ xuất (mobile/exporter.mjs) ----------
  let lastReport = null;
  window.ACM_EXPORT = {
    job(file, W, H) {
      const crop = cropOf(file && file.name ? file.name : curName()); // khung cắt tay chỉ gắn với đúng ảnh đó
      const size = sizeNow();
      const wm = WM.on && (WM.type === 'logo' ? !!WM.logo : !!WM.text.trim()) ? WM : null;
      if (!crop && !size && !wm && !S.kb) return null;
      return { crop, size: size ? (size.w ? { w: size.w, h: size.h } : { long: size.long }) : null, kb: S.kb, sharpen: S.sharpen, wm, tag: size ? size.id : '' };
    },
    drawWatermark: async (g, w, h) => drawWM(g, w, h, await logoBitmap()),
    report(info) { lastReport = info; },
  };

  // ---------- Watermark ----------
  let logoCache = { src: '', bmp: null };
  async function logoBitmap() {
    if (WM.type !== 'logo' || !WM.logo) return null;
    if (logoCache.src === WM.logo && logoCache.bmp) return logoCache.bmp;
    try { const b = await (await fetch(WM.logo)).blob(); logoCache = { src: WM.logo, bmp: await createImageBitmap(b) }; } catch { logoCache = { src: '', bmp: null }; }
    return logoCache.bmp;
  }
  function drawWM(g, W, H, logo) {
    const base = Math.min(W, H), m = (base * WM.margin) / 100, px = Math.max(6, (base * WM.size) / 100);
    let bw, bh;
    g.save();
    g.globalAlpha = WM.opacity / 100;
    if (WM.shadow) { g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = px * 0.25; g.shadowOffsetY = px * 0.04; }
    if (WM.type === 'logo') {
      if (!logo) { g.restore(); return; }
      bh = px; bw = (px * logo.width) / logo.height;
    } else {
      g.font = `600 ${px}px system-ui, Roboto, sans-serif`;
      bw = g.measureText(WM.text).width; bh = px;
    }
    const col = WM.pos[1], row = WM.pos[0];
    const x = col === 'l' ? m : col === 'c' ? (W - bw) / 2 : W - m - bw;
    const y = row === 't' ? m : row === 'm' ? (H - bh) / 2 : H - m - bh;
    if (WM.type === 'logo') g.drawImage(logo, x, y, bw, bh);
    else { g.fillStyle = WM.color; g.textBaseline = 'top'; g.fillText(WM.text, x, y); }
    g.restore();
  }

  // ---------- Khung xem: lớp phủ khung cắt / khung nền tảng ----------
  let frameOv, wmOv, viewer, cv;
  // Vị trí ảnh trong khung xem (px, so với #viewer) – tính theo phép xoay / phóng đang đặt, không chờ hiệu ứng chuyển động
  let cvXf = { rot: 0, s: 1 };
  function cvBox() {
    const w = cv.offsetWidth, h = cv.offsetHeight, cx = cv.offsetLeft + w / 2, cy = cv.offsetTop + h / 2;
    const bw = (cvXf.rot % 180 ? h : w) * cvXf.s, bh = (cvXf.rot % 180 ? w : h) * cvXf.s;
    return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
  }
  // Khung xuất cuối cùng (trên ảnh gốc chưa xoay, 0…1) cho ảnh đang xem
  function outFrame(c, withPlatform) {
    const crop = c || ID, rot = crop.rot || 0, flip = !!crop.flip;
    const iw = cv.offsetWidth || 1, ih = cv.offsetHeight || 1, DA = rot % 180 ? ih / iw : iw / ih;
    let r = { x: crop.x, y: crop.y, w: crop.w, h: crop.h };
    const z = withPlatform ? sizeNow() : null;
    if (z && z.w) r = fitRatio(r, z.w / z.h, DA);
    return { src: dispToSrc(r, rot, flip), rot, flip };
  }
  let frameRaf = 0;
  const updateFrame = () => { if (!frameRaf) frameRaf = setTimeout(() => { frameRaf = 0; drawFrame(); }, 16); };
  function drawFrame() {
    if (!frameOv) return;
    const xs = xsheet && !xsheet.hidden, ws = wmSheet && !wmSheet.hidden;
    const c = cropOf(curName());
    const show = has('m-has-img') && !has('m-crop') && !viewer.classList.contains('zoomed') && !$('#btnCompare')?.classList.contains('active') && (c || ((xs || ws) && sizeNow() && sizeNow().w));
    const showWm = has('m-has-img') && !has('m-crop') && (xs || ws) && WM.on && !viewer.classList.contains('zoomed');
    frameOv.hidden = !show && !showWm; wmOv.hidden = !showWm;
    if (frameOv.hidden) return;
    const b = cvBox(), f = outFrame(c, xs || ws);
    Object.assign(frameOv.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' });
    const fr = frameOv.firstElementChild;
    Object.assign(fr.style, { left: f.src.x * 100 + '%', top: f.src.y * 100 + '%', width: f.src.w * 100 + '%', height: f.src.h * 100 + '%' });
    fr.classList.toggle('dim', !!show);
    const badge = fr.querySelector('.m-fr-badge');
    badge.textContent = [f.rot ? `↻ ${f.rot}°` : '', f.flip ? 'lật' : ''].filter(Boolean).join(' · ');
    badge.hidden = !badge.textContent;
    if (showWm) drawWmPreview(f, b);
  }
  async function drawWmPreview(f, b) {
    // xem trước watermark trên khung xuất (đúng tỉ lệ so với ảnh xuất)
    const fw = f.src.w * b.w, fh = f.src.h * b.h, rotated = f.rot % 180 !== 0;
    const ow = rotated ? fh : fw, oh = rotated ? fw : fh, dpr = window.devicePixelRatio || 1;
    wmOv.width = Math.max(1, Math.round(ow * dpr)); wmOv.height = Math.max(1, Math.round(oh * dpr));
    Object.assign(wmOv.style, { width: ow + 'px', height: oh + 'px', left: (fw - ow) / 2 + 'px', top: (fh - oh) / 2 + 'px', transform: rotated ? `rotate(${-f.rot}deg)` : '' });
    const g = wmOv.getContext('2d'); g.clearRect(0, 0, wmOv.width, wmOv.height);
    drawWM(g, wmOv.width, wmOv.height, await logoBitmap());
  }

  // ---------- Chế độ cắt khung ----------
  let crop = null, cropName = '', ratio = null, cropBar, cropOv, cropFrame;
  const RATIOS = [['free', 'Tự do'], ['orig', 'Gốc'], ['1:1', '1:1'], ['4:5', '4:5'], ['3:4', '3:4'], ['2:3', '2:3'], ['9:16', '9:16'], ['16:9', '16:9'], ['3:2', '3:2'], ['1.91:1', '1.91:1']];
  const ratioVal = (k) => { if (!k || k === 'free') return null; if (k === 'orig') return dispAspect(); const [a, b] = k.split(':').map(Number); return a / b; };
  function dispAspect() { const iw = cv.offsetWidth || 1, ih = cv.offsetHeight || 1; return crop && crop.rot % 180 ? ih / iw : iw / ih; }
  function openCrop(withRatio) {
    if (!has('m-has-img')) return;
    if ($('#btnCompare')?.classList.contains('active')) press('btnCompare');
    if (viewer.classList.contains('zoomed')) cv.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    closeExport(); A.openMenu(false);
    cropName = curName();
    crop = { ...ID, ...(CROPS[cropName] || {}) };
    ratio = withRatio || null;
    cls('m-crop', true);
    renderCropBar();
    setTimeout(() => { relayout(); setTimeout(() => { if (ratio) applyRatio(); layoutCrop(); }, 60); }, 30);
  }
  function closeCrop(save) {
    if (!has('m-crop')) return;
    if (save && cropName) { if (isId(crop)) delete CROPS[cropName]; else CROPS[cropName] = round(crop); saveCrops(); }
    cls('m-crop', false); cv.style.transform = ''; cv.style.transition = ''; cvXf = { rot: 0, s: 1 };
    crop = null;
    setTimeout(() => { relayout(); updateFrame(); }, 30);
  }
  const round = (c) => ({ x: +c.x.toFixed(5), y: +c.y.toFixed(5), w: +c.w.toFixed(5), h: +c.h.toFixed(5), rot: c.rot || 0, flip: !!c.flip });
  function renderCropBar() {
    cropBar.querySelector('.m-ratios').innerHTML = RATIOS.map(([k, l]) => `<button type="button" data-r="${k}" class="${(ratio || 'free') === k ? 'on' : ''}">${l}</button>`).join('');
    cropBar.querySelector('#mCropInfo').textContent = cropInfo();
  }
  function cropInfo() {
    const parts = [];
    if (crop.rot) parts.push(`xoay ${crop.rot}°`);
    if (crop.flip) parts.push('lật ngang');
    return parts.length ? 'Khi xuất: ' + parts.join(', ') : 'Kéo góc hoặc kéo giữa khung để chọn vùng giữ lại';
  }
  function layoutCrop() {
    if (!crop) return;
    // xoay / lật ảnh trong khung xem bằng CSS (chỉ ở chế độ cắt; ảnh thật được xoay khi xuất)
    const vw = viewer.clientWidth - 40, vh = viewer.clientHeight - 40, w = cv.offsetWidth || 1, h = cv.offsetHeight || 1;
    const s = crop.rot % 180 ? Math.min(vw / h, vh / w) : Math.min(1, vw / w, vh / h);
    cv.style.transform = `scaleX(${crop.flip ? -1 : 1}) rotate(${crop.rot}deg) scale(${s})`;
    cvXf = { rot: crop.rot, s };
    const b = cvBox();
    Object.assign(cropOv.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' });
    Object.assign(cropFrame.style, { left: crop.x * 100 + '%', top: crop.y * 100 + '%', width: crop.w * 100 + '%', height: crop.h * 100 + '%' });
    cropOv.classList.toggle('locked', !!ratio && ratio !== 'free');
    cropBar.querySelector('#mCropInfo').textContent = cropInfo();
  }
  function clampRect(r) {
    r.w = Math.min(1, Math.max(0.05, r.w)); r.h = Math.min(1, Math.max(0.05, r.h));
    r.x = Math.min(1 - r.w, Math.max(0, r.x)); r.y = Math.min(1 - r.h, Math.max(0, r.y));
    return r;
  }
  function applyRatio() {
    const t = ratioVal(ratio); if (!t) return;
    const DA = dispAspect(), cx = crop.x + crop.w / 2, cy = crop.y + crop.h / 2;
    let w = Math.min(1, t / DA), h = (w * DA) / t; if (h > 1) { h = 1; w = t / DA; }
    // giữ cỡ gần với khung hiện tại nếu khung đang nhỏ hơn
    const k = Math.min(1, Math.max(crop.w / w, crop.h / h)); w *= k; h *= k;
    Object.assign(crop, clampRect({ x: cx - w / 2, y: cy - h / 2, w, h }));
  }
  function bindCropDrag() {
    let st = null;
    cropOv.addEventListener('pointerdown', (e) => {
      const hnd = e.target.closest('[data-h]'), inFrame = e.target.closest('.m-crop-frame');
      if (!hnd && !inFrame) return;
      e.preventDefault(); e.stopPropagation();
      try { cropOv.setPointerCapture(e.pointerId); } catch {}
      const b = cropOv.getBoundingClientRect();
      st = { id: e.pointerId, h: hnd ? hnd.dataset.h : 'move', x: e.clientX, y: e.clientY, r: { ...crop }, bw: b.width, bh: b.height };
    });
    cropOv.addEventListener('pointermove', (e) => {
      if (!st || e.pointerId !== st.id) return;
      const dx = (e.clientX - st.x) / st.bw, dy = (e.clientY - st.y) / st.bh, r0 = st.r, t = ratioVal(ratio), DA = dispAspect();
      let r = { ...r0 };
      if (st.h === 'move') { r.x = r0.x + dx; r.y = r0.y + dy; Object.assign(crop, clampRect(r)); layoutCrop(); return; }
      const L = st.h.includes('l'), R = st.h.includes('r'), T = st.h.includes('t'), B = st.h.includes('b');
      let x1 = r0.x, y1 = r0.y, x2 = r0.x + r0.w, y2 = r0.y + r0.h;
      if (L) x1 = Math.min(x2 - 0.05, Math.max(0, x1 + dx)); if (R) x2 = Math.max(x1 + 0.05, Math.min(1, x2 + dx));
      if (T) y1 = Math.min(y2 - 0.05, Math.max(0, y1 + dy)); if (B) y2 = Math.max(y1 + 0.05, Math.min(1, y2 + dy));
      if (t && (L || R) && (T || B)) { // góc + khóa tỉ lệ: giữ góc đối diện
        let w = x2 - x1, h = (w * DA) / t;
        const maxH = B ? 1 - y1 : y2, maxW = R ? 1 - x1 : x2;
        if (h > maxH) { h = maxH; w = (h * t) / DA; }
        if (w > maxW) { w = maxW; h = (w * DA) / t; }
        if (L) x1 = x2 - w; else x2 = x1 + w;
        if (T) y1 = y2 - h; else y2 = y1 + h;
      }
      Object.assign(crop, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      layoutCrop();
    });
    const end = (e) => { if (st && e.pointerId === st.id) st = null; };
    cropOv.addEventListener('pointerup', end); cropOv.addEventListener('pointercancel', end);
  }
  function rotateCrop() {
    // xoay ảnh hiển thị 90° theo chiều kim đồng hồ (khi đang lật thì góc xoay gốc đi ngược lại)
    crop.rot = (crop.rot + (crop.flip ? 270 : 90)) % 360;
    const { x, y, w, h } = crop;
    Object.assign(crop, { x: 1 - y - h, y: x, w: h, h: w });
    layoutCrop(); setTimeout(() => { if (ratio) applyRatio(); clampRect(crop); layoutCrop(); }, 30);
  }
  function flipCrop() { crop.flip = !crop.flip; crop.x = 1 - crop.x - crop.w; layoutCrop(); }

  // ---------- Bảng "Xuất ảnh" ----------
  let xsheet, wmSheet, session = null;
  const KBS = [[0, 'Không giới hạn'], [300, '300 KB'], [500, '500 KB'], [1024, '1 MB'], [2048, '2 MB'], [5120, '5 MB']];
  const NAMES = [['autocolor', 'tên_autocolor'], ['platform', 'tên_nền tảng'], ['base', 'giữ tên gốc'], ['date', 'ngày_tên']];
  function openExport() {
    if (!has('m-has-img')) return;
    A.openMenu(false);
    renderExport();
    xsheet.hidden = false; cls('m-xopen', true); updateFrame();
  }
  function closeExport() { if (xsheet && !xsheet.hidden) { xsheet.hidden = true; cls('m-xopen', false); updateFrame(); } }
  function renderExport() {
    const p = platformOf(S.platform), z = sizeNow(), fmt = $('#exportOptName')?.textContent || '';
    const c = cropOf(curName()), isJpg = /^JPEG/.test(fmt), isTif = /^TIFF/.test(fmt);
    xsheet.querySelector('.m-x-body').innerHTML = `
      <div class="m-x-row"><h3>Xuất ảnh</h3><button type="button" class="m-chip-btn" data-act="opt">${esc(fmt)} ›</button></div>
      <h4>Nền tảng</h4>
      <div class="m-chips2">${PLAT.platforms.map((q) => `<button type="button" data-plat="${q.id}" class="${q.id === p.id ? 'on' : ''}">${esc(q.name)}</button>`).join('')}</div>
      ${p.sizes.length ? `<div class="m-sizes">${p.sizes.map((s) => `<button type="button" data-size="${s.id}" class="${z && z.id === s.id ? 'on' : ''}"><b>${esc(s.label)}</b><small>${sizeText(s)}</small></button>`).join('')}</div>
        <p class="m-x-note">${z && z.w ? (c ? 'Dùng khung cắt tay của ảnh này, cắt thêm cho đúng tỉ lệ nếu cần.' : 'Tự cắt giữa ảnh cho đúng tỉ lệ.') + ` <button type="button" class="m-link-in" data-act="crop">Chọn vùng cắt</button>` : 'Giữ nguyên tỉ lệ, chỉ thu nhỏ nếu ảnh lớn hơn.'}${isTif ? '<br>TIFF: chỉ áp khung cắt, không đổi cỡ.' : ''}</p>`
      : `<p class="m-x-note">${c ? 'Có khung cắt tay cho ảnh này. ' : ''}Cỡ theo mục Kích thước trong cài đặt xuất.</p>`}
      <h4>Dung lượng tối đa ${isJpg ? '' : '<small>(chỉ JPEG)</small>'}</h4>
      <div class="m-chips2">${KBS.map(([k, l]) => `<button type="button" data-kb="${k}" class="${S.kb === k ? 'on' : ''}" ${isJpg ? '' : 'disabled'}>${l}</button>`).join('')}</div>
      <label class="m-x-check"><input type="checkbox" data-act="sharp" ${S.sharpen ? 'checked' : ''}> Làm nét nhẹ sau khi thu nhỏ <small>(nên bật khi đăng mạng xã hội)</small></label>
      <div class="m-x-row m-x-wm"><span>${ic('wm')} Watermark <small>${WM.on ? (WM.type === 'logo' ? 'logo' : esc(WM.text || '(chưa nhập chữ)')) : 'tắt'}</small></span>
        <label class="switch"><input type="checkbox" data-act="wmon" ${WM.on ? 'checked' : ''}><span></span></label>
        <button type="button" class="m-chip-btn" data-act="wm">Sửa ›</button></div>
      <div class="m-x-row"><span>Tên file</span><select data-act="name">${NAMES.map(([k, l]) => `<option value="${k}" ${S.name === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  }
  function bindExport() {
    xsheet.addEventListener('click', (e) => {
      const t = e.target.closest('button, [data-act]'); if (!t) { if (e.target.classList.contains('m-scrim')) closeExport(); return; }
      if (t.dataset.plat) { S.platform = t.dataset.plat; const p = platformOf(S.platform); S.size = p.sizes[0] ? p.sizes[0].id : ''; saveS(); renderExport(); updateFrame(); return; }
      if (t.dataset.size) { S.size = t.dataset.size; saveS(); renderExport(); updateFrame(); return; }
      if (t.dataset.kb != null) { S.kb = +t.dataset.kb; saveS(); renderExport(); return; }
      const act = t.dataset.act;
      if (act === 'opt') { closeExport(); press('btnExportOpt'); return; }
      if (act === 'crop') { const z = sizeNow(); openCrop(z && z.w ? ratioKey(z.w, z.h) : null); return; }
      if (act === 'wm') { openWm(); return; }
      if (act === 'go' || act === 'go-share') { startSession(act === 'go-share'); closeExport(); press('btnExport'); return; }
      if (act === 'batch') { startSession(false); closeExport(); press('btnBatch'); return; }
    });
    xsheet.addEventListener('change', (e) => {
      const a = e.target.dataset.act;
      if (a === 'sharp') { S.sharpen = e.target.checked; saveS(); }
      if (a === 'wmon') { WM.on = e.target.checked; saveWM(); renderExport(); updateFrame(); }
      if (a === 'name') { S.name = e.target.value; saveS(); }
    });
  }
  // tỉ lệ nền tảng → khóa tỉ lệ ở chế độ cắt
  function ratioKey(w, h) { const k = RATIOS.find(([key]) => { const v = ratioVal(key); return v && key !== 'orig' && Math.abs(v / (w / h) - 1) < 0.01; }); return k ? k[0] : `${w}:${h}`; }

  // ---------- Watermark: bảng sửa ----------
  function openWm() {
    closeExport();
    renderWm(); wmSheet.hidden = false; cls('m-wmopen', true); updateFrame();
  }
  function closeWm(back) { if (wmSheet && !wmSheet.hidden) { wmSheet.hidden = true; cls('m-wmopen', false); if (back) openExport(); else updateFrame(); } }
  const POS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
  function renderWm() {
    wmSheet.querySelector('.m-x-body').innerHTML = `
      <div class="m-x-row"><h3>Watermark</h3><label class="switch"><input type="checkbox" data-w="on" ${WM.on ? 'checked' : ''}><span></span></label></div>
      <div class="m-chips2"><button type="button" data-type="text" class="${WM.type === 'text' ? 'on' : ''}">Chữ</button><button type="button" data-type="logo" class="${WM.type === 'logo' ? 'on' : ''}">Logo (ảnh PNG)</button></div>
      ${WM.type === 'text'
        ? `<input class="m-x-input" data-w="text" type="text" maxlength="80" placeholder="Ví dụ: © Tên của bạn" value="${esc(WM.text)}">
           <div class="m-chips2"><button type="button" data-color="#ffffff" class="${WM.color === '#ffffff' ? 'on' : ''}">Chữ trắng</button><button type="button" data-color="#111111" class="${WM.color === '#111111' ? 'on' : ''}">Chữ đen</button></div>`
        : `<div class="m-x-row"><span>${WM.logo ? '<img class="m-logo-prev" src="' + WM.logo + '" alt="">' : 'Chưa chọn logo'}</span><button type="button" class="m-chip-btn" data-act="logo">${WM.logo ? 'Đổi logo' : 'Chọn logo'}</button></div>`}
      <h4>Vị trí</h4>
      <div class="m-pos">${POS.map((p) => `<button type="button" data-pos="${p}" class="${WM.pos === p ? 'on' : ''}" aria-label="${p}"></button>`).join('')}</div>
      ${[['size', 'Cỡ (% cạnh ngắn)', 1, 30, 0.5], ['opacity', 'Độ rõ (%)', 10, 100, 1], ['margin', 'Cách mép (%)', 0, 15, 0.5]].map(([k, l, a, b, st]) => `
        <div class="m-x-sl"><div><span>${l}</span><b>${WM[k]}</b></div><input type="range" data-w="${k}" min="${a}" max="${b}" step="${st}" value="${WM[k]}"></div>`).join('')}
      <label class="m-x-check"><input type="checkbox" data-w="shadow" ${WM.shadow ? 'checked' : ''}> Đổ bóng nhẹ (dễ đọc trên nền sáng)</label>
      <p class="m-x-note">Xem trước ngay trên ảnh. Watermark được thêm khi xuất JPEG / PNG (cả xuất nhiều ảnh), không thêm vào TIFF.</p>`;
  }
  function bindWm() {
    const file = el('input'); file.type = 'file'; file.accept = 'image/png,image/*'; file.hidden = true; document.body.appendChild(file);
    file.onchange = async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      try { // thu logo về tối đa 1024 px để lưu gọn
        const b = await createImageBitmap(f), k = Math.min(1, 1024 / Math.max(b.width, b.height));
        const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
        c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close();
        WM.logo = c.toDataURL('image/png'); WM.type = 'logo'; WM.on = true; saveWM(); renderWm(); updateFrame();
      } catch (e) { alertToast('Không đọc được ảnh logo: ' + e.message); }
    };
    wmSheet.addEventListener('click', (e) => {
      if (e.target.classList.contains('m-scrim')) { closeWm(true); return; }
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.type) { WM.type = t.dataset.type; if (WM.type === 'logo' && WM.size < 6) WM.size = 10; if (WM.type === 'text' && WM.size > 12) WM.size = 4; saveWM(); renderWm(); updateFrame(); return; }
      if (t.dataset.color) { WM.color = t.dataset.color; saveWM(); renderWm(); updateFrame(); return; }
      if (t.dataset.pos) { WM.pos = t.dataset.pos; saveWM(); renderWm(); updateFrame(); return; }
      if (t.dataset.act === 'logo') { file.click(); return; }
      if (t.dataset.act === 'done') { closeWm(true); }
    });
    wmSheet.addEventListener('input', (e) => {
      const k = e.target.dataset.w; if (!k) return;
      if (k === 'text') WM.text = e.target.value;
      else if (k === 'on' || k === 'shadow') WM[k] = e.target.checked;
      else { WM[k] = +e.target.value; const b = e.target.parentElement.querySelector('b'); if (b) b.textContent = WM[k]; }
      saveWM(); updateFrame();
    });
  }
  function alertToast(msg) { const t = $('#toast'); if (!t) return; t.innerHTML = `<span>${esc(msg)}</span>`; t.hidden = false; setTimeout(() => (t.hidden = true), 4000); }

  // ---------- Tên file + chia sẻ sau khi xuất ----------
  function startSession(share) { session = { share, uris: [], shared: false, t: Date.now() }; lastReport = null; }
  const fetch0 = window.fetch;
  window.fetch = async (input, init) => {
    if (typeof input === 'string' && input.startsWith('/api/save?')) {
      const u = new URL(input, location.origin), n = u.searchParams.get('name') || '';
      const base = n.replace(/_autocolor$/, ''), tag = sizeNow() ? sizeNow().id : '';
      const d = new Date(), ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const name = S.name === 'base' ? base : S.name === 'date' ? `${ymd}_${base}` : S.name === 'platform' && tag ? `${base}_${tag}` : n;
      u.searchParams.set('name', name);
      const r = await fetch0(u.pathname + u.search, init);
      try { const j = await r.clone().json(); if (j && j.uri) { if (!session || Date.now() - session.t > 6 * 3600e3) startSession(false); session.uris.push(j.uri); } } catch {}
      return r;
    }
    return fetch0(input, init);
  };
  async function share(uris) {
    if (!uris.length) return;
    try {
      const r = await fetch0('/api/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uris }) });
      if (!r.ok) throw new Error((await r.json()).error || r.status);
    } catch (e) { alertToast('Không mở được bảng chia sẻ: ' + e.message); }
  }
  // Thêm nút "Chia sẻ" và thông tin cỡ / chất lượng vào thông báo "Đã lưu…" của bản gốc
  function decorateToast() {
    const t = $('#toast'); if (!t || t.hidden || t.querySelector('.m-t-share')) return;
    const txt = t.textContent || '';
    if (!/^Đã (lưu|xuất)/.test(txt) || !session || !session.uris.length) return;
    const span = t.querySelector('span') || t;
    if (lastReport) {
      const r = lastReport, bits = [];
      if (r.tag) { const z = sizeNow(); bits.push(z && z.id === r.tag ? `${platformOf(S.platform).name} ${z.label}` : r.tag); }
      if (r.q && (S.kb || r.over)) bits.push(`JPEG ${r.q}`);
      if (r.small) bits.push('ảnh nhỏ hơn cỡ chuẩn, giữ nguyên không phóng to');
      if (r.over) bits.push(`chưa xuống được dưới ${S.kb >= 1024 ? S.kb / 1024 + ' MB' : S.kb + ' KB'}`);
      if (bits.length) span.insertAdjacentHTML('beforeend', `<br><small class="m-t-info">${esc(bits.join(' · '))}</small>`);
    }
    const b = el('button', 'link m-t-share', `Chia sẻ${session.uris.length > 1 ? ' ' + session.uris.length + ' ảnh' : ''}`); b.type = 'button';
    const uris = session.uris.slice();
    b.onclick = () => share(uris);
    span.appendChild(document.createTextNode(' ')); span.appendChild(b);
    if (session.share && !session.shared) { session.shared = true; share(uris); }
  }

  // ---------- Nhận ảnh từ app khác (Chia sẻ → AutoColor / Mở bằng) ----------
  let inboxBusy = false;
  async function checkInbox() {
    if (inboxBusy) return; inboxBusy = true;
    try {
      while (document.querySelector('.modal-wrap')) await new Promise((r) => setTimeout(r, 500)); // đợi người dùng trả lời hộp thoại (vd. khôi phục phiên)
      const r = await fetch0('/api/inbox'); if (!r.ok) return;
      const list = await r.json(); if (!list.length) return;
      const files = [];
      for (const it of list) {
        const b = await (await fetch0('/api/file?path=' + encodeURIComponent(it.path))).blob();
        files.push(new File([b], it.name, { type: it.mime || b.type || '', lastModified: it.modified || Date.now() }));
      }
      const dt = new DataTransfer(); files.forEach((f) => dt.items.add(f));
      const inp = $('#fileOpen'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) { console.warn('inbox', e); } finally { inboxBusy = false; }
  }
  window.__acInbox = checkInbox;

  // ---------- Dựng giao diện ----------
  function build() {
    viewer = $('#viewer'); cv = $('#cv');
    if (!viewer || !cv || !$('.m-dock')) return;
    // lớp phủ khung xuất + xem trước watermark
    frameOv = el('div', 'm-frame', '<div class="m-fr"><canvas class="m-wm-prev"></canvas><span class="m-fr-badge" hidden></span></div>');
    frameOv.hidden = true; viewer.appendChild(frameOv); wmOv = frameOv.querySelector('canvas');
    // chế độ cắt
    cropOv = el('div', 'm-cropov', `<div class="m-crop-frame"><i class="g"></i>${['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'].map((h) => `<span data-h="${h}"></span>`).join('')}</div>`);
    viewer.appendChild(cropOv); cropFrame = cropOv.firstElementChild;
    bindCropDrag();
    cropBar = el('div', 'm-cropbar', `<div class="m-ratios"></div><div class="m-crop-info" id="mCropInfo"></div>
      <div class="m-crop-acts">
        <button type="button" data-c="cancel">Hủy</button>
        <button type="button" data-c="rot">${ic('rotate')}Xoay</button>
        <button type="button" data-c="flip">${ic('flip')}Lật</button>
        <button type="button" data-c="reset">Đặt lại</button>
        <button type="button" data-c="ok" class="pri">${ic('check')}Xong</button>
      </div>`);
    $('.layout').appendChild(cropBar);
    cropBar.addEventListener('click', (e) => {
      const r = e.target.closest('[data-r]');
      if (r) { ratio = r.dataset.r === 'free' ? null : r.dataset.r; renderCropBar(); applyRatio(); layoutCrop(); return; }
      const c = e.target.closest('[data-c]'); if (!c) return;
      if (c.dataset.c === 'cancel') closeCrop(false);
      if (c.dataset.c === 'ok') closeCrop(true);
      if (c.dataset.c === 'rot') rotateCrop();
      if (c.dataset.c === 'flip') flipCrop();
      if (c.dataset.c === 'reset') { Object.assign(crop, ID); ratio = null; renderCropBar(); layoutCrop(); }
    });
    // bảng xuất
    xsheet = el('div', 'm-menu-wrap m-xsheet', `<div class="m-scrim"></div><div class="m-menu"><div class="m-grab"></div><div class="m-x-body"></div>
      <div class="m-x-acts"><button type="button" data-act="batch">Xuất nhiều ảnh</button><button type="button" data-act="go-share">${ic('share')}Xuất &amp; chia sẻ</button><button type="button" data-act="go" class="pri">${ic('export')}Xuất ảnh</button></div></div>`);
    xsheet.hidden = true; document.body.appendChild(xsheet); bindExport();
    wmSheet = el('div', 'm-menu-wrap m-xsheet m-wmsheet', `<div class="m-scrim"></div><div class="m-menu"><div class="m-grab"></div><div class="m-x-body"></div>
      <div class="m-x-acts"><button type="button" data-act="done" class="pri">${ic('check')}Xong</button></div></div>`);
    wmSheet.hidden = true; document.body.appendChild(wmSheet); bindWm();

    // cập nhật lớp phủ khi ảnh / khung xem đổi
    new MutationObserver(updateFrame).observe(cv, { attributes: true, attributeFilter: ['width', 'height', 'style', 'class'] });
    new MutationObserver(updateFrame).observe(viewer, { attributes: true, attributeFilter: ['class'] });
    const sl = $('#stripList'); if (sl) new MutationObserver(updateFrame).observe(sl, { childList: true });
    window.addEventListener('resize', () => { if (has('m-crop')) setTimeout(layoutCrop, 60); updateFrame(); });
    const toast = $('#toast'); if (toast) new MutationObserver(decorateToast).observe(toast, { childList: true, attributes: true, attributeFilter: ['hidden'] });
    A.backHooks.push(() => {
      if (has('m-crop')) { closeCrop(false); return true; }
      if (wmSheet && !wmSheet.hidden) { closeWm(true); return true; }
      if (xsheet && !xsheet.hidden) { closeExport(); return true; }
      return false;
    });
    setTimeout(checkInbox, 1200);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(checkInbox, 300); });
  }
  window.ACM_UI = { openExport, openCrop: () => openCrop(null), closeExport, share };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
