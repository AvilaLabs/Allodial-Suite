// What lies over the cells: colours, bars and icons that follow the values, rules for what may be typed, and tables. Only what they
// come to is worked out here, and grid.js draws it. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./book.js') : globalThis.Sheets;
const { ROWS, COLS, E, Arr, isErr, compiled, lower, colName, cellName, styleOf, readNumber } = Sheets;

const inside = (a, r, c) => r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2, within = (x, r, c) => { for (const a of x.on) if (inside(a, r, c)) return a; return null; };
const num = (v) => typeof v === 'number', blank = (v) => v === null || v === '';
/** The value of a part of a rule, for one cell. It is typed as it is, or a formula. */
function part(book, s, x, k, r, c) {
  const f = x.f[k]; if (!f) return x[k] ?? null;
  try { let v = compiled(f).val({ book, sheet: s, r, c, env: null }); if (v instanceof Arr) v = v.d[0]; return v; } catch (e) { if (isErr(e)) return e; throw e; }
}
/** What was worked out for a sheet, until something changes. */
function store(book, s) { if (s.kept?.epoch !== book.epoch || s.kept.things !== s.thingsAt) s.kept = { epoch: book.epoch, things: s.thingsAt, m: new Map() }; return s.kept.m; }
const kept = (book, s, key, make) => { const m = store(book, s); let v = m.get(key); if (v === undefined) m.set(key, (v = make())); return v; };
/** Calls `f` with every filled cell of a rule. */
function every(book, s, x, f) { for (const a of x.on) for (let r = s.next(a.r1); r <= a.r2; r = s.next(r + 1)) { const l = s.rows[r]?.cells; if (l) for (let c = a.c1, e = Math.min(a.c2, l.length - 1); c <= e; c++) { const y = l[c]; if (!y) continue; const v = y.dirty ? book.read(s, r, c) : y.val; if (v !== null) f(v, r, c); } } }

// ---- rules for how cells look -------------------------------------------------------------------------------------------------------

const RULES = {
  cell: 'Value', text: 'Text', date: 'Date', formula: 'Formula', top: 'Largest or smallest', average: 'Above or below average', twice: 'Duplicates', blank: 'Empty cells', error: 'Errors', scale: 'Colour scale', bar: 'Bars', icons: 'Icons',
};
const OPS = { '>': 'is more than', '>=': 'is at least', '<': 'is less than', '<=': 'is at most', '=': 'is', '<>': 'isn’t', between: 'is between', outside: 'isn’t between' };
const TEXTS = { has: 'contains', not: 'doesn’t contain', begins: 'begins with', ends: 'ends with', is: 'is exactly' };
const DATES = { today: 'today', yesterday: 'yesterday', tomorrow: 'tomorrow', last7: 'in the last 7 days', week: 'this week', lastweek: 'last week', nextweek: 'next week', month: 'this month', lastmonth: 'last month', nextmonth: 'next month', past: 'before today', future: 'after today' };
const SCALES = [['#d5ede6', '#63b39d'], ['#ffffff', '#e5746a'], ['#e5746a', '#fdf3c4', '#63b39d'], ['#63b39d', '#fdf3c4', '#e5746a'], ['#7ba3e0', '#ffffff', '#eba45c'], ['#ffffff', '#7ba3e0'], ['#fdf3c4', '#eba45c', '#b3261e'], ['#ffffff', '#a48be0']];
const ICONS = { arrows: 3, triangles: 3, lights: 3, signs: 3, flags: 3, arrows4: 4, arrows5: 5, bars: 5, quarters: 5 };

