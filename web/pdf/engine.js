// Draws pages and reads their words, in a worker if the browser allows one, so that typing and scrolling never wait for it.
// Without one the same code runs in the page and rests every few milliseconds.
'use strict';

(() => {
const { Trouble, Doc, Run, Painter, place, canvas, context, Ref, Dict } = Pdf;
const here = typeof document !== 'undefined' ? document.currentScript?.src : null;

const line = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null, waiting = [];
if (line) line.port1.onmessage = () => waiting.shift()?.();
if (line?.port1.unref) { line.port1.unref(); line.port2.unref(); }
/** Lets everything else go first. */
const rest = () => new Promise((ok) => { if (!line) { setTimeout(ok); return; } waiting.push(ok); line.port2.postMessage(0); });
class Stopped extends Error {}
async function through(steps, stop) {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    if (r.value) await r.value; else await rest();
    if (stop?.now) throw new Stopped('stopped');
  }
}

class Engine {
  constructor(bytes) { this.doc = new Doc(bytes); this.drawn = []; this.texts = new Map(); this.version = 0; }

  /** Objects that were changed on the screen: [number, how it is written, null if it is gone, nothing if it is as in the file].
   *  Only what changes the page itself (`ink`) throws its picture away. Marks are drawn anew each time. */
  update(list, trailer, ink) {
    const { doc } = this;
    for (const [n, b] of list) { if (b === undefined) doc.changed.delete(n); else doc.changed.set(n, b === null ? null : Pdf.parseObject(b, doc)); }
    if (trailer) doc.trailer = Pdf.parseObject(trailer, doc);
    doc.list = null; doc.parts = undefined; doc.layersOff = null;
    this.version++;
    if (ink) { this.drawn = []; this.texts.clear(); doc.pictures = null; doc.fonts = null; }
  }
  /** Pages change their places, so what is kept goes by the number of the object. */
  id(page) { return page.ref ? page.ref.num : page.dict; }

  /** { picture, notes }. `rect` is the part that is wanted, in dots. */
  async render({ page: n, k, turn = 0, rect = null, without = [], marks = true, bare = false }, stop) {
    const { doc } = this, page = doc.pages[n];
    if (!page) throw new Trouble('There is no such page.');
    const f = doc.frame(page), { w, h, m } = place(f, k, turn), [x, y, rw, rh] = rect || [0, 0, Math.max(1, Math.ceil(w - 1e-3)), Math.max(1, Math.ceil(h - 1e-3))], key = [this.id(page), k, m, x, y, rw, rh].join(' ');
    let had = this.drawn.find((d) => d.key === key); const { version } = this;
    if (!had) {
      const c = canvas(rw, rh), ctx = context(c), notes = new Set();
      ctx.save();
      const p = new Painter(ctx, x, y), run = new Run(doc, p);
      p.notes = notes;
      try { await through(run.page(page, m), stop); } catch (e) { if (e instanceof Stopped) throw e; notes.add(e instanceof Trouble ? e.message : 'A part of this page is damaged and can’t be shown.'); if (!(e instanceof Trouble)) console.warn?.(e); }
      // Whatever went wrong in between, the canvas has to be as it was.
      for (let i = 0; i < 300; i++) ctx.restore();
      // The page is put together by itself, and then laid on white paper.
      if (!bare) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, rw, rh); }
      if ((page.dict.list('Annots') || []).some((d) => d instanceof Dict && ['3D', 'Movie', 'Sound', 'Screen', 'RichMedia'].includes(d.name('Subtype')))) notes.add('There is sound, video or a model in 3D on this page, which this program doesn’t play.');
      if (run.notes.has('letters')) notes.add('A font for some of the letters isn’t in the file, so they can’t be shown.');
      had = { key, c, notes: [...notes], ctx, bad: notes.size };
      if (version === this.version) this.drawn.push(had); // otherwise the page became another one in the meantime
      let room = 30e6;
      this.drawn = this.drawn.reverse().filter((d) => (room -= d.c.width * d.c.height) > 0 || d === had).reverse();
    }
    const out = canvas(rw, rh), ctx = context(out);
    ctx.drawImage(had.c, 0, 0);
    if (marks) await this.marks(ctx, page, m, x, y, without, stop);
    const picture = out.transferToImageBitmap ? out.transferToImageBitmap() : await createImageBitmap(out);
    return { picture, notes: had.notes };
  }
  /** One mark by itself, on nothing, for moving it around. `rect` is in dots. */
  async one({ page: n, num, k, turn = 0, rect: [x, y, w, h] }, stop) {
    const page = this.doc.pages[n], c = canvas(w, h), ctx = context(c);
    if (page) await this.marks(ctx, page, place(this.doc.frame(page), k, turn).m, x, y, [], stop, num);
    return { picture: c.transferToImageBitmap ? c.transferToImageBitmap() : await createImageBitmap(c) };
  }
  async marks(ctx, page, m, x, y, without, stop, only = null) {
    const l = page.dict.get('Annots');
    if (!Array.isArray(l)) return;
    for (const r of l.slice(0, 20000)) {
      const d = this.doc.get(r);
      if (!(d instanceof Dict) || (r instanceof Ref && without.includes(r.num)) || (only !== null && r.num !== only)) continue;
      const kind = d.name('Subtype'), flags = d.num('F');
      if (kind === 'Popup' || flags & 2 || flags & 32 || !Pdf.shown(this.doc, d.raw('OC'))) continue;
      const s = Pdf.appearance(d) || (Pdf.makeUp ? Pdf.makeUp(d, this.doc) : null);
      if (!s) continue;
      ctx.save();
      const p = new Painter(ctx, x, y), run = new Run(this.doc, p, { most: 5000 });
      try { await through(run.mark(d, m, s), stop); } catch (e) { if (e instanceof Stopped) throw e; }
      for (let i = 0; i < 40; i++) ctx.restore();
    }
  }
  /** A page as a small picture. */
  small({ page, size, turn = 0 }, stop) { const p = this.doc.pages[page]; if (!p) throw new Trouble('There is no such page.'); const f = this.doc.frame(p), one = place(f, 1, turn); return this.render({ page, k: size / Math.max(one.w, one.h), turn }, stop); }
  async text({ page: n }, stop) {
    const page = this.doc.pages[n], id = page && this.id(page);
    if (this.texts.has(id)) return this.texts.get(id);
    const { version } = this; let t; try { t = page ? await through(Pdf.textSteps(this.doc, page), stop) : null; } catch (e) { if (e instanceof Stopped) throw e; t = null; }
    if (id !== undefined && version !== this.version) return t || { s: '', q: new Float32Array(), ids: new Int32Array(), lines: [] };
    t ||= { s: '', q: new Float32Array(), ids: new Int32Array(), lines: [] };
    this.texts.set(id, t);
    return t;
  }
  /** Something that takes longer and gives a new file, such as blacking out. */
  async work({ what, bytes, args }, stop) { return through(Pdf.WORK[what](bytes, args || {}), stop); }
  async reading({ page }, stop) { return Pdf.reading(this.doc, page, await this.text({ page }, stop)); }
}

