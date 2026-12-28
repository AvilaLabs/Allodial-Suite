// The file: how it is read, written and merged. docs/SHEETS.md describes it. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./pivot.js') : globalThis.Sheets;
const { ROWS, COLS, order, readName, hash } = Sheets;

const VERSION = 2; // 1 is still written as long as nothing in the file needs more, so that older programs can open it
const bad = (say = 'This file is damaged and can’t be opened.') => { throw new Error(say); };
const plainObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// ---- styles -------------------------------------------------------------------------------------------------------------
//
// A style is named by what is in it, so two computers that make the same one give it the same name.

const styles = new Map([['', Object.freeze({})]]);
const COLOUR = /^#[0-9a-f]{6}$/, LINE = /^(thin|medium|thick|dashed|dotted|double) #[0-9a-f]{6}$/;
const yes = (v) => v === true, oneOf = (...l) => (v) => l.includes(v), like = (re) => (v) => typeof v === 'string' && re.test(v);
const STYLE = {
  bold: yes, italic: yes, underline: yes, strike: yes, wrap: yes, size: (v) => Number.isInteger(v) && v >= 6 && v <= 96, font: oneOf('serif', 'mono'),
  color: like(COLOUR), fill: like(COLOUR), align: oneOf('left', 'center', 'right'), valign: oneOf('top', 'middle'), indent: (v) => Number.isInteger(v) && v > 0 && v <= 15, rotate: (v) => Number.isInteger(v) && v !== 0 && v >= -90 && v <= 90,
  format: (v) => typeof v === 'string' && v !== '' && v !== 'General' && v.length <= 255, top: like(LINE), right: like(LINE), bottom: like(LINE), left: like(LINE),
};
/** What lies over the cells, by its kind. Each is an object with a name of its own, and is merged part by part.
 *    rules   colours, bars and icons that follow the values      checks  what may be typed, lists to choose from, and boxes to tick
 *    tables  a header, stripes, totals and filters              views   filters that only show for whoever opens them
 *    guards  areas that ask before they are changed             talks   comments with replies
 *    page    how the sheet is printed */
const KINDS = ['rules', 'checks', 'tables', 'views', 'guards', 'talks', 'page'];
const STYLE_KEYS = Object.keys(STYLE).sort();
/** The name of a style. What isn't a style is left out. */
function styleId(s) {
  const out = {};
  let any = false;
  for (const k of STYLE_KEYS) if (Object.hasOwn(s, k) && STYLE[k](s[k])) { out[k] = s[k]; any = true; }
  if (!any) return '';
  const text = JSON.stringify(out);
  let id = hash(text);
  for (let i = 1; styles.has(id) && JSON.stringify(styles.get(id)) !== text; i++) id = hash(text + i);
  if (!styles.has(id)) styles.set(id, Object.freeze(out));
  return id;
}
const styleOf = (id) => styles.get(id) || styles.get('');
const restyle = (id, change) => { const s = { ...styleOf(id) }; for (const [k, v] of Object.entries(change)) if (v === null || v === undefined || v === false) delete s[k]; else s[k] = v; return styleId(s); };

// ---- cells ------------------------------------------------------------------------------------------------------------------
//
// A cell is its value, or [value, style, note, others]. A text that begins with = is a formula, and one that begins with ' is a text
// that would otherwise look like one. `others` are values that somebody else typed at the same time.

function pack(v, s, n, x) {
  if (x && x.length) return [v, s || '', n || '', x];
  if (n) return [v, s || '', n];
  if (s) return [v, s];
  return v;
}
const open = (e) => (Array.isArray(e) ? e : [e === undefined ? null : e]);
const same = (a, b) => a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

// ---- rows and columns -----------------------------------------------------------------------------------------------------------

/** A set of numbers as runs, so that a million rows taken away cost no more than one. `l` is [first, after the last, first, …]. */
class Runs {
  constructor(l = []) { this.l = l; let n = 0; for (let i = 0; i < l.length; i += 2) n += l[i + 1] - l[i]; this.size = n; }
  static of(pairs) { const l = []; for (const [a, b] of pairs.sort((p, q) => p[0] - q[0])) if (l.length && a <= l[l.length - 1]) l[l.length - 1] = Math.max(l[l.length - 1], b); else l.push(a, b); return new Runs(l); }
  has(n) { const l = this.l; let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m] <= n) a = m + 1; else b = m; } return (a & 1) === 1; }
  /** What is in this one and the other, as `want(here, there)` says. */
  with(o, want) {
    const p = this.l, q = o.l, out = []; let i = 0, j = 0, on = false;
    while (i < p.length || j < q.length) { const x = Math.min(p[i] ?? Infinity, q[j] ?? Infinity); if (p[i] === x) i++; if (q[j] === x) j++; const now = want((i & 1) === 1, (j & 1) === 1); if (now !== on) { out.push(x); on = now; } }
    return new Runs(out);
  }
}

/** Which row is where. The first ones are in `parts`, and after those everything goes on as numbers. A part is either a stretch of
 *  numbers, { p, n, first }, or a list of names, { p, n, list }. A row that was sorted is at the place `at` gives for it, and otherwise
 *  at the one it is named after. Only rows in a list are ever in `at`. */
