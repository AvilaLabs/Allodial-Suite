// Number formats such as #,##0.00 or d mmm yyyy, and the other way round, what a typed text means. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./base.js') : globalThis.Sheets;
const { isErr, plain, toSerial, fromSerial, clock, LAST_DAY } = Sheets;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const COLOURS = { black: '#000000', blue: '#0000ff', cyan: '#00ffff', green: '#00aa00', magenta: '#ff00ff', red: '#d02010', white: '#ffffff', yellow: '#ffff00' };
const PALETTE = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#800000', '#008000', '#000080', '#808000', '#800080', '#008080', '#c0c0c0', '#808080', '#9999ff', '#993366', '#ffffcc', '#ccffff', '#660066', '#ff8080', '#0066cc', '#ccccff', '#000080', '#ff00ff', '#ffff00', '#00ffff', '#800080', '#800000', '#008080', '#0000ff', '#00ccff', '#ccffff', '#ccffcc', '#ffff99', '#99ccff', '#ff99cc', '#cc99ff', '#ffcc99', '#3366ff', '#33cccc', '#99cc00', '#ffcc00', '#ff9900', '#ff6600', '#666699', '#969696', '#003366', '#339966', '#003300', '#333300', '#993300', '#993366', '#333399', '#333333'];

// ---- digits -------------------------------------------------------------------------------------------------

/** The 15 digits of a number, and where its point is: 0.d₀d₁d₂… times ten to the `e`. */
function digits(a) {
  if (a === 0) return { d: '0', e: 1 };
  const s = a.toExponential(14), i = s.indexOf('e');
  return { d: (s[0] + s.slice(2, i)).replace(/0+$/, ''), e: +s.slice(i + 1) + 1 };
}
/** Digits before and after the point, rounded half up to `n` places. 1.005 is 1.01, as on paper and in Excel. */
function fixed(a, n) {
  let { d, e } = digits(a);
  const keep = e + n;
  if (keep < 0) d = '0', e = 1;
  else if (keep < d.length) {
    const up = d.charCodeAt(keep) >= 53;
    d = d.slice(0, keep);
    if (up) {
      let i = d.length - 1;
      while (i >= 0 && d[i] === '9') i--;
      if (i < 0) { d = '1' + '0'.repeat(d.length); e++; } else d = d.slice(0, i) + (+d[i] + 1) + '0'.repeat(d.length - 1 - i);
    }
    if (!d) { d = '0'; e = 1; }
  }
  const whole = e <= 0 ? '0' : d.slice(0, e).padEnd(e, '0'), rest = (e < 0 ? '0'.repeat(-e) : '') + d.slice(Math.max(0, e));
  return [whole.replace(/^0+(?=\d)/, ''), rest.padEnd(n, '0').slice(0, n)];
}
/** Rounds a number half away from zero. `n` may be negative. */
function round(x, n) {
  if (!isFinite(x) || x === 0) return x;
  if (n > 300) return x;
  const a = Math.abs(x);
  if (n < 0) { const p = 10 ** -n, [w] = fixed(a / p, 0); return Math.sign(x) * +w * p; }
  if (digits(a).e + n > 15) return x;
  const [w, r] = fixed(a, Math.min(n, 320));
  return Math.sign(x) * +(w + '.' + r);
}

/** A number without a format, in at most `room` characters without the sign. */
function general(x, room = 11) {
  if (x === 0) return '0';
  const a = Math.abs(x), sign = x < 0 ? '-' : '';
  let { e } = digits(a);
  if (e <= room && e > -4) {
    const [w, r] = fixed(a, Math.max(0, room - Math.max(1, e) - 1)), f = r.replace(/0+$/, '');
    if (w.length <= room && (w !== '0' || f)) return sign + w + (f && '.' + f);
  }
  const m = science(a, Math.max(0, Math.min(5, room - 6)), 2);
  return sign + m;
}
function science(a, places, least) {
  let e = a === 0 ? 0 : digits(a).e - 1, [w, r] = fixed(scale(a, -e), places);
  if (w === '10') { w = '1'; e++; }
  const f = r.replace(/0+$/, '');
  return `${w}${f && '.' + f}E${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(least, '0')}`;
}
// Dividing by a power of ten in one step can overflow or lose digits, so the number is written down and read again.
const scale = (a, p) => { const s = a.toExponential(), i = s.indexOf('e'); return +(s.slice(0, i) + 'e' + (+s.slice(i + 1) + p)); };

