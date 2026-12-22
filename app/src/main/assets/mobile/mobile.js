// Giao diện điện thoại cho AutoColor (mẫu v1 đã duyệt).
// Chạy trước app.mjs. Chỉ SẮP XẾP LẠI các khối DOM có sẵn của bản gốc và thêm nút gọi hộ nút gốc / phím tắt gốc
// (Alt + lăn chuột, Ctrl+Z, ← →, phím \ …). Không thay logic chỉnh màu, không sửa index.html / app.mjs.
(() => {
  'use strict';

  // ---- Cấu hình cho máy yếu ----
  // maxTextureCap > 0: giới hạn cạnh ảnh làm việc trên GPU (ít RAM hơn nhưng ẢNH XUẤT CŨNG BỊ GIỚI HẠN theo).
  // Mặc định 0 = dùng đúng giới hạn của GPU như bản Windows.
  const CFG = (window.AC_MOBILE = Object.assign({ maxTextureCap: 0 }, window.AC_MOBILE || {}));
  if (CFG.maxTextureCap > 0 && window.WebGL2RenderingContext) {
    const P = WebGL2RenderingContext.prototype, orig = P.getParameter;
    P.getParameter = function (p) {
      const v = orig.call(this, p);
      return p === this.MAX_TEXTURE_SIZE ? Math.min(v, CFG.maxTextureCap) : v;
    };
  }

  // ---- RAW: dựng sẵn ở giới hạn texture của GPU ----
  // Giao diện gốc tự thu nhỏ ảnh về MAX_TEXTURE_SIZE (điện thoại thường 4096). Gửi giới hạn này cho máy chủ để
  // máy chủ dựng thẳng ở cỡ đó: nhanh hơn, ít RAM hơn, và bản 10-bit dải sáng đầy đủ cùng kích thước nên được dùng.
  let gpuMax = 0;
  const texLimit = () => {
    if (!gpuMax) {
      try { const g = document.createElement('canvas').getContext('webgl2'); gpuMax = g ? g.getParameter(g.MAX_TEXTURE_SIZE) : 0; g && g.getExtension('WEBGL_lose_context')?.loseContext(); } catch { gpuMax = 0; }
    }
    return CFG.maxTextureCap > 0 ? Math.min(gpuMax || CFG.maxTextureCap, CFG.maxTextureCap) : gpuMax;
  };
  const origFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (typeof input === 'string' && input.startsWith('/api/raw?') && !/[?&]maxSide=/.test(input)) {
      const m = texLimit();
      if (m > 0) input += '&maxSide=' + m;
    }
    return origFetch(input, init);
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const cls = (c, on) => document.body.classList.toggle(c, on);
  const has = (c) => document.body.classList.contains(c);

  // ---- Biểu tượng (nét 24×24) ----
  const P = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    compare: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M12 4v16"/><path d="M12 4H5.5A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20H12z" fill="currentColor" fill-opacity=".35" stroke="none"/>',
    export: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
    undo: '<path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    half: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" stroke="none"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    base: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>',
    match: '<path d="M12 3.5s6 6.4 6 10.6a6 6 0 0 1-12 0C6 9.9 12 3.5 12 3.5z"/><path d="M12 20.1a6 6 0 0 1-6-6c0-.7.2-1.5.5-2.3H12z" fill="currentColor" fill-opacity=".45" stroke="none"/>',
    preset: '<path d="m12 3.5-9 5 9 5 9-5-9-5zM3 13.5l9 5 9-5"/>',
    dev: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    mask: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="12" cy="12" r="4.6" fill="currentColor" fill-opacity=".35" stroke-dasharray="2.6 2"/>',
    skin: '<circle cx="12" cy="12" r="8.5"/><path d="M9 10h.01M15 10h.01" stroke-width="2.6"/><path d="M8.6 14.6c1 1.2 2.1 1.8 3.4 1.8s2.4-.6 3.4-1.8"/>',
    heal: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.4 2.4M15.3 15.3l2.4 2.4M6.3 17.7l2.4-2.4M15.3 8.7l2.4-2.4"/>',
    body: '<circle cx="12" cy="4.6" r="2"/><path d="M7 9.5c3.2.8 6.8.8 10 0M12 9.8v5M12 14.8l-3 6.2M12 14.8l3 6.2"/>',
    erase: '<path d="M20 20H9.5L4.2 14.7a1.5 1.5 0 0 1 0-2.1l8.4-8.4a1.5 1.5 0 0 1 2.1 0l5.1 5.1a1.5 1.5 0 0 1 0 2.1L12 19.2M8.5 10.3l5.2 5.2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="m21 16-5-5-9 9"/>',
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z"/>',
    save: '<path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6"/>',
    cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12 4 7.5"/>',
    batch: '<rect x="7" y="3" width="14" height="14" rx="2.5"/><path d="M3 7.5V18a3 3 0 0 0 3 3h10.5"/>',
    quality: '<path d="M4 6h16M4 12h11M4 18h6"/>',
    pin: '<path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"/>',
    copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2"/><path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3"/>',
    paste: '<rect x="5.5" y="5" width="13" height="16" rx="2.2"/><path d="M9 5V3.5h6V5M9 11h6M9 15h4"/>',
    sync: '<path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L20 9.5M20 4v5.5h-5.5M19.5 12a7.5 7.5 0 0 1-13 5.1L4 14.5M4 20v-5.5h5.5"/>',
    trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
    crop: '<path d="M6 2.5V18h15.5M2.5 6H18v15.5"/>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5"/>',
    flip: '<path d="M12 3v18M9 6 3.5 17.5H9zM15 6l5.5 11.5H15z"/>',
    share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
    wm: '<path d="M4 6V4h16v2M12 4v16M9 20h6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  };
  const ic = (n) => `<svg class="m-i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;

  // Phím tắt gốc
  function key(k, o = {}) {
    const init = { key: k, code: o.code || '', ctrlKey: !!o.ctrl, shiftKey: !!o.shift, bubbles: true, cancelable: true };
    if (o.down !== false) document.body.dispatchEvent(new KeyboardEvent('keydown', init));
    if (o.up !== false) document.body.dispatchEvent(new KeyboardEvent('keyup', init));
  }
  // Bấm hộ nút gốc (kể cả khi nút gốc đang bị ẩn trên điện thoại)
  const press = (id) => { const b = document.getElementById(id); if (b && !b.disabled) b.click(); };
  const relayout = () => window.dispatchEvent(new Event('resize'));

  // 8 mục của bảng chỉnh gốc → thanh công cụ dưới
  const TABS = [
    { id: 'base', label: 'Chuẩn hóa', find: () => $('.panel-scroll > .card.base') },
    { id: 'match', label: 'Match', find: () => $('.panel-scroll > .card.match') },
    { id: 'preset', label: 'Preset', find: () => $('#presetCtl')?.closest('.card') },
    { id: 'dev', label: 'Chỉnh', find: () => $('#devPanel') },
    { id: 'mask', label: 'Vùng', find: () => $('.panel-scroll > .card.m-mask') },
    { id: 'skin', label: 'Màu da', find: () => $('.panel-scroll > .card.skin') },
    { id: 'heal', label: 'Tì vết', find: () => $('.panel-scroll > .card.heal') },
    { id: 'body', label: 'Nắn dáng', find: () => $('.panel-scroll > .card.body') },
    { id: 'erase', label: 'Xóa vật', find: () => $('.panel-scroll > .card.erase') },
  ];
  // Chấm cam trên thanh dưới: mục đang có hiệu lực
  const ACTIVE = {
    base: () => !!$('#baseCtl')?.classList.contains('changed'),
    match: () => $('#matchCtl') && !$('#matchCtl').hidden,
    preset: () => $('#presetCtl') && !$('#presetCtl').hidden,
    dev: () => !!$('#devPanel .dev-sec.changed'),
    mask: () => !!window.ACM_MASK?.active(),
    skin: () => !!$('#skinOn')?.checked,
    heal: () => !!$('#healOn')?.checked,
    body: () => !!$('#bodyOn')?.checked,
    erase: () => $('#eraseDone') && !$('#eraseDone').hidden,
  };

  let tab = 'base', sheet = 'mid', dock, sheetEl, navEl, bar, selBar, menuWrap;

  // ---------- Tấm trượt (bảng chỉnh) ----------
  const layoutH = () => ($('.layout')?.clientHeight || window.innerHeight);
  function sheetPx(s) {
    const H = layoutH();
    if (s === 'closed') return 0;
    if (s === 'full') return Math.round(H * 0.72);
    return Math.round(Math.min(Math.max(H * 0.42, 250), H * 0.55));
  }
  const landscape = () => window.matchMedia('(orientation: landscape)').matches;
  function setSheet(s, animate = true) {
    sheet = s;
    cls('m-sheet-closed', s === 'closed'); cls('m-sheet-full', s === 'full');
    if (landscape()) { sheetEl.style.height = ''; relayout(); return; }
    sheetEl.style.transition = animate ? '' : 'none';
    sheetEl.style.height = sheetPx(s) + 'px';
    if (!animate) { relayout(); return; }
    clearTimeout(setSheet.t); setSheet.t = setTimeout(relayout, 220);
  }
  function setTab(t) {
    tab = t;
    document.body.dataset.mtab = t;
    for (const T of TABS) { const e = T.find(); if (e) e.classList.toggle('m-on', T.id === t); }
    $$('.m-nav [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    const sc = $('.panel-scroll'); if (sc) sc.scrollTop = 0;
  }
  // Mục Preset cần chỗ cho thư viện: tự mở cao, rời mục thì trả lại chiều cao trước đó
  let autoFullFrom = null;
  function onNav(t) {
    if (t === tab && sheet !== 'closed') { setSheet('closed'); return; }
    const from = tab;
    setTab(t);
    if (t === 'preset') { if (sheet !== 'full') { autoFullFrom = sheet; setSheet('full'); } return; }
    if (from === 'preset' && autoFullFrom && sheet === 'full') { setSheet(autoFullFrom === 'closed' ? 'mid' : autoFullFrom); autoFullFrom = null; return; }
    autoFullFrom = null;
    if (sheet === 'closed') setSheet('mid');
  }
  function updateDots() {
    for (const b of $$('.m-nav [data-tab]')) { const f = ACTIVE[b.dataset.tab]; b.classList.toggle('act', !!(f && f())); }
  }

  // Kéo thanh nắm để đổi chiều cao tấm trượt
  function dragSheet(handle) {
    let y0 = 0, h0 = 0, t0 = 0, moved = false, id = null;
    handle.addEventListener('pointerdown', (e) => {
      if (landscape() || e.target.closest('button, input, label, canvas')) return;
      id = e.pointerId; y0 = e.clientY; h0 = sheetEl.getBoundingClientRect().height; t0 = performance.now(); moved = false;
      try { handle.setPointerCapture(id); } catch {}
      sheetEl.style.transition = 'none';
    });
    handle.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dy = e.clientY - y0;
      if (Math.abs(dy) > 6) moved = true;
      if (moved) sheetEl.style.height = Math.max(0, Math.min(sheetPx('full'), h0 - dy)) + 'px';
    });
    const end = (e) => {
      if (e.pointerId !== id) return;
      id = null; sheetEl.style.transition = '';
      if (!moved) { setSheet(sheet === 'full' ? 'mid' : 'full'); return; }
      const h = sheetEl.getBoundingClientRect().height, v = (y0 - e.clientY) / Math.max(1, performance.now() - t0); // > 0: kéo lên
      const opts = ['closed', 'mid', 'full'].map((s) => [s, sheetPx(s)]);
      let pick = opts.reduce((a, b) => (Math.abs(b[1] - h) < Math.abs(a[1] - h) ? b : a))[0];
      if (Math.abs(v) > 0.6) pick = v > 0 ? (h > sheetPx('mid') ? 'full' : 'mid') : (h < sheetPx('mid') ? 'closed' : 'mid');
      setSheet(pick);
    };
    handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
  }

  // ---------- Thanh trên ----------
  function updateTitle() {
    if (has('m-select')) {
      const n = $$('#stripList .asset.sel').length;
      $('#mSelN').textContent = `Đã chọn ${n} ảnh`;
      const cur = $$('#stripList .asset').indexOf($('#stripList .asset.cur'));
      $('#mSelSub').textContent = cur >= 0 ? `Ảnh đang xem: ${cur + 1} / ${$$('#stripList .asset').length}` : '';
      $('#mSyncSet').disabled = $('#btnSyncSet').disabled; $('#mPasteSet').disabled = $('#btnPasteSet').disabled;
      $('#mRemove').disabled = n === 0;
      return;
    }
    const list = $$('#stripList .asset'), cur = $('#stripList .asset.cur');
    const name = cur ? (cur.querySelector('.nm')?.textContent || '') : '';
    $('#mTitle').textContent = name || 'AutoColor';
    $('#mSub').textContent = cur ? `${list.indexOf(cur) + 1} / ${list.length}${cur.querySelector('.tag') ? ' · RAW' : ''}` : '';
  }

  // ---------- Menu ☰ ----------
  function openMenu(on) {
    menuWrap.hidden = !on;
    if (on) {
      $('#mQual').textContent = $('#exportOptName')?.textContent || '';
      $('#mOut').textContent = $('#outDirName')?.textContent || '';
      const img = has('m-has-img');
      for (const b of $$('.m-menu [data-need-img]')) b.disabled = !img;
    }
  }

  // ---------- Chọn nhiều ảnh (giữ lâu trên dải ảnh) ----------
  // Bản gốc chọn nhiều bằng Ctrl + bấm: ở chế độ chọn, mỗi lần chạm được gửi thành "Ctrl + bấm" vào đúng nút ảnh gốc.
  const ctrlClick = (a) => a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
  function setSelect(on) {
    if (on === has('m-select')) return;
    cls('m-select', on);
    if (!on) { const cur = $('#stripList .asset.cur'); if (cur) cur.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }
    updateTitle(); setTimeout(relayout, 30);
  }
  function stripTouch(list) {
    let timer = 0, sx = 0, sy = 0, swallowUntil = 0, fired = false;
    const longPress = (a) => {
      if (fired) return;
      fired = true; clearTimeout(timer);
      swallowUntil = performance.now() + 800;
      if (!has('m-select')) setSelect(true);
      if (!a.classList.contains('sel')) ctrlClick(a);
      try { navigator.vibrate && navigator.vibrate(15); } catch {}
    };
    list.addEventListener('pointerdown', (e) => {
      const a = e.target.closest('.asset'); if (!a) return;
      sx = e.clientX; sy = e.clientY; fired = false;
      clearTimeout(timer);
      timer = setTimeout(() => longPress(a), 380);
    });
    list.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) clearTimeout(timer); });
    for (const t of ['pointerup', 'pointercancel']) list.addEventListener(t, () => clearTimeout(timer));
    // Chrome Android tự báo "giữ lâu" bằng contextmenu (có thể kèm pointercancel trước khi hết giờ chờ ở trên)
    list.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const a = e.target.closest('.asset');
      if (a && Math.hypot(e.clientX - sx, e.clientY - sy) <= 10) longPress(a);
    });
    list.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      const a = e.target.closest('.asset'); if (!a) return;
      if (performance.now() < swallowUntil) { e.stopPropagation(); e.preventDefault(); swallowUntil = 0; return; }
      if (has('m-select')) { e.stopPropagation(); e.preventDefault(); ctrlClick(a); }
    }, true);
  }

  // ---------- Vuốt ngang trên ảnh để đổi ảnh (← →) ----------
  function canSwipe(viewer) {
    if (has('m-crop') || viewer.classList.contains('zoomed') || viewer.classList.contains('picking')) return false;
    if ($('#btnCompare')?.classList.contains('active')) return false;      // đang so sánh: chạm để dời vạch chia
    if ($('.fix-tools button.on, .rt-tools button.on, #btnPick.on, #btnSkinPick.on')) return false; // đang dùng cọ / công cụ
    return $$('#stripList .asset').length > 1;
  }

  function build() {
    const layout = $('.layout'), lib = $('.layout > .lib'), panel = $('.layout > .panel'), center = $('.layout > .center'), viewer = $('#viewer');
    if (!layout || !lib || !panel || !center || !viewer) return;
    document.body.classList.add('m-ui');

    // ---- Thanh trên mới (thanh gốc .top vẫn ở đó nhưng ẩn; nút mới bấm hộ nút gốc) ----
    bar = el('header', 'm-bar',
      `<div class="m-bar-main">
        <button type="button" class="m-ib" id="mMenu" aria-label="Menu">${ic('menu')}</button>
        <div class="m-ttl"><b id="mTitle">AutoColor</b><small id="mSub"></small></div>
        <button type="button" class="m-ib" id="mCompare" aria-label="So sánh trước / sau">${ic('compare')}</button>
        <button type="button" class="m-pill" id="mExport">${ic('export')}Xuất</button>
      </div>
      <div class="m-bar-sel">
        <button type="button" class="m-ib" id="mSelExit" aria-label="Thoát chọn nhiều">${ic('x')}</button>
        <div class="m-ttl"><b id="mSelN"></b><small id="mSelSub"></small></div>
        <button type="button" class="m-link" id="mSelAll">Chọn tất cả</button>
      </div>`);
    document.body.insertBefore(bar, layout);
    $('#mMenu').onclick = () => openMenu(true);
    $('#mCompare').onclick = () => press('btnCompare');
    $('#mExport').onclick = () => (window.ACM_UI && window.ACM_UI.openExport ? window.ACM_UI.openExport() : press('btnExport'));
    $('#mSelExit').onclick = () => setSelect(false);
    $('#mSelAll').onclick = () => press('btnSelectAll');
    const cmp = $('#btnCompare');
    if (cmp) new MutationObserver(() => {
      const on = cmp.classList.contains('active');
      $('#mCompare').classList.toggle('on', on); $('#mSub').classList.toggle('m-cmp', on);
    }).observe(cmp, { attributes: true, attributeFilter: ['class'] });

    // ---- Khung xem: nút ở các góc ----
    const ov = el('div', 'm-ov',
      `<div class="m-glass m-tr"><button type="button" class="m-ib" id="mCrop" aria-label="Cắt khung, xoay, lật">${ic('crop')}</button><button type="button" class="m-ib" id="mFull" aria-label="Toàn màn hình">${ic('expand')}</button></div>
       <div class="m-glass m-bl"><button type="button" class="m-ib" id="mUndo" aria-label="Hoàn tác">${ic('undo')}</button><button type="button" class="m-ib" id="mRedo" aria-label="Làm lại">${ic('redo')}</button></div>
       <div class="m-glass m-br"><button type="button" class="m-ib" id="mOrig" aria-label="Giữ để xem ảnh gốc">${ic('half')}</button></div>`);
    viewer.appendChild(ov);
    ov.addEventListener('pointerdown', (e) => e.stopPropagation());
    $('#mFull').onclick = () => setFull(!has('m-full'));
    $('#mCrop').onclick = () => window.ACM_UI && window.ACM_UI.openCrop && window.ACM_UI.openCrop();
    $('#mUndo').onclick = () => press('btnUndo');
    $('#mRedo').onclick = () => press('btnRedo');
    // Giữ để so sánh với ảnh gốc (= giữ phím \ trên bản Windows)
    const orig = $('#mOrig');
    let holding = false;
    const hold = (on) => { if (on === holding) return; holding = on; orig.classList.toggle('on', on); key('\\', on ? { up: false } : { down: false }); };
    orig.addEventListener('pointerdown', (e) => { e.preventDefault(); try { orig.setPointerCapture(e.pointerId); } catch {} hold(true); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) orig.addEventListener(t, () => hold(false));

    // Màn trống: điện thoại không kéo thả được → hai nút lớn
    const empty = $('#empty');
    if (empty) {
      const h2 = empty.querySelector('h2'), p = empty.querySelector('p');
      if (h2) h2.textContent = 'Chọn ảnh để bắt đầu';
      if (p) p.innerHTML = 'JPG, PNG, WebP, TIFF và RAW của các hãng<br>(ARW, CR2/CR3, NEF, RAF, RW2, ORF, PEF, DNG…)';
      const eb = el('div', 'm-empty-btns',
        `<button type="button" class="m-big pri" id="mOpenImg">${ic('image')}Mở ảnh</button>
         <button type="button" class="m-big" id="mOpenProj">${ic('folder')}Mở dự án đã lưu</button>`);
      empty.appendChild(eb);
      eb.addEventListener('pointerdown', (e) => e.stopPropagation());
      $('#mOpenImg').onclick = () => press('btnOpen');
      $('#mOpenProj').onclick = () => press('btnProjOpen');
    }

    // ---- Dải ảnh: nút "+" thêm ảnh; giữ lâu để chọn nhiều ----
    const strip = $('#strip'), stripList = $('#stripList');
    if (strip && stripList) {
      const add = el('button', 'm-add', ic('plus')); add.type = 'button'; add.setAttribute('aria-label', 'Thêm ảnh');
      add.onclick = () => press('btnAddImgs');
      strip.appendChild(add);
      stripTouch(stripList);
      new MutationObserver(updateTitle).observe(stripList, { childList: true });
    }

    // ---- Dock dưới: tấm trượt + thanh chọn nhiều + thanh công cụ ----
    dock = el('div', 'm-dock');
    sheetEl = el('section', 'm-sheet');
    const head = el('div', 'm-sh-head', '<div class="m-grab"></div>');
    const histBox = $('.hist-box', panel); if (histBox) head.appendChild(histBox);
    const sbody = el('div', 'm-sh-body');
    sbody.append(panel, lib);
    sheetEl.append(head, sbody);
    dragSheet(head);

    navEl = el('nav', 'm-nav', TABS.map((T) => `<button type="button" data-tab="${T.id}">${ic(T.id)}<span>${T.label}</span></button>`).join(''));
    navEl.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) onNav(b.dataset.tab); });

    selBar = el('div', 'm-selbar',
      `<div class="m-sel-hd">Áp cho các ảnh đã chọn</div>
       <div class="m-sel-acts">
         <button type="button" id="mCopySet">${ic('copy')}<span>Sao chép<br>thông số</span></button>
         <button type="button" id="mPasteSet">${ic('paste')}<span>Dán</span></button>
         <button type="button" id="mSyncSet">${ic('sync')}<span>Đồng bộ<br>ảnh đang xem</span></button>
         <button type="button" id="mRemove" class="dn">${ic('trash')}<span>Bỏ khỏi<br>danh sách</span></button>
       </div>`);
    dock.append(sheetEl, selBar, navEl);
    layout.append(center, dock);
    $('#mCopySet').onclick = () => press('btnCopySet');
    $('#mPasteSet').onclick = () => { press('btnPasteSet'); setTimeout(updateTitle, 50); };
    $('#mSyncSet').onclick = () => { press('btnSyncSet'); setTimeout(updateTitle, 50); };
    $('#mRemove').onclick = () => { press('btnRemoveImgs'); setTimeout(() => { if (!$('#stripList .asset')) setSelect(false); else updateTitle(); }, 60); };

    // Thư viện preset: chip nhảy nhanh tới 3 nguồn; "+ Thêm" gọi nút gốc
    const libHead = $('.lib-head', lib);
    if (libHead) {
      const chips = el('div', 'm-chips',
        '<button type="button" data-j="top">Preset BST1</button><button type="button" data-j="mine">Của tôi</button><button type="button" data-j="super">1000 Preset</button>');
      libHead.appendChild(chips);
      chips.onclick = (e) => {
        const b = e.target.closest('[data-j]'); if (!b) return;
        const list = $('#libList'); if (!list) return;
        let target = null;
        if (b.dataset.j === 'super') target = $('#libList > .grp.super');
        if (b.dataset.j === 'mine') target = $$('#libList > .grp').find((g) => g.querySelector('.grp-h .t')?.textContent === 'Preset của tôi');
        if (target && !target.classList.contains('open')) target.querySelector('.grp-h')?.click();
        list.scrollTo({ top: target ? target.offsetTop - list.offsetTop : 0, behavior: 'smooth' });
      };
    }
    const none = $('#presetNone'); if (none) none.textContent = 'Chưa chọn. Chạm một preset bên dưới để áp.';
    // "Mở preset trong bảng chỉnh" → chuyển sang mục Chỉnh
    $('#btnPresetEdit')?.addEventListener('click', () => setTimeout(() => { setTab('dev'); if (sheet === 'closed') setSheet('mid'); }, 0));

    // ---- Menu ☰: các lệnh ít dùng của thanh trên gốc ----
    menuWrap = el('div', 'm-menu-wrap',
      `<div class="m-scrim"></div>
       <div class="m-menu" role="menu">
         <div class="m-grab"></div>
         <h4>Ảnh</h4>
         <button type="button" data-p="btnOpen">${ic('image')}<span>Mở ảnh</span></button>
         <button type="button" data-p="btnAddImgs">${ic('plus')}<span>Thêm ảnh vào danh sách</span></button>
         <button type="button" data-p="btnResetAll" data-need-img>${ic('reset')}<span>Đặt lại ảnh đang xem</span></button>
         <div class="m-sep"></div>
         <h4>Dự án</h4>
         <button type="button" data-p="btnProjOpen">${ic('folder')}<span>Mở dự án</span></button>
         <button type="button" data-p="btnProjSave" data-need-img>${ic('save')}<span>Lưu dự án</span></button>
         <div class="m-sep"></div>
         <h4>Xuất</h4>
         <button type="button" data-p="btnBatch">${ic('batch')}<span>Xuất hàng loạt</span></button>
         <button type="button" data-p="btnSaveLut" data-need-img>${ic('cube')}<span>Lưu look .cube</span></button>
         <button type="button" data-p="btnExportOpt">${ic('quality')}<span>Chất lượng xuất</span><small id="mQual"></small></button>
         <button type="button" data-p="btnOutDir">${ic('pin')}<span>Nơi lưu ảnh xuất</span><small id="mOut"></small></button>
       </div>`);
    menuWrap.hidden = true;
    document.body.appendChild(menuWrap);
    menuWrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-p]');
      if (b) { if (b.disabled) return; openMenu(false); press(b.dataset.p); return; }
      if (e.target.classList.contains('m-scrim')) openMenu(false);
    });

    // ---- Trạng thái ----
    const syncImg = () => {
      const on = viewer.classList.contains('has');
      cls('m-has-img', on);
      $('#mExport').disabled = !on; $('#mCompare').disabled = !on;
    };
    new MutationObserver(() => { syncImg(); setTimeout(relayout, 30); }).observe(viewer, { attributes: true, attributeFilter: ['class'] });
    syncImg();
    let dotRaf = 0;
    const dots = () => { if (!dotRaf) dotRaf = requestAnimationFrame(() => { dotRaf = 0; updateDots(); }); };
    new MutationObserver(dots).observe(panel, { attributes: true, subtree: true, attributeFilter: ['hidden', 'class'] });
    panel.addEventListener('change', dots);

    // ---- Chạm trên ảnh ----
    // Chụm 2 ngón = Alt + lăn chuột của bản gốc (zoom quanh điểm giữa hai ngón)
    let p0 = 0, acc = 0;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    // Vuốt 1 ngón ngang (khi chưa zoom, không dùng công cụ) = ← → của bản gốc
    let sw = null;
    viewer.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) { p0 = has('m-crop') ? 0 : dist(e.touches); acc = 0; sw = null; return; } // không zoom khi đang cắt khung
      sw = e.touches.length === 1 && !e.target.closest('.m-ov, .split-line, .m-maskov') && canSwipe(viewer)
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now() } : null;
    }, { passive: true });
    viewer.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || !p0) return;
      e.preventDefault();
      const d = dist(e.touches);
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      acc += -Math.log(d / p0) / 0.0018; // app gốc: hệ số zoom = exp(-delta × 0.0018), mỗi nấc 60…300
      p0 = d;
      while (Math.abs(acc) >= 60) {
        const dy = Math.sign(acc) * Math.min(Math.abs(acc), 300);
        viewer.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, deltaMode: 0, altKey: true, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
        acc -= dy;
      }
    }, { passive: false });
    viewer.addEventListener('touchend', (e) => {
      if (e.touches.length < 2) p0 = 0;
      if (!sw || e.touches.length) { if (e.touches.length) sw = null; return; }
      const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y, dt = performance.now() - sw.t;
      sw = null;
      if (Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) * 0.5 && dt < 700 && canSwipe(viewer)) key(dx < 0 ? 'ArrowRight' : 'ArrowLeft');
    }, { passive: true });

    setTab('base');
    setSheet('mid', false);
    window.addEventListener('resize', () => { if (!landscape() && sheetEl.style.transition !== 'none') sheetEl.style.height = sheetPx(sheet) + 'px'; });
    window.addEventListener('orientationchange', () => setTimeout(() => setSheet(sheet, false), 250));
    updateTitle(); updateDots();
  }

  function setFull(on) { cls('m-full', on); $('#mFull')?.classList.toggle('on', on); setTimeout(relayout, 30); }

  // Dùng chung cho export-ui.js (cắt khung, xuất theo nền tảng, watermark, chia sẻ)
  const backHooks = [];
  window.ACM = { $, $$, el, ic, P, press, key, relayout, setFull, backHooks, openMenu: (on) => openMenu(on) };

  // Nút Back của Android: (cắt khung / bảng xuất) → menu → hộp thoại → chọn nhiều → toàn màn hình → thu bảng → (thoát app)
  window.__acBack = () => {
    if (!document.querySelector('.modal-wrap')) for (const h of backHooks) if (h()) return true;
    if (menuWrap && !menuWrap.hidden) { openMenu(false); return true; }
    const m = document.querySelector('.modal-wrap');
    if (m) {
      key('Escape', { up: false });
      if (document.contains(m)) m.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      return true;
    }
    if (has('m-select')) { setSelect(false); return true; }
    if (has('m-full')) { setFull(false); return true; }
    if (sheetEl && sheet === 'full') { setSheet('mid'); return true; }
    return false;
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
