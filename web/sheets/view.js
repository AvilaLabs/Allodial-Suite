// An open sheet: what is selected, what is being typed, and everything that can be done with cells. sheets.js puts the buttons around it.
'use strict';

(() => {
const { Sheets } = globalThis;
const { ROWS, COLS, isErr, colName, cellName, styleOf, restyle, Field, ui } = Sheets;
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const MANY = 400000; // cells that one step may change

const area = (a, b) => ({ r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) });
const inArea = (a, r, c) => r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2;
const wholeRows = (a) => a.c1 === 0 && a.c2 === COLS - 1, wholeCols = (a) => a.r1 === 0 && a.r2 === ROWS - 1;
const areaName = (a) => (wholeCols(a) && wholeRows(a) ? 'All' : wholeCols(a) ? `${colName(a.c1)}:${colName(a.c2)}` : wholeRows(a) ? `${a.r1 + 1}:${a.r2 + 1}` : a.r1 === a.r2 && a.c1 === a.c2 ? cellName(a.r1, a.c1) : `${cellName(a.r1, a.c1)}:${cellName(a.r2, a.c2)}`);
const count = (n, one, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** A value the way the file has it. */
const packed = (v) => (typeof v === 'string' ? (v[0] === '=' || v[0] === "'" ? "'" + v : v) : isErr(v) ? '=' + v.code : v);

/** What adds up numbers and leaves out texts, with where its ranges begin among what it is given. */
const ADDS = new Map([...['SUM', 'AVERAGE', 'COUNT', 'MIN', 'MAX', 'PRODUCT', 'MEDIAN', 'SUMSQ', 'STDEV', 'STDEV.S', 'STDEV.P', 'STDEVP', 'VAR', 'VAR.S', 'VAR.P', 'VARP'].map((n) => [n, 0]), ['SUBTOTAL', 1], ['AGGREGATE', 2], ['SUMIF', 'if'], ['AVERAGEIF', 'if'], ['SUMIFS', 'ifs'], ['AVERAGEIFS', 'ifs'], ['MINIFS', 'ifs'], ['MAXIFS', 'ifs']]);
/** The number that a typed text such as 007 looks like, as { v, nf }, or null. */
const numberLike = (x) => { if (typeof x?.v !== 'string' || x.f || x.from || x.v.length > 40 || !/^[\s\d.,()%$€£¥₹₿e+-]+$/i.test(x.v)) return null; const y = Sheets.asNumber(x.v); return y && !Sheets.isDate(y.nf) ? y : null; };

class View {
  constructor(file, options) {
    this.file = file; this.options = options || {};
    this.at = { r: 0, c: 0 }; this.end = { r: 0, c: 0 }; this.ranges = [{ r1: 0, c1: 0, r2: 0, c2: 0 }];
    this.undos = []; this.redos = []; this.spots = new Map(); this.editing = null; this.clip = null; this.drag = null; this.touch = Hand.on; this.tab = null; this.open = new Set(); this.adding = false; // guarded areas that were opened, and whether a click adds to what is selected
    this.cell = new Field('Cell', { input: (e) => this.typed(this.cell, e), keydown: (e) => this.key(e, this.cell), keyup: () => this.moved(this.cell), select: () => this.moved(this.cell), pointerup: () => this.moved(this.cell), blur: () => this.blurred(), copy: (e) => this.copy(e), cut: (e) => this.copy(e, true), paste: (e) => this.paste(e) });
    this.bar = new Field('Formula', { input: (e) => this.typed(this.bar, e), keydown: (e) => this.key(e, this.bar), keyup: () => this.moved(this.bar), select: () => this.moved(this.bar), pointerup: () => this.moved(this.bar), focus: () => { if (!this.editing) this.begin({ field: this.bar, mode: 'edit' }); } });
    this.grid = new Sheets.Grid(this);
    this.cell.el.classList.add('als-cell');
    if (Hand.on) { this.cell.box.inputMode = 'none'; this.bar.box.enterKeyHint = 'next'; } // on a phone you type into the line above the keyboard, and selecting a cell doesn't bring it
    this.grid.layer.append(this.cell.el);
    this.pointers();
  }

  // ---- the file ----------------------------------------------------------------------------------------------------------------

  load(bytes) { this.base = bytes; this.book = Sheets.Book.open(bytes); this.sheet = this.book.sheets[0]; this.work(); }
  used() { return this.size ??= this.sheet.used(true); }
  /** Works things out in short turns, so that the page never stands still. */
  work() {
    clearTimeout(this.turn);
    const done = this.book.run(performance.now() + (this.busy ? 14 : 45));
    this.size = null;
    if (!done) this.turn = setTimeout(() => this.work(), 0);
    if (this.busy !== !done) { this.busy = !done; this.told?.('busy'); }
    if (!done) { if (!this.drawn || performance.now() - this.drawn > 250) { this.drawn = performance.now(); this.grid.ask(); } return; }
    this.fresh();
  }
  /** Shows everything anew after a change. */
  fresh() { if (!this.unsaved && !this.file.readonly && !this.warmed) { this.warmed = true; clearTimeout(this.wait); this.wait = setTimeout(() => this.ahead(), 400); }
    this.size = null; this.grid.extent(); this.grid.ask(); this.told?.('cells'); this.say(); }
  /** Does something that can be undone. */
  run(steps, { after } = {}) {
    if (this.file.readonly || !steps.length) return false;
    const guard = this.guarded(steps);
    if (guard) { this.told?.('guard', { ...guard, again: () => { this.open.add(guard.id); this.run(steps, { after }); } }); return false; }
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
  /** The guarded area that some steps would change, if it hasn't been opened yet. */
  guarded(steps) {
    if (!this.book.sheets.some((s) => s.things.guards.size)) return null;
    for (const x of steps) {
      const s = x.s && this.book.sheet(x.s); if (!s?.things.guards.size) continue;
      const list = x.t === 'cell' ? [{ r1: s.R.pos(x.r), r2: s.R.pos(x.r), c1: s.C.pos(x.c), c2: s.C.pos(x.c) }] : x.t === 'remove' ? x.ids.map((id) => (x.axis === 'rows' ? { r1: s.R.pos(id), r2: s.R.pos(id), c1: 0, c2: COLS - 1 } : { c1: s.C.pos(id), c2: s.C.pos(id), r1: 0, r2: ROWS - 1 })) : x.t === 'order' ? x.at.map(([id]) => ({ r1: s.R.pos(id), r2: s.R.pos(id), c1: 0, c2: COLS - 1 })) : [];
      for (const a of list) for (const [id, g] of s.things.guards) if (!this.open.has(id) && g.on.some((b) => b.r1 <= a.r2 && b.r2 >= a.r1 && b.c1 <= a.c2 && b.c2 >= a.c1)) return { id, g, s };
    }
    return null;
  }
  /** Makes one step to undo out of everything since there were `n` of them. */
  together(n) { const l = this.undos.splice(n); if (l.length) this.undos.push({ steps: l.reverse().flatMap((u) => u.steps), was: l[l.length - 1].was, is: this.where() }); }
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
    this.wait = setTimeout(() => this.ahead(() => this.flush()), been > Math.max(2500, pause) ? 0 : Math.max(500, pause - been));
  }
  /** Writes a large file a little at a time, so that nobody waits for it, and then does what is asked. */
  ahead(then) {
    clearTimeout(this.wait);
    if (this.book.warm(performance.now() + 6)) then?.(); else this.wait = setTimeout(() => this.ahead(then), 4);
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
    if (same && s.viewing && n.things.views.has(s.viewing)) { n.viewing = s.viewing; book.refilter(n); }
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
      if (dr) { const y = s.R.start(r) + dr * (g.h - g.headH - fy - 24); r = Math.max(0, Math.min(ROWS - 1, s.R.under(Math.max(0, y)))); g.y = Math.max(0, g.y + dr * (g.h - g.headH - fy - 24)); g.scrollTo(g.x, g.y); } else { const x = s.C.start(c) + dc * (g.w - g.headW - fx - 100); c = Math.max(0, Math.min(COLS - 1, s.C.under(Math.max(0, x)))); }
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
  lines(axis) { const a = axis === 'rows' ? 'r1' : 'c1', b = axis === 'rows' ? 'r2' : 'c2', set = new Set(); for (const x of this.ranges) for (let i = x[a]; i <= x[b] && set.size < ROWS; i++) if (axis !== 'rows' || this.sheet.hidden(i) !== 2) set.add(i); return [...set].sort((p, q) => p - q); }
  // An edit of many cells leaves the rows alone that a filter hides. Rows that somebody hid by hand are changed with the others.
  /** The rows from `r1` to `r2` that an edit changes. */
  rowsOf(r1, r2, s = this.sheet) { const l = []; for (let r = r1; r <= r2; r++) if (s.hidden(r) !== 2) l.push(r); return l; }
  /** The next `n` of them from `r` on, fewer if the sheet ends there. */
  rowsFrom(r, n, s = this.sheet) { const l = []; for (; l.length < n && r < ROWS; r++) if (s.hidden(r) !== 2) l.push(r); return l; }
  /** The rows that a filter hides between two others, in order. */
  veiled(r1 = 0, r2 = ROWS - 1, s = this.sheet) { const l = []; for (const id of s.R.filtered) { const p = s.R.pos(id); if (p >= r1 && p <= r2) l.push(p); } return l.sort((p, q) => p - q); }
  /** An area without them, in as many pieces as it takes. */
  pieces(a, s = this.sheet) { const out = []; let r1 = a.r1; for (const r of s.R.filtered.size ? this.veiled(a.r1, a.r2, s) : []) { if (r > r1) out.push({ ...a, r1, r2: r - 1 }); r1 = r + 1; } if (r1 <= a.r2) out.push({ ...a, r1 }); return out; }
  /** What a message adds if a filter left `n` rows out. Without `n` it is the rows among those selected. */
  leftOut(n = this.sheet.R.filtered.size ? new Set(this.ranges.flatMap((a) => { const b = this.trimmed(a); return this.veiled(b.r1, b.r2); })).size : 0) { return !n ? '' : n === 1 ? ', but not in the row that the filter hides' : `, but not in the ${n.toLocaleString('en-US')} rows that the filter hides`; }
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
    const top = s.frozen[0] - 1; if (r > top && a.r1 < top && full(top, c)) a.r1 = top; // the last frozen row has the headings, and what is above it is a title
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
    const { r, c } = this.at;
    if (text === undefined && field === this.cell) { const k = Sheets.checkAt(this.sheet, r, c); if (k?.type === 'box') { this.tick(); return; } }
    if (Hand.on) field = this.bar;
    const t = text ?? this.editable(r, c);
    this.editing = { sheet: this.sheet, r, c, text: t, mode, field, point: null, was: this.editable(r, c), warned: null };
    this.grid.see(r, c);
    this.fields(t);
    if (field === this.cell) { this.cell.focus(); if (select) this.cell.box.select(); else this.cell.caret(t.length); } else if (Hand.on) { this.bar.focus(); this.bar.caret(t.length); }
    this.told?.('editing'); this.grid.draw(); this.helped();
  }
  /** Shows the text in both boxes, with the colours of its references. */
  fields(text) {
    const e = this.editing, marks = [];
    this.pointing = null;
    if (e && text[0] === '=') {
      const l = Sheets.spots(text.slice(1), e.r, e.c, this.book.sheetId), known = new Map();
      this.pointing = [];
      if (text.includes('[')) { const named = Sheets.tableRefs(this.book, text.slice(1), e.sheet, e.r, e.c); if (named.length) { for (const x of named) { const k = `${x.s.id}!${x.a.r1},${x.a.c1},${x.a.r2},${x.a.c2}`; if (!known.has(k)) known.set(k, known.size); marks.push([x.from + 1, x.to + 1, known.get(k)]); if (x.s === this.sheet) this.pointing.push([x.a, known.get(k)]); } for (let i = l.length - 1; i >= 0; i--) if (named.some((x) => l[i].from < x.to && l[i].to > x.from)) l.splice(i, 1); } }
      for (const { from, to, ref } of l) {
        if (ref.k === 'gone') continue;
        const p = Sheets.resolve(ref, e.r, e.c), s = ref.s || e.sheet.id, k = `${s}!${p.r1},${p.c1},${p.r2},${p.c2}`;
        if (!known.has(k)) known.set(k, known.size);
        marks.push([from + 1, to + 1, known.get(k)]);
        if (s === this.sheet.id) this.pointing.push([p, known.get(k)]);
      }
      marks.sort((a, b) => a[0] - b[0]);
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
    if (ev?.inputType === 'insertText' && !ev.isComposing) this.finish(field);
    if (!ev?.isComposing) this.fields(e.text); else { const o = field === this.cell ? this.bar : this.cell; o.set(e.text, null); field.mark(null); }
    this.grid.draw(); this.helped();
  }
  /** Goes on with a text that stands in the same column already. What was added is selected, so typing on replaces it. */
  finish(field) {
    const e = this.editing, t = e.text, n = t.length; e.added = null;
    if (!n || t[0] === '=' || t[0] === "'" || t.includes('\n') || field.box.selectionStart !== n || /^[\d.,+-]*$/.test(t)) return;
    const s = e.sheet, low = t.toLowerCase(), k = Sheets.checkAt(s, e.r, e.c), found = new Set(); let hit = null;
    const look = (v) => { if (typeof v !== 'string' || v.length <= n || v.length > 200 || v.includes('\n') || !v.toLowerCase().startsWith(low)) return true; const w = v.toLowerCase(); if (!found.has(w)) { found.add(w); hit = v; } return found.size < 2; };
    if (k?.type === 'list') { for (const [, v] of Sheets.choices(this.book, s, k, e.r, e.c)) if (!look(v)) break; } else for (const d of [-1, 1]) for (let r = e.r + d, i = 0; i < 5000 && r >= 0; r += d, i++) { const v = s.cell(r, e.c)?.val ?? null; if (v === null) break; if (!look(v)) break; }
    if (found.size !== 1) return;
    e.text = t + hit.slice(n); e.added = n; field.box.value = e.text; field.caret(n, e.text.length); this.caretWas = n;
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
  /** What was typed, as { v, nf }. Where only numbers may be typed, 05 is 5. */
  meant(s, r, c, text) {
    const code = styleOf(s.styleId(r, c)).format, t = Sheets.readTyped(text, code), k = typeof t.v === 'string' && code !== '@' && text[0] !== "'" && Sheets.checkAt(s, r, c);
    return (k && (k.type === 'whole' || k.type === 'number') && Sheets.asNumber(text)) || t;
  }
  /** Texts that look like numbers in what a formula adds up, as [sheet, row, column]. SUM and its kind leave them out. */
  passed(x) {
    const out = [], seen = new Set(); if (!x.f || x.f.wrong) return out;
    Sheets.compiled(x.f); let left = 50000;
    const look = (a) => {
      const p = a?.t === 'ref' && x.f.parts[a.i], q = p && p.k && p.k !== 'gone' && Sheets.resolve(p, x.r, x.c), s = q && (p.s ? this.book.sheet(p.s) : x.sheet); if (!q || !s) return;
      for (let r = s.next(q.r1); r <= q.r2 && left > 0; r = s.next(r + 1)) { const l = s.rows[r]?.cells; if (!l) continue; for (let c = q.c1; c <= Math.min(q.c2, l.length - 1); c++) { left--; const y = l[c]; if (y && !seen.has(y) && Sheets.numberLike(y)) { seen.add(y); out.push([s, r, c]); } } }
    };
    const go = (n) => { if (!n || typeof n !== 'object') return; if (n.t === 'call') { const from = ADDS.get(n.f); if (from !== undefined) (from === 'if' ? [n.args[2] || n.args[0]] : from === 'ifs' ? n.args.slice(0, 1) : n.args.slice(from)).forEach(look); } for (const y of Object.values(n)) if (Array.isArray(y)) y.forEach(go); else go(y); };
    go(x.f.tree);
    return out;
  }
  /** The formulas that leave out this text. */
  sumsOver(x) {
    const l = [], add = (y) => { if (l.length < 20 && this.passed(y).some(([s, r, c]) => s === x.sheet && r === x.r && c === x.c)) l.push(y); };
    if (x.deps instanceof Set) x.deps.forEach(add); else if (x.deps) add(x.deps);
    for (const o of this.book.sheets) o.ranges.pass++;
    x.sheet.ranges.over(x.r, x.c, add);
    return l;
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
    const { v, nf } = this.meant(s, r, c, text);
    if (typeof v === 'string' && v.length > Sheets.LONG) return { wrong: `A cell holds at most ${Sheets.LONG.toLocaleString('en-US')} characters.` };
    return { e: Sheets.pack(packed(v), nf && !code ? restyle(st, { format: nf }) : st, note) };
  }
  /** Puts what was typed into the cell. False if it can't be read, and then it stays open. */
  commit({ all = false } = {}) {
    const e = this.editing;
    if (!e) return true;
    const { sheet: s, r, c, text } = e;
    if (text === e.was && !all) { this.stop(); this.grid.ask(); return true; }
    const many = all ? this.cells() : [], list = many.length ? many : [[r, c]], steps = [];
    const first = this.entry(s, r, c, text), check = first.f || first.wrong ? null : Sheets.checkAt(s, r, c), why = check && Sheets.checked(this.book, s, check, r, c, this.meant(s, r, c, text).v);
    if (why && check.strict !== false) { e.warned = text; e.wrong = check.say || why; e.fixed = true; this.helped(); return false; }
    for (const [i, k] of list) {
      let { e: v, f, wrong } = i === r && k === c ? first : first.f && !first.f.wrong ? { f: Sheets.fit(first.f, i, k, this.book.formulas) } : this.entry(s, i, k, text);
      if (v === undefined && f) { const x = s.cell(i, k); v = Sheets.pack(Sheets.encode(f, s.id, i, k, this.book.places), s.styleId(i, k), x ? x.n : ''); }
      if (wrong && (v === undefined || e.warned !== text)) { e.warned = text; e.wrong = wrong; this.helped(); return false; }
      steps.push({ t: 'cell', s: s.id, r: s.R.id(i), c: s.C.id(k), e: v, ...(f && !f.wrong && { f }) });
    }
    this.stop();
    // 1-2 and Jan 5 become days of this year, which not everybody means. The first undo gives back what was typed, the second takes it away.
    const guess = !check && !first.f && !Sheets.isDate(styleOf(s.styleId(r, c)).format) && !this.guarded(steps) && /^(?:d-mmm|mmm-yy)$/.test(this.meant(s, r, c, text).nf || ''), after = () => [...this.grow(s, r, c, first.f), ...this.taller(s, list.map((l) => l[0]))];
    if (guess) this.run(steps.map((x) => { const e = Sheets.openCell(x.e); return { ...x, e: Sheets.pack(packed(text), s.styleId(s.R.pos(x.r), s.C.pos(x.c)), e[2], e[3]) }; }), { after });
    this.run(steps, guess ? {} : { after });
    if (why) ui.toast(check.say || why); else if (list.length === 1) this.told?.('typed', { s, r, c });
    this.grid.ask();
    return true;
  }
  /** A table takes in what is typed right below or beside it, and a formula in an empty column fills the whole column. */
  grow(s, r, c, f) {
    if (!s.things.tables.size || s.cell(r, c)?.empty !== false) return [];
    const { book } = this, back = [], go = (steps) => { if (steps.length) back.unshift(...book.apply(steps)); }, filled = (i, k) => { const x = s.cell(i, k); return !!x && (x.v !== null || !!x.f); };
    for (const [id, x] of s.things.tables) {
      const a = x.on[0]; if (!a) continue;
      if (!x.total && r === a.r2 + 1 && c >= a.c1 && c <= a.c2 && a.r2 > a.r1) { let free = true; for (let k = a.c1; k <= a.c2; k++) if (k !== c && filled(r, k)) free = false; if (free) go(this.longer(s, id, x, c)); return back; }
      if (c === a.c2 + 1 && r >= a.r1 && r <= a.r2 && !Sheets.tableAt(s, a.r1, c)) { let free = true; for (let i = a.r1; i <= a.r2; i++) if (i !== r && filled(i, c)) free = false; if (!free) continue; const steps = [this.thingStep(s, 'tables', id, { ...book.writeThing(s, x), on: [book.rangeOut(s, { ...a, c2: c })] })]; if (r !== a.r1 && !x.bare) steps.push(this.value(s, a.r1, c, this.freeHead(s, x, `Column ${c - a.c1 + 1}`))); go(steps); }
    }
    const t = f && !f.wrong && Sheets.tableAt(s, r, c), b = t && Sheets.tableBody(t[1]);
    if (b && r >= b.r1 && r <= b.r2 && b.r2 > b.r1) { let free = true; for (let i = b.r1; i <= b.r2 && free; i++) if (i !== r && filled(i, c)) free = false; if (free && b.r2 - b.r1 < 100000) { const src = s.cell(r, c), to = this.rowsOf(b.r1, b.r2, s).filter((i) => i !== r), ids = to.map((i) => s.R.id(i)), col = s.C.id(c); if (to.length) { go(to.map((i) => this.copied(src, s, i, c))); ui.toast(`The whole column has this formula now${this.leftOut(this.veiled(b.r1, b.r2, s).length)}`, 'Only this cell', () => this.undoFill(s, ids, col)); } } }
    return back;
  }
  undoFill(s, ids, col) { const c = s.C.pos(col), steps = []; if (c >= 0) for (const id of ids) { const r = s.R.pos(id), y = r < 0 ? null : s.cell(r, c); if (y) steps.push({ t: 'cell', s: s.id, r: id, c: col, e: Sheets.pack(null, y.s, y.n) }); } this.run(steps); }
  freeHead(s, x, name) { const l = new Set(Sheets.tableHeads(this.book, s, x).map((t) => t.toLowerCase())); let n = name; for (let i = 2; l.has(n.toLowerCase()); i++) n = `${name} ${i}`; return n; }
  thingStep(s, kind, id, v) { return { t: 'prop', s: s.id, what: 'thing', id: [kind, id], v }; }
  /** Changes some parts of a thing, and leaves what somebody else may have changed. */
  setThing(kind, id, o, s = this.sheet) { const x = s.things[kind].get(id), was = x ? this.book.writeThing(s, x) : {}; const v = { ...was, ...o }; for (const k in v) if (v[k] === undefined || v[k] === null) delete v[k]; return this.run([this.thingStep(s, kind, id, v)]); }
  /** Steps for one more row at the end of a table: its formulas and looks, and everything that uses a whole column of it. `skip` is the
   *  column where something has just been typed. */
  longer(s, id, x, skip = -1) {
    const { book } = this, a = x.on[0], b = Sheets.tableBody(x), end = b.r2, to = end + 1, steps = [], base = (i, k) => ({ t: 'cell', s: s.id, r: s.R.id(i), c: s.C.id(k) });
    if (!x.total) steps.push(this.thingStep(s, 'tables', id, { ...book.writeThing(s, x), on: [book.rangeOut(s, { ...a, r2: a.r2 + 1 })] }));
    for (let k = a.c1; k <= a.c2; k++) { const above = s.cell(end, k), now = s.cell(to, k); if (!above) continue; if (k === skip) { if (above.s && now && !now.s) { const e = book.pack(now), l = Sheets.openCell(e); steps.push({ ...base(to, k), e: Sheets.pack(l[0], above.s, l[2], l[3]), ...(now.f && { f: now.f }) }); } } else if (above.f && !above.f.wrong && end > b.r1 && s.cell(end - 1, k)?.f) steps.push(this.copied(above, s, to, k)); else if (above.s) steps.push({ ...base(to, k), e: Sheets.pack(null, above.s) }); }
    // Formulas, charts, colours and lists for the whole column take the new row in.
    const uses = (p, r, c, own) => { if (p.k !== 'range' || (p.s || own) !== s.id) return p; const q = Sheets.resolve(p, r, c); if (!q || q.r2 !== end || (q.r1 !== b.r1 && q.r1 !== a.r1) || q.r1 === q.r2 || q.c1 < a.c1 || q.c2 > a.c2) return p; return { ...p, r2: p.r2 + 1 }; };
    for (const o of book.sheets) o.each((y) => { if (!y.f || y.f.wrong || (o === s && y.r === to)) return; const f = Sheets.mapRefs(y.f, (p) => uses(p, y.r, y.c, o.id), book.formulas); if (f !== y.f && f.key !== y.f.key) steps.push({ t: 'cell', s: o.id, r: o.R.id(y.r), c: o.C.id(y.c), e: Sheets.pack(Sheets.encode(f, o.id, y.r, y.c, book.places), y.s, y.n, y.x), f }); });
    for (const o of book.sheets) for (const [k, v] of o.charts) if (v.range?.sheet === s && v.range.r2 === end && (v.range.r1 === a.r1 || v.range.r1 === b.r1) && v.range.c1 >= a.c1 && v.range.c2 <= a.c2) steps.push({ t: 'prop', s: o.id, what: 'chart', id: k, v: { ...book.writeChart(o, v), range: book.rangeOut(o, { ...v.range, r2: to }) } });
    for (const kind of ['rules', 'checks']) for (const [k, v] of s.things[kind]) if (v.on.some((y) => y.r2 === end && y.r1 >= a.r1 && y.r1 <= b.r1 && y.c1 >= a.c1 && y.c2 <= a.c2)) steps.push(this.thingStep(s, kind, k, { ...book.writeThing(s, v), on: v.on.map((y) => book.rangeOut(s, y.r2 === end && y.r1 >= a.r1 && y.r1 <= b.r1 && y.c1 >= a.c1 && y.c2 <= a.c2 ? { ...y, r2: to } : y)) }));
    return steps;
  }
  /** One more row at the end of a table, above its totals. */
  addRow(id) {
    const s = this.sheet, x = s.things.tables.get(id), a = x.on[0], to = Sheets.tableBody(x).r2 + 1, n = this.undos.length;
    if (x.total) { this.choose({ r1: a.r2, r2: a.r2, c1: 0, c2: COLS - 1 }); if (!this.insertAt(s, 'rows', a.r2, 1)) return; const y = s.things.tables.get(id), steps = this.longer(s, id, { ...y, on: [{ ...y.on[0], r2: y.on[0].r2 - 1 }] }); this.run(steps); } else this.run(this.longer(s, id, x));
    this.together(n); this.pick(to, a.c1);
  }
  insertAt(s, axis, at, n) { const A = axis === 'rows' ? s.R : s.C; return this.run([{ t: 'insert', s: s.id, axis, ids: Sheets.between(at ? A.slot(at - 1) : null, A.slot(at), n), cells: [] }]); }
  /** Ticks or clears the boxes that are selected. */
  tick() {
    const s = this.sheet, k = Sheets.checkAt(s, this.at.r, this.at.c), on = (s.cell(this.at.r, this.at.c)?.v ?? null) !== (k?.yes ?? true), steps = [];
    for (const [r, c] of this.cells()) { const x = Sheets.checkAt(s, r, c); if (x?.type === 'box' && !s.cell(r, c)?.f) steps.push(this.value(s, r, c, on ? x.yes ?? true : x.no ?? false)); }
    return this.run(steps);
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
  /** Every cell of what is selected, without those that a filter hides. */
  cells(most = MANY) { const out = []; for (const a of this.ranges) { const b = this.trimmed(a), rows = this.rowsOf(b.r1, b.r2); if (out.length + rows.length * (b.c2 - b.c1 + 1) > most) { ui.toast('That is too much at once. Select fewer cells.'); return []; } for (const r of rows) for (let c = b.c1; c <= b.c2; c++) out.push([r, c]); } return out; }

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
      if (key === 'Enter') { did(); if (!this.commit()) return; this.advance(shift ? -1 : 1, 0); if (Hand.on && field === this.bar && Sheets.checkAt(this.sheet, this.at.r, this.at.c)?.type !== 'box') this.begin(); return; } // on a phone the keyboard stays for the next cell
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
      case 'Tab': if (ctrl) return false; if (!shift && !this.file.readonly) { const t = Sheets.tableAt(this.sheet, this.at.r, this.at.c), b = t && Sheets.tableBody(t[1]); if (b && this.at.r === b.r2 && this.at.c === b.c2 && this.range.r1 === this.range.r2 && this.range.c1 === this.range.c2) { this.addRow(t[0]); return true; } } this.advance(0, shift ? -1 : 1); return true;
      case 'F2': if (shift) this.told?.('note'); else this.begin(); return true;
      case 'Home': if (ctrl) { const r = this.sheet.frozen[0], c = this.sheet.frozen[1]; if (shift) this.stretch(0, 0); else this.pick(r, c); } else if (shift) this.stretch(this.end.r, 0); else this.pick(this.at.r, 0); return true;
      case 'End': { const r = ctrl ? Math.max(0, uh - 1) : (shift ? this.end : this.at).r, c = Math.max(0, uw - 1); if (shift) this.stretch(r, c); else this.pick(r, c); return true; }
      case 'PageUp': case 'PageDown': { const d = key === 'PageUp' ? -1 : 1; if (ctrl) { const l = this.book.sheets, i = l.indexOf(this.sheet) + d; if (l[i]) this.go(l[i]); } else if (alt) this.arrow(0, d, { shift, page: true }); else this.arrow(d, 0, { shift, page: true }); return true; }
      case 'Delete': case 'Backspace': if (shift && key === 'Backspace') { this.pick(this.at.r, this.at.c); return true; } if (ctrl && key === 'Backspace') { this.grid.see(this.at.r, this.at.c); return true; } this.clear(); return true;
      case 'Escape': if (this.clip?.live) { this.clip.live = false; this.grid.ask(); return true; } if (this.adding) { this.adding = false; this.told?.('adding'); return true; } return false;
      case 'F5': if (ctrl) return false; this.told?.('goto'); return true;
      case 'F8': this.adding = this.adding ? false : shift ? 'more' : 'stretch'; this.told?.('adding'); return true;
      case 'F9': this.again(); return true;
      case 'F11': if (shift) { this.told?.('new'); return true; } return false;
      case 'F4': return false;
      case ' ': if (ctrl && shift) { this.all(); return true; } if (ctrl) { this.choose({ ...this.range, r1: 0, r2: ROWS - 1 }, this.at); return true; } if (shift) { this.choose({ ...this.range, c1: 0, c2: COLS - 1 }, this.at); return true; } if (!alt && !this.file.readonly && Sheets.checkAt(this.sheet, this.at.r, this.at.c)?.type === 'box') { this.tick(); return true; } return false;
    }
    if (alt && !ctrl && key === 'ArrowDown') { const f = this.book.filters(this.sheet).find((x) => x.range.r1 === this.at.r && this.at.c >= x.range.c1 && this.at.c <= x.range.c2); if (f) { const b = this.grid.box(this.whole(this.at.r, this.at.c)); this.told?.('filter', { x: b.x + b.w - 21, y: b.y + (b.h - 18) / 2, w: 18, h: 18, r: this.at.r, c: this.at.c, f }); } else this.told?.('list'); return true; }
    if (alt && shift && !ctrl && (key === 'ArrowRight' || key === 'ArrowLeft')) { this.group(wholeCols(this.range) ? 'cols' : 'rows', key === 'ArrowRight' ? 1 : -1); return true; }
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
    if (code === 'Quote') { const { r, c } = this.at, x = r ? this.sheet.cell(r - 1, c) : null; if (!x) return true; if (shift) this.put(x.val instanceof Sheets.Spark ? null : x.val); else this.begin({ mode: 'edit', text: x.f ? this.editable(r - 1, c) : this.editable(r - 1, c) }); return true; }
    if (code === 'Period' && !alt) { const a = this.range, l = [[a.r1, a.c1], [a.r1, a.c2], [a.r2, a.c2], [a.r2, a.c1]].filter((p, i, all) => all.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i), i = l.findIndex((p) => p[0] === this.at.r && p[1] === this.at.c), [r, c] = l[(i + 1) % l.length]; this.at = { r, c }; this.end = { r: a.r1 + a.r2 - r, c: a.c1 + a.c2 - c }; this.chosen([r, c]); return true; }
    if ((code === 'Slash' && !shift) || key === '/') { this.told?.('palette'); return true; }
    if (low === 'g' && !shift) { this.told?.('goto'); return true; }
    if (low === 'p' && !shift) { this.told?.('print'); return true; }
    if (low === 'l' && shift) { this.told?.('filters'); return true; }
    if (low === 't' && !shift) { this.told?.('table'); return true; }
    if (low === 'e' && !shift) { this.example(); return true; }
    if (low === 'm' && alt) { this.told?.('talk'); return true; }
    if (code === 'Digit1' && !shift) { this.told?.('format'); return true; }
    if (shift && digit === '8') { this.choose(this.region(this.at.r, this.at.c), this.at); return true; }
    if (shift && digit === '7') { this.borders('outer', 'thin #000000'); return true; }
    if (shift && code === 'Minus') { this.borders('none'); return true; }
    if (shift && code === 'Backquote') { this.style({ format: null }); return true; }
    if (shift && (digit === '9' || digit === '0')) { this.hide(digit === '9' ? 'rows' : 'cols', false); return true; }
    if (code === 'BracketLeft' || code === 'BracketRight') { this.trace(code === 'BracketLeft'); return true; }
    if ((code === 'Minus' || code === 'NumpadSubtract') && !alt && !shift) { if (wholeRows(this.range)) this.remove('rows'); else if (wholeCols(this.range)) this.remove('cols'); else this.told?.('shift', false); return true; }
    if (((code === 'Equal' && shift) || code === 'NumpadAdd') && !alt) { if (wholeRows(this.range)) this.insert('rows'); else if (wholeCols(this.range)) this.insert('cols'); else this.told?.('shift', true); return true; }
    if (digit === '5' && !shift) { this.toggle('strike'); return true; }
    if (shift && digit) { const f = { 1: '#,##0.00', 2: 'h:mm AM/PM', 3: 'yyyy-mm-dd', 4: '$#,##0.00', 5: '0%', 6: '0.00E+00' }[digit]; if (f) { this.style({ format: f }); return true; } }
    if (digit === '9' && !shift) { this.hide('rows', true); return true; }
    if (digit === '0' && !shift && !MAC && alt) { this.hide('cols', true); return true; }
    if (code === 'Minus' && alt) { this.remove(wholeCols(this.range) ? 'cols' : 'rows'); return true; }
    if ((code === 'Equal' || code === 'NumpadAdd') && alt) { this.insert(wholeCols(this.range) ? 'cols' : 'rows'); return true; }
    if (code === 'Backslash') { this.plain(); return true; }
    return false;
  }
  /** Works out everything anew, for functions such as NOW and RAND. */
  again() { this.book.dirty(this.book.moving); this.work(); }
  /** Goes to the cells that a formula uses, or to the formulas that use this cell. */
  trace(back) {
    const s = this.sheet, x = s.cell(this.at.r, this.at.c), l = [];
    if (back) { if (x?.f) this.book.precedents(x, (o, q) => { if (o === s) l.push({ r1: q.r1, c1: q.c1, r2: q.r2, c2: q.c2 }); }); } else { const add = (y) => { if (y.sheet === s && !l.some((a) => a.r1 === y.r && a.c1 === y.c)) l.push({ r1: y.r, c1: y.c, r2: y.r, c2: y.c }); }; if (x?.deps) { if (x.deps instanceof Set) x.deps.forEach(add); else add(x.deps); } for (const o of this.book.sheets) o.ranges.pass++; s.ranges.over(this.at.r, this.at.c, add); }
    if (!l.length) { ui.toast(back ? 'No cells of this sheet are used here' : 'No formula in this sheet uses this cell'); return; }
    this.ranges = l.slice(0, 500); const a = l[0]; this.at = { r: a.r1, c: a.c1 }; this.end = { r: a.r2, c: a.c2 }; this.ranges.push(this.ranges.shift()); this.chosen([a.r1, a.c1]);
  }
  /** Moves cells aside to make room, or closes the gap where some are taken away. */
  shiftCells(make, side) {
    const s = this.sheet, a = this.trimmed(this.range), [uh, uw] = s.used(), h2 = a.r2 - a.r1 + 1, w = a.c2 - a.c1 + 1, n = this.undos.length;
    const rest = side ? { r1: a.r1, r2: a.r2, c1: make ? a.c1 : a.c2 + 1, c2: uw - 1 } : { c1: a.c1, c2: a.c2, r1: make ? a.r1 : a.r2 + 1, r2: uh - 1 };
    if (!side && this.veiled(a.r1, uh - 1).length) { ui.toast('Cells can’t go up or down past rows that a filter hides'); return; }
    const rows = this.rowsOf(rest.r1, Math.min(rest.r2, ROWS - 1)); if (!make) this.clearAll(a);
    if (rows.length && rest.c1 <= rest.c2 && !this.move(s, rest, s, side ? rest.r1 : rest.r1 + (make ? h2 : -h2), side ? rest.c1 + (make ? w : -w) : rest.c1, ...(side ? [rows, rows] : []))) { if (this.undos.length > n) this.undo(); return; }
    this.together(n); this.choose(a);
  }
  /** Takes everything out of cells, their looks and notes too. */
  clearAll(a) { const s = this.sheet, steps = []; for (let r = s.next(a.r1); r <= a.r2; r = s.next(r + 1)) if (s.hidden(r) !== 2) for (let c = a.c1; c <= Math.min(a.c2, (s.rows[r]?.cells.length || 0) - 1); c++) { const x = s.cell(r, c); if (x && !x.empty) steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: null }); } return this.run(steps); }
  /** Puts rows or columns together in a group, or takes them out of one. */
  group(axis, d) {
    const s = this.sheet, A = axis === 'rows' ? s.R : s.C, list = this.lines(axis), what = axis === 'rows' ? 'level' : 'clevel';
    if (list.length > 100000) { ui.toast(`Select the ${axis === 'rows' ? 'rows' : 'columns'} that belong together`); return; }
    const steps = list.map((p) => { const id = A.id(p), n = A.level.get(id) || 0; return [id, n, Math.max(0, Math.min(7, n + d))]; }).filter((x) => x[1] !== x[2]).map(([id, , n]) => ({ t: 'prop', s: s.id, what, id, v: n || null }));
    if (!steps.length) { ui.toast(d < 0 ? 'These aren’t in a group' : 'That is as deep as groups go'); return; }
    this.run(steps); this.grid.resize();
  }
  /** Shuts the group that ends before `p`, or opens it again. */
  fold(axis, p, level) {
    const s = this.sheet, A = axis === 'rows' ? s.R : s.C, at = (q) => (q < 0 ? 0 : A.level.get(A.id(q)) || 0); let q = p - 1; const steps = [];
    if (at(q) < level) { q = p; if (at(q) < level) return; while (at(q + 1) >= level) q++; }
    const open = !A.sizeAt(q); for (; at(q) >= level; q--) steps.push({ t: 'prop', s: s.id, what: axis === 'rows' ? 'hidden' : 'chidden', id: A.id(q), v: !open });
    this.run(steps);
  }
  /** Shuts or opens every group. */
  foldAll(shut) { const s = this.sheet; this.run([['hidden', s.R], ['chidden', s.C]].flatMap(([what, A]) => [...A.level.keys()].filter((id) => A.hidden.has(id) !== shut).map((id) => ({ t: 'prop', s: s.id, what, id, v: shut })))); }
  /** Moves whole rows or columns to another place, with everything that belongs to them. */
  carry(axis, a, to) {
    const s = this.sheet, rows = axis === 'rows', p1 = rows ? a.r1 : a.c1, p2 = rows ? a.r2 : a.c2, list = rows ? this.rowsOf(p1, p2) : Array.from({ length: p2 - p1 + 1 }, (_, i) => p1 + i), n = list.length, [uh, uw] = s.used(), A = rows ? s.R : s.C, u = this.undos.length;
    if (!n || (to >= p1 && to <= p2 + 1)) return;
    const sizes = list.map((p) => A.size.get(A.id(p)) ?? null);
    if (!this.insertAt(s, axis, to, n)) return;
    const from = list.map((p) => (to <= p1 ? p + n : p)), one = from[0], end = from[n - 1], src = rows ? { r1: one, r2: end, c1: 0, c2: Math.max(0, uw - 1) } : { c1: one, c2: end, r1: 0, r2: Math.max(0, uh - 1) };
    const ok = this.move(s, src, s, rows ? to : 0, rows ? 0 : to, ...(rows ? [from, from.map((_, i) => to + i)] : []));
    if (!ok && from.some((p) => (rows ? s.rows[p]?.cells.some((x) => x && !x.empty) : s.rows.some((l) => l?.cells[p] && !l.cells[p].empty)))) { while (this.undos.length > u) this.undo(); return; }
    this.run([...sizes.map((v, i) => v && { t: 'prop', s: s.id, what: rows ? 'size' : 'csize', id: A.id(to + i), v }).filter(Boolean), { t: 'remove', s: s.id, axis, ids: from.map((p) => A.id(p)) }]);
    this.together(u);
    const at = to <= p1 ? to : to - n; this.choose(rows ? { r1: at, r2: at + n - 1, c1: 0, c2: COLS - 1 } : { c1: at, c2: at + n - 1, r1: 0, r2: ROWS - 1 });
  }
  /** Fills the rest of a column the way the first cells show, such as first names taken out of full ones. */
  example() {
    const s = this.sheet, { c } = this.at, a = this.region(this.at.r, c), left = [];
    for (let k = a.c1; k <= a.c2; k++) if (k !== c) left.push(k);
    const rows = []; for (let r = a.r1; r <= a.r2; r++) rows.push([r, left.map((k) => Sheets.shownText(s, r, k)), s.cell(r, c)?.v ?? null, s.cell(r, c)?.f]);
    const typed = rows.filter((x) => x[2] !== null), some = typed.filter((x) => typeof x[2] !== 'boolean' && x[1].some(Boolean)), fit = (l) => Sheets.byExample(l.map((x) => [x[1], String(x[2])]));
    let rule = some.length && fit(some); if (!rule && some.length > 1 && typed[0][0] === a.r1) rule = fit(some.slice(1)); // the first may be a heading
    const steps = []; let skipped = 0; if (rule) for (const [r, l, v, f] of rows) { if (v !== null || f) continue; const t = rule(l); if (t !== null && t !== '') { if (s.hidden(r) === 2) { skipped++; continue; } const e = this.entry(s, r, c, t); steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: e.e }); } }
    if (!steps.length) { ui.toast('Type one or two examples beside the data first, then press this again'); return; }
    this.run(steps); ui.toast(`${count(steps.length, 'cell')} filled like the examples${this.leftOut(skipped)}`, 'Undo', () => this.undo());
  }
  all(first) { const a = first && this.region(this.at.r, this.at.c), now = this.range; if (a && (a.r1 !== a.r2 || a.c1 !== a.c2) && !(a.r1 === now.r1 && a.r2 === now.r2 && a.c1 === now.c1 && a.c2 === now.c2) && !wholeCols(now)) this.choose(a, this.at); else this.choose({ r1: 0, c1: 0, r2: ROWS - 1, c2: COLS - 1 }, this.at); }

  // ---- the mouse ---------------------------------------------------------------------------------------------------------------------------------------------

  pointers() {
    const { grid: g } = this, el = g.scroller, xy = (e) => { const b = el.getBoundingClientRect(); return [(e.clientX - b.left) / g.zoom, (e.clientY - b.top) / g.zoom]; };
    let last = 0, was = null, turn = 0;
    this.grid.el.addEventListener('keydown', () => { last = 0; }, true); // two clicks with a key in between aren't a double click
    const handle = (x, y) => { if (this.ranges.length > 1 || this.file.readonly || this.editing || this.touch) return false; const b = g.box(this.range), n = 6; return Math.abs(x - (b.x + b.w - 1)) <= n && Math.abs(y - (b.y + b.h - 1)) <= n && this.range.r2 < ROWS - 1 && this.range.c2 < COLS - 1; };
    /** The round handle under a finger, as the corner that stays where it is and how far the finger is from the one that moves. */
    const knob = (x, y) => {
      const a = this.range; if (this.ranges.length > 1 || this.file.readonly || this.editing || a.r2 >= ROWS - 1 || a.c2 >= COLS - 1) return null;
      const b = g.box(a), l = [[b.x, b.y, a.r2, a.c2, 3], [b.x + b.w - 1, b.y + b.h - 1, a.r1, a.c1, -3]].map(([kx, ky, r, c, in2]) => ({ d: Math.hypot(x - kx, y - ky), stay: { r, c }, off: [x - kx - in2, y - ky - in2], kx, ky })).filter((k) => k.kx > g.headW - 2 && k.ky > g.headH - 2).sort((p, q) => p.d - q.d)[0];
      return l && l.d <= (x < g.headW || y < g.headH ? 10 : 22) / Math.max(1, g.zoom) && !button(x, y) ? l : null;
    };
    /** With a whole column or row selected, a finger can pull the edge of its heading. */
    const pull = (x, y) => {
      const a = this.range, b = g.box(a); if (this.ranges.length > 1 || this.file.readonly || this.editing || wholeCols(a) === wholeRows(a)) return null;
      return wholeCols(a) ? (y < g.headH && Math.abs(x - b.x - b.w) <= 20 ? ['cols', a.c2, x] : null) : x < g.headW && Math.abs(y - b.y - b.h) <= 14 ? ['rows', a.r2, y] : null;
    };
    const rim = (x, y) => { if (this.ranges.length > 1 || this.file.readonly || this.editing || this.touch) return false; const b = g.box(this.range), n = 3; return x > b.x - n && x < b.x + b.w + n && y > b.y - n && y < b.y + b.h + n && (Math.abs(x - b.x) < n || Math.abs(x - b.x - b.w) < n || Math.abs(y - b.y) < n || Math.abs(y - b.y - b.h) < n) && !wholeCols(this.range) && !wholeRows(this.range); };
    const button = (x, y) => (this.opens && !this.editing ? [this.opens] : []).concat(g.buttons || []).find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    const box = (t) => t.what === 'cell' && !this.file.readonly && Sheets.checkAt(this.sheet, t.r, t.c)?.type === 'box' && !this.sheet.cell(t.r, t.c)?.f, onBox = (t, x) => { const a = this.whole(t.r, t.c), b = g.box(a), al = styleOf(this.sheet.styleId(a.r1, a.c1)).align, m = al === 'left' ? b.x + 13 : al === 'right' ? b.x + b.w - 14 : b.x + b.w / 2; return Math.abs(x - m) < 12; };
    const onHead = (t) => !this.file.readonly && t.edge === undefined && !t.group && (t.what === 'cols' ? wholeCols(this.range) && !wholeRows(this.range) && t.c >= this.range.c1 && t.c <= this.range.c2 : t.what === 'rows' && wholeRows(this.range) && !wholeCols(this.range) && t.r >= this.range.r1 && t.r <= this.range.r2) && this.ranges.length === 1;
    const cursor = (x, y) => { const t = g.hit(x, y); return button(x, y) ? 'pointer' : handle(x, y) ? 'crosshair' : t.group ? 'pointer' : box(t) ? 'pointer' : onHead(t) ? 'grab' : t.edge !== undefined && !this.file.readonly ? (t.what === 'cols' ? 'col-resize' : 'row-resize') : t.what === 'cell' && rim(x, y) ? 'move' : t.what === 'cell' ? 'cell' : 'default'; };
    el.addEventListener('pointerdown', (e) => {
      const [x, y] = xy(e);
      this.touch = e.pointerType === 'touch';
      if (x * g.zoom >= el.clientWidth || y * g.zoom >= el.clientHeight) return;
      const t = g.hit(x, y), many = (MAC ? e.metaKey : e.ctrlKey) || this.adding === 'more', stretch = e.shiftKey || this.adding === 'stretch';
      if (this.touch) {
        lift(); if (!e.isPrimary) return; // the second finger
        const p = pull(x, y), k = !p && knob(x, y); from = [x, y];
        if (p) { const A = p[0] === 'cols' ? this.sheet.C : this.sheet.R; e.preventDefault(); start({ size: p[0], p: p[1], at: p[2], was: A.sizeAt(p[1]), line: p[0] === 'cols' ? { x: g.colX(p[1]) + A.sizeAt(p[1]) } : { y: g.rowY(p[1]) + A.sizeAt(p[1]) } }, e); return; }
        if (k) { e.preventDefault(); start({ grow: k.stay, off: k.off, from }, e); }
        press = setTimeout(() => { this.drag = null; held = performance.now(); swallow(); openMenu(e.clientX, e.clientY); }, 520); return;
      } // the finger scrolls, a tap selects, and staying on a cell opens its menu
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
      if (b) { if (b.list) this.told?.('list'); else this.told?.('filter', b); return; }
      if (t.group) { this.fold(t.what, t.what === 'rows' ? t.r : t.c, t.group); return; }
      if (handle(x, y)) { if (twice) { this.fillDown(); return; } start({ from: { ...this.range }, fill: { ...this.range }, filling: true }, e); return; }
      if (t.edge !== undefined && !this.file.readonly) { if (twice) { this.fit(t.what, t.edge); return; } const A = t.what === 'cols' ? this.sheet.C : this.sheet.R; start({ size: t.what, p: t.edge, at: t.what === 'cols' ? x : y, was: A.sizeAt(t.edge), line: t.what === 'cols' ? { x: g.colX(t.edge) + A.sizeAt(t.edge) } : { y: g.rowY(t.edge) + A.sizeAt(t.edge) } }, e); return; }
      if (t.what === 'corner') { this.all(); return; }
      const two = this.clashAt(x, y, t);
      if (two) { this.pick(two.r1, two.c1); this.told?.('clash', two); return; }
      if (t.what === 'cell') {
        if (!stretch && !many && box(t) && onBox(t, x)) { this.pick(t.r, t.c, { see: false }); this.tick(); last = 0; return; }
        if (twice) { this.begin(); return; }
        if (rim(x, y) && !e.shiftKey && !many) { start({ move: { ...this.range }, grab: t, to: { ...this.range } }, e); return; }
        if (stretch) this.stretch(t.r, t.c, false); else this.pick(t.r, t.c, { add: many, see: false });
        start({ select: true }, e);
      } else if (onHead(t) && !stretch && !many) { start({ carry: t.what, area: { ...this.range }, t, line: null }, e); el.style.cursor = this.cursorIs = 'grabbing'; } else { this.pickAt(t, stretch, many); start({ heads: t.what }, e); }
    });
    let press = 0, from = null, held = -1e9;
    // The finger is still down when the menu comes, and lifting it isn't a tap on what lies under it.
    const swallow = () => { const stop = (e) => { e.stopPropagation(); e.preventDefault(); }, end = () => { removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true); setTimeout(() => { removeEventListener('click', stop, true); held = -1e9; }, 60); }; addEventListener('click', stop, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true); };
    const lift = () => { clearTimeout(press); press = 0; };
    const openMenu = (cx, cy) => { const b = el.getBoundingClientRect(), t = g.hit((cx - b.left) / g.zoom, (cy - b.top) / g.zoom); if (this.editing && !this.commit()) return; if (!this.has(t)) this.pickAt(t); this.told?.('menu', { x: cx, y: cy, what: t.what }); };
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, lift);
    el.addEventListener('scroll', lift, { passive: true });
    el.addEventListener('pointermove', (e) => { if (press) { const p = xy(e); if (Math.abs(p[0] - from[0]) + Math.abs(p[1] - from[1]) > 9) lift(); } });
    const start = (d, e) => { this.drag = d; d.xy = xy(e); el.setPointerCapture?.(e.pointerId); g.ask(); };
    const drag = () => {
      const d = this.drag;
      if (!d) return;
      let [x, y] = d.xy; const W = g.w, H = g.h;
      if (d.grow) { if (!d.far && Math.hypot(x - d.from[0], y - d.from[1]) < 7) return; d.far = true; x -= d.off[0]; y -= d.off[1]; }
      // Near the edge the sheet comes along.
      const speed = (v, a, b) => (v < a ? Math.max(-40, (v - a) / 3) : v > b ? Math.min(40, (v - b) / 3) : 0), [fy, fx] = g.frozen(), dx = d.heads === 'rows' || d.carry === 'rows' ? 0 : speed(x, g.headW + (g.x > 0 ? fx : 0), W - 4), dy = d.heads === 'cols' || d.carry === 'cols' ? 0 : speed(y, g.headH + (g.y > 0 ? fy : 0), H - 4);
      if (!d.size && (dx || dy)) { g.scrollBy(dx, dy); if (!turn) { const again = () => { turn = 0; if (this.drag === d) drag(); }; turn = requestAnimationFrame(again); } }
      const r = g.rowAt(Math.max(g.headH, Math.min(H - 2, y))), c = g.colAt(Math.max(g.headW, Math.min(W - 2, x)));
      if (d.point) { this.point(d.whole === 'cols' ? { r: 0, c: d.point.c } : d.point, d.whole === 'cols' ? { r: 0, c } : d.whole === 'rows' ? { r, c: 0 } : { r, c }, d.whole); return; }
      if (d.grow) { const a = this.grown(area(d.grow, { r, c })), now = this.range; if (a.r1 !== now.r1 || a.c1 !== now.c1 || a.r2 !== now.r2 || a.c2 !== now.c2) this.choose(a, inArea(a, this.at.r, this.at.c) ? this.at : undefined); return; }
      if (d.select) { if (this.end.r !== r || this.end.c !== c) this.stretch(r, c, false); return; }
      if (d.heads) { this.end = d.heads === 'cols' ? { r: ROWS - 1, c } : { r, c: COLS - 1 }; const a = area(d.heads === 'cols' ? { r: 0, c: this.at.c } : { r: this.at.r, c: 0 }, this.end); this.ranges[this.ranges.length - 1] = a; this.chosen(); return; }
      if (d.size) { const v = Math.max(d.size === 'cols' ? 16 : 14, Math.min(1500, d.was + (d.size === 'cols' ? x : y) - d.at)); d.now = Math.round(v); const edge = d.size === 'cols' ? g.colX(d.p) : g.rowY(d.p); d.line = d.size === 'cols' ? { x: edge + v } : { y: edge + v }; g.ask(); return; }
      if (d.carry) { const cols = d.carry === 'cols', p = cols ? c : r, A = cols ? this.sheet.C : this.sheet.R, at = cols ? g.colX(p) : g.rowY(p), after = (cols ? x : y) > at + A.sizeAt(p) / 2, a = d.area; if (d.to === undefined && Math.abs(cols ? x - d.first?.[0] : y - d.first?.[1]) < 5) return; d.first ??= [x, y]; d.to = p + (after ? 1 : 0); const [p1, p2] = cols ? [a.c1, a.c2] : [a.r1, a.r2]; d.line = d.to >= p1 && d.to <= p2 + 1 ? null : cols ? { x: g.colX(d.to) } : { y: g.rowY(d.to) }; g.ask(); return; }
      if (d.filling) { const a = d.from, down = r > a.r2 ? r - a.r2 : r < a.r1 ? r - a.r1 : 0, side = c > a.c2 ? c - a.c2 : c < a.c1 ? c - a.c1 : 0, rows = Math.abs(down) * 24 >= Math.abs(side) * 60; d.fill = rows ? { ...a, r1: Math.min(a.r1, down < 0 ? r : a.r1), r2: Math.max(a.r2, down > 0 ? r : a.r2) } : { ...a, c1: Math.min(a.c1, side < 0 ? c : a.c1), c2: Math.max(a.c2, side > 0 ? c : a.c2) }; const k = areaName(d.fill) + !!d.ctrl; if (d.key !== k) { d.key = k; d.ghost = this.ghost(d.from, d.fill, d.ctrl); this.told?.('filling', { x, y }); } g.ask(); return; }
      if (d.move && this.sheet.R.filtered.size) { const a = d.move, n = this.rowsOf(a.r1, a.r2).length, dc = Math.max(-a.c1, Math.min(COLS - 1 - a.c2, c - d.grab.c)); let r1 = r; for (let k = this.rowsOf(a.r1, d.grab.r).length - 1; k > 0 && r1 > 0; k--) do r1--; while (r1 > 0 && this.sheet.hidden(r1) === 2); const l = this.rowsFrom(r1, n); if (l.length === n) d.to = { r1: l[0], r2: l[n - 1], c1: a.c1 + dc, c2: a.c2 + dc }; g.ask(); return; }
      if (d.move) { const a = d.move, dr = Math.max(-a.r1, Math.min(ROWS - 1 - a.r2, r - d.grab.r)), dc = Math.max(-a.c1, Math.min(COLS - 1 - a.c2, c - d.grab.c)); d.to = { r1: a.r1 + dr, r2: a.r2 + dr, c1: a.c1 + dc, c2: a.c2 + dc }; g.ask(); }
    };
    el.addEventListener('pointermove', (e) => { const p = xy(e); if (this.drag) { if (Math.abs(p[0] - this.drag.xy[0]) + Math.abs(p[1] - this.drag.xy[1]) > 2) last = 0; this.drag.xy = p; this.drag.ctrl = MAC ? e.metaKey : e.ctrlKey; drag(); return; } if (e.pointerType === 'mouse') { const k = p[0] * g.zoom < el.clientWidth && p[1] * g.zoom < el.clientHeight ? cursor(...p) : 'default'; if (this.cursorIs !== k) el.style.cursor = this.cursorIs = k; this.told?.('hover', p); } });
    const drop = (e, no) => {
      const d = this.drag;
      if (!d) return;
      if (!no) { d.xy = xy(e); drag(); }
      this.drag = null;
      if (d.grow && !d.far && !no) { if (press || performance.now() - held > 1500) tap(...d.from, e.timeStamp); return; } // only touched
      const ctrl = MAC ? e.metaKey : e.ctrlKey;
      if (!no) {
        if (d.carry) { if (d.line) this.carry(d.carry, d.area, d.to); else if (d.to === undefined) this.pickAt(d.t); el.style.cursor = this.cursorIs = 'default'; } else if (d.size && d.now !== undefined && d.now !== d.was) this.resize(d.size, d.p, d.now);
        else if (d.filling && areaName(d.fill) !== areaName(d.from)) this.fill(d.from, d.fill, ctrl), this.told?.('filled', { from: d.from, to: d.fill, ctrl });
        else if (d.move && areaName(d.to) !== areaName(d.move)) { const s = this.sheet, rows = this.rowsOf(d.move.r1, d.move.r2), ok = ctrl ? this.pasteOwn({ sheet: s.id, area: d.move, rows: rows.length === d.move.r2 - d.move.r1 + 1 ? null : rows }, d.to.r1, d.to.c1, {}) : this.move(s, d.move, s, d.to.r1, d.to.c1, rows, this.rowsFrom(d.to.r1, rows.length)); if (ok) this.choose(d.to); }
      }
      g.ask(); this.told?.('selection');
    };
    el.addEventListener('pointerup', (e) => drop(e)); el.addEventListener('pointercancel', (e) => drop(e, true));
    el.addEventListener('pointerleave', () => this.told?.('hover', null));
    el.addEventListener('touchstart', (e) => { if (this.drag && e.cancelable) e.preventDefault(); }, { passive: false }); // pulling the handle doesn't scroll
    // A finger: one tap selects, and one more on the same cell opens it.
    el.addEventListener('click', (e) => {
      if (!this.touch || performance.now() - held < 1500) return;
      tap(...xy(e), e.timeStamp);
    });
    const tap = (x, y, stamp) => {
      const t = g.hit(x, y), b = button(x, y);
      if (b) { if (b.list) this.told?.('list'); else this.told?.('filter', b); return; }
      if (t.group) { this.fold(t.what, t.what === 'rows' ? t.r : t.c, t.group); return; }
      if (box(t) && onBox(t, x) && !this.editing) { this.pick(t.r, t.c, { see: false }); this.tick(); return; }
      const two = !this.editing && this.clashAt(x, y, t);
      if (two) { this.pick(two.r1, two.c1); this.told?.('clash', two); return; }
      if (this.editing) { if (this.points() && t.what === 'cell') { this.point({ r: t.r, c: t.c }, { r: t.r, c: t.c }); return; } if (!this.commit()) return; }
      const m = this.whole(this.at.r, this.at.c), a = this.range, alone = this.ranges.length === 1 && a.r1 === m.r1 && a.r2 === m.r2 && a.c1 === m.c1 && a.c2 === m.c2; // more than one is selected, and then this cell alone
      if (t.what === 'cell' && alone && t.r === this.at.r && t.c === this.at.c && stamp - last > 250) this.begin(); else { if (Hand.on) this.cell.focus(); if (t.what === 'corner') this.all(); else this.pickAt(t); }
      last = stamp;
    };
    // Two fingers make the cells larger or smaller, and move them.
    let two = null;
    const mid = (e) => { const [a, b] = e.touches, o = el.getBoundingClientRect(); return { d: Math.max(20, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), x: (a.clientX + b.clientX) / 2 - o.left, y: (a.clientY + b.clientY) / 2 - o.top }; };
    el.addEventListener('touchstart', (e) => { two = null; if (e.touches.length !== 2 || !e.cancelable) return; e.preventDefault(); lift(); this.drag = null; two = { ...mid(e), z: g.zoom }; two.from = two.d; }, { passive: false });
    el.addEventListener('touchmove', (e) => { if (!two || e.touches.length !== 2) return; const m = mid(e); g.scrollBy((two.x - m.x) / g.zoom, (two.y - m.y) / g.zoom); g.setZoom(two.z * m.d / two.from, [m.x / g.zoom, m.y / g.zoom]); Object.assign(two, m); }, { passive: true });
    for (const n of ['touchend', 'touchcancel']) el.addEventListener(n, () => { two = null; });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); lift(); if (performance.now() - held > 1500) { if (this.touch) { held = performance.now(); swallow(); } openMenu(e.clientX, e.clientY); } });
    el.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); g.setZoom(g.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 400), xy(e)); }, { passive: false });
    // Over a chart or the open cell the wheel moves the sheet too.
    g.layer.addEventListener('wheel', (e) => { if (e.ctrlKey || (e.target === this.cell.box && this.cell.box.scrollHeight > this.cell.box.clientHeight + 2)) return; e.preventDefault(); const k = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? g.h : 1; g.scrollBy(e.deltaX * k / g.zoom, e.deltaY * k / g.zoom); }, { passive: false });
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
    for (const a of this.ranges) { const b = this.trimmed(a); for (let r = s.next(b.r1); r <= b.r2; r = s.next(r + 1)) { const l = s.hidden(r) === 2 ? null : s.rows[r]?.cells; if (l) for (let c = b.c1; c <= Math.min(b.c2, l.length - 1); c++) { const x = l[c]; if (x && (x.v !== null || x.f || x.x)) steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(null, x.s, x.n) }); } } }
    if (!steps.length && this.sheet.cell(this.at.r, this.at.c)?.from) ui.toast(`This comes from the formula in ${cellName(this.sheet.cell(this.at.r, this.at.c).from.r, this.sheet.cell(this.at.r, this.at.c).from.c)}. Clear that one.`);
    this.run(steps);
  }
  /** Changes how everything selected looks. `change` may be a function of the row and column. */
  style(change, ranges = this.ranges) {
    const s = this.sheet, steps = [], done = new Set(), [uh, uw] = s.used(), veil = s.R.filtered.size ? this.veiled() : [], of = typeof change === 'function' ? change : () => change;
    const cell = (r, c) => { const k = r * COLS + c; if (done.has(k)) return; done.add(k); const x = s.cell(r, c), was = s.styleId(r, c), now = restyle(was, of(r, c)); if (now === was && x) return; steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: x && !x.empty ? (() => { const e = this.book.pack(x); return Array.isArray(e) ? Sheets.pack(e[0], now, e[2], e[3]) : Sheets.pack(e, now); })() : Sheets.pack(null, now), ...(x?.f && { f: x.f }) }); };
    // The look of a whole column would also show in the empty cells of a row that a filter hides. Then only the cells that are there get it.
    const held = (r, c) => { const x = s.cell(r, c); return !!(x && (x.s || x.v !== null || x.f)) || s.R.style.has(s.R.id(r)); };
    for (let a of ranges) {
      if (veil.length && wholeCols(a) && wholeRows(a)) a = { ...a, r2: Math.max(uh, 1) - 1 };
      if (veil.length && wholeCols(a) && typeof change !== 'function') { const rows = this.rowsOf(0, uh - 1); for (let c = a.c1; c <= a.c2; c++) { const free = veil.every((r) => held(r, c)); if (free) steps.push({ t: 'prop', s: s.id, what: 'cstyle', id: s.C.id(c), v: restyle(s.C.style.get(s.C.id(c)) || '', change) }); for (const r of rows) if (!free || (s.cell(r, c) && !s.cell(r, c).empty)) cell(r, c); if (steps.length > MANY) { ui.toast('That is too much at once. Select fewer columns.'); return; } } continue; }
      if (wholeCols(a) && typeof change !== 'function') { const last = wholeRows(a) ? Math.max(uw + 26, 100) : a.c2; for (let c = a.c1; c <= last; c++) steps.push({ t: 'prop', s: s.id, what: 'cstyle', id: s.C.id(c), v: restyle(s.C.style.get(s.C.id(c)) || '', change) }); if (wholeRows(a)) for (const [id, v] of s.R.style) steps.push({ t: 'prop', s: s.id, what: 'style', id, v: restyle(v, change) }); for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) { const l = s.rows[r]?.cells; if (l) for (let c = a.c1; c <= Math.min(last, l.length - 1); c++) if (l[c] && !l[c].empty) cell(r, c); } continue; }
      if (wholeRows(a) && typeof change !== 'function') { for (const r of this.rowsOf(a.r1, a.r2)) { steps.push({ t: 'prop', s: s.id, what: 'style', id: s.R.id(r), v: restyle(s.R.style.get(s.R.id(r)) || '', change) }); const l = s.rows[r]?.cells; if (l) for (let c = 0; c < l.length; c++) if (l[c] && !l[c].empty) cell(r, c); } continue; }
      const b = this.trimmed(a), rows = this.rowsOf(b.r1, b.r2);
      if (rows.length * (b.c2 - b.c1 + 1) > MANY) { ui.toast('That is too much at once. Select fewer cells, or whole columns.'); return; }
      for (const r of rows) for (let c = b.c1; c <= b.c2; c++) cell(r, c);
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
    const areas = this.ranges.map((a) => { const b = this.trimmed(a), l = this.rowsOf(b.r1, b.r2); return l.length ? { ...b, r1: l[0], r2: l[l.length - 1] } : null; }).filter(Boolean); // the edges are those that are seen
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
    const s = this.sheet, a = this.grown(this.trimmed(this.range)), inside = s.merged.filter((m) => m.r1 >= a.r1 && m.r2 <= a.r2 && m.c1 >= a.c1 && m.c2 <= a.c2 && this.rowsOf(m.r1, m.r2).length);
    if (inside.length) { this.run([this.mergeStep(s, s.merged.filter((m) => !inside.includes(m)))]); return; }
    if (a.r1 === a.r2 && a.c1 === a.c2) { ui.toast('Select more than one cell to merge them'); return; }
    if (a.r2 - a.r1 > 5000) { ui.toast('That is too large to be merged'); return; }
    if (s.filter && a.r1 <= s.filter.range.r2 && a.r2 >= s.filter.range.r1 && a.c1 <= s.filter.range.c2 && a.c2 >= s.filter.range.c1 && a.r1 !== a.r2) { ui.toast('Cells in a filtered table can’t be merged over several rows'); return; }
    if (this.veiled(a.r1, a.r2).length) { ui.toast('Cells can’t be merged over rows that a filter hides'); return; }
    const steps = []; let lost = 0, first = null;
    for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) { const x = s.cell(r, c); if (!x || x.empty) continue; if (x.v !== null || x.f) { if (!first) first = x; else lost++; } if (r !== a.r1 || c !== a.c1) steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: null }); }
    if (first && (first.r !== a.r1 || first.c !== a.c1)) { const e = this.book.pack(first), f = first.f && Sheets.moved(first.f, { s: s.id, r: first.r, c: first.c }, { s: s.id, r: a.r1, c: a.c1 }, '', a, s.id, 0, 0, this.book.formulas); steps.push({ t: 'cell', s: s.id, r: s.R.id(a.r1), c: s.C.id(a.c1), e: f ? Sheets.pack(Sheets.encode(f, s.id, a.r1, a.c1, this.book.places), first.s, first.n) : e, ...(f && { f }) }); }
    this.run([...steps, this.mergeStep(s, [...s.merged, a])], { after: () => this.choose(a) });
    if (lost) ui.toast(`Only the first value was kept, and ${count(lost, 'other one')} ${lost === 1 ? 'is' : 'are'} gone`, 'Undo', () => this.undo());
  }

  // ---- rows and columns --------------------------------------------------------------------------------------------------------------------------------------------------

  /** Puts in as many rows or columns as are selected, before or after them. */
  insert(axis, after = false, n) {
    const s = this.sheet, rows = axis === 'rows', A = rows ? s.R : s.C, a = this.range, seen = rows ? this.rowsOf(a.r1, a.r2) : [], p1 = rows ? seen[0] ?? a.r1 : a.c1, p2 = rows ? seen[seen.length - 1] ?? a.r2 : a.c2;
    n ??= rows ? seen.length || 1 : p2 - p1 + 1;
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
    if (!list.length) return;
    if (list.length >= A.most) { ui.toast(`A sheet needs at least one ${rows ? 'row' : 'column'}`); return; }
    const first = list[0];
    this.run([{ t: 'remove', s: s.id, axis, ids: list.map((p) => A.id(p)) }], { after: () => this.choose(rows ? { r1: first, r2: first, c1: 0, c2: COLS - 1 } : { c1: first, c2: first, r1: 0, r2: ROWS - 1 }) });
  }
  hide(axis, on) {
    const s = this.sheet, A = axis === 'rows' ? s.R : s.C, what = axis === 'rows' ? 'hidden' : 'chidden', list = on ? this.lines(axis) : [];
    if (!on) for (const a of this.ranges) { const p = axis === 'rows' ? [a.r1, a.r2] : [a.c1, a.c2]; for (const id of A.hidden) { const q = A.pos(id); if (q >= p[0] - 1 && q <= p[1] + 1) list.push(q); } for (const d of [-1, 1]) for (let q = p[d < 0 ? 0 : 1] + d; q >= 0 && q < A.most && A.hidden.has(A.id(q)); q += d) list.push(q); }
    if (list.length > 100000 || (on && list.length >= A.most)) { ui.toast('That is too much to hide'); return; }
    if (!list.length) return;
    this.run([...new Set(list)].filter((p) => axis !== 'rows' || s.hidden(p) !== 2).map((p) => ({ t: 'prop', s: s.id, what, id: A.id(p), v: on })));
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
    const a = this.trimmed(this.range), s = this.sheet, steps = [], rows = this.rowsOf(a.r1, a.r2);
    let { c1 } = a;
    if (way === 'down') { if (rows.length === 1) { let r = rows[0] - 1; while (r >= 0 && s.hidden(r) === 2) r--; if (r < 0) return; rows.unshift(r); } } else if (a.c1 === a.c2) { if (!c1) return; c1--; }
    if (rows.length * (a.c2 - c1 + 1) > MANY) { ui.toast('That is too much at once'); return; }
    for (const r of rows) for (let c = c1; c <= a.c2; c++) if (way === 'down' ? r > rows[0] : c > c1) steps.push(this.copied(way === 'down' ? s.cell(rows[0], c) : s.cell(r, c1), s, r, c));
    this.run(steps);
  }
  /** Fills down as far as the column next to it goes. */
  fillDown() {
    const s = this.sheet, a = this.trimmed(this.range), full = (r, c) => c >= 0 && (s.cell(r, c)?.val ?? null) !== null;
    let r = a.r2;
    for (const c of [a.c1 - 1, a.c2 + 1]) if (r === a.r2) { while (r + 1 < ROWS && (full(r + 1, c) || s.hidden(r + 1) === 2)) r++; while (r > a.r2 && s.hidden(r) === 2) r--; }
    if (r > a.r2) this.fill(a, { ...a, r2: r });
  }
  /** What filling goes from and to: `src` are the rows (or columns) that are there, `put` says for each new one which it is in the series,
   *  and `across` are the columns (or rows) it is done in. */
  filling(from, to) {
    const down = to.c1 === from.c1 && to.c2 === from.c2, cols = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i), l = down ? (a, b) => this.rowsOf(a, b) : cols, [a1, a2, b1, b2] = down ? [from.r1, from.r2, to.r1, to.r2] : [from.c1, from.c2, to.c1, to.c2], back = b1 < a1, src = l(a1, a2);
    return { down, src, put: src.length ? new Map((back ? l(b1, a1 - 1).reverse() : l(a2 + 1, b2)).map((p, i) => [p, back ? -1 - i : src.length + i])) : new Map(), across: down ? cols(from.c1, from.c2) : this.rowsOf(from.r1, from.r2) };
  }
  /** Goes on with what is in `from` until all of `to` is filled. With Ctrl one number is counted up, and several are repeated. */
  fill(from, to, ctrl) {
    const s = this.sheet, { down, src: own, put, across } = this.filling(from, to), n = own.length, steps = [];
    if (!n) return false;
    if (across.length * put.size > MANY) { ui.toast('That is too much at once'); return; }
    if (s.merged.some((m) => m.r1 <= to.r2 && m.r2 >= to.r1 && m.c1 <= to.c2 && m.c2 >= to.c1)) { ui.toast('Merged cells are in the way'); return; }
    for (const k of across) {
      const cells = own.map((p) => (down ? s.cell(p, k) : s.cell(k, p))), next = Sheets.series(cells.map((x) => (x && !x.f && !x.from ? { v: x.v, date: Sheets.isDate(styleOf(x.s).format) } : null)), ctrl);
      for (const [p, j] of put) {
        const src = cells[((j % n) + n) % n], [r, c] = down ? [p, k] : [k, p], v = next(j);
        steps.push(v === undefined ? this.copied(src, s, r, c) : { t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(packed(v), src.s) });
      }
    }
    steps.push(...this.along(s, [{ ...from, r: down ? to.r1 : from.r1 }], s, down ? from.c1 : to.c1, down ? { high: to.r2 - to.r1 + 1 } : { wide: to.c2 - to.c1 + 1 }));
    return this.run(steps, { after: () => this.choose(to, this.at) });
  }
  /** What fill would put into a cell, as [text, style, whether it goes to the right], to show it before the button is let go. */
  ghost(from, to, ctrl) {
    const s = this.sheet, { down, src, put } = this.filling(from, to), plans = new Map(), n = src.length;
    return (r, c) => {
      const k = down ? c : r, j = put.get(down ? r : c); if (j === undefined) return null; let p = plans.get(k);
      if (!p) { const cells = src.map((q) => (down ? s.cell(q, k) : s.cell(k, q))); plans.set(k, (p = { cells, next: Sheets.series(cells.map((x) => (x && !x.f && !x.from ? { v: x.v, date: Sheets.isDate(styleOf(x.s).format) } : null)), ctrl) })); }
      const x = p.cells[((j % n) + n) % n], v = p.next(j); if (!x) return null;
      if (x.f) return x.f.wrong ? null : [Sheets.textOf(Sheets.fit(x.f, r, c), r, c, this.book.sheetName), x.s, false];
      const y = v === undefined ? x.v : v; return y === null ? null : [Sheets.show(y, styleOf(x.s).format).text, x.s, typeof y === 'number'];
    };
  }
  /** Steps that let the rules and lists of some cells hold for their copies too. `parts` are areas of the same columns, each with the row `r`
   *  where its copy begins. The copy may go on for `high` rows or `wide` columns. With `move` they go along with the cells. */
  along(from, parts, to, c, { high = 0, wide = 0, move = false } = {}) {
    if (!parts.length) return [];
    const steps = [], dc = c - parts[0].c1, cut = (x, a) => { const q = { r1: Math.max(x.r1, a.r1), c1: Math.max(x.c1, a.c1), r2: Math.min(x.r2, a.r2), c2: Math.min(x.c2, a.c2) }; return q.r1 <= q.r2 && q.c1 <= q.c2 ? q : null; }, far = (x, a) => ({ r1: x.r1 + a.r - a.r1, c1: x.c1 + dc, r2: x.r2 + a.r - a.r1, c2: x.c2 + dc }), same = (x, y) => x.r1 === y.r1 && x.c1 === y.c1 && x.r2 === y.r2 && x.c2 === y.c2;
    if (parts.length <= 200) for (const kind of ['rules', 'checks']) for (const [id, x] of from.things[kind]) { // more pieces would be too many below too
      let more = x.on.flatMap((o) => parts.map((a) => { const p = cut(o, a); if (!p) return null; const q = far(p, a); if (high && p.r1 === a.r1 && p.r2 === a.r2) q.r2 = a.r + high - 1; if (wide && p.c1 === a.c1 && p.c2 === a.c2) q.c2 = c + wide - 1; return q; })).filter(Boolean); if (!more.length) continue;
      if (!move) more = more.flatMap((q) => this.pieces(q, to));
      const on = move ? x.on.flatMap((o) => Sheets.without(o, parts)) : x.on.slice();
      if (from !== to) { if (move) steps.push(on.length ? this.thingOn(from, kind, id, x, on) : this.thingStep(from, kind, id, null)); if (Object.keys(x.f).length) continue; const v = this.thingOn(to, kind, Sheets.tag(), x, more); steps.push(v); continue; }
      more = more.flatMap((q) => Sheets.without(q, on)); if (!more.length && !move) continue;
      for (const q of more) { const near = on.find((o) => (o.c1 === q.c1 && o.c2 === q.c2 && (o.r2 + 1 === q.r1 || q.r2 + 1 === o.r1)) || (o.r1 === q.r1 && o.r2 === q.r2 && (o.c2 + 1 === q.c1 || q.c2 + 1 === o.c1))); if (near) on[on.indexOf(near)] = { r1: Math.min(near.r1, q.r1), c1: Math.min(near.c1, q.c1), r2: Math.max(near.r2, q.r2), c2: Math.max(near.c2, q.c2) }; else on.push(q); }
      if (on.length > 200 || (on.length === x.on.length && on.every((o, i) => same(o, x.on[i])))) continue;
      steps.push(on.length ? this.thingOn(from, kind, id, x, on) : this.thingStep(from, kind, id, null));
    }
    if (move) for (const kind of ['tables', 'guards']) for (const [id, x] of from.things[kind]) { const l = x.on.map((o) => { const a = parts.find((q) => { const p = cut(o, q); return p && same(p, o); }); return a && far(o, a); }); if (!l.length || !l.every(Boolean)) continue; if (from !== to) steps.push(this.thingStep(from, kind, id, null)); steps.push(this.thingOn(to, kind, id, x, l)); }
    if (move) for (const [id, x] of from.things.talks) { const [k, i] = x.cell.split(',').map((t, n) => Sheets.readName(t, n ? ROWS : COLS)), p = from.R.pos(i), q = from.C.pos(k), a = p < 0 || q < 0 ? null : parts.find((o) => inArea(o, p, q)); if (!a) continue; if (from !== to) steps.push(this.thingStep(from, 'talks', id, null)); steps.push(this.thingStep(to, 'talks', id, { ...x, cell: this.cellId(to, p + a.r - a.r1, q + dc) })); }
    return steps;
  }
  cellId(s, r, c) { return `${s.C.id(c)},${s.R.id(r)}`; }
  /** A thing with other areas. Its formulas are seen from the first cell, so they are written anew. */
  thingOn(s, kind, id, x, on, more) { const v = { ...this.book.writeThing(s, { ...x, on, src: {} }), ...more }; for (const k in v) if (v[k] === undefined || v[k] === null) delete v[k]; return this.thingStep(s, kind, id, v); }
  /** Moves cells. Every formula that used them uses them where they are now. If some rows of `a` stay, `src` names those that go and `dst`
   *  where each of them comes to, both from top to bottom. */
  move(from, a, to, r, c, src = Array.from({ length: a.r2 - a.r1 + 1 }, (_, i) => a.r1 + i), dst = src.map((_, i) => r + i)) {
    const dc = c - a.c1, b = { c1: c, c2: c + a.c2 - a.c1 }, { book } = this, done = new Map(), key = (s, i, k) => `${s.id}!${i},${k}`;
    if (!src.length) return false;
    if (src.length * (a.c2 - a.c1 + 1) > MANY) { ui.toast('That is too much at once'); return false; }
    if (dst.length < src.length || dst[dst.length - 1] >= ROWS || b.c2 >= COLS) { ui.toast('There is no room for it there'); return false; }
    // Which of the rows one is, and pieces that stay together. Rows from one to another are now where the first and the last of them are, if all of them went.
    const nth = new Map(src.map((p, i) => [p, i])), into = new Set(dst), parts = []; src.forEach((p, i) => { const l = parts[parts.length - 1]; if (l && p === l.r2 + 1 && dst[i] === dst[i - 1] + 1) l.r2 = p; else parts.push({ r1: p, r2: p, c1: a.c1, c2: a.c2, r: dst[i] }); });
    const now = (r1, r2) => { const i = nth.get(r1), k = nth.get(r2); return i === undefined || k === undefined || k - i !== r2 - r1 ? null : [dst[i], dst[k]]; }, went = (x) => (x.c1 >= a.c1 && x.c2 <= a.c2 ? now(x.r1, x.r2) : null);
    const rows = (m) => Array.from({ length: m.r2 - m.r1 + 1 }, (_, i) => m.r1 + i), cuts = (m, x, set) => m.c1 <= x.c2 && m.c2 >= x.c1 && rows(m).some((p) => set.has(p)), inside = (m, x, set) => m.c1 >= x.c1 && m.c2 <= x.c2 && rows(m).every((p) => set.has(p)), goes = (m) => { const l = went(m); return !!l && l[1] - l[0] === m.r2 - m.r1; };
    if (from.merged.some((m) => cuts(m, a, nth) && !goes(m)) || to.merged.some((m) => cuts(m, b, into) && !inside(m, b, into) && !(from === to && goes(m)))) { ui.toast('Merged cells are in the way'); return false; }
    const mapped = (f, was, is) => Sheets.moved(f, was, is, from.id, a, to.id, now, dc, book.formulas);
    const step = (s, i, k, e, f) => ({ t: 'cell', s: s.id, r: s.R.id(i), c: s.C.id(k), e, ...(f && { f }) });
    for (const i of src) for (let k = a.c1; k <= a.c2; k++) { const x = from.cell(i, k); if (x && !x.empty) done.set(key(from, i, k), step(from, i, k, null)); }
    for (const [n, i] of src.entries()) for (let k = a.c1; k <= a.c2; k++) {
      const x = from.cell(i, k), i2 = dst[n], k2 = k + dc;
      if (!x || x.empty) { if (to.cell(i2, k2)) done.set(key(to, i2, k2), step(to, i2, k2, null)); continue; }
      if (x.f && !x.f.wrong) { const f = mapped(x.f, { s: from.id, r: i, c: k }, { s: to.id, r: i2, c: k2 }); done.set(key(to, i2, k2), step(to, i2, k2, Sheets.pack(Sheets.encode(f, to.id, i2, k2, book.places), x.s, x.n, x.x), f)); } else done.set(key(to, i2, k2), step(to, i2, k2, book.pack(x)));
    }
    for (const s of book.sheets) s.each((x) => { if (!x.f || x.f.wrong || done.has(key(s, x.r, x.c)) || (s === from && inArea(a, x.r, x.c) && nth.has(x.r))) return; const w = { s: s.id, r: x.r, c: x.c }, f = mapped(x.f, w, w); if (f !== x.f) done.set(key(s, x.r, x.c), step(s, x.r, x.c, Sheets.pack(Sheets.encode(f, s.id, x.r, x.c, book.places), x.s, x.n, x.x), f)); });
    const steps = [...done.values()], first = book.sheets[0].id;
    for (const [id, n] of book.names) if (n.f && !n.f.wrong) { const w = { s: first, r: 0, c: 0 }, f = mapped(n.f, w, w); if (f !== n.f) steps.push({ t: 'name', id, v: [n.name, Sheets.encode(f, first, 0, 0, book.places)] }); }
    const along = from.merged.filter(goes), gone = to.merged.filter((m) => inside(m, b, into));
    if (along.length || gone.length) {
      const moved = along.map((m) => ({ r1: now(m.r1, m.r1)[0], r2: now(m.r2, m.r2)[0], c1: m.c1 + dc, c2: m.c2 + dc }));
      if (from === to) steps.unshift(this.mergeStep(from, [])); else steps.push(this.mergeStep(from, from.merged.filter((m) => !along.includes(m))));
      steps.push(this.mergeStep(to, [...to.merged.filter((m) => !gone.includes(m) && !(from === to && along.includes(m))), ...moved]));
    }
    for (const s of book.sheets) for (const [id, v] of s.charts) if (v.range?.sheet === from && went(v.range)) steps.push({ t: 'prop', s: s.id, what: 'chart', id, v: { ...book.writeChart(s, v), range: book.rangeOut(s, { sheet: to, r1: went(v.range)[0], r2: went(v.range)[1], c1: v.range.c1 + dc, c2: v.range.c2 + dc }) } });
    steps.push(...this.along(from, parts, to, c, { move: true }));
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
    if (a.c1 === 0 && a.c2 >= uw - 1) { this.run([{ t: 'order', s: s.id, at: sorted.map((x, i) => [s.R.id(x[0]), s.R.slot(rows[i][0])]) }], { after: () => book.refilter(s) }); return; }
    if (rows.length * (a.c2 - a.c1 + 1) > MANY) { ui.toast('That is too much at once'); return; }
    const steps = [];
    sorted.forEach(([from], i) => { const to = rows[i][0]; if (from !== to) for (let c = a.c1; c <= a.c2; c++) steps.push(this.copied(s.cell(from, c), s, to, c)); });
    this.run(steps);
  }
  /** What to sort when one cell is selected: everything around it, without a row of headings. */
  sortable(c) {
    let a = this.trimmed(this.range); const s = this.sheet;
    if ((a.r1 === a.r2 && a.c1 === a.c2) || wholeCols(this.range)) { const t = this.book.filters(s).map((f) => f.range).find((q) => inArea(q, wholeCols(this.range) ? q.r1 : Math.min(this.at.r, q.r2), c)); a = t ? { r1: t.r1, r2: t.r2, c1: t.c1, c2: t.c2 } : this.region(wholeCols(this.range) ? this.topOf(c) : this.at.r, c); const head = !!t || this.heading(a); a = { ...a, r1: a.r1 + (head ? 1 : 0), head, asked: !wholeCols(this.range) || head }; }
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
      if (a.r1 === a.r2 && num(a.r2, a.c1)) { const last = num(a.r2, a.c2) || s.cell(a.r2, a.c2)?.val ? a.c2 : a.c2 - 1; if (last + 1 < COLS) add(a.r1, last + 1, { ...a, c2: last }); } else for (let k = a.c1; k <= a.c2; k++) { let last = a.r2; while (last > a.r1 && (s.cell(last, k)?.val ?? null) === null) last--; let at = last < a.r2 ? a.r2 : a.r2 + 1; let any = false; for (let i = a.r1; i <= last; i++) any ||= num(i, k); while (s.hidden(at) === 2) at++; if (any && at < ROWS) add(at, k, { r1: a.r1, r2: last, c1: k, c2: k }); }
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
    const k = Sheets.checkAt(s, r, c), t = `${one ? '' : areaName(a) + ' selected, '}${cellName(r, c)} ${x && x.val !== null ? (isErr(x.val) ? `${x.val.code}, ${x.val.say}` : Sheets.shownText(s, r, c)) : 'empty'}${x?.f ? ', formula' : ''}${x?.n ? ', has a note' : ''}${x?.x ? ', has other values' : ''}${k?.type === 'box' ? ', tick box' : k?.type === 'list' ? ', has a list, Alt and down opens it' : ''}`;
    if (t === this.said) return;
    this.said = t;
    this.cell.box.setAttribute('aria-label', t);
    clearTimeout(this.saying); this.saying = setTimeout(() => { this.live.textContent = t; }, 80);
  }
}
/** A rule that makes each result out of the texts beside it, from a few examples: parts of words, capitals and fixed texts put together. */
Sheets.byExample = function byExample(list) {
  if (!list.length || list.some(([, t]) => t.length > 200)) return null;
  const forms = [(t) => t, (t) => t.toUpperCase(), (t) => t.toLowerCase(), (t) => t.replace(/[^\s-]+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())], tokens = (t, re) => t.match(re) || [], KINDS = [/\p{L}+/gu, /\d+/g, /[\p{L}\p{N}]+/gu, /\S+/g, /[^,;|]+/g, /[^@]+/g];
  // Every way to take a piece out of one text: a word counted from the front or the back, all of it, or its first letters.
  const ways = []; for (let k = 0; k < list[0][0].length; k++) { ways.push((l) => l[k]?.trim()); for (const re of KINDS) for (const i of [0, 1, 2, 3, -1, -2, -3]) { const w = (l) => { const t = tokens(l[k] || '', re); return t[i < 0 ? t.length + i : i]?.trim(); }; ways.push(w); if (re === KINDS[0] || re === KINDS[1]) for (const n of [1, 2, 3]) { ways.push((l) => w(l)?.slice(0, n)); if (n > 1) ways.push((l) => w(l)?.slice(-n)); } } }
  const pieces = ways.flatMap((w) => forms.map((f) => (l) => { const t = w(l); return t === undefined || t === '' ? null : f(t); }));
  const first = list[0][0].map(String); let tries = 0;
  const go = (at, parts) => { // left to right through the first example, trying longer pieces first, and checking with the others
    const t = list[0][1]; if (++tries > 4000) return null;
    if (at === t.length) { const rule = (l) => { let out = ''; for (const p of parts) { if (typeof p === 'string') out += p; else { const x = p(l); if (x === null || x === undefined) return null; out += x; } } return out; }; return parts.some((p) => typeof p !== 'string') && list.every(([l, w]) => rule(l) === w) ? rule : null; }
    const seen = new Set(), hits = pieces.map((p) => [p, p(first)]).filter(([, x]) => x && t.startsWith(x, at)).sort((a, b) => b[1].length - a[1].length).filter(([p, x]) => { const k = x + '|' + list.slice(1).map(([l]) => p(l)).join('|'); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 24);
    for (const [p, x] of hits) { const r = go(at + x.length, [...parts, p]); if (r) return r; }
    const last = parts[parts.length - 1]; if (/[\p{L}\p{N}]/u.test(t[at]) && hits.length) return null;
    return go(at + 1, typeof last === 'string' ? [...parts.slice(0, -1), last + t[at]] : [...parts, t[at]]);
  };
  return go(0, []);
};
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

Object.assign(Sheets, { View, areaName, wholeRows, wholeCols, inArea, countOf: count, packedValue: packed, numberLike });
})();
