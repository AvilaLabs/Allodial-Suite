// The worker of a meeting. It has the connection and the keys, and turns sound and pictures into bytes and back. So a page that is busy for a
// moment never holds up a voice.
'use strict';
importScripts('line.js');

const VOICE = 0, SMALL = 1, BIG = 2, SCREEN = 3, WHOLE = 1, SPARE = 2;
const NAMES = { 1: 'vp8', 2: 'avc1.42e01f' };
let line = null, ear = null, muted = true, chip = false;
const eyes = new Map(), films = new Map(), told = { late: 0 };

// ---- the voice ----

let voice = null, seq = 0;
function speaks() {
  const e = new AudioEncoder({
    error: () => { voice = null; },
    output: (c) => {
      seq++;
      if (muted || c.byteLength < 3) return; // nobody says anything, so nothing is sent
      const b = new Uint8Array(5 + c.byteLength); new DataView(b.buffer).setUint32(1, seq); c.copyTo(b.subarray(5));
      line.send(VOICE, 0, b);
    },
  });
  const config = { codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 32000 };
  try { e.configure({ ...config, opus: { frameDuration: 20000, application: 'voip', signal: 'voice', usedtx: true } }); } catch { e.configure(config); }
  return e;
}
function mouth(port) {
  let time = 0;
  port.onmessage = ({ data }) => {
    if (!line) return;
    voice ??= speaks();
    if (muted && voice.encodeQueueSize === 0 && !told.muted) told.muted = true;
    voice.encode(new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: data.length, numberOfChannels: 1, timestamp: time, data }));
    time += data.length / 0.048;
  };
}
const ears = new Map();
function hears(seat, b) {
  let e = ears.get(seat);
  if (!e || e.decoder.state === 'closed') {
    const seqs = [];
    e = { seqs, time: 0, decoder: new AudioDecoder({ error: () => {}, output: (d) => {
      const f = new Float32Array(d.numberOfFrames); d.copyTo(f, { planeIndex: 0, format: 'f32-planar' }); d.close();
      ear?.postMessage({ seat, seq: seqs.shift(), f }, [f.buffer]);
    } }) };
    e.decoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1 });
    ears.set(seat, e);
  }
  e.seqs.push(new DataView(b.buffer, b.byteOffset).getUint32(1));
  e.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: (e.time += 20000), data: b.subarray(5) }));
}

// ---- pictures that go out ----

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
/** One size of one picture. It is made only while somebody wants it, but for the small one, which is always ready. */
class Film {
  constructor(stream, wide, each, bits) { Object.assign(this, { stream, wide, each, most: bits, bits, due: 0, key: true, on: false, is: '', spare: true }); this.codec = 1; }
  async config(f) {
    const w = even(Math.min(this.wide, f.displayWidth)), h = even(w * f.displayHeight / f.displayWidth);
    const c = { codec: NAMES[this.codec], width: w, height: h, bitrate: Math.round(this.bits), framerate: this.each, latencyMode: 'realtime', hardwareAcceleration: this.codec === 2 ? 'prefer-hardware' : 'no-preference', ...(this.codec === 2 && { avc: { format: 'annexb' } }) };
    const layers = { ...c, scalabilityMode: 'L1T2' };
    if (this.spare && !(await VideoEncoder.isConfigSupported(layers).then((r) => r.supported, () => false))) this.spare = false;
    return this.spare ? layers : c;
  }
  async take(f, now) {
    if (!this.on || now < this.due - 500 / this.each || this.busy) return;
    this.due = Math.max(this.due, now - 1000 / this.each) + 1000 / this.each;
    if (this.encoder?.encodeQueueSize > 2) return;
    const codec = this.stream !== SCREEN && chip && [...line.people.values()].every((p) => p.state.chip) ? 2 : 1;
    if (codec !== this.codec) { this.codec = codec; this.is = ''; }
    const is = `${this.codec} ${f.displayWidth} ${f.displayHeight} ${Math.round(this.bits / 5e4)}`;
    if (!this.encoder || this.encoder.state === 'closed') {
      this.is = '';
      this.encoder = new VideoEncoder({ error: (e) => { console.warn(e.message); if (this.codec === 2) chip = false; }, output: (c, meta) => {
        const b = new Uint8Array(1 + c.byteLength), first = c.type === 'key'; b[0] = this.now; c.copyTo(b.subarray(1));
        line.send(this.stream, first ? WHOLE : meta?.svc?.temporalLayerId ? SPARE : 0, b);
      } });
    }
    if (is !== this.is) {
      const g = f.clone(); this.busy = true;
      try { const c = await this.config(g); if (this.is.split(' ').slice(0, 3).join() !== is.split(' ').slice(0, 3).join()) this.key = true; this.encoder.configure(c); this.is = is; this.now = this.codec; } catch (e) { console.warn(e.message); this.encoder = null; g.close(); return; } finally { this.busy = false; }
      f = g; this.encoder.encode(f, { keyFrame: this.key }); g.close(); this.key = false; return;
    }
    this.encoder.encode(f, { keyFrame: this.key }); this.key = false;
  }
  end() { if (this.encoder && this.encoder.state !== 'closed') this.encoder.close(); this.encoder = null; this.is = ''; this.key = true; }
}
films.set(SMALL, new Film(SMALL, 320, 15, 150000)); films.set(BIG, new Film(BIG, 1280, 30, 1500000)); films.set(SCREEN, new Film(SCREEN, 1920, 10, 1800000));
films.get(SMALL).on = true;

