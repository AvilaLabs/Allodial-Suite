// QR codes, as ISO/IEC 18004 describes them, for bytes: writing one, and reading one from a picture. The one place in the suite that knows
// them. The page, the worker that reads (scan-reader.js) and Node load the same file. Only `Scan.write` makes something of the page.
'use strict';

(() => {
// How many bytes for correcting errors each block has, and how many blocks there are, for the versions 1 to 40.
const EXTRA = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
const BLOCKS = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};
const LEVEL = { L: 1, M: 0, Q: 3, H: 2 };
/** Where the small squares stand that help to straighten the picture. */
function marks(v) { if (v === 1) return []; const n = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, out = [6]; for (let p = v * 4 + 10; out.length < n; p -= step) out.splice(1, 0, p); return out; }
/** All bytes that a version has room for, with those for correcting. */
function room(v) { let n = (16 * v + 128) * v + 64; if (v > 1) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v > 6) n -= 36; } return n >> 3; }
const holds = (v, level) => room(v) - EXTRA[level][v - 1] * BLOCKS[level][v - 1];

// Counting in the field with 256 numbers, where x^8 + x^4 + x^3 + x^2 + 1 is nothing.
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function correcting(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) { const next = new Array(g.length + 1).fill(0); g.forEach((c, k) => { next[k] ^= c; next[k + 1] ^= times(c, EXP[i]); }); g = next; }
  const out = new Uint8Array(n);
  for (const b of data) { const f = b ^ out[0]; out.copyWithin(0, 1); out[n - 1] = 0; for (let i = 0; i < n; i++) out[i] ^= times(g[i + 1], f); }
  return out;
}
/** The data with its mode and length in front, filled up, cut into blocks and woven together. */
function words(bytes, v, level) {
  const most = holds(v, level), bits = [], put = (n, len) => { for (let i = len - 1; i >= 0; i--) bits.push((n >>> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, most * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = new Uint8Array(most); let n = bits.length / 8;
  for (let i = 0; i < bits.length; i++) data[i >> 3] |= bits[i] << (7 - (i & 7));
  for (let k = 0; n < most; k++) data[n++] = k % 2 ? 0x11 : 0xec;
  return woven(data, v, level);
}
function woven(data, v, level) {
  const blocks = BLOCKS[level][v - 1], extra = EXTRA[level][v - 1], all = room(v), short = blocks - (all % blocks), size = Math.floor(all / blocks) - extra, parts = [], out = [];
  for (let i = 0, at = 0; i < blocks; i++) { const d = data.subarray(at, (at += size + (i < short ? 0 : 1))); parts.push([d, correcting(d, extra)]); }
  for (let i = 0; i <= size; i++) for (const [d] of parts) if (i < d.length) out.push(d[i]);
  for (let i = 0; i < extra; i++) for (const [, e] of parts) out.push(e[i]);
  return Uint8Array.from(out);
}
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];
/** Fifteen bits that say the level and the mask, and eighteen that say the version, both so that errors in them can be found. */
function formatBits(level, mask) { const d = (LEVEL[level] << 3) | mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); return ((d << 10) | r) ^ 0x5412; }
function versionBits(v) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); return (v << 12) | r; }

/** What is the same in every code of a version: its size, the squares and lines that are always there, and the way the bits go around them. */
const KNOWN = [];
function layout(v) {
  if (KNOWN[v]) return KNOWN[v];
  const size = v * 4 + 17, base = new Uint8Array(size * size), fixed = new Uint8Array(size * size);
  const set = (x, y, on) => { base[y * size + x] = on ? 1 : 0; fixed[y * size + x] = 1; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, d !== 2 && d !== 4); }
  const at = marks(v), last = at.length - 1;
  at.forEach((x, i) => at.forEach((y, k) => { if ((i === 0 && k === 0) || (i === 0 && k === last) || (i === last && k === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  // The level and the mask are there twice, and so is the version. Both lists begin with the lowest bit.
  const format = [[], []], version = [[], []], cell = (x, y) => y * size + x;
  for (let i = 0; i < 15; i++) { format[0].push(i < 6 ? cell(8, i) : i < 8 ? cell(8, i + 1) : i === 8 ? cell(7, 8) : cell(14 - i, 8)); format[1].push(i < 8 ? cell(size - 1 - i, 8) : cell(8, size - 15 + i)); }
  if (v >= 7) for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), c = Math.floor(i / 3); version[0].push(cell(a, c)); version[1].push(cell(c, a)); }
  for (const i of [...format, ...version].flat()) fixed[i] = 1;
  set(8, size - 8, 1);
  const order = new Uint16Array(room(v) * 8); let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) { const i = cell(right - j, ((right + 1) & 2) === 0 ? size - 1 - k : k); if (!fixed[i] && n < order.length) order[n++] = i; } }
  return (KNOWN[v] = { size, base, fixed, order, format, version, at });
}

