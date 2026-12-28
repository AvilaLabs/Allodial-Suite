// Blacking out. A black box alone hides nothing, as whoever gets the file can lift it. So here the drawing of the page is written anew
// without the letters, the lines and the dots of pictures that lie under the box, and the whole file is written anew too.
'use strict';

(() => {
const { Dict, Stream, Ref, Name, N, Run, mul, put, back, around, meet, upright, words, string, F, P } = Pdf;

/** Cuts a shape along one line. `side` tells how far inside a point is. */
function half(poly, side) {
  const out = [];
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], u = side(a), v = side(b); if (u >= 0) out.push(a); if ((u >= 0) !== (v >= 0)) { const t = u / (u - v); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); } }
  return out;
}
/** Straight pieces instead of curves, in the measure of the page: [{ pts, closed }]. */
function flatten(path, m) {
  const out = []; let cur = null, sx = 0, sy = 0;
  const at = (x, y) => put(m, x, y), add = (p) => { if (!cur) out.push((cur = { pts: [[sx, sy]], closed: false })); cur.pts.push(p); };
  for (let i = 0; i < path.length; ) {
    const k = path[i++];
    if (k === 0) { const p = at(path[i], path[i + 1]); i += 2; [sx, sy] = p; out.push((cur = { pts: [p], closed: false })); } else if (k === 1) { add(at(path[i], path[i + 1])); i += 2; } else if (k === 2) {
      const a = cur ? cur.pts.at(-1) : [sx, sy], b = at(path[i], path[i + 1]), c = at(path[i + 2], path[i + 3]), d = at(path[i + 4], path[i + 5]); i += 6;
      const n = Math.max(2, Math.min(24, Math.ceil(Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]) + Math.hypot(d[0] - c[0], d[1] - c[1])) * 1.5)));
      for (let q = 1; q <= n; q++) { const t = q / n, u = 1 - t; add([0, 1].map((z) => u * u * u * a[z] + 3 * u * u * t * b[z] + 3 * u * t * t * c[z] + t * t * t * d[z])); }
    } else if (cur) { cur.closed = true; [sx, sy] = cur.pts[0]; cur = null; }
  }
  return out;
}
const bounds = (l) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const { pts } of l) for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
const meets = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const inside = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
/** An upright rectangle that is larger than the box tells nothing about what stood there. */
const plainRect = (s) => { const p = s.pts.length === 5 && Math.hypot(s.pts[4][0] - s.pts[0][0], s.pts[4][1] - s.pts[0][1]) < 1e-6 ? s.pts.slice(0, 4) : s.pts; if (p.length !== 4) return false; const b = bounds([{ pts: p }]); return p.every(([x, y]) => (Math.abs(x - b[0]) < 1e-3 || Math.abs(x - b[2]) < 1e-3) && (Math.abs(y - b[1]) < 1e-3 || Math.abs(y - b[3]) < 1e-3)) && Math.abs(p[0][0] - p[2][0]) + Math.abs(p[0][1] - p[2][1]) > 0; };
/** The shape without what lies in the boxes. They don't touch each other afterwards, so any way of filling gives the same. */
function without(l, boxes) {
  let polys = l.map((s) => s.pts);
  for (const [x0, y0, x1, y1] of boxes) polys = [(p) => x0 - p[0], (p) => p[0] - x1].map((f) => polys.map((q) => half(q, f))).concat([(p) => y0 - p[1], (p) => p[1] - y1].map((f) => polys.map((q) => half(half(half(q, (p) => p[0] - x0), (p) => x1 - p[0]), f)))).flat().filter((q) => q.length > 2);
  return polys;
}
/** The parts of lines that aren't in the boxes, which are a little larger here, as a line has a width. */
function linesOutside(l, boxes, w) {
  const out = [];
  for (const s of l) {
    const pts = s.closed ? [...s.pts, s.pts[0]] : s.pts; let cur = null;
    if (pts.length === 1) { if (!boxes.some((b) => pts[0][0] >= b[0] - w && pts[0][0] <= b[2] + w && pts[0][1] >= b[1] - w && pts[0][1] <= b[3] + w)) out.push([pts[0], pts[0]]); continue; }
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]], cuts = [];
      for (const [x0, y0, x1, y1] of boxes) { let t0 = 0, t1 = 1, ok = true; const dx = b[0] - a[0], dy = b[1] - a[1]; for (const [p, q] of [[-dx, a[0] - x0 + w], [dx, x1 + w - a[0]], [-dy, a[1] - y0 + w], [dy, y1 + w - a[1]]]) { if (p === 0) { if (q < 0) ok = false; } else { const r = q / p; if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); } } if (ok && t0 < t1) cuts.push([t0, t1]); }
      cuts.sort((p, q) => p[0] - q[0]);
      const at = (t) => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
      let from = 0;
      const piece = (t0, t1) => { if (t1 - t0 < 1e-6) return; if (t0 === 0 && cur) cur.push(at(t1)); else out.push((cur = [at(t0), at(t1)])); if (t1 < 1) cur = null; };
      for (const [t0, t1] of cuts) { piece(from, Math.max(from, t0)); from = Math.max(from, t1); if (t0 <= 0) cur = null; }
      piece(from, 1); if (from >= 1) cur = null;
    }
  }
  return out;
}
const draw = (polys, inv, close) => polys.map((p) => p.map((q, i) => { const [x, y] = put(inv, q[0], q[1]); return `${P(x, y)} ${i ? 'l' : 'm'}`; }).join(' ') + (close ? ' h' : '')).join('\n') + '\n';

