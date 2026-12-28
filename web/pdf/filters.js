// Opening files that have a password, and what a stream was packed with. Deflate is in base.js, JBIG2 and JPEG have files of their own.
//
// THE CRYPTOGRAPHY IN THIS SCRIPT IS OLD, AND IT ONLY READS. RC4 and MD5 are broken, and AES the way PDF uses it doesn't notice when a file
// was tampered with. They are here because PDF files that already exist were locked with them, and for nothing else. Nothing here can lock a
// file, nothing of the suite is protected with it, and no other part of the suite may use it. That is why RC4, MD5, SHA-2 and AES stay in the
// first block below. It gives out one function, which opens a PDF.
//
// The browser's own `crypto.subtle` isn't used. It has neither RC4 nor MD5, it only answers later, and the small picture that Drive shows of a
// file has to be there at once.
'use strict';

(() => {
const { Dict, Stream, Trouble, join, nameOf } = Pdf;
const rol = (x, n) => x << n | x >>> 32 - n, latin = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
/** Makes something the first time it is needed. */
const once = (f) => { let v; return () => (v ??= f()); };

function rc4(key, b) {
  const s = new Uint8Array(256), out = new Uint8Array(b.length); let i = 0, j = 0;
  for (; i < 256; i++) s[i] = i;
  for (i = 0; i < 256; i++) { j = j + s[i] + key[i % key.length] & 255; const t = s[i]; s[i] = s[j]; s[j] = t; }
  i = j = 0;
  for (let n = 0; n < b.length; n++) { i = i + 1 & 255; const t = s[i]; j = j + t & 255; s[i] = s[j]; s[j] = t; out[n] = b[n] ^ s[s[i] + t & 255]; }
  return out;
}

const SINES = once(() => Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0)), TURNS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
/** What all three hashes do first: a one, zeros, and the length in bits. */
function padded(b, block, big) {
  const tail = block >> 3, n = Math.ceil((b.length + 1 + tail) / block) * block, p = new Uint8Array(n), v = new DataView(p.buffer);
  p.set(b); p[b.length] = 128; v.setUint32(big ? n - 4 : n - 8, b.length << 3, !big); v.setUint32(big ? n - 8 : n - 4, b.length / 2 ** 29, !big);
  return v;
}
function md5(b) {
  const v = padded(b, 64, false), K = SINES(), s = new Int32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
  for (let o = 0; o < v.byteLength; o += 64) {
    let [a, x, y, z] = s;
    for (let i = 0; i < 64; i++) {
      const r = i >> 4, f = r === 0 ? x & y | ~x & z : r === 1 ? z & x | ~z & y : r === 2 ? x ^ y ^ z : y ^ (x | ~z), g = r === 0 ? i : r === 1 ? 5 * i + 1 & 15 : r === 2 ? 3 * i + 5 & 15 : 7 * i & 15;
      const t = a + f + K[i] + v.getInt32(o + g * 4, true) | 0; a = z; z = y; y = x; x = x + rol(t, TURNS[r * 4 + (i & 3)]) | 0;
    }
    s[0] += a; s[1] += x; s[2] += y; s[3] += z;
  }
  return new Uint8Array(s.buffer);
}

/** The numbers of SHA-2 are what comes after the point in the roots of the first primes, 64 bits of it. SHA-256 takes the first half of each. */
const ROOTS = once(() => {
  const primes = []; for (let n = 2; primes.length < 80; n++) if (primes.every((p) => n % p)) primes.push(n);
  const root = (p, k) => { const x = BigInt(p) << BigInt(64 * k); let lo = 0n, hi = 1n << 70n; while (hi - lo > 1n) { const m = lo + hi >> 1n; if (m ** BigInt(k) <= x) lo = m; else hi = m; } return BigInt.asUintN(64, lo); };
  const halves = (l) => Int32Array.from(l.flatMap((x) => [Number(x >> 32n) | 0, Number(x & 0xffffffffn) | 0]));
  return { cube: halves(primes.map((p) => root(p, 3))), square: halves(primes.slice(0, 16).map((p) => root(p, 2))) };
});
const out32 = (s, n) => { const b = new Uint8Array(n), v = new DataView(b.buffer); for (let i = 0; i * 4 < n; i++) v.setInt32(i * 4, s[i]); return b; };
function sha256(b) {
  const v = padded(b, 64, true), { cube, square } = ROOTS(), s = Int32Array.from({ length: 8 }, (_, i) => square[i * 2]), w = new Int32Array(64);
  for (let o = 0; o < v.byteLength; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getInt32(o + i * 4);
    for (let i = 16; i < 64; i++) { const a = w[i - 15], e = w[i - 2]; w[i] = w[i - 16] + w[i - 7] + (rol(a, 25) ^ rol(a, 14) ^ a >>> 3) + (rol(e, 15) ^ rol(e, 13) ^ e >>> 10) | 0; }
    let [a, c, d, e, f, g, x, y] = s;
    for (let i = 0; i < 64; i++) {
      const t = y + (rol(f, 26) ^ rol(f, 21) ^ rol(f, 7)) + (f & g ^ ~f & x) + cube[i * 2] + w[i] | 0, u = (rol(a, 30) ^ rol(a, 19) ^ rol(a, 10)) + (a & c ^ a & d ^ c & d) | 0;
      y = x; x = g; g = f; f = e + t | 0; e = d; d = c; c = a; a = t + u | 0;
    }
    s[0] += a; s[1] += c; s[2] += d; s[3] += e; s[4] += f; s[5] += g; s[6] += x; s[7] += y;
  }
  return out32(s, 32);
}
/** SHA-512, or SHA-384 with `size` 48. Each number of 64 bits is two of 32, the higher one first. */
function sha512(b, size = 64) {
  const v = padded(b, 128, true), { cube, square } = ROOTS(), s = Int32Array.from(square.subarray(size === 64 ? 0 : 16, size === 64 ? 16 : 32)), w = new Int32Array(160), q = new Int32Array(16);
  for (let o = 0; o < v.byteLength; o += 128) {
    for (let i = 0; i < 32; i++) w[i] = v.getInt32(o + i * 4);
    for (let i = 32; i < 160; i += 2) {
      const ah = w[i - 30], al = w[i - 29], eh = w[i - 4], el = w[i - 3];
      const lo = (w[i - 31] >>> 0) + (w[i - 13] >>> 0) + (((al >>> 1 | ah << 31) ^ (al >>> 8 | ah << 24) ^ (al >>> 7 | ah << 25)) >>> 0) + (((el >>> 19 | eh << 13) ^ (eh >>> 29 | el << 3) ^ (el >>> 6 | eh << 26)) >>> 0);
      w[i] = w[i - 32] + w[i - 14] + ((ah >>> 1 | al << 31) ^ (ah >>> 8 | al << 24) ^ ah >>> 7) + ((eh >>> 19 | el << 13) ^ (el >>> 29 | eh << 3) ^ eh >>> 6) + (lo / 2 ** 32 | 0) | 0; w[i + 1] = lo | 0;
    }
    q.set(s);
    for (let i = 0; i < 160; i += 2) {
      const ah = q[0], al = q[1], eh = q[8], el = q[9];
      const lo = (q[15] >>> 0) + (((el >>> 14 | eh << 18) ^ (el >>> 18 | eh << 14) ^ (eh >>> 9 | el << 23)) >>> 0) + ((el & q[11] ^ ~el & q[13]) >>> 0) + (cube[i + 1] >>> 0) + (w[i + 1] >>> 0);
      const hi = q[14] + ((eh >>> 14 | el << 18) ^ (eh >>> 18 | el << 14) ^ (el >>> 9 | eh << 23)) + (eh & q[10] ^ ~eh & q[12]) + cube[i] + w[i] + (lo / 2 ** 32 | 0) | 0;
      const lu = (((al >>> 28 | ah << 4) ^ (ah >>> 2 | al << 30) ^ (ah >>> 7 | al << 25)) >>> 0) + ((al & q[3] ^ al & q[5] ^ q[3] & q[5]) >>> 0);
      const hu = ((ah >>> 28 | al << 4) ^ (al >>> 2 | ah << 30) ^ (al >>> 7 | ah << 25)) + (ah & q[2] ^ ah & q[4] ^ q[2] & q[4]) + (lu / 2 ** 32 | 0) | 0;
      q.copyWithin(2, 0, 14);
      const lx = (q[9] >>> 0) + (lo >>> 0), la = (lo >>> 0) + (lu >>> 0);
      q[8] = q[8] + hi + (lx >= 2 ** 32 ? 1 : 0) | 0; q[9] = lx | 0; q[0] = hi + hu + (la >= 2 ** 32 ? 1 : 0) | 0; q[1] = la | 0;
    }
    for (let i = 0; i < 16; i += 2) { const lo = (s[i + 1] >>> 0) + (q[i + 1] >>> 0); s[i] = s[i] + q[i] + (lo >= 2 ** 32 ? 1 : 0); s[i + 1] = lo | 0; }
  }
  return out32(s, size);
}

/** The tables of AES, worked out from what they mean. `up` is for the way in, which only the hash of the newest files needs, `down` for the way out. */
const TABLES = once(() => {
  const S = new Uint8Array(256), I = new Uint8Array(256), up = [0, 1, 2, 3].map(() => new Int32Array(256)), down = [0, 1, 2, 3].map(() => new Int32Array(256)), two = (x) => (x << 1 ^ (x >> 7) * 0x11b);
  for (let p = 1, q = 1, first = true; first || p !== 1; first = false) { p = p ^ two(p); q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9; const x = q ^ (q << 1 | q >> 7) ^ (q << 2 | q >> 6) ^ (q << 3 | q >> 5) ^ (q << 4 | q >> 4); S[p] = x & 255 ^ 99; }
  S[0] = 99; for (let i = 0; i < 256; i++) I[S[i]] = i;
  for (let i = 0; i < 256; i++) {
    const s = S[i], s2 = two(s), e = s2 << 24 | s << 16 | s << 8 | s2 ^ s, x = I[i], x2 = two(x), x4 = two(x2), x8 = two(x4), d = (x8 ^ x4 ^ x2) << 24 | (x8 ^ x) << 16 | (x8 ^ x4 ^ x) << 8 | x8 ^ x2 ^ x;
    for (let k = 0; k < 4; k++) { up[k][i] = rol(e, 32 - 8 * k); down[k][i] = rol(d, 32 - 8 * k); }
  }
  return { S, I, up, down };
});
function schedule(key, back) {
  const { S, down } = TABLES(), n = key.length >> 2, rounds = n + 6, w = new Int32Array(4 * rounds + 4), v = new DataView(key.buffer, key.byteOffset, key.length), sub = (t) => S[t >>> 24] << 24 | S[t >>> 16 & 255] << 16 | S[t >>> 8 & 255] << 8 | S[t & 255];
  for (let i = 0, c = 1; i < w.length; i++) { if (i < n) { w[i] = v.getInt32(i * 4); continue; } let t = w[i - 1]; if (i % n === 0) { t = sub(rol(t, 8)) ^ c << 24; c = c << 1 ^ (c >> 7) * 0x11b; } else if (n > 6 && i % n === 4) t = sub(t); w[i] = w[i - n] ^ t; }
  if (!back) return w;
  const r = new Int32Array(w.length);
  for (let i = 0; i < w.length; i++) { const t = w[w.length - 4 - (i & ~3) + (i & 3)]; r[i] = i < 4 || i >= w.length - 4 ? t : down[0][S[t >>> 24]] ^ down[1][S[t >>> 16 & 255]] ^ down[2][S[t >>> 8 & 255]] ^ down[3][S[t & 255]]; }
  return r;
}
/** AES with chained blocks, there or back, over whole blocks and with nothing filled up. */
function aes(key, iv, b, back) {
  const { S, I, up, down } = TABLES(), w = schedule(key, back), T = back ? down : up, L = back ? I : S, [t0, t1, t2, t3] = T, end = b.length & ~15, out = new Uint8Array(end), v = new DataView(b.buffer, b.byteOffset, b.length), o = new DataView(out.buffer), f = new DataView(iv.buffer, iv.byteOffset, 16), last = w.length - 4;
  let p = f.getInt32(0), q = f.getInt32(4), r = f.getInt32(8), s = f.getInt32(12);
  for (let at = 0; at < end; at += 16) {
    const c0 = v.getInt32(at), c1 = v.getInt32(at + 4), c2 = v.getInt32(at + 8), c3 = v.getInt32(at + 12);
    let x0 = c0 ^ w[0], x1 = c1 ^ w[1], x2 = c2 ^ w[2], x3 = c3 ^ w[3], k = 4;
    if (!back) { x0 ^= p; x1 ^= q; x2 ^= r; x3 ^= s; }
    // On the way back the rows move the other way, which is the same as taking the second and the fourth word the other way round.
    if (back) for (; k < last; k += 4) { const y0 = t0[x0 >>> 24] ^ t1[x3 >>> 16 & 255] ^ t2[x2 >>> 8 & 255] ^ t3[x1 & 255] ^ w[k], y1 = t0[x1 >>> 24] ^ t1[x0 >>> 16 & 255] ^ t2[x3 >>> 8 & 255] ^ t3[x2 & 255] ^ w[k + 1], y2 = t0[x2 >>> 24] ^ t1[x1 >>> 16 & 255] ^ t2[x0 >>> 8 & 255] ^ t3[x3 & 255] ^ w[k + 2]; x3 = t0[x3 >>> 24] ^ t1[x2 >>> 16 & 255] ^ t2[x1 >>> 8 & 255] ^ t3[x0 & 255] ^ w[k + 3]; x0 = y0; x1 = y1; x2 = y2; }
    else for (; k < last; k += 4) { const y0 = t0[x0 >>> 24] ^ t1[x1 >>> 16 & 255] ^ t2[x2 >>> 8 & 255] ^ t3[x3 & 255] ^ w[k], y1 = t0[x1 >>> 24] ^ t1[x2 >>> 16 & 255] ^ t2[x3 >>> 8 & 255] ^ t3[x0 & 255] ^ w[k + 1], y2 = t0[x2 >>> 24] ^ t1[x3 >>> 16 & 255] ^ t2[x0 >>> 8 & 255] ^ t3[x1 & 255] ^ w[k + 2]; x3 = t0[x3 >>> 24] ^ t1[x0 >>> 16 & 255] ^ t2[x1 >>> 8 & 255] ^ t3[x2 & 255] ^ w[k + 3]; x0 = y0; x1 = y1; x2 = y2; }
    const one = (a, c, d, e, n) => L[a >>> 24] << 24 ^ L[c >>> 16 & 255] << 16 ^ L[d >>> 8 & 255] << 8 ^ L[e & 255] ^ w[last + n];
    let z0 = back ? one(x0, x3, x2, x1, 0) : one(x0, x1, x2, x3, 0), z1 = back ? one(x1, x0, x3, x2, 1) : one(x1, x2, x3, x0, 1), z2 = back ? one(x2, x1, x0, x3, 2) : one(x2, x3, x0, x1, 2), z3 = back ? one(x3, x2, x1, x0, 3) : one(x3, x0, x1, x2, 3);
    if (back) { z0 ^= p; z1 ^= q; z2 ^= r; z3 ^= s; p = c0; q = c1; r = c2; s = c3; } else { p = z0; q = z1; r = z2; s = z3; }
    o.setInt32(at, z0); o.setInt32(at + 4, z1); o.setInt32(at + 8, z2); o.setInt32(at + 12, z3);
  }
  return out;
}
const NONE = new Uint8Array(16);
/** A stream or a string: the first block says where the chain begins, and the last one is filled up with how much was missing. */
function unchained(key, b) { if (b.length < 32) return b.subarray(0, 0); const x = aes(key, b.subarray(0, 16), b.subarray(16), true), n = x[x.length - 1]; return n > 0 && n < 17 ? x.subarray(0, x.length - n) : x; }

// ---- which key it is ---------------------------------------------------------------------------------------------------------------

const PAD = latin('\x28\xbf\x4e\x5e\x4e\x75\x8a\x41\x64\x00\x4e\x56\xff\xfa\x01\x08\x2e\x2e\x00\xb6\xd0\x68\x3e\x80\x2f\x0c\xa9\xfe\x64\x53\x69\x7a');
const alike = (a, b, n) => { let d = 0; for (let i = 0; i < n; i++) d |= a[i] ^ b[i]; return d === 0; };
/** The hash of PDF 2.0. It goes round 64 times and then until the last byte is small enough, which is after 288 at the latest. */
function hash(password, salt, more, r) {
  let k = sha256(join([password, salt, more]));
  if (r < 6) return k;
  for (let i = 0, last = 0; i < 64 || last > i - 32; i++) {
    if (i > 300) break;
    const one = join([password, k, more]), all = new Uint8Array(one.length * 64); for (let n = 0; n < 64; n++) all.set(one, n * one.length);
    const e = aes(k.subarray(0, 16), k.subarray(16, 32), all, false); let m = 0; for (let n = 0; n < 16; n++) m += e[n];
    k = m % 3 === 0 ? sha256(e) : sha512(e, m % 3 === 1 ? 48 : 64); last = e[e.length - 1];
  }
  return k.subarray(0, 32);
}
/** One password can be written as bytes in several ways, and files don't say in which one theirs was. */
function spellings(password, r) {
  const utf = (s) => new TextEncoder().encode(s);
  if (r >= 5) { const s = password.replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ').replace(/[\u00ad\u034f\u1806\u180b-\u180d\u200b-\u200d\u2060\ufe00-\ufe0f\ufeff]/g, ''); return [...new Set([s.normalize('NFKC'), password.normalize('NFC'), password])].map((x) => utf(x).subarray(0, 127)); }
  const own = Pdf.string(password.normalize('NFC')), out = own.startsWith('\xfe\xff') ? [] : [latin(own)];
  for (const s of new Set([password.normalize('NFC'), password])) { if (!/[^\0-\xff]/.test(s)) out.push(latin(s)); out.push(utf(s)); }
  return out.filter((b, i) => !out.slice(0, i).some((q) => q.length === b.length && alike(q, b, b.length)));
}
const DAMAGED = 'The part of this file that says how it is encrypted is damaged, so it can’t be opened.';
/** What the author asked for. It is only a wish, as whoever can read the file can do all of it. */
const limits = (p, r) => [!(p & 4) && 'print', !(p & 8) && 'change', !(p & 16) && 'copy', r > 2 && !(p & 32) && !(p & 256) && 'fill'].filter(Boolean);

/** Opens a file with a password: { by, limits, open(object, number, generation) }. `by` is who has this password, 'owner' or 'user'. */
function unlock(doc, d, password) {
  const kind = d.name('Filter'), v = d.num('V'), r = d.num('R'), sealed = (s) => new Trouble(s, 'sealed');
  if (/PubSec|PPKLite|PPKMS/i.test(kind || '') || (kind !== 'Standard' && Array.isArray(d.get('Recipients')))) throw sealed('This file is encrypted for certain people, with their certificates. This program only opens files that are locked with a password.');
  if (kind !== 'Standard' || ![1, 2, 4, 5].includes(v) || r < 2 || r > 6) { if (!kind && !v) throw sealed(DAMAGED); throw sealed('This file is encrypted in a way that this program doesn’t know.'); }
  const text = (k, n) => { const s = d.get(k); if (typeof s !== 'string' || s.length < n) throw sealed(DAMAGED); return latin(s.slice(0, n)); };
  const id = latin(String((doc.trailer.list('ID') || [])[0] ?? '')), p = d.num('P') | 0, meta = d.get('EncryptMetadata') !== false, filters = d.dict('CF');
  /** Which way a filter goes: null leaves everything as it is. */
  const way = (name) => {
    if (!name || name === 'Identity') return null;
    const f = filters?.dict(name), m = f?.name('CFM'); if (!f) throw sealed(DAMAGED);
    if (!m || m === 'None') return null; if (!['V2', 'AESV2', 'AESV3'].includes(m) || (m === 'AESV3') !== (v === 5)) throw sealed('This file is encrypted in a way that this program doesn’t know.');
    return m;
  };
  const streams = v < 4 ? 'V2' : way(d.name('StmF')), strings = v < 4 ? 'V2' : way(d.name('StrF')), files = v < 4 ? 'V2' : d.has('EFF') ? way(d.name('EFF')) : streams;
  let key = null, by = 'user';
  if (r >= 5) {
    const O = text('O', 48), U = text('U', 48), OE = text('OE', 32), UE = text('UE', 32), none = new Uint8Array(0);
    for (const w of spellings(password, r)) {
      if (alike(hash(w, O.subarray(32, 40), U, r), O, 32)) { by = 'owner'; key = aes(hash(w, O.subarray(40, 48), U, r), NONE, OE, true); break; }
      if (alike(hash(w, U.subarray(32, 40), none, r), U, 32)) { key = aes(hash(w, U.subarray(40, 48), none, r), NONE, UE, true); break; }
    }
  } else {
    const O = text('O', 32), U = text('U', r === 2 ? 32 : 16), P = new Uint8Array(new Int32Array([p]).buffer), over = (k, i) => k.map((x) => x ^ i);
    // Some programs leave out how long the key is, or count it in the wrong unit. The check says which length was right.
    const said = d.num('Length'), lengths = r === 2 ? [5] : [...new Set([v === 4 ? 16 : said / 8, said / 8, said, filters?.dict('StdCF')?.num('Length'), 16, 5])].filter((n) => Number.isInteger(n) && n >= 5 && n <= 16);
    const fill = (w) => join([w.subarray(0, 32), PAD]).subarray(0, 32), wide = (b, n) => { let k = md5(b); if (r > 2) for (let i = 0; i < 50; i++) k = md5(k.subarray(0, n)); return k.subarray(0, n); };
    const opens = (w, n) => {
      const k = wide(join([fill(w), O, P, id, r > 3 && !meta ? new Uint8Array([255, 255, 255, 255]) : new Uint8Array(0)]), n); if (r === 2) return alike(rc4(k, PAD), U, 32) ? k : null;
      let x = md5(join([PAD, id])); for (let i = 0; i < 20; i++) x = rc4(over(k, i), x); return alike(x, U, 16) ? k : null;
    };
    outer: for (const w of spellings(password, r)) for (const n of lengths) {
      const k = wide(fill(w), n); let x = O; for (let i = r > 2 ? 19 : 0; i >= 0; i--) x = rc4(over(k, i), x);
      if ((key = opens(x, n))) { by = 'owner'; break outer; } if ((key = opens(w, n))) break outer;
    }
  }
  if (!key) { const e = new Trouble('This file has a password.', 'locked'); e.wrong = password !== ''; throw e; }
  const plain = (m, b, num, gen) => {
    if (!m || !b.length) return b; if (m === 'AESV3') return unchained(key, b);
    const k = md5(join([key, new Uint8Array([num, num >> 8, num >> 16, gen, gen >> 8]), m === 'AESV2' ? latin('sAlT') : new Uint8Array(0)])).subarray(0, Math.min(16, key.length + 5)); return m === 'V2' ? rc4(k, b) : unchained(k, b);
  };
  const say = (s, num, gen) => Pdf.raw(plain(strings, latin(s), num, gen));
  /** The strings in an object. What a signature holds never was encrypted. */
  const within = (x, num, gen, deep = 0) => {
    if (deep > Pdf.MOST.depth) return; const list = Array.isArray(x) ? [...x.entries()] : x instanceof Dict ? [...x.map] : [];
    for (const [k, y] of list) { if (typeof y === 'string') { if (!(k === 'Contents' && x.has('ByteRange'))) { const s = say(y, num, gen); if (Array.isArray(x)) x[k] = s; else x.map.set(k, s); } } else within(y, num, gen, deep + 1); }
  };
  return { by, limits: by === 'owner' ? [] : limits(p, r), open(x, num, gen) {
    if (typeof x === 'string') return say(x, num, gen); if (!(x instanceof Stream)) { within(x, num, gen); return x; }
    const { dict } = x, type = nameOf(dict.raw('Type')); if (type === 'XRef') return x; within(dict, num, gen);
    const list = (k) => { const l = dict.get(k); return l == null ? [] : Array.isArray(l) ? [...l] : [l]; }, how = list('Filter'), set = list('DecodeParms'), own = how.findIndex((f) => nameOf(doc.get(f)) === 'Crypt'); let m = type === 'EmbeddedFile' ? files : type === 'Metadata' && !meta ? null : streams;
    // A stream can name a filter of its own. It is undone here, so it goes from the list.
    if (own >= 0) { const s = doc.get(set[own]); m = way(s instanceof Dict ? s.name('Name') : null); how.splice(own, 1); set.splice(own, 1); if (how.length) dict.set('Filter', how); else dict.map.delete('Filter'); if (set.some((q) => q !== null)) dict.set('DecodeParms', set); else dict.map.delete('DecodeParms'); }
    return new Stream(dict, plain(m, x.body, num, gen));
  } };
}
/** A file as one without a password that is only kept in memory: { doc, lock }. `lock` is null if it wasn't encrypted, and says otherwise who has
 *  this password, what the author asked for, and whether a password was needed. The bytes that were given stay as they are. */
function plain(bytes, password = '') {
  const d = new Pdf.Doc(bytes, password); if (!d.lock) return { doc: d, lock: null };
  if (!d.pages.length) return { doc: d, lock: d.lock };
  const { by, limits: asks } = d.lock, damaged = d.repaired; Pdf.mend(d);
  return { doc: new Pdf.Doc(Pdf.clean(d)), lock: { by, limits: asks, needed: password !== '', damaged } };
}
Object.assign(Pdf, { unlock, plain });
})();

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
