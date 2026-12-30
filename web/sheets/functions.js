// The functions people use most: sums, logic, text, looking things up, dates, and those that give back many cells.
// Statistics and engineering are in science.js, and interest and loans in money.js. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./calc.js') : globalThis.Sheets;
const { E, Err, Arr, Ref, Areas, Fn, def, alias, isErr, toNum, toText, toBool, toArr, deref, each, numbersIn, compare, need, power, round, fifteen, plain, lower, readNumber, show, toSerial, fromSerial, clock, LAST_DAY, ROWS, COLS, MOST, LONG } = Sheets;

const fail = (e) => { throw e; };
const sum = (a) => { let s = 0; for (const x of a) s += x; return s; };
const mean = (a) => (a.length ? sum(a) / a.length : fail(E.DIV));
const flat = (lists) => (lists.length === 1 ? lists[0] : [].concat(...lists));
const isMany = (v) => v instanceof Ref || v instanceof Arr || v instanceof Areas;
const column = (list) => (list.length ? new Arr(list.length, 1, list) : E.CALC);

// ---- sums -----------------------------------------------------------------------------------------------------------

/** What SUM, COUNT, AVERAGE, MIN and MAX have in common. A range that only grows by a row is not added up from the start again. */
function totals(X, args) {
  let s = 0, n = 0, least = Infinity, most = -Infinity;
  for (const v of args) {
    if (v instanceof Ref) { const t = X.book.totals(v); if (t.err) throw t.err; s += t.s; n += t.n; if (t.least < least) least = t.least; if (t.most > most) most = t.most; } else if (v !== undefined) { if (isErr(v)) throw v; for (const x of numbersIn(X, v)) { s += x; n++; if (x < least) least = x; if (x > most) most = x; } }
  }
  return { s, n, least, most };
}
def('SUM', '!(a)', 'number, …', 'Adds numbers.', (X, ...a) => totals(X, a).s);
def('AVERAGE', '!(a)', 'number, …', 'The average of the numbers.', (X, ...a) => { const t = totals(X, a); return t.n ? t.s / t.n : E.DIV; });
def('MIN', '!(a)', 'number, …', 'The smallest number.', (X, ...a) => { const t = totals(X, a); return t.n ? t.least : 0; });
def('MAX', '!(a)', 'number, …', 'The largest number.', (X, ...a) => { const t = totals(X, a); return t.n ? t.most : 0; });
def('COUNT', '!(a)', 'value, …', 'Counts the cells that contain numbers.', (X, ...a) => { let n = 0; for (const v of a) if (isMany(v)) each(X, v, (x) => { if (typeof x === 'number') n++; }); else if (v !== undefined && !isErr(toNum(v))) n++; return n; });
def('COUNTA', '!(a)', 'value, …', 'Counts the cells that aren’t empty.', (X, ...a) => { let n = 0; for (const v of a) if (v instanceof Arr) n += v.d.length; else if (isMany(v)) each(X, v, () => n++); else n++; return n; });
def('COUNTBLANK', '!r', 'range', 'Counts the empty cells.', (X, v) => { if (v instanceof Areas) return E.VALUE; let n = v.h * v.w; each(X, v, (x) => { if (x !== '') n--; }); return n; });
def('PRODUCT', '(l)', 'number, …', 'Multiplies numbers.', (...a) => { const l = flat(a); return l.length ? l.reduce((p, x) => p * x, 1) : 0; });
def('SUMSQ', '(l)', 'number, …', 'The sum of the squares.', (...a) => flat(a).reduce((p, x) => p + x * x, 0));
def('SUMPRODUCT', '(m)', 'array, …', 'Multiplies matching values in the arrays and adds the results.', (...a) => {
  const { h, w } = a[0];
  let s = 0;
  for (const x of a) if (x.h !== h || x.w !== w) return E.VALUE;
  for (let i = 0; i < h * w; i++) { let p = 1; for (const x of a) { const v = x.d[i]; if (isErr(v)) return v; p *= typeof v === 'number' ? v : 0; } s += p; }
  return s;
});
const pairs = (f) => (a, b) => { if (a.h !== b.h || a.w !== b.w) return E.NA; let s = 0; for (let i = 0; i < a.d.length; i++) { const x = a.d[i], y = b.d[i]; if (isErr(x)) return x; if (isErr(y)) return y; if (typeof x === 'number' && typeof y === 'number') s += f(x, y); } return s; };
def('SUMX2MY2', 'mm', 'x, y', 'The sum of x² − y².', pairs((x, y) => x * x - y * y));
def('SUMX2PY2', 'mm', 'x, y', 'The sum of x² + y².', pairs((x, y) => x * x + y * y));
def('SUMXMY2', 'mm', 'x, y', 'The sum of (x − y)².', pairs((x, y) => (x - y) ** 2));

// AVERAGEA and the like count text as 0 and TRUE as 1 when they are in cells.
const loose = (X, a) => { const out = []; for (const v of a) if (isMany(v)) each(X, v, (x) => { if (isErr(x)) throw x; if (x !== null) out.push(typeof x === 'number' ? x : x === true ? 1 : 0); }); else if (v !== undefined) { const n = toNum(v); if (isErr(n)) throw n; out.push(n); } return out; };
Sheets.loose = loose;
def('AVERAGEA', '!(a)', 'value, …', 'The average, counting text as 0.', (X, ...a) => mean(loose(X, a)));
def('MINA', '!(a)', 'value, …', 'The smallest value, counting text as 0.', (X, ...a) => { const l = loose(X, a); return l.length ? l.reduce((x, y) => Math.min(x, y)) : 0; });
def('MAXA', '!(a)', 'value, …', 'The largest value, counting text as 0.', (X, ...a) => { const l = loose(X, a); return l.length ? l.reduce((x, y) => Math.max(x, y)) : 0; });

// ---- sums with conditions ---------------------------------------------------------------------------------------------------

/** Compares with * and ? in the pattern and ~ in front of real ones. Never goes back more than once, so no pattern can take forever. */
function wild(pattern) {
  const g = pieces(pattern);
  return (v) => typeof v === 'string' && g.at(lower(v), 0, true) === 0;
}
/** A pattern as the pieces between its stars. The first place where a piece fits is always good enough, so this never has to go back,
 *  and no pattern can make it take forever. `at` gives where the pattern is found from `from` on, or −1. */
function pieces(pattern) {
  const list = [[]];
  for (const m of lower(pattern).matchAll(/~([*?~])|([^])/g)) if (m[1]) list[list.length - 1].push(m[1]); else if (m[2] === '*') list.push([]); else list[list.length - 1].push(m[2] === '?' ? null : m[2]);
  const plain = list.map((l) => (l.includes(null) ? null : l.join('')));
  const fits = (s, l, i) => { if (i + l.length > s.length) return false; for (let k = 0; k < l.length; k++) if (l[k] !== null && l[k] !== s[i + k]) return false; return true; };
  const next = (s, n, i) => { if (plain[n] !== null) return s.indexOf(plain[n], i); for (const e = s.length - list[n].length; i <= e; i++) if (fits(s, list[n], i)) return i; return -1; };
  const at = (s, from, whole) => {
    const last = list.length - 1;
    if (whole && last === 0) return s.length === list[0].length && fits(s, list[0], 0) ? 0 : -1;
    const start = whole ? (fits(s, list[0], 0) ? 0 : -1) : next(s, 0, from);
    if (start < 0) return -1;
    let i = start + list[0].length;
    for (let n = 1; n <= last; n++) {
      if (whole && n === last) { const e = s.length - list[n].length; return e >= i && fits(s, list[n], e) ? start : -1; }
      i = next(s, n, i);
      if (i < 0) return -1;
      i += list[n].length;
    }
    return start;
  };
  return { at };
}
const isWild = (s) => /[*?~]/.test(s);
/** A condition such as ">5" or "a*". `exact` is set if it asks for one value, which can be looked up in an index. */
function condition(c) {
  if (c === null) c = 0;
  if (typeof c !== 'string') return Object.assign((v) => v === c || (typeof c === 'number' && typeof v === 'string' && readNumber(v)?.v === c), { exact: c });
  const m = /^(<=|>=|<>|<|>|=)?([^]*)$/.exec(c), op = m[1], s = m[2];
  if (s === '') {
    if (op === '=') return Object.assign((v) => v === null, { blank: true });
    if (op === '<>') return (v) => v !== null;
    if (op) return () => false;
    return Object.assign((v) => v === null || v === '', { blank: true });
  }
  const n = readNumber(s), e = Sheets.ERRORS.get(s.toUpperCase()), x = n ? n.v : /^true$/i.test(s) ? true : /^false$/i.test(s) ? false : e || null;
  if (!op || op === '=') {
    if (x !== null) return condition(x);
    if (!isWild(s)) { const low = lower(s); return Object.assign((v) => typeof v === 'string' && lower(v) === low, { exact: s }); }
    const w = wild(s);
    return (v) => typeof v === 'string' && w(v);
  }
  if (op === '<>') { const is = condition('=' + s); return Object.assign((v) => !is(v), { blank: true }); }
  const good = { '<': (k) => k < 0, '>': (k) => k > 0, '<=': (k) => k <= 0, '>=': (k) => k >= 0 }[op];
  if (x === null) return (v) => typeof v === 'string' && good(Sheets.textOrder(v, s));
  return (v) => typeof v === typeof x && !isErr(v) && good(typeof v === 'number' ? v - x : v - x);
}
/** Places in the ranges where every condition holds, counted along the rows. */
function matching(X, list) {
  const first = list[0], h = first.h, w = first.w;
  if (!(first instanceof Ref)) throw E.VALUE;
  for (let i = 0; i < list.length; i += 2) if (!(list[i] instanceof Ref) || list[i].h !== h || list[i].w !== w) throw E.VALUE;
  const all = [];
  for (let i = 0; i < list.length; i += 2) all.push([list[i], condition(list[i + 1])]);
  // Start with a condition that asks for one value, as an index knows where that is.
  const start = Math.max(0, all.findIndex(([, is]) => 'exact' in is)), [ref, is] = all.splice(start, 1)[0];
  let hits = 'exact' in is ? X.book.find(ref, is.exact) : null;
  if (!hits) {
    hits = [];
    if (is.blank) { const end = Math.min(h, lastRow(X, [ref, ...all.map((a) => a[0])])); X.book.spend(end * w); for (let r = 0, i = 0; r < end; r++) for (let c = 0; c < w; c++, i++) if (is(X.book.read(ref.sheet, ref.r1 + r, ref.c1 + c))) hits.push(i); hits.rest = (h - end) * w; } else each(X, ref, (v, r, c) => { if (is(v)) hits.push(r * w + c); });
  }
  for (const [a, ok] of all) { const rest = ok.blank ? hits.rest : 0; hits = hits.filter((i) => ok(X.book.read(a.sheet, a.r1 + Math.floor(i / w), a.c1 + i % w))); hits.rest = rest; }
  return hits;
}
const lastRow = (X, refs) => Math.max(...refs.map((r) => Math.min(r.h, r.sheet.rows.length - r.r1)), 0);
const inside = (X, ref, i, w) => { const r = ref.r1 + Math.floor(i / w), c = ref.c1 + i % w; return r < ROWS && c < COLS ? X.book.read(ref.sheet, r, c) : null; };
const picked = (X, ref, hits, w) => { const out = []; for (const i of hits) { const v = inside(X, ref, i, w); if (isErr(v)) throw v; if (typeof v === 'number') out.push(v); } return out; };
def('COUNTIF', '!rv', 'range, condition', 'Counts the cells that match a condition, such as ">5" or "a*".', (X, a, c) => { const m = matching(X, [a, c]); return m.length + (m.rest || 0); });
def('COUNTIFS', '!rv(rv)', 'range, condition, …', 'Counts the rows that match all conditions.', (X, ...l) => { const m = matching(X, l); return m.length + (m.rest || 0); });
def('SUMIF', '!rv/r', 'range, condition, [sum range]', 'Adds the cells that match a condition.', (X, a, c, s) => sum(picked(X, s || a, matching(X, [a, c]), a.w)));
def('SUMIFS', '!rrv(rv)', 'sum range, range, condition, …', 'Adds the cells that match all conditions.', (X, s, ...l) => { sameSize(s, l[0]); return sum(picked(X, s, matching(X, l), s.w)); });
def('AVERAGEIF', '!rv/r', 'range, condition, [average range]', 'The average of the cells that match a condition.', (X, a, c, s) => mean(picked(X, s || a, matching(X, [a, c]), a.w)));
def('AVERAGEIFS', '!rrv(rv)', 'average range, range, condition, …', 'The average of the cells that match all conditions.', (X, s, ...l) => { sameSize(s, l[0]); return mean(picked(X, s, matching(X, l), s.w)); });
def('MINIFS', '!rrv(rv)', 'min range, range, condition, …', 'The smallest value that matches all conditions.', (X, s, ...l) => { sameSize(s, l[0]); const p = picked(X, s, matching(X, l), s.w); return p.length ? p.reduce((a, b) => Math.min(a, b)) : 0; });
def('MAXIFS', '!rrv(rv)', 'max range, range, condition, …', 'The largest value that matches all conditions.', (X, s, ...l) => { sameSize(s, l[0]); const p = picked(X, s, matching(X, l), s.w); return p.length ? p.reduce((a, b) => Math.max(a, b)) : 0; });
function sameSize(a, b) { if (a.h !== b.h || a.w !== b.w) throw E.VALUE; }
function FUNCTION(n) { return Sheets.FUNCTIONS.get(n); }

