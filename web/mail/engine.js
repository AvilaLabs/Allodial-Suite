// The WebAssembly part that both workers of Mail use, each with a memory of its own. It is built from mail/ by mail/build.sh.
'use strict';

const text = (s) => new TextEncoder().encode(s), words = (b) => new TextDecoder().decode(b);
const join = (...l) => { const b = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { b.set(x, at); at += x.length; } return b; };
const four = (n) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);

/** Something went wrong. `kind` is 'line' or 'cut' if it can be tried again, 'login', 'no' if the provider refuses, or 'broken'. */
class Trouble extends Error { constructor(why, kind = 'line') { super(why); this.kind = kind; } }

const Engine = (() => {
  let engine = null, broken = null, decoded = null;
  const memory = (at, n) => new Uint8Array(engine.memory.buffer, at, n), view = () => new DataView(engine.memory.buffer);
  const imports = {
    page: {
      complain: (at, n) => { broken = words(memory(at, n)); },
      /** Old ways of writing letters, which the browser knows. -1 if it doesn't. */
      decode(name, n, at, m) {
        try { decoded = text(new TextDecoder(words(memory(name, n)).trim()).decode(memory(at, m))); return decoded.length; } catch { return -1; }
      },
      decoded(to) { memory(to, decoded.length).set(decoded); decoded = null; },
    },
    wasi_snapshot_preview1: {
      // If there is no randomness, there is no connection. Nothing takes its place.
      random_get(at, n) {
        try { for (let i = 0; i < n; i += 65536) crypto.getRandomValues(memory(at + i, Math.min(65536, n - i))); } catch { return 29; }
        return n < 16 || memory(at, n).some((x) => x) ? 0 : 29;
      },
      clock_time_get(_, __, at) { view().setBigUint64(at, BigInt(Date.now()) * 1000000n, true); return 0; },
      environ_sizes_get(a, b) { view().setUint32(a, 0, true); view().setUint32(b, 0, true); return 0; },
      environ_get: () => 0, fd_write: () => 8, proc_exit() { throw new Error('over'); },
    },
  };
  const CALL = { open: 0, heard: 1, say: 2, wire: 3, begin: 4, close: 5, answers: 6, look: 20, part: 21, show: 22, clean: 23, write: 24, name: 25, encode: 26, digest: 27, trim: 28 };
  function call(what, ...parts) {
    if (broken != null) throw new Trouble('Something went wrong in Mail itself. Close it and open it again.', 'broken');
    const n = parts.reduce((n, x) => n + x.length, 0);
    let how, out;
    try {
      let at = engine.room(n);
      for (const p of parts) { memory(at, p.length).set(p); at += p.length; }
      how = engine.call(CALL[what]);
      out = memory(engine.out(), engine.out_len()).slice();
    } catch (e) { broken ??= String(e); return call(what); }
    if (how) throw new Trouble(words(out));
    return out;
  }
  const json = (what, ...parts) => JSON.parse(words(call(what, ...parts)));
  /** Something with its length in front, for `part` and `write`. */
  const piece = (b) => { b = typeof b === 'string' ? text(b) : b; return join(four(b.length), b); };
  /** JSON, and the bytes that it points into with { at, n }. */
  function both(what, ...parts) {
    const b = call(what, ...parts), n = new DataView(b.buffer).getUint32(0);
    return [JSON.parse(words(b.subarray(4, 4 + n))), b.subarray(4 + n)];
  }
  async function start(module) {
    engine = (await WebAssembly.instantiate(module, imports)).exports;
    engine._initialize?.();
    engine.start();
  }
  return { start, call, json, piece, both, get broken() { return broken; } };
})();
