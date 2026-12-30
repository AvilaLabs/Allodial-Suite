// All pictures of a Drive with what is known about each: from Drive, from what was learned before, and from what somebody said.
// Pictures that nothing is known about are fetched one after the other, the newest and those on the screen first.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, D = P.dates, { HOW, NONE, facts: FACTS, small: SMALL } = P, { kindOf } = P.given;
const SIDE = 144, LONG = 300, FULL = 600, AT_ONCE = 3, HUGE = 200e6, SHARP = 260;
const SCREEN = /screen ?-?_?shot|bildschirmfoto|captura de pantalla|capture d.écran|schermafbeelding|schermata/i;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- looking at one picture -----------------------------------------------------------------------------------------------

// The worker that makes pictures smaller, for as long as there is something for it to do.
const HERE = typeof document === 'undefined' ? '' : document.currentScript?.src, waits = new Map();
let hand = null, asked = 0;
function rest() { hand?.terminate(); hand = null; for (const ok of waits.values()) ok(null); waits.clear(); }
/** What the worker says. Null if there is none, or it died or says nothing, and then the page does it itself. */
function ask(message, over = []) {
  if (!HERE || typeof Worker === 'undefined') return Promise.resolve(null);
  try {
    if (!hand) {
      hand = new Worker(new URL('../shrink.js', HERE));
      hand.onmessage = ({ data }) => waits.get(data.n)?.(data);
      hand.onerror = (e) => { e.preventDefault?.(); rest(); };
    }
    return new Promise((ok) => {
      const n = ++asked, late = setTimeout(rest, 20000);
      waits.set(n, (x) => { clearTimeout(late); waits.delete(n); ok(x?.failed ? null : x); });
      hand.postMessage({ ...message, n }, over);
    });
  } catch { return Promise.resolve(null); }
}
function canvas(w, h) { const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; return [c, x]; }
/** A picture made smaller, as { data, hue, w, h }. Its short side is `side`, and it is never longer than `long`. */
async function shrink(source, w, h, side = SIDE, long = LONG, quality = 0.62) {
  const k = Math.min(1, side / Math.min(w, h), long / Math.max(w, h)), [cw, ch] = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  // The worker gets a picture of its own, since the one here is wanted again if it fails. A film's is taken out of its <video>.
  const map = typeof Worker === 'undefined' ? null : await createImageBitmap(source).catch(() => null), made = map && await ask({ map, cw, ch, quality }, [map]);
  map?.close();
  if (made) return { data: made.data, hue: made.hue, w, h };
  const [c, x] = canvas(cw, ch);
  x.drawImage(source, 0, 0, cw, ch);
  const [t, u] = canvas(1, 2); u.drawImage(c, 0, 0, 1, 2);
  const px = u.getImageData(0, 0, 1, 2).data, hue = [0, 1, 2, 4, 5, 6].map((i) => Math.round(px[i] / 17).toString(16)).join(''); void t;
  return { data: new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality })).arrayBuffer()), hue, w, h };
}
/** The picture of a film that stands for it, a moment after it begins. */
function still(blob) {
  const v = document.createElement('video'), url = URL.createObjectURL(new Blob([blob], { type: 'video/mp4' }));
  Object.assign(v, { muted: true, preload: 'auto', playsInline: true });
  const done = new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('It took too long to load.')), 12000);
    v.onerror = () => { clearTimeout(t); no(new Error('This browser can’t play it.')); };
    v.onloadeddata = () => { const to = Number.isFinite(v.duration) ? Math.min(1, v.duration / 3) : 0; v.onseeked = () => { clearTimeout(t); ok(v); }; v.currentTime = to || 0.001; };
  });
  v.src = url;
  return { done, over() { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); } };
}
/** Everything about one file: what it says about itself, and a small picture. */
async function study(blob, name) {
  const video = kindOf(name) === 'video', r = await P.reader.read(blob).catch(() => ({ damaged: true })), out = { r, none: NONE.fine };
  try {
    if (video) { const s = still(blob); try { const v = await s.done; if (!v.videoWidth) throw new Error('It has no picture.'); out.long = v.duration; Object.assign(out, await shrink(v, v.videoWidth, v.videoHeight)); } finally { s.over(); } }
    else { const b = await createImageBitmap(blob); try { Object.assign(out, await shrink(b, b.width, b.height)); } finally { b.close(); } }
  } catch { out.none = r.damaged && !r.w ? NONE.damaged : NONE.unknown; }
  return out;
}
/** What is written down about it. `time` is when Drive has it from, in milliseconds. */
function factOf({ id, name, time, is, old }, { r, none, w, h, hue, long }) {
  let t, how, day = 0, zone = null;
  const said = r.date && !(kindOf(name) === 'video' && r.date.utc && D.fromName(name)) ? r.date : null, named = said ? null : D.fromName(name); // some films only have the clock of Greenwich, and their name has the one of the place
  if (said) { t = said.t; how = said.utc ? HOW.video : HOW.picture; zone = said.zone ?? null; } else if (named) { t = named.utc ? D.here(named.t) : named.t; how = HOW.name; day = named.day; } else if (old?.how === HOW.file) { t = old.t; how = HOW.file; } else { t = time / 1000; how = HOW.file; }
  return P.fact({ id, is, t, how, day, w: w || r.w, h: h || r.h, kind: r.screen || SCREEN.test(name) ? 'screen' : r.kind, hue, camera: r.camera, lat: r.place ? r.place[0] : null, lon: r.place ? r.place[1] : null, long: r.long || (Number.isFinite(long) ? long : 0), zone, none });
}

