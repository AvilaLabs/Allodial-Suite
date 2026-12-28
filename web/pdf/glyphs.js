// The shapes of letters, read out of TrueType, CFF and Type 1 fonts. A shape is a row of numbers: 0 x y begins, 1 x y is a
// line, 2 with three points is a curve and 3 closes. The browser never gets to see a font from a file, only these shapes.
'use strict';

(() => {
const { raw, Trouble, SPACE } = Pdf;
const EMPTY = [];
const bad = () => new Trouble('bad font');

/** Reads numbers that begin with the large part. */
class In {
  constructor(b, at = 0) { this.b = b; this.at = at; }
  u8() { return this.b[this.at++] || 0; }
  u16() { const v = (this.b[this.at] || 0) << 8 | (this.b[this.at + 1] || 0); this.at += 2; return v; }
  i16() { return this.u16() << 16 >> 16; }
  u32() { return this.u16() * 65536 + this.u16(); }
}

// ---- TrueType ----------------------------------------------------------------------------------------------------------------

class TrueType {
  constructor(b) {
    this.b = b;
    const r = new In(b), T = (this.tables = {});
    let tag = raw(b, 0, 4);
    if (tag === 'ttcf') { r.at = 12; r.at = r.u32(); tag = raw(b, r.at, r.at + 4); }
    r.at += 4;
    const n = r.u16(); r.at += 6;
    for (let i = 0; i < n && r.at + 16 <= b.length; i++) { const t = raw(b, r.at, r.at + 4); r.at += 8; const at = r.u32(), long = r.u32(); if (at < b.length) T[t] = b.subarray(at, Math.min(b.length, at + long)); }
    if (T['CFF ']) this.cff = new Cff(T['CFF ']);
    else if (!T.glyf || !T.loca) throw bad();
    const head = T.head && T.head.length >= 52 ? new In(T.head) : null;
    this.em = head ? (head.at = 18, head.u16()) || 1000 : 1000;
    if (this.em < 16) this.em = 1000;
    let long = head ? (head.at = 50, head.u16()) : 0;
    this.count = T.maxp ? new In(T.maxp, 4).u16() : this.cff ? this.cff.count : 0;
    if (T.loca) {
      const c = T.loca.length;
      if (!long && this.count && c >= (this.count + 1) * 4 && c < (this.count + 1) * 4 + 4) long = 1; // the head says it wrong
      if (long && this.count && c < this.count * 4 && c >= this.count * 2) long = 0;
      if (!this.count) this.count = (long ? c >> 2 : c >> 1) - 1;
    }
    this.long = long;
    this.wide = T.hhea ? new In(T.hhea, 34).u16() : 0;
    this.made = new Map();
  }
  advance(g) { const t = this.tables.hmtx; if (!t || !this.wide) return null; return new In(t, Math.min(g, this.wide - 1) * 4).u16() / this.em; }
  get cmaps() {
    if (this.maps) return this.maps;
    const t = this.tables.cmap, out = (this.maps = []);
    if (!t) return out;
    const r = new In(t, 2), n = Math.min(64, r.u16());
    for (let i = 0; i < n; i++) { r.at = 4 + 8 * i; const p = r.u16(), e = r.u16(), at = r.u32(); if (at < t.length) out.push({ p, e, find: finder(t, at) }); }
    return out;
  }
  cmap(p, e) { return this.cmaps.find((m) => m.p === p && (e === undefined || m.e === e)); }
  /** The glyph for a letter of Unicode. */
  forLetter(u) { for (const m of [this.cmap(3, 10), this.cmap(0, 4), this.cmap(3, 1), ...this.cmaps.filter((m) => m.p === 0)]) { const g = m?.find.at(u); if (g) return g; } return 0; }
  get names() {
    if (this.named) return this.named;
    const m = (this.named = new Map()), t = this.tables.post;
    if (this.cff) { this.cff.names.forEach((n, i) => m.has(n) || m.set(n, i)); return m; }
    if (!t || t.length < 34) return m;
    const kind = new In(t).u32();
    if (kind === 0x10000) MACS().forEach((n, i) => m.set(n, i));
    if (kind !== 0x20000) return m;
    const r = new In(t, 32), n = r.u16(), at = [], own = [];
    for (let i = 0; i < n; i++) at.push(r.u16());
    while (r.at < t.length && own.length < 65536) { const l = r.u8(); own.push(raw(t, r.at, Math.min(t.length, r.at + l))); r.at += l; }
    at.forEach((x, g) => { const s = x < 258 ? MACS()[x] : own[x - 258]; if (s && !m.has(s)) m.set(s, g); });
    return m;
  }
  shape(g) {
    if (this.cff) return this.cff.shape(g);
    if (this.made.has(g)) return this.made.get(g);
    let left = 40000;
    const out = [], k = 1 / this.em;
    const part = (g, m, deep) => {
      if (g < 0 || g >= this.count || deep > 8) return;
      const l = new In(this.tables.loca, this.long ? g * 4 : g * 2), a = this.long ? l.u32() : l.u16() * 2, z = this.long ? l.u32() : l.u16() * 2;
      if (z <= a || a + 10 > this.tables.glyf.length) return;
      const r = new In(this.tables.glyf, a), n = r.i16();
      r.at += 8;
      if (n < 0) {
        for (let more = true; more && r.at < this.tables.glyf.length && left-- > 0; ) {
          const f = r.u16(), sub = r.u16();
          let dx = 0, dy = 0, q = [1, 0, 0, 1];
          if (f & 1) { dx = r.i16(); dy = r.i16(); } else { dx = r.u8() << 24 >> 24; dy = r.u8() << 24 >> 24; }
          if (!(f & 2)) dx = dy = 0; // to be laid on a point of the other, which hardly any font does
          const F = () => r.i16() / 16384;
          if (f & 8) { const s = F(); q = [s, 0, 0, s]; } else if (f & 64) q = [F(), 0, 0, F()]; else if (f & 128) q = [F(), F(), F(), F()];
          part(sub, Pdf.mul(m, [...q, dx, dy]), deep + 1);
          more = !!(f & 32);
        }
        return;
      }
      const ends = [];
      for (let i = 0; i < n; i++) ends.push(r.u16());
      const count = n ? ends[n - 1] + 1 : 0;
      if ((left -= count) < 0) return;
      const hints = r.u16(); r.at += hints;
      const flags = new Uint8Array(count), xs = new Float64Array(count), ys = new Float64Array(count);
      for (let i = 0; i < count; ) { const f = r.u8(); flags[i++] = f; if (f & 8) for (let c = r.u8(); c > 0 && i < count; c--) flags[i++] = f; }
      for (let i = 0, x = 0; i < count; i++) { const f = flags[i]; if (f & 2) { const d = r.u8(); x += f & 16 ? d : -d; } else if (!(f & 16)) x += r.i16(); xs[i] = x; }
      for (let i = 0, y = 0; i < count; i++) { const f = flags[i]; if (f & 4) { const d = r.u8(); y += f & 32 ? d : -d; } else if (!(f & 32)) y += r.i16(); ys[i] = y; }
      const X = (x, y) => (m[0] * x + m[2] * y + m[4]) * k, Y = (x, y) => (m[1] * x + m[3] * y + m[5]) * k;
      for (let c = 0, from = 0; c < n; c++) {
        const to = ends[c], size = to - from + 1;
        if (size < 1 || to >= count) break; // the ends go up, or the rest is damaged
        if (size < 2) { from = to + 1; continue; }
        const on = (i) => flags[from + i % size] & 1, px = (i) => xs[from + i % size], py = (i) => ys[from + i % size];
        let s = 0;
        while (s < size && !on(s)) s++;
        let x, y;
        if (s === size) { s = 0; x = (px(0) + px(size - 1)) / 2; y = (py(0) + py(size - 1)) / 2; s = -1; } else { x = px(s); y = py(s); }
        out.push(0, X(x, y), Y(x, y));
        const x0 = x, y0 = y;
        const quad = (cx, cy, ex, ey) => { const a = x + 2 / 3 * (cx - x), b = y + 2 / 3 * (cy - y), d = ex + 2 / 3 * (cx - ex), e = ey + 2 / 3 * (cy - ey); out.push(2, X(a, b), Y(a, b), X(d, e), Y(d, e), X(ex, ey), Y(ex, ey)); x = ex; y = ey; };
        for (let i = 1; i <= (s < 0 ? size : size - 1); i++) {
          const p = s + i;
          if (on(p)) { x = px(p); y = py(p); out.push(1, X(x, y), Y(x, y)); continue; }
          const last = i === (s < 0 ? size : size - 1), nx = last ? x0 : px(p + 1), ny = last ? y0 : py(p + 1);
          if (last || on(p + 1)) { quad(px(p), py(p), nx, ny); i++; } else quad(px(p), py(p), (px(p) + nx) / 2, (py(p) + ny) / 2);
        }
        out.push(3);
        from = to + 1;
      }
    };
    try { part(g, Pdf.ONE, 0); } catch { /* what there is of it */ }
    this.made.set(g, out);
    return out;
  }
}
/** Looks numbers up in one table of a font. `all` calls back with each letter and its glyph. */
function finder(t, at) {
  const r = new In(t, at), kind = r.u16();
  const none = { at: () => 0, all: () => {} };
  if (kind === 0) return { at: (c) => (c < 256 ? t[at + 6 + c] || 0 : 0), all: (f) => { for (let c = 0; c < 256; c++) if (t[at + 6 + c]) f(c, t[at + 6 + c]); } };
  if (kind === 4) {
    r.at = at + 6;
    const n = r.u16() >> 1, end = at + 14, start = end + 2 * n + 2, delta = start + 2 * n, off = delta + 2 * n, u = (o) => (t[o] || 0) << 8 | (t[o + 1] || 0);
    const one = (i, c) => { const s = u(start + 2 * i), o = u(off + 2 * i), d = u(delta + 2 * i); if (c < s) return 0; if (!o) return c + d & 0xffff; const g = u(off + 2 * i + o + 2 * (c - s)); return g ? g + d & 0xffff : 0; };
    return { at: (c) => { if (c > 0xffff) return 0; let a = 0, z = n - 1; while (a < z) { const m = a + z >> 1; if (u(end + 2 * m) < c) a = m + 1; else z = m; } if (n && u(end + 2 * a) >= c) { const g = one(a, c); if (g) return g; } for (let i = 0; i < Math.min(n, 64); i++) if (u(end + 2 * i) >= c && u(start + 2 * i) <= c) return one(i, c); return 0; },
      all: (f) => { let left = 70000; for (let i = 0; i < n; i++) for (let c = u(start + 2 * i), z = u(end + 2 * i); c <= z && c < 0xffff && left-- > 0; c++) { const g = one(i, c); if (g) f(c, g); } } };
  }
  if (kind === 6) { r.at = at + 6; const first = r.u16(), n = r.u16(); const g = (c) => (c >= first && c < first + n ? new In(t, at + 10 + 2 * (c - first)).u16() : 0); return { at: g, all: (f) => { for (let c = first; c < first + n; c++) if (g(c)) f(c, g(c)); } }; }
  if (kind === 12) {
    r.at = at + 12;
    const n = Math.min(r.u32(), 100000), list = [];
    for (let i = 0; i < n && r.at < t.length; i++) list.push([r.u32(), r.u32(), r.u32()]);
    return { at: (c) => { let a = 0, z = list.length - 1; while (a <= z) { const m = a + z >> 1, [s, e, g] = list[m]; if (c < s) z = m - 1; else if (c > e) a = m + 1; else return g + c - s; } return 0; }, all: (f) => { let left = 200000; for (const [s, e, g] of list) for (let c = s; c <= e && left-- > 0; c++) f(c, g + c - s); } };
  }
  if (kind === 2) { // two bytes, for Asian letters
    const key = (h) => new In(t, at + 6 + 2 * h).u16() >> 3;
    return { at: (c) => { const h = c >> 8, l = c & 255, k = h ? key(h) : 0; if (!h && key(l)) return 0; const o = at + 518 + 8 * k, q = new In(t, o), first = q.u16(), n = q.u16(), d = q.i16(), ro = q.u16(); if (l < first || l >= first + n) return 0; const g = new In(t, o + 6 + ro + 2 * (l - first)).u16(); return g ? g + d & 0xffff : 0; }, all: () => {} };
  }
  return none;
}
let macs = null;
const MACS = () => (macs ||= '.notdef .null nonmarkingreturn space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde Adieresis Aring Ccedilla Eacute Ntilde Odieresis Udieresis aacute agrave acircumflex adieresis atilde aring ccedilla eacute egrave ecircumflex edieresis iacute igrave icircumflex idieresis ntilde oacute ograve ocircumflex odieresis otilde uacute ugrave ucircumflex udieresis dagger degree cent sterling section bullet paragraph germandbls registered copyright trademark acute dieresis notequal AE Oslash infinity plusminus lessequal greaterequal yen mu partialdiff summation product pi integral ordfeminine ordmasculine Omega ae oslash questiondown exclamdown logicalnot radical florin approxequal Delta guillemotleft guillemotright ellipsis nonbreakingspace Agrave Atilde Otilde OE oe endash emdash quotedblleft quotedblright quoteleft quoteright divide lozenge ydieresis Ydieresis fraction currency guilsinglleft guilsinglright fi fl daggerdbl periodcentered quotesinglbase quotedblbase perthousand Acircumflex Ecircumflex Aacute Edieresis Egrave Iacute Icircumflex Idieresis Igrave Oacute Ocircumflex apple Ograve Uacute Ucircumflex Ugrave dotlessi circumflex tilde macron breve dotaccent ring cedilla hungarumlaut ogonek caron Lslash lslash Scaron scaron Zcaron zcaron brokenbar Eth eth Yacute yacute Thorn thorn minus multiply onesuperior twosuperior threesuperior onehalf onequarter threequarters franc Gbreve gbreve Idotaccent Scedilla scedilla Cacute cacute Ccaron ccaron dcroat'.split(' '));

// ---- the little programs that draw letters in CFF and Type 1 --------------------------------------------------------------------------

/** Draws while it keeps track of where it is. */
class Pen {
  constructor() { this.out = []; this.x = 0; this.y = 0; this.open = false; }
  move(dx, dy) { if (this.open) this.out.push(3); this.x += dx; this.y += dy; this.out.push(0, this.x, this.y); this.open = true; }
  line(dx, dy) { this.x += dx; this.y += dy; this.out.push(1, this.x, this.y); }
  curve(a, b, c, d, e, f) { const x1 = this.x + a, y1 = this.y + b, x2 = x1 + c, y2 = y1 + d; this.x = x2 + e; this.y = y2 + f; this.out.push(2, x1, y1, x2, y2, this.x, this.y); }
  end() { if (this.open) this.out.push(3); this.open = false; return this.out; }
}
function scaled(shape, m) {
  const out = new Array(shape.length);
  for (let i = 0; i < shape.length; ) { const k = shape[i]; out[i++] = k; for (let n = k === 2 ? 3 : k === 3 ? 0 : 1; n > 0; n--, i += 2) { const x = shape[i], y = shape[i + 1]; out[i] = m[0] * x + m[2] * y + m[4]; out[i + 1] = m[1] * x + m[3] * y + m[5]; } }
  return out;
}

function type2(code, global, local, width, accent) {
  const pen = new Pen(), s = [];
  let hints = 0, wide = width.default, seen = false, left = 200000, over = false;
  const bias = (l) => (l.length < 1240 ? 107 : l.length < 33900 ? 1131 : 32768), store = [];
  const first = (odd) => { if (!seen) { seen = true; if (odd) wide = width.nominal + s.shift(); } };
  const run = (b, deep) => {
    for (let i = 0; i < b.length && !over; ) {
      if (--left < 0) throw bad();
      const c = b[i++];
      if (c >= 32 || c === 28) {
        if (c === 28) { s.push((b[i] << 8 | b[i + 1]) << 16 >> 16); i += 2; } else if (c < 247) s.push(c - 139); else if (c < 251) s.push((c - 247) * 256 + b[i++] + 108); else if (c < 255) s.push(-(c - 251) * 256 - b[i++] - 108); else { s.push((b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) / 65536); i += 4; }
        if (s.length > 513) throw bad();
        continue;
      }
      switch (c) {
        case 1: case 3: case 18: case 23: first(s.length & 1); hints += s.length >> 1; s.length = 0; break;
        case 19: case 20: first(s.length & 1); hints += s.length >> 1; s.length = 0; i += hints + 7 >> 3; break;
        case 21: first(s.length > 2); pen.move(s[0] || 0, s[1] || 0); s.length = 0; break;
        case 22: first(s.length > 1); pen.move(s[0] || 0, 0); s.length = 0; break;
        case 4: first(s.length > 1); pen.move(0, s[0] || 0); s.length = 0; break;
        case 5: for (let k = 0; k + 1 < s.length; k += 2) pen.line(s[k], s[k + 1]); s.length = 0; break;
        case 6: case 7: for (let k = 0, h = c === 6; k < s.length; k++, h = !h) if (h) pen.line(s[k], 0); else pen.line(0, s[k]); s.length = 0; break;
        case 8: for (let k = 0; k + 5 < s.length; k += 6) pen.curve(s[k], s[k + 1], s[k + 2], s[k + 3], s[k + 4], s[k + 5]); s.length = 0; break;
        case 24: { let k = 0; for (; k + 7 < s.length; k += 6) pen.curve(s[k], s[k + 1], s[k + 2], s[k + 3], s[k + 4], s[k + 5]); pen.line(s[k], s[k + 1]); s.length = 0; break; }
        case 25: { let k = 0; for (; k + 7 < s.length; k += 2) pen.line(s[k], s[k + 1]); pen.curve(s[k], s[k + 1], s[k + 2], s[k + 3], s[k + 4], s[k + 5]); s.length = 0; break; }
        case 26: { let k = 0, d = 0; if (s.length & 1) d = s[k++]; for (; k + 3 < s.length; k += 4) { pen.curve(d, s[k], s[k + 1], s[k + 2], 0, s[k + 3]); d = 0; } s.length = 0; break; }
        case 27: { let k = 0, d = 0; if (s.length & 1) d = s[k++]; for (; k + 3 < s.length; k += 4) { pen.curve(s[k], d, s[k + 1], s[k + 2], s[k + 3], 0); d = 0; } s.length = 0; break; }
        case 30: case 31: for (let k = 0, h = c === 31; k + 3 < s.length; k += 4, h = !h) { const e = s.length - k === 5 ? s[k + 4] : 0; if (h) pen.curve(s[k], 0, s[k + 1], s[k + 2], e, s[k + 3]); else pen.curve(0, s[k], s[k + 1], s[k + 2], s[k + 3], e); } s.length = 0; break;
        case 10: case 29: { const l = c === 10 ? local : global, f = l[s.pop() + bias(l)]; if (f && deep < 12) run(f, deep + 1); break; }
        case 11: return;
        case 14: first(s.length === 1 || s.length === 5); if (s.length >= 4 && accent) { const [dx, dy, a, z] = s.slice(-4); pen.end(); pen.out.push(...accent(a, z, dx, dy)); } over = true; return;
        case 12: {
          const e = b[i++], two = (f) => { const y = s.pop(), x = s.pop(); s.push(f(x, y)); };
          if (e === 34) { pen.curve(s[0], 0, s[1], s[2], s[3], 0); pen.curve(s[4], 0, s[5], -s[2], s[6], 0); s.length = 0; } else if (e === 35) { pen.curve(s[0], s[1], s[2], s[3], s[4], s[5]); pen.curve(s[6], s[7], s[8], s[9], s[10], s[11]); s.length = 0; } else if (e === 36) { pen.curve(s[0], s[1], s[2], s[3], s[4], 0); pen.curve(s[5], 0, s[6], s[7], s[8], -(s[1] + s[3] + s[7])); s.length = 0; } else if (e === 37) {
            const dx = s[0] + s[2] + s[4] + s[6] + s[8], dy = s[1] + s[3] + s[5] + s[7] + s[9], h = Math.abs(dx) > Math.abs(dy);
            pen.curve(s[0], s[1], s[2], s[3], s[4], s[5]); pen.curve(s[6], s[7], s[8], s[9], h ? s[10] : -dx, h ? -dy : s[10]); s.length = 0;
          } else if (e === 3) two((x, y) => (x && y ? 1 : 0)); else if (e === 4) two((x, y) => (x || y ? 1 : 0)); else if (e === 5) s.push(s.pop() ? 0 : 1); else if (e === 9) s.push(Math.abs(s.pop())); else if (e === 10) two((x, y) => x + y); else if (e === 11) two((x, y) => x - y); else if (e === 12) two((x, y) => x / y); else if (e === 14) s.push(-s.pop()); else if (e === 15) two((x, y) => (x === y ? 1 : 0)); else if (e === 18) s.pop();
          else if (e === 20) { const k = s.pop(), v = s.pop(); if (k >= 0 && k < 32) store[k] = v; } else if (e === 21) s.push(store[s.pop()] || 0); else if (e === 22) { const v2 = s.pop(), v1 = s.pop(), b2 = s.pop(), a = s.pop(); s.push(v1 <= v2 ? a : b2); } else if (e === 23) s.push(0.5); else if (e === 24) two((x, y) => x * y); else if (e === 26) s.push(Math.sqrt(s.pop())); else if (e === 27) s.push(s[s.length - 1]); else if (e === 28) { const y = s.pop(), x = s.pop(); s.push(y, x); } else if (e === 29) { const k = Math.max(0, s.pop()); s.push(s[s.length - 1 - k] || 0); } else if (e === 30) { let j = s.pop(); const n = s.pop(); if (n > 0 && n <= s.length) { const l = s.splice(-n); j = (j % n + n) % n; s.push(...l.slice(n - j), ...l.slice(0, n - j)); } }
          break;
        }
        default: s.length = 0;
      }
    }
  };
  run(code, 0);
  return { shape: pen.end(), wide };
}

// ---- CFF -----------------------------------------------------------------------------------------------------------------------------------

const NOTHING = '.notdef space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde exclamdown cent sterling fraction yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft guilsinglright fi fl endash dagger daggerdbl periodcentered paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis perthousand questiondown grave acute circumflex tilde macron breve dotaccent dieresis ring cedilla hungarumlaut ogonek caron emdash AE ordfeminine Lslash Oslash OE ordmasculine ae dotlessi lslash oslash oe germandbls onesuperior logicalnot mu trademark Eth onehalf plusminus Thorn onequarter divide brokenbar degree thorn threequarters twosuperior registered minus eth multiply threesuperior copyright Aacute Acircumflex Adieresis Agrave Aring Atilde Ccedilla Eacute Ecircumflex Edieresis Egrave Iacute Icircumflex Idieresis Igrave Ntilde Oacute Ocircumflex Odieresis Ograve Otilde Scaron Uacute Ucircumflex Udieresis Ugrave Yacute Ydieresis Zcaron aacute acircumflex adieresis agrave aring atilde ccedilla eacute ecircumflex edieresis egrave iacute icircumflex idieresis igrave ntilde oacute ocircumflex odieresis ograve otilde scaron uacute ucircumflex udieresis ugrave yacute ydieresis zcaron'.split(' ');

class Cff {
  constructor(b) {
    this.b = b;
    let at = b[2];
    const index = (at) => {
      const r = new In(b, at), n = r.u16(), out = [];
      if (!n) return [out, at + 2];
      const size = r.u8();
      if (size < 1 || size > 4) throw bad();
      const base = at + 3 + (n + 1) * size - 1, off = (i) => { let v = 0; for (let k = 0; k < size; k++) v = v * 256 + (b[at + 3 + i * size + k] || 0); return v; };
      for (let i = 0; i < n; i++) out.push(b.subarray(base + off(i), base + off(i + 1)));
      return [out, base + off(n)];
    };
    const dict = (d) => {
      const m = new Map(); let s = [];
      for (let i = 0; i < d.length; ) {
        const c = d[i++];
        if (c <= 21) { m.set(c === 12 ? 1200 + d[i++] : c, s); s = []; } else if (c === 28) { s.push((d[i] << 8 | d[i + 1]) << 16 >> 16); i += 2; } else if (c === 29) { s.push(d[i] << 24 | d[i + 1] << 16 | d[i + 2] << 8 | d[i + 3]); i += 4; } else if (c === 30) { let t = ''; for (let go = true; go && i < d.length; ) { const x = d[i++]; for (const h of [x >> 4, x & 15]) { if (h === 15) { go = false; break; } t += '0123456789.EE?-'[h] + (h === 12 ? '-' : ''); } } s.push(parseFloat(t) || 0); } else if (c >= 32 && c < 247) s.push(c - 139); else if (c >= 247 && c < 251) s.push((c - 247) * 256 + d[i++] + 108); else if (c >= 251 && c < 255) s.push(-(c - 251) * 256 - d[i++] - 108);
      }
      return m;
    };
    let names, tops, strings;
    [names, at] = index(at); [tops, at] = index(at); [strings, at] = index(at); [this.global] = index(at);
    const top = dict(tops[0] || EMPTY), one = (m, k, or) => m.get(k)?.[0] ?? or;
    if (!top.has(17)) throw bad();
    [this.codes] = index(one(top, 17));
    this.count = this.codes.length;
    this.matrix = top.get(1207)?.length === 6 ? top.get(1207) : null;
    this.cid = top.has(1230);
    const priv = (m) => { const p = m.get(18); if (!p || p.length < 2) return { local: [], default: 0, nominal: 0 }; const d = dict(b.subarray(p[1], p[1] + p[0])), s = one(d, 19, 0); let local = []; if (s) try { [local] = index(p[1] + s); } catch { local = []; } return { local, default: one(d, 20, 0), nominal: one(d, 21, 0) }; };
    if (this.cid) {
      this.parts = index(one(top, 1236))[0].map((d) => { const m = dict(d); return { ...priv(m), matrix: m.get(1207)?.length === 6 ? m.get(1207) : null }; });
      const r = new In(b, one(top, 1237)), kind = r.u8();
      this.which = new Uint8Array(this.count);
      if (kind === 0) for (let i = 0; i < this.count; i++) this.which[i] = r.u8();
      else if (kind === 3) { const n = r.u16(); let from = r.u16(); for (let i = 0; i < n; i++) { const f = r.u8(), to = r.u16(); this.which.fill(f, from, Math.min(to, this.count)); from = to; } }
    } else this.parts = [priv(top)];
    if (!this.matrix && !this.parts.some((p) => p.matrix)) this.matrix = [0.001, 0, 0, 0.001, 0, 0];
    // Which name, or in fonts for Asian letters which number, each glyph has.
    const set = one(top, 15, 0), sid = (n) => (n < 391 ? NOTHING[n] || `sid${n}` : raw(strings[n - 391] || new Uint8Array(0)));
    this.ids = new Int32Array(this.count);
    if (set > 2) {
      const r = new In(b, set), kind = r.u8();
      for (let i = 1; i < this.count && r.at < b.length; ) if (kind === 0) this.ids[i++] = r.u16(); else { let v = r.u16(); for (let n = kind === 1 ? r.u8() : r.u16(); n >= 0 && i < this.count; n--) this.ids[i++] = v++; }
    } else for (let i = 0; i < this.count; i++) this.ids[i] = i;
    this.names = this.cid ? [] : Array.from(this.ids, sid);
    this.names[0] ??= '.notdef';
    this.encoding = new Array(256).fill('');
    const enc = one(top, 16, 0);
    if (!this.cid && enc > 1) {
      const r = new In(b, enc), kind = r.u8(), n = r.u8();
      if ((kind & 127) === 0) for (let i = 1; i <= n; i++) this.encoding[r.u8()] = this.names[i] || ''; else for (let i = 0, g = 1; i < n; i++) { let c = r.u8(); for (let l = r.u8(); l >= 0; l--) this.encoding[c++ & 255] = this.names[g++] || ''; }
      if (kind & 128) for (let n = r.u8(); n > 0; n--) this.encoding[r.u8()] = sid(r.u16());
    } else if (!this.cid) this.encoding = [...Pdf.ENCODING.StandardEncoding];
    this.made = new Map();
  }
  get byName() { if (!this.named) { this.named = new Map(); this.names.forEach((n, i) => this.named.has(n) || this.named.set(n, i)); } return this.named; }
  get byId() { if (!this.idd) { this.idd = new Map(); this.ids.forEach((n, i) => this.idd.has(n) || this.idd.set(n, i)); } return this.idd; }
  draw(g) {
    const p = this.parts[this.cid ? this.which[g] : 0] || this.parts[0];
    const accent = (a, z, dx, dy) => { const S = Pdf.ENCODING.StandardEncoding, one = (c) => { const i = this.byName.get(S[c]); return i === undefined ? [] : type2(this.codes[i], this.global, p.local, p, null).shape; }; return [...one(a), ...scaled(one(z), [1, 0, 0, 1, dx, dy])]; };
    return { p, ...type2(this.codes[g], this.global, p.local, p, accent) };
  }
  shape(g) {
    if (this.made.has(g)) return this.made.get(g);
    let out = EMPTY;
    if (g >= 0 && g < this.count) try { const { p, shape } = this.draw(g); let m = this.matrix || Pdf.ONE; if (p.matrix) m = Pdf.mul(m, p.matrix); out = scaled(shape, m); } catch { out = EMPTY; }
    this.made.set(g, out);
    return out;
  }
  advance(g) { try { const { p, wide } = this.draw(g); return wide * (this.matrix ? this.matrix[0] : 1) * (p.matrix ? p.matrix[0] : 1); } catch { return null; } }
}

// ---- Type 1 ---------------------------------------------------------------------------------------------------------------------------------

function decrypt(b, key, skip) {
  const out = new Uint8Array(Math.max(0, b.length - skip));
  for (let i = 0; i < b.length; i++) { const c = b[i]; if (i >= skip) out[i - skip] = c ^ key >> 8; key = (c + key) * 52845 + 22719 & 0xffff; }
  return out;
}
class Type1 {
  constructor(b) {
    if (b[0] === 128) { const parts = []; for (let i = 0; b[i] === 128 && b[i + 1] < 3; ) { const n = b[i + 2] | b[i + 3] << 8 | b[i + 4] << 16 | b[i + 5] << 24; parts.push(b.subarray(i + 6, i + 6 + n)); i += 6 + n; } b = Pdf.join(parts); }
    let at = Pdf.find(b, 'eexec');
    if (at < 0) throw bad();
    const clear = raw(b, 0, at);
    at += 5;
    while (SPACE[b[at]]) at++;
    let sealed = b.subarray(at);
    if (/^[0-9a-fA-F\s]{8}$/.test(raw(sealed, 0, 8))) sealed = Pdf.asciiHex(sealed);
    const p = decrypt(sealed, 55665, 4);
    const m = /\/FontMatrix\s*\[([^\]]*)\]/.exec(clear), q = m && m[1].trim().split(/\s+/).map(Number);
    this.matrix = q && q.length === 6 && q.every(isFinite) && q[0] ? q : [0.001, 0, 0, 0.001, 0, 0];
    this.encoding = new Array(256).fill('');
    if (/\/Encoding\s+StandardEncoding/.test(clear)) this.encoding = [...Pdf.ENCODING.StandardEncoding];
    else for (const e of clear.matchAll(/dup\s+(\d+)\s*\/(\S+)\s+put/g)) if (+e[1] < 256) this.encoding[+e[1]] = e[2];
    const iv = /\/lenIV\s+(-?\d+)/.exec(raw(p, 0, Math.min(p.length, 20000))), skip = iv ? +iv[1] : 4;
    const open = (from, n) => { const c = p.subarray(from, from + n); return skip < 0 ? c : decrypt(c, 4330, skip); };
    this.subrs = []; this.codes = new Map();
    const starts = Pdf.find(p, '/CharStrings'), r = new Pdf.Reader(p, 0);
    // Each is a number for its length, a word such as RD, one space and then the bytes.
    const subs = Pdf.find(p, '/Subrs');
    if (subs >= 0) {
      r.at = subs + 6;
      for (let n = 0; n < 200000; n++) {
        const x = r.next();
        if (x === Pdf.END || (starts > subs && r.at > starts)) break;
        if (!(x instanceof Pdf.Cmd) || x.cmd !== 'dup') continue;
        const i = r.next(), l = r.next(); r.next();
        if (typeof i !== 'number' || typeof l !== 'number' || l < 0 || i > 65535) break;
        this.subrs[i] = open(r.at + 1, l); r.at += 1 + l;
      }
    }
    if (starts < 0) throw bad();
    r.at = starts + 12;
    for (let n = 0, any = false; n < 400000; n++) {
      const x = r.next();
      if (x === Pdf.END) break;
      if (x instanceof Pdf.Cmd && x.cmd === 'end' && any) break;
      if (!(x instanceof Pdf.Name)) continue;
      const l = r.next(); if (typeof l !== 'number' || l < 0) continue;
      r.next();
      if (!this.codes.has(x.name)) this.codes.set(x.name, open(r.at + 1, l));
      r.at += 1 + l; any = true;
    }
    if (!this.codes.size) throw bad();
    this.made = new Map();
  }
  draw(name, deep = 0) {
    const pen = new Pen(), s = [], ps = [], code = this.codes.get(name);
    let wide = 0, side = 0, flex = null, over = false, left = 200000, extra = [];
    const run = (b, d) => {
      for (let i = 0; i < b.length && !over; ) {
        if (--left < 0) throw bad();
        const c = b[i++];
        if (c >= 32) { if (c < 247) s.push(c - 139); else if (c < 251) s.push((c - 247) * 256 + b[i++] + 108); else if (c < 255) s.push(-(c - 251) * 256 - b[i++] - 108); else { s.push(b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]); i += 4; } continue; }
        const move = (dx, dy) => { if (flex) { pen.x += dx; pen.y += dy; flex.push(pen.x, pen.y); } else pen.move(dx, dy); };
        const begun = () => { if (!pen.open) { pen.out.push(0, pen.x, pen.y); pen.open = true; } }; // after closing, some go on without a move
        switch (c) {
          case 4: move(0, s[s.length - 1] || 0); s.length = 0; break;
          case 5: begun(); pen.line(s[0], s[1]); s.length = 0; break;
          case 6: begun(); pen.line(s[0], 0); s.length = 0; break;
          case 7: begun(); pen.line(0, s[0]); s.length = 0; break;
          case 8: begun(); pen.curve(s[0], s[1], s[2], s[3], s[4], s[5]); s.length = 0; break;
          case 9: pen.end(); s.length = 0; break;
          case 10: { const f = this.subrs[s.pop()]; if (f && d < 12) run(f, d + 1); break; }
          case 11: return;
          case 13: pen.x = side = s[0]; wide = s[1]; s.length = 0; break;
          case 14: over = true; return;
          case 21: move(s[s.length - 2] || 0, s[s.length - 1] || 0); s.length = 0; break;
          case 22: move(s[s.length - 1] || 0, 0); s.length = 0; break;
          case 30: begun(); pen.curve(0, s[0], s[1], s[2], s[3], 0); s.length = 0; break;
          case 31: begun(); pen.curve(s[0], 0, s[1], s[2], 0, s[3]); s.length = 0; break;
          case 12: {
            const e = b[i++];
            if (e === 7) { pen.x = s[0]; pen.y = s[1]; wide = s[2]; s.length = 0; } else if (e === 12) { const y = s.pop(), x = s.pop(); s.push(x / y); } else if (e === 6) {
              const [asb, dx, dy, a, z] = s, S = Pdf.ENCODING.StandardEncoding; s.length = 0;
              if (deep < 3) { const base = this.draw(S[a], deep + 1), mark = this.draw(S[z], deep + 1); extra = [...base.shape, ...scaled(mark.shape, [1, 0, 0, 1, side + dx - asb, dy])]; }
              over = true; return;
            } else if (e === 16) {
              const o = s.pop(), n = s.pop(), args = s.splice(Math.max(0, s.length - n));
              if (o === 1) flex = []; else if (o === 2) { /* one more point, which move has noted */ } else if (o === 0 && flex) {
                const f = flex; flex = null;
                if (f.length >= 14) { begun(); pen.out.push(2, f[2], f[3], f[4], f[5], f[6], f[7], 2, f[8], f[9], f[10], f[11], f[12], f[13]); pen.x = f[12]; pen.y = f[13]; }
                ps.push(args[2] ?? pen.y, args[1] ?? pen.x);
              } else if (o === 3) ps.push(3); else for (const v of args.reverse()) ps.push(v);
            } else if (e === 17) s.push(ps.pop() ?? 0); else if (e === 33) { pen.x = s[0]; pen.y = s[1]; s.length = 0; } else s.length = 0;
            break;
          }
          default: s.length = 0;
        }
      }
    };
    if (code) run(code, 0);
    return { shape: [...pen.end(), ...extra], wide };
  }
  shape(name) {
    if (this.made.has(name)) return this.made.get(name);
    let out = EMPTY;
    try { out = scaled(this.draw(name).shape, this.matrix); } catch { out = EMPTY; }
    this.made.set(name, out);
    return out;
  }
  advance(name) { try { return this.codes.has(name) ? this.draw(name).wide * this.matrix[0] : null; } catch { return null; } }
}
Object.assign(Pdf, { TrueType, Cff, Type1, scaled });
})();
