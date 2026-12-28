// Pages for paper. The same code that draws the cells on the screen draws them here, only that the pen writes a drawing with real
// letters and lines, which stays sharp at any size and whose text can be found in a PDF.
'use strict';

(() => {
const { Sheets } = globalThis;
const { Sheet, areaName, ui, countOf, ROWS, COLS } = Sheets;
const { dialog, toast } = ui, { row, part, input, select, tick, chips, hint, clean } = Sheets.panelParts;
const NS = 'http://www.w3.org/2000/svg', svg = (tag, a = {}) => { const e = document.createElementNS(NS, tag); for (const k in a) if (a[k] !== null && a[k] !== undefined) e.setAttribute(k, a[k]); return e; };
const PAPER = { a4: [794, 1123, 'A4'], letter: [816, 1056, 'Letter'], legal: [816, 1344, 'Legal'], a3: [1123, 1587, 'A3'], a5: [559, 794, 'A5'] }, MARGIN = { narrow: 34, wide: 96 }, FOOT = 26; // in pixels, 96 to the inch
const n2 = (v) => Math.round(v * 100) / 100;

/** A pen with the parts of a canvas that grid.js uses. It writes shapes instead of dots. */
class Pen {
  constructor(root, real) { this.root = this.at = root; this.real = real; this.stack = []; this.d = ''; this.clips = 0; this.fillStyle = this.strokeStyle = '#000000'; this.lineWidth = 1; this.globalAlpha = 1; this.lineCap = 'butt'; this.lineJoin = 'miter'; this.dash = []; this.font = '13px Inter'; }
  static ids = 0;
  add(tag, a) { const e = svg(tag, a); this.at.append(e); return e; }
  save() { this.stack.push([this.at, this.fillStyle, this.strokeStyle, this.lineWidth, this.globalAlpha, this.lineCap, this.lineJoin, this.dash, this.font]); }
  restore() { const s = this.stack.pop(); if (s) [this.at, this.fillStyle, this.strokeStyle, this.lineWidth, this.globalAlpha, this.lineCap, this.lineJoin, this.dash, this.font] = s; }
  group(a) { const g = svg('g', a); this.at.append(g); this.at = g; }
  translate(x, y) { this.group({ transform: `translate(${n2(x)} ${n2(y)})` }); }
  rotate(a) { this.group({ transform: `rotate(${n2((a * 180) / Math.PI)})` }); }
  scale(x, y) { this.group({ transform: `scale(${x} ${y})` }); }
  setTransform() { /* the drawing has its own size */ }
  setLineDash(l) { this.dash = l; }
  measureText(t) { this.real.font = this.font; return this.real.measureText(t); }
  beginPath() { this.d = ''; } closePath() { this.d += 'Z'; }
  moveTo(x, y) { this.d += `M${n2(x)} ${n2(y)}`; } lineTo(x, y) { this.d += `${this.d ? 'L' : 'M'}${n2(x)} ${n2(y)}`; }
  rect(x, y, w, h2) { this.d += `M${n2(x)} ${n2(y)}h${n2(w)}v${n2(h2)}h${n2(-w)}Z`; }
  roundRect(x, y, w, h2, r) { r = Math.max(0, Math.min(r, w / 2, h2 / 2)); this.d += `M${n2(x + r)} ${n2(y)}h${n2(w - 2 * r)}a${n2(r)} ${n2(r)} 0 0 1 ${n2(r)} ${n2(r)}v${n2(h2 - 2 * r)}a${n2(r)} ${n2(r)} 0 0 1 ${n2(-r)} ${n2(r)}h${n2(2 * r - w)}a${n2(r)} ${n2(r)} 0 0 1 ${n2(-r)} ${n2(-r)}v${n2(2 * r - h2)}a${n2(r)} ${n2(r)} 0 0 1 ${n2(r)} ${n2(-r)}Z`; }
  arc(x, y, r, a, b) { const at = (t) => `${n2(x + r * Math.cos(t))} ${n2(y + r * Math.sin(t))}`, all = Math.abs(b - a) >= Math.PI * 2 - 0.01; if (all) { this.d += `M${n2(x - r)} ${n2(y)}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`; return; } let turn = b - a; while (turn < 0) turn += Math.PI * 2; this.d += `${this.d ? 'L' : 'M'}${at(a)}A${r} ${r} 0 ${turn > Math.PI ? 1 : 0} 1 ${at(b)}`; }
  soft() { return this.globalAlpha < 1 ? this.globalAlpha : null; }
  fill() { this.add('path', { d: this.d, fill: this.fillStyle, opacity: this.soft() }); }
  stroke() { this.add('path', { d: this.d, fill: 'none', stroke: this.strokeStyle, 'stroke-width': this.lineWidth, 'stroke-linecap': this.lineCap, 'stroke-linejoin': this.lineJoin, 'stroke-dasharray': this.dash.length ? this.dash.join(' ') : null, opacity: this.soft() }); }
  clip() { const id = `als-clip${++Pen.ids}`, c = svg('clipPath', { id }); c.append(svg('path', { d: this.d })); this.at.append(c); this.group({ 'clip-path': `url(#${id})` }); }
  fillRect(x, y, w, h2) { if (w > 0 && h2 > 0) this.add('rect', { x: n2(x), y: n2(y), width: n2(w), height: n2(h2), fill: this.fillStyle, opacity: this.soft() }); }
  strokeRect(x, y, w, h2) { this.add('rect', { x: n2(x), y: n2(y), width: n2(w), height: n2(h2), fill: 'none', stroke: this.strokeStyle, 'stroke-width': this.lineWidth }); }
  fillText(t, x, y) { const e = this.add('text', { x: n2(x), y: n2(y), fill: this.fillStyle, opacity: this.soft(), 'xml:space': 'preserve' }); e.style.font = this.font; e.textContent = t; }
}

/** The grid as it is on paper: always light, without buttons and corners. */
function paperGrid(grid) {
  const g = Object.create(grid);
  Object.defineProperties(g, { headW: { value: 0, writable: true }, headH: { value: 0, writable: true } });
  Object.assign(g, { paper: true, dark: false, looks: new Map(), widths: new Map(), zoom: 1, d: 1, font: null, filters: [], talks: null, buttons: [], places: new Map(), view: Object.create(grid.view, { hits: { value: null } }), col: { main: '#ffffff', side: '#f9f9f9', on: '#ececec', ink: '#0d0d0d', mid: '#5d5d5d', dim: '#737373', line: '#e2e2e2', red: '#c0271a', accent: '#11604f', grid: '#d4d4d4', refs: [], wash: '#ffdf7e', soft: '#eef6f3' } });
  return g;
}

/** How a sheet falls onto pages: { pages: [{ rows: [from, to], cols: [from, to] }], scale, … }. */
function layout(v, s = v.sheet) {
  const p = s.things.page.get('p') || {}, [w0, h0, name] = PAPER[p.paper] || PAPER.a4, [W, H] = p.turned ? [h0, w0] : [w0, h0], m = MARGIN[p.margin] ?? 58, foot = p.numbers === false ? 0 : FOOT;
  const [uh, uw] = s.used(true); let a = p.on?.[0] ? { ...p.on[0] } : { r1: 0, c1: 0, r2: uh - 1, c2: uw - 1 };
  if (!p.on?.[0]) for (const c of s.charts.values()) { const at = Sheets.chartSpot(c); a.r2 = Math.max(a.r2, s.R.under(at.y + at.h - 1)); a.c2 = Math.max(a.c2, s.C.under(at.x + at.w - 1)); }
  a = { r1: a.r1, c1: a.c1, r2: Math.min(a.r2, Math.max(uh - 1, p.on?.[0] ? 0 : a.r2)), c2: Math.min(a.c2, Math.max(uw - 1, p.on?.[0] ? 0 : a.c2)) };
  if (a.r2 < a.r1 || a.c2 < a.c1) return null;
  if (!p.on?.[0]) { // a text may reach over empty columns
    for (let r = a.r1; r <= Math.min(a.r2, a.r1 + 3000); r++) { const l = s.rows[r]?.cells; if (!l || s.hidden(r)) continue; const k = Math.min(l.length - 1, uw - 1), x = l[k]; if (typeof x?.val !== 'string' || s.mergedAt(r, k)) continue; const look = v.grid.look(s.styleId(r, k)); if (look.s.wrap || look.s.align === 'right' || look.turn) continue; const end = s.C.start(k) + v.grid.width(x.val.slice(0, 300), look.font) + 10; while (a.c2 < uw + 12 && s.C.start(a.c2) + s.C.sizeAt(a.c2) < end) a.c2++; }
  }
  const sum = (A, from, to) => A.start(to) + A.sizeAt(to) - A.start(from), wide = sum(s.C, a.c1, a.c2), room = W - 2 * m, high = H - 2 * m - foot, heads = Math.min(Number.isInteger(p.heads) ? p.heads : s.frozen[0], a.r2), hr = heads ? sum(s.R, 0, heads - 1) : 0;
  let scale = typeof p.fit === 'number' ? Math.max(0.1, Math.min(4, p.fit / 100)) : Math.min(1, room / wide); if (p.fit === 'page') scale = Math.min(scale, high / sum(s.R, a.r1, a.r2)); scale = Math.max(0.1, scale);
  const breaks = new Set((Array.isArray(p.breaks) ? p.breaks : []).map((k) => s.R.pos(Sheets.readName(String(k), ROWS))));
  const cut = (A, from, to, most, extra, own) => { const out = []; let at = from, start = from, used = 0; for (; at <= to; at++) { const z = A.sizeAt(at), full = most - (start >= extra[1] && extra[1] ? extra[0] : 0); if (at > start && (used + z > full + 0.5 || own?.has(at))) { out.push([start, at - 1]); start = at; used = 0; } used += z; if (out.length > 2000) break; } if (start <= to) out.push([start, to]); return out; };
  // A row of merged cells isn't cut in two if the page has room for it.
  const rows = cut(s.R, a.r1, a.r2, high / scale, [hr, heads], breaks), cols = cut(s.C, a.c1, a.c2, Math.max(room / scale, 30), [0, 0]);
  const pages = []; for (const c of cols) for (const r of rows) pages.push({ rows: r, cols: c });
  return { pages, rows, cols, scale, W, H, m, heads, foot, name: name + (p.turned ? ' landscape' : ''), p, a, hr };
}

/** One page as a drawing. */
function page(v, L, i, g = paperGrid(v.grid)) {
  const { sheet: s } = v, { rows: [r1, r2], cols: [c1, c2] } = L.pages[i], { W, H, m, scale, heads, foot } = L, out = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'als-paper', role: 'img', 'aria-label': `Page ${i + 1} of ${L.pages.length}` }), real = v.grid.ctx, was = real.font;
  out.append(svg('rect', { width: W, height: H, fill: '#ffffff' }));
  const root = svg('g', { transform: `translate(${m} ${m}) scale(${n2(scale * 1000) / 1000})` }); out.append(root);
  const again = heads && r1 >= heads, pieces = again ? [[0, heads - 1, 0], [r1, r2, L.hr]] : [[r1, r2, 0]], list = (A, a, b, at) => { const l = []; for (let p = a; p <= b; p++) { const z = A.sizeAt(p); if (z) l.push({ p, at: at + A.start(p) - A.start(a), size: z }); } return l; };
  const plain = s.more.plain; s.more.plain = !L.p.lines; // lines only if they are wanted
  try {
    for (const [a, b, y] of pieces) {
      g.ctx = new Pen(svg('g'), real); root.append(g.ctx.root); g.font = null;
      g.colX = (c) => s.C.start(c) - s.C.start(c1); g.rowY = (r) => y + s.R.start(r) - s.R.start(a);
      const R = list(s.R, a, b, y), C = list(s.C, c1, c2, 0); if (!R.length || !C.length) continue;
      const box = [-1, y - 1, C.at(-1).at + C.at(-1).size + 1, R.at(-1).at + R.at(-1).size - y + 1.5]; g.ctx.beginPath(); g.ctx.rect(...box); g.ctx.clip();
      g.w = box[2]; g.h = box[3] + y; g.pane(R, C, { a: 0, b: box[2] }, { a: y, b: y + box[3] });
      if (L.p.lines) { g.ctx.fillStyle = '#d4d4d4'; g.ctx.fillRect(-1, y - 1, 1, box[3]); if (!y) g.ctx.fillRect(-1, -1, box[2], 1); }
      if (a !== r1) continue;
      for (const c of s.charts.values()) { const at = Sheets.chartSpot(c), X = at.x - s.C.start(c1), Y = y + at.y - s.R.start(a); if (X >= box[2] || X + at.w <= 0 || Y >= y + box[3] || Y + at.h <= y) continue; const d = Sheets.chart(v.book, c, at.w, at.h, () => {}); d.setAttribute('x', X); d.setAttribute('y', Y); g.ctx.at.append(svg('rect', { x: X, y: Y, width: at.w, height: at.h, rx: 14, fill: '#ffffff', stroke: '#e2e2e2' }), d); }
    }
  } finally { if (plain === undefined) delete s.more.plain; else s.more.plain = plain; real.font = was; v.grid.font = null; }
  if (foot && L.pages.length > 1) { const t = svg('text', { x: W / 2, y: H - m + 4, 'text-anchor': 'middle', fill: '#737373' }); t.style.font = '11px Inter, system-ui, sans-serif'; t.textContent = `${i + 1} of ${L.pages.length}`; out.append(t); }
  return out;
}

