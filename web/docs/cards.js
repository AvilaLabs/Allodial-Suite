// Notes that are pinned to the text: a card with words, a drawing, or both. A card belongs to a paragraph and keeps its distance to it, so
// it stays with its words. Comments are said to others about certain words, and are answered and settled. These are your own, for while you
// write. They are in the file and are merged like the rest, and are never printed and never in what you download.
'use strict';
(() => {
  const D = Docs, F = D.format, E = D.edit, { Around, ui: { p, pic, key, still, EASE, DRAW }, tools: { prefs, prefer, MAC } } = D;
  const TINTS = { yellow: 'Yellow', green: 'Green', blue: 'Blue', pink: 'Pink', grey: 'Grey' }, INKS = { ink: 'Black', red: 'Red', green: 'Green', blue: 'Blue' }, WIDTHS = [['Thin', 7], ['Thick', 18]], UNIT = 4, POINTS = 3000, SVG = 'http://www.w3.org/2000/svg';
  Object.assign(DRAW, {
    pin: p('M4 4h12v8.500L12.500 16H4zM16 12.500h-3.500V16M7 7.500h6M7 10.500h3'), pen: p('m4 16 .8-3.500 8.400-8.400a1.600 1.600 0 0 1 2.300 0l.4.4a1.600 1.600 0 0 1 0 2.300L7.500 15.200z'), rub: p('m8 16-4.300-4.300a1.200 1.200 0 0 1 0-1.700l6-6a1.200 1.200 0 0 1 1.700 0l4.600 4.600a1.200 1.200 0 0 1 0 1.700L10.500 16zM7 6.800l6.300 6.300M8 16h8.500'), fold: p('M5 10h10'), grip: p('M4 8h12M4 12h12'),
  });

  // ---- lines drawn by hand -----------------------------------------------------------------------------------------------------------

  /** The points of a line that matter (Douglas and Peucker). */
  function simple(points, off) {
    const keep = new Uint8Array(points.length), todo = [[0, points.length - 1]];
    keep[0] = keep[points.length - 1] = 1;
    while (todo.length) {
      const [a, z] = todo.pop(), [ax, ay] = points[a], dx = points[z][0] - ax, dy = points[z][1] - ay, long = Math.hypot(dx, dy);
      let far = off, at = 0;
      for (let i = a + 1; i < z; i++) { const [x, y] = points[i], d = long ? Math.abs(dy * (x - ax) - dx * (y - ay)) / long : Math.hypot(x - ax, y - ay); if (d > far) { far = d; at = i; } }
      if (at) { keep[at] = 1; todo.push([a, at], [at, z]); }
    }
    return points.filter((_, i) => keep[i]);
  }
  const write = (ink, width, points) => { let x = 0, y = 0; return [ink, width, ...points.flatMap(([a, b]) => { const o = [a - x, b - y]; x = a; y = b; return o; })].join(' '); };
  function read(s) { const l = s.split(' '), points = []; let x = 0, y = 0; for (let i = 2; i + 1 < l.length; i += 2) points.push([x += +l[i], y += +l[i + 1]]); return { ink: l[0], width: +l[1], points }; }
  /** Through the middle between each two points, so that it is round. */
  function path(points) {
    if (points.length === 1) return `M${points[0]}l.01 0`;
    let d = `M${points[0]}`;
    for (let i = 1; i < points.length - 1; i++) d += `Q${points[i]} ${(points[i][0] + points[i + 1][0]) / 2} ${(points[i][1] + points[i + 1][1]) / 2}`;
    return `${d}L${points[points.length - 1]}`;
  }
  function touches(s, a, b, reach) {
    const { width, points } = read(s), r = reach + width / 2, steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12));
    for (let k = 0; k <= steps; k++) {
      const x = a[0] + (b[0] - a[0]) * k / steps, y = a[1] + (b[1] - a[1]) * k / steps;
      for (let i = 0; i < points.length; i++) {
        const [px, py] = points[i], [qx, qy] = points[i + 1] || points[i], dx = qx - px, dy = qy - py, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / l)) : 0;
        if (Math.hypot(x - px - t * dx, y - py - t * dy) < r) return true;
      }
    }
    return false;
  }
  function stroke(s) {
    const { ink, width, points } = read(s), e = document.createElementNS(SVG, 'path');
    e.setAttribute('class', `ink-${INKS[ink] ? ink : 'ink'}`); e.setAttribute('stroke-width', width); e.setAttribute('d', path(points)); e.s = s;
    return e;
  }

  const says = (c) => c.text.trim().split('\n')[0].slice(0, 80) || (c.strokes ? 'A drawing' : 'Empty note');

  Object.assign(Around.prototype, {
    // ---- where they are ---------------------------------------------------------------------------------------------------------------

    /** The two edges of the text, and what of the desk is on the screen, in lengths of the desk. */
    edges() {
      const { ed } = this, { g } = ed.layout, d = ed.desk.getBoundingClientRect(), v = ed.scroller.getBoundingClientRect(), k = ed.scale;
      return { d, k, left: ed.flowing ? 0 : g.left, right: ed.flowing ? g.W : g.W - g.right, from: (v.left + 8 - d.left) / k, to: (v.left + ed.scroller.clientWidth - 8 - d.left) / k };
    },
    /** Puts every note next to its paragraph. Where there is no room for a card, or nobody is writing, it's a small sign that opens it. */
    pins() {
      const { ed } = this, { cards } = ed.doc, have = this.pinned ??= new Map();
      if (!cards.size && !have.size) return;
      if (this.dragging) return;
      const at = this.edges(), want = new Map(), by = E.places(ed.doc).by, taken = [], tops = new Map();
      for (const e of ed.edit.querySelectorAll('.para')) if (!tops.has(e.dataset.id)) tops.set(e.dataset.id, e);
      if (prefs.cards !== false) for (const [id, c] of cards) {
        const home = by.has(c.at) ? c.at : E.places(ed.doc).all[0].id, para = tops.get(home), el = have.get(id);
        if (!para) { if (el?.contains(document.activeElement)) want.set(id, [el.shape, el]); continue; } // it stays while somebody writes in it
        const y = (para.getBoundingClientRect().top - at.d.top) / at.k + c.y, w = Math.min(c.w, at.to - at.from), x = c.edge === 'end' ? at.right + c.x : at.left + c.x, there = Math.max(at.from, Math.min(x, at.to - w));
        const over = (l) => Math.max(0, Math.min(l + w, at.right) - Math.max(l, at.left)), room = over(there) - over(x) < 16, open = this.unfolded?.has(id);
        want.set(id, open || (this.writes && room) ? ['card', { x: there, y, w, only: !(this.writes && room) }] : ['sign', { x: Math.min(at.right + (ed.flowing ? 2 : 14), at.to - 18), y }]);
      }
      for (const [id, e] of have) if (!want.has(id) || (want.get(id)[0] !== e.shape)) { e.remove(); have.delete(id); }
      const signs = [];
      for (const [id, [form, o]] of want) {
        if (o instanceof Element) continue;
        const c = cards.get(id);
        let e = have.get(id);
        if (!e) { e = form === 'card' ? this.pinCard(id) : this.pinSign(id); e.shape = form; have.set(id, e); ed.over.append(e); }
        if (form === 'sign') signs.push([o, e]); else { e.style.left = `${o.x}px`; e.style.top = `${o.y}px`; e.style.width = `${o.w}px`; }
        if (e.c !== c || e.only !== !!o.only) { e.c = c; e.only = !!o.only; e.fill(c); } // `only`: open because somebody opened its sign
      }
      signs.sort((a, b) => a[0].y - b[0].y);
      for (const [o, e] of signs) { while (taken.some((y) => Math.abs(y - o.y) < 20)) o.y += 20; taken.push(o.y); e.style.left = `${o.x}px`; e.style.top = `${o.y}px`; }
    },
    setCard(id, change, how = 'edit') {
      const { ed } = this, cards = new Map(ed.doc.cards), was = cards.get(id);
      if (ed.readonly || (change && !was && !change.at)) return;
      if (change) cards.set(id, F.card({ ...was, ...change, id })); else cards.delete(id);
      ed.apply({ doc: { ...ed.doc, cards }, sel: ed.sel }, how, { direct: true, follow: false });
    },
    /** Which paragraph a card belongs to that lies there, and how far away it is. */
    pinAt(x, y, w) {
      const { ed } = this, at = this.edges(), all = [...ed.edit.querySelectorAll('.flow .para')].map((e) => [e, (e.getBoundingClientRect().top - at.d.top) / at.k]).sort((a, b) => a[1] - b[1]), [e, top] = all.findLast(([, t]) => t <= y + 1) || all[0], end = x + w / 2 > (at.left + at.right) / 2;
      return { at: e.dataset.id, y: y - top, x: x - (end ? at.right : at.left), edge: end ? 'end' : undefined };
    },

    // ---- making, finding and hiding them --------------------------------------------------------------------------------------------------

    addCard(more = {}) {
      const { ed } = this;
      if (ed.readonly) return;
      if (prefs.cards === false) prefer('cards', true);
      this.shut();
      ed.reveal();
      const at = this.edges(), c = ed.caretBox(), para = ed.elementOf(ed.sel.h), w = 220, x = at.right + 24;
      let y = (c.top - at.d.top) / at.k - 6;
      const others = [...(this.pinned || new Map()).values()].filter((e) => e.shape === 'card').map((e) => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]);
      for (let n = 0; n < 40; n++) { const hit = others.find(([l, t, b, h]) => x < l + b && l < x + w && y < t + h + 8 && t < y + 60); if (!hit) break; y = hit[1] + hit[3] + 10; }
      const id = F.newId(), first = para.from ? ed.partsOf(ed.sel.h.id)[0] : para;
      (this.unfolded ??= new Set()).add(id);
      this.setCard(id, { at: first.dataset.id, x: 24, edge: 'end', y: y - (first.getBoundingClientRect().top - at.d.top) / at.k, w, color: prefs.tint || 'yellow', ...more });
      ed.closeGroup();
      const e = this.pinned.get(id);
      if (!e) return;
      if (!still()) e.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: EASE });
      e.area.focus({ preventScroll: true });
    },
    hideCards() {
      prefer('cards', prefs.cards === false);
      this.pins();
      this.ed.tell('spoken', prefs.cards === false ? 'The notes are hidden' : 'The notes are shown');
      if (!this.ed.root.contains(document.activeElement)) this.ed.focus();
    },
    /** Opens one, wherever it is in the document. */
    toCard(id) {
      const { ed } = this, c = ed.doc.cards.get(id);
      if (!c) return;
      if (prefs.cards === false) prefer('cards', true);
      ed.go({ id: E.placeOf(ed.doc, c.at) ? c.at : E.places(ed.doc).all[0].id, at: 0 });
      (this.unfolded ??= new Set()).add(id);
      this.pins();
      this.pinned.get(id)?.area.focus({ preventScroll: true });
    },
    inOrder() { const { doc } = this.ed, { by } = E.places(doc), n = (c) => by.get(c.at)?.n ?? -1; return [...doc.cards.values()].sort((a, b) => n(a) - n(b) || a.y - b.y || (a.id < b.id ? -1 : 1)); },
    cardList() { return this.inOrder().map((c) => ({ name: says(c), group: 'Notes beside the text', icon: 'pin', run: () => this.toCard(c.id) })); },
    cardText() { return this.inOrder().filter((c) => c.text.trim()).map((c) => { const b = E.get(this.ed.doc, c.at), t = b ? F.plain(b.runs).replaceAll(F.OBJECT, '').trim() : ''; return `${t ? `At “${t.length > 80 ? t.slice(0, 80) + '…' : t}”\n` : ''}${c.text.trim()}\n`; }).join('\n'); },

    // ---- one of them -------------------------------------------------------------------------------------------------------------------

    pinSign(id) {
      const e = h('button', { type: 'button', class: 'docs-sign', onclick: () => { (this.unfolded ??= new Set()).add(id); this.pins(); const c = this.pinned.get(id); if (!still()) c?.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 140, easing: EASE }); c?.area.focus({ preventScroll: true }); } });
      e.fill = (c) => { e.dataset.tint = c.color; e.title = says(c); e.setAttribute('aria-label', `Note: ${says(c)}`); };
      return e;
    },
    pinCard(id) {
      const { ed } = this, ro = ed.readonly, card = () => ed.doc.cards.get(id), set = (o, how) => this.setCard(id, o, how);
      const b = (name, label, act, o = {}) => h('button', { type: 'button', class: 'knob', 'data-do': name, 'aria-label': label, title: label, onclick: (ev) => act(ev.currentTarget), ...o }, pic(name));
      const area = h('textarea', { rows: 1, 'aria-label': 'Note', placeholder: 'A note to yourself', maxlength: 100000, readonly: ro, spellcheck: String(ed.marks && !!prefs.spelling) });
      const ink = document.createElementNS(SVG, 'svg'); ink.setAttribute('class', 'ink'); ink.setAttribute('aria-hidden', 'true'); ink.setAttribute('viewBox', `0 0 ${4000 * UNIT} ${4000 * UNIT}`);
      const grip = b('grip', 'Move this note. The arrow keys move it too.', () => {}, { class: 'grip' }), size = h('button', { type: 'button', class: 'corner', 'aria-label': 'Size of this note. The arrow keys change it too.' });
      const fold = b('fold', 'Fold', () => { if (!e.only) { set({ fold: card().fold ? undefined : 1 }); return; } this.unfolded.delete(id); ed.focus(); this.pins(); });
      const pens = h('div', { class: 'pens', role: 'toolbar', 'aria-label': 'Pens', hidden: true }), body = h('div', { class: 'body' }, area);
      body.append(ink);
      const e = h('div', { class: 'docs-note', role: 'group' }, h('div', { class: 'top' }, grip, h('span', { class: 'first' }), ro ? null : [b('pen', 'Draw', () => draw(!e.draws), { 'aria-pressed': 'false' }), b('more', 'Colour and more', (near) => this.cardMenu(near, id))], fold), pens, body, ro ? null : size);
      e.area = area;

      const pen = { ink: INKS[prefs.ink] ? prefs.ink : 'ink', width: WIDTHS.some(([, w]) => w === prefs.inkWidth) ? prefs.inkWidth : 7, rub: false };
      const shows = () => { for (const x of pens.children) x.setAttribute('aria-pressed', String(x.dataset.do === 'rub' ? pen.rub : !pen.rub && (x.dataset.ink ? x.dataset.ink === pen.ink : +x.dataset.w === pen.width))); e.classList.toggle('rubs', pen.rub); };
      const draw = (on) => {
        e.draws = on;
        e.classList.toggle('draws', on); pens.hidden = !on; e.querySelector('[data-do=pen]').setAttribute('aria-pressed', String(on));
        if (on && !pens.children.length) pens.append(...Object.entries(INKS).map(([k, n]) => h('button', { type: 'button', class: `dot ink-${k}`, 'data-ink': k, 'aria-label': n, title: n, onclick: () => { pen.ink = k; pen.rub = false; prefer('ink', k); shows(); } })), ...WIDTHS.map(([n, w]) => h('button', { type: 'button', class: 'width', 'data-w': w, 'aria-label': n, title: n, onclick: () => { pen.width = w; pen.rub = false; prefer('inkWidth', w); shows(); } }, h('i', { style: `height:${w / 5 + 0.6}px` }))), b('rub', 'Rubber', () => { pen.rub = !pen.rub; shows(); }));
        shows(); e.fill(card());
        if (on) pens.firstChild.focus({ preventScroll: true }); else area.focus({ preventScroll: true });
      };
      e.fill = (c) => {
        const folded = c.fold && !e.only;
        e.dataset.tint = c.color; e.setAttribute('aria-label', `Note: ${says(c)}`);
        e.classList.toggle('folded', !!folded); e.classList.toggle('clear', !!c.clear); e.classList.toggle('bare', !c.text);
        e.querySelector('.first').textContent = folded ? says(c) : '';
        const say = folded ? 'Unfold' : 'Fold'; fold.title = say; fold.setAttribute('aria-label', say); fold.setAttribute('aria-expanded', String(!folded));
        body.style.minHeight = c.h ? `${c.h}px` : c.strokes || e.draws ? '150px' : '';
        if (area.value !== c.text) { const { selectionStart: s, value } = area, end = s === value.length; area.value = c.text; if (document.activeElement === area && !end) area.setSelectionRange(s, s); }
        const had = new Map([...ink.children].map((x) => [x.s, x]));
        ink.replaceChildren(...(c.strokes || []).map((s) => had.get(s) || stroke(s)));
      };
      e.addEventListener('focusin', () => { for (const x of this.pinned.values()) x.classList.toggle('front', x === e); });
      e.addEventListener('keydown', (ev) => {
        const mod = MAC ? ev.metaKey : ev.ctrlKey && !ev.getModifierState?.('AltGraph'), k = ev.key.toLowerCase(), code = /^Key(.)$/.exec(ev.code)?.[1].toLowerCase(), done = () => { ev.preventDefault(); ev.stopPropagation(); };
        if (ev.isComposing) return;
        if (k === 'escape') { done(); if (e.draws) draw(false); else ed.focus(); } else if (mod && !ev.altKey && k === 'z') { done(); if (ev.shiftKey) ed.redo(); else ed.undo(); } else if (mod && !ev.altKey && k === 'y') { done(); ed.redo(); }
        else if (mod && ev.altKey && code === 'n') { done(); this.addCard(); } else if (mod && ev.altKey && code === 'h') { done(); this.hideCards(); }
      });
      if (ro) return e;

      area.addEventListener('input', () => { set({ text: area.value }, `note ${id}`); if (/\s$/.test(area.value)) ed.closeGroup(); if (this.writes) this.rest(); });
      // One that nothing was put into goes away again.
      e.addEventListener('focusout', () => setTimeout(() => { const c = card(); if (c && !ed.shut && !c.text.trim() && !c.strokes && !e.contains(document.activeElement) && this.popped?.from?.closest?.('.docs-note') !== e && document.hasFocus()) set(null); }, 0));
      this.pull2(grip, e, (dx, dy, was) => { e.style.left = `${was.x + dx}px`; e.style.top = `${was.y + dy}px`; }, () => set(this.pinAt(e.offsetLeft, e.offsetTop, e.offsetWidth)), 'move');
      this.pull2(size, e, (dx, dy, was) => { e.style.width = `${Math.max(140, was.w + dx)}px`; body.style.minHeight = `${Math.max(40, was.h + dy)}px`; }, () => { const { x, y } = { x: e.offsetLeft, y: e.offsetTop }, w = parseFloat(e.style.width); set({ w, h: parseFloat(body.style.minHeight), ...this.pinAt(x, y, w) }); }, 'size', body);

      ink.addEventListener('touchmove', (ev) => ev.preventDefault(), { passive: false });
      ink.addEventListener('pointerdown', (ev) => {
        if (ev.button || !e.draws || e.busy) return;
        ev.preventDefault();
        const box = ink.getBoundingClientRect(), k = UNIT / ed.scale, end = new AbortController(), o = { signal: end.signal }, rub = pen.rub || ev.buttons === 32, gone = new Set();
        const at = (m) => [Math.round(Math.max(0, Math.min(box.width, m.clientX - box.left)) * k), Math.round(Math.max(0, Math.min(box.height, m.clientY - box.top)) * k)], points = [at(ev)];
        let line = null, last = points[0];
        const show = () => { line?.remove(); line = stroke(write(pen.ink, pen.width, points)); ink.append(line); }, take = (to) => { for (const x of ink.children) if (!gone.has(x.s) && touches(x.s, last, to, 6 * UNIT)) { gone.add(x.s); x.classList.add('gone'); } last = to; };
        e.busy = this.dragging = true;
        if (rub) take(last); else show();
        try { ink.setPointerCapture(ev.pointerId); } catch {}
        ink.addEventListener('pointermove', (m) => {
          if (m.pointerId !== ev.pointerId) return;
          for (const c of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) { const q = at(c), l = points[points.length - 1]; if (rub) take(q); else if ((q[0] !== l[0] || q[1] !== l[1]) && points.length < POINTS) points.push(q); }
          if (!rub) show();
        }, o);
        const over = (keep) => {
          end.abort(); e.busy = this.dragging = false; line?.remove();
          const c = card(), all = c?.strokes || [], s = write(pen.ink, pen.width, simple(points, 1.6));
          ed.closeGroup();
          if (keep && c && rub && gone.size) set({ strokes: all.filter((x) => !gone.has(x)) }); else if (keep && c && !rub && all.length < F.STROKES) set({ strokes: [...all.filter((x) => x !== s), s], h: c.h || Math.round(body.offsetHeight) }); else if (c) { ink.replaceChildren(); e.fill(c); }
          this.pins();
        };
        ink.addEventListener('pointerup', (m) => m.pointerId === ev.pointerId && over(true), o); ink.addEventListener('pointercancel', (m) => m.pointerId === ev.pointerId && over(false), o);
      });
      return e;
    },
    /** Moving something with the pointer or with the arrow keys. `go` shows it, and `done` writes it down. */
    pull2(knob, e, go, done, how, body = e) {
      const { ed } = this, start = () => ({ x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: body.offsetHeight });
      knob.addEventListener('pointerdown', (ev) => {
        if (ev.button) return;
        ev.preventDefault(); knob.focus({ preventScroll: true });
        const was = start(), from = ed.scroller.scrollTop, end = new AbortController(), o = { signal: end.signal };
        let moved = false;
        this.dragging = true; e.classList.add('held');
        try { knob.setPointerCapture(ev.pointerId); } catch {}
        knob.addEventListener('pointermove', (m) => { const dx = (m.clientX - ev.clientX) / ed.scale, dy = (m.clientY - ev.clientY + ed.scroller.scrollTop - from) / ed.scale; if (!moved && Math.hypot(dx, dy) < 3) return; moved = true; go(dx, dy, was); }, o);
        const over = (keep) => { end.abort(); this.dragging = false; e.classList.remove('held'); ed.closeGroup(); if (keep && moved) done(); this.pins(); };
        knob.addEventListener('pointerup', () => over(true), o); knob.addEventListener('pointercancel', () => over(false), o);
      });
      knob.addEventListener('keydown', (ev) => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
        if (!d) return;
        ev.preventDefault(); ev.stopPropagation();
        const n = ev.shiftKey ? 40 : 8;
        go(d[0] * n, d[1] * n, start()); done(how); this.pins();
      });
    },
    cardMenu(near, id) {
      const c = this.ed.doc.cards.get(id), set = (o) => () => { this.setCard(id, o); this.pinned.get(id)?.area.focus({ preventScroll: true }); };
      this.menu(near, [...Object.entries(TINTS).map(([k, n]) => [n, () => { prefer('tint', k); set({ color: k })(); }, { on: c.color === k, stays: true, class: `tint-${k}` }]), null, ['See through', set({ clear: c.clear ? undefined : 1 }), { on: c.clear, stays: true }], null, ['Delete', () => { this.ed.closeGroup(); this.setCard(id, null); this.ed.closeGroup(); }]], { end: true });
    },
  });

  Around.more.push(function (ed) {
    if (ed.root.closest('.docs-compare')) return;
    this.unfolded = new Set();
    ed.on('drawn', () => this.pins());
    ed.listen(window, 'resize', () => this.pins());
  });
  D.pens = { simple, write, read, path, touches };
})();