class Axis {
  constructor(most, usual) { this.most = most; this.usual = usual; this.parts = []; this.end = 0; this.off = 0; this.at = new Map(); this.size = new Map(); this.hidden = new Set(); this.filtered = new Set(); this.style = new Map(); this.level = new Map(); this.sums = null; }
  get plain() { return !this.parts.length && !this.off; }
  id(p) { if (p >= this.end) return p + this.off; const x = this.parts[this.part(p)]; return x.list ? x.list[p - x.p] : x.first + p - x.p; }
  /** The part a position is in. */
  part(p) { const l = this.parts; let a = 0, b = l.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (l[m].p <= p) a = m; else b = m - 1; } return a; }
  place(id) { return this.at.size ? this.at.get(id) ?? id : id; }
  slot(p) { return this.place(this.id(p)); }
  /** Where a place is: { i, live }. If nothing is there any more, `i` is where the next one is. */
  find(slot) {
    const n = this.end, l = this.parts;
    if (typeof slot === 'number' && slot - this.off >= n) return { i: slot - this.off, live: slot - this.off < this.most };
    let a = -1, b = l.length - 1; // the last part that begins there or before
    while (a < b) { const m = (a + b + 1) >> 1; if (order(l[m].list ? this.place(l[m].list[0]) : l[m].first, slot) <= 0) a = m; else b = m - 1; }
    let i = 0;
    if (a >= 0) {
      const x = l[a];
      if (x.list) {
        let c = 0, d = x.n;
        while (c < d) { const m = (c + d) >> 1; if (order(this.place(x.list[m]), slot) < 0) c = m + 1; else d = m; }
        i = x.p + c;
        if (c < x.n && order(this.place(x.list[c]), slot) === 0) return { i, live: true };
      } else {
        const d = parseInt(slot, 10) - x.first;
        if (typeof slot === 'number' && d < x.n) return { i: x.p + d, live: true };
        i = x.p + Math.min(x.n, d + 1);
      }
    }
    return { i: i < n ? i : Math.max(n, parseInt(slot, 10) + 1 - this.off), live: false };
  }
  /** Where a row is, or −1 if it is gone. */
  pos(id) { const f = this.find(this.place(id)); return f.live && this.id(f.i) === id ? f.i : -1; }
  /** Makes a part begin at `p`, and says which one. */
  split(p) {
    if (p > this.end) { this.parts.push({ p: this.end, n: p - this.end, first: this.end + this.off }); this.end = p; }
    if (p === this.end) return this.parts.length;
    const i = this.part(p), x = this.parts[i], d = p - x.p;
    if (d) this.parts.splice(i, 1, ...(x.list ? [{ p: x.p, n: d, list: x.list.slice(0, d) }, { p, n: x.n - d, list: x.list.slice(d) }] : [{ p: x.p, n: d, first: x.first }, { p, n: x.n - d, first: x.first + d }]));
    return d ? i + 1 : i;
  }
  /** Puts as few parts as possible in place of those there are. */
  close() {
    const next = (id) => typeof id === 'number' && !this.at.has(id), out = [];
    for (const x of [...this.parts, { n: Infinity, first: this.end + this.off }]) {
      let y = out[out.length - 1];
      if (x.list) { // numbers at its start that go on from the stretch before belong to that one
        let k = 0;
        if (y && !y.list) while (k < x.n && x.list[k] === y.first + y.n && next(x.list[k])) { y.n++; k++; }
        if (k === x.n) continue;
        const list = k ? x.list.slice(k) : x.list;
        if (y?.list) out[out.length - 1] = { n: y.n + list.length, list: y.list.concat(list) }; else out.push({ n: list.length, list });
        continue;
      }
      if (!x.n) continue;
      const z = { n: x.n, first: x.first };
      if (y?.list) { // and those at its end that lead up to the next one belong there
        let k = y.n;
        while (k && y.list[k - 1] === z.first - 1 && next(y.list[k - 1])) { k--; z.first--; z.n++; }
        if (k < y.n) { out.pop(); if (k) out.push({ n: k, list: y.list.slice(0, k) }); y = out[out.length - 1]; }
      }
      if (y && !y.list && y.first + y.n === z.first) y.n += z.n; else out.push(z);
    }
    out.pop(); // the last one goes on for ever
    let p = 0;
    for (const x of out) { x.p = p; p += x.n; }
    this.parts = out; this.end = p; this.sums = null;
  }
  move(i, n) { for (; i < this.parts.length; i++) this.parts[i].p += n; this.end += n; }
  insert(p, ids) { const i = this.split(p); this.move(i, ids.length); this.parts.splice(i, 0, { p, n: ids.length, list: [...ids] }); this.off -= ids.length; this.close(); }
  remove(p, n) { const i = this.split(p), k = this.split(p + n); this.parts.splice(i, k - i); this.move(i, -n); this.off += n; this.close(); }
  /** Other rows for some positions, as [position, row]. */
  put(rows) {
    const l = [...rows].sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < l.length;) { let j = i; while (l[j + 1]?.[0] === l[j][0] + 1) j++; const a = this.split(l[i][0]), b = this.split(l[j][0] + 1); this.parts.splice(a, b - a, { p: l[i][0], n: j - i + 1, list: l.slice(i, j + 1).map((x) => x[1]) }); i = j + 1; }
    this.close();
  }

  // Sizes. `sums` has the places that aren't the usual size, and how much they have added up to.
  sizeAt(p) { const id = this.id(p); return this.hidden.has(id) || this.filtered.has(id) ? 0 : this.size.get(id) ?? this.usual; }
  build() {
    const l = [];
    for (const id of new Set([...this.size.keys(), ...this.hidden, ...this.filtered])) { const p = this.pos(id); if (p >= 0) { const d = this.sizeAt(p) - this.usual; if (d) l.push([p, d]); } }
    l.sort((a, b) => a[0] - b[0]);
    let s = 0;
    this.sums = { p: Float64Array.from(l, (x) => x[0]), s: Float64Array.from(l, (x) => (s += x[1])) };
    return this.sums;
  }
  /** How far down a row begins. */
  start(p) { const { p: ps, s } = this.sums || this.build(); let a = 0, b = ps.length; while (a < b) { const m = (a + b) >> 1; if (ps[m] < p) a = m + 1; else b = m; } return p * this.usual + (a ? s[a - 1] : 0); }
  /** Which row is that far down. */
  under(y) { let a = 0, b = this.most - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.start(m) <= y) a = m; else b = m - 1; } while (a < this.most - 1 && this.sizeAt(a) === 0) a++; return a; }
}
/** Puts the rows of a file in their order. False if two would be in one place. */
function lay(a, x) {
  const { most } = a, own = [...x.fresh, ...[...a.at.keys()].filter((k) => typeof k === 'number')].map((id) => [a.at.get(id) ?? id, id]).sort((p, q) => order(p[0], q[0]));
  let top = x.gone.l.length ? x.gone.l[x.gone.l.length - 1] : 0;
  for (const [p, id] of own) top = Math.max(top, parseInt(p, 10) + 1, parseInt(id, 10) + 1);
  top = Math.min(top, most);
  // The numbers that are still at their own places, in stretches, and the others between them.
  const away = Runs.of([...x.gone.l.flatMap((v, i, l) => (i & 1 ? [] : [[v, l[i + 1]]])), ...[...a.at.keys()].filter((k) => typeof k === 'number').map((k) => [k, k + 1])]);
  const here = new Runs([0, top]).with(away, (p, q) => p && !q).l, parts = [];
  let list = null, n = 0, before = null;
  const stretch = (p, q) => { if (q > p) { parts.push({ n: q - p, first: p }); n += q - p; list = null; } };
  let i = 0, from = here.length ? here[0] : 0;
  for (const [p, id] of own) {
    if (before !== null && order(before, p) === 0) return false;
    before = p;
    const w = parseInt(p, 10), cut = typeof p === 'number' ? w : w + 1;
    while (i < here.length && here[i + 1] <= cut) { stretch(from, here[i + 1]); i += 2; from = here[i]; }
    if (i < here.length && from < cut) { stretch(from, cut); from = cut; }
    if (typeof p === 'number' && i < here.length && from === p) return false;
    if (!list) parts.push({ n: 0, list: (list = []) });
    list.push(id); parts[parts.length - 1].n++; n++;
  }
  for (; i < here.length; i += 2, from = here[i]) stretch(from, here[i + 1]);
  a.parts = parts; a.end = n; a.off = top - n;
  a.close();
  return true;
}
/** An axis from what a file says about it. */
function axisFrom(x, most, usual) {
  const a = new Axis(most, usual);
  for (const [k, v] of x.at) a.at.set(readName(k, most), readName(v, most));
  if (x.fresh.size || x.gone.size || a.at.size) {
    for (const k of [...a.at.keys()]) if (typeof k === 'number' ? x.gone.has(k) : !x.fresh.has(k)) a.at.delete(k);
    if (!lay(a, x)) { a.at.clear(); lay(a, x); } // two rows can't be in one place
  }
  for (const [k, v] of x.size) a.size.set(readName(k, most), v);
  for (const k of x.hidden) a.hidden.add(readName(k, most));
  for (const [k, v] of x.style) a.style.set(readName(k, most), v);
  for (const [k, v] of x.level) a.level.set(readName(k, most), v);
  return a;
}
/** The other way round. */
function axisInto(a) {
  const x = emptyAxis(), seen = [];
  for (const p of a.parts) if (p.list) { for (const id of p.list) if (typeof id === 'string') x.fresh.add(id); else seen.push([id, id + 1]); } else seen.push([p.first, p.first + p.n]);
  x.gone = new Runs(a.end + a.off > 0 ? [0, a.end + a.off] : []).with(Runs.of(seen), (p, q) => p && !q);
  for (const [k, v] of a.at) if (k !== v) x.at.set(String(k), String(v));
  for (const [k, v] of a.size) if (a.pos(k) >= 0 && v !== a.usual) x.size.set(String(k), v);
  for (const k of a.hidden) if (a.pos(k) >= 0) x.hidden.add(String(k));
  for (const [k, v] of a.style) if (v && a.pos(k) >= 0) x.style.set(String(k), v);
  for (const [k, v] of a.level) if (v && a.pos(k) >= 0) x.level.set(String(k), v);
  return x;
}
const emptyAxis = () => ({ fresh: new Set(), gone: new Runs(), at: new Map(), size: new Map(), hidden: new Set(), style: new Map(), level: new Map() });

