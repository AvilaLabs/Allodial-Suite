// Reads JPEG pictures by itself: those made for print, with four inks, which browsers turn into wrong colours, and those whose
// numbers mean something else than red, green and blue. All others go to the browser.
'use strict';

(() => {
const { Trouble, MOST } = Pdf;
const ZIG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const COS = new Float32Array(64);
for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) COS[x * 8 + u] = Math.cos((2 * x + 1) * u * Math.PI / 16) * (u ? 0.5 : Math.SQRT1_2 / 2);

/** { w, h, n, adobe } without unpacking it. */
function look(b) {
  let adobe = -1;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 255) { i++; continue; }
    const m = b[i + 1];
    if (m === 255) { i++; continue; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m < 0xd8) || m === 0) { i += 2; continue; }
    const long = b[i + 2] << 8 | b[i + 3];
    if (m === 0xee && Pdf.raw(b, i + 4, i + 9) === 'Adobe') adobe = b[i + 15];
    if (m >= 0xc0 && m < 0xd0 && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: b[i + 7] << 8 | b[i + 8], h: b[i + 5] << 8 | b[i + 6], n: b[i + 9], adobe, kind: m, bits: b[i + 4], ids: [b[i + 10], b[i + 13], b[i + 16]] };
    if (m === 0xda) break;
    i += 2 + long;
  }
  return null;
}
/** The same picture without what a camera or a program wrote beside it, so that nothing turns it or changes its colours. */
function bare(b) {
  const parts = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 255) { i++; continue; }
    const m = b[i + 1];
    if (m === 255) { i++; continue; }
    if (m === 0xda) break;
    const long = b[i + 2] << 8 | b[i + 3];
    if (!((m > 0xe0 && m < 0xee) || m === 0xef || m === 0xfe)) parts.push(b.subarray(i, i + 2 + long));
    i += 2 + long;
  }
  parts.push(b.subarray(i));
  return Pdf.join(parts);
}

/** { w, h, n, data } with one byte for each part of the colour. `turn` says whether it is stored as brightness and two differences. */
function jpeg(b, turn) {
  const Q = [], H = [[], []];
  let frame = null, adobe = -1, every = 0, at = 2;
  const huff = (counts, vals) => { const t = new Int32Array(65536).fill(-1); let code = 0, k = 0; for (let l = 1; l <= 16; l++) { for (let i = 0; i < counts[l - 1]; i++, k++, code++) t.fill(l << 8 | vals[k], code << 16 - l, code + 1 << 16 - l); code <<= 1; } return t; };
  while (at + 3 < b.length) {
    if (b[at] !== 255) { at++; continue; }
    const m = b[at + 1];
    if (m === 255) { at++; continue; }
    if (m === 0xd9) break;
    if (m < 0xc0 || (m >= 0xd0 && m <= 0xd8)) { at += 2; continue; }
    const long = b[at + 2] << 8 | b[at + 3], end = at + 2 + long;
    let i = at + 4;
    if (m === 0xdb) while (i < end) { const c = b[i++], t = (Q[c & 15] = new Uint16Array(64)); for (let k = 0; k < 64; k++) { t[ZIG[k]] = c >> 4 ? b[i++] << 8 | b[i++] : b[i++]; } } else if (m === 0xc4) while (i < end) { const c = b[i++], counts = b.subarray(i, i + 16), n = counts.reduce((a, q) => a + q, 0); i += 16; H[c >> 4 & 1][c & 15] = huff(counts, b.subarray(i, i + n)); i += n; } else if (m === 0xdd) every = b[i] << 8 | b[i + 1];
    else if (m === 0xee && Pdf.raw(b, i, i + 5) === 'Adobe') adobe = b[i + 11];
    else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      if (b[i] !== 8 || frame) throw new Trouble('jpeg');
      const f = (frame = { more: m === 0xc2, h: b[i + 1] << 8 | b[i + 2], w: b[i + 3] << 8 | b[i + 4], parts: [] });
      for (let k = 0, n = b[i + 5]; k < n && k < 4; k++) { const o = i + 6 + 3 * k; f.parts.push({ id: b[o], h: b[o + 1] >> 4 || 1, v: b[o + 1] & 15 || 1, q: b[o + 2], dc: 0 }); }
      if (!f.w || !f.h || f.w * f.h > MOST.pixels || !f.parts.length) throw new Trouble('jpeg');
      f.H = Math.max(...f.parts.map((p) => p.h)); f.V = Math.max(...f.parts.map((p) => p.v));
      f.mx = Math.ceil(f.w / 8 / f.H); f.my = Math.ceil(f.h / 8 / f.V);
      for (const p of f.parts) { p.bw = Math.ceil(Math.ceil(f.w * p.h / f.H) / 8); p.bh = Math.ceil(Math.ceil(f.h * p.v / f.V) / 8); p.row = f.mx * p.h; p.c = new Int16Array(64 * p.row * f.my * p.v); }
    } else if (m > 0xc2 && m < 0xd0) throw new Trouble('jpeg'); else if (m === 0xda && frame) {
      const n = b[i++], list = [];
      for (let k = 0; k < n; k++) { const id = b[i++], t = b[i++], p = frame.parts.find((q) => q.id === id); if (p) { p.d = H[0][t >> 4]; p.a = H[1][t & 15]; list.push(p); } }
      const from = b[i++], to = b[i++], high = b[i] >> 4, low = b[i++] & 15;
      at = scan(b, i, frame, list, from, to, high, low, every);
      continue;
    }
    at = end;
  }
  if (!frame) throw new Trouble('jpeg');
  return whole(frame, Q, turn ?? null, adobe);
}

