// Reads formulas. A formula is kept as pieces of text with references between them. The references count from the cell the
// formula is in, so a thousand copies of one formula down a column are one formula. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./numbers.js') : globalThis.Sheets;
const { ROWS, COLS, E, ERRORS, colName, colIndex, readName } = Sheets;

// A reference is { k, s, r1, R1, c1, C1, r2, R2, c2, C2 }. `k` is cell, range, cols, rows or gone, and `s` the sheet's id, or null for
// the sheet it is in. r1 is a row if R1 is true, as in $1, and otherwise how many rows below the formula it is.

const DEEP = 200; // brackets inside of brackets

// ---- from text ---------------------------------------------------------------------------------------------------

const SHEET = String.raw`(?:'((?:[^']|'')+)'|([A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]*))!`;
const CELL = String.raw`(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6})`;
const AFTER = String.raw`(?![\w.(\u0080-\uffff])`;
const FIND = new RegExp([
  String.raw`"(?:[^"]|"")*"?`, // a text
  `(?:${SHEET})?(?:${CELL}(?::${CELL})?${AFTER}|(\\$?)([A-Za-z]{1,3}):(\\$?)([A-Za-z]{1,3})${AFTER}|(\\$?)([1-9]\\d{0,6}):(\\$?)([1-9]\\d{0,6})${AFTER}|#REF!)`,
  String.raw`#(?:N\/A|[A-Z]+(?:\/0)?[!?])`,
  String.raw`[A-Za-z_\\\u0080-\uffff][\w.?\\\u0080-\uffff]*`,
  String.raw`(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`,
].join('|'), 'gi');

const cell = (R1, r1, C1, c1, s, r, c) => ({ k: 'cell', s, r1: R1 ? r1 : r1 - r, R1, c1: C1 ? c1 : c1 - c, C1 });
const inside = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