// ---- reading ------------------------------------------------------------------------------------------------------------------------

/** 1 3-7 12 */
function readRuns(s, most) {
  if (s === undefined) return new Runs();
  const out = [];
  if (typeof s !== 'string') bad();
  for (const p of s.split(' ')) { const m = /^(\d{1,7})(?:-(\d{1,7}))?$/.exec(p); if (!m) bad(); const a = +m[1], b = m[2] === undefined ? a : +m[2]; if (b < a || b >= most) bad(); out.push([a, b + 1]); }
  return Runs.of(out);
}
const writeRuns = ({ l }) => l.flatMap((a, i) => (i & 1 ? [] : [l[i + 1] === a + 1 ? a : `${a}-${l[i + 1] - 1}`])).join(' ');
const ID = /^[0-9A-Za-z]{1,20}$/;
const nameOf = (k, most) => (readName(k, most) === null ? bad() : k);
function readAxis(x, most, fix) {
  const a = emptyAxis();
  if (x === undefined) return a;
  if (!plainObject(x)) bad();
  for (const id of x.new || []) { nameOf(id, most); if (!id.includes('+')) bad(); a.fresh.add(id); }
  a.gone = readRuns(x.gone, most);
  if (a.gone.size >= most) bad();
  for (const [k, v] of Object.entries(x.at || {})) a.at.set(nameOf(k, most), nameOf(v, most));
  for (const [k, v] of Object.entries(x.size || {})) { if (!(typeof v === 'number' && v >= 2 && v <= 2000)) bad(); a.size.set(nameOf(k, most), Math.round(v)); }
  for (const k of x.hidden || []) a.hidden.add(nameOf(k, most));
  for (const [k, v] of Object.entries(x.style || {})) { const s = fix(v); if (s) a.style.set(nameOf(k, most), s); }
  for (const [k, v] of Object.entries(x.level || {})) { if (!Number.isInteger(v) || v < 1 || v > 7) bad(); a.level.set(nameOf(k, most), v); }
  return a;
}
const corner = (s) => { const m = /^([^,]+),([^,]+)$/.exec(s); return m && readName(m[1], COLS) !== null && readName(m[2], ROWS) !== null ? s : bad(); };

