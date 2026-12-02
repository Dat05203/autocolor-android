
// ---- Máy RAM thấp (≤ 4 GB, vd. Redmi 10 / máy thử 3 GB) ----
// Bản Windows đọc trước ảnh trước / sau trong dải và giữ 3 ảnh đã giải mã. Trên điện thoại 3–4 GB, đọc trước một file RAW
// chạy ngầm (LibRaw vài trăm MB, ~10 giây CPU) đúng lúc đang chỉnh làm app giật và máy phải dùng bộ nhớ swap.
// → Không đọc trước, giữ tối đa 2 ảnh. Kết quả chỉnh ảnh không đổi; chỉ đổi ảnh có thể chờ giải mã lại.
if ((navigator.deviceMemory || 8) <= 4) {
  schedulePrefetch = function () { clearTimeout(prefetchTimer); };
  cacheBitmap = function (id, bmp) {
    bitmapCache.delete(id); bitmapCache.set(id, bmp);
    while (bitmapCache.size > 2) {
      const [oldId, old] = bitmapCache.entries().next().value;
      bitmapCache.delete(oldId);
      if (!state.img || state.img.bitmap !== old) old.close();
    }
  };
  winLog('máy RAM thấp (' + navigator.deviceMemory + ' GB): tắt đọc trước ảnh, giữ tối đa 2 ảnh đã giải mã');
}

// ---- Cầu nối cho lớp điện thoại (mobile/app-bridge.js) ----
// Máy chủ của app Android nối đoạn này vào CUỐI /js/app.mjs khi phục vụ; file app.mjs gốc trong APK không bị sửa.
// Chỉ đưa ra ngoài các hàm sẵn có của bản gốc để "Công thức" lưu / áp thông số đúng như Sao chép / Dán thông số
// và Lưu / Mở dự án: chụp thông số (snapshotSettings), ghi preset theo tên (presetRef / presetFromRef),
// ảnh mẫu (refPng / refFromSaved), áp cho nhiều ảnh (applyToAssets).
window.__acBridge = Object.freeze({
  version: 1,
  hasImage: () => !!state.img,
  imageName: () => (state.img ? state.img.name : ''),
  assets: () => assets.map((a) => ({ id: a.id, name: a.name, current: a === currentAsset, selected: selected.has(a.id), edited: !!a.edited, missing: !!a.missing })),
  summary: (s) => settingsSummary(s, true),
  // Thư viện preset (cho ★ yêu thích / gần đây): chỉ thông tin nhận diện, nhớ theo nhóm + tên (id đổi khi thêm preset)
  library: () => library.map((x) => ({ id: x.id, name: x.name, group: x.group, section: x.section, kind: x.kind })),
  currentPreset: () => (state.preset ? { id: state.preset.id, name: state.preset.name } : null),
  selectPreset: (id) => selectPreset(id),
  // Thông số của ảnh đang xem, dạng lưu được (như trong file dự án)
  snapshot() {
    if (!state.img) return null;
    const s = snapshotSettings();
    const { preset, ref, ...rest } = s;
    const o = JSON.parse(JSON.stringify(rest));
    // phần chỉ đúng với ảnh nguồn (như assignSettings của bản gốc): nét sửa tay, điểm chấm da, vật đã xóa, nắn tay từng người
    if (o.heal) Object.assign(o.heal, { manual: [], off: [], exclude: [], include: [], picks: [] });
    if (o.body) o.body = { ...o.body, dabs: [], target: 'all', P: { all: (o.body.P || {}).all || {} } };
    if (o.erase) o.erase = { ...o.erase, items: [] };
    return {
      settings: { ...o, preset: presetRef(preset) },
      ref: ref ? { name: ref.name, png: refPng(ref), faces: ref.faces ?? null } : null,
      summary: settingsSummary(s, true),
    };
  },
  // Áp thông số đã lưu cho các ảnh trong dải (ids) – đúng đường "Dán thông số" của bản gốc
  async apply(saved, ids, keepBase) {
    if (!saved || !saved.settings) throw new Error('công thức rỗng');
    const s = { ...saved.settings, presetOwned: saved.settings.presetOwned || [] };
    s.preset = await presetFromRef(saved.settings.preset).catch(() => null);
    if (saved.settings.preset && !s.preset) throw new Error('không tìm thấy preset "' + saved.settings.preset.name + '" trong thư viện');
    s.ref = saved.ref ? await refFromSaved(saved.ref).catch(() => null) : null;
    const targets = assets.filter((a) => ids.includes(a.id) && !a.missing);
    if (!targets.length) throw new Error('chưa chọn ảnh nào');
    busy(true, `Đang áp công thức cho ${targets.length} ảnh…`);
    try { await applyToAssets(targets, s, !!keepBase); } finally { busy(false); }
    flashAssets(targets);
    return targets.length;
  },
});
