// The boxes you type into: the one in the cell and the one above the sheet. References get colours, and functions explain themselves.
'use strict';

(() => {
const { Sheets } = globalThis;
const { FUNCTIONS, SPECIAL_WORDS, REFS } = Sheets;

/** A text box with a coloured copy of the text behind it. */
class Field {
  constructor(name, on) {
    this.paint = h('div', { class: 'als-paint', 'aria-hidden': 'true' });
    this.box = h('textarea', { class: 'als-text', rows: '1', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', 'aria-label': name, wrap: 'soft' });
    this.el = h('div', { class: 'als-field' }, this.paint, this.box);
    this.off = new AbortController();
    for (const [k, f] of Object.entries(on)) this.on(k, f);
    this.on('scroll', () => this.follow());
  }
  on(what, f) { this.box.addEventListener(what, f, { signal: this.off.signal }); }
  /** A browser keeps the last box that somebody typed in, also after it is gone. So nothing hangs on it any more, or it would keep the whole sheet. */
  end() { this.off.abort(); this.box.remove(); }
  get text() { return this.box.value; }
  follow() { this.paint.scrollTop = this.box.scrollTop; this.paint.scrollLeft = this.box.scrollLeft; }
  /** Shows a text. `marks` are [from, to, colour] for the references in it. */
  set(text, marks) { if (this.box.value !== text) this.box.value = text; this.mark(marks); }
  mark(marks) {
    const text = this.box.value, on = !!marks?.length;
    this.el.classList.toggle('painted', on);
    if (!on) { if (this.paint.firstChild) this.paint.replaceChildren(); return; }
    const out = [];
    let at = 0;
    for (const [a, b, i] of marks) {
      if (a > at) out.push(text.slice(at, a));
      out.push(h('span', { class: `als-r${i % REFS}` }, text.slice(a, b)));
      at = b;
    }
    out.push(text.slice(at) + '\u200b');
    this.paint.replaceChildren(...out);
    this.follow();
  }
  caret(a, b = a) { this.box.setSelectionRange(a, b); }
  focus() { this.box.focus({ preventScroll: true }); }
}

const LETTER = /[A-Za-z_\u0080-\uffff]/, WORD = /[\w.\u0080-\uffff]/;
/** The word that ends at `i`. */
function wordBefore(text, i) {
  let a = i;
  while (a > 0 && WORD.test(text[a - 1])) a--;
  return LETTER.test(text[a] || '') && a < i ? text.slice(a, i) : '';
}
/** What is around the caret in a formula: the functions it is in and which value of them, the word being typed, and whether a cell
 *  could come here. */
function around(text, caret) {
  if (text[0] !== '=') return null;
  const stack = [];
  let i = 1, last = '=';
  while (i < caret) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < caret && (text[j] !== '"' || text[j + 1] === '"')) j += text[j] === '"' ? 2 : 1;
      if (j >= caret) return { stack, word: '', ref: false };
      i = j + 1; last = '"';
      continue;
    }
    if (c === "'") {
      const j = text.indexOf("'!", i + 1);
      if (j < 0 || j >= caret) return { stack, word: '', ref: false };
      i = j + 2; last = '!';
      continue;
    }
    if (c === '(') stack.push({ name: wordBefore(text, i).toUpperCase(), arg: 0 });
    else if (c === '{') stack.push({ name: '{', arg: 0 });
    else if (c === ')' || c === '}') stack.pop();
    else if (c === ',' && stack.length) stack[stack.length - 1].arg++;
    if (c !== ' ' && c !== '\n') last = c;
    i++;
  }
  const next = text[caret] || '', w = wordBefore(text, caret), before = text[caret - w.length - 1] || '';
  return { stack, word: w && !'$!:"\''.includes(before) && !WORD.test(next) && next !== '(' ? w : '', ref: '=(,+-*/^&<>{;:@'.includes(last) && !WORD.test(next) && !'$\'"'.includes(next || ' ') };
}

const COMMON = 'SUM AVERAGE COUNT COUNTA COUNTIF COUNTIFS IF IFS IFERROR SUMIF SUMIFS XLOOKUP VLOOKUP INDEX MATCH MAX MIN ROUND TODAY NOW DATE TEXT AND OR NOT LEFT RIGHT MID LEN TRIM FILTER SORT UNIQUE SUMPRODUCT PMT'.split(' ');
/** Functions and names that begin with a word, as [name, what it does, whether it is a function]. */
function complete(word, names) {
  if (!word || /^[A-Za-z]{1,3}\d+$/.test(word)) return [];
  const w = word.toUpperCase(), out = [], rank = (k) => { const i = COMMON.indexOf(k); return i < 0 ? 99 : i; };
  for (const [k, f] of FUNCTIONS) if (k.startsWith(w) && (!f.alias || k === w)) out.push([k, f.what, true]);
  for (const [k, l] of Object.entries(SPECIAL_WORDS)) if (k.startsWith(w)) out.push([k, l[1], true]);
  for (const n of names) if (n.toUpperCase().startsWith(w)) out.push([n, 'A name in this file', false]);
  return out.sort((a, b) => (b[0] === w) - (a[0] === w) || rank(a[0]) - rank(b[0]) || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1)).slice(0, 8);
}
/** The words of a function, for the line of help. */
function wordsHelp(name) {
  const s = Object.hasOwn(SPECIAL_WORDS, name) ? SPECIAL_WORDS[name] : null, f = s ? { words: s[0], what: s[1] } : FUNCTIONS.get(name);
  return f && { words: f.words ? f.words.split(/,\s*/) : [], what: f.what };
}
/** Which of the words belongs to the value at `arg`, or −1. The ones before an … come again and again. */
function whichWord(words, arg) {
  const e = words.indexOf('…');
  if (e < 0) return arg < words.length ? arg : -1;
  if (arg < e) return arg;
  if (e < words.length - 1) return e;
  const again = e >= 2 && /condition|value|name|by|direction/i.test(words[e - 1]) && words[0] !== 'value' ? 2 : 1;
  return e - again + ((arg - e) % again);
}

