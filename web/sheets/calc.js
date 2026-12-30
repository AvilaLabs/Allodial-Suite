// Works out a formula. Its tree is turned into functions that call each other, once for all the cells that share it. Nothing in a
// formula ever becomes a script. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./parse.js') : globalThis.Sheets;
const { ROWS, COLS, Err, E, Arr, isErr, plain, near, textOrder, readNumber, resolve } = Sheets;

const MOST = 1 << 22; // cells in one array
const LONG = 32767; // letters in one cell, as in Excel

/** Some cells of a sheet, before anybody has looked into them. */
class Ref {
  constructor(sheet, r1, c1, r2, c2) { this.sheet = sheet; this.r1 = r1; this.c1 = c1; this.r2 = r2; this.c2 = c2; }
  get h() { return this.r2 - this.r1 + 1; }
  get w() { return this.c2 - this.c1 + 1; }
}
/** Several ranges at once, (A1:A3,C5). */
class Areas { constructor(list) { this.list = list; } }
/** A LAMBDA. `call(X, values)` works it out. */
class Fn { constructor(n, call) { this.n = n; this.call = call; } }

// ---- one kind into another ------------------------------------------------------------------------------------------

/** A number, or an error. */
function toNum(v) {
  if (typeof v === 'number') return v;
  if (v === null) return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') { const n = readNumber(v); return n ? n.v : E.VALUE; }
  if (isErr(v)) return v;
  return E.VALUE;
}
function toText(v) {
  if (typeof v === 'string') return v;
  if (v === null) return '';
  if (typeof v === 'number') return plain(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (isErr(v)) return v;
  return E.VALUE;
}
function toBool(v) {
  if (typeof v === 'boolean') return v;
  if (v === null) return false;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return /^true$/i.test(v) ? true : /^false$/i.test(v) ? false : E.VALUE;
  return isErr(v) ? v : E.VALUE;
}
const fail = (e) => { throw e; };
const need = (ok, e = E.NUM) => { if (!ok) throw e; };

/** The value of a single cell, or all of them in an array. */
function deref(X, v) {
  if (v instanceof Ref) return v.r1 === v.r2 && v.c1 === v.c2 ? X.book.read(v.sheet, v.r1, v.c1) : toArr(X, v);
  if (v instanceof Areas) return E.VALUE;
  return v;
}
function room(X, h, w) { if (h * w > MOST) throw E.CALC; X.book.spend(h * w >> 3); }
function toArr(X, v) {
  if (v instanceof Arr) return v;
  if (v instanceof Ref) {
    const { h, w, sheet, r1, c1 } = v, d = new Array(h * w).fill(null);
    room(X, h, w);
    for (let r = sheet.next(r1); r <= v.r2; r = sheet.next(r + 1)) {
      const cells = sheet.rows[r]?.cells;
      if (!cells) continue;
      for (let c = c1, e = Math.min(v.c2, cells.length - 1), at = (r - r1) * w; c <= e; c++, at++) if (cells[c]) d[at] = X.book.read(sheet, r, c);
    }
    return new Arr(h, w, d);
  }
  if (v instanceof Areas) throw E.VALUE;
  return new Arr(1, 1, [v === undefined ? null : v]);
}
/** Calls `f(value, row, column)` for everything in there. Empty cells of a sheet are left out. */
function each(X, v, f) {
  if (v instanceof Ref) {
    const { sheet, r1, c1 } = v;
    for (let r = sheet.next(r1); r <= v.r2; r = sheet.next(r + 1)) {
      const cells = sheet.rows[r]?.cells;
      if (!cells) continue;
      for (let c = c1, e = Math.min(v.c2, cells.length - 1); c <= e; c++) {
        const cell = cells[c];
        if (cell === undefined || cell === null) continue;
        const x = cell.dirty ? X.book.read(sheet, r, c) : cell.val;
        if (x !== null) f(x, r - r1, c - c1);
      }
    }
    X.book.spend((v.r2 - r1 >> 6) + 1);
  } else if (v instanceof Arr) { for (let i = 0; i < v.d.length; i++) f(v.d[i], Math.floor(i / v.w), i % v.w); } else if (v instanceof Areas) v.list.forEach((x) => each(X, x, f));
  else if (v !== undefined) f(v, 0, 0);
}
/** The numbers in an argument the way SUM sees them. In cells only real numbers count, written into the formula also "5" and TRUE. */
function numbers(X, v, out = []) {
  if (v instanceof Ref || v instanceof Arr || v instanceof Areas) each(X, v, (x) => { if (typeof x === 'number') out.push(x); else if (isErr(x)) throw x; });
  else if (v !== undefined) { const n = toNum(v); if (isErr(n)) throw n; out.push(n); }
  return out;
}

// ---- operators --------------------------------------------------------------------------------------------------------

/** −1, 0 or 1. Numbers come before text, and text before TRUE and FALSE. An empty cell is like 0 or "". */
function compare(a, b) {
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  const x = typeof a, y = typeof b;
  if (x === 'number' && y === 'number') return a === b || near(a, b) ? 0 : a < b ? -1 : 1;
  if (x === y) return x === 'string' ? textOrder(a, b) : a === b ? 0 : a ? 1 : -1;
  const k = { number: 0, string: 1, boolean: 2 };
  return k[x] < k[y] ? -1 : 1;
}
const math = (f) => (a, b) => {
  if (typeof a !== 'number' && isErr((a = toNum(a)))) return a;
  if (typeof b !== 'number' && isErr((b = toNum(b)))) return b;
  const x = f(a, b);
  return typeof x === 'number' && !isFinite(x) ? E.NUM : x === 0 ? 0 : x;
};
const test = (f) => (a, b) => (isErr(a) ? a : isErr(b) ? b : f(compare(a, b)));
function power(a, b) {
  if (a === 0 && b === 0) return E.NUM;
  if (a === 0 && b < 0) return E.DIV;
  if (a < 0 && !Number.isInteger(b)) { // the cube root of −8 is −2
    const n = 1 / b;
    return Math.abs(n - Math.round(n)) < 1e-9 && Math.round(n) % 2 !== 0 ? -((-a) ** b) : E.NUM;
  }
  return a ** b;
}
const OPS = {
  '+': math((a, b) => a + b), '-': math((a, b) => a - b), '*': math((a, b) => a * b), '/': math((a, b) => (b === 0 ? E.DIV : a / b)), '^': math(power),
  '&': (a, b) => { a = toText(a); if (isErr(a)) return a; b = toText(b); return isErr(b) ? b : a.length + b.length > LONG ? E.VALUE : a + b; },
  '=': test((x) => x === 0), '<>': test((x) => x !== 0), '<': test((x) => x < 0), '>': test((x) => x > 0), '<=': test((x) => x <= 0), '>=': test((x) => x >= 0),
};
/** Works on arrays value by value. One row or column is used again and again, and where nothing fits there is #N/A. */
function lift2(X, f, a, b) {
  const p = a instanceof Arr, q = b instanceof Arr;
  if (!p && !q) return f(a, b);
  const ah = p ? a.h : 1, aw = p ? a.w : 1, bh = q ? b.h : 1, bw = q ? b.w : 1, h = Math.max(ah, bh), w = Math.max(aw, bw);
  room(X, h, w);
  const d = new Array(h * w);
  for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) {
    const x = p ? ((ah > 1 && r >= ah) || (aw > 1 && c >= aw) ? E.NA : a.d[(ah > 1 ? r : 0) * aw + (aw > 1 ? c : 0)]) : a;
    const y = q ? ((bh > 1 && r >= bh) || (bw > 1 && c >= bw) ? E.NA : b.d[(bh > 1 ? r : 0) * bw + (bw > 1 ? c : 0)]) : b;
    d[i] = f(x, y);
  }
  return new Arr(h, w, d);
}
function lift1(X, f, a) { if (!(a instanceof Arr)) return f(a); room(X, a.h, a.w); return new Arr(a.h, a.w, a.d.map(f)); }

