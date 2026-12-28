// The list of slides, the notes, and the panels at the side: theme, motion, arrange.
'use strict';
(() => {
  const F = Slides.format, X = Slides.edit, T = Slides.themes, D = Slides.draw, { Writer, Around, tools } = Slides, { prefs, prefer, EASE, nameOf } = tools, { DRAW, pic, still } = Slides.ui;
  const THUMB = 168, NOTE = { size: 14, weight: 400, face: 'sans', ink: 'ink', dot: 'ink', align: 'left', line: 1.5, track: 0, above: 0, below: 0, pad: [0, 0, 0, 0], fit: 'none' };

  // ---- the list of slides ----------------------------------------------------------------------------------------------------

  Around.more.push(function slides(desk) {
    const list = this.list = h('div', { class: 'sl-list', role: 'listbox', tabindex: 0, 'aria-label': 'Slides', 'aria-multiselectable': 'true' }), items = new Map(), seen = new Set(), tall = matchMedia('(max-width: 760px)');
    this.main.before(list);
    const look = this.observer = new IntersectionObserver((all) => { for (const e of all) { if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); } soon(); }, { root: list, rootMargin: '400px' });
    let wait = 0, anchor = null;
    const soon = () => { wait ||= requestAnimationFrame(() => { wait = 0; if (!desk.shut) paint(); }); }, width = () => (tall.matches ? 104 : THUMB);
    const paint = () => { const { deck } = desk; for (const e of seen) { const i = deck.slides.findIndex((s) => s.id === e.dataset.id); if (i >= 0) D.small(e.thumb, deck, deck.slides[i], i, width(), { url: desk.url, edit: false }); } };
    const make = (s) => { const thumb = h('div', { class: 'mini' }), e = h('div', { class: 'leaf', role: 'option', 'data-id': s.id, id: `sl-item-${s.id}` }, h('span', { class: 'n' }), thumb, h('span', { class: 'marks' })); e.thumb = thumb; look.observe(e); return e; };
    const fill = () => {
      const { deck, picked, now } = desk, want = new Set(deck.slides.map((s) => s.id));
      for (const [id, e] of items) if (!want.has(id)) { look.unobserve(e); seen.delete(e); e.remove(); items.delete(id); }
      const moved = this.glide && !still() ? new Map([...items].map(([id, e]) => [id, e.getBoundingClientRect()])) : null;
      let at = list.firstChild;
      deck.slides.forEach((s, i) => {
        let e = items.get(s.id);
        const fresh = !e;
        if (!e) items.set(s.id, e = make(s));
        if (e === at) at = at.nextSibling; else list.insertBefore(e, at);
        const n = String(i + 1);
        if (e.firstChild.textContent !== n) e.firstChild.textContent = n;
        if (e.s !== s) { e.s = s; e.classList.toggle('skips', !!s.a.skip); e.setAttribute('aria-label', `${n}. ${F.titleOf(s) || 'Slide'}${s.a.skip ? ', skipped' : ''}`); e.thumb.style.width = `${width()}px`; e.thumb.style.height = `${Math.round(width() * deck.size[1] / deck.size[0])}px`; e.lastChild.replaceChildren(...[s.a.trans || s.steps.length ? pic('motion') : null].filter(Boolean)); e.lastChild.title = s.a.trans || s.steps.length ? 'Has motion' : ''; }
        e.setAttribute('aria-selected', String(picked.includes(s.id)));
        e.classList.toggle('now', s.id === now);
        if (fresh && this.filled && !still() && items.size < 400) e.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: EASE });
      });
      if (moved) for (const [id, r] of moved) { const e = items.get(id), q = e?.getBoundingClientRect(); if (q && (q.top !== r.top || q.left !== r.left)) e.animate([{ transform: `translate(${r.left - q.left}px, ${r.top - q.top}px)` }, { transform: 'none' }], { duration: 200, easing: EASE }); }
      this.glide = false; this.filled = true;
      list.setAttribute('aria-activedescendant', `sl-item-${now}`);
      if (this.shown !== now) { this.shown = now; items.get(now)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      soon();
    };
    desk.on('changed', fill);
    desk.on('fonts', () => { for (const e of items.values()) e.thumb.key = null; soon(); });
    desk.listen(tall, 'change', () => { for (const e of items.values()) { e.s = null; e.thumb.key = null; } fill(); });
    const pick = (id, e) => {
      const ids = desk.deck.slides.map((s) => s.id);
      if (e.shiftKey) { const a = ids.indexOf(anchor && ids.includes(anchor) ? anchor : desk.now), b = ids.indexOf(id); desk.go(id, { picked: ids.slice(Math.min(a, b), Math.max(a, b) + 1) }); return; }
      if (e.ctrlKey || e.metaKey) { const next = desk.picked.includes(id) ? desk.picked.filter((x) => x !== id) : [...desk.picked, id]; if (next.length) desk.go(next.includes(id) ? id : next[next.length - 1], { picked: next }); return; }
      anchor = id;
      desk.go(id);
    };
    /** Moves slides and shows how they glide there. */
    const move = (ids, to) => { this.glide = true; desk.apply(X.moveSlides(desk.deck, ids, to), { now: desk.now, picked: desk.picked }); };
    desk.listen(list, 'pointerdown', (e) => {
      const item = e.target.closest('.leaf');
      if (!item || e.button) return;
      const { id } = item.dataset, many = e.shiftKey || e.ctrlKey || e.metaKey, had = desk.picked.includes(id);
      if (e.pointerType === 'touch') { list.focus({ preventScroll: true }); this.touched = id; return; } // it may become scrolling
      e.preventDefault();
      list.focus({ preventScroll: true });
      if (many || !had) pick(id, e);
      if (desk.readonly || many) return;
      const start = [e.clientX, e.clientY], end = new AbortController(), o = { signal: end.signal }, mark = h('div', { class: 'drop' }), flat = getComputedStyle(list).flexDirection === 'row';
      let ghost = null, to = -1, last = e, timer = 0;
      const place = () => {
        const all = [...items.values()].sort((a, b) => a.compareDocumentPosition(b) & 4 ? -1 : 1), k = all.findIndex((x) => { const r = x.getBoundingClientRect(); return flat ? last.clientX < r.left + r.width / 2 : last.clientY < r.top + r.height / 2; });
        to = k < 0 ? all.length : k;
        const r = (all[to] || all[all.length - 1]).getBoundingClientRect(), box = list.getBoundingClientRect();
        if (flat) mark.style.left = `${(to < all.length ? r.left : r.right) - box.left + list.scrollLeft - 1}px`; else mark.style.top = `${(to < all.length ? r.top : r.bottom) - box.top + list.scrollTop - 1}px`;
      };
      const finish = (keep) => { clearInterval(timer); end.abort(); ghost?.remove(); mark.remove(); list.classList.remove('drags'); for (const x of items.values()) x.classList.remove('lifted'); if (keep && ghost) move(desk.picked, to); else if (keep && !many && had) pick(id, e); };
      list.setPointerCapture(e.pointerId);
      list.addEventListener('pointermove', (m) => {
        last = m;
        if (!ghost) {
          if (Math.hypot(m.clientX - start[0], m.clientY - start[1]) < 5) return;
          ghost = h('div', { class: 'sl-lift' }, item.thumb.cloneNode(true), desk.picked.length > 1 ? h('b', {}, String(desk.picked.length)) : null);
          desk.root.append(ghost); list.append(mark); list.classList.add('drags');
          for (const p of desk.picked) items.get(p)?.classList.add('lifted');
          timer = setInterval(() => { const r = list.getBoundingClientRect(), d = flat ? (last.clientX < r.left + 40 ? -10 : last.clientX > r.right - 40 ? 10 : 0) : last.clientY < r.top + 40 ? -10 : last.clientY > r.bottom - 40 ? 10 : 0; if (d) { list.scrollBy(flat ? d : 0, flat ? 0 : d); place(); } }, 16);
        }
        ghost.style.transform = `translate(${m.clientX + 10}px, ${m.clientY + 8}px)`;
        place();
      }, o);
      list.addEventListener('pointerup', () => finish(true), o);
      list.addEventListener('pointercancel', () => finish(false), o);
      window.addEventListener('keydown', (k) => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); finish(false); } }, { ...o, capture: true });
    });
    desk.listen(list, 'click', (e) => { const id = e.target.closest('.leaf')?.dataset.id; if (id && this.touched === id) { this.touched = null; pick(id, e); } });
    const skip = () => { const on = desk.picked.every((id) => X.slideAt(desk.deck, id).a.skip); desk.apply(X.slideProps(desk.deck, desk.picked, { skip: on ? undefined : 1 })); };
    desk.listen(list, 'contextmenu', (e) => {
      const id = e.target.closest('.leaf')?.dataset.id;
      e.preventDefault();
      if (!id) return;
      if (!desk.picked.includes(id)) pick(id, {});
      const n = desk.picked.length, i = desk.index, all = desk.deck.slides.length, first = desk.deck.slides.findIndex((s) => desk.picked.includes(s.id)), last = desk.deck.slides.findLastIndex((s) => desk.picked.includes(s.id)), near = { left: e.clientX, right: e.clientX, top: e.clientY - 6, bottom: e.clientY - 6 };
      if (desk.readonly) { this.menu(near, [['Present from here', () => this.present(), { stays: true }]]); return; }
      this.menu(near, [['New slide', () => this.newSlide(), { keys: 'Ctrl+M' }], ['Duplicate', () => { const { deck, ids } = X.duplicate(desk.deck, desk.picked); desk.apply(deck, { now: ids[0], picked: ids }); }, { keys: 'Ctrl+D' }], ['Cut', () => { list.focus(); this.hold(true); }, { stays: true, keys: 'Ctrl+X' }], ['Copy', () => { list.focus(); this.hold(); }, { stays: true, keys: 'Ctrl+C' }], ['Paste', () => this.pasteAgain(), { off: !this.held, keys: 'Ctrl+V' }], ['Delete', () => desk.apply(X.removeSlides(desk.deck, desk.picked)), { keys: 'Del' }], null,
        [desk.picked.every((x) => X.slideAt(desk.deck, x).a.skip) ? 'Show when presenting' : 'Skip when presenting', skip], ['Layout', () => this.layouts(items.get(desk.now), (l) => desk.apply(X.setLayout(desk.deck, desk.picked, l)), desk.slide.layout), { stays: true }], ['Move up', () => move(desk.picked, first - 1), { off: first === 0, keys: 'Ctrl+↑' }], ['Move down', () => move(desk.picked, last + 2), { off: last === all - 1, keys: 'Ctrl+↓' }], null, [i || n > 1 ? 'Present from here' : 'Present', () => this.present(), { stays: true }]]);
    });
    desk.listen(list, 'dblclick', () => this.stage.focus());
    desk.listen(list, 'keydown', (e) => {
      const mod = Writer.MAC ? e.metaKey : e.ctrlKey, { slides } = desk.deck, d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 5, PageUp: -5, Home: -1e9, End: 1e9 }[e.key], stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (d && mod && !desk.readonly) { stop(); const a = slides.findIndex((s) => desk.picked.includes(s.id)), z = slides.findLastIndex((s) => desk.picked.includes(s.id)); if (d > 0 ? z < slides.length - 1 : a > 0) move(desk.picked, e.shiftKey ? (d > 0 ? slides.length : 0) : d > 0 ? z + 2 : a - 1); return; }
      if (d) { stop(); const to = slides[Math.max(0, Math.min(slides.length - 1, desk.index + d))].id; if (e.shiftKey) { anchor = anchor && slides.some((s) => s.id === anchor) ? anchor : desk.now; pick(to, { shiftKey: true }); } else pick(to, {}); list.focus({ preventScroll: true }); return; }
      if (mod && e.key.toLowerCase() === 'a') { stop(); desk.go(desk.now, { picked: slides.map((s) => s.id) }); list.focus({ preventScroll: true }); return; }
      if (desk.readonly) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { stop(); desk.apply(X.removeSlides(desk.deck, desk.picked)); } else if (e.key === 'Enter') { stop(); this.stage.focus(); } else if (e.key.toLowerCase() === 'h' && !mod) { stop(); skip(); }
    });
    desk.on('step', (d) => this.step(d));
  });

  // ---- the notes -----------------------------------------------------------------------------------------------------------------

  Around.more.push(function notes(desk) {
    const body = this.notes = h('div', { class: 'sl-notes-text', tabindex: desk.readonly ? null : 0, 'aria-label': 'Notes' }), edge = h('div', { class: 'sl-notes-edge', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Height of the notes', tabindex: 0 }), box = h('div', { class: 'sl-notes' }, edge, body);
    this.main.append(box);
    const height = (v) => { const n = Math.max(44, Math.min(window.innerHeight * 0.5, v)); box.style.height = `${n}px`; prefs.notesTall = n; };
    this.notesOn = (on = box.hidden) => { prefer('notes', on); box.hidden = !on; if (on) body.focus(); else this.stage.focus(); };
    this.notesShown = () => !box.hidden;
    box.hidden = !prefs.notes || matchMedia('(max-width: 760px)').matches;
    height(prefs.notesTall || 76);
    desk.listen(edge, 'pointerdown', (e) => { e.preventDefault(); const y = e.clientY, was = box.offsetHeight, end = new AbortController(); edge.setPointerCapture(e.pointerId); edge.addEventListener('pointermove', (m) => height(was + y - m.clientY), { signal: end.signal }); for (const n of ['pointerup', 'pointercancel']) edge.addEventListener(n, () => { end.abort(); prefer('notesTall', box.offsetHeight); }, { signal: end.signal }); });
    desk.listen(edge, 'keydown', (e) => { const d = { ArrowUp: 20, ArrowDown: -20 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); height(box.offsetHeight + d); prefer('notesTall', box.offsetHeight); } });
    const draw = () => {
      const { deck } = desk, s = desk.slide, w = this.notesWriter;
      if (w && w.slide !== s.id) shut();
      this.notesWriter?.take(s.notes);
      const st = { ...NOTE };
      body.styleKey = `${deck.size}`;
      D.dress(body, deck, st);
      body.style.color = '';
      D.paras(body, deck, st, s.notes);
      const bare = !F.docs.plain(s.notes.flatMap((q) => q.runs)) && s.notes.length === 1;
      body.classList.toggle('bare', bare); body.dataset.prompt = desk.readonly ? 'No notes' : 'Notes for yourself. Only you see them when you present.';
      this.notesWriter?.showSel();
    };
    const shut = () => { const w = this.notesWriter; if (!w) return; this.notesWriter = null; if (desk.writer === w) desk.writer = null; w.close(); body.setAttribute('aria-label', 'Notes'); body.tabIndex = 0; desk.pause(); desk.tell('selection'); };
    desk.on('changed', draw);
    desk.on('unwrite', shut); desk.on('settle', shut); desk.on('close', shut);
    const start = () => {
      if (this.notesWriter || desk.readonly) return;
      desk.tell('unwrite');
      desk.select([]);
      const w = desk.writer = this.notesWriter = new Writer(body, { text: desk.slide.notes, label: 'Notes', changed: (v, how) => desk.apply(X.set(desk.deck, w.slide, (s) => ({ ...s, notes: v })), { how: how === 'edit' ? how : `${how} notes` }), redraw: () => { body.styleKey = ''; for (const e of body.children) e.key = null; draw(); }, moved: () => desk.tell('selection'), pause: () => desk.pause(), undo: () => desk.undo(), redo: () => desk.redo(),
        key: (e, k, mod) => { if (k === 'Escape') { shut(); this.stage.focus(); return true; } if (mod && k === 'z') { if (e.shiftKey) desk.redo(); else desk.undo(); return true; } if (mod && k === 'y') { desk.redo(); return true; } return desk.keys(e, k, mod, true); } });
      w.slide = desk.now; w.id = null;
      desk.listen(body, 'compositionend', () => setTimeout(() => desk.late()));
      desk.tell('selection');
    };
    desk.listen(body, 'pointerdown', start);
    desk.listen(body, 'focus', () => { if (!this.notesWriter) { start(); this.notesWriter?.at(); } });
    desk.listen(body, 'blur', (e) => { if (e.relatedTarget && !e.relatedTarget.closest?.('.sl-bar, .sl-pop')) shut(); });
  });

  // ---- panels ------------------------------------------------------------------------------------------------------------------------

  const TITLES = { theme: 'Theme', motion: 'Motion', arrange: 'Arrange' };
  const button = (name, label, act, o = {}) => h('button', { type: 'button', class: 'round', 'aria-label': label, title: label, onclick: act, ...o }, pic(name));
  const field = (label, value, act, o = {}) => { const i = h('input', { type: 'text', inputmode: 'decimal', value, 'aria-label': o.name || label, onchange: () => { const n = parseFloat(i.value.replace(',', '.')); if (Number.isFinite(n)) act(n); else i.value = value; }, onkeydown: (e) => { const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); const n = (parseFloat(i.value.replace(',', '.')) || 0) + d * (e.shiftKey ? 10 : 1); i.value = n; act(n); } } }); return h('label', { class: 'field' }, h('span', {}, label), i); };
  const choice = (label, all, now, act) => h('div', { class: 'choice', role: 'group', 'aria-label': label }, all.map(([v, n, icon]) => h('button', { type: 'button', 'aria-pressed': String(v === now), 'aria-label': icon ? n : null, title: icon ? n : null, onclick: () => act(v) }, icon ? pic(icon) : n)));
  const select = (label, all, now, act) => { const s = h('select', { 'aria-label': label, onchange: () => act(all[s.selectedIndex][0]) }, all.map(([v, n]) => h('option', { selected: v === now ? true : null }, n))); return s; };
  const check = (label, on, act) => { const i = h('input', { type: 'checkbox', checked: on ? true : null, onchange: () => act(i.checked) }); return h('label', { class: 'check' }, i, h('span', {}, label)); };

  Around.prototype.panel = function panel(name, open) {
    const { desk } = this;
    if (this.side && (this.side.name === name || !name)) {
      if (open) return;
      const e = this.side; this.side = null;
      desk.root.classList.remove('sided');
      e.remove(); this.soon(); this.back();
      return;
    }
    if (!name) return;
    const fresh = !this.side;
    this.side?.remove();
    const body = h('div', { class: 'body' }), e = this.side = h('section', { class: 'sl-side', 'aria-label': TITLES[name] }, h('header', {}, h('h2', {}, TITLES[name]), button('close', 'Close', () => this.panel())), body);
    Object.assign(e, { name, body });
    desk.root.append(e);
    desk.root.classList.add('sided');
    if (fresh && !still()) e.animate([{ opacity: 0, transform: matchMedia('(max-width: 760px)').matches ? 'translateY(24px)' : 'translateX(16px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: EASE });
    e.addEventListener('keydown', (k) => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); this.panel(); } });
    this.drawSide(true);
    this.soon();
  };
  Around.more.push(function panels(desk) {
    this.drawSide = (force) => {
      const { side } = this;
      if (!side) return;
      const at = document.activeElement, i = side.contains(at) ? [...side.querySelectorAll('button, input, select')].indexOf(at) : -1, { scrollTop } = side.body;
      if (!force && i >= 0 && at.localName === 'input' && at.type !== 'checkbox' && at.matches(':focus')) { side.late = true; return; } // while somebody writes in it, it stays
      side.body.replaceChildren(...[this[side.name]()].flat().filter(Boolean));
      for (const e of side.body.querySelectorAll('.mini')) e.draws?.();
      side.body.scrollTop = scrollTop;
      if (i >= 0) [...side.querySelectorAll('button, input, select')][i]?.focus({ preventScroll: true });
    };
    desk.listen(desk.root, 'focusout', () => setTimeout(() => { if (this.side?.late && !this.side.body.contains(document.activeElement)) { this.side.late = false; this.drawSide(true); } }));
    this.hear('refresh', () => {
      if (!this.side) return;
      const { deck } = desk, key = { theme: () => [deck.theme, deck.size, deck.layouts, desk.now], motion: () => [desk.slide, desk.sel.join()], arrange: () => [desk.slide, desk.sel.join(), deck.theme] }[this.side.name]();
      if (this.side.key?.every((v, i) => v === key[i])) return;
      this.side.key = key;
      this.drawSide();
    });

    /** The themes, each shown with the slide you are on. */
    this.theme = () => {
      const { deck } = desk, i = desk.index, now = T.themeOf(deck).name, own = deck.theme.colours || {}, set = (t) => desk.apply(X.setTheme(desk.deck, t)), kept = deck.layouts.size > 0;
      const cards = Object.values(T.THEMES).map((t) => {
        const thumb = h('div', { class: 'mini' });
        thumb.draws = () => { const d = X.setTheme(deck, t.name === now && !kept ? deck.theme : { name: t.name }); D.small(thumb, d, d.slides[i], i, 238, { url: desk.url, edit: false }); };
        return h('button', { type: 'button', class: 'motif', 'aria-label': `${t.title}. ${t.about}`, 'aria-pressed': String(t.name === now && !kept), onclick: () => set({ name: t.name }) }, thumb, h('b', {}, t.title), h('span', {}, t.about));
      });
      const palettes = T.themeOf(deck).palettes.map(([n, c]) => { const all = { ...T.themeOf(deck).colours, ...c }, on = JSON.stringify(Object.entries(c).sort()) === JSON.stringify(Object.entries(own).sort()); return h('button', { type: 'button', class: 'palette', 'aria-pressed': String(on), 'aria-label': n, title: n, onclick: () => set({ ...desk.deck.theme, colours: Object.keys(c).length ? c : undefined }) }, ['bg', 'ink', 'a1', 'a2', 'a3', 'soft'].map((k) => h('i', { style: `background:${all[k]}` }))); });
      const wells = T.SLOTS.map((k) => { const w = h('input', { type: 'color', value: T.colour(deck, k), 'aria-label': T.SLOT_NAMES[k], title: T.SLOT_NAMES[k], onchange: () => set({ ...desk.deck.theme, colours: { ...desk.deck.theme.colours, [k]: w.value } }) }); return w; });
      const faces = (k) => select(k === 'head' ? 'Typeface of titles' : 'Typeface of text', [[undefined, `As in the theme`], ...T.FACES], deck.theme[k], (v) => set({ ...desk.deck.theme, [k]: v }));
      return [kept && h('p', { class: 'hint' }, 'This deck has layouts of its own, from the file it was made from. Another theme replaces them.'), h('div', { class: 'cards' }, cards), h('h3', {}, 'Colours'), h('div', { class: 'palettes' }, palettes), h('div', { class: 'wells' }, wells), h('h3', {}, 'Typefaces'), h('div', { class: 'pairs' }, h('span', {}, 'Titles'), faces('head'), h('span', {}, 'Text'), faces('body'))];
    };

    /** How a slide comes in, and what appears on it one after the other. */
    this.motion = () => {
      const s = desk.slide, { a } = s, set = (c) => desk.apply(X.slideProps(desk.deck, desk.picked, c)), steps = (f) => desk.apply(X.setSteps(desk.deck, s.id, f)), sel = desk.sel.filter((id) => s.objects.some((o) => o.id === id));
      const change = (st, c) => steps((l) => l.map((x) => (x.id === st.id ? { ...x, a: F.take({ ...x.a, ...c }, F.STEP, {}) } : x))), move = (i, d) => steps((l) => { const n = [...l], [x] = n.splice(i, 1); n.splice(i + d, 0, x); return n; });
      const line = (st, i) => {
        const o = s.objects.find((x) => x.id === st.a.on), on = desk.sel.includes(st.a.on);
        if (!o) return null;
        return h('li', { class: on ? 'on' : null }, h('div', { class: 'head' }, h('button', { type: 'button', class: 'which', onclick: () => { desk.select([o.id]); } }, nameOf(o)), button('forward', 'Earlier', () => move(i, -1), { disabled: i === 0 }), button('backward', 'Later', () => move(i, 1), { disabled: i === s.steps.length - 1 }), button('close', 'Remove', () => steps((l) => l.filter((x) => x.id !== st.id)))),
          h('div', { class: 'pairs' }, h('span', {}, 'How'), select('How', [['appear', 'At once'], ['fade', 'Fade'], ['move', 'Move']], st.a.how || 'appear', (v) => change(st, { how: v })), h('span', {}, 'What'), select('What', [[undefined, 'Comes'], [1, 'Goes away']], st.a.out, (v) => change(st, { out: v })), (st.a.how === 'move') && h('span', {}, 'From'), (st.a.how === 'move') && select('From', [['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']], st.a.from || 'bottom', (v) => change(st, { from: v })), h('span', {}, 'When'), select('When', [[undefined, 'On a click'], ['with', 'With the one before'], ['after', 'After the one before']], st.a.start, (v) => change(st, { start: v }))),
          o.text && o.text.length > 1 && check('One paragraph at a time', st.a.by === 'para', (v) => change(st, { by: v ? 'para' : undefined })));
      };
      const add = () => steps((l) => [...l, ...sel.map((id) => ({ id: F.newId(), a: { on: id, how: 'fade', ...(l.some((x) => x.a.on === id && !x.a.out) ? { out: 1 } : {}) } }))]);
      const wait = field('Goes on by itself after', a.wait || '', (n) => set({ wait: n > 0 ? n : undefined }), { name: 'Seconds until the next slide' });
      wait.append(h('span', {}, 's'));
      return [h('h3', {}, desk.picked.length > 1 ? 'How these slides come in' : 'How this slide comes in'), choice('How this slide comes in', [[undefined, 'At once'], ['fade', 'Fade'], ['push', 'Push'], ['move', 'Glide']], a.trans, (v) => set({ trans: v })), a.trans === 'move' && h('p', { class: 'hint' }, 'What is on both slides glides from its old place to the new one. Duplicate a slide and move things on the copy.'), wait, desk.deck.slides.length > 1 && h('button', { type: 'button', class: 'plainly', onclick: () => { desk.apply(X.slideProps(desk.deck, desk.deck.slides.map((x) => x.id), { trans: a.trans, wait: a.wait })); this.say('Every slide comes in like this now'); } }, 'Use it for every slide'),
        h('h3', {}, 'On the slide'), s.steps.length ? h('ol', { class: 'builds' }, s.steps.map(line)) : h('p', { class: 'hint' }, 'Everything is there at once. Select something and let it come in on a click.'), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'quiet', disabled: !sel.length, onclick: add }, 'Add the selected'), h('button', { type: 'button', class: 'quiet', onclick: () => this.present() }, 'Try it'))];
    };

    /** Numbers for place and size, and how things lie to each other. */
    this.arrange = () => {
      const { deck, sel, stage } = desk, s = desk.slide, list = desk.objects, one = list.length === 1 && list[0], ids = sel, sid = s.id;
      if (!list.length) return h('p', { class: 'hint' }, 'Select something on the slide.');
      const b = one ? T.boxOf(deck, s, one) : X.boundsOf(deck, s, list), r1 = (n) => Math.round(n * 10) / 10, turn = one?.a.turn || 0, act = (f) => () => desk.apply(f()), D0 = () => desk.deck;
      const place = (i) => (n) => { const to = [...b]; if (i > 1) n = Math.max(1, n); to[i] = n; const next = i < 2 ? X.moveBy(D0(), sid, ids, to[0] - b[0], to[1] - b[1]) : one && one.kind !== 'line' ? X.change(D0(), sid, ids, (o) => ({ ...o, box: to.map(F.round), a: o.text && i === 3 && T.styleOf(deck, s, o).fit === 'grow' ? X.sided(o.a, { fit: 'shrink' }) : o.a })) : X.stretch(D0(), sid, ids, b, to); desk.apply(next); };
      const al = (how, label, icon) => button(icon, label, act(() => X.align(D0(), sid, ids, how))), n = X.pieces(s, ids).length, order = (how, label, icon) => button(icon, label, act(() => X.stack(D0(), sid, ids, how)));
      const texts = list.filter((o) => o.text), fit = one?.text && T.styleOf(deck, s, one).fit, see = h('input', { type: 'range', min: 0, max: 100, value: list[0].a.see ?? 100, 'aria-label': 'How solid it is', oninput: () => { for (const id of ids) { const e = stage.element(id); if (e) e.style.opacity = see.value / 100; } }, onchange: () => this.props({ see: +see.value >= 100 ? undefined : +see.value }) });
      const alt = one && ['pic', 'shape', 'line', 'table'].includes(one.kind) && h('textarea', { rows: 2, 'aria-label': 'Description', placeholder: 'What is to be seen, for people who can’t see it', onchange: () => this.props({ alt: alt.value.trim() || undefined }) });
      if (alt) alt.value = one.a.alt || '';
      return [h('div', { class: 'fields' }, field('Left', r1(b[0]), place(0)), field('Top', r1(b[1]), place(1)), field('Width', r1(b[2]), place(2)), field('Height', r1(b[3]), place(3)), one && one.kind !== 'line' && field('Turned', r1(turn), (v) => desk.apply(X.turnBy(D0(), sid, ids, v - turn)))),
        h('h3', {}, n > 1 ? 'Line up' : 'Line up with the slide'), h('div', { class: 'set' }, al('left', 'Left', 'alLeft'), al('center', 'Centre', 'alCenter'), al('right', 'Right', 'alRight'), al('top', 'Top', 'alTop'), al('middle', 'Middle', 'alMiddle'), al('bottom', 'Bottom', 'alBottom'), n > 2 && button('spreadX', 'Same space across', act(() => X.distribute(D0(), sid, ids, 'x'))), n > 2 && button('spreadY', 'Same space down', act(() => X.distribute(D0(), sid, ids, 'y')))),
        h('h3', {}, 'Order'), h('div', { class: 'set' }, order('front', 'To the front', 'front'), order('up', 'Forward', 'forward'), order('down', 'Backward', 'backward'), order('back', 'To the back', 'back'), button('flipH', 'Flip left to right', act(() => X.flip(D0(), sid, ids, 'h'))), button('flipV', 'Flip top to bottom', act(() => X.flip(D0(), sid, ids, 'v')))),
        h('h3', {}, 'How solid'), see, list.some((o) => o.kind !== 'line' && o.kind !== 'table') && check('Shadow', list.every((o) => o.a.shade), (v) => this.props({ shade: v ? 1 : undefined })),
        texts.length > 0 && h('h3', {}, 'Text in its box'), texts.length > 0 && choice('Where the text is', [['top', 'Top', 'top'], ['middle', 'Middle', 'middle'], ['bottom', 'Bottom', 'bottom']], T.styleOf(deck, s, texts[0]).across, (v) => this.props({ across: v })), fit && select('If it is too long', [['shrink', 'Make the letters smaller to fit'], ['grow', 'Make the box as high as the text'], ['none', 'Leave both as they are']], fit, (v) => this.props({ fit: v })),
        alt && h('h3', {}, 'Description'), alt];
    };
  });
})();
