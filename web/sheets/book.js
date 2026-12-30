// An open file. It knows which formulas depend on what, works out only those that have to be, and makes every change in a way that can
// be undone, also after another computer has changed something else. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./file.js') : globalThis.Sheets;
const { ROWS, COLS, E, Err, Arr, Ref, Areas, Fn, isErr, lower, readNumber, resolve, compiled, deref, compare, Axis, axisFrom, axisInto, pack, openCell, order, LONG } = Sheets;

const COST = 4e7; // how much one cell may work before it gives up
const DEPTH = 100; // formulas inside of formulas before they are put in a queue instead

class Cell {
  constructor(sheet, r, c) {
    this.sheet = sheet; this.r = r; this.c = c;
    this.v = null; this.f = null; this.src = null; this.s = ''; this.n = ''; this.x = null; // what the file has. `src` is the formula as it is written there
    this.val = null; this.dirty = false; this.busy = false; this.stale = false; this.waits = false; this.circle = false; this.tries = 0;
    this.look = null; this.deps = null; this.arr = null; this.from = null; this.lost = false; // `arr` is a result for many cells, and `from` the cell it comes from
  }
  get empty() { return this.v === null && !this.f && !this.s && !this.n && !this.x; }
}
class Row { constructor() { this.cells = []; this.text = null; this.styles = null; } }

/** Ranges that formulas use, and a way to find those that have a cell in them. Each lies in tiles about its own size. */
class Ranges {
  constructor() { this.all = new Map(); this.tiles = new Map(); this.sizes = []; this.pass = 0; }
  add(r1, c1, r2, c2, cell) {
    const key = `${r1},${c1},${r2},${c2}`;
    let n = this.all.get(key);
    if (!n) {
      this.all.set(key, n = { r1, c1, r2, c2, deps: new Set(), key, pass: 0, tiles: [] });
      n.i = Math.max(0, Math.min(4, Math.ceil((Math.log2(r2 - r1 + 1) - 6) / 4)));
      n.j = c2 - c1 < 4 ? 0 : c2 - c1 < 64 ? 1 : 2;
      const size = n.i * 3 + n.j, a = 4 + 4 * n.i, w = WIDE[n.j];
      if (!this.sizes.includes(size)) this.sizes.push(size);
      for (let r = n.r1 >> a; r <= n.r2 >> a; r++) for (let c = n.c1 >> w; c <= n.c2 >> w; c++) { const k = (r * 16384 + c) * 16 + size; let t = this.tiles.get(k); if (!t) this.tiles.set(k, (t = { k, list: [], pass: 0, left: 0 })); t.list.push(n); t.pass = 0; n.tiles.push(t); }
    }
    n.deps.add(cell);
  }
  drop(r1, c1, r2, c2, cell) {
    const n = this.all.get(`${r1},${c1},${r2},${c2}`);
    if (!n) return;
    n.deps.delete(cell);
    if (!n.deps.size) { this.all.delete(n.key); for (const t of n.tiles) { const l = t.list, i = l.indexOf(n); l[i] = l[l.length - 1]; l.pop(); t.pass = 0; if (!l.length) this.tiles.delete(t.k); } }
  }
  /** Calls `f` for every formula that uses a range with this cell in it, and once for each in one pass. A tile where all of them have
   *  been found already costs nothing any more, or long rows of growing sums would take forever. */
  over(r, c, f) {
    const { pass } = this;
    for (const s of this.sizes) {
      const i = Math.floor(s / 3), t = this.tiles.get(((r >> (4 + 4 * i)) * 16384 + (c >> WIDE[s % 3])) * 16 + s);
      if (!t) continue;
      if (t.pass !== pass) { t.pass = pass; t.left = 0; for (const n of t.list) if (n.pass !== pass) t.left++; }
      if (!t.left) continue;
      for (const n of t.list) if (n.pass !== pass && n.r1 <= r && r <= n.r2 && n.c1 <= c && c <= n.c2) { n.pass = pass; for (const u of n.tiles) if (u.pass === pass) u.left--; n.deps.forEach(f); }
    }
  }
}
const WIDE = [0, 5, 14];

class Sheet {
  constructor(book, id) { this.book = book; this.id = id; this.name = ''; this.order = ''; this.rows = []; this.R = new Axis(ROWS, 24); this.C = new Axis(COLS, 100); this.frozen = [0, 0]; this.merged = []; this.filter = null; this.charts = new Map(); this.more = {}; this.ranges = new Ranges(); this.blocked = new Set(); this.wide = 0; this.far = false; this.spots = null; this.count = 0; this.things = Object.fromEntries(Sheets.KINDS.map((k) => [k, new Map()])); this.viewing = null; this.thingsAt = 0; this.kept = null; }
  get slots() { return { rows: this.R, cols: this.C }; }
  cell(r, c) { return this.rows[r]?.cells[c] || null; }
  make(r, c) {
    const l = this.rows.length;
    if (r >= l) { if (r - this.count > 1000 + 4 * this.count) this.far = true; if (!this.far) while (this.rows.length < r) this.rows.push(null); }
    let row = this.rows[r];
    if (!row) { row = this.rows[r] = new Row(); this.spots = null; this.count++; }
    const cells = row.cells;
    if (cells.length < c) { this.book.room -= c - cells.length; while (cells.length < c) cells.push(null); }
    if (c >= this.wide) this.wide = c + 1;
    return cells[c] ??= new Cell(this, r, c);
  }
  /** The first row from `r` on that may have cells, or Infinity. Where there are few rows with much room between them, `far` is set and
   *  the room isn't walked through. */
  next(r) {
    if (!this.far) return r < this.rows.length ? r : Infinity;
    const l = this.spots ??= Object.keys(this.rows).filter((k) => this.rows[k]).map(Number);
    let a = 0, b = l.length;
    while (a < b) { const m = (a + b) >> 1; if (l[m] < r) a = m + 1; else b = m; }
    return a < l.length ? l[a] : Infinity;
  }
  /** Makes room for `n` rows, or takes some away if `n` is less than nothing. */
  slide(at, n) {
    const { rows } = this;
    if (at >= rows.length) return;
    if (!this.far) { if (n < 0) rows.splice(at, -n); else this.rows = rows.slice(0, at).concat(Array(n).fill(null), rows.slice(at)); } else { const l = []; for (let r = this.next(0); r < Infinity; r = this.next(r + 1)) if (r < at) l[r] = rows[r]; else if (r >= at - n) l[r + n] = rows[r]; this.rows = l; this.spots = null; }
    if (this.rows.length > ROWS) { this.rows.length = ROWS; this.spots = null; }
  }
  /** 0 if a row is seen, 1 if somebody hid it and 2 if a filter did. */
  hidden(r) { const { hidden, filtered } = this.R; if (!hidden.size && !filtered.size) return 0; const id = this.R.id(r); return filtered.has(id) ? 2 : hidden.has(id) ? 1 : 0; }
  /** The style a cell shows, which may come from its row or column. */
  styleId(r, c) {
    const x = this.rows[r]?.cells[c];
    if (x) { const src = x.from || x; if (!x.s && src.arr?.marks) return markStyle(src.arr.marks[(r - src.r) * src.arr.w + c - src.c]); if (x.s || x.v !== null || x.f) return x.s; }
    return (this.R.style.size && this.R.style.get(this.R.id(r))) || (this.C.style.size && this.C.style.get(this.C.id(c))) || (x ? x.s : ''); }
  each(f) { for (let r = this.next(0); r < Infinity; r = this.next(r + 1)) { const row = this.rows[r]; if (row) for (const x of row.cells) if (x) f(x); } }
  /** The last row and column with something in them, as [rows, columns]. */
  used(shown = false) {
    let h = 0, w = 0;
    if (this.far) this.next(0);
    for (let i = (this.far ? this.spots : this.rows).length - 1; i >= 0; i--) { const r = this.far ? this.spots[i] : i, l = this.rows[r]?.cells; if (!l) continue; for (let c = l.length - 1; c >= (h ? w : 0); c--) { const x = l[c]; if (x && (x.val !== null || x.v !== null || x.f || (!shown && (x.s || x.n)))) { h ||= r + 1; w = Math.max(w, c + 1); break; } } }
    return [h, w];
  }
  mergedAt(r, c) { for (const m of this.merged) if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) return m; return null; }
}