const BUILD = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're', 'W', 'W*']), PAINT = new Set(['n', 'S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
/** Watches a page being drawn, and notes what has to be written in another way. */
class Knife {
  constructor(doc, boxes, t) { this.doc = doc; this.boxes = boxes; this.t = t; this.all = true; this.flat = true; this.stack = [{ edits: [], names: [] }]; this.marks = []; this.gone = []; this.ids = new Set(); this.notes = new Set(); this.built = []; this.old = new Set(); }
  /** The steps of a shape come before the word that paints it, and go with it. */
  op(run) { if (BUILD.has(run.op)) this.built.push([run.from, run.to]); else if (PAINT.has(run.op)) this.built = []; }
  shape(run, s) { for (const [a, b] of this.built) this.top.edits.push([a, b, '']); this.built = []; this.change(run, s); this.did = run.from; }
  get top() { return this.stack[this.stack.length - 1]; }
  change(run, s) { this.top.edits.push([run.from, run.to, s]); }
  mark(m) { const { run } = this; this.marks.push({ m, at: this.top, from: run?.from, to: run?.to, form: this.stack.length > 1 }); }
  unmark() { this.marks.pop(); }
  /** What a program for reading aloud would say instead of these letters has to go too. */
  hush() { for (const k of this.marks) { if (k.m.id !== null && !k.form) this.ids.add(k.m.id); if (k.done || !k.m.d || !['ActualText', 'Alt', 'E'].some((q) => k.m.d.has(q))) continue; k.done = true; k.at.edits.push([k.from, k.to, `/${k.m.tag || 'Span'} ${k.m.id !== null ? `<</MCID ${k.m.id}>>` : '<<>>'} BDC\n`]); } }
  hit(b) { return this.boxes.some((q) => { const o = meet(q, b); return o && o[2] - o[0] > Math.min(0.12 * (b[2] - b[0]), 0.4 * (q[2] - q[0])) && o[3] - o[1] > Math.min(0.12 * (b[3] - b[1]), 0.4 * (q[3] - q[1])); }); }
  letter({ c, m }) {
    if (c.shape?.length) { let a = Infinity, b = Infinity, x = -Infinity, y = -Infinity; const s = c.shape; for (let i = 0; i < s.length; ) { const n = s[i] === 2 ? 6 : s[i] === 3 ? 0 : 2; for (let k = 1; k <= n; k += 2) { a = Math.min(a, s[i + k]); x = Math.max(x, s[i + k]); b = Math.min(b, s[i + k + 1]); y = Math.max(y, s[i + k + 1]); } i += n + 1; } if (x - a < 1e-6 || y - b < 1e-6) return this.hit(around(m, [Math.min(0, a), b - 0.05, Math.max(c.wide, x), y + 0.05])); return this.hit(around(m, [a, b, x, y])); }
    return c.down ? this.hit(around(m, [0, -0.2, c.wide || 1, 0.85])) : this.hit(around(m, [0, 0, Math.max(0.02, c.wide), c.text === ' ' ? 0.5 : 0.68]));
  }
  glyphs(list, font, g, run) {
    const gone = list.map((x) => this.letter(x));
    if (!gone.includes(true)) return;
    list.forEach((x, i) => { if (gone[i]) this.gone.push({ ...x, id: -1, font }); });
    this.hush();
    const parts = run.op === 'TJ' ? run.args[0] : [run.args[run.args.length - 1]], out = [];
    let gap = 0, k = 0, kept = '';
    const flush = () => { if (kept) out.push(kept); kept = ''; }, size = g.size || 1;
    // The place of a letter tells how wide those before it were, and from that a program can guess them. So what follows is moved a little.
    const jump = () => { if (!gap) return; flush(); out.push(-Math.ceil(gap / 200) * 200); gap = 0; };
    parts.forEach((p, n) => {
      if (typeof p === 'number') { if (gap) gap -= p; else { flush(); out.push(p); } return; }
      if (typeof p !== 'string') return;
      while (k < list.length && list[k].part === n) { const { c, at } = list[k], extra = (g.between + (c.blank ? g.words : 0)) / size * 1000; if (gone[k]) gap += (c.down ? -c.down[0] * 1000 - extra : c.wide * 1000 + extra); else { jump(); kept += p.substr(at, c.n); } k++; }
      flush();
    });
    jump(); flush();
    const lead = run.op === "'" ? 'T* ' : run.op === '"' ? `${F(run.args[0])} Tw ${F(run.args[1])} Tc T* ` : '';
    this.change(run, `${lead}${Pdf.write(out)} TJ\n`);
  }
  path(path, fill, stroke, g, run) {
    const l = flatten(path, g.ctm), near = this.boxes.filter((b) => { const w = stroke ? g.width * Pdf.scaleOf(g.ctm) / 2 : 0, o = bounds(l); return meets([o[0] - w, o[1] - w - 1e-6, o[2] + w, o[3] + w + 1e-6], b); });
    if (!near.length ) return;
    const covers = l.every(plainRect) && l.every((s) => near.every((b) => { const o = bounds([s]); return inside(b, o) || !meets(o, b); }));
    if (covers) return;
    const inv = back(g.ctm); if (!inv) return;
    const w = stroke ? g.width * Pdf.scaleOf(g.ctm) / 2 : 0, rest = fill ? without(l.filter((s) => s.pts.length > 2), near) : [], line = stroke ? linesOutside(l, near, w) : [];
    const clip = run.next ? this.clipped(l, near, inv) : null;
    this.hush();
    this.shape(run, (rest.length ? `${draw(rest, inv, true)}${fill === 'evenodd' ? 'f*' : 'f'}\n` : '') + (line.length ? `${draw(line, inv, false)}S\n` : '') + (clip || (run.next ? `${this.again(l, inv)}${run.next === 'evenodd' ? 'W*' : 'W'} n\n` : 'n\n')));
  }
  again(l, inv) { return draw(l.map((s) => s.pts), inv, true); }
  clipped(l, near, inv) { const r = without(l, near); return r.length ? `${draw(r, inv, true)}W n\n` : '0 0 0 0 re W n\n'; }
  clip(path, how, g) {
    const { run } = this;
    if (!run || run.op === 'Do' || this.did === run.from || !path.length || !PAINT.has(run.op)) return;
    const l = flatten(path, g.ctm), near = this.boxes.filter((b) => meets(bounds(l), b));
    if (!near.length || l.every(plainRect)) return;
    const inv = back(g.ctm); if (inv && run.op === 'n') this.shape(run, this.clipped(l, near, inv));
  }
  * image(s, run, inline) {
    const m = run.g.ctm, q = around(m, [0, 0, 1, 1]), near = this.boxes.filter((b) => meets(q, b));
    if (!near.length) return;
    this.hush();
    const raw = !inline && run.args[0] instanceof Name ? run.res.dict('XObject')?.raw(run.args[0].name) : null; if (raw instanceof Ref) this.old.add(raw.num);
    if (near.some((b) => inside(q, b))) { this.change(run, '\n'); return; }
    const { from, to } = run, top = this.top, x = yield* this.dots(s, run, m, near);
    if (x && inline) { const name = this.fresh(run, this.t.add(x)); top.edits.push([from, to, `/${name} Do\n`]); return; }
    top.edits.push([from, to, x ? `/${this.fresh(run, this.t.add(x))} Do\n` : '\n']);
  }
  fresh(run, ref) { const had = run.res.dict('XObject'); let i = 0, n; do n = `ALb${this.count = (this.count || 0) + 1}`; while (had?.has(n) && i++ < 1e4); this.top.names.push([n, ref]); return n; }
  /** The picture without its dots under the boxes, or null if it can only be left out as a whole. */
  * dots(s, run, m, near) {
    const stencil = s.dict.get('ImageMask') === true; let o;
    try { o = Pdf.openPicture(s, run, stencil); if (o.blob) { yield null; const j = Pdf.jpeg(o.blob); o = { ...o, b: j.data, w: j.w, h: j.h, n: j.n, bits: 8, jpeg: true }; } else if (Pdf.unpack(s).with && /DCT/.test(Pdf.nameOf([].concat(s.dict.get('Filter')).at(-1)) || '')) o.jpeg = true; } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; this.notes.add('A picture under the box is packed in a way this program can’t read, so it was taken out as a whole.'); return null; }
    const { w, h, n, bits } = o, b = new Uint8Array(o.b), row = Math.ceil(w * n * bits / 8), white = stencil && !(o.decode?.[0] === 1);
    this.under(m, near, w, h, (y, a, z) => { if (bits === 8) b.fill(0, y * row + a * n, y * row + z * n); else for (let i = a * n * bits; i < z * n * bits; i++) { const k = y * row + (i >> 3); if (white) b[k] |= 128 >> (i & 7); else b[k] &= ~(128 >> (i & 7)); } });
    const d = s.dict.copy(); for (const k of ['Filter', 'DecodeParms', 'Length', 'Metadata', 'Alternates', 'OPI', 'PieceInfo', 'ID', 'StructParent']) d.map.delete(k);
    d.set('Width', w).set('Height', h).set('Type', N('XObject')).set('Subtype', N('Image'));
    if (typeof d.raw('ColorSpace') !== 'undefined' && d.raw('ColorSpace') instanceof Name) { const cs = run.res.dict('ColorSpace')?.raw(d.raw('ColorSpace').name); if (cs !== undefined) d.set('ColorSpace', cs); }
    if (!stencil) { d.set('BitsPerComponent', bits); if (!d.has('ColorSpace') || o.jpeg) d.set('ColorSpace', o.jpeg && d.has('ColorSpace') && Pdf.space(d.raw('ColorSpace'), this.doc, run.res).n === n ? d.raw('ColorSpace') : N(n === 1 ? 'DeviceGray' : n === 4 ? 'DeviceCMYK' : 'DeviceRGB')); }
    for (const k of ['SMask', 'Mask']) { const x = s.dict.get(k); if (x instanceof Stream) { const y = yield* this.dots(x, run, m, near); if (y) d.set(k, this.t.add(y)); else d.map.delete(k); } }
    if (o.jpeg) { const j = yield* Pdf.jpegWrite(b, w, h, n, 90); d.set('Filter', N('DCTDecode')); return new Stream(d.set('Length', j.length), j); }
    return Pdf.stream(this.doc, [...d.map], b);
  }
  under(m, near, w, h, f) {
    const inv = back(m);
    if (!inv) { for (let y = 0; y < h; y++) f(y, 0, w); return; }
    for (const [x0, y0, x1, y1] of near) {
      const poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => { const [u, v] = put(inv, x, y); return [u * w, (1 - v) * h]; }), top = Math.max(0, Math.floor(Math.min(...poly.map((p) => p[1])))), low = Math.min(h, Math.ceil(Math.max(...poly.map((p) => p[1]))));
      for (let y = top; y < low; y++) { const c = half(half(poly, (p) => p[1] - y), (p) => y + 1 - p[1]); if (!c.length) continue; const a = Math.max(0, Math.floor(Math.min(...c.map((p) => p[0])))), z = Math.min(w, Math.ceil(Math.max(...c.map((p) => p[0])))); if (z > a) f(y, a, z); }
    }
  }
  enter(x, raw, run) { this.stack.push({ edits: [], names: [], x, from: run.from, to: run.to, res: run.res }); }
  leave(x, raw) {
    const own = this.stack.pop(); if (!own.edits.length) return;
    if (raw instanceof Ref) this.old.add(raw.num);
    const b = cut(x.data(), own.edits), d = x.dict.copy(); for (const k of ['Filter', 'DecodeParms', 'Length', 'PieceInfo', 'Metadata']) d.map.delete(k);
    if (own.names.length) d.set('Resources', more(this.doc, x.dict.dict('Resources') || own.res, own.names));
    const name = this.fresh({ res: own.res }, this.t.add(Pdf.stream(this.doc, [...d.map], b)));
    this.top.edits.push([own.from, own.to, `/${name} Do\n`]);
  }
}
const more = (doc, res, names) => { const r = res.copy(), x = (r.dict('XObject') || new Dict(doc)).copy(); for (const [n, ref] of names) x.set(n, ref); return r.set('XObject', x); };
function cut(b, edits) {
  const parts = []; let at = 0;
  for (const [from, to, s] of edits.sort((p, q) => p[0] - q[0])) { if (from < at) continue; parts.push(b.subarray(at, from), Pdf.bytes('\n' + s)); at = to; }
  parts.push(b.subarray(at));
  return Pdf.join(parts);
}
/** The words of these letters, for looking whether they are somewhere else. */
const wordsOf = (gone) => { const t = Pdf.buildText(gone).s, out = new Set(); for (const line of t.split(/[\n\t]/)) for (const w of line.split(/\s+/)) { const k = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); if (k.length > 2 || /\d\d/.test(k)) out.add(k); } return [...out]; };