/** A picture on the page may just have begun to load it, so an address is given up a little later. */
const letGo = (url) => setTimeout(() => URL.revokeObjectURL(url), 3000);
class Library {
  constructor(drive, book) {
    Object.assign(this, { drive, book, items: new Map(), list: [], facts: FACTS.make(), base: FACTS.make(), index: null, packs: new Map(), fresh: new Map(), urls: new Map(), sharps: new Map(), queue: [], soon: new Set(), failed: new Map(), working: 0, done: 0, total: 0, hears: {}, over: false, paused: 0 });
  }
  on(what, f) { (this.hears[what] ||= []).push(f); }
  tell(what, ...a) { for (const f of this.hears[what] || []) f(...a); }
  async start() {
    // The timeline is there at once, by the dates of the files, and gets better when the rest is read.
    await this.readIndex().catch(() => {});
    if (this.over) return;
    this.stop = this.drive.watch(() => this.look());
    document.addEventListener('visibilitychange', (this.woken = () => this.work()));
    this.refresh();
    this.tidy().catch(() => {});
  }

  // ---- what Drive has ------------------------------------------------------------------------------------------------------

  look() {
    clearTimeout(this.looking);
    this.looking = setTimeout(async () => { if (this.over) return; const now = this.drive.own.list(FACTS.ending); if (now.length && (now.length > 1 || now[0].id !== this.index?.id || now[0].n !== this.index?.n)) await this.readIndex().catch(() => {}); this.refresh(); }, 60);
  }
  /** Reads what is known. If there are two such files, as two computers each made one, they become one. */
  async readIndex() {
    const all = this.drive.own.list(FACTS.ending).sort((a, b) => F.order(a.id, b.id));
    if (!all.length || this.flushing) return;
    const was = this.index, read = [];
    for (const f of all) read.push(await this.readFacts(f.id));
    if (this.flushing || this.index !== was) return this.look(); // that was faster, and what was read here may be older
    const theirs = read.map((x) => x.facts).reduce((a, b) => FACTS.docs(FACTS.make(), a, b));
    this.facts = this.withTheirs(theirs);
    this.base = theirs; this.index = { id: all[0].id, n: read[0].n }; this.several = all.slice(1).map((f) => f.id);
  }
  /** What isn't in theirs may only not have come there yet, so it stays. The facts of a picture that is gone are left out when it is written. */
  withTheirs(theirs) {
    const all = FACTS.docs(this.base, this.facts, theirs);
    for (const [id, f] of this.facts.facts) if (!all.facts.has(id)) all.facts.set(id, f);
    return all;
  }
  /** If it can't be fetched, it isn't empty. One that can't be read is, as everything in it can be worked out again. */
  async readFacts(id) {
    const { blob, n } = await this.drive.own.read(id), bytes = new Uint8Array(await blob.arrayBuffer());
    try { return { facts: FACTS.read(bytes), n }; } catch (e) { if (e.newer) { this.newer = true; throw e; } return { facts: FACTS.make(), n }; }
  }
  hasSmall(it) { const f = it.fact; return this.fresh.has(it.id) || !!(f?.pack && this.there.has(this.facts.packs.get(f.pack))); }
  /** Puts everything together again. */
  refresh() {
    const out = new Set(this.book.doc.out), items = new Map(), list = [], queue = [];
    this.there = new Set(this.drive.own.list(SMALL.ending).map((f) => f.id));
    for (const f of this.drive.list()) {
      if (f.dirs?.some((d) => out.has(d))) continue;
      const it = this.items.get(f.id) || { id: f.id, url: null }, was = it.is;
      Object.assign(it, f); it.video = kindOf(f.name) === 'video';
      if (was && was !== f.is) { this.failed.delete(f.id); const s = this.sharps.get(f.id); if (s) { letGo(s.url); this.sharps.delete(f.id); } it.w = 0; }
      let fact = this.facts.facts.get(f.id) || null;
      if (fact && !fact.is && f.is) this.facts.facts.set(f.id, (fact = { ...fact, is: f.is }));
      it.fact = fact;
      if ((!fact || (f.is && fact.is !== f.is) || (!fact.none && !this.hasSmall(it))) && !this.failed.has(f.id) && !this.newer) queue.push(it);
      this.say(it); items.set(f.id, it); list.push(it);
    }
    this.items = items;
    this.list = list.sort((a, b) => b.t - a.t || F.order(b.id, a.id));
    queue.sort((a, b) => b.t - a.t); this.queue = queue; this.total = Math.max(this.total, this.done + queue.length);
    this.tell('changed');
    this.work();
  }
  /** What somebody said about a picture goes before what it says itself. */
  say(it) {
    const p = this.book.pic(it.id), f = it.fact, named = !f && D.fromName(it.name);
    it.pic = p; it.words = null;
    if (p.when) { it.t = D.fromText(p.when); it.how = 5; it.day = p.when.length === 10; } else if (f) { it.t = P.wallOf(f); it.how = f.how; it.day = !!f.day; } else if (named) { it.t = named.utc ? D.here(named.t) : named.t; it.how = HOW.name; it.day = !!named.day; } else { it.t = D.here(it.time / 1000); it.how = HOW.file; it.day = false; }
    it.ratio = f?.w && f?.h ? f.w / f.h : it.video ? 16 / 9 : 4 / 3; it.star = p.star; it.hide = p.hide; it.note = p.note; it.edited = !!p.was;
    [it.lat, it.lon] = p.place || (f ? [f.lat, f.lon] : [null, null]);
  }
  /** After somebody said something. Only what is different is looked at again. */
  said() {
    let moved = false;
    for (const it of this.items.values()) if (it.pic !== this.book.pic(it.id) && !(F.isPlain(it.pic) && !this.book.doc.pics.has(it.id))) { const t = it.t; this.say(it); if (it.t !== t) moved = true; }
    if (moved) this.list.sort((a, b) => b.t - a.t || F.order(b.id, a.id));
    if (JSON.stringify(this.book.doc.out) !== this.outs) { this.outs = JSON.stringify(this.book.doc.out); this.refresh(); } else this.tell('changed');
  }
  text(it, albums) { return (it.words ??= P.finding.wordsOf(it, albums)); }

