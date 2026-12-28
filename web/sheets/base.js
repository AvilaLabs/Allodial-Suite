// What everything else stands on: error values, dates as Excel counts them, and names for rows and columns that stay the
// same when others are put in between. Nothing here touches the page.
'use strict';

(() => {
const Sheets = globalThis.Sheets ??= {};

const ROWS = 1048576, COLS = 16384; // as many as Excel has

// ---- errors ---------------------------------------------------------------------------------------------

/** An error is a value like any other. There is one object for each, so they can be compared with ===. */
class Err { constructor(code, say) { this.code = code; this.say = say; } toString() { return this.code; } toJSON() { return this.code; } }
const E = {
  NULL: new Err('#NULL!', 'These two ranges have no cell in common.'),
  DIV: new Err('#DIV/0!', 'Something is divided by zero or by an empty cell.'),
  VALUE: new Err('#VALUE!', 'A value has the wrong kind, such as text where a number belongs.'),
  REF: new Err('#REF!', 'A cell this formula used is gone.'),
  NAME: new Err('#NAME?', 'There is no function or name spelled like this here.'),
  NUM: new Err('#NUM!', 'This number is too large, or there is no answer.'),
  NA: new Err('#N/A', 'Nothing was found.'),
  SPILL: new Err('#SPILL!', 'The result needs more cells, and one of them isn’t empty.'),
  CALC: new Err('#CALC!', 'This can’t be worked out, or it would take too long.'),
  CIRC: new Err('#CIRC!', 'This formula depends on itself.'),
};
const ERRORS = new Map(Object.values(E).map((e) => [e.code, e]));
const isErr = (v) => v instanceof Err;

/** Several values in rows and columns, as the result of a formula. */
class Arr {
  constructor(h, w, d) { this.h = h; this.w = w; this.d = d; }
  at(r, c) { return this.d[r * this.w + c]; }
  static of(rows) { const w = rows[0]?.length || 0, d = []; for (const r of rows) for (let i = 0; i < w; i++) d.push(r[i] === undefined ? E.NA : r[i]); return new Arr(rows.length, w, d); }
  rows() { const out = []; for (let r = 0; r < this.h; r++) out.push(this.d.slice(r * this.w, (r + 1) * this.w)); return out; }
}

// ---- letters of columns -------------------------------------------------------------------------------------

const letters = [];
function colName(c) {
  if (letters[c]) return letters[c];
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
  return letters[c] = s;
}
function colIndex(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) & 31);
  return n - 1;
}
const cellName = (r, c) => colName(c) + (r + 1);

// ---- names of rows and columns that never change ------------------------------------------------------------------
//
// A new sheet has the rows 0, 1, 2 and so on, and those numbers are their names for good. A row that is put in later gets a name
// that says where it goes: `17+Vk3x01` belongs after row 17 and before row 18. The part behind the plus is compared letter by
// letter, so there is always room for another one in between, and two computers that both put rows in there don't collide.
// The same names stand for places. A sorted row keeps its name and gets the place of another one.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const digit = (ch) => DIGITS.indexOf(ch);

/** Compares two places. */
function order(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const na = whole(a), nb = whole(b);
  if (na !== nb) return na - nb;
  const fa = part(a), fb = part(b);
  return fa < fb ? -1 : fa > fb ? 1 : 0;
}
const whole = (id) => (typeof id === 'number' ? id : parseInt(id, 10));
const part = (id) => (typeof id === 'number' ? '' : id.slice(id.indexOf('+') + 1));

/** A fraction after `a` and before `b`, where '' as `b` means that nothing comes after. No end of it may be `b`’s beginning. */
function middle(a, b) {
  let s = '';
  for (let i = 0; ; i++) {
    const x = i < a.length ? digit(a[i]) : 0;
    if (b === null) { // room above: take small steps, so the names stay short when rows are put in one below the other
      if (i >= a.length) return s + '8';
      if (x < 61) return s + DIGITS[x + 1];
      s += a[i];
      continue;
    }
    const y = digit(b[i]);
    if (y - x > 1) return s + DIGITS[(x + y) >> 1];
    s += DIGITS[x];
    if (y > x) b = null;
  }
}

function tag(n = 4) {
  let s = '';
  for (const x of globalThis.crypto.getRandomValues(new Uint8Array(n))) s += DIGITS[x % 62];
  return s;
}

/** Names for `n` new rows between the places `a` and `b`. `a` is null at the very top. */
function between(a, b, n) {
  const na = a === null ? -1 : whole(a), fa = a === null ? '' : part(a);
  const same = b !== null && whole(b) === na;
  const head = `${na}+${middle(fa, same ? part(b) : null)}${tag()}`, out = [];
  let width = 1;
  for (let k = 61; k <= n + Math.ceil(n / 61); k *= 62) width++;
  for (let i = 1; out.length < n; i++) {
    if (i % 62 === 0) continue; // a name never ends with 0, so that something always fits before it
    let s = '';
    for (let k = i, j = 0; j < width; j++, k = Math.floor(k / 62)) s = DIGITS[k % 62] + s;
    out.push(head + s);
  }
  return out;
}

