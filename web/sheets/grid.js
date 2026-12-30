// The cells on the screen. Only what is seen is drawn, on one canvas, so a million rows cost no more than thirty.
'use strict';

(() => {
const { Sheets } = globalThis;
const { ROWS, COLS, E, isErr, colName, styleOf, show } = Sheets;
const HEAD = 26, STEP = 16, LIMIT = 15e6; // some browsers can't scroll further than about 17 million pixels
const PAD = 5;
const FACE = { serif: 'Georgia, "Times New Roman", serif', mono: 'ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace' };
const REFS = 6;

class Grid {
  constructor(view) {
    this.view = view;
    this.canvas = h('canvas', { class: 'als-canvas', 'aria-hidden': 'true' });
    this.spacer = h('div', { class: 'als-spacer' });
    this.scroller = h('div', { class: 'als-scroller', tabindex: '-1' }, this.spacer);
    this.layer = h('div', { class: 'als-layer' }); // the box you type in and the charts. They move in the same moment as the drawing.
    this.el = h('div', { class: 'als-grid' }, this.canvas, this.scroller, this.layer);
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.x = 0; this.y = 0; this.w = 0; this.h = 0; this.top = 0; this.reach = [0, 0]; this.looks = new Map(); this.widths = new Map(); this.asked = 0; this.places = new Map(); this.zoom = 1;
    this.scroller.addEventListener('scroll', () => this.scrolled(), { passive: true });
    this.watch = new ResizeObserver(() => { const was = this.h; this.resize(); if (Hand.on && this.h < was && this.sheet) { const e = view.editing?.sheet === this.sheet ? view.editing : view.at; this.see(e.r, e.c); } }); // the keyboard or a panel takes some of the room
    this.watch.observe(this.el);
    this.theme = matchMedia('(prefers-color-scheme: dark)');
    this.recolour = () => { this.colours(); this.ask(); view.redraw?.(); };
    this.theme.addEventListener('change', this.recolour);
    const again = () => { this.widths.clear(); this.looks.clear(); this.ask(); }; // what was measured with another font is wrong
    document.fonts?.ready.then(again);
    Promise.all(['13px Inter', '600 13px Inter'].map((f) => document.fonts?.load(f))).then(again).catch(() => {});
  }
  end() { this.watch.disconnect(); this.theme.removeEventListener('change', this.recolour); cancelAnimationFrame(this.asked); }
  get sheet() { return this.view.sheet; }

  // ---- where things are ---------------------------------------------------------------------------------------------------------

  get headW() { const n = String(Math.min(ROWS, this.lastRow || 99) + 1).length; return Math.max(40, 16 + n * 8) + this.gutter(this.sheet.R); }
  get headH() { return HEAD + this.gutter(this.sheet.C); }
  /** Room beside the headings for the lines that show which rows belong together. */
  gutter(A) { if (!A.level.size) return 0; if (A.deepAt !== A.level || A.deepN !== this.view.book.epoch) { A.deepAt = A.level; A.deepN = this.view.book.epoch; A.deep = Math.max(...A.level.values()); } return A.deep * STEP + 4; }
  /** Where the frozen part ends, from the edge of the cells. */
  frozen() { const s = this.sheet; return [s.frozen[0] ? s.R.start(s.frozen[0]) : 0, s.frozen[1] ? s.C.start(s.frozen[1]) : 0]; }
  colX(c) { const s = this.sheet; return this.headW + s.C.start(c) - (c < s.frozen[1] ? 0 : this.x); }
  rowY(r) { const s = this.sheet; return this.headH + s.R.start(r) - (r < s.frozen[0] ? 0 : this.y); }
  colAt(px) { const s = this.sheet, d = px - this.headW, [, fx] = this.frozen(); return s.C.under(Math.max(0, d < fx ? d : d + this.x)); }
  rowAt(py) { const s = this.sheet, d = py - this.headH, [fy] = this.frozen(); return s.R.under(Math.max(0, d < fy ? d : d + this.y)); }
  /** The box around some cells, in pixels of the grid. */
  box(a) { const s = this.sheet, x = this.colX(a.c1), y = this.rowY(a.r1); return { x, y, w: this.colX(a.c2) + s.C.sizeAt(a.c2) - x, h: this.rowY(a.r2) + s.R.sizeAt(a.r2) - y }; }

  resize() {
    const w = this.scroller.clientWidth, h2 = this.scroller.clientHeight, d = Math.min(4, (devicePixelRatio || 1) * (globalThis.visualViewport?.scale || 1));
    if (!w || !h2) return;
    this.w = w / this.zoom; this.h = h2 / this.zoom;
    this.canvas.width = Math.round(w * d); this.canvas.height = Math.round(h2 * d);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h2 + 'px';
    this.extent();
    this.draw();
  }
  /** Makes everything larger or smaller. The point at `at` stays where it is. */
  setZoom(z, at) {
    z = Math.max(0.5, Math.min(3, Math.round(z * 100) / 100));
    if (z === this.zoom) return;
    const [px, py] = at || [this.headW, this.headH], [fy, fx] = this.frozen(), k = this.zoom / z, x = Math.max(0, px - this.headW), y = Math.max(0, py - this.headH);
    if (x > fx) this.x = Math.max(0, this.x + x - x * k); if (y > fy) this.y = Math.max(0, this.y + y - y * k);
    this.zoom = z; this.layer.style.transform = z === 1 ? '' : `scale(${z})`; this.layer.style.width = this.layer.style.height = `${100 / z}%`; this.layer.style.transformOrigin = '0 0';
    this.resize(); this.put(); this.draw(); this.view.told?.('zoom');
  }
  /** How far you can scroll. It is a bit more than what is filled, and grows when you get there. */
  extent() {
    const s = this.sheet;
    if (!s) return;
    const [uh, uw] = this.view.used(), H = this.h - this.headH, W = this.w - this.headW;
    const r = Math.min(ROWS, Math.max(uh + 40, this.view.at.r + 20, this.reach[0], 100)), c = Math.min(COLS, Math.max(uw + 6, this.view.at.c + 4, this.reach[1], 26));
    this.lastRow = r;
    this.total = Math.max(s.R.start(r - 1) + s.R.sizeAt(r - 1) + (r === ROWS ? 24 : 0), H + 1); this.wide = Math.max(s.C.start(c - 1) + s.C.sizeAt(c - 1) + (c === COLS ? 40 : 0), W);
    this.k = this.total > LIMIT ? (this.total - H) / (LIMIT - H) : 1;
    const z = this.zoom, ht = `${(Math.min(this.total, LIMIT) + this.headH) * z}px`, wd = `${(this.wide + this.headW) * z}px`;
    if (this.spacer.style.height !== ht || this.spacer.style.width !== wd) { this.spacer.style.height = ht; this.spacer.style.width = wd; }
    this.x = Math.min(this.x, Math.max(0, this.wide - W)); this.y = Math.min(this.y, Math.max(0, this.total - H));
  }
  scrolled() {
    const z = this.zoom, t = this.scroller.scrollTop / z, d = t - this.top, H = this.h - this.headH;
    this.top = t;
    // Where the scroll bar can't be as long as the sheet, the wheel still moves by its own pixels and only the bar goes in larger steps.
    if (this.k === 1) this.y = t; else if (Math.abs(d) < H * 1.5 && t > 0 && t < (this.scroller.scrollHeight - this.scroller.clientHeight - 1) / z) this.y = Math.max(0, Math.min(this.total - H, this.y + d)); else this.y = t * this.k;
    if (this.k !== 1) { clearTimeout(this.settle); this.settle = setTimeout(() => this.put(), 160); }
    this.x = this.scroller.scrollLeft / z;
    const s = this.sheet, r = s.R.under(this.y + H), c = s.C.under(this.x + this.w - this.headW);
    if (r > this.lastRow - 12 && this.lastRow < ROWS) { this.reach[0] = Math.min(ROWS, r + 60); this.extent(); }
    if (c > this.reach[1] - 2 && this.x + this.w - this.headW > this.wide - 200 && c < COLS - 1) { this.reach[1] = Math.min(COLS, c + 10); this.extent(); }
    this.view.scrolling?.();
    this.draw();
  }
  /** Tells the scroll bars where we are. */
  put() { const t = this.y / this.k, z = this.zoom; this.scroller.scrollTop = t * z; this.scroller.scrollLeft = this.x * z; this.top = this.scroller.scrollTop / z; if (z === 1) this.x = this.scroller.scrollLeft; if (this.k === 1 && z === 1) this.y = this.top; }
  scrollBy(dx, dy) { this.scrollTo(this.x + dx, this.y + dy); }
  scrollTo(x, y) {
    const s = this.sheet, H = this.h - this.headH, W = this.w - this.headW;
    y = Math.max(0, y); x = Math.max(0, x);
    if (y + H > this.total) { this.reach[0] = Math.max(this.reach[0], Math.min(ROWS, s.R.under(y + H) + 40)); }
    if (x + W > this.wide) { this.reach[1] = Math.max(this.reach[1], Math.min(COLS, s.C.under(x + W) + 6)); }
    this.extent();
    this.x = Math.min(x, Math.max(0, this.wide - W)); this.y = Math.min(y, Math.max(0, this.total - H));
    this.put(); this.ask();
  }
  /** Scrolls just enough to see a cell. */
  see(r, c) {
    const s = this.sheet, [fy, fx] = this.frozen(), H = this.h - this.headH, W = this.w - this.headW;
    let { x, y } = this;
    if (r >= s.frozen[0]) { const a = s.R.start(r), b = a + s.R.sizeAt(r); if (a < y + fy) y = a - fy; else if (b > y + H) y = Math.min(a - fy, b - H + 2); }
    if (c >= s.frozen[1]) { const a = s.C.start(c), b = a + s.C.sizeAt(c); if (a < x + fx) x = a - fx; else if (b > x + W) x = Math.min(a - fx, b - W + 2); }
    if (x !== this.x || y !== this.y) this.scrollTo(x, y); else this.ask();
  }
  /** What is under a point: a cell, a heading, or the edge of one. */
  hit(px, py) {
    const s = this.sheet, r = this.rowAt(py), c = this.colAt(px), near = 4, gw = this.gutter(s.R), gh = this.gutter(s.C);
    if (px < this.headW && py < this.headH) return { what: 'corner' };
    if (px < gw) return { what: 'rows', r, group: Math.floor((px - 2) / STEP) + 1 };
    if (py < gh) return { what: 'cols', c, group: Math.floor((py - 2) / STEP) + 1 };
    if (py < this.headH) { const x = this.colX(c), w = s.C.sizeAt(c); if (px > x + w - near) return { what: 'cols', c, edge: c }; if (px < x + near && c > 0) { let k = c - 1; while (k > 0 && !s.C.sizeAt(k)) k--; return { what: 'cols', c, edge: k }; } return { what: 'cols', c }; }
    if (px < this.headW) { const y = this.rowY(r), w = s.R.sizeAt(r); if (py > y + w - near) return { what: 'rows', r, edge: r }; if (py < y + near && r > 0) { let k = r - 1; while (k > 0 && !s.R.sizeAt(k)) k--; return { what: 'rows', r, edge: k }; } return { what: 'rows', r }; }
    return { what: 'cell', r, c };
  }

  // ---- how things look ---------------------------------------------------------------------------------------------------------------

  colours() {
    const probe = h('i'); this.el.append(probe);
    const get = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
    this.col = { main: get('var(--main)'), side: get('var(--side)'), on: get('var(--on)'), ink: get('var(--ink)'), mid: get('var(--mid)'), dim: get('var(--dim)'), line: get('var(--line)'), red: get('var(--red)'), accent: get('var(--accent)'), soft: get('var(--als-soft)'), refs: Array.from({ length: REFS }, (_, i) => get(`var(--als-r${i})`)), grid: get('var(--als-line)'), wash: get('var(--als-wash)') };
    probe.remove();
    const [r, g, b] = (this.col.main.match(/[\d.]+/g) || [255, 255, 255]).map(Number);
    this.dark = r + g + b < 380;
    document.documentElement.classList.toggle('als-dark', this.dark);
    this.looks.clear();
  }
  paint(c, area) { return this.dark ? Sheets.ui.dark(c, area) : c; }
  /** A style, ready to draw with. */
  look(id) {
    let l = this.looks.get(id);
    if (l) return l;
    const s = styleOf(id), px = s.size ? Math.round(s.size * 4 / 3) : 13;
    l = { s, px, font: `${s.italic ? 'italic ' : ''}${s.bold ? '600 ' : ''}${px}px ${FACE[s.font] || 'Inter, system-ui, sans-serif'}`, color: s.color ? this.paint(s.color) : null, fill: s.fill ? this.paint(s.fill, true) : null, line: Math.round(px * 1.35), edges: s.top || s.right || s.bottom || s.left ? s : null, indent: (s.indent || 0) * 12, turn: s.rotate ? (-s.rotate * Math.PI) / 180 : 0 };
    this.looks.set(id, l);
    return l;
  }
  /** How a cell looks with everything that lies over it: [look, what the rules add]. */
  dressed(r, c) {
    const s = this.sheet, id = s.styleId(r, c), { view } = this;
    if (!s.things.tables.size && !s.things.rules.size) return [this.look(id), null];
    const store = this.paper ? 'paper' : 'looks'; let m = s.kept?.m.get(store);
    const key = r * COLS + c, was = m?.get(key);
    if (was && was[2] === id && s.kept.epoch === view.book.epoch && s.kept.things === s.thingsAt) return was;
    if (view.busy && was) return was; // the colours wait until everything is worked out
    const o = Sheets.over(view.book, s, r, c), out = [this.look(o ? Sheets.styleId({ ...o.table, ...styleOf(id), ...o.rule?.look }) : id), o?.rule || null, id];
    if (s.kept?.epoch === view.book.epoch) { m = s.kept.m.get(store); if (!m) s.kept.m.set(store, (m = new Map())); if (m.size > 60000) m.clear(); m.set(key, out); }
    return out;
  }
  width(text, font) {
    let m = this.widths.get(font);
    if (!m) this.widths.set(font, (m = new Map()));
    let w = m.get(text);
    if (w === undefined) { if (m.size > 30000) m.clear(); this.pen(font); m.set(text, (w = this.ctx.measureText(text).width)); }
    return w;
  }
  pen(font) { if (this.font !== font) { this.ctx.font = font; this.font = font; } }
  /** A long text in lines that fit. */
  lines(text, font, w) {
    const out = [];
    for (const part of text.split('\n')) {
      if (this.width(part, font) <= w) { out.push(part); continue; }
      let line = '';
      for (const word of part.match(/\s+|[^\s-]+-?|-/g) || []) {
        if (this.width(line + word, font) <= w || (!line && word.length === 1)) { line += word; continue; }
        if (/^\s+$/.test(word)) { out.push(line); line = ''; continue; }
        if (line) { out.push(line.trimEnd()); line = ''; }
        let rest = word;
        while (this.width(rest, font) > w && rest.length > 1) { let n = 1; while (n < rest.length && this.width(rest.slice(0, n + 1), font) <= w) n++; out.push(rest.slice(0, n)); rest = rest.slice(n); }
        line = rest;
      }
      out.push(line);
      if (out.length > 2000) break;
    }
    return out;
  }
  /** What a cell shows, for a width in pixels. It is kept with the cell until something changes. */
  shown(x, l, w) {
    const v = x.val, k = x.look;
    if (k && k.v === v && k.l === l && k.w === w) return k;
    let text, colour = null, right = false, centre = false, fill = null;
    if (v instanceof Sheets.Spark) text = '';
    else if (typeof v === 'number') {
      right = true;
      const code = l.s.format, one = this.width('0', l.font), room = Math.max(1, Math.floor((w - 2 * PAD + 2) / one)), o = show(v, code, code ? undefined : Math.min(room, 11));
      text = o.text; colour = o.colour; fill = o.fill;
      if (o.full || (this.width(text, l.font) > w - PAD - 1 && !fill)) text = '#'.repeat(Math.max(1, Math.floor((w - 2 * PAD) / this.width('#', l.font))));
    } else if (typeof v === 'boolean') { text = v ? 'TRUE' : 'FALSE'; centre = true; } else if (isErr(v)) { text = v.code; centre = true; } else { const f = l.s.format; if (f && f !== '@' && f !== 'General') { const o = show(v, f); text = o.text; colour = o.colour; } else text = v; }
    const wrap = (l.s.wrap || (typeof v === 'string' && v.includes('\n'))) && typeof v === 'string';
    const o = { v, l, w, text, colour, right, centre, fill, lines: null, tw: 0 };
    if (wrap) o.lines = this.lines(text, l.font, Math.max(8, w - 2 * PAD - l.indent)); else o.tw = this.width(text.length > 1200 ? (o.text = text.slice(0, 1200)) : text, l.font);
    x.look = o;
    return o;
  }
  /** How high a row has to be for what is in it. */
  fits(r) {
    const s = this.sheet, row = s.rows[r]; let most = 24;
    if (row) for (const x of row.cells) { if (!x || x.val === null) continue; const l = this.look(s.styleId(r, x.c)), m = s.mergedAt(r, x.c); if (l.turn && !m) { const o = this.shown(x, l, 1e4); most = Math.max(most, Math.abs(Math.sin(l.turn)) * o.tw + Math.abs(Math.cos(l.turn)) * l.line + 8); continue; } if (m && m.r1 !== m.r2) continue; const w = m ? this.box(m).w : s.C.sizeAt(x.c); if (!w) continue; const o = this.shown(x, l, w); most = Math.max(most, (o.lines ? o.lines.length : 1) * l.line + 6); }
    return Math.min(800, most);
  }
  /** How wide a column has to be. */
  fitsCol(c) {
    const s = this.sheet; let most = 0, n = 0;
    for (let r = 0; r < s.rows.length && n < 20000; r++) { const x = s.rows[r]?.cells[c]; if (!x || x.val === null || s.mergedAt(r, c)) continue; n++; const l = this.look(s.styleId(r, c)), v = x.val, t = typeof v === 'number' ? show(v, l.s.format).text : typeof v === 'string' ? (l.s.format ? show(v, l.s.format).text : v) : isErr(v) ? v.code : v ? 'TRUE' : 'FALSE'; for (const p of t.slice(0, 1000).split('\n')) most = Math.max(most, this.width(p, l.font) + l.indent); if (this.view.book.filters(s).some((f) => r === f.range.r1 && c >= f.range.c1 && c <= f.range.c2)) most += 22; }
    return most ? Math.max(24, Math.min(700, Math.ceil(most) + 2 * PAD + 2)) : 100;
  }

  // ---- drawing --------------------------------------------------------------------------------------------------------------------------

  ask() { if (!this.asked) this.asked = requestAnimationFrame(() => { this.asked = 0; this.draw(); }); }
  draw() {
    const { ctx, sheet: s } = this;
    if (!s || !this.w) return;
    if (!this.col) this.colours();
    if (this.asked) { cancelAnimationFrame(this.asked); this.asked = 0; }
    const d = this.canvas.width / this.w, c = this.col, W = this.w, H = this.h, hw = this.headW, HEAD = this.headH, [fy, fx] = this.frozen();
    this.d = d; this.filters = this.view.book.filters(s).map((f) => ({ ...f, on: new Set([...f.columns.keys()].map((id) => s.C.pos(id))) }));
    this.talks = s.things.talks.size ? this.talkMap() : null;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = c.main; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic'; this.font = null;
    const span = (A, a, b, at) => { const out = []; for (let p = a; p < at.most; p++) { const z = A.sizeAt(p); const y = at.of(p); if (y > b) break; if (z) out.push({ p, at: y, size: z }); } return out; };
    const R = { most: ROWS, of: (p) => this.rowY(p) }, C = { most: COLS, of: (p) => this.colX(p) };
    const rows = [], cols = [];
    if (s.frozen[0]) rows.push({ list: span(s.R, 0, H, { ...R, most: s.frozen[0] }), a: HEAD, b: Math.min(H, HEAD + fy) });
    if (s.frozen[1]) cols.push({ list: span(s.C, 0, W, { ...C, most: s.frozen[1] }), a: hw, b: Math.min(W, hw + fx) });
    rows.push({ list: span(s.R, Math.max(s.frozen[0], s.R.under(this.y + fy)), H, R), a: HEAD + fy, b: H });
    cols.push({ list: span(s.C, Math.max(s.frozen[1], s.C.under(this.x + fx)), W, C), a: hw + fx, b: W });
    this.seen = { rows, cols };
    this.buttons = [];
    for (const y of rows) for (const x of cols) if (y.b > y.a && x.b > x.a && y.list.length && x.list.length) {
      ctx.save(); ctx.beginPath(); ctx.rect(x.a, y.a, x.b - x.a, y.b - y.a); ctx.clip();
      this.pane(y.list, x.list, x, y);
      this.picked(x, y);
      ctx.restore(); this.font = null;
    }
    this.heads(rows, cols);
    // the line at frozen rows and columns
    ctx.fillStyle = c.dim;
    if (fy) ctx.fillRect(0, HEAD + fy - 1, W, 1);
    if (fx) ctx.fillRect(hw + fx - 1, 0, 1, H);
    this.opened();
    this.view.placed?.();
  }

  pane(rows, cols, px, py) {
    const { ctx, sheet: s, col } = this, x1 = cols[0].at, xe = cols.at(-1).at + cols.at(-1).size, y1 = rows[0].at, ye = rows.at(-1).at + rows.at(-1).size;
    if (!s.more.plain) {
      ctx.fillStyle = col.grid;
      const z = this.zoom === 1 ? 0 : this.d, one = z ? Math.max(1, Math.round(z)) / z : 1, at = z ? (v) => Math.round(v * z) / z : (v) => v; // on whole pixels, whatever the size
      for (const c of cols) ctx.fillRect(at(c.at + c.size - 1), y1, one, ye - y1);
      for (const r of rows) ctx.fillRect(x1, at(r.at + r.size - 1), xe - x1, one);
    }
    const c0 = cols[0].p, cn = cols.at(-1).p, r0 = rows[0].p, rn = rows.at(-1).p, merged = s.merged.filter((m) => m.r1 <= rn && m.r2 >= r0 && m.c1 <= cn && m.c2 >= c0);
    const covered = (r, c) => { for (const m of merged) if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) return m; return null; };
    const { things } = s, dress = things.tables.size > 0 || things.rules.size > 0, boxes = things.checks.size > 0, lined = s.R.style.size || s.C.style.size || dress || boxes, texts = [], edges = [];
    for (const r of rows) {
      const cells = s.rows[r.p]?.cells;
      if (!cells && !lined) continue;
      // The fills go first, and what is written may lie over the cells next to it.
      for (const c of cols) {
        const x = cells?.[c.p];
        if (!x && !lined) continue;
        const id = s.styleId(r.p, c.p);
        if (!id && !dress && !boxes && (!x || x.val === null)) continue;
        if (merged.length && covered(r.p, c.p)) continue;
        const [l, more] = dress ? this.dressed(r.p, c.p) : [this.look(id), null];
        if (boxes) { const k = Sheets.checkAt(s, r.p, c.p); if (k && (k.type === 'box' || k.colours)) { if (l.fill) { ctx.fillStyle = l.fill; ctx.fillRect(c.at - 1, r.at - 1, c.size + 1, r.size + 1); } if (l.edges) edges.push([l.edges, c.at, r.at, c.size, r.size]); if (this.choice(k, x, l, c, r)) continue; if (x && x.val !== null) texts.push([x, l, c, r, more]); continue; } }
        if (l.fill) { ctx.fillStyle = l.fill; ctx.fillRect(c.at - 1, r.at - 1, c.size + 1, r.size + 1); }
        if (l.edges) edges.push([l.edges, c.at, r.at, c.size, r.size]);
        if (more?.bar) this.bar(more.bar, c, r);
        if (x && x.val !== null) texts.push([x, l, c, r, more]);
      }
      // A text that begins further left may reach into view.
      if (cells) for (let c = Math.min(c0, cells.length) - 1, n = 0; c >= 0 && n < 60; c--, n++) { const x = cells[c]; if (!x || x.val === null) continue; if (typeof x.val === 'string' && s.C.sizeAt(c) && !(merged.length && covered(r.p, c))) texts.push([x, this.dressed(r.p, c)[0], { p: c, at: this.colX(c), size: s.C.sizeAt(c) }, r]); break; }
      if (cells) { const c = cells.findIndex((x, k) => k > cn && x && x.val !== null); if (c > 0 && c < cn + 40) { const x = cells[c], l = this.dressed(r.p, c)[0]; if (typeof x.val === 'string' && (l.s.align === 'right' || l.s.align === 'center') && s.C.sizeAt(c)) texts.push([x, l, { p: c, at: this.colX(c), size: s.C.sizeAt(c) }, r]); } }
    }
    if (this.view.hits) for (const h2 of this.view.hits.near(rows)) { const b = this.box(this.view.whole(h2.r1, h2.c1)); ctx.fillStyle = col.wash; ctx.fillRect(b.x, b.y, b.w - 1, b.h - 1); }
    for (const [x, l, c, r, more] of texts) if (!more) this.write(x, l, c.at, r.at, c.size, r.size, r.p, c.p); else { const w = more.icon ? this.icon(more.icon, c, r, more.hide) : 0; if (!more.hide) this.write(x, l, c.at + w, r.at, c.size - w, r.size, r.p, c.p, w > 0); }
    for (const m of merged) {
      const b = this.box(m), x = s.cell(m.r1, m.c1), l = this.dressed(m.r1, m.c1)[0], k = boxes && Sheets.checkAt(s, m.r1, m.c1);
      ctx.fillStyle = l.fill || col.main; ctx.fillRect(b.x, b.y, b.w - 1, b.h - 1);
      if (l.edges) edges.push([l.edges, b.x, b.y, b.w, b.h]);
      if (k && (k.type === 'box' || k.colours) && this.choice(k, x, l, { at: b.x, size: b.w }, { at: b.y, size: b.h })) continue;
      if (x && x.val !== null) this.write(x, l, b.x, b.y, b.w, b.h, m.r1, m.c1, true);
    }
    for (const e of edges) this.border(...e);
    for (const f of this.filters) { const a = f.range, r = rows.find((q) => q.p === a.r1); if (r) for (const c of cols) if (c.p >= a.c1 && c.p <= a.c2 && c.size > 26) this.funnel(c.at + c.size - 21, r.at + (r.size - 18) / 2, f.on.has(c.p), f, c.p); }
    if (this.paper) return;
    // small corners for notes, and for values that were typed at the same time
    for (const r of rows) { const cells = s.rows[r.p]?.cells; if (cells) for (const c of cols) { const x = cells[c.p]; if (x && (x.n || x.x)) { ctx.fillStyle = x.x ? col.red : col.accent; ctx.beginPath(); const m = covered(r.p, c.p), e = m ? this.box(m).x + this.box(m).w : c.at + c.size; ctx.moveTo(e - 8, r.at); ctx.lineTo(e - 1, r.at); ctx.lineTo(e - 1, r.at + 7); ctx.fill(); } } }
    if (this.talks) for (const r of rows) for (const c of cols) { const open = this.talks.get(r.p * COLS + c.p); if (open === undefined) continue; const m = covered(r.p, c.p), e = m ? this.box(m).x + this.box(m).w : c.at + c.size; ctx.fillStyle = open ? col.accent : col.dim; ctx.beginPath(); ctx.moveTo(e - 1, r.at); ctx.lineTo(e - 1, r.at + 9); ctx.arc(e - 1, r.at, 9, Math.PI / 2, Math.PI); ctx.fill(); }
    if (things.checks.size) for (const r of rows) for (const c of cols) { const x = s.rows[r.p]?.cells[c.p]; if (!x || x.val === null) continue; const k = Sheets.checkAt(s, r.p, c.p); if (!k || !this.wrong(k, x, r.p, c.p)) continue; ctx.fillStyle = col.red; ctx.beginPath(); ctx.moveTo(c.at, r.at); ctx.lineTo(c.at + 7, r.at); ctx.lineTo(c.at, r.at + 7); ctx.fill(); }
  }
  write(x, l, X, Y, w, h2, r, c, single = false) {
    const { ctx, sheet: s, col } = this, o = this.shown(x, l, w), align = l.s.align || (o.right ? 'right' : o.centre ? 'center' : 'left');
    if (o.v instanceof Sheets.Spark) { this.spark(o.v, X + 4, Y + 3, w - 9, h2 - 7); return; }
    if (align !== 'left' && w > 60 && this.filters.some(({ range: a }) => r === a.r1 && c >= a.c1 && c <= a.c2)) w -= 20; // there is a button
    if (l.turn) { this.turned(o, l, X, Y, w, h2, align); return; }
    this.pen(l.font);
    ctx.fillStyle = o.colour ? this.paint(NAMED[o.colour] || o.colour) : isErr(o.v) ? l.color || col.red : l.color || col.ink;
    const lines = o.lines, n = lines ? lines.length : 1, high = n * l.line, base = l.px * 0.36 + l.line / 2;
    const y = l.s.valign === 'top' ? Y + 3 : l.s.valign === 'middle' ? Y + (h2 - high) / 2 : Math.max(Y + h2 - high - 3, lines ? Y + 3 : -Infinity);
    const place = (tw) => (align === 'right' ? X + w - PAD - 1 - tw - l.indent : align === 'center' ? X + (w - tw) / 2 : X + PAD + l.indent);
    const tight = high > h2;
    if (lines) {
      ctx.save(); ctx.beginPath(); ctx.rect(X, Y, w - 1, h2 - 1); ctx.clip();
      lines.forEach((t, i) => { const yy = y + i * l.line; if (yy > Y + h2 || yy + l.line < Y) return; const tw = this.width(t, l.font), a = place(tw); ctx.fillText(t, a, yy + base); this.lineUnder(l, a, tw, yy + base); });
      ctx.restore(); this.font = null;
      return;
    }
    const tw = o.tw, need = tw + 2 * PAD + l.indent, a = place(tw);
    if (o.fill) { const [at, ch] = o.fill, one = this.width(ch, l.font), many = Math.max(0, Math.floor((w - 2 * PAD - tw) / one)); const t = o.text.slice(0, at) + ch.repeat(many) + o.text.slice(at); ctx.save(); ctx.beginPath(); ctx.rect(X, Y, w - 1, h2 - 1); ctx.clip(); ctx.fillText(t, X + PAD, y + base); ctx.restore(); this.font = null; return; }
    if (need <= w && !tight) { ctx.fillText(o.text, a, y + base); this.lineUnder(l, a, tw, y + base); return; }
    // Text may go over empty cells next to it.
    let x1 = X, x2 = X + w - 1;
    if (!single && typeof o.v === 'string') {
      const cells = s.rows[r].cells, free = (k) => { const q = cells[k]; return (!q || q.val === null) && !(s.merged.length && s.mergedAt(r, k)); };
      if (align !== 'right') for (let k = c + 1; k < COLS && x2 < a + tw && free(k); k++) { const z = s.C.sizeAt(k); if (z && !s.more.plain && !this.dressed(r, k)[0].fill) { const f = ctx.fillStyle; ctx.fillStyle = l.fill && k === c + 1 ? l.fill : col.main; ctx.fillRect(x2, Y, 1, h2 - 1); ctx.fillStyle = f; } x2 += z; }
      if (align !== 'left') for (let k = c - 1; k >= 0 && x1 > a && free(k); k--) { const z = s.C.sizeAt(k); if (z && !s.more.plain && !this.dressed(r, k)[0].fill) { const f = ctx.fillStyle; ctx.fillStyle = col.main; ctx.fillRect(x1 - 1, Y, 1, h2 - 1); ctx.fillStyle = f; } x1 -= z; }
    }
    ctx.save(); ctx.beginPath(); ctx.rect(x1, Y, x2 - x1, h2 - 1); ctx.clip(); ctx.fillText(o.text, a, y + base); this.lineUnder(l, a, tw, y + base); ctx.restore(); this.font = null;
  }
  /** Text that is turned. It stands at the bottom of its cell. */
  turned(o, l, X, Y, w, h2, align) {
    const { ctx } = this, a = l.turn, tw = o.tw || this.width(o.text, l.font), wide = Math.abs(Math.cos(a)) * tw + Math.abs(Math.sin(a)) * l.line, up = Math.abs(Math.sin(a)) * tw + Math.abs(Math.cos(a)) * l.line;
    const cx = align === 'right' ? X + w - PAD - wide / 2 : align === 'center' || Math.abs(a) > 1.5 ? X + w / 2 : X + PAD + wide / 2, cy = l.s.valign === 'top' ? Y + 3 + up / 2 : l.s.valign === 'middle' ? Y + h2 / 2 : Y + h2 - 4 - up / 2;
    ctx.save(); ctx.beginPath(); ctx.rect(X, Y, w - 1, h2 - 1); ctx.clip(); ctx.translate(cx, cy); ctx.rotate(a); ctx.fillText(o.text.replace(/\n/g, ' '), -tw / 2, l.px * 0.36); this.lineUnder(l, -tw / 2, tw, l.px * 0.36); ctx.restore(); this.font = null;
  }
  /** Which cells have comments, and whether one of them is still open. */
  talkMap() { const s = this.sheet, m = new Map(); for (const [, x, r, c] of Sheets.talks(s)) { const k = r * COLS + c; m.set(k, !!m.get(k) || !x.done); } return m; }
  wrong(k, x, r, c) { const { view } = this; if (view.busy) return false; if (x.fits && x.fits[0] === x.val && x.fits[1] === view.book.epoch && x.fits[2] === k) return x.fits[3]; const bad = !!Sheets.checked(view.book, this.sheet, k, r, c, x.val); x.fits = [x.val, view.book.epoch, k, bad]; return bad; }
  /** A box to tick, or a value from a list in its colour. True if nothing else has to be written. */
  choice(k, x, l, c, r) {
    const { ctx, col } = this, v = x ? x.val : null;
    if (k.type === 'box') {
      if (v !== null && typeof v !== 'boolean' && v !== k.yes && v !== k.no) return false;
      const on = v === (k.yes ?? true), n = Math.min(16, r.size - 6, c.size - 6), X = l.s.align === 'left' ? c.at + PAD : l.s.align === 'right' ? c.at + c.size - PAD - n - 1 : c.at + Math.round((c.size - n) / 2) - 0.5, Y = r.at + Math.round((r.size - n) / 2) - 0.5;
      if (n < 6) return true;
      ctx.beginPath(); ctx.roundRect(X + 0.5, Y + 0.5, n - 1, n - 1, 4.5);
      if (on) { ctx.fillStyle = l.color || col.accent; ctx.fill(); ctx.strokeStyle = l.fill || col.main; ctx.lineWidth = 1.8; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(X + n * 0.27, Y + n * 0.53); ctx.lineTo(X + n * 0.44, Y + n * 0.69); ctx.lineTo(X + n * 0.74, Y + n * 0.33); ctx.stroke(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; } else { ctx.strokeStyle = col.dim; ctx.lineWidth = 1.2; ctx.stroke(); }
      return true;
    }
    const t = v === null ? '' : Sheets.shownText(this.sheet, x.r, x.c), tint = k.colours && Object.hasOwn(k.colours, t) && /^#[0-9a-f]{6}$/.test(k.colours[t]) ? k.colours[t] : null;
    if (!tint) return false;
    const tw = Math.min(this.width(t, l.font), Math.max(0, c.size - 22)), w = tw + 16, high = Math.min(20, r.size - 4), X = l.s.align === 'right' ? c.at + c.size - w - 3 : l.s.align === 'center' ? c.at + (c.size - w) / 2 : c.at + 3, Y = r.at + (r.size - 1 - high) / 2;
    const fill = this.paint(tint), [R, G, B] = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16));
    ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(X, Y, w, high, high / 2); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(X + 6, Y, w - 12, high); ctx.clip(); this.pen(l.font); ctx.fillStyle = R * 0.3 + G * 0.59 + B * 0.11 > 140 ? '#1b1b1b' : '#ffffff'; ctx.fillText(t, X + 8, Y + high / 2 + l.px * 0.36); ctx.restore(); this.font = null;
    return true;
  }
  /** A bar behind a number. */
  bar(b, c, r) {
    const { ctx } = this, w = c.size - 7, x = c.at + 3, h2 = r.size - 7, from = x + b.a * w, to = x + b.b * w;
    ctx.fillStyle = this.dark ? this.paint(b.colour) : b.colour; ctx.globalAlpha = this.dark ? 0.75 : 0.55;
    if (to - from > 0.5) { ctx.beginPath(); ctx.roundRect(from, r.at + 3, to - from, h2, Math.min(3, (to - from) / 2)); ctx.fill(); }
    ctx.globalAlpha = 1;
    if (b.axis) { ctx.fillStyle = this.col.dim; ctx.fillRect(Math.round(x + b.zero * w), r.at + 1, 1, r.size - 3); }
  }
  /** A small picture in front of a number. Its form says as much as its colour. Returns the room it takes. */
  icon({ set, i, n }, c, r, alone) {
    const { ctx } = this, k = Math.min(14, r.size - 6), x = alone ? c.at + (c.size - k) / 2 : c.at + 5, y = r.at + (r.size - 1 - k) / 2, t = n < 2 ? 1 : i / (n - 1), colour = this.dark ? (t < 0.3 ? '#e5847b' : t > 0.7 ? '#5fbfa2' : '#dba950') : t < 0.3 ? '#b3261e' : t > 0.7 ? '#11805f' : '#b57a00';
    if (c.size < k + 6) return 0;
    ctx.save(); ctx.translate(x + k / 2, y + k / 2); ctx.scale(k / 14, k / 14); ctx.fillStyle = ctx.strokeStyle = colour; ctx.lineWidth = 1.9; ctx.lineCap = ctx.lineJoin = 'round';
    const path = (...p) => { ctx.beginPath(); p.forEach(([a, b], q) => (q ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); };
    if (set.startsWith('arrows')) { ctx.rotate(-Math.PI / 2 * (t * 2 - 1)); path([-5, 0], [5, 0]); ctx.stroke(); path([1.2, -3.8], [5, 0], [1.2, 3.8]); ctx.stroke(); } else if (set === 'triangles') { if (i === 1) { ctx.beginPath(); ctx.roundRect(-5, -1.6, 10, 3.2, 1.4); ctx.fill(); } else { if (i === 0) ctx.rotate(Math.PI); path([-5, 3.6], [0, -4.4], [5, 3.6]); ctx.closePath(); ctx.fill(); ctx.stroke(); } } else if (set === 'lights') { ctx.beginPath(); ctx.arc(0, 0, 5.4, 0, 7); if (i === 0) { ctx.stroke(); } else if (i === 1) { ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 5.4, Math.PI / 2, -Math.PI / 2); ctx.fill(); } else ctx.fill(); } else if (set === 'signs') { ctx.beginPath(); ctx.arc(0, 0, 6.6, 0, 7); ctx.fill(); ctx.strokeStyle = this.dark ? '#141414' : '#ffffff'; ctx.lineWidth = 1.7; if (i === 2) { path([-2.9, 0.2], [-0.8, 2.4], [3, -2.2]); ctx.stroke(); } else if (i === 1) { path([0, -3.2], [0, 0.6]); ctx.stroke(); path([0, 3.1], [0, 3.2]); ctx.stroke(); } else { path([-2.3, -2.3], [2.3, 2.3]); ctx.stroke(); path([2.3, -2.3], [-2.3, 2.3]); ctx.stroke(); } } else if (set === 'flags') { path([-4, -6], [-4, 6]); ctx.stroke(); path([-4, -5.6], [5, -2.6], [-4, 0.6]); ctx.closePath(); if (i) ctx.fill(); ctx.stroke(); } else if (set === 'bars') { for (let q = 0; q < 4; q++) { ctx.globalAlpha = q < i ? 1 : 0.22; ctx.beginPath(); ctx.roundRect(-6.6 + q * 3.5, 5 - 3 * (q + 1) + 1.4, 2.5, 3 * (q + 1) - 1, 1); ctx.fill(); } } else { ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 6, -Math.PI / 2, -Math.PI / 2 + (i / 4) * Math.PI * 2); ctx.closePath(); if (i) ctx.fill(); }
    ctx.restore(); this.font = null;
    return alone ? 0 : k + 4;
  }
  /** A small chart in a cell. */
  spark(k, x, y, w, h2) {
    const { ctx } = this, l = k.data, n = l.length, some = l.filter((v) => v !== null), colour = k.colour ? this.paint(k.colour) : this.col.accent;
    if (!some.length || w < 6 || h2 < 4) return;
    let lo = k.lo ?? some.reduce((a, b) => Math.min(a, b)), hi = k.hi ?? some.reduce((a, b) => Math.max(a, b));
    if (k.kind === 'column' || k.kind === 'area') { lo = Math.min(0, lo); hi = Math.max(0, hi); }
    if (lo === hi) { lo -= 1; hi += 1; }
    const X = (i) => (n === 1 ? x + w / 2 : x + 1.5 + (i / (n - 1)) * (w - 4)), Y = (v) => y + h2 - 1.5 - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (h2 - 3);
    ctx.save(); ctx.fillStyle = ctx.strokeStyle = colour;
    if (k.kind === 'line' || k.kind === 'area') {
      const step = Math.max(1, Math.floor(n / (w * 2))); let on = false, last = -1, first = -1;
      ctx.beginPath(); for (let i = 0; i < n; i += step) { if (l[i] === null) { on = false; continue; } if (on) ctx.lineTo(X(i), Y(l[i])); else ctx.moveTo(X(i), Y(l[i])); if (first < 0) first = i; on = true; last = i; }
      ctx.lineWidth = 1.5; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke();
      if (k.kind === 'area') { ctx.lineTo(X(last), Y(0)); ctx.lineTo(X(first), Y(0)); ctx.closePath(); ctx.globalAlpha = 0.18; ctx.fill(); ctx.globalAlpha = 1; }
      ctx.beginPath(); ctx.arc(X(last), Y(l[last]), 2.1, 0, 7); ctx.fill();
    } else if (k.kind === 'bar') { // one bar, cut into its parts
      const all = some.reduce((a, b) => a + Math.max(0, b), 0); let at = x; if (all) l.forEach((v, i) => { const z = (Math.max(0, v || 0) / all) * w; ctx.globalAlpha = 1 - (i % 5) * 0.18; ctx.fillRect(at, y + h2 * 0.2, Math.max(0, z - 1), h2 * 0.6); at += z; });
    } else {
      const band = w / n, bar = Math.max(1, band - (band > 4 ? 1.5 : band > 2 ? 0.6 : 0)), low = this.dark ? '#e5847b' : '#b3261e';
      l.forEach((v, i) => { if (v === null) return; ctx.fillStyle = v < 0 ? low : colour; if (k.kind === 'win') { if (v) ctx.fillRect(x + i * band, v > 0 ? y : y + h2 / 2 + 0.5, bar, h2 / 2 - 0.5); } else { const a = Y(Math.max(0, v)), b = Y(Math.min(0, v)); ctx.fillRect(x + i * band, a, bar, Math.max(1, b - a)); } });
    }
    ctx.restore(); this.font = null;
  }
  lineUnder(l, x, w, y) { const { ctx } = this; if (l.s.underline) ctx.fillRect(x, y + 2, w, 1); if (l.s.strike) ctx.fillRect(x, y - l.px * 0.3, w, 1); }
  border(e, x, y, w, h2) {
    const { ctx } = this;
    const side = (v, a, b, c, d) => {
      if (!v) return;
      const [kind, k] = v.split(' '), t = kind === 'thick' ? 3 : kind === 'medium' ? 2 : 1, flat = b === d;
      ctx.fillStyle = ctx.strokeStyle = this.dark && k === '#000000' ? this.col.ink : this.paint(k);
      const o = Math.floor(t / 2);
      if (kind === 'dashed' || kind === 'dotted') { ctx.lineWidth = 1; ctx.setLineDash(kind === 'dashed' ? [4, 3] : [1, 2]); ctx.beginPath(); ctx.moveTo(a + (flat ? 0 : 0.5), b + (flat ? 0.5 : 0)); ctx.lineTo(c + (flat ? 0 : 0.5), d + (flat ? 0.5 : 0)); ctx.stroke(); ctx.setLineDash([]); return; }
      const fill = (n) => (flat ? ctx.fillRect(a - o, b - o + n, c - a + t, t) : ctx.fillRect(a - o + n, b - o, t, d - b + t));
      if (kind === 'double') { fill(-1); fill(1); } else fill(0);
    };
    side(e.top, x - 1, y - 1, x + w - 1, y - 1); side(e.bottom, x - 1, y + h2 - 1, x + w - 1, y + h2 - 1); side(e.left, x - 1, y - 1, x - 1, y + h2 - 1); side(e.right, x + w - 1, y - 1, x + w - 1, y + h2 - 1);
  }
  funnel(x, y, on, f, c) {
    const { ctx, col } = this;
    this.buttons.push({ x, y, w: 18, h: 18, r: f.range.r1, c, f });
    ctx.fillStyle = on ? col.accent : col.on; ctx.beginPath(); ctx.roundRect(x, y, 18, 18, 9); ctx.fill();
    ctx.strokeStyle = on ? col.main : col.mid; ctx.lineWidth = 1.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x + 5, y + 6.5); ctx.lineTo(x + 13, y + 6.5); ctx.moveTo(x + 6.7, y + 9.3); ctx.lineTo(x + 11.3, y + 9.3); ctx.moveTo(x + 8.4, y + 12.1); ctx.lineTo(x + 9.6, y + 12.1); ctx.stroke(); ctx.lineCap = 'butt';
  }

  /** What is selected, and everything else that lies over the cells. */
  picked(px, py) { // the pane
    const { ctx, col, view } = this, rect = (a) => { const b = this.box(a), x = Math.max(b.x, -50), y = Math.max(b.y, -50); return [x, y, Math.min(b.x + b.w, this.w + 50) - x, Math.min(b.y + b.h, this.h + 50) - y]; };
    const line = (a, w, k, dash) => { let [x, y, z, t] = rect(a); if (z <= 0 || t <= 0) return; if (w === 2) { const u = x <= px.a ? 1 : 0, v = y <= py.a ? 1 : 0; x += 0.5 + u; y += 0.5 + v; z -= 1 + u; t -= 1 + v; } ctx.strokeStyle = k; ctx.lineWidth = w; if (dash) ctx.setLineDash(dash); ctx.strokeRect(x - 0.5, y - 0.5, z, t); ctx.setLineDash([]); };
    const act = view.whole(view.at.r, view.at.c), many = view.ranges.length > 1, here = view.sheet === (view.editing?.sheet || view.sheet);
    if (view.pointing) for (const [a, i] of view.pointing) { const k = col.refs[i % REFS]; ctx.globalAlpha = 0.1; ctx.fillStyle = k; ctx.fillRect(...rect(a)); ctx.globalAlpha = 1; line(a, 1.5, k); }
    if (here && !view.editing) {
      for (const a of view.ranges) {
        if (a.r1 !== a.r2 || a.c1 !== a.c2 || many) { ctx.save(); ctx.beginPath(); ctx.rect(...rect(a)); ctx.rect(...rect(act)); ctx.clip('evenodd'); ctx.globalAlpha = 0.09; ctx.fillStyle = col.accent; ctx.fillRect(...rect(a)); ctx.restore(); ctx.globalAlpha = 1; line(a, 1, col.accent); }
      }
      if (this.dressed(act.r1, act.c1)[0].fill) line(act, 5, col.main); // on a coloured cell the frame needs something to stand on
      line(act, 2, col.accent);
      const a = view.ranges.at(-1);
      if (!many && !view.file.readonly && !view.drag?.fill) { const [x, y, z, t] = rect(a), big = view.touch ? 6 : 3.5; if (a.r2 < ROWS - 1 && a.c2 < COLS - 1) { const hx = x + z - 1, hy = y + t - 1; ctx.fillStyle = col.main; ctx.beginPath(); if (view.touch) ctx.arc(hx, hy, big + 2, 0, 7); else ctx.rect(hx - big - 1, hy - big - 1, 2 * big + 2, 2 * big + 2); ctx.fill(); ctx.fillStyle = col.accent; ctx.beginPath(); if (view.touch) ctx.arc(hx, hy, big, 0, 7); else ctx.rect(hx - big, hy - big, 2 * big, 2 * big); ctx.fill(); if (view.touch && x > this.headW - 6 && y > this.headH - 6) { ctx.fillStyle = col.main; ctx.beginPath(); ctx.arc(x, y, big + 2, 0, 7); ctx.fill(); ctx.fillStyle = col.accent; ctx.beginPath(); ctx.arc(x, y, big, 0, 7); ctx.fill(); } } }
      else if (a.r2 === ROWS - 1 || a.c2 === COLS - 1) { /* whole rows and columns have no corner to pull */ }
    }
    const x = view.sheet.cell(view.at.r, view.at.c), src = x?.from || (x?.arr ? x : null);
    if (src?.arr && here && !view.editing) line({ r1: src.r, c1: src.c, r2: src.r + src.arr.h - 1, c2: src.c + src.arr.w - 1 }, 1, col.accent, [3, 3]);
    if (view.clip?.sheet === view.sheet.id && view.clip.live) line(view.clip.area, 1.5, col.ink, [5, 4]);
    if (view.drag?.fill) { // what filling would put there
      const f = view.drag.fill, o = view.drag.from, ghost = view.drag.ghost;
      if (ghost) for (const r of this.seen.rows.flatMap((g) => g.list)) if (r.p >= f.r1 && r.p <= f.r2 && r.at < py.b && r.at + r.size > py.a) for (const c of this.seen.cols.flatMap((g) => g.list)) if (c.p >= f.c1 && c.p <= f.c2 && !(r.p >= o.r1 && r.p <= o.r2 && c.p >= o.c1 && c.p <= o.c2)) { const g = ghost(r.p, c.p); if (!g) continue; const l = this.look(g[1]), w = this.width(g[0], l.font); ctx.fillStyle = l.fill || col.main; ctx.fillRect(c.at, r.at, c.size - 1, r.size - 1); ctx.save(); ctx.beginPath(); ctx.rect(c.at, r.at, c.size - 1, r.size - 1); ctx.clip(); this.pen(l.font); ctx.fillStyle = col.mid; ctx.globalAlpha = 0.75; ctx.fillText(g[0], g[2] ? c.at + c.size - PAD - 1 - w : c.at + PAD, r.at + r.size - 8); ctx.restore(); this.font = null; }
      line(f, 1.5, col.accent, [4, 3]);
    }
    if (view.drag?.to) line(view.drag.to, 2, col.accent);
    if (this.breaksOn) { // where the pages end, whole lines where somebody has put them
      const k = (this.breaksAt ??= Sheets.pageBreaks(view)); if (k) { ctx.strokeStyle = col.accent; ctx.lineWidth = 1; const go = (x1, y1, x2, y2, own) => { ctx.setLineDash(own ? [] : [6, 5]); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }; for (const [r, own] of k.rows) { const y = this.rowY(r) - 0.5; if (y > py.a && y < py.b) go(px.a, y, px.b, y, own); } for (const c of k.cols) { const x = this.colX(c) - 0.5; if (x > px.a && x < px.b) go(x, py.a, x, py.b); } ctx.setLineDash([]); }
    }
  }
  /** The button that opens the list of a cell. */
  opened() {
    const { view, ctx, col } = this; if (!view.opens) return; if (view.editing || view.drag?.fill || view.drag?.move) { view.opens.x = -99; return; }
    const m = view.whole(view.at.r, view.at.c), o = this.opener(m); view.opens = o; if (o.left + 24 < this.headW || o.y < this.headH - 4 || o.y > this.h) { o.x = -99; return; }
    ctx.fillStyle = col.accent; ctx.beginPath(); ctx.roundRect(o.x, o.y, 18, 18, 9); ctx.fill(); ctx.strokeStyle = col.main; ctx.lineWidth = 1.6; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(o.x + 5.8, o.y + 7.6); ctx.lineTo(o.x + 9, o.y + 10.8); ctx.lineTo(o.x + 12.2, o.y + 7.6); ctx.stroke(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  }
  opener(a) { const x = this.colX(a.c1), b = this.box(a); const n = typeof this.view.sheet.cell(a.r1, a.c1)?.val === 'number'; // a number sits at the right: then the button goes beside it
    return { x: Math.min(b.x + b.w + (n ? 4 : -21), this.w - 20), y: b.y + b.h - 22, w: 18, h: 18, list: true, left: x }; }
  heads(rows, cols) {
    const { ctx, col, sheet: s, view, w: W, h: H } = this, hw = this.headW, HEAD = this.headH, gh = this.gutter(s.C), gw = this.gutter(s.R), font = '12px Inter, system-ui, sans-serif';
    ctx.fillStyle = col.main; ctx.fillRect(0, 0, W, HEAD); ctx.fillRect(0, 0, hw, H);
    ctx.fillStyle = col.grid; ctx.fillRect(0, HEAD - 1, W, 1); ctx.fillRect(hw - 1, 0, 1, H);
    const at = (list, p, a, b, whole) => { let k = 0; for (const x of list) if (x[a] <= p && x[b] >= p) k = Math.max(k, whole(x) ? 2 : 1); return k; };
    const wholeC = (x) => x.r1 === 0 && x.r2 === ROWS - 1, wholeR = (x) => x.c1 === 0 && x.c2 === COLS - 1;
    this.pen(font);
    for (const g of cols) { ctx.save(); ctx.beginPath(); ctx.rect(g.a, 0, g.b - g.a, HEAD); ctx.clip(); this.font = null; this.pen(font); for (const c of g.list) { const k = at(view.ranges, c.p, 'c1', 'c2', wholeC); if (k) { ctx.fillStyle = k === 2 ? col.accent : col.on; ctx.fillRect(c.at - 1, gh, c.size + 1, HEAD - 1 - gh); } ctx.fillStyle = k === 2 ? col.main : k ? col.ink : col.dim; const t = colName(c.p), tw = this.width(t, font); if (tw < c.size) ctx.fillText(t, c.at + (c.size - tw) / 2 - 0.5, gh + 17); if (!k) { ctx.fillStyle = col.grid; ctx.fillRect(c.at + c.size - 1, gh + 7, 1, HEAD - gh - 14); } if (c.p > 0 && !s.C.sizeAt(c.p - 1)) this.gap(c.at, gh + 6, true); } ctx.restore(); }
    for (const g of rows) { ctx.save(); ctx.beginPath(); ctx.rect(0, g.a, hw, g.b - g.a); ctx.clip(); this.font = null; this.pen(font); for (const r of g.list) { const k = at(view.ranges, r.p, 'r1', 'r2', wholeR); if (k) { ctx.fillStyle = k === 2 ? col.accent : col.on; ctx.fillRect(gw, r.at - 1, hw - 1 - gw, r.size + 1); } ctx.fillStyle = k === 2 ? col.main : k ? col.ink : s.R.filtered.size && this.filters.some((f) => f.on.size && r.p > f.range.r1 && r.p <= f.range.r2) ? col.accent : col.dim; const t = String(r.p + 1), tw = this.width(t, font); if (r.size >= 12) ctx.fillText(t, gw + (hw - gw - tw) / 2 - 0.5, r.at + r.size / 2 + 4); if (r.p > 0 && !s.R.sizeAt(r.p - 1) && s.hidden(r.p - 1) === 1) this.gap(gw + 6, r.at, false); } ctx.restore(); }
    this.font = null;
    if (gw) for (const g of rows) { ctx.save(); ctx.beginPath(); ctx.rect(0, g.a, gw, g.b - g.a); ctx.clip(); this.groups(s.R, g.list, false); ctx.restore(); }
    if (gh) for (const g of cols) { ctx.save(); ctx.beginPath(); ctx.rect(g.a, 0, g.b - g.a, gh); ctx.clip(); this.groups(s.C, g.list, true); ctx.restore(); }
    ctx.fillStyle = col.main; ctx.fillRect(0, 0, hw - 1, HEAD - 1);
    const one = view.touch && !view.file.readonly && view.ranges.length === 1 && view.ranges[0], down = one && wholeR(one); // two short lines at the edge that a finger can pull
    if (one && down !== wholeC(one)) { const b = this.box(one), m = down ? hw / 2 : HEAD / 2, n = down ? b.y + b.h : b.x + b.w, put = (o) => (down ? ctx.fillRect(m - 7, n + o, 14, 1.5) : ctx.fillRect(n + o, m - 7, 1.5, 14)); if (n > (down ? HEAD : hw)) { ctx.fillStyle = col.accent; ctx.beginPath(); ctx.roundRect(...(down ? [m - 12, n - 6, 24, 12] : [n - 6, m - 11, 12, 22]), 6); ctx.fill(); ctx.fillStyle = col.main; put(-2.5); put(1); } }
    if (view.drag?.line) { ctx.fillStyle = col.accent; const { x, y } = view.drag.line; if (x !== undefined) ctx.fillRect(x - 1, 0, 2, H); else ctx.fillRect(0, y - 1, W, 2); }
  }
  /** Lines beside the headings for rows that belong together, with a button behind the last one. */
  groups(A, list, across) {
    const { ctx, col } = this, level = (p) => (p < 0 ? 0 : A.level.get(A.id(p)) || 0), put = (x, y, w, h2) => (across ? ctx.fillRect(y, x, h2, w) : ctx.fillRect(x, y, w, h2));
    for (const q of list) {
      const n = level(q.p), before = level(q.p - 1);
      for (let k = 1; k <= n; k++) { const x = 2 + (k - 1) * STEP + STEP / 2; ctx.fillStyle = col.dim; put(x - 0.5, q.at + (k > before ? 5 : 0), 1, q.size - (k > before ? 5 : 0)); if (k > before) put(x - 0.5, q.at + 5, 5, 1); }
      for (let k = n + 1; k <= before; k++) { // the button behind a group
        const shut = !A.sizeAt(q.p - 1), x = 2 + (k - 1) * STEP + STEP / 2, y = q.at + Math.min(q.size, 24) / 2;
        ctx.fillStyle = col.main; ctx.strokeStyle = col.dim; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(...(across ? [y - 6, x - 6] : [x - 6, y - 6]), 12, 12, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = col.ink; if (across) { ctx.fillRect(y - 3, x - 0.5, 6, 1); if (shut) ctx.fillRect(y - 0.5, x - 3, 1, 6); } else { ctx.fillRect(x - 3, y - 0.5, 6, 1); if (shut) ctx.fillRect(x - 0.5, y - 3, 1, 6); }
      }
    }
  }
  /** Two short lines where something is hidden. */
  gap(x, y, down) { const { ctx, col } = this; ctx.fillStyle = col.mid; if (down) { ctx.fillRect(x - 3, y, 1, 13); ctx.fillRect(x + 1, y, 1, 13); } else { ctx.fillRect(x, y - 3, 13, 1); ctx.fillRect(x, y + 1, 13, 1); } }
}
const NAMED = { black: '#000000', red: '#d0021b', blue: '#1a4fd0', green: '#1b7a34', yellow: '#a98a00', magenta: '#b0179b', cyan: '#0a8a9a', white: '#ffffff' };

Object.assign(Sheets, { Grid, HEAD, REFS });
})();