/** The file as { sheets, names, kept }. Anything that can't be is an error, so nothing gets lost without a word. */
function read(bytes) {
  let j;
  try { j = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { bad(); }
  if (!plainObject(j) || j.allodial !== 'sheets') bad('This isn’t a file of Allodial Sheets.');
  if (j.version > VERSION) bad('A newer version of Allodial Sheets made this file. Update this one to open it.');
  const doc = { sheets: new Map(), names: new Map(), kept: [] }, ids = new Map([['', '']]);
  for (const [k, v] of Object.entries(j.styles || {})) { if (!plainObject(v)) bad(); ids.set(k, styleId(v)); }
  const fix = (id) => { const s = ids.get(id); if (s === undefined) bad(); return s; };
  for (const [k, v] of Object.entries(j.names || {})) { if (!Array.isArray(v) || typeof v[0] !== 'string' || v[0].toLowerCase() !== k || typeof v[1] !== 'string' || v[1][0] !== '=') bad(); doc.names.set(k, [v[0], v[1]]); }
  for (const v of j.kept || []) { if (!Array.isArray(v) || v.length !== 2 || v.some((s) => typeof s !== 'string')) bad(); doc.kept.push(v); }
  if (!plainObject(j.sheets) || !Object.keys(j.sheets).length) bad();
  for (const [id, s] of Object.entries(j.sheets)) {
    if (!ID.test(id) || !plainObject(s) || typeof s.name !== 'string' || !s.name || typeof s.order !== 'string') bad();
    const sh = { name: s.name, order: s.order, frozen: [0, 0], rows: readAxis(s.rows, ROWS, fix), cols: readAxis(s.cols, COLS, fix), merged: new Map(), filter: null, charts: new Map(), cells: s.cells ?? {}, more: {}, things: {} };
    if (s.frozen) { if (!Array.isArray(s.frozen) || s.frozen.length !== 2 || s.frozen.some((n) => !Number.isInteger(n) || n < 0 || n > 1000)) bad(); sh.frozen = s.frozen; }
    if (s.plain === true) sh.more.plain = true;
    if (s.tab !== undefined) { if (!COLOUR.test(s.tab)) bad(); sh.more.tab = s.tab; }
    for (const [k, v] of Object.entries(s.merged || {})) sh.merged.set(corner(k), corner(v));
    if (s.filter) { const f = s.filter; if (!plainObject(f) || typeof f.range !== 'string' || !plainObject(f.columns || {})) bad(); sh.filter = f; }
    for (const [k, v] of Object.entries(s.charts || {})) { if (!ID.test(k) || !plainObject(v) || typeof v.range !== 'string') bad(); sh.charts.set(k, v); }
    for (const kind of KINDS) for (const [k, v] of Object.entries(s[kind] || {})) { if (!ID.test(k) || !plainObject(v) || !fits(kind, v)) bad(); (sh.things[kind] ??= new Map()).set(k, v); }
    if (!plainObject(sh.cells)) bad();
    for (const r in sh.cells) {
      const row = sh.cells[r];
      if (!plainObject(row)) bad();
      nameOf(r, ROWS);
      for (const c in row) {
        nameOf(c, COLS);
        const e = row[c];
        if (Array.isArray(e)) {
          if (e.length < 2 || e.length > 4 || typeof e[1] !== 'string' || (e[2] !== undefined && typeof e[2] !== 'string') || (e[3] !== undefined && !(Array.isArray(e[3]) && e[3].every(scalar)))) bad();
          if (!scalar(e[0])) bad();
          e[1] = fix(e[1]);
        } else if (e === null || !scalar(e)) bad();
      }
    }
    doc.sheets.set(id, sh);
  }
  return doc;
}
/** Whether something over the cells has the parts that everything else relies on. The rest is looked at where it is used. */
const areasIn = (l) => Array.isArray(l) && l.length > 0 && l.length <= 2000 && l.every((x) => typeof x === 'string' && x[0] === '=');
const fits = (kind, v) => (kind === 'talks' ? typeof v.cell === 'string' && !!corner(v.cell) && typeof v.text === 'string' : kind === 'page' ? true : areasIn(v.on) && (v.columns === undefined || plainObject(v.columns)));
const scalar = (v) => v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && isFinite(v));

// ---- writing ---------------------------------------------------------------------------------------------------------------------------