// SUBTOTAL leaves out other subtotals and the rows a filter has hidden.
const KINDS = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV.S', 8: 'STDEV.P', 9: 'SUM', 10: 'VAR.S', 11: 'VAR.P', 12: 'MEDIAN', 13: 'MODE.SNGL', 14: 'LARGE', 15: 'SMALL', 16: 'PERCENTILE.INC', 17: 'QUARTILE.INC', 18: 'PERCENTILE.EXC', 19: 'QUARTILE.EXC' };
function seen(X, refs, { hidden, errors, nested }) {
  const out = [];
  for (const ref of refs) {
    if (!(ref instanceof Ref)) { if (ref instanceof Areas) out.push(...seen(X, ref.list, { hidden, errors, nested })); else if (ref instanceof Arr) out.push(...ref.d.filter((v) => !errors || !isErr(v))); else throw E.VALUE; continue; }
    const { sheet } = ref;
    each(X, ref, (v, r, c) => {
      const h = sheet.hidden(ref.r1 + r);
      if (h === 2 || (h === 1 && hidden)) return;
      if (nested && sheet.rows[ref.r1 + r].cells[ref.c1 + c].f?.parts.some((p) => typeof p === 'string' && /\b(SUBTOTAL|AGGREGATE)\s*\(/.test(p))) return;
      if (isErr(v) && errors) return;
      out.push(v);
    });
  }
  return out;
}
function run(X, name, list, k) {
  const f = FUNCTION(name), a = new Arr(list.length || 1, 1, list.length ? list : [null]);
  if (name === 'COUNTA') return list.length;
  return f.own ? f.does(X, a) : k === undefined ? f.does(numbersIn(X, a)) : f.does(numbersIn(X, a), k);
}
def('SUBTOTAL', '!ir(r)', 'kind, range, …', 'A sum (9), average (1), count (2) or other total that skips other subtotals and filtered rows.', (X, k, ...refs) => { const n = k > 100 ? k - 100 : k; need(n >= 1 && n <= 11, E.VALUE); return run(X, KINDS[n], seen(X, refs, { hidden: k > 100, errors: false, nested: true })); }, { sees: true });
def('AGGREGATE', '!iia(a)', 'kind, what to ignore, range, …', 'Like SUBTOTAL, but can also ignore errors.', (X, k, o, ...refs) => {
  need(k >= 1 && k <= 19 && o >= 0 && o <= 7, E.VALUE);
  let n;
  if (k >= 14) { n = toNum(deref(X, refs[1])); if (refs.length !== 2) return E.VALUE; if (isErr(n)) return n; refs = [refs[0]]; }
  return run(X, KINDS[k], seen(X, refs, { hidden: o === 1 || o === 3 || o === 5 || o === 7, errors: o === 2 || o === 3 || o === 6 || o === 7, nested: o < 4 }), n);
}, { sees: true });

// ---- numbers ---------------------------------------------------------------------------------------------------------------

const f1 = (name, what, does) => def(name, 'n', 'number', what, does);
f1('ABS', 'The absolute value.', Math.abs);
f1('SIGN', 'The sign of a number: 1, 0 or −1.', Math.sign);
f1('INT', 'Rounds down to a whole number.', (x) => Math.floor(fifteen(x)));
f1('SQRT', 'The square root.', (x) => (x < 0 ? E.NUM : Math.sqrt(x)));
f1('SQRTPI', 'The square root of a number times π.', (x) => (x < 0 ? E.NUM : Math.sqrt(x * Math.PI)));
f1('EXP', 'e raised to a power.', Math.exp);
f1('LN', 'The natural logarithm.', (x) => (x <= 0 ? E.NUM : Math.log(x)));
f1('LOG10', 'The logarithm to base 10.', (x) => (x <= 0 ? E.NUM : Math.log10(x)));
def('LOG', 'n/n', 'number, [base]', 'The logarithm of a number. The base is 10 unless you set one.', (x, b = 10) => (x <= 0 || b <= 0 ? E.NUM : b === 1 ? E.DIV : b === 10 ? Math.log10(x) : b === 2 ? Math.log2(x) : Math.log(x) / Math.log(b)));
def('PI', '', '', 'The number π, 3.14159265358979.', () => Math.PI);
def('POWER', 'nn', 'number, power', 'Raises a number to a power.', power);
const angle = (f) => (x) => (Math.abs(x) >= 2 ** 27 ? E.NUM : f(x));
f1('SIN', 'The sine of an angle in radians.', angle(Math.sin)); f1('COS', 'The cosine of an angle in radians.', angle(Math.cos)); f1('TAN', 'The tangent of an angle in radians.', angle(Math.tan));
f1('COT', 'The cotangent of an angle in radians.', angle((x) => (x === 0 ? E.DIV : 1 / Math.tan(x)))); f1('SEC', 'The secant of an angle in radians.', angle((x) => 1 / Math.cos(x))); f1('CSC', 'The cosecant of an angle in radians.', angle((x) => (x === 0 ? E.DIV : 1 / Math.sin(x))));
f1('ASIN', 'The arcsine, in radians.', Math.asin); f1('ACOS', 'The arccosine, in radians.', Math.acos); f1('ATAN', 'The arctangent, in radians.', Math.atan); f1('ACOT', 'The arccotangent, in radians.', (x) => Math.PI / 2 - Math.atan(x));
def('ATAN2', 'nn', 'x, y', 'The angle from the x-axis to a point, in radians.', (x, y) => (x === 0 && y === 0 ? E.DIV : Math.atan2(y, x)));
f1('SINH', 'The hyperbolic sine.', Math.sinh); f1('COSH', 'The hyperbolic cosine.', Math.cosh); f1('TANH', 'The hyperbolic tangent.', Math.tanh);
f1('COTH', 'The hyperbolic cotangent.', (x) => (x === 0 ? E.DIV : 1 / Math.tanh(x))); f1('SECH', 'The hyperbolic secant.', (x) => 1 / Math.cosh(x)); f1('CSCH', 'The hyperbolic cosecant.', (x) => (x === 0 ? E.DIV : 1 / Math.sinh(x)));
f1('ASINH', 'The inverse hyperbolic sine.', Math.asinh); f1('ACOSH', 'The inverse hyperbolic cosine.', Math.acosh); f1('ATANH', 'The inverse hyperbolic tangent.', Math.atanh); f1('ACOTH', 'The inverse hyperbolic cotangent.', (x) => (Math.abs(x) <= 1 ? E.NUM : Math.log((x + 1) / (x - 1)) / 2));
f1('DEGREES', 'Converts radians to degrees.', (x) => x * 180 / Math.PI); f1('RADIANS', 'Converts degrees to radians.', (x) => x * Math.PI / 180);
def('ROUND', 'ni', 'number, digits', 'Rounds to a number of decimal places.', round);
const cut = (x, n, up) => { if (x === 0) return 0; const a = Math.abs(x), r = round(a, n), step = 10 ** -n; const v = up ? (r < a && fifteen(r) !== fifteen(a) ? round(r + step, n) : r) : (r > a && fifteen(r) !== fifteen(a) ? round(r - step, n) : r); return Math.sign(x) * v; };
def('ROUNDUP', 'ni', 'number, digits', 'Rounds away from zero.', (x, n) => cut(x, n, true));
def('ROUNDDOWN', 'ni', 'number, digits', 'Rounds towards zero.', (x, n) => cut(x, n, false));
def('TRUNC', 'n/i', 'number, [digits]', 'Removes the decimals without rounding.', (x, n = 0) => cut(x, n, false));
def('MOD', 'nn', 'number, divisor', 'The remainder of a division.', (x, d) => { if (d === 0) return E.DIV; if (Math.abs(x / d) > 1e13) return E.NUM; const r = x - d * Math.floor(fifteen(x / d)); return Math.abs(r) < 1e-15 * Math.abs(x) ? 0 : r; });
def('QUOTIENT', 'nn', 'number, divisor', 'A division without the remainder.', (x, d) => (d === 0 ? E.DIV : Math.trunc(fifteen(x / d))));
const steps = (x, s, how) => fifteen(how(fifteen(x / s)) * s);
def('MROUND', 'nn', 'number, multiple', 'Rounds to the nearest multiple.', (x, m) => (m === 0 || x === 0 ? 0 : x * m < 0 ? E.NUM : steps(x, m, (q) => Math.floor(q + 0.5))));
def('CEILING', 'nn', 'number, multiple', 'Rounds up to a multiple.', (x, s) => (s === 0 || x === 0 ? 0 : x > 0 && s < 0 ? E.NUM : steps(x, s, Math.ceil)));
def('FLOOR', 'nn', 'number, multiple', 'Rounds down to a multiple.', (x, s) => (x === 0 ? 0 : s === 0 ? E.DIV : x > 0 && s < 0 ? E.NUM : steps(x, s, Math.floor)));
def('CEILING.MATH', 'n/nn', 'number, [multiple], [mode]', 'Rounds up to a multiple.', (x, s = x < 0 ? -1 : 1, m = 0) => { s = Math.abs(s); return s === 0 ? 0 : x < 0 && m ? -steps(-x, s, Math.ceil) : steps(x, s, Math.ceil); });
def('FLOOR.MATH', 'n/nn', 'number, [multiple], [mode]', 'Rounds down to a multiple.', (x, s = 1, m = 0) => { s = Math.abs(s); return s === 0 ? 0 : x < 0 && m ? -steps(-x, s, Math.floor) : steps(x, s, Math.floor); });
def('CEILING.PRECISE', 'n/n', 'number, [multiple]', 'Rounds up to a multiple.', (x, s = 1) => (s === 0 ? 0 : steps(x, Math.abs(s), Math.ceil))); alias('ISO.CEILING', 'CEILING.PRECISE');
def('FLOOR.PRECISE', 'n/n', 'number, [multiple]', 'Rounds down to a multiple.', (x, s = 1) => (s === 0 ? 0 : steps(x, Math.abs(s), Math.floor)));
f1('EVEN', 'Rounds up to the nearest even number, away from zero.', (x) => Math.sign(x) * Math.ceil(fifteen(Math.abs(x)) / 2) * 2);
f1('ODD', 'Rounds up to the nearest odd number, away from zero.', (x) => { const a = Math.ceil(fifteen(Math.abs(x))); return (x < 0 ? -1 : 1) * (a % 2 ? a : a + 1); });
f1('ISEVEN', 'TRUE if the number is even.', (x) => Math.trunc(Math.abs(x)) % 2 === 0); f1('ISODD', 'TRUE if the number is odd.', (x) => Math.trunc(Math.abs(x)) % 2 === 1);
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
const wholes = (lists) => flat(lists).map((x) => { x = Math.trunc(x); need(x >= 0 && x < 2 ** 53); return x; });
def('GCD', '(l)', 'number, …', 'The greatest common divisor.', (...a) => wholes(a).reduce(gcd, 0));
def('LCM', '(l)', 'number, …', 'The least common multiple.', (...a) => { const l = wholes(a), v = l.includes(0) ? 0 : l.reduce((x, y) => x / gcd(x, y) * y, 1); return v >= 2 ** 53 ? E.NUM : v; });
const fact = (n) => { let p = 1; for (let i = 2; i <= n; i++) p *= i; return p; };
f1('FACT', 'The factorial of a number.', (x) => (x < 0 || x >= 171 ? E.NUM : fact(Math.trunc(x))));
f1('FACTDOUBLE', 'The double factorial of a number.', (x) => { x = Math.trunc(x); if (x < -1 || x > 300) return E.NUM; let p = 1; for (let i = x; i > 1; i -= 2) p *= i; return p; });
function choose(n, k) { if (k > n - k) k = n - k; let p = 1; for (let i = 1; i <= k; i++) { p = p * (n - k + i) / i; if (p === Infinity) return p; } return p < 1e15 ? Math.round(p) : p; }
Sheets.choose = choose;
def('COMBIN', 'ii', 'number, number chosen', 'The number of combinations.', (n, k) => (n < 0 || k < 0 || k > n ? E.NUM : choose(n, k)));
def('COMBINA', 'ii', 'number, number chosen', 'The number of combinations with repetition.', (n, k) => (n < 0 || k < 0 || (n === 0 && k > 0) ? E.NUM : k === 0 ? 1 : choose(n + k - 1, k)));
def('PERMUT', 'ii', 'number, number chosen', 'The number of permutations.', (n, k) => { if (n < 0 || k < 0 || k > n) return E.NUM; let p = 1; for (let i = 0; i < k && p !== Infinity; i++) p *= n - i; return p; });
def('PERMUTATIONA', 'ii', 'number, number chosen', 'The number of permutations with repetition.', (n, k) => (n < 0 || k < 0 ? E.NUM : n ** k));
def('MULTINOMIAL', '(l)', 'number, …', 'The factorial of the sum divided by the product of the factorials.', (...a) => { let n = 0, p = 1; for (const x of wholes(a)) { n += x; p *= choose(n, x); } return p; });
def('SERIESSUM', 'nnnl', 'x, first power, step, coefficients', 'The sum of a power series.', (x, n, m, a) => a.reduce((s, k, i) => s + k * power(x, n + i * m), 0));
const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
def('ROMAN', 'i', 'number', 'Converts a number to Roman numerals.', (n) => { if (n < 0 || n > 3999) return E.VALUE; let s = ''; for (const [v, l] of ROMAN) while (n >= v) { s += l; n -= v; } return s; });
def('ARABIC', 't', 'text', 'Converts Roman numerals to a number.', (s) => { s = s.trim().toUpperCase(); const neg = s[0] === '-'; if (neg) s = s.slice(1); if (!/^[MDCLXVI]*$/.test(s) || s.length > 255) return E.VALUE; const v = { M: 1000, D: 500, C: 100, L: 50, X: 10, V: 5, I: 1 }; let n = 0; for (let i = 0; i < s.length; i++) n += v[s[i]] < (v[s[i + 1]] || 0) ? -v[s[i]] : v[s[i]]; return neg ? -n : n; });
def('BASE', 'ni/i', 'number, base, [length]', 'Converts a number to text in another base.', (x, b, n = 0) => (x < 0 || x >= 2 ** 53 || b < 2 || b > 36 || n < 0 || n > 255 ? E.NUM : Math.trunc(x).toString(b).toUpperCase().padStart(n, '0')));
def('DECIMAL', 'ti', 'text, base', 'Converts text in another base to a number.', (s, b) => { s = s.trim().toUpperCase(); if (b < 2 || b > 36 || s.length > 255) return E.NUM; let n = 0; for (const c of s) { const d = parseInt(c, 36); if (!(d < b)) return E.NUM; n = n * b + d; } return n; });
def('RAND', '', '', 'A random number between 0 and 1.', () => Math.random(), { volatile: true });
const dice = (a, b) => { a = Math.ceil(a); b = Math.floor(b); return a > b ? E.NUM : a + Math.floor(Math.random() * (b - a + 1)); };
def('RANDBETWEEN', 'nn', 'lowest, highest', 'A random whole number between two numbers.', dice, { volatile: true });
def('RANDARRAY', '!/iinnb', '[rows], [columns], [lowest], [highest], [whole]', 'An array of random numbers.', (X, h = 1, w = 1, a = 0, b = 1, whole = false) => { size(X, h, w); need(a <= b, E.VALUE); if (whole) need(Number.isInteger(a) && Number.isInteger(b), E.VALUE); return new Arr(h, w, Array.from({ length: h * w }, () => (whole ? dice(a, b) : a + Math.random() * (b - a)))); }, { volatile: true });

const numeric = (m) => { for (const x of m.d) if (typeof x !== 'number') throw E.VALUE; return m; };
Sheets.numeric = numeric;
def('MMULT', '!mm', 'array, array', 'Multiplies two matrices.', (X, a, b) => { numeric(a); numeric(b); if (a.w !== b.h) return E.VALUE; X.book.spend(a.h * a.w * b.w); const d = []; for (let i = 0; i < a.h; i++) for (let j = 0; j < b.w; j++) { let s = 0; for (let k = 0; k < a.w; k++) s += a.at(i, k) * b.at(k, j); d.push(s); } return new Arr(a.h, b.w, d); });
/** Turns a square matrix into its inverse by Gauss and Jordan, and gives the determinant too. */
function invert(X, m) {
  numeric(m); need(m.h === m.w, E.VALUE);
  const n = m.h, a = m.rows(), b = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +(i === j)));
  let det = 1;
  X.book.spend(n * n * n);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    if (Math.abs(a[p][i]) < 1e-300) return { det: 0, b: null };
    if (p !== i) { [a[p], a[i]] = [a[i], a[p]]; [b[p], b[i]] = [b[i], b[p]]; det = -det; }
    const x = a[i][i]; det *= x;
    for (let j = 0; j < n; j++) { a[i][j] /= x; b[i][j] /= x; }
    for (let r = 0; r < n; r++) if (r !== i && a[r][i]) { const y = a[r][i]; for (let j = 0; j < n; j++) { a[r][j] -= y * a[i][j]; b[r][j] -= y * b[i][j]; } }
  }
  return { det, b };
}
Sheets.invert = invert;
def('MINVERSE', '!m', 'array', 'The inverse of a square matrix.', (X, m) => { const { det, b } = invert(X, m), most = m.d.reduce((a, x) => Math.max(a, Math.abs(x)), 0); return !b || Math.abs(det) < 1e-15 * most ** m.h ? E.NUM : Arr.of(b); });
def('MDETERM', '!m', 'array', 'The determinant of a square matrix.', (X, m) => { const { det } = invert(X, m), r = Math.round(det); return m.d.every(Number.isInteger) && Math.abs(det - r) < 1e-9 * Math.max(1, Math.abs(det)) ? r : det; });
def('MUNIT', '!i', 'size', 'The identity matrix.', (X, n) => { size(X, n, n); return new Arr(n, n, Array.from({ length: n * n }, (_, i) => +(i % (n + 1) === 0))); });

