// "Nơi lưu phiên": chọn thư mục lưu dự án + phiên làm việc, bật / tắt tự lưu. Phần ghi file: ProjectStore.kt (/api/session).
(() => {
  'use strict';
  const A = window.ACM; if (!A) return;
  const { $, el, ic, press } = A;
  const f0 = window.fetch;
  let S = { folder: null, reachable: true, autosave: true }, sheet, first = true;
  const load = () => f0('/api/session').then((r) => r.json()).then((j) => { S = j; }).catch(() => {});
  const loaded = load();
  const edited = () => !!window.__acBridge?.assets().some((a) => a.edited);
  function msg(s) { const t = $('#toast'); if (!t) return; t.textContent = ''; t.appendChild(el('span')).textContent = s; t.hidden = false; clearTimeout(msg.t); msg.t = setTimeout(() => (t.hidden = true), 6000); }

  window.fetch = async (input, init) => {
    const u = typeof input === 'string' ? input : '';
    if (u.startsWith('/api/project?name=')) {
      const auto = u.endsWith('=__autosave');
      if (auto && !init && first) { first = false; await loaded; if (!S.autosave) return new Response('{}', { status: 404 }); } // tắt tự lưu: không hỏi khôi phục phiên cũ lúc mở app
      const r = await f0(input, init);
      if (init && r.ok && !auto) r.clone().json().then((j) => { if (j.warn) setTimeout(() => msg(j.warn), 1200); }).catch(() => {});
      return r;
    }
    return f0(input, init);
  };

  function render() {
    const b = sheet.querySelector('.m-x-body');
    b.innerHTML = `<div class="m-x-row"><h3>Nơi lưu phiên</h3></div>
      <h4>Thư mục</h4><div class="m-ss-dir">${ic('folder')}<b></b></div>
      <p class="m-x-note">${S.folder ? (S.reachable ? 'Dự án và phiên làm việc nằm trong thư mục này, còn nguyên khi gỡ app.' : 'Không mở được thư mục này (đã xóa, đổi tên hoặc rút thẻ nhớ). App đang lưu tạm bên trong app.') : 'Đang lưu trong bộ nhớ riêng của app. Gỡ app là mất.'}</p>
      <div class="m-mk-row"><button type="button" data-a="pick">${S.folder ? 'Đổi thư mục' : 'Chọn thư mục'}</button>${S.folder ? '<button type="button" data-a="open">Mở thư mục</button><button type="button" data-a="reset">Về mặc định</button>' : ''}</div>
      <h4>Tự lưu</h4>
      <div class="m-x-row"><span>Tự lưu khi có thay đổi</span><label class="switch"><input type="checkbox" data-a="auto" aria-label="Tự lưu" ${S.autosave ? 'checked' : ''}><span></span></label></div>
      <p class="m-x-note">${S.autosave ? 'App lưu phiên vài giây một lần và hỏi khôi phục khi mở lại.' : 'Phiên chỉ được lưu khi bạn bấm Lưu dự án. Thoát app hoặc app bị tắt là mất phần chưa lưu.'}</p>
      <div class="m-mk-row"><button type="button" data-a="save" ${document.body.classList.contains('m-has-img') ? '' : 'disabled'}>Lưu dự án ngay</button></div>`;
    b.classList.toggle('m-ss-bad', !!S.folder && !S.reachable);
    b.querySelector('.m-ss-dir b').textContent = S.folder || 'Trong app (mặc định)';
    const m = $('#mSess'); if (m) m.textContent = S.folder ? S.folder.split('/').pop() : 'Trong app';
  }
  const post = (q) => f0('/api/session?' + q, { method: 'POST' }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; });
  async function open() { A.openMenu(false); await load(); render(); sheet.hidden = false; }
  const close = () => { sheet.hidden = true; };
  // Kotlin gọi lại sau khi chọn thư mục
  window.__acFolder = async (r) => { await load(); if (sheet) render(); if (r.error) msg('Không dùng được thư mục: ' + r.error); else if (r.ok) msg(r.copied ? `Đã chép ${r.copied} dự án sang thư mục mới.` : 'Đã đổi nơi lưu phiên.'); };

  function build() {
    const menu = $('.m-menu-wrap:not(.m-xsheet) .m-menu'), after = menu && menu.querySelector('[data-p="btnProjSave"]'); if (!after) return;
    const b = el('button', null, `${ic('pin')}<span>Nơi lưu phiên</span><small id="mSess"></small>`); b.type = 'button'; b.onclick = open; after.after(b);
    sheet = el('div', 'm-menu-wrap m-xsheet', '<div class="m-scrim"></div><div class="m-menu"><div class="m-grab"></div><div class="m-x-body"></div><div class="m-x-acts"><button type="button" data-a="done" class="pri">Xong</button></div></div>');
    sheet.hidden = true; document.body.appendChild(sheet); loaded.then(render);
    sheet.addEventListener('click', async (e) => {
      if (e.target.classList.contains('m-scrim')) return close();
      const t = e.target.closest('button'), a = t && t.dataset.a; if (!a) return;
      try {
        if (a === 'done') close();
        else if (a === 'pick') await post('pick=1');
        else if (a === 'open') await f0('/api/project?open=1');
        else if (a === 'save') { close(); press('btnProjSave'); }
        else if (a === 'reset') { S = await post('reset=1'); render(); msg('Đã về lưu trong app. File trong thư mục cũ vẫn còn nguyên.'); }
      } catch (x) { msg(x.message); }
    });
    sheet.addEventListener('change', async (e) => { if (e.target.dataset.a !== 'auto') return; try { S = await post('autosave=' + (e.target.checked ? 1 : 0)); } catch (x) { msg(x.message); } render(); });
    A.backHooks.push(() => { if (sheet.hidden) return false; close(); return true; });
    // Tắt tự lưu: bấm Back 2 lần mới thoát khi còn ảnh đã chỉnh; và sửa câu "đã được tự động lưu" ở hộp Mở dự án của bản gốc
    const back = window.__acBack; let t0 = 0;
    window.__acBack = () => { if (back()) return true; if (S.autosave || !edited() || Date.now() - t0 < 3000) return false; t0 = Date.now(); msg('Phiên chưa được lưu. Bấm Back lần nữa để thoát.'); return true; };
    new MutationObserver((ms) => { if (S.autosave) return; for (const m of ms) for (const n of m.addedNodes) { const p = n.classList?.contains('modal-wrap') && n.querySelector('p'); if (p && p.textContent.includes('đã được tự động lưu')) p.textContent = 'Các ảnh đang mở sẽ được thay bằng dự án bạn chọn. Tự lưu đang tắt: phần chưa bấm Lưu dự án sẽ mất.'; } }).observe(document.body, { childList: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