// ---- functions -----------------------------------------------------------------------------------------------------------
//
// Each is put in with def(name, kinds, words, what, does). The kinds say what it takes. A small letter for one value, which is worked
// out for each one if there are many: n number, i whole number, t text, b true or false, v anything, e anything and errors too.
// For everything at once: a as it is, m an array, l all numbers in it, r a reference, f a LAMBDA, x not worked out yet. What comes behind
// a / can be left out, and what is in brackets can come again and again. A ! in front gives the function X, which knows where it is.

const FUNCTIONS = new Map();
function def(name, kinds, words, what, does, more = {}) {
  const own = kinds[0] === '!', k = own ? kinds.slice(1) : kinds, m = /^([a-z]*)(?:\/([a-z]*))?(?:\((\w+)\))?$/.exec(k);
  const must = m[1], may = m[2] || '', again = m[3] || '';
  const f = { name, own, must: must + (must || !again ? '' : again), may, again, words, what, does, volatile: false, ...more };
  f.base = f.must.length + may.length; f.least = f.must.length; f.most = again ? 255 : f.base;
  f.kind = (i) => { const s = f.must + may; return i < s.length ? s[i] : again[(i - s.length) % again.length]; };
  FUNCTIONS.set(name, f);
}
const alias = (name, of, more) => FUNCTIONS.set(name, { ...FUNCTIONS.get(of), name, alias: of, ...more });