const byName = (most) => (a, b) => order(readName(a, most), readName(b, most));
/** The keys of an object of rows or columns in their order. Numbers come sorted already. */
function keysOf(o, most) { const l = Object.keys(o); return l.some((k) => k.includes('+')) ? l.sort(byName(most)) : l; }
const cellsText = (row) => { let s = ''; for (const c of keysOf(row, COLS)) s += `${s && ','}"${c}":${JSON.stringify(row[c])}`; return s; };
const mapText = (m, most) => '{' + [...m.keys()].sort(most ? byName(most) : undefined).map((k) => `${JSON.stringify(k)}:${JSON.stringify(m.get(k))}`).join(',') + '}';
/** An object with its keys in order, so that the same content is always the same text. */
const steady = (v) => (Array.isArray(v) ? '[' + v.map(steady).join(',') + ']' : plainObject(v) ? '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${steady(v[k])}`).join(',') + '}' : JSON.stringify(v));

function axisText(a, most, used) {
  const p = [];
  if (a.fresh.size) p.push(`"new":${JSON.stringify([...a.fresh].sort(order))}`);
  if (a.gone.size) p.push(`"gone":"${writeRuns(a.gone)}"`);
  if (a.at.size) p.push(`"at":${mapText(a.at, most)}`);
  if (a.size.size) p.push(`"size":${mapText(a.size, most)}`);
  if (a.hidden.size) p.push(`"hidden":${JSON.stringify([...a.hidden].sort(byName(most)))}`);
  if (a.style.size) { a.style.forEach((v) => used.add(v)); p.push(`"style":${mapText(a.style, most)}`); }
  if (a.level.size) p.push(`"level":${mapText(a.level, most)}`);
  return p.length ? `{${p.join(',')}}` : '';
}
/** `rows` in a sheet may be a list of ready [name, text, styles] instead of `cells`, so that a large sheet isn't written anew each time. */
function write(doc) {
  const used = new Set(), sheets = [];
  let newer = false;
  for (const id of [...doc.sheets.keys()].sort()) {
    const s = doc.sheets.get(id), p = [`"name":${JSON.stringify(s.name)}`, `"order":${JSON.stringify(s.order)}`];
    if (s.frozen[0] || s.frozen[1]) p.push(`"frozen":[${s.frozen}]`);
    if (s.more.plain) p.push('"plain":true');
    if (s.more.tab) p.push(`"tab":"${s.more.tab}"`);
    const rows = axisText(s.rows, ROWS, used), cols = axisText(s.cols, COLS, used);
    if (rows) p.push(`"rows":${rows}`);
    if (cols) p.push(`"cols":${cols}`);
    if (s.merged.size) p.push(`"merged":${mapText(s.merged)}`);
    if (s.filter) p.push(`"filter":${steady(s.filter)}`);
    if (s.charts.size) p.push(`"charts":{${[...s.charts.keys()].sort().map((k) => `"${k}":${steady(s.charts.get(k))}`).join(',')}}`);
    if (s.rows.level.size || s.cols.level.size) newer = true;
    for (const kind of KINDS) { const m = s.things?.[kind]; if (m?.size) { newer = true; p.push(`"${kind}":{${[...m.keys()].sort().map((k) => `"${k}":${steady(m.get(k))}`).join(',\n')}}`); } }
    const lines = [];
    if (s.ready) for (const [r, text, st] of s.ready) { if (text) lines.push(`"${r}":{${text}}`); for (const x of st) used.add(x); }
    else for (const r of keysOf(s.cells, ROWS)) { const row = s.cells[r], text = cellsText(row); if (!text) continue; lines.push(`"${r}":{${text}}`); for (const c in row) if (Array.isArray(row[c]) && row[c][1]) used.add(row[c][1]); }
    p.push(`"cells":{${lines.length ? '\n' + lines.join(',\n') + '\n' : ''}}`);
    sheets.push(`"${id}":{${p.join(',\n')}}`);
  }
  used.delete('');
  const st = [...used].sort().map((k) => `"${k}":${JSON.stringify(styles.get(k))}`).join(',\n');
  newer ||= [...used].some((k) => styles.get(k)?.rotate);
  return `{"allodial":"sheets","version":${newer ? VERSION : 1},\n` + (st && `"styles":{\n${st}\n},\n`) + (doc.names.size ? `"names":${mapText(doc.names)},\n` : '') + (doc.kept.length ? `"kept":${JSON.stringify([...doc.kept].sort((a, b) => (a.join('\u0000') < b.join('\u0000') ? -1 : 1)))},\n` : '') + `"sheets":{\n${sheets.join(',\n')}\n}}\n`;
}
const encoder = new TextEncoder();
const blank = () => encoder.encode('{"allodial":"sheets","version":1,\n"sheets":{\n"1":{"name":"Sheet 1",\n"order":"V",\n"cells":{}}\n}}\n');

// ---- merging -----------------------------------------------------------------------------------------------------------------------------
//
// `b` is what both started from, and `o` and `t` are the two sides. Nothing in here may depend on which side is which. When both
// changed the same thing, the one whose text is greater is shown, as every computer can tell that without asking.