/** Goes over one page with the knife and puts the new drawing in the place of the old one. */
function* carve(t, p, knife, run) {
  const { doc } = t;
  knife.run = run;
  let whole = null; const see = run.stream; run.stream = function (b, res) { if (!whole) whole = b; return see.call(this, b, res); };
  yield* run.page(p, Pdf.ONE);
  const { edits, names } = knife.top, res = doc.get(doc.inherited(p, 'Resources'));
  if (edits.length) t.edit(p.ref, (d) => { d.set('Contents', t.add(Pdf.stream(doc, [], cut(whole, edits)))); if (names.length) d.set('Resources', more(doc, res instanceof Dict ? res : new Dict(doc), names)); });
}
/** Takes away the letters that are in the file but aren't seen. */
class Ghosts extends Knife {
  constructor(doc, t) { super(doc, [], t); this.image = function* () {}; this.path = this.clip = undefined; this.op = undefined; }
  glyphs(list, font, g, run) { if (g.mode !== 3) return; this.letter = () => true; super.glyphs(list, font, g, run); }
}
function* dropUnseen(t) {
  const old = new Set();
  for (let n = 0; n < t.doc.pages.length; n++) { const p = t.doc.pages[n]; if (!p.ref) Pdf.flatPages(t); const k = new Ghosts(t.doc, t); yield* carve(t, t.doc.pages[n], k, new Run(t.doc, k, { most: 60000 })); for (const v of k.old) old.add(v); }
  if (old.size) yield* forget(t, old);
}
/** Blacks out boxes: Map of page to a list of [x0, y0, x1, y1] in the measure of the page. Works as a generator, and gives
 *  { words, notes }. The file must be written with Pdf.clean afterwards. */