// ---- logic ------------------------------------------------------------------------------------------------------------------

const truths = (X, a) => { const out = []; for (const v of a) if (isMany(v)) each(X, v, (x) => { if (isErr(x)) throw x; if (typeof x === 'boolean') out.push(x); else if (typeof x === 'number') out.push(x !== 0); }); else if (v !== undefined) { const b = toBool(v); if (isErr(b)) throw b; out.push(b); } need(out.length, E.VALUE); return out; };
def('AND', '!(a)', 'condition, …', 'TRUE if all conditions are true.', (X, ...a) => truths(X, a).every(Boolean));
def('OR', '!(a)', 'condition, …', 'TRUE if any condition is true.', (X, ...a) => truths(X, a).some(Boolean));
def('XOR', '!(a)', 'condition, …', 'TRUE if an odd number of conditions is true.', (X, ...a) => truths(X, a).filter(Boolean).length % 2 === 1);
def('NOT', 'b', 'condition', 'Changes TRUE to FALSE and FALSE to TRUE.', (x) => !x);
def('TRUE', '', '', 'TRUE', () => true); def('FALSE', '', '', 'FALSE', () => false);
/** IFERROR and the like leave a range a range where they can. */
const instead = (bad) => (X, a, b) => { const v = a.val(X); if (v instanceof Arr) return v.d.some(bad) ? Sheets.lift2(X, (x, y) => (bad(x) ? y : x), v, b.val(X)) : v; return bad(v) ? b.val(X) : v === null ? 0 : v; };
def('IFERROR', '!xx', 'value, value if error', 'Shows another value if there’s an error.', instead(isErr));
def('IFNA', '!xx', 'value, value if #N/A', 'Shows another value if the result is #N/A.', instead((v) => v === E.NA));
def('IFS', '!xx(xx)', 'condition, value, …', 'The value for the first condition that’s true.', (X, ...a) => {
  const go = (i) => {
    if (i >= a.length) return E.NA;
    const q = a[i].val(X);
    if (q instanceof Arr) return Sheets.lift2(X, (p, z) => { const b = toBool(p); return isErr(b) ? b : b ? z[0] : z[1]; }, q, Sheets.lift2(X, (x, y) => [x, y], a[i + 1].val(X), go(i + 2)));
    const b = toBool(q);
    return isErr(b) ? b : b ? a[i + 1].raw(X) : go(i + 2);
  };
  return go(0);
});
def('SWITCH', '!xxx(x)', 'value, case, result, …, [otherwise]', 'Compares a value with several cases and gives the result for the one that matches.', (X, v, ...a) => {
  const x = v.val(X);
  const one = (y) => { if (isErr(y)) return y; for (let i = 0; i + 1 < a.length; i += 2) { const k = deref(X, a[i].val(X)); if (isErr(k)) return k; if (typeof (k ?? 0) === typeof (y ?? 0) && compare(k, y) === 0) return a[i + 1].raw(X); } return a.length % 2 ? a.at(-1).raw(X) : E.NA; };
  return x instanceof Arr ? new Arr(x.h, x.w, x.d.map((y) => { const r = deref(X, one(y)); return r instanceof Arr ? r.d[0] : r; })) : one(x);
});
def('CHOOSE', '!xx(x)', 'number, value, …', 'Picks a value from a list by its position.', (X, n, ...a) => { const one = (k) => { k = toNum(k); if (isErr(k)) return k; k = Math.trunc(k); return k < 1 || k > a.length ? E.VALUE : a[k - 1].raw(X); }, v = n.val(X); if (!(v instanceof Arr)) return one(v); return new Arr(v.h, v.w, v.d.map((k, i) => { const x = one(k); if (x instanceof Ref || x instanceof Arr) { const m = toArr(X, x), r = Math.floor(i / v.w), c = i % v.w; return m.h === 1 && m.w === 1 ? m.d[0] : (m.h > 1 && r >= m.h) || (m.w > 1 && c >= m.w) ? E.NA : m.at(m.h > 1 ? r : 0, m.w > 1 ? c : 0); } return x; })); });