const greater = (a, b) => { const x = steady(a ?? null), y = steady(b ?? null); return x > y ? [a, b] : [b, a]; };
/** One thing. `both(shown, other)` hears about it if both sides changed it. */
function three(b, o, t, both) {
  if (same(o, t) || same(t, b)) return o;
  if (same(o, b)) return t;
  if (o === null || o === undefined) return t; // changed on one side and taken away on the other: it stays
  if (t === null || t === undefined) return o;
  const [x, y] = greater(o, t);
  return both ? both(x, y) : x;
}
function mergeMaps(b, o, t, both) {
  const out = new Map();
  for (const k of new Set([...o.keys(), ...t.keys()])) { const v = three(b.get(k), o.get(k), t.get(k), both && ((x, y) => both(x, y, k))); if (v !== undefined && v !== null) out.set(k, v); }
  return out;
}
function mergeSets(b, o, t) { const out = new Set(); for (const k of new Set([...o, ...t])) if (o.has(k) && t.has(k) ? true : !b.has(k)) out.add(k); return out; }
function mergeStyles(b, o, t) {
  if (o === t || t === b) return o;
  if (o === b) return t;
  const x = styleOf(b), y = styleOf(o), z = styleOf(t), out = {};
  for (const k of new Set([...Object.keys(y), ...Object.keys(z)])) { const v = three(x[k], y[k], z[k]); if (v !== undefined && !(y[k] === undefined && z[k] === x[k]) && !(z[k] === undefined && y[k] === x[k])) out[k] = v; }
  return styleId(out);
}
function mergeCell(b, o, t) {
  if (same(o, t) || same(t, b)) return o;
  if (same(o, b)) return t;
  const [bv, bs = '', bn = '', bx = []] = open(b), [ov, os = '', on = '', ox = []] = open(o), [tv, ts = '', tn = '', tx = []] = open(t);
  const others = mergeSets(new Set(bx), new Set(ox), new Set(tx));
  const v = three(bv ?? null, ov ?? null, tv ?? null, (x, y) => { others.add(y); return x; });
  const n = three(bn || null, on || null, tn || null, (x, y) => (x.includes(y) ? x : y.includes(x) ? y : `${y}\n\n${x}`)) || '';
  others.delete(v);
  const e = pack(v ?? null, mergeStyles(bs, os, ts), n, [...others].sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)));
  return e === null ? undefined : e;
}
/** Whether somebody typed something in there since `b`. */
const typed = (b, e) => { if (same(b, e)) return false; const [bv, , bn, bx] = open(b), [v, , n, x] = open(e); return (v != null && !same(bv, v)) || (!!n && n !== bn) || (!!x && !same(bx, x)); };

/** Which rows are gone and new. `names` has the rows of a side that something may be typed in. A row that one side took away stays if the other side typed in it since. */
function mergeAxis(b, o, t, touched, names) {
  const fresh = new Set(), both = o.gone.with(t.gone, (x, y) => x && y), one = o.gone.with(t.gone, (x, y) => x !== y).with(b.gone, (x, y) => x && !y); // if it was gone before, one side brought it back
  const stay = [];
  if (one.size) for (const side of ['o', 't']) for (const k of names(side)) if (!k.includes('+') && one.has(+k) && (side === 'o' ? t : o).gone.has(+k) && touched(k, side)) stay.push([+k, +k + 1]);
  const gone = both.with(one.with(Runs.of(stay), (x, y) => x && !y), (x, y) => x || y);
  for (const id of new Set([...o.fresh, ...t.fresh])) if ((o.fresh.has(id) && t.fresh.has(id)) || !b.fresh.has(id) || touched(id, o.fresh.has(id) ? 'o' : 't')) fresh.add(id);
  const live = (k) => (k.includes('+') ? fresh.has(k) : !gone.has(+k)), keep = (m) => { for (const k of [...m.keys()]) if (!live(k)) m.delete(k); return m; };
  const A = (x) => mapText(x.at), at = A(o) === A(t) || A(t) === A(b) ? o.at : A(o) === A(b) ? t.at : A(o) > A(t) ? o.at : t.at; // of two sorts, one
  const out = { gone, fresh, at: keep(new Map(at)), size: keep(mergeMaps(b.size, o.size, t.size)), hidden: keep(mergeSets(b.hidden, o.hidden, t.hidden)), style: new Map(), level: keep(mergeMaps(b.level, o.level, t.level)) };
  for (const [k, v] of b.level) if ((!o.level.has(k) && t.level.get(k) === v) || (!t.level.has(k) && o.level.get(k) === v)) out.level.delete(k); // a group that one side took apart
  for (const k of new Set([...o.style.keys(), ...t.style.keys()])) { const s = mergeStyles(b.style.get(k) || '', o.style.get(k) || '', t.style.get(k) || ''); if (s && live(k)) out.style.set(k, s); }
  if (out.at.size) { // a place that two rows would share means the sort can't be kept
    const places = new Set(); let ok = true;
    for (const v of out.at.values()) { if (places.has(v)) ok = false; places.add(v); }
    for (const v of places) if (live(v) && !out.at.has(v)) ok = false;
    if (!ok) out.at = new Map();
  }
  return { ...out, live };
}

/** What somebody wrote themselves. If both sides changed it, the other one is kept as well. */
const LEFT = { name: 'Name of a table or an area', text: 'Text of a comment', say: 'Words for a cell' };
const absent = (v) => v === undefined;
/** An object by its parts, where a part that one side took away and the other left alone is gone. `columns` has parts of its own. */
function mergeParts(b, o, t, both) {
  const c = {}, p = b || {};
  for (const f of new Set([...Object.keys(o), ...Object.keys(t)])) {
    if ((absent(o[f]) && same(t[f], p[f])) || (absent(t[f]) && same(o[f], p[f]))) continue;
    const v = f === 'columns' && plainObject(o[f]) && plainObject(t[f]) ? mergeParts(plainObject(p[f]) ? p[f] : {}, o[f], t[f]) : three(p[f], o[f], t[f], both?.(f));
    if (!absent(v)) c[f] = v;
  }
  return c;
}
/** Things with names, such as charts. One that was taken away stays if the other side changed it. */
function mergeThings(b, o, t, both) {
  const out = new Map();
  for (const k of new Set([...o.keys(), ...t.keys()])) {
    const p = b.get(k), x = o.get(k), y = t.get(k);
    if (x && y) out.set(k, mergeParts(p, x, y, both)); else { const z = x || y; if (!p || steady(z) !== steady(p)) out.set(k, z); }
  }
  return out;
}
const mergeFilter = (b, o, t) => (o && t && !same(o, t) && !same(o, b) && !same(t, b) ? mergeParts(b, { columns: {}, ...o }, { columns: {}, ...t }) : three(b, o, t));