const SCALAR = 'nitbve';
const convert = {
  n: (v) => { const x = toNum(v); return isErr(x) ? fail(x) : x; },
  i: (v) => { const x = toNum(v); return isErr(x) ? fail(x) : Math.trunc(fifteenIfClose(x)); },
  t: (v) => { const x = toText(v); return isErr(x) ? fail(x) : x; },
  b: (v) => { const x = toBool(v); return isErr(x) ? fail(x) : x; },
  v: (v) => (isErr(v) ? fail(v) : v),
  e: (v) => v,
};
// 2.9999999999999996 is 3 for Excel, which cuts off after 15 digits.
const fifteenIfClose = (x) => (Number.isInteger(x) ? x : Sheets.fifteen(x));
const EMPTY = { n: 0, i: 0, t: '', b: false, v: null, e: null };

function call(f, args) {
  const n = args.length, kinds = Array.from({ length: n }, (_, i) => f.kind(i)), one = kinds.map((k) => SCALAR.includes(k)), must = f.least, { does, own } = f;
  const run = (X, a) => {
    try { const v = own ? does(X, ...a) : does(...a); return typeof v === 'number' ? (isFinite(v) ? (v === 0 ? 0 : v) : E.NUM) : v === undefined ? null : v; } catch (e) { if (e instanceof Err) return e; throw e; }
  };
  const get = (k, v, i) => (v === undefined ? (i < must ? EMPTY[k] : undefined) : convert[k](v));
  return (X) => {
    const a = new Array(n);
    let many = false;
    try {
      for (let i = 0; i < n; i++) {
        const k = kinds[i], g = args[i];
        if (k === 'x') { a[i] = g; continue; }
        if (g.none) { a[i] = undefined; if (i < must && !one[i]) a[i] = null; continue; }
        if (one[i]) { const v = g.val(X); if (v instanceof Arr) many = true; else if (v instanceof Fn) return E.CALC; a[i] = v; continue; }
        const v = g.raw(X);
        if (k === 'a') a[i] = v;
        else if (k === 'l') { if (isErr(v)) return v; a[i] = numbers(X, v); }
        else if (k === 'm') { if (isErr(v)) return v; a[i] = toArr(X, v); }
        else if (k === 'r') { if (isErr(v)) return v; if (!(v instanceof Ref || v instanceof Areas)) return E.VALUE; a[i] = v; }
        else if (k === 'f') { if (isErr(v)) return v; if (!(v instanceof Fn)) return E.VALUE; a[i] = v; }
      }
      if (!many) { for (let i = 0; i < n; i++) if (one[i]) a[i] = get(kinds[i], a[i], i); return run(X, a); }
    } catch (e) { if (e instanceof Err) return e; throw e; }
    let h = 1, w = 1;
    for (let i = 0; i < n; i++) if (one[i] && a[i] instanceof Arr) { h = Math.max(h, a[i].h); w = Math.max(w, a[i].w); }
    if (h * w > MOST) return E.CALC;
    X.book.spend(h * w);
    const d = new Array(h * w), b = a.slice();
    for (let r = 0, at = 0; r < h; r++) for (let c = 0; c < w; c++, at++) {
      try {
        for (let i = 0; i < n; i++) if (one[i]) {
          let v = a[i];
          if (v instanceof Arr) v = (v.h > 1 && r >= v.h) || (v.w > 1 && c >= v.w) ? E.NA : v.d[(v.h > 1 ? r : 0) * v.w + (v.w > 1 ? c : 0)];
          b[i] = get(kinds[i], v, i);
        }
        let v = deref(X, run(X, b));
        if (v instanceof Arr) v = v.d.length === 1 ? v.d[0] : f.first ? v.d[0] : E.CALC;
        d[at] = v;
      } catch (e) { if (!(e instanceof Err)) throw e; d[at] = e; }
    }
    return new Arr(h, w, d);
  };
}

// ---- from tree to functions ------------------------------------------------------------------------------------------------

