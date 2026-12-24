// Chỉnh theo vùng (mask) + Xóa phông + Cân bằng trắng có sẵn. Chạy sau mobile.js.
// Dữ liệu nằm trong state.dev.acMask của bản gốc nên Hoàn tác, tự lưu, dự án, Sao chép / Dán và Công thức dùng được luôn.
// Phần vẽ trên GPU: mobile/gl-mask.mjs. Tọa độ mask là 0…1 trên ảnh nguồn (đi theo ảnh khi chỉnh phối cảnh).
(() => {
  'use strict';
  const A = window.ACM; if (!A) return;
  const { $, $$, el, ic } = A;
  const has = (c) => document.body.classList.contains(c);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const L = () => window.__acBridge && window.__acBridge.local;
  const R = () => L() && L().renderer;
  const LONG = (window.__acRamMb ? window.__acRamMb < 4600 : (navigator.deviceMemory || 8) <= 4) ? 512 : 640, MAX = 8; // cạnh dài của bảng mask

  // ---------- Dữ liệu ----------
  const ADJ = [['ex', 'Phơi sáng', -4, 4, 0.05], ['ct', 'Tương phản', -100, 100, 1], ['hi', 'Vùng sáng', -100, 100, 1], ['sh', 'Vùng tối', -100, 100, 1],
    ['wh', 'Điểm trắng', -100, 100, 1], ['bl', 'Điểm đen', -100, 100, 1], ['tp', 'Nhiệt độ', -100, 100, 1, 'temp'], ['tn', 'Tint', -100, 100, 1, 'tint'], ['st', 'Bão hòa', -100, 100, 1]];
  const NAME = { brush: 'Cọ', linear: 'Dải thẳng', radial: 'Dải tròn', person: 'Người', bg: 'Nền' };
  const D = () => (L() && L().get()) || { list: [], blur: null };
  const isAuto = (m) => m && (m.base.t === 'person' || m.base.t === 'bg');
  const blurOn = (d) => !!(d.blur && d.blur.on && d.blur.amt > 0);
  const active = (m) => m.on !== false && m.amt > 0 && ADJ.some(([k]) => m.adj[k]);
  const needsPerson = (d) => blurOn(d) || d.list.some(isAuto);

  // ---------- Tách người (selfie_multiclass của bản gốc, chạy CPU) ----------
  const persons = new WeakMap(); let personRun = null, noPerson = false;
  function boxF(s, W, H, r) {
    const t = new Float32Array(W * H), o = new Float32Array(W * H), n = 2 * r + 1;
    for (let y = 0; y < H; y++) { const k = y * W; let a = 0; for (let x = -r; x <= r; x++) a += s[k + clamp(x, 0, W - 1)];
      for (let x = 0; x < W; x++) { t[k + x] = a / n; a += s[k + Math.min(W - 1, x + r + 1)] - s[k + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let a = 0; for (let y = -r; y <= r; y++) a += t[clamp(y, 0, H - 1) * W + x];
      for (let y = 0; y < H; y++) { o[y * W + x] = a / n; a += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } }
    return o;
  }
  // viền mask 256 px bám theo đường biên thật của ảnh (guided filter)
  function guided(I, p, W, H, r, eps) {
    const n = W * H, Ip = new Float32Array(n), II = new Float32Array(n);
    for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
    const mI = boxF(I, W, H, r), mp = boxF(p, W, H, r), a = boxF(Ip, W, H, r), b = boxF(II, W, H, r);
    for (let i = 0; i < n; i++) { const k = (a[i] - mI[i] * mp[i]) / (b[i] - mI[i] * mI[i] + eps); a[i] = k; b[i] = mp[i] - k * mI[i]; }
    const ma = boxF(a, W, H, r), mb = boxF(b, W, H, r);
    for (let i = 0; i < n; i++) p[i] = clamp(ma[i] * I[i] + mb[i], 0, 1);
    return p;
  }
  function size() { const r = R(), s = LONG / Math.max(r.imgW, r.imgH); return [Math.max(2, Math.round(r.imgW * s)), Math.max(2, Math.round(r.imgH * s))]; }
  async function computePerson(src) {
    const [W, H] = size(), ai = await import('/js/ai.mjs'), t = await ai.loadTasks();
    if (!t || !t.seg) throw new Error('không nạp được AI tách người');
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, W, H);
    const res = t.seg.segment(c), bg = ai.segConf(res, 0), p = new Float32Array(W * H), I = new Float32Array(W * H), d = g.getImageData(0, 0, W, H).data;
    if (!bg) throw new Error('AI không trả kết quả');
    let sum = 0;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      p[i] = 1 - ai.bilinear(bg, (x + 0.5) / W, (y + 0.5) / H); if (p[i] > 0.5) sum++;
      I[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
    }
    ai.closeMasks(res);
    guided(I, p, W, H, 6, 0.0008);
    return { a: p, share: sum / p.length };
  }
  function ensurePerson() {
    const r = R(), src = r && r.source; if (!src) return Promise.resolve(null);
    if (persons.has(src)) return Promise.resolve(persons.get(src));
    if (personRun && personRun.src === src) return personRun.p;
    const p = computePerson(src).catch((e) => { console.error('tách người', e); msg('AI tách người lỗi: ' + e.message); return { a: null, share: 0, err: true }; })
      .then((m) => { persons.set(src, m); if (personRun && personRun.src === src) personRun = null; if (R().source === src) { lastKey = ''; sync(); R().render(); renderUi(); } return m; });
    personRun = { src, p };
    return p;
  }
  const personNow = () => { const r = R(); return r && r.source ? persons.get(r.source) : null; };

  // ---------- Dựng mask → Float32 0…1 ----------
  const cache = new Map(); let verN = 0;
  let cnv = null;
  function strokeAlpha(list, W, H) {
    if (!cnv) cnv = document.createElement('canvas');
    if (cnv.width !== W || cnv.height !== H) { cnv.width = W; cnv.height = H; }
    const g = cnv.getContext('2d', { willReadFrequently: true });
    g.filter = 'none'; g.clearRect(0, 0, W, H); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#fff';
    for (const s of list) {
      const rad = Math.max(0.7, s.r * W), blur = rad * s.f * 0.5, w = Math.max(0.5, rad - blur);
      g.filter = blur > 0.4 ? `blur(${blur.toFixed(2)}px)` : 'none';
      g.lineWidth = w * 2; g.beginPath(); g.moveTo(s.p[0] * W, s.p[1] * H);
      if (s.p.length < 4) g.lineTo(s.p[0] * W + 0.01, s.p[1] * H);
      for (let i = 2; i < s.p.length; i += 2) g.lineTo(s.p[i] * W, s.p[i + 1] * H);
      g.stroke();
    }
    g.filter = 'none';
    return g.getImageData(0, 0, W, H).data;
  }
  const ss = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  function alphaOf(m, W, H) {
    const pn = isAuto(m) ? personNow() : null;
    const key = JSON.stringify([W, H, m.base, m.strokes, !!m.inv]), c = cache.get(m.id);
    if (c && c.key === key && c.pn === pn) return c;
    const a = new Float32Array(W * H), b = m.base, asp = W / H;
    if (b.t === 'linear') {
      const dx = (b.x1 - b.x0) * asp, dy = b.y1 - b.y0, l2 = Math.max(1e-6, dx * dx + dy * dy);
      for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) a[i] = 1 - ss((((x + 0.5) / W - b.x0) * asp * dx + ((y + 0.5) / H - b.y0) * dy) / l2);
    } else if (b.t === 'radial') {
      const f = clamp(b.f, 0.02, 1);
      for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) a[i] = 1 - ss((Math.hypot(((x + 0.5) / W - b.x) / b.rx, ((y + 0.5) / H - b.y) / b.ry) - 1 + f) / f);
    } else if (isAuto(m) && pn && pn.a && pn.a.length === a.length) for (let i = 0; i < a.length; i++) a[i] = b.t === 'person' ? pn.a[i] : 1 - pn.a[i];
    if (m.inv) for (let i = 0; i < a.length; i++) a[i] = 1 - a[i];
    // nét cọ thêm / bớt, theo đúng thứ tự đã tô
    for (let i = 0; i < m.strokes.length;) {
      let j = i; while (j < m.strokes.length && m.strokes[j].o === m.strokes[i].o) j++;
      const d = strokeAlpha(m.strokes.slice(i, j), W, H), add = m.strokes[i].o > 0;
      for (let k = 0; k < a.length; k++) { const v = d[k * 4 + 3] / 255; if (v) a[k] = add ? a[k] + (1 - a[k]) * v : a[k] * (1 - v); }
      i = j;
    }
    const o = { key, pn, a, ver: ++verN }; cache.set(m.id, o);
    return o;
  }
  // chưa có kết quả tách người (hoặc ảnh không có người): không áp gì, tránh "Nền" phủ cả ảnh
  const usable = (m) => !isAuto(m) || (personNow() && personNow().share > 0.004);
  let lastKey = '', buf = null;
  function sync() {
    const r = R(); if (!r || !r.maskOk || !r.imgW) return;
    const d = D(), use = d.list.filter((m) => active(m) && usable(m)), bl = blurOn(d) && usable(d.blur) ? d.blur : null;
    const shown = showRed && sel ? [...d.list, d.blur].find((m) => m && m.id === sel) : null;
    if (needsPerson(d) && !personNow()) ensurePerson();
    const key = JSON.stringify([r.imgW, r.imgH, use, bl, shown, !!personNow()]) ;
    if (key === lastKey && r._maskSrc === r.source) return;
    lastKey = key; r._maskSrc = r.source;
    for (const id of cache.keys()) if (!d.list.some((m) => m.id === id) && !(d.blur && d.blur.id === id)) cache.delete(id);
    if (!use.length && !bl && !shown) { r.setLocal(null); return; }
    // Mỗi bảng là danh sách [mask, kênh, hệ số]; chỉ dựng lại + nạp bảng có danh sách đổi (kéo 1 thanh trượt = 1 bảng)
    const [W, H] = size(), n = W * H, t = { w: W, h: H }, jobs = { A: [], B: [], C: [] };
    const put = (T, o, al, x) => { if (x) jobs[T].push([al, o, x]); };
    for (const m of use) {
      const al = alphaOf(m, W, H), k = m.amt / 100, v = (x, s) => (m.adj[x] || 0) * k / s;
      put('A', 0, al, v('ex', 1)); put('A', 1, al, v('tp', 100)); put('A', 2, al, v('tn', 100)); put('A', 3, al, v('st', 100));
      put('B', 0, al, v('hi', 100)); put('B', 1, al, v('sh', 100)); put('B', 2, al, v('wh', 100)); put('B', 3, al, v('bl', 100)); put('C', 0, al, v('ct', 100));
    }
    if (bl) put('C', 1, alphaOf(bl, W, H), 1);
    if (shown) put('C', 2, alphaOf(shown, W, H), 1);
    if (!buf || buf.n !== n) buf = { n, f: new Float32Array(n * 4) };
    for (const T of 'ABC') t[T] = { key: JSON.stringify([W, H, jobs[T].map(([al, o, x]) => [al.ver, o, x])]), fill: () => {
      const f = buf.f; f.fill(0);
      for (const [al, o, x] of jobs[T]) { const a = al.a; for (let i = 0, j = o; i < n; i++, j += 4) f[j] += a[i] * x; }
      return f;
    } };
    r.setLocal(t, { tone: use.length > 0, bokeh: bl ? bl.amt / 100 : 0, show: !!shown });
  }
  // trước khi xuất: chờ tách người xong cho đúng ảnh đang nạp
  async function ready() { if (needsPerson(D())) await ensurePerson(); const red = showRed; showRed = false; lastKey = ''; sync(); showRed = red; }

  // ---------- Sửa ----------
  let sel = null, tool = null, showRed = false, brush = { size: 40, f: 0.6 };
  const find = () => { const d = D(); return d.blur && d.blur.id === sel ? d.blur : d.list.find((m) => m.id === sel) || null; };
  function change(fn, commit) { // sửa trên bản sao để Hoàn tác so sánh đúng
    const d = JSON.parse(JSON.stringify(D())); const r = fn(d);
    L().set(!d.list.length && !d.blur ? undefined : d, commit); sync(); R().render(); return r;
  }
  const patchSel = (fn, commit) => change((d) => { const m = d.blur && d.blur.id === sel ? d.blur : d.list.find((x) => x.id === sel); if (m) fn(m); }, commit);
  const nid = () => 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  function addMask(t) {
    const d = D(); if (d.list.length >= MAX) { msg(`Tối đa ${MAX} vùng trên một ảnh.`); return; }
    const base = t === 'linear' ? { t, x0: 0.5, y0: 0.25, x1: 0.5, y1: 0.6 } : t === 'radial' ? { t, x: 0.5, y: 0.45, rx: 0.3, ry: 0.3, f: 0.6 } : { t };
    const n = d.list.filter((m) => m.base.t === t).length + 1, id = nid();
    sel = id; showRed = true; tool = t === 'brush' ? 'add' : null;
    change((x) => { x.list.push({ id, name: `${NAME[t]} ${n}`, on: true, inv: false, amt: 100, base, strokes: [], adj: {} }); }, true);
    if (t === 'person' || t === 'bg') ensurePerson().then((p) => { if (p && !p.err && p.share <= 0.004) msg('AI không thấy người trong ảnh. Hãy dùng Cọ hoặc Dải tròn.'); });
    renderUi();
  }
  function msg(s) { const t = $('#toast'); if (!t) return; t.textContent = ''; t.appendChild(el('span', null)).textContent = s; t.hidden = false; clearTimeout(msg.t); msg.t = setTimeout(() => (t.hidden = true), 4500); }

  // ---------- Giao diện: thẻ "Vùng" ----------
  let card, blurCard, ov, svg;
  const f = (k, v) => (k === 'ex' ? (v > 0 ? '+' : '') + (+v).toFixed(2) : (v > 0 ? '+' : '') + Math.round(v));
  const sl = (k, lab, a, b, st, v, trk) => `<div class="sl ${trk || ''}${v ? ' changed' : ''}"><div class="sl-top"><span>${lab}</span><span class="v">${f(k, v)}</span></div><input type="range" data-k="${k}" min="${a}" max="${b}" step="${st}" value="${v}" aria-label="${lab}"></div>`;
  function brushUi(m) {
    return `<div class="m-mk-row"><button type="button" data-a="add" class="${tool === 'add' ? 'on' : ''}">+ Tô thêm</button><button type="button" data-a="sub" class="${tool === 'sub' ? 'on' : ''}">− Tô bớt</button><button type="button" data-a="unstroke" ${m.strokes.length ? '' : 'disabled'}>Bỏ nét cuối</button></div>
      ${tool ? `<div class="m-mk-tip">Kéo trên ảnh để tô. Chụm 2 ngón để phóng to.</div><div class="sl"><div class="sl-top"><span>Cỡ cọ</span><span class="v">${brush.size}</span></div><input type="range" data-b="size" min="8" max="140" value="${brush.size}" aria-label="Cỡ cọ"></div>
      <div class="sl"><div class="sl-top"><span>Độ mềm viền</span><span class="v">${Math.round(brush.f * 100)}</span></div><input type="range" data-b="f" min="0" max="100" value="${Math.round(brush.f * 100)}" aria-label="Độ mềm viền"></div>` : ''}`;
  }
  function renderUi() {
    if (!card || !L()) return;
    const d = D(), m = find(), bl = d.blur, pn = personNow(), ok = R() && R().maskOk;
    if (sel && !m) { sel = null; tool = null; }
    const wait = needsPerson(d) && !pn ? '<div class="m-mk-tip">AI đang tách người…</div>' : '';
    const cur = m && m !== bl ? m : null;
    card.innerHTML = `<h3><span>Chỉnh theo vùng</span>${cur ? `<button type="button" class="link" data-a="red">${showRed ? 'Ẩn' : 'Hiện'} vùng đỏ</button>` : ''}</h3>
      ${ok ? '' : '<p class="muted small">Máy này không chạy được phần chỉnh theo vùng.</p>'}
      <div class="m-mk-new">${['brush', 'linear', 'radial', 'person', 'bg'].map((t) => `<button type="button" data-new="${t}" ${ok ? '' : 'disabled'}>+ ${NAME[t]}</button>`).join('')}</div>
      ${d.list.length ? `<div class="m-mk-list">${d.list.map((x) => `<button type="button" data-sel="${x.id}" class="${x.id === sel ? 'on' : ''}${x.on === false ? ' off' : ''}"></button>`).join('')}</div>` : '<p class="muted small">Tạo một vùng rồi chỉnh sáng, màu chỉ trong vùng đó. Ví dụ: Dải thẳng để hạ sáng bầu trời, Dải tròn để làm sáng mặt.</p>'}
      ${cur ? `${wait}<div class="m-mk-row"><button type="button" data-a="on">${cur.on === false ? 'Bật' : 'Tắt'}</button><button type="button" data-a="inv" class="${cur.inv ? 'on' : ''}">Đảo vùng</button><button type="button" data-a="dup">Nhân bản</button><button type="button" data-a="ren">Đổi tên</button><button type="button" data-a="del" class="dn">Xóa</button></div>
        ${brushUi(cur)}
        ${cur.base.t === 'radial' ? `<div class="sl"><div class="sl-top"><span>Độ mềm viền</span><span class="v">${Math.round(cur.base.f * 100)}</span></div><input type="range" data-g="f" min="2" max="100" value="${Math.round(cur.base.f * 100)}" aria-label="Độ mềm viền"></div>` : ''}
        ${ADJ.map(([k, lab, a, b, st, trk]) => sl(k, lab, a, b, st, cur.adj[k] || 0, trk)).join('')}
        <div class="sl"><div class="sl-top"><span>Cường độ vùng</span><span class="v">${cur.amt}</span></div><input type="range" data-g="amt" min="0" max="100" value="${cur.amt}" aria-label="Cường độ vùng"></div>` : ''}
      <h3 class="m-mk-h2"><span>Xóa phông</span><label class="switch"><input type="checkbox" data-a="blur" aria-label="Bật xóa phông" ${bl && bl.on ? 'checked' : ''} ${ok ? '' : 'disabled'}><span></span></label></h3>
      ${bl && bl.on ? `${cur ? '' : wait}${pn && !pn.err && pn.share <= 0.004 ? '<div class="m-mk-tip">AI không thấy người nên chưa làm mờ.</div>' : ''}
        <div class="sl"><div class="sl-top"><span>Độ mờ nền</span><span class="v">${bl.amt}</span></div><input type="range" data-blur="amt" min="0" max="100" value="${bl.amt}" aria-label="Độ mờ nền"></div>
        <div class="m-mk-row"><button type="button" data-a="bsel" class="${m === bl ? 'on' : ''}">Sửa vùng mờ</button>${m === bl ? `<button type="button" data-a="red">${showRed ? 'Ẩn' : 'Hiện'} vùng đỏ</button>` : ''}</div>
        ${m === bl ? `<div class="m-mk-tip">Tô thêm = mờ hơn. Tô bớt = giữ nét.</div>${brushUi(bl)}` : ''}` : '<p class="muted small">AI tách người và làm mờ hậu cảnh.</p>'}`;
    $$('[data-sel]', card).forEach((b) => { const x = d.list.find((q) => q.id === b.dataset.sel); b.textContent = x.name; }); // tên do người dùng đặt: không chèn HTML
    drawOv();
    document.body.classList.toggle('m-masktool', !!tool);
  }
  function onClick(e) {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.new) { if (has('m-has-img')) addMask(b.dataset.new); return; }
    if (b.dataset.sel) { sel = sel === b.dataset.sel ? null : b.dataset.sel; tool = null; showRed = false; sync(); R().render(); renderUi(); return; }
    const a = b.dataset.a, m = find();
    if (a === 'red') showRed = !showRed;
    else if (a === 'bsel') { const id = D().blur.id; if (sel === id) { sel = null; tool = null; showRed = false; } else { sel = id; showRed = true; tool = 'sub'; } }
    else if (!m) return;
    else if (a === 'add' || a === 'sub') { tool = tool === a ? null : a; if (tool) showRed = true; }
    else if (a === 'unstroke') patchSel((x) => x.strokes.pop(), true);
    else if (a === 'on') patchSel((x) => { x.on = x.on === false; }, true);
    else if (a === 'inv') { showRed = true; patchSel((x) => { x.inv = !x.inv; for (const q of x.strokes) q.o = -q.o; }, true); } // nét cọ nằm sau bước đảo nên đổi dấu theo
    else if (a === 'dup') { if (D().list.length >= MAX) { msg(`Tối đa ${MAX} vùng trên một ảnh.`); return; } const id = nid(); change((d) => { const c = JSON.parse(JSON.stringify(m)); c.id = id; c.name = (m.name + ' (bản sao)').slice(0, 40); d.list.push(c); }, true); sel = id; tool = null; }
    else if (a === 'del') { const id = sel; sel = null; tool = null; showRed = false; change((d) => { d.list = d.list.filter((x) => x.id !== id); }, true); }
    else if (a === 'ren') { const i = el('input', 'm-x-input'); i.maxLength = 40; i.value = m.name; b.parentElement.after(i); i.focus(); i.select();
      const done = () => { const v = i.value.trim(); if (v && v !== m.name) patchSel((x) => { x.name = v; }, true); renderUi(); };
      i.addEventListener('keydown', (k) => { if (k.key === 'Enter') i.blur(); }); i.addEventListener('blur', done, { once: true }); return; }
    sync(); R().render(); renderUi();
  }
  let raf = 0;
  const later = (fn) => { later.fn = fn; if (!raf) raf = requestAnimationFrame(() => { raf = 0; const q = later.fn; later.fn = null; q && q(); }); };
  const flush = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; const q = later.fn; later.fn = null; q && q(); } };
  function onInput(e) {
    const t = e.target, s = t.dataset; if (t.type !== 'range') return;
    const v = +t.value, lab = t.parentElement.querySelector('.v'); R().loc.live = true;
    if (s.k) { lab.textContent = f(s.k, v); t.parentElement.classList.toggle('changed', !!v); showRed = false; later(() => patchSel((m) => { if (v) m.adj[s.k] = v; else delete m.adj[s.k]; })); }
    else if (s.b) { lab.textContent = v; if (s.b === 'f') brush.f = v / 100; else brush.size = v; }
    else if (s.g) { lab.textContent = v; later(() => patchSel((m) => { if (s.g === 'f') m.base.f = v / 100; else m.amt = v; })); }
    else if (s.blur) { lab.textContent = v; later(() => change((d) => { d.blur.amt = v; })); }
  }
  function onChange(e) {
    const t = e.target;
    if (t.dataset.a === 'blur') {
      const on = t.checked; if (on && !has('m-has-img')) { t.checked = false; return; }
      if (!on && D().blur && sel === D().blur.id) { sel = null; tool = null; showRed = false; }
      change((d) => { if (!d.blur) d.blur = { id: nid(), on, amt: 50, base: { t: 'bg' }, strokes: [], adj: {} }; else d.blur.on = on; if (!on && !d.blur.strokes.length) d.blur = null; }, true);
      if (on) ensurePerson(); renderUi(); return;
    }
    if (t.type !== 'range') return;
    flush(); R().loc.live = false; R().render();
    if (!t.dataset.b) L().commit();
  }

  // ---------- Tô / kéo trên ảnh ----------
  const P = () => R().params;
  function toSrc(cx, cy) { // điểm màn hình → tọa độ ảnh nguồn
    const r = $('#cv').getBoundingClientRect(), v = P().view, u = v[0] + (cx - r.left) / r.width * v[2], w = v[1] + (cy - r.top) / r.height * v[3];
    if (!P().geo) return [u, w];
    const asp = R().imgW / R().imgH, x = (u - 0.5) * asp, y = w - 0.5, m = P().xf, z = m[2] * x + m[5] * y + m[8];
    let a = (m[0] * x + m[3] * y + m[6]) / z, b = (m[1] * x + m[4] * y + m[7]) / z; const k = 1 - P().lens[0] * 0.18 * (a * a + b * b) / (0.25 * (asp * asp + 1));
    return [a * k / asp + 0.5, b * k + 0.5];
  }
  function toView(u, w) { // ngược lại (px trong #viewer); méo ống kính bỏ qua, chỉ ảnh hưởng vị trí tay nắm
    const vr = $('#viewer').getBoundingClientRect(), r = $('#cv').getBoundingClientRect(), v = P().view;
    if (P().geo) {
      const asp = R().imgW / R().imgH, x = (u - 0.5) * asp, y = w - 0.5, [a, d, g, b, e, h, c, i, j] = P().xf; // cột → hàng
      const M = [a, b, c, d, e, i, g, h, j]; const [A0, B0, C0, D0, E0, F0, G0, H0, I0] = M;
      const X = (E0 * I0 - F0 * H0) * x + (C0 * H0 - B0 * I0) * y + (B0 * F0 - C0 * E0), Y = (F0 * G0 - D0 * I0) * x + (A0 * I0 - C0 * G0) * y + (C0 * D0 - A0 * F0), Z = (D0 * H0 - E0 * G0) * x + (B0 * G0 - A0 * H0) * y + (A0 * E0 - B0 * D0);
      u = X / Z / asp + 0.5; w = Y / Z + 0.5;
    }
    return [r.left - vr.left + (u - v[0]) / v[2] * r.width, r.top - vr.top + (w - v[1]) / v[3] * r.height];
  }
  function drawOv() {
    if (!ov) return;
    const m = find(), vis = has('m-has-img') && document.body.dataset.mtab === 'mask' && !has('m-crop') && !has('m-sheet-closed') && !$('#btnCompare')?.classList.contains('active');
    ov.hidden = !vis || !m || (!tool && m.base.t !== 'linear' && m.base.t !== 'radial'); ov.classList.toggle('paint', !!tool);
    if (ov.hidden) return;
    $$('.m-mk-h', ov).forEach((h) => h.remove()); svg.innerHTML = '';
    if (tool) return;
    const b = m.base, line = (p, q, c) => `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" class="${c || ''}"/>`;
    const hnd = (k, p) => { const h = el('span', 'm-mk-h'); h.dataset.h = k; h.style.left = p[0] + 'px'; h.style.top = p[1] + 'px'; ov.appendChild(h); };
    if (b.t === 'linear') {
      const p = toView(b.x0, b.y0), q = toView(b.x1, b.y1), dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, n = [-dy / l * 600, dx / l * 600];
      svg.innerHTML = [p, q].map((o) => line([o[0] - n[0], o[1] - n[1]], [o[0] + n[0], o[1] + n[1]])).join('') + line(p, q, 'd');
      hnd('0', p); hnd('1', q); hnd('m', [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
    } else {
      const pts = []; for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2; pts.push(toView(b.x + Math.cos(t) * b.rx, b.y + Math.sin(t) * b.ry).map((x) => x.toFixed(1)).join(',')); }
      svg.innerHTML = `<polyline points="${pts.join(' ')}"/>`;
      hnd('m', toView(b.x, b.y)); hnd('x', toView(b.x + b.rx, b.y)); hnd('y', toView(b.x, b.y + b.ry));
    }
  }
  function bindOv() {
    let st = null; const down = new Set();
    const cancel = () => { if (st && st.stroke && st.pushed) patchSel((m) => m.strokes.pop()); st = null; flush(); };
    ov.addEventListener('pointerdown', (e) => {
      const h = e.target.closest('.m-mk-h'); if (!h && !tool) return;
      down.add(e.pointerId); if (down.size > 1) { cancel(); return; } // ngón thứ 2: chụm để zoom, bỏ nét đang tô
      e.preventDefault(); try { ov.setPointerCapture(e.pointerId); } catch {}
      const p = toSrc(e.clientX, e.clientY);
      if (h) { st = { id: e.pointerId, h: h.dataset.h, p, b: { ...find().base } }; showRed = true; return; }
      const cw = $('#cv').getBoundingClientRect().width;
      st = { id: e.pointerId, last: [e.clientX, e.clientY], stroke: { o: tool === 'add' ? 1 : -1, r: +(brush.size / 2 / cw * P().view[2]).toFixed(5), f: brush.f, p: p.map((x) => +x.toFixed(4)) } };
      later(paint);
    });
    const paint = () => { if (!st || !st.stroke) return; const s = st.stroke, pushed = st.pushed; st.pushed = true; patchSel((m) => { if (pushed) m.strokes[m.strokes.length - 1] = s; else m.strokes.push(s); }); };
    ov.addEventListener('pointermove', (e) => {
      if (!st || e.pointerId !== st.id) return; const p = toSrc(e.clientX, e.clientY);
      if (st.stroke) {
        if (Math.hypot(e.clientX - st.last[0], e.clientY - st.last[1]) < Math.max(3, brush.size * 0.12)) return; // ít điểm → file tự lưu nhẹ
        st.last = [e.clientX, e.clientY]; st.stroke.p.push(+p[0].toFixed(4), +p[1].toFixed(4)); later(paint); return;
      }
      const dx = p[0] - st.p[0], dy = p[1] - st.p[1], b = st.b, h = st.h;
      later(() => { patchSel((m) => { const q = m.base;
        if (q.t === 'linear') { if (h !== '1') { q.x0 = b.x0 + dx; q.y0 = b.y0 + dy; } if (h !== '0') { q.x1 = b.x1 + dx; q.y1 = b.y1 + dy; } }
        else if (h === 'm') { q.x = b.x + dx; q.y = b.y + dy; } else if (h === 'x') q.rx = clamp(b.rx + dx, 0.02, 2); else q.ry = clamp(b.ry + dy, 0.02, 2); }); drawOv(); });
    });
    const end = (e) => { down.delete(e.pointerId); if (!st || e.pointerId !== st.id) return; flush(); st = null; L().commit(); renderUi(); };
    ov.addEventListener('pointerup', end); ov.addEventListener('pointercancel', (e) => { down.delete(e.pointerId); if (st && e.pointerId === st.id) cancel(); });
  }

  // ---------- Cân bằng trắng có sẵn (mục Chuẩn hóa) ----------
  // Ảnh đã mang cân bằng trắng của máy ảnh, không còn hệ số gốc để đặt đúng số Kelvin → mức bù vừa phải so với "Như chụp"
  const WB = [['Như chụp', 0, 0], ['Tự động', null], ['Nắng', 5, 0], ['Nhiều mây', 12, 1], ['Bóng râm', 22, 3], ['Đèn vàng', -34, 0], ['Huỳnh quang', -14, 14], ['Đèn flash', 8, 2]];
  function buildWb() {
    const row = $('.panel-scroll > .card.base .row-btns'); if (!row) return;
    const box = el('div', 'm-wb', `<div class="m-wb-t">Cân bằng trắng</div><div class="m-wb-r">${WB.map((w, i) => `<button type="button" data-i="${i}">${w[0]}</button>`).join('')}</div>`);
    row.after(box);
    const mark = () => { const b = L() && L().wb(); if (!b) return; $$('button', box).forEach((x, i) => x.classList.toggle('on', WB[i][1] != null && b[0] === WB[i][1] && b[1] === WB[i][2])); };
    box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !has('m-has-img')) return; const w = WB[+b.dataset.i];
      if (w[1] == null) { if (!L().wbAuto()) msg('Chưa nhận diện xong ánh sáng, thử lại sau vài giây.'); } else L().setWb(w[1], w[2]); mark(); });
    const base = $('.panel-scroll > .card.base'); base.addEventListener('input', () => setTimeout(mark, 0));
    new MutationObserver(mark).observe($('#lightInfo'), { childList: true, attributes: true, subtree: true });
    mark();
  }

  function build() {
    const sc = $('.panel-scroll'), v = $('#viewer'); if (!sc || !v || !$('.m-dock')) return;
    card = el('section', 'card m-mask'); sc.insertBefore(card, $('.panel-scroll > .card.skin'));
    card.addEventListener('click', onClick); card.addEventListener('input', onInput); card.addEventListener('change', onChange);
    ov = el('div', 'm-maskov'); ov.hidden = true; svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); ov.appendChild(svg); v.appendChild(ov); bindOv();
    const upd = () => setTimeout(() => { if (document.body.dataset.mtab !== 'mask' && (tool || showRed)) { tool = null; showRed = false; sync(); R() && R().render(); renderUi(); } drawOv(); }, 0);
    new MutationObserver(upd).observe(document.body, { attributes: true, attributeFilter: ['data-mtab', 'class'] });
    new MutationObserver(drawOv).observe($('#cv'), { attributes: true, attributeFilter: ['style', 'width', 'height'] });
    const z = $('#zoomBadge'); if (z) new MutationObserver(drawOv).observe(z, { childList: true, characterData: true, subtree: true });
    window.addEventListener('resize', () => setTimeout(drawOv, 50));
    A.backHooks.push(() => { if (!tool) return false; tool = null; showRed = false; sync(); R().render(); renderUi(); return true; });
    const wait = setInterval(() => { if (!L()) return; clearInterval(wait); R().onImage = () => { sel = null; tool = null; showRed = false; lastKey = ''; cache.clear(); setTimeout(renderUi, 0); }; buildWb(); renderUi(); }, 200);
  }
  // sync: bản gốc gọi (qua cầu nối) mỗi khi thông số đổi: mở ảnh, hoàn tác, dán, đặt lại…
  let uiKey = '';
  window.ACM_MASK = {
    sync() { sync(); const k = JSON.stringify(D()); if (k !== uiKey) { uiKey = k; if (!raf && document.activeElement?.type !== 'range') renderUi(); } },
    ready, active: () => { const d = D(); return blurOn(d) || d.list.some(active); }, _t: { computePerson, alphaOf, size, persons },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
