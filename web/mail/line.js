// The connection to a mail provider. This worker holds the TLS, which ends in here, and speaks IMAP and SMTP. The program behind the
// page only passes the scrambled bytes along. It gets the login for the mail and nothing else of Drive.
'use strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (s) => new TextEncoder().encode(s), words = (b) => new TextDecoder().decode(b);
const join = (...l) => { const b = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { b.set(x, at); at += x.length; } return b; };
const four = (n) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);

class Trouble extends Error { constructor(why, kind = 'line') { super(why); this.kind = kind; } }

// ---- the engine -------------------------------------------------------------------------------------------------------------

let engine = null, broken = null;
const memory = (at, n) => new Uint8Array(engine.memory.buffer, at, n);
const imports = {
  page: { complain: (at, n) => { broken = words(memory(at, n)); } },
  wasi_snapshot_preview1: {
    // If there is no randomness, there is no connection. Nothing takes its place.
    random_get(at, n) {
      try { for (let i = 0; i < n; i += 65536) crypto.getRandomValues(memory(at + i, Math.min(65536, n - i))); } catch { return 29; }
      return n < 16 || memory(at, n).some((x) => x) ? 0 : 29;
    },
    clock_time_get(_, __, at) { new DataView(engine.memory.buffer).setBigUint64(at, BigInt(Date.now()) * 1000000n, true); return 0; },
    environ_sizes_get(a, b) { const v = new DataView(engine.memory.buffer); v.setUint32(a, 0, true); v.setUint32(b, 0, true); return 0; },
    environ_get: () => 0, fd_write: () => 8, proc_exit() { throw new Error('over'); },
  },
};
const CALL = { open: 0, heard: 1, say: 2, wire: 3, begin: 4, close: 5 };
function call(what, ...parts) {
  if (broken != null) throw new Trouble('Something went wrong in Mail itself. Close it and open it again.', 'broken');
  const b = join(...parts), at = engine.room(b.length);
  memory(at, b.length).set(b);
  let how;
  try { how = engine.call(CALL[what]); } catch (e) { broken ??= String(e); return call(what); }
  const out = memory(engine.out(), engine.out_len()).slice();
  if (how) throw new Trouble(words(out));
  return out;
}

// ---- the way out ----------------------------------------------------------------------------------------------------------------

const ME = crypto.getRandomValues(new Uint8Array(16)), lines = new Map();
async function pass(what, ...parts) {
  let r;
  try { r = await fetch('/mail', { method: 'POST', body: join([what], ME, ...parts) }); } catch { throw new Trouble('The program behind this page doesn’t answer.', 'away'); }
  const b = new Uint8Array(await r.arrayBuffer());
  if (!r.ok) throw new Trouble(words(b.slice(0, 300)), 'away');
  return b;
}
let listening = false;
/** One question stays open for all connections, and is answered as soon as something came. */
async function listen() {
  if (listening) return;
  listening = true;
  try {
    while (lines.size) {
      const b = await pass(3), v = new DataView(b.buffer);
      for (let at = 0; at < b.length; ) {
        const id = v.getUint32(at), over = b[at + 4], n = v.getUint32(at + 5), l = lines.get(id);
        if (over) l?.end(new Trouble('The connection was cut.', 'cut')); else l?.came(b.subarray(at + 9, at + 9 + n));
        at += 9 + n;
      }
    }
  } catch (e) { for (const l of [...lines.values()]) l.end(e); } finally { listening = false; }
}

class Line {
  static async open(host, port, later = false) {
    const l = new Line();
    l.tls = +words(call('open', [later ? 1 : 0], text(host)));
    l.sending = Promise.resolve();
    l.got = []; l.over = null;
    try { l.id = new DataView((await pass(1, [port >> 8, port & 255], text(host))).buffer).getUint32(0); } catch (e) { call('close', four(l.tls)); throw e; }
    lines.set(l.id, l);
    listen();
    l.flush();
    return l;
  }
  /** Sends what has to go out, one after the other. */
  flush() {
    const b = call('wire', four(this.tls));
    for (let i = 0; i < b.length; i += 256 << 10) {
      const some = b.slice(i, i + (256 << 10));
      this.sending = this.sending.then(() => (this.over ? null : pass(2, four(this.id), some))).catch((e) => this.end(e));
    }
    return this.sending;
  }
  came(b) {
    if (this.over) return;
    try {
      const plain = call('heard', four(this.tls), b);
      this.flush();
      if (plain.length) { this.got.push(plain); this.wake?.(); }
    } catch (e) {
      // The provider is told why, and what went wrong here counts more than that it hangs up then.
      this.why = e;
      this.flush().finally(() => this.end(e));
    }
  }
  /** The next bytes that came, whatever they are. */
  async pull() {
    while (!this.got.length) { if (this.over) throw this.over; await new Promise((r) => (this.wake = r)); this.wake = null; }
    return this.got.shift();
  }
  say(b) {
    if (this.over) throw this.over;
    call('say', four(this.tls), typeof b === 'string' ? text(b) : b);
    return this.flush();
  }
  begin() {
    if (this.got.length) throw new Trouble('The server says too much before the connection is safe.');
    call('begin', four(this.tls));
    return this.flush();
  }
  end(why = new Trouble('The connection was closed.', 'cut')) {
    if (this.over) return;
    this.over = this.why ?? why;
    lines.delete(this.id);
    call('close', four(this.tls));
    pass(4, four(this.id)).catch(() => {});
    this.wake?.();
  }
}

const started = (async () => {
  const module = await WebAssembly.compileStreaming(fetch('/mail/engine.wasm'));
  engine = (await WebAssembly.instantiate(module, imports)).exports;
  engine._initialize?.();
  engine.start();
  return module;
})();

self.onmessage = async ({ data: m }) => {
  const module = await started;
  if (m.module) postMessage({ module });
  if (m.spike) {
    try {
      const l = await Line.open(m.spike.host, m.spike.port);
      let s = '';
      const until = async (re) => { while (!re.test(s)) s += words(await l.pull()); const x = s; s = ''; return x; };
      await until(/OK.*\r\n/);
      l.say('a1 LOGIN me secret\r\n'); await until(/a1 .*\r\n/);
      l.say('a2 FETCH 1 BODY[]\r\n'); const got = await until(/a2 .*\r\n/);
      l.end();
      postMessage({ spike: got });
    } catch (e) { postMessage({ spike: 'ERR ' + e.message }); }
  }
};
