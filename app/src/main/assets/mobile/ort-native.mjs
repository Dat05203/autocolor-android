// Thay cho onnxruntime-web (/vendor/ort/ort.webgpu.min.mjs) trên điện thoại: cùng phần API mà mã gốc dùng
// (InferenceSession.create / run / inputNames / outputNames, Tensor, env) nhưng chạy bằng ONNX Runtime gốc của Android
// qua máy chủ cục bộ (/api/ort/*): nhiều luồng, không bị giới hạn bộ nhớ WASM.
// Model không có trong danh sách của máy chủ, hoặc máy chủ báo lỗi → dùng lại onnxruntime-web gốc (ort.webgpu.orig.mjs).
let orig = null;
const loadOrig = () => (orig ||= import('./ort.webgpu.orig.mjs').then((m) => { Object.assign(m.env.wasm, env.wasm); return m; }));

export const env = { wasm: {}, webgpu: {}, logLevel: 'warning', native: true };

const CTOR = { float32: Float32Array, int64: BigInt64Array, int32: Int32Array, uint8: Uint8Array, bool: Uint8Array };
export class Tensor {
  constructor(type, data, dims) {
    if (typeof type !== 'string') { dims = data; data = type; type = data instanceof BigInt64Array ? 'int64' : 'float32'; } // new Tensor(data, dims)
    this.type = type; this.data = data; this.dims = Array.from(dims || [data.length]); this.size = data.length;
  }
  dispose() {}
}

function pack(feeds) {
  const metas = [], parts = []; let off = 0;
  for (const [name, t] of Object.entries(feeds)) {
    const bytes = new Uint8Array(t.data.buffer, t.data.byteOffset, t.data.byteLength);
    metas.push({ name, type: t.type, dims: t.dims, offset: off, length: bytes.byteLength });
    parts.push(bytes); off += bytes.byteLength;
  }
  const head = new TextEncoder().encode(JSON.stringify({ tensors: metas }));
  const out = new Uint8Array(4 + head.length + off);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4); let p = 4 + head.length;
  for (const b of parts) { out.set(b, p); p += b.byteLength; }
  return out;
}
function unpack(buf) {
  const dv = new DataView(buf), hl = dv.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const base = 4 + hl, out = {};
  for (const m of head.tensors) {
    const C = CTOR[m.type] || Float32Array;
    const data = new C(buf.slice(base + m.offset, base + m.offset + m.length)); // chép ra để căn hàng
    out[m.name] = new Tensor(m.type, data, m.dims);
  }
  return out;
}

class NativeSession {
  constructor(url, info) { this.url = url; this.inputNames = info.inputNames; this.outputNames = info.outputNames; this.native = true; }
  async run(feeds) {
    const r = await fetch('/api/ort/run?model=' + encodeURIComponent(this.url), { method: 'POST', body: pack(feeds) });
    if (!r.ok) { let e = ''; try { e = (await r.json()).error; } catch {} throw new Error('ONNX Runtime (Android): ' + (e || r.status)); }
    return unpack(await r.arrayBuffer());
  }
  async release() {}
}

export const InferenceSession = {
  async create(model, opts) {
    const url = typeof model === 'string' ? new URL(model, location.href).pathname : null;
    if (url) {
      try {
        const r = await fetch('/api/ort/info?model=' + encodeURIComponent(url));
        if (r.ok) return new NativeSession(url, await r.json());
        console.warn('ORT gốc không nhận model', url, r.status);
      } catch (e) { console.warn('ORT gốc lỗi, dùng onnxruntime-web', e); }
    }
    const m = await loadOrig();
    return m.InferenceSession.create(model, opts);
  },
};
export default { env, Tensor, InferenceSession };