Object.assign(Sheet.prototype, {
  /** Shows the pages, lets you choose, and hands them to the browser's own printing, where they can also be kept as a PDF. */
  on_print() {
    const v = this.view, s = v.sheet, ro = this.readonly; let at = 0, L = null;
    if (v.editing && !v.commit()) return;
    v.book.run();
    const show = h('div', { class: 'als-sheetview' }), form = h('div', { class: 'als-form' }), say = h('span', { class: 'als-hint', role: 'status' }), prev = h('button', { class: 'quiet', type: 'button', onclick: () => { at--; turn(); } }, 'Back'), next = h('button', { class: 'quiet', type: 'button', onclick: () => { at++; turn(); } }, 'Next');
    const turn = () => { L = layout(v); if (!L) { show.replaceChildren(hint('There is nothing on this sheet to print')); say.textContent = ''; go.disabled = true; return; } at = Math.max(0, Math.min(L.pages.length - 1, at)); show.replaceChildren(page(v, L, at)); say.textContent = `Page ${at + 1} of ${L.pages.length}${L.scale < 0.999 || L.scale > 1.001 ? `, at ${Math.round(L.scale * 100)}%` : ''}`; prev.disabled = !at; next.disabled = at === L.pages.length - 1; go.disabled = false; };
    const set = (o) => { if (ro) { const x = s.things.page; x.set('p', clean({ ...x.get('p'), ...o })); } else v.setThing('page', 'p', o, s); draw(); turn(); };
    const draw = () => {
      const p = s.things.page.get('p') || {}, on = p.on?.[0], sel = v.trimmed(v.range), many = sel.r1 !== sel.r2 || sel.c1 !== sel.c2, r = v.at.r, id = String(s.R.id(r)), has = (p.breaks || []).map(String).includes(id);
      form.replaceChildren(...[row('What', select('what', [['', 'The whole sheet'], ...(on ? [['keep', areaName(on)]] : []), ...(many && (!on || areaName(on) !== areaName(sel)) ? [['sel', `Only ${areaName(sel)}`]] : [])], on ? 'keep' : '', (k) => { if (k !== 'keep') set({ on: k ? [v.book.rangeOut(s, { sheet: s, ...sel })] : null }); })),
        row('Paper', select('paper', Object.entries(PAPER).map(([k, x]) => [k, x[2]]), p.paper || 'a4', (k) => set({ paper: k === 'a4' ? null : k }))), chips('turned', [['', 'Upright'], ['1', 'On its side']], p.turned ? '1' : '', (k) => set({ turned: k ? true : null })),
        row('Size', select('fit', [['', 'As wide as the page'], ['page', 'All on one page'], ['100', 'As it is'], ...(typeof p.fit === 'number' && p.fit !== 100 ? [[String(p.fit), `${p.fit}%`]] : []), ['own', 'Another size…']], p.fit === undefined || p.fit === 'width' ? '' : String(p.fit), (k) => { if (k === 'own') set({ fit: 80 }); else set({ fit: !k ? null : k === 'page' ? k : +k }); }), typeof p.fit === 'number' && input('pct', p.fit, (t) => { const n = Math.round(parseFloat(t)); if (n >= 10 && n <= 400) set({ fit: n }); }, { inputmode: 'numeric', 'aria-label': 'Percent' })),
        row('Edges', select('margin', [['', 'Normal'], ['narrow', 'Narrow'], ['wide', 'Wide']], p.margin || '', (k) => set({ margin: k || null }))), row('On every page', input('heads', Number.isInteger(p.heads) ? p.heads : s.frozen[0], (t) => { const n = Math.round(+t); if (n >= 0 && n <= 100) set({ heads: n }); }, { inputmode: 'numeric', 'aria-label': 'How many rows at the top are on every page' }), h('span', {}, 'top rows')),
        tick('lines', 'Lines between the cells', p.lines, (on2) => set({ lines: on2 || null })), tick('numbers', 'Page numbers', p.numbers !== false, (on2) => set({ numbers: on2 ? null : false })), r > 0 && tick('break', `A new page before row ${r + 1}`, has, (on2) => set({ breaks: (() => { const l = (p.breaks || []).map(String).filter((k) => k !== id); if (on2) l.push(id); return l.length ? l : null; })() })), tick('see', 'Show where the pages end in the sheet', !!v.grid.breaksOn, (on2) => this.showBreaks(on2))].filter(Boolean));
    };
    const go = h('button', { class: 'solid', type: 'button', onclick: () => { box.close(); this.printing(L); } }, 'Print or save as PDF');
    draw();
    const box = dialog('Print', h('div', { class: 'als-print-box' }, h('div', { class: 'als-print-look' }, show, h('div', { class: 'als-row' }, prev, say, next)), form), [h('button', { class: 'quiet', type: 'button', onclick: () => box.close() }, 'Close'), go], v.cell.box);
    box.classList.add('wide'); turn();
    box.addEventListener('keydown', (e) => { if (e.target.closest('input, select')) return; if (e.key === 'PageDown' && !next.disabled) next.click(); if (e.key === 'PageUp' && !prev.disabled) prev.click(); });
  },
  /** Puts all pages into the document, prints it, and takes them out again. */
  printing(L) {
    const v = this.view; if (!L) return;
    if (L.pages.length > 500) { toast(`These would be ${countOf(L.pages.length, 'page')}. Select a part first.`); return; }
    const dark = document.documentElement.classList.contains('als-dark'), g = paperGrid(v.grid), all = h('div', { class: 'als-printed' }), size = new CSSStyleSheet();
    size.replaceSync(`@page { size: ${L.name}; margin: 0 }`);
    document.documentElement.classList.remove('als-dark'); // the charts are drawn for paper too
    try { L.pages.forEach((_, i) => all.append(page(v, L, i, g))); } finally { document.documentElement.classList.toggle('als-dark', dark); }
    document.body.append(all); document.adoptedStyleSheets = [...document.adoptedStyleSheets, size]; document.documentElement.classList.add('als-prints');
    const end = () => { all.remove(); document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== size); document.documentElement.classList.remove('als-prints'); };
    this.printed = { pages: L.pages.length, end };
    addEventListener('afterprint', end, { once: true });
    setTimeout(() => { try { print(); } catch { end(); toast('Printing isn’t possible here'); } }, 50);
  },
  /** Lines in the sheet where pages end. */
  showBreaks(on) { const g = this.view.grid; g.breaksOn = !!on; g.breaksAt = null; g.ask(); },
});
/** Where pages end, for grid.js: the first rows and columns of the later pages, and which were put there by hand. */
Sheets.pageBreaks = (v) => { const L = layout(v); if (!L) return null; const own = new Set((L.p.breaks || []).map((k) => v.sheet.R.pos(Sheets.readName(String(k), ROWS)))); return { rows: L.rows.slice(1).map(([r]) => [r, own.has(r)]), cols: L.cols.slice(1).map(([c]) => c), a: L.a }; };
Object.assign(Sheets, { Pen, printLayout: layout, printPage: page });
})();