// ---- what kind of value something is ------------------------------------------------------------------------------------------

const is = (name, what, f) => def(name, 'e', 'value', what, f);
is('ISNUMBER', 'TRUE if the value is a number.', (v) => typeof v === 'number'); is('ISTEXT', 'TRUE if the value is text.', (v) => typeof v === 'string'); is('ISNONTEXT', 'TRUE if the value isn’t text.', (v) => typeof v !== 'string');
is('ISLOGICAL', 'TRUE if the value is TRUE or FALSE.', (v) => typeof v === 'boolean'); is('ISERROR', 'TRUE if the value is an error.', isErr); is('ISERR', 'TRUE if the value is an error other than #N/A.', (v) => isErr(v) && v !== E.NA); is('ISNA', 'TRUE if the value is #N/A.', (v) => v === E.NA);
is('ISBLANK', 'TRUE if the cell is empty.', (v) => v === null);
def('ISREF', '!a', 'value', 'TRUE if the value is a reference.', (X, v) => v instanceof Ref || v instanceof Areas);
def('ISFORMULA', '!r', 'cell', 'TRUE if the cell contains a formula.', (X, v) => !!cellAt(v)?.f, { where: true });
def('FORMULATEXT', '!r', 'cell', 'The formula of a cell as text.', (X, v) => { const c = cellAt(v); return c?.f ? X.book.formulaText(c) : E.NA; }, { where: true });
const cellAt = (v) => (v instanceof Areas ? v.list[0] : v).sheet.rows[v.r1]?.cells[v.c1];
def('NA', '', '', 'The error #N/A.', () => E.NA);
is('N', 'Converts a value to a number. Text becomes 0.', (v) => (isErr(v) || typeof v === 'number' ? v : v === true ? 1 : 0));
is('T', 'The value if it’s text, otherwise empty text.', (v) => (isErr(v) || typeof v === 'string' ? v : ''));
def('TYPE', '!a', 'value', 'The type of a value: 1 number, 2 text, 4 TRUE or FALSE, 16 error, 64 array.', (X, v) => { const x = v instanceof Ref && v.h * v.w > 1 ? new Arr(1, 2, [0, 0]) : deref(X, v); return x instanceof Arr ? 64 : isErr(x) ? 16 : typeof x === 'string' ? 2 : typeof x === 'boolean' ? 4 : x instanceof Fn ? 128 : 1; });
is('ERROR.TYPE', 'The number of an error type.', (v) => (isErr(v) ? { '#NULL!': 1, '#DIV/0!': 2, '#VALUE!': 3, '#REF!': 4, '#NAME?': 5, '#NUM!': 6, '#N/A': 7, '#SPILL!': 9, '#CALC!': 14 }[v.code] ?? E.NA : E.NA));
def('CELL', '!t/r', 'what, [cell]', 'Information about a cell, such as "address", "row", "col", "contents" or "type".', (X, w, v) => {
  const r = v instanceof Ref ? v : new Ref(X.sheet, X.r, X.c, X.r, X.c), x = () => X.book.read(r.sheet, r.r1, r.c1);
  switch (w.toLowerCase()) {
    case 'address': return (r.sheet === X.sheet ? '' : Sheets.quoted(r.sheet.name) + '!') + `$${Sheets.colName(r.c1)}$${r.r1 + 1}`;
    case 'row': return r.r1 + 1; case 'col': return r.c1 + 1;
    case 'contents': return x() ?? 0;
    case 'type': { const y = x(); return y === null ? 'b' : typeof y === 'string' ? 'l' : 'v'; }
    default: return E.VALUE;
  }
}, { volatile: true });
def('SHEET', '!/r', '[reference]', 'The number of the sheet.', (X, v) => X.book.sheets.indexOf(v ? v.sheet : X.sheet) + 1, { where: true });
def('SHEETS', '!', '', 'The number of sheets.', (X) => X.book.sheets.length, { where: true });

// ---- text ----------------------------------------------------------------------------------------------------------------------

