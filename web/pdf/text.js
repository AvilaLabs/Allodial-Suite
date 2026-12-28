// The words of a page, in the order in which people read them, and where each letter stands. For selecting, searching,
// copying and reading aloud.
'use strict';

(() => {
const { Run, finish, Dict, Stream, Ref, nameOf, words, MOST } = Pdf;

/** Only listens to the letters. */
class Ear {
  constructor() { this.all = []; this.marks = []; this.flat = true; }
  mark(m) { this.marks.push(m); }
  unmark() { const m = this.marks.pop(); if (m?.said) spread(m.said, m.t); }
  glyphs(list, font, g, run) {
    let id = -1, says = null;
    for (const m of this.marks) { if (m.id !== null) id = m.id; if (m.d?.has('ActualText')) says = m; }
    const form = run.open?.size ? -1 : id; // numbers inside a form are its own
    if (says) { says.said ||= []; says.t ??= words(says.d.get('ActualText')); for (const x of list) { const y = { ...x, c: { ...x.c, text: '' }, id: form, font }; this.all.push(y); says.said.push(y); } return; }
    if (this.all.length < 2e6) for (const x of list) { x.id = form; x.font = font; x.quiet = g.mode === 3; this.all.push(x); }
  }
}
/** The file says itself how some letters are to be read. They are shared out among their shapes. */
function spread(list, t) { const l = [...t], n = list.length; l.forEach((c, i) => { list[l.length <= n ? i : Math.floor(i * n / l.length)].c.text += c; }); }
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** Letters that follow each other closely, as pieces of a line. */
function pieces(all) {
  const out = [];
  let cur = null;
  for (const { c, m, id, font } of all) {
    const down = !!c.down, w = down ? c.down[0] : c.wide;
    let ax = down ? m[2] * w : m[0] * w, ay = down ? m[3] * w : m[1] * w;
    const size = down ? Math.hypot(m[0], m[1]) : Math.hypot(m[2], m[3]) * Math.abs(m[0] * m[3] - m[1] * m[2]) / ((Math.hypot(m[0], m[1]) * Math.hypot(m[2], m[3])) || 1);
    if (!(size > 0) || !isFinite(size)) continue;
    let x = m[4], y = m[5];
    if (down) { x += m[0] * c.down[1] + m[2] * c.down[2]; y += m[1] * c.down[1] + m[3] * c.down[2]; }
    const long = Math.hypot(down ? m[2] : m[0], down ? m[3] : m[1]) || 1, sign = down ? Math.sign(w) || 1 : 1;
    const ux = (down ? m[2] : m[0]) / long * sign, uy = (down ? m[3] : m[1]) / long * sign, adv = Math.abs(w) * long;
    if (font.procs && !(adv > 0)) { ax = ay = 0; }
    const t = c.text.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\u00ad]/g, (q) => (q === '\u00ad' ? '-' : '')).replace(/[\u00a0\t\r\n]/g, ' ');
    const at = ux * x + uy * y, off = -uy * x + ux * y, rtl = RTL.test(t);
    const near = cur && Math.abs(cur.ux * ux + cur.uy * uy - 1) < 0.01 && Math.abs(off - cur.off) < 0.35 * Math.max(size, cur.size);
    let gap = near ? at - cur.end : 0, back = false;
    if (near && rtl && cur.rtl) { gap = cur.start - (at + adv); back = true; }
    const same = near && size < cur.size * 3 && cur.size < size * 3;
    if (!same || gap > 0.9 * size || gap < (back ? -0.6 : -1.2) * Math.max(size, adv)) { cur = { ux, uy, off, size, start: at, end: at, first: at, last: at, s: [], q: [], ids: [], rtl, down }; out.push(cur); gap = 0; }
    if (gap > 0.18 * size && cur.s.length && cur.s[cur.s.length - 1] !== ' ' && t !== ' ') { cur.s.push(' '); cur.q.push([x - ux * gap, y - uy * gap, ux * gap, uy * gap, size]); cur.ids.push(id); }
    // One glyph can stand for several letters, which share its place.
    if (Math.abs(gap) < 0.05 * size && t === ' ' && !cur.s.length) { cur.start = cur.end = at + adv; }
    const n = t.length;
    for (let i = 0; i < n; i++) { cur.s.push(t[i]); cur.q.push([x + ax * i / n, y + ay * i / n, ax / n, ay / n, size]); cur.ids.push(id); }
    cur.start = Math.min(cur.start, at); cur.end = back ? cur.end : at + adv; if (back) cur.start = Math.min(cur.start, at);
    cur.size = Math.max(cur.size, size); cur.rtl = rtl || (cur.rtl && !/[A-Za-z]/.test(t));
  }
  const solid = out.filter((p) => p.s.some((c) => c !== ' '));
  // The same words painted twice with a small shift, which is how some make them bold, are there once.
  const seen = new Map();
  return solid.filter((p) => { const k = p.s.join(''), l = seen.get(k) || []; if (l.some((o) => Math.abs(o.off - p.off) < 0.12 * p.size && Math.abs(o.start - p.start) < 0.12 * p.size && Math.abs(o.ux - p.ux) < 0.01)) return false; l.push(p); seen.set(k, l); return true; });
}