/** Cuts the text after the = into pieces. `sheetId(name)` gives a sheet's id. */
function pieces(text, r, c, sheetId, spots) {
  const out = [];
  let at = 0, m;
  FIND.lastIndex = 0;
  while ((m = FIND.exec(text))) {
    if (m[0] === '') { FIND.lastIndex++; continue; }
    const named = m[1] !== undefined || m[2] !== undefined;
    let ref = null;
    if (m[6] !== undefined || m[12] !== undefined || m[16] !== undefined || (named && /#REF!$/i.test(m[0]))) {
      const s = named ? sheetId(m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2]) : null;
      if (named && !s) ref = { k: 'gone', s: null };
      else if (m[6] !== undefined) {
        const r1 = +m[6] - 1, c1 = colIndex(m[4]);
        if (!inside(r1, c1)) ref = null;
        else if (m[10] === undefined) ref = cell(!!m[5], r1, !!m[3], c1, s, r, c);
        else {
          const r2 = +m[10] - 1, c2 = colIndex(m[8]);
          if (inside(r2, c2)) ref = range({ s, r1, R1: !!m[5], c1, C1: !!m[3], r2, R2: !!m[9], c2, C2: !!m[7] }, r, c);
        }
      } else if (m[12] !== undefined) {
        const c1 = colIndex(m[12]), c2 = colIndex(m[14]);
        if (c1 < COLS && c2 < COLS) ref = range({ k: 'cols', s, r1: 0, R1: true, c1, C1: !!m[11], r2: ROWS - 1, R2: true, c2, C2: !!m[13] }, r, c);
      } else if (m[16] !== undefined) {
        const r1 = +m[16] - 1, r2 = +m[18] - 1;
        if (r1 < ROWS && r2 < ROWS) ref = range({ k: 'rows', s, r1, R1: !!m[15], c1: 0, C1: true, r2, R2: !!m[17], c2: COLS - 1, C2: true }, r, c);
      } else ref = { k: 'gone', s };
    } else if (/^#REF!$/i.test(m[0])) ref = { k: 'gone', s: null };
    if (!ref) continue;
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push(ref);
    at = FIND.lastIndex;
    spots?.push({ from: m.index, to: at, ref });
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
/** From rows and columns of the sheet to a reference, with its corners in order. */
function range(x, r, c) {
  let { k = 'range', s, r1, R1, c1, C1, r2, R2, c2, C2 } = x;
  if (r1 > r2) [r1, R1, r2, R2] = [r2, R2, r1, R1];
  if (c1 > c2) [c1, C1, c2, C2] = [c2, C2, c1, C1];
  return { k, s, r1: R1 ? r1 : r1 - r, R1, c1: C1 ? c1 : c1 - c, C1, r2: R2 ? r2 : r2 - r, R2, c2: C2 ? c2 : c2 - c, C2 };
}

/** The rows and columns a reference means for a formula at `r`, `c`, or null if they are outside of the sheet. */
function resolve(x, r, c) {
  if (x.k === 'gone') return null;
  let r1 = x.R1 ? x.r1 : r + x.r1, c1 = x.C1 ? x.c1 : c + x.c1;
  if (x.k === 'cell') return inside(r1, c1) ? { r1, c1, r2: r1, c2: c1 } : null;
  let r2 = x.R2 ? x.r2 : r + x.r2, c2 = x.C2 ? x.c2 : c + x.c2;
  if (!inside(r1, c1) || !inside(r2, c2)) return null;
  return { r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
}

// ---- words of a formula ----------------------------------------------------------------------------------------------

class Wrong extends Error {}
const wrong = (say) => { throw new Wrong(say); };
const WORDS = /\s+|"((?:[^"]|"")*)"|#(?:N\/A|[A-Z]+(?:\/0)?[!?])|((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_\\\u0080-\uffff][\w.?\\\u0080-\uffff]*)|<=|>=|<>|[-+*/^&=<>%(),;{}:@#!]/gy;

function words(parts) {
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (typeof p !== 'string') { out.push({ t: 'ref', i }); continue; }
    WORDS.lastIndex = 0;
    while (WORDS.lastIndex < p.length) {
      const at = WORDS.lastIndex, m = WORDS.exec(p);
      if (!m) wrong(p[at] === '"' ? 'Missing closing quote.' : `“${p[at]}” doesn’t belong here.`);
      const x = m[0];
      if (m[1] !== undefined) out.push({ t: 'text', v: m[1].replace(/""/g, '"') });
      else if (m[2] !== undefined) out.push({ t: 'num', v: Sheets.fifteen(+x) });
      else if (m[3] !== undefined) out.push({ t: 'word', v: x });
      else if (/^\s/.test(x)) out.push({ t: 'space' });
      else if (x.length > 2 && x[0] === '#') { const e = ERRORS.get(x.toUpperCase()); if (!e) wrong(`${x} isn’t a valid error value.`); out.push({ t: 'err', v: e }); }
      else out.push({ t: x });
    }
  }
  // A space only means something between two references. Everywhere else it can go.
  const ends = (x) => x && (x.t === 'ref' || x.t === ')' || x.t === 'word' || x.t === '#'), starts = (x) => x && (x.t === 'ref' || x.t === '(' || x.t === 'word');
  return out.filter((x, i) => x.t !== 'space' || (ends(out[i - 1]) && starts(out[i + 1])));
}

// ---- the tree ----------------------------------------------------------------------------------------------------