// ---- reading a format ---------------------------------------------------------------------------------------------

const formats = new Map();
function compile(code) {
  let f = formats.get(code);
  if (!f) {
    if (formats.size > 2000) formats.clear();
    formats.set(code, f = cut(code).slice(0, 4).map(section));
    // A format with a single @ part is for text only, and numbers go through as they are.
    f.date = f.some((s) => s.kind === 'date');
    f.text = f.length === 1 && f[0].kind === 'text';
  }
  return f;
}
function cut(code) {
  const out = [''];
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === ';') { out.push(''); continue; }
    if (c === '"') { const j = code.indexOf('"', i + 1), k = j < 0 ? code.length : j + 1; out[out.length - 1] += code.slice(i, k); i = k - 1; continue; }
    if ((c === '\\' || c === '_' || c === '*') && i + 1 < code.length) { out[out.length - 1] += c + code[++i]; continue; }
    out[out.length - 1] += c;
  }
  return out;
}
function section(code) {
  const t = [], s = { kind: 'number', t, colour: null, when: null, percent: 0, bad: false };
  const lit = (x) => { const l = t[t.length - 1]; if (l && l.k === 'lit') l.x += x; else t.push({ k: 'lit', x }); };
  for (let i = 0; i < code.length; i++) {
    const c = code[i], rest = code.slice(i);
    let m;
    if (c === '"') { const j = code.indexOf('"', i + 1); lit(code.slice(i + 1, j < 0 ? undefined : j)); i = j < 0 ? code.length : j; }
    else if (c === '\\') lit(code[++i] ?? '');
    else if (c === '_') { i++; lit(' '); }
    else if (c === '*') t.push({ k: 'fill', x: code[++i] ?? ' ' });
    else if ((m = /^\[(h+|m+|s+)\]/i.exec(rest))) { t.push({ k: 'past', x: m[1][0].toLowerCase(), n: m[1].length }); s.kind = 'date'; i += m[0].length - 1; }
    else if (c === '[') {
      const j = code.indexOf(']', i), x = code.slice(i + 1, j < 0 ? undefined : j);
      i = j < 0 ? code.length : j;
      if (x[0] === '$') lit(x.slice(1).split('-')[0]);
      else if (COLOURS[x.toLowerCase()]) s.colour = COLOURS[x.toLowerCase()];
      else if ((m = /^colou?r ?(\d+)$/i.exec(x))) s.colour = PALETTE[m[1] - 1] || null;
      else if ((m = /^(<=|>=|<>|<|>|=) ?(-?[\d.]+(?:e[+-]?\d+)?)$/i.exec(x))) s.when = [m[1], +m[2]];
    }
    else if ((m = /^general/i.exec(rest))) { t.push({ k: 'general' }); if (s.kind === 'number') s.kind = 'general'; i += 6; }
    else if ((m = /^(am\/pm|a\/p)/i.exec(rest))) { t.push({ k: 'half', x: m[1] }); s.kind = 'date'; s.half = true; i += m[1].length - 1; }
    else if ((m = /^e[+-](?=[0#?])/i.exec(rest))) { t.push({ k: 'exp', plus: m[0][1] === '+' }); i++; }
    else if ((m = /^(y+|m+|d+|h+|s+|e+|b+|g+)/i.exec(rest))) { t.push({ k: 'date', x: m[1][0].toLowerCase(), n: m[1].length }); s.kind = 'date'; i += m[1].length - 1; }
    else if (c === '0' || c === '#' || c === '?') t.push({ k: 'digit', x: c });
    else if (/[1-9]/.test(c)) t.push({ k: 'lit', x: c, num: true });
    else if (c === '.') t.push({ k: 'point' });
    else if (c === ',') t.push({ k: 'comma' });
    else if (c === '%') { t.push({ k: 'lit', x: '%', solo: true }); s.percent++; }
    else if (c === '/') t.push({ k: 'slash' });
    else if (c === '@') { t.push({ k: 'text' }); if (s.kind === 'number' && !t.some((x) => x.k === 'digit')) s.kind = 'text'; }
    else lit(c);
  }
  if (s.kind === 'date') dates(s); else if (s.kind === 'number') numbers(s);
  return s;
}
/** An m next to hours or seconds is minutes. */
function dates(s) {
  const d = s.t.filter((x) => x.k === 'date' || x.k === 'past');
  d.forEach((x, i) => { if (x.k === 'date' && x.x === 'm' && x.n <= 2 && (d[i - 1]?.x === 'h' || d[i + 1]?.x === 's')) x.x = 'i'; });
  for (let i = 0; i < s.t.length; i++) { // seconds with a fraction, 00.000
    if (s.t[i].k !== 'point') continue;
    let n = 0;
    while (s.t[i + 1 + n]?.k === 'digit') n++;
    s.t.splice(i, 1 + n, n ? { k: 'part', n } : { k: 'lit', x: '.' });
    if (n) s.parts = Math.max(s.parts || 0, n);
  }
  s.t.forEach((x) => { if (x.k === 'comma') { x.k = 'lit'; x.x = ','; } else if (x.k === 'slash') { x.k = 'lit'; x.x = '/'; } else if (x.k === 'digit') { x.k = 'lit'; } });
}
function numbers(s) {
  const t = s.t;
  const slash = t.findIndex((x) => x.k === 'slash');
  if (slash > 0 && t[slash - 1].k === 'digit' && (t[slash + 1]?.k === 'digit' || t[slash + 1]?.num)) {
    let a = slash;
    while (t[a - 1]?.k === 'digit') a--;
    let b = slash + 1;
    while (t[b]?.k === 'digit' || t[b]?.num) b++;
    const under = t.slice(slash + 1, b);
    s.kind = 'fraction';
    s.top = t.slice(a, slash).map((x) => x.x);
    s.under = under.every((x) => x.k === 'digit' && x.x !== '0') || !under.some((x) => x.num) ? under.map((x) => x.x) : +under.map((x) => x.x).join('');
    s.head = t.slice(0, a); s.tail = t.slice(b);
    return;
  }
  t.forEach((x) => { if (x.k === 'slash') { x.k = 'lit'; x.x = '/'; } });
  const e = t.findIndex((x) => x.k === 'exp'), end = e < 0 ? t.length : e, point = t.findIndex((x, i) => x.k === 'point' && i < end);
  const last = t.findLastIndex((x, i) => i < (point < 0 ? end : point) && x.k === 'digit');
  s.thousands = 0; s.group = false;
  let after = t.findLastIndex((x, i) => i < end && x.k === 'digit');
  t.forEach((x, i) => {
    if (x.k !== 'comma') return;
    if (i < last && t.slice(0, i).some((y) => y.k === 'digit')) { s.group = true; x.k = 'none'; }
    else if (i > after && t.slice(0, i).some((y) => y.k === 'digit') && t.slice(after + 1, i).every((y) => y.k === 'none' || y.k === 'point')) { s.thousands++; x.k = 'none'; }
    else if (i > last && point > 0 && i < point && last >= 0) { s.thousands++; x.k = 'none'; }
    else { x.k = 'lit'; x.x = ','; }
  });
  s.front = t.slice(0, point < 0 ? end : point); s.back = point < 0 ? [] : t.slice(point + 1, end); s.point = point >= 0;
  s.places = s.back.filter((x) => x.k === 'digit').length;
  if (e >= 0) { s.exp = t[e]; let k = e + 1; while (t[k]?.k === 'digit') k++; s.power = t.slice(e + 1, k).map((x) => x.x); s.after = t.slice(k); }
  s.any = t.some((x) => x.k === 'digit');
}

// ---- writing a number ----------------------------------------------------------------------------------------------

/** Puts digits into 0, # and ? from the right. What is left over goes in front of the first one. */
function fill(tokens, d, group, out) {
  const marks = tokens.filter((x) => x.k === 'digit').length;
  if (d === '0') d = '';
  let left = marks, at = 0;
  const lead = Math.max(0, d.length - marks);
  const total = Math.max(d.length, tokens.filter((x, i) => x.k === 'digit' && x.x === '0').length ? marks - tokens.filter((x) => x.k === 'digit').findIndex((x) => x.x === '0') : 0);
  const put = (ch, n) => { out.push(ch); if (group && n > 1 && (n - 1) % 3 === 0 && n <= total) out.push(','); };
  let first = true;
  for (const x of tokens) {
    if (x.k === 'digit') {
      if (first) { for (; at < lead; at++) put(d[at], d.length - at); first = false; }
      const n = left--; // which digit this is, counted from the right
      if (n <= d.length) put(d[d.length - n], n);
      else if (x.x === '0') put('0', n);
      else if (n <= total) put('0', n);
      else if (x.x === '?') out.push(' ');
    } else if (x.k === 'lit') out.push(x.x);
    else if (x.k === 'fill') out.push(x);
  }
}
function others(tokens, out) { for (const x of tokens) if (x.k === 'lit') out.push(x.x); else if (x.k === 'fill') out.push(x); else if (x.k === 'point') out.push('.'); }

function number(s, a, out) {
  a *= 100 ** s.percent;
  if (s.thousands) a /= 1000 ** s.thousands;
  if (!s.any) { others(s.t, out); return; }
  if (s.exp) {
    const wide = s.front.filter((x) => x.k === 'digit').length, step = Math.max(1, wide);
    let e = a === 0 ? 0 : digits(a).e - 1;
    e = Math.floor(e / step) * step;
    let [w, r] = fixed(scale(a, -e), s.places);
    if (w.length > step) { e += step; [w, r] = fixed(scale(a, -e), s.places); }
    fill(s.front, w, false, out);
    if (s.point) out.push('.');
    behind(s.back, r, out);
    out.push('E' + (e < 0 ? '-' : s.exp.plus ? '+' : '') + String(Math.abs(e)).padStart(s.power.filter((x) => x === '0').length, '0'));
    others(s.after, out);
    return;
  }
  const [w, r] = fixed(a, s.places);
  fill(s.front, w, s.group, out);
  if (s.point) out.push('.');
  behind(s.back, r, out);
}
function behind(tokens, r, out) {
  const end = r.replace(/0+$/, '').length;
  let i = 0;
  for (const x of tokens) {
    if (x.k === 'digit') { if (i < end || x.x === '0') out.push(r[i] ?? '0'); else if (x.x === '?') out.push(' '); i++; }
    else if (x.k === 'lit') out.push(x.x);
    else if (x.k === 'fill') out.push(x);
  }
}
/** The closest fraction whose lower part is at most `most`. */
function closest(x, most) {
  let [a, b, c, d] = [0, 1, 1, 0], y = x, best = [Math.round(x), 1];
  for (let i = 0; i < 40; i++) {
    const n = Math.floor(y), p = n * c + a, q = n * d + b;
    if (q > most) { // a step part of the way there may still be closer
      const k = Math.floor((most - b) / d), p2 = k * c + a, q2 = k * d + b;
      if (q2 > 0 && Math.abs(x - p2 / q2) < Math.abs(x - best[0] / best[1])) best = [p2, q2];
      break;
    }
    best = [p, q]; [a, b, c, d] = [c, d, p, q];
    if (Math.abs(x - p / q) < 1e-13 || y === n) break;
    y = 1 / (y - n);
  }
  return best;
}
function fraction(s, a, out) {
  a *= 100 ** s.percent;
  const mixed = s.head.some((x) => x.k === 'digit');
  let w = mixed ? Math.floor(a) : 0;
  const x = a - w;
  let [n, d] = typeof s.under === 'number' ? [+fixed(x * s.under, 0)[0], s.under] : closest(x, 10 ** s.under.length - 1);
  if (mixed && n === d && n) { w++; n = 0; }
  if (mixed) {
    if (n === 0 && w !== 0) { fill(s.head, String(w), false, out); out.push(' '.repeat(s.top.length + 1 + String(d).length).slice(0, s.top.length + 1 + (typeof s.under === 'number' ? String(d).length : s.under.length))); others(s.tail, out); return; }
    if (w === 0 && n !== 0 && !s.head.some((y) => y.x === '0')) { for (const y of s.head) if (y.k === 'digit') { if (y.x === '?') out.push(' '); } else if (y.k === 'lit') out.push(y.x); } else fill(s.head, String(w), false, out), w === 0 && s.head.every((y) => y.x !== '0') && out.push('0');
  }
  if (!mixed) others(s.head, out);
  const top = String(n), under = String(d);
  out.push(top.padStart(s.top.length, s.top.includes('?') ? ' ' : s.top.includes('0') ? '0' : ''));
  out.push('/', typeof s.under === 'number' ? under : s.under.includes('?') ? under.padEnd(s.under.length, ' ') : under);
  others(s.tail, out);
}

function date(s, x, out) {
  if (s.parts || s.t.some((y) => y.x === 's')) { const p = 86400 * 10 ** (s.parts || 0); x = Math.floor(x * p + 0.5 + 1e-6) / p + 1e-9 / 86400; } // seconds are rounded, everything larger is cut off
  const d = fromSerial(x + 1e-10), c = clock(x), p = (n, w) => String(n).padStart(w, '0');
  if (x + 1e-10 >= Math.floor(x) + 1) Object.assign(c, { h: 0, i: 0, s: 0, ms: 0 });
  for (const y of s.t) {
    if (y.k === 'lit') out.push(y.x);
    else if (y.k === 'fill') out.push(y);
    else if (y.k === 'half') { const pm = c.h >= 12; out.push(y.x.length === 3 ? (pm ? y.x[2] : y.x[0]) : pm ? 'PM' : 'AM'); }
    else if (y.k === 'part') out.push('.' + p(Math.floor((x * 86400 % 1) * 10 ** y.n + 1e-4), y.n));
    else if (y.k === 'past') out.push(p(Math.floor(x * { h: 24, m: 1440, s: 86400 }[y.x] + 1e-6), y.n));
    else if (y.x === 'y' || y.x === 'e') out.push(y.x === 'y' && y.n <= 2 ? p(d.y % 100, 2) : String(d.y));
    else if (y.x === 'm') out.push(y.n === 1 ? String(d.m + 1) : y.n === 2 ? p(d.m + 1, 2) : y.n === 3 ? MONTHS[d.m].slice(0, 3) : y.n === 5 ? MONTHS[d.m][0] : MONTHS[d.m]);
    else if (y.x === 'd') out.push(y.n === 1 ? String(d.d) : y.n === 2 ? p(d.d, 2) : y.n === 3 ? WEEK[d.w].slice(0, 3) : WEEK[d.w]);
    else if (y.x === 'h') { const h = s.half ? c.h % 12 || 12 : c.h; out.push(p(h, Math.min(y.n, 2))); }
    else if (y.x === 'i') out.push(p(c.i, Math.min(y.n, 2)));
    else if (y.x === 's') out.push(p(c.s, Math.min(y.n, 2)));
    else if (y.x === 'b') out.push(p(d.y + 543, 2));
  }
}

const holds = ([op, n], x) => (op === '<' ? x < n : op === '>' ? x > n : op === '=' ? x === n : op === '<=' ? x <= n : op === '>=' ? x >= n : x !== n);

/** What a cell shows: { text, colour, fill }. `fill` is [place, character] if a character is repeated to fill the cell. `room` is how
 *  many characters a number without a format may take. A date that can't be is shown as #####, as in Excel. */
function show(v, code = 'General', room = 11) {
  if (v === null || v === undefined || v === '') return { text: '' };
  if (isErr(v)) return { text: v.code };
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE' };
  if (typeof v === 'object') return { text: '' }; // a small chart
  if (code === 'General' || !code) return { text: typeof v === 'number' ? general(v, room) : v };
  const f = compile(code);
  if (typeof v === 'string') {
    const s = f.length === 4 ? f[3] : f.length === 1 || f[f.length - 1].t.some((x) => x.k === 'text') ? f[f.length - 1] : null;
    if (!s || !s.t.some((x) => x.k === 'text')) return { text: f.length === 4 ? join(s.t.map((x) => (x.k === 'lit' ? x.x : ''))).text : v };
    return { ...join(s.t.map((x) => (x.k === 'text' ? v : x.k === 'lit' ? x.x : x.k === 'fill' ? x : ''))), colour: s.colour };
  }
  if (f.text) return { text: general(v, room) };
  let s, minus = v < 0;
  const n = f.filter((x) => x.kind !== 'text' || x.t.length !== 1).length, parts = f.slice(0, Math.min(3, f.length === 4 ? 3 : n));
  if (parts.some((p) => p.when)) {
    s = parts.find((p, i) => (p.when ? holds(p.when, v) : i === parts.length - 1 || (i === 1 && parts[0].when && !parts[2] ? true : v >= 0 || i > 1)));
    if (!s) return { text: '#####' };
    if (minus && s !== parts[0] && s.when && s.when[0][0] === '<' && s.when[1] <= 0) minus = false;
    if (minus && s === parts[0] && s.when[0][0] === '<' && s.when[1] <= 0) minus = false;
  } else if (parts.length < 2) s = parts[0];
  else if (v < 0) { s = parts[1]; minus = false; }
  else s = v === 0 && parts.length > 2 ? parts[2] : parts[0];
  if (!s) return { text: general(v, room) };
  const out = [], a = Math.abs(v);
  if (s.kind === 'date') { if (v < 0 || v >= LAST_DAY + 1) return { text: '#####', full: true }; date(s, v, out); minus = false; }
  else if (s.kind === 'general') { for (const x of s.t) if (x.k === 'general') out.push(general(a, room)); else if (x.k === 'lit') out.push(x.x); else if (x.k === 'fill') out.push(x); }
  else if (s.kind === 'text') { for (const x of s.t) if (x.k === 'text') out.push(general(a, room)); else if (x.k === 'lit') out.push(x.x); }
  else if (s.kind === 'fraction') fraction(s, a, out);
  else number(s, a, out);
  if (minus) out.unshift('-');
  return { ...join(out), colour: s.colour };
}
function join(out) {
  let text = '', fill;
  for (const x of out) if (typeof x === 'string') text += x; else fill = [text.length, x.x];
  return fill ? { text, fill } : { text };
}

/** Whether a format can be read at all. TEXT gives an error for others. */
function valid(code) {
  let open = false;
  for (let i = 0; i < code.length; i++) { if (code[i] === '\\' && !open) i++; else if (code[i] === '"') open = !open; }
  if (open || code.length > 255) return false;
  return compile(code).length <= 4 && cut(code).length <= 4;
}
const isDate = (code) => !!code && code !== 'General' && compile(code).date;

// ---- what a typed text means ---------------------------------------------------------------------------------------

const MONTH = new Map(MONTHS.flatMap((m, i) => [[m.toLowerCase(), i], [m.slice(0, 3).toLowerCase(), i]]));
MONTH.set('sept', 8);
const year = (s) => (s.length > 2 ? +s : +s < 30 ? 2000 + +s : 1900 + +s);
const real = (y, m, d) => (y >= 1900 && y <= 9999 && m >= 0 && m < 12 && d >= 1 && (d <= new Date(Date.UTC(y, m + 1, 0)).getUTCDate() || (y === 1900 && m === 1 && d === 29)) ? toSerial(y, m, d) : null);

/** A date in a text as { v, nf }, or null. Months come before days, as Excel has it in the United States. */
function readDate(s) {
  let m, v;
  const now = new Date().getFullYear();
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s))) return (v = real(+m[1], m[2] - 1, +m[3])) === null ? null : { v, nf: 'yyyy-mm-dd' };
  if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})$/.exec(s))) return (v = real(year(m[3]), m[1] - 1, +m[2])) === null ? null : { v, nf: 'm/d/yyyy' };
  if ((m = /^(\d{1,2})[-/](\d{1,2})$/.exec(s))) return (v = real(now, m[1] - 1, +m[2])) === null ? null : { v, nf: 'd-mmm' };
  if ((m = /^(\d{1,2})[-/ ]([a-z]{3,9})\.?(?:[-/ ,]+(\d{4}|\d{2}))?$/i.exec(s)) && MONTH.has(m[2].toLowerCase())) return (v = real(m[3] ? year(m[3]) : now, MONTH.get(m[2].toLowerCase()), +m[1])) === null ? null : { v, nf: m[3] ? 'd-mmm-yy' : 'd-mmm' };
  if ((m = /^([a-z]{3,9})\.?[- ](\d{1,2})(?:(?:, ?| )(\d{4}))?$/i.exec(s)) && MONTH.has(m[1].toLowerCase()) && +m[2] <= 31) return (v = real(m[3] ? +m[3] : now, MONTH.get(m[1].toLowerCase()), +m[2])) === null ? null : { v, nf: m[3] ? 'd-mmm-yy' : 'd-mmm' };
  if ((m = /^([a-z]{3,9})\.?[-/ ,]+(\d{4}|\d{2})$/i.exec(s)) && MONTH.has(m[1].toLowerCase())) return (v = real(year(m[2]), MONTH.get(m[1].toLowerCase()), 1)) === null ? null : { v, nf: 'mmm-yy' };
  if ((m = /^(\d{1,2})[-/](\d{4})$/.exec(s))) return (v = real(+m[2], m[1] - 1, 1)) === null ? null : { v, nf: 'mmm-yy' };
  return null;
}
function readTime(s) {
  let m = /^(\d{1,4}):(\d{1,2})(?::(\d{1,2})(\.\d+)?)?(?: ?([ap])\.?m?\.?)?$/i.exec(s);
  if (!m && (m = /^(\d{1,2}) ([ap])\.?m?\.?$/i.exec(s))) m = [m[0], m[1], '0', undefined, undefined, m[2]];
  if (!m || +m[2] > 59 || +(m[3] || 0) > 59) return null;
  let h = +m[1];
  if (m[5]) { if (h > 12 || h < 1) return null; h = h % 12 + (/p/i.test(m[5]) ? 12 : 0); }
  return { v: (h * 3600 + +m[2] * 60 + +(m[3] || 0) + +(m[4] || 0)) / 86400, nf: h > 23 ? '[h]:mm:ss' : `h:mm${m[3] ? ':ss' : ''}${m[5] ? ' AM/PM' : ''}` };
}