/** Cuts a page along its empty stripes, first below each other and then beside. */
function cut(list, out, deep = 0) {
  if (list.length < 2 || deep > 40) { out.push(...list); return; }
  const mid = [...list].sort((a, b) => a.size - b.size)[list.length >> 1].size;
  const gaps = (lo, hi) => { const s = [...list].sort((a, b) => lo(a) - lo(b)); let end = hi(s[0]), best = [0, 0]; for (const p of s) { if (lo(p) - end > best[0]) best = [lo(p) - end, (lo(p) + end) / 2]; end = Math.max(end, hi(p)); } return best; };
  const x = gaps((p) => p.start, (p) => p.end), y = gaps((p) => -p.off - 0.8 * p.size, (p) => -p.off + 0.25 * p.size);
  if (x[0] > 0.9 * mid && x[0] > y[0] * 0.7) {
    const a = list.filter((p) => p.start < x[1]), b = list.filter((p) => p.start >= x[1]), rows = (l) => new Set(l.map((p) => Math.round(p.off / mid * 1.5))).size;
    if (rows(a) > 2 && rows(b) > 2) { cut(a, out, deep + 1); cut(b, out, deep + 1); return; }
  }
  if (y[0] > 0.02 * mid) { cut(list.filter((p) => -p.off - 0.8 * p.size < y[1]), out, deep + 1); cut(list.filter((p) => -p.off - 0.8 * p.size >= y[1]), out, deep + 1); return; }
  out.push(...list.sort((a, b) => (Math.abs(a.off - b.off) > 0.5 * Math.max(a.size, b.size) ? b.off - a.off : a.start - b.start)));
}
/** Most programs write a page in the order in which it is read. If this one doesn't, the empty space on it decides. */
function sorted(list) {
  let odd = 0;
  for (let i = 1; i < list.length; i++) { const a = list[i - 1], b = list[i]; if (Math.abs(a.ux - b.ux) > 0.01) continue; const up = b.off - a.off; if (up > 0.6 * a.size && b.start < a.end - a.size) odd++; else if (Math.abs(up) < 0.3 * a.size && b.end < a.start && !a.rtl) odd++; }
  if (odd <= 1 + list.length * 0.04) return list;
  const ways = new Map();
  for (const p of list) { const k = `${Math.round(p.ux * 20)} ${Math.round(p.uy * 20)}`; (ways.get(k) || ways.set(k, []).get(k)).push(p); }
  const out = [];
  for (const l of [...ways.values()].sort((a, b) => b.length - a.length)) cut(l, out);
  return out;
}

