// Functions and colours. Every colour becomes red, green and blue in one number. Colours for print are turned into what
// they look like on paper, by mixing between the sixteen ways to put four inks on it.
'use strict';

(() => {
const { Dict, Stream, Reader, Cmd, END, isName, nameOf, MOST } = Pdf;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v === v ? v : a);

// ---- functions -----------------------------------------------------------------------------------------------------------------

/** Takes a list of numbers and gives one. `n` is how many come out. */
function func(x, doc, deep = 0) {
  x = doc.get(x);
  if (deep > 20) throw new Pdf.Trouble('too deep');
  if (Array.isArray(x)) { const all = x.slice(0, 32).map((f) => func(f, doc, deep + 1)); return { n: all.length, at: (v) => all.map((f) => f.at(v)[0]) }; }
  if (isName(x, 'Identity')) return { n: 1, at: (v) => v };
  const d = x instanceof Stream ? x.dict : x;
  if (!(d instanceof Dict)) throw new Pdf.Trouble('no function');
  const domain = d.list('Domain') || [0, 1], range = d.list('Range'), m = domain.length >> 1, kind = d.num('FunctionType', -1);
  const input = (v) => { const o = new Array(m); for (let i = 0; i < m; i++) o[i] = clamp(v[i] ?? 0, domain[2 * i], domain[2 * i + 1]); return o; };
  const output = (o) => { if (range) for (let i = 0; i < o.length && 2 * i + 1 < range.length; i++) o[i] = clamp(o[i], range[2 * i], range[2 * i + 1]); return o; };
  if (kind === 2) {
    const a = d.list('C0') || [0], b = d.list('C1') || [1], e = d.num('N', 1);
    return { n: a.length, at: (v) => { const t = clamp(v[0], domain[0], domain[1]), k = e === 1 ? t : Math.pow(t, e); return output(a.map((c, i) => c + k * ((b[i] ?? 0) - c))); } };
  }
  if (kind === 3) {
    const all = (d.list('Functions') || []).slice(0, 4096).map((f) => func(f, doc, deep + 1)), bounds = d.list('Bounds') || [], enc = d.list('Encode') || [];
    if (!all.length) throw new Pdf.Trouble('no function');
    return { n: all[0].n, at: (v) => {
      const t = clamp(v[0], domain[0], domain[1]);
      let i = 0;
      while (i < bounds.length && i < all.length - 1 && t >= bounds[i]) i++;
      const lo = i ? bounds[i - 1] : domain[0], hi = i < bounds.length ? bounds[i] : domain[1], a = enc[2 * i] ?? 0, b = enc[2 * i + 1] ?? 1;
      return output(all[i].at([hi === lo ? a : a + (t - lo) / (hi - lo) * (b - a)]).slice());
    } };
  }
  if (kind === 0 && x instanceof Stream && range) {
    const n = range.length >> 1, size = d.list('Size') || [], bits = d.num('BitsPerSample', 8), b = x.data(), enc = d.list('Encode'), dec = d.list('Decode') || range;
    if (size.length < m || m > 8 || ![1, 2, 4, 8, 12, 16, 24, 32].includes(bits)) throw new Pdf.Trouble('no function');
    const max = 2 ** bits - 1, read = (i) => { let v = 0, o = i * bits; for (let k = bits; k > 0; ) { const free = 8 - (o & 7), take = Math.min(free, k); v = v * 2 ** take + ((b[o >> 3] || 0) >> free - take & (1 << take) - 1); o += take; k -= take; } return v / max; };
    return { n, at: (v) => {
      const q = input(v), lo = [], part = [];
      for (let i = 0; i < m; i++) { const a = domain[2 * i], z = domain[2 * i + 1], e0 = enc?.[2 * i] ?? 0, e1 = enc?.[2 * i + 1] ?? size[i] - 1, t = clamp(z === a ? e0 : e0 + (q[i] - a) / (z - a) * (e1 - e0), 0, size[i] - 1); lo[i] = Math.min(Math.floor(t), Math.max(0, size[i] - 2)); part[i] = t - lo[i]; }
      const out = new Array(n).fill(0);
      for (let c = 0; c < 1 << m; c++) {
        let w = 1, at = 0, step = 1;
        for (let i = 0; i < m; i++) { const up = c >> i & 1; w *= up ? part[i] : 1 - part[i]; at += Math.min(lo[i] + up, size[i] - 1) * step; step *= size[i]; }
        if (w) for (let k = 0; k < n; k++) out[k] += w * read(at * n + k);
      }
      for (let k = 0; k < n; k++) out[k] = dec[2 * k] + out[k] * (dec[2 * k + 1] - dec[2 * k]);
      return output(out);
    } };
  }
  if (kind === 4 && x instanceof Stream && range) {
    const code = calculator(x.data()), n = range.length >> 1;
    return { n, at: (v) => { const s = input(v); let left = 20000; run(code, s, () => { if (--left < 0) throw new Pdf.Trouble('too long'); }); const o = s.slice(-n); while (o.length < n) o.unshift(0); return output(o.map((q) => (typeof q === 'number' && isFinite(q) ? q : 0))); } };
  }
  throw new Pdf.Trouble('no function');
}

function calculator(b) {
  const r = new Reader(b);
  const block = (deep) => {
    const out = [];
    if (deep > 40) throw new Pdf.Trouble('too deep');
    for (;;) {
      const x = r.next();
      if (x === END) return out;
      if (typeof x === 'number' || typeof x === 'boolean') { out.push(x); continue; }
      if (!(x instanceof Cmd)) continue;
      if (x.cmd === '{') out.push(block(deep + 1)); else if (x.cmd === '}') return out; else out.push(x.cmd);
    }
  };
  while (true) { const x = r.next(); if (x === END) return []; if (x instanceof Cmd && x.cmd === '{') return block(0); }
}
const OPS = {
  abs: (s) => s.push(Math.abs(s.pop())), neg: (s) => s.push(-s.pop()), ceiling: (s) => s.push(Math.ceil(s.pop())), floor: (s) => s.push(Math.floor(s.pop())), round: (s) => s.push(Math.round(s.pop())), truncate: (s) => s.push(Math.trunc(s.pop())), cvi: (s) => s.push(Math.trunc(s.pop())), cvr: () => {},
  sqrt: (s) => s.push(Math.sqrt(s.pop())), sin: (s) => s.push(Math.sin(s.pop() * Math.PI / 180)), cos: (s) => s.push(Math.cos(s.pop() * Math.PI / 180)), ln: (s) => s.push(Math.log(s.pop())), log: (s) => s.push(Math.log10(s.pop())),
  not: (s) => { const a = s.pop(); s.push(typeof a === 'boolean' ? !a : ~a); }, pop: (s) => { s.pop(); }, dup: (s) => s.push(s[s.length - 1]), true: (s) => s.push(true), false: (s) => s.push(false),
};
const two = (f) => (s) => { const b = s.pop(), a = s.pop(); s.push(f(a, b)); };
Object.assign(OPS, {
  add: two((a, b) => a + b), sub: two((a, b) => a - b), mul: two((a, b) => a * b), div: two((a, b) => a / b), idiv: two((a, b) => Math.trunc(a / b)), mod: two((a, b) => a % b), exp: two((a, b) => a ** b), atan: two((a, b) => { const r = Math.atan2(a, b) * 180 / Math.PI; return r < 0 ? r + 360 : r; }),
  eq: two((a, b) => a === b), ne: two((a, b) => a !== b), gt: two((a, b) => a > b), ge: two((a, b) => a >= b), lt: two((a, b) => a < b), le: two((a, b) => a <= b),
  and: two((a, b) => (typeof a === 'boolean' ? a && b : a & b)), or: two((a, b) => (typeof a === 'boolean' ? a || b : a | b)), xor: two((a, b) => (typeof a === 'boolean' ? a !== b : a ^ b)), bitshift: two((a, b) => (b > 0 ? a << b : a >> -b)),
  exch: (s) => { const b = s.pop(), a = s.pop(); s.push(b, a); }, copy: (s) => { const n = s.pop(); if (n > 0 && n <= s.length) s.push(...s.slice(-n)); }, index: (s) => { const n = s.pop(); s.push(s[s.length - 1 - n] ?? 0); },
  roll: (s) => { let j = s.pop(); const n = s.pop(); if (!(n > 0 && n <= s.length)) return; const l = s.splice(-n); j = (j % n + n) % n; s.push(...l.slice(n - j), ...l.slice(0, n - j)); },
});
function run(code, s, tick) {
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    tick();
    if (typeof c !== 'string' && !Array.isArray(c)) s.push(c);
    else if (Array.isArray(c)) {
      if (code[i + 1] === 'if') { i++; if (s.pop()) run(c, s, tick); } else if (Array.isArray(code[i + 1]) && code[i + 2] === 'ifelse') { run(s.pop() ? c : code[i + 1], s, tick); i += 2; }
    } else OPS[c]?.(s);
    if (s.length > 200) throw new Pdf.Trouble('too much');
  }
}

