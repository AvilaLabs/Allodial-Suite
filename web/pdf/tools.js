// What the mouse, the pen, a finger and the keyboard do on the pages: marking text, following links, filling in fields, and
// putting marks on a page and changing them.
'use strict';

(() => {
const { ui, Trouble, upright } = Pdf, { button, tool, menu, popup, closePopup, toast, mark, dialog } = ui;
const NAMES = { select: 'Select', highlight: 'Highlight', underline: 'Underline', strike: 'Strikethrough', note: 'Note', text: 'Write text', draw: 'Draw', box: 'Rectangle', oval: 'Oval', line: 'Line', arrow: 'Arrow', tick: 'Tick', cross: 'Cross', dot: 'Dot', picture: 'Picture', black: 'Black out', crop: 'Crop' };
const KEYS = { v: 'select', h: 'highlight', u: 'underline', s: 'strike', n: 'note', t: 'text', d: 'draw', r: 'box', o: 'oval', l: 'line', a: 'arrow', x: 'tick' };
const COLORS = { Yellow: [1, 0.86, 0.25], Green: [0.45, 0.85, 0.45], Blue: [0.15, 0.4, 0.9], Pink: [0.96, 0.5, 0.72], Red: [0.8, 0.1, 0.1], Grey: [0.45, 0.45, 0.45], Black: [0, 0, 0] };
const css = (c) => (c?.length === 3 ? `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})` : c?.length === 1 ? `rgb(${Array(3).fill(Math.round(c[0] * 255)).join(' ')})` : '#000');
const HINTS = { highlight: 'Wipe over the words.', underline: 'Wipe under the words.', strike: 'Wipe over the words.', note: 'Tap where the note goes.', text: 'Tap where the text goes.', tick: 'Tap where it goes.', cross: 'Tap where it goes.', dot: 'Tap where it goes.', box: 'Pull it over the page.', oval: 'Pull it over the page.', line: 'Pull it over the page.', arrow: 'Pull it to where it points.' }; // on a phone
const TEXTUAL = new Set(['highlight', 'underline', 'strike']), SHAPES = new Set(['box', 'oval', 'line', 'arrow']), SIGNS = new Set(['tick', 'cross', 'dot']);
const START = { highlight: { color: COLORS.Yellow }, underline: { color: COLORS.Green }, strike: { color: COLORS.Red }, note: { color: COLORS.Yellow }, text: { color: COLORS.Black, size: 12 }, draw: { color: COLORS.Blue, width: 2 }, box: { color: COLORS.Red, width: 2 }, oval: { color: COLORS.Red, width: 2 }, line: { color: COLORS.Red, width: 2 }, arrow: { color: COLORS.Red, width: 2 }, tick: { color: COLORS.Black, size: 14 }, cross: { color: COLORS.Black, size: 14 }, dot: { color: COLORS.Black, size: 14 } };
const when = (d) => (d ? d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');

class Tools {
  constructor(app) {
    this.app = app; this.kind = 'select'; this.on = null; this.held = new Map(); this.black = [];
    const { el } = app.view;
    el.addEventListener('pointerdown', (e) => this.down(e)); el.addEventListener('pointermove', (e) => this.move(e)); el.addEventListener('pointerup', (e) => this.up(e)); el.addEventListener('pointercancel', () => this.stop());
    el.addEventListener('contextmenu', (e) => this.context(e)); el.addEventListener('dblclick', (e) => e.preventDefault()); el.addEventListener('dragstart', (e) => e.preventDefault());
    el.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { this.stop(); const [a, b] = e.touches; this.view.was = null; this.pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, z: app.view.scale, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; } }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (this.pinch && e.touches.length === 2) { if (e.cancelable) e.preventDefault(); const [a, b] = e.touches, p = this.pinch, x = (a.clientX + b.clientX) / 2, y = (a.clientY + b.clientY) / 2, z = p.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / p.d; cancelAnimationFrame(p.wait); p.wait = requestAnimationFrame(() => { if (Math.abs(z / app.view.scale - 1) > 0.01) app.view.zoomTo(z, [x, y]); el.scrollLeft -= x - p.x; el.scrollTop -= y - p.y; p.x = x; p.y = y; }); } else if (this.act) e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchend', (e) => { if (e.touches.length < 2 && this.pinch) { this.pinch = null; if (app.phone && app.view.k < app.view.fits) app.view.glide(() => { app.view.zoom = 'width'; app.view.layout(app.view.keep()); }); } });
  }
  get view() { return this.app.view; } get doc() { return this.app.book.doc; }
  style(kind) { return { ...START[kind], ...this.app.prefs.marks?.[kind] }; }
  keepStyle(kind, c) { const { marks = {} } = this.app.prefs; this.app.keepPrefs({ marks: { ...marks, [kind]: { ...marks[kind], ...c } } }); }

  choose(kind) {
    if (kind !== 'select' && !this.app.may()) return;
    this.write?.done();
    if (TEXTUAL.has(kind) && this.view.sel) { this.markText(kind); return; }
    if (kind === 'black' && this.view.sel) this.blackSel();
    if (kind === 'picture') { this.app.pickPicture(); return; }
    this.kind = kind; this.crop = null; this.view.el.dataset.tool = kind; this.pick(null); this.view.el.style.cursor = '';
    if (kind !== 'select') this.view.select(null);
    if (this.app.phone && HINTS[kind]) toast(HINTS[kind]);
    this.app.bars.tool();
  }

  // ---- what lies over a page ---------------------------------------------------------------------------------------------------------

  /** Marks of a page, from the top one down. */
  marks(x) { if (x.marked?.doc !== this.doc || x.marked.v !== x.v) x.marked = { doc: this.doc, v: x.v, l: Pdf.marksOf(this.doc, x.i).filter((m) => !m.hidden).reverse() }; return x.marked.l; }
  dressLinks(x) {
    const l = (x.linked = Pdf.linksOf(this.doc, x.i));
    x.links.replaceChildren(...l.map((k) => { const b = h('button', { type: 'button', class: 'alpdf-link', role: 'link', 'aria-label': k.to.url ? `Link to ${k.to.url}` : k.to.refused ? 'A link that isn’t followed' : k.text || `Go to page ${(k.to.page ?? 0) + 1}`, onclick: () => this.follow(k, b) }); Object.assign(b.style, this.view.spot(x, k.rect)); k.el = b; return b; }));
  }
  dressMarks(x) {
    const had = document.activeElement?.closest?.('.alpdf-mark')?.dataset.num, at = x.over.querySelector('.alpdf-marks') || x.over.appendChild(h('div', { class: 'alpdf-marks' }));
    at.replaceChildren(...[...this.marks(x)].reverse().map((m) => { const b = h('button', { type: 'button', class: 'alpdf-mark', 'data-num': m.num, 'aria-label': [Pdf.MARK_TITLES[m.kind], m.by && `by ${m.by}`, m.text && `. ${m.text}`, m.replies?.length && `. ${m.replies.length} ${m.replies.length === 1 ? 'answer' : 'answers'}`].filter(Boolean).join(' '), onfocus: () => { if (this.on?.num !== m.num) this.pick(this.find(m.num), true); }, onclick: () => this.card() }); Object.assign(b.style, this.view.spot(x, m.rect)); return b; }));
    if (had) at.querySelector(`[data-num="${had}"]`)?.focus({ preventScroll: true });
    if (this.on && this.on.x === x) { const m = this.marks(x).find((q) => q.num === this.on.num); if (m) { this.on.m = m; this.frame(); } else this.pick(null); }
  }
  find(num) { for (const x of this.view.sheets) { if (!x.near && !Array.isArray(x.page?.dict.get('Annots'))) continue; const m = this.marks(x).find((q) => q.num === num); if (m) return { num, m, x }; } return null; }

  // ---- a mark that is chosen -----------------------------------------------------------------------------------------------------------

  pick(o, quiet = false) {
    if (this.on?.num === o?.num) return;
    this.on = o; this.box?.remove(); this.box = null;
    if (o && !quiet) o.x.over?.querySelector(`[data-num="${o.num}"]`)?.focus({ preventScroll: true });
    if (o) this.frame(); this.app.bars.tool(); this.app.side?.picked();
  }
  may(m) { return !this.app.readonly && !m.fixed; }
  frame() {
    const { x, m } = this.on; if (!x.over) return;
    this.box?.remove(); this.box = h('div', { class: `alpdf-frame ${TEXTUAL.has(m.kind) ? 'flat' : ''}` });
    const ends = m.sub === 'Line' && m.d.list('L')?.every((v) => typeof v === 'number') ? m.d.list('L') : null;
    if (this.may(m) && !TEXTUAL.has(m.kind)) {
      if (ends) { this.box.classList.add('line'); } else if (m.kind !== 'note' && m.kind !== 'file') for (const g of ['nw', 'ne', 'sw', 'se', ...(m.kind === 'picture' || SIGNS.has(m.kind) ? [] : ['n', 's', 'w', 'e'])]) this.box.append(h('i', { 'data-grip': g }));
    }
    Object.assign(this.box.style, this.view.spot(x, m.rect));
    if (ends && this.may(m)) [0, 2].forEach((k) => { const [a, b, c, d] = m.rect, [l, t, r, u] = Pdf.around(x.m, m.rect), [px, py] = Pdf.put(x.m, ends[k], ends[k + 1]), i = h('i', { 'data-grip': k ? 'end' : 'start' }); i.style.left = `${(px - l) / (r - l) * 100}%`; i.style.top = `${(py - t) / (u - t) * 100}%`; this.box.append(i); });
    x.over.append(this.box); this.box.classList.toggle('alpdf-slim', this.box.offsetWidth < 90); this.box.classList.toggle('alpdf-low', this.box.offsetHeight < 90);
  }
  /** Which marks the page is drawn without, as they are being moved or written. */
  lifted(x) { return [...this.held.values()].filter((o) => o.x === x && o.up).map((o) => o.num); }
  drawn(x, v, without) { for (const [k, o] of this.held) if (o.x === x && o.end !== undefined && v >= o.end) { if (without.includes(k)) { x.have = null; continue; } o.el?.remove(); this.held.delete(k); } this.app.fill?.drawn(x, v); }
  change(c, join = null) { const { num, m } = this.on; const ok = this.app.do('Change a mark', (t) => Pdf.changeMark(t, m.ref, c), { join: join && `${join}:${num}` }); return ok; }
  drop(o = this.on) { if (!o || !this.may(o.m)) return; const { m, x } = o; this.pick(null); this.app.do('Delete a mark', (t) => Pdf.dropMarks(t, x.page.ref, [m.num])); this.view.el.focus({ preventScroll: true }); }
  /** The mark by itself, to be moved around. */
  async lift(o) {
    const { x, m } = o, dpr = Math.min(2, globalThis.devicePixelRatio || 1), k = Math.min(this.view.k * dpr, 2000 / Math.max(m.rect[2] - m.rect[0], m.rect[3] - m.rect[1], 1)), r = Pdf.around(x.m, m.rect).map((v) => v * k), rect = [Math.floor(r[0]), Math.floor(r[1]), Math.max(1, Math.ceil(r[2] - Math.floor(r[0]))), Math.max(1, Math.ceil(r[3] - Math.floor(r[1])))];
    const c = h('canvas', { class: `alpdf-ghost ${m.kind === 'highlight' ? 'mix' : ''}` }); o.el = c; o.up = false; this.held.set(m.num, o);
    try { const { picture } = await this.app.engine.one({ page: x.i, num: m.num, k, rect }); if (this.held.get(m.num) !== o || o.end !== undefined || !x.over) { picture.close?.(); return; } this.view.put(c, picture); this.place(o, o.rect || m.rect); x.over.prepend(c); o.up = true; x.have = null; this.view.pump(); } catch { /* it is only drawn where it ends */ }
  }
  place(o, rect) { o.rect = rect; if (o.el) Object.assign(o.el.style, this.view.spot(o.x, rect)); if (this.box && this.on?.num === o.num) Object.assign(this.box.style, this.view.spot(o.x, rect)); }

  // ---- the pointer ----------------------------------------------------------------------------------------------------------------------

  hit(p, slack = 4) {
    const { x: a, y: b, sheet } = p, d = slack / this.view.k, near = (x0, y0, x1, y1) => { const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((a - x0) * dx + (b - y0) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a - x0 - t * dx, b - y0 - t * dy); };
    for (const m of this.marks(sheet)) {
      const [x0, y0, x1, y1] = m.rect; if (a < x0 - d || a > x1 + d || b < y0 - d || b > y1 + d) continue;
      const w = (m.d.dict('BS')?.num('W', 1) ?? 1) / 2 + d, list = (k) => m.d.list(k)?.filter((v) => typeof v === 'number');
      if (TEXTUAL.has(m.kind)) { const q = list('QuadPoints') || []; let on = !q.length; for (let i = 0; i + 7 < q.length; i += 8) { const r = upright([Math.min(q[i], q[i + 2], q[i + 4], q[i + 6]), Math.min(q[i + 1], q[i + 3], q[i + 5], q[i + 7]), Math.max(q[i], q[i + 2], q[i + 4], q[i + 6]), Math.max(q[i + 1], q[i + 3], q[i + 5], q[i + 7])]); if (a >= r[0] && a <= r[2] && b >= r[1] && b <= r[3]) on = true; } if (!on) continue; } else if (m.sub === 'Line') { const l = list('L'); if (l?.length === 4 && near(...l) > w + 2 * d) continue; } else if (m.sub === 'Ink') { let on = false; for (const l of m.d.list('InkList') || []) { const q = (Array.isArray(l) ? l : []).map((v) => this.doc.get(v)); for (let i = 0; i + 3 < q.length && !on; i += 2) on = near(q[i], q[i + 1], q[i + 2], q[i + 3]) <= w + 2 * d; } if (!on) continue; } else if ((m.kind === 'box' || m.kind === 'oval') && !m.d.has('IC') && this.on?.num !== m.num) { const i = w + d; if (a > x0 + i && a < x1 - i && b > y0 + i && b < y1 - i) continue; }
      return { num: m.num, m, x: sheet };
    }
    return null;
  }
  linkAt(p) { const d = 2 / this.view.k; return p.on ? p.sheet.linked?.find((k) => p.x >= k.rect[0] - d && p.x <= k.rect[2] + d && p.y >= k.rect[1] - d && p.y <= k.rect[3] + d) : null; }
  down(e) {
    if (e.target.closest('input, textarea, select, .alpdf-field, .alpdf-said')) return;
    if (e.button !== 0 || this.pinch) return;
    const p = this.view.place(e.clientX, e.clientY); if (!p) return;
    this.app.fill?.leave(); const touch = e.pointerType === 'touch', { kind } = this;
    const start = (act) => { this.act = { id: e.pointerId, x: e.clientX, y: e.clientY, p, last: p, ...act }; try { this.view.el.setPointerCapture(e.pointerId); } catch { /* it is already gone */ } };
    if (!e.target.closest('.alpdf-write')) this.write?.done(); else return;
    this.view.el.focus({ preventScroll: true });
    const grip = e.target.dataset?.grip;
    if (grip && this.on) { e.preventDefault(); if (!this.app.may()) return; start({ kind: 'size', grip, o: { ...this.on } }); return; }
    if (e.target.classList?.contains('alpdf-end')) { e.preventDefault(); const r = this.view.range, end = e.target.dataset.end; this.view.select(r[end === 'a' ? 1 : 0], r[end === 'a' ? 0 : 1]); start({ kind: 'sel' }); return; }
    if (kind === 'select' || TEXTUAL.has(kind)) {
      const had = kind === 'select' && this.hit(p, touch ? 12 : 4);
      if (had && !TEXTUAL.has(had.m.kind) && (this.on?.num === had.num || !touch)) { e.preventDefault(); this.pick(had); start({ kind: 'mark', o: had }); return; }
      if (touch) { start({ kind: 'wait', had }); this.act.timer = setTimeout(() => { if (!this.act || this.act.kind !== 'wait') return; const l = this.view.letter(p.i, p.x, p.y); if (!l || l.far > 3) return; const [a, z] = this.view.word(l); this.view.select({ i: p.i, at: a }, { i: p.i, at: z }); this.act = { ...this.act, kind: 'sel', word: true }; navigator.vibrate?.(8); }, 420); return; }
      e.preventDefault();
      const now = performance.now(), again = this.click && now - this.click.t < 450 && Math.hypot(e.clientX - this.click.x, e.clientY - this.click.y) < 5 ? this.click.n % 3 + 1 : 1; this.click = { t: now, x: e.clientX, y: e.clientY, n: again };
      const l = this.view.letter(p.i, p.x, p.y);
      if (e.shiftKey && this.view.sel && l) { this.view.select(this.view.sel.a, { i: p.i, at: l.at }); start({ kind: 'sel' }); return; }
      this.pick(null);
      if (again === 2 && l && l.far < 1) { const [a, z] = this.view.word(l); this.view.select({ i: p.i, at: a }, { i: p.i, at: z }); start({ kind: 'sel', word: [a, z] }); } else if (again === 3 && l && l.far < 1) { this.view.select({ i: p.i, at: l.line.from }, { i: p.i, at: l.line.to }); start({ kind: 'sel', word: [l.line.from, l.line.to] }); } else { this.view.select(null); start({ kind: 'sel', from: l && { i: p.i, at: l.at }, had, box: kind !== 'select' && (!l || l.far > 2) }); }
      return;
    }
    e.preventDefault();
    if (kind === 'crop' || kind === 'black') { if (kind === 'black') { const i = this.black.findIndex((b) => b.id === p.sheet.id && p.x >= b.r[0] && p.x <= b.r[2] && p.y >= b.r[1] && p.y <= b.r[3]); if (i >= 0) { this.black.splice(i, 1); this.drawBlack(p.sheet); this.app.bars.tool(); return; } } start({ kind: 'area', what: kind }); return; }
    const had = this.hit(p); if (had && ['text', 'note'].includes(kind) && had.m.kind === kind) { this.pick(had); if (kind === 'text') this.writeText(had); else this.card(); return; }
    if (kind === 'draw') { start({ kind: 'ink', pts: [[p.x, p.y]] }); return; }
    if (SHAPES.has(kind) || kind === 'text') { start({ kind: 'area', what: kind }); return; }
    if (kind === 'note') { this.put(p.i, { kind, rect: [p.x - 10, p.y - 10, p.x + 10, p.y + 10] }, (o) => { this.choose('select'); this.pick(o); this.card(true); }); return; }
    if (SIGNS.has(kind)) { const { size } = this.style(kind); this.put(p.i, { kind, rect: [p.x - size / 2, p.y - size / 2, p.x + size / 2, p.y + size / 2] }); }
  }
  /** The place on the page where the pointer went down, also when it has left that page. */
  same(e, x) { const q = x.el.getBoundingClientRect(), [a, b] = Pdf.put(x.inv, Math.max(0, Math.min(x.w, (e.clientX - q.left) / this.view.k)), Math.max(0, Math.min(x.h, (e.clientY - q.top) / this.view.k))); return [a, b]; }
  move(e) {
    const { act, view } = this;
    if (!act) { if (e.pointerType !== 'touch') this.hover(e); return; }
    if (e.pointerId !== act.id) return;
    const far = Math.hypot(e.clientX - act.x, e.clientY - act.y);
    if (act.kind === 'wait') {
      if (far <= 10) return; const l = this.app.phone && TEXTUAL.has(this.kind) && Math.abs(e.clientX - act.x) > Math.abs(e.clientY - act.y) && view.letter(act.p.i, act.p.x, act.p.y);
      if (!l || l.far > 3) { this.stop(); return; }
      clearTimeout(act.timer); view.select(null); this.act = { ...act, kind: 'sel', from: { i: act.p.i, at: l.at }, moved: true, e }; this.extend(e); return;
    }
    if (!act.moved && far < 4) return;
    act.moved = true; act.e = e;
    if (act.kind === 'sel') { this.extend(e); this.edge(); return; }
    const { sheet: x } = act.p, [a, b] = this.same(e, x);
    if (act.kind === 'ink') { for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const [c, d] = this.same(q, x), l = act.pts[act.pts.length - 1]; if (Math.hypot(c - l[0], d - l[1]) * view.k > 1.2) act.pts.push([c, d]); } if (e.shiftKey) act.pts = [act.pts[0], act.pts[act.pts.length - 1]]; const st = this.style('draw'); this.draft(x, `M${act.pts.map((q) => Pdf.put(x.m, ...q).map((v) => v.toFixed(2)).join(' ')).join('L')}`, { stroke: css(st.color), 'stroke-width': st.width, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }); return; }
    if (act.kind === 'area') {
      let [c, d] = [a, b]; const { p } = act, st = this.style(act.what);
      if (e.shiftKey) { if (act.what === 'line' || act.what === 'arrow') { const w = Math.atan2(d - p.y, c - p.x), n = Math.round(w / (Math.PI / 4)) * Math.PI / 4, long = Math.hypot(c - p.x, d - p.y); c = p.x + Math.cos(n) * long; d = p.y + Math.sin(n) * long; } else if (act.what === 'box' || act.what === 'oval') { const n = Math.max(Math.abs(c - p.x), Math.abs(d - p.y)); c = p.x + Math.sign(c - p.x) * n; d = p.y + Math.sign(d - p.y) * n; } }
      act.to = [c, d]; const r = Pdf.around(x.m, upright([p.x, p.y, c, d])), [x0, y0] = Pdf.put(x.m, p.x, p.y), [x1, y1] = Pdf.put(x.m, c, d);
      const line = { stroke: css(st.color), 'stroke-width': st.width, fill: 'none' };
      if (act.what === 'line' || act.what === 'arrow') this.draft(x, `M${x0} ${y0}L${x1} ${y1}`, line); else if (act.what === 'oval') { const [rx, ry] = [(r[2] - r[0]) / 2, (r[3] - r[1]) / 2]; this.draft(x, `M${r[0]} ${r[1] + ry}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`, line); } else this.draft(x, `M${r[0]} ${r[1]}H${r[2]}V${r[3]}H${r[0]}Z`, act.what === 'box' ? line : { class: `alpdf-area ${act.what}` });
      return;
    }
    const { o } = act; if (!this.may(o.m) || (!act.may && !(act.may = this.app.may()))) { this.stop(); return; }
    if (!act.lifted) { act.lifted = true; this.lift(o); }
    const [px, py] = Pdf.put(x.inv, (act.x - x.el.getBoundingClientRect().left) / view.k, (act.y - x.el.getBoundingClientRect().top) / view.k);
    const dx = a - act.p.x, dy = b - act.p.y, R = o.m.rect;
    if (act.kind === 'mark') { const [bx0, by0, bx1, by1] = x.box, mx = Math.max(bx0 - R[0], Math.min(bx1 - R[2], dx)), my = Math.max(by0 - R[1], Math.min(by1 - R[3], dy)); act.to = [R[0] + mx, R[1] + my, R[2] + mx, R[3] + my]; this.place(o, act.to); return; }
    if (act.grip === 'start' || act.grip === 'end') { const l = o.m.d.list('L').slice(); l[act.grip === 'start' ? 0 : 2] = a; l[act.grip === 'start' ? 1 : 3] = b; act.line = l; const [p0, p1] = [Pdf.put(x.m, l[0], l[1]), Pdf.put(x.m, l[2], l[3])]; if (o.el) o.el.style.display = 'none'; if (this.box) this.box.style.visibility = 'hidden'; this.draft(x, `M${p0}L${p1}`, { stroke: css(o.m.color?.length === 3 ? o.m.color : [0]), 'stroke-width': o.m.d.dict('BS')?.num('W', 1) ?? 1 }); return; }
    // On a turned page the upper left corner on the screen is another corner of the page, so this goes by what is seen.
    const r = Pdf.around(x.m, R), [sx, sy] = Pdf.put(x.m, a, b), g = act.grip, keep = o.m.kind === 'picture' || SIGNS.has(o.m.kind), n = r.slice(); if (g.includes('w')) n[0] = Math.min(sx, r[2] - 4); if (g.includes('e')) n[2] = Math.max(sx, r[0] + 4); if (g.includes('n')) n[1] = Math.min(sy, r[3] - 4); if (g.includes('s')) n[3] = Math.max(sy, r[1] + 4);
    if (keep && !e.shiftKey) { const q = Math.max((n[2] - n[0]) / (r[2] - r[0]), (n[3] - n[1]) / (r[3] - r[1])), w = (r[2] - r[0]) * q, t = (r[3] - r[1]) * q; if (g.includes('w')) n[0] = r[2] - w; else n[2] = r[0] + w; if (g.includes('n')) n[1] = r[3] - t; else n[3] = r[1] + t; }
    act.to = Pdf.around(x.inv, n); this.place(o, act.to);
  }
  extend(e) {
    const { act, view } = this, p = view.place(e.clientX, e.clientY); if (!p) return;
    const l = view.letter(p.i, p.x, p.y); if (!l) return;
    if (!act.from && !view.sel) { act.from = { i: p.i, at: l.at }; return; }
    if (act.word && act.word !== true) { const [a, z] = view.word(l), back = p.i < act.p.i || (p.i === act.p.i && l.at < act.word[0]); view.select({ i: act.p.i, at: back ? act.word[1] : act.word[0] }, { i: p.i, at: back ? a : Math.max(z, p.i === act.p.i ? act.word[1] : 0) }); return; }
    view.select(act.from || view.sel.a, { i: p.i, at: l.at });
  }
  /** Near the edge the pages go on by themselves while text is being marked. */
  edge() {
    if (this.edging) return;
    const step = () => { const { act, view } = this; this.edging = null; if (act?.kind !== 'sel' || !act.e) return; const r = view.el.getBoundingClientRect(), y = act.e.clientY, by = y < r.top + 24 ? y - r.top - 24 : y > r.bottom - 24 ? y - r.bottom + 24 : 0; if (!by) return; view.el.scrollTop += by * 0.5; this.extend(act.e); this.edging = requestAnimationFrame(step); };
    this.edging = requestAnimationFrame(step);
  }
  up(e) {
    const { act, view } = this; if (!act || e.pointerId !== act.id) return;
    this.act = null; clearTimeout(act.timer); const { sheet: x } = act.p;
    if (act.kind === 'wait') { const l = this.linkAt(act.p); if (act.had) { this.pick(act.had); if (act.had.m.kind === 'note' || (act.had.m.text && !(this.app.phone && act.had.m.kind === 'text'))) this.card(); } else if (l) this.follow(l); else {
        const now = performance.now(), { tapped: t } = this, had = this.on || view.sel; this.tapped = { t: now, x: e.clientX, y: e.clientY }; this.pick(null); view.select(null);
        if (this.app.phone && !had && t && now - t.t < 320 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 24) { this.tapped = null; view.twice(e.clientX, e.clientY); }
      } return; }
    if (act.kind === 'sel') {
      if (!act.moved && !act.word && !view.sel) { const l = this.linkAt(act.p); if (act.had) { this.pick(act.had); if (act.had.m.text || act.had.m.replies) this.card(); } else if (l && this.kind === 'select') this.follow(l); } else if (view.sel && TEXTUAL.has(this.kind)) this.markText(this.kind);
      this.grips(e.pointerType === 'touch'); return;
    }
    if (act.kind === 'ink') { this.draft(x); this.stroke(x, act.pts); return; }
    if (act.kind === 'area') {
      this.draft(x); const { p, what } = act, [c, d] = act.to || [p.x, p.y], r = upright([p.x, p.y, c, d]), small = Math.max(r[2] - r[0], r[3] - r[1]) * view.k < 8;
      if (what === 'crop') { if (!small) { this.crop = { x, r }; this.drawCrop(); this.app.bars.tool(); } return; }
      if (what === 'black') { if (!small) this.addBlack([{ id: x.id, r }]); return; }
      if (what === 'text') { this.writeText(null, { x, p, r: small ? null : r }); return; }
      if (small) { toast(this.app.phone ? HINTS[what] : 'Draw it with the button held down.'); return; }
      this.put(p.i, what === 'line' || what === 'arrow' ? { kind: what, points: [p.x, p.y, c, d] } : { kind: what, rect: r }, (o) => { this.choose('select'); this.pick(o); }); return;
    }
    const { o } = act;
    if (!act.moved) { if (act.kind === 'mark' && (o.m.kind === 'note' || (o.m.kind === 'text' && this.app.phone) || (o.m.kind === 'text' && this.click?.num === o.num && performance.now() - this.click.t < 450))) { if (o.m.kind === 'note') this.card(); else this.writeText(o); } this.click = { t: performance.now(), x: e.clientX, y: e.clientY, n: 1, num: o.num }; return; }
    this.draft(x); if (this.box) this.box.style.visibility = '';
    const to = act.line || act.to; if (!to) return this.settle(o);
    this.app.do(act.kind === 'mark' ? 'Move a mark' : 'Another size', (t) => { if (act.line) { t.edit(o.m.ref, (q) => q.set('L', act.line.map((v) => +v.toFixed(3)))); Pdf.changeMark(t, o.m.ref, { width: o.m.d.dict('BS')?.num('W', 1) || 1 }); } else if (act.kind === 'size' && o.m.kind === 'text') Pdf.changeMark(t, o.m.ref, { rect: to }); else Pdf.moveMark(t, o.m.ref, to); });
    if (SIGNS.has(o.m.kind) && act.kind === 'size') this.keepStyle(o.m.kind, { size: +(to[2] - to[0]).toFixed(1) });
    this.settle(o);
  }
  /** The picture of a mark that was moved stays until the page itself shows it there. */
  settle(o) { const had = this.held.get(o.num); if (!had) return; had.up = false; had.end = had.x.v; if (had.end === undefined || had.x.have?.startsWith(`${had.x.v} `)) had.x.have = null; this.view.pump(); }
  stop() { const { act } = this; if (!act) return; clearTimeout(act.timer); this.act = null; if (act.p) this.draft(act.p.sheet); if (act.o) { if (this.box) { this.box.style.visibility = ''; Object.assign(this.box.style, this.view.spot(act.o.x, act.o.m.rect)); } this.settle(act.o); } }
  draft(x, d, props) { const l = x.layer?.draft; if (!l) return; if (!d) { l.replaceChildren(); return; } const e = l.firstChild; if (e) e.setAttribute('d', d); else l.replaceChildren(this.view.path(d, props)); }
  hover(e) {
    if (e.target.closest?.('input, textarea, select, .alpdf-field, .alpdf-frame i')) return;
    const p = this.view.place(e.clientX, e.clientY), { el } = this.view; let cursor = '', title = '';
    if (p?.on && (this.kind === 'select' || TEXTUAL.has(this.kind))) { const m = this.kind === 'select' && this.hit(p), l = !m && this.kind === 'select' && this.linkAt(p); if (m) { cursor = TEXTUAL.has(m.m.kind) ? 'pointer' : 'move'; title = m.m.text; } else if (l) { cursor = 'pointer'; title = l.to.url || (l.to.page !== undefined ? `Page ${l.to.page + 1}` : ''); } else { const q = p.sheet.words && this.view.letter(p.i, p.x, p.y); cursor = q && q.far < 0.6 ? 'text' : ''; } }
    if (this.cursor !== cursor) el.style.cursor = this.cursor = cursor; if ((el.title || '') !== title) { if (title) el.title = title.slice(0, 500); else el.removeAttribute('title'); }
  }
  /** Two handles at the ends of marked text, for a finger, and what can be done with it. */
  grips(on = null) {
    if (on !== null) this.fingers = on;
    this.ends?.forEach((e) => e.remove()); this.ends = null; const r = this.fingers && this.view.range; if (!r) { this.offer?.remove(); this.offer = null; return; }
    this.ends = r.map((q, k) => { const t = this.view.text(q.i), x = this.view.sheets[q.i], b = Pdf.quads(t, k ? Math.max(0, q.at - 1) : q.at, k ? q.at : q.at + 1)[0]; if (!b || !x.over) return null; const [px, py] = Pdf.put(x.m, k ? b[6] : b[4], k ? b[7] : b[5]), e = h('i', { class: 'alpdf-end', 'data-end': k ? 'z' : 'a' }); e.style.left = `${px / x.w * 100}%`; e.style.top = `${py / x.h * 100}%`; x.over.append(e); return e; }).filter(Boolean);
    if (!this.offer) { this.offer = h('div', { class: 'alpdf-offer', role: 'toolbar', 'aria-label': 'Marked text' }, button('Copy', () => this.app.copy()), !this.app.readonly && [button('Highlight', () => this.choose('highlight')), button('Underline', () => this.choose('underline'))]); this.app.el.querySelector('.alpdf-main').append(this.offer); }
  }

  // ---- new marks ---------------------------------------------------------------------------------------------------------------------------

  /** Puts a mark on a page. `then` gets it. */
  put(i, m, then) {
    const st = this.style(m.kind), x = this.view.sheets[i]; let r = null;
    const ok = this.app.do(Pdf.MARK_TITLES[m.kind], (t) => { r = Pdf.addMark(t, this.app.pageRef(t, i), { ...st, by: this.app.name, ...m }); return true; });
    if (!ok) return null; const o = this.find(r.num) || { num: r.num, x }; then?.(o); return r;
  }
  markText(kind) {
    const l = [...this.view.parts()]; if (!l.length) return;
    this.app.do(Pdf.MARK_TITLES[kind], (t) => { for (const [i, a, z] of l) { const quads = Pdf.quads(this.view.text(i), a, z); if (quads.length) Pdf.addMark(t, this.app.pageRef(t, i), { ...this.style(kind), kind, by: this.app.name, quads, opacity: 1 }); } return true; });
    this.view.select(null); this.grips();
  }
  /** Lines that follow each other quickly are one drawing. */
  stroke(x, pts) {
    const line = pts.length < 2 ? [...pts[0], pts[0][0] + 0.1, pts[0][1]] : pts.flat(), now = performance.now(), last = this.ink, st = this.style('draw');
    if (last && last.id === x.id && now - last.t < 1500 && last.count === this.app.book.count && !this.app.book.next.length) { this.app.do('Drawing', (t) => { t.edit(last.ref, (d) => d.set('InkList', [...d.list('InkList'), line.map((v) => +v.toFixed(3))])); Pdf.changeMark(t, last.ref, { width: st.width }); return true; }, { join: `ink:${last.ref.num}` }); this.ink = { ...last, t: now, count: this.app.book.count }; return; }
    const ref = this.put(x.i, { kind: 'draw', lines: [line] }); if (ref) { const p = this.app.book.past.at(-1); p.join = `ink:${ref.num}`; this.ink = { ref, id: x.id, t: now, count: this.app.book.count }; }
  }
  /** Writing on the page. The box is as wide as the text, unless somebody has drawn one. */
  writeText(o, fresh = null) {
    if (!this.app.may()) return;
    this.write?.done(); const x = o ? o.x : fresh.x, turned = (this.doc.frame(x.page).turn % 360) !== 0, d = o?.m.d, own = o ? Pdf.textStyle(d.get('DA')) : null, st = o ? { size: own.size || 12, color: own.color } : this.style('text'), was = o ? o.m.text : '';
    let rect = o ? o.m.rect : fresh.r || [fresh.p.x - 2, fresh.p.y - st.size * 0.75 - 2, fresh.p.x + 60, fresh.p.y + st.size * 0.75], fixed = o ? was.includes('\n') || Pdf.freeText(d, this.doc).lines.length > 1 : !!fresh.r, ref = o?.m.ref || null;
    const area = h('textarea', { class: 'alpdf-write', 'aria-label': 'Text on the page', spellcheck: 'true' }), pen = document.createElement('canvas').getContext('2d'); area.value = was;
    const fit = () => {
      const { size } = this.write; if (!fixed) { pen.font = `${size}px Arial, Helvetica, sans-serif`; const w = Math.max(size * 1.5, ...area.value.split('\n').map((l) => pen.measureText(l).width * 1.02)) + 5; rect = [rect[0], rect[1], Math.min(rect[0] + w, Math.max(rect[0] + 40, x.box[2])), rect[3]]; if (rect[0] + w > x.box[2]) { fixed = true; } }
      area.style.whiteSpace = fixed ? 'pre-wrap' : 'pre'; Object.assign(area.style, this.view.spot(x, rect)); area.style.height = '0'; const tall = area.scrollHeight / this.view.k; rect = [rect[0], rect[3] - Math.max(tall, size * 1.2 + 4), rect[2], rect[3]]; Object.assign(area.style, this.view.spot(x, rect));
    };
    const look = () => { area.style.fontSize = `calc(var(--k) * ${this.write.size}px)`; area.style.color = css(this.write.color); fit(); };
    const keep = () => {
      const w = this.write, text = area.value.replace(/\s+$/, ''); if (w.kept === `${text} ${w.size} ${w.color} ${rect}`) return; w.kept = `${text} ${w.size} ${w.color} ${rect}`;
      if (!text.trim()) return;
      if (ref && !this.doc.get(ref)) ref = null; // somebody else took it away
      if (!ref) { ref = this.put(x.i, { kind: 'text', text, rect, color: w.color, size: w.size }); if (ref) { const p = this.app.book.past.at(-1); p.join = `write:${ref.num}`; this.hold(ref.num, x); } } else this.app.do('Write text', (t) => { Pdf.changeMark(t, ref, { text, rect, color: w.color, size: w.size }); return true; }, { join: `write:${ref.num}` });
    };
    let timer = 0;
    this.write = { ...st, kept: o ? `${was} ${st.size} ${st.color} ${rect}` : '', keep, area, x, set: (c) => { Object.assign(this.write, c); look(); keep(); area.focus(); }, get ref() { return ref; }, done: () => {
      clearTimeout(timer); const { write } = this; if (!write) return; this.view.lean(); write.keep(); this.write = null;
      if (!area.value.trim() && ref && this.doc.get(ref)) this.app.do('Delete a mark', (t) => { Pdf.dropMarks(t, x.page.ref, [ref.num]); return true; }, { join: `write:${ref.num}` });
      const h0 = ref && this.held.get(ref.num); if (h0) { h0.up = false; h0.end = x.v; x.have = null; h0.el = area; area.readOnly = true; this.view.pump(); } else area.remove();
      this.app.bars.tool();
    } };
    area.addEventListener('input', () => { fit(); clearTimeout(timer); timer = setTimeout(keep, 500); });
    area.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); this.write.done(); this.choose('select'); this.view.el.focus({ preventScroll: true }); } else if ((e.ctrlKey || e.metaKey) && 'zyfps'.includes(e.key.toLowerCase())) { if (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y') return; this.write.done(); this.app.key(e); } });
    area.addEventListener('blur', () => setTimeout(() => { if (this.write?.area === area && !this.app.el.contains(document.activeElement?.closest?.('.alpdf-props')) && !document.activeElement?.closest?.('.alpdf-dye')) this.write.done(); }, 0));
    if (o) this.hold(o.num, x); this.pick(null); x.over.append(area); look(); area.focus({ preventScroll: true }); this.app.bars.tool(); this.view.lean(() => [x.i, rect, this.write?.size || 12]);
  }
  /** The page is drawn without this mark while it is written. */
  hold(num, x) { this.held.set(num, { num, x, up: true }); x.have = null; this.view.pump(); }

  // ---- links and notes --------------------------------------------------------------------------------------------------------------------------

  follow({ to, el }) {
    if (to.page !== undefined) { this.app.jump(to.page, to); return; }
    if (to.step) { this.app.jump(this.view.at + to.step); return; }
    if (!to.url) { toast(to.script ? 'This link would run a script. Nothing in a file is run here.' : 'This link leads to something on another computer or starts a program. It isn’t followed.'); return; }
    let at = to.url; try { at = new URL(to.url).href; } catch { /* it is shown as it is */ }
    const box = h('div', { class: 'alpdf-card alpdf-goes' }, h('p', { class: 'alpdf-hint' }, 'This link leads to'), h('p', { class: 'alpdf-address' }, at), h('div', { class: 'actions end' }, button('Copy it', () => { this.app.copyText(at); closePopup(); }), h('a', { class: 'solid', href: at, target: '_blank', rel: 'noopener noreferrer', onclick: () => closePopup() }, 'Open it')));
    popup(el, box, { back: this.view.el }); box.querySelector('a').focus();
  }
  /** The note that belongs to a mark, with the answers to it. */
  card(write = false) {
    const { on } = this; if (!on?.x.over) return; const { m, x } = on, may = this.may(m), near = this.box || x.over.querySelector(`[data-num="${m.num}"]`), join = `note:${m.num}`;
    let timer = 0; const text = ui.area(m.text, () => { clearTimeout(timer); timer = setTimeout(keep, 500); }, { placeholder: 'Write a note', 'aria-label': 'Note', readonly: !may, maxlength: 20000 });
    const keep = () => { clearTimeout(timer); if (text.value !== (this.doc.get(m.ref) ? Pdf.words(this.doc.get(m.ref).get('Contents')) : text.value)) this.app.do('Change a note', (t) => { Pdf.changeMark(t, m.ref, { text: text.value }); return true; }, { join }); };
    const answer = ui.area('', () => {}, { placeholder: 'Answer', 'aria-label': 'Answer', maxlength: 20000 }), send = () => { if (!answer.value.trim()) return; keep(); this.app.do('Answer', (t) => { Pdf.reply(t, x.page.ref, m.ref, { text: answer.value.trim(), by: this.app.name }); return true; }); this.card(); };
    answer.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    const who = (q) => h('p', { class: 'alpdf-who' }, h('strong', {}, q.by || 'Somebody'), ' ', when(q.when));
    const box = h('div', { class: 'alpdf-card' }, who(m), m.kind === 'text' ? h('p', {}, m.text) : text, (m.replies || []).map((r) => h('div', { class: 'alpdf-answer' }, who(r), h('p', {}, r.text))), !this.app.readonly && h('div', { class: 'alpdf-sendrow' }, answer, tool('send', 'Send the answer', send)), !this.app.readonly && h('div', { class: 'actions' }, button(m.done ? 'Open again' : 'Done', () => { keep(); closePopup(); this.app.do(m.done ? 'Open again' : 'Done', (t) => { Pdf.reply(t, x.page.ref, m.ref, { done: !m.done, by: this.app.name }); return true; }); }), may && button('Delete', () => { closePopup(); this.drop(on); })));
    const p = popup(near, box, { back: this.view.el }); this.flushCard = keep; new MutationObserver((_, o) => { if (!p.isConnected) { o.disconnect(); keep(); if (this.flushCard === keep) this.flushCard = null; } }).observe(p.parentNode, { childList: true });
    requestAnimationFrame(() => { text.tall(); answer.tall(); if (write || (may && !m.text)) text.focus(); });
  }
  context(e) {
    if (e.target.closest('input, textarea, select')) return; e.preventDefault(); if (e.pointerType === 'touch') return;
    const p = this.view.place(e.clientX, e.clientY); if (!p) return; const at = h('i', { class: 'alpdf-here' }); at.style.left = `${e.clientX}px`; at.style.top = `${e.clientY}px`; document.body.append(at); setTimeout(() => at.remove());
    const m = this.hit(p), l = this.linkAt(p), edit = !this.app.readonly, near = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }), setAttribute() {}, removeAttribute() {}, contains: () => false }; at.remove();
    if (m) this.pick(m); const sel = this.view.sel;
    menu(near, [
      sel && ['Copy', () => this.app.copy(), { icon: 'copy', keys: 'Ctrl+C' }], sel && edit && ['Highlight', () => this.markIf('highlight'), { icon: 'highlight', keys: 'H' }], sel && edit && ['Underline', () => this.markIf('underline'), { icon: 'underline', keys: 'U' }], sel && edit && ['Strikethrough', () => this.markIf('strike'), { icon: 'strike', keys: 'S' }], sel && edit && ['Black out', () => this.choose('black'), { icon: 'black' }], null,
      m && [m.m.text || m.m.kind === 'note' ? 'Open the note' : 'Add a note', () => this.card(), { icon: 'note' }], m && this.may(m.m) && ['Delete', () => this.drop(m), { icon: 'drop', keys: 'Del' }], null,
      l && ['Open the link', () => this.follow(l), { icon: 'link' }], !sel && ['Mark all text', () => this.view.selectAll(), { keys: 'Ctrl+A' }], !m && edit && ['Put a note here', () => { if (this.app.may()) this.put(p.i, { kind: 'note', rect: [p.x - 10, p.y - 10, p.x + 10, p.y + 10] }, (o) => { this.pick(o); this.card(true); }); }, { icon: 'note' }], ['Turn this page', () => this.app.turnPage(p.i, 90), { icon: 'turn', off: !edit }],
    ], { back: this.view.el });
  }
  markIf(kind) { if (this.app.may()) this.markText(kind); }

  // ---- blacking out and cropping -------------------------------------------------------------------------------------------------------------------

  addBlack(l) { this.black.push(...l); for (const id of new Set(l.map((b) => b.id))) { const x = this.view.sheets.find((q) => q.id === id); if (x) this.drawBlack(x); } this.app.bars.tool(); }
  blackSel() { const l = []; for (const [i, a, z] of this.view.parts()) l.push(...this.boxes(i, a, z)); this.view.select(null); this.addBlack(l); }
  /** The boxes around letters, line by line. */
  boxes(i, a, z) { return Pdf.quads(this.view.text(i), a, z).map((q) => ({ id: this.view.sheets[i].id, r: [Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])] })); }
  drawBlack(x) { if (!x.layer) return; const l = this.black.filter((b) => b.id === x.id); x.layer.black.replaceChildren(...(l.length ? [this.view.path(l.map((b) => { const [a, c, d, e] = Pdf.around(x.m, b.r); return `M${a} ${c}H${d}V${e}H${a}Z`; }).join(''))] : [])); }
  drawCrop() { const { x, r } = this.crop, [a, b, c, d] = Pdf.around(x.m, r); this.draft(x, `M${a} ${b}H${c}V${d}H${a}Z`, { class: 'alpdf-area crop' }); }

  // ---- the keyboard -------------------------------------------------------------------------------------------------------------------------------------

  /** True if the key was for a mark or for a tool. */
  key(e) {
    const { on, view } = this, step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], edit = !this.app.readonly;
    if (e.key === 'Escape') { if (this.act) this.stop(); else if (on) { this.pick(null); view.el.focus({ preventScroll: true }); } else if (this.crop) { this.draft(this.crop.x); this.crop = null; this.app.bars.tool(); } else if (this.kind !== 'select') this.choose('select'); else if (view.sel) view.select(null); else return false; return true; }
    if (on && edit && this.may(on.m)) {
      if (e.key === 'Delete' || e.key === 'Backspace') { this.drop(); return true; }
      if (step && !TEXTUAL.has(on.m.kind) && !e.ctrlKey && !e.metaKey) {
        if (!this.app.may()) return true; const { x, m } = on, n = e.shiftKey ? 10 : 1, r = Pdf.around(x.m, m.rect); if (e.altKey) { r[2] = Math.max(r[0] + 4, r[2] + step[0] * n); r[3] = Math.max(r[1] + 4, r[3] + step[1] * n); } else { r[0] += step[0] * n; r[2] += step[0] * n; r[1] += step[1] * n; r[3] += step[1] * n; }
        this.app.do(e.altKey ? 'Another size' : 'Move a mark', (t) => { if (e.altKey && m.kind === 'text') Pdf.changeMark(t, m.ref, { rect: Pdf.around(x.inv, r) }); else Pdf.moveMark(t, m.ref, Pdf.around(x.inv, r)); return true; }, { join: `move:${m.num}` }); view.reveal(x.i, this.on?.m.rect || m.rect); return true;
      }
      if (e.key === 'Enter') { if (on.m.kind === 'text') this.writeText(on); else this.card(); return true; }
    }
    if (step && e.shiftKey && !on) { view.extend(e.key, e.ctrlKey || e.altKey); return true; }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    // Without a mouse a new mark comes into the middle of what is seen, and the arrows move it from there.
    if (e.key === 'Enter' && edit && !['select', 'highlight', 'underline', 'strike', 'draw', 'crop'].includes(this.kind)) {
      const r = view.el.getBoundingClientRect(), p = view.place(r.left + view.el.clientWidth / 2, r.top + view.el.clientHeight / 2), { kind } = this; if (!p) return false; const { x, y } = p, end = (o) => { this.choose('select'); this.pick(o); };
      if (kind === 'text') this.writeText(null, { x: p.sheet, p, r: null }); else if (kind === 'black') this.addBlack([{ id: p.sheet.id, r: [x - 60, y - 10, x + 60, y + 10] }]); else if (kind === 'note') this.put(p.i, { kind, rect: [x - 10, y - 10, x + 10, y + 10] }, (o) => { end(o); this.card(true); }); else if (SIGNS.has(kind)) this.put(p.i, { kind, rect: [x - 7, y - 7, x + 7, y + 7] }, end); else this.put(p.i, kind === 'box' || kind === 'oval' ? { kind, rect: [x - 60, y - 40, x + 60, y + 40] } : { kind, points: [x - 60, y, x + 60, y] }, end);
      return true;
    }
    if (edit && !e.shiftKey && KEYS[e.key]) { this.choose(KEYS[e.key]); return true; }
    return false;
  }
}