/** Both ways to ask a part of a formula: `val` gives a value or an array, and `raw` may give a reference. */
const both = (val, raw = val) => ({ val, raw });
const still = (v) => both(() => v);

function build(t, f, scope) {
  switch (t.t) {
    case 'num': case 'text': case 'bool': case 'err': case 'arr': return still(t.v);
    case 'none': return { ...still(null), none: true };
    case 'group': return build(t.a, f, scope);
    case 'ref': return reference(f.parts[t.i]);
    case 'name': return name(t.v, scope);
    case 'bin': {
      const a = build(t.a, f, scope).val, b = build(t.b, f, scope).val, op = OPS[t.op];
      return both((X) => { const x = a(X), y = b(X); return x instanceof Arr || y instanceof Arr ? lift2(X, op, x, y) : op(x, y); });
    }
    case 'un': {
      const a = build(t.a, f, scope).val;
      if (t.op === '+') return both(a);
      const minus = (v) => { v = toNum(v); return isErr(v) ? v : v === 0 ? 0 : -v; };
      return both((X) => lift1(X, minus, a(X)));
    }
    case 'pct': { const a = build(t.a, f, scope).val, p = (v) => { v = toNum(v); return isErr(v) ? v : v / 100; }; return both((X) => lift1(X, p, a(X))); }
    case 'one': { const a = build(t.a, f, scope).raw; return both((X) => meet(X, a(X))); }
    case 'spill': {
      const a = build(t.a, f, scope).raw, raw = (X) => {
        const v = a(X);
        if (isErr(v)) return v;
        if (!(v instanceof Ref) || v.h > 1 || v.w > 1) return E.REF;
        const x = X.book.read(v.sheet, v.r1, v.c1), cell = v.sheet.rows[v.r1]?.cells[v.c1];
        if (!cell?.arr) return isErr(x) ? x : E.REF;
        return new Ref(v.sheet, v.r1, v.c1, v.r1 + cell.arr.h - 1, v.c1 + cell.arr.w - 1);
      };
      return both((X) => deref(X, raw(X)), raw);
    }
    case 'span': case 'cross': {
      const a = build(t.a, f, scope).raw, b = build(t.b, f, scope).raw, cross = t.t === 'cross', raw = (X) => {
        const x = a(X), y = b(X);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        if (!(x instanceof Ref) || !(y instanceof Ref) || x.sheet !== y.sheet) return E.VALUE;
        if (!cross) return new Ref(x.sheet, Math.min(x.r1, y.r1), Math.min(x.c1, y.c1), Math.max(x.r2, y.r2), Math.max(x.c2, y.c2));
        const r = new Ref(x.sheet, Math.max(x.r1, y.r1), Math.max(x.c1, y.c1), Math.min(x.r2, y.r2), Math.min(x.c2, y.c2));
        return r.r1 > r.r2 || r.c1 > r.c2 ? E.NULL : r;
      };
      return both((X) => deref(X, raw(X)), raw);
    }
    case 'union': {
      const all = t.all.map((x) => build(x, f, scope).raw);
      return both(() => E.VALUE, (X) => { const list = []; for (const g of all) { const v = g(X); if (isErr(v)) return v; if (v instanceof Areas) list.push(...v.list); else if (v instanceof Ref) list.push(v); else return E.VALUE; } return new Areas(list); });
    }
    case 'apply': { const g = build(t.f, f, scope).raw, args = t.args.map((x) => build(x, f, scope)); return applied((X) => g(X), args); }
    case 'call': return calling(t, f, scope);
    default: return still(E.VALUE);
  }
}
function reference(p) {
  if (p.k === 'cell') {
    const { s, r1, R1, c1, C1 } = p;
    const at = (X) => { const r = R1 ? r1 : X.r + r1, c = C1 ? c1 : X.c + c1; return r < 0 || c < 0 || r >= ROWS || c >= COLS ? null : [r, c]; };
    return both((X) => {
      const r = R1 ? r1 : X.r + r1, c = C1 ? c1 : X.c + c1, sheet = s === null ? X.sheet : X.book.sheet(s);
      if (r < 0 || c < 0 || r >= ROWS || c >= COLS || !sheet) return E.REF;
      const cell = sheet.rows[r]?.cells[c];
      return cell ? (cell.dirty ? X.book.read(sheet, r, c) : cell.val) : null;
    }, (X) => { const sheet = s === null ? X.sheet : X.book.sheet(s), q = at(X); return q && sheet ? new Ref(sheet, q[0], q[1], q[0], q[1]) : E.REF; });
  }
  const raw = (X) => { const q = resolve(p, X.r, X.c), sheet = p.s === null ? X.sheet : X.book.sheet(p.s); return q && sheet ? new Ref(sheet, q.r1, q.c1, q.r2, q.c2) : E.REF; };
  return both((X) => deref(X, raw(X)), raw);
}
/** Names are either from a LET or LAMBDA around this, or from the list of names of the file. */
function name(v, scope) {
  const low = v.toLowerCase();
  let up = 0;
  for (let s = scope; s; s = s.up, up++) if (s.name === low) { const n = up, raw = (X) => { let e = X.env; for (let i = 0; i < n; i++) e = e.up; return e.v; }; return both((X) => deref(X, raw(X)), raw); }
  const raw = (X) => { const d = X.book.name(low); return d ? inName(X, () => compiled(d).raw({ book: X.book, sheet: X.sheet, r: X.r, c: X.c, env: null })) : FUNCTIONS.has(low.toUpperCase()) ? handed(low.toUpperCase()) : E.NAME; };
  return both((X) => { const v = raw(X); return v instanceof Fn && v.n === -1 ? E.NAME : deref(X, v); }, raw);
}
/** SUM without brackets, as in BYROW(A1:C9,SUM). */
const handed = (n) => Object.assign(new Fn(-1, (X, values) => { const d = FUNCTIONS.get(n); return values.length < d.least || values.length > d.most ? E.VALUE : call(d, values.map((v) => (v === undefined ? { ...still(null), none: true } : both((Y) => deref(Y, v), () => v))))(X); }), { two: FUNCTIONS.get(n).least === 2 });
function inName(X, f) { if (++X.book.deep > 300) { X.book.deep = 0; throw E.CALC; } try { return f(); } finally { if (X.book.deep > 0) X.book.deep--; } }
/** The one value a range has in the row or column of the formula, which older versions of Excel took without asking. */
function meet(X, v) {
  if (v instanceof Arr) return v.d[0] ?? null;
  if (!(v instanceof Ref)) return v instanceof Areas ? E.VALUE : v;
  let { r1, c1, r2, c2 } = v;
  if (r1 !== r2) { if (X.r < r1 || X.r > r2) return E.VALUE; r1 = X.r; }
  if (c1 !== c2) { if (X.c < c1 || X.c > c2) return E.VALUE; c1 = X.c; }
  return X.book.read(v.sheet, r1, c1);
}
function applied(get, args) {
  const raw = (X) => {
    const g = get(X);
    if (isErr(g)) return g;
    if (!(g instanceof Fn)) return E.VALUE;
    if (g.n >= 0 && args.length > g.n) return E.VALUE;
    return g.call(X, args.map((a) => (a.none ? undefined : a.raw(X))));
  };
  return both((X) => deref(X, raw(X)), raw);
}

