// Allodial PDF: what everything else stands on. Limits, bytes, and packing and unpacking. Nothing here touches the page.
'use strict';

const Pdf = { ending: 'pdf' };

(() => {
// A PDF can come from anybody. None of these is reached by an ordinary file.
const MOST = {
  unpacked: 512 << 20, // bytes out of one stream
  objects: 4e6, pages: 50000, depth: 100, forms: 24, // how deep things may lie in each other
  pixels: 160e6, // of one picture
  page: 30000, // milliseconds for drawing one page
  ops: 2e7,
};

/** A mistake that a person gets to read. */
class Trouble extends Error { constructor(text, kind) { super(text); this.kind = kind; } }

// ---- bytes ---------------------------------------------------------------------------------------------------------

/** Text with one letter for each byte. */
function raw(b, from = 0, to = b.length) {
  if (to - from < 4096) return String.fromCharCode.apply(null, b.subarray(from, to));
  let s = '';
  for (; from < to; from += 4096) s += String.fromCharCode.apply(null, b.subarray(from, Math.min(to, from + 4096)));
  return s;
}
function bytes(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
function join(parts) {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}
/** -1, 0 or 1. */
function order(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return Math.sign(a.length - b.length);
}
/** Collects bytes when nobody knows how many there will be. */
class Sink {
  constructor(size = 1024, most = MOST.unpacked) { this.b = new Uint8Array(Math.max(16, Math.min(size, most))); this.n = 0; this.most = most; this.full = false; }
  room(more) {
    if (this.n + more <= this.b.length) return true;
    if (this.n + more > this.most) { this.full = true; return false; }
    const b = new Uint8Array(Math.min(this.most, Math.max(this.b.length * 2, this.n + more)));
    b.set(this.b.subarray(0, this.n)); this.b = b;
    return true;
  }
  put(x) { if (this.n < this.b.length || this.room(1)) this.b[this.n++] = x; }
  add(list) { if (this.room(list.length)) { this.b.set(list, this.n); this.n += list.length; } }
  get done() { return this.b.subarray(0, this.n); }
}

// ---- unpacking: Deflate ------------------------------------------------------------------------------------------------

const LENS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const TURN = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** From the length of each code to a table that is looked up with the next bits. An entry is length and value, 0 is no code. */
function codes(lens) {
  let long = 0;
  for (const l of lens) if (l > long) long = l;
  const t = new Int32Array(1 << long);
  for (let l = 1, code = 0, skip = 2; l <= long; l++, code <<= 1, skip <<= 1) for (let v = 0; v < lens.length; v++) if (lens[v] === l) {
    let r = 0;
    for (let i = 0, c = code; i < l; i++, c >>= 1) r = r << 1 | c & 1;
    for (let i = r; i < t.length; i += skip) t[i] = l << 16 | v;
    code++;
  }
  return { t, long };
}
let fixed = null;

/** What could be unpacked, also of damaged data. `bare` has no header. The result has `short` if something was wrong. */
function inflate(b, { most = MOST.unpacked, bare = false, guess = 0 } = {}) {
  const out = new Sink(guess || b.length * 4, most);
  let at = 0, hold = 0, have = 0, bad = false;
  if (!bare && b.length > 1 && (b[0] & 15) === 8 && (b[0] << 8 | b[1]) % 31 === 0) at = b[1] & 32 ? 6 : 2;
  else if (!bare && (b[0] & 15) === 8 && b[0] >> 4 <= 7) at = 2;
  const bits = (n) => {
    while (have < n) { if (at >= b.length) { bad = true; return 0; } hold |= b[at++] << have; have += 8; }
    const v = hold & (1 << n) - 1;
    hold >>>= n; have -= n;
    return v;
  };
  const code = ({ t, long }) => {
    while (have < long && at < b.length) { hold |= b[at++] << have; have += 8; }
    const e = t[hold & (1 << long) - 1], l = e >> 16;
    if (!l || l > have) { bad = true; return -1; }
    hold >>>= l; have -= l;
    return e & 0xffff;
  };
  for (let last = 0; !last && !bad && !out.full; ) {
    last = bits(1);
    const how = bits(2);
    if (bad) break;
    if (how === 0) {
      hold = have = 0;
      if (at + 4 > b.length) { bad = true; break; }
      let n = b[at] | b[at + 1] << 8;
      const no = b[at + 2] | b[at + 3] << 8;
      if (n !== (~no & 0xffff) && (n || no)) bad = true;
      at += 4;
      if (at + n > b.length) { n = b.length - at; bad = true; }
      out.add(b.subarray(at, at + n)); at += n;
      continue;
    }
    if (how === 3) { bad = true; break; }
    let lit, dis;
    if (how === 1) {
      fixed ||= [codes(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))), codes(new Array(30).fill(5))];
      [lit, dis] = fixed;
    } else {
      const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Uint8Array(19);
      for (let i = 0; i < nc; i++) cl[TURN[i]] = bits(3);
      const ct = codes(cl), all = new Uint8Array(nl + nd);
      for (let i = 0; i < all.length && !bad; ) {
        const c = code(ct);
        if (c < 0) break;
        if (c < 16) { all[i++] = c; continue; }
        const v = c === 16 ? all[i - 1] || 0 : 0;
        for (let n = c === 16 ? 3 + bits(2) : c === 17 ? 3 + bits(3) : 11 + bits(7); n > 0 && i < all.length; n--) all[i++] = v;
      }
      if (bad) break;
      lit = codes(all.subarray(0, nl)); dis = codes(all.subarray(nl));
    }
    let o = out.b, n = out.n;
    for (;;) {
      const c = code(lit);
      if (c < 0 || c === 256) break;
      if (c < 256) {
        if (n >= o.length) { out.n = n; if (!out.room(1)) break; o = out.b; }
        o[n++] = c;
        continue;
      }
      if (c > 285) { bad = true; break; }
      const long = LENS[c - 257] + bits(LENX[c - 257]), d = code(dis);
      if (d < 0 || d > 29) { bad = true; break; }
      const back = DIST[d] + bits(DISX[d]);
      if (back > n) { bad = true; break; }
      if (n + long > o.length) { out.n = n; if (!out.room(long)) break; o = out.b; }
      for (let i = 0; i < long; i++, n++) o[n] = o[n - back];
    }
    out.n = n;
  }
  const r = out.done;
  r.short = bad || out.full;
  return r;
}

// ---- packing. It is our own because every computer has to get the same bytes ---------------------------------------------------

function lengths(freq, most) {
  const f = [...freq], n = f.length, out = new Uint8Array(n);
  for (;;) {
    let nodes = [];
    for (let i = 0; i < n; i++) if (f[i]) nodes.push({ f: f[i], i, d: 0 });
    if (!nodes.length) return out;
    if (nodes.length === 1) { out[nodes[0].i] = 1; return out; }
    nodes.sort((a, b) => a.f - b.f || a.i - b.i);
    const made = [];
    let a = 0, m = 0;
    const small = () => (m >= made.length || (a < nodes.length && nodes[a].f <= made[m].f) ? nodes[a++] : made[m++]);
    for (let i = nodes.length - 1; i > 0; i--) { const x = small(), y = small(); made.push({ f: x.f + y.f, x, y }); }
    let deep = 0;
    const down = [[made[made.length - 1], 0]];
    while (down.length) { const [e, d] = down.pop(); if (e.x) down.push([e.x, d + 1], [e.y, d + 1]); else { out[e.i] = d; if (d > deep) deep = d; } }
    if (deep <= most) return out;
    for (let i = 0; i < n; i++) if (f[i]) f[i] = (f[i] >> 2) + 1;
  }
}
function numbers(lens) {
  const count = new Uint16Array(17), next = new Uint16Array(17), out = new Uint16Array(lens.length);
  for (const l of lens) count[l]++;
  count[0] = 0;
  for (let l = 1, c = 0; l < 17; l++) next[l] = c = c + count[l - 1] << 1;
  for (let i = 0; i < lens.length; i++) if (lens[i]) { let c = next[lens[i]]++, r = 0; for (let k = 0; k < lens[i]; k++, c >>= 1) r = r << 1 | c & 1; out[i] = r; }
  return out;
}
const LEN_OF = new Uint8Array(259), DIS_OF = new Uint8Array(32769);
for (let i = 0; i < 29; i++) for (let l = LENS[i]; l < (LENS[i + 1] || 259) && l < 259; l++) LEN_OF[l] = i;
LEN_OF[258] = 28;
for (let i = 0; i < 30; i++) for (let d = DIST[i]; d < (DIST[i + 1] || 32769); d++) DIS_OF[d] = i;

function deflate(b) {
  const out = new Sink(b.length / 2 + 64, 2 ** 31 - 1), N = b.length;
  let hold = 0, have = 0;
  const put = (v, n) => { hold |= v << have; have += n; while (have >= 8) { out.put(hold & 255); hold >>>= 8; have -= 8; } };
  const put2 = (v, n) => { if (n > 12) { put(v & 4095, 12); put(v >> 12, n - 12); } else put(v, n); };
  out.put(0x78); out.put(0x9c);
  const head = new Int32Array(1 << 15).fill(-1), before = new Int32Array(1 << 15), hash = (i) => (b[i] << 10 ^ b[i + 1] << 5 ^ b[i + 2]) & 32767;
  const BLOCK = 1 << 15, sym = new Uint16Array(BLOCK + 1), off = new Uint16Array(BLOCK + 1);
  let i = 0;
  const note = (k) => { if (k + 2 < N) { const x = hash(k); before[k & 32767] = head[x]; head[x] = k; } };
  const best = (k) => {
    let l = 2, d = 0;
    if (k + 3 > N) return [0, 0];
    const most = Math.min(258, N - k);
    for (let c = head[hash(k)], tries = 48; c >= 0 && k - c <= 32767 && tries--; ) {
      if (b[c + l] === b[k + l] && b[c] === b[k]) { let n = 0; while (n < most && b[c + n] === b[k + n]) n++; if (n > l) { l = n; d = k - c; if (n >= most) break; } }
      const p = before[c & 32767]; if (p >= c) break; c = p;
    }
    return l > 2 ? [l, d] : [0, 0];
  };
  do {
    let n = 0;
    const lf = new Uint32Array(286), df = new Uint32Array(30);
    let [l, d] = i < N ? best(i) : [0, 0];
    while (i < N && n < BLOCK) {
      note(i);
      let nl = 0, nd = 0;
      if (l && l < 64) [nl, nd] = best(i + 1); // a longer one may start one letter later
      if (l && nl <= l) {
        sym[n] = l; off[n++] = d; lf[257 + LEN_OF[l]]++; df[DIS_OF[d]]++;
        for (let k = 1; k < l; k++) note(i + k);
        i += l; [l, d] = i < N ? best(i) : [0, 0];
      } else { lf[b[i]]++; sym[n] = b[i]; off[n++] = 0; i++; [l, d] = l ? [nl, nd] : i < N ? best(i) : [0, 0]; }
    }
    lf[256] = 1;
    if (!df.some(Boolean)) df[0] = 1;
    const ll = lengths(lf, 15), dl = lengths(df, 15);
    let nl = 286, nd = 30;
    while (nl > 257 && !ll[nl - 1]) nl--;
    while (nd > 1 && !dl[nd - 1]) nd--;
    const all = [...ll.subarray(0, nl), ...dl.subarray(0, nd)], seq = [], cf = new Uint32Array(19);
    for (let k = 0; k < all.length; ) {
      let r = 1;
      while (k + r < all.length && all[k + r] === all[k]) r++;
      if (!all[k] && r >= 3) { r = Math.min(r, 138); seq.push(r < 11 ? [17, r - 3, 3] : [18, r - 11, 7]); k += r; } else if (r >= 4) { seq.push([all[k]]); r = Math.min(r - 1, 6); seq.push([16, r - 3, 2]); k += r + 1; } else { seq.push([all[k]]); k++; }
    }
    for (const [s] of seq) cf[s]++;
    const cl = lengths(cf, 7), cc = numbers(cl), lc = numbers(ll), dc = numbers(dl);
    let nc = 19;
    while (nc > 4 && !cl[TURN[nc - 1]]) nc--;
    put(i >= N ? 1 : 0, 1); put(2, 2); put(nl - 257, 5); put(nd - 1, 5); put(nc - 4, 4);
    for (let k = 0; k < nc; k++) put(cl[TURN[k]], 3);
    for (const [s, x, w] of seq) { put(cc[s], cl[s]); if (w) put(x, w); }
    for (let k = 0; k < n; k++) {
      if (!off[k]) { put2(lc[sym[k]], ll[sym[k]]); continue; }
      const a = LEN_OF[sym[k]], z = DIS_OF[off[k]];
      put2(lc[257 + a], ll[257 + a]); if (LENX[a]) put(sym[k] - LENS[a], LENX[a]);
      put2(dc[z], dl[z]); if (DISX[z]) put2(off[k] - DIST[z], DISX[z]);
    }
    put2(lc[256], ll[256]);
  } while (i < N);
  if (have) out.put(hold & 255);
  let s1 = 1, s2 = 0;
  for (let k = 0; k < N; ) { for (const to = Math.min(N, k + 3800); k < to; k++) { s1 += b[k]; s2 += s1; } s1 %= 65521; s2 %= 65521; }
  out.add([s2 >> 8, s2 & 255, s1 >> 8, s1 & 255]);
  return out.done.slice();
}

// ---- places on a page ------------------------------------------------------------------------------------------------------

/** Six numbers, as PDF has them: first b, then a. */
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const put = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function back(m) { const d = m[0] * m[3] - m[1] * m[2]; if (!d || !isFinite(d)) return null; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; }
/** The box around a box that was turned. A box is left, bottom, right, top. */
function around(m, [a, b, c, d]) { const p = [put(m, a, b), put(m, c, b), put(m, a, d), put(m, c, d)], x = p.map((q) => q[0]), y = p.map((q) => q[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; }
const meet = (a, b) => { const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]; return r[2] > r[0] && r[3] > r[1] ? r : null; };
const upright = ([a, b, c, d]) => [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];

Object.assign(Pdf, { MOST, Trouble, raw, bytes, join, order, Sink, inflate, deflate, mul, put, back, around, meet, upright, ONE: [1, 0, 0, 1, 0, 0] });
})();
if (typeof module !== 'undefined') module.exports = Pdf;
