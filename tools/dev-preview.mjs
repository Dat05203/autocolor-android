// Xem trước giao diện điện thoại trên máy tính (không cần Android): node tools/dev-preview.mjs
// Phục vụ giao diện gốc (sea/assets/public) + lớp mobile, API chỉ giả lập tối thiểu (thư viện preset rỗng, không giải mã RAW).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AC = process.env.AUTOCOLOR_ROOT || 'C:/Tool AFF/autocolor';
const PUBLIC = path.join(AC, 'sea', 'assets', 'public');
const MOBILE = path.join(HERE, '..', 'app', 'src', 'main', 'assets', 'mobile');
const MODELS = path.join(AC, 'app', 'vendor', 'models');
const PORT = Number(process.env.PORT) || 5179;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8' };

function inject(html) {
  html = html.replace('<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">');
  const tag = '<link rel="stylesheet" href="style.css">';
  return html.replace(tag, tag + (process.env.RAM_MB ? `\n<script>window.__acRamMb=${Number(process.env.RAM_MB)}</script>` : '') + '\n<link rel="stylesheet" href="/mobile/mobile.css">\n<script src="/mobile/mobile.js"></script>\n<script src="/mobile/export-ui.js"></script>\n<script src="/mobile/ai-suggest.js"></script>\n<script src="/mobile/recipes.js"></script>\n<script src="/mobile/presets-fav.js"></script>\n<script src="/mobile/mask.js"></script>\n<script src="/mobile/session.js"></script>');
}
const json = (res, code, v) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); };

http.createServer((req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin'); res.setHeader('Cache-Control', 'no-store');
  const u = new URL(req.url, 'http://localhost'), p = decodeURIComponent(u.pathname);
  if (p === '/api/library') return json(res, 200, []);
  if (p === '/api/ping') return json(res, 200, { app: 'AutoColor' });
  if (p === '/api/projects') return json(res, 200, []);
  if (p === '/api/project' && req.method === 'POST') { req.resume(); return json(res, 200, { ok: true, file: 'mock' }); }
  if (p === '/api/project') return json(res, 404, { error: 'không có dự án' });
  if (p === '/api/output') return json(res, 200, { dir: 'Pictures/AutoColor', isDefault: true });
  if (p === '/api/faces') return json(res, 200, { faces: null });
  if (p === '/api/log' || p === '/api/bye') { req.resume(); return json(res, 200, { ok: true }); }
  if (p === '/api/session') return json(res, 200, { folder: null, reachable: true, autosave: u.searchParams.get('autosave') !== '0' });
  if (p === '/api/inbox') return json(res, 200, []);
  // Công thức: lưu trong thư mục tạm (giống /api/recipes, /api/recipe của app Android)
  const RDIR = path.join(os.tmpdir(), 'autocolor-preview-recipes'); fs.mkdirSync(RDIR, { recursive: true });
  const rid = (s) => (/^[a-z0-9-]{1,40}$/.test(s || '') ? s : null);
  if (p === '/api/recipes') {
    const list = fs.readdirSync(RDIR).filter((f) => f.endsWith('.json')).map((f) => { try { const j = JSON.parse(fs.readFileSync(path.join(RDIR, f), 'utf8')); delete j.settings; delete j.ref; return j; } catch { return null; } }).filter(Boolean);
    return json(res, 200, list.sort((a, b) => (b.created || 0) - (a.created || 0)));
  }
  if (p === '/api/recipe') {
    const id = rid(u.searchParams.get('id'));
    if (req.method === 'POST' && u.searchParams.get('delete') === '1') { if (id) fs.rmSync(path.join(RDIR, id + '.json'), { force: true }); return json(res, 200, { ok: true }); }
    if (req.method === 'POST') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { const j = JSON.parse(b); if (!rid(j.id)) throw new Error('id'); fs.writeFileSync(path.join(RDIR, j.id + '.json'), b); json(res, 200, { ok: true }); } catch (e) { json(res, 400, { error: String(e.message) }); } }); return; }
    if (!id || !fs.existsSync(path.join(RDIR, id + '.json'))) return json(res, 404, { error: 'không có công thức' });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end(fs.readFileSync(path.join(RDIR, id + '.json')));
  }
  if (p === '/api/share' && req.method === 'POST') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { console.log('chia sẻ:', b); json(res, 200, { ok: true }); }); return; }
  if (p === '/api/save' && req.method === 'POST') { // giả lập lưu: ghi vào thư mục tạm để kiểm tra ảnh xuất
    const ext = { png: '.png', tif: '.tif' }[u.searchParams.get('ext')] || '.jpg', name = (u.searchParams.get('name') || 'anh').replace(/[\\/:*?"<>|]/g, '_') + ext;
    const dir = path.join(os.tmpdir(), 'autocolor-preview-out'); fs.mkdirSync(dir, { recursive: true });
    const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => { const buf = Buffer.concat(chunks); fs.writeFileSync(path.join(dir, name), buf); console.log('đã lưu', path.join(dir, name), buf.length); json(res, 200, { ok: true, file: 'Pictures/AutoColor/' + name, folder: 'Pictures/AutoColor', size: buf.length, uri: 'mock://' + name }); });
    return;
  }
  if (p.startsWith('/api/')) return json(res, 404, { error: 'chỉ có trên điện thoại' });
  let file;
  if (p.startsWith('/mobile/')) file = path.join(MOBILE, path.basename(p));
  else if (p === '/js/exporter.mjs') file = path.join(MOBILE, 'exporter.mjs'); // lớp bọc bộ xuất (bản gốc ở /js/exporter.orig.mjs)
  else if (p === '/js/gl.mjs') file = path.join(MOBILE, 'gl-mask.mjs');
  else if (p === '/js/gl.orig.mjs') file = path.join(PUBLIC, 'js', 'gl.mjs');
  else if (p === '/vendor/mediapipe/vision_bundle.mjs') file = path.join(MOBILE, 'mp-vision.mjs');
  else if (p === '/vendor/mediapipe/vision_bundle.orig.mjs') file = path.join(PUBLIC, 'vendor', 'mediapipe', 'vision_bundle.mjs');
  else if (p === '/js/exporter.orig.mjs') file = path.join(PUBLIC, 'js', 'exporter.mjs');
  else if (p.startsWith('/models/')) file = path.join(MODELS, path.basename(p));
  else if (p === '/js/app.mjs') { // app.mjs gốc + cầu nối cho "Công thức" (giống máy chủ Android)
    const src = fs.readFileSync(path.join(PUBLIC, 'js', 'app.mjs'), 'utf8') + '\n' + fs.readFileSync(path.join(MOBILE, 'app-bridge.js'), 'utf8');
    res.writeHead(200, { 'Content-Type': MIME['.mjs'] }); return res.end(src);
  }
  else file = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
  if (!file.startsWith(PUBLIC) && !file.startsWith(MOBILE) && !file.startsWith(MODELS)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(ext === '.html' && path.basename(file) === 'index.html' ? inject(data.toString('utf8')) : data);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Xem trước giao diện điện thoại: http://localhost:${PORT}`));