/** How the parts of a pivot table look, unless its cells have a look of their own. */
function markStyle(m) {
  if (!m) return '';
  return (m.id ??= Sheets.styleId({ ...(m.head && { bold: true, fill: '#f3f3f3', ...(m.last && { bottom: 'thin #a6a6a6' }) }), ...(m.right && { align: 'right' }), ...((m.sum === true || m.sum === 'sub' || m.sum === 'all') && { bold: true }), ...(m.sum === 'all' && { top: 'thin #a6a6a6' }), ...(m.format && { format: m.format, ...(m.head && { align: 'right' }) }), ...(m.left && { align: 'left' }) }));
}
class Later { constructor() { this.cell = null; } }
const later = new Later();

const SPREAD = 'This file is too large to open.';
class Book {
  constructor(doc) {
    this.sheets = []; this.byId = new Map(); this.names = new Map(); this.kept = []; this.formulas = new Map();
    this.queue = []; this.moving = new Set(); this.epoch = 0; this.deep = 0; this.cost = 0; this.frames = []; this.wait = []; this.running = false;
    this.cache = new Map(); this.changed = new Set();
    this.circular = new Set(); this.loops = 0; this.loopers = new Set(); // cells in circles, how often they may go around, and those that do
    this.room = 1e8; // how many empty places before cells far to the right there may be
    if (doc) this.load(doc);
  }

  // ---- in and out -----------------------------------------------------------------------------------------------------------