function numbers(book, s, id, x) { return kept(book, s, `n${id}`, () => { let lo = Infinity, hi = -Infinity, sum = 0, q = 0, n = 0; const l = []; every(book, s, x, (v) => { if (!num(v)) return; l.push(v); n++; sum += v; q += v * v; if (v < lo) lo = v; if (v > hi) hi = v; }); return { l, lo, hi, n, mean: sum / n, dev: Math.sqrt(Math.max(0, q / n - (sum / n) ** 2)), sorted: null }; }); }
const sorted = (o) => (o.sorted ??= Float64Array.from(o.l).sort());
const share = (l, p) => { if (!l.length) return 0; const i = Math.max(0, Math.min(1, p)) * (l.length - 1), a = Math.floor(i); return l[a] + (l[Math.min(a + 1, l.length - 1)] - l[a]) * (i - a); };
/** Where a point of a scale or bar lies: { type: 'min' | 'max' | 'number' | 'percent' | 'percentile' | 'formula', v }. */
function point(book, s, x, o, p, or) { const t = p?.type || or, v = +p?.v || 0; if (t === 'min') return o.lo; if (t === 'max') return o.hi; if (t === 'number') return v; if (t === 'percent') return o.lo + ((o.hi - o.lo) * v) / 100; return share(sorted(o), v / 100); }
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), hex = (l) => '#' + l.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const HEX = /^#[0-9a-f]{6}$/, safe = (c, or) => (HEX.test(c) ? c : or);
const mix = (a, b, t) => { const p = rgb(a), q = rgb(b); return hex(p.map((v, i) => v + (q[i] - v) * t)); };
const test = (op, v, a, b) => { if (isErr(a) || isErr(b) || isErr(v)) return false; if (op === 'between' || op === 'outside') { const lo = Sheets.compare(a, b) <= 0 ? a : b, hi = lo === a ? b : a, k = typeof v === typeof lo && Sheets.compare(v, lo) >= 0 && Sheets.compare(v, hi) <= 0; return op === 'between' ? k : !k; } if (typeof v !== typeof a && a !== null) return op === '<>'; const k = Sheets.compare(v, a); return op === '>' ? k > 0 : op === '>=' ? k >= 0 : op === '<' ? k < 0 : op === '<=' ? k <= 0 : op === '<>' ? k !== 0 : k === 0; };
const day = (op, v) => {
  if (!num(v)) return false;
  const t = Math.floor(Sheets.nowSerial()), d = Math.floor(v), w = (n) => Math.floor((n + 5) / 7), m = (n) => { const x = Sheets.fromSerial(n); return x.y * 12 + x.m; };
  return { today: d === t, yesterday: d === t - 1, tomorrow: d === t + 1, last7: d > t - 7 && d <= t, week: w(d) === w(t), lastweek: w(d) === w(t) - 1, nextweek: w(d) === w(t) + 1, month: m(d) === m(t), lastmonth: m(d) === m(t) - 1, nextmonth: m(d) === m(t) + 1, past: d < t, future: d > t }[op] || false;
};
/** The rules of a sheet in the order they count, the first before the others. */
const ruleList = (s) => [...s.things.rules].sort(([p, a], [q, b]) => (a.order ?? 0) - (b.order ?? 0) || (p < q ? -1 : 1));
function fits(book, s, id, x, v, r, c) {
  const { type, op } = x;
  if (type === 'formula') { const k = part(book, s, x, 'f', r, c); return k === true || (num(k) && k !== 0); }
  if (type === 'blank') return (blank(v) || (typeof v === 'string' && !v.trim())) !== (op === 'not');
  if (type === 'error') return isErr(v) !== (op === 'not');
  if (v === null || isErr(v)) return false;
  if (type === 'cell') return !(v === '' ) && test(op, v, part(book, s, x, 'a', r, c), op === 'between' || op === 'outside' ? part(book, s, x, 'b', r, c) : null);
  if (type === 'text') { const a = part(book, s, x, 'a', r, c), t = lower(Sheets.shownText(s, r, c)), q = lower(isErr(a) || a === null ? '' : Sheets.plainText(a)); if (!q) return false; return op === 'not' ? !t.includes(q) : op === 'begins' ? t.startsWith(q) : op === 'ends' ? t.endsWith(q) : op === 'is' ? t === q : t.includes(q); }
  if (type === 'date') return day(op, v);
  if (type === 'twice') { const m = kept(book, s, `t${id}`, () => { const m = new Map(); every(book, s, x, (y) => { if (isErr(y) || y === '') return; const k = typeof y === 'string' ? lower(y) : y; m.set(k, (m.get(k) || 0) + 1); }); return m; }), n = m.get(typeof v === 'string' ? lower(v) : v) || 0; return op === 'once' ? n === 1 : n > 1; }
  if (!num(v)) return false;
  const o = numbers(book, s, id, x);
  if (type === 'average') { const k = o.mean + (x.dev || 0) * o.dev * (op === 'below' ? -1 : 1); return op === 'below' ? v < k : v > k; }
  if (type === 'top') { const l = sorted(o), n = Math.max(1, Math.min(l.length, x.percent ? Math.floor((l.length * (x.n || 10)) / 100) : x.n || 10)); return op === 'bottom' ? v <= l[n - 1] : v >= l[l.length - n]; }
  return false;
}
/** What the rules make of one cell: { look, bar, icon, hide }, or null. */
function ruled(book, s, r, c) {
  if (!s.things.rules.size) return null;
  const all = kept(book, s, 'rules', () => ({ l: ruleList(s), at: new Map() })), key = r * COLS + c;
  let out = all.at.get(key);
  if (out !== undefined) return out;
  out = null;
  for (const [id, x] of all.l) {
    if (x.off || !within(x, r, c)) continue;
    const v = book.read(s, r, c), { type } = x;
    if (type === 'scale' || type === 'bar' || type === 'icons') {
      if (!num(v)) continue;
      const o = numbers(book, s, id, x);
      if (type === 'scale') {
        const cs = (Array.isArray(x.colours) ? x.colours : SCALES[0]).slice(0, 3).map((k) => safe(k, '#ffffff')), p = x.points || [], at = cs.map((_, i) => point(book, s, x, o, p[i], i === 0 ? 'min' : i === cs.length - 1 ? 'max' : 'percentile')); if (cs.length === 3 && !p[1]) at[1] = share(sorted(o), 0.5);
        if (out?.look.fill) continue;
        let fill = v <= at[0] ? cs[0] : cs.at(-1); for (let i = 1; i < cs.length; i++) if (v > at[i - 1] && v < at[i]) { fill = mix(cs[i - 1], cs[i], (v - at[i - 1]) / (at[i] - at[i - 1])); break; } else if (v === at[i]) { fill = cs[i]; break; }
        const [R, G, B] = rgb(fill), light = R * 0.3 + G * 0.59 + B * 0.11 > 140;
        out = { ...out, look: { ...out?.look, fill, ...(!light && !out?.look.color && { color: '#ffffff' }) }, exact: true };
      } else if (type === 'bar' && !out?.bar) {
        const lo = point(book, s, x, o, x.from, null) , hi = point(book, s, x, o, x.to, null), a = x.from?.type ? lo : Math.min(0, o.lo), b = x.to?.type ? hi : Math.max(0, o.hi), wide = b - a || 1, zero = Math.max(0, Math.min(1, -a / wide)), t = Math.max(0, Math.min(1, (v - a) / wide));
        out = { look: {}, ...out, bar: { a: Math.min(zero, t), b: Math.max(zero, t), zero, colour: safe(v < 0 ? x.below || '#e5746a' : x.colour, '#63b39d'), axis: a < 0 && b > 0 }, hide: !!x.only || out?.hide };
      } else if (type === 'icons' && !out?.icon) {
        const set = Object.hasOwn(ICONS, x.icons) ? x.icons : 'arrows', n = ICONS[set], lim = Array.isArray(x.limits) && x.limits.length === n - 1 ? x.limits.map(Number) : Array.from({ length: n - 1 }, (_, i) => ((i + 1) * 100) / n);
        let k = 0; for (const p of lim) if (v >= (x.kind === 'number' ? p : x.kind === 'percentile' ? share(sorted(o), p / 100) : o.lo + ((o.hi - o.lo) * p) / 100)) k++;
        out = { look: {}, ...out, icon: { set, i: x.reverse ? n - 1 - k : k, n }, hide: !!x.only || out?.hide };
      }
      continue;
    }
    if (!fits(book, s, id, x, v, r, c)) continue;
    const look = out?.look || {};
    out = { ...out, look: { ...styleOf(Sheets.styleId(x.look || {})), ...look } };
    if (x.stop) break;
  }
  if (all.at.size > 60000) all.at.clear();
  all.at.set(key, out);
  return out;
}
/** A rule in words. */
function ruleSay(book, s, x) {
  const p = (k) => { const f = x.f[k], a = x.on[0]; return f ? Sheets.textOf(f, a?.r1 ?? 0, a?.c1 ?? 0, book.sheetName) : x[k] === undefined || x[k] === null ? '…' : typeof x[k] === 'string' ? `“${x[k]}”` : Sheets.plain(x[k]); };
  switch (x.type) {
    case 'cell': return `${cap(OPS[x.op] || 'is')} ${p('a')}${x.op === 'between' || x.op === 'outside' ? ` and ${p('b')}` : ''}`;
    case 'text': return `${cap(TEXTS[x.op] || 'contains')} ${p('a')}`; case 'date': return `Is ${DATES[x.op] || 'today'}`; case 'formula': return p('f');
    case 'top': return `The ${x.op === 'bottom' ? 'smallest' : 'largest'} ${x.n || 10}${x.percent ? '%' : ''}`; case 'average': return x.op === 'below' ? 'Below average' : 'Above average';
    case 'twice': return x.op === 'once' ? 'Values that are there once' : 'Values that are there twice'; case 'blank': return x.op === 'not' ? 'Not empty' : 'Empty'; case 'error': return x.op === 'not' ? 'No error' : 'Errors';
    default: return RULES[x.type] || 'Rule';
  }
}
const cap = (t) => t[0].toUpperCase() + t.slice(1);