const NAME = /^(?:0|[1-9]\d{0,6}|(?:-1|0|[1-9]\d{0,6})\+[0-9A-Za-z]{0,400}[1-9A-Za-z])$/;
/** A name from a file, or null if it isn't one. */
function readName(s, most) {
  if (typeof s === 'number') s = String(s);
  if (typeof s !== 'string' || !NAME.test(s)) return null;
  if (s.includes('+')) return parseInt(s, 10) < most ? s : null;
  return +s < most ? +s : null;
}

// ---- dates -------------------------------------------------------------------------------------------------
//
// Day 1 is 1 January 1900. Excel believes there was a 29 February 1900, which is day 60, and everybody has followed it since.

const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30);
const LAST_DAY = 2958465; // 31 December 9999
/** The day number of a date. Months and days may be out of range and carry over. */
function toSerial(y, m, d) {
  const t = new Date(0);
  t.setUTCFullYear(y, m, 1);
  // The days are counted from the first of the month, so that a day past 28 February 1900 falls on the day that never was.
  const n = Math.round((t.getTime() - EPOCH) / DAY);
  return (n < 61 ? n - 1 : n) + d - 1;
}
/** { y, m (0 to 11), d, w (0 is Sunday) } of a day number. */
function fromSerial(n) {
  n = Math.floor(n);
  if (n === 60) return { y: 1900, m: 1, d: 29, w: 3 };
  if (n === 0) return { y: 1900, m: 0, d: 0, w: 6 };
  const t = new Date(EPOCH + (n < 60 ? n + 1 : n) * DAY);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), w: (n + 6) % 7 };
}
/** Hours, minutes, seconds of the part after the point. Rounded to a thousandth of a second first, so 12:00 is never 11:59. */
function clock(n) {
  const ms = Math.round((n - Math.floor(n)) * DAY) % DAY;
  return { h: Math.floor(ms / 3600000), i: Math.floor(ms / 60000) % 60, s: Math.floor(ms / 1000) % 60, ms: ms % 1000 };
}
function nowSerial() {
  const t = new Date();
  return toSerial(t.getFullYear(), t.getMonth(), t.getDate()) + (t.getHours() * 3600 + t.getMinutes() * 60 + t.getSeconds() + t.getMilliseconds() / 1000) / 86400;
}

// ---- numbers and text -----------------------------------------------------------------------------------------

/** Excel shows and compares numbers with 15 digits. */
const fifteen = (x) => (Number.isInteger(x) && Math.abs(x) < 1e15 ? x : +x.toPrecision(15));
/** The same number to 15 digits. */
function near(a, b) {
  if (a === b) return true;
  const d = Math.abs(a - b), m = Math.max(Math.abs(a), Math.abs(b));
  return d <= m * 2e-15 && fifteen(a) === fifteen(b);
}
/** A number as a plain text, the way & and LEN see it. */
function plain(x) {
  if (x === 0) return '0';
  const a = Math.abs(x);
  if (Number.isInteger(x) && a < 1e15) return String(x);
  let s = fifteen(x).toString();
  const e = s.indexOf('e');
  if (e >= 0) { // 1e+21 → 1E+21, and what is short enough is written out
    const [m, p] = [s.slice(0, e), +s.slice(e + 1)], digits = m.replace(/[-.]/g, '');
    if (p < 0 && digits.length - p <= 20) return (x < 0 ? '-' : '') + '0.' + '0'.repeat(-p - 1) + digits;
    return `${m}E${p < 0 ? '-' : '+'}${String(Math.abs(p)).padStart(2, '0')}`;
  }
  if (a < 1 && s.length - (x < 0) > 22) { const p = Math.floor(Math.log10(a) + 1e-12), m = fifteen(x / 10 ** p); return `${m}E-${String(-p).padStart(2, '0')}`; }
  return s;
}

/** Texts are compared without minding capitals, as Excel does. */
const collator = new Intl.Collator('en', { sensitivity: 'accent', caseFirst: 'false' });
const lower = (s) => s.toLowerCase();
/** Order of two texts. The same on every computer, which a language's own rules would not promise. */
function textOrder(a, b) {
  const x = a.toLowerCase(), y = b.toLowerCase();
  return x === y ? 0 : collator.compare(x, y) || (x < y ? -1 : 1);
}

/** A short name for some text, for telling styles apart. Two rounds of 32 bits. */
function hash(s) {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b); b ^= b >>> 13; }
  a ^= a >>> 15; b = Math.imul(b ^ (b >>> 16), 0xc2b2ae35) ^ a;
  let out = '';
  for (let n = (a >>> 0) * 4096 + ((b >>> 0) & 4095), i = 0; i < 7; i++, n = Math.floor(n / 62)) out += DIGITS[n % 62];
  return out;
}

Object.assign(Sheets, { ROWS, COLS, Err, E, ERRORS, isErr, Arr, colName, colIndex, cellName, order, between, readName, tag, toSerial, fromSerial, clock, nowSerial, LAST_DAY, fifteen, near, plain, lower, textOrder, hash });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