  // ---- learning --------------------------------------------------------------------------------------------------------------------

  get left() { return this.queue.length + this.working; }
  /** What is on the screen comes first. */
  want(items) { this.soon = new Set(items.map((i) => i.id)); }
  /** Reading thousands of pictures costs a phone its battery, so it goes on when somebody sees Photos again. */
  next() { if (globalThis.document?.hidden) return null; let i = -1; if (this.soon.size) i = this.queue.findIndex((it) => this.soon.has(it.id)); if (i < 0 && !this.paused) i = this.queue.length ? 0 : -1; return i < 0 ? null : this.queue.splice(i, 1)[0]; }
  work() {
    while (!this.over && this.working < AT_ONCE) {
      const it = this.next();
      if (!it) break;
      this.working++;
      this.learn(it).catch(() => {}).finally(() => { this.working--; this.done++; if (!this.left) { this.done = this.total = 0; this.flushSoon(400); } this.tell('learning'); this.work(); });
    }
  }
  async learn(it) {
    if (it.size > HUGE && it.video) return this.took(it, factOf({ ...it, old: it.fact }, { r: {}, none: NONE.large }));
    let blob; const is = it.is;
    try { blob = await this.drive.get(it.id); } catch (e) { this.failed.set(it.id, e.message); if (e.later) setTimeout(() => { this.failed.delete(it.id); if (!this.over) this.look(); }, 15000); return; }
    if (this.over) return;
    this.met(it, await study(blob, it.name), is);
  }
  /** Something was found out about a picture, here or while it was brought in. */
  met(it, s, is = it.is) {
    if (this.over) return;
    if (s.data) { this.fresh.set(it.id, { is, data: s.data }); this.forget(it.id); }
    this.took(it, factOf({ id: it.id, name: it.name, time: it.time, is, old: it.fact }, s));
  }
  took(it, fact) {
    this.facts.facts.set(it.id, fact); this.changedFacts = true;
    const now = this.items.get(it.id);
    if (now) { now.fact = fact; this.say(now); }
    this.tell('learned', it.id);
    // The order changes once for many of them, and not for each.
    this.sorting ||= setTimeout(() => { this.sorting = 0; if (this.over) return; this.list.sort((a, b) => b.t - a.t || F.order(b.id, a.id)); this.tell('changed'); }, this.left > 20 ? 1500 : 250);
    this.flushSoon(this.fresh.size >= FULL ? 0 : 60000);
  }
  flushSoon(ms) { const at = Date.now() + ms; if (this.flushTimer && this.flushAt <= at) return; clearTimeout(this.flushTimer); this.flushAt = at; this.flushTimer = setTimeout(() => { this.flushTimer = 0; this.flush().catch(() => this.over || this.flushSoon(20000)); }, ms); }