function mergeSheet(b, o, t, kept) {
  const S = { o, t }, has = (x, r, c) => (r.includes('+') ? x.rows.fresh.has(r) : !x.rows.gone.has(+r)) && (c.includes('+') ? x.cols.fresh.has(c) : !x.cols.gone.has(+c));
  const cell = (x, r, c) => x.cells[r]?.[c];
  const rowTouched = (r, side) => { const x = S[side].cells[r]; if (!x) return false; for (const c in x) if (typed(cell(b, r, c), x[c])) return true; return false; };
  let columns = null;
  const typedCols = (side) => {
    columns ??= { o: null, t: null };
    if (!columns[side]) { const got = (columns[side] = new Set()), x = S[side].cells; for (const r in x) if (!same(x[r], b.cells[r])) for (const k in x[r]) if (!got.has(k) && typed(cell(b, r, k), x[r][k])) got.add(k); }
    return columns[side];
  };
  const rows = mergeAxis(b.rows, o.rows, t.rows, rowTouched, (side) => Object.keys(S[side].cells)), cols = mergeAxis(b.cols, o.cols, t.cols, (c, side) => typedCols(side).has(c), typedCols);
  const cells = {}, simple = !cols.gone.size && !o.cols.gone.size && !t.cols.gone.size && !b.cols.fresh.size;
  for (const r of new Set([...Object.keys(o.cells), ...Object.keys(t.cells)])) {
    if (!rows.live(r)) continue;
    const x = o.cells[r] || {}, y = t.cells[r] || {}, z = b.cells[r] || {}, row = {};
    // Where one side took the row or column away and it stays, that side has said nothing about its cells.
    const all = simple && has(o, r, '0') && has(t, r, '0') ? null : new Set([...Object.keys(x), ...Object.keys(y), ...Object.keys(z)]);
    let any = false;
    const put = (c) => {
      const p = all && !has(o, r, c) && has(b, r, c) ? z[c] : x[c], q = all && !has(t, r, c) && has(b, r, c) ? z[c] : y[c], e = mergeCell(z[c], p, q);
      if (e !== undefined && (!all || cols.live(c))) { row[c] = e; any = true; }
    };
    if (all) all.forEach(put); else { for (const c in x) put(c); for (const c in y) if (!(c in x)) put(c); }
    if (any) cells[r] = row;
  }
  const say = (what) => (x, y) => { kept(what, y); return x; };
  const charts = mergeThings(b.charts, o.charts, t.charts, (f) => (f === 'title' ? say('Title of a chart') : undefined)), things = {};
  for (const kind of KINDS) if (o.things[kind] || t.things[kind]) { const m = mergeThings(b.things[kind] || new Map(), o.things[kind] || new Map(), t.things[kind] || new Map(), (f) => (LEFT[f] ? say(LEFT[f]) : undefined)); if (m.size) things[kind] = m; }
  const more = {};
  for (const k of ['plain', 'tab']) { const v = three(b.more[k], o.more[k], t.more[k]); if (v !== undefined) more[k] = v; }
  const out = { name: three(b.name, o.name, t.name, say('Name of a sheet')), order: three(b.order, o.order, t.order), frozen: [0, 1].map((i) => three(b.frozen[i], o.frozen[i], t.frozen[i])), rows, cols, merged: mergeMaps(b.merged, o.merged, t.merged), filter: mergeFilter(b.filter, o.filter, t.filter), charts, things, cells, more };
  // What was taken away on one side and left alone on the other is gone.
  for (const [k, v] of b.merged) if ((!o.merged.has(k) && t.merged.get(k) === v) || (!t.merged.has(k) && o.merged.get(k) === v)) out.merged.delete(k);
  if ((!o.filter && same(b.filter, t.filter)) || (!t.filter && same(b.filter, o.filter))) out.filter = null;
  if (out.filter) { const m = /^=\[([^,:]+),([^,:]+)(?::([^,:]+),([^,:]+))?\]$/.exec(out.filter.range); if (m && !area(axisFrom(rows, ROWS, 1), axisFrom(cols, COLS, 1), m[1], m[2], m[3] ?? m[1], m[4] ?? m[2])) out.filter = null; } // the rows it was for are gone
  separate(out);
  return out;
}
/** Areas that don't touch each other, in strips of 64 rows so that only those nearby are compared. Someone could make a file where that
 *  is still very many, so there is an end to it, and then nothing more fits in. */
