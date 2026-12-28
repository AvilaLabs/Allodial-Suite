// Writes pictures as JPEG, for scans that were blacked out in part and for making files smaller. The same dots always give the
// same bytes, and grey stays grey, which a browser wouldn't do.
'use strict';

(() => {
const ZIG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const LIGHT = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const TINT = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...new Array(32).fill(99)];
const DC = [[[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]], [[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]];
const hex = (s) => s.match(/../g).map((v) => parseInt(v, 16));
const AC = [[[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d], hex('01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa')],
  [[0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77], hex('000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa')]];
const table = ([count, list]) => { const code = new Uint32Array(256), long = new Uint8Array(256); let c = 0, k = 0; for (let l = 0; l < 16; l++) { for (let i = 0; i < count[l]; i++) { code[list[k]] = c++; long[list[k++]] = l + 1; } c <<= 1; } return { code, long }; };
const COS = new Float64Array(64); for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) COS[u * 8 + x] = (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * u * Math.PI / 16);

/** `data` has `n` numbers for every dot, 1 for grey, 3 for colour, 4 for ink. As a generator, so that others can do something in between. */
function* jpegWrite(data, w, h, n, quality = 82) {
  const s = quality < 50 ? 5000 / quality : 200 - 2 * quality, q = [LIGHT, TINT].map((t) => t.map((v) => Math.max(1, Math.min(255, Math.floor((v * s + 50) / 100)))));
  const out = new Pdf.Sink(Math.max(1024, w * h * n >> 3)), put = (...l) => { for (const v of l) out.put(v); }, seg = (id, l) => put(255, id, l.length + 2 >> 8, l.length + 2 & 255, ...l);
  const half = n === 3, comps = n === 1 ? [[1, 1, 0]] : n === 3 ? [[2, 2, 0], [1, 1, 1], [1, 1, 1]] : [[1, 1, 0], [1, 1, 0], [1, 1, 0], [1, 1, 0]];
  put(255, 0xd8);
  if (n === 4) seg(0xee, [65, 100, 111, 98, 101, 0, 100, 0, 0, 0, 0, 0]); else seg(0xe0, [74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  q.slice(0, half ? 2 : 1).forEach((t, i) => seg(0xdb, [i, ...ZIG.map((z) => t[z])]));
  seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, n, ...comps.flatMap(([a, b, t], i) => [i + 1, a << 4 | b, t])]);
  for (let i = 0; i < (half ? 2 : 1); i++) { seg(0xc4, [i, ...DC[i][0], ...DC[i][1]]); seg(0xc4, [16 | i, ...AC[i][0], ...AC[i][1]]); }
  seg(0xda, [n, ...comps.flatMap(([, , t], i) => [i + 1, t << 4 | t]), 0, 63, 0]);
  const dc = DC.map(table), ac = AC.map(table), last = new Int32Array(n), big = half ? 16 : 8;
  let acc = 0, fill = 0;
  const bits = (v, l) => { acc = acc << l | v; fill += l; while (fill >= 8) { const b = acc >> fill - 8 & 255; out.put(b); if (b === 255) out.put(0); fill -= 8; } acc &= (1 << fill) - 1; };
  const block = new Float64Array(64), tmp = new Float64Array(64), z = new Int32Array(64), scale = q.map((t) => Float64Array.from(t, (v) => 1 / v));
  const code = (c, t) => {
    for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) { let v = 0; for (let x = 0; x < 8; x++) v += block[y * 8 + x] * COS[u * 8 + x]; tmp[y * 8 + u] = v; }
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let a = 0; for (let y = 0; y < 8; y++) a += tmp[y * 8 + u] * COS[v * 8 + y]; block[v * 8 + u] = a; }
    for (let i = 0; i < 64; i++) z[i] = Math.round(block[ZIG[i]] * scale[t][ZIG[i]]);
    const size = (v) => 32 - Math.clz32(Math.abs(v)), put_ = (v, l) => { if (l) bits(v < 0 ? v + (1 << l) - 1 : v, l); };
    const d = z[0] - last[c]; last[c] = z[0];
    let l = size(d); bits(dc[t].code[l], dc[t].long[l]); put_(d, l);
    let run = 0, end = 63; while (end > 0 && !z[end]) end--;
    for (let i = 1; i <= end; i++) { if (!z[i]) { run++; continue; } while (run > 15) { bits(ac[t].code[240], ac[t].long[240]); run -= 16; } l = size(z[i]); bits(ac[t].code[run << 4 | l], ac[t].long[run << 4 | l]); put_(z[i], l); run = 0; }
    if (end < 63) bits(ac[t].code[0], ac[t].long[0]);
  };
  const Y = new Float64Array(256), B = new Float64Array(64), R = new Float64Array(64);
  for (let my = 0; my < h; my += big) {
    for (let mx = 0; mx < w; mx += big) {
      if (!half) { for (let c = 0; c < n; c++) { for (let y = 0; y < 8; y++) { const o = Math.min(h - 1, my + y) * w; for (let x = 0; x < 8; x++) block[y * 8 + x] = data[(o + Math.min(w - 1, mx + x)) * n + c] - 128; } code(c, 0); } continue; }
      B.fill(0); R.fill(0);
      for (let y = 0; y < 16; y++) { const o = Math.min(h - 1, my + y) * w; for (let x = 0; x < 16; x++) { const i = (o + Math.min(w - 1, mx + x)) * 3, r = data[i], g = data[i + 1], b = data[i + 2], k = (y >> 1) * 8 + (x >> 1); Y[y * 16 + x] = 0.299 * r + 0.587 * g + 0.114 * b - 128; B[k] += (-0.168736 * r - 0.331264 * g + 0.5 * b) / 4; R[k] += (0.5 * r - 0.418688 * g - 0.081312 * b) / 4; } }
      for (let k = 0; k < 4; k++) { const a = (k >> 1) * 128 + (k & 1) * 8; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) block[y * 8 + x] = Y[a + y * 16 + x]; code(0, 0); }
      block.set(B); code(1, 1); block.set(R); code(2, 1);
    }
    if (!(my & 127)) yield null;
  }
  if (fill) bits((1 << 8 - fill) - 1, 8 - fill);
  put(255, 0xd9);
  return out.done;
}
Object.assign(Pdf, { jpegWrite });
})();