function* blackout(t, map, { color = [0] } = {}) {
  const { doc } = t, all = [], notes = new Set(), ids = new Map(), old = new Set();
  for (const [n, list] of map) {
    const page = doc.pages[n]; if (!page || !list.length) continue;
    if (!page.ref) Pdf.flatPages(t);
    const boxes = list.map(upright), p = doc.pages[n], knife = new Knife(doc, boxes, t), run = new Run(doc, knife, { most: 120000 });
    yield* carve(t, p, knife, run);
    all.push(...knife.gone); for (const s of knife.notes) notes.add(s); for (const n of knife.old) old.add(n);
    if (knife.ids.size) ids.set(n, knife.ids);
    t.edit(p.ref, (d) => { for (const k of ['Thumb', 'PieceInfo', 'Metadata']) d.map.delete(k); });
    dropUnder(t, p.ref, boxes);
    Pdf.drawOver(t, p.ref, `q ${P(...color)} ${color.length === 1 ? 'g' : 'rg'} ${boxes.map((b) => `${P(b[0], b[1], b[2] - b[0], b[3] - b[1])} re`).join(' ')} f Q\n`);
  }
  if (ids.size) hushTree(t, ids);
  if (old.size) yield* forget(t, old);
  return { words: wordsOf(all), notes: [...notes] };
}
/** Which pictures and parts a page or a part of it really draws, by the names it has for them. */
function* uses(doc, go) {
  const names = new Set(), take = (run) => { if (run.op === 'Do' && run.args[0] instanceof Name) names.add(run.args[0].name); };
  const run = new Run(doc, { all: true, flat: true, enter(x, raw, r) { take(r); return !x.dict.has('Resources'); }, * image(s, r, inline) { if (!inline) take(r); } }, { most: 60000 });
  try { yield* go(run); } catch (e) { if (e instanceof Pdf.Trouble) return null; throw e; }
  return names;
}
/** The first pictures would stay in the file, as long as a list still names them, though nobody draws them any more. */
function* forget(t, old) {
  const { doc } = t, had = (r) => { const x = r instanceof Dict && r.dict('XObject'); return x ? [...x.map].filter(([, v]) => v instanceof Ref && old.has(v.num)).map(([k]) => k) : []; };
  const less = (r, gone) => { const c = r.copy(), x = r.dict('XObject').copy(); for (const k of gone) x.map.delete(k); return c.set('XObject', x); };
  for (const p of doc.pages) { const r = doc.get(doc.inherited(p, 'Resources')), l = had(r); if (!l.length || !p.ref) continue; const used = yield* uses(doc, (run) => run.page(p, Pdf.ONE)), gone = used ? l.filter((k) => !used.has(k)) : []; if (gone.length) t.edit(p.ref, (d) => d.set('Resources', less(r, gone))); }
  for (const n of doc.numbers()) { const x = doc.get(new Ref(n)); if (!(x instanceof Stream) || x.dict.name('Subtype') !== 'Form') continue; const r = x.dict.dict('Resources'), l = had(r); if (!l.length) continue; const used = yield* uses(doc, (run) => run.stream(x.data(), r)), gone = used ? l.filter((k) => !used.has(k)) : []; if (gone.length) t.set(n, new Stream(x.dict.copy().set('Resources', less(r, gone)), x.body)); }
  // What stands above the pages would keep them too.
  for (const n of doc.numbers()) { const d = doc.get(new Ref(n)); if (!(d instanceof Dict) || d.name('Type') !== 'Pages' || !had(d.dict('Resources')).length) continue; for (const p of doc.pages) if (p.ref && !p.dict.has('Resources')) { const r = doc.inherited(p, 'Resources'); if (r) t.edit(p.ref, (q) => q.set('Resources', r)); } t.edit(new Ref(n), (q) => q.map.delete('Resources')); }
}
/** Marks, links and fields under a box go as a whole. */
function dropUnder(t, page, boxes) {
  const { doc } = t, l = doc.get(page).get('Annots'), gone = [], dead = [];
  if (!Array.isArray(l)) return;
  for (const r of l) { const d = doc.get(r), b = d instanceof Dict && d.numbers('Rect', 4); if (!b || !boxes.some((q) => { const o = meet(upright(b), q); return o && o[2] - o[0] > 0.5 && o[3] - o[1] > 0.5; })) continue; if (r instanceof Ref) gone.push(r.num); else dead.push(r); if (d.name('Subtype') === 'Widget') loseValue(t, r); }
  if (gone.length) Pdf.dropMarks(t, page, gone);
  if (dead.length) t.edit(page, (d) => d.set('Annots', (d.get('Annots') || []).filter((r) => !dead.includes(r))));
}
function loseValue(t, r) {
  const { doc } = t, form = doc.root.dict('AcroForm'); if (!form) return;
  for (let q = r, i = 0; q instanceof Ref && i < 40; i++) { const d = doc.get(q); if (!(d instanceof Dict)) break; const next = d.raw('Parent'); t.edit(q, (x) => { for (const k of ['V', 'DV', 'RV', 'I', 'TU']) x.map.delete(k); }); q = next; }
  // The same value can be shown in other places too.
  const f = r instanceof Ref && Pdf.fields(doc).find((x) => x.spots.some((s) => s.ref.num === r.num));
  for (const s of f?.spots || []) if (f.kind !== 'tick' && f.kind !== 'radio') t.edit(s.ref, (d) => { d.map.delete('AP'); });
  const ref = t.part(t.rootRef, 'AcroForm');
  t.edit(ref, (d) => { d.map.delete('XFA'); const f = d.get('Fields'); if (Array.isArray(f)) d.map.set('Fields', f.filter((x) => !(x instanceof Ref && r instanceof Ref && x.num === r.num))); });
}
/** The tree for reading aloud can say the same words once more. */
function hushTree(t, ids) {
  const { doc } = t, root = doc.root.dict('StructTreeRoot'); if (!root) return;
  const pageOf = new Map(); doc.pages.forEach((p, i) => p.ref && pageOf.set(p.ref.num, i));
  const seen = new Set();
  const walk = (x, page, deep) => {
    if (deep > 100) return false;
    if (x instanceof Ref) { if (seen.has(x.num)) return false; seen.add(x.num); }
    const v = doc.get(x);
    if (Array.isArray(v)) { let any = false; for (const k of v) any = walk(k, page, deep + 1) || any; return any; }
    if (typeof v === 'number') return !!ids.get(page)?.has(v);
    if (!(v instanceof Dict)) return false;
    const pg = v.raw('Pg'), here = pg instanceof Ref && pageOf.has(pg.num) ? pageOf.get(pg.num) : page;
    if (v.name('Type') === 'MCR') return !!ids.get(here)?.has(v.num('MCID', -1));
    const any = v.has('K') && walk(v.raw('K'), here, deep + 1);
    if (any && x instanceof Ref && ['ActualText', 'Alt', 'E', 'T'].some((k) => v.has(k))) t.edit(x, (d) => { for (const k of ['ActualText', 'Alt', 'E', 'T']) d.map.delete(k); });
    return any;
  };
  walk(root.raw('K'), null, 0);
}