function scan(b, at, f, list, from, to, high, low, every) {
  let hold = 0, have = 0, runs = 0, end = false;
  const bit = () => { if (!have) { if (at >= b.length) { end = true; return 0; } hold = b[at++]; if (hold === 255) { const n = b[at]; if (n === 0) at++; else { at--; end = true; return 0; } } have = 8; } return hold >> --have & 1; };
  const bits = (n) => { let v = 0; while (n--) v = v << 1 | bit(); return v; };
  const sign = (n) => { if (!n) return 0; const v = bits(n); return v < 1 << n - 1 ? v - (1 << n) + 1 : v; };
  const code = (t) => { let c = 0; for (let l = 1; l <= 16; l++) { c = c << 1 | bit(); if (end) return 0; const e = t[c << 16 - l]; if (e >= 0 && e >> 8 === l) return e & 255; } end = true; return 0; };
  const block = !f.more ? (p, o) => {
    const t = code(p.d); p.c[o] = p.dc += sign(t);
    for (let k = 1; k < 64 && !end; ) { const rs = code(p.a), s = rs & 15, r = rs >> 4; if (!s) { if (r < 15) break; k += 16; continue; } k += r; if (k > 63) break; p.c[o + ZIG[k++]] = sign(s); }
  } : from === 0 ? (high ? (p, o) => { if (bit()) p.c[o] |= 1 << low; } : (p, o) => { const t = code(p.d); p.dc += sign(t); p.c[o] = p.dc * (1 << low); }) : !high ? (p, o) => {
    if (runs) { runs--; return; }
    for (let k = from; k <= to && !end; ) { const rs = code(p.a), s = rs & 15, r = rs >> 4; if (!s) { if (r < 15) { runs = bits(r) + (1 << r) - 1; break; } k += 16; continue; } k += r; if (k > 63) break; p.c[o + ZIG[k++]] = sign(s) * (1 << low); }
  } : (p, o) => {
    const one = 1 << low;
    let k = from;
    const fix = (z) => { if (bit() && !(p.c[z] & one)) p.c[z] += p.c[z] > 0 ? one : -one; };
    if (!runs) for (; k <= to && !end; k++) {
      const rs = code(p.a), s = rs & 15; let r = rs >> 4, v = 0;
      if (s) v = bit() ? one : -one; else if (r < 15) { runs = bits(r) + (1 << r); break; }
      for (; k <= to; k++) { const z = o + ZIG[k]; if (p.c[z]) fix(z); else if (!r--) { if (v) p.c[z] = v; break; } }
    }
    if (runs) { for (; k <= to; k++) { const z = o + ZIG[k]; if (p.c[z]) fix(z); } runs--; }
  };
  const alone = list.length === 1, all = alone ? list[0].bw * list[0].bh : f.mx * f.my;
  if (list.some((p) => (from === 0 ? !p.d && !high : !p.a) || (!f.more && !p.a))) return at;
  for (let n = 0; n < all; ) {
    for (const p of list) p.dc = 0;
    runs = 0; end = false; have = 0;
    for (let k = every || all; k > 0 && n < all && !end; k--, n++) {
      if (alone) { const p = list[0]; block(p, 64 * (((n / p.bw) | 0) * p.row + n % p.bw)); } else { const my = (n / f.mx) | 0, mx = n % f.mx; for (const p of list) for (let v = 0; v < p.v; v++) for (let h = 0; h < p.h; h++) block(p, 64 * ((my * p.v + v) * p.row + mx * p.h + h)); }
    }
    // On to the next mark.
    while (at + 1 < b.length && !(b[at] === 255 && b[at + 1] !== 0 && b[at + 1] !== 255)) at++;
    if (at + 1 >= b.length || b[at + 1] < 0xd0 || b[at + 1] > 0xd7) break;
    at += 2;
    if (every) n = Math.ceil(n / every) * every;
  }
  return at;
}

