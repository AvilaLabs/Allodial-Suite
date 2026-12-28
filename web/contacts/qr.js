// QR codes, as ISO/IEC 18004 describes them, for bytes. Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts;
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

/** The code as rows of 0 and 1. `mask` is chosen as the standard says if it isn't given. */
function make(input, { level = 'M', version, mask } = {}) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input, fits = (v, l) => bytes.length <= holds(v, l) - (v < 10 ? 2 : 3);
  let v = version || 1;
  if (!version) while (v <= 40 && !fits(v, level)) v++;
  if (v > 40 || !fits(v, level)) return null;
  const size = v * 4 + 17, grid = Array.from({ length: size }, () => new Uint8Array(size)), fixed = Array.from({ length: size }, () => new Uint8Array(size));
  const set = (x, y, on) => { grid[y][x] = on ? 1 : 0; fixed[y][x] = 1; }, bit = (n, i) => (n >>> i) & 1;
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, d !== 2 && d !== 4); }
  const at = marks(v), last = at.length - 1;
  at.forEach((x, i) => at.forEach((y, k) => { if ((i === 0 && k === 0) || (i === 0 && k === last) || (i === last && k === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (m) => { const b = formatBits(level, m); for (let i = 0; i <= 5; i++) set(8, i, bit(b, i)); set(8, 7, bit(b, 6)); set(8, 8, bit(b, 7)); set(7, 8, bit(b, 8)); for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i)); for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(b, i)); for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(b, i)); set(8, size - 8, 1); };
  format(0);
  if (v >= 7) { const b = versionBits(v); for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, bit(b, i)); set(c, a, bit(b, i)); } }
  const all = words(bytes, v, level); let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - k : k; if (!fixed[y][x] && i < all.length * 8) { grid[y][x] = bit(all[i >> 3], 7 - (i & 7)); i++; } } }
  const cover = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[m](x, y) === 0) grid[y][x] ^= 1; };
  if (mask === undefined) { let least = Infinity; for (let m = 0; m < 8; m++) { cover(m); format(m); const n = penalty(grid); if (n < least) { least = n; mask = m; } cover(m); } }
  cover(mask); format(mask);
  return Object.assign(grid.map((r) => Array.from(r)), { version: v, level, mask });
}
/** How hard a code is to read: long runs, squares, what looks like a corner, and too much of one colour. */
function penalty(g) {
  const size = g.length; let n = 0, dark = 0;
  for (let turn = 0; turn < 2; turn++) for (let y = 0; y < size; y++) {
    let run = 0, colour = -1, bits = 0;
    for (let x = 0; x < size; x++) {
      const c = turn ? g[x][y] : g[y][x]; if (!turn) dark += c;
      if (c === colour) { run++; if (run === 5) n += 3; else if (run > 5) n++; } else { colour = c; run = 1; }
      bits = ((bits << 1) & 0x7ff) | c; if (x >= 10 && (bits === 0x5d || bits === 0x5d0)) n += 40;
    }
  }
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { const c = g[y][x]; if (c === g[y][x + 1] && c === g[y + 1][x] && c === g[y + 1][x + 1]) n += 3; }
  return n + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
}
/** The dark squares as one path for an SVG, with the four empty ones around it that a reader needs. */
function path(g) { let d = ''; g.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x]) { let w = 1; while (r[x + w]) w++; d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`; x += w; } }); return d; }
C.qr = { make, path, correcting, formatBits, versionBits, marks, room, holds, woven };
})();