// ---- what may be typed ---------------------------------------------------------------------------------------------------------------------

const CHECKS = { list: 'One from a list', box: 'Tick box', number: 'Number', whole: 'Whole number', date: 'Date', time: 'Time', length: 'Length of the text', text: 'Text', formula: 'Formula' };
const checkAt = (s, r, c) => { if (!s.things.checks.size) return null; let hit = null; for (const [id, x] of s.things.checks) if (within(x, r, c) && (!hit || (x.order ?? 0) > (hit[1].order ?? 0) || ((x.order ?? 0) === (hit[1].order ?? 0) && id > hit[0]))) hit = [id, x]; return hit && hit[1]; };
/** What a list offers, as [text, value]. */
function choices(book, s, x, r, c) {
  if (x.f.from) { const f = x.f.from; let v; try { v = compiled(f).raw({ book, sheet: s, r, c, env: null }); v = Sheets.toArr({ book }, v); } catch (e) { if (!isErr(e)) throw e; return []; } const seen = new Set(), out = [], p = f.parts.length === 1 && f.parts[0].k ? Sheets.resolve(f.parts[0], r, c) : null, src = p && (book.sheet(f.parts[0].s) || s); v.d.slice(0, 20000).forEach((y, i) => { if (blank(y) || isErr(y)) return; const t = src ? Sheets.shownText(src, p.r1 + Math.floor(i / v.w), p.c1 + (i % v.w)) : Sheets.plainText(y), k = lower(t); if (!seen.has(k)) { seen.add(k); out.push([t, y]); } }); return out; }
  return (Array.isArray(x.items) ? x.items : []).slice(0, 2000).filter((t) => typeof t === 'string' && t !== '').map((t) => { const n = readNumber(t); return [t, n && !/^0\d/.test(t) ? n.v : t]; });
}
/** What is wrong with a value, in words, or null if it is fine. */
function checked(book, s, x, r, c, v) {
  const f = (k) => part(book, s, x, k, r, c), say = (k) => { const y = f(k); return isErr(y) || y === null ? '…' : x.type === 'date' && num(y) ? Sheets.show(y, 'yyyy-mm-dd').text : x.type === 'time' && num(y) ? Sheets.show(y, 'h:mm AM/PM').text : Sheets.plainText(y); };
  if (blank(v)) return x.need ? 'Something has to be here.' : null;
  if (isErr(v)) return null;
  const range = (what, y) => { if (!x.op) return null; if (test(x.op, y, f('a'), x.op === 'between' || x.op === 'outside' ? f('b') : null)) return null; return `${what} ${x.op === 'between' ? `between ${say('a')} and ${say('b')}` : x.op === 'outside' ? `that isn’t between ${say('a')} and ${say('b')}` : `that ${OPS[x.op]} ${say('a')}`} belongs here.`; };
  switch (x.type) {
    case 'list': { const t = lower(typeof v === 'string' ? v : Sheets.plainText(v)), l = choices(book, s, x, r, c), many = x.many ? t.split(/,\s*/) : [t]; if (many.every((m) => l.some(([a, b]) => lower(a) === m || b === v || lower(Sheets.plainText(b)) === m))) return null; return l.length && l.length < 8 ? `Choose ${l.length === 1 ? l[0][0] : `${l.slice(0, -1).map((y) => y[0]).join(', ')} or ${l.at(-1)[0]}`}.` : 'Choose something from the list.'; }
    case 'box': { const yes = x.yes ?? true, no = x.no ?? false; return v === yes || v === no || typeof v === 'boolean' ? null : 'This is a box to tick.'; }
    case 'whole': if (!num(v) || !Number.isInteger(v)) return 'A whole number belongs here.'; return range('A whole number', v);
    case 'number': return num(v) ? range('A number', v) : 'A number belongs here.';
    case 'date': return num(v) && v >= 0 ? range('A date', x.op === '=' || x.op === '<=' ? Math.floor(v) : v) : 'A date belongs here.';
    case 'time': return num(v) && v >= 0 ? range('A time', v % 1) : 'A time belongs here.';
    case 'length': { const why = range('A text with a length', Array.from(Sheets.plainText(v)).length); return why && why.replace('A text with a length that is', 'A text whose length is'); }
    case 'text': { const t = lower(Sheets.plainText(v)), a = x.op === 'mail' || x.op === 'link' ? '' : lower(String(Sheets.plainText(f('a') ?? '') ?? '')); const ok = x.op === 'mail' ? /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(t) : x.op === 'link' ? /^https?:\/\/[^\s.]+\.\S+$/.test(t) : x.op === 'not' ? !t.includes(a) : x.op === 'is' ? t === a : x.op === 'begins' ? t.startsWith(a) : x.op === 'ends' ? t.endsWith(a) : x.op === 'pattern' ? (() => { try { return Sheets.regex(String(x.a ?? '')).test(Sheets.plainText(v)); } catch { return true; } })() : t.includes(a); return ok ? null : x.op === 'mail' ? 'An email address belongs here.' : x.op === 'link' ? 'A link belongs here.' : x.op === 'pattern' ? 'This text doesn’t have the right form.' : `A text that ${TEXTS[x.op] || 'contains'} “${a}” belongs here.`; }
    case 'formula': { const k = f('f'); return k === true || (num(k) && k !== 0) ? null : 'This doesn’t fit the rule for this cell.'; }
  }
  return null;
}
/** Every cell with a value that its rule doesn't allow, up to `most`. */
function checkAll(book, s, most = 1000) { const out = []; for (const x of s.things.checks.values()) every(book, s, x, (v, r, c) => { if (out.length < most && checkAt(s, r, c) === x) { const why = checked(book, s, x, r, c, v); if (why) out.push([r, c, why]); } }); return out; }