  // ---- writing it down ---------------------------------------------------------------------------------------------------------------

  flush() { return (this.flushing ||= this.writeAll().catch((e) => { this.changedFacts = true; throw e; }).finally(() => { this.flushing = null; })); }
  async writeAll() {
    clearTimeout(this.flushTimer); this.flushTimer = 0;
    if (this.newer || this.drive.readonly) return;
    const own = this.drive.own;
    // The small pictures first, then where they are, so that nothing says there is one that isn't.
    const list = [...this.fresh].filter(([id]) => this.drive.has(id)).sort((a, b) => (this.items.get(b[0])?.t || 0) - (this.items.get(a[0])?.t || 0));
    while (list.length) {
      const last = [...this.facts.packs].map(([key, id]) => ({ key, id, p: this.packs.get(key) })).find((x) => x.p?.at && x.p.at.size < FULL / 2 && this.there.has(x.id)), room = FULL - (last ? last.p.at.size : 0), some = list.splice(0, room), pics = new Map(last ? SMALL.read(new Uint8Array(await last.p.blob.arrayBuffer())).pics : []), key = last?.key || F.newId(6);
      for (const [id, p] of pics) if (this.facts.facts.get(id)?.pack !== key || !this.drive.has(id)) pics.delete(id); else void p;
      for (const [id, p] of some) pics.set(id, p);
      const bytes = SMALL.write({ key, pics }), { id, n } = last ? { id: last.id, n: await own.write(last.id, bytes, last.p.n) } : await own.make(`Pictures ${key}.${SMALL.ending}`, bytes);
      this.there.add(id); this.facts.packs.set(key, id); this.keep(key, new Blob([bytes]), n);
      for (const [i, p] of some) { const f = this.facts.facts.get(i); if (f) this.facts.facts.set(i, { ...f, pack: key }); const it = this.items.get(i); if (it) it.fact = this.facts.facts.get(i); if (this.fresh.get(i) === p) this.fresh.delete(i); }
      this.changedFacts = true;
    }
    if (!this.changedFacts && !this.several?.length) return;
    this.changedFacts = false;
    const now = own.list(FACTS.ending).sort((a, b) => F.order(a.id, b.id)), mine = now.find((f) => f.id === this.index?.id);
    let on = this.index?.n;
    if (mine && mine.n !== on) { // another window wrote it in the meantime
      const { facts, n } = await this.readFacts(mine.id);
      this.facts = this.withTheirs(facts); on = n;
    }
    for (const id of this.facts.facts.keys()) if (!this.drive.has(id)) this.facts.facts.delete(id);
    const used = new Set([...this.facts.facts.values()].map((f) => f.pack)), gone = [];
    for (const [k, id] of this.facts.packs) if (!used.has(k)) { this.facts.packs.delete(k); if (this.there.has(id)) gone.push(id); }
    const bytes = FACTS.write(this.facts);
    this.index = mine ? { id: mine.id, n: await own.write(mine.id, bytes, on) } : await own.make(FACTS.name, bytes);
    this.base = FACTS.read(bytes);
    const away = [...gone, ...(this.several || [])]; this.several = null;
    if (away.length) own.remove(away);
  }
  /** Small pictures of files that are gone for good don't stay. */
  async tidy() {
    await wait(4000);
    if (this.over || !this.facts.packs.size) return;
    const old = new Map();
    for (const f of this.facts.facts.values()) if (f.pack && !this.drive.has(f.id)) old.set(f.pack, true);
    for (const key of old.keys()) {
      const p = await this.pack(key); if (!p || this.over) continue;
      const pics = SMALL.read(new Uint8Array(await p.blob.arrayBuffer())).pics;
      for (const id of [...pics.keys()]) if (!this.drive.has(id)) pics.delete(id);
      const bytes = SMALL.write({ key, pics }), id = this.facts.packs.get(key);
      if (pics.size) this.keep(key, new Blob([bytes]), await this.drive.own.write(id, bytes, p.n));
      this.changedFacts = true;
    }
    if (this.changedFacts) this.flushSoon(500);
  }

