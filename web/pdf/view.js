// The pages on the screen: where they are, drawing them when they are needed, marked text, and what lies over a page.
'use strict';

(() => {
const { ui } = Pdf, SVG = 'http://www.w3.org/2000/svg';
const s = (tag, props = {}) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(props)) if (v != null) e.setAttribute(k, v); return e; };
const GAP = 14, STEPS = [0.25, 0.33, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5, 6, 8], DOTS = 6e6;

/** One page. Its picture and all that lies over it are only there while it is near. */
class Sheet {
  constructor(view, id) {
    this.view = view; this.id = id; this.v = 0; this.have = null; this.notes = []; this.near = false;
    this.el = h('section', { class: 'alpdf-sheet', role: 'group' });
  }
  get page() { return this.view.doc.pages[this.i]; }
  measure() { const f = this.view.doc.frame(this.page), p = Pdf.place(f, 1, 0); this.w = p.w; this.h = p.h; this.m = p.m; this.inv = Pdf.back(p.m); this.box = f.box; }
  fill() {
    if (this.near) return;
    this.near = true;
    const svg = s('svg', { class: 'alpdf-lines', 'aria-hidden': 'true', viewBox: `0 0 ${this.w} ${this.h}`, preserveAspectRatio: 'none' });
    this.layer = {}; for (const k of ['hits', 'sel', 'black', 'draft']) svg.append((this.layer[k] = s('g', { class: `alpdf-${k}` })));
    this.canvas = h('canvas', { class: 'alpdf-paper', 'aria-hidden': 'true' }); this.detail = h('canvas', { class: 'alpdf-detail', 'aria-hidden': 'true', hidden: true });
    this.read = h('div', { class: 'alpdf-read' }); this.fields = h('div', { class: 'alpdf-fields' }); this.links = h('div', { class: 'alpdf-links' }); this.over = h('div', { class: 'alpdf-over' }); this.said = h('div', { class: 'alpdf-said' });
    this.el.replaceChildren(this.canvas, this.detail, this.read, svg, this.links, this.fields, this.over, this.said);
    this.have = this.sharp = null; this.words = undefined;
    this.view.app.dress(this); this.view.drawSel(this);
    this.loadText();
  }
  async loadText() {
    const v = this.v, { engine } = this.view.app;
    try {
      const t = await engine.text(this.i); if (!this.near || v !== this.v || engine !== this.view.app.engine) return;
      this.words = t; this.view.app.search?.paint(this);
      const parts = await engine.reading(this.i); if (!this.near || v !== this.v || engine !== this.view.app.engine) return;
      this.read.replaceChildren(...parts.map((p) => (p.tag === 'figure' ? h('p', { role: 'img', 'aria-label': p.text }) : h(p.tag === 'li' ? 'p' : p.tag, {}, p.text))));
      if (!parts.length) this.read.append(h('p', {}, 'There is no text on this page. It may be a scanned picture.'));
    } catch (e) { if (!(e instanceof Pdf.Stopped)) this.words = { s: '', q: new Float32Array(), ids: new Int32Array(), lines: [] }; }
  }
  empty() { if (!this.near) return; this.near = false; this.job?.stop(); this.canvas.width = this.detail.width = 0; this.el.replaceChildren(); this.layer = this.have = this.sharp = this.canvas = this.detail = this.read = this.fields = this.links = this.over = this.said = null; }
  tell(notes) {
    if (!this.said || this.notes.join() === notes.join() && this.said.firstChild) return;
    this.notes = notes;
    this.said.replaceChildren(...(notes.length ? [h('p', {}, notes.join(' '), ' ', !Pdf.inApp() && ui.button('Open it with the browser’s own viewer', () => this.view.app.browserView(), 'alpdf-text'))] : []));
  }
}