/** { s, q, ids, lines }. `q` has five numbers for every letter of `s`: where it begins, how far it goes, and how high it is. */
function build(all) {
  const s = [], q = [], ids = [], lines = [];
  let before = null, line = null;
  for (const p of sorted(pieces(all))) {
    const same = before && Math.abs(before.ux - p.ux) < 0.01 && Math.abs(before.uy - p.uy) < 0.01 && Math.abs(before.off - p.off) < 0.5 * Math.max(before.size, p.size), gap = same ? p.start - before.end : 0;
    if (before) {
      const l = q[q.length - 1], x = l[0] + l[2], y = l[1] + l[3];
      if (same && (gap > -0.3 * p.size || (p.rtl && before.rtl))) { if (s[s.length - 1] !== ' ' && p.s[0] !== ' ' && Math.abs(gap) > 0.12 * p.size) { s.push(gap > 2 * p.size ? '\t' : ' '); q.push([x, y, p.ux * Math.max(0, gap), p.uy * Math.max(0, gap), p.size]); ids.push(ids[ids.length - 1]); } } else { line.to = s.length; s.push('\n'); q.push([x, y, 0, 0, before.size]); ids.push(ids[ids.length - 1]); line = null; }
    }
    if (!line) lines.push((line = { from: s.length, to: 0, size: p.size, x: p.start, end: p.end, off: p.off, ux: p.ux, uy: p.uy }));
    for (let i = 0; i < p.s.length; i++) { s.push(p.s[i]); q.push(p.q[i]); ids.push(p.ids[i]); }
    line.size = Math.max(line.size, p.size); line.end = Math.max(line.end, p.end);
    before = p;
  }
  if (line) line.to = s.length;
  const flat = new Float32Array(q.length * 5);
  q.forEach((l, i) => flat.set(l, i * 5));
  return { s: s.join(''), q: flat, ids: Int32Array.from(ids), lines };
}

/** As a generator, so a worker can do something else in between. */
function* steps(doc, page, most = 5000) {
  const ear = new Ear(), run = new Run(doc, ear, { most });
  let cut = false;
  try { yield* run.page(page, Pdf.ONE); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; cut = true; }
  return { ...build(ear.all), cut };
}
const textOf = (doc, page) => { const g = steps(doc, page); for (;;) { const r = g.next(); if (r.done) return r.value; } };

// ---- searching ------------------------------------------------------------------------------------------------------------------------

const fold = (c) => c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[‘’‛′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐‑–—−]/g, '-');
/** The text as it is compared, and which letter each of its letters was. A word that was divided at the end of a line is whole. */
function plain(s) {
  if (typeof s !== 'string') return { t: '', at: [] };
  let t = ''; const at = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '-' && s[i + 1] === '\n' && /\p{Ll}/u.test(s[i - 1] || '') && /\p{Ll}/u.test(s[i + 2] || '')) { i++; continue; }
    if (/\s/.test(c)) { if (t.length && t[t.length - 1] !== ' ') { t += ' '; at.push(i); } continue; }
    const f = c > '\x7f' ? fold(c) : c.toLowerCase();
    for (const x of f) for (let k = 0; k < x.length; k++) { t += x[k]; at.push(i); }
  }
  return { t, at };
}
/** All places of the words, as [from, to). */
function findIn(text, what, { whole = false } = {}) {
  const p = (text.plain ||= plain(text.s)), w = plain(what).t.trim(), out = [];
  if (!w) return out;
  for (let i = p.t.indexOf(w); i >= 0 && out.length < 10000; i = p.t.indexOf(w, i + 1)) {
    if (whole && (/[\p{L}\p{N}]/u.test(p.t[i - 1] || '') || /[\p{L}\p{N}]/u.test(p.t[i + w.length] || ''))) continue;
    out.push([p.at[i], p.at[i + w.length - 1] + 1]);
  }
  return out;
}
/** One quad for each line between two letters: four points, first the upper left and upper right, then the lower ones. */
function quads(text, from, to) {
  const out = [], { q, s, lines } = text;
  for (const l of lines) {
    const a = Math.max(from, l.from), z = Math.min(to, l.to);
    if (a >= z) continue;
    let lo = Infinity, hi = -Infinity, size = 0, off = 0, any = false;
    const { ux, uy } = l;
    for (let i = a; i < z; i++) { const o = i * 5, p = ux * q[o] + uy * q[o + 1], e = p + ux * q[o + 2] + uy * q[o + 3]; if (s[i] === '\n') continue; lo = Math.min(lo, p, e); hi = Math.max(hi, p, e); if (q[o + 4] > size) { size = q[o + 4]; off = -uy * q[o] + ux * q[o + 1]; } any = true; }
    if (!any || hi - lo < 1e-3) continue;
    const up = off + 0.86 * size, low = off - 0.24 * size, P = (p, o) => [ux * p - uy * o, uy * p + ux * o];
    out.push([...P(lo, up), ...P(hi, up), ...P(lo, low), ...P(hi, low)]);
  }
  return out;
}

// ---- reading aloud ------------------------------------------------------------------------------------------------------------------------