const long = (s) => (s.length > LONG ? E.VALUE : s);
def('LEN', 't', 'text', 'The number of characters.', (s) => s.length);
def('LEFT', 't/i', 'text, [characters]', 'The first characters of a text.', (s, n = 1) => (n < 0 ? E.VALUE : s.slice(0, n)));
def('RIGHT', 't/i', 'text, [characters]', 'The last characters of a text.', (s, n = 1) => (n < 0 ? E.VALUE : n ? s.slice(-n) : ''));
def('MID', 'tii', 'text, start, characters', 'Characters from the middle of a text.', (s, a, n) => (a < 1 || n < 0 ? E.VALUE : s.slice(a - 1, a - 1 + n)));
def('LOWER', 't', 'text', 'Converts text to lowercase.', (s) => s.toLowerCase()); def('UPPER', 't', 'text', 'Converts text to uppercase.', (s) => long(s.toUpperCase()));
def('PROPER', 't', 'text', 'Capitalizes each word.', (s) => s.toLowerCase().replace(/\p{L}+/gu, (w) => w[0].toUpperCase() + w.slice(1)));
def('TRIM', 't', 'text', 'Removes extra spaces.', (s) => s.replace(/ +/g, ' ').replace(/^ | $/g, ''));
def('CLEAN', 't', 'text', 'Removes characters that can’t be printed.', (s) => s.replace(/[\x00-\x1f]/g, ''));
def('CONCATENATE', 't(t)', 'text, …', 'Joins texts.', (...a) => long(a.join('')));
def('CONCAT', '!(a)', 'text, …', 'Joins texts and ranges.', (X, ...a) => { let s = ''; for (const v of a) each(X, v, (x) => { x = toText(x); if (isErr(x)) throw x; s += x; need(s.length <= LONG, E.VALUE); }); return s; });
def('TEXTJOIN', '!tba(a)', 'separator, skip empty, text, …', 'Joins texts with a separator between them.', (X, sep, skip, ...a) => {
  const out = [];
  let n = 0;
  for (const v of a) for (const x of v instanceof Areas ? v.list.flatMap((r) => toArr(X, r).d) : toArr(X, v).d) { const s = toText(x); if (isErr(s)) return s; if (s === '' && skip) continue; out.push(s); need((n += s.length + sep.length) <= LONG + sep.length, E.VALUE); }
  return out.join(sep);
});
def('REPT', 'ti', 'text, times', 'Repeats a text.', (s, n) => (n < 0 || s.length * n > LONG ? E.VALUE : s.repeat(n)));
def('EXACT', 'tt', 'text, text', 'TRUE if two texts are identical, including capitals.', (a, b) => a === b);
const find = (a, s, n, f) => { if (n < 1 || n > s.length + 1) return E.VALUE; const i = f(s, a, n - 1); return i < 0 ? E.VALUE : i + 1; };
def('FIND', 'tt/i', 'text, within, [start]', 'The position of one text inside another. Case-sensitive.', (a, s, n = 1) => find(a, s, n, (x, y, k) => x.indexOf(y, k)));
def('SEARCH', 'tt/i', 'text, within, [start]', 'The position of one text inside another. Not case-sensitive, and * and ? work as wildcards.', (a, s, n = 1) => find(a, s, n, (x, y, k) => { if (!isWild(y)) return lower(x).indexOf(lower(y), k); return pieces(y).at(lower(x), k, false); }));
def('SUBSTITUTE', 'ttt/i', 'text, old, new, [occurrence]', 'Replaces one text with another.', (s, a, b, n) => { if (n !== undefined && n < 1) return E.VALUE; if (!a) return s; if (n === undefined) return s.length + Math.max(0, b.length - a.length) * (s.split(a).length - 1) > LONG ? E.VALUE : s.split(a).join(b); let i = -1; for (let k = 0; k < n; k++) { i = s.indexOf(a, i < 0 ? 0 : i + a.length); if (i < 0) return s; } return long(s.slice(0, i) + b + s.slice(i + a.length)); });
def('REPLACE', 'tiit', 'text, start, characters, new', 'Replaces characters at a position.', (s, a, n, b) => (a < 1 || n < 0 ? E.VALUE : long(s.slice(0, a - 1) + b + s.slice(a - 1 + n))));
def('CHAR', 'i', 'number', 'The character for a number.', (n) => (n < 1 || n > 255 ? E.VALUE : n >= 128 && n < 160 ? new TextDecoder('windows-1252').decode(Uint8Array.of(n)) : String.fromCharCode(n)));
def('UNICHAR', 'i', 'number', 'The Unicode character for a number.', (n) => (n < 1 || n > 0x10ffff || (n >= 0xd800 && n < 0xe000) ? E.VALUE : String.fromCodePoint(n)));
let CP;
def('CODE', 't', 'text', 'The number of the first character.', (s) => { if (!s) return E.VALUE; const n = s.charCodeAt(0); if (n < 128 || (n > 159 && n < 256)) return n; CP ??= new Map(Array.from({ length: 32 }, (_, i) => [new TextDecoder('windows-1252').decode(Uint8Array.of(128 + i)), 128 + i])); return CP.get(s[0]) ?? 63; });
def('UNICODE', 't', 'text', 'The Unicode number of the first character.', (s) => (s ? s.codePointAt(0) : E.VALUE));
def('VALUE', 'v', 'text', 'Converts text to a number.', (v) => { if (typeof v === 'boolean') return E.VALUE; return v === '' ? E.VALUE : toNum(v); });
def('NUMBERVALUE', 't/tt', 'text, [decimal point], [thousands]', 'Converts text to a number, with the separators you choose.', (s, d = '.', g = ',') => { if (!d) return E.VALUE; d = d[0]; g = g?.[0]; s = s.replace(/\s/g, ''); if (!s) return 0; const i = s.indexOf(d); if (g && i >= 0 && s.indexOf(g, i) >= 0) return E.VALUE; if (g) s = s.split(g).join(''); s = s.replace(d, '.'); const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%*)$/i.exec(s); return m ? +m[1] / 100 ** m[2].length : E.VALUE; });
def('TEXT', 'vt', 'value, format', 'Formats a number as text, with a format such as "0.00" or "d mmm yyyy".', (v, f) => { if (typeof v === 'string') { const n = readNumber(v); if (n) v = n.v; } if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'; if (!f) return ''; if (!Sheets.validFormat(f)) return E.VALUE; const s = show(v ?? 0, f); return s.full ? E.VALUE : long(s.text); });
def('FIXED', 'n/ib', 'number, [digits], [no commas]', 'Formats a number as text with a fixed number of decimals.', (x, n = 2, plainly = false) => { if (n > 127) return E.VALUE; const r = round(x, n), s = Sheets.fixed(Math.abs(r), Math.max(0, n)); return (r < 0 ? '-' : '') + (plainly ? s[0] : s[0].replace(/\B(?=(\d{3})+$)/g, ',')) + (s[1] ? '.' + s[1] : ''); });
def('DOLLAR', 'n/i', 'number, [digits]', 'Formats a number as text in dollars.', (x, n = 2) => { const s = FUNCTION('FIXED').does(Math.abs(x), n); return isErr(s) ? s : x < 0 ? `($${s})` : `$${s}`; });
def('ASC', 't', 'text', 'Converts full-width characters to half-width.', (s) => s.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' '));
def('VALUETOTEXT', 'e/i', 'value, [kind]', 'Converts any value to text.', (v, k = 0) => said(v, k));
const said = (v, k) => (isErr(v) ? v.code : typeof v === 'string' && k ? `"${v.replace(/"/g, '""')}"` : toText(v));
def('ARRAYTOTEXT', 'm/i', 'array, [kind]', 'Converts an array to text.', (m, k = 0) => (k ? '{' + m.rows().map((r) => r.map((v) => said(v, 1)).join(',')).join(';') + '}' : long(m.d.map((v) => said(v, 0)).join(', '))));
/** Texts to cut at, from one value or an array. */
const marks = (X, v) => toArr(X, v).d.map((x) => { x = toText(x); if (isErr(x)) throw x; return x; });
function places(s, list, any) { // every place where one of them begins, as [start, end]
  const t = any ? lower(s) : s, m = list.filter(Boolean).map((x) => (any ? lower(x) : x)).sort((a, b) => b.length - a.length), out = [];
  for (let i = 0; i < t.length;) { const hit = m.find((x) => t.startsWith(x, i)); if (hit) { out.push([i, i + hit.length]); i += hit.length; } else i++; }
  return out;
}
const side = (after) => (X, s, d, n = 1, any = 0, end = 0, none) => {
  const list = marks(X, d);
  if (n === 0 || Math.abs(n) > s.length + 1 && n > LONG) return E.VALUE;
  if (list.includes('')) return after === (n > 0) ? s : '';
  const p = places(s, list, any);
  if (end) { if (n > 0) p.push([s.length, s.length]); else p.unshift([0, 0]); }
  const x = n > 0 ? p[n - 1] : p[p.length + n];
  return x ? (after ? s.slice(x[1]) : s.slice(0, x[0])) : none === undefined ? E.NA : none;
};
def('TEXTBEFORE', '!ta/iiie', 'text, separator, [which], [ignore capitals], [match end], [if not found]', 'The text before a separator.', side(false)); def('TEXTAFTER', '!ta/iiie', 'text, separator, [which], [ignore capitals], [match end], [if not found]', 'The text after a separator.', side(true));
def('TEXTSPLIT', '!t/aabie', 'text, [between columns], [between rows], [skip empty], [ignore capitals], [fill with]', 'Splits text into columns and rows.', (X, s, cd, rd, skip = false, any = 0, pad = E.NA) => {
  if (cd === undefined && rd === undefined) return E.VALUE;
  const split = (x, d) => { if (d === undefined || d === null) return [x]; const m = marks(X, d); need(!m.includes(''), E.VALUE); const out = []; let at = 0; for (const [a, b] of places(x, m, any)) { out.push(x.slice(at, a)); at = b; } out.push(x.slice(at)); return skip ? out.filter(Boolean) : out; };
  const rows = split(s, rd).map((r) => split(r, cd)), w = Math.max(...rows.map((r) => r.length), 0);
  return !rows.length || !w ? E.CALC : Arr.of(rows.map((r) => Array.from({ length: w }, (_, i) => (i < r.length ? r[i] : pad))));
});

// ---- looking things up -----------------------------------------------------------------------------------------------------------

/** Where `v` is in a row or column, from 0, or −1. kind 0 is the same value, 1 the next smaller one, −1 the next larger one, 2 with * and ?. */
function seek(X, v, list, kind, last = false) {
  if (isErr(v)) throw v;
  if (v === null) v = 0;
  if (kind === 2 && !(typeof v === 'string' && isWild(v))) kind = 0;
  const n = list.h * list.w;
  if (kind === 0) {
    if (list instanceof Ref) { const hits = X.book.find(list, v, true); if (hits) return hits.length ? hits[last ? hits.length - 1 : 0] : -1; }
    const low = typeof v === 'string' ? lower(v) : v;
    let at = -1;
    try { each(X, list, (x, r, c) => { if (x === low || (typeof x === 'string' && typeof low === 'string' && lower(x) === low)) { at = r * list.w + c; if (!last) throw FOUND; } }); } catch (e) { if (e !== FOUND) throw e; }
    return at;
  }
  let at = -1, best = null;
  const w = kind === 2 ? wild(v) : null;
  X.book.spend(n >> 6);
  try {
    each(X, list, (x, r, c) => {
      const i = r * list.w + c;
      if (w) { if (typeof x === 'string' && w(x)) { at = i; if (!last) throw FOUND; } return; }
      if (typeof x !== typeof v || isErr(x)) return;
      const k = compare(x, v);
      if (k === 0) { if (last || best !== 0) at = i; best = 0; if (!last) throw FOUND; return; }
      if (best === 0 || (kind === 1 ? k > 0 : k < 0)) return;
      if (best === null || (kind === 1 ? compare(x, best.x) > 0 : compare(x, best.x) < 0) || (last && compare(x, best.x) === 0)) { best = { x }; at = i; }
    });
  } catch (e) { if (e !== FOUND) throw e; }
  return at;
}
const FOUND = { found: true };
/** In a list that is sorted, by halving: the last one that isn't larger (or smaller, if it goes down). */
function halve(X, v, list, down = false) {
  if (isErr(v)) throw v;
  if (v === null) v = 0;
  const { x, i } = X.book.sorted(X, list, typeof v);
  let a = 0, b = x.length;
  while (a < b) { const m = (a + b) >> 1, k = compare(x[m], v); if (down ? k >= 0 : k <= 0) a = m + 1; else b = m; }
  return a ? i[a - 1] : -1;
}
const lined = (v) => (v.h === 1 || v.w === 1 ? v : fail(E.NA));
const listed = (X, v) => (v instanceof Ref || v instanceof Arr ? v : v instanceof Areas ? fail(E.VALUE) : toArr(X, v));
/** A part of a range stays a range. */
const part = (v, r, c, h, w) => { if (v instanceof Ref) return new Ref(v.sheet, v.r1 + r, v.c1 + c, v.r1 + r + h - 1, v.c1 + c + w - 1); const d = []; for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) d.push(v.at(r + i, c + j)); return new Arr(h, w, d); };
const one = (X, v, r, c) => (v instanceof Ref ? X.book.read(v.sheet, v.r1 + r, v.c1 + c) : v.at(r, c));