const LEVEL = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };
function tree(parts) {
  const w = words(parts);
  let i = 0, deep = 0;
  const is = (t) => w[i]?.t === t, take = (t) => { if (!is(t)) wrong(w[i] ? 'Something is missing or out of place.' : t === ')' ? 'Missing closing parenthesis.' : 'The formula is incomplete.'); return w[i++]; };
  function binary(level) {
    if (level > 5) return unary();
    let a = binary(level + 1);
    while (w[i] && LEVEL[w[i].t] === level) { const op = w[i++].t; a = { t: 'bin', op, a, b: binary(level + 1) }; }
    return a;
  }
  function unary() {
    if (is('-') || is('+') || is('@')) {
      if (++deep > DEEP) wrong('This formula has too many levels.');
      const op = w[i++].t, a = unary();
      deep--;
      return op === '@' ? { t: 'one', a } : { t: 'un', op, a };
    }
    let a = refs();
    while (is('%')) { i++; a = { t: 'pct', a }; }
    return a;
  }
  // Ranges put together: A1:INDEX(…), and where two of them cross.
  function refs() {
    let a = corner();
    while (is('space')) { i++; a = { t: 'cross', a, b: corner() }; }
    return a;
  }
  function corner() {
    let a = atom();
    for (;;) {
      if (is('#')) { i++; a = { t: 'spill', a }; }
      else if (is(':')) { i++; a = { t: 'span', a, b: atom() }; }
      else if (is('(') && a.t !== 'num' && a.t !== 'text') { i++; a = { t: 'apply', f: a, args: list() }; }
      else return a;
    }
  }
  function list() {
    const args = [];
    if (++deep > DEEP) wrong('This formula has too many levels.');
    if (is(')')) { i++; deep--; return args; }
    for (;;) {
      args.push(is(',') || is(')') ? { t: 'none' } : binary(1));
      if (is(')')) { i++; deep--; return args; }
      if (!is(',') && w[i]?.t === ';') wrong('Use commas, not semicolons.');
      take(',');
    }
  }
  function atom() {
    const x = w[i++];
    if (!x) wrong('The formula is incomplete.');
    switch (x.t) {
      case 'num': return { t: 'num', v: x.v };
      case 'text': return { t: 'text', v: x.v };
      case 'err': return { t: 'err', v: x.v };
      case 'ref': return parts[x.i].k === 'gone' ? { t: 'err', v: E.REF, ref: true } : { t: 'ref', i: x.i };
      case 'word': {
        if (is('(')) { i++; return { t: 'call', f: x.v.toUpperCase().replace(/^(_XLFN\.|_XLWS\.|_XLUDF\.)+/, ''), args: list() }; }
        if (/^true$/i.test(x.v)) return { t: 'bool', v: true };
        if (/^false$/i.test(x.v)) return { t: 'bool', v: false };
        return { t: 'name', v: x.v };
      }
      case '(': {
        if (++deep > DEEP) wrong('This formula has too many levels.');
        let a = binary(1);
        if (is(',')) { const all = [a]; while (is(',')) { i++; all.push(binary(1)); } a = { t: 'union', all }; }
        take(')'); deep--;
        return { t: 'group', a };
      }
      case '{': {
        const rows = [[]];
        for (;;) {
          let sign = 1;
          if (is('-') || is('+')) sign = w[i++].t === '-' ? -1 : 1;
          const v = w[i++];
          if (v?.t === 'num') rows.at(-1).push(sign * v.v);
          else if (v?.t === 'text' || v?.t === 'err') rows.at(-1).push(v.v);
          else if (v?.t === 'word' && /^(true|false)$/i.test(v.v)) rows.at(-1).push(/^t/i.test(v.v));
          else if (v?.t === 'ref' && parts[v.i].k === 'gone') rows.at(-1).push(E.REF);
          else wrong('Curly brackets can only have plain values in them.');
          if (is(',')) i++; else if (is(';')) { i++; rows.push([]); } else break;
        }
        take('}');
        if (rows.some((r) => r.length !== rows[0].length)) wrong('The rows in the curly brackets have different lengths.');
        return { t: 'arr', v: Sheets.Arr.of(rows) };
      }
      default: return wrong(`“${x.t === 'space' ? ' ' : x.t}” doesn’t belong here.`);
    }
  }
  const a = binary(1);
  if (i < w.length) wrong(w[i].t === ')' ? 'Extra closing parenthesis.' : w[i].t === ',' ? 'Extra comma.' : 'Something is missing or out of place.');
  return a;
}

// ---- formulas ---------------------------------------------------------------------------------------------------------