/** What the file itself says about its parts: for every page a list of { tag, ids, alt }. */
function structure(doc) {
  if (doc.parts !== undefined) return doc.parts;
  doc.parts = null;
  const root = doc.root.dict('StructTreeRoot');
  if (!root) return null;
  const pages = new Map(), roles = root.dict('RoleMap'), of = new Map();
  doc.pages.forEach((p, i) => { if (p.ref) of.set(p.ref.num, i); });
  let left = 3e5;
  const seen = new Set();
  const walk = (x, page, tag, deep, el) => {
    if (--left < 0 || deep > MOST.depth) return;
    if (x instanceof Ref) { if (seen.has(x.num)) return; seen.add(x.num); }
    const v = doc.get(x);
    if (Array.isArray(v)) { for (const k of v) walk(k, page, tag, deep + 1, el); return; }
    if (typeof v === 'number') { if (page != null && el) (el.ids[page] ||= []).push(v); return; }
    if (!(v instanceof Dict)) return;
    const pg = v.raw('Pg'), here = pg instanceof Ref && of.has(pg.num) ? of.get(pg.num) : page, kind = nameOf(v.get('Type'));
    if (kind === 'MCR') { const n = v.get('MCID'); if (typeof n === 'number' && here != null && el && !v.has('Stm')) (el.ids[here] ||= []).push(n); return; }
    if (kind === 'OBJR') return;
    let s = v.name('S') || '';
    for (let i = 0; i < 5 && roles?.get(s); i++) { const r = nameOf(roles.get(s)); if (r === s) break; s = r; }
    // What stands in a line belongs to the paragraph around it.
    const own = !/^(Span|Link|Annot|Reference|Quote|Code|Em|Strong|Sub|LBody|Lbl|NonStruct|Private|WP|WT|BibEntry|Note)$/.test(s) || !el;
    let e = el;
    if (own) { e = { tag: s, ids: {}, alt: v.has('Alt') ? words(v.get('Alt')) : '', page: here }; list.push(e); }
    if (v.has('K')) walk(v.raw('K'), here, s, deep + 1, e);
  };
  const list = [];
  walk(root.raw('K'), null, null, 0, null);
  for (const e of list) for (const p of new Set([...Object.keys(e.ids).map(Number), ...(e.alt && e.page != null ? [e.page] : [])])) { if (!pages.has(p)) pages.set(p, []); pages.get(p).push({ tag: e.tag, ids: e.ids[p] || [], alt: e.alt }); }
  return (doc.parts = pages.size ? pages : null);
}
/** The page as headings, paragraphs and pictures: [{ tag, text }]. */
function reading(doc, n, text) {
  const own = structure(doc)?.get(n), out = [];
  if (own) {
    const by = new Map();
    for (let i = 0; i < text.s.length; i++) { const id = text.ids[i]; if (id < 0) continue; by.set(id, (by.get(id) || '') + text.s[i]); }
    for (const e of own) { const t = e.alt || e.ids.map((i) => by.get(i) || '').join(' ').replace(/-\n(?=\p{Ll})/gu, '').replace(/\s+/g, ' ').trim(); if (t) out.push({ tag: e.tag === 'Figure' || e.tag === 'Formula' ? 'figure' : /^H[1-6]$/.test(e.tag) ? e.tag.toLowerCase() : e.tag === 'H' || e.tag === 'Title' ? 'h1' : /^LI?$/.test(e.tag) ? 'li' : 'p', text: t }); }
    if (out.length) return out;
  }
  const sizes = text.lines.map((l) => l.size).sort((a, b) => a - b), usual = sizes[sizes.length >> 1] || 1;
  let cur = null, before = null;
  for (const l of text.lines) {
    const t = text.s.slice(l.from, l.to).trim(), tag = l.size > usual * 1.6 ? 'h2' : l.size > usual * 1.25 ? 'h3' : 'p';
    if (!t) continue;
    const near = before && cur.tag === tag && Math.abs(before.ux - l.ux) < 0.01 && before.off - l.off > 0 && before.off - l.off < 1.55 * Math.max(l.size, before.size) && l.x - before.x < 1.2 * l.size;
    if (near) cur.text = /-$/.test(cur.text) && /^\p{Ll}/u.test(t) ? cur.text.slice(0, -1) + t : `${cur.text} ${t}`; else out.push((cur = { tag, text: t }));
    before = l;
  }
  return out;
}
Object.assign(Pdf, { Ear, textSteps: steps, textOf, plainText: plain, findIn, quads, reading, structure, buildText: build });
})();