def('MATCH', '!va/n', 'value, range, [kind]', 'The position of a value in a row or column. Use 0 for an exact match or 1 for the next smaller value in a sorted list.', (X, v, a, k = 1) => { if (isErr(a)) return a; const l = lined(listed(X, a)), i = k === 0 ? seek(X, v, l, 2) : halve(X, v, l, k < 0); return i < 0 ? E.NA : i + 1; });
function halfway(X, v, l, kind) { if (kind === 2 || kind === -2) return null; const i = halve(X, v, l, kind < 0); return i; }
const xmatch = (X, v, l, kind = 0, way = 1) => {
  need([0, -1, 1, 2].includes(kind) && [1, -1, 2, -2].includes(way), E.VALUE);
  if (Math.abs(way) === 2 && kind !== 2) {
    const down = way < 0, i = halve(X, v, l, down);
    const x = i < 0 ? undefined : one(X, l, l.w === 1 ? i : 0, l.w === 1 ? 0 : i);
    if (i >= 0 && compare(x, v) === 0 && typeof x === typeof (v ?? 0)) return i;
    if (kind === 0) return -1;
    return seek(X, v, l, kind === -1 ? 1 : -1);
  }
  return seek(X, v, l, kind === 2 ? 2 : kind === 0 ? 0 : -kind, way < 0);
};
def('XMATCH', '!va/ii', 'value, range, [kind], [direction]', 'The position of a value in a row or column.', (X, v, a, k, w) => { if (isErr(a)) return a; const i = xmatch(X, v, lined(listed(X, a)), k, w); return i < 0 ? E.NA : i + 1; });
def('XLOOKUP', '!vaa/xii', 'value, search range, return range, [if not found], [kind], [direction]', 'Finds a value in one range and returns the matching value from another.', (X, v, a, b, none, k, w) => {
  if (isErr(a)) return a; if (isErr(b)) return b;
  const l = lined(listed(X, a)), g = listed(X, b), down = l.w === 1;
  if ((down ? g.h : g.w) !== (down ? l.h : l.w)) return E.VALUE;
  const i = xmatch(X, v, l, k, w);
  if (i < 0) return none && !none.none ? none.raw(X) : E.NA;
  return down ? part(g, i, 0, 1, g.w) : part(g, 0, i, g.h, 1);
}, { first: true });
const vlook = (down) => (X, v, t, n, near = true) => {
  if (isErr(t)) return t;
  const m = listed(X, t);
  if (n < 1) return E.VALUE;
  if (n > (down ? m.w : m.h)) return E.REF;
  const l = down ? part(m, 0, 0, m.h, 1) : part(m, 0, 0, 1, m.w), i = near ? halve(X, v, l) : seek(X, v, l, 2);
  return i < 0 ? E.NA : (down ? one(X, m, i, n - 1) : one(X, m, n - 1, i)) ?? 0;
};
def('VLOOKUP', '!vai/b', 'value, table, column, [sorted]', 'Finds a value in the first column and returns a value from the same row. End with FALSE for an exact match.', vlook(true));
def('HLOOKUP', '!vai/b', 'value, table, row, [sorted]', 'Finds a value in the first row and returns a value from the same column. End with FALSE for an exact match.', vlook(false));
def('LOOKUP', '!va/a', 'value, search range, [return range]', 'Finds a value in a sorted list.', (X, v, a, b) => { if (isErr(a)) return a; const m = listed(X, a), wide = m.w > m.h; const l = b === undefined ? (wide ? part(m, 0, 0, 1, m.w) : part(m, 0, 0, m.h, 1)) : lined(m), g = b === undefined ? (wide ? part(m, m.h - 1, 0, 1, m.w) : part(m, 0, m.w - 1, m.h, 1)) : lined(listed(X, b)), i = halve(X, v, l); if (i < 0) return E.NA; if (i >= g.h * g.w) return g instanceof Ref ? X.book.read(g.sheet, g.r1 + (g.h > 1 ? i : 0), g.c1 + (g.w > 1 ? i : 0)) : E.NA; return g.w === 1 ? one(X, g, i, 0) : one(X, g, 0, i); });
def('INDEX', '!a/iii', 'range, row, [column], [area]', 'The value at a row and column of a range.', (X, a, r = 0, c, k = 1) => {
  if (isErr(a)) return a;
  if (a instanceof Areas) { if (k < 1 || k > a.list.length) return E.REF; a = a.list[k - 1]; } else if (k !== 1) return E.REF;
  const m = listed(X, a);
  if (c === undefined) { if (m.h === 1 && m.w > 1) { c = r; r = 1; } else c = m.w === 1 ? 1 : 0; }
  if (r < 0 || c < 0) return E.VALUE;
  if (r > m.h || c > m.w) return E.REF;
  return part(m, r ? r - 1 : 0, c ? c - 1 : 0, r ? 1 : m.h, c ? 1 : m.w);
});
def('ROW', '!/a', '[reference]', 'The row number of a reference.', (X, v) => { if (v === undefined) return X.r + 1; if (!(v instanceof Ref)) return isErr(v) ? v : E.VALUE; if (v.h === 1) return v.r1 + 1; size(X, v.h, 1); return new Arr(v.h, 1, Array.from({ length: v.h }, (_, i) => v.r1 + 1 + i)); }, { where: true });
def('COLUMN', '!/a', '[reference]', 'The column number of a reference.', (X, v) => { if (v === undefined) return X.c + 1; if (!(v instanceof Ref)) return isErr(v) ? v : E.VALUE; return v.w === 1 ? v.c1 + 1 : new Arr(1, v.w, Array.from({ length: v.w }, (_, i) => v.c1 + 1 + i)); }, { where: true });
def('ROWS', '!a', 'range', 'The number of rows.', (X, v) => (isErr(v) ? v : listed(X, v).h), { where: true }); def('COLUMNS', '!a', 'range', 'The number of columns.', (X, v) => (isErr(v) ? v : listed(X, v).w), { where: true });
def('AREAS', '!r', 'reference', 'The number of ranges in a reference.', (X, v) => (v instanceof Areas ? v.list.length : 1));
def('OFFSET', '!rii/ii', 'reference, rows, columns, [height], [width]', 'A range a number of rows and columns away from a reference.', (X, v, r, c, h, w) => { if (v instanceof Areas) return E.VALUE; h ??= v.h; w ??= v.w; if (!h || !w) return E.REF; let r1 = v.r1 + r, c1 = v.c1 + c, r2 = r1 + h + (h > 0 ? -1 : 1), c2 = c1 + w + (w > 0 ? -1 : 1); [r1, r2] = [Math.min(r1, r2), Math.max(r1, r2)]; [c1, c2] = [Math.min(c1, c2), Math.max(c1, c2)]; return Sheets.inside(r1, c1) && Sheets.inside(r2, c2) ? new Ref(v.sheet, r1, c1, r2, c2) : E.REF; }, { volatile: true });
def('INDIRECT', '!t/b', 'text, [A1]', 'The cells named by a text, such as "B" & 5.', (X, s, a1 = true) => {
  const id = (n) => X.book.sheetNamed(n)?.id, f = a1 ? Sheets.parse(s, X.r, X.c, id) : Sheets.fromR1C1(s.toUpperCase().replace(/\bR(?=C)/g, 'R[0]').replace(/C(?![\d[])/g, 'C[0]'), X.r, X.c, id);
  if (f.parts.length !== 1 || typeof f.parts[0] === 'string') { const n = /^[\w.\\]+$/.test(s) && X.book.name(s.toLowerCase()); if (!n) return E.REF; const v = Sheets.compiled(n).raw(X); return v instanceof Ref ? v : E.REF; }
  const p = f.parts[0], q = p.k !== 'gone' && resolveAt(p, X), sheet = p.s === null ? X.sheet : X.book.sheet(p.s);
  return q && sheet ? new Ref(sheet, q.r1, q.c1, q.r2, q.c2) : E.REF;
}, { volatile: true });
const resolveAt = (p, X) => Sheets.resolve(p, X.r, X.c);
def('ADDRESS', 'ii/ibt', 'row, column, [kind], [A1], [sheet]', 'A cell address as text.', (r, c, k = 1, a1 = true, s) => { if (r < 1 || c < 1 || r > ROWS || c > COLS || k < 1 || k > 4) return E.VALUE; const R = k === 1 || k === 2, C = k === 1 || k === 3; return (s !== undefined ? (s ? Sheets.quoted(s) + '!' : '!') : '') + (a1 ? (C ? '$' : '') + Sheets.colName(c - 1) + (R ? '$' : '') + r : (R ? 'R' + r : `R[${r}]`) + (C ? 'C' + c : `C[${c}]`)); });
def('HYPERLINK', 't/v', 'address, [text]', 'Shows the text of a link. You can’t click it yet.', (a, t) => (t === undefined ? a : t ?? 0));
def('TRANSPOSE', '!m', 'array', 'Swaps rows and columns.', (X, m) => { const d = new Array(m.d.length); for (let r = 0; r < m.h; r++) for (let c = 0; c < m.w; c++) d[c * m.h + r] = m.d[r * m.w + c]; return new Arr(m.w, m.h, d); });

// ---- results in many cells ----------------------------------------------------------------------------------------------------------

function size(X, h, w) { need(h > 0 && w > 0, E.VALUE); need(h <= ROWS && w <= COLS && h * w <= MOST, E.NUM); X.book.spend(h * w >> 2); }
const fromRows = (rows) => (rows.length && rows[0].length ? Arr.of(rows) : E.CALC);
const turned = (m) => FUNCTION('TRANSPOSE').does(null, m);
def('SEQUENCE', '!i/inn', 'rows, [columns], [start], [step]', 'A sequence of numbers.', (X, h, w = 1, a = 1, s = 1) => { size(X, h, w); const d = new Array(h * w); for (let i = 0; i < d.length; i++) d[i] = a + i * s; return new Arr(h, w, d); });
def('FILTER', '!mm/e', 'array, condition, [if none]', 'Only the rows or columns that match a condition.', (X, a, q, none) => {
  const truth = (v) => { const b = toBool(v); if (isErr(b)) throw b; return b; };
  if (q.w === 1 && q.h === a.h) { const d = []; let h = 0; for (let r = 0; r < a.h; r++) if (truth(q.d[r])) { h++; for (let c = 0; c < a.w; c++) d.push(a.d[r * a.w + c]); } return h ? new Arr(h, a.w, d) : none === undefined ? E.CALC : none; }
  if (q.h === 1 && q.w === a.w) { const keep = q.d.map(truth); return keep.some(Boolean) ? Arr.of(a.rows().map((r) => r.filter((_, i) => keep[i]))) : none === undefined ? E.CALC : none; }
  return E.VALUE;
});
/** Numbers, then text, then FALSE and TRUE, then errors, and empty cells last whichever way it goes. */
function sorter(ways) {
  const rank = (v) => (v === null ? 4 : isErr(v) ? 3 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
  return (a, b) => { for (let i = 0; i < ways.length; i++) { const x = a.k[i], y = b.k[i], p = rank(x), q = rank(y); let k = p === 4 || q === 4 ? (p - q) * ways[i] : p !== q ? p - q : p === 3 ? 0 : compare(x, y); if (k) return k * ways[i]; } return a.i - b.i; };
}
Sheets.sorter = sorter;
const ways = (l) => l.map((x) => { x = toNum(x); if (isErr(x)) throw x; need(x === 1 || x === -1, E.VALUE); return x; });
def('SORT', '!m/aab', 'array, [by which column], [1 up or −1 down], [sideways]', 'Sorts an array.', (X, m, by = 1, way = 1, side = false) => {
  const rows = (side ? turned(m) : m).rows(), k = toArr(X, by).d.map((x) => { x = toNum(x); if (isErr(x)) throw x; return Math.trunc(x) - 1; });
  let w = ways(toArr(X, way).d); if (w.length === 1) w = k.map(() => w[0]);
  need(w.length === k.length && k.every((x) => x >= 0 && x < rows[0].length), E.VALUE);
  const out = Arr.of(rows.map((r, i) => ({ r, i, k: k.map((x) => r[x]) })).sort(sorter(w)).map((x) => x.r));
  return side ? turned(out) : out;
});
def('SORTBY', '!mm/i(mi)', 'array, by, [1 up or −1 down], …', 'Sorts an array by another range.', (X, m, ...a) => {
  const by = [], w = [];
  for (let i = 0; i < a.length; i += 2) { by.push(a[i]); w.push(a[i + 1] ?? 1); }
  ways(w);
  const side = by[0].h === 1 && m.w > 1 && by[0].w === m.w, rows = (side ? turned(m) : m).rows();
  for (const b of by) if ((side ? b.w : b.h) !== rows.length || (side ? b.h : b.w) !== 1) return E.VALUE;
  const out = Arr.of(rows.map((r, i) => ({ r, i, k: by.map((b) => b.d[i]) })).sort(sorter(w)).map((x) => x.r));
  return side ? turned(out) : out;
});
const same = (v) => (typeof v === 'string' ? 's' + lower(v) : isErr(v) ? 'e' + v.code : v === null ? 'z' : typeof v + v);
def('UNIQUE', '!m/bb', 'array, [by columns], [only once]', 'Removes duplicate rows.', (X, m, side = false, once = false) => {
  const rows = (side ? turned(m) : m).rows(), got = new Map();
  for (const r of rows) { const k = r.map(same).join('\u0000'), g = got.get(k); if (g) g.n++; else got.set(k, { r, n: 1 }); }
  const out = [...got.values()].filter((g) => !once || g.n === 1).map((g) => g.r);
  return out.length ? (side ? turned(Arr.of(out)) : Arr.of(out)) : E.CALC;
});
const slice = (n, all, keep) => { if (n === undefined) return keep ? [0, all] : [0, all]; if (keep) { if (!n) throw E.CALC; return n > 0 ? [0, Math.min(n, all)] : [Math.max(0, all + n), all]; } if (Math.abs(n) >= all) throw E.CALC; return n >= 0 ? [n, all] : [0, all + n]; };
const block = (X, v, [r1, r2], [c1, c2]) => part(listed(X, v), r1, c1, r2 - r1, c2 - c1);
def('TAKE', '!a/ii', 'array, rows, [columns]', 'The first rows and columns, or the last with a negative number.', (X, v, r, c) => { if (isErr(v)) return v; const m = listed(X, v); return block(X, m, slice(r, m.h, true), slice(c, m.w, true)); });
def('DROP', '!a/ii', 'array, rows, [columns]', 'Removes the first rows and columns, or the last with a negative number.', (X, v, r, c) => { if (isErr(v)) return v; const m = listed(X, v); return block(X, m, slice(r, m.h, false), slice(c, m.w, false)); });
const which = (X, lists, n) => lists.flatMap((l) => toArr(X, l).d).map((x) => { x = toNum(x); if (isErr(x)) throw x; x = Math.trunc(x); need(x && Math.abs(x) <= n, E.VALUE); return x > 0 ? x - 1 : n + x; });
def('CHOOSECOLS', '!ma(a)', 'array, column, …', 'Only the columns you choose.', (X, m, ...l) => { const k = which(X, l, m.w); return Arr.of(m.rows().map((r) => k.map((i) => r[i]))); });
def('CHOOSEROWS', '!ma(a)', 'array, row, …', 'Only the rows you choose.', (X, m, ...l) => { const rows = m.rows(); return Arr.of(which(X, l, m.h).map((i) => rows[i])); });
def('VSTACK', '!(m)', 'array, …', 'Stacks arrays on top of each other.', (X, ...a) => { const w = Math.max(...a.map((m) => m.w)); size(X, a.reduce((n, m) => n + m.h, 0), w); return Arr.of(a.flatMap((m) => m.rows()).map((r) => (r.length < w ? [...r, ...Array(w - r.length).fill(E.NA)] : r))); });
def('HSTACK', '!(m)', 'array, …', 'Puts arrays side by side.', (X, ...a) => { const h = Math.max(...a.map((m) => m.h)); size(X, h, a.reduce((n, m) => n + m.w, 0)); return Arr.of(Array.from({ length: h }, (_, r) => a.flatMap((m) => (r < m.h ? m.d.slice(r * m.w, (r + 1) * m.w) : Array(m.w).fill(E.NA))))); });
const strung = (m, skip, side) => { const d = (side ? turned(m) : m).d.filter((v) => !((skip & 1 && v === null) || (skip & 2 && isErr(v)))); return d.length ? d : fail(E.CALC); };
def('TOCOL', 'm/ib', 'array, [ignore], [down first]', 'Puts all values in one column.', (m, k = 0, side = false) => { const d = strung(m, k, side); return new Arr(d.length, 1, d); }); def('TOROW', 'm/ib', 'array, [ignore], [down first]', 'Puts all values in one row.', (m, k = 0, side = false) => { const d = strung(m, k, side); return new Arr(1, d.length, d); });
const wrap = (m, n, pad = E.NA) => { need(m.h === 1 || m.w === 1, E.VALUE); need(n >= 1); const out = []; for (let i = 0; i < m.d.length; i += n) { const r = m.d.slice(i, i + n); while (r.length < Math.min(n, m.d.length)) r.push(pad); out.push(r); } return Arr.of(out); };
def('WRAPROWS', 'mi/e', 'list, length, [fill with]', 'Splits a list into rows.', wrap); def('WRAPCOLS', 'mi/e', 'list, length, [fill with]', 'Splits a list into columns.', (m, n, p) => turned(wrap(m, n, p)));
def('EXPAND', '!m/iie', 'array, rows, [columns], [fill with]', 'Makes an array larger and fills the new cells.', (X, m, h = m.h, w = m.w, pad = E.NA) => { need(h >= m.h && w >= m.w, E.VALUE); size(X, h, w); return Arr.of(Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => (r < m.h && c < m.w ? m.at(r, c) : pad)))); });
def('TRIMRANGE', '!a/ii', 'range, [rows], [columns]', 'Removes empty rows and columns around a range.', (X, v, a = 3, b = 3) => { if (isErr(v)) return v; const m = listed(X, v); let r1 = m.h, r2 = -1, c1 = m.w, c2 = -1; each(X, m, (x, r, c) => { if (x === null) return; r1 = Math.min(r1, r); r2 = Math.max(r2, r); c1 = Math.min(c1, c); c2 = Math.max(c2, c); }); if (r2 < 0) return E.REF; return block(X, m, [a & 1 ? r1 : 0, a & 2 ? r2 + 1 : m.h], [b & 1 ? c1 : 0, b & 2 ? c2 + 1 : m.w]); });

