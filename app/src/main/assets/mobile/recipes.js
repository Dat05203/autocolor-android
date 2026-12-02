// "Công thức": lưu toàn bộ chỉnh của một ảnh (Chuẩn hóa, Match + ảnh mẫu, Preset + cường độ, bảng Chỉnh, Màu da,
// Xóa khuyết điểm, Nắn dáng) thành mẫu có tên + ảnh nhỏ, rồi áp 1 chạm cho ảnh khác / ảnh đã chọn / cả dải ảnh.
// Lưu và áp đi đúng đường "Lưu dự án" + "Dán thông số" của bản gốc qua window.__acBridge (mobile/app-bridge.js).
// Ý tưởng giống "công thức / cùng phong cách" của các app chỉnh ảnh điện thoại; dữ liệu chỉ nằm trong máy.
(() => {
  'use strict';
  const A = window.ACM;
  if (!A) return;
  const { $, el, ic } = A;
  const has = (c) => document.body.classList.contains(c);
  const cls = (c, on) => document.body.classList.toggle(c, on);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const B = () => window.__acBridge;
  const BOOK = '<svg class="m-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7.5h6M9 11h4"/></svg>';
  const KIND_VI = { portrait: 'Chân dung', landscape: 'Phong cảnh', night: 'Cảnh đêm', daily: 'Đời thường' };

  // ---------- Dữ liệu ----------
  let list = null; // [{ id, name, created, kind, thumb, summary }]
  async function load() {
    try { const r = await fetch('/api/recipes'); list = r.ok ? await r.json() : []; } catch { list = []; }
    return list;
  }
  const getFull = async (id) => { const r = await fetch('/api/recipe?id=' + encodeURIComponent(id)); if (!r.ok) throw new Error('không đọc được công thức'); return r.json(); };
  async function put(rec) {
    const r = await fetch('/api/recipe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rec) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'không lưu được');
  }
  async function del(id) { await fetch('/api/recipe?delete=1&id=' + encodeURIComponent(id), { method: 'POST' }); }

  // ảnh nhỏ từ khung xem (ảnh đang chỉnh)
  function thumb() {
    const cv = $('#cv'); if (!cv || !cv.width) return '';
    const s = Math.min(1, 240 / Math.max(cv.width, cv.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(cv.width * s)); c.height = Math.max(1, Math.round(cv.height * s));
    c.getContext('2d').drawImage(cv, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  }
  const newId = () => 'ct-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);

  // ---------- Giao diện ----------
  let sheet, mode = 'list', pick = null, scope = 'cur', prefScope = 'cur', keepBase = true, busyMsg = '';
  function open(m = 'list', id = null, sc = 'cur') {
    prefScope = sc; scope = sc;
    if (!B()) { toast('Bản này chưa có cầu nối Công thức – hãy cập nhật app.'); return; }
    A.openMenu(false); window.ACM_UI?.closeExport?.();
    mode = m; pick = id; busyMsg = '';
    sheet.hidden = false; cls('m-rcopen', true);
    render(); load().then(render);
  }
  function close() { if (sheet && !sheet.hidden) { sheet.hidden = true; cls('m-rcopen', false); } }
  function toast(msg) { const t = $('#toast'); if (!t) return; t.innerHTML = `<span>${msg}</span>`; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 4500); }

  function render() {
    const body = sheet.querySelector('.m-x-body'), acts = sheet.querySelector('.m-x-acts');
    const img = B() && B().hasImage();
    if (mode === 'save') {
      const snap = img ? B().snapshot() : null;
      const kind = window.ACM_AI?.last?.kind || 'daily';
      const n = (list || []).length + 1;
      body.innerHTML = `<div class="m-x-row"><h3>${BOOK} Lưu công thức</h3></div>
        ${snap ? `<div class="m-rc-save"><img src="${thumb()}" alt=""><div><b>${esc(B().imageName())}</b><p>${esc(snap.summary.join(' · ') || 'Chưa có chỉnh nào')}</p></div></div>
        <input class="m-x-input" id="mRcName" type="text" maxlength="60" value="${esc(`Công thức ${n} · ${KIND_VI[kind]}`)}">
        <p class="m-x-note">Lưu: Chuẩn hóa, Match màu và ảnh mẫu, Preset và cường độ, bảng Chỉnh, Màu da, Xóa khuyết điểm (tự động), Nắn dáng (thanh chung).
        Không lưu phần chỉ đúng với ảnh này: nét tô tay, điểm chấm da, vật đã xóa, khung cắt.</p>` : '<p class="m-x-note">Hãy mở một ảnh đã chỉnh trước.</p>'}`;
      acts.innerHTML = `<button type="button" data-a="back">Hủy</button><button type="button" data-a="dosave" class="pri" ${snap && snap.summary.length ? '' : 'disabled'}>${ic('check')}Lưu</button>`;
      return;
    }
    if (mode === 'apply') {
      const r = (list || []).find((x) => x.id === pick);
      const as = img ? B().assets() : [], sel = as.filter((a) => a.selected && !a.missing), cur = as.find((a) => a.current);
      if (scope === 'sel' && sel.length < 2) scope = 'cur';
      body.innerHTML = `<div class="m-x-row"><h3>${BOOK} Áp công thức</h3></div>
        ${r ? `<div class="m-rc-save"><img src="${r.thumb || ''}" alt=""><div><b>${esc(r.name)}</b><p>${esc((r.summary || []).join(' · '))}</p></div></div>` : ''}
        <h4>Áp cho</h4>
        <div class="m-chips2">
          <button type="button" data-scope="cur" class="${scope === 'cur' ? 'on' : ''}" ${cur ? '' : 'disabled'}>Ảnh đang xem</button>
          <button type="button" data-scope="sel" class="${scope === 'sel' ? 'on' : ''}" ${sel.length > 1 ? '' : 'disabled'}>Ảnh đã chọn (${sel.length})</button>
          <button type="button" data-scope="all" class="${scope === 'all' ? 'on' : ''}" ${as.length > 1 ? '' : 'disabled'}>Cả dải ảnh (${as.filter((a) => !a.missing).length})</button>
        </div>
        <label class="m-x-check"><input type="checkbox" id="mRcKeep" ${keepBase ? 'checked' : ''}> Giữ Chuẩn hóa riêng của từng ảnh <small>(khuyên dùng: cân bằng trắng, phơi sáng mỗi ảnh mỗi khác)</small></label>
        <p class="m-x-note">${busyMsg || 'Áp giống "Dán thông số" của bản gốc. Ảnh đang xem đổi ngay (có thể Hoàn tác); các ảnh khác nhận thông số và đổi ảnh nhỏ trong dải.'}</p>`;
      acts.innerHTML = `<button type="button" data-a="back">Quay lại</button><button type="button" data-a="doapply" class="pri" ${r && img ? '' : 'disabled'}>${ic('check')}Áp</button>`;
      return;
    }
    // danh sách
    const kindNow = window.ACM_AI?.last?.kind;
    const items = (list || []).slice().sort((a, b) => (b.kind === kindNow) - (a.kind === kindNow) || (b.created || 0) - (a.created || 0));
    body.innerHTML = `<div class="m-x-row"><h3>${BOOK} Công thức</h3><button type="button" class="m-chip-btn" data-a="save" ${img ? '' : 'disabled'}>+ Lưu ảnh này</button></div>
      ${list == null ? '<p class="m-x-note">Đang tải…</p>' : items.length ? `<div class="m-rc-grid">${items.map((r) => `
        <div class="m-rc" data-id="${esc(r.id)}">
          <button type="button" class="m-rc-img" data-apply="${esc(r.id)}"><img src="${r.thumb || ''}" alt="">${r.kind === kindNow && kindNow ? '<span class="m-rc-hint">Hợp cảnh</span>' : ''}</button>
          <div class="m-rc-name">${esc(r.name)}</div>
          <div class="m-rc-sum">${esc((r.summary || []).join(' · '))}</div>
          <div class="m-rc-row"><button type="button" data-ren="${esc(r.id)}">Đổi tên</button><button type="button" data-del="${esc(r.id)}" class="dn">Xóa</button></div>
        </div>`).join('')}</div>`
      : `<p class="m-x-note">Chưa có công thức nào. Chỉnh xong một ảnh ưng ý (preset, màu da, bảng chỉnh…) rồi bấm <b>+ Lưu ảnh này</b> để dùng lại cho ảnh khác chỉ với 1 chạm.</p>`}`;
    acts.innerHTML = `<button type="button" data-a="close">Đóng</button>`;
  }

  async function doSave() {
    const name = ($('#mRcName')?.value || '').trim() || 'Công thức';
    const snap = B().snapshot(); if (!snap) return;
    const rec = { id: newId(), version: 1, name, created: Date.now(), kind: window.ACM_AI?.last?.kind || 'daily', thumb: thumb(), summary: snap.summary, source: B().imageName(), settings: snap.settings, ref: snap.ref };
    try { await put(rec); toast(`Đã lưu công thức <b>${esc(name)}</b>.`); mode = 'list'; await load(); render(); }
    catch (e) { toast('Không lưu được công thức: ' + esc(e.message)); }
  }
  async function doApply() {
    const as = B().assets(), keep = $('#mRcKeep') ? $('#mRcKeep').checked : keepBase; keepBase = keep;
    const ids = scope === 'all' ? as.filter((a) => !a.missing).map((a) => a.id) : scope === 'sel' ? as.filter((a) => a.selected).map((a) => a.id) : as.filter((a) => a.current).map((a) => a.id);
    busyMsg = 'Đang áp…'; render();
    try {
      const full = await getFull(pick);
      const n = await B().apply({ settings: full.settings, ref: full.ref }, ids, keep);
      close();
      toast(`Đã áp công thức <b>${esc(full.name)}</b> cho ${n} ảnh.`);
    } catch (e) { busyMsg = 'Lỗi: ' + esc(e.message); render(); }
  }
  async function rename(id) {
    const r = (list || []).find((x) => x.id === id); if (!r) return;
    const box = sheet.querySelector(`.m-rc[data-id="${CSS.escape(id)}"] .m-rc-name`);
    box.innerHTML = `<input class="m-x-input m-rc-in" type="text" maxlength="60" value="${esc(r.name)}">`;
    const inp = box.querySelector('input'); inp.focus(); inp.select();
    const done = async () => {
      const v = inp.value.trim(); if (!v || v === r.name) { render(); return; }
      try { const full = await getFull(id); full.name = v; await put(full); await load(); } catch (e) { toast('Không đổi được tên: ' + esc(e.message)); }
      render();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('blur', done, { once: true });
  }
  async function remove(id) {
    const btn = sheet.querySelector(`[data-del="${CSS.escape(id)}"]`);
    if (btn && !btn.dataset.sure) { btn.dataset.sure = '1'; btn.textContent = 'Xóa hẳn?'; setTimeout(() => { if (btn.isConnected) { delete btn.dataset.sure; btn.textContent = 'Xóa'; } }, 3000); return; }
    await del(id); await load(); render();
  }

  function build() {
    if (!$('.m-dock')) return;
    sheet = el('div', 'm-menu-wrap m-xsheet m-rcsheet', `<div class="m-scrim"></div><div class="m-menu"><div class="m-grab"></div><div class="m-x-body"></div><div class="m-x-acts"></div></div>`);
    sheet.hidden = true; document.body.appendChild(sheet);
    sheet.addEventListener('click', (e) => {
      if (e.target.classList.contains('m-scrim')) { close(); return; }
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.scope) { scope = b.dataset.scope; render(); return; }
      if (b.dataset.apply) { pick = b.dataset.apply; mode = 'apply'; scope = prefScope; busyMsg = ''; render(); return; }
      if (b.dataset.ren) { rename(b.dataset.ren); return; }
      if (b.dataset.del) { remove(b.dataset.del); return; }
      const a = b.dataset.a;
      if (a === 'close') close();
      if (a === 'save') { mode = 'save'; render(); }
      if (a === 'back') { mode = 'list'; render(); }
      if (a === 'dosave') doSave();
      if (a === 'doapply') doApply();
    });
    // Menu ☰: thêm mục "Công thức" vào đầu nhóm Ảnh
    const menu = $('.m-menu-wrap:not(.m-xsheet) .m-menu');
    if (menu) {
      const h = el('h4', null, 'Công thức');
      const b1 = el('button', null, `${BOOK}<span>Công thức của tôi</span>`); b1.type = 'button'; b1.onclick = () => open('list');
      const b2 = el('button', null, `${ic('save')}<span>Lưu ảnh này thành công thức</span>`); b2.type = 'button'; b2.dataset.needImg = ''; b2.onclick = () => open('save');
      const grab = menu.querySelector('.m-grab');
      grab.after(h, b1, b2, el('div', 'm-sep'));
    }
    // Thanh chọn nhiều ảnh: nút "Công thức" áp cho các ảnh đã chọn
    const acts = $('.m-sel-acts');
    if (acts) {
      const b = el('button', null, `${BOOK}<span>Áp<br>công thức</span>`); b.type = 'button';
      b.onclick = () => open('list', null, 'sel');
      acts.insertBefore(b, acts.lastElementChild);
    }
    A.backHooks.push(() => {
      if (!sheet || sheet.hidden) return false;
      if (mode !== 'list') { mode = 'list'; render(); } else close();
      return true;
    });
  }
  window.ACM_RECIPES = { open, load, get list() { return list; }, openApply: (id) => { open('apply', id); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