class Apart {
  constructor() { this.strips = new Map(); this.left = 5e7; }
  add(a) {
    const from = a.r1 >> 6, to = a.r2 >> 6;
    for (let i = from; i <= to; i++) { const l = this.strips.get(i); if (l && ((this.left -= l.length) < 0 || l.some((z) => z.r1 <= a.r2 && z.r2 >= a.r1 && z.c1 <= a.c2 && z.c2 >= a.c1))) return false; }
    if ((this.left -= to - from) < 0) return false;
    for (let i = from; i <= to; i++) { const l = this.strips.get(i); if (l) l.push(a); else this.strips.set(i, [a]); }
    return true;
  }
  /** The areas in a row, from left to right, as a function that finds the one at a column. */
  row(r) {
    const near = this.strips.get(r >> 6);
    if (!near) return null;
    this.left -= near.length;
    const l = near.filter((a) => a.r1 <= r && a.r2 >= r).sort((a, b) => a.c1 - b.c1);
    return l.length ? (c) => { let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m].c1 <= c) a = m + 1; else b = m; } return a && l[a - 1].c2 >= c ? l[a - 1] : null; } : null;
  }
}
/** Merged cells may not overlap, and may not hide what somebody typed. Those that would are taken apart. */
function separate(s) {
  if (!s.merged.size) return;
  const R = axisFrom(s.rows, ROWS, 1), C = axisFrom(s.cols, COLS, 1), all = new Apart();
  for (const k of [...s.merged.keys()].sort()) {
    const [c1, r1] = k.split(','), [c2, r2] = s.merged.get(k).split(','), a = area(R, C, c1, r1, c2, r2);
    if (!a || (a.r1 === a.r2 && a.c1 === a.c2) || a.r2 - a.r1 > 5000) { s.merged.delete(k); continue; }
    a.k = k;
    if (!all.add(a)) s.merged.delete(k);
  }
  const cols = new Map(), col = (c) => { let p = cols.get(c); if (p === undefined) cols.set(c, (p = C.pos(readName(c, COLS)))); return p; };
  for (const k in s.cells) {
    const r = R.pos(readName(k, ROWS)), at = r < 0 ? null : all.row(r);
    if (all.left < 0) { s.merged.clear(); return; }
    if (at) for (const c in s.cells[k]) { const p = col(c), a = p < 0 ? null : at(p); if (a && open(s.cells[k][c])[0] !== null && !(r === a.r1 && p === a.c1)) s.merged.delete(a.k); }
  }
}
/** Rows and columns of an area whose corners are places. If a corner is gone the area gets smaller. */
function area(R, C, c1, r1, c2, r2) {
  const p = R.find(readName(r1, ROWS)), q = R.find(readName(r2, ROWS)), u = C.find(readName(c1, COLS)), v = C.find(readName(c2, COLS));
  const a = { r1: p.i, c1: u.i, r2: q.live ? q.i : q.i - 1, c2: v.live ? v.i : v.i - 1 };
  return a.r1 <= a.r2 && a.c1 <= a.c2 && a.r2 < ROWS && a.c2 < COLS ? a : null;
}

const emptySheet = () => ({ name: '', order: '', frozen: [0, 0], rows: emptyAxis(), cols: emptyAxis(), merged: new Map(), filter: null, charts: new Map(), things: {}, cells: {}, more: {} });
const equal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const asBytes = (x) => (typeof x === 'string' ? encoder.encode(x) : x instanceof Uint8Array ? x : new Uint8Array(x));

/** The bytes with the edits of both sides. */
function merge(base, one, other) {
  one = asBytes(one); other = asBytes(other);
  if (equal(one, other)) return one;
  if (base && base.length !== 0) { base = asBytes(base); if (equal(other, base)) return one; if (equal(one, base)) return other; }
  const o = read(one), t = read(other), b = base && base.length !== 0 ? read(base) : { sheets: new Map(), names: new Map(), kept: [] };
  const kept = new Map(), key = (x) => x.join('\u0000'), add = (what, was) => kept.set(key([what, was]), [what, was]);
  const has = (d) => new Set(d.kept.map(key)), all = mergeSets(has(b), has(o), has(t));
  for (const k of [...o.kept, ...t.kept]) if (all.has(key(k))) add(...k);
  const text = (id, s) => write({ sheets: new Map([[id, s]]), names: new Map(), kept: [] });
  const sheets = new Map();
  for (const id of new Set([...o.sheets.keys(), ...t.sheets.keys()])) {
    const x = o.sheets.get(id), y = t.sheets.get(id), p = b.sheets.get(id);
    if (x && y) sheets.set(id, mergeSheet(p || emptySheet(), x, y, add));
    else if (!p || text(id, x || y) !== text(id, p)) sheets.set(id, x || y);
  }
  if (!sheets.size) for (const d of [o, t]) for (const [id, s] of d.sheets) sheets.set(id, s);
  // Two sheets can't have one name.
  const names = new Set();
  for (const id of [...sheets.keys()].sort()) {
    const s = sheets.get(id); let n = s.name;
    for (let i = 2; names.has(n.toLowerCase()); i++) n = `${s.name.slice(0, 28)} ${i}`;
    names.add(n.toLowerCase());
    if (n !== s.name) sheets.set(id, { ...s, name: n });
  }
  const defined = new Map();
  for (const k of new Set([...o.names.keys(), ...t.names.keys()])) {
    const p = b.names.get(k), x = o.names.get(k), y = t.names.get(k);
    if (!x || !y) { if (!p || !same(x || y, p)) defined.set(k, x || y); continue; }
    defined.set(k, three(p, x, y, (u, v) => { add(`The name ${v[0]}`, v[1]); return u; }));
  }
  return encoder.encode(write({ sheets, names: defined, kept: [...kept.values()] }));
}

Object.assign(Sheets, { ending: 'alsheet', KINDS, readFile: read, writeFile: write, blank, merge, Axis, Apart, axisFrom, axisInto, emptyAxis, emptySheet, styleId, styleOf, restyle, pack, openCell: open, steady, areaOf: area, cellsText });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
