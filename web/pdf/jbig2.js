// JBIG2, in which many scanners pack pages of one colour: every letter is stored once, and after that only where it stands.
// The kind with Huffman codes, which hardly any scanner writes, isn't read.
'use strict';

(() => {
const { Trouble, MOST } = Pdf;
const no = (s = 'A picture on this page is damaged.') => new Trouble(s, 'picture');
const QE = [0x5601, 0x3401, 0x1801, 0x0ac1, 0x0521, 0x0221, 0x5601, 0x5401, 0x4801, 0x3801, 0x3001, 0x2401, 0x1c01, 0x1601, 0x5601, 0x5401, 0x5101, 0x4801, 0x3801, 0x3401, 0x3001, 0x2801, 0x2401, 0x2201, 0x1c01, 0x1801, 0x1601, 0x1401, 0x1201, 0x1101, 0x0ac1, 0x09c1, 0x08a1, 0x0521, 0x0441, 0x02a1, 0x0221, 0x0141, 0x0111, 0x0085, 0x0049, 0x0025, 0x0015, 0x0009, 0x0005, 0x0001, 0x5601];
const MORE = [1, 2, 3, 4, 5, 38, 7, 8, 9, 10, 11, 12, 13, 29, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 45, 46];
const LESS = [1, 6, 9, 12, 29, 33, 6, 14, 14, 14, 17, 18, 20, 21, 14, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 46];
const TURN = new Set([0, 6, 14]);

/** Guesses the next bit from those around it, and corrects itself. A context is a place in `cx`: the state twice and the likelier bit. */
class Guess {
  constructor(b, at = 0, end = b.length) {
    this.b = b; this.at = at; this.end = end;
    this.c = (b[at] ?? 255) << 16; this.ct = 0;
    this.more(); this.c <<= 7; this.ct -= 7; this.a = 0x8000;
  }
  more() {
    const { b, at, end } = this, cur = at < end ? b[at] : 255, n = at + 1 < end ? b[at + 1] : 255;
    if (cur === 255) { if (n > 0x8f) { this.c += 0xff00; this.ct = 8; } else { this.at++; this.c += n << 9; this.ct = 7; } } else { this.at++; this.c += n << 8; this.ct = 8; }
    if (this.c > 0xffffffff) this.c = this.c % 4294967296;
  }
  bit(cx, i) {
    let s = cx[i] >> 1, d = cx[i] & 1;
    const q = QE[s];
    let r;
    this.a -= q;
    if ((this.c >>> 16 & 0xffff) < q) {
      if (this.a < q) { this.a = q; r = d; s = MORE[s]; } else { this.a = q; r = 1 ^ d; if (TURN.has(s)) d = r; s = LESS[s]; }
    } else {
      this.c = (this.c - q * 65536) >>> 0;
      if (this.a & 0x8000) return d;
      if (this.a < q) { r = 1 ^ d; if (TURN.has(s)) d = r; s = LESS[s]; } else { r = d; s = MORE[s]; }
    }
    do { if (!this.ct) this.more(); this.a <<= 1; this.c = (this.c << 1) >>> 0; this.ct--; } while (!(this.a & 0x8000));
    cx[i] = s << 1 | d;
    return r;
  }
}
/** Whole numbers, and null for "no more". */
function int(g, cx) {
  let p = 1;
  const bit = () => { const v = g.bit(cx, p); p = p < 256 ? p << 1 | v : (p << 1 | v) & 511 | 256; return v; }, bits = (n) => { let v = 0; while (n--) v = v * 2 + bit(); return v; };
  const s = bit(), v = !bit() ? bits(2) : !bit() ? bits(4) + 4 : !bit() ? bits(6) + 20 : !bit() ? bits(8) + 84 : !bit() ? bits(12) + 340 : bits(32) + 4436;
  return s ? (v ? -v : null) : v;
}
function name(g, cx, long) { let p = 1; for (let i = 0; i < long; i++) p = p << 1 | g.bit(cx, p); return p - (1 << long); }

// However small a damaged file is, it can ask for endless work.
let work = 0;
const spend = (n) => { if ((work += n) > 6e8) throw no(); };
const bitmap = (w, h) => { if (!(w * h <= MOST.pixels) || !(w >= 0) || !(h >= 0)) throw no(); spend(w * h + 50); return { w, h, b: new Uint8Array(w * h) }; };
const SHAPE = [[[-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [-3, -1], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [3, -1], [-4, 0], [-3, 0], [-2, 0], [-1, 0]], [[-1, -2], [0, -2], [1, -2], [2, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [3, -1], [-3, 0], [-2, 0], [-1, 0]], [[-1, -2], [0, -2], [1, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [-2, 0], [-1, 0]], [[-3, -1], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [-4, 0], [-3, 0], [-2, 0], [-1, 0]]];
const FREE = [[11, 5, 4, 0], [9], [7], [5]], SAME = [0x9b25, 0x0795, 0x00e5, 0x0195], AT = [[[3, -1], [-3, -1], [2, -2], [-2, -2]], [[3, -1]], [[2, -1]], [[2, -1]]];
const ROWS = [[5, 7, 4], [4, 6, 3], [3, 5, 2], [0, 6, 4]], RIGHT = [[2, 3], [2, 3], [1, 2], [0, 2]];

function region(g, cx, w, h, t, at, typical, skip) {
  const m = bitmap(w, h), { b } = m, usual = !skip && AT[t].every(([x, y], i) => at[i][0] === x && at[i][1] === y);
  const list = SHAPE[t].map((p) => p);
  FREE[t].forEach((k, i) => { list[k] = at[i]; });
  const [n2, n1, n0] = ROWS[t], [r2, r1] = RIGHT[t], m2 = (1 << n2) - 1, m1 = (1 << n1) - 1, m0 = (1 << n0) - 1;
  let same = 0;
  for (let y = 0, o = 0; y < h; y++, o += w) {
    if (typical) { same ^= g.bit(cx, SAME[t]); if (same) { if (y) b.copyWithin(o, o - w, o); continue; } }
    if (usual) { // the rows above run along as three small windows
      let a2 = 0, a1 = 0, a0 = 0;
      const u2 = o - 2 * w, u1 = o - w;
      if (y > 1) for (let x = 0; x < r2; x++) a2 = a2 << 1 | (x < w ? b[u2 + x] : 0);
      if (y > 0) for (let x = 0; x < r1; x++) a1 = a1 << 1 | (x < w ? b[u1 + x] : 0);
      for (let x = 0; x < w; x++) {
        if (n2) a2 = (a2 << 1 | (y > 1 && x + r2 < w ? b[u2 + x + r2] : 0)) & m2;
        a1 = (a1 << 1 | (y > 0 && x + r1 < w ? b[u1 + x + r1] : 0)) & m1;
        const v = b[o + x] = g.bit(cx, a2 << n1 + n0 | a1 << n0 | a0);
        a0 = (a0 << 1 | v) & m0;
      }
      continue;
    }
    for (let x = 0; x < w; x++) {
      if (skip?.b[o + x]) continue;
      let c = 0;
      for (const [dx, dy] of list) { const i = x + dx, j = y + dy; c = c << 1 | (i >= 0 && i < w && j >= 0 ? b[j * w + i] : 0); }
      b[o + x] = g.bit(cx, c);
    }
  }
  return m;
}
/** Improves a letter that is nearly right. */
function refine(g, cx, w, h, t, ref, dx, dy, at) {
  const m = bitmap(w, h), { b } = m, get = (x, y) => (x >= 0 && x < w && y >= 0 ? b[y * w + x] : 0), old = (x, y) => (x >= 0 && x < ref.w && y >= 0 && y < ref.h ? ref.b[y * ref.w + x] : 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x - dx, v = y - dy;
    const c = t ? get(x - 1, y - 1) << 9 | get(x, y - 1) << 8 | get(x + 1, y - 1) << 7 | get(x - 1, y) << 6 | old(u, v - 1) << 5 | old(u - 1, v) << 4 | old(u, v) << 3 | old(u + 1, v) << 2 | old(u, v + 1) << 1 | old(u + 1, v + 1)
      : get(x + at[0][0], y + at[0][1]) << 12 | get(x, y - 1) << 11 | get(x + 1, y - 1) << 10 | get(x - 1, y) << 9 | old(u + at[1][0], v + at[1][1]) << 8 | old(u, v - 1) << 7 | old(u + 1, v - 1) << 6 | old(u - 1, v) << 5 | old(u, v) << 4 | old(u + 1, v) << 3 | old(u - 1, v + 1) << 2 | old(u, v + 1) << 1 | old(u + 1, v + 1);
    b[y * w + x] = g.bit(cx, c);
  }
  return m;
}
function lay(to, m, x0, y0, how) {
  spend(m.w * m.h / 4 + 20);
  for (let y = Math.max(0, -y0); y < m.h && y + y0 < to.h; y++) for (let x = Math.max(0, -x0); x < m.w && x + x0 < to.w; x++) { const o = (y + y0) * to.w + x + x0, v = m.b[y * m.w + x]; to.b[o] = how === 0 ? to.b[o] | v : how === 1 ? to.b[o] & v : how === 2 ? to.b[o] ^ v : how === 3 ? 1 ^ to.b[o] ^ v : v; }
}
const ints = () => new Proxy({}, { get: (o, k) => (o[k] ||= new Uint8Array(k === 'ID' ? 1 << 20 : 512)) });

/** Letters laid next to each other. */
function letters(g, cx, p, symbols, long) {
  const m = bitmap(p.w, p.h);
  if (p.fill) m.b.fill(1);
  let t = -int(g, cx.DT) * p.strips, first = 0;
  for (let n = 0; n < p.count; ) {
    t += int(g, cx.DT) * p.strips; spend(50);
    let s = (first += int(g, cx.FS)), go = true;
    while (go) {
      const cur = p.strips === 1 ? 0 : int(g, cx.IT), at = t + cur, id = name(g, cx.ID, long);
      let sym = symbols[id];
      if (!sym) throw no();
      if (p.refine && int(g, cx.RI)) { const dw = int(g, cx.RDW), dh = int(g, cx.RDH), dx = int(g, cx.RDX), dy = int(g, cx.RDY); sym = refine(g, p.cr, sym.w + dw, sym.h + dh, p.rt, sym, (dw >> 1) + dx, (dh >> 1) + dy, p.rat); }
      const { w, h } = sym;
      // corner: 0 lower left, 1 upper left, 2 lower right, 3 upper right
      if (!p.turned && p.corner > 1) s += w - 1; else if (p.turned && !(p.corner & 1)) s += h - 1;
      const x = p.turned ? (p.corner > 1 ? at - w + 1 : at) : p.corner > 1 ? s - w + 1 : s, y = p.turned ? (p.corner & 1 ? s : s - h + 1) : p.corner & 1 ? at : at - h + 1;
      lay(m, sym, x, y, p.how);
      if (!p.turned && p.corner < 2) s += w - 1; else if (p.turned && p.corner & 1) s += h - 1;
      if (++n > p.count) break;
      const d = int(g, cx.DS);
      if (d === null) go = false; else s += d + p.gap;
    }
  }
  return m;
}

function dictionary(b, at, end, given) {
  const flags = b[at] << 8 | b[at + 1];
  if (flags & 1) throw no('A picture on this page is in a rare kind of JBIG2 that this program can’t show.');
  const agg = flags >> 1 & 1, t = flags >> 10 & 3, rt = flags >> 12 & 1, ats = [], rat = [], i8 = () => b[at++] << 24 >> 24, u32 = () => { const v = (b[at] << 24 | b[at + 1] << 16 | b[at + 2] << 8 | b[at + 3]) >>> 0; at += 4; return v; };
  at += 2;
  for (let i = 0; i < (t ? 1 : 4); i++) ats.push([i8(), i8()]);
  if (agg && !rt) for (let i = 0; i < 2; i++) rat.push([i8(), i8()]);
  const out = u32(), made = u32();
  if (made > 1e5 || out > 2e5) throw no();
  const g = new Guess(b, at, end), cx = ints(), gb = new Uint8Array(65536), gr = new Uint8Array(8192), all = [...given];
  let long = 0; while (1 << long < given.length + made) long++;
  let h = 0;
  while (all.length < given.length + made) {
    h += int(g, cx.DH);
    let w = 0;
    spend(50);
    for (;;) {
      const d = int(g, cx.DW);
      if (d === null) break;
      w += d;
      if (all.length >= given.length + made || w < 0 || h < 0) throw no();
      if (!agg) { all.push(region(g, gb, w, h, t, ats, false)); continue; }
      const n = int(g, cx.AI);
      if (n > 1) all.push(letters(g, cx, { w, h, count: n, strips: 1, corner: 1, turned: 0, gap: 0, how: 0, refine: 1, rt, rat, cr: gr }, all, long));
      else { const id = name(g, cx.ID, long), dx = int(g, cx.RDX), dy = int(g, cx.RDY); if (!all[id]) throw no(); all.push(refine(g, gr, w, h, rt, all[id], dx, dy, rat)); }
    }
  }
  const res = [];
  for (let i = 0, on = 0, idle = 0; i < all.length; on ^= 1) { const n = int(g, cx.EX); if (!(n >= 0) || ++idle > 1e5) throw no(); for (let k = 0; k < n && i < all.length; k++, i++) if (on) res.push(all[i]); }
  return res;
}

function jbig2(data, globals, w, h) {
  const segs = new Map();
  work = 0;
  let page = null;
  const read = (b) => {
    let at = 0;
    const u8 = () => b[at++] || 0, u16 = () => u8() << 8 | u8(), u32 = () => u16() * 65536 + u16();
    while (at + 11 <= b.length) {
      const num = u32(), flags = u8(), kind = flags & 63;
      let count = b[at] >> 5;
      if (count === 7) { count = u32() % 2 ** 29; at += count + 8 >> 3; } else at++;
      if (count > 1e5) throw no();
      const refs = [];
      for (let i = 0; i < count; i++) refs.push(num <= 256 ? u8() : num <= 65536 ? u16() : u32());
      if (flags & 64) u32(); else u8();
      let long = u32();
      if (long === 0xffffffff) long = b.length - at;
      const from = at, end = Math.min(b.length, at + long);
      try { segment(b, from, end, num, kind, refs); } catch (e) { if (!page || !(e instanceof Trouble)) throw e; if (/rare/.test(e.message)) throw e; }
      at = end;
    }
  };
  const segment = (b, at, end, num, kind, refs) => {
    const u8 = () => b[at++] || 0, i8 = () => u8() << 24 >> 24, u16 = () => u8() << 8 | u8(), u32 = () => u16() * 65536 + u16();
    const info = () => { const r = { w: u32(), h: u32(), x: u32(), y: u32() }; r.how = u8() & 7; return r; };
    const ready = (r, m) => { if (/^(4|20|36|40)$/.test(kind)) segs.set(num, { map: m }); else { if (!page) page = bitmap(w, h); lay(page, m, r.x, r.y, r.how); } };
    const symbols = () => refs.flatMap((r) => segs.get(r)?.symbols || []);
    if (kind === 0) segs.set(num, { symbols: dictionary(b, at, end, symbols()) });
    else if (kind === 48) { const pw = u32(); let ph = u32(); at += 8; const f = u8(); if (ph === 0xffffffff) ph = h; page = bitmap(pw, ph); if (f & 4) page.b.fill(1); } else if (kind === 4 || kind === 6 || kind === 7) {
      const r = info(), f = u16();
      if (f & 1) throw no('A picture on this page is in a rare kind of JBIG2 that this program can’t show.');
      const p = { w: r.w, h: r.h, refine: f >> 1 & 1, strips: 1 << (f >> 2 & 3), corner: f >> 4 & 3, turned: f >> 6 & 1, how: f >> 7 & 3, fill: f >> 9 & 1, gap: f << 17 >> 27, rt: f >> 15 & 1, rat: [], cr: new Uint8Array(8192) };
      if (p.refine && !p.rt) for (let i = 0; i < 2; i++) p.rat.push([i8(), i8()]);
      p.count = u32();
      const s = symbols();
      let long = 0; while (1 << long < s.length) long++;
      ready(r, letters(new Guess(b, at, end), ints(), p, s, long));
    } else if (kind === 36 || kind === 38 || kind === 39) {
      const r = info(), f = u8(), t = f >> 1 & 3;
      if (f & 1) { ready(r, mmr(b.subarray(at, end), r.w, r.h)); return; }
      const ats = []; for (let i = 0; i < (t ? 1 : 4); i++) ats.push([i8(), i8()]);
      ready(r, region(new Guess(b, at, end), new Uint8Array(65536), r.w, r.h, t, ats, f >> 3 & 1));
    } else if (kind === 40 || kind === 42 || kind === 43) {
      const r = info(), f = u8(), rat = [];
      if (f & 2) throw no('A picture on this page is in a rare kind of JBIG2 that this program can’t show.');
      if (!(f & 1)) for (let i = 0; i < 2; i++) rat.push([i8(), i8()]);
      const ref = segs.get(refs.at(-1))?.map || page;
      if (!ref) throw no();
      ready(r, refine(new Guess(b, at, end), new Uint8Array(8192), r.w, r.h, f & 1, ref, 0, 0, rat));
    } else if (kind === 16) {
      const f = u8(), pw = u8(), ph = u8(), max = u32(), t = f >> 1 & 3;
      if (max > 65535 || !pw || !ph) throw no();
      const long = (max + 1) * pw, m = f & 1 ? mmr(b.subarray(at, end), long, ph) : region(new Guess(b, at, end), new Uint8Array(65536), long, ph, t, [[-pw, 0], [-3, -1], [2, -2], [-2, -2]].slice(0, t ? 1 : 4), false);
      segs.set(num, { patterns: Array.from({ length: max + 1 }, (_, i) => { const q = bitmap(pw, ph); for (let y = 0; y < ph; y++) q.b.set(m.b.subarray(y * long + i * pw, y * long + (i + 1) * pw), y * pw); return q; }) });
    } else if (kind === 20 || kind === 22 || kind === 23) {
      const r = info(), f = u8(), gw = u32(), gh = u32(), gx = u32() | 0, gy = u32() | 0, rx = u16(), ry = u16(), t = f >> 1 & 3, pats = refs.flatMap((q) => segs.get(q)?.patterns || []);
      if (!pats.length || gw * gh > 1e7) throw no();
      let bits = 0; while (1 << bits < pats.length) bits++;
      const m = bitmap(r.w, r.h), gray = new Uint16Array(gw * gh), g = f & 1 ? null : new Guess(b, at, end), cx = new Uint8Array(65536);
      if (f >> 7) m.b.fill(1);
      let skip = null;
      if (f >> 3 & 1) { skip = bitmap(gw, gh); for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const x = gx + j * ry + i * rx >> 8, y = gy + j * rx - i * ry >> 8; if (x + pats[0].w <= 0 || x >= r.w || y + pats[0].h <= 0 || y >= r.h) skip.b[j * gw + i] = 1; } }
      let before = null, from = at;
      for (let k = bits - 1; k >= 0; k--) { let q; if (g) q = region(g, cx, gw, gh, t, [[t <= 1 ? 3 : 2, -1], [-3, -1], [2, -2], [-2, -2]].slice(0, t ? 1 : 4), false, skip); else { q = mmr(b.subarray(from, end), gw, gh); from += Pdf.fax.end; } if (before) for (let i = 0; i < q.b.length; i++) q.b[i] ^= before.b[i]; for (let i = 0; i < q.b.length; i++) gray[i] |= q.b[i] << k; before = q; }
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) lay(m, pats[Math.min(gray[j * gw + i], pats.length - 1)], gx + j * ry + i * rx >> 8, gy + j * rx - i * ry >> 8, f >> 4 & 7);
      ready(r, m);
    }
  };
  if (globals) read(globals);
  read(data);
  if (!page) throw no();
  // PDF wants 0 for black, and JBIG2 has 1.
  const row = w + 7 >> 3, out = new Uint8Array(row * h).fill(255);
  for (let y = 0; y < Math.min(h, page.h); y++) for (let x = 0, o = y * page.w; x < Math.min(w, page.w); x++) if (page.b[o + x]) out[y * row + (x >> 3)] &= ~(128 >> (x & 7));
  return out;
}
function mmr(b, w, h) {
  const m = bitmap(w, h), row = w + 7 >> 3, f = Pdf.fax(b, { k: -1, columns: w, rows: h, black: true });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m.b[y * w + x] = f[y * row + (x >> 3)] >> 7 - (x & 7) & 1;
  return m;
}
Object.assign(Pdf, { jbig2 });
})();
