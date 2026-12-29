// What stands beside the pages and in windows over them: small pages, contents, notes, searching, and the larger jobs.
'use strict';

(() => {
const { ui, Trouble } = Pdf, { button, tool, menu, mark, dialog, toast, give } = ui;
const many = (n, one, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;
const size = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3)).toLocaleString()} kB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`);

class Side {
  constructor(app) {
    this.app = app; this.tab = 'pages'; this.chosen = new Set(); this.small = new Map(); this.shown = new Set();
    this.body = h('div', { class: 'alpdf-sidebody' }); this.tabs = h('div', { class: 'alpdf-tabs', role: 'tablist', 'aria-label': 'Beside the pages' });
    this.el = h('aside', { class: 'alpdf-side', hidden: true, 'aria-label': 'Beside the pages' }, this.tabs, this.body);
    this.eyes = new IntersectionObserver((l) => { for (const e of l) { const id = e.target.dataset.id; if (e.isIntersecting) this.shown.add(id); else this.shown.delete(id); } this.app.view.pump(); if (this.app.view.quiet) this.draw(); }, { root: this.body, rootMargin: '300px' });
    if (app.phone) this.body.addEventListener('click', (e) => { if (e.target.closest('.alpdf-entry, .alpdf-notes [data-num]')) this.show(this.tab, false); }); // it covered the page
    // Files that are dropped here come in between the pages.
    this.el.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files') && !app.readonly) { e.preventDefault(); e.stopPropagation(); } });
    this.el.addEventListener('drop', (e) => { const f = [...(e.dataTransfer?.files || [])]; if (!f.length || app.readonly) return; e.preventDefault(); e.stopPropagation(); const c = e.target.closest('.alpdf-small'); app.insert(f, c ? +c.dataset.i + 1 : app.book.doc.pages.length); });
  }
  get open() { return !this.el.hidden; }
  show(tab = this.tab, on = true) { this.tab = tab; this.el.hidden = !on; this.app.el.classList.toggle('sided', on); this.app.bars.side(); if (on) this.fill(); }
  toggle() { this.show(this.tab, !this.open); if (this.open) this.tabs.querySelector('[aria-selected=true]').focus(); }
  fill() {
    if (!this.open) return;
    const { doc } = this.app.book, files = Pdf.attached(doc), list = [['pages', 'Pages', 'pages'], ['contents', 'Contents', 'list'], ['notes', 'Notes', 'note'], ...(files.length ? [['files', 'Files', 'clip']] : [])];
    if (!list.some(([k]) => k === this.tab)) this.tab = 'pages';
    this.tabs.replaceChildren(...list.map(([k, t, i]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === this.tab), tabindex: k === this.tab ? '0' : '-1', 'aria-label': t, title: t, onclick: () => { this.tab = k; this.fill(); this.tabs.querySelector('[aria-selected=true]').focus(); } }, this.app.phone ? t : mark(i))), tool('close', 'Close this', () => { this.show(this.tab, false); this.app.view.el.focus(); }));
    this.tabs.onkeydown = (e) => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by || e.target.getAttribute('role') !== 'tab') return; e.preventDefault(); e.stopPropagation(); const n = list.findIndex(([k]) => k === this.tab); this.tab = list[(n + by + list.length) % list.length][0]; this.fill(); this.tabs.querySelector('[aria-selected=true]').focus(); };
    this[this.tab === 'pages' ? 'pages' : this.tab === 'contents' ? 'contents' : this.tab === 'notes' ? 'notes' : 'files'](files);
  }

  // ---- small pages ------------------------------------------------------------------------------------------------------------------

  pages() {
    const { view, readonly } = this.app, n = view.sheets.length, ids = new Set(view.sheets.map((x) => String(x.id)));
    for (const k of this.small.keys()) if (!ids.has(k)) this.small.delete(k); this.chosen = new Set([...this.chosen].filter((k) => ids.has(k)));
    const kept = this.body.querySelector('.alpdf-smalls'), top = kept ? this.body.scrollTop : 0; this.eyes.disconnect(); this.shown.clear();
    const list = h('div', { class: 'alpdf-smalls', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Pages' }, view.sheets.map((x) => {
      const id = String(x.id), had = this.small.get(id), c = had?.c || h('canvas', { 'aria-hidden': 'true' }), k = (this.app.phone ? 100 : 118) / Math.max(x.w, x.h * 0.78); if (!had) this.small.set(id, { c, v: -1 });
      c.style.width = `${Math.round(x.w * k)}px`; c.style.height = `${Math.round(x.h * k)}px`;
      return h('div', { class: 'alpdf-small', role: 'option', 'data-id': id, 'data-i': x.i, tabindex: x.i === view.at ? '0' : '-1', 'aria-selected': String(this.chosen.has(id)), 'aria-label': `Page ${view.names?.[x.i] || x.i + 1}` }, c, h('span', {}, view.names?.[x.i] || String(x.i + 1)));
    }));
    const acts = !readonly && h('div', { class: 'alpdf-acts', role: 'toolbar', 'aria-label': 'Pages' }, tool('left', 'Turn to the left', () => this.act('left')), tool('turn', 'Turn to the right', () => this.act('right')), tool('drop', 'Delete', () => this.act('drop')), tool('add', 'Put in', (e) => this.addMenu(e.currentTarget)), tool('more', 'More for pages', (e) => this.moreMenu(e.currentTarget)));
    const say = h('p', { class: 'alpdf-hint alpdf-count', 'aria-live': 'polite' });
    const f = this.body.contains(document.activeElement) && document.activeElement, back = f && (f.dataset.id ? `.alpdf-small[data-id="${f.dataset.id}"]` : f.ariaLabel && `.alpdf-acts [aria-label="${f.ariaLabel}"]`);
    this.body.replaceChildren(...[acts, say, list].filter(Boolean)); this.body.scrollTop = top; if (f) (back && this.body.querySelector(back) || list.children[view.at] || list.firstChild)?.focus({ preventScroll: true }); this.count = say; this.list = list; this.said();
    for (const e of list.children) this.eyes.observe(e); this.turned(!kept);
    list.addEventListener('pointerdown', (e) => this.grab(e)); list.addEventListener('keydown', (e) => this.key(e));
  }
  said() { if (!this.count) return; this.count.textContent = this.app.phone && !this.app.readonly ? (this.chosen.size ? `${many(this.chosen.size, 'page')} marked. Tap more, or hold and pull to move.` : 'Hold a page to turn, move or delete it.') : this.chosen.size > 1 ? `${many(this.chosen.size, 'page')} marked` : ''; this.el.classList.toggle('chosen', this.chosen.size > 0); }
  picks() { const { view } = this.app, l = view.sheets.filter((x) => this.chosen.has(String(x.id))).map((x) => x.i); return l.length ? l : [view.at]; }
  mark(ids, focus) { this.chosen = new Set(ids); for (const e of this.list.children) e.setAttribute('aria-selected', String(this.chosen.has(e.dataset.id))); this.said(); if (focus) { for (const e of this.list.children) e.tabIndex = e === focus ? 0 : -1; focus.focus(); } }
  turned(first = false) {
    if (!this.open || this.tab !== 'pages' || !this.list) return; const { at } = this.app.view;
    for (const e of this.list.querySelectorAll('.now')) e.classList.remove('now'); const e = this.list.children[at]; if (!e) return; e.classList.add('now'); e.setAttribute('aria-current', 'page');
    if (!this.list.contains(document.activeElement) || first) { const r = e.getBoundingClientRect(), b = this.body.getBoundingClientRect(); if (r.top < b.top + 40 || r.bottom > b.bottom) this.body.scrollTop += r.top - b.top - b.height / 3; }
  }
  /** Small pictures are made while nothing else is to be drawn. */
  async draw() {
    if (this.drawing || !this.open || this.tab !== 'pages') return;
    this.drawing = true;
    try {
      for (;;) {
        const { view, engine } = this.app, x = view.sheets.find((q) => this.shown.has(String(q.id)) && this.small.get(String(q.id))?.v !== q.v); if (!x || view.dead || !view.quiet) break;
        const s = this.small.get(String(x.id)), { v } = x; let out = null; try { out = await engine.small({ page: x.i, size: 230 }); } catch { /* it stays white */ }
        s.v = v; if (out && engine === this.app.engine) view.put(s.c, out.picture);
      }
    } finally { this.drawing = false; }
  }
  key(e) {
    const c = e.target.closest('.alpdf-small'); if (!c) return; const all = [...this.list.children], i = all.indexOf(c), cols = Math.max(1, Math.round(this.list.clientWidth / (all[0].offsetWidth || 1)) || 1), to = { ArrowDown: i + cols, ArrowUp: i - cols, ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key]; let ate = true;
    if (e.altKey && to !== undefined && !this.app.readonly) this.moveTo(this.picks(), Math.max(0, Math.min(all.length, to > i ? to + 1 : to)), c.dataset.id);
    else if (to !== undefined) { const f = all[Math.max(0, Math.min(all.length - 1, to))]; if (e.shiftKey) { this.from ??= i; const [a, b] = [this.from, +f.dataset.i].sort((p, q) => p - q); this.mark(all.slice(a, b + 1).map((q) => q.dataset.id), f); } else { this.from = null; this.mark([f.dataset.id], f); this.app.view.go(+f.dataset.i); } } else if (e.key === 'Enter') { this.app.jump(i); this.app.view.el.focus(); } else if (e.key === ' ') { const s = new Set(this.chosen); if (s.has(c.dataset.id)) s.delete(c.dataset.id); else s.add(c.dataset.id); this.mark(s, c); } else if ((e.key === 'Delete' || e.key === 'Backspace') && !this.app.readonly) this.act('drop'); else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') this.mark(all.map((q) => q.dataset.id)); else ate = false;
    if (ate) { e.preventDefault(); e.stopPropagation(); }
  }
  /** A click chooses, pulling moves. */
  grab(e) {
    const c = e.target.closest('.alpdf-small'); if (!c || e.button !== 0) return; const id = c.dataset.id, all = [...this.list.children], { view } = this.app, touch = e.pointerType === 'touch';
    let moving = false, at = null, line = null, hold = touch ? null : true; const timer = touch && setTimeout(() => { hold = true; this.mark(this.chosen.has(id) ? this.chosen : this.app.phone ? [...this.chosen, id] : [id]); navigator.vibrate?.(8); }, 380);
    const move = (q) => {
      if (!moving && Math.hypot(q.clientX - e.clientX, q.clientY - e.clientY) < 5) return;
      if (!hold || this.app.readonly) { if (touch) end(); return; }
      if (!moving) { moving = true; if (!this.chosen.has(id)) this.mark([id]); this.list.classList.add('moving'); line = h('i', { class: 'alpdf-between' }); this.list.append(line); }
      const near = all.map((n) => { const r = n.getBoundingClientRect(); return [Math.hypot((q.clientX - r.left - r.width / 2) * 0.6, q.clientY - r.top - r.height / 2), n, r]; }).sort((a, b) => a[0] - b[0])[0], after = this.list.clientWidth > 260 ? q.clientX > near[2].left + near[2].width / 2 : q.clientY > near[2].top + near[2].height / 2; at = +near[1].dataset.i + (after ? 1 : 0);
      const b = this.list.getBoundingClientRect(), wide = this.list.clientWidth > 260; Object.assign(line.style, wide ? { left: `${(after ? near[2].right : near[2].left) - b.left - 1}px`, top: `${near[2].top - b.top}px`, height: `${near[2].height}px`, width: '3px' } : { left: '14px', right: '14px', top: `${(after ? near[2].bottom : near[2].top) - b.top - 1}px`, height: '3px' });
      const s = this.body.getBoundingClientRect(); if (q.clientY < s.top + 40) this.body.scrollTop -= 12; else if (q.clientY > s.bottom - 40) this.body.scrollTop += 12;
    };
    const end = () => { clearTimeout(timer); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', end); removeEventListener('touchmove', still); line?.remove(); this.list.classList.remove('moving'); };
    const still = (q) => { if (hold && touch && q.cancelable) q.preventDefault(); };
    const up = (q) => {
      end(); if (moving) { if (at !== null) this.moveTo(this.picks(), at); return; }
      if (this.app.phone && touch && hold) return;
      if (this.app.phone && touch && !this.chosen.size) { this.show('pages', false); this.app.view.go(+c.dataset.i); return; }
      if (q.ctrlKey || q.metaKey || (this.app.phone && touch)) { const s = new Set(this.chosen); if (s.has(id)) s.delete(id); else s.add(id); this.mark(s, c); } else if (q.shiftKey) { const [a, b] = [view.at, +c.dataset.i].sort((x, y) => x - y); this.mark(all.slice(a, b + 1).map((n) => n.dataset.id), c); } else { this.mark([id], c); this.app.jump(+c.dataset.i); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', end); addEventListener('touchmove', still, { passive: false });
  }
  moveTo(list, at, focus = null) {
    const n = this.app.view.sheets.length, go = new Set(list), l = Array.from({ length: n }, (_, i) => i), rest = l.filter((i) => !go.has(i)), to = l.slice(0, at).filter((i) => !go.has(i)).length; rest.splice(to, 0, ...list); if (rest.every((v, i) => v === i)) return;
    this.app.do('Move pages', (t) => { Pdf.arrange(t, rest); return true; }); if (focus) this.list.querySelector(`[data-id="${focus}"]`)?.focus();
  }
  act(what) {
    const l = this.picks(), n = this.app.view.sheets.length;
    if (what === 'left' || what === 'right') { this.app.do('Turn pages', (t) => { Pdf.turnPages(t, l, what === 'left' ? -90 : 90); return true; }); return; }
    if (l.length >= n) { toast('One page has to stay.'); return; }
    if (this.app.do('Delete pages', (t) => { Pdf.arrange(t, Array.from({ length: n }, (_, i) => i).filter((i) => !l.includes(i))); return true; })) toast(`${many(l.length, 'page')} deleted`, 'Undo', () => this.app.undo());
  }
  addMenu(near) { const at = Math.max(...this.picks()) + 1; menu(near, [`Behind page ${at}`, ['An empty page', () => this.app.do('Empty page', (t) => { const n = this.app.view.sheets.length; Pdf.arrange(t, [...Array(at).keys(), null, ...Array.from({ length: n - at }, (_, i) => at + i)], [Pdf.blankPage(t, at - 1)]); return true; }), { icon: 'page' }], ['From a PDF or a picture', () => this.app.pickFiles((f) => this.app.insert(f, at)), { icon: 'take' }]]); }
  moreMenu(near) {
    const l = this.picks(), n = this.app.view.sheets.length, all = Array.from({ length: n }, (_, i) => i);
    menu(near, [l.length > 1 ? `${l.length} pages` : `Page ${l[0] + 1}`, ['Save as a PDF of their own', () => this.app.takeOut([l]), { icon: 'take' }], ['Twice', () => this.app.do('Twice', (t) => { const fresh = Pdf.bring(t, new Pdf.Doc(this.app.book.bytes()), l), at = l[l.length - 1] + 1; Pdf.arrange(t, [...all.slice(0, at), ...fresh.map(() => null), ...all.slice(at)], fresh); return true; }), { icon: 'copy' }], ['Other way round', () => { const r = l.slice().reverse(); this.app.do('Other way round', (t) => { Pdf.arrange(t, all.map((i) => (l.includes(i) ? r[l.indexOf(i)] : i))); return true; }); }, { off: l.length < 2 }], null,
      ['Divide the file', () => this.app.divide()], ['Page numbers', () => this.app.numbers(), { icon: 'number' }], ['Crop', () => this.app.tools.choose('crop'), { icon: 'crop' }], ['Take back all cropping', () => this.app.do('Take back cropping', (t) => { Pdf.cropPages(t, all, null); return true; })]], { right: true });
  }

  // ---- contents, notes, files -----------------------------------------------------------------------------------------------------------

  contents() {
    const row = (l, deep) => h('ul', { role: deep ? 'group' : 'tree' }, l.map((o) => { const kids = o.kids.length > 0 && row(o.kids, deep + 1), li = h('li', { role: 'treeitem', 'aria-expanded': kids ? String(o.open || deep < 1) : null }); if (kids) kids.hidden = !(o.open || deep < 1); li.append(h('div', { class: 'alpdf-row' }, kids ? h('button', { type: 'button', class: 'alpdf-fold', 'aria-label': 'Open or close', onclick: () => { kids.hidden = !kids.hidden; li.setAttribute('aria-expanded', String(!kids.hidden)); } }, mark('next')) : h('i'), h('button', { type: 'button', class: 'alpdf-entry', disabled: !o.to, onclick: (e) => this.app.tools.follow({ to: o.to, el: e.currentTarget }) }, o.title))); if (kids) li.append(kids); return li; }));
    const l = Pdf.outline(this.app.book.doc); this.body.replaceChildren(l.length ? h('div', { class: 'alpdf-toc' }, row(l, 0)) : h('p', { class: 'alpdf-none' }, 'This file has no contents.'));
  }
  notes() {
    const { doc } = this.app.book, all = doc.pages.flatMap((p, i) => (Array.isArray(p.dict.get('Annots')) ? Pdf.marksOf(doc, i).filter((m) => !m.hidden).sort((a, b) => b.rect[3] - a.rect[3]) : [])), only = this.said_, l = only ? all.filter((m) => m.text || m.replies) : all;
    const words = (m) => { if (m.text) return m.text; if (!Pdf.kinds.TEXTUAL.has(m.kind)) return ''; const q = m.d.list('QuadPoints') || [], t = this.app.view.text(m.page); let s = ''; for (let i = 0; i < t.s.length && s.length < 160; i++) { const x = t.q[i * 5] + t.q[i * 5 + 2] / 2, y = t.q[i * 5 + 1] + t.q[i * 5 + 3] / 2 + t.q[i * 5 + 4] * 0.3; for (let k = 0; k + 7 < q.length; k += 8) if (x > Math.min(q[k], q[k + 4]) && x < Math.max(q[k + 2], q[k + 6]) && y > Math.min(q[k + 1], q[k + 5]) && y < Math.max(q[k + 1], q[k + 5])) { s += t.s[i]; break; } } return s; };
    this.body.replaceChildren(all.length > 0 ? ui.toggle('Only with words', only, (on) => { this.said_ = on; this.notes(); }) : '', l.length ? h('ul', { class: 'alpdf-notes' }, l.slice(0, 1500).map((m) => h('li', {}, h('button', { type: 'button', class: m.done ? 'done' : null, 'data-num': m.num, 'aria-current': this.app.tools.on?.num === m.num ? 'true' : null, onclick: () => { this.app.view.reveal(m.page, m.rect); const o = this.app.tools.find(m.num); if (o) this.app.tools.pick(o, true); this.picked(); } }, h('i', { style: `background:${Pdf.cssOf(m.color?.length ? m.color : [0.6])}` }), h('span', {}, h('small', {}, `${Pdf.MARK_TITLES[m.kind]}, page ${this.app.view.names?.[m.page] || m.page + 1}${m.by ? `, ${m.by}` : ''}${m.done ? ', done' : ''}`), h('span', { class: 'alpdf-words' }, words(m).slice(0, 300)), (m.replies || []).map((r) => h('span', { class: 'alpdf-words re' }, `${r.by || 'Somebody'}: ${r.text}`))))))) : h('p', { class: 'alpdf-none' }, all.length ? 'None of the marks has words.' : 'There are no notes or marks in this file.'));
  }
  picked() { if (!this.open || this.tab !== 'notes') return; const n = this.app.tools.on?.num; for (const b of this.body.querySelectorAll('[data-num]')) { if (+b.dataset.num === n) { b.setAttribute('aria-current', 'true'); b.scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-current'); } }
  files(l) { this.body.replaceChildren(h('p', { class: 'alpdf-hint' }, 'These files travel inside of this one. They aren’t opened here. Save only what you expect.'), h('ul', { class: 'alpdf-notes' }, l.map((f) => h('li', {}, h('button', { type: 'button', onclick: () => { try { give(new Blob([f.stream.data()], { type: 'application/octet-stream' }), f.name); } catch (e) { toast(e.message); } } }, mark('take'), h('span', {}, f.name)))))); }
  close() { this.eyes.disconnect(); }
}

// ---- searching ------------------------------------------------------------------------------------------------------------------------------

class Search {
  constructor(app) {
    this.app = app; this.hits = []; this.by = new Map(); this.at = -1; this.run = 0;
    this.input = h('input', { type: 'search', class: 'alpdf-line', placeholder: 'Find in this file', 'aria-label': 'Find in this file', autocomplete: 'off', spellcheck: 'false', maxlength: 300 }); this.say = h('span', { class: 'alpdf-hint', role: 'status' });
    this.whole = h('button', { type: 'button', class: 'alpdf-tool alpdf-whole', 'aria-pressed': 'false', 'aria-label': 'Whole words only', title: 'Whole words only', onclick: () => { this.whole.setAttribute('aria-pressed', String(this.whole.getAttribute('aria-pressed') !== 'true')); this.find(); } }, 'ab');
    this.black = !app.readonly && button('Black out all', () => this.blackAll(), 'quiet', { hidden: true });
    this.el = h('div', { class: 'alpdf-search', role: 'search', hidden: true }, this.input, this.say, this.whole, tool('up', 'The one before', () => this.step(-1)), tool('below', 'The next one', () => this.step(1)), this.black, tool('close', 'Close the search', () => this.show(false)));
    let timer = 0; this.input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => this.find(), 160); });
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === this.input) { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); this.show(false); } else if ((e.ctrlKey || e.metaKey) && 'fp'.includes(e.key.toLowerCase())) return; e.stopPropagation(); });
  }
  show(on = true) {
    this.el.hidden = !on; if (on) { const m = this.app.view.sel && this.app.view.copied(); if (m && m.length < 80 && !m.includes('\n')) this.input.value = m; if (this.app.phone) this.app.view.select(null); this.input.focus(); this.input.select(); if (this.input.value) this.find(); return; }
    // What was found last stays marked, so that something can be done with it.
    const f = this.hits[this.at]; this.run++; this.hits = []; this.by.clear(); this.at = -1; for (const x of this.app.view.sheets) this.paint(x); if (f) this.app.view.select({ i: f.i, at: f.a }, { i: f.i, at: f.z }); this.app.view.el.focus({ preventScroll: true });
  }
  async find() {
    const what = this.input.value, run = ++this.run, { view, engine } = this.app, n = view.sheets.length, begin = view.at; this.hits = []; this.by = new Map(); this.at = -1; if (this.black) this.black.hidden = true;
    for (const x of view.sheets) this.paint(x); if (!what.trim()) { this.say.textContent = ''; return; }
    let letters = 0, late = performance.now();
    for (let k = 0; k < n; k++) {
      const i = (begin + k) % n, x = view.sheets[i]; let t = x.words; if (!t) { try { t = await engine.text(i); } catch { t = null; } if (run !== this.run) return; if (t && x.near) x.words ||= t; } if (!t) continue;
      letters += t.s.length; const l = Pdf.findIn(t, what, { whole: this.whole.getAttribute('aria-pressed') === 'true' }).map(([a, z]) => ({ i, a, z }));
      if (l.length) { this.by.set(i, { l, d: null, t }); const now = this.hits[this.at]; this.hits = [...this.by.keys()].sort((a, b) => a - b).flatMap((q) => this.by.get(q).l); if (now) this.at = this.hits.indexOf(now); this.paint(x); if (this.at < 0) { const first = l.findIndex((o) => k > 0 || this.below(o)); if (first >= 0) this.to(this.hits.indexOf(l[first])); } }
      if (performance.now() - late > 60) { late = performance.now(); this.told(k + 1 < n); await Pdf.rest(); if (run !== this.run) return; }
    }
    if (this.at < 0 && this.hits.length) this.to(0); this.told(false); if (!letters) this.say.textContent = 'No words in this file. It may be scanned.'; if (this.black) this.black.hidden = !this.hits.length;
  }
  below(o) { const x = this.app.view.sheets[o.i], q = Pdf.quads(this.by.get(o.i).t, o.a, o.z)[0]; return q && x.top + Pdf.put(x.m, q[0], q[1])[1] * this.app.view.k >= this.app.view.el.scrollTop - 10; }
  told(more) { this.say.textContent = this.hits.length ? `${this.at + 1} of ${this.hits.length.toLocaleString()}${more ? ' so far' : ''}` : more ? 'Looking' : 'Not found'; }
  step(by) { if (!this.hits.length) return; this.to((this.at + by + this.hits.length) % this.hits.length); this.told(false); }
  to(n) { const was = this.hits[this.at], f = this.hits[(this.at = n)]; if (!f) return; const q = Pdf.quads(this.by.get(f.i).t, f.a, f.z)[0]; if (q) this.app.view.reveal(f.i, [Math.min(q[0], q[4]), Math.min(q[1], q[5]), Math.max(q[2], q[6]), Math.max(q[3], q[7])]); for (const i of new Set([was?.i, f.i])) if (i !== undefined) this.paint(this.app.view.sheets[i]); }
  paint(x) {
    if (!x?.layer) return; const p = this.by.get(x.i); if (!p) { if (x.layer.hits.firstChild) x.layer.hits.replaceChildren(); return; } const { view } = this.app, now = this.hits[this.at];
    const d = p.l.filter((o) => o !== now).map((o) => view.line(x, Pdf.quads(p.t, o.a, o.z))).join(''); x.layer.hits.replaceChildren(view.path(d), ...(now?.i === x.i ? [view.path(view.line(x, Pdf.quads(p.t, now.a, now.z)), { class: 'now' })] : []));
  }
  blackAll() { if (!this.app.may()) return; const { tools } = this.app, l = this.hits.flatMap((o) => tools.boxes(o.i, o.a, o.z)); if (tools.kind !== 'black') tools.choose('black'); tools.addBlack(l); this.show(false); this.app.view.select(null); toast(`${many(l.length, 'place')} marked for blacking out. Look at them, then go on.`); }
}

// ---- windows for the larger jobs ---------------------------------------------------------------------------------------------------------------

/** A window that can't be left while something runs. */
async function busy(title, go, back) {
  const say = h('p', { role: 'status' }, 'One moment.'), box = dialog(title, h('div', {}, say, h('div', { class: 'alpdf-runs' }, h('i'))), null, { back }); box.addEventListener('cancel', (e) => e.preventDefault()); box.classList.add('alpdf-busy');
  let end = false; box.addEventListener('close', () => { if (!end) box.showModal(); });
  try { return await go((t) => { say.textContent = t; }); } finally { end = true; box.close(); }
}
const WHERE = { details: 'the details about the file', marks: 'a note or a mark', contents: 'the contents', files: 'an attached file', other: 'a hidden part of the file' };

const jobs = {
  async blackNow() {
    const { tools, view } = this; if (!tools.black.length || !this.may()) return;
    const map = new Map(); for (const b of tools.black) { const x = view.sheets.find((q) => q.id === b.id); if (x) { if (!map.has(x.i)) map.set(x.i, []); map.get(x.i).push(b.r); } }
    const sure = await this.ask('Black these out?', h('div', {}, h('p', {}, `${many(tools.black.length, 'place')} on ${many(map.size, 'page')}. The words, lines and parts of pictures beneath are taken out of the file, not only covered.`), h('p', { class: 'alpdf-hint' }, 'Earlier versions of this file still have them. Drive keeps those for you under History. Whoever you send this file to only gets this version. The black boxes show how long the words were.')), 'Black out'); if (!sure) return;
    let out; try { out = await this.work('Blacking out', 'blackout', { map: [...map] }); } catch (e) { toast(`Nothing was changed. ${e.message}`); return; }
    if (out.left.length) { toast('Something would have been left beneath, so nothing was changed. Try somewhat larger boxes.'); return; }
    tools.black = []; this.replace('Black out', out.bytes); tools.choose('select'); this.blackDone(out);
  },
  blackDone(out) {
    const by = new Map(); for (const f of out.found) { if (!by.has(f.word)) by.set(f.word, []); by.get(f.word).push(f); } const seen = (f) => f.page !== undefined && !f.where, pages = [...by].filter(([, l]) => l.some(seen)), parts = [...new Set(out.found.filter((f) => f.where).map((f) => f.where))];
    const box = dialog('Blacked out', h('div', {}, h('p', {}, 'The new file was read again, and there are no letters beneath the boxes any more.'), out.notes.map((n) => h('p', { class: 'alpdf-hint' }, n)),
      pages.length > 0 && [h('h4', {}, 'The same words are still in other places'), h('ul', { class: 'alpdf-found' }, pages.slice(0, 40).map(([w, l]) => { const on = l.filter(seen); return h('li', {}, h('span', {}, h('strong', {}, w), h('small', {}, `Page ${on.slice(0, 12).map((f) => f.page + 1).join(', ')}${on.length > 12 ? ' and more' : ''}`)), button('Mark these too', (e) => { e.currentTarget.disabled = true; for (const f of on) this.tools.addBlack(Pdf.findIn(this.view.text(f.page), w, { whole: true }).flatMap(([a, z]) => this.tools.boxes(f.page, a, z))); this.tools.choose('black'); })); }))],
      parts.length > 0 && [h('h4', {}, 'And beside the pages'), h('p', {}, `Some of these words are still in ${parts.map((k) => WHERE[k]).join(' and in ')}.`), !out.hushed && button('Take them out there too', async () => { box.close(); let more; try { more = await this.work('Taking them out', 'hush', { words: out.words }); } catch (e) { toast(`Nothing was changed. ${e.message}`); return; } this.replace('Take the words out', more.bytes); this.blackDone({ ...out, found: more.found, notes: [], hushed: true }); }, 'quiet edge'), (out.hushed || parts.includes('files')) && button('Look at hidden things', () => { box.close(); this.hiddenThings(); })]), [button('Done', () => box.close(), 'solid', { autofocus: true })], { kind: 'alpdf-wide', back: this.view.el });
  },
  async hiddenThings() {
    let l; try { l = await this.work('Looking for hidden things', 'hidden', {}); } catch (e) { toast(e.message); return; } if (!l) return;
    if (!l.length) { const box = dialog('Nothing hidden', h('p', {}, 'No names, programs, notes, scripts, attached files or unseen text were found.'), [button('Good', () => box.close(), 'solid', { autofocus: true })], { back: this.view.el }); return; }
    const on = new Set(l.filter((x) => !x.only && x.kind !== 'unseen' && x.kind !== 'marks').map((x) => x.kind)), go = button('Take out', async () => { box.close(); if (!this.may()) return; let out; try { out = await this.work('Taking it out', 'dropHidden', { kinds: [...on] }); } catch (e) { toast(`Nothing was changed. ${e.message}`); return; } this.replace('Take out hidden things', out.bytes); toast(out.left.length ? `Still there: ${out.left.join(', ')}` : 'Taken out. The new file was looked through again.', 'Undo', () => this.undo()); }, 'solid');
    const box = dialog('Hidden in this file', h('div', {}, h('p', {}, 'Whoever gets the file can find these, though they aren’t on the pages.'), h('ul', { class: 'alpdf-hidden' }, l.map((x) => h('li', {}, x.only || this.readonly ? h('strong', {}, x.name) : ui.toggle(x.name, on.has(x.kind), (v) => { if (v) on.add(x.kind); else on.delete(x.kind); go.disabled = !on.size; }), h('p', { class: 'alpdf-hint' }, x.about), x.lines.length > 0 && h('dl', {}, x.lines.slice(0, 30).flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]))))), !this.readonly && h('p', { class: 'alpdf-hint' }, 'Earlier versions in Drive still have them.')), [button('Close', () => box.close()), !this.readonly && go].filter(Boolean), { kind: 'alpdf-wide', back: this.view.el }); go.disabled = !on.size;
  },
  smaller() {
    const now = this.book.bytes().length, under = h('input', { type: 'number', class: 'alpdf-line alpdf-num', min: '0.1', step: '0.1', 'aria-label': 'Largest size in megabytes', placeholder: '5' }); let how = '1';
    const kinds = [['0', 'Good enough to print', 'Pictures keep 220 dots per inch.'], ['1', 'Good on a screen', 'Pictures keep 150 dots per inch.'], ['2', 'Small', 'Pictures get coarser, 110 dots per inch.'], ['under', 'Below a certain size', 'As good as it can be under it.']];
    const box = dialog('Make it smaller', h('div', {}, h('p', {}, `Now it is ${size(now)}. Text and lines stay as sharp as they are. You see the new size before anything is changed.`), h('div', { class: 'alpdf-ways', role: 'radiogroup', 'aria-label': 'How small' }, kinds.map(([k, t, a]) => { const i = h('input', { type: 'radio', name: 'alpdf-how', value: k }); i.checked = k === how; i.addEventListener('change', () => { how = k; if (k === 'under') under.focus(); }); return h('label', {}, i, h('span', {}, t, h('small', {}, a)), k === 'under' && h('span', { class: 'alpdf-mb' }, under, 'MB')); }))), [button('Cancel', () => box.close()), button('Try it', async () => {
      const most = +under.value * 1e6; if (how === 'under' && !(most > 0)) { under.focus(); return; } box.close(); if (!this.may()) return; let out; try { out = await this.work('Making it smaller', 'shrink', how === 'under' ? { under: most } : { level: +how }); } catch (e) { toast(e.message); return; }
      const n = out.bytes.length; if (n > now * 0.98) { toast('It can’t be made noticeably smaller.'); return; }
      const ok = await this.ask('Smaller', h('div', {}, h('p', {}, `${size(now)} become ${size(n)}.`), how === 'under' && n > most && h('p', {}, 'That is as small as it gets here. It is still above what you wanted. Dividing the file may help.'), h('p', { class: 'alpdf-hint' }, 'You can look at it, and take it back with undo.')), 'Keep the smaller one'); if (ok) this.replace('Make smaller', out.bytes);
    }, 'solid')], { kind: 'alpdf-wide', back: this.view.el });
  },
  numbers() {
    const n = this.view.sheets.length, o = { place: 'bottom center', start: 1, from: 1, of: false }, num = (k, t) => { const i = h('input', { type: 'number', class: 'alpdf-line alpdf-num', value: o[k], min: '1', max: k === 'from' ? n : 99999, 'aria-label': t }); i.addEventListener('input', () => { o[k] = Math.max(1, Math.floor(+i.value) || 1); }); return h('label', { class: 'alpdf-set' }, t, i); };
    const box = dialog('Page numbers', h('div', {}, h('p', {}, 'They are written onto the pages, so everybody sees them.'), h('label', { class: 'alpdf-set' }, 'Where', ui.select([['bottom center', 'At the bottom, in the middle'], ['bottom right', 'At the bottom, on the right'], ['bottom left', 'At the bottom, on the left'], ['top center', 'At the top, in the middle'], ['top right', 'At the top, on the right'], ['top left', 'At the top, on the left']], o.place, (v) => { o.place = v; })), num('from', 'Begin on page'), num('start', 'With the number'), ui.toggle('With how many there are, like 3 of 12', false, (v) => { o.of = v; })), [button('Cancel', () => box.close()), button('Write them', () => { box.close(); this.do('Page numbers', (t) => { Pdf.numberPages(t, Array.from({ length: n }, (_, i) => i).slice(o.from - 1), { start: o.start, place: o.place, of: o.of }); return true; }, { ink: true }); }, 'solid')], { back: this.view.el });
  },
  divide() {
    const n = this.view.sheets.length, by = h('input', { type: 'number', class: 'alpdf-line alpdf-num', value: '1', min: '1', max: n, 'aria-label': 'Pages in each' }), top = Pdf.outline(this.book.doc).filter((o) => o.to?.page !== undefined).map((o) => o.to.page), marks = [...new Set([0, ...top])].sort((a, b) => a - b), cut = (l) => l.map((a, i) => Array.from({ length: (l[i + 1] ?? n) - a }, (_, k) => a + k));
    const box = dialog('Divide the file', h('div', {}, h('p', {}, 'You get several PDFs. This one stays as it is.'), h('label', { class: 'alpdf-set' }, 'Pages in each', by)), [button('Cancel', () => box.close()), marks.length > 1 && button(`At its ${marks.length} chapters`, () => { box.close(); this.takeOut(cut(marks)); }), button('Divide', () => { const k = Math.max(1, Math.floor(+by.value) || 1); box.close(); this.takeOut(cut(Array.from({ length: Math.ceil(n / k) }, (_, i) => i * k))); }, 'solid')].filter(Boolean), { back: this.view.el });
  },
  /** Pages as files of their own. Several come in one zip file. */
  async takeOut(lists) {
    try {
      const { doc } = this.book, name = this.file.name, out = []; await busy('Taking pages out', async (say) => { for (const l of lists) { out.push({ name: lists.length > 1 ? `${name} ${String(out.length + 1).padStart(String(lists.length).length, '0')}.pdf` : `${name}, ${l.length > 1 ? `pages ${l[0] + 1} to ${l.at(-1) + 1}` : `page ${l[0] + 1}`}.pdf`, data: Pdf.pickPages(doc, l) }); say(`${out.length} of ${lists.length}`); await Pdf.rest(); } });
      await this.hand(out, name); this.openly();
    } catch (e) { if (!(e instanceof Trouble)) throw e; toast(e.message); }
  },
  async hand(l, name) { if (l.length === 1) { give(new Blob([l[0].data], { type: 'application/octet-stream' }), l[0].name); return; } if (typeof Zip !== 'undefined') { give(await Zip.zip(l.map((f) => ({ name: f.name.replace(/[\\/:*?"<>|]/g, ' '), data: f.data }))), `${name}.zip`); return; } for (const f of l) { give(new Blob([f.data], { type: 'application/octet-stream' }), f.name); await new Promise((r) => setTimeout(r, 200)); } },
  /** "1-3, 7" as places of pages. */
  range(s, n) { const out = new Set(); for (const p of s.split(/[,;]/)) { const m = /^\s*(\d+)?\s*(-|to)?\s*(\d+)?\s*$/.exec(p); if (!m || (!m[1] && !m[3])) continue; const a = m[1] ? +m[1] : 1, z = m[2] ? (m[3] ? +m[3] : n) : a; for (let i = Math.max(1, a); i <= Math.min(n, z); i++) out.add(i - 1); } return [...out].sort((a, b) => a - b); },
  which() { const n = this.view.sheets.length, some = h('input', { class: 'alpdf-line', placeholder: `1-${Math.min(3, n)}, ${n}`, 'aria-label': 'Pages, such as 1-3, 7' }), w = { how: 'all', some, list: () => (w.how === 'all' ? Array.from({ length: n }, (_, i) => i) : w.how === 'now' ? [this.view.at] : this.range(some.value, n)) }, one = (k, ...t) => { const i = h('input', { type: 'radio', name: 'alpdf-which' }); i.checked = k === w.how; i.addEventListener('change', () => { w.how = k; if (k === 'some') some.focus(); }); if (k === 'some') some.addEventListener('focus', () => { i.checked = true; w.how = k; }); return h('label', {}, i, ...t); }; w.el = h('div', { class: 'alpdf-ways', role: 'radiogroup', 'aria-label': 'Which pages' }, one('all', h('span', {}, n === 1 ? 'The page' : `All ${n} pages`)), n > 1 && one('now', h('span', {}, `Page ${this.view.at + 1}`)), n > 1 && one('some', h('span', {}, 'These pages'), some)); return w; },
  asPictures() {
    const w = this.which(); let type = 'image/png', dpi = '150';
    const box = dialog('Pages as pictures', h('div', {}, w.el, h('label', { class: 'alpdf-set' }, 'Kind', ui.select([['image/png', 'PNG, exact'], ['image/jpeg', 'JPEG, smaller']], type, (v) => { type = v; })), h('label', { class: 'alpdf-set' }, 'Dots per inch', ui.select([['100', '100'], ['150', '150'], ['300', '300']], dpi, (v) => { dpi = v; }))), [button('Cancel', () => box.close()), button('Save', async () => { const list = w.list(); if (!list.length) { w.some.focus(); return; } box.close(); try { const l = await busy('Drawing the pages', (say) => Pdf.toPictures(this.book.bytes(), { list, dpi: +dpi, type, name: this.file.name, said: (k) => say(`${k} of ${list.length}`) })); await this.hand(l.map((p) => ({ name: p.name, data: p.blob })), this.file.name); this.openly(); } catch (e) { toast(e.message); } }, 'solid')], { back: this.view.el });
  },
  /** What comes out of a file with a password doesn't have one. */
  openly() { if (this.lock?.needed) toast('What you saved has no password. Anybody who gets it can open it.'); },
  async asText() { give(new Blob([await Pdf.text(this.book.bytes())], { type: 'text/plain;charset=utf-8' }), `${this.file.name}.txt`); this.openly(); },
  print() {
    const w = this.which(); let marks = true; const go = async () => { const list = w.list(); if (!list.length) { w.some.focus(); return; } box.close(); await this.printNow(list, marks); };
    const box = dialog('Print', h('div', {}, this.lock?.limits.includes('print') && h('p', {}, 'The author asked that this file isn’t printed. It is up to you.'), w.el, ui.toggle('With notes and marks', true, (v) => { marks = v; })), [button('Cancel', () => box.close()), button('Print', go, 'solid', { autofocus: true })], { back: this.view.el }); w.some.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  },
  /** The pages are drawn as pictures of their own size, and the browser prints those. */
  async printNow(list, marks) {
    document.querySelector('.alpdf-print')?.remove(); const sheet = h('div', { class: 'alpdf-print' }), css = h('style'), kinds = new Map(), urls = []; let rules = '';
    try {
      await busy('Getting the pages ready', async (say) => { let k = 0; const e = Pdf.engine(this.book.bytes()); try { for (const i of list) { const x = this.view.sheets[i], dpi = Math.min(200, 3500 / Math.max(x.w, x.h) * 72), { picture } = await e.render({ page: i, k: dpi / 72, marks }), c = document.createElement('canvas'); this.view.put(c, picture); const url = URL.createObjectURL(await new Promise((ok) => c.toBlob(ok, 'image/png'))); c.width = 0; urls.push(url); const key = `${x.w.toFixed(0)}x${x.h.toFixed(0)}`; if (!kinds.has(key)) { kinds.set(key, `alpdf${kinds.size}`); rules += `@page ${kinds.get(key)} { size: ${x.w.toFixed(2)}pt ${x.h.toFixed(2)}pt; margin: 0; } `; } const im = h('img', { src: url, alt: '' }); sheet.append(h('div', { style: `page: ${kinds.get(key)}; width: ${x.w}pt; height: ${x.h}pt` }, im)); await im.decode().catch(() => {}); say(`${++k} of ${list.length}`); } } finally { e.close(); } });
    } catch (e) { for (const u of urls) URL.revokeObjectURL(u); toast(`This can’t be printed. ${e.message}`); return; }
    css.textContent = rules; sheet.prepend(css); document.body.append(sheet); const end = () => { sheet.remove(); for (const u of urls) URL.revokeObjectURL(u); removeEventListener('afterprint', end); }; addEventListener('afterprint', end); globalThis.print();
  },
  about() {
    const { doc } = this.book, i = doc.trailer.dict('Info'), w = (k) => Pdf.words(i?.get(k)), x = this.view.sheets[this.view.at], mm = (v) => Math.round(v * 25.4 / 72), rows = [['Title', w('Title')], ['Author', w('Author')], ['Written with', w('Creator')], ['Made into a PDF by', w('Producer')], ['Made', Pdf.whenOf(Pdf.dateOf(i?.get('CreationDate')))], ['Changed', Pdf.whenOf(Pdf.dateOf(i?.get('ModDate')))], ['Pages', String(doc.pages.length)], [`Size of page ${x.i + 1}`, `${mm(x.w)} × ${mm(x.h)} mm, ${(x.w / 72).toFixed(1)} × ${(x.h / 72).toFixed(1)} in`], ['Size of the file', size(this.bytes().length)], ['Password', this.lock?.needed && (this.bytes() !== this.lock.whole ? 'Not any more, as it was changed' : this.lock.by === 'owner' ? 'Yes, and you used the one of the owner' : 'Yes')], ['The author asked', this.lock?.limits.length > 0 && `That it isn’t ${Pdf.wishes(this.lock.limits)}. Nothing here is blocked by that.`]].filter(([, v]) => v);
    const box = dialog('About this file', h('div', {}, h('dl', { class: 'alpdf-about' }, rows.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]))), [button('Hidden things', () => { box.close(); this.hiddenThings(); }), button('Close', () => box.close(), 'solid', { autofocus: true })], { back: this.view.el });
  },
};
Object.assign(Pdf, { Side, Search, jobs, busyBox: busy, sizeOf: size, manyOf: many });
})();