  // ---- showing ------------------------------------------------------------------------------------------------------------------------

  keep(key, blob, n) { const p = { blob, n, at: null }; p.ready = blob.slice(0, 300000).arrayBuffer().then((b) => { p.at = SMALL.index(new Uint8Array(b), blob.size).at; return p; }); this.packs.set(key, p); return p.ready; }
  async pack(key) {
    let p = this.packs.get(key); if (p?.ready && !p.at) return p.ready; // it is being read
    const id = this.facts.packs.get(key), n = this.drive.own.list(SMALL.ending).find((f) => f.id === id)?.n;
    if (p && (p.n === n || n === undefined)) return p.ready ?? p;
    if (!id || n === undefined) return null;
    p = { n, at: null, ready: null };
    p.ready = this.drive.own.read(id).then((got) => this.keep(key, got.blob, got.n)).catch(() => { this.packs.delete(key); setTimeout(() => this.there.delete(id), 0); return null; });
    this.packs.set(key, p);
    return p.ready;
  }
  forget(id) { const u = this.urls.get(id); if (u) { letGo(u); this.urls.delete(id); } }
  /** The small picture of one, at once if it is there, or later. Null if there is none yet. */
  small(it) {
    const have = this.urls.get(it.id);
    if (have) return have;
    const put = (blob) => { const u = URL.createObjectURL(blob); this.urls.set(it.id, u); return u; }, f = this.fresh.get(it.id);
    if (f) return put(new Blob([f.data], { type: 'image/webp' }));
    const key = it.fact?.pack, from = (p) => { const x = p?.at?.get(it.id); return x && !this.over ? this.urls.get(it.id) || put(p.blob.slice(x.from, x.from + x.size, 'image/webp')) : null; };
    if (!key) return null;
    const p = this.packs.get(key);
    return p?.at ? from(p) : this.pack(key).then(from);
  }
  /** A sharper one, made out of the picture itself. Only the last few hundred are kept. */
  sharpNow(it, side) { const s = this.sharps.get(it.id); if (!s || s.side < side * 0.8) return null; this.sharps.delete(it.id); this.sharps.set(it.id, s); return s.url; }
  async sharp(it, side) {
    const now = this.sharpNow(it, side); if (now) return now;
    if (it.video || it.fact?.none || it.size > 60e6) return null;
    const blob = await this.drive.get(it.id), b = await createImageBitmap(blob); let s;
    try { s = await shrink(b, b.width, b.height, side, side * 4, 0.8); } finally { b.close(); }
    const url = URL.createObjectURL(new Blob([s.data], { type: 'image/webp' })), old = this.sharps.get(it.id);
    if (this.over) { URL.revokeObjectURL(url); return null; }
    if (old) letGo(old.url);
    this.sharps.set(it.id, { url, side });
    for (const [id, o] of this.sharps) { if (this.sharps.size <= SHARP) break; letGo(o.url); this.sharps.delete(id); }
    return url;
  }
  async close() {
    this.over = true; this.stop?.(); rest(); document.removeEventListener('visibilitychange', this.woken);
    for (const t of [this.looking, this.sorting, this.flushTimer]) clearTimeout(t);
    if (this.changedFacts || this.fresh.size) await this.flush().catch(() => {}); // it can be made again
    for (const u of this.urls.values()) URL.revokeObjectURL(u); for (const s of this.sharps.values()) URL.revokeObjectURL(s.url);
    this.urls.clear(); this.sharps.clear();
  }
}
Object.assign(P, { Library, looking: { study, factOf, shrink, SCREEN } });
})();