class View {
  constructor(app) {
    this.app = app; this.sheets = []; this.zoom = (!app.phone && app.prefs.zoom) || 'width'; this.k = 96 / 72; this.at = 0; this.sel = null;
    this.stack = h('div', { class: 'alpdf-stack' }); this.el = h('div', { class: 'alpdf-view', tabindex: '0', role: 'document', 'aria-label': 'The pages' }, this.stack);
    let wait = 0; this.el.addEventListener('scroll', () => { wait ||= requestAnimationFrame(() => { wait = 0; this.look(); }); }, { passive: true });
    this.sizes = new ResizeObserver(() => { const w = this.el.clientWidth, t = this.el.clientHeight; if (!w || (w === this.wide && t === this.tall)) return; if (this.sheets.length) { this.layout(this.keep()); if (this.leans) this.reveal(...this.leans()); } }); this.sizes.observe(this.el);
    this.el.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); this.turn = (this.turn || 0) - e.deltaY * (e.deltaMode ? 20 : 1); this.zoomTo(this.scale * Math.exp(Math.max(-0.4, Math.min(0.4, -e.deltaY * (e.deltaMode ? 0.05 : 0.0025)))), [e.clientX, e.clientY]); }, { passive: false });
  }
  get doc() { return this.app.book.doc; }
  get scale() { return this.k * 72 / 96; }

  /** Takes the pages as they are now. Those that stay keep their pictures. `all` throws those away as well. */
  build(all = false) {
    const had = all ? new Map() : new Map(this.sheets.map((x) => [x.id, x])), was = this.sheets.length ? this.keep() : null;
    this.sheets = this.doc.pages.map((p, i) => { const id = p.ref ? p.ref.num : `d${i}`, x = had.get(id) || new Sheet(this, id); had.delete(id); x.i = i; const w = x.w, t = x.h, m = String(x.m); x.measure(); if (w !== undefined && (x.w !== w || x.h !== t || String(x.m) !== m)) x.empty(); return x; });
    for (const x of had.values()) x.empty();
    const names = Pdf.labels(this.doc), n = this.sheets.length; this.names = names;
    for (const x of this.sheets) x.el.setAttribute('aria-label', `Page ${names?.[x.i] || x.i + 1} of ${n}`);
    // Putting an element in anew takes the cursor out of it, so this is only done if something moved.
    if (this.stack.childElementCount !== this.sheets.length || this.sheets.some((x, i) => this.stack.children[i] !== x.el)) this.stack.replaceChildren(...this.sheets.map((x) => x.el));
    if (this.sel && all) this.sel = null;
    this.layout(was);
  }
  /** Where somebody is, so that the same place can be shown after everything got another size. */
  keep(at = null) {
    const r = this.el.getBoundingClientRect(), [cx, cy] = at || [r.left + this.el.clientWidth / 2, r.top + 8], x = this.sheetAt(cy - r.top + this.el.scrollTop); if (!x) return null;
    const q = x.el.getBoundingClientRect(); return { id: x.id, i: x.i, fx: (cx - q.left) / (q.width || 1), fy: (cy - q.top) / (q.height || 1), cx: cx - r.left, cy: cy - r.top };
  }
  back(to) {
    if (!to) return;
    const x = this.sheets.find((q) => q.id === to.id) || this.sheets[Math.min(to.i, this.sheets.length - 1)]; if (!x) return;
    this.el.scrollTop = x.top + to.fy * x.h * this.k - to.cy; if (this.stack.offsetWidth > this.el.clientWidth) this.el.scrollLeft = x.el.offsetLeft + to.fx * x.w * this.k - to.cx;
  }
  /** How large the pages are if they are as wide as the window. */
  get fits() { const wide = this.el.clientWidth; return Math.min((wide - (wide < 700 ? 12 : 40)) / Math.max(...this.sheets.map((x) => x.w)), 1.35 * 96 / 72); }
  layout(to = null) {
    const wide = this.el.clientWidth, tall = this.el.clientHeight; if (!wide || !this.sheets.length) return; this.wide = wide; this.tall = tall;
    const side = wide < 700 ? 6 : 20, most = Math.max(...this.sheets.map((x) => x.w)), all = this.sheets.reduce((n, x) => n + x.h, 0);
    let k = this.zoom === 'width' ? Math.min((wide - 2 * side) / most, 1.35 * 96 / 72) : this.zoom === 'page' ? Math.min((wide - 2 * side) / most, (tall - 2 * GAP) / Math.max(...this.sheets.map((x) => x.h))) : this.zoom * 96 / 72;
    // Browsers can't show anything that is higher than some million dots.
    k = Math.max(0.05, Math.min(k, 8 * 96 / 72, 16e6 / all));
    this.k = k; const w = Math.max(wide, Math.ceil(most * k - (this.app.phone ? 0.01 : 0)) + 2 * side); let top = GAP;
    this.stack.style.setProperty('--k', k); this.stack.style.width = `${w}px`;
    for (const x of this.sheets) { x.top = top; const pw = Math.round(x.w * k), ph = Math.round(x.h * k); Object.assign(x.el.style, { top: `${top}px`, left: `${Math.round((w - pw) / 2)}px`, width: `${pw}px`, height: `${ph}px` }); top += ph + GAP; }
    this.stack.style.height = `${top}px`;
    this.back(to); this.look(); this.app.bars?.zoomed();
  }
  zoomTo(z, at = null) {
    const to = this.keep(at || (() => { const r = this.el.getBoundingClientRect(); return [r.left + this.el.clientWidth / 2, r.top + this.el.clientHeight / 2]; })());
    this.zoom = typeof z === 'number' ? Math.max(0.1, Math.min(8, z)) : z; if (!this.app.phone) this.app.keepPrefs({ zoom: typeof z === 'number' ? this.zoom : z }); this.layout(to);
  }
  /** On a phone a page is as wide as the screen, and then nobody can read what they write on it. `at` tells the page, the box in it, and the
   *  size of the letters. Without it the pages go back to how they were, if nobody goes on writing somewhere else. */
  lean(at = null) {
    if (!this.app.phone) return; clearTimeout(this.leaves); this.leans = at && (() => at().slice(0, 2));
    if (!at) { if (this.was) this.leaves = setTimeout(() => { const { was } = this; if (!was || this.dead) return; this.was = null; this.zoom = was; this.glide(() => this.layout(this.keep())); }, 250); return; }
    const k = 16 / Math.max(4, at()[2]); if (this.k < k * 0.9) { this.was ??= this.zoom; this.glide(() => { this.zoom = Math.min(8, k * 72 / 96); this.layout(); this.reveal(...this.leans()); }, at()[0]); } else this.reveal(...this.leans());
  }
  /** Goes to another size without a jump. */
  glide(f, i = this.at) {
    const x = this.sheets[i], a = x.el.getBoundingClientRect(); f(); const b = x.el.getBoundingClientRect(); if (ui.still() || !b.width || Math.abs(a.width - b.width) < 2) return;
    x.el.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 180, easing: ui.EASE });
  }
  /** Twice on the same place shows it large, and twice again the whole width. */
  twice(cx, cy) { const to = this.keep([cx, cy]); this.glide(() => { this.zoom = this.k > this.fits * 1.1 ? 'width' : Math.max(this.fits * 2.2, 1.5) * 72 / 96; this.layout(to); }); }
  zoomStep(by) { const z = this.scale; this.zoomTo(by > 0 ? STEPS.find((v) => v > z * 1.02) || 8 : [...STEPS].reverse().find((v) => v < z * 0.98) || 0.1); }
  /** The page at this height. */
  sheetAt(y) { let a = 0, z = this.sheets.length - 1; while (a < z) { const m = (a + z + 1) >> 1; if (this.sheets[m].top - GAP / 2 <= y) a = m; else z = m - 1; } return this.sheets[a]; }

  /** After scrolling: what is near gets filled, what is far is let go. */
  look() {
    if (!this.sheets.length || !this.el.clientHeight) return;
    const y = this.el.scrollTop, t = this.el.clientHeight, a = this.sheetAt(y).i, z = this.sheetAt(y + t).i, now = this.sheetAt(y + t * 0.4).i;
    this.seen = [a, z];
    for (const x of this.sheets) { if (x.i >= a - 1 && x.i <= z + 1) x.fill(); else if (x.near && (x.i < a - 4 || x.i > z + 4) && !x.el.contains(document.activeElement)) x.empty(); }
    if (now !== this.at || !this.told) { this.at = now; this.told = true; this.app.bars?.turned(); this.app.side?.turned(); }
    this.app.remember();
    clearTimeout(this.soon); this.soon = setTimeout(() => this.pump(), 40); if (!this.job) this.pump();
  }
  go(i, { x = null, y = null, smooth = false } = {}) {
    const p = this.sheets[Math.max(0, Math.min(this.sheets.length - 1, i))]; if (!p) return;
    let top = p.top - GAP, left = null; if (y !== null) { const q = Pdf.put(p.m, x ?? p.box[0], y); top = p.top + q[1] * this.k - 24; if (x !== null) left = p.el.offsetLeft + q[0] * this.k - 40; }
    this.el.scrollTo({ top, ...(left !== null && this.stack.offsetWidth > this.el.clientWidth ? { left } : {}), behavior: smooth && !ui.still() && Math.abs(top - this.el.scrollTop) < 3000 ? 'smooth' : 'instant' });
  }
  /** Brings a box of a page into view, if it isn't. */
  reveal(i, box) {
    const x = this.sheets[i]; if (!x) return; const r = Pdf.around(x.m, box).map((v) => v * this.k), top = x.top + r[1], end = x.top + r[3], a = this.el.scrollTop, t = this.el.clientHeight, left = x.el.offsetLeft + r[0], right = x.el.offsetLeft + r[2];
    if (top < a + 50 || end > a + t - 30) this.el.scrollTop = top - t * 0.35;
    if (left < this.el.scrollLeft + 10 || right > this.el.scrollLeft + this.el.clientWidth - 10) this.el.scrollLeft = left - (this.app.phone ? Math.max(12, Math.min(60, (this.el.clientWidth - right + left) / 2)) : 60);
    this.look();
  }

  // ---- drawing, one thing at a time ---------------------------------------------------------------------------------------------

  /** These pages look different now, or all of them. */
  stale(ids = null, ink = false) { for (const x of this.sheets) if (!ids || ids.has(x.id)) { x.v++; if (ink) { x.words = undefined; if (x.near) x.loadText(); } if (x.near) this.app.dress(x); } this.pump(); }
  want(x) {
    const dpr = Math.min(3, (globalThis.devicePixelRatio || 1) * (globalThis.visualViewport?.scale || 1)), full = this.k * dpr, most = Math.sqrt(DOTS / (x.w * x.h)), k = Math.min(full, most);
    return { k, full, key: `${x.v} ${k.toFixed(4)}` };
  }
  /** The part that is seen, if the picture of the whole page is too coarse. */
  part(x, w) {
    if (w.full <= w.k * 1.05) return null;
    const y = this.el.scrollTop - x.top, l = this.el.scrollLeft - x.el.offsetLeft, d = w.full / this.k, more = 120, W = Math.ceil(x.w * w.full), H = Math.ceil(x.h * w.full), a = Math.max(0, Math.floor((l - more) * d)), b = Math.max(0, Math.floor((y - more) * d)), c = Math.min(W, Math.ceil((l + this.el.clientWidth + more) * d)), e = Math.min(H, Math.ceil((y + this.el.clientHeight + more) * d));
    if (c - a < 8 || e - b < 8) return null;
    const had = x.sharp; if (had && had.v === x.v && had.full === w.full && had.r[0] <= Math.max(0, a + (more - 10) * d) && had.r[1] <= Math.max(0, b + (more - 10) * d) && had.r[0] + had.r[2] >= Math.min(W, c - (more - 10) * d) && had.r[1] + had.r[3] >= Math.min(H, e - (more - 10) * d)) return 'fine';
    return [a, b, c - a, e - b];
  }
  next() {
    if (!this.seen) return null;
    const [a, z] = this.seen, l = []; for (let i = a; i <= z; i++) l.push(this.sheets[i]); l.sort((p, q) => Math.abs(p.i - this.at) - Math.abs(q.i - this.at));
    for (const x of l) if (x?.near && x.have !== this.want(x).key) return [x];
    for (const x of l) if (x?.near) { const w = this.want(x), r = this.part(x, w); if (r === null) { if (x.sharp) { x.sharp = null; x.detail.hidden = true; x.detail.width = 0; } } else if (r !== 'fine') return [x, r]; }
    for (const i of [z + 1, a - 1]) { const x = this.sheets[i]; if (x?.near && x.have !== this.want(x).key) return [x]; }
    return null;
  }
  async pump() {
    if (this.dead) return;
    if (this.job) { const { x } = this.job; if (!x.near) this.job.run.stop(); return; }
    const todo = this.next(), { engine } = this.app;
    if (!todo) { this.idle?.(); if (!this.quiet) { this.quiet = true; this.app.side?.draw(); } return; }
    this.quiet = false;
    const [x, rect] = todo, w = this.want(x), without = this.app.tools?.lifted(x) || [], run = engine.render({ page: x.i, k: rect ? w.full : w.k, without, ...(rect ? { rect } : {}) }), v = x.v;
    this.job = { x, run }; x.job = run;
    let out = null, bad = null; try { out = await run; } catch (e) { bad = e; }
    this.job = null; if (x.job === run) x.job = null;
    if (x.near && engine === this.app.engine && !(bad instanceof Pdf.Stopped)) {
      if (rect) { if (out && v === x.v) { x.sharp = { v, full: w.full, r: rect }; this.put(x.detail, out.picture); const d = w.full / this.k, pw = x.w * w.full, ph = x.h * w.full; Object.assign(x.detail.style, { left: `${rect[0] / pw * 100}%`, top: `${rect[1] / ph * 100}%`, width: `${rect[2] / pw * 100}%`, height: `${rect[3] / ph * 100}%` }); void d; x.detail.hidden = false; } else x.sharp = { v, full: w.full, r: rect }; } else {
        x.have = `${v} ${w.k.toFixed(4)}`; if (out) { this.put(x.canvas, out.picture); x.tell(out.notes); if (x.sharp && x.sharp.v !== v) x.detail.hidden = true; } else x.tell([bad?.message || 'This page can’t be shown.']);
        x.el.classList.add('drawn'); this.app.tools?.drawn(x, v, without);
      }
    } else out?.picture.close?.();
    // A page that is quick to draw shouldn't hold back what is clicked.
    await new Promise((r) => requestAnimationFrame(r)); this.pump();
  }
  put(c, p) { c.width = p.width; c.height = p.height; c.getContext('2d').drawImage(p, 0, 0); p.close?.(); }

  // ---- places -------------------------------------------------------------------------------------------------------------------------

  /** From the screen to a page: { sheet, i, x, y } in the measure of the page. */
  place(cx, cy) {
    const r = this.el.getBoundingClientRect(), x = this.sheetAt(cy - r.top + this.el.scrollTop); if (!x) return null;
    const q = x.el.getBoundingClientRect(), px = (cx - q.left) / this.k, py = (cy - q.top) / this.k, [a, b] = Pdf.put(x.inv, px, py);
    return { sheet: x, i: x.i, x: a, y: b, px, py, on: px >= 0 && py >= 0 && px <= x.w && py <= x.h };
  }
  /** A box of a page as left, top, width and height in hundredths of the page. */
  spot(x, box) { const [a, b, c, d] = Pdf.around(x.m, box); return { left: `${a / x.w * 100}%`, top: `${b / x.h * 100}%`, width: `${(c - a) / x.w * 100}%`, height: `${(d - b) / x.h * 100}%` }; }
  line(x, quads) { return quads.map((q) => { const p = (i) => Pdf.put(x.m, q[i], q[i + 1]).map((v) => v.toFixed(2)).join(' '); return `M${p(0)}L${p(2)}L${p(6)}L${p(4)}Z`; }).join(''); }
  path(d, props = {}) { return s('path', { d, ...props }); }

  // ---- marked text -----------------------------------------------------------------------------------------------------------------------

  text(i) { const x = this.sheets[i]; if (!x) return null; return (x.words ||= Pdf.textOf(this.doc, x.page)); }
  /** The letter that is nearest: the place before or behind it. `far` says how far away it is, in sizes of the letters. */
  letter(i, x, y) {
    const t = this.text(i); let best = null, far = Infinity;
    for (const l of t.lines) {
      const along = l.ux * x + l.uy * y, off = -l.uy * x + l.ux * y, up = off - l.off, a = Math.min(l.x, l.end), b = Math.max(l.x, l.end), dy = up > 0.9 * l.size ? up - 0.9 * l.size : up < -0.3 * l.size ? -0.3 * l.size - up : 0, dx = along < a ? a - along : along > b ? along - b : 0, d = Math.hypot(dx * 0.7, dy * 1.6);
      if (d < far) { far = d; best = l; }
    }
    if (!best) return null;
    const { q } = t; let at = best.from, near = Infinity, on = best.from;
    const along = best.ux * x + best.uy * y;
    for (let k = best.from; k < best.to; k++) { if (t.s[k] === '\n') continue; const o = k * 5, p = best.ux * q[o] + best.uy * q[o + 1], e = p + best.ux * q[o + 2] + best.uy * q[o + 3]; if (Math.abs(along - p) < near) { near = Math.abs(along - p); at = k; } if (Math.abs(along - e) < near) { near = Math.abs(along - e); at = k + 1; } if (along >= Math.min(p, e) && along < Math.max(p, e)) on = k; }
    return { i, at, on, line: best, far: far / best.size };
  }
  /** `a` and `z` are { i, at }. */
  select(a, z) { const same = this.sel && a && this.sel.a.i === a.i && this.sel.a.at === a.at && this.sel.z.i === z.i && this.sel.z.at === z.at; if (same) return; const was = this.sel; this.sel = a && (a.i !== z.i || a.at !== z.at) ? { a, z } : null; if (!was && !this.sel) return; for (const x of this.sheets) if (x.near) this.drawSel(x); this.app.bars?.selected(); this.app.tools?.grips(); }
  get range() { if (!this.sel) return null; const { a, z } = this.sel; return a.i < z.i || (a.i === z.i && a.at <= z.at) ? [a, z] : [z, a]; }
  /** What is marked on each page: [i, from, to]. */
  *parts() { const r = this.range; if (!r) return; for (let i = r[0].i; i <= r[1].i; i++) { const t = this.text(i), a = i === r[0].i ? r[0].at : 0, z = i === r[1].i ? r[1].at : t.s.length; if (z > a) yield [i, a, z]; } }
  drawSel(x) {
    const r = this.range; let d = '';
    if (r && x.i >= r[0].i && x.i <= r[1].i) { const t = this.text(x.i); d = this.line(x, Pdf.quads(t, x.i === r[0].i ? r[0].at : 0, x.i === r[1].i ? r[1].at : t.s.length)); }
    if (d || x.layer.sel.firstChild) x.layer.sel.replaceChildren(...(d ? [this.path(d)] : []));
  }
  word({ i, on }) { const t = this.text(i), is = (c) => c !== undefined && /[\p{L}\p{N}\p{M}'’_]/u.test(c); let a = on, z = on + 1; if (is(t.s[on])) { while (is(t.s[a - 1])) a--; while (is(t.s[z])) z++; } return [a, z]; }
  copied() { const out = []; for (const [i, a, z] of this.parts()) out.push(Pdf.copyOf(this.text(i), a, z)); return out.join('\n\n'); }
  selectAll() { const n = this.sheets.length - 1; this.select({ i: 0, at: 0 }, { i: n, at: this.text(n).s.length }); }
  /** One letter, word or line further, for the keyboard. */
  extend(key, word) {
    if (!this.sel) { const i = this.at, t = this.text(i); if (!t.lines.length) return; this.sel = { a: { i, at: 0 }, z: { i, at: 0 } }; }
    let { i, at } = this.sel.z; const t = this.text(i), n = t.s.length;
    if (key === 'ArrowRight') { if (word) { while (at < n && /\s/.test(t.s[at])) at++; while (at < n && !/\s/.test(t.s[at])) at++; } else at++; } else if (key === 'ArrowLeft') { if (word) { while (at > 0 && /\s/.test(t.s[at - 1])) at--; while (at > 0 && !/\s/.test(t.s[at - 1])) at--; } else at--; } else {
      const l = t.lines.findIndex((q) => at >= q.from && at <= q.to), m = t.lines[l + (key === 'ArrowDown' ? 1 : -1)], now = t.lines[l];
      if (now && m) at = Math.min(m.to, m.from + (at - now.from)); else at = key === 'ArrowDown' ? n + 1 : -1;
    }
    if (at > n && i < this.sheets.length - 1) { i++; at = 0; } else if (at < 0 && i > 0) { i--; at = this.text(i).s.length; }
    const { a } = this.sel; this.select(a, { i, at: Math.max(0, Math.min(this.text(i).s.length, at)) });
    const q = Pdf.quads(this.text(i), Math.max(0, at - 1), at + 1)[0]; if (q) this.reveal(i, Pdf.upright([Math.min(q[0], q[4]), Math.min(q[1], q[5]), Math.max(q[2], q[6]), Math.max(q[3], q[7])]));
  }
  close() { this.dead = true; this.sizes.disconnect(); clearTimeout(this.soon); this.job?.run.stop(); for (const x of this.sheets) x.empty(); }
}
Object.assign(Pdf, { View, svgOf: s });
})();