/** The code as rows of 0 and 1. `mask` is chosen as the standard says if it isn't given. */
function make(input, { level = 'M', version, mask } = {}) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input, fits = (v, l) => bytes.length <= holds(v, l) - (v < 10 ? 2 : 3);
  let v = version || 1;
  if (!version) while (v <= 40 && !fits(v, level)) v++;
  if (v > 40 || !fits(v, level)) return null;
  const { size, base, fixed, order, format, version: places } = layout(v), flat = base.slice(), bit = (n, i) => (n >>> i) & 1;
  const say = (m) => { const b = formatBits(level, m); for (const copy of format) copy.forEach((at, i) => { flat[at] = bit(b, i); }); };
  if (v >= 7) { const b = versionBits(v); for (const copy of places) copy.forEach((at, i) => { flat[at] = bit(b, i); }); }
  const all = words(bytes, v, level); for (let i = 0; i < order.length; i++) flat[order[i]] = bit(all[i >> 3], 7 - (i & 7));
  const cover = (m) => { for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) if (!fixed[i] && MASKS[m](x, y) === 0) flat[i] ^= 1; };
  const rows = () => Array.from({ length: size }, (_, y) => Array.from(flat.subarray(y * size, (y + 1) * size)));
  if (mask === undefined) { let least = Infinity; for (let m = 0; m < 8; m++) { cover(m); say(m); const n = penalty(rows()); if (n < least) { least = n; mask = m; } cover(m); } }
  cover(mask); say(mask);
  return Object.assign(rows(), { version: v, level, mask });
}
/** How hard a code is to read: long runs, squares, what looks like a corner, and too much of one color. */
function penalty(g) {
  const size = g.length; let n = 0, dark = 0;
  for (let turn = 0; turn < 2; turn++) for (let y = 0; y < size; y++) {
    let run = 0, color = -1, bits = 0;
    for (let x = 0; x < size; x++) {
      const c = turn ? g[x][y] : g[y][x]; if (!turn) dark += c;
      if (c === color) { run++; if (run === 5) n += 3; else if (run > 5) n++; } else { color = c; run = 1; }
      bits = ((bits << 1) & 0x7ff) | c; if (x >= 10 && (bits === 0x5d || bits === 0x5d0)) n += 40;
    }
  }
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { const c = g[y][x]; if (c === g[y][x + 1] && c === g[y + 1][x] && c === g[y + 1][x + 1]) n += 3; }
  return n + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
}
/** The dark squares as one path for an SVG, with the four empty ones around it that a reader needs. */
function path(g) { let d = ''; g.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x]) { let w = 1; while (r[x + w]) w++; d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`; x += w; } }); return d; }

// ---- reading --------------------------------------------------------------------------------------------------------------------------------
// A picture is looked at in several sizes. In each, every row is searched for the large squares in three corners, whose dark and light parts are
// 1:1:3:1:1 at any angle. Three that fit together say where the code lies and how it leans. The small squares in it straighten what is left,
// each cell is measured in the gray picture, and the bytes for correcting do the rest. All work has a limit that doesn't depend on the picture.

const MOST = 25, MANY = 28, TRIES = 5, AROUND = 12, SHARP = [0.1, 0.35, 0]; // the largest version that is read, how many squares are looked at, how many threes of them, how far around a point is looked, and how much blur is taken back

/** The picture at half its size, which also takes away noise and the stripes of a filmed screen. */
function half({ g, w, h, scale }) {
  const W = w >> 1, H = h >> 1, out = new Uint8Array(W * H);
  for (let y = 0, o = 0; y < H; y++) for (let x = 0, i = 2 * y * w; x < W; x++, i += 2) out[o++] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1] + 2) >> 2;
  return { g: out, w: W, h: H, scale: scale * 2 };
}
/** How much a point differs from its neighbors where nothing is to be seen, which is the noise of the camera. */
function rough({ g, w, h }) {
  const many = new Int32Array(256), step = Math.max(1, Math.floor((w * h) / 20000)); let n = 0, k = 0;
  for (let i = 1; i < w * h - 1; i += step) { many[Math.min(255, Math.abs(2 * g[i] - g[i - 1] - g[i + 1]))]++; n++; }
  for (let s = many[0]; s < n / 2 && k < 255; s += many[k]) k++;
  return k / 1.65;
}
/** Dark is 1 and light is 0, each against the mean of the `r` points on every side of it, where the edge of the picture goes on outside.
    Where a point differs by less than `near`, it is like the one before it. */
function split({ g, w, h }, r, near) {
  const bits = new Uint8Array(w * h), wide = 2 * r + 1, col = new Int32Array(w + wide), n = wide * wide, k = Math.round(near * n), row = (y) => Math.max(0, Math.min(h - 1, y)) * w;
  for (let y = -r - 1; y < r; y++) for (let x = 0, a = row(y), c = r + 1; x < w; x++) col[c++] += g[a++];
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0, a = row(y + r), b = row(y - r - 1), c = r + 1; x < w; x++, c++) col[c] = (col[c] + g[a++] - g[b++]) | 0;
    for (let x = 0; x <= r; x++) col[x] = col[r + 1];
    for (let x = w + r + 1; x < w + wide; x++) col[x] = col[w + r];
    let sum = 0, s = 0;
    for (let x = 0; x < wide; x++) sum += col[x];
    // The mean times how many there are, so that nothing is divided, and without a branch, which is quicker.
    for (let x = 0, a = wide; x < w; x++, i++) { sum = (sum + col[a++] - col[x]) | 0; const d = (Math.imul(g[i], n) - sum) | 0; s = (s & (((k - d) >>> 31) ^ 1)) | ((d + k) >>> 31); bits[i] = s; }
  }
  return bits;
}
/** Five lengths that go like 1:1:3:1:1. Light spreads into the dark in a camera, so a dark and a light one count together. */
function looks(a, b, c, d, e) {
  const all = a + b + c + d + e, m = all / 7, off = m * 0.62 + 0.5;
  return all >= 7 && a > m * 0.25 && b > m * 0.25 && d > m * 0.25 && e > m * 0.25 && c > m * 1.7 && Math.abs(a + b - 2 * m) < off && Math.abs(d + e - 2 * m) < off && Math.abs(b + c - 4 * m) < off && Math.abs(c + d - 4 * m) < off;
}
/** From the middle of a square along a line, both ways: where its core, its light ring and its dark ring end, in steps. */
const E = new Float64Array(6);
function through(bits, w, h, x, y, dx, dy, most, any) {
  const X = Math.round(x), Y = Math.round(y); if (X < 0 || Y < 0 || X >= w || Y >= h) return false;
  const own = bits[Y * w + X];
  for (let side = 0; side < 2; side++) {
    let k = 0;
    const sx = side ? -dx : dx, sy = side ? -dy : dy;
    for (let t = 1; k < 3; t++) {
      if (t > most) return false;
      const X = Math.round(x + sx * t), Y = Math.round(y + sy * t);
      if (X < 0 || Y < 0 || X >= w || Y >= h) { if (k === 2) { E[side * 3 + 2] = t - 0.5; break; } return false; }
      if ((bits[Y * w + X] === own) === (k === 1)) E[side * 3 + k++] = t - 0.5;
    }
  }
  return any || looks(E[2] - E[1], E[1] - E[0], E[0] + E[3], E[4] - E[3], E[5] - E[4]);
}
/** The large squares of a picture, dark on light or light on dark, those that most rows went through first. */
function squares(bits, w, h, step) {
  const at = new Int32Array(w + 1), best = (l) => l.sort((a, b) => b.n - a.n).slice(0, MANY);
  let found = [], checks = 0;
  for (let y = step >> 1; y < h; y += step) {
    const row = y * w, most = 100 + (6000 * y) / h; // so that a restless part of the picture doesn't take the time of what is below it
    if (found.length > 150) { const near = found.filter((f) => y - f.y < f.size), past = found.filter((f) => y - f.y >= f.size); found = [...best(near), ...best(past)]; }
    let n = 0;
    for (let x = 0, last = 2; x < w; x++) if (bits[row + x] !== last) { last = bits[row + x]; at[n++] = x; }
    at[n] = w;
    next: for (let i = 0; i + 5 <= n; i++) {
      const a = at[i], b = at[i + 5], c = at[i + 2], d = at[i + 3];
      if (!looks(at[i + 1] - a, c - at[i + 1], d - c, at[i + 4] - d, b - at[i + 4])) continue;
      let x = (c + d - 1) / 2, Y = y, size = b - a;
      const dark = bits[row + c];
      for (const f of found) if (f.dark === dark && Math.abs(f.x - x) < f.size / 7 && Math.abs(f.y - y) < f.size / 4 && size < f.size * 1.5 && size > f.size * 0.6) { f.n++; continue next; }
      if (++checks > most) break;
      if (!through(bits, w, h, x, Y, 0, 1, size * 2.2)) continue;
      Y += (E[0] - E[3]) / 2;
      if (!through(bits, w, h, x, Y, 1, 0, size * 1.5)) continue;
      x += (E[0] - E[3]) / 2; size = E[2] + E[5];
      if (!through(bits, w, h, x, Y, 0.7, 0.7, size * 2.2) && !through(bits, w, h, x, Y, 0.7, -0.7, size * 2.2)) continue;
      for (const f of found) if (f.dark === dark && Math.abs(f.x - x) < f.size / 4 && Math.abs(f.y - Y) < f.size / 4) { f.n++; continue next; }
      found.push({ x, y: Y, size, dark, n: 1 });
    }
  }
  return best(found);
}
/** How long a cell is at one square in the direction of another, or 0 if there is no square to be seen that way. Three lines beside each other
    are tried, as one of them may go through a bad place. */
function cell(bits, w, h, a, b) {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1, x = (b.x - a.x) / d, y = (b.y - a.y) / d, m = a.size / 12;
  let sum = 0, n = 0;
  for (const o of [0, -m, m]) if (through(bits, w, h, a.x - y * o, a.y + x * o, x, y, a.size * 2.5)) { sum += (E[2] + E[5] + E[1] + E[4]) / 12; n++; }
  if (n) return sum / n;
  // In a blurred picture the rings can be too thin or too thick, but where they end is still about right.
  const loose = through(bits, w, h, a.x, a.y, x, y, a.size * 1.2, true) ? (E[2] + E[5] + E[1] + E[4]) / 12 : 0;
  return loose > a.size / 12 && loose < a.size / 5 && E[0] + E[3] > loose * 1.5 && E[0] + E[3] < loose * 5 ? loose : 0;
}
/** Threes of squares that can be the corners of one code, the most likely first, as [in the corner, to the right, below, cells between them]. */
function threes(bits, w, h, all) {
  const n = all.length, L = new Float64Array(n * n), S = new Float64Array(n * n).fill(-1), out = [];
  const s = (i, j) => (S[i * n + j] < 0 ? (S[i * n + j] = cell(bits, w, h, all[i], all[j])) : S[i * n + j]);
  // How many cells are between two squares. This way of counting is exact for a plane that leans away.
  const between = (i, j) => { if (!L[i * n + j]) { const p = s(i, j) * s(j, i), v = p ? Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y) / Math.sqrt(p) : -1; L[i * n + j] = L[j * n + i] = v; } return L[i * n + j]; };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (all[i].dark !== all[j].dark) continue;
    const a = between(i, j); if (a < 11 || a > MOST * 4 + 26) continue;
    for (let k = j + 1; k < n; k++) {
      if (all[k].dark !== all[i].dark) continue;
      const b = between(i, k), c = between(j, k); if (b < 11 || c < 11) continue;
      const mean = (a + b + c) / 3, off = Math.max(Math.abs(a - mean), Math.abs(b - mean), Math.abs(c - mean)) / mean;
      if (off > 0.25) continue;
      for (const [o, p, q] of [[i, j, k], [j, i, k], [k, i, j]]) {
        // Seen from the right corner, the way between the two others goes through a corner of the square, and it is as long as both sides together.
        const O = all[o], P = all[p], Q = all[q], so = s(o, p) * 3.5 / Math.hypot(P.x - O.x, P.y - O.y), sq = s(o, q) * 3.5 / Math.hypot(Q.x - O.x, Q.y - O.y);
        const ax = (P.x - O.x) * so, ay = (P.y - O.y) * so, bx = (Q.x - O.x) * sq, by = (Q.y - O.y) * sq;
        let bent = 0;
        for (const sign of [1, -1]) { const x = ax + sign * bx, y = ay + sign * by, l = Math.hypot(x, y); if (l < 2) { bent += 1; continue; } bent += through(bits, w, h, O.x, O.y, x / l, y / l, l * 2.5, true) ? Math.min(1, Math.abs((E[2] + E[5]) / 2 / l - 1)) : 0.4; }
        const turn = ax * by - ay * bx, flat = Math.abs(turn) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
        if (flat < 0.2) continue;
        const three = turn > 0 ? [O, P, Q] : [O, Q, P];
        three.cells = (a + b + c - between(p, q)) / 2; three.off = off * 2 + bent - (O.n + P.n + Q.n > 8 ? 0.2 : 0);
        if (three.off < 0.4) out.push(three);
      }
    }
  }
  return out.sort((a, b) => a.off - b.off);
}

/** Brightness at a point of the first picture, between the four next points of the size `p`. */
function light(p, x, y) {
  const { g, w, h, scale } = p;
  x = (x + 0.5) / scale - 0.5; y = (y + 0.5) / scale - 0.5;
  if (!(x > 0)) x = 0; else if (x > w - 1.001) x = w - 1.001;
  if (!(y > 0)) y = 0; else if (y > h - 1.001) y = h - 1.001;
  const X = x | 0, Y = y | 0, i = Y * w + X, a = x - X, b = y - Y;
  return (g[i] * (1 - a) + g[i + 1] * a) * (1 - b) + (g[i + w] * (1 - a) + g[i + w + 1] * a) * b;
}
/** From cells to points, for a flat code seen from anywhere: the best fit for [cell x, cell y, x, y, how sure]. */
function fit(points) {
  const m = Array.from({ length: 8 }, () => new Float64Array(9)), [, , X, Y] = points[0];
  let far = 1, wide = 1; for (const [u, v, x, y] of points) { far = Math.max(far, Math.abs(x - X), Math.abs(y - Y)); wide = Math.max(wide, u, v); }
  const add = (r, sure) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 9; j++) m[i][j] += r[i] * r[j] * sure; };
  for (const [u, v, x, y, sure = 1] of points) { const a = u / wide, b = v / wide, p = (x - X) / far, q = (y - Y) / far; add([a, b, 1, 0, 0, 0, -a * p, -b * p, p], sure); add([0, 0, 0, a, b, 1, -a * q, -b * q, q], sure); }
  for (let c = 0; c < 8; c++) {
    let best = c; for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r;
    if (!(Math.abs(m[best][c]) > 1e-12)) return null;
    [m[c], m[best]] = [m[best], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 9; k++) m[r][k] -= f * m[c][k]; }
  }
  const [a, b, c, d, e, f, g, i] = m.map((r, k) => r[8] / r[k]);
  // Without the two scales again, so that it takes cells and gives points.
  return [(a * far) / wide + (X * g) / wide, (b * far) / wide + (X * i) / wide, c * far + X, (d * far) / wide + (Y * g) / wide, (e * far) / wide + (Y * i) / wide, f * far + Y, g / wide, i / wide];
}
const at = (H, u, v) => { const k = 1 / (H[6] * u + H[7] * v + 1); return [(H[0] * u + H[1] * v + H[2]) * k, (H[3] * u + H[4] * v + H[5]) * k]; };

/** One arm of a square, from its middle outward. Gives where three cells end, which is the same however much the dark or the light spreads. */
function arm(p, x, y, dx, dy, sign) {
  const m = Math.hypot(dx, dy), S = (t) => sign * light(p, x + dx * t, y + dy * t), edge = (from, to) => {
    // `from` and `to` are the middles of two parts, a dark one and a light one. The edge is where it is half as bright.
    const a = S(from), b = S(to), mid = (a + b) / 2, step = Math.max(0.05, Math.min(0.25, 0.5 / m)); let before = a;
    if (Math.abs(a - b) < 4) return NaN;
    for (let t = from + step; t <= to + 1e-6; t += step) { const now = S(t); if ((now > mid) !== (a > mid)) return t - step + (step * (mid - before)) / (now - before); before = now; }
    return NaN;
  };
  const one = edge(2, 3), two = edge(3, 4.1);
  return S(0) < S(2) && S(3) < S(2) && Math.abs(one - 2.5) < 0.8 && Math.abs(two - 3.5) < 0.8 ? (one + two) / 2 : 0;
}

const TINY = [0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0]; // a small square, 1 where it is light
/** How much the picture looks like a small square around a point, from -1 to 1. */
function tiny(p, x, y, ux, uy, vx, vy, sign) {
  let on = 0, all = 0, square = 0;
  for (let i = 0; i < 25; i++) { const a = (i % 5) - 2, b = ((i / 5) | 0) - 2, l = light(p, x + a * ux + b * vx, y + a * uy + b * vy); all += l; square += l * l; if (TINY[i]) on += l; }
  const spread = Math.sqrt(square * 25 - all * all);
  return spread > 60 ? (sign * (25 * on - 8 * all)) / (spread * 11.6619) : 0;
}

/** The steps to the next cell to the right and below, at a cell. */
function steps(H, u, v) { const [x, y] = at(H, u, v), [a, b] = at(H, u + 0.5, v), [c, d] = at(H, u - 0.5, v), [e, f] = at(H, u, v + 0.5), [g, h] = at(H, u, v - 0.5); return [a - c, b - d, e - g, f - h, x, y]; }

/** Where the code lies if there are `n` cells between its squares. The first guess comes from how much smaller a cell gets from one square to the
    other, and then the ends of the arms of all three squares say it exactly. */
function lie(p, [O, P, Q], n, sign, lean) {
  const [k, l] = lean, g = (k - 1) / n, i = (l - 1) / n, a = (k * P.x - O.x) / n, b = (l * Q.x - O.x) / n, d = (k * P.y - O.y) / n, e = (l * Q.y - O.y) / n, z = 1 - 3 * g - 3 * i;
  let H = [a / z, b / z, (O.x - 3 * a - 3 * b) / z, d / z, e / z, (O.y - 3 * d - 3 * e) / z, g / z, i / z], points = [];
  for (let round = 0; round < 3; round++) {
    const now = [];
    for (const [c, X, Y] of [[O, 3, 3], [P, 3 + n, 3], [Q, 3, 3 + n]]) {
      const [ux, uy, vx, vy, x, y] = steps(H, X, Y);
      now.push([X, Y, c.x, c.y, 0.2]);
      for (const [dx, dy, u, v] of [[ux, uy, 1, 0], [vx, vy, 0, 1]]) {
        const f = arm(p, x, y, dx, dy, sign), b = arm(p, x, y, -dx, -dy, sign);
        if (f && b) now.push([X + 3 * u, Y + 3 * v, x + dx * f, y + dy * f, 1], [X - 3 * u, Y - 3 * v, x - dx * b, y - dy * b, 1]);
      }
    }
    if (now.length < 11) break;
    const next = fit(now); if (!next) break;
    H = next; points = now;
  }
  return { H, points };
}
/** How well the two dotted lines between the squares are where they should be. 1 is perfect, and about 0 is chance or the wrong version. */
function dotted(p, H, size, sign) {
  let good = 0, all = 0;
  for (let way = 0; way < 2; way++) {
    let one = 0, two = 0;
    for (let i = 7; i <= size - 8; i++) {
      const [x, y] = way ? at(H, 6, i) : at(H, i, 6), l = light(p, x, y);
      if (i > 8) { const d = two - (one + l) / 2; good += i % 2 ? -d : d; all += Math.abs(d); }
      one = two; two = l;
    }
  }
  return all ? (sign * good) / all : 0;
}
/** Finds the small squares, beginning next to what is already known, and from them how far the picture is off anywhere in the code. */
function settle(p, laid, v, sign) {
  const { at: places } = layout(v), k = places.length, seen = new Array(k * k).fill(null), n = v * 4 + 10;
  let { H, points } = laid;
  if (k) {
    points = points.length ? points.slice() : [[3, 3], [3 + n, 3], [3, 3 + n]].map(([a, b]) => [a, b, ...at(H, a, b), 1]);
    for (let sum = 1; sum <= 2 * (k - 1); sum++) for (let j = Math.max(0, sum - k + 1); j <= Math.min(sum, k - 1); j++) {
      const i = sum - j; if ((i === 0 && j === k - 1) || (j === 0 && i === k - 1)) continue;
      const u = places[i], w = places[j], [ux, uy, vx, vy, x, y] = steps(H, u, w), known = (a, b) => (a >= 0 && b >= 0 && seen[b * k + a]) || null;
      const left = known(i - 1, j), up = known(i, j - 1), both = known(i - 1, j - 1), near = [left, up, both].filter(Boolean);
      const guess = [0, 1].map((c) => (left && up && both ? left[c] + up[c] - both[c] : near.length ? near.reduce((s, r) => s + r[c], 0) / near.length : 0));
      // The way to look is wide when there is nothing near, as a code that leans has its last corner a few cells from the first guess.
      const wide = near.length ? 2 : k === 2 ? Math.min(6, 2 + n / 8) : 2.5;
      let best = 0, bu = 0, bv = 0;
      const look = (a, b, less = 0) => { const s = tiny(p, x + a * ux + b * vx, y + a * uy + b * vy, ux, uy, vx, vy, sign) - less; if (s > best) { best = s; bu = a; bv = b; } };
      for (let b = -wide; b <= wide; b += 0.5) for (let a = -wide; a <= wide; a += 0.5) look(guess[0] + a, guess[1] + b, 0.02 * Math.hypot(a, b));
      if (best < 0.5) continue;
      for (const fine of [0.25, 0.12, 0.06]) { best = 0; const a = bu, b = bv; for (let c = -1; c <= 1; c++) for (let d = -1; d <= 1; d++) look(a + c * fine, b + d * fine); }
      seen[j * k + i] = [bu, bv];
      points.push([u, w, x + bu * ux + bv * vx, y + bu * uy + bv * vy, k === 2 ? 2 : 1]);
      if (k === 2) { const next = fit(points); if (next) H = next; }
    }
    if (k > 2) {
      const next = fit(points); if (next) H = next;
      seen.fill(null);
      const off = ([u, w, x, y]) => { const [ux, uy, vx, vy, X, Y] = steps(H, u, w), d = ux * vy - uy * vx || 1; return [((x - X) * vy - (y - Y) * vx) / d, ((y - Y) * ux - (x - X) * uy) / d]; };
      for (const q of points) { const i = places.indexOf(q[0]), j = places.indexOf(q[1]); if (i >= 0 && j >= 0) seen[j * k + i] = off(q); }
      const middle = (a, b) => { const all = points.filter((q) => Math.hypot(q[0] - a, q[1] - b) < 3.5 && q[4] === 1 && !(places.includes(q[0]) && places.includes(q[1]))).map(off); return all.length ? [0, 1].map((c) => all.reduce((s, r) => s + r[c], 0) / all.length) : [0, 0]; };
      seen[0] = middle(3, 3); seen[k - 1] = middle(3 + n, 3); seen[k * (k - 1)] = middle(3, 3 + n);
      // One that is far from all around it was something else in the picture.
      const around = (i, j) => { const all = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && i + a >= 0 && j + b >= 0 && i + a < k && j + b < k && seen[(j + b) * k + i + a]) all.push(seen[(j + b) * k + i + a]); return all; };
      const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
      const wrong = []; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const s = seen[j * k + i], all = around(i, j); if (s && all.length > 2 && Math.hypot(s[0] - mid(all.map((r) => r[0])), s[1] - mid(all.map((r) => r[1]))) > 0.8) wrong.push(j * k + i); }
      for (const i of wrong) seen[i] = null;
      for (let round = 0; round < k && seen.includes(null); round++) { const fill = []; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) if (!seen[j * k + i]) { const all = around(i, j); if (all.length) fill.push([j * k + i, [0, 1].map((c) => all.reduce((s, r) => s + r[c], 0) / all.length)]); } for (const [i, r] of fill) seen[i] = r; }
    }
  }
  return { H, off: k > 2 ? seen.map((r) => r || [0, 0]) : null };
}
/** The brightness of every cell, dark is low. */
function measure(p, { H, off }, v, sign) {
  const { size, at: places } = layout(v), k = places.length, out = new Float32Array(size * size), part = [], piece = [];
  if (off) for (let c = 0, i = 0; c < size; c++) { while (i < k - 2 && c > places[i + 1]) i++; piece.push(i); part.push(Math.max(-0.3, Math.min(1.3, (c - places[i]) / (places[i + 1] - places[i])))); }
  for (let y = 0, o = 0; y < size; y++) for (let x = 0; x < size; x++, o++) {
    let u = x, w = y;
    if (off) { const i = piece[y] * k + piece[x], a = part[x], b = part[y]; for (let c = 0; c < 2; c++) { const r = (off[i][c] * (1 - a) + off[i + 1][c] * a) * (1 - b) + (off[i + k][c] * (1 - a) + off[i + k + 1][c] * a) * b; if (c) w += r; else u += r; } }
    let sum = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const r = 1 / (H[6] * (u + a * 0.25) + H[7] * (w + b * 0.25) + 1); sum += light(p, (H[0] * (u + a * 0.25) + H[1] * (w + b * 0.25) + H[2]) * r, (H[3] * (u + a * 0.25) + H[4] * (w + b * 0.25) + H[5]) * r) * (a || b ? 1 : 2); }
    out[o] = sign > 0 ? sum / 10 : 255 - sum / 10;
  }
  return out;
}

/** The mean around each cell, `r` cells each way. */
function around(a, size, r) {
  const row = new Float32Array(size * size), out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) { let s = 0; const o = y * size; for (let x = -r; x < size; x++) { if (x + r < size) s += a[o + x + r]; if (x - r - 1 >= 0) s -= a[o + x - r - 1]; if (x >= 0) row[o + x] = s; } }
  for (let x = 0; x < size; x++) { let s = 0; for (let y = -r; y < size; y++) { if (y + r < size) s += row[(y + r) * size + x]; if (y - r - 1 >= 0) s -= row[(y - r - 1) * size + x]; if (y >= 0) out[y * size + x] = s; } }
  return out;
}
/** How dark each cell is against those around it: more than 0 is dark, and near 0 is not sure. `sharp` takes back what a blurred picture
    mixed into a cell from the ones next to it. */
function tell(cells, size, sharp) {
  let a = cells;
  if (sharp) { a = new Float32Array(cells.length); for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) { const c = cells[i]; a[i] = c + sharp * (4 * c - (x ? cells[i - 1] : c) - (x < size - 1 ? cells[i + 1] : c) - (y ? cells[i - size] : c) - (y < size - 1 ? cells[i + size] : c)); } }
  const R = 4, one = new Float32Array(a.length).fill(1), n = around(one, size, R), sum = around(a, size, R), dark = new Float32Array(a.length), many = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) if (a[i] * n[i] < sum[i]) { dark[i] = a[i]; many[i] = 1; }
  const ds = around(dark, size, R), dn = around(many, size, R), out = new Float32Array(a.length);
  let spread = 0;
  for (let i = 0; i < a.length; i++) { const lo = ds[i] / (dn[i] || 1), hi = (sum[i] - ds[i]) / (n[i] - dn[i] || 1); out[i] = (lo + hi) / 2 - a[i]; spread += hi - lo; }
  spread = spread / a.length / 2 || 1;
  for (let i = 0; i < a.length; i++) out[i] /= spread;
  return out;
}

/** Corrects a block in its place, whose last `n` bytes are for correcting and of which `lost` are known to be bad. Gives how many were wrong, or -1. */
function mend(block, n, lost) {
  const S = new Uint8Array(n), len = block.length, sums = () => { let bad = 0; for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < len; k++) s = (s ? EXP[LOG[s] + i] : 0) ^ block[k]; S[i] = s; bad |= s; } return bad; };
  if (!sums()) return 0;
  let L = new Uint8Array(n + 1), B, far = lost.length; L[0] = 1;
  lost.forEach((at, i) => { const x = EXP[len - 1 - at]; for (let k = i + 1; k > 0; k--) L[k] ^= times(L[k - 1], x); });
  B = L.slice();
  for (let r = lost.length + 1; r <= n; r++) {
    let d = 0; for (let i = 0; i < r; i++) d ^= times(L[i], S[r - 1 - i]);
    const next = new Uint8Array(n + 1); next.set(B.subarray(0, n), 1);
    if (!d) { B = next; continue; }
    const T = L.map((c, i) => c ^ times(d, next[i]));
    if (2 * far <= r + lost.length - 1) { far = r + lost.length - far; const by = 255 - LOG[d]; B = L.map((c) => times(c, EXP[by])); } else B = next;
    L = T;
  }
  let deg = n; while (deg && !L[deg]) deg--;
  if (2 * deg - lost.length > n) return -1;
  const W = new Uint8Array(n); for (let i = 0; i < n; i++) for (let k = 0; k <= Math.min(i, deg); k++) W[i] ^= times(S[i - k], L[k]);
  const was = block.slice(); let found = 0;
  for (let at = 0; at < len; at++) {
    const x = len - 1 - at, back = (255 - x) % 255, val = (c, m, every) => { let s = 0; for (let i = every ? 1 : 0; i < m; i += every ? 2 : 1) if (c[i]) s ^= EXP[(LOG[c[i]] + (every ? i - 1 : i) * back) % 255]; return s; };
    if (val(L, deg + 1)) continue;
    const down = val(L, deg + 1, true); if (!down) { block.set(was); return -1; }
    found++; block[at] ^= times(EXP[x], times(val(W, n), EXP[(255 - LOG[down]) % 255]));
  }
  if (found !== deg || sums()) { block.set(was); return -1; }
  return deg;
}

/** What the corrected bytes say. Numbers and the 45 letters are given as their characters. */
function said(data, v) {
  const all = data.length * 8, out = [], few = v < 10 ? 0 : v < 27 ? 1 : 2, LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  let i = 0;
  const take = (n) => { let x = 0; for (; n > 0; n--, i++) x = x * 2 + ((data[i >> 3] >> (7 - (i & 7))) & 1); return x; }, left = () => all - i, put = (s) => { for (const c of s) out.push(c.charCodeAt(0)); };
  while (left() >= 4) {
    const mode = take(4);
    if (mode === 0) break;
    if (mode === 7) { if (left() < 8) return null; const first = take(8), more = first < 128 ? 0 : first < 192 ? 8 : 16; if (left() < more) return null; take(more); continue; } // which alphabet it is in
    if (mode === 5) continue;
    if (mode === 9) { if (left() < 8) return null; take(8); continue; }
    if (mode === 3) { if (left() < 16) return null; take(16); continue; } // one of several codes, which are given each by itself
    const size = mode === 4 ? [8, 16, 16] : mode === 2 ? [9, 11, 13] : mode === 1 ? [10, 12, 14] : null;
    if (!size || left() < size[few]) return null;
    const n = take(size[few]);
    if (mode === 4) { if (left() < n * 8) return null; for (let k = 0; k < n; k++) out.push(take(8)); }
    else if (mode === 2) { if (left() < (n >> 1) * 11 + (n & 1) * 6) return null; for (let k = 0; k < n; k += 2) { const two = n - k > 1, x = take(two ? 11 : 6); if (x >= (two ? 2025 : 45)) return null; put(two ? LETTERS[(x / 45) | 0] + LETTERS[x % 45] : LETTERS[x]); } }
    else { if (left() < ((n / 3) | 0) * 10 + [0, 4, 7][n % 3]) return null; for (let k = 0; k < n; k += 3) { const w = Math.min(3, n - k), x = take([0, 4, 7, 10][w]); if (x >= 10 ** w) return null; put(String(x).padStart(w, '0')); } }
  }
  return Uint8Array.from(out);
}

const FORMATS = []; for (const l of ['L', 'M', 'Q', 'H']) for (let m = 0; m < 8; m++) FORMATS.push([l, m, formatBits(l, m)]);
// The smallest codes keep a few bytes only to notice that something is wrong, as the standard says.
const SPARE = { '1L': 3, '1M': 2, '1Q': 1, '1H': 1, '2L': 2, '3L': 1 };
/** From how dark each cell is to the bytes, or null. With `guess`, the bytes that are least sure count as lost, which corrects up to twice as many. */
function decode(tone, v, guess) {
  const { size, order, format } = layout(v);
  const near = FORMATS.map(([level, mask, bits]) => { let s = 0; for (const copy of format) copy.forEach((at, i) => { const t = Math.max(-1, Math.min(1, tone[at])); s += (bits >> i) & 1 ? t : -t; }); return [s, level, mask]; }).sort((a, b) => b[0] - a[0]);
  for (const [s, level, mask] of near.slice(0, 2)) {
    if (s < 12 || s < near[0][0] - 8) break;
    const total = room(v), blocks = BLOCKS[level][v - 1], extra = EXTRA[level][v - 1], short = blocks - (total % blocks), base = Math.floor(total / blocks) - extra, wrong = MASKS[mask];
    const parts = Array.from({ length: blocks }, (_, b) => new Uint8Array(base + (b < short ? 0 : 1) + extra)), sure = parts.map((q) => new Float32Array(q.length));
    for (let c = 0, b = 0, col = 0; c < total; c++) {
      let byte = 0, least = 9;
      for (let k = 0; k < 8; k++) { const i = order[c * 8 + k], t = tone[i], y = (i / size) | 0; byte = (byte << 1) | ((t > 0 ? 1 : 0) ^ (wrong(i - y * size, y) === 0 ? 1 : 0)); if (Math.abs(t) < least) least = Math.abs(t); }
      // First come the data of all blocks in turn, where the short ones have one less, and then what corrects them.
      if (c < base * blocks) { parts[b][col] = byte; sure[b][col] = least; }
      else if (c < base * blocks + blocks - short) { parts[short + c - base * blocks][base] = byte; sure[short + c - base * blocks][base] = least; b = blocks - 1; }
      else { const e = c - (total - extra * blocks); b = e % blocks; const q = parts[b], i = q.length - extra + ((e / blocks) | 0); q[i] = byte; sure[b][i] = least; continue; }
      if (++b === blocks) { b = 0; col++; }
    }
    const spare = guess ? Math.max(4, SPARE[v + level] || 0) : SPARE[v + level] || 0; let ok = true;
    const data = new Uint8Array(total - extra * blocks); let at = 0;
    for (let b = 0; ok && b < blocks; b++) {
      let lost = [];
      if (guess) lost = Array.from(sure[b].keys()).filter((i) => sure[b][i] < 0.6).sort((i, j) => sure[b][i] - sure[b][j]).slice(0, Math.max(0, Math.floor((extra - spare) * guess)));
      const n = mend(parts[b], extra, lost);
      if (n < 0 || 2 * n - Math.min(n, lost.length) > extra - spare) { ok = false; break; }
      data.set(parts[b].subarray(0, parts[b].length - extra), at); at += parts[b].length - extra;
    }
    const bytes = ok && said(data, v); if (bytes) return bytes;
  }
  return null;
}

/** One code of three squares, or null. */
function solve(sizes, bits, p, three) {
  const [O, P, Q] = three, sign = O.dark ? 1 : -1, near = (a, b) => Math.max(0.5, Math.min(2, Math.sqrt((cell(bits, p.w, p.h, a, b) || 1) / (cell(bits, p.w, p.h, b, a) || 1))));
  const lean = [near(O, P), near(O, Q)], up = ({ x, y }) => ({ x: (x + 0.5) * p.scale - 0.5, y: (y + 0.5) * p.scale - 0.5 }), corners = [up(O), up(P), up(Q)];
  const m = Math.min(Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y), Math.hypot(corners[2].x - corners[0].x, corners[2].y - corners[0].y)) / three.cells;
  // The size of the picture in which a cell is a few points wide, so that what is taken there is already a mean.
  let fine = sizes[0]; for (const q of sizes) if (m / q.scale >= 2.5) fine = q;
  const could = [];
  for (let v = 1; v <= MOST; v++) {
    const n = v * 4 + 10; if (Math.abs(n - three.cells) > Math.max(3.9, three.cells * 0.13)) continue;
    const laid = lie(fine, corners, n, sign, lean), s = dotted(fine, laid.H, v * 4 + 17, sign);
    if (s > 0.55) could.push([s - (0.5 * Math.abs(n - three.cells)) / three.cells, v, laid]);
  }
  for (const [, v, laid] of could.sort((a, b) => b[0] - a[0]).slice(0, 2)) {
    const cells = measure(fine, settle(fine, laid, v, sign), v, sign), { size } = layout(v), t = SHARP.map(() => null);
    const tone = (k) => (t[k] ||= tell(cells, size, SHARP[k]));
    for (const guess of [0, 0.5, 0.85]) for (let k = 0; k < SHARP.length; k++) { const r = decode(tone(k), v, guess); if (r) return r; }
    // Some cameras give their picture mirrored.
    const other = new Float32Array(size * size); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) other[x * size + y] = tone(0)[y * size + x];
    const r = decode(other, v, 0); if (r) return r;
  }
  return null;
}

function find(gray, width, height) {
  if (!(width >= 21 && height >= 21 && width * height <= 5e7) || !(gray?.length >= width * height)) return null;
  const sizes = [{ g: gray, w: width, h: height, scale: 1 }];
  while (sizes.length < 4 && Math.min(sizes.at(-1).w, sizes.at(-1).h) >= 160) sizes.push(half(sizes.at(-1)));
  // The second size first, as it is quick and most codes are read there. The first one is for small codes, the others are for noise and for near ones.
  const before = [];
  for (const p of sizes.length > 1 ? [sizes[1], ...sizes.slice(2, 3), sizes[0], ...sizes.slice(3)] : sizes) {
    const bits = split(p, AROUND, Math.max(2, Math.min(12, rough(p) * 1.5))), all = squares(bits, p.w, p.h, p.scale === 1 && height > 600 ? 2 : 1);
    // One of the three may only have been seen in another size.
    const known = all.length;
    for (const f of before) { const x = (f.x + 0.5) / p.scale - 0.5, y = (f.y + 0.5) / p.scale - 0.5, size = f.size / p.scale; if (size >= 7 && all.length < MANY + 8 && !all.some((q) => q.dark === f.dark && Math.hypot(q.x - x, q.y - y) < q.size / 3)) all.push({ ...f, x, y, size }); }
    for (const f of all.slice(0, Math.min(known, 12))) if (f.n > 1) before.push({ ...f, x: (f.x + 0.5) * p.scale - 0.5, y: (f.y + 0.5) * p.scale - 0.5, size: f.size * p.scale });
    for (const three of threes(bits, p.w, p.h, all).slice(0, TRIES)) { const r = solve(sizes, bits, p, three); if (r) return r; }
  }
  return null;
}
/** The bytes of a code in a gray picture, one byte for a point, or null. */
function read(gray, width, height) { try { return find(gray, width | 0, height | 0); } catch { return null; } }

/** The gray picture of one in color, as a canvas gives it. */
function gray(rgba) { const out = new Uint8Array(rgba.length >> 2); for (let i = 0, k = 0; i < out.length; i++, k += 4) out[i] = (rgba[k] * 77 + rgba[k + 1] * 150 + rgba[k + 2] * 29) >> 8; return out; }

/** Draws bytes or a text as a picture of the page, black on white in any theme, with the empty edge that a reader needs. It is as large as its
    place, and null if it is too much for one code. */
function write(input, { level, label = 'QR code' } = {}) {
  const grid = make(input, { level }); if (!grid) return null;
  const n = grid.length + 8, NS = 'http://www.w3.org/2000/svg', put = (name, all, ...inside) => { const e = document.createElementNS(NS, name); for (const k in all) e.setAttribute(k, all[k]); e.append(...inside); return e; };
  return put('svg', { viewBox: `0 0 ${n} ${n}`, 'shape-rendering': 'crispEdges', role: 'img', 'aria-label': label }, put('path', { fill: '#fff', d: `M0 0h${n}v${n}H0z` }), put('path', { fill: '#000', d: path(grid) }));
}

globalThis.Scan = { read, write, make, gray, parts: { find, path, correcting, mend, formatBits, versionBits, marks, room, holds, woven, layout, split, squares, threes, half, solve, rough } };
})();