/** A number, amount, percentage, fraction, date or time in a text as { v, nf }, or null if it is only a text. */
function readNumber(text) {
  let s = text.trim();
  if (!s || s.length > 60 || !/\d/.test(s)) return null;
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) { const v = +s; return isFinite(v) ? { v: Sheets.fifteen(v), nf: /e/i.test(s) ? '0.00E+00' : null } : null; }
  let sign = 1, m;
  if ((m = /^\((.+)\)$/.exec(s))) { sign = -1; s = m[1].trim(); if (/^[+-]/.test(s)) return null; }
  if ((m = /^([+-]?) ?([$€£¥₹₿]) ?([+-]?)(.+)$/.exec(s)) || (m = /^([+-]?)(.+?) ?([€£¥₹₿])$/.exec(s))) {
    const front = /[$€£¥₹₿]/.test(m[2]) && m.length === 5, coin = front ? m[2] : m[3], body = front ? m[4] : m[2], minus = (front ? m[1] + m[3] : m[1]);
    const n = grouped(body);
    if (n === null || minus.length > 1) return null;
    const pic = /\./.test(body) ? '#,##0.00' : '#,##0';
    return { v: n * (minus === '-' ? -1 : 1) * sign, nf: front ? `${coin === '$' ? '$' : `[$${coin}]`}${pic}` : `${pic} [$${coin}]` };
  }
  if ((m = /^([+-]?)(.+?) ?%$/.exec(s)) || (m = /^([+-]?)% ?(.+)$/.exec(s))) { const n = grouped(m[2]); return n === null ? null : { v: Sheets.fifteen(n / 100) * (m[1] === '-' ? -1 : 1) * sign, nf: /\./.test(m[2]) ? '0.00%' : '0%' }; }
  if ((m = /^([+-]?)([\d.,]+(?:e[+-]?\d+)?)$/i.exec(s))) { const n = grouped(m[2]); if (n !== null) return { v: n * (m[1] === '-' ? -1 : 1) * sign, nf: /,/.test(m[2]) ? (/\./.test(m[2]) ? '#,##0.00' : '#,##0') : null }; }
  if (sign < 0) return null;
  if ((m = /^([+-]?)(\d+) (\d{1,5})\/(\d{1,5})$/.exec(s)) && +m[4]) return { v: (+m[2] + m[3] / m[4]) * (m[1] === '-' ? -1 : 1), nf: m[4].length > 1 ? '# ??/??' : '# ?/?' };
  const d = readDate(s) || readTime(s);
  if (d) return d;
  if ((m = /^(.+?)[ T]+(\d{1,2}(?::.+| ?[ap]\.?m?\.?))$/i.exec(s))) { const a = readDate(m[1]), b = readTime(m[2]); if (a && b && b.v < 1) return { v: a.v + b.v, nf: a.nf === 'yyyy-mm-dd' ? 'yyyy-mm-dd h:mm' : 'm/d/yyyy h:mm' }; }
  return null;
}
function grouped(s) {
  if (!/^(\d{1,3}(,\d{3})+|\d+)?(\.\d*)?(e[+-]?\d+)?$/i.test(s) || !/\d/.test(s)) return null;
  const v = +s.replace(/,/g, '');
  return isFinite(v) ? Sheets.fifteen(v) : null;
}