function whole(f, Q, turn, adobe) {
  const n = f.parts.length, { w, h } = f, data = new Uint8ClampedArray(w * h * n), t = new Float32Array(64);
  f.parts.forEach((p, k) => {
    const q = Q[p.q] || new Uint16Array(64).fill(1), row = p.row * 8, high = p.c.length / 64 / p.row * 8, plane = new Uint8ClampedArray(row * high);
    for (let i = 0, o = 0; o < p.c.length; i++, o += 64) {
      const x0 = i % p.row * 8, y0 = ((i / p.row) | 0) * 8;
      let flat = true;
      for (let j = 1; j < 64; j++) if (p.c[o + j]) { flat = false; break; }
      if (flat) { const v = p.c[o] * q[0] / 8 + 128; for (let y = 0; y < 8; y++) plane.fill(v, (y0 + y) * row + x0, (y0 + y) * row + x0 + 8); continue; }
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let v = 0; for (let u = 0; u < 8; u++) { const c = p.c[o + y * 8 + u]; if (c) v += c * q[y * 8 + u] * COS[x * 8 + u]; } t[y * 8 + x] = v; }
      for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { let v = 0; for (let u = 0; u < 8; u++) v += t[u * 8 + x] * COS[y * 8 + u]; plane[(y0 + y) * row + x0 + x] = v + 128; }
    }
    p.c = null;
    const sx = p.h / f.H, sy = p.v / f.V;
    if (sx === 1 && sy === 1) for (let y = 0, o = k; y < h; y++) for (let x = 0, i = y * row; x < w; x++, o += n) data[o] = plane[i++];
    else for (let y = 0, o = k; y < h; y++) {
      const fy = Math.max(0, (y + 0.5) * sy - 0.5), y1 = fy | 0, y2 = Math.min(high - 1, y1 + 1), a = fy - y1;
      for (let x = 0; x < w; x++, o += n) { const fx = Math.max(0, (x + 0.5) * sx - 0.5), x1 = fx | 0, x2 = Math.min(row - 1, x1 + 1), c = fx - x1; data[o] = (plane[y1 * row + x1] * (1 - c) + plane[y1 * row + x2] * c) * (1 - a) + (plane[y2 * row + x1] * (1 - c) + plane[y2 * row + x2] * c) * a; }
    }
  });
  const ids = f.parts.map((p) => p.id), differs = adobe >= 0 ? adobe > 0 : turn != null ? turn : n === 3 && !(ids[0] === 82 && ids[1] === 71);
  if (differs && n >= 3) for (let i = 0; i < data.length; i += n) {
    const y = data[i], b = data[i + 1] - 128, r = data[i + 2] - 128, R = y + 1.402 * r, G = y - 0.344136 * b - 0.714136 * r, B = y + 1.772 * b;
    if (n === 4) { data[i] = 255 - R; data[i + 1] = 255 - G; data[i + 2] = 255 - B; } else { data[i] = R; data[i + 1] = G; data[i + 2] = B; }
  }
  return { w, h, n, data };
}
Object.assign(Pdf, { jpeg, jpegLook: look, jpegBare: bare });
})();