// LAMBDA and what calls it
const calls = (X, f, ...v) => { const x = deref(X, f.call(X, v)); if (x instanceof Arr) return x.d.length === 1 ? x.d[0] : E.CALC; return x instanceof Fn ? E.CALC : x; };
def('MAP', '!af', 'array, …, function', 'Applies a function to each value.', null);
Object.assign(FUNCTION('MAP'), { least: 2, most: 255, again: '', kind: () => 'a', does: (X, ...a) => { const f = a.pop(); if (!(f instanceof Fn)) return E.VALUE; const m = a.map((x) => toArr(X, x)), h = Math.max(...m.map((x) => x.h)), w = Math.max(...m.map((x) => x.w)); size(X, h, w); const d = []; for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) d.push(calls(X, f, ...m.map((x) => (r < x.h && c < x.w ? x.at(r, c) : E.NA)))); return new Arr(h, w, d); } });
def('REDUCE', '!eaf', 'start, array, function', 'Combines all values into one with a function.', (X, s, a, f) => { let v = s; if (isErr(a)) return a; for (const x of toArr(X, a).d) v = deref(X, f.call(X, [v, x])); return v; });
Object.assign(FUNCTION('REDUCE'), { kind: (i) => 'aaf'[i] });
def('SCAN', '!eaf', 'start, array, function', 'Like REDUCE, but shows every step.', (X, s, a, f) => { if (isErr(a)) return a; const m = toArr(X, a); let v = s; return new Arr(m.h, m.w, m.d.map((x) => (v = calls(X, f, v, x)))); });
Object.assign(FUNCTION('SCAN'), { kind: (i) => 'aaf'[i] });
def('BYROW', '!af', 'array, function', 'Applies a function to each row.', (X, a, f) => { if (isErr(a)) return a; const m = listed(X, a), d = []; for (let r = 0; r < m.h; r++) d.push(calls(X, f, part(m, r, 0, 1, m.w))); return column(d); });
def('BYCOL', '!af', 'array, function', 'Applies a function to each column.', (X, a, f) => { if (isErr(a)) return a; const m = listed(X, a), d = []; for (let c = 0; c < m.w; c++) d.push(calls(X, f, part(m, 0, c, m.h, 1))); return new Arr(1, d.length, d); });
def('MAKEARRAY', '!iif', 'rows, columns, function', 'Makes an array by applying a function to each row and column number.', (X, h, w, f) => { size(X, h, w); const d = []; for (let r = 1; r <= h; r++) for (let c = 1; c <= w; c++) d.push(calls(X, f, r, c)); return new Arr(h, w, d); });
def('ISOMITTED', '!x', 'argument', 'TRUE if this value was left out when the LAMBDA was called.', (X, a) => { const v = a.raw(X); return v === null && !!X.env && omitted(X.env); });
const omitted = (e) => { for (; e; e = e.up) if (e.none) return true; return false; };

// ---- dates ------------------------------------------------------------------------------------------------------------------------

