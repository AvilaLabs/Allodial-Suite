// Goes through the drawing of a page, one step after the other, and tells a `sink` what is to be drawn where. draw.js paints it,
// text.js collects the letters, and blackout.js finds out what lies under a box. A page can be long, so this is a generator
// that rests every few milliseconds. It gives back a promise if it has to wait for the browser to read a picture.
'use strict';

(() => {
const { MOST, Trouble, mul, Dict, Stream, Reader, Cmd, END, Name, Ref, isName, nameOf, GRAY, RGB, CMYK } = Pdf;
const now = () => performance.now();
const start = () => ({ ctm: Pdf.ONE, base: Pdf.ONE, fill: { space: GRAY, c: [0], rgb: 0 }, stroke: { space: GRAY, c: [0], rgb: 0 }, width: 1, cap: 0, join: 0, miter: 10, dash: null, dashAt: 0, alpha: 1, alphaStroke: 1, blend: 'Normal', mask: null, font: null, size: 0, between: 0, words: 0, across: 1, lead: 0, rise: 0, mode: 0, clip: null });

/** What isn't meant to be seen, from the list of layers in the file. */
function layers(doc) {
  if (doc.layersOff) return doc.layersOff;
  const off = (doc.layersOff = new Set()), p = doc.root.dict('OCProperties'), d = p?.dict('D');
  if (!d) return off;
  const num = (l) => (Array.isArray(l) ? l.filter((r) => r instanceof Ref).map((r) => r.num) : []);
  if (d.name('BaseState') === 'OFF') { for (const n of num(p.get('OCGs'))) off.add(n); for (const n of num(d.get('ON'))) off.delete(n); }
  for (const n of num(d.get('OFF'))) off.add(n);
  return off;
}
function shown(doc, x) {
  const d = doc.get(x);
  if (!(d instanceof Dict)) return true;
  const off = layers(doc);
  if (isName(d.get('Type'), 'OCMD')) {
    const l = d.raw('OCGs'), v = doc.get(l), all = l instanceof Ref && v instanceof Dict ? [l] : Array.isArray(v) ? v : [], on = all.filter((r) => r instanceof Ref).map((r) => !off.has(r.num));
    if (!on.length) return true;
    const p = d.name('P') || 'AnyOn';
    return p === 'AllOn' ? on.every(Boolean) : p === 'AnyOff' ? on.some((q) => !q) : p === 'AllOff' ? on.every((q) => !q) : on.some(Boolean);
  }
  return !(x instanceof Ref) || !off.has(x.num);
}

class Run {
  constructor(doc, sink, { most = MOST.page, slice = 12 } = {}) {
    this.doc = doc; this.sink = sink; this.end = now() + most; this.slice = slice; this.rest = now() + slice;
    this.ops = 0; this.deep = 0; this.hide = 0; this.notes = new Set(); this.path = []; this.x = this.y = 0; this.marks = [];
    this.g = start();
  }
  font(d) { this.doc.fonts ||= new Map(); let f = this.doc.fonts.get(d); if (!f) { f = new Pdf.Font(d, this.doc); this.doc.fonts.set(d, f); } return f; }

  /** The whole page. `m` goes from the page to the picture. */
  * page(page, m) {
    this.g.ctm = this.g.base = m;
    const c = page.dict.get('Contents'), list = Array.isArray(c) ? c.map((x) => this.doc.get(x)) : [c], parts = [];
    for (const s of list) if (s instanceof Stream) { parts.push(s.data(), new Uint8Array([10])); }
    const res = this.doc.get(this.doc.inherited(page, 'Resources'));
    yield* this.stream(parts.length === 2 ? parts[0] : Pdf.join(parts), res instanceof Dict ? res : new Dict(this.doc));
  }
  /** The drawing of a mark on the page, fitted into its box. */
  * mark(d, m, stream) {
    const s = stream || appearance(d), rect = d.numbers('Rect', 4);
    if (!s || !rect) return;
    const r = Pdf.upright(rect), box = s.dict.numbers('BBox', 4), fm = s.dict.numbers('Matrix', 6) || Pdf.ONE;
    if (!box) return;
    const a = Pdf.around(fm, Pdf.upright(box)), sx = a[2] - a[0] ? (r[2] - r[0]) / (a[2] - a[0]) : 1, sy = a[3] - a[1] ? (r[3] - r[1]) / (a[3] - a[1]) : 1;
    this.g = start(); this.g.base = m;
    this.g.ctm = mul(m, [sx, 0, 0, sy, r[0] - a[0] * sx, r[1] - a[1] * sy]);
    this.sink.save?.();
    yield* this.form(s, new Dict(this.doc));
    this.sink.restore?.();
  }

  * stream(b, res) {
    if (++this.deep > MOST.forms) { this.deep--; return; }
    const r = new Reader(b), stack = [], args = [], hide = this.hide, marks = this.marks.length;
    let from = -1, wild = 0;
    const path = this.path; this.path = [];
    const was = this.res; this.res = res;
    for (;;) {
      r.space();
      if (!args.length) from = r.at;
      let x;
      try { x = r.next(); } catch { break; }
      if (x === END) break;
      if (!(x instanceof Cmd)) { args.push(x); if (args.length > 64) args.shift(); continue; }
      if (++this.ops > MOST.ops) throw new Trouble('This page has too much on it, so only a part is shown.', 'heavy');
      if (!(this.ops & 63)) {
        const t = now();
        if (t > this.end) throw new Trouble('This page takes too long to draw, so only a part is shown.', 'heavy');
        if (t > this.rest) { yield null; this.rest = now() + this.slice; }
      }
      const c = x.cmd;
      this.op = c; this.args = args; this.from = from; this.to = r.at; this.bytes = b;
      if (c === 'q') { if (stack.length < 2000) { stack.push(this.g); this.g = { ...this.g }; this.sink.save?.(); } } else if (c === 'Q') { if (stack.length) { this.g = stack.pop(); this.sink.restore?.(); } } else if (c === 'BI') { const s = this.inline(r); this.to = r.at; if (s && !this.hide) yield* this.image(s, true); } else {
        const f = OPS[c];
        if (f) { const more = f.call(this, args); if (more) yield* more; wild = 0; } else if (++wild > 2000) break; // this isn't a drawing
      }
      this.sink.op?.(this);
      args.length = 0;
    }
    while (stack.length) { this.g = stack.pop(); this.sink.restore?.(); }
    while (this.marks.length > marks) this.unmark();
    this.hide = hide; this.path = path; this.res = was; this.deep--;
  }
  unmark() { const m = this.marks.pop(); if (m?.off) this.hide--; if (m) this.sink.unmark?.(m); }

  inline(r) {
    const d = new Dict(this.doc), LONG = { BPC: 'BitsPerComponent', CS: 'ColorSpace', D: 'Decode', DP: 'DecodeParms', F: 'Filter', H: 'Height', IM: 'ImageMask', I: 'Interpolate', W: 'Width' };
    for (;;) {
      const k = r.next();
      if (k === END) return null;
      if (k instanceof Cmd) { if (k.cmd === 'ID') break; continue; }
      if (!(k instanceof Name)) continue;
      const v = r.next();
      if (v instanceof Cmd) { if (v.cmd === 'ID') break; continue; }
      d.set(LONG[k.name] || k.name, v);
    }
    const { b } = r, at = r.at + 1;
    let end = -1;
    if (!d.has('Filter')) {
      const n = d.get('ImageMask') === true ? 1 : Pdf.space(d.raw('ColorSpace') ?? null, this.doc, this.res).n || 1, bits = d.get('ImageMask') === true ? 1 : d.num('BitsPerComponent', 8);
      const long = (d.num('Width') * n * bits + 7 >> 3) * d.num('Height');
      if (long >= 0 && at + long <= b.length && /^\s*EI\b/.test(Pdf.raw(b, at + long, Math.min(b.length, at + long + 8)))) end = at + long;
    }
    if (end < 0) {
      for (let i = at; i < b.length - 1; i++) {
        if (b[i] !== 69 || b[i + 1] !== 73 || !Pdf.SPACE[b[i - 1]] || !(i + 2 >= b.length || Pdf.SPACE[b[i + 2]])) continue;
        let ok = true; // what follows has to look like a drawing and not like a picture
        for (let k = i + 2; k < Math.min(b.length, i + 14); k++) if (b[k] > 126 || (b[k] < 32 && !Pdf.SPACE[b[k]])) ok = false;
        if (ok) { end = i; break; }
      }
      if (end < 0) end = b.length;
    }
    r.at = end;
    r.space();
    if (b[r.at] === 69) r.at += 2;
    return new Stream(d, b.subarray(at, end));
  }

  // ---- colours ----------------------------------------------------------------------------------------------------------------

  color(which, space, c) { if (this.plain) return; this.g[which] = { space, c, rgb: space.rgb(c) }; }
  * choose(which, args) {
    if (this.plain) return;
    const cur = this.g[which], last = args[args.length - 1];
    if (!(last instanceof Name)) { const c = args.filter((v) => typeof v === 'number'); while (c.length < cur.space.n) c.push(0); if (cur.space.name !== 'Pattern') this.color(which, cur.space, c); return; }
    const p = this.res.dict('Pattern')?.get(last.name), d = p instanceof Stream ? p.dict : p;
    if (!(d instanceof Dict)) return;
    const base = cur.space.base, c = args.filter((v) => typeof v === 'number'), rgb = base && c.length ? base.rgb(c) : 0;
    const made = this.sink.pattern ? yield* this.sink.pattern(this, p, d, rgb) : null;
    this.g[which] = { space: cur.space, c, rgb, pattern: made || { none: true } };
  }

  // ---- text ----------------------------------------------------------------------------------------------------------------------

  * show(parts) {
    const { g } = this, f = g.font;
    if (!f || !this.tm) return;
    const list = [], glyph = [g.size * g.across, 0, 0, g.size, 0, g.rise];
    for (let p = 0; p < parts.length; p++) {
      const s = parts[p];
      if (typeof s === 'number') { const d = -s / 1000 * g.size; this.tm = mul(this.tm, f.vertical ? [1, 0, 0, 1, 0, d] : [1, 0, 0, 1, d * g.across, 0]); continue; }
      if (typeof s !== 'string') continue;
      let at = 0;
      for (const c of f.read(s)) {
        let m = mul(this.g.ctm, mul(this.tm, glyph));
        if (c.down) m = mul(m, [1, 0, 0, 1, -c.down[1], -c.down[2]]);
        list.push({ c, m, part: p, at });
        at += c.n;
        const extra = g.between + (c.blank ? g.words : 0);
        this.tm = mul(this.tm, c.down ? [1, 0, 0, 1, 0, c.down[0] * g.size + extra] : [1, 0, 0, 1, (c.wide * g.size + extra) * g.across, 0]);
      }
    }
    if (this.hide) return;
    if (f.lost) this.notes.add('letters');
    if (list.length) this.sink.glyphs?.(list, f, g, this);
    if (f.procs && !this.sink.flat && g.mode !== 3) for (const { c, m } of list) if (c.proc) {
      const keep = this.g, plain = this.plain, tm = [this.tm, this.line], own = f.dict.dict('Resources');
      this.g = { ...keep, ctm: mul(m, f.matrix), base: keep.base, stroke: keep.fill, width: 1, dash: null, cap: 0, join: 0 };
      this.sink.save?.();
      yield* this.stream(c.proc.data(), own || this.res);
      this.sink.restore?.();
      this.g = keep; this.plain = plain; [this.tm, this.line] = tm;
    }
  }

  // ---- things ------------------------------------------------------------------------------------------------------------------------

  * image(s, inline) { if (this.sink.image) yield* this.sink.image(s, this, inline); }
  * object(name) {
    const raw = this.res.dict('XObject')?.raw(name), x = this.doc.get(raw);
    if (!(x instanceof Stream) || this.hide) return;
    if (!this.sink.all && x.dict.has('OC') && !shown(this.doc, x.dict.raw('OC'))) return;
    const kind = x.dict.name('Subtype');
    if (kind === 'Image') return yield* this.image(x, false);
    if (kind !== 'Form' && !x.dict.has('BBox')) return;
    this.open ||= new Set();
    if (this.open.has(x)) return; // it would draw itself
    this.open.add(x);
    const keep = this.g;
    this.g = { ...keep };
    this.sink.save?.();
    if (this.sink.enter?.(x, raw, this) !== false) yield* this.form(x, this.res);
    this.sink.leave?.(x, raw, this);
    this.sink.restore?.();
    this.g = keep;
    this.open.delete(x);
  }
  * form(x, outer) {
    const { g } = this, m = x.dict.numbers('Matrix', 6), box = x.dict.numbers('BBox', 4), tm = [this.tm, this.line], base = g.base;
    if (m) g.ctm = mul(g.ctm, m);
    g.base = g.ctm;
    if (box) { const [a, b, c, d] = Pdf.upright(box); this.sink.clip?.([0, a, b, 1, c, b, 1, c, d, 1, a, d, 3], 'nonzero', g); }
    const res = x.dict.dict('Resources') || outer, group = x.dict.dict('Group');
    const layer = group && this.sink.group ? this.sink.group(group, g, res) : null;
    if (layer) { g.alpha = g.alphaStroke = 1; g.blend = 'Normal'; g.mask = null; }
    try { yield* this.stream(x.data(), res); } finally { if (layer) this.sink.ungroup(layer); }
    g.base = base; [this.tm, this.line] = tm;
  }
  * settings(d) {
    const { g } = this;
    for (const [k, r] of d.map) {
      const v = this.doc.get(r);
      if (k === 'LW' && typeof v === 'number') g.width = v; else if (k === 'LC') g.cap = v | 0; else if (k === 'LJ') g.join = v | 0; else if (k === 'ML' && v > 0) g.miter = v;
      else if (k === 'D' && Array.isArray(v)) OPS.d.call(this, [this.doc.get(v[0]), v[1]]);
      else if (k === 'Font' && Array.isArray(v)) { const f = this.doc.get(v[0]); if (f instanceof Dict) { g.font = this.font(f); g.size = v[1] || 0; } } else if (k === 'ca' && typeof v === 'number') g.alpha = Pdf.clamp(v, 0, 1); else if (k === 'CA' && typeof v === 'number') g.alphaStroke = Pdf.clamp(v, 0, 1);
      else if (k === 'BM') { const l = Array.isArray(v) ? v.map((q) => nameOf(this.doc.get(q))) : [nameOf(v)]; g.blend = l.find((q) => Pdf.BLENDS?.[q] || q === 'Normal') || 'Normal'; } else if (k === 'SMask') { if (v instanceof Dict && this.sink.mask) g.mask = yield* this.sink.mask(v, this); else g.mask = null; }
    }
  }
  paint(fill, stroke) {
    if (this.path.length && !this.hide) this.sink.path?.(this.path, fill, stroke, this.g, this);
    this.clipNow();
  }
  clipNow() { if (this.next) { this.sink.clip?.(this.path, this.next, this.g); this.next = null; } this.path = []; }
}

/** The drawing of a mark, for how it looks when nobody touches it. */
function appearance(d, state) {
  const ap = d.dict('AP');
  let n = ap?.get('N');
  if (n instanceof Stream) return n;
  if (!(n instanceof Dict)) return null;
  n = n.get(state ?? d.name('AS') ?? 'Off');
  return n instanceof Stream ? n : null;
}

const n = (a, i) => (typeof a[i] === 'number' ? a[i] : 0);
const OPS = {
  cm(a) { this.g.ctm = mul(this.g.ctm, [n(a, 0), n(a, 1), n(a, 2), n(a, 3), n(a, 4), n(a, 5)]); },
  w(a) { this.g.width = Math.abs(n(a, 0)); }, J(a) { this.g.cap = n(a, 0); }, j(a) { this.g.join = n(a, 0); }, M(a) { this.g.miter = Math.max(1, n(a, 0)); },
  d(a) { const l = (Array.isArray(a[0]) ? a[0] : []).filter((v) => typeof v === 'number' && v >= 0).slice(0, 64); this.g.dash = l.some((v) => v > 0) ? l : null; this.g.dashAt = n(a, 1); },
  gs(a) { const d = a[0] instanceof Name && this.res.dict('ExtGState')?.dict(a[0].name); return d ? this.settings(d) : null; },
  m(a) { this.path.push(0, (this.x = n(a, 0)), (this.y = n(a, 1))); },
  l(a) { this.path.push(this.path.length ? 1 : 0, (this.x = n(a, 0)), (this.y = n(a, 1))); },
  c(a) { this.path.push(2, n(a, 0), n(a, 1), n(a, 2), n(a, 3), (this.x = n(a, 4)), (this.y = n(a, 5))); },
  v(a) { this.path.push(2, this.x, this.y, n(a, 0), n(a, 1), (this.x = n(a, 2)), (this.y = n(a, 3))); },
  y(a) { this.path.push(2, n(a, 0), n(a, 1), n(a, 2), n(a, 3), (this.x = n(a, 2)), (this.y = n(a, 3))); },
  h() { if (this.path.length) this.path.push(3); },
  re(a) { const x = n(a, 0), y = n(a, 1), w = n(a, 2), h = n(a, 3); this.path.push(0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 3); this.x = x; this.y = y; },
  S() { this.paint(null, true); }, s() { OPS.h.call(this); this.paint(null, true); },
  f() { this.paint('nonzero', false); }, F() { this.paint('nonzero', false); }, 'f*'() { this.paint('evenodd', false); },
  B() { this.paint('nonzero', true); }, 'B*'() { this.paint('evenodd', true); }, b() { OPS.h.call(this); this.paint('nonzero', true); }, 'b*'() { OPS.h.call(this); this.paint('evenodd', true); },
  n() { this.clipNow(); }, W() { this.next = 'nonzero'; }, 'W*'() { this.next = 'evenodd'; },
  g(a) { this.color('fill', GRAY, [n(a, 0)]); }, G(a) { this.color('stroke', GRAY, [n(a, 0)]); },
  rg(a) { this.color('fill', RGB, [n(a, 0), n(a, 1), n(a, 2)]); }, RG(a) { this.color('stroke', RGB, [n(a, 0), n(a, 1), n(a, 2)]); },
  k(a) { this.color('fill', CMYK, [n(a, 0), n(a, 1), n(a, 2), n(a, 3)]); }, K(a) { this.color('stroke', CMYK, [n(a, 0), n(a, 1), n(a, 2), n(a, 3)]); },
  cs(a) { const s = this.space(a[0]); this.color('fill', s, [...s.first]); }, CS(a) { const s = this.space(a[0]); this.color('stroke', s, [...s.first]); },
  sc(a) { return this.choose('fill', a); }, scn(a) { return this.choose('fill', a); }, SC(a) { return this.choose('stroke', a); }, SCN(a) { return this.choose('stroke', a); },
  * sh(a) { const x = a[0] instanceof Name && this.res.dict('Shading')?.get(a[0].name); if (x && !this.hide && this.sink.shade) yield* this.sink.shade(x, this); },
  BT() { this.tm = this.line = Pdf.ONE; this.sink.textStart?.(); }, ET() { this.sink.textEnd?.(this.g); },
  Tc(a) { this.g.between = n(a, 0); }, Tw(a) { this.g.words = n(a, 0); }, Tz(a) { this.g.across = n(a, 0) / 100; }, TL(a) { this.g.lead = n(a, 0); }, Ts(a) { this.g.rise = n(a, 0); }, Tr(a) { this.g.mode = n(a, 0); },
  Tf(a) { const d = a[0] instanceof Name && this.res.dict('Font')?.dict(a[0].name); this.g.font = d ? this.font(d) : this.font(this.doc.anyFont ||= new Dict(this.doc, [['Type', Pdf.N('Font')], ['Subtype', Pdf.N('Type1')], ['BaseFont', Pdf.N('Helvetica')]])); this.g.size = n(a, 1); },
  Td(a) { this.tm = this.line = mul(this.line || Pdf.ONE, [1, 0, 0, 1, n(a, 0), n(a, 1)]); }, TD(a) { this.g.lead = -n(a, 1); OPS.Td.call(this, a); },
  Tm(a) { this.tm = this.line = [n(a, 0), n(a, 1), n(a, 2), n(a, 3), n(a, 4), n(a, 5)]; }, 'T*'() { OPS.Td.call(this, [0, -this.g.lead]); },
  Tj(a) { return this.show([a[0]]); }, TJ(a) { return this.show(Array.isArray(a[0]) ? a[0] : []); },
  "'"(a) { OPS['T*'].call(this); return this.show([a[0]]); }, '"'(a) { this.g.words = n(a, 0); this.g.between = n(a, 1); OPS['T*'].call(this); return this.show([a[2]]); },
  Do(a) { return a[0] instanceof Name ? this.object(a[0].name) : null; },
  d0() {}, d1() { this.plain = true; },
  BMC(a) { this.marks.push({ tag: nameOf(a[0]) }); this.sink.mark?.(this.marks[this.marks.length - 1]); },
  BDC(a) {
    const tag = nameOf(a[0]), raw = a[1] instanceof Name ? this.res.dict('Properties')?.raw(a[1].name) : a[1], d = this.doc.get(raw), m = { tag, d: d instanceof Dict ? d : null, id: d instanceof Dict && typeof d.get('MCID') === 'number' ? d.get('MCID') : null };
    if (tag === 'OC' && !this.sink.all && !shown(this.doc, raw)) { m.off = true; this.hide++; }
    this.marks.push(m); this.sink.mark?.(m);
  },
  EMC() { this.unmark(); }, MP() {}, DP() {}, BX() {}, EX() {}, ri() {}, i() {}, EI() {},
};
Run.prototype.space = function (x) { return Pdf.space(x, this.doc, this.res); };
/** To the end at once, for everything that doesn't wait for the browser. */
Pdf.finish = (steps) => { for (const _ of steps); };
Object.assign(Pdf, { Run, appearance, shown });
})();
