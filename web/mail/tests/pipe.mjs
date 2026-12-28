// Does in Node what the local program does for the page, and runs the workers of Mail without a browser. Only this computer is reached.
import net from 'node:net';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
export const MAIL = join(dirname(fileURLToPath(import.meta.url)), '..');
const engine = `${MAIL}/${process.env.SHIPPED ? 'engine.wasm' : 'engine-tried.wasm'}`;
if (!existsSync(engine)) { console.log('mail/build.sh tried has to run first'); process.exit(1); }

/** Answers what comes to /mail. `ports` says where the ports of a provider really are, as those below 1024 aren't for tests. */
export function pipe(ports = {}) {
  const lines = new Map(), windows = new Map();
  let n = 0;
  const news = (w) => { let x = windows.get(w); if (!x) windows.set(w, (x = { all: [], bell: null })); return x; };
  const add = (w, id, over, b = Buffer.alloc(0)) => { const h = Buffer.alloc(9), x = news(w); h.writeUInt32BE(id); h[4] = over; h.writeUInt32BE(b.length, 5); x.all.push(h, b); x.bell?.(); };
  const f = async (b) => {
    b = Buffer.from(b);
    const what = b[0], w = b.subarray(1, 17).toString('hex'), rest = b.subarray(17), id = rest.length >= 4 ? rest.readUInt32BE() : 0;
    if (what === 1) {
      const port = rest.readUInt16BE(), host = rest.subarray(2).toString();
      if (host !== 'localhost' || f.off) throw new Error(f.off ? 'The server can’t be reached.' : `${host} wasn’t found.`);
      const s = net.connect(ports[port] ?? port, '127.0.0.1');
      await new Promise((ok, no) => { s.on('connect', ok); s.on('error', () => no(new Error('The server can’t be reached.'))); });
      const i = ++n;
      lines.set(i, s);
      s.on('data', (d) => { f.bytes += d.length; const k = f.pieces || d.length; for (let a = 0; a < d.length; a += k) add(w, i, 0, d.subarray(a, a + k)); }); s.on('close', () => { if (lines.delete(i)) add(w, i, 1); });
      const o = Buffer.alloc(4);
      o.writeUInt32BE(i);
      return o;
    }
    if (what === 2) { if (!lines.has(id)) throw new Error('This connection is over.'); lines.get(id).write(rest.subarray(4)); return Buffer.alloc(0); }
    if (what === 3) { const x = news(w); if (!x.all.length) await new Promise((r) => { const t = setTimeout(r, 2000); x.bell = () => { clearTimeout(t); setTimeout(r, 1); }; }); x.bell = null; return Buffer.concat(x.all.splice(0)); }
    if (what === 4) { const s = lines.get(id); lines.delete(id); s?.destroy(); return Buffer.alloc(0); }
    throw new Error('odd');
  };
  f.bytes = 0;
  /** As if the network was gone. */
  f.cut = () => { for (const s of lines.values()) s.destroy(); };
  f.stop = () => { for (const s of lines.values()) s.destroy(); lines.clear(); for (const x of windows.values()) x.bell?.(); };
  return f;
}

/** One of the workers, with the few things of a browser that it needs. */
export function worker(name, way) {
  const hear = [];
  const self = { TextEncoder, TextDecoder, WebAssembly, crypto, setTimeout, clearTimeout, setInterval, clearInterval, Blob, Response, CompressionStream, DecompressionStream, btoa, atob, Date, console, Uint8Array, ArrayBuffer, DataView, Error, RangeError,
    fetch: async (url, o) => {
      if (url === 'engine.wasm') return new Response(readFileSync(engine), { headers: { 'content-type': 'application/wasm' } });
      if (url !== '/mail' || !way) throw new Error('nothing else can be fetched');
      try { return new Response(await way(o.body)); } catch (e) { return new Response(e.message, { status: 409 }); }
    },
    postMessage: (m) => { m = m.module ? m : structuredClone(m); setImmediate(() => hear.forEach((f) => f({ data: m }))); } };
  self.self = self;
  const box = vm.createContext(self), load = (n) => vm.runInContext(readFileSync(`${MAIL}/${n}`, 'utf8'), box, { filename: n });
  self.importScripts = (...l) => l.forEach(load);
  load(name);
  return { addEventListener: (what, f) => what === 'message' && hear.push(f), postMessage: (m) => setImmediate(() => self.onmessage({ data: m })), terminate() { hear.length = 0; self.onmessage = () => {}; } };
}