/** What the page talks to. Every call gives a promise, which has a `stop()`. */
function engine(bytes) {
  const jobs = new Map();
  let next = 0, port = null, own = null, dead = false;
  const local = () => { own ||= new Engine(bytes); };
  const ask = (what, args, move) => {
    const n = ++next, stop = { now: false };
    const p = new Promise((ok, no) => {
      if (own) { Promise.resolve().then(() => own[what](args, stop)).then(ok, no); return; }
      jobs.set(n, { ok, no, what, args, stop });
      port.postMessage({ n, what, args }, move || []);
    });
    p.catch(() => {});
    p.stop = () => { stop.now = true; if (port && jobs.has(n)) port.postMessage({ stop: n }); };
    return p;
  };
  /** The worker can't be had, or it fell over: the page does it itself. */
  const fall = () => { if (own || dead) return; port?.terminate(); port = null; try { local(); } catch (e) { for (const j of jobs.values()) j.no(e); jobs.clear(); return; } for (const u of updates) own.update(...u); for (const j of jobs.values()) Promise.resolve().then(() => own[j.what](j.args, j.stop)).then(j.ok, j.no); jobs.clear(); };
  const updates = [];
  if (Pdf.noWorker || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || !/^(http|allodial)/.test(location.protocol)) local();
  else try {
    port = new Worker(new URL('worker.js', here));
    port.onerror = (e) => { e.preventDefault?.(); fall(); };
    port.onmessage = ({ data: d }) => { const j = jobs.get(d.n); if (!j) return; jobs.delete(d.n); if (d.why !== undefined) j.no(d.stopped ? new Stopped('stopped') : new Trouble(d.why, d.kind)); else j.ok(d.out); };
    port.postMessage({ open: bytes });
  } catch { local(); }
  return {
    render: (a) => ask('render', a), one: (a) => ask('one', a), small: (a) => ask('small', a), text: (page) => ask('text', { page }), reading: (page) => ask('reading', { page }), work: (what, bytes, args) => ask('work', { what, bytes, args }),
    update(list, trailer, ink) { updates.push([list, trailer, ink]); if (own) own.update(list, trailer, ink); else port.postMessage({ update: list, trailer, ink }); },
    close() { dead = true; port?.terminate(); jobs.clear(); own = null; port = null; },
    get worker() { return !!port; },
  };
}
Object.assign(Pdf, { Engine, engine, Stopped, through, rest });
})();
