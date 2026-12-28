// An open sheet: what is selected, what is being typed, and everything that can be done with cells. sheets.js puts the buttons around it.
'use strict';

(() => {
const { Sheets } = globalThis;
const { ROWS, COLS, isErr, colName, cellName, styleOf, restyle, HEAD, Field, ui } = Sheets;
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const MANY = 400000; // cells that one step may change

const area = (a, b) => ({ r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) });
const inArea = (a, r, c) => r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2;
const wholeRows = (a) => a.c1 === 0 && a.c2 === COLS - 1, wholeCols = (a) => a.r1 === 0 && a.r2 === ROWS - 1;
const areaName = (a) => (wholeCols(a) && wholeRows(a) ? 'All' : wholeCols(a) ? `${colName(a.c1)}:${colName(a.c2)}` : wholeRows(a) ? `${a.r1 + 1}:${a.r2 + 1}` : a.r1 === a.r2 && a.c1 === a.c2 ? cellName(a.r1, a.c1) : `${cellName(a.r1, a.c1)}:${cellName(a.r2, a.c2)}`);
const count = (n, one, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** A value the way the file has it. */
const packed = (v) => (typeof v === 'string' ? (v[0] === '=' || v[0] === "'" ? "'" + v : v) : isErr(v) ? '=' + v.code : v);

class View {
  constructor(file, options) {
    this.file = file; this.options = options || {};
    this.at = { r: 0, c: 0 }; this.end = { r: 0, c: 0 }; this.ranges = [{ r1: 0, c1: 0, r2: 0, c2: 0 }];
    this.undos = []; this.redos = []; this.spots = new Map(); this.editing = null; this.clip = null; this.drag = null; this.touch = false; this.tab = null;
    this.cell = new Field('Cell', { input: (e) => this.typed(this.cell, e), keydown: (e) => this.key(e, this.cell), keyup: () => this.moved(this.cell), select: () => this.moved(this.cell), pointerup: () => this.moved(this.cell), blur: () => this.blurred(), copy: (e) => this.copy(e), cut: (e) => this.copy(e, true), paste: (e) => this.paste(e) });
    this.bar = new Field('Formula', { input: (e) => this.typed(this.bar, e), keydown: (e) => this.key(e, this.bar), keyup: () => this.moved(this.bar), select: () => this.moved(this.bar), pointerup: () => this.moved(this.bar), focus: () => { if (!this.editing) this.begin({ field: this.bar, mode: 'edit' }); } });
    this.grid = new Sheets.Grid(this);
    this.cell.el.classList.add('als-cell');
    this.grid.layer.append(this.cell.el);
    this.pointers();
  }

  // ---- the file ----------------------------------------------------------------------------------------------------------------

  load(bytes) { this.base = bytes; this.book = Sheets.Book.open(bytes); this.sheet = this.book.sheets[0]; this.work(); }
  used() { return this.size ??= this.sheet.used(true); }
  /** Works things out in short turns, so that the page never stands still. */
  work() {
    clearTimeout(this.turn);
    const done = this.book.run(performance.now() + (this.busy ? 30 : 90));
    this.size = null;
    if (!done) this.turn = setTimeout(() => this.work(), 0);
    if (this.busy !== !done) { this.busy = !done; this.told?.('busy'); }
    if (!done) { if (!this.drawn || performance.now() - this.drawn > 250) { this.drawn = performance.now(); this.grid.ask(); } return; }
    this.fresh();
  }
  /** Shows everything anew after a change. */
  fresh() { this.size = null; this.grid.extent(); this.grid.ask(); this.told?.('cells'); this.say(); }
  /** Does something that can be undone. */
  run(steps, { after } = {}) {
    if (this.file.readonly || !steps.length) return false;
    const was = this.where(), before = this.book.room, back = this.book.apply(steps);
    if (this.book.room < 6e7 && this.book.room < before - 1e6) { this.book.apply(back); this.book.measure(); this.clamp(); this.work(); ui.toast('These cells would be too far apart'); return false; } // a file like that wouldn't open again
    if (this.clip && steps.some((x) => x.t === 'insert' || x.t === 'remove' || x.t === 'order' || x.t === 'sheet')) this.clip = null; // it was somewhere else
    if (!back.length) return false;
    if (!this.book.byId.has(this.sheet.id)) this.go(this.book.sheets[0]);
    const more = after?.(); // it may have had to do more, and that is undone too
    if (Array.isArray(more)) back.unshift(...more);
    this.undos.push({ steps: back, was, is: this.where() });
    if (this.undos.length > 300) this.undos.shift();
    this.redos = [];
    this.clamp(); this.work(); this.save();
    return true;
  }
  where() { const s = this.sheet; return { sheet: s.id, at: { ...this.at }, ranges: this.ranges.map((a) => ({ ...a })) }; }
  back(from, to) {
    if (this.editing) this.cancel();
    const u = from.pop();
    if (!u) return;
    const steps = this.book.apply(u.steps);
    to.push({ steps, was: u.is, is: u.was });
    const s = this.book.sheet(u.was.sheet) || this.book.sheets[0];
    if (s !== this.sheet) this.go(s);
    this.at = { ...u.was.at }; this.end = { ...u.was.at }; this.ranges = u.was.ranges.map((a) => ({ ...a }));
    this.clamp(); this.grid.see(this.at.r, this.at.c); this.work(); this.save(); this.told?.('sheets');
    if (!steps.length) ui.toast('Somebody else has changed this since, so it was left as it is');
  }
  undo() { this.back(this.undos, this.redos); }
  redo() { this.back(this.redos, this.undos); }
  save() {
    this.unsaved = true;
    this.told?.('unsaved');
    clearTimeout(this.wait);
    this.since ??= performance.now();
    const been = performance.now() - this.since, pause = this.file.pause || 0;
    this.wait = setTimeout(() => this.flush(), been > Math.max(2500, pause) ? 0 : Math.max(500, pause - been));
  }
  async flush() {
    clearTimeout(this.wait);
    if (!this.unsaved || this.file.readonly) return;
    if (this.saving) { await this.saving; return this.flush(); }
    const bytes = this.book.bytes();
    this.unsaved = false; this.since = undefined;
    this.saving = (async () => { try { await this.file.save(bytes); this.base = bytes; this.failed = false; } catch (e) { this.unsaved = true; this.failed = true; this.told?.('failed', e); this.wait = setTimeout(() => this.flush(), 5000); } })();
    await this.saving;
    this.saving = null;
    if (!this.failed) this.told?.('saved');
  }
  /** Somebody else has saved this file. What they did is put together with what is here, and nothing jumps. */
  async changed(bytes) {
    if (this.saving) await this.saving;
    const { sheet: s, grid: g } = this, mine = this.unsaved ? this.book.bytes() : this.base, merged = Sheets.merge(this.base, mine, bytes);
    const spot = (r, c) => [s.R.id(r), s.C.id(c), r, c], keep = { at: spot(this.at.r, this.at.c), ranges: this.ranges.map((a) => [spot(a.r1, a.c1), spot(a.r2, a.c2), a]), edit: this.editing && { id: this.editing.sheet.id, spot: [this.editing.sheet.R.id(this.editing.r), this.editing.sheet.C.id(this.editing.c)] } };
    const top = s.R.under(g.y + g.frozen()[0]), left = s.C.under(g.x + g.frozen()[1]), rest = [g.y - s.R.start(top), g.x - s.C.start(left)], corner = [s.R.id(top), s.C.id(left)], ends = [s.R.id(top + 1), s.C.id(left + 1)];
    const book = Sheets.Book.open(merged);
    this.book = book;
    const n = book.sheet(s.id) || book.sheets[0], same = n.id === s.id;
    this.sheet = n; this.size = null; this.spots.clear();
    if (same) {
      const find = ([r, c, pr, pc]) => { const a = n.R.pos(r), b = n.C.pos(c); return { r: a < 0 ? Math.min(pr, ROWS - 1) : a, c: b < 0 ? Math.min(pc, COLS - 1) : b }; };
      this.at = find(keep.at); this.end = { ...this.at };
      this.ranges = keep.ranges.map(([p, q, a]) => { const x = area(find(p), find(q)); if (wholeRows(a)) { x.c1 = 0; x.c2 = COLS - 1; } if (wholeCols(a)) { x.r1 = 0; x.r2 = ROWS - 1; } return x; });
      const a = n.R.pos(corner[0]), b = n.C.pos(corner[1]), a2 = a < 0 ? n.R.pos(ends[0]) : a, b2 = b < 0 ? n.C.pos(ends[1]) : b;
      g.extent();
      if (a2 >= 0) g.y = Math.max(0, n.R.start(a2) + (a < 0 ? 0 : rest[0]));
      if (b2 >= 0) g.x = Math.max(0, n.C.start(b2) + (b < 0 ? 0 : rest[1]));
    } else this.go(n);
    if (keep.edit) {
      const e = this.editing, on = book.sheet(keep.edit.id), r = on ? on.R.pos(keep.edit.spot[0]) : -1, c = on ? on.C.pos(keep.edit.spot[1]) : -1;
      if (r < 0 || c < 0) { const { text } = e; e.sheet = on || this.sheet; this.cancel(); ui.toast(`The cell you were typing in is gone. You had typed ${text.slice(0, 60)}`); } else { e.sheet = on; e.r = r; e.c = c; e.point = null; }
    }
    this.clip = null;
    this.clamp(); this.work(); g.extent(); g.put(); g.draw(); this.told?.('sheets');
    this.unsaved = false; this.base = bytes;
    if (!equal(merged, bytes)) this.save(); else this.told?.('saved');
  }

  // ---- selecting -------------------------------------------------------------------------------------------------------------------------

  get range() { return this.ranges[this.ranges.length - 1]; }
  /** The cell itself, or all of the merged ones it is one of. */
  whole(r, c) { return this.sheet.mergedAt(r, c) || { r1: r, c1: c, r2: r, c2: c }; }
  /** An area that has every merged cell in it whole. */
  grown(a) {
    const m = this.sheet.merged;
    if (!m.length || wholeRows(a) || wholeCols(a)) return a;
    let b = { ...a };
    for (let again = true; again;) { again = false; for (const x of m) if (x.r1 <= b.r2 && x.r2 >= b.r1 && x.c1 <= b.c2 && x.c2 >= b.c1 && (x.r1 < b.r1 || x.r2 > b.r2 || x.c1 < b.c1 || x.c2 > b.c2)) { b = { r1: Math.min(b.r1, x.r1), c1: Math.min(b.c1, x.c1), r2: Math.max(b.r2, x.r2), c2: Math.max(b.c2, x.c2) }; again = true; } }
    return b;
  }
  /** Selects one cell. With `add` what was selected stays. */
  pick(r, c, { add = false, see = true } = {}) {
    const m = this.whole(r, c);
    this.at = { r: m.r1, c: m.c1 }; this.end = { ...this.at };
    if (add) this.ranges.push({ ...m }); else this.ranges = [{ ...m }];
    this.tab = null;
    this.chosen(see && [m.r1, m.c1]);
  }
  /** Selects from the active cell to this one. */
  stretch(r, c, see = true) { this.end = { r, c }; this.ranges[this.ranges.length - 1] = this.grown(area(this.at, this.end)); this.chosen(see && [r, c]); }
  choose(a, at) { this.at = at || { r: Math.min(a.r1, ROWS - 1), c: a.c1 }; this.end = { r: a.r2, c: a.c2 }; this.ranges = [a]; this.chosen(); }
  chosen(see) { if (see) this.grid.see(...see); else this.grid.ask(); this.told?.('selection'); this.say(); }
  clamp() { const fit = (v, most) => Math.max(0, Math.min(most - 1, v)); this.at = { r: fit(this.at.r, ROWS), c: fit(this.at.c, COLS) }; }
  /** The next row or column that isn't hidden. */
  step(A, p, d) { let q = p + d; while (q >= 0 && q < A.most && !A.sizeAt(q)) q += d; return q < 0 || q >= A.most ? p : q; }
  /** Where Ctrl and an arrow go: to the end of what is filled, or to where something begins. */
  jump(r, c, dr, dc) {
    const s = this.sheet, [uh, uw] = this.used(), A = dr ? s.R : s.C, d = dr || dc, last = dr ? uh - 1 : uw - 1;
    const full = (p) => { const x = dr ? s.cell(p, c) : s.cell(r, p); return !!x && x.val !== null; };
    let p = dr ? r : c;
    const q = this.step(A, p, d);
    if (q === p) return p;
    if (full(p) && full(q)) { p = q; for (;;) { const n = this.step(A, p, d); if (n === p || !full(n)) return p; p = n; } }
    p = q;
    while (!full(p)) { if (d > 0 && p > last) return A.most - 1; const n = this.step(A, p, d); if (n === p) return p; p = n; }
    return p;
  }
  /** Moves by the arrow keys. */
  arrow(dr, dc, { shift, ctrl, page } = {}) {
    const s = this.sheet, m = this.whole(this.at.r, this.at.c);
    let { r, c } = shift ? this.end : this.at;
    if (!shift) { if (dr > 0) r = m.r2; if (dc > 0) c = m.c2; }
    if (page) {
      const { grid: g } = this, [fy, fx] = g.frozen();
      if (dr) { const y = s.R.start(r) + dr * (g.h - HEAD - fy - 24); r = Math.max(0, Math.min(ROWS - 1, s.R.under(Math.max(0, y)))); g.y = Math.max(0, g.y + dr * (g.h - HEAD - fy - 24)); g.scrollTo(g.x, g.y); } else { const x = s.C.start(c) + dc * (g.w - g.headW - fx - 100); c = Math.max(0, Math.min(COLS - 1, s.C.under(Math.max(0, x)))); }
    } else if (ctrl) { if (dr) r = this.jump(r, c, dr, 0); else c = this.jump(r, c, 0, dc); } else { if (dr) r = this.step(s.R, r, dr); if (dc) c = this.step(s.C, c, dc); }
    if (!shift) { this.pick(r, c); return; }
    const a = this.range, cols = wholeCols(a), rows = wholeRows(a);
    if (!cols && !rows) { this.stretch(r, c); return; }
    // Whole columns stay whole, and nothing scrolls away.
    if (cols && rows) return;
    this.end = { r, c };
    this.ranges[this.ranges.length - 1] = cols ? { ...a, c1: Math.min(this.at.c, c), c2: Math.max(this.at.c, c) } : { ...a, r1: Math.min(this.at.r, r), r2: Math.max(this.at.r, r) };
    const g = this.grid, [fy, fx] = g.frozen();
    this.chosen(cols ? [this.sheet.R.under(g.y + fy + 1), c] : [r, this.sheet.C.under(g.x + fx + 1)]);
  }
  /** Enter and Tab go around inside of what is selected. */
  advance(dr, dc) {
    const a = this.range, one = a.r1 === this.whole(this.at.r, this.at.c).r1 && this.whole(this.at.r, this.at.c).r2 === a.r2 && this.whole(this.at.r, this.at.c).c2 === a.c2 && a.c1 === this.whole(this.at.r, this.at.c).c1;
    if (one && this.ranges.length === 1) {
      const tab = this.tab;
      if (dc) { const from = tab ?? this.at.c; this.arrow(0, dc); this.tab = from; } else { const back = tab !== null && dr > 0 ? tab : null; this.arrow(dr, 0); if (back !== null) this.pick(this.at.r, back); }
      return;
    }
    const s = this.sheet, [uh, uw] = this.used(), b = { ...a, r2: wholeCols(a) ? Math.max(uh - 1, 0) : a.r2, c2: wholeRows(a) ? Math.max(uw - 1, 0) : a.c2 };
    let { r, c } = this.at;
    for (let n = 0; n < 100000; n++) {
      if (dc) { c += dc; if (c > b.c2) { c = b.c1; r++; } if (c < b.c1) { c = b.c2; r--; } if (r > b.r2) r = b.r1; if (r < b.r1) r = b.r2; } else { r += dr; if (r > b.r2) { r = b.r1; c++; } if (r < b.r1) { r = b.r2; c--; } if (c > b.c2) c = b.c1; if (c < b.c1) c = b.c2; }
      const m = this.whole(r, c);
      if (m.r1 === r && m.c1 === c && s.R.sizeAt(r) && s.C.sizeAt(c)) break;
    }
    this.at = { r, c };
    this.grid.see(r, c); this.told?.('selection'); this.say();
  }
  go(s) {
    if (s === this.sheet) return;
    const g = this.grid;
    if (this.sheet) this.spots.set(this.sheet.id, { ...this.where(), x: g.x, y: g.y, reach: g.reach });
    this.sheet = s; this.size = null;
    const p = this.spots.get(s.id);
    this.at = p ? p.at : { r: 0, c: 0 }; this.end = { ...this.at }; this.ranges = p ? p.ranges : [{ r1: 0, c1: 0, r2: 0, c2: 0 }]; this.tab = null;
    g.reach = p ? p.reach : [0, 0]; g.x = p ? p.x : 0; g.y = p ? p.y : 0;
    g.extent(); g.put(); g.draw();
    this.told?.('sheets'); this.told?.('selection'); this.say();
  }
  /** The rows or columns that are selected, each once and in order. */
  lines(axis) { const a = axis === 'rows' ? 'r1' : 'c1', b = axis === 'rows' ? 'r2' : 'c2', set = new Set(); for (const x of this.ranges) for (let i = x[a]; i <= x[b] && set.size < ROWS; i++) set.add(i); return [...set].sort((p, q) => p - q); }
  /** Whole columns only go as far as something is in them. */
  trimmed(a) { const [uh, uw] = this.used(); return { ...a, r2: wholeCols(a) ? Math.max(a.r1, Math.min(a.r2, uh - 1)) : a.r2, c2: wholeRows(a) ? Math.max(a.c1, Math.min(a.c2, uw - 1)) : a.c2 }; }
  /** All that is filled around a cell, up to the first empty row and column. */
  region(r, c) {
    const s = this.sheet, [uh, uw] = this.used(), full = (i, k) => { const x = s.cell(i, k); return !!x && x.val !== null; };
    const a = { r1: r, c1: c, r2: r, c2: c };
    const any = (r1, c1, r2, c2) => { if (r1 < 0 || c1 < 0 || r1 >= uh || c1 >= uw) return false; for (let i = r1; i <= Math.min(r2, uh - 1); i++) for (let k = c1; k <= Math.min(c2, uw - 1); k++) if (full(i, k)) return true; return false; };
    for (let again = true; again;) {
      again = false;
      if (any(a.r2 + 1, Math.max(0, a.c1 - 1), a.r2 + 1, a.c2 + 1)) { a.r2++; again = true; }
      if (any(a.r1 - 1, Math.max(0, a.c1 - 1), a.r1 - 1, a.c2 + 1)) { a.r1--; again = true; }
      if (any(Math.max(0, a.r1 - 1), a.c2 + 1, a.r2 + 1, a.c2 + 1)) { a.c2++; again = true; }
      if (any(Math.max(0, a.r1 - 1), a.c1 - 1, a.r2 + 1, a.c1 - 1)) { a.c1--; again = true; }
    }
    return a;
  }

  // ---- typing --------------------------------------------------------------------------------------------------------------------------------

  /** What there is to edit in a cell. */
  editable(r, c) {
    const x = this.sheet.cell(r, c);
    if (!x) return '';
    if (x.f) return x.f.wrong ? '=' + x.f.raw : this.book.formulaText(x);
    if (x.from) return '';
    const v = x.v, code = styleOf(x.s).format;
    if (typeof v !== 'string') return Sheets.editable(isErr(v) ? v : v, code);
    // A text that would be read as something else gets a ' in front.
    return code !== '@' && (v[0] === '=' || v[0] === "'" || typeof Sheets.readTyped(v, code).v !== 'string') ? "'" + v : v;
  }
  begin({ field = this.cell, mode = 'edit', text, select } = {}) {
    if (this.file.readonly) return;
    const { r, c } = this.at, t = text ?? this.editable(r, c);
    this.editing = { sheet: this.sheet, r, c, text: t, mode, field, point: null, was: this.editable(r, c), warned: null };
    this.grid.see(r, c);
    this.fields(t);
    if (field === this.cell) { this.cell.focus(); if (select) this.cell.box.select(); else this.cell.caret(t.length); }
    this.told?.('editing'); this.grid.draw(); this.helped();
  }
  /** Shows the text in both boxes, with the colours of its references. */
  fields(text) {
    const e = this.editing, marks = [];
    this.pointing = null;
    if (e && text[0] === '=') {
      const l = Sheets.spots(text.slice(1), e.r, e.c, this.book.sheetId), known = new Map();
      this.pointing = [];
      for (const { from, to, ref } of l) {
        if (ref.k === 'gone') continue;
        const p = Sheets.resolve(ref, e.r, e.c), s = ref.s || e.sheet.id, k = `${s}!${p.r1},${p.c1},${p.r2},${p.c2}`;
        if (!known.has(k)) known.set(k, known.size);
        marks.push([from + 1, to + 1, known.get(k)]);
        if (s === this.sheet.id) this.pointing.push([p, known.get(k)]);
      }
    }
    this.cell.set(text, marks); this.bar.set(text, marks);
  }
  typed(field, ev) {
    const text = field.text;
    if (!this.editing) {
      if (this.file.readonly) { field.set('', null); return; }
      const { r, c } = this.at;
      this.editing = { sheet: this.sheet, r, c, text, mode: 'type', field, point: null, was: this.editable(r, c), warned: null };
      // Typing 5 where percentages are shown means 5%.
      if (/%/.test(styleOf(this.sheet.styleId(r, c)).format || '') && /^[\d.,-]$/.test(text)) { field.box.value = text + '%'; field.caret(1); }
      this.grid.see(r, c); this.told?.('editing');
    }
    const e = this.editing;
    e.text = field.text; e.field = field; e.point = null; e.warned = null;
    if (!ev?.isComposing) this.fields(e.text); else { const o = field === this.cell ? this.bar : this.cell; o.set(e.text, null); field.mark(null); }
    this.grid.draw(); this.helped();
  }
  /** The caret has moved. */
  moved(field) { const e = this.editing; if (!e || field !== e.field) return; const k = field.box.selectionStart; if (e.point && k !== e.point.to) e.point = null; if (this.caretWas !== k) { this.caretWas = k; this.helped(); } }
  blurred() { /* the page may lose the focus for a moment, and what is being typed stays */ }
  helped() { this.told?.('help'); }
  /** Changes the text while it is being typed. */
  splice(from, to, text, field = this.editing.field) {
    const e = this.editing, t = e.text.slice(0, from) + text + e.text.slice(to);
    e.text = t; this.fields(t); field.focus(); field.caret(from + text.length); this.caretWas = from + text.length;
    this.grid.draw(); this.helped();
  }
  cancel() { this.stop(); this.grid.ask(); }
  stop() {
    const e = this.editing;
    this.editing = null; this.pointing = null;
    this.cell.set('', null);
    if (e && e.sheet !== this.sheet && this.book.byId.has(e.sheet.id)) this.go(e.sheet);
    this.cell.focus();
    this.told?.('editing'); this.told?.('selection'); this.helped();
  }
  /** Reads what was typed, for a cell: { e, f, wrong }. The look, the note and the format come from what is there. */
  entry(s, r, c, text) {
    const x = s.cell(r, c), st = s.styleId(r, c), code = styleOf(st).format, note = x ? x.n : '';
    if (text[0] === '=' && text.length > 1 && code !== '@') {
      const t = Sheets.closed(text), f = this.book.parse(t.slice(1), s, r, c);
      if (f.wrong) return { wrong: f.wrong, f, e: Sheets.pack('=!' + text.slice(1), st, note) };
      Sheets.compiled(f);
      if (f.mistake && !f.where) return { wrong: f.mistake, f, e: Sheets.pack(Sheets.encode(f, s.id, r, c, this.book.places), st, note) };
      const nf = code ? null : Sheets.guessFormat(f, (p) => { const q = p && p.k !== 'gone' && Sheets.resolve(p, r, c), o = p?.s ? this.book.sheet(p.s) : s; return (q && o && styleOf(o.styleId(q.r1 === 0 && q.r2 === ROWS - 1 ? 1 : q.r1, q.c1)).format) || null; });
      return { f, e: Sheets.pack(Sheets.encode(f, s.id, r, c, this.book.places), nf ? restyle(st, { format: nf }) : st, note) };
    }
    const { v, nf } = Sheets.readTyped(text, code);
    if (typeof v === 'string' && v.length > Sheets.LONG) return { wrong: `A cell holds at most ${Sheets.LONG.toLocaleString('en-US')} characters.` };
    return { e: Sheets.pack(packed(v), nf && !code ? restyle(st, { format: nf }) : st, note) };
  }
  /** Puts what was typed into the cell. False if it can't be read, and then it stays open. */
  commit({ all = false } = {}) {
    const e = this.editing;
    if (!e) return true;
    const { sheet: s, r, c, text } = e;
    if (text === e.was && !all) { this.stop(); this.grid.ask(); return true; }
    const list = all ? this.cells() : [[r, c]], steps = [];
    const first = this.entry(s, r, c, text);
    for (const [i, k] of list) {
      let { e: v, f, wrong } = i === r && k === c ? first : first.f && !first.f.wrong ? { f: Sheets.fit(first.f, i, k, this.book.formulas) } : this.entry(s, i, k, text);
      if (v === undefined && f) { const x = s.cell(i, k); v = Sheets.pack(Sheets.encode(f, s.id, i, k, this.book.places), s.styleId(i, k), x ? x.n : ''); }
      if (wrong && (v === undefined || e.warned !== text)) { e.warned = text; e.wrong = wrong; this.helped(); return false; }
      steps.push({ t: 'cell', s: s.id, r: s.R.id(i), c: s.C.id(k), e: v, ...(f && !f.wrong && { f }) });
    }
    this.stop();
    this.run(steps, { after: () => this.taller(s, list.map((l) => l[0])) });
    this.grid.ask();
    return true;
  }
  /** Rows with lines that wrap, or large letters, get as high as they need to be. */
  taller(s, rows) {
    const steps = [];
    if (s !== this.sheet) return steps;
    this.book.run(performance.now() + 50);
    for (const r of new Set(rows.slice(0, 2000))) {
      const id = s.R.id(r), now = s.R.sizeAt(r);
      if (!now) continue;
      const row = s.rows[r];
      if (!row?.cells.some((x) => x && x.val !== null && ((typeof x.val === 'string' && (styleOf(s.styleId(r, x.c)).wrap || x.val.includes('\n'))) || styleOf(x.s).size))) continue;
      const h2 = this.grid.fits(r);
      if (h2 > now) steps.push({ t: 'prop', s: s.id, what: 'size', id, v: h2 });
    }
    return steps.length ? this.book.apply(steps) : steps;
  }
  /** Every cell of what is selected. */
  cells(most = MANY) { const out = []; for (const a of this.ranges) { const b = this.trimmed(a); if (out.length + (b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1) > most) { ui.toast('That is too much at once. Select fewer cells.'); return []; } for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) out.push([r, c]); } return out; }

  // ---- references by click ------------------------------------------------------------------------------------------------------------------------

  /** Whether a click on a cell now puts a reference into the formula. */
  points() { const e = this.editing; if (!e || e.text[0] !== '=') return false; if (e.point) return true; const k = e.field.box.selectionStart, a = Sheets.around(e.text, k); return !!a && a.ref; }
  point(from, to, whole) {
    const e = this.editing, k = e.field.box.selectionStart, s = this.sheet, a = this.grown(area(from, to)), d = { r1: a.r1 - e.r, R1: false, c1: a.c1 - e.c, C1: false, r2: a.r2 - e.r, R2: false, c2: a.c2 - e.c, C2: false };
    const m = this.whole(a.r1, a.c1), one = a.r1 === m.r1 && a.r2 === m.r2 && a.c1 === m.c1 && a.c2 === m.c2 && !whole, ref = { k: whole || (one ? 'cell' : 'range'), s: s === e.sheet ? null : s.id, ...d };
    if (whole === 'cols') Object.assign(ref, { r1: 0, R1: true, r2: ROWS - 1, R2: true });
    if (whole === 'rows') Object.assign(ref, { c1: 0, C1: true, c2: COLS - 1, C2: true });
    const text = Sheets.refText(ref, e.r, e.c, this.book.sheetName), p = e.point || { from: k, to: e.field.box.selectionEnd };
    this.splice(p.from, p.to, text);
    e.point = { from: p.from, to: p.from + text.length, anchor: from, head: to };
    this.grid.see(to.r, to.c);
  }

  // ---- keys ---------------------------------------------------------------------------------------------------------------------------------------------

  key(ev, field) {
    if (ev.isComposing || ev.keyCode === 229) return;
    const e = this.editing, ctrl = MAC ? ev.metaKey : ev.ctrlKey, { shiftKey: shift, altKey: alt, key } = ev;
    const did = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (e) {
      if (this.helpKey?.(ev)) return did();
      const D = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key];
      if (key === 'Escape') { did(); this.cancel(); return; }
      if (key === 'Enter' && (alt || (ctrl && MAC && alt))) { did(); const b = field.box; this.splice(b.selectionStart, b.selectionEnd, '\n', field); return; }
      if (key === 'Enter' && ctrl) { did(); this.commit({ all: true }); return; }
      if (key === 'Enter') { did(); if (this.commit()) this.advance(shift ? -1 : 1, 0); return; }
      if (key === 'Tab') { did(); if (this.commit()) this.advance(0, shift ? -1 : 1); return; }
      if (key === 'F4' && e.text[0] === '=') { did(); this.dollar(field); return; }
      if (key === 'F2') { did(); e.mode = e.mode === 'type' ? 'edit' : 'type'; return; }
      if (D && e.mode === 'type' && field === this.cell && !alt) {
        if (e.text[0] !== '=') { did(); if (this.commit()) this.arrow(...D, { ctrl }); return; }
        if (this.points()) {
          did();
          const from = e.point?.anchor || { r: e.r, c: e.c }; let to = { ...(e.point ? e.point.head : { r: e.r, c: e.c }) };
          if (ctrl) { if (D[0]) to.r = this.jump(to.r, to.c, D[0], 0); else to.c = this.jump(to.r, to.c, 0, D[1]); } else to = { r: this.step(this.sheet.R, to.r, D[0] || 0) , c: this.step(this.sheet.C, to.c, D[1] || 0) };
          if (!D[0]) to.r = e.point ? e.point.head.r : e.r;
          if (!D[1]) to.c = e.point ? e.point.head.c : e.c;
          this.point(shift ? from : to, to);
          return;
        }
      }
      ev.stopPropagation();
      return;
    }
    if (this.command(ev, ctrl, shift, alt, key)) did();
  }
  dollar(field) {
    const e = this.editing, b = field.box, k = b.selectionStart, l = Sheets.spots(e.text.slice(1), e.r, e.c, this.book.sheetId).find((x) => x.from + 1 <= k && x.to + 1 >= k);
    if (!l) return;
    const from = l.from + 1, to = l.to + 1, was = e.text.slice(from, to), bang = was.lastIndexOf('!') + 1, p = e.point;
    const text = was.slice(0, bang) + Sheets.dollars(was.slice(bang));
    this.splice(from, to, text, field);
    if (p) e.point = { ...p, from, to: from + text.length };
  }
  /** Keys while nothing is being typed. True if it was one of them. */
  command(ev, ctrl, shift, alt, key) {
    const D = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key], low = key.toLowerCase(), code = ev.code, digit = /^Digit(\d)$/.exec(code)?.[1];
    if (D && !alt) { this.arrow(...D, { shift, ctrl }); return true; }
    const [uh, uw] = this.used();
    switch (key) {
      case 'Enter': if (ctrl || alt) return false; if (this.touch && !shift) this.begin(); else this.advance(shift ? -1 : 1, 0); return true;
      case 'Tab': if (ctrl) return false; this.advance(0, shift ? -1 : 1); return true;
      case 'F2': if (shift) this.told?.('note'); else this.begin(); return true;
      case 'Home': if (ctrl) { const r = this.sheet.frozen[0], c = this.sheet.frozen[1]; if (shift) this.stretch(0, 0); else this.pick(r, c); } else if (shift) this.stretch(this.end.r, 0); else this.pick(this.at.r, 0); return true;
      case 'End': { const r = ctrl ? Math.max(0, uh - 1) : (shift ? this.end : this.at).r, c = Math.max(0, uw - 1); if (shift) this.stretch(r, c); else this.pick(r, c); return true; }
      case 'PageUp': case 'PageDown': { const d = key === 'PageUp' ? -1 : 1; if (ctrl) { const l = this.book.sheets, i = l.indexOf(this.sheet) + d; if (l[i]) this.go(l[i]); } else if (alt) this.arrow(0, d, { shift, page: true }); else this.arrow(d, 0, { shift, page: true }); return true; }
      case 'Delete': case 'Backspace': if (ctrl && key === 'Backspace') { this.grid.see(this.at.r, this.at.c); return true; } this.clear(); return true;
      case 'Escape': if (this.clip?.live) { this.clip.live = false; this.grid.ask(); return true; } return false;
      case 'F11': if (shift) { this.told?.('new'); return true; } return false;
      case 'F4': return false;
      case ' ': if (ctrl && shift) { this.all(); return true; } if (ctrl) { this.choose({ ...this.range, r1: 0, r2: ROWS - 1 }, this.at); return true; } if (shift) { this.choose({ ...this.range, c1: 0, c2: COLS - 1 }, this.at); return true; } return false;
    }
    if (alt && !ctrl && key === '=') { this.sum(); return true; }
    if (!ctrl) return false;
    if (low === 'z') { if (shift) this.redo(); else this.undo(); return true; }
    if (low === 'y') { this.redo(); return true; }
    if (low === 'a') { this.all(true); return true; }
    if (low === 'b' && !shift) { this.toggle('bold'); return true; }
    if (low === 'i' && !shift) { this.toggle('italic'); return true; }
    if (low === 'u' && !shift) { this.toggle('underline'); return true; }
    if (low === 'd' && !shift) { this.fillWith('down'); return true; }
    if (low === 'r' && !shift) { this.fillWith('right'); return true; }
    if (low === 'f' && !shift) { this.told?.('find'); return true; }
    if (low === 'h') { this.told?.('replace'); return true; }
    if (code === 'Semicolon') { const n = Sheets.nowSerial(); if (shift) this.put(Math.round((n % 1) * 1440) / 1440, 'h:mm AM/PM'); else this.put(Math.floor(n), 'yyyy-mm-dd'); return true; }
    if (digit === '5' && !shift) { this.toggle('strike'); return true; }
    if (shift && digit) { const f = { 1: '#,##0.00', 2: 'h:mm AM/PM', 3: 'yyyy-mm-dd', 4: '$#,##0.00', 5: '0%', 6: '0.00E+00' }[digit]; if (f) { this.style({ format: f }); return true; } }
    if (digit === '9' && !shift) { this.hide('rows', true); return true; }
    if (digit === '0' && !shift && !MAC && alt) { this.hide('cols', true); return true; }
    if (code === 'Minus' && alt) { this.remove(wholeCols(this.range) ? 'cols' : 'rows'); return true; }
    if ((code === 'Equal' || code === 'NumpadAdd') && alt) { this.insert(wholeCols(this.range) ? 'cols' : 'rows'); return true; }
    if (code === 'Backslash') { this.plain(); return true; }
    return false;
  }
  all(first) { const a = first && this.region(this.at.r, this.at.c), now = this.range; if (a && (a.r1 !== a.r2 || a.c1 !== a.c2) && !(a.r1 === now.r1 && a.r2 === now.r2 && a.c1 === now.c1 && a.c2 === now.c2) && !wholeCols(now)) this.choose(a, this.at); else this.choose({ r1: 0, c1: 0, r2: ROWS - 1, c2: COLS - 1 }, this.at); }

  // ---- the mouse ---------------------------------------------------------------------------------------------------------------------------------------------

  pointers() {
    const { grid: g } = this, el = g.scroller, xy = (e) => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    let last = 0, was = null, turn = 0;
    this.grid.el.addEventListener('keydown', () => { last = 0; }, true); // two clicks with a key in between aren't a double click
    const handle = (x, y) => { if (this.ranges.length > 1 || this.file.readonly || this.editing) return false; const b = g.box(this.range), n = this.touch ? 14 : 6; return Math.abs(x - (b.x + b.w - 1)) <= n && Math.abs(y - (b.y + b.h - 1)) <= n && this.range.r2 < ROWS - 1 && this.range.c2 < COLS - 1; };
    const rim = (x, y) => { if (this.ranges.length > 1 || this.file.readonly || this.editing || this.touch) return false; const b = g.box(this.range), n = 3; return x > b.x - n && x < b.x + b.w + n && y > b.y - n && y < b.y + b.h + n && (Math.abs(x - b.x) < n || Math.abs(x - b.x - b.w) < n || Math.abs(y - b.y) < n || Math.abs(y - b.y - b.h) < n) && !wholeCols(this.range) && !wholeRows(this.range); };
    const button = (x, y) => g.buttons?.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    const cursor = (x, y) => { const t = g.hit(x, y); return button(x, y) ? 'pointer' : handle(x, y) ? 'crosshair' : t.edge !== undefined && !this.file.readonly ? (t.what === 'cols' ? 'col-resize' : 'row-resize') : t.what === 'cell' && rim(x, y) ? 'move' : t.what === 'cell' ? 'cell' : 'default'; };
    el.addEventListener('pointerdown', (e) => {
      const [x, y] = xy(e);
      this.touch = e.pointerType === 'touch';
      if (x >= el.clientWidth || y >= el.clientHeight) return;
      const t = g.hit(x, y), many = MAC ? e.metaKey : e.ctrlKey;
      if (this.touch) { if (handle(x, y)) { e.preventDefault(); el.setPointerCapture(e.pointerId); start({ grow: true }, e); return; } press = setTimeout(() => { held = performance.now(); swallow(); openMenu(e.clientX, e.clientY); }, 520); from = [x, y]; return; } // the finger scrolls, a tap selects, and staying on a cell opens its menu
      e.preventDefault();
      if (e.button === 1) return;
      const part = handle(x, y) ? 'handle' : t.what, twice = e.timeStamp - last < 420 && was && was.part === part && was.r === t.r && was.c === t.c; last = twice ? 0 : e.timeStamp; was = { part, r: t.r, c: t.c };
      if (this.editing && this.points() && e.button === 0) {
        this.editing.field.focus();
        const at = t.what === 'cell' ? { r: t.r, c: t.c } : t.what === 'cols' ? { r: 0, c: t.c } : t.what === 'rows' ? { r: t.r, c: 0 } : null;
        if (at) { const whole = t.what === 'cell' ? null : t.what; const from = e.shiftKey && this.editing.point ? this.editing.point.anchor : at; this.point(from, at, whole); start({ point: from, whole }, e); }
        return;
      }
      if (this.editing && !this.commit()) { this.editing.field.focus(); return; }
      this.cell.focus();
      if (e.button === 2) { if (!this.has(t)) this.pickAt(t); return; }
      const b = button(x, y);
      if (b) { this.told?.('filter', b); return; }
      if (handle(x, y)) { if (twice) { this.fillDown(); return; } start({ from: { ...this.range }, fill: { ...this.range }, filling: true }, e); return; }
      if (t.edge !== undefined && !this.file.readonly) { if (twice) { this.fit(t.what, t.edge); return; } const A = t.what === 'cols' ? this.sheet.C : this.sheet.R; start({ size: t.what, p: t.edge, at: t.what === 'cols' ? x : y, was: A.sizeAt(t.edge), line: t.what === 'cols' ? { x: g.colX(t.edge) + A.sizeAt(t.edge) } : { y: g.rowY(t.edge) + A.sizeAt(t.edge) } }, e); return; }
      if (t.what === 'corner') { this.all(); return; }
      const two = this.clashAt(x, y, t);
      if (two) { this.pick(two.r1, two.c1); this.told?.('clash', two); return; }
      if (t.what === 'cell') {
        if (twice) { this.begin(); return; }
        if (rim(x, y) && !e.shiftKey && !many) { start({ move: { ...this.range }, grab: t, to: { ...this.range } }, e); return; }
        if (e.shiftKey) this.stretch(t.r, t.c, false); else this.pick(t.r, t.c, { add: many, see: false });
        start({ select: true }, e);
      } else { this.pickAt(t, e.shiftKey, many); start({ heads: t.what }, e); }
    });
    let press = 0, from = null, held = -1e9;
    // The finger is still down when the menu comes, and lifting it isn't a tap on what lies under it.
    const swallow = () => { const stop = (e) => { e.stopPropagation(); e.preventDefault(); }, end = () => { removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true); setTimeout(() => removeEventListener('click', stop, true), 60); }; addEventListener('click', stop, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true); };
    const lift = () => { clearTimeout(press); press = 0; };
    const openMenu = (cx, cy) => { const b = el.getBoundingClientRect(), t = g.hit(cx - b.left, cy - b.top); if (this.editing && !this.commit()) return; if (!this.has(t)) this.pickAt(t); this.told?.('menu', { x: cx, y: cy, what: t.what }); };
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, lift);
    el.addEventListener('scroll', lift, { passive: true });
    el.addEventListener('pointermove', (e) => { if (press) { const p = xy(e); if (Math.abs(p[0] - from[0]) + Math.abs(p[1] - from[1]) > 9) lift(); } });
    const start = (d, e) => { this.drag = d; d.xy = xy(e); el.setPointerCapture?.(e.pointerId); g.ask(); };
    const drag = () => {
      const d = this.drag;
      if (!d) return;
      const [x, y] = d.xy, W = g.w, H = g.h;
      // Near the edge the sheet comes along.
      const speed = (v, a, b) => (v < a ? Math.max(-40, (v - a) / 3) : v > b ? Math.min(40, (v - b) / 3) : 0), [fy, fx] = g.frozen(), dx = d.heads === 'rows' ? 0 : speed(x, g.headW + (g.x > 0 ? fx : 0), W - 4), dy = d.heads === 'cols' ? 0 : speed(y, HEAD + (g.y > 0 ? fy : 0), H - 4);
      if (!d.size && (dx || dy)) { g.scrollBy(dx, dy); if (!turn) { const again = () => { turn = 0; if (this.drag === d) drag(); }; turn = requestAnimationFrame(again); } }
      const r = g.rowAt(Math.max(HEAD, Math.min(H - 2, y))), c = g.colAt(Math.max(g.headW, Math.min(W - 2, x)));
      if (d.point) { this.point(d.whole === 'cols' ? { r: 0, c: d.point.c } : d.point, d.whole === 'cols' ? { r: 0, c } : d.whole === 'rows' ? { r, c: 0 } : { r, c }, d.whole); return; }
      if (d.select || d.grow) { if (this.end.r !== r || this.end.c !== c) this.stretch(r, c, false); return; }
      if (d.heads) { this.end = d.heads === 'cols' ? { r: ROWS - 1, c } : { r, c: COLS - 1 }; const a = area(d.heads === 'cols' ? { r: 0, c: this.at.c } : { r: this.at.r, c: 0 }, this.end); this.ranges[this.ranges.length - 1] = a; this.chosen(); return; }
      if (d.size) { const v = Math.max(d.size === 'cols' ? 16 : 14, Math.min(1500, d.was + (d.size === 'cols' ? x : y) - d.at)); d.now = Math.round(v); const edge = d.size === 'cols' ? g.colX(d.p) : g.rowY(d.p); d.line = d.size === 'cols' ? { x: edge + v } : { y: edge + v }; g.ask(); return; }
      if (d.filling) { const a = d.from, down = r > a.r2 ? r - a.r2 : r < a.r1 ? r - a.r1 : 0, side = c > a.c2 ? c - a.c2 : c < a.c1 ? c - a.c1 : 0, rows = Math.abs(down) * 24 >= Math.abs(side) * 60; d.fill = rows ? { ...a, r1: Math.min(a.r1, down < 0 ? r : a.r1), r2: Math.max(a.r2, down > 0 ? r : a.r2) } : { ...a, c1: Math.min(a.c1, side < 0 ? c : a.c1), c2: Math.max(a.c2, side > 0 ? c : a.c2) }; g.ask(); return; }
      if (d.move) { const a = d.move, dr = Math.max(-a.r1, Math.min(ROWS - 1 - a.r2, r - d.grab.r)), dc = Math.max(-a.c1, Math.min(COLS - 1 - a.c2, c - d.grab.c)); d.to = { r1: a.r1 + dr, r2: a.r2 + dr, c1: a.c1 + dc, c2: a.c2 + dc }; g.ask(); }
    };
    el.addEventListener('pointermove', (e) => { const p = xy(e); if (this.drag) { if (Math.abs(p[0] - this.drag.xy[0]) + Math.abs(p[1] - this.drag.xy[1]) > 2) last = 0; this.drag.xy = p; drag(); return; } if (e.pointerType === 'mouse') { const k = p[0] < el.clientWidth && p[1] < el.clientHeight ? cursor(...p) : 'default'; if (this.cursorIs !== k) el.style.cursor = this.cursorIs = k; this.told?.('hover', p); } });
    const drop = (e, no) => {
      const d = this.drag;
      if (!d) return;
      if (!no) { d.xy = xy(e); drag(); }
      this.drag = null;
      const ctrl = MAC ? e.metaKey : e.ctrlKey;
      if (!no) {
        if (d.size && d.now !== undefined && d.now !== d.was) this.resize(d.size, d.p, d.now);
        else if (d.filling && areaName(d.fill) !== areaName(d.from)) this.fill(d.from, d.fill, ctrl);
        else if (d.move && areaName(d.to) !== areaName(d.move)) { const ok = ctrl ? this.pasteOwn({ sheet: this.sheet.id, area: d.move }, d.to.r1, d.to.c1, {}) : this.move(this.sheet, d.move, this.sheet, d.to.r1, d.to.c1); if (ok) this.choose(d.to); }
      }
      g.ask(); this.told?.('selection');
    };
    el.addEventListener('pointerup', (e) => drop(e)); el.addEventListener('pointercancel', (e) => drop(e, true));
    el.addEventListener('pointerleave', () => this.told?.('hover', null));
    el.addEventListener('touchstart', (e) => { if (this.drag && e.cancelable) e.preventDefault(); }, { passive: false }); // pulling the handle doesn't scroll
    // A finger: one tap selects, and one more on the same cell opens it.
    el.addEventListener('click', (e) => {
      if (!this.touch || performance.now() - held < 1500) return;
      const [x, y] = xy(e), t = g.hit(x, y), b = button(x, y);
      if (b) { this.told?.('filter', b); return; }
      const two = !this.editing && this.clashAt(x, y, t);
      if (two) { this.pick(two.r1, two.c1); this.told?.('clash', two); return; }
      if (this.editing) { if (this.points() && t.what === 'cell') { this.point({ r: t.r, c: t.c }, { r: t.r, c: t.c }); return; } if (!this.commit()) return; }
      if (t.what === 'cell' && t.r === this.at.r && t.c === this.at.c && e.timeStamp - last > 250) this.begin(); else if (t.what === 'corner') this.all(); else this.pickAt(t);
      last = e.timeStamp;
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); lift(); if (performance.now() - held > 1500) { if (this.touch) { held = performance.now(); swallow(); } openMenu(e.clientX, e.clientY); } });
    // Over a chart or the open cell the wheel moves the sheet too.
    g.layer.addEventListener('wheel', (e) => { if (e.ctrlKey || (e.target === this.cell.box && this.cell.box.scrollHeight > this.cell.box.clientHeight + 2)) return; e.preventDefault(); const k = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? g.h : 1; g.scrollBy(e.deltaX * k, e.deltaY * k); }, { passive: false });
  }
  /** The cell whose red corner is at a point. */
  clashAt(x, y, t) { if (t.what !== 'cell') return null; const m = this.whole(t.r, t.c), b = this.grid.box(m), n = this.touch ? 22 : 11; return this.sheet.cell(m.r1, m.c1)?.x && x > b.x + b.w - n && y < b.y + n ? m : null; }
  /** Whether a point lies in what is selected. */
  has(t) { return this.ranges.some((a) => (t.what === 'cell' ? inArea(a, t.r, t.c) : t.what === 'cols' ? wholeCols(a) && t.c >= a.c1 && t.c <= a.c2 : t.what === 'rows' ? wholeRows(a) && t.r >= a.r1 && t.r <= a.r2 : wholeCols(a) && wholeRows(a))); }
  pickAt(t, shift, add) {
    if (t.what === 'cell') { this.pick(t.r, t.c, { add, see: false }); return; }
    if (t.what === 'corner') { this.all(); return; }
    const cols = t.what === 'cols', g = this.grid, [fy, fx] = g.frozen(), first = { r: g.y ? this.sheet.R.under(g.y + fy) : 0, c: g.x ? this.sheet.C.under(g.x + fx) : 0 };
    if (!shift) { this.at = cols ? { r: first.r, c: t.c } : { r: t.r, c: first.c }; if (add) this.ranges.push(null); }
    const a = cols ? { r1: 0, r2: ROWS - 1, c1: Math.min(this.at.c, t.c), c2: Math.max(this.at.c, t.c) } : { c1: 0, c2: COLS - 1, r1: Math.min(this.at.r, t.r), r2: Math.max(this.at.r, t.r) };
    this.end = { r: a.r2, c: a.c2 }; this.ranges[this.ranges.length - 1] = a;
    if (!add && !shift) this.ranges = [a];
    this.chosen();
  }

  // ---- changing cells --------------------------------------------------------------------------------------------------------------------------------------------------

  /** A step that sets a value and leaves the look. */
  value(s, r, c, v, format) { const x = s.cell(r, c), st = s.styleId(r, c); return { t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(packed(v), format && !styleOf(st).format ? restyle(st, { format }) : st, x ? x.n : '') }; }
  put(v, format) { const { r, c } = this.at; this.run([this.value(this.sheet, r, c, v, format)]); }
  clear() {
    const s = this.sheet, steps = [];
    for (const a of this.ranges) { const b = this.trimmed(a); for (let r = s.next(b.r1); r <= b.r2; r = s.next(r + 1)) { const l = s.rows[r]?.cells; if (l) for (let c = b.c1; c <= Math.min(b.c2, l.length - 1); c++) { const x = l[c]; if (x && (x.v !== null || x.f || x.x)) steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(null, x.s, x.n) }); } } }
    if (!steps.length && this.sheet.cell(this.at.r, this.at.c)?.from) ui.toast(`This comes from the formula in ${cellName(this.sheet.cell(this.at.r, this.at.c).from.r, this.sheet.cell(this.at.r, this.at.c).from.c)}. Clear that one.`);
    this.run(steps);
  }
  /** Changes how everything selected looks. `change` may be a function of the row and column. */
  style(change, ranges = this.ranges) {
    const s = this.sheet, steps = [], done = new Set(), [, uw] = s.used(), of = typeof change === 'function' ? change : () => change;
    const cell = (r, c) => { const k = r * COLS + c; if (done.has(k)) return; done.add(k); const x = s.cell(r, c), was = s.styleId(r, c), now = restyle(was, of(r, c)); if (now === was && x) return; steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: x && !x.empty ? (() => { const e = this.book.pack(x); return Array.isArray(e) ? Sheets.pack(e[0], now, e[2], e[3]) : Sheets.pack(e, now); })() : Sheets.pack(null, now), ...(x?.f && { f: x.f }) }); };
    for (const a of ranges) {
      if (wholeCols(a) && typeof change !== 'function') { const last = wholeRows(a) ? Math.max(uw + 26, 100) : a.c2; for (let c = a.c1; c <= last; c++) steps.push({ t: 'prop', s: s.id, what: 'cstyle', id: s.C.id(c), v: restyle(s.C.style.get(s.C.id(c)) || '', change) }); if (wholeRows(a)) for (const [id, v] of s.R.style) steps.push({ t: 'prop', s: s.id, what: 'style', id, v: restyle(v, change) }); for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) { const l = s.rows[r]?.cells; if (l) for (let c = a.c1; c <= Math.min(last, l.length - 1); c++) if (l[c] && !l[c].empty) cell(r, c); } continue; }
      if (wholeRows(a) && typeof change !== 'function') { for (let r = a.r1; r <= a.r2; r++) { steps.push({ t: 'prop', s: s.id, what: 'style', id: s.R.id(r), v: restyle(s.R.style.get(s.R.id(r)) || '', change) }); const l = s.rows[r]?.cells; if (l) for (let c = 0; c < l.length; c++) if (l[c] && !l[c].empty) cell(r, c); } continue; }
      const b = this.trimmed(a);
      if ((b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1) > MANY) { ui.toast('That is too much at once. Select fewer cells, or whole columns.'); return; }
      for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) cell(r, c);
    }
    const rows = change.wrap || change.size ? this.lines('rows').slice(0, 2000) : null;
    this.run(steps, { after: rows && (() => this.taller(s, rows)) });
  }
  now() { return styleOf(this.sheet.styleId(this.at.r, this.at.c)); }
  toggle(k) { this.style({ [k]: this.now()[k] ? null : true }); }
  /** Takes every look away. */
  plain() { this.style({ bold: null, italic: null, underline: null, strike: null, wrap: null, size: null, font: null, color: null, fill: null, align: null, valign: null, indent: null, format: null, top: null, right: null, bottom: null, left: null }); }
  decimals(d) {
    const code = this.now().format, x = this.sheet.cell(this.at.r, this.at.c);
    let f = code && !Sheets.isDate(code) && code !== '@' ? code : null;
    if (!f) { const t = typeof x?.val === 'number' ? Sheets.show(x.val).text : '0', n = (t.split('.')[1] || '').replace(/E.*/, '').length; f = n ? '0.' + '0'.repeat(n) : '0'; }
    const out = f.split(';').map((p) => { const m = /^((?:[^0#?"]|"[^"]*")*[#,0?]*[0#?])(\.([0#?]+))?/.exec(p); if (!m) return p; const n = Math.max(0, Math.min(15, (m[3] || '').length + d)); return m[1] + (n ? '.' + '0'.repeat(n) : '') + p.slice(m[0].length); }).join(';');
    this.style({ format: out });
  }
  borders(which, line) {
    const areas = this.ranges.map((a) => this.trimmed(a));
    if (which === 'none') {
      this.style({ top: null, right: null, bottom: null, left: null }, areas);
      return;
    }
    this.style((r, c) => {
      const a = areas.find((x) => inArea(x, r, c)), out = {}, m = this.whole(r, c), r2 = m.r1 === r ? m.r2 : r, c2 = m.c1 === c ? m.c2 : c;
      const top = r === a.r1, bottom = r2 >= a.r2, left = c === a.c1, right = c2 >= a.c2;
      if (which === 'all') return { top: line, right: line, bottom: line, left: line };
      if (which === 'outer') { if (top) out.top = line; if (bottom) out.bottom = line; if (left) out.left = line; if (right) out.right = line; }
      if (which === 'inner' || which === 'rows') { if (!top) out.top = line; if (!bottom) out.bottom = line; }
      if (which === 'inner' || which === 'cols') { if (!left) out.left = line; if (!right) out.right = line; }
      if (which === 'top' && top) out.top = line; if (which === 'bottom' && bottom) out.bottom = line; if (which === 'left' && left) out.left = line; if (which === 'right' && right) out.right = line;
      return out;
    }, areas);
  }
  /** Steps that change the merged areas. */
  mergeStep(s, list) { return { t: 'prop', s: s.id, what: 'merged', v: list.map((m) => this.book.rangeOut(s, m)) }; }
  join() {
    const s = this.sheet, a = this.grown(this.trimmed(this.range)), inside = s.merged.filter((m) => m.r1 >= a.r1 && m.r2 <= a.r2 && m.c1 >= a.c1 && m.c2 <= a.c2);
    if (inside.length) { this.run([this.mergeStep(s, s.merged.filter((m) => !inside.includes(m)))]); return; }
    if (a.r1 === a.r2 && a.c1 === a.c2) { ui.toast('Select more than one cell to merge them'); return; }
    if (a.r2 - a.r1 > 5000) { ui.toast('That is too large to be merged'); return; }
    if (s.filter && a.r1 <= s.filter.range.r2 && a.r2 >= s.filter.range.r1 && a.c1 <= s.filter.range.c2 && a.c2 >= s.filter.range.c1 && a.r1 !== a.r2) { ui.toast('Cells in a filtered table can’t be merged over several rows'); return; }
    const steps = []; let lost = 0, first = null;
    for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) { const x = s.cell(r, c); if (!x || x.empty) continue; if (x.v !== null || x.f) { if (!first) first = x; else lost++; } if (r !== a.r1 || c !== a.c1) steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: null }); }
    if (first && (first.r !== a.r1 || first.c !== a.c1)) { const e = this.book.pack(first), f = first.f && Sheets.moved(first.f, { s: s.id, r: first.r, c: first.c }, { s: s.id, r: a.r1, c: a.c1 }, '', a, s.id, 0, 0, this.book.formulas); steps.push({ t: 'cell', s: s.id, r: s.R.id(a.r1), c: s.C.id(a.c1), e: f ? Sheets.pack(Sheets.encode(f, s.id, a.r1, a.c1, this.book.places), first.s, first.n) : e, ...(f && { f }) }); }
    this.run([...steps, this.mergeStep(s, [...s.merged, a])], { after: () => this.choose(a) });
    if (lost) ui.toast(`Only the first value was kept, and ${count(lost, 'other one')} ${lost === 1 ? 'is' : 'are'} gone`, 'Undo', () => this.undo());
  }

  // ---- rows and columns --------------------------------------------------------------------------------------------------------------------------------------------------

  /** Puts in as many rows or columns as are selected, before or after them. */
  insert(axis, after = false, n) {
    const s = this.sheet, rows = axis === 'rows', A = rows ? s.R : s.C, a = this.range, p1 = rows ? a.r1 : a.c1, p2 = rows ? a.r2 : a.c2;
    n ??= p2 - p1 + 1;
    if (n > (rows ? 20000 : 500)) { ui.toast(`That is too many ${rows ? 'rows' : 'columns'} at once`); return; }
    const [uh, uw] = s.used(true);
    if ((rows ? uh : uw) + n > A.most || (after ? p2 + 1 : p1) + n > A.most) { ui.toast(`There is no room for more ${rows ? 'rows' : 'columns'}`); return; }
    const at = after ? p2 + 1 : p1, ids = Sheets.between(at ? A.slot(at - 1) : null, A.slot(at), n), like = after ? p2 : Math.max(0, p1 - 1), cells = [], look = p1 || after;
    // New ones look like those next to them.
    if (look) { if (rows) s.rows[like]?.cells.forEach((x, c) => { if (x?.s) for (const id of ids) cells.push([id, s.C.id(c), [null, x.s]]); }); else for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) { const x = s.rows[r]?.cells[like]; if (x?.s) for (const id of ids) cells.push([s.R.id(r), id, [null, x.s]]); } }
    const id = A.id(like), st = look && A.style.get(id), z = look && !rows && A.size.get(id);
    this.run([{ t: 'insert', s: s.id, axis, ids, cells, style: st ? ids.map((i) => [i, st]) : null, size: z ? ids.map((i) => [i, z]) : null }], { after: () => this.choose(rows ? { r1: at, r2: at + n - 1, c1: 0, c2: COLS - 1 } : { c1: at, c2: at + n - 1, r1: 0, r2: ROWS - 1 }) });
  }
  remove(axis) {
    const s = this.sheet, rows = axis === 'rows', A = rows ? s.R : s.C, list = this.lines(axis);
    if (list.length >= A.most) { ui.toast(`A sheet needs at least one ${rows ? 'row' : 'column'}`); return; }
    const first = list[0];
    this.run([{ t: 'remove', s: s.id, axis, ids: list.map((p) => A.id(p)) }], { after: () => this.choose(rows ? { r1: first, r2: first, c1: 0, c2: COLS - 1 } : { c1: first, c2: first, r1: 0, r2: ROWS - 1 }) });
  }
  hide(axis, on) {
    const s = this.sheet, A = axis === 'rows' ? s.R : s.C, what = axis === 'rows' ? 'hidden' : 'chidden', list = on ? this.lines(axis) : [];
    if (!on) for (const a of this.ranges) { const p = axis === 'rows' ? [a.r1, a.r2] : [a.c1, a.c2]; for (const id of A.hidden) { const q = A.pos(id); if (q >= p[0] - 1 && q <= p[1] + 1) list.push(q); } for (const d of [-1, 1]) for (let q = p[d < 0 ? 0 : 1] + d; q >= 0 && q < A.most && A.hidden.has(A.id(q)); q += d) list.push(q); }
    if (list.length > 100000 || (on && list.length >= A.most)) { ui.toast('That is too much to hide'); return; }
    this.run([...new Set(list)].map((p) => ({ t: 'prop', s: s.id, what, id: A.id(p), v: on })));
    if (on) { const p = list[list.length - 1]; const q = this.step(A, p, 1); if (axis === 'rows') this.pick(q, this.at.c); else this.pick(this.at.r, q); }
  }
  resize(axis, p, size) {
    const s = this.sheet, rows = axis === 'rows', A = rows ? s.R : s.C, a = this.ranges.find((x) => (rows ? wholeRows(x) && p >= x.r1 && p <= x.r2 : wholeCols(x) && p >= x.c1 && p <= x.c2)), list = a ? this.lines(axis).slice(0, 20000) : [p];
    this.run(list.map((q) => ({ t: 'prop', s: s.id, what: rows ? 'size' : 'csize', id: A.id(q), v: size === A.usual ? null : size })));
  }
  fit(axis, p) {
    const s = this.sheet, rows = axis === 'rows', A = rows ? s.R : s.C, a = this.ranges.find((x) => (rows ? wholeRows(x) && p >= x.r1 && p <= x.r2 : wholeCols(x) && p >= x.c1 && p <= x.c2)), [uh, uw] = this.used(), list = (a ? this.lines(axis).filter((q) => q < (rows ? uh : uw)) : [p]).slice(0, 5000);
    this.run(list.map((q) => { const n = rows ? this.grid.fits(q) : this.grid.fitsCol(q); return { t: 'prop', s: s.id, what: rows ? 'size' : 'csize', id: A.id(q), v: n === A.usual ? null : n }; }));
  }
  freeze(r, c) { this.run([{ t: 'prop', s: this.sheet.id, what: 'frozen', v: [Math.min(r, 100), Math.min(c, 30)] }]); this.grid.scrollTo(this.grid.x, this.grid.y); }

  // ---- filling, sorting and moving ---------------------------------------------------------------------------------------------------------------------------------------

  /** A copy of a cell somewhere else, with its references moved along. */
  copied(x, to, r, c) {
    const base = { t: 'cell', s: to.id, r: to.R.id(r), c: to.C.id(c) };
    if (!x || x.empty) return { ...base, e: null };
    const st = x.s;
    if (x.f && !x.f.wrong) { const f = Sheets.fit(x.f, r, c, this.book.formulas); return { ...base, f, e: Sheets.pack(Sheets.encode(f, to.id, r, c, this.book.places), st, x.n) }; }
    const e = this.book.pack(x);
    return { ...base, e: Sheets.pack(Array.isArray(e) ? e[0] : e, st, x.n) };
  }
  fillWith(way) {
    const a = this.trimmed(this.range), s = this.sheet, steps = [];
    let from = a;
    if (way === 'down') { if (a.r1 === a.r2) { if (!a.r1) return; from = { ...a, r1: a.r1 - 1 }; } } else if (a.c1 === a.c2) { if (!a.c1) return; from = { ...a, c1: a.c1 - 1 }; }
    if ((a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1) > MANY) { ui.toast('That is too much at once'); return; }
    for (let r = from.r1; r <= from.r2; r++) for (let c = from.c1; c <= from.c2; c++) if (way === 'down' ? r > from.r1 : c > from.c1) steps.push(this.copied(way === 'down' ? s.cell(from.r1, c) : s.cell(r, from.c1), s, r, c));
    this.run(steps);
  }
  /** Fills down as far as the column next to it goes. */
  fillDown() {
    const s = this.sheet, a = this.trimmed(this.range), full = (r, c) => c >= 0 && (s.cell(r, c)?.val ?? null) !== null;
    let r = a.r2;
    for (const c of [a.c1 - 1, a.c2 + 1]) if (r === a.r2) while (r + 1 < ROWS && full(r + 1, c)) r++;
    if (r > a.r2) this.fill(a, { ...a, r2: r });
  }
  /** Goes on with what is in `from` until all of `to` is filled. With Ctrl one number is counted up, and several are repeated. */
  fill(from, to, ctrl) {
    const s = this.sheet, down = to.c1 === from.c1 && to.c2 === from.c2, back = down ? to.r1 < from.r1 : to.c1 < from.c1, steps = [];
    const n = down ? from.r2 - from.r1 + 1 : from.c2 - from.c1 + 1, more = down ? (back ? from.r1 - to.r1 : to.r2 - from.r2) : back ? from.c1 - to.c1 : to.c2 - from.c2;
    if ((down ? from.c2 - from.c1 + 1 : from.r2 - from.r1 + 1) * more > MANY) { ui.toast('That is too much at once'); return; }
    if (s.merged.some((m) => m.r1 <= to.r2 && m.r2 >= to.r1 && m.c1 <= to.c2 && m.c2 >= to.c1)) { ui.toast('Merged cells are in the way'); return; }
    for (let k = down ? from.c1 : from.r1; k <= (down ? from.c2 : from.r2); k++) {
      const cells = Array.from({ length: n }, (_, i) => (down ? s.cell(from.r1 + i, k) : s.cell(k, from.c1 + i))), next = Sheets.series(cells.map((x) => (x && !x.f && !x.from ? { v: x.v, date: Sheets.isDate(styleOf(x.s).format) } : null)), ctrl);
      for (let i = 0; i < more; i++) {
        const j = back ? -1 - i : n + i, src = cells[((j % n) + n) % n], [r, c] = down ? [from.r1 + j, k] : [k, from.c1 + j], v = next(j);
        steps.push(v === undefined ? this.copied(src, s, r, c) : { t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(packed(v), src.s) });
      }
    }
    this.run(steps, { after: () => this.choose(to, this.at) });
  }
  /** Moves cells. Every formula that used them uses them where they are now. */
  move(from, a, to, r, c) {
    const dr = r - a.r1, dc = c - a.c1, b = { r1: r, c1: c, r2: r + a.r2 - a.r1, c2: c + a.c2 - a.c1 }, { book } = this, done = new Map(), key = (s, i, k) => `${s.id}!${i},${k}`;
    if ((a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1) > MANY) { ui.toast('That is too much at once'); return false; }
    if (b.r2 >= ROWS || b.c2 >= COLS) { ui.toast('There is no room for it there'); return false; }
    const cuts = (m, x) => m.r1 <= x.r2 && m.r2 >= x.r1 && m.c1 <= x.c2 && m.c2 >= x.c1, inside = (m, x) => m.r1 >= x.r1 && m.r2 <= x.r2 && m.c1 >= x.c1 && m.c2 <= x.c2;
    if (from.merged.some((m) => cuts(m, a) && !inside(m, a)) || to.merged.some((m) => cuts(m, b) && !inside(m, b) && !(from === to && inside(m, a)))) { ui.toast('Merged cells are in the way'); return false; }
    const mapped = (f, was, is) => Sheets.moved(f, was, is, from.id, a, to.id, dr, dc, book.formulas);
    const step = (s, i, k, e, f) => ({ t: 'cell', s: s.id, r: s.R.id(i), c: s.C.id(k), e, ...(f && { f }) });
    for (let i = a.r1; i <= a.r2; i++) for (let k = a.c1; k <= a.c2; k++) { const x = from.cell(i, k); if (x && !x.empty) done.set(key(from, i, k), step(from, i, k, null)); }
    for (let i = a.r1; i <= a.r2; i++) for (let k = a.c1; k <= a.c2; k++) {
      const x = from.cell(i, k), i2 = i + dr, k2 = k + dc;
      if (!x || x.empty) { if (to.cell(i2, k2)) done.set(key(to, i2, k2), step(to, i2, k2, null)); continue; }
      if (x.f && !x.f.wrong) { const f = mapped(x.f, { s: from.id, r: i, c: k }, { s: to.id, r: i2, c: k2 }); done.set(key(to, i2, k2), step(to, i2, k2, Sheets.pack(Sheets.encode(f, to.id, i2, k2, book.places), x.s, x.n, x.x), f)); } else done.set(key(to, i2, k2), step(to, i2, k2, book.pack(x)));
    }
    for (const s of book.sheets) s.each((x) => { if (!x.f || x.f.wrong || done.has(key(s, x.r, x.c)) || (s === from && inArea(a, x.r, x.c))) return; const w = { s: s.id, r: x.r, c: x.c }, f = mapped(x.f, w, w); if (f !== x.f) done.set(key(s, x.r, x.c), step(s, x.r, x.c, Sheets.pack(Sheets.encode(f, s.id, x.r, x.c, book.places), x.s, x.n, x.x), f)); });
    const steps = [...done.values()], first = book.sheets[0].id;
    for (const [id, n] of book.names) if (n.f && !n.f.wrong) { const w = { s: first, r: 0, c: 0 }, f = mapped(n.f, w, w); if (f !== n.f) steps.push({ t: 'name', id, v: [n.name, Sheets.encode(f, first, 0, 0, book.places)] }); }
    const along = from.merged.filter((m) => inside(m, a)), gone = to.merged.filter((m) => inside(m, b));
    if (along.length || gone.length) {
      const moved = along.map((m) => ({ r1: m.r1 + dr, r2: m.r2 + dr, c1: m.c1 + dc, c2: m.c2 + dc }));
      if (from === to) steps.unshift(this.mergeStep(from, [])); else steps.push(this.mergeStep(from, from.merged.filter((m) => !along.includes(m))));
      steps.push(this.mergeStep(to, [...to.merged.filter((m) => !gone.includes(m) && !(from === to && along.includes(m))), ...moved]));
    }
    for (const s of book.sheets) for (const [id, v] of s.charts) if (v.range?.sheet === from && inside(v.range, a)) steps.push({ t: 'prop', s: s.id, what: 'chart', id, v: { ...book.writeChart(s, v), range: book.rangeOut(s, { sheet: to, r1: v.range.r1 + dr, r2: v.range.r2 + dr, c1: v.range.c1 + dc, c2: v.range.c2 + dc }) } });
    return this.run(steps);
  }
  /** Sorts the rows of an area by one or more columns, [{ c, down }]. */
  sort(a, keys) {
    const s = this.sheet, [, uw] = s.used(), { book } = this;
    if (a.r1 >= a.r2) return;
    if (s.merged.some((m) => m.r1 <= a.r2 && m.r2 >= a.r1 && m.c1 <= a.c2 && m.c2 >= a.c1)) { ui.toast('Take the merged cells apart before you sort'); return; }
    book.run();
    const rows = [];
    for (let r = a.r1; r <= a.r2; r++) { if (s.hidden(r) === 2) continue; rows.push([r, keys.map((k) => book.read(s, r, k.c))]); }
    for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) { const x = s.cell(r, c); if (x?.from && x.from.r !== r) { ui.toast(`Rows with results of the formula in ${cellName(x.from.r, x.from.c)} can’t be sorted`); return; } }
    const kind = (v) => (v === null || v === '' ? 9 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
    const compare = (x, y, down) => { const p = kind(x), q = kind(y); if (p === 9 || q === 9) return p === q ? 0 : p === 9 ? 1 : -1; const d = p - q || (p === 1 ? Sheets.textOrder(x, y) : p === 3 ? 0 : x - y); return down ? -d : d; };
    const sorted = rows.slice().sort((x, y) => { for (let i = 0; i < keys.length; i++) { const d = compare(x[1][i], y[1][i], keys[i].down); if (d) return d; } return x[0] - y[0]; });
    if (sorted.every((x, i) => x[0] === rows[i][0])) { ui.toast('These rows are in that order already'); return; }
    // If everything in these rows is sorted, the rows themselves move, and what somebody else types into one of them goes along.
    if (a.c1 === 0 && a.c2 >= uw - 1) { this.run([{ t: 'order', s: s.id, at: sorted.map((x, i) => [s.R.id(x[0]), s.R.slot(rows[i][0])]) }], { after: () => { if (s.filter) book.refilter(s); } }); return; }
    if (rows.length * (a.c2 - a.c1 + 1) > MANY) { ui.toast('That is too much at once'); return; }
    const steps = [];
    sorted.forEach(([from], i) => { const to = rows[i][0]; if (from !== to) for (let c = a.c1; c <= a.c2; c++) steps.push(this.copied(s.cell(from, c), s, to, c)); });
    this.run(steps);
  }
  /** What to sort when one cell is selected: everything around it, without a row of headings. */
  sortable(c) {
    let a = this.trimmed(this.range); const s = this.sheet;
    if ((a.r1 === a.r2 && a.c1 === a.c2) || wholeCols(this.range)) { a = s.filter && inArea(s.filter.range, Math.min(this.at.r, s.filter.range.r2), c) ? { r1: s.filter.range.r1, r2: s.filter.range.r2, c1: s.filter.range.c1, c2: s.filter.range.c2 } : this.region(wholeCols(this.range) ? this.topOf(c) : this.at.r, c); if (this.heading(a)) a = { ...a, r1: a.r1 + 1 }; }
    return a;
  }
  topOf(c) { const [uh] = this.used(); for (let r = 0; r < uh; r++) if ((this.sheet.cell(r, c)?.val ?? null) !== null) return r; return 0; }
  /** Whether the first row looks like headings: texts over something else, or bold ones. */
  heading(a) {
    const s = this.sheet;
    if (a.r1 === a.r2) return false;
    if (a.r1 < s.frozen[0]) return true;
    let texts = 0, differs = 0, all = 0, bold = 0;
    for (let c = a.c1; c <= a.c2; c++) { const x = s.cell(a.r1, c)?.val ?? null, y = s.cell(a.r1 + 1, c)?.val ?? null; if (x === null) continue; all++; if (typeof x === 'string') texts++; if (typeof x === 'string' && y !== null && typeof y !== 'string') differs++; if (styleOf(s.styleId(a.r1, c)).bold && !styleOf(s.styleId(a.r1 + 1, c)).bold) bold++; }
    return all > 0 && texts === all && (differs > 0 || bold > 0);
  }
  /** Puts a sum below or beside the numbers. */
  sum(name = 'SUM') {
    const s = this.sheet, a = this.trimmed(this.range), num = (r, c) => typeof (s.cell(r, c)?.val ?? null) === 'number', { r, c } = this.at;
    if (a.r1 !== a.r2 || a.c1 !== a.c2) {
      const steps = [], add = (i, k, b) => { const t = this.entry(s, i, k, `=${name}(${areaName(b)})`); steps.push({ t: 'cell', s: s.id, r: s.R.id(i), c: s.C.id(k), e: t.e, f: t.f }); };
      if (a.r1 === a.r2 && num(a.r2, a.c1)) { const last = num(a.r2, a.c2) || s.cell(a.r2, a.c2)?.val ? a.c2 : a.c2 - 1; if (last + 1 < COLS) add(a.r1, last + 1, { ...a, c2: last }); } else for (let k = a.c1; k <= a.c2; k++) { let last = a.r2; while (last > a.r1 && (s.cell(last, k)?.val ?? null) === null) last--; const at = last < a.r2 ? a.r2 : a.r2 + 1; let any = false; for (let i = a.r1; i <= last; i++) any ||= num(i, k); if (any && at < ROWS) add(at, k, { r1: a.r1, r2: last, c1: k, c2: k }); }
      this.run(steps);
      return;
    }
    let top = r - 1, left = c - 1;
    while (top >= 0 && num(top, c)) top--;
    while (left >= 0 && num(r, left)) left--;
    const b = top < r - 1 ? { r1: top + 1, r2: r - 1, c1: c, c2: c } : left < c - 1 ? { r1: r, r2: r, c1: left + 1, c2: c - 1 } : null, text = `=${name}(${b ? areaName(b) : ''})`;
    this.begin({ mode: 'type', text });
    this.cell.caret(text.length - (b ? 0 : 1));
    if (b) { this.editing.point = { from: name.length + 2, to: text.length - 1, anchor: { r: b.r1, c: b.c1 }, head: { r: b.r2, c: b.c2 } }; this.cell.caret(name.length + 2, text.length - 1); this.caretWas = name.length + 2; }
    this.helped();
  }

  // ---- for screen readers ------------------------------------------------------------------------------------------------------------------------------------------------------

  say() {
    if (this.editing || !this.live) return;
    const { r, c } = this.at, s = this.sheet, x = s.cell(r, c), a = this.range, one = areaName(this.whole(r, c)) === areaName(a);
    const t = `${one ? '' : areaName(a) + ' selected, '}${cellName(r, c)} ${x && x.val !== null ? (isErr(x.val) ? `${x.val.code}, ${x.val.say}` : Sheets.shownText(s, r, c)) : 'empty'}${x?.f ? ', formula' : ''}${x?.n ? ', has a note' : ''}${x?.x ? ', has other values' : ''}`;
    if (t === this.said) return;
    this.said = t;
    this.cell.box.setAttribute('aria-label', t);
    clearTimeout(this.saying); this.saying = setTimeout(() => { this.live.textContent = t; }, 80);
  }
}
const equal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---- series --------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const LISTS = [Sheets.WEEK, Sheets.MONTHS].flatMap((l) => [l.map((d) => d.slice(0, 3)), l]);
/** Goes on with a few values. Gives a function from the place to the value, or to undefined where the cell is simply copied. */
Sheets.series = function series(l, ctrl) {
  const n = l.length, copy = () => undefined;
  if (l.some((x) => !x || x.v === null)) return copy;
  if (l.every((x) => typeof x.v === 'number')) {
    if (n === 1) return ctrl !== l[0].date ? (j) => Sheets.fifteen(l[0].v + j) : copy;
    if (ctrl) return copy;
    const d = l[1].v - l[0].v;
    if (l.every((x) => x.date)) { // the same day of each month or year
      const p = l.map((x) => Sheets.fromSerial(x.v)), m = (x) => x.y * 12 + x.m, gap = m(p[1]) - m(p[0]), rest = l[0].v % 1;
      if (gap && p.every((x, i) => m(x) === m(p[0]) + gap * i && (x.d === p[0].d))) return (j) => { const k = m(p[0]) + gap * j, y = Math.floor(k / 12), o = k - y * 12, last = Sheets.fromSerial(Sheets.toSerial(y, o + 1, 0)).d; return Sheets.toSerial(y, o, Math.min(p[0].d, last)) + rest; };
    }
    if (l.every((x, i) => Math.abs(x.v - (l[0].v + d * i)) < 1e-9 * Math.max(1, Math.abs(x.v)))) return (j) => Sheets.fifteen(l[0].v + d * j);
    const mx = (n - 1) / 2, my = l.reduce((a, x) => a + x.v, 0) / n, k = l.reduce((a, x, i) => a + (i - mx) * (x.v - my), 0) / l.reduce((a, _, i) => a + (i - mx) ** 2, 0);
    return (j) => Sheets.fifteen(my + k * (j - mx)); // the line that fits best, as Excel does
  }
  if (ctrl || !l.every((x) => typeof x.v === 'string')) return copy;
  for (const names of LISTS) {
    const at = l.map((x) => names.findIndex((w) => w.toLowerCase() === x.v.toLowerCase()));
    if (at.some((i) => i < 0)) continue;
    const N = names.length, d = n > 1 ? (at[1] - at[0] + N) % N : 1;
    if (!at.every((x, i) => x === (at[0] + d * i) % N)) return copy;
    const upper = l[0].v === l[0].v.toUpperCase(), lower = l[0].v === l[0].v.toLowerCase();
    return (j) => { const w = names[(((at[0] + d * j) % N) + N) % N]; return upper ? w.toUpperCase() : lower ? w.toLowerCase() : w; };
  }
  const m = l.map((x) => /^([^]*?)(\d{1,9})(\D*)$/.exec(x.v));
  if (m.some((x) => !x || x[1] !== m[0][1] || x[3] !== m[0][3])) return copy;
  const first = +m[0][2], d = n > 1 ? m[1][2] - first : 1, wide = m[0][2][0] === '0' ? m[0][2].length : 0;
  if (!m.every((x, i) => +x[2] === first + d * i)) return copy;
  return (j) => m[0][1] + String(Math.abs(first + d * j)).padStart(wide, '0') + m[0][3];
};

Object.assign(Sheets, { View, areaName, wholeRows, wholeCols, inArea, countOf: count, packedValue: packed });
})();