// ---- colours -------------------------------------------------------------------------------------------------------------------------

const pack = (r, g, b) => (r <= 0 ? 0 : r >= 255 ? 255 : r + 0.5 | 0) << 16 | (g <= 0 ? 0 : g >= 255 ? 255 : g + 0.5 | 0) << 8 | (b <= 0 ? 0 : b >= 255 ? 255 : b + 0.5 | 0);
const unit = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v === v ? v : 0);
// What the inks give on coated paper: cyan, magenta, yellow, black and what lies on top of each other.
const INKS = [[255, 255, 255], [0, 173, 239], [236, 0, 140], [46, 49, 146], [255, 242, 0], [0, 166, 80], [237, 28, 36], [54, 54, 57], [35, 31, 32], [0, 15, 36], [36, 0, 0], [0, 0, 0], [28, 26, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
function cmyk(c, m, y, k) {
  c = unit(c); m = unit(m); y = unit(y); k = unit(k);
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < 13; i++) {
    const w = (i & 1 ? c : 1 - c) * (i & 2 ? m : 1 - m) * (i & 4 ? y : 1 - y) * (i & 8 ? k : 1 - k);
    if (w) { const q = INKS[i]; r += w * q[0]; g += w * q[1]; b += w * q[2]; }
  }
  return pack(r, g, b);
}
const GRAY = { name: 'DeviceGray', n: 1, first: [0], rgb: (c) => { const v = unit(c[0]) * 255; return pack(v, v, v); } };
const RGB = { name: 'DeviceRGB', n: 3, first: [0, 0, 0], rgb: (c) => pack(c[0] * 255, c[1] * 255, c[2] * 255) };
const CMYK = { name: 'DeviceCMYK', n: 4, first: [0, 0, 0, 1], rgb: (c) => cmyk(c[0], c[1], c[2], c[3]) };
const byCount = (n) => (n === 1 ? GRAY : n === 4 ? CMYK : RGB);

/** `res` is what the page has, where names of colour spaces stand. */
function space(x, doc, res, deep = 0) {
  x = doc.get(x);
  if (deep > 8 || x == null) return GRAY;
  if (x instanceof Pdf.Name) {
    const s = { DeviceGray: GRAY, G: GRAY, CalGray: GRAY, DeviceRGB: RGB, RGB: RGB, CalRGB: RGB, DeviceCMYK: CMYK, CMYK: CMYK }[x.name];
    if (s) return s;
    if (x.name === 'Pattern') return { name: 'Pattern', n: 0, first: [], rgb: () => 0, base: null };
    const own = res?.dict?.('ColorSpace')?.raw(x.name);
    return own != null && !isName(doc.get(own), x.name) ? space(own, doc, res, deep + 1) : GRAY;
  }
  if (x instanceof Dict || x instanceof Stream) return GRAY;
  if (!Array.isArray(x)) return GRAY;
  const kind = nameOf(doc.get(x[0])), one = doc.get(x[1]);
  if (kind === 'ICCBased') {
    const d = one instanceof Stream ? one.dict : null, n = d ? d.num('N') : 3, alt = d?.get('Alternate');
    if (alt != null) { const s = space(alt, doc, res, deep + 1); if (s.n === n && s.name !== 'Pattern') return s; }
    return byCount(n);
  }
  if (kind === 'Lab') {
    const d = one instanceof Dict ? one : new Dict(), white = d.numbers('WhitePoint', 3) || [0.9642, 1, 0.8249], r = d.numbers('Range', 4) || [-100, 100, -100, 100];
    const g = (v) => (v >= 6 / 29 ? v * v * v : 108 / 841 * (v - 4 / 29)), s = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);
    return { name: 'Lab', n: 3, first: [0, clamp(0, r[0], r[1]), clamp(0, r[2], r[3])], decode: [0, 100, ...r], rgb: (c) => {
      const m = (clamp(c[0], 0, 100) + 16) / 116, X = 0.95047 * g(m + clamp(c[1], r[0], r[1]) / 500), Y = g(m), Z = 1.08883 * g(m - clamp(c[2], r[2], r[3]) / 200);
      return pack(s(3.2406 * X - 1.5372 * Y - 0.4986 * Z), s(-0.9689 * X + 1.8758 * Y + 0.0415 * Z), s(0.0557 * X - 0.204 * Y + 1.057 * Z));
    }, white };
  }
  if (kind === 'Indexed' || kind === 'I') {
    const base = space(x[1], doc, res, deep + 1), hi = clamp(doc.get(x[2]) | 0, 0, 255), t = doc.get(x[3]), b = t instanceof Stream ? t.data() : typeof t === 'string' ? Pdf.bytes(t) : new Uint8Array(), n = base.n || 1, dec = base.decode;
    const all = new Int32Array(hi + 1), c = new Array(n);
    for (let i = 0; i <= hi; i++) { for (let k = 0; k < n; k++) { const v = (b[i * n + k] || 0) / 255; c[k] = dec ? dec[2 * k] + v * (dec[2 * k + 1] - dec[2 * k]) : v; } all[i] = base.rgb(c); }
    return { name: 'Indexed', n: 1, first: [0], rgb: (q) => all[clamp(Math.round(q[0]), 0, hi)], indexed: true, all };
  }
  if (kind === 'Separation' || kind === 'DeviceN') {
    const who = kind === 'DeviceN' ? (Array.isArray(one) ? one : []).map((q) => nameOf(doc.get(q))) : [nameOf(one)], n = Math.max(1, Math.min(32, who.length)), base = space(x[2], doc, res, deep + 1);
    let f; try { f = func(x[3], doc); } catch { f = null; }
    const none = who.every((w) => w === 'None'), kept = new Map();
    return { name: kind, n, first: new Array(n).fill(1), none, rgb: (c) => {
      if (!f) return GRAY.rgb([1 - unit(c[0])]);
      const key = n === 1 ? Math.round(c[0] * 4095) : null;
      if (key !== null && kept.has(key)) return kept.get(key);
      let v; try { v = base.rgb(f.at(c)); } catch { v = 0; }
      if (key !== null) kept.set(key, v);
      return v;
    } };
  }
  if (kind === 'Pattern') return { name: 'Pattern', n: 0, first: [], rgb: () => 0, base: x.length > 1 ? space(x[1], doc, res, deep + 1) : null };
  return space(x[0], doc, res, deep + 1);
}
const css = (v) => '#' + (v + 0x1000000).toString(16).slice(1);
Object.assign(Pdf, { func, space, GRAY, RGB, CMYK, cmyk, css, clamp });
})();
