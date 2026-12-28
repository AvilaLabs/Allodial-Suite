// A PDF that is being changed. Objects are never altered but replaced, so every step can be taken back, and what changed
// can be written behind the file while everything before stays as it was.
'use strict';

(() => {
const { Doc, Dict, Stream, Ref, N, Trouble } = Pdf;

/** One step while it is made. */
class Step {
  constructor(book) { this.book = book; this.doc = book.doc; this.before = new Map(); this.trailer = null; }
  get(x) { return this.doc.get(x); }
  set(ref, x) {
    const n = ref instanceof Ref ? ref.num : ref, c = this.doc.changed;
    if (!this.before.has(n)) this.before.set(n, c.has(n) ? c.get(n) : undefined);
    if (x === undefined) c.delete(n); else c.set(n, x);
    this.doc.list = null;
    return ref;
  }
  add(x) { const r = new Ref(this.doc.top + 1); this.doc.high = r.num; this.set(r, x); return r; }
  dict(entries) { return new Dict(this.doc, entries); }
  /** Hands out a copy of a dictionary and puts it back. */
  edit(ref, f) { const was = this.get(ref); if (!(was instanceof Dict)) return null; const d = was.copy(); f(d); this.set(ref, d); return d; }
  editTrailer(f) { this.trailer ||= this.doc.trailer; const d = this.doc.trailer.copy(); f(d); this.doc.trailer = d; }
  /** The first dictionary of the file, which can have others in it. A part that isn't an object of its own becomes one. */
  root(f) { let r = this.doc.trailer.raw('Root'); if (!(r instanceof Ref)) { r = this.add(this.doc.root); this.editTrailer((t) => t.set('Root', r)); } return this.edit(r, f); }
  part(holder, key, kind = () => this.dict()) {
    const d = this.get(holder), v = d.raw(key);
    if (v instanceof Ref && this.get(v) !== null) return v;
    const r = this.add(v == null || v instanceof Ref ? kind() : v);
    this.edit(holder, (h) => h.set(key, r));
    return r;
  }
  get rootRef() { this.root(() => {}); return this.doc.trailer.raw('Root'); }
}

class Book {
  /** Takes bytes, or a file that was read already. */
  constructor(from) { this.doc = from instanceof Doc ? from : Pdf.plain(from).doc; this.past = []; this.next = []; this.count = 0; this.heard = () => {}; Pdf.mend(this.doc); this.mended = new Map(this.doc.changed); }
  /** Makes one step. `ink` says if the page itself will look different or only what lies on it, and steps with the same `join`
   *  that follow each other quickly, like letters that are typed, are taken back together. */
  do(label, f, { ink = false, join = null } = {}) {
    const s = new Step(this);
    let out;
    try { out = f(s); } catch (e) { this.put(s.before, s.trailer); throw e; }
    if (!s.before.size && !s.trailer) return out;
    const c = this.doc.changed, after = new Map([...s.before.keys()].map((n) => [n, c.has(n) ? c.get(n) : undefined])), t = Date.now(), last = this.past[this.past.length - 1];
    if (join && last?.join === join && t - last.at < 4000 && !this.next.length) { for (const [n, x] of s.before) if (!last.before.has(n)) last.before.set(n, x); for (const [n, x] of after) last.after.set(n, x); last.at = t; last.ink ||= ink; } else this.past.push({ label, before: s.before, after, trailers: s.trailer && [s.trailer, this.doc.trailer], ink, join, at: t });
    if (this.past.length > 1000) this.past.shift();
    this.next = [];
    this.tell([...after.keys()], !!s.trailer, ink);
    return out;
  }
  put(map, trailer) { for (const [n, x] of map) if (x === undefined) this.doc.changed.delete(n); else this.doc.changed.set(n, x); if (trailer) this.doc.trailer = trailer; this.fresh(); }
  fresh() { const { doc } = this; doc.list = null; doc.parts = undefined; doc.layersOff = null; }
  tell(nums, trailer, ink) {
    this.fresh(); this.count++;
    const { doc } = this;
    this.heard({ list: nums.map((n) => [n, !doc.changed.has(n) ? undefined : doc.changed.get(n) === null ? null : Pdf.toBytes(doc.changed.get(n))]), trailer: trailer ? Pdf.bytes(Pdf.write(doc.trailer)) : null, ink, nums });
  }
  /** Puts a file that was written anew in the place of this one, also as a step that can be taken back. */
  replace(label, bytes) {
    const was = this.doc, now = new Doc(bytes);
    this.doc = now;
    this.past.push({ label, docs: [was, now], ink: true }); this.next = []; this.count++;
    this.heard({ all: true });
  }
  undo() { return this.step(this.past, this.next, 'before', 0); }
  redo() { return this.step(this.next, this.past, 'after', 1); }
  step(from, to, which, i) {
    const s = from.pop();
    if (!s) return null;
    to.push(s); s.join = null;
    if (s.docs) { this.doc = s.docs[i]; this.fresh(); this.count++; this.heard({ all: true }); } else { this.put(s[which], s.trailers?.[i]); this.tell([...s[which].keys()], !!s.trailers, s.ink); }
    return s;
  }
  get changed() { const { changed } = this.doc; return changed.size !== this.mended.size || [...changed].some(([n, x]) => this.mended.get(n) !== x); }
  /** The file as it is now. It is written behind the old one, unless that was damaged. */
  bytes() {
    const { doc } = this;
    if (!this.changed) return doc.whole;
    return doc.repaired || doc.shift ? Pdf.clean(doc) : Pdf.append(doc, doc.changed);
  }
}

/** Pages that no other program finds get a list. */
Pdf.mend = (doc) => { if (!doc.pages.length || !doc.loose || !doc.pages.every((p) => p.ref)) return; Pdf.orderPages(new Step({ doc }), doc.pages.map((p) => p.ref)); doc.list = null; doc.parts = undefined; doc.layersOff = null; };

/** Written anew with only what is still used. Pages that were taken out can still be named in lists, and don't come along. */
Pdf.clean = (doc, more = {}) => {
  const now = new Set(doc.pages.map((p) => p.ref?.num)), skip = new Set();
  for (const n of doc.numbers()) { const d = doc.get(new Ref(n)); if (d instanceof Dict && d.name('Type') === 'Page' && !now.has(n)) skip.add(n); }
  return Pdf.whole(doc, { skip, ...more });
};

// ---- small things that many need ----------------------------------------------------------------------------------------------

const two = (n) => String(n).padStart(2, '0');
function date(d = new Date()) { const z = -d.getTimezoneOffset(), a = Math.abs(z); return `D:${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}${z < 0 ? '-' : '+'}${two(a / 60 | 0)}'${two(a % 60)}'`; }
function dateOf(s) { const m = /^D?:?(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?\s*(?:([-+Z])(\d\d)?'?(\d\d)?)?/.exec(typeof s === 'string' ? s : ''); if (!m) return null; const t = Date.UTC(+m[1], (m[2] || 1) - 1, +(m[3] || 1), +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)), z = m[7] === '-' ? -1 : 1; return new Date(m[7] && m[7] !== 'Z' ? t - z * ((m[8] || 0) * 60 + +(m[9] || 0)) * 60000 : m[7] ? t : t + new Date(t).getTimezoneOffset() * 60000); }
const id = () => { const b = new Uint8Array(12); crypto.getRandomValues(b); return [...b].map((v) => v.toString(16).padStart(2, '0')).join(''); };

/** Is the file signed already? Then a change ends that. [{ by, when, all }] */
function signatures(doc) {
  const out = [];
  for (const n of doc.numbers()) {
    const e = doc.table.get(n); if (!e || e[2]) continue; // a signature always is an object of its own
    let end = Pdf.find(doc.b, 'endobj', e[0], Math.min(doc.b.length, e[0] + 200000)); if (end < 0) end = Math.min(doc.b.length, e[0] + 200000);
    if (Pdf.find(doc.b, '/ByteRange', e[0], end) < 0) continue;
    const d = doc.get(new Ref(n));
    if (!(d instanceof Dict) || !d.has('ByteRange') || !d.has('Contents')) continue;
    const r = d.list('ByteRange') || [];
    out.push({ by: Pdf.words(d.get('Name')), when: dateOf(d.get('M')), all: r[2] + r[3] >= doc.b.length - 2, stamp: d.name('SubFilter') === 'ETSI.RFC3161' });
  }
  return out;
}
/** Everything in the file that would run if somebody let it. Nobody does. */
function scripts(doc) {
  let n = 0;
  for (const k of doc.numbers()) { const x = doc.get(new Ref(k)); const see = (v, deep) => { if (deep > 20) return; if (v instanceof Stream) v = v.dict; if (v instanceof Dict) { if (v.name('S') === 'JavaScript') n++; for (const q of v.map.values()) if (q instanceof Dict || Array.isArray(q)) see(q, deep + 1); } else if (Array.isArray(v)) for (const q of v) if (q instanceof Dict || Array.isArray(q)) see(q, deep + 1); }; see(x, 0); }
  return n;
}
/** An empty file with one page, in the paper size of the country. */
function blank(size) {
  const us = /-(US|CA|MX|PH|CO|CL|VE)\b/.test(globalThis.navigator?.language || ''), [w, h] = size || (us ? [612, 792] : [595.28, 841.89]);
  return Pdf.bytes(plainFile(w, h));
}
function plainFile(w, h) {
  const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<<>>>>`];
  let s = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'; const at = [];
  o.forEach((x, i) => { at.push(s.length); s += `${i + 1} 0 obj\n${x}\nendobj\n`; });
  return `${s}xref\n0 4\n0000000000 65535 f \n${at.map((v) => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 4/Root 1 0 R>>\nstartxref\n${s.length}\n%%EOF\n`;
}
Object.assign(Pdf, { Book, Step, date, dateOf, newId: id, signatures, scripts, blank });
})();