// ---- filling in ---------------------------------------------------------------------------------------------------------------------------------------------

/** The fields of a page as real boxes of the browser. While nobody writes in one, the page itself shows what is in it. */
class Fill {
  constructor(app) { this.app = app; this.uid = Math.random().toString(36).slice(2, 8); this.wait = new Set(); }
  get doc() { return this.app.book.doc; }
  dress(x) {
    const l = Pdf.fields(this.doc), here = l.flatMap((f) => f.spots.filter((s) => s.page === x.i && !(s.d.num('F') & 2)).map((s) => ({ f, s }))), key = `${here.map(({ f, s }) => `${f.kind}${s.ref.num}`)} ${this.app.readonly}`;
    if (x.formed === key && x.fields.childElementCount) { for (const { f, s } of here) this.show(x, f, s); return; }
    const had = document.activeElement?.dataset?.spot, at = had && [document.activeElement.selectionStart, document.activeElement.selectionEnd, document.activeElement.value];
    x.formed = key; x.fields.replaceChildren(...here.map(({ f, s }) => { const e = this.make(x, f, s); Object.assign(e.style, this.app.view.spot(x, Pdf.upright(s.d.numbers('Rect', 4) || [0, 0, 1, 1]))); e.dataset.spot = s.ref.num; return e; }));
    for (const { f, s } of here) this.show(x, f, s);
    if (had) { const e = x.fields.querySelector(`[data-spot="${had}"]`); if (e) { e.focus({ preventScroll: true }); if (at[0] != null) try { e.setSelectionRange(at[0], at[1]); } catch { /* not a text box */ } } }
  }
  now(f) { return Pdf.fields(this.doc).find((q) => q.ref.num === f.ref.num) || f; }
  label(f) { return `${f.tip || f.name || 'Field'}${f.must ? ', needed' : ''}${f.fixed ? ', can’t be changed' : ''}`; }
  make(x, f, s) {
    const off = f.fixed || this.app.readonly, size = Pdf.textStyle(Pdf.above(s.d, 'DA') ?? this.doc.root.dict('AcroForm')?.get('DA')).size, r = Pdf.upright(s.d.numbers('Rect', 4) || [0, 0, 1, 1]), tall = r[3] - r[1], props = { class: `alpdf-field ${f.kind}${f.must ? ' must' : ''}`, 'aria-label': this.label(f), title: f.tip || null, 'aria-required': f.must ? 'true' : null };
    if (f.kind === 'sign') return h('button', { type: 'button', ...props, 'aria-label': `${this.label(f)}, a place for a signature`, onclick: () => toast(f.signed ? 'There is a digital signature here. This program doesn’t check it.' : 'This is a place for a signature. This program doesn’t sign.') });
    if (f.kind === 'push') return h('button', { type: 'button', ...props, onclick: () => toast('This button starts something in other programs. Here it does nothing.') });
    if (f.kind === 'tick' || f.kind === 'radio') {
      const e = h('input', { type: f.kind === 'tick' ? 'checkbox' : 'radio', name: f.kind === 'radio' ? `alpdf-${this.uid}-${f.ref.num}` : null, disabled: off, ...props });
      e.addEventListener('click', (q) => { if (!this.app.may()) q.preventDefault(); });
      e.addEventListener('change', () => { if (!this.app.may()) { this.show(x, f, s); return; } this.set(f, e.checked ? s.on : 'Off'); });
      // A choice of several can be taken back, unless the form says that one has to stay.
      if (f.kind === 'radio' && !(f.flags & 1 << 14)) e.addEventListener('pointerdown', () => { if (e.checked) e.addEventListener('click', () => { e.checked = false; this.set(f, 'Off'); }, { once: true }); });
      return e;
    }
    let e;
    if (f.kind === 'list' || (f.kind === 'choice' && !f.free)) { e = h('select', { multiple: f.kind === 'list' && f.several, size: f.kind === 'list' ? Math.max(2, Math.floor(tall / ((size || 10) * 1.2))) : null, disabled: off, ...props }, f.kind === 'choice' && !f.options.some((o) => o[0] === '') && h('option', { value: '' }, ''), f.options.map(([v, t]) => h('option', { value: v }, t || v))); e.addEventListener('change', () => this.set(f, [...e.selectedOptions].map((o) => o.value).filter((v) => v !== '' || f.options.some((o) => o[0] === '')))); } else {
      e = h(f.many ? 'textarea' : 'input', { ...props, ...(f.many ? {} : { type: f.secret ? 'password' : 'text' }), autocomplete: 'off', spellcheck: f.flags & 1 << 22 ? 'false' : 'true', readonly: off, maxlength: f.most || null });
      if (f.kind === 'choice') { const id = `alpdf-${this.uid}-${s.ref.num}`; e.setAttribute('list', id); const l = h('datalist', { id }, f.options.map(([, t]) => h('option', { value: t }))); x.over.append(l); }
      let timer = 0; const keep = () => { clearTimeout(timer); this.wait.delete(keep); if (e.dataset.dirty) { delete e.dataset.dirty; const o = f.options?.find((q) => q[1] === e.value); this.set(f, f.kind === 'choice' ? (e.value ? [o ? o[0] : e.value] : []) : e.value); } };
      e.addEventListener('input', () => { e.dataset.dirty = '1'; this.wait.add(keep); clearTimeout(timer); timer = setTimeout(keep, 500); }); e.addEventListener('blur', keep);
    }
    e.style.fontSize = `calc(var(--k) * ${(size || Math.max(4, Math.min(12, f.many ? 12 : tall * 0.66))).toFixed(2)}px)`;
    e.addEventListener('focus', () => { this.app.tools.pick(null); if (!off && !this.app.may()) { e.blur(); return; } this.show(x, f, s, true); e.classList.add('open'); if (!['tick', 'radio'].includes(f.kind) && e.tagName !== 'SELECT') this.app.view.lean(() => [x.i, r, size || Math.max(4, Math.min(12, f.many ? 12 : tall * 0.66))]); });
    e.addEventListener('blur', () => { if (this.app.view.leans) this.app.view.lean(); e.dataset.v = x.v; x.have = null; this.app.view.pump(); });
    return e;
  }
  show(x, f, s, force = false) {
    const e = x.fields.querySelector(`[data-spot="${s.ref.num}"]`); f = this.now(f); if (!e || e.dataset.dirty) return;
    if (f.kind === 'tick' || f.kind === 'radio') e.checked = f.value === (f.spots.find((q) => q.ref.num === s.ref.num)?.on ?? s.on); else if (e.tagName === 'SELECT') for (const o of e.options) o.selected = f.value.includes(o.value) || (f.kind === 'choice' && !f.value.length && o.value === ''); else if (e.tagName !== 'BUTTON') { const v = f.kind === 'choice' ? f.options.find((o) => o[0] === f.value[0])?.[1] ?? f.value[0] ?? '' : f.value; if (e.value !== v) { const at = document.activeElement === e ? e.selectionStart : null; e.value = v; if (at !== null) e.setSelectionRange(at, at); } }
  }
  set(f, v) { this.app.do('Fill in', (t) => { Pdf.setField(t, this.now(f), v); return true; }, { join: `field:${f.ref.num}` }); }
  /** What is being typed goes into the file at once. */
  flush() { for (const k of [...this.wait]) k(); }
  leave() { const e = document.activeElement; if (e?.classList?.contains('alpdf-field')) e.blur(); }
  drawn(x, v) { for (const e of x.fields?.querySelectorAll('.open') || []) if (e !== document.activeElement && v >= +(e.dataset.v ?? 0)) e.classList.remove('open'); }
}
Object.assign(Pdf, { Tools, Fill, TOOL_NAMES: NAMES, TOOL_KEYS: KEYS, COLORS, cssOf: css, whenOf: when, kinds: { TEXTUAL, SHAPES, SIGNS } });
})();