class Mistake extends Error {}
const SPECIAL = {
  LET(t, f, scope) {
    const n = t.args.length;
    if (n < 3 || n % 2 === 0) throw new Mistake('LET needs pairs of a name and a value, and then a formula.');
    const vals = [];
    for (let i = 0; i < n - 1; i += 2) { const x = t.args[i]; if (x.t !== 'name') throw new Mistake('Names in LET must be single words.'); vals.push(build(t.args[i + 1], f, scope).raw); scope = { name: x.v.toLowerCase(), up: scope }; }
    const end = build(t.args[n - 1], f, scope), inner = (X) => { let env = X.env; const Y = { ...X }; for (const g of vals) { Y.env = env; env = { v: g({ ...Y }), up: env }; } Y.env = env; return Y; };
    return both((X) => end.val(inner(X)), (X) => end.raw(inner(X)));
  },
  LAMBDA(t, f, scope) {
    const n = t.args.length - 1;
    if (n < 0) throw new Mistake('LAMBDA needs a formula.');
    for (let i = 0; i < n; i++) { const x = t.args[i]; if (x.t !== 'name') throw new Mistake('Names in LAMBDA must be single words.'); scope = { name: x.v.toLowerCase(), up: scope }; }
    const body = build(t.args[n], f, scope).raw;
    return both((X) => new Fn(n, (Y, values) => {
      if (values.length > n) return E.VALUE;
      let env = X.env;
      for (let i = 0; i < n; i++) env = { v: values[i] === undefined ? null : values[i], up: env, none: values[i] === undefined };
      Y.book.spend(20);
      return inName(Y, () => body({ book: X.book, sheet: X.sheet, r: X.r, c: X.c, env }));
    }));
  },
  IF(t, f, scope) {
    count(t, 'IF', 2, 3);
    const [q, a, b] = t.args.map((x) => build(x, f, scope)), no = b || still(false);
    const pick = (raw) => (X) => {
      const v = q.val(X);
      if (v instanceof Arr) {
        const x = v.d.some((y) => !isErr(y) && toBool(y) === true) ? a.val(X) : null, y = v.d.some((z) => !isErr(z) && toBool(z) === false) ? no.val(X) : null;
        return lift2(X, (p, z) => (isErr(p) ? p : p ? z[0] : z[1]), lift1(X, (p) => (isErr(p) ? p : toBool(p)), v), lift2(X, (g, k) => [g, k], x, y));
      }
      const w = toBool(v);
      if (isErr(w)) return w;
      const g = w ? a : no;
      return raw ? g.raw(X) : g.val(X);
    };
    return both(pick(false), pick(true));
  },
};
function count(t, name, least, most) {
  const n = t.args.length;
  if (n < least) throw new Mistake(`${name} needs ${least === most ? '' : 'at least '}${least} ${least === 1 ? 'value' : 'values'}.`);
  if (n > most) throw new Mistake(most ? `${name} takes at most ${most} ${most === 1 ? 'value' : 'values'}.` : `${name} doesn’t take any values.`);
}
function calling(t, f, scope) {
  const low = t.f.toLowerCase();
  for (let s = scope; s; s = s.up) if (s.name === low) { const g = name(t.f, scope).raw; return applied(g, t.args.map((x) => build(x, f, scope))); }
  if (Object.hasOwn(SPECIAL, t.f)) return SPECIAL[t.f](t, f, scope);
  const d = FUNCTIONS.get(t.f);
  if (!d) { // maybe a LAMBDA that has a name in this file
    const g = name(t.f, null).raw, args = t.args.map((x) => build(x, f, scope));
    return applied((X) => (X.book.name(low) ? g(X) : E.NAME), args);
  }
  count(t, t.f, d.least, d.most);
  if (d.again && t.args.length > d.base && (t.args.length - d.base) % d.again.length) throw new Mistake(`${t.f} needs ${d.words}.`);
  if (d.volatile) f.volatile = true;
  if (d.where) f.where = true;
  // A function such as SUM can be handed to MAP or BYROW without its brackets, but here it is called.
  const raw = call(d, t.args.map((x) => build(x, f, scope)));
  return both((X) => deref(X, raw(X)), raw);
}