function camera(f) { const now = performance.now(); if (line?.seat != null) { films.get(SMALL).take(f, now); films.get(BIG).take(f, now); } setTimeout(() => f.close()); }
function screen(f) { if (line?.seat != null) films.get(SCREEN).take(f, performance.now()); setTimeout(() => f.close()); }
async function reads(from, to) { const r = from.getReader(); for (;;) { const { value, done } = await r.read(); if (done) return; to(value); } }

/** On a slow line the large pictures get worse. The voice always goes on. */
setInterval(() => { if (line) for (const s of [BIG, SCREEN]) films.get(s).bits = films.get(s).most * line.share; }, 250);

// ---- pictures that come ----

/** One picture of one person, on a canvas of the page. */
class Eye {
  constructor(seat, stream, canvas) { Object.assign(this, { seat, stream, canvas, pen: canvas.getContext('2d', { desynchronized: true }), time: 0, count: 0, last: 0, longest: 0 }); }
  take(flags, b) {
    const codec = b[0], key = !!(flags & WHOLE);
    if (!NAMES[codec]) return;
    if (!this.decoder || this.decoder.state === 'closed' || codec !== this.codec) {
      if (!key) return this.ask();
      this.end();
      this.decoder = new VideoDecoder({ error: () => this.ask(), output: (f) => this.show(f) });
      this.decoder.configure({ codec: NAMES[codec], optimizeForLatency: true }); this.codec = codec;
    }
    if (this.decoder.decodeQueueSize > 8 && !key) { this.late = true; return this.ask(); }
    if (this.late && !key) return this.ask();
    if (flags & SPARE && this.decoder.decodeQueueSize > 3) return;
    this.late = false;
    this.decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: (this.time += 33000), data: b.subarray(1) }));
  }
  ask() { const now = performance.now(); if (now > (this.asked || 0) + 1000) { this.asked = now; line.whole(this.seat, this.stream); } }
  show(f) {
    const { canvas: c } = this, w = f.displayWidth, h = f.displayHeight, now = performance.now();
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.pen.drawImage(f, 0, 0, w, h); f.close();
    if (!this.count++) postMessage({ seen: [this.seat, this.stream, w / h] });
    if (this.last) this.longest = Math.max(this.longest, now - this.last);
    this.last = now;
  }
  end() { if (this.decoder && this.decoder.state !== 'closed') this.decoder.close(); this.decoder = null; }
}
const key = (seat, stream) => seat * 8 + stream;

// ---- the page ----

function tell() {
  const people = [...line.people].map(([seat, p]) => ({ seat, name: p.name, away: p.away, ...p.state }));
  for (const s of ears.keys()) if (!line.people.has(s)) { const e = ears.get(s); if (e.decoder.state !== 'closed') e.decoder.close(); ears.delete(s); ear?.postMessage({ gone: s }); }
  postMessage({ state: { seat: line.seat, number: line.number, open: line.open, leads: line.leads, free: line.free, thin: !!line.thin, lost: !!line.lost, name: line.name, ...line.mine, people, waiting: [...line.waiting].filter(([, w]) => !w.in).map(([n, w]) => ({ n, name: w.name })) } });
}
const does = {
  async start({ url, link, lead, name, least }) {
    const ask = await Meet.engine(await (await fetch(new URL('engine.wasm', location.href))).arrayBuffer());
    chip = await VideoEncoder.isConfigSupported({ codec: NAMES[2], width: 1280, height: 720, bitrate: 1.5e6, framerate: 30, hardwareAcceleration: 'prefer-hardware' }).then((r) => r.supported, () => false);
    const reads = await VideoDecoder.isConfigSupported({ codec: NAMES[2] }).then((r) => r.supported, () => false);
    line = new Meet.Line({ ask, url, link, lead, name, least, kept: (n) => postMessage({ kept: n }), on: {
      changed: tell, chat: (seat, text) => postMessage({ chat: [seat, text] }), over: (why) => { for (const f of films.values()) f.end(); postMessage({ over: why }); },
      frame: (seat, stream, flags, b) => (stream === VOICE ? hears(seat, b) : eyes.get(key(seat, stream))?.take(flags, b)),
      send: (stream, how) => { const f = films.get(stream); if (!f) return; if (how === 2) f.key = true; else if (stream !== SMALL) { f.on = how === 1; if (!f.on) f.end(); } },
    } });
    line.mine.chip = reads;
  },
  mouth, ear: (port) => { ear = port; port.onmessage = ({ data }) => postMessage(data); },
  camera: (r) => reads(r, camera), screen: (r) => reads(r, screen), cameraFrame: camera, screenFrame: screen,
  mute: (yes) => { muted = yes; line?.set({ mic: !yes }); },
  set: (what) => line?.set(what),
  canvas: ([seat, stream, canvas]) => { const k = key(seat, stream); eyes.get(k)?.end(); if (canvas) eyes.set(k, new Eye(seat, stream, canvas)); else eyes.delete(k); },
  want: (pairs) => line?.want(pairs),
  call: ([what, ...args]) => line?.[what](...args),
  numbers: () => postMessage({ numbers: [...eyes.values()].map((e) => { const r = [e.seat, e.stream, e.count, Math.round(e.longest), e.canvas.width]; e.count = 1; e.longest = 0; return r; }), sends: [...films.values()].map((f) => [f.stream, f.on, Math.round(f.bits)]) }),
};
// What the page wants before the keys are there waits for them.
let begun = null;
onmessage = ({ data }) => { for (const [k, v] of Object.entries(data)) (k === 'start' ? (begun = does.start(v)) : /mute|set|call|want|numbers/.test(k) ? Promise.resolve(begun).then(() => does[k](v)) : Promise.resolve(does[k](v))).catch((e) => postMessage({ failed: `${k}: ${e.message}` })); };