const day = (x) => { need(x >= 0 && x < LAST_DAY + 1); return Math.floor(x); };
const lastOf = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
Object.assign(Sheets, { day, lastOf });
def('DATE', 'iii', 'year, month, day', 'A date from a year, month and day.', (y, m, d) => { if (y < 0 || y > 9999) return E.NUM; if (y < 1900) y += 1900; const n = toSerial(y, m - 1, d); return n < 0 || n > LAST_DAY ? E.NUM : n; });
def('TIME', 'nnn', 'hour, minute, second', 'A time from hours, minutes and seconds.', (h, m, s) => { const t = (Math.trunc(h) * 3600 + Math.trunc(m) * 60 + Math.trunc(s)) / 86400; return t < 0 ? E.NUM : t % 1; });
def('NOW', '', '', 'The current date and time.', () => Sheets.nowSerial(), { volatile: true, format: 'm/d/yyyy h:mm' }); def('TODAY', '', '', 'Today’s date.', () => Math.floor(Sheets.nowSerial()), { volatile: true, format: 'm/d/yyyy' });
def('YEAR', 'n', 'date', 'The year of a date.', (x) => fromSerial(day(x)).y); def('MONTH', 'n', 'date', 'The month of a date.', (x) => fromSerial(day(x)).m + 1); def('DAY', 'n', 'date', 'The day of the month.', (x) => fromSerial(day(x)).d);
def('HOUR', 'n', 'time', 'The hour of a time.', (x) => { day(x); return clock(x).h; }); def('MINUTE', 'n', 'time', 'The minute of a time.', (x) => { day(x); return clock(x).i; }); def('SECOND', 'n', 'time', 'The second of a time.', (x) => { day(x); return Math.round(clock(x).s + clock(x).ms / 1000) % 60; });
const text2 = (f) => (s) => { const n = readNumber(s); return n && Sheets.isDate(n.nf) ? f(n.v) : E.VALUE; };
def('DATEVALUE', 't', 'text', 'Converts text to a date.', text2(Math.floor)); def('TIMEVALUE', 't', 'text', 'Converts text to a time.', text2((x) => x % 1));
def('WEEKDAY', 'n/i', 'date, [kind]', 'The day of the week as a number, starting on Sunday. Use kind 2 to start on Monday.', (x, k = 1) => { const w = (day(x) + 6) % 7; if (k === 1) return w + 1; if (k === 2) return (w + 6) % 7 + 1; if (k === 3) return (w + 6) % 7; if (k >= 11 && k <= 17) return (w - (k - 10) % 7 + 7) % 7 + 1; return E.NUM; });
const isoWeek = (x) => { const th = x - (x + 5) % 7 + 3, y = fromSerial(th).y; return Math.floor((th - toSerial(y, 0, 1)) / 7) + 1; };
def('ISOWEEKNUM', 'n', 'date', 'The ISO week number.', (x) => isoWeek(day(x)));
def('WEEKNUM', 'n/i', 'date, [kind]', 'The week number.', (x, k = 1) => { x = day(x); if (k === 21) return isoWeek(x); const start = k === 1 ? 0 : k === 2 ? 1 : k >= 11 && k <= 17 ? (k - 10) % 7 : -1; if (start < 0) return E.NUM; const j = toSerial(fromSerial(x).y, 0, 1), w = (j + 6) % 7; return Math.floor((x - j + (w - start + 7) % 7) / 7) + 1; });
const months = (x, n) => { const d = fromSerial(day(x)), k = d.y * 12 + d.m + n, y = Math.floor(k / 12), m = k - y * 12; return { y, m, d: Math.min(d.d, lastOf(y, m)) }; };
const dated = ({ y, m, d }) => { const n = y < 1900 ? -1 : toSerial(y, m, d); return n < 0 || n > LAST_DAY ? E.NUM : n; };
def('EDATE', 'ni', 'date, months', 'The date a number of months later.', (x, n) => dated(months(x, n))); def('EOMONTH', 'ni', 'date, months', 'The last day of the month, a number of months later.', (x, n) => { const t = months(x, n); return dated({ ...t, d: lastOf(t.y, t.m) }); });
def('DAYS', 'nn', 'end, start', 'The number of days between two dates.', (b, a) => day(b) - day(a));
function days360(a, b, eu) { const p = fromSerial(a), q = fromSerial(b); let d1 = p.d, d2 = q.d; if (eu) { d1 = Math.min(d1, 30); d2 = Math.min(d2, 30); } else { if (d1 === lastOf(p.y, p.m)) d1 = 30; if (d2 === lastOf(q.y, q.m)) { if (d1 < 30) return (q.y - p.y) * 360 + (q.m + 1 - p.m) * 30 + 1 - d1; d2 = 30; } } return (q.y - p.y) * 360 + (q.m - p.m) * 30 + d2 - d1; }
def('DAYS360', 'nn/b', 'start, end, [European]', 'The number of days between two dates, counting 30 days a month.', (a, b, eu = false) => { a = day(a); b = day(b); if (eu) return days360(a, b, true); const p = fromSerial(a), q = fromSerial(b); let d1 = p.d, d2 = q.d, m2 = q.m, y2 = q.y; if (d1 === lastOf(p.y, p.m)) d1 = 30; if (d2 === 31) { if (d1 < 30) { d2 = 1; m2++; } else d2 = 30; } return (y2 - p.y) * 360 + (m2 - p.m) * 30 + d2 - d1; });
def('DATEDIF', 'nnt', 'start, end, unit', 'The years "Y", months "M" or days "D" between two dates.', (a, b, u) => {
  a = day(a); b = day(b); if (a > b) return E.NUM;
  const p = fromSerial(a), q = fromSerial(b), m = (q.y - p.y) * 12 + q.m - p.m - (q.d < p.d ? 1 : 0);
  switch (u.toUpperCase()) {
    case 'D': return b - a; case 'M': return m; case 'Y': return Math.floor(m / 12); case 'YM': return m % 12;
    case 'MD': { if (q.d >= p.d) return q.d - p.d; const y = q.m ? q.y : q.y - 1, k = (q.m + 11) % 12; return b - toSerial(y, k, p.d); }
    case 'YD': { let n = toSerial(q.y, p.m, p.d); if (n > b) n = toSerial(q.y - 1, p.m, p.d); return b - n; }
    default: return E.NUM;
  }
});
/** Part of a year, by the five ways banks count. */
function yearPart(a, b, k = 0) {
  need(k >= 0 && k <= 4); a = day(a); b = day(b); if (a > b) [a, b] = [b, a];
  const p = fromSerial(a), q = fromSerial(b);
  if (k === 2) return (b - a) / 360; if (k === 3) return (b - a) / 365; if (k === 4) return days360(a, b, true) / 360;
  if (k === 0) { let d1 = p.d, d2 = q.d; const feb = (x) => x.m === 1 && x.d === lastOf(x.y, 1); if (feb(p) && feb(q)) d2 = 30; if (feb(p)) d1 = 30; if (d2 === 31 && d1 >= 30) d2 = 30; if (d1 === 31) d1 = 30; return ((q.y - p.y) * 360 + (q.m - p.m) * 30 + d2 - d1) / 360; }
  const leap = (y) => lastOf(y, 1) === 29;
  if (p.y === q.y) return (b - a) / (leap(p.y) ? 366 : 365);
  if (q.y - p.y === 1 && (q.m < p.m || (q.m === p.m && q.d <= p.d))) return (b - a) / ((leap(p.y) && a <= toSerial(p.y, 1, 29)) || (leap(q.y) && b >= toSerial(q.y, 1, 29)) ? 366 : 365);
  let n = 0; for (let y = p.y; y <= q.y; y++) n += leap(y) ? 366 : 365;
  return (b - a) / (n / (q.y - p.y + 1));
}
Sheets.yearPart = yearPart; Sheets.days360 = days360;
def('YEARFRAC', 'nn/i', 'start, end, [day count]', 'The fraction of a year between two dates.', yearPart);
const free = (w) => { // which days of the week are off, from Monday
  if (typeof w === 'string') { need(/^[01]{7}$/.test(w), E.VALUE); return [...w].map((x) => x === '1'); }
  const k = w === undefined || w === null ? 1 : toNum(w); need((k >= 1 && k <= 7) || (k >= 11 && k <= 17));
  return Array.from({ length: 7 }, (_, i) => (k <= 7 ? i === (k + 4) % 7 || i === (k + 5) % 7 : i === (k - 11 + 6) % 7));
};
const holidays = (X, v) => new Set(v === undefined ? [] : toArr(X, v).d.filter((x) => x !== null).map((x) => { x = toNum(x); if (isErr(x)) throw x; return Math.floor(x); }));
function workdays(X, a, b, w, hol) { a = day(a); b = day(b); const off = free(w), h = holidays(X, hol), s = a > b ? -1 : 1; if (s < 0) [a, b] = [b, a]; X.book.spend(b - a >> 4); let n = 0; for (let d = a; d <= b; d++) if (!off[(d + 5) % 7] && !h.has(d)) n++; return s * n; }
function workday(X, a, n, w, hol) { a = day(a); const off = free(w), h = holidays(X, hol); need(off.includes(false), E.VALUE); X.book.spend(Math.abs(n) >> 3); const s = Math.sign(n); for (let k = Math.abs(n); k > 0;) { a += s; need(a >= 0 && a <= LAST_DAY); if (!off[(a + 5) % 7] && !h.has(a)) k--; } return a; }
def('NETWORKDAYS', '!nn/a', 'start, end, [holidays]', 'The number of working days between two dates.', (X, a, b, h) => workdays(X, a, b, 1, h)); def('NETWORKDAYS.INTL', '!nn/va', 'start, end, [weekend], [holidays]', 'The number of working days between two dates, with the weekend you choose.', workdays);
def('WORKDAY', '!ni/a', 'start, days, [holidays]', 'The date a number of working days later.', (X, a, n, h) => workday(X, a, n, 1, h)); def('WORKDAY.INTL', '!ni/va', 'start, days, [weekend], [holidays]', 'The date a number of working days later, with the weekend you choose.', workday);

// ---- tables with conditions ----------------------------------------------------------------------------------------------------------

/** Values of a column in the rows of a table that fit a small table of conditions. */
function database(X, t, field, crit) {
  const heads = Array.from({ length: t.w }, (_, i) => lower(String(toText(t.at(0, i))))), k = field === null || field === undefined ? -1 : typeof field === 'number' ? field - 1 : heads.indexOf(lower(toText(field)));
  if (k >= t.w || (k < 0 && field !== null && field !== undefined)) throw E.VALUE;
  const cols = Array.from({ length: crit.w }, (_, i) => heads.indexOf(lower(String(toText(crit.at(0, i)))))), tests = [];
  for (let r = 1; r < crit.h; r++) tests.push(cols.map((c, i) => { let v = crit.at(r, i); if (v === null || c < 0) return null; if (typeof v === 'string' && !/^[<>=]/.test(v)) v = readNumber(v) ? v : v + '*'; return [c, condition(v)]; }).filter(Boolean));
  const out = [];
  for (let r = 1; r < t.h; r++) if (tests.some((q) => q.every(([c, ok]) => ok(t.at(r, c))))) out.push(k < 0 ? 1 : t.at(r, k));
  return out;
}
const dfun = (name, of, what) => def(name, '!mvm', 'table, column, conditions', what, (X, t, f, c) => { const l = database(X, t, f, c); return of === 'DGET' ? (l.length === 1 ? l[0] : l.length ? E.NUM : E.VALUE) : run(X, of, l.filter((v) => v !== null)); });
for (const [n, of, what] of [['DSUM', 'SUM', 'Adds the values in the rows that match the conditions.'], ['DAVERAGE', 'AVERAGE', 'The average in the rows that match the conditions.'], ['DCOUNT', 'COUNT', 'Counts the numbers in the rows that match the conditions.'], ['DCOUNTA', 'COUNTA', 'Counts the values in the rows that match the conditions.'], ['DMAX', 'MAX', 'The largest value in the rows that match the conditions.'], ['DMIN', 'MIN', 'The smallest value in the rows that match the conditions.'], ['DPRODUCT', 'PRODUCT', 'Multiplies the values in the rows that match the conditions.'], ['DSTDEV', 'STDEV.S', 'The standard deviation of a sample, from the rows that match the conditions.'], ['DSTDEVP', 'STDEV.P', 'The standard deviation of a whole population, from the rows that match the conditions.'], ['DVAR', 'VAR.S', 'The variance of a sample, from the rows that match the conditions.'], ['DVARP', 'VAR.P', 'The variance of a whole population, from the rows that match the conditions.'], ['DGET', 'DGET', 'The value in the only row that matches the conditions.']]) dfun(n, of, what);

Object.assign(Sheets, { wild, isWild, condition, seek, sumOf: sum, meanOf: mean, flatten: flat });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