/** The formula ready to run. Whatever is wrong with it is in `mistake`. */
function compiled(f) {
  if (f.run) return f.run;
  if (!f.tree) return (f.run = still(E.NAME));
  try {
    const run = build(f.tree, f, null), t = f.tree;
    // When the last step is a sum or difference that comes out as next to nothing, Excel makes it nothing. 0.5-0.4-0.1 is 0.
    if (t.t === 'bin' && (t.op === '+' || t.op === '-')) {
      const a = build(t.a, f, null).val, b = build(t.b, f, null).val, op = OPS[t.op];
      const last = (x, y) => { const v = op(x, y); return typeof v === 'number' && v !== 0 && Math.abs(v) < 3.6e-15 * Math.abs(toNum(x)) ? 0 : v; };
      run.val = run.raw = (X) => { const x = a(X), y = b(X); return x instanceof Arr || y instanceof Arr ? lift2(X, last, x, y) : last(x, y); };
    }
    f.run = run;
  } catch (e) {
    if (e instanceof RangeError) { f.mistake = 'This formula has too many levels.'; return (f.run = still(E.CALC)); }
    if (!(e instanceof Mistake)) throw e;
    f.mistake = e.message;
    f.run = still(E.VALUE);
  }
  return f.run;
}

Object.assign(Sheets, { Ref, Areas, Fn, FUNCTIONS, def, alias, compiled, toNum, toText, toBool, toArr, deref, each, numbersIn: numbers, compare, need, power, lift2, lift1, MOST, LONG, SPECIAL_WORDS: {
  IF: ['question, value if true, [value if false]', 'Gives one value if something is true and another one if it isn’t.'],
  LET: ['name, value, …, formula', 'Gives names to values, so that a formula can use them more than once.'],
  LAMBDA: ['[name], …, formula', 'Makes a function of your own.'],
} });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