/** A reference after F4 was pressed: A1, $A$1, A$1, $A1 and A1 again. */
const dollars = (text) => text.replace(/(\$?)([A-Za-z]{1,3})(\$?)(\d+)/g, (_, a, c, b, r) => (a && b ? `${c}$${r}` : b ? `$${c}${r}` : a ? `${c}${r}` : `$${c}$${r}`));
/** Closes the brackets and quotes that were left open. */
function closed(text) {
  let open = 0, quote = false;
  for (let i = 1; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quote = !quote;
    else if (quote) continue;
    else if (c === "'") { const j = text.indexOf("'!", i + 1); if (j > 0) i = j + 1; } else if (c === '(') open++; else if (c === ')') open--;
  }
  return text + (quote ? '"' : '') + ')'.repeat(Math.max(0, open));
}

const DAYS = new Set(['DATE', 'EDATE', 'EOMONTH', 'WORKDAY', 'WORKDAY.INTL', 'DATEVALUE', 'TODAY']), MONEY = new Set(['PMT', 'IPMT', 'PPMT', 'FV', 'PV', 'NPV', 'XNPV', 'CUMIPMT', 'CUMPRINC']);
const SAME = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'MEDIAN', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'ABS', 'LARGE', 'SMALL', 'IFERROR', 'IFNA', 'FILTER', 'SORT', 'UNIQUE', 'TAKE', 'DROP', 'INT', 'TRUNC', 'INDEX', 'SUMIFS', 'AVERAGEIFS', 'MINIFS', 'MAXIFS']);
/** Which format a formula takes from the cells it uses, if its own cell has none. `formatOf` gives the one of a reference. */
function guessFormat(f, formatOf) {
  const day = (x) => !!x && Sheets.isDate(x), part = (x) => !!x && x.includes('%');
  const go = (t) => {
    if (!t) return null;
    if (t.t === 'ref') return formatOf(f.parts[t.i]);
    if (t.t === 'group' || t.t === 'un') return go(t.a);
    if (t.t === 'bin') {
      const a = go(t.a), b = go(t.b);
      if (t.op === '+') return a || b;
      if (t.op === '-') return day(a) && day(b) ? null : a || b;
      if (t.op === '*') return day(a) || day(b) ? null : a && !part(a) ? a : b && !part(b) ? b : null;
      if (t.op === '/') return b || day(a) || part(a) ? null : a;
      return null;
    }
    if (t.t !== 'call') return null;
    const own = FUNCTIONS.get(t.f)?.format;
    if (own) return own;
    if (DAYS.has(t.f)) return 'yyyy-mm-dd';
    if (t.f === 'TIME' || t.f === 'TIMEVALUE') return 'h:mm AM/PM';
    if (MONEY.has(t.f)) return '#,##0.00';
    if (t.f === 'IRR' || t.f === 'XIRR' || t.f === 'MIRR' || t.f === 'RATE') return '0.00%';
    if (SAME.has(t.f)) return go(t.args[0]);
    if (t.f === 'SUBTOTAL') return go(t.args[1]);
    if (t.f === 'SUMIF' || t.f === 'AVERAGEIF' || t.f === 'XLOOKUP') return go(t.args[2] || t.args[0]);
    if (t.f === 'IF') return go(t.args[1]) || go(t.args[2]);
    return null;
  };
  try { return f.tree ? go(f.tree) : null; } catch { return null; }
}

Object.assign(Sheets, { Field, around, complete, wordsHelp, whichWord, dollars, closed, guessFormat });
})();
