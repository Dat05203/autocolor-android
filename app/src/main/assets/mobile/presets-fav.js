// Preset yêu thích (★) và gần đây: hai nhóm ở đầu thư viện preset, chạm để áp ngay.
// Nhớ theo "nhóm|tên" (id preset đổi khi thêm / bớt preset), lưu trong localStorage của app.
// Áp preset bằng selectPreset gốc qua window.__acBridge – đúng như chạm vào ô preset trong thư viện.
(() => {
  'use strict';
  const A = window.ACM;
  if (!A) return;
  const { $, $$, el } = A;
  const B = () => window.__acBridge;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const load = (k) => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v : []; } catch { return []; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const K_FAV = 'ac.m.presetFav', K_RECENT = 'ac.m.presetRecent', MAX_RECENT = 12;
  let fav = load(K_FAV), recent = load(K_RECENT);
  let lib = [], byId = new Map(), byKey = new Map();
  const keyOf = (it) => `${it.group}|${it.name}`;
  const prettyGroup = (g) => String(g || '').replace(/^BST1_/, '').replace(/_/g, ' ');

  function refreshLib() {
    if (!B()) return;
    lib = B().library(); byId = new Map(lib.map((x) => [x.id, x])); byKey = new Map(lib.map((x) => [keyOf(x), x]));
  }
  function remember(it) {
    if (!it) return;
    const k = keyOf(it);
    recent = [k, ...recent.filter((x) => x !== k)].slice(0, MAX_RECENT); save(K_RECENT, recent);
  }
  function toggleFav(it) {
    const k = keyOf(it);
    fav = fav.includes(k) ? fav.filter((x) => x !== k) : [k, ...fav]; save(K_FAV, fav);
    decorate(); renderTop();
  }

  // ★ trên từng ô preset của thư viện gốc
  function decorate() {
    for (const t of $$('#libList .tile')) {
      const it = byId.get(+t.dataset.id); if (!it) continue;
      let s = t.querySelector('.m-fav');
      if (!s) { s = el('span', 'm-fav', '★'); s.setAttribute('role', 'button'); s.setAttribute('aria-label', 'Yêu thích'); t.appendChild(s); }
      s.classList.toggle('on', fav.includes(keyOf(it)));
    }
  }
  // Hai nhóm ở đầu danh sách (ẩn khi đang tìm kiếm)
  function renderTop() {
    const list = $('#libList'); if (!list || !lib.length) return;
    let box = list.querySelector(':scope > .m-favsec');
    if (!box) { box = el('div', 'm-favsec'); list.prepend(box); }
    const q = ($('#search')?.value || '').trim();
    const cur = B()?.currentPreset();
    const row = (title, keys, empty) => {
      const items = keys.map((k) => byKey.get(k)).filter(Boolean);
      return `<div class="m-fav-h">${title} <small>${items.length || ''}</small></div>` + (items.length
        ? `<div class="m-fav-row">${items.map((it) => `<button type="button" class="m-fav-chip${cur && cur.id === it.id ? ' on' : ''}" data-pid="${it.id}"><b>${esc(it.name)}</b><small>${esc(prettyGroup(it.group))}</small></button>`).join('')}</div>`
        : `<div class="m-fav-empty">${empty}</div>`);
    };
    box.hidden = !!q || (!fav.length && !recent.length);
    box.innerHTML = row('★ Hay dùng', fav, 'Chạm ★ trên ô preset để ghim vào đây.') + (recent.length ? row('Gần đây', recent, '') : '');
  }

  function build() {
    const list = $('#libList'); if (!list) return;
    let busy = false;
    const sync = () => { if (busy) return; busy = true; try { if (!lib.length || lib.length !== (B()?.library().length || 0)) refreshLib(); decorate(); if (!list.querySelector(':scope > .m-favsec')) renderTop(); } finally { busy = false; } };
    new MutationObserver(() => setTimeout(sync, 0)).observe(list, { childList: true, subtree: true });
    // chạm ★: bật / tắt yêu thích (không áp preset); chạm ô preset: ghi vào "Gần đây"
    list.addEventListener('click', (e) => {
      const star = e.target.closest('.m-fav');
      if (star) { e.stopPropagation(); e.preventDefault(); const it = byId.get(+star.closest('.tile').dataset.id); if (it) toggleFav(it); return; }
      const chip = e.target.closest('.m-fav-chip');
      if (chip) { const it = byId.get(+chip.dataset.pid); if (it) { remember(it); B().selectPreset(it.id).then(() => { decorate(); renderTop(); }); } return; }
      const tile = e.target.closest('.tile');
      if (tile) { remember(byId.get(+tile.dataset.id)); setTimeout(renderTop, 600); }
    }, true);
    $('#search')?.addEventListener('input', () => setTimeout(renderTop, 200));
    const lc = $('#libCount'); if (lc) new MutationObserver(() => { refreshLib(); renderTop(); decorate(); }).observe(lc, { childList: true, characterData: true, subtree: true });
    setTimeout(sync, 500);
  }
  window.ACM_FAV = { get fav() { return fav.slice(); }, get recent() { return recent.slice(); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