  static open(bytes) { return new Book(Sheets.readFile(bytes)); }
  load(doc) {
    this.kept = doc.kept.slice();
    for (const [id, s] of doc.sheets) this.addSheet(id, s);
    this.arrange();
    for (const [k, [name, src]] of doc.names) this.names.set(k, { name, src, f: null });
    this.readNames();
    for (const [id, s] of doc.sheets) this.fill(this.byId.get(id), s);
    this.relink();
    for (const s of this.sheets) this.refilter(s);
    this.all();
  }
  addSheet(id, s) {
    const sheet = new Sheet(this, id);
    Object.assign(sheet, { name: s.name, order: s.order, frozen: [...s.frozen], more: { ...s.more }, R: axisFrom(s.rows, ROWS, 24), C: axisFrom(s.cols, COLS, 100) });
    this.byId.set(id, sheet); this.sheets.push(sheet);
    return sheet;
  }
  arrange() { this.sheets.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : a.id < b.id ? -1 : 1)); }
  /** The parts of a sheet that point at places. */
  fill(sheet, s) {
    for (const [k, v] of s.merged) { const [c1, r1] = k.split(','), [c2, r2] = v.split(','), a = Sheets.areaOf(sheet.R, sheet.C, c1, r1, c2, r2); if (a) sheet.merged.push(a); }
    sheet.filter = s.filter && this.readFilter(sheet, s.filter);
    for (const [k, v] of s.charts) sheet.charts.set(k, this.readChart(sheet, v));
    for (const kind in s.things) for (const [k, v] of s.things[kind]) sheet.things[kind].set(k, this.readThing(sheet, v));
    const cols = new Map(), irregular = !sheet.R.plain;
    this.known = [];
    for (const r in s.cells) {
      const rid = Sheets.readName(r, ROWS), p = irregular ? sheet.R.pos(rid) : rid, row = s.cells[r];
      if (p < 0) continue;
      for (const c in row) {
        let q = cols.get(c);
        if (q === undefined) cols.set(c, (q = sheet.C.pos(Sheets.readName(c, COLS))));
        if (q >= 0) this.put(sheet.make(p, q), row[c]);
      }
      if (this.room < 0) throw new Error(SPREAD);
    }
    this.known = null;
  }
  places = (id) => this.byId.get(id)?.slots;
  /** A formula of the file. While a sheet is read, the text of one that goes down a column is there again in every row, and is read once. */
  decode(src, cell) {
    const here = this.known && (this.known[cell.c] ??= new Map()), had = here?.get(src);
    if (had && cell.r >= had.lo && cell.r <= had.hi) return had;
    const got = Sheets.decode(src, cell.sheet.id, cell.r, cell.c, this.places, this.formulas);
    if (here && got.lo < Infinity) here.set(src, got);
    return got;
  }
  /** Gives a cell what the file says about it. */
  put(cell, e, f) {
    cell.f = null; cell.src = null; cell.lost = false;
    let v = e;
    if (Array.isArray(e)) { v = e[0]; cell.s = e[1]; cell.n = e[2] || ''; cell.x = e[3] || null; } else { cell.s = ''; cell.n = ''; cell.x = null; }
    if (typeof v === 'string') {
      const h = v.charCodeAt(0);
      if (h === 61) {
        const err = v.length < 12 && v[1] === '#' && Sheets.ERRORS.get(v.slice(1));
        if (err) v = err; else if (f) { cell.f = f; cell.src = v; v = null; } else { const { f, lost } = this.decode(v, cell); cell.f = f; cell.src = v; cell.lost = lost; v = null; }
      } else if (h === 39) v = v.slice(1);
    }
    cell.v = v ?? null;
    if (!cell.f) cell.val = cell.v;
  }
  /** The value of a cell as the file has it. */
  value(cell) {
    if (cell.f) return (cell.src ??= Sheets.encode(cell.f, cell.sheet.id, cell.r, cell.c, this.places));
    const v = cell.v;
    return typeof v === 'string' ? (v[0] === '=' || v[0] === "'" ? "'" + v : v) : isErr(v) ? '=' + v.code : v;
  }
  pack(cell) { return cell ? pack(this.value(cell), cell.s, cell.n, cell.x) : null; }
  /** Writes a row for the file, and keeps it until the row changes. */
  rowText(s, row) {
    const o = [], st = new Set();
    let sorted = true, before = -1;
    for (let c = 0; c < row.cells.length; c++) { const x = row.cells[c], e = x && !x.empty ? this.pack(x) : null; if (e === null) continue; const id = s.C.id(c); if (typeof id !== 'number' || id < before) sorted = false; else before = id; o.push([id, e]); if (x.s) st.add(x.s); }
    if (!sorted) o.sort((a, b) => order(a[0], b[0]));
    let t = '';
    for (const [id, e] of o) t += `${t && ','}"${id}":${JSON.stringify(e)}`;
    row.text = t; row.styles = st;
  }
  /** Writes rows ahead of the next save, until some time has come. True if there is nothing left to write. */
  warm(until) {
    let n = 0;
    for (const s of this.sheets) for (let p = s.next(0); p < Infinity; p = s.next(p + 1)) { const row = s.rows[p]; if (row && row.text === null) { this.rowText(s, row); if ((++n & 15) === 0 && performance.now() > until) return false; } }
    return true;
  }
  /** The file as text. Rows that haven't changed are kept as they were written the last time. */
  save() {
    const sheets = new Map();
    for (const s of this.sheets) {
      const ready = [];
      for (let p = s.next(0); p < Infinity; p = s.next(p + 1)) {
        const row = s.rows[p];
        if (!row) continue;
        if (row.text === null) this.rowText(s, row);
        if (row.text) ready.push([s.R.id(p), row.text, row.styles]);
      }
      if (s.R.at.size) ready.sort((a, b) => order(a[0], b[0]));
      const slot = (r, c) => `${s.C.slot(c)},${s.R.slot(r)}`;
      const charts = new Map([...s.charts].map(([k, v]) => [k, this.writeChart(s, v)]));
      sheets.set(s.id, { name: s.name, order: s.order, frozen: s.frozen, rows: axisInto(s.R), cols: axisInto(s.C), merged: new Map(s.merged.map((m) => [slot(m.r1, m.c1), slot(m.r2, m.c2)])), filter: s.filter && this.writeFilter(s, s.filter), charts, things: Object.fromEntries(Object.entries(s.things).map(([kind, m]) => [kind, new Map([...m].map(([k, v]) => [k, this.writeThing(s, v)]))])), more: s.more, ready });
    }
    const names = new Map([...this.names].map(([k, n]) => [k, [n.name, n.src]]));
    return Sheets.writeFile({ sheets, names, kept: this.kept });
  }
  bytes() { return new TextEncoder().encode(this.save()); }

  // Ranges of filters and charts are written like references in a formula.
  rangeOut(own, x) { return Sheets.encode(Sheets.makeFormula([{ k: x.r1 === x.r2 && x.c1 === x.c2 ? 'cell' : 'range', s: x.sheet && x.sheet !== own ? x.sheet.id : null, r1: x.r1 + 9, R1: false, c1: x.c1 + 9, C1: false, r2: x.r2 + 9, R2: false, c2: x.c2 + 9, C2: false }]), own.id, -9, -9, this.places); }
  rangeIn(own, src) { const { f } = Sheets.decode(src, own.id, -9, -9, this.places), p = f.parts.length === 1 && typeof f.parts[0] !== 'string' ? f.parts[0] : null, q = p && resolve(p, -9, -9); const sheet = q && (p.s ? this.byId.get(p.s) : own); return sheet ? { r1: q.r1, c1: q.c1, r2: q.r2, c2: q.c2, sheet } : null; }
  readChart(s, v) { return { ...v, range: this.rangeIn(s, v.range), src: v.range, at: v.at }; }
  writeChart(s, v) { const { src, ...o } = v; return { ...o, range: v.range ? this.rangeOut(s, v.range) : src }; }
  readFilter(s, v) { const range = this.rangeIn(s, v.range); return range && { range, columns: new Map(Object.entries(v.columns || {}).map(([k, x]) => [Sheets.readName(k, COLS), x]).filter(([k]) => k !== null)) }; }
  writeFilter(s, v) { return { range: this.rangeOut(s, v.range), columns: Object.fromEntries([...v.columns].map(([k, x]) => [String(k), x])) }; }

  /** Something that lies over the cells. `on` has its areas, and `f` the formulas in it, which are written as seen from the first cell. */
  readThing(s, v) {
    if (!v.on) return { ...v };
    const on = v.on.map((r) => this.rangeIn(s, r)).filter((a) => a && a.sheet === s).map(({ r1, c1, r2, c2 }) => ({ r1, c1, r2, c2 })), x = { ...v, on, was: v.on, f: {}, src: {} };
    for (const k of INSIDE) if (typeof v[k] === 'string' && v[k][0] === '=') { x.src[k] = v[k]; x.f[k] = Sheets.decode(v[k], s.id, on[0]?.r1 ?? 0, on[0]?.c1 ?? 0, this.places, this.formulas).f; }
    return x;
  }
  writeThing(s, x) {
    if (!x.on) return x;
    const { f, src, was, ...v } = x;
    v.on = x.on.length ? x.on.map((a) => this.rangeOut(s, a)) : was;
    for (const k in f) v[k] = src[k] ??= Sheets.encode(f[k], s.id, x.on[0]?.r1 ?? 0, x.on[0]?.c1 ?? 0, this.places);
    return v;
  }
  /** Everything with areas, as [sheet, kind, name, what the file says]. */
  thingList() { const l = []; for (const s of this.sheets) for (const kind in s.things) for (const [k, v] of s.things[kind]) if (v.on) l.push([s.id, kind, k, this.writeThing(s, v)]); return l; }

  // ---- what depends on what -----------------------------------------------------------------------------------------------------

  sheet(id) { return this.byId.get(id); }
  sheetNamed(n) { n = n.toLowerCase(); return this.sheets.find((s) => s.name.toLowerCase() === n); }
  sheetName = (id) => this.byId.get(id)?.name;
  sheetId = (n) => this.sheetNamed(n)?.id;
  name(low) { return this.names.get(low)?.f || null; }
  readNames() { for (const n of this.names.values()) { n.f = Sheets.decode(n.src, this.sheets[0].id, 0, 0, this.places, this.formulas).f; } }
  parse(text, sheet, r, c) { return Sheets.parse(Sheets.untabled ? Sheets.untabled(this, text, sheet, r, c) : text, r, c, this.sheetId, this.formulas); }
  formulaText(cell) { const t = Sheets.textOf(cell.f, cell.r, cell.c, this.sheetName); return Sheets.tabled ? Sheets.tabled(this, t, cell.sheet, cell.r, cell.c) : t; }
  /** The formula with plain ranges only, for other programs. */
  plainFormula(cell) { return Sheets.textOf(cell.f, cell.r, cell.c, this.sheetName); }

  /** Calls `g` with every range a formula names, also those behind names. */
  precedents(cell, g) {
    const go = (f, seen) => {
      compiled(f);
      for (const p of f.refs) { const q = resolve(p, cell.r, cell.c), s = p.s === null ? cell.sheet : this.byId.get(p.s); if (q && s) g(s, q, p.k); }
      if (this.names.size && f.tree) for (const w of (f.words ??= wordsOf(f))) { const n = this.names.get(w); if (n?.f && !seen.has(w)) { seen.add(w); go(n.f, seen); } }
    };
    go(cell.f, new Set());
    if (cell.f.volatile) this.moving.add(cell);
  }
  link(cell) {
    this.precedents(cell, (s, q, k) => {
      const t = k === 'cell' ? s.rows[q.r1]?.cells[q.c1] : null;
      if (!t) s.ranges.add(q.r1, q.c1, q.r2, q.c2, cell);
      else if (t.deps === null) t.deps = cell;
      else if (t.deps instanceof Set) t.deps.add(cell);
      else if (t.deps !== cell) t.deps = new Set([t.deps, cell]);
    });
  }
  unlink(cell) {
    this.precedents(cell, (s, q, k) => {
      const t = k === 'cell' ? s.rows[q.r1]?.cells[q.c1] : null;
      if (t) { if (t.deps instanceof Set) t.deps.delete(cell); else if (t.deps === cell) t.deps = null; }
      s.ranges.drop(q.r1, q.c1, q.r2, q.c2, cell); // the cell may not have been there when it was put in
    });
    this.moving.delete(cell);
  }
  relink() {
    this.moving.clear();
    for (const s of this.sheets) { s.ranges = new Ranges(); s.blocked.clear(); s.each((x) => { x.deps = null; }); }
    for (const s of this.sheets) s.each((x) => { if (x.f) this.link(x); });
  }
  /** Marks everything that depends on these cells. */
  touch(cells) {
    this.epoch++;
    if (this.cache.size) this.cache.clear();
    for (const s of this.sheets) s.ranges.pass++;
    const stack = cells.slice(), mark = (d) => { if (d.dirty) { if (d.busy) d.stale = true; return; } d.dirty = true; this.queue.push(d); stack.push(d); if (d.arr) this.ghosts(d, (g) => { g.dirty = true; stack.push(g); }); };
    while (stack.length) {
      const x = stack.pop();
      if (x.deps !== null) { if (x.deps instanceof Set) x.deps.forEach(mark); else mark(x.deps); }
      if (x.sheet.ranges.sizes.length) x.sheet.ranges.over(x.r, x.c, mark);
    }
  }
  /** Marks formulas themselves, and what depends on them. */
  dirty(cells) {
    const now = [];
    for (const x of cells) if (x.f && !x.dirty) { x.dirty = true; this.queue.push(x); now.push(x); if (x.arr) this.ghosts(x, (g) => { g.dirty = true; now.push(g); }); }
    this.touch(now);
  }
  all() { this.setting(); this.circular.clear(); this.epoch++; this.cache.clear(); this.queue = []; const many = [], rest = []; for (const s of this.sheets) s.each((x) => { if (x.f) { x.dirty = true; (x.arr || /[A-Z]\(/.test(x.f.key) && MANY.test(x.f.key) ? many : rest).push(x); } else if (x.from) { x.dirty = true; } }); for (const x of many) this.queue.push(x); for (const x of rest) this.queue.push(x); }
  ghosts(cell, g) { const { h, w } = cell.arr; for (let r = 0; r < h; r++) { const l = cell.sheet.rows[cell.r + r]?.cells; if (l) for (let c = 0; c < w; c++) { const x = l[cell.c + c]; if (x && x.from === cell) g(x); } } }

  // ---- working it out ----------------------------------------------------------------------------------------------------------------

  spend(n) { if ((this.cost += n) > COST) { this.cost = 0; throw E.CALC; } }
  read(sheet, r, c) {
    const x = sheet.rows[r]?.cells[c];
    if (!x) return null;
    if (x.dirty) this.work(x);
    return x.val;
  }
  /** Works until everything is done or `until` is over. True if it is done. */
  run(until = Infinity) {
    let n = 0;
    this.tick = (this.tick || 0) + 1;
    for (; this.at < this.queue.length || (this.at = 0, false); this.at++) {
      const x = this.queue[this.at];
      if (x.dirty && x.f) this.solve(x);
      if ((++n & 63) === 0 && performance.now() > until) { this.at++; return false; }
    }
    this.queue = []; this.at = 0;
    if (this.loopers.size) this.around();
    return true;
  }
  at = 0;
  /** Works out formulas that go in circles again and again, until next to nothing changes any more. Only if the file asks for it. */
  around() {
    const l = [...this.loopers].filter((x) => x.f); this.loopers.clear();
    for (let i = 1, most = 1; i < this.loops && most > this.least; i++) {
      most = 0;
      for (const x of l) { const was = x.val; x.dirty = true; this.solve(x); most = Math.max(most, typeof x.val === 'number' && typeof was === 'number' ? Math.abs(x.val - was) : x.val === was ? 0 : 1); }
      this.loopers.clear();
    }
    this.touch(l); for (const x of l) x.dirty = false;
    for (const x of this.queue) if (x.dirty && x.f) this.solve(x);
    this.queue = []; this.at = 0; this.loopers.clear();
  }
  /** Whether formulas may go in circles is said by the first sheet that says something about it. */
  setting() { const p = this.sheets.map((s) => s.things.page.get('p')?.loops).find((n) => n > 0); this.loops = p ? Math.min(1000, Math.floor(p)) : 0; this.least = 0.0001; }
  /** A cell and all it needs. Deep chains are worked off in a list, as the browser only lets functions call each other so deep. */
  solve(cell) {
    const wait = this.wait = [cell];
    cell.waits = true;
    this.frames.length = 0;
    while (wait.length) {
      const x = wait[wait.length - 1];
      if (x.dirty) {
        try { this.work(x, true); } catch (e) {
          if (e !== later) throw e;
          this.frames.length = 0;
          later.cell.waits = true; wait.push(later.cell);
          continue;
        }
      }
      x.waits = false; wait.pop();
    }
  }
  work(x, top = false) {
    if (!x.f) { if (x.from) this.work(x.from); else x.dirty = false; if (x.dirty) x.dirty = false; return; }
    if (!x.dirty) return;
    if (x.busy || (x.waits && !top)) { this.circles(x); return; }
    if (this.frames.length >= DEPTH) { later.cell = x; throw later; }
    x.busy = true; this.frames.push(x);
    const { cost, deep } = this;
    this.cost = 0; this.deep = 0;
    let v, tries = 0;
    do { // again if a result that fills cells came into what had been read already
      x.stale = false;
      try { v = compiled(x.f).val({ book: this, sheet: x.sheet, r: x.r, c: x.c, env: null }); } catch (e) {
        if (e === later) { x.busy = false; this.cost = cost; this.deep = deep; throw e; }
        if (e instanceof Err) v = e; else if (e instanceof RangeError) v = E.CALC; else { x.busy = false; throw e; }
      }
    } while (x.stale && ++tries < 5);
    this.cost = cost; this.deep = deep;
    x.busy = false; this.frames.pop();
    if (x.circle) { x.circle = false; if (this.loops) this.loopers.add(x); else v = E.CIRC; }
    if (v === E.CIRC) this.circular.add(x); else if (this.circular.size) this.circular.delete(x);
    this.finish(x, v);
  }
  /** Every formula between this one and itself is part of the circle. */
  circles(x) {
    const i = this.frames.indexOf(x);
    if (i >= 0) { for (let k = i; k < this.frames.length; k++) this.frames[k].circle = true; } else { for (let k = this.wait.indexOf(x); k < this.wait.length; k++) this.wait[k].circle = true; for (const f of this.frames) f.circle = true; }
    if (this.loops) { if (isErr(x.val) || x.val === null) x.val = 0; } else x.val = E.CIRC;
  }
  finish(x, v) {
    if (v === null || v === undefined) v = 0;
    else if (v instanceof Fn) v = E.CALC;
    else if (v instanceof Ref || v instanceof Areas) v = E.VALUE;
    const many = v instanceof Arr && (v.h > 1 || v.w > 1);
    if (v instanceof Arr && !many) v = v.d[0] ?? 0;
    x.dirty = false;
    if (many || x.arr) v = this.spill(x, many ? v : null, v);
    x.sheet.blocked[v === E.SPILL || (many && v === E.CIRC) ? 'add' : 'delete'](x);
    x.val = v;
    this.changed.add(x.sheet);
  }
  /** Puts an array into the cells below and beside its formula, if they are free. */
  spill(x, a, v) {
    const { sheet, r, c } = x, was = x.arr, touched = [];
    if (x.tick === this.tick) x.tries++; else { x.tick = this.tick; x.tries = 0; }
    if (a && x.tries > 12) { a = null; v = E.CIRC; } // it keeps changing what it depends on
    const losers = new Set(); // of two results that want the same cells, the one further up or left gets them, on every computer
    if (a) {
      let free = r + a.h <= ROWS && c + a.w <= COLS && !sheet.merged.some((m) => m.r1 < r + a.h && m.r2 >= r && m.c1 < c + a.w && m.c2 >= c);
      for (let i = sheet.next(r); free && i < r + a.h; i = sheet.next(i + 1)) { const l = sheet.rows[i]?.cells; if (l) for (let k = c; k < Math.min(c + a.w, l.length); k++) { const y = l[k]; if (!y || y === x) continue; if (y.v !== null || y.f || (y.from && y.from !== x && (y.from.r < r || (y.from.r === r && y.from.c < c)))) { free = false; break; } if (y.from && y.from !== x) losers.add(y.from); } }
      if (!free) { a = null; v = E.SPILL; losers.clear(); }
    }
    for (const o of losers) { this.ghosts(o, (y) => { y.from = null; y.val = null; y.dirty = false; touched.push(y); }); o.arr = null; if (!o.dirty) { o.dirty = true; this.queue.push(o); touched.push(o); } }
    if (was) for (let i = 0; i < was.h; i++) { const l = sheet.rows[r + i]?.cells; if (l) for (let k = 0; k < was.w; k++) { const y = l[c + k]; if (!y || y.from !== x) continue; y.dirty = false; if (a && i < a.h && k < a.w) continue; y.from = null; y.val = null; touched.push(y); } }
    x.arr = a;
    if (a) {
      for (let i = 0, n = 0; i < a.h; i++) for (let k = 0; k < a.w; k++, n++) {
        const z = a.d[n] ?? 0;
        if (n === 0) { v = z instanceof Arr || z instanceof Fn ? E.CALC : z; continue; }
        const y = sheet.make(r + i, c + k);
        if (y.from !== x || y.val !== z) { y.from = x; y.val = z; touched.push(y); }
      }
    }
    if (touched.length) this.touch(touched);
    if (was && sheet.blocked.size && touched.some((y) => y.from === null)) for (const b of sheet.blocked) if (b !== x && !b.dirty) { b.dirty = true; this.queue.push(b); this.touch([b]); } // there may be room for another one now
    return v;
  }

  // What many formulas ask of the same range is only worked out once, until something changes.
  keep(key, make) { let v = this.cache.get(key); if (v === undefined) this.cache.set(key, (v = make())); return v; }
  totals(ref) {
    const { sheet, r1, c1, c2 } = ref, key = `t${sheet.id}|${r1}|${c1}|${c2}`, epoch = this.epoch;
    let t = this.cache.get(key), from = r1;
    if (t && t.r2 <= ref.r2) from = t.r2 + 1; else t = null;
    let s = 0, n = 0, least = Infinity, most = -Infinity, err = null;
    if (t) ({ s, n, least, most, err } = t);
    const end = Math.min(ref.r2, sheet.rows.length - 1);
    if (!err) out: for (let r = sheet.next(from); r <= end; r = sheet.next(r + 1)) {
      const l = sheet.rows[r]?.cells;
      if (!l) continue;
      for (let c = c1, e = Math.min(c2, l.length - 1); c <= e; c++) {
        const x = l[c];
        if (!x) continue;
        if (x.dirty) this.work(x);
        const v = x.val;
        if (typeof v === 'number') { s += v; n++; if (v < least) least = v; if (v > most) most = v; } else if (v instanceof Err) { err = v; break out; }
      }
    }
    this.spend((end - from >> 3) + 1);
    const out = { s, n, least, most, err, r2: ref.r2 };
    if (epoch === this.epoch && ref.r2 > r1) this.cache.set(key, out);
    return out;
  }
  /** Where a value is in a range, counted along the rows, or null if it isn't worth an index yet. */
  find(ref, v, exact = false) {
    if (ref.h * ref.w < 64) return null;
    const key = `i${ref.sheet.id}|${ref.r1}|${ref.c1}|${ref.r2}|${ref.c2}`, seen = this.cache.get(key);
    if (seen === undefined) { this.cache.set(key, 1); return null; }
    let ix = seen;
    if (seen === 1) {
      ix = { map: new Map(), numbers: null };
      const epoch = this.epoch;
      Sheets.each({ book: this }, ref, (x, r, c) => { const k = typeof x === 'string' ? lower(x) : x, i = r * ref.w + c, l = ix.map.get(k); if (l) l.push(i); else ix.map.set(k, [i]); });
      if (epoch === this.epoch) this.cache.set(key, ix);
    }
    const k = typeof v === 'string' ? lower(v) : v;
    let hits = ix.map.get(k) || [];
    if (!exact && typeof v === 'number') {
      if (!ix.numbers) { ix.numbers = new Map(); for (const [t, l] of ix.map) if (typeof t === 'string') { const n = readNumber(t); if (n) ix.numbers.set(n.v, [...(ix.numbers.get(n.v) || []), ...l]); } }
      const more = ix.numbers.get(v);
      if (more) hits = [...hits, ...more].sort((a, b) => a - b);
    }
    return hits;
  }
  /** The values of one kind in a list, and where they are. */
  sorted(X, list, kind) {
    const make = () => { const x = [], i = []; Sheets.each({ book: this }, list, (v, r, c) => { if (typeof v === kind) { x.push(v); i.push(r * list.w + c); } }); return { x, i }; };
    if (!(list instanceof Ref)) return make();
    const epoch = this.epoch, key = `s${kind}${list.sheet.id}|${list.r1}|${list.c1}|${list.r2}|${list.c2}`, was = this.cache.get(key);
    if (was) return was;
    const out = make();
    if (epoch === this.epoch) this.cache.set(key, out);
    return out;
  }

  // ---- changes -----------------------------------------------------------------------------------------------------------------------------
  //
  // A change is a list of steps, and apply() gives back the steps that undo it. They name rows and columns by their ids, so they still
  // fit after somebody else has put rows in between. The steps are
  //   { t: 'cell', s, r, c, e, was }                a cell gets what is in `e`. With `was`, only if that is still what it has
  //   { t: 'insert', s, axis, ids, at, cells, … }   rows or columns are there again, with what was in them
  //   { t: 'remove', s, axis, ids }                 and gone
  //   { t: 'order', s, at }                         rows go to other places
  //   { t: 'prop', s, what, id, v }                 anything else about a sheet
  //   { t: 'sheet', id, doc } and { t: 'name', … }

  apply(steps) {
    const back = [], seeds = [];
    let whole = false;
    this.linked = true;
    for (const x of steps) {
      const s = x.s && this.byId.get(x.s);
      if (x.s && !s) continue;
      switch (x.t) {
        case 'cell': {
          const r = s.R.pos(x.r), c = s.C.pos(x.c);
          if (r < 0 || c < 0) break;
          const has = s.cell(r, c), was = has && !has.empty ? this.pack(has) : null;
          if (x.was !== undefined && !sameCell(was, x.was)) break; // somebody else has changed it since
          if (sameCell(was, x.e) && !(x.f && has?.f !== x.f)) break;
          this.set(s, r, c, x.e, x.f, seeds);
          back.push({ t: 'cell', s: x.s, r: x.r, c: x.c, e: was, was: x.e });
          break;
        }
        case 'insert': { const b = this.bring(s, x); if (b) { back.push(b); whole = true; } break; }
        case 'remove': { back.push(...this.take(s, x)); whole = true; break; }
        case 'order': { back.push(this.reorder(s, x)); whole = true; break; }
        case 'prop': { const was = this.prop(s, x.what, x.id, x.v); back.push({ t: 'prop', s: x.s, what: x.what, id: x.id, v: was }); if (x.what === 'name' || (x.what === 'thing' && x.id[0] === 'page')) whole = true; if (x.what === 'merged') this.loose = [...(this.loose || []), ...s.blocked, ...this.spilled(s)]; if (x.what === 'filter' || x.what === 'hidden' || (x.what === 'thing' && (x.id[0] === 'tables' || x.id[0] === 'views'))) whole = whole || this.sees(); break; }
        case 'sheet': {
          if (x.doc) { if (this.byId.has(x.id)) break; const made = this.addSheet(x.id, x.doc); this.arrange(); this.fill(made, x.doc); this.again(); for (const o of this.sheets) for (const [k, v] of o.charts) if (!v.range) o.charts.set(k, this.readChart(o, { ...v, range: v.src })); back.push({ t: 'sheet', id: x.id, doc: null }); } else {
            const old = this.byId.get(x.id);
            if (!old || this.sheets.length === 1) break;
            this.settle();
            back.push({ t: 'sheet', id: x.id, doc: Sheets.readFile(this.save()).sheets.get(x.id) });
            for (const o of this.sheets) for (const v of o.charts.values()) if (v.range?.sheet === old) { v.src = this.rangeOut(o, v.range); v.range = null; }
            this.byId.delete(x.id); this.sheets = this.sheets.filter((y) => y !== old); this.again();
          }
          whole = true;
          break;
        }
        case 'name': {
          const was = this.names.get(x.id);
          if (x.v) this.names.set(x.id, { name: x.v[0], src: x.v[1], f: null }); else this.names.delete(x.id);
          back.push({ t: 'name', id: x.id, v: was ? [was.name, was.src] : null });
          this.readNames(); whole = true;
          break;
        }
        case 'kept': { back.push({ t: 'kept', v: this.kept }); this.kept = x.v; break; }
      }
    }
    if (whole) { this.relink(); this.all(); } else if (seeds.length > 5000) { this.unblock(seeds); this.all(); } else { this.touch(seeds); if (seeds.length || this.loose) this.unblock(seeds); }
    if (this.moving.size) this.dirty(this.moving);
    this.steps = steps;
    return back.reverse();
  }
  /** Cells whose results fill others. They need the room, and merged cells take it. */
  spilled(s) { const l = []; if (s.merged.length) s.each((x) => { if (x.arr) l.push(x); }); return l; }
  sees() { let any = false; for (const s of this.sheets) s.each((x) => { any ||= !!x.f && /SUBTOTAL|AGGREGATE/.test(x.f.key); }); return any; }
  /** Sets one cell and keeps the links right. */
  set(s, r, c, e, f, seeds) {
    if (e === null && !s.cell(r, c)) return;
    const x = s.make(r, c), linked = this.linked;
    if (x.f && linked) this.unlink(x);
    if (x.arr) { const g = []; this.ghosts(x, (y) => g.push(y)); for (const y of g) { y.from = null; y.val = null; y.dirty = false; seeds.push(y); } x.arr = null; }
    if (x.from) { const a = x.from; x.from = null; x.val = null; x.dirty = false; if (!isBlank(e)) this.loose = [...(this.loose || []), a]; else x.from = a; }
    const ghost = x.from ? x.val : null;
    if (e === null) { x.v = null; x.f = null; x.src = null; x.s = ''; x.n = ''; x.x = null; x.lost = false; x.val = null; } else this.put(x, e, f);
    x.dirty = false;
    s.rows[r].text = null;
    if (x.f) { if (linked) this.link(x); x.dirty = true; this.queue.push(x); } else if (x.from) x.val = ghost;
    this.changed.add(s);
    seeds.push(x);
  }
  /** Results that had no room may have some now, and those that lost it have to say so. */
  unblock(seeds) {
    const l = this.loose || [];
    this.loose = null;
    for (const s of new Set(seeds.map((x) => x.sheet))) for (const b of s.blocked) l.push(b);
    if (l.length) this.dirty(l);
  }
  /** Writes down every formula before rows move, while their places are still known, and takes back what they had put into other cells. */
  settle() { for (const s of this.sheets) s.each((x) => { if (x.f) { this.value(x); x.arr = null; } else if (x.from) { x.from = null; x.val = null; x.dirty = false; } }); }
  /** Reads every formula anew. */
  again() { this.readNames(); for (const s of this.sheets) s.each((x) => { if (x.f) { const { f, lost } = Sheets.decode(x.src ?? this.value(x), s.id, x.r, x.c, this.places, this.formulas); x.f = f; x.lost = lost; } }); }
  number(s) { let w = 0; for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) { const row = s.rows[r]; if (row) { row.cells.forEach((x, c) => { if (x) { x.r = r; x.c = c; } }); w = Math.max(w, row.cells.length); } } s.wide = w; }

  /** The merged areas, the filter and the charts that a change of rows may have to bring back. */
  areas(s) { return { merged: s.merged.map((m) => this.rangeOut(s, m)), filter: s.filter && this.writeFilter(s, s.filter), things: this.thingList(), charts: this.sheets.flatMap((o) => [...o.charts].filter(([, v]) => v.range ? v.range.sheet === s : v.src === '=#REF!').map(([k, v]) => [o.id, k, this.writeChart(o, v).range])) }; }
  /** Brings them back, if nobody has changed them since. */
  areasBack(s, was, then, now) {
    if (!was) return;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    if (same(now.merged, then.merged)) s.merged = was.merged.map((m) => this.rangeIn(s, m)).filter(Boolean).map(({ r1, c1, r2, c2 }) => ({ r1, c1, r2, c2 }));
    if (same(now.filter, then.filter)) s.filter = was.filter && this.readFilter(s, was.filter);
    const key = (x) => x.slice(0, 3).join('|'), a = new Map(then.things.map((x) => [key(x), x[3]])), b = new Map(now.things.map((x) => [key(x), x[3]]));
    for (const x of was.things) if (same(a.get(key(x)), b.get(key(x)))) { const o = this.byId.get(x[0]); if (o) o.things[x[1]].set(x[2], this.readThing(o, x[3])); }
    for (const [i, [o, k, src]] of was.charts.entries()) { const own = this.byId.get(o), v = own?.charts.get(k), l = now.charts.find((c) => c[0] === o && c[1] === k); if (v && l && l[2] === then.charts[i]?.[2]) own.charts.set(k, this.readChart(own, { ...this.writeChart(own, v), range: src })); }
  }

  /** Counts anew how much room is left, and gives back what isn't needed. */
  measure() { this.room = 1e8; for (const s of this.sheets) for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) { const l = s.rows[r]?.cells; if (!l) continue; while (l.length && (!l[l.length - 1] || (l[l.length - 1].empty && !l[l.length - 1].from && !l[l.length - 1].deps && l[l.length - 1].val === null))) l.pop(); for (const x of l) if (!x) this.room--; } }
  /** Rows or columns go in. */
  bring(s, x) {
    const rows = x.axis === 'rows', A = rows ? s.R : s.C, most = rows ? ROWS : COLS;
    const ids = x.ids.filter((id) => A.pos(id) < 0);
    if (!ids.length) return null;
    const now = x.areas && this.areas(s);
    this.settle();
    if (x.at) for (const [k, v] of x.at) if (ids.includes(k)) A.at.set(k, v);
    const slot = (id) => A.at.get(id) ?? id;
    // Together where they belong together. Each group goes in at once.
    const sorted = ids.map((id) => [slot(id), id]).sort((p, q) => order(p[0], q[0]));
    const groups = [], ends = [];
    for (const [sl, id] of sorted) { const i = A.find(sl).i, g = groups[groups.length - 1]; if (g && g.i === i) g.ids.push(id); else groups.push({ i, ids: [id] }); }
    for (const g of groups.reverse()) {
      const n = g.ids.length, before = g.i ? A.slot(g.i - 1) : null, next = A.slot(g.i);
      if (!x.restore && Math.floor(parseInt(before ?? -1, 10)) + 1 < Math.ceil(parseFloat(next))) this.stray(ends); // rows are gone here, and formulas may still end at them
      A.insert(g.i, g.ids);
      if (rows) s.slide(g.i, n); else for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) { const row = s.rows[r]; if (!row || row.cells.length <= g.i) continue; row.cells = [...row.cells.slice(0, g.i), ...Array(n).fill(null), ...row.cells.slice(g.i)]; if (row.cells.length > COLS) row.cells.length = COLS; }
      this.slideAll(s, x.axis, g.i, n);
    }
    for (const k of ['size', 'style', 'level']) if (x[k]) for (const [id, v] of x[k]) A[k].set(id, v);
    if (x.hidden) for (const id of x.hidden) A.hidden.add(id);
    A.sums = null;
    this.number(s);
    if (x.restore) { this.again(); this.areasBack(s, x.areas, x.then, now); }
    if (x.cells) for (const [r, c, e] of x.cells) { const p = s.R.pos(r), q = s.C.pos(c); if (p >= 0 && q >= 0) { this.put(s.make(p, q), e); s.rows[p].text = null; } }
    this.changed.add(s);
    this.asBefore(x.ends);
    return { t: 'remove', s: s.id, axis: x.axis, ids, ...(ends.length && { ends }) };
  }
  /** Before rows go in where others were taken out, formulas that end at those are written with ends that exist. `ends` hears about it,
   *  so that undoing can bring back the text there was. */
  stray(ends) {
    for (const o of this.sheets) o.each((x) => {
      if (!x.f || !x.lost || x.f.parts.some((p) => p.k === 'gone')) return;
      const was = x.src;
      x.src = null; x.lost = false;
      const now = this.value(x);
      if (now !== was) { ends.push([o.id, o.R.id(x.r), o.C.id(x.c), was, now]); o.rows[x.r].text = null; }
    });
  }
  /** Formulas get back the text they had, if it is still the one that a step gave them. */
  asBefore(ends, from) {
    for (const [i, [id, r, c, was, now]] of (ends || []).entries()) {
      const o = this.byId.get(id), p = o ? o.R.pos(r) : -1, q = o ? o.C.pos(c) : -1, x = p >= 0 && q >= 0 ? o.cell(p, q) : null;
      if (!x?.f || (from ? !from[i] : this.value(x) !== now)) continue;
      const { f, lost } = Sheets.decode(was, id, p, q, this.places, this.formulas);
      x.f = f; x.src = was; x.lost = lost; o.rows[p].text = null;
    }
  }
  /** Rows or columns go away, with everything in them. */
  take(s, x) {
    const rows = x.axis === 'rows', A = rows ? s.R : s.C, keep = x.mine ? (p) => !this.used(s, rows, p) : () => true;
    const list = x.ids.map((id) => [A.pos(id), id]).filter(([p]) => p >= 0 && keep(p)).sort((a, b) => a[0] - b[0]);
    if (!list.length) return [];
    this.settle();
    const ids = list.map((l) => l[1]), cells = [], gone = new Set(ids), has = (m) => [...m].filter(([k]) => gone.has(k));
    const grab = (y) => { if (y && !y.empty) cells.push([s.R.id(y.r), s.C.id(y.c), this.pack(y)]); if (y?.from) { y.from = null; y.val = null; } };
    for (const [p] of list) if (rows) s.rows[p]?.cells.forEach(grab); else for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) grab(s.rows[r]?.cells[p]);
    const back = { t: 'insert', s: s.id, axis: x.axis, ids, cells, restore: true, at: has(A.at), size: has(A.size), style: has(A.style), level: has(A.level), hidden: ids.filter((id) => A.hidden.has(id)), areas: this.areas(s), ...(x.ends && { ends: x.ends.map(([o, r, c, was, now]) => [o, r, c, now, was]) }) };
    for (let i = list.length - 1; i >= 0;) { // from the end, in runs
      let k = i;
      while (k && list[k - 1][0] === list[k][0] - 1) k--;
      const p = list[k][0], n = i - k + 1;
      A.remove(p, n);
      if (rows) s.slide(p, -n); else for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) { const row = s.rows[r]; if (row && row.cells.length > p) { row.cells.splice(p, n); row.text = null; } }
      this.slideAll(s, x.axis, p, -n);
      i = k - 1;
    }
    for (const id of ids) { A.at.delete(id); A.size.delete(id); A.style.delete(id); A.level.delete(id); A.hidden.delete(id); A.filtered.delete(id); }
    A.close();
    this.number(s);
    this.asBefore(x.ends);
    this.changed.add(s);
    back.then = this.areas(s);
    return [back];
  }
  used(s, rows, p) { return rows ? !!s.rows[p]?.cells.some((y) => y && (y.v !== null || y.f)) : s.rows.some((row) => { const y = row?.cells[p]; return y && (y.v !== null || y.f); }); }
  /** Every reference, merged area, filter and chart after rows or columns came or went. */
  slideAll(s, axis, at, n) {
    const down = axis === 'rows', known = this.formulas, most = down ? ROWS : COLS;
    for (const o of this.sheets) o.each((x) => {
      if (!x.f) return;
      // Cells of this sheet have moved already, but their numbers are still the old ones.
      const r = x.r, c = x.c, moves = o === s && (n > 0 ? (down ? r : c) >= at : (down ? r : c) >= at - n);
      const r2 = r + (down && moves ? n : 0), c2 = c + (!down && moves ? n : 0), f = Sheets.shift(x.f, o.id, r, c, r2, c2, s.id, axis, at, n, known);
      if (f !== x.f && n < 0) x.lost = true; // its text in the file keeps the old ends, in case the rows come back
      x.f = f; x.moved = null;
      if (moves) { x.r = r2; x.c = c2; }
    });
    for (const m of this.names.values()) if (m.f) m.f = Sheets.shift(m.f, this.sheets[0].id, 0, 0, 0, 0, s.id, axis, at, n, known);
    const fix = (a) => { const y = down ? Sheets.slide(a.r1, a.r2, at, n, most) : Sheets.slide(a.c1, a.c2, at, n, most); if (!y) return null; return down ? { ...a, r1: y[0], r2: y[1] } : { ...a, c1: y[0], c2: y[1] }; };
    s.merged = s.merged.map(fix).filter((m) => m && (m.r1 !== m.r2 || m.c1 !== m.c2));
    if (s.filter) { const a = fix(s.filter.range); s.filter = a && { ...s.filter, range: a }; }
    for (const o of this.sheets) for (const kind in o.things) for (const [id, v] of o.things[kind]) {
      if (!v.on || (o !== s && !Object.keys(v.f).length)) continue;
      const first = o === s ? v.on.findIndex(fix) : 0, was = v.on[first], on = o === s ? v.on.map(fix).filter(Boolean) : v.on;
      if (!was) { if (v.on.length) o.things[kind].delete(id); continue; }
      const top = down ? was.r1 : was.c1, from = o === s && n < 0 && top >= at && top < at - n ? at - n : top; // the first cell that is still there
      for (const k in v.f) { const f = Sheets.shift(v.f[k], o.id, down ? from : was.r1, down ? was.c1 : from, on[0].r1, on[0].c1, s.id, axis, at, n, known); if (from !== top) v.src[k] = null; v.f[k] = f; }
      v.on = on;
    }
    for (const o of this.sheets) for (const v of o.charts.values()) if (v.range && v.range.sheet === s) { const a = fix(v.range); if (a) v.range = a; else { v.src = '=#REF!'; v.range = null; } }
  }
  /** Rows change places. `at` has [row, place]. References to other rows of the same sheet stay as far away as they were. */
  reorder(s, x) {
    const A = s.R, list = x.at.map(([id, to]) => [id, to, A.pos(id)]).filter((l) => l[2] >= 0);
    const back = { t: 'order', s: s.id, at: list.map(([id]) => [id, A.place(id)]) };
    // Only if the places are the same ones, in another order. Somebody else may have taken a row away in between.
    const has = new Set(list.map(([id]) => A.place(id)));
    if (new Set(list.map((l) => l[1])).size !== list.length || !list.every((l) => has.has(l[1]))) return { t: 'order', s: s.id, at: [] };
    this.settle();
    const ends = [], from = (x.ends || []).map(([id, r, c, , now]) => { const p = A.pos(r), q = s.C.pos(c), y = p >= 0 && q >= 0 ? s.cell(p, q) : null; return !!y?.f && this.value(y) === now; });
    const rows = [];
    const where = new Map(list.map(([id, , p]) => [A.place(id), p]));
    for (const [id, to, p] of list) rows.push([where.get(to), id, s.rows[p] || null, to]);
    const top = rows.reduce((m, l) => (l[2] ? Math.max(m, l[0]) : m), -1);
    if (!s.far) while (s.rows.length <= top) s.rows.push(null);
    for (const [p, id, row, to] of rows) { if (row || p < s.rows.length) s.rows[p] = row; if (to === id) A.at.delete(id); else A.at.set(id, to); }
    s.spots = null;
    A.put(rows);
    for (const [p, , row] of rows) if (row) for (const y of row.cells) if (y) {
      if (y.f && y.r !== p) { const f = Sheets.fit(y.f, p, y.c, this.formulas); y.f = f; y.r = p; if (/,[^.\]][^\]]*\]/.test(y.src.replace(/"[^"]*"/g, ''))) { ends.push([s.id, A.id(p), s.C.id(y.c), y.src, null, y]); y.src = null; row.text = null; } } else y.r = p;
    }
    this.asBefore(x.ends, from);
    for (const e of ends) e[4] = this.value(e.pop());
    if (ends.length) back.ends = ends;
    if (s.far) { s.next(0); s.rows.length = (s.spots[s.spots.length - 1] ?? -1) + 1; } else while (s.rows.length && !s.rows[s.rows.length - 1]) s.rows.pop();
    this.changed.add(s);
    return back;
  }
  /** Anything else, given as the file has it. Returns what it was. */
  prop(s, what, id, v) {
    let was;
    this.changed.add(s);
    switch (what) {
      case 'size': case 'csize': { const A = what === 'size' ? s.R : s.C; was = A.size.get(id) ?? null; if (v === null) A.size.delete(id); else A.size.set(id, v); A.sums = null; return was; }
      case 'style': case 'cstyle': { const A = what === 'style' ? s.R : s.C; was = A.style.get(id) || ''; if (v) A.style.set(id, v); else A.style.delete(id); return was; }
      case 'hidden': case 'chidden': { const A = what === 'hidden' ? s.R : s.C; was = A.hidden.has(id); if (v) A.hidden.add(id); else A.hidden.delete(id); A.sums = null; return was; }
      case 'name': was = s.name; s.name = v; return was;
      case 'order': was = s.order; s.order = v; this.arrange(); return was;
      case 'frozen': was = s.frozen; s.frozen = v; return was;
      case 'plain': case 'tab': was = s.more[what] ?? null; if (v === null || v === false) delete s.more[what]; else s.more[what] = v; return was;
      case 'merged': was = s.merged.map((m) => this.rangeOut(s, m)); s.merged = v.map((m) => this.rangeIn(s, m)).filter(Boolean).map(({ r1, c1, r2, c2 }) => ({ r1, c1, r2, c2 })); return was;
      case 'filter': was = s.filter && this.writeFilter(s, s.filter); s.filter = v && this.readFilter(s, v); this.refilter(s); return was;
      case 'level': case 'clevel': { const A = what === 'level' ? s.R : s.C; was = A.level.get(id) || null; if (v) A.level.set(id, v); else A.level.delete(id); return was; }
      case 'thing': { s.thingsAt++; const [kind, k] = id, m = s.things[kind], x = m.get(k); was = x ? this.writeThing(s, x) : null; if (v) m.set(k, this.readThing(s, v)); else m.delete(k); if (kind === 'tables' || kind === 'views') this.refilter(s); return was; }
      case 'chart': { const c = s.charts.get(id); was = c ? this.writeChart(s, c) : null; if (v) s.charts.set(id, this.readChart(s, v)); else s.charts.delete(id); return was; }
    }
    return null;
  }
  /** The filters of a sheet as { range, columns, kind, id }. A view that is open here takes the place of the filter that all see. */
  filters(s) {
    const own = s.viewing && s.things.views.get(s.viewing), l = [], cols = (x) => new Map(Object.entries(x || {}).map(([k, v]) => [Sheets.readName(k, COLS), v]).filter(([k, v]) => k !== null && v && typeof v === 'object'));
    if (own?.on[0]) l.push({ range: own.on[0], columns: cols(own.columns), kind: 'views', id: s.viewing }); else if (s.filter) l.push({ range: s.filter.range, columns: s.filter.columns, kind: 'filter' });
    for (const [id, t] of s.things.tables) if (t.on[0] && !t.bare) l.push({ range: t.total ? { ...t.on[0], r2: t.on[0].r2 - 1 } : t.on[0], columns: cols(t.columns), kind: 'tables', id });
    return l;
  }
  /** Hides the rows a filter leaves out. */
  refilter(s) {
    const A = s.R; if (A.filtered.size) { A.filtered.clear(); A.sums = null; }
    for (const { range, columns } of this.filters(s)) {
      const tests = [...columns].map(([id, x]) => [s.C.pos(id), filterTest(x)]).filter(([c]) => c >= range.c1 && c <= range.c2);
      if (!tests.length) continue;
      this.run();
      A.sums = null;
      for (let r = range.r1 + 1; r <= range.r2; r++) if (!tests.every(([c, ok]) => ok(this.read(s, r, c), s, r, c))) A.filtered.add(A.id(r));
    }
  }
}
/** Parts of rules and checks that may be formulas. */
const INSIDE = ['a', 'b', 'f', 'from'];
/** A filter for one column: { hide: [texts] } or { when: [">5", …], any: true }. */
function filterTest(x) {
  if (Array.isArray(x.when)) { const l = x.when.map((w) => Sheets.condition(typeof w === 'string' ? w : '')); return x.any ? (v) => l.some((f) => f(v)) : (v) => l.every((f) => f(v)); }
  const hide = new Set((x.hide || []).map((t) => lower(String(t))));
  return (v, s, r, c) => !hide.has(lower(shown(s, r, c)));
}
/** What a cell shows, as plain text. */
function shown(s, r, c) { const v = s.book.read(s, r, c); return v === null ? '' : Sheets.show(v, Sheets.styleOf(s.styleId(r, c)).format).text.trim(); }
const isBlank = (e) => e === null || (Array.isArray(e) && e[0] === null);
const sameCell = (a, b) => a === b || ((typeof a === 'object' || typeof b === 'object') && JSON.stringify(a) === JSON.stringify(b));
/** Functions that often give many cells. They go first, so that nothing has to be worked out twice. */
const MANY = /\b(SEQUENCE|FILTER|SORT|SORTBY|UNIQUE|TRANSPOSE|RANDARRAY|TEXTSPLIT|VSTACK|HSTACK|TAKE|DROP|CHOOSECOLS|CHOOSEROWS|TOCOL|TOROW|WRAPROWS|WRAPCOLS|EXPAND|MAKEARRAY|MAP|SCAN|BYROW|BYCOL|MMULT|MINVERSE|MUNIT|LINEST|LOGEST|TREND|GROWTH|FREQUENCY|LET|XLOOKUP|TRIMRANGE|GROUPBY|PIVOTBY|PIVOT|REGEXEXTRACT)\(/;
/** Words in a formula that may be names, in small letters. */
function wordsOf(f) {
  const out = new Set();
  const go = (t) => { if (!t || typeof t !== 'object') return; if (t.t === 'name') out.add(t.v.toLowerCase()); if (t.t === 'call' && !Sheets.FUNCTIONS.has(t.f)) out.add(t.f.toLowerCase()); for (const k of ['a', 'b', 'f']) if (typeof t[k] === 'object') go(t[k]); (t.args || t.all || []).forEach(go); };
  go(f.tree);
  return [...out];
}

Object.assign(Sheets, { Book, SPREAD, shownText: shown, filterTest, sameCell });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