/** Looks through a whole file for words: every page, and every piece of text in it. [{ word, page, count }] or { word, where }. */
function* findWords(doc, list) {
  const out = [], low = list.map((w) => Pdf.plainText(w).t).filter(Boolean);
  if (!low.length) return out;
  const boundary = (s, i, n) => !/[\p{L}\p{N}]/u.test(s[i - 1] || '') && !/[\p{L}\p{N}]/u.test(s[i + n] || ''), count = (s, w) => { let n = 0; for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + w.length)) if (boundary(s, i, w.length)) n++; return n; };
  for (let i = 0; i < doc.pages.length; i++) { let s = ''; try { s = Pdf.plainText((yield* Pdf.textSteps(doc, doc.pages[i])).s).t; } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; } low.forEach((w, k) => { const n = count(s, w); if (n) out.push({ word: list[k], page: i, count: n }); }); yield null; }
  const inInfo = doc.trailer.raw('Info'), marks = new Map(); doc.pages.forEach((p, i) => { for (const r of Array.isArray(p.dict.get('Annots')) ? p.dict.get('Annots') : []) if (r instanceof Ref) marks.set(r.num, i); });
  const said = new Set(), looks = function* (d) { const ear = new Pdf.Ear(); try { yield* new Run(doc, ear, { most: 3000 }).mark(d, Pdf.ONE); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; } return Pdf.plainText(Pdf.buildText(ear.all).s).t; }, tell = (w, where, page) => { const k = `${w} ${where} ${page}`; if (!said.has(k)) { said.add(k); out.push({ word: w, where, page }); } };
  let n = 0;
  for (const num of doc.numbers()) {
    const x = doc.get(new Ref(num)), where = inInfo instanceof Ref && inInfo.num === num ? 'details' : marks.has(num) ? 'marks' : 'other';
    const see = (v, deep, key) => { if (typeof v === 'string') { if (v.length < 3 || key === 'ID' || key === 'Contents' && x instanceof Dict && x.has('ByteRange')) return; const s = Pdf.plainText(words(v)).t; low.forEach((w, k) => { if (count(s, w)) tell(list[k], x instanceof Dict && x.has('Title') && where === 'other' ? 'contents' : where, marks.get(num)); }); } else if (deep < 40) { if (Array.isArray(v)) for (const q of v) see(q, deep + 1, key); else if (v instanceof Dict) for (const [k, q] of v.map) see(q, deep + 1, k); } };
    see(x instanceof Stream ? x.dict : x, 0, '');
    if (where === 'marks' && x instanceof Dict && x.has('AP')) { const s = yield* looks(x); low.forEach((w, k) => { if (count(s, w)) tell(list[k], 'marks', marks.get(num)); }); }
    if (x instanceof Stream && /^(Metadata|EmbeddedFile)$/.test(x.dict.name('Type') || '')) { const s = Pdf.plainText(new TextDecoder().decode(x.data(32 << 20))).t; low.forEach((w, k) => { if (count(s, w)) tell(list[k], x.dict.name('Type') === 'Metadata' ? 'details' : 'files'); }); }
    if (!(++n & 255)) yield null;
  }
  return out;
}
/** The same words in the contents, the details, the notes, the descriptions and the names of fields become three dots. What is seen on a page stays. */
function hushWords(t, list) {
  const { doc } = t, KEYS = new Set(['Title', 'Subject', 'Keywords', 'Author', 'Creator', 'Producer', 'Contents', 'TU', 'TM', 'Alt', 'ActualText', 'E', 'Subj', 'Desc', 'T']), low = list.filter((w) => w.trim()).map((w) => new RegExp(`(?<![\\p{L}\\p{N}])${w.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu')); let n = 0;
  if (!low.length) return 0;
  const go = (x, deep) => {
    if (deep > 40) return x;
    if (Array.isArray(x)) { const l = x.map((v) => go(v, deep + 1)); return l.some((v, i) => v !== x[i]) ? l : x; }
    if (!(x instanceof Dict) || x.has('ByteRange')) return x;
    let c = null; const seen = x.name('Subtype') === 'FreeText', field = x.has('FT') || x.name('Subtype') === 'Widget' || x.has('Kids');
    for (const [k, v] of x.map) {
      if (typeof v === 'string') { if (!KEYS.has(k) || (seen && k === 'Contents') ) continue; const s = words(v); let to = s; for (const r of low) to = to.replace(r, '…'); if (to !== s) { if (field && k === 'T') to += n + 1; (c ||= x.copy()).map.set(k, string(to)); n++; if (k === 'Contents') c.map.delete('RC'); } } else { const w = go(v, deep + 1); if (w !== v) (c ||= x.copy()).map.set(k, w); }
    }
    return c || x;
  };
  for (const num of doc.numbers()) {
    const x = doc.get(new Ref(num));
    if (x instanceof Stream) { if (x.dict.name('Type') === 'Metadata') { const s = new TextDecoder().decode(x.data(32 << 20)); if (low.some((r) => (r.lastIndex = 0, r.test(s)))) { t.set(num, null); n++; } } continue; }
    const y = go(x, 0); if (y !== x) t.set(num, y);
  }
  const root = doc.root.raw('Metadata'); if (root instanceof Ref && doc.get(root) === null) t.root((d) => d.map.delete('Metadata'));
  return n;
}
/** Which letters of a page lie under these boxes now? There shouldn't be any. */
function lettersUnder(doc, n, boxes) { const k = new Knife(doc, boxes.map(upright), null); k.hush = () => {}; k.change = () => {}; k.image = function* () {}; k.enter = k.leave = undefined; k.path = k.clip = undefined; const r = new Run(doc, k, { most: 60000 }); k.run = r; Pdf.finish(r.page(doc.pages[n], Pdf.ONE)); return k.gone.map((x) => x.c.text).join('').trim(); }
Object.assign(Pdf, { dropUnseen, blackout, findWords, hushWords, lettersUnder });
})();