// ---- tables ---------------------------------------------------------------------------------------------------------------------------------

const tableAt = (s, r, c) => { for (const [id, x] of s.things.tables) if (x.on[0] && inside(x.on[0], r, c)) return [id, x]; return null; };
/** The rows of a table without its heading and totals. */
const body = (x) => { const a = x.on[0]; return { r1: a.r1 + (x.bare ? 0 : 1), c1: a.c1, r2: a.r2 - (x.total ? 1 : 0), c2: a.c2 }; };
const heads = (book, s, x) => { const a = x.on[0]; return Array.from({ length: a.c2 - a.c1 + 1 }, (_, i) => (x.bare ? `Column ${i + 1}` : Sheets.shownText(s, a.r1, a.c1 + i))); };
const tableNamed = (book, name) => { const n = lower(name); for (const s of book.sheets) for (const [id, x] of s.things.tables) if (x.on[0] && typeof x.name === 'string' && lower(x.name) === n) return { s, id, x }; return null; };
/** The parts of a formula that name a table, as [from, to, range as text, where]. Sales[Amount] means the column, Sales[@Amount] or
 *  [@Amount] the one cell of it in the same row, and Sales[#All], [#Headers], [#Totals] and [#Data] parts of the table. */
function tableRefs(book, text, own, r, c) {
  const out = [], re = /"(?:[^"]|"")*"|'(?:[^']|'')*'!|([A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]*)?\[((?:'.|[^[\]'])*|(?:\[(?:'.|[^[\]'])*\][,: ]*)+|@\[(?:'.|[^[\]'])*\])\]/g;
  for (const m of text.matchAll(re)) {
    if (m[2] === undefined) continue;
    const hit = m[1] ? tableNamed(book, m[1]) : tableAt(own, r, c) && { s: own, x: tableAt(own, r, c)[1] };
    if (!hit) continue;
    const { s, x } = hit, a = x.on[0], b = body(x), names = heads(book, s, x).map(lower), un = (t) => t.replace(/'(.)/g, '$1').trim();
    let row = false, part = null; const cols = [];
    let ok = true;
    for (let w of m[2].includes('[') ? [...m[2].matchAll(/(@?)\[((?:'.|[^[\]'])*)\]/g)].map((k) => (k[1] ? '@' : '') + k[2]) : [m[2]]) {
      if (/^#this row$/i.test(w)) { row = true; continue; }
      if (/^#/.test(w)) { part = w.slice(1).toLowerCase(); continue; }
      if (w[0] === '@') { row = true; w = w.slice(1); }
      if (!w.trim()) continue;
      const i = names.indexOf(lower(un(w))); if (i < 0) ok = false; else cols.push(a.c1 + i);
    }
    if (!ok || (row && (r < b.r1 || r > b.r2)) || (part === 'totals' && !x.total)) continue;
    const c1 = cols.length ? Math.min(...cols) : a.c1, c2 = cols.length ? Math.max(...cols) : a.c2, [r1, r2] = row ? [r, r] : part === 'all' ? [a.r1, a.r2] : part === 'headers' ? [a.r1, a.r1] : part === 'totals' ? [a.r2, a.r2] : [b.r1, b.r2];
    const one = r1 === r2 && c1 === c2, R = row ? '' : '$', name = (i, k) => `$${colName(k)}${R}${i + 1}`;
    out.push({ from: m.index, to: m.index + m[0].length, text: (s === own ? '' : Sheets.quoted(s.name) + '!') + name(r1, c1) + (one ? '' : ':' + name(r2, c2)), s, a: { r1, c1, r2, c2 } });
  }
  return out;
}
/** A formula with names of tables as one with plain ranges. */
function untabled(book, text, own, r, c) { if (!text.includes('[')) return text; let out = '', at = 0; for (const x of tableRefs(book, text, own, r, c)) { out += text.slice(at, x.from) + x.text; at = x.to; } return out + text.slice(at); }
/** And back, for showing it: a fixed range that is a whole column of a table gets its name. */
function tabled(book, text, own, r, c) {
  if (!book.sheets.some((s) => s.things.tables.size)) return text;
  const esc = (t) => t.replace(/[[\]#@']/g, "'$&");
  return text.replace(/"(?:[^"]|"")*"|('(?:[^']|'')*'!|[\w.\u0080-\uffff]+!)?\$([A-Z]{1,3})\$(\d+):\$([A-Z]{1,3})\$(\d+)/g, (m, sh, c1, r1, c2, r2) => {
    if (!c1) return m;
    const s = sh ? book.sheetNamed(sh.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'")) : own; if (!s) return m;
    const a = { r1: r1 - 1, r2: r2 - 1, c1: Sheets.colIndex(c1), c2: Sheets.colIndex(c2) };
    for (const x of s.things.tables.values()) { if (!x.on[0] || x.bare || typeof x.name !== 'string') continue; const b = body(x), h = heads(book, s, x); if (a.r1 !== b.r1 || a.r2 !== b.r2 || a.c1 < b.c1 || a.c2 > b.c2) continue; const n = (k) => h[k - b.c1]; if (!n(a.c1) || !n(a.c2) || h.some((t, i) => h.findIndex((y) => lower(y) === lower(t)) !== i)) return m; return a.c1 === b.c1 && a.c2 === b.c2 && a.c1 !== a.c2 ? `${x.name}[]` : a.c1 === a.c2 ? `${x.name}[${esc(n(a.c1))}]` : `${x.name}[[${esc(n(a.c1))}]:[${esc(n(a.c2))}]]`; }
    return m;
  });
}
const TABLES = { green: ['#11604f', '#eef6f3'], grey: ['#434343', '#f5f5f5'], blue: ['#2456a6', '#eff4fc'], purple: ['#5b3fa0', '#f4f1fb'], orange: ['#8a4b00', '#fdf4ea'], plain: ['', ''] };
/** What a table adds to the look of a cell. */
function tableLook(x, r, c) {
  const a = x.on[0], [main, soft] = TABLES[x.look] || TABLES.green;
  if (r === a.r1 && !x.bare) return main ? { bold: true, fill: main, color: '#ffffff' } : { bold: true, bottom: 'medium #434343' };
  if (x.total && r === a.r2) return { bold: true, top: `thin ${main || '#434343'}` };
  return x.band === false ? null : (r - a.r1) % 2 === (x.bare ? 1 : 0) ? (soft ? { fill: soft } : { fill: '#f7f7f7' }) : null;
}
/** Everything that changes the look of a cell besides its own style: the table it is in and the rules. */
function over(book, s, r, c) {
  const t = s.things.tables.size ? tableAt(s, r, c) : null, u = ruled(book, s, r, c);
  return t || u ? { table: t && tableLook(t[1], r, c), rule: u } : null;
}

const guardAt = (s, a) => { for (const [id, x] of s.things.guards) if (x.on.some((b) => b.r1 <= a.r2 && b.r2 >= a.r1 && b.c1 <= a.c2 && b.c2 >= a.c1)) return [id, x]; return null; };
/** The comments of a sheet that still have their cell, as [id, comment, row, column]. */
function talks(s) { const out = []; for (const [id, x] of s.things.talks) { const [c, r] = x.cell.split(',').map((k, i) => Sheets.readName(k, i ? ROWS : COLS)), p = s.R.pos(r), q = s.C.pos(c); if (p >= 0 && q >= 0) out.push([id, x, p, q]); } return out.sort((a, b) => a[2] - b[2] || a[3] - b[3] || (a[1].when < b[1].when ? -1 : 1)); }
const replies = (x) => Object.entries(x).filter(([k, v]) => k[0] === '+' && Array.isArray(v) && v.length >= 3).map(([k, v]) => [k, ...v.map(String)]).sort((a, b) => (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : a[0] < b[0] ? -1 : 1));

/** An area without others. */
function without(a, others) {
  let l = [a];
  for (const b of others) l = l.flatMap((x) => { if (b.r1 > x.r2 || b.r2 < x.r1 || b.c1 > x.c2 || b.c2 < x.c1) return [x]; const r1 = Math.max(x.r1, b.r1), r2 = Math.min(x.r2, b.r2); return [x.r1 < b.r1 && { ...x, r2: b.r1 - 1 }, x.r2 > b.r2 && { ...x, r1: b.r2 + 1 }, x.c1 < b.c1 && { r1, r2, c1: x.c1, c2: b.c1 - 1 }, x.c2 > b.c2 && { r1, r2, c1: b.c2 + 1, c2: x.c2 }].filter(Boolean); });
  return l;
}

// ---- numbers for charts ------------------------------------------------------------------------------------------------------------------

/** Round steps that cover the numbers, with nothing at the bottom unless there is a good reason. */
function scale(lo, hi, n, { min, max, log } = {}) {
  if (log && lo > 0) { let a = Math.floor(Math.log10(lo) + 1e-9), b = Math.ceil(Math.log10(hi) - 1e-9); if (a === b) b++; const every = Math.ceil((b - a) / Math.max(1, n)), at = []; for (let i = a; i <= b; i += every) at.push(10 ** i); return { a: 10 ** a, b: 10 ** b, at, step: 10 ** a, to: (v) => (v > 0 ? (Math.log10(v) - a) / (b - a) : 0) }; }
  if (typeof min === 'number') lo = min;
  if (typeof max === 'number') hi = max;
  if (!(hi > lo)) { if (lo === 0) hi = 1; else if (lo > 0 && typeof min !== 'number') lo = 0; else if (typeof max !== 'number') hi = lo < 0 ? 0 : lo + 1; else lo = hi - 1; }
  if (typeof min !== 'number' && lo > 0 && lo < hi * 0.75) lo = 0;
  if (typeof max !== 'number' && hi < 0 && hi > lo * 0.75) hi = 0;
  const raw = (hi - lo) / Math.max(1, n), p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw * 0.999);
  const a = typeof min === 'number' ? min : Math.floor(lo / step + 1e-9) * step, b = typeof max === 'number' ? max : Math.ceil(hi / step - 1e-9) * step, at = [];
  for (let v = Math.ceil(a / step - 1e-9) * step, i = 0; v <= b + step * 1e-6 && i < 200; v += step, i++) at.push(Sheets.fifteen(v));
  return { a, b, at, step, to: (v) => (v - a) / (b - a) };
}
/** Boxes of equal width with the number of values in each. */
function spread(l, bins) {
  const s = Float64Array.from(l).sort(), lo = s[0], hi = s[s.length - 1], q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))], w = (2 * (q(0.75) - q(0.25))) / Math.cbrt(s.length), n = bins || Math.max(Math.ceil(Math.log2(s.length) + 1), Math.min(40, w > 0 ? Math.ceil((hi - lo) / w) : Math.ceil(Math.log2(s.length) + 1)));
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = lo === hi || !(raw > 0) ? 1 : Sheets.fifteen([1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw * 0.999)), a = Math.floor(lo / step + 1e-9) * step, count = Math.max(1, Math.floor((hi - a) / step + 1e-9) + 1), out = Array(count).fill(0);
  for (const v of s) out[Math.min(count - 1, Math.floor((v - a) / step + 1e-9))]++;
  return { a, step, out };
}


Sheets.plainText = (v) => { const t = Sheets.toText(v); return isErr(t) ? (isErr(v) ? v.code : '') : t; };
Object.assign(Sheets, { RULES, RULE_OPS: OPS, RULE_TEXTS: TEXTS, RULE_DATES: DATES, SCALES, ICONS, CHECKS, TABLES, ruled, ruleList, ruleSay, checkAt, choices, checked, checkAll, tableAt, tableBody: body, tableHeads: heads, tableNamed, tableRefs, untabled, tabled, tableLook, over, guardAt, talks, replies, everyCell: every, mixColour: mix, chartScale: scale, histogram: spread, without });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