const wholeDigits = (s) => s.split('.')[0].replace(/e.*$/i, '').replace(/\D/g, '').replace(/^0+/, '').length;
/** Whether a text would lose characters as a number: 007, 030 12/34, +4930123456, or more than 15 digits before the point, as on cards.
 *  Dates and times such as 05/01/2026 and 08:30 lose nothing. */
function loses(s) {
  s = s.trim();
  return /^[+-]?0\d[\d.,]*(?:e[+-]?\d+)?$/i.test(s) || /^[+-]?0\d+ \d+\/\d+$/.test(s) || /^\+\d{7,}$/.test(s) || (/^[+-]?\d[\d,]*(?:\.\d*)?$/.test(s) && wholeDigits(s) > 15);
}
/** The number that somebody may have meant by a text such as 007, as { v, nf }. Null for others, and where digits would be lost. */
function asNumber(s) {
  s = s.trim();
  if (s.length > 60 || !/\d/.test(s) || wholeDigits(s) > 15) return null;
  return readNumber(s);
}
/** What somebody typed into a cell that isn't a formula, as { v, nf }. `code` is the cell's format. */
function readTyped(s, code) {
  if (s === '') return { v: null };
  if (code === '@') return { v: s };
  if (s[0] === "'") return { v: s.slice(1) };
  if (/^true$/i.test(s.trim())) return { v: true };
  if (/^false$/i.test(s.trim())) return { v: false };
  const e = Sheets.ERRORS.get(s.trim().toUpperCase());
  if (e) return { v: e };
  const n = readNumber(s);
  if (!n) return { v: s };
  // Codes and long numbers stay what was typed, unless the cell shows them just so, as 00000 does with 01234.
  if (loses(s) && !(code && code !== 'General' && !isDate(code) && wholeDigits(s) <= 15 && show(n.v, code).text === s.trim())) return { v: s };
  // Typing 5 into a cell that shows percentages means 5%.
  if (code && /%/.test(code) && !n.nf && !/%/.test(s)) return { v: Sheets.fifteen(n.v / 100) };
  return n;
}
/** The text to edit for a value, so that typing the same text again gives the same value. */
function editable(v, code) {
  if (v === null) return '';
  if (typeof v === 'number') {
    if (code && code !== 'General') {
      if (isDate(code) && v >= 0 && v <= LAST_DAY) {
        const day = Math.floor(v), t = v - day, clock = t ? show(t, Math.abs(t * 86400 % 60) < 1e-3 || Math.abs(t * 86400 % 60) > 59.999 ? 'h:mm AM/PM' : 'h:mm:ss AM/PM').text : '';
        const s = day ? show(day, /^yyyy/.test(code) ? 'yyyy-mm-dd' : 'm/d/yyyy').text + (clock && ' ' + clock) : clock || '12:00 AM';
        const back = readNumber(s);
        if (back && Math.abs(back.v - v) < 1e-9) return s;
        if (/^\[/.test(code)) return show(v, '[h]:mm:ss').text;
      }
      if (/%/.test(code) && !isDate(code)) return plain(v * 100) + '%';
    }
    return plain(v);
  }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (isErr(v)) return v.code;
  return code !== '@' && (v[0] === '=' || v[0] === "'" || v[0] === '+' || typeof readTyped(v).v !== 'string') && !loses(v) ? "'" + v : v;
}

Object.assign(Sheets, { show, general, round, isDate, readNumber, readTyped, asNumber, wholeDigits, editable, validFormat: valid, MONTHS, WEEK, digits, fixed });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