/** One formula, for every cell that has it. `wrong` says what is wrong with it if it can't be read. */
class Formula {
  constructor(parts, key) {
    this.parts = parts; this.key = key; this.wrong = null; this.tree = null; this.run = null;
    this.refs = parts.filter((p) => typeof p !== 'string' && p.k !== 'gone');
    try { this.tree = tree(parts); } catch (e) { if (!(e instanceof Wrong) && !(e instanceof RangeError)) throw e; this.wrong = e instanceof Wrong ? e.message : 'This formula has too many levels.'; }
  }
}
const mark = (x) => (x.k === 'gone' ? '\u0001!' : `\u0001${x.s ?? ''}|${x.k}|${x.r1}${x.R1 ? '$' : ''}|${x.c1}${x.C1 ? '$' : ''}` + (x.k === 'cell' ? '\u0002' : `|${x.r2}${x.R2 ? '$' : ''}|${x.c2}${x.C2 ? '$' : ''}\u0002`));
const keyOf = (parts) => { let s = ''; for (const p of parts) s += typeof p === 'string' ? p : mark(p); return s; };
/** The formula made of these pieces. `known` keeps the ones there are already. */
function make(parts, known) {
  const key = keyOf(parts);
  let f = known?.get(key);
  if (!f) { f = new Formula(parts, key); known?.set(key, f); }
  return f;
}
/** Reads what somebody typed after the =. Names of functions become capitals. */
function parse(text, r, c, sheetId, known) {
  if (text.length > 8192) return broken(text, 'This is longer than 8192 characters.');
  const parts = pieces(text, r, c, sheetId).map((p) => (typeof p === 'string' ? p.replace(/"(?:[^"]|"")*"?|([A-Za-z_\\\u0080-\uffff][\w.?\\\u0080-\uffff]*)(?=\s*\()|\b(true|false)\b/gi, (all, f, b) => (f || b ? all.toUpperCase().replace(/^(_XLFN\.|_XLWS\.|_XLUDF\.)+/, '') : all)) : p));
  const f = make(parts, known);
  return f.wrong ? broken(text, f.wrong) : f;
}

/** Where the references in a text are, also while it is still being typed, as [{ from, to, ref }]. */
function spots(text, r, c, sheetId) { const l = []; if (text.length <= 8192) pieces(text, r, c, sheetId, l); return l; }

/** What can't be read is kept as it was typed. */
function broken(text, say) {
  const f = new Formula([], text);
  f.parts = [text]; f.raw = text; f.wrong = say; f.tree = null;
  return f;
}

const quoted = (name) => (/^[A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) && !/^R\d*C\d*$/i.test(name) && !/^(true|false)$/i.test(name) ? name : `'${name.replace(/'/g, "''")}'`);
/** One reference the way it is typed. */
function refText(x, r, c, sheetName) {
  const p = resolve(x, r, c), name = x.s === null ? null : sheetName(x.s);
  if (!p || (x.s !== null && name == null)) return '#REF!';
  const r1 = x.R1 ? x.r1 : r + x.r1, c1 = x.C1 ? x.c1 : c + x.c1, d = (on) => (on ? '$' : ''), head = name === null ? '' : quoted(name) + '!';
  if (x.k === 'cell') return head + d(x.C1) + colName(c1) + d(x.R1) + (r1 + 1);
  const r2 = x.R2 ? x.r2 : r + x.r2, c2 = x.C2 ? x.c2 : c + x.c2;
  if (x.k === 'cols') return `${head}${d(x.C1)}${colName(c1)}:${d(x.C2)}${colName(c2)}`;
  if (x.k === 'rows') return `${head}${d(x.R1)}${r1 + 1}:${d(x.R2)}${r2 + 1}`;
  return `${head}${d(x.C1)}${colName(c1)}${d(x.R1)}${r1 + 1}:${d(x.C2)}${colName(c2)}${d(x.R2)}${r2 + 1}`;
}
const textOf = (f, r, c, sheetName) => { let s = '='; for (const p of f.parts) s += typeof p === 'string' ? p : refText(p, r, c, sheetName); return s; };

/** The same formula with every reference changed by `how(ref)`. The same object if nothing changed. */
function mapRefs(f, how, known) {
  let any = false;
  const parts = f.parts.map((p) => { if (typeof p === 'string' || p.k === 'gone') return p; const q = how(p); if (q !== p) any = true; return q; });
  return any ? make(parts, known) : f;
}
/** A formula that was put into another cell. References that would leave the sheet are gone for good. */
const fit = (f, r, c, known) => mapRefs(f, (x) => (resolve(x, r, c) ? x : { k: 'gone', s: null }), known);

// ---- when rows and columns come and go ---------------------------------------------------------------------------------

/** Where the rows `a` to `b` are after `n` rows were put in at `at`, or taken away there if `n` is negative. Null if they are gone. */
function slide(a, b, at, n, most) {
  if (n > 0) { const x = a >= at ? a + n : a, y = b >= at ? b + n : b; return x >= most ? null : [x, Math.min(y, most - 1)]; }
  const end = at - n, x = a < at ? a : a >= end ? a + n : at, y = b < at ? b : b >= end ? b + n : at - 1;
  return x > y ? null : [x, y];
}
/** The formula after rows or columns were put in or taken away on the sheet `sheet`. (r, c) is where the formula was and (r2, c2) is
 *  where it is now. */
function shift(f, own, r, c, r2, c2, sheet, axis, at, n, known) {
  const down = axis === 'rows';
  return mapRefs(f, (x) => {
    const here = (x.s ?? own) === sheet, whole = x.k === (down ? 'cols' : 'rows');
    if (!here && r === r2 && c === c2) return x;
    const p = resolve(x, r, c);
    if (!p) return x;
    let { r1, c1, r2: re, c2: ce } = p;
    if (here && !whole) {
      const y = down ? slide(r1, re, at, n, ROWS) : slide(c1, ce, at, n, COLS);
      if (!y) return { k: 'gone', s: null };
      if (down) [r1, re] = y; else [c1, ce] = y;
    }
    // The corners keep their dollar signs.
    const out = { k: x.k, s: x.s, r1: x.R1 ? r1 : r1 - r2, R1: x.R1, c1: x.C1 ? c1 : c1 - c2, C1: x.C1 };
    if (x.k !== 'cell') Object.assign(out, { r2: x.R2 ? re : re - r2, R2: x.R2, c2: x.C2 ? ce : ce - c2, C2: x.C2 });
    return mark(out) === mark(x) ? x : out;
  }, known);
}
/** The formula after the cells in `area` of `sheet` were moved by (dr, dc), maybe to another sheet. `was` and `is` are where the
 *  formula was and is, as { s, r, c }. If not every row moved, or not all by as much, `dr` is a function that says where the rows from one
 *  to another are now, as [first, last], or null if some of them stayed. */
function moved(f, was, is, sheet, area, to, dr, dc, known) {
  return mapRefs(f, (x) => {
    const p = resolve(x, was.r, was.c), on = x.s ?? was.s;
    if (!p) return x;
    let { r1, c1, r2, c2 } = p, s = on;
    const now = on === sheet && r1 >= area.r1 && r2 <= area.r2 && c1 >= area.c1 && c2 <= area.c2 ? (typeof dr === 'function' ? dr(r1, r2) : [r1 + dr, r2 + dr]) : null;
    if (now) { [r1, r2] = now; c1 += dc; c2 += dc; s = to; }
    if (!inside(r1, c1) || !inside(r2, c2)) return { k: 'gone', s: null };
    const out = { k: x.k, s: s === is.s && x.s === null ? null : s, r1: x.R1 ? r1 : r1 - is.r, R1: x.R1, c1: x.C1 ? c1 : c1 - is.c, C1: x.C1 };
    if (x.k !== 'cell') Object.assign(out, { r2: x.R2 ? r2 : r2 - is.r, R2: x.R2, c2: x.C2 ? c2 : c2 - is.c, C2: x.C2 });
    return mark(out) === mark(x) ? x : out;
  }, known);
}

// ---- how a formula is written into a file -----------------------------------------------------------------------------
//
// References are in square brackets and use the names of rows and columns, so they stay right when others are put in on another
// computer. [1,4] is the cell in column 1 and row 4, [$1,.] is column 1 with a dollar sign in the row the formula is in (only on its own sheet),
// [1,4:1,9] is a range, [2:3] are whole columns, [,4:,9] whole rows, and [id!1,4] is on another sheet.

/** `places(sheetId)` gives { rows, cols }, whose slot(i) is the name of a place and find(name) goes back. */
function encode(f, own, r, c, places) {
  if (f.wrong) return '=!' + f.raw;
  let s = '=';
  for (const x of f.parts) {
    if (typeof x === 'string') { s += x; continue; }
    const p = resolve(x, r, c), at = p && places(x.s ?? own);
    if (!at) { s += '#REF!'; continue; }
    const here = x.s === null || x.s === own; // rows of another sheet come and go by themselves
    const row = (n, abs) => (abs ? '$' + at.rows.slot(n) : here && n === r ? '.' : at.rows.slot(n)), col = (n, abs) => (abs ? '$' + at.cols.slot(n) : here && n === c ? '.' : at.cols.slot(n));
    const r1 = x.R1 ? x.r1 : r + x.r1, c1 = x.C1 ? x.c1 : c + x.c1;
    s += '[' + (x.s === null ? '' : x.s + '!');
    if (x.k === 'cell') s += `${col(c1, x.C1)},${row(r1, x.R1)}]`;
    else {
      const r2 = x.R2 ? x.r2 : r + x.r2, c2 = x.C2 ? x.c2 : c + x.c2;
      s += x.k === 'cols' ? `${col(c1, x.C1)}:${col(c2, x.C2)}]` : x.k === 'rows' ? `,${row(r1, x.R1)}:,${row(r2, x.R2)}]` : `${col(c1, x.C1)},${row(r1, x.R1)}:${col(c2, x.C2)},${row(r2, x.R2)}]`;
    }
  }
  return s;
}
const TAKE = /"(?:[^"]|"")*"?|\[([^\]"]*)\]/g;
const ENDS = /^(?:([0-9A-Za-z]{1,20})!)?(?:(\$?)(\.|-?[\w+]+))?(?:,(\$?)(\.|-?[\w+]+))?(?::(?:(\$?)(\.|-?[\w+]+))?(?:,(\$?)(\.|-?[\w+]+))?)?$/;
/** Reads one. `lost` in the result is true if a place it names isn't there any more. The same text in the same column means the same formula
    in the rows from `lo` to `hi`, and in no other row if `lo` is infinite. */
