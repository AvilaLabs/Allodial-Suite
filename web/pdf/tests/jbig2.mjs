// JBIG2: a small encoder writes pages, and they have to come back dot by dot. If pdftoppm is there it has to see the same.
import { Pdf, check, done, tools } from './lib.mjs';

const QE = [0x5601, 0x3401, 0x1801, 0x0ac1, 0x0521, 0x0221, 0x5601, 0x5401, 0x4801, 0x3801, 0x3001, 0x2401, 0x1c01, 0x1601, 0x5601, 0x5401, 0x5101, 0x4801, 0x3801, 0x3401, 0x3001, 0x2801, 0x2401, 0x2201, 0x1c01, 0x1801, 0x1601, 0x1401, 0x1201, 0x1101, 0x0ac1, 0x09c1, 0x08a1, 0x0521, 0x0441, 0x02a1, 0x0221, 0x0141, 0x0111, 0x0085, 0x0049, 0x0025, 0x0015, 0x0009, 0x0005, 0x0001, 0x5601];
const MORE = [1, 2, 3, 4, 5, 38, 7, 8, 9, 10, 11, 12, 13, 29, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 45, 46];
const LESS = [1, 6, 9, 12, 29, 33, 6, 14, 14, 14, 17, 18, 20, 21, 14, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 46];
class Enc {
  constructor() { this.a = 0x8000; this.c = 0; this.ct = 12; this.out = []; this.b = null; }
  put() { if (this.b !== null) this.out.push(this.b); }
  byte() {
    if (this.b === 255) { this.put(); this.b = Math.floor(this.c / 2 ** 20); this.c %= 2 ** 20; this.ct = 7; return; }
    if (this.c >= 2 ** 27) { this.b = (this.b ?? 0) + 1; if (this.b === 255) { this.c %= 2 ** 27; this.put(); this.b = Math.floor(this.c / 2 ** 20); this.c %= 2 ** 20; this.ct = 7; return; } }
    this.put(); this.b = Math.floor(this.c / 2 ** 19) & 255; this.c %= 2 ** 19; this.ct = 8;
  }
  bit(cx, i, d) {
    let s = cx[i] >> 1, m = cx[i] & 1;
    const q = QE[s];
    this.a -= q;
    if (d === m) { if (this.a & 0x8000) { this.c += q; return; } if (this.a < q) this.a = q; else this.c += q; s = MORE[s]; } else { if (this.a < q) this.c += q; else this.a = q; if ([0, 6, 14].includes(s)) m ^= 1; s = LESS[s]; }
    cx[i] = s << 1 | m;
    do { this.a = this.a << 1; this.c *= 2; if (--this.ct === 0) this.byte(); } while (!(this.a & 0x8000));
  }
  end() { const t = this.c + this.a; this.c = Math.floor(this.c / 65536) * 65536 + 65535; if (this.c >= t) this.c -= 0x8000; this.c *= 2 ** this.ct; this.byte(); this.c *= 2 ** this.ct; this.byte(); this.put(); return [...this.out.slice(0), 255, 172]; }
}
const int = (e, cx, v) => {
  let p = 1; const bit = (d) => { e.bit(cx, p, d); p = p < 256 ? p << 1 | d : (p << 1 | d) & 511 | 256; }, bits = (x, n) => { while (n--) bit(Math.floor(x / 2 ** n) & 1); };
  if (v === null) { bit(1); bit(0); bits(0, 2); return; }
  bit(v < 0 ? 1 : 0); v = Math.abs(v);
  if (v < 4) { bit(0); bits(v, 2); } else if (v < 20) { bits(2, 2); bits(v - 4, 4); } else if (v < 84) { bits(6, 3); bits(v - 20, 6); } else if (v < 340) { bits(14, 4); bits(v - 84, 8); } else if (v < 4436) { bits(30, 5); bits(v - 340, 12); } else { bits(31, 5); bits(v - 4436, 32); }
};
const SHAPE = [[[-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [-3, -1], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [3, -1], [-4, 0], [-3, 0], [-2, 0], [-1, 0]], [[-1, -2], [0, -2], [1, -2], [2, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [3, -1], [-3, 0], [-2, 0], [-1, 0]], [[-1, -2], [0, -2], [1, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [-2, 0], [-1, 0]], [[-3, -1], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1], [-4, 0], [-3, 0], [-2, 0], [-1, 0]]];
const AT = [[3, -1, -3, -1, 2, -2, -2, -2], [3, -1], [2, -1], [2, -1]], SAME = [0x9b25, 0x0795, 0x00e5, 0x0195];
function region(e, cx, m, t, typical) {
  let same = 0;
  for (let y = 0; y < m.h; y++) {
    if (typical) { let s = y > 0; for (let x = 0; x < m.w && s; x++) s = m.b[y * m.w + x] === m.b[(y - 1) * m.w + x]; if (!y) s = m.b.subarray(0, m.w).every((v) => !v); s = s ? 1 : 0; e.bit(cx, SAME[t], s ^ same); same = s; if (s) continue; }
    for (let x = 0; x < m.w; x++) { let c = 0; for (const [dx, dy] of SHAPE[t]) { const i = x + dx, j = y + dy; c = c << 1 | (i >= 0 && i < m.w && j >= 0 ? m.b[j * m.w + i] : 0); } e.bit(cx, c, m.b[y * m.w + x]); }
  }
}
const u32 = (v) => [v >>> 24, v >>> 16 & 255, v >>> 8 & 255, v & 255];
const seg = (n, kind, refs, data) => [...u32(n), kind, refs.length << 5, ...refs, 1, ...u32(data.length), ...data];
const pageInfo = (w, h) => seg(1, 48, [], [...u32(w), ...u32(h), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const bmp = (w, h, f) => { const b = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = f(x, y) ? 1 : 0; return { w, h, b }; };
const packed = (m) => { const row = m.w + 7 >> 3, o = new Uint8Array(row * m.h).fill(255); for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.b[y * m.w + x]) o[y * row + (x >> 3)] &= ~(128 >> (x & 7)); return o; };
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const files = [];

const page = bmp(301, 220, (x, y) => (x - 150) ** 2 + (y - 110) ** 2 < 6000 !== ((x >> 4) + (y >> 5)) % 3 > 1 && y % 50 > 6);
for (let t = 0; t < 4; t++) for (const typical of [false, true]) {
  const e = new Enc(); region(e, new Uint8Array(65536), page, t, typical);
  const data = Uint8Array.from([...pageInfo(301, 220), ...seg(2, 38, [], [...u32(301), ...u32(220), ...u32(0), ...u32(0), 0, t << 1 | (typical ? 8 : 0), ...AT[t].map((v) => v & 255), ...e.end()])]);
  check(`a whole page, shape ${t}${typical ? ', with rows that are alike' : ''}`, same(Pdf.jbig2(data, null, 301, 220), packed(page)));
  files.push([data, null, 301, 220, page]);
}
{ // letters once, and then where they stand
  const syms = [bmp(9, 12, (x, y) => x === 4 || y === 0 || y === 11), bmp(14, 12, (x, y) => (x - 7) ** 2 + (y - 6) ** 2 < 30), bmp(10, 17, (x, y) => (x + y) % 5 < 2)], d = new Enc(), cx = {}, c = (k) => (cx[k] ||= new Uint8Array(k === 'ID' ? 4096 : 512)), gb = new Uint8Array(65536);
  int(d, c('DH'), 12); int(d, c('DW'), 9); region(d, gb, syms[0], 0); int(d, c('DW'), 5); region(d, gb, syms[1], 0); int(d, c('DW'), null);
  int(d, c('DH'), 5); int(d, c('DW'), 10); region(d, gb, syms[2], 0); int(d, c('DW'), null);
  int(d, c('EX'), 0); int(d, c('EX'), 3);
  const globals = Uint8Array.from(seg(0, 0, [], [0, 0, ...AT[0].map((v) => v & 255), ...u32(3), ...u32(3), ...d.end()]));
  for (const corner of [0, 1, 2, 3]) {
    const e = new Enc(), k = {}, x = (q) => (k[q] ||= new Uint8Array(q === 'ID' ? 4096 : 512)), want = bmp(200, 90, () => 0);
    const place = [[[5, 0], [40, 1], [60, 2]], [[12, 2], [30, 0], [50, 1], [90, 1]]];
    int(e, x('DT'), 0);
    let first = 0;
    place.forEach((row, r) => { int(e, x('DT'), r ? 40 : 30); const t = r ? 70 : 30; let s = 0; row.forEach(([dx, id], i) => { const m = syms[id]; if (!i) { int(e, x('FS'), dx - first); first = s = dx; } else { int(e, x('DS'), dx - s); s = dx; } let p = 1; for (let b = 1; b >= 0; b--) { const v = id >> b & 1; e.bit(x('ID'), p, v); p = p << 1 | v; } const left = s, top = corner & 1 ? t : t - m.h + 1; for (let yy = 0; yy < m.h; yy++) for (let xx = 0; xx < m.w; xx++) if (m.b[yy * m.w + xx] && top + yy < 90 && left + xx < 200) want.b[(top + yy) * 200 + left + xx] = 1; s += m.w - 1; }); int(e, x('DS'), null); });
    const data = Uint8Array.from([...pageInfo(200, 90), ...seg(2, 6, [0], [...u32(200), ...u32(90), ...u32(0), ...u32(0), 0, 0, corner << 4, ...u32(7), ...e.end()])]);
    check(`letters from a list, held at corner ${corner}`, same(Pdf.jbig2(data, globals, 200, 90), packed(want)));
    files.push([data, globals, 200, 90, want]);
  }
}
// The same picture is given to pdftoppm twice, packed and plain, so that only the unpacking is compared.
if (tools.pdftoppm) for (const [i, [data, globals, w, h, want]] of files.entries()) {
  const see = (parms, bytes, extra) => {
    const o = extra ? [['', extra]] : [];
    o.push([`/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/BitsPerComponent 1/ColorSpace/DeviceGray${parms}`, bytes]);
    return tools.gray(tools.pdf(o, `q ${w} 0 0 ${h} 0 0 cm /I Do Q`, `/XObject<</I ${o.length} 0 R>>`, [0, 0, w, h]), 72);
  };
  const a = see(`/Filter/JBIG2Decode${globals ? '/DecodeParms<</JBIG2Globals 1 0 R>>' : ''}`, data, globals), b = see('', packed(want));
  let off = 0, ink = 0;
  for (let k = 0; k < b.b.length; k++) { if (a.b[k] !== b.b[k]) off++; if (b.b[k] < 128) ink++; }
  check(`pdftoppm sees page ${i} alike`, a.w === b.w && a.h === b.h && off === 0 && ink > 100, { off, ink });
}
for (let i = 0; i < 400; i++) { const [data, g, w, h] = files[i % files.length], b = data.slice(); for (let k = 0; k < 3; k++) b[Math.floor((i * 7919 + k * 104729) % b.length)] = i * 31 + k & 255; const t = performance.now(); try { Pdf.jbig2(b, g, w, h); } catch (e) { if (!(e instanceof Pdf.Trouble)) check('damage gives a message', false, e.stack); } if (performance.now() - t > 3000) check('damage takes no time', false, i); }
done();
