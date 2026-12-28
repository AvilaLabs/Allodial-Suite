// The cells on the screen. Only what is seen is drawn, on one canvas, so a million rows cost no more than thirty.
'use strict';

(() => {
const { Sheets } = globalThis;
const { ROWS, COLS, E, isErr, colName, styleOf, show } = Sheets;
const HEAD = 26, LIMIT = 15e6; // some browsers can't scroll further than about 17 million pixels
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
    this.x = 0; this.y = 0; this.w = 0; this.h = 0; this.top = 0; this.reach = [0, 0]; this.looks = new Map(); this.widths = new Map(); this.asked = 0; this.places = new Map();
    this.scroller.addEventListener('scroll', () => this.scrolled(), { passive: true });
    this.watch = new ResizeObserver(() => this.resize());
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

  get headW() { const n = String(Math.min(ROWS, this.lastRow || 99) + 1).length; return Math.max(40, 16 + n * 8); }
  /** Where the frozen part ends, from the edge of the cells. */
  frozen() { const s = this.sheet; return [s.frozen[0] ? s.R.start(s.frozen[0]) : 0, s.frozen[1] ? s.C.start(s.frozen[1]) : 0]; }
  colX(c) { const s = this.sheet; return this.headW + s.C.start(c) - (c < s.frozen[1] ? 0 : this.x); }
  rowY(r) { const s = this.sheet; return HEAD + s.R.start(r) - (r < s.frozen[0] ? 0 : this.y); }
  colAt(px) { const s = this.sheet, d = px - this.headW, [, fx] = this.frozen(); return s.C.under(Math.max(0, d < fx ? d : d + this.x)); }
  rowAt(py) { const s = this.sheet, d = py - HEAD, [fy] = this.frozen(); return s.R.under(Math.max(0, d < fy ? d : d + this.y)); }
  /** The box around some cells, in pixels of the grid. */
  box(a) { const s = this.sheet, x = this.colX(a.c1), y = this.rowY(a.r1); return { x, y, w: this.colX(a.c2) + s.C.sizeAt(a.c2) - x, h: this.rowY(a.r2) + s.R.sizeAt(a.r2) - y }; }

  resize() {
    const w = this.scroller.clientWidth, h2 = this.scroller.clientHeight, d = devicePixelRatio || 1;
    if (!w || !h2) return;
    this.w = w; this.h = h2;
    this.canvas.width = Math.round(w * d); this.canvas.height = Math.round(h2 * d);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h2 + 'px';
    this.extent();
    this.draw();
  }
  /** How far you can scroll. It is a bit more than what is filled, and grows when you get there. */
  extent() {
    const s = this.sheet;
    if (!s) return;
    const [uh, uw] = this.view.used(), H = this.h - HEAD, W = this.w - this.headW;
    const r = Math.min(ROWS, Math.max(uh + 40, this.view.at.r + 20, this.reach[0], 100)), c = Math.min(COLS, Math.max(uw + 6, this.view.at.c + 4, this.reach[1], 26));
    this.lastRow = r;
    this.total = Math.max(s.R.start(r - 1) + s.R.sizeAt(r - 1) + (r === ROWS ? 24 : 0), H + 1); this.wide = Math.max(s.C.start(c - 1) + s.C.sizeAt(c - 1) + (c === COLS ? 40 : 0), W);
    this.k = this.total > LIMIT ? (this.total - H) / (LIMIT - H) : 1;
    const ht = `${Math.min(this.total, LIMIT) + HEAD}px`, wd = `${this.wide + this.headW}px`;
    if (this.spacer.style.height !== ht || this.spacer.style.width !== wd) { this.spacer.style.height = ht; this.spacer.style.width = wd; }
    this.x = Math.min(this.x, Math.max(0, this.wide - W)); this.y = Math.min(this.y, Math.max(0, this.total - H));
  }
  scrolled() {
    const t = this.scroller.scrollTop, d = t - this.top, H = this.h - HEAD;
    this.top = t;
    // Where the scroll bar can't be as long as the sheet, the wheel still moves by its own pixels and only the bar goes in larger steps.
    if (this.k === 1) this.y = t; else if (Math.abs(d) < H * 1.5 && t > 0 && t < this.scroller.scrollHeight - this.scroller.clientHeight - 1) this.y = Math.max(0, Math.min(this.total - H, this.y + d)); else this.y = t * this.k;
    if (this.k !== 1) { clearTimeout(this.settle); this.settle = setTimeout(() => this.put(), 160); }
    this.x = this.scroller.scrollLeft;
    const s = this.sheet, r = s.R.under(this.y + H), c = s.C.under(this.x + this.w - this.headW);
    if (r > this.lastRow - 12 && this.lastRow < ROWS) { this.reach[0] = Math.min(ROWS, r + 60); this.extent(); }
    if (c > this.reach[1] - 2 && this.x + this.w - this.headW > this.wide - 200 && c < COLS - 1) { this.reach[1] = Math.min(COLS, c + 10); this.extent(); }
    this.view.scrolling?.();
    this.draw();
  }
  /** Tells the scroll bars where we are. */
  put() { const t = this.y / this.k; this.scroller.scrollTop = t; this.scroller.scrollLeft = this.x; this.top = this.scroller.scrollTop; this.x = this.scroller.scrollLeft; if (this.k === 1) this.y = this.top; }
  scrollBy(dx, dy) { this.scrollTo(this.x + dx, this.y + dy); }
  scrollTo(x, y) {
    const s = this.sheet, H = this.h - HEAD, W = this.w - this.headW;
    y = Math.max(0, y); x = Math.max(0, x);
    if (y + H > this.total) { this.reach[0] = Math.max(this.reach[0], Math.min(ROWS, s.R.under(y + H) + 40)); }
    if (x + W > this.wide) { this.reach[1] = Math.max(this.reach[1], Math.min(COLS, s.C.under(x + W) + 6)); }
    this.extent();
    this.x = Math.min(x, Math.max(0, this.wide - W)); this.y = Math.min(y, Math.max(0, this.total - H));
    this.put(); this.ask();
  }
  /** Scrolls just enough to see a cell. */
  see(r, c) {
    const s = this.sheet, [fy, fx] = this.frozen(), H = this.h - HEAD, W = this.w - this.headW;
    let { x, y } = this;
    if (r >= s.frozen[0]) { const a = s.R.start(r), b = a + s.R.sizeAt(r); if (a < y + fy) y = a - fy; else if (b > y + H) y = Math.min(a - fy, b - H + 2); }
    if (c >= s.frozen[1]) { const a = s.C.start(c), b = a + s.C.sizeAt(c); if (a < x + fx) x = a - fx; else if (b > x + W) x = Math.min(a - fx, b - W + 2); }
    if (x !== this.x || y !== this.y) this.scrollTo(x, y); else this.ask();
  }
  /** What is under a point: a cell, a heading, or the edge of one. */
  hit(px, py) {
    const s = this.sheet, r = this.rowAt(py), c = this.colAt(px), near = 4;
    if (px < this.headW && py < HEAD) return { what: 'corner' };
    if (py < HEAD) { const x = this.colX(c), w = s.C.sizeAt(c); if (px > x + w - near) return { what: 'cols', c, edge: c }; if (px < x + near && c > 0) { let k = c - 1; while (k > 0 && !s.C.sizeAt(k)) k--; return { what: 'cols', c, edge: k }; } return { what: 'cols', c }; }
    if (px < this.headW) { const y = this.rowY(r), w = s.R.sizeAt(r); if (py > y + w - near) return { what: 'rows', r, edge: r }; if (py < y + near && r > 0) { let k = r - 1; while (k > 0 && !s.R.sizeAt(k)) k--; return { what: 'rows', r, edge: k }; } return { what: 'rows', r }; }
    return { what: 'cell', r, c };
  }

  // ---- how things look ---------------------------------------------------------------------------------------------------------------

  colours() {
    const probe = h('i'); this.el.append(probe);
    const get = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
    this.col = { main: get('var(--main)'), side: get('var(--side)'), on: get('var(--on)'), ink: get('var(--ink)'), mid: get('var(--mid)'), dim: get('var(--dim)'), line: get('var(--line)'), red: get('var(--red)'), accent: get('var(--accent)'), refs: Array.from({ length: REFS }, (_, i) => get(`var(--als-r${i})`)), grid: get('var(--als-line)'), wash: get('var(--als-wash)') };
    probe.remove();
    const [r, g, b] = this.col.main.match(/[\d.]+/g).map(Number);
    this.dark = r + g + b < 380;
    document.documentElement.classList.toggle('als-dark', this.dark);
    this.looks.clear();
  }
  paint(c) { return this.dark ? Sheets.ui.dark(c) : c; }
  /** A style, ready to draw with. */
  look(id) {
    let l = this.looks.get(id);
    if (l) return l;
    const s = styleOf(id), px = s.size ? Math.round(s.size * 4 / 3) : 13;
    l = { s, px, font: `${s.italic ? 'italic ' : ''}${s.bold ? '600 ' : ''}${px}px ${FACE[s.font] || 'Inter, system-ui, sans-serif'}`, color: s.color ? this.paint(s.color) : null, fill: s.fill ? this.paint(s.fill) : null, line: Math.round(px * 1.35), edges: s.top || s.right || s.bottom || s.left ? s : null, indent: (s.indent || 0) * 12 };
    this.looks.set(id, l);
    return l;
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
    if (typeof v === 'number') {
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
    if (row) for (const x of row.cells) { if (!x || x.val === null) continue; const l = this.look(s.styleId(r, x.c)), m = s.mergedAt(r, x.c); if (m && m.r1 !== m.r2) continue; const w = m ? this.box(m).w : s.C.sizeAt(x.c); if (!w) continue; const o = this.shown(x, l, w); most = Math.max(most, (o.lines ? o.lines.length : 1) * l.line + 6); }
    return Math.min(800, most);
  }
  /** How wide a column has to be. */
  fitsCol(c) {
    const s = this.sheet; let most = 0, n = 0;
    for (let r = 0; r < s.rows.length && n < 20000; r++) { const x = s.rows[r]?.cells[c]; if (!x || x.val === null || s.mergedAt(r, c)) continue; n++; const l = this.look(s.styleId(r, c)), v = x.val, t = typeof v === 'number' ? show(v, l.s.format).text : typeof v === 'string' ? (l.s.format ? show(v, l.s.format).text : v) : isErr(v) ? v.code : v ? 'TRUE' : 'FALSE'; for (const p of t.slice(0, 1000).split('\n')) most = Math.max(most, this.width(p, l.font) + l.indent); if (s.filter && r === s.filter.range.r1) most += 22; }
    return most ? Math.max(24, Math.min(700, Math.ceil(most) + 2 * PAD + 2)) : 100;
  }

  // ---- drawing --------------------------------------------------------------------------------------------------------------------------

  ask() { if (!this.asked) this.asked = requestAnimationFrame(() => { this.asked = 0; this.draw(); }); }
  draw() {
    const { ctx, sheet: s } = this;
    if (!s || !this.w) return;
    if (!this.col) this.colours();
    if (this.asked) { cancelAnimationFrame(this.asked); this.asked = 0; }
    const d = this.canvas.width / this.w, c = this.col, W = this.w, H = this.h, hw = this.headW, [fy, fx] = this.frozen();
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
    this.view.placed?.();
  }

  pane(rows, cols, px, py) {
    const { ctx, sheet: s, col } = this, x1 = cols[0].at, xe = cols.at(-1).at + cols.at(-1).size, y1 = rows[0].at, ye = rows.at(-1).at + rows.at(-1).size;
    if (!s.more.plain) {
      ctx.fillStyle = col.grid;
      for (const c of cols) ctx.fillRect(c.at + c.size - 1, y1, 1, ye - y1);
      for (const r of rows) ctx.fillRect(x1, r.at + r.size - 1, xe - x1, 1);
    }
    const c0 = cols[0].p, cn = cols.at(-1).p, r0 = rows[0].p, rn = rows.at(-1).p, merged = s.merged.filter((m) => m.r1 <= rn && m.r2 >= r0 && m.c1 <= cn && m.c2 >= c0);
    const covered = (r, c) => { for (const m of merged) if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) return m; return null; };
    const lined = s.R.style.size || s.C.style.size, texts = [], edges = [];
    for (const r of rows) {
      const cells = s.rows[r.p]?.cells;
      if (!cells && !lined) continue;
      // The fills go first, and what is written may lie over the cells next to it.
      for (const c of cols) {
        const x = cells?.[c.p];
        if (!x && !lined) continue;
        const id = s.styleId(r.p, c.p);
        if (!id && (!x || x.val === null)) continue;
        if (merged.length && covered(r.p, c.p)) continue;
        const l = this.look(id);
        if (l.fill) { ctx.fillStyle = l.fill; ctx.fillRect(c.at - 1, r.at - 1, c.size + 1, r.size + 1); }
        if (l.edges) edges.push([l.edges, c.at, r.at, c.size, r.size]);
        if (x && x.val !== null) texts.push([x, l, c, r]);
      }
      // A text that begins further left may reach into view.
      if (cells) for (let c = Math.min(c0, cells.length) - 1, n = 0; c >= 0 && n < 60; c--, n++) { const x = cells[c]; if (!x || x.val === null) continue; if (typeof x.val === 'string' && s.C.sizeAt(c) && !(merged.length && covered(r.p, c))) texts.push([x, this.look(s.styleId(r.p, c)), { p: c, at: this.colX(c), size: s.C.sizeAt(c) }, r]); break; }
      if (cells) { const c = cells.findIndex((x, k) => k > cn && x && x.val !== null); if (c > 0 && c < cn + 40) { const x = cells[c], l = this.look(s.styleId(r.p, c)); if (typeof x.val === 'string' && (l.s.align === 'right' || l.s.align === 'center') && s.C.sizeAt(c)) texts.push([x, l, { p: c, at: this.colX(c), size: s.C.sizeAt(c) }, r]); } }
    }
    if (this.view.hits) for (const h2 of this.view.hits.near(rows)) { const b = this.box(this.view.whole(h2.r1, h2.c1)); ctx.fillStyle = col.wash; ctx.fillRect(b.x, b.y, b.w - 1, b.h - 1); }
    for (const [x, l, c, r] of texts) this.write(x, l, c.at, r.at, c.size, r.size, r.p, c.p);
    for (const m of merged) {
      const b = this.box(m), x = s.cell(m.r1, m.c1), l = this.look(s.styleId(m.r1, m.c1));
      ctx.fillStyle = l.fill || col.main; ctx.fillRect(b.x, b.y, b.w - 1, b.h - 1);
      if (l.edges) edges.push([l.edges, b.x, b.y, b.w, b.h]);
      if (x && x.val !== null) this.write(x, l, b.x, b.y, b.w, b.h, m.r1, m.c1, true);
    }
    for (const e of edges) this.border(...e);
    if (s.filter) { const f = s.filter.range; const r = rows.find((q) => q.p === f.r1); if (r) for (const c of cols) if (c.p >= f.c1 && c.p <= f.c2 && c.size > 26) this.funnel(c.at + c.size - 21, r.at + (r.size - 18) / 2, s.filter.columns.has(s.C.id(c.p)), f.r1, c.p); }
    // small corners for notes, and for values that were typed at the same time
    for (const r of rows) { const cells = s.rows[r.p]?.cells; if (cells) for (const c of cols) { const x = cells[c.p]; if (x && (x.n || x.x)) { ctx.fillStyle = x.x ? col.red : col.accent; ctx.beginPath(); const m = covered(r.p, c.p), e = m ? this.box(m).x + this.box(m).w : c.at + c.size; ctx.moveTo(e - 8, r.at); ctx.lineTo(e - 1, r.at); ctx.lineTo(e - 1, r.at + 7); ctx.fill(); } } }
  }
  write(x, l, X, Y, w, h2, r, c, single = false) {
    const { ctx, sheet: s, col } = this, o = this.shown(x, l, w), align = l.s.align || (o.right ? 'right' : o.centre ? 'center' : 'left');
    if (s.filter && align !== 'left' && r === s.filter.range.r1 && c >= s.filter.range.c1 && c <= s.filter.range.c2 && w > 60) w -= 20; // there is a button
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
      if (align !== 'right') for (let k = c + 1; k < COLS && x2 < a + tw && free(k); k++) { const z = s.C.sizeAt(k); if (z && !s.more.plain && !this.look(s.styleId(r, k)).fill) { const f = ctx.fillStyle; ctx.fillStyle = l.fill && k === c + 1 ? l.fill : col.main; ctx.fillRect(x2, Y, 1, h2 - 1); ctx.fillStyle = f; } x2 += z; }
      if (align !== 'left') for (let k = c - 1; k >= 0 && x1 > a && free(k); k--) { const z = s.C.sizeAt(k); if (z && !s.more.plain && !this.look(s.styleId(r, k)).fill) { const f = ctx.fillStyle; ctx.fillStyle = col.main; ctx.fillRect(x1 - 1, Y, 1, h2 - 1); ctx.fillStyle = f; } x1 -= z; }
    }
    ctx.save(); ctx.beginPath(); ctx.rect(x1, Y, x2 - x1, h2 - 1); ctx.clip(); ctx.fillText(o.text, a, y + base); this.lineUnder(l, a, tw, y + base); ctx.restore(); this.font = null;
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
  funnel(x, y, on, r, c) {
    const { ctx, col } = this;
    this.buttons.push({ x, y, w: 18, h: 18, r, c });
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
      line(act, 2, col.accent);
      const a = view.ranges.at(-1);
      if (!many && !view.file.readonly && !view.drag?.fill) { const [x, y, z, t] = rect(a), big = view.touch ? 6 : 3.5; if (a.r2 < ROWS - 1 && a.c2 < COLS - 1) { const hx = x + z - 1, hy = y + t - 1; ctx.fillStyle = col.main; ctx.beginPath(); if (view.touch) ctx.arc(hx, hy, big + 2, 0, 7); else ctx.rect(hx - big - 1, hy - big - 1, 2 * big + 2, 2 * big + 2); ctx.fill(); ctx.fillStyle = col.accent; ctx.beginPath(); if (view.touch) ctx.arc(hx, hy, big, 0, 7); else ctx.rect(hx - big, hy - big, 2 * big, 2 * big); ctx.fill(); } }
      else if (a.r2 === ROWS - 1 || a.c2 === COLS - 1) { /* whole rows and columns have no corner to pull */ }
    }
    const x = view.sheet.cell(view.at.r, view.at.c), src = x?.from || (x?.arr ? x : null);
    if (src?.arr && here && !view.editing) line({ r1: src.r, c1: src.c, r2: src.r + src.arr.h - 1, c2: src.c + src.arr.w - 1 }, 1, col.accent, [3, 3]);
    if (view.clip?.sheet === view.sheet.id && view.clip.live) line(view.clip.area, 1.5, col.ink, [5, 4]);
    if (view.drag?.fill) line(view.drag.fill, 1.5, col.accent, [4, 3]);
    if (view.drag?.to) line(view.drag.to, 2, col.accent);
  }
  heads(rows, cols) {
    const { ctx, col, sheet: s, view, w: W, h: H } = this, hw = this.headW, font = '12px Inter, system-ui, sans-serif';
    ctx.fillStyle = col.main; ctx.fillRect(0, 0, W, HEAD); ctx.fillRect(0, 0, hw, H);
    ctx.fillStyle = col.grid; ctx.fillRect(0, HEAD - 1, W, 1); ctx.fillRect(hw - 1, 0, 1, H);
    const at = (list, p, a, b, whole) => { let k = 0; for (const x of list) if (x[a] <= p && x[b] >= p) k = Math.max(k, whole(x) ? 2 : 1); return k; };
    const wholeC = (x) => x.r1 === 0 && x.r2 === ROWS - 1, wholeR = (x) => x.c1 === 0 && x.c2 === COLS - 1;
    this.pen(font);
    for (const g of cols) { ctx.save(); ctx.beginPath(); ctx.rect(g.a, 0, g.b - g.a, HEAD); ctx.clip(); this.font = null; this.pen(font); for (const c of g.list) { const k = at(view.ranges, c.p, 'c1', 'c2', wholeC); if (k) { ctx.fillStyle = k === 2 ? col.accent : col.on; ctx.fillRect(c.at - 1, 0, c.size + 1, HEAD - 1); } ctx.fillStyle = k === 2 ? col.main : k ? col.ink : col.dim; const t = colName(c.p), tw = this.width(t, font); if (tw < c.size) ctx.fillText(t, c.at + (c.size - tw) / 2 - 0.5, 17); if (!k) { ctx.fillStyle = col.grid; ctx.fillRect(c.at + c.size - 1, 7, 1, HEAD - 14); } if (c.p > 0 && !s.C.sizeAt(c.p - 1)) this.gap(c.at, 6, true); } ctx.restore(); }
    for (const g of rows) { ctx.save(); ctx.beginPath(); ctx.rect(0, g.a, hw, g.b - g.a); ctx.clip(); this.font = null; this.pen(font); for (const r of g.list) { const k = at(view.ranges, r.p, 'r1', 'r2', wholeR); if (k) { ctx.fillStyle = k === 2 ? col.accent : col.on; ctx.fillRect(0, r.at - 1, hw - 1, r.size + 1); } ctx.fillStyle = k === 2 ? col.main : k ? col.ink : s.filter && s.R.filtered.size && r.p > s.filter.range.r1 && r.p <= s.filter.range.r2 ? col.accent : col.dim; const t = String(r.p + 1), tw = this.width(t, font); if (r.size >= 12) ctx.fillText(t, (hw - tw) / 2 - 0.5, r.at + r.size / 2 + 4); if (r.p > 0 && !s.R.sizeAt(r.p - 1) && s.hidden(r.p - 1) === 1) this.gap(6, r.at, false); } ctx.restore(); }
    this.font = null;
    ctx.fillStyle = col.main; ctx.fillRect(0, 0, hw - 1, HEAD - 1);
    if (view.drag?.line) { ctx.fillStyle = col.accent; const { x, y } = view.drag.line; if (x !== undefined) ctx.fillRect(x - 1, 0, 2, H); else ctx.fillRect(0, y - 1, W, 2); }
  }
  /** Two short lines where something is hidden. */
  gap(x, y, down) { const { ctx, col } = this; ctx.fillStyle = col.mid; if (down) { ctx.fillRect(x - 3, y, 1, 13); ctx.fillRect(x + 1, y, 1, 13); } else { ctx.fillRect(x, y - 3, 13, 1); ctx.fillRect(x, y + 1, 13, 1); } }
}
const NAMED = { black: '#000000', red: '#d0021b', blue: '#1a4fd0', green: '#1b7a34', yellow: '#a98a00', magenta: '#b0179b', cyan: '#0a8a9a', white: '#ffffff' };

Object.assign(Sheets, { Grid, HEAD, REFS });
})();
