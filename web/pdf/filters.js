// What a stream was packed with. Deflate is in base.js, JBIG2 and JPEG have files of their own.
'use strict';

(() => {
const { MOST, Sink, inflate, Dict, SPACE } = Pdf;

function lzw(b, early, most) {
  const out = new Sink(b.length * 4, most), from = new Int32Array(4097), long = new Uint16Array(4097);
  // Every entry is a place in what was already written, so nothing has to be put together.
  let at = 0, hold = 0, have = 0, w = 9, next = 258, last = -1, lastAt = 0, lastLong = 0;
  for (;;) {
    while (have < w && at < b.length) { hold = (hold << 8 | b[at++]) >>> 0; have += 8; }
    if (have < w) break;
    const c = hold >>> (have - w) & (1 << w) - 1;
    have -= w; hold &= (1 << have) - 1;
    if (c === 257) break;
    if (c === 256) { w = 9; next = 258; last = -1; continue; }
    const here = out.n;
    if (c < 256) out.put(c);
    else if (c < next) { if (!out.room(long[c])) break; for (let i = 0, f = from[c]; i < long[c]; i++) out.b[out.n++] = out.b[f + i]; } else if (c === next && last >= 0) { if (!out.room(lastLong + 1)) break; for (let i = 0; i < lastLong; i++) out.b[out.n++] = out.b[lastAt + i]; out.b[out.n++] = out.b[lastAt]; } else break;
    if (out.full) break;
    if (last >= 0 && next < 4096) { from[next] = lastAt; long[next] = lastLong + 1; next++; }
    last = c; lastAt = here; lastLong = out.n - here;
    if (next + early >= 1 << w && w < 12) w++;
  }
  return out.done;
}
function ascii85(b) {
  const out = new Sink(b.length);
  let v = 0, n = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (SPACE[c]) continue;
    if (c === 126) break;
    if (c === 122 && !n) { out.add([0, 0, 0, 0]); continue; }
    if (c < 33 || c > 117) continue;
    v = v * 85 + c - 33;
    if (++n === 5) { v %= 2 ** 32; out.add([v / 2 ** 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255]); v = n = 0; }
  }
  if (n > 1) { for (let i = n; i < 5; i++) v = v * 85 + 84; v %= 2 ** 32; out.add([v / 2 ** 24 & 255, v >>> 16 & 255, v >>> 8 & 255].slice(0, n - 1)); }
  return out.done;
}
function asciiHex(b) {
  const out = new Sink(b.length >> 1);
  let high = -1;
  for (const c of b) {
    if (c === 62) break;
    const h = c >= 48 && c < 58 ? c - 48 : c >= 65 && c < 71 ? c - 55 : c >= 97 && c < 103 ? c - 87 : -1;
    if (h < 0) continue;
    if (high < 0) high = h; else { out.put(high << 4 | h); high = -1; }
  }
  if (high >= 0) out.put(high << 4);
  return out.done;
}
function runs(b, most) {
  const out = new Sink(b.length * 2, most);
  for (let i = 0; i < b.length && b[i] !== 128 && !out.full; ) { const n = b[i++]; if (n < 128) { out.add(b.subarray(i, i + n + 1)); i += n + 1; } else { const c = b[i++]; for (let k = 257 - n; k > 0; k--) out.put(c); } }
  return out.done;
}

/** Undoes what was done to make the numbers smaller. */
function predict(b, p) {
  const kind = p?.num('Predictor', 1) || 1;
  if (kind < 2) return b;
  const colors = Math.max(1, Math.min(64, p.num('Colors', 1))), bits = p.num('BitsPerComponent', 8), columns = Math.max(1, p.num('Columns', 1));
  const px = Math.max(1, colors * bits + 7 >> 3), row = columns * colors * bits + 7 >> 3;
  if (row > 1 << 28 || ![1, 2, 4, 8, 16].includes(bits)) return b;
  if (kind === 2) {
    const out = b.slice();
    for (let y = 0; y < out.length; y += row) {
      const end = Math.min(out.length, y + row);
      if (bits === 8) for (let i = y + colors; i < end; i++) out[i] += out[i - colors];
      else if (bits === 16) for (let i = y + 2 * colors; i + 1 < end; i += 2) { const v = (out[i] << 8 | out[i + 1]) + (out[i - 2 * colors] << 8 | out[i - 2 * colors + 1]); out[i] = v >> 8; out[i + 1] = v; } else {
        const was = new Uint8Array(colors), m = (1 << bits) - 1;
        for (let x = 0, o = y * 8; x < columns * colors && o >> 3 < end; x++, o += bits) { const s = 8 - bits - (o & 7), c = x % colors, v = was[c] = (out[o >> 3] >> s & m) + was[c] & m; out[o >> 3] = out[o >> 3] & ~(m << s) | v << s; }
      }
    }
    return out;
  }
  const rows = Math.ceil(b.length / (row + 1)), out = new Uint8Array(rows * row);
  let n = 0;
  for (let y = 0; y < rows; y++) {
    const from = y * (row + 1), how = b[from], o = y * row, up = o - row, len = Math.min(row, b.length - from - 1);
    for (let i = 0; i < len; i++) {
      const v = b[from + 1 + i], l = i >= px ? out[o + i - px] : 0, u = y ? out[up + i] : 0;
      if (how === 0) out[o + i] = v; else if (how === 1) out[o + i] = v + l; else if (how === 2) out[o + i] = v + u; else if (how === 3) out[o + i] = v + (l + u >> 1);
      else if (how === 4) { const c = y && i >= px ? out[up + i - px] : 0, q = l + u - c, a = Math.abs(q - l), d = Math.abs(q - u), e = Math.abs(q - c); out[o + i] = v + (a <= d && a <= e ? l : d <= e ? u : c); } else out[o + i] = v;
    }
    n = o + Math.max(0, len);
  }
  return out.subarray(0, n);
}

// ---- CCITT, for fax and scanners --------------------------------------------------------------------------------------------

// Codes as text, for white and for black: the ends 0 to 63, then 64, 128 and so on.
const WHITE = '00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100 11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011'.split(' ');
const BLACK = '0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111 0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101'.split(' ');
const LONG = '00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111'.split(' ');
let faxes = null;
function faxTables() {
  const make = (list) => { const t = new Int32Array(1 << 13).fill(-1); for (const [s, v] of list) { const n = parseInt(s, 2) << 13 - s.length; for (let i = 0; i < 1 << 13 - s.length; i++) t[n + i] = s.length << 16 | v; } return t; };
  const lengths = (l) => [...l.map((s, i) => [s, i < 64 ? i : (i - 63) * 64]), ...LONG.map((s, i) => [s, 1792 + 64 * i])];
  return (faxes ||= { white: make(lengths(WHITE)), black: make(lengths(BLACK)), two: make([['1', 3], ['011', 4], ['000011', 5], ['0000011', 6], ['010', 2], ['000010', 1], ['0000010', 0], ['0001', 7], ['001', 8]]) });
}
/** Gives rows of bits, 1 for white as PDF wants them. `end` is told where the code stopped. */
function fax(b, { k = 0, columns = 1728, rows = 0, align = false, black = false, most = MOST.unpacked } = {}) {
  const T = faxTables(), row = columns + 7 >> 3, out = new Sink(row * (rows || 1000), Math.min(most, rows ? rows * row : most));
  let at = 0;
  const end = b.length * 8;
  const look = (n) => { const i = at >> 3, v = ((b[i] || 0) << 24 | (b[i + 1] || 0) << 16 | (b[i + 2] || 0) << 8 | (b[i + 3] || 0)) << (at & 7) >>> 32 - n; return v; };
  const run = (dark) => { let n = 0; for (;;) { const e = (dark ? T.black : T.white)[look(13)]; if (e < 0) return -1; at += e >> 16; n += e & 0xffff; if ((e & 0xffff) < 64) return n; } };
  // The places where the colour changes, first to black. Behind them stands the width, several times.
  let ref = [columns, columns, columns], bad = 0;
  while ((!rows || out.n < rows * row) && at < end && !out.full) {
    if (align && k <= 0) at = at + 7 & ~7;
    // The mark between lines, if there is one. Two of them in a row, or six, are the end.
    let marks = 0, one = -1;
    for (;;) {
      const from = at;
      while (at < end && look(12) === 0) at++;
      if (look(12) !== 1) { at = from; break; }
      at += 12; marks++;
      if (k > 0) { one = look(1); at++; }
    }
    if (marks >= (k < 0 ? 2 : 3) || at >= end) break;
    let flat = k === 0;
    if (k > 0) { if (one < 0) { one = look(1); at++; } flat = one === 1; }
    const cur = [];
    let a = 0, dark = false, i = 0, ok = true;
    if (flat) {
      while (a < columns) { const n = run(dark); if (n < 0) { ok = false; break; } a = Math.min(columns, a + n); cur.push(a); dark = !dark; }
    } else {
      let first = true;
      while (a < columns) {
        // b1 is the first change behind a that goes to the other colour.
        i = dark ? 1 : 0;
        while (i < ref.length && (first ? ref[i] < 0 : ref[i] <= a) && ref[i] < columns) i += 2;
        const b1 = ref[i] ?? columns, b2 = ref[i + 1] ?? columns, e = T.two[look(13)];
        if (e < 0) { ok = false; break; }
        const what = e & 0xffff;
        if (what === 8) {
          at += 3;
          const n = run(dark); if (n < 0) { ok = false; break; }
          const m = run(!dark); if (m < 0) { ok = false; a = Math.min(columns, a + n); cur.push(a); break; }
          a = Math.min(columns, a + n); cur.push(a); a = Math.min(columns, a + m); cur.push(a);
        } else if (what === 7) { at += 4; a = b2; } else { at += e >> 16; a = Math.max(cur.length ? cur[cur.length - 1] : 0, Math.min(columns, b1 + what - 3)); cur.push(a); dark = !dark; }
        first = false;
      }
    }
    if (!ok) {
      if (++bad > 100 || k < 0) { if (cur.length < 2 && k < 0) break; } else { while (at < end && look(12) !== 1) at++; } // on to the next line that begins properly
    }
    const line = new Uint8Array(row).fill(black ? 0 : 255);
    for (let n = 0; n < cur.length; n += 2) for (let x = cur[n], to = Math.min(columns, cur[n + 1] ?? columns); x < to; ) { if (!(x & 7) && to - x >= 8) { line[x >> 3] = black ? 255 : 0; x += 8; } else { line[x >> 3] ^= 128 >> (x & 7); x++; } }
    out.add(line);
    cur.push(columns, columns, columns);
    ref = cur;
    if (!ok && k < 0) break;
  }
  fax.end = at + 7 >> 3;
  if (!rows || out.n >= rows * row) return out.done;
  const whole = new Uint8Array(Math.min(most, rows * row)).fill(black ? 0 : 255);
  whole.set(out.done);
  return whole;
}

// ---- all of them, one after the other -------------------------------------------------------------------------------------------

const SHORT = { Fl: 'FlateDecode', LZW: 'LZWDecode', A85: 'ASCII85Decode', AHx: 'ASCIIHexDecode', RL: 'RunLengthDecode', CCF: 'CCITTFaxDecode', DCT: 'DCTDecode' };
/** { bytes, left }, where `left` is a filter for pictures that wasn't undone, with its settings in `with`. */
function unpack(s, most = MOST.unpacked) {
  const d = s.dict, list = (k, l) => { const v = d.get(k, l); return v == null ? [] : Array.isArray(v) ? v.map((x) => d.doc?.get(x) ?? x) : [v]; };
  const how = list('Filter', 'F').map(Pdf.nameOf).filter(Boolean).slice(0, 12), set = list('DecodeParms', 'DP');
  let b = s.body;
  for (let i = 0; i < how.length; i++) {
    const p = set[i] instanceof Dict ? set[i] : null, f = SHORT[how[i]] || how[i];
    if (f === 'FlateDecode') b = predict(inflate(b, { most }), p);
    else if (f === 'LZWDecode') b = predict(lzw(b, p ? p.num('EarlyChange', 1) : 1, most), p);
    else if (f === 'ASCII85Decode') b = ascii85(b[0] === 60 && b[1] === 126 ? b.subarray(2) : b);
    else if (f === 'ASCIIHexDecode') b = asciiHex(b);
    else if (f === 'RunLengthDecode') b = runs(b, most);
    else if (f === 'CCITTFaxDecode') b = fax(b, { k: p?.num('K') || 0, columns: Math.max(1, Math.min(1 << 20, p?.num('Columns', 1728) || 1728)), rows: Math.max(0, p?.num('Rows') || d.num('Height') || d.num('H')), align: p?.get('EncodedByteAlign') === true, black: p?.get('BlackIs1') === true, most });
    else if (f === 'JBIG2Decode' && Pdf.jbig2) { const g = p?.get('JBIG2Globals'); b = Pdf.jbig2(b, g instanceof Pdf.Stream ? g.data() : null, d.num('Width') || d.num('W'), d.num('Height') || d.num('H')); } else if (f === 'Crypt') continue;
    else return { bytes: b, left: f, with: p, last: i === how.length - 1 };
  }
  return { bytes: b, left: null };
}
Object.assign(Pdf, { unpack, fax, lzw, ascii85, asciiHex, runs, predict, SHORT });
})();
