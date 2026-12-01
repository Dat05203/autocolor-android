// Chạy một đoạn JS trong WebView của app qua DevTools (cần: adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>)
// node tools/cdp-eval.mjs <file.js | "biểu thức">     – kết quả in ra dạng JSON
import fs from 'node:fs';

const arg = process.argv[2] || 'document.title';
const expr = fs.existsSync(arg) ? fs.readFileSync(arg, 'utf8') : arg;
const port = process.env.CDP_PORT || 9333;
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = pages.find((p) => p.type === 'page');
if (!page) { console.error('không thấy trang'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0;
const call = (method, params = {}) => new Promise((resolve) => {
  const my = ++id;
  const on = (ev) => { const m = JSON.parse(ev.data); if (m.id === my) { ws.removeEventListener('message', on); resolve(m); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: my, method, params }));
});
const r = await call('Runtime.evaluate', { expression: `(async () => { ${expr.includes('return') ? expr : 'return (' + expr + ')'} })()`, awaitPromise: true, returnByValue: true, timeout: 300000 });
if (r.result?.exceptionDetails) console.log('LỖI:', JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails));
else console.log(JSON.stringify(r.result?.result?.value, null, 2));
ws.close();