function decode(src, own, r, c, places, known) {
  if (src[1] === '!') return { f: broken(src.slice(2), 'This formula can’t be read.'), lost: false, lo: Infinity };
  const parts = [], t = src;
  let at = 1, lost = false, lo = 0, hi = ROWS, m;
  TAKE.lastIndex = 1;
  while ((m = TAKE.exec(t))) {
    if (m[1] === undefined) continue;
    if (m.index > at) parts.push(t.slice(at, m.index));
    at = TAKE.lastIndex;
    const got = readRef(m[1], own, r, c, places);
    if (got.lost) lost = true;
    lo = Math.max(lo, got.lo); hi = Math.min(hi, got.hi);
    parts.push(got.ref);
  }
  if (at < t.length) parts.push(t.slice(at));
  const f = make(parts.flatMap((p) => (typeof p === 'string' && /#REF!/i.test(p) ? pieces(p, 0, 0, () => null) : [p])), known);
  return f.wrong ? { f: broken(textOf(f, r, c, () => null).slice(1), f.wrong), lost: false, lo: Infinity } : { f, lost, lo: lost ? Infinity : lo, hi };
}
const GONE = { k: 'gone', s: null };
function readRef(s, own, r, c, places) {
  const m = ENDS.exec(s), at = m && places(m[1] ?? own);
  if (!at) return { ref: GONE, lost: true, lo: Infinity };
  const sheet = m[1] ?? null, two = s.includes(':');
  const get = (t, axis, me, up) => {
    if (t === '.') return me;
    const name = readName(t, axis === at.rows ? ROWS : COLS);
    if (name === null) return NaN;
    const { i, live } = axis.find(name);
    if (!live) lost = true;
    return live ? i : two ? (up ? i - 1 : i) : NaN;
  };
  // A row that is named without a $ is as far from each cell as its number says, so the same text means something else in every row.
  const any = (t, abs) => t === undefined || t === '.' || abs;
  let lost = false, lo = any(m[5], m[4]) && any(m[9], m[8]) ? 0 : Infinity, hi = ROWS, k = 'cell', c1 = 0, c2 = COLS - 1, r1 = 0, r2 = ROWS - 1;
  if (two) k = m[3] === undefined ? 'rows' : m[5] === undefined ? 'cols' : 'range';
  if (m[3] !== undefined) c1 = get(m[3], at.cols, c, false);
  if (m[5] !== undefined) r1 = get(m[5], at.rows, r, false);
  if (!two) { if (m[3] === undefined || m[5] === undefined) return { ref: GONE, lost: true, lo: Infinity }; c2 = c1; r2 = r1; }
  else {
    if ((m[3] === undefined) !== (m[7] === undefined) || (m[5] === undefined) !== (m[9] === undefined)) return { ref: GONE, lost: true, lo: Infinity };
    if (m[7] !== undefined) c2 = get(m[7], at.cols, c, true);
    if (m[9] !== undefined) r2 = get(m[9], at.rows, r, true);
    // From the fixed end on, the other one is always on the same side of it.
    if (r1 > r2) lo = Infinity; else if (m[4] && !m[8]) lo = Math.max(lo, r1); else if (m[8] && !m[4]) hi = r2;
    // Ends that a sort has turned around still mean the cells between them.
    if (r1 > r2 && !lost) [r1, r2] = [r2, r1];
    if (c1 > c2 && !lost) [c1, c2] = [c2, c1];
  }
  if (!(r1 <= r2 && c1 <= c2 && inside(r1, c1) && inside(r2, c2))) return { ref: GONE, lost: true, lo: Infinity };
  const R1 = k === 'cols' || !!m[4], C1 = k === 'rows' || !!m[2], R2 = k === 'cols' || !!m[8], C2 = k === 'rows' || !!m[6];
  const ref = { k, s: sheet, r1: R1 ? r1 : r1 - r, R1, c1: C1 ? c1 : c1 - c, C1 };
  if (two) Object.assign(ref, { r2: R2 ? r2 : r2 - r, R2, c2: C2 ? c2 : c2 - c, C2 });
  return { ref, lost, lo, hi };
}

/** Pieces from the way Google Sheets writes formulas to the clipboard, R[-1]C[0]*2. */
function fromR1C1(text, r, c, sheetId, known) {
  const one = String.raw`R(?:\[(-?\d+)\]|(\d+))?C(?:\[(-?\d+)\]|(\d+))?`, find = new RegExp(`"(?:[^"]|"")*"|(?:${SHEET})?\\b${one}(?::${one})?(?![\\w(\\[])`, 'g'), parts = [];
  let at = 0, m;
  while ((m = find.exec(text))) {
    if (m[0][0] === '"') continue;
    const num = (rel, abs) => (abs !== undefined ? [abs - 1, true] : [+(rel || 0), false]), named = m[1] ?? m[2], s = named === undefined ? null : sheetId(named.replace(/''/g, "'")) || undefined;
    const [r1, R1] = num(m[3], m[4]), [c1, C1] = num(m[5], m[6]);
    let x = { k: 'cell', s, r1, R1, c1, C1 };
    if (m[0].slice(m[0].lastIndexOf('!') + 1).includes(':')) { const [r2, R2] = num(m[7], m[8]), [c2, C2] = num(m[9], m[10]); x = { ...x, k: 'range', r2, R2, c2, C2 }; }
    if (m.index > at) parts.push(text.slice(at, m.index));
    parts.push(s === undefined || !resolve(x, r, c) ? GONE : x);
    at = find.lastIndex;
  }
  if (at < text.length) parts.push(text.slice(at));
  return make(parts, known);
}

Object.assign(Sheets, { parse, spots, textOf, refText, resolve, mapRefs, fit, shift, slide, moved, encode, decode, makeFormula: make, rangeRef: range, quoted, fromR1C1, inside, broken });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
