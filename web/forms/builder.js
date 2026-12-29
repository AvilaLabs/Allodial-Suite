// The questions, as they are written. What isn't being edited looks as it will for whoever fills it in.
'use strict';

(() => {
const { ui, listed, nameOf, titleOf, scaleOf, FAMILY, checkOf, canGo } = Forms, E = Forms.edit;
const { mark, menu, toast, button, tool, area, toggle, select, sliding, still, touch, EASE } = ui;

const KINDS = [['short', 'Short text'], ['long', 'Long text'], null, ['choice', 'One choice'], ['choices', 'Several choices'], ['dropdown', 'Dropdown'], null, ['scale', 'Scale'], ['rating', 'Stars'], ['grid', 'Grid'], null, ['number', 'Number'], ['email', 'Email address'], ['date', 'Date'], ['time', 'Time']];
const NAME = Object.fromEntries([...KINDS.filter(Boolean), ['text', 'Text or picture'], ['section', 'Part']]);
const TEXTS = [['', 'Any text'], ['length', 'With a length'], ['digits', 'Only digits'], ['letters', 'Only letters'], ['phone', 'A phone number'], ['web', 'A web address'], ['has', 'With these words in it'], ['lacks', 'Without these words'], ['starts', 'That begins with'], ['ends', 'That ends with'], ['shape', 'Of this shape']];

class Builder {
  constructor(app) {
    this.app = app; this.active = null; this.cards = new Map(); this.asked = new Set(); this.goes = new Set();
    this.list = h('div', { class: 'alf-list', role: 'list', 'aria-label': 'Questions' }); this.top = h('div', { class: 'alf-top' }); this.adder = this.addRow();
    this.el = h('div', { class: 'alf-build' }, h('div', { class: 'alf-sheet alf-fill' }, this.top, this.list, h('div', { class: 'alf-after' })));
    this.el.addEventListener(touch() ? 'click' : 'pointerdown', (e) => { if (this.active && !e.target.closest('.alf-card, .alf-adder, button, input, textarea, select, a')) this.open(null); });
    this.el.addEventListener('keydown', (e) => this.key(e));
    // On a phone that is turned around the lines break somewhere else, so the boxes get another height.
    let wide = 0; new ResizeObserver(() => { const w = this.el.clientWidth; if (w && w !== wide) { wide = w; for (const t of this.el.querySelectorAll('.alf-area')) t.tall(); } }).observe(this.el);
    // And when the keyboard comes, what is written in stays above it.
    if (touch()) { let high = 0; new ResizeObserver(() => { const t = this.app.stage.clientHeight, a = document.activeElement; if (t < high && this.el.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) this.see(a); high = t; }).observe(this.app.stage); }
    this.el.addEventListener('paste', (e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f && this.active) { e.preventDefault(); this.putPicture(this.active, f); } });
  }
  get doc() { return this.app.doc; }
  get readonly() { return this.app.readonly; }
  /** Changes the form. `card` is the one it was typed in, which then doesn't have to be drawn again. */
  edit(doc, how, card) { if (card) card.typed = true; this.app.apply(doc, { how }); if (card) card.typed = false; }
  set(id, change, how, card) { this.edit(E.setItem(this.doc, id, change), how && `${id} ${how}`, card); }

  // ---- drawing ------------------------------------------------------------------------------------------------------------------------

  draw(slide = true) {
    const doc = this.doc, all = listed(doc.items), parts = Forms.parts(doc), names = parts.map((p, i) => [p.id, `Part ${i + 1}${p.title && i ? `: ${p.title}` : ''}`]), sign = JSON.stringify([names, !!doc.form.quiz]);
    if (this.active && !all.some(([k]) => k === this.active)) this.active = null;
    this.names = names;
    const keep = this.focusKey(), rows = () => [...this.list.children], slid = slide && !this.quiet && this.list.isConnected ? sliding(this.list, rows) : () => {};
    let part = 1, n = 0, before = null, swapped = null;
    this.drawTop(sign);
    const there = new Set();
    for (const [id, o] of all) {
      if (o.kind === 'section') part++; if (FAMILY[o.kind]) n++;
      const is = this.active === id, card = this.cards.get(id), more = sign + part + n;
      let mine = card;
      if (!card || (card.item !== o && !card.typed) || card.is !== is || (card.sign !== more && !card.typed)) {
        mine = { id, item: o, is, sign: more, n, part }; mine.el = this.card(mine); this.cards.set(id, mine);
        if (card) { card.el.replaceWith(mine.el); if (card.is !== is) swapped = mine.el; }
      } else { card.item = o; if (!card.typed) card.sign = more; }
      const next = before ? before.nextSibling : this.list.firstChild; if (next !== mine.el) this.list.insertBefore(mine.el, next);
      before = mine.el; there.add(id);
    }
    for (const [id, c] of this.cards) if (!there.has(id)) { c.el.remove(); this.cards.delete(id); }
    if (!this.readonly) { const at = this.active && this.cards.get(this.active)?.el; if (at) { if (at.nextSibling !== this.adder) at.after(this.adder); } else if (this.adder.parentNode !== this.list || this.adder.nextSibling) this.list.append(this.adder); }
    this.hello(all.length);
    for (const t of this.el.querySelectorAll('.alf-area')) if (!t.style.height || t.style.height === '0px') t.tall();
    slid(swapped);
    if (keep) this.refocus(keep);
  }
  /** Where the cursor is, by the name of the box it is in, as that box may be made anew. */
  focusKey() { const a = document.activeElement; return this.el.contains(a) && a.dataset?.k ? { k: a.dataset.k, el: a, from: a.selectionStart, to: a.selectionEnd } : null; }
  refocus({ k, el, from, to }) {
    if (el.isConnected && document.activeElement === el) return;
    const now = this.find(k); if (!now) return;
    now.focus({ preventScroll: true });
    if (from != null && now.setSelectionRange && now.value) try { now.setSelectionRange(Math.min(from, now.value.length), Math.min(to, now.value.length)); } catch { /* not a box for text */ }
  }
  find(k) { return this.el.querySelector(`[data-k="${CSS.escape(k)}"]`); }
  /** For what doesn't have to be written in at once. With a finger the keyboard would only be in the way. */
  point(k) { const e = this.find(k); if (e && touch() && /^(INPUT|TEXTAREA)$/.test(e.tagName)) this.see(e, true); else this.focus(k); }
  focus(k, end = true) { const e = this.find(k); if (!e) return; e.focus({ preventScroll: true }); if (end && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && e.type === 'text'))) e.setSelectionRange(e.value.length, e.value.length); this.see(e); }
  /** Scrolls as little as it can to show something, with the whole question around it if there is room. With `top` a question that is too
   *  large for the window begins at its upper edge. */
  see(e, top = false) {
    // Where something is, whatever is still sliding there.
    const box = this.app.stage, card = e.closest('.alf-card'), fits = card && card.offsetHeight < box.clientHeight - 130, one = fits || (card && top) ? card : e; let y = 0;
    for (let k = one; k && k !== box; k = k.offsetParent) y += k.offsetTop;
    const from = box.scrollTop, bottom = y + one.offsetHeight + 90 - box.clientHeight, to = one === card && !fits ? y - 12 : bottom > from ? bottom : y - 40 < from ? y - 40 : from;
    box.scrollTop = to; const d = box.scrollTop - from;
    if (d && !still()) this.el.firstChild.animate([{ transform: `translateY(${Math.max(-600, Math.min(600, d))}px)` }, { transform: 'none' }], { duration: 200, easing: EASE });
  }

  drawTop(sign) {
    const { form } = this.doc, card = this.topCard;
    if (card && !(card.typed ? false : card.form !== form || card.sign !== sign)) { card.form = form; return; }
    const mine = this.topCard = { form, sign }, on = (k) => (v) => { mine.typed = true; this.edit(E.setForm(this.doc, { [k]: v }), `form ${k}`); mine.typed = false; };
    if (this.readonly) { this.top.replaceChildren(h('div', { class: 'alf-part' }, h('header', {}, h('h1', {}, form.title || this.app.file.name), form.about && Forms.prose(form.about, 'alf-about'), Forms.picture(this.doc, form.pic, form.alt)))); return; }
    const title = area(form.title, on('title'), { single: true, cls: 'alf-h1', placeholder: 'Untitled form', 'aria-label': 'Title of the form', 'data-k': 'form:title', maxlength: '1000' });
    title.addEventListener('blur', () => this.app.nameFile());
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.focus('form:about'); });
    this.top.replaceChildren(h('div', { class: 'alf-head' }, title, area(form.about, on('about'), { cls: 'alf-sub', placeholder: 'What it is about, if you want to say', 'aria-label': 'Description of the form', 'data-k': 'form:about', maxlength: '20000' }),
      this.picture('form', form), this.names.length > 1 && this.nextPart('first', form.next, (v) => this.edit(E.setForm(this.doc, { next: v }), null)),
      tool('picture', 'Put a picture at the top', () => this.askPicture('form'), { class: `alf-tool alf-toppic${form.pic ? ' off' : ''}`, tabindex: form.pic ? '-1' : '0' })));
  }
  /** What stands there before there is a question. */
  hello(n) {
    const after = this.el.querySelector('.alf-after'), show = !n && !this.readonly;
    if (show === !!after.firstChild) return;
    after.replaceChildren(...(show ? [h('p', { class: 'alf-hint' }, 'Or start with one of these'), h('div', { class: 'alf-starts' }, Forms.TEMPLATES.map((t) => h('button', { type: 'button', onclick: () => { const d = t.make(); this.app.apply({ ...this.doc, form: { ...d.form, ...this.doc.form }, items: d.items }, { how: null }); this.app.stage.scrollTo({ top: 0 }); this.point('form:title'); } }, h('strong', {}, t.name), h('span', {}, t.about))))] : []));
  }

  // ---- a question ------------------------------------------------------------------------------------------------------------------------

  card(c) {
    const { id, item: o, is } = c, part = o.kind === 'section', what = part ? `Part ${c.part}` : FAMILY[o.kind] ? `Question ${c.n}` : 'Text';
    const el = h('div', { class: `alf-card${is ? ' on' : ''}${part ? ' alf-cut' : ''}`, role: 'listitem', 'data-id': id, 'aria-label': `${what}${o.title ? `, ${o.title}` : ''}` });
    if (part) el.append(h('p', { class: 'alf-partof' }, `Part ${c.part}`));
    if (is) el.append(this.editor(c)); else el.append(this.shown(c, what));
    return el;
  }
  /** As it will look. A click opens what was clicked on. */
  shown({ id, item: o }, what) {
    let look;
    if (o.kind === 'section') look = h('div', { class: 'alf-part alf-q' }, h('h2', { class: o.title ? null : 'alf-faint' }, o.title || 'A part without a title'), o.about && Forms.prose(o.about, 'alf-about'), Forms.picture(this.doc, o.pic, o.alt));
    else if (o.kind === 'text') look = o.title || o.about || o.pic ? Forms.note(this.doc, id, o) : h('div', { class: 'alf-q alf-faint' }, 'An empty text');
    else if (!FAMILY[o.kind]) look = h('div', { class: 'alf-q alf-faint' }, 'This was made by a newer version of Allodial Forms. It stays in the file, and nobody is asked.');
    else look = Forms.question(this.doc, id, o, { frozen: true }).el;
    for (const g of look.querySelectorAll('[data-go]')) g.textContent = this.isPart(g.dataset.go) ? `→ ${this.nameOfGo(g.dataset.go)}` : '';
    if (this.doc.form.quiz && Forms.isScored(o)) look.append(h('p', { class: 'alf-hint alf-key' }, `${Forms.plural(o.points, 'point')} for ${Forms.rightWords(o)}`));
    if (this.isPart(o.next)) look.append(h('p', { class: 'alf-hint' }, `After this part: ${this.nameOfGo(o.next)}`));
    look.inert = true;
    if (this.readonly || !Forms.isKnown(o.kind)) return h('div', { class: 'alf-shown' }, look);
    const edit = h('button', { type: 'button', class: 'alf-edit', 'aria-label': `Edit ${what.toLowerCase()}, ${titleOf(o)}`, 'data-k': `${id}:open`, onclick: (e) => {
      const at = e.detail ? [...look.querySelectorAll('.alf-option:not(.alf-own)')].findIndex((x) => { const r = x.getBoundingClientRect(); return e.clientY >= r.top && e.clientY < r.bottom; }) : -1, k = at >= 0 && listed(o.options)[at]?.[0];
      this.open(id, k ? `${id}:options:${k}` : `${id}:title`);
    } });
    return h('div', { class: 'alf-shown' }, look, edit, o.kind !== 'section' && this.grip(id, what));
  }
  grip(id, what) {
    const g = h('button', { type: 'button', class: 'alf-grip', 'aria-label': `Move ${what.toLowerCase()}. ${touch() ? 'Drag it' : 'Use the arrow keys, or drag it'}`, title: 'Drag to move', 'data-k': `${id}:grip` }, mark('grip'));
    g.addEventListener('keydown', (e) => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); this.move(id, by); } });
    g.addEventListener('pointerdown', (e) => { if (e.button === 0) this.drag(e, () => this.cards.get(id).el, () => [...this.list.querySelectorAll('.alf-card')], (at) => this.edit(E.moveItem(this.doc, id, at)), () => this.cards.get(id)?.el, () => { if (this.active) this.open(null, null, false); }); });
    return g;
  }
  open(id, k, slide = true) {
    if (this.readonly || (this.active === id && !k)) return;
    this.active = id; this.draw(slide);
    if (id && k !== null) this.point(k || `${id}:title`); else if (id) this.see(this.cards.get(id).el);
  }

  editor(c) {
    const { id, item: o } = c, part = o.kind === 'section', ask = !!FAMILY[o.kind], what = part ? 'part' : 'question', on = (k) => (v) => this.set(id, { [k]: v }, k, c), box = h('div', { class: 'alf-editor' });
    const kind = h('button', { type: 'button', class: 'alf-kind', 'aria-haspopup': 'menu', 'data-k': `${id}:kind`, 'aria-label': `Kind of question, ${NAME[o.kind]}`, onclick: (e) => menu(e.currentTarget, KINDS.map((x) => x && [x[1], () => this.kind(id, x[0]), { icon: x[0], on: x[0] === o.kind }]), { right: true }) }, mark(o.kind), h('span', {}, NAME[o.kind]), mark('down'));
    const title = area(o.title, on('title'), { single: true, cls: part ? 'alf-h2' : 'alf-h3', placeholder: part ? 'Title of this part' : ask ? 'Question' : 'Title', 'aria-label': part ? 'Title of this part' : ask ? 'Question' : 'Title', 'data-k': `${id}:title`, maxlength: '4000' });
    if (!part) box.append(this.grip(id, what));
    box.append(...[h('div', { class: 'alf-row alf-first' }, title, ask && kind), area(o.about, on('about'), { cls: 'alf-sub', placeholder: ask ? 'More about it, if it needs that' : 'Text', 'aria-label': 'Description', 'data-k': `${id}:about`, maxlength: '20000' }), this.picture(id, o)].filter(Boolean));
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.isComposing) { const first = listed(o.options)[0] || listed(o.rows)[0]; this.focus(first ? `${id}:${o.options ? 'options' : 'rows'}:${first[0]}` : `${id}:about`); } });
    if (ask) box.append(...this.body(c).filter(Boolean));
    if (part) box.append(this.nextPart(id, o.next, (v) => this.set(id, { next: v })));
    const foot = h('div', { class: 'alf-bar' });
    if (ask) foot.append(toggle('Needs an answer', o.need, (v) => this.set(id, { need: v }, null, c), { 'data-k': `${id}:need` }));
    if (!part) foot.append(h('span', { class: 'alf-gap' }), tool('twin', `Copy this ${what}`, () => this.copy(id))); else foot.append(h('span', { class: 'alf-gap' }));
    foot.append(tool('drop', part ? 'Take this part out' : `Take this ${what} out`, (e) => (part ? this.dropPart(id, e.currentTarget) : this.drop(id)), { 'data-k': `${id}:drop` }), tool('more', 'More', (e) => this.more(c, e.currentTarget), { 'aria-haspopup': 'menu', 'data-k': `${id}:more` }));
    box.append(foot);
    return box;
  }
  /** What only this kind of question has. */
  body(c) {
    const { id, item: o } = c, set = (change, how) => this.set(id, change, how, how && c), out = [], n = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), String(from + i)]);
    if (o.kind === 'rating') out.push(h('div', { class: 'alf-row' }, h('span', {}, 'Stars'), select(n(3, 10), String(o.stars || 5), (v) => set({ stars: +v }), { 'aria-label': 'How many stars', 'data-k': `${id}:stars` })));
    else if (FAMILY[o.kind] === 'choice') out.push(this.lines(c, 'options'));
    else if (o.kind === 'scale') {
      const [from, to] = scaleOf(o), word = (k, x) => h('label', { class: 'alf-row' }, h('b', {}, String(x)), h('input', { class: 'alf-line', value: o[k] || '', placeholder: k === 'low' ? 'What the lowest means' : 'What the highest means', maxlength: '200', 'aria-label': `What ${x} means`, 'data-k': `${id}:${k}`, oninput: (e) => set({ [k]: e.target.value }, k) }));
      out.push(h('div', { class: 'alf-row' }, h('span', {}, 'From'), select([['1', '1'], ['0', '0']], String(from), (v) => set({ from: v === '0' ? 0 : null }), { 'aria-label': 'Lowest number', 'data-k': `${id}:from` }), h('span', {}, 'to'), select(n(2, 10), String(to), (v) => set({ to: +v }), { 'aria-label': 'Highest number', 'data-k': `${id}:to` })), word('low', from), word('high', to));
    } else if (o.kind === 'grid') out.push(h('div', { class: 'alf-two' }, h('div', {}, h('h4', {}, 'Rows'), this.lines(c, 'rows')), h('div', {}, h('h4', {}, 'Columns'), this.lines(c, 'cols'))), h('div', { class: 'alf-row alf-wrap' }, toggle('Several in each row', o.many, (v) => set({ many: v }), { 'data-k': `${id}:many` }), toggle('Each column only once', o.once, (v) => set({ once: v }), { 'data-k': `${id}:once` })));
    out.push(this.limits(c));
    if (this.doc.form.quiz && o.kind !== 'grid') out.push(this.points(c));
    return out;
  }

  /** Options, rows or columns, one on each line. */
  lines(c, what) {
    const { id, item: o } = c, all = listed(o[what]), choice = what === 'options', quiz = choice && this.doc.form.quiz, goes = choice && canGo(o) && (this.goes.has(id) || all.some(([, x]) => x.go)), box = h('div', { class: 'alf-lines' }), name = { options: 'option', rows: 'row', cols: 'column' }[what];
    const add = (at, texts) => { const r = E.addIn(this.doc, id, what, at, texts); this.edit(r.doc, null); this.focus(`${id}:${what}:${r.ids.at(-1)}`); };
    const list = h('div', {});
    all.forEach(([k, x], i) => {
      const key = `${id}:${what}:${k}`, t = h('input', { class: 'alf-line', value: x.text || '', placeholder: nameOf(o, what, k), 'aria-label': `${name[0].toUpperCase()}${name.slice(1)} ${i + 1}`, maxlength: '2000', 'data-k': key, autocomplete: 'off', oninput: () => this.edit(E.setIn(this.doc, id, what, k, { text: t.value }), key, c) });
      const move = (to) => { if (to >= 0 && to < all.length) { this.edit(E.moveIn(this.doc, id, what, k, to)); this.focus(key); } };
      t.addEventListener('keydown', (e) => {
        if (e.isComposing || e.ctrlKey || e.metaKey) return;
        if (e.key === 'Enter') { e.preventDefault(); add(i + 1, ['']); } else if (e.key === 'Backspace' && !t.value && all.length > 1) { e.preventDefault(); this.edit(E.removeIn(this.doc, id, what, k)); this.focus(`${id}:${what}:${(all[i - 1] || all[i + 1])[0]}`); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { const by = e.key === 'ArrowUp' ? -1 : 1; e.preventDefault(); e.stopPropagation(); if (e.altKey) move(i + by); else if (all[i + by]) this.focus(`${id}:${what}:${all[i + by][0]}`); }
      });
      t.addEventListener('paste', (e) => { const l = e.clipboardData.getData('text/plain').split(/\r?\n/).map((s) => s.replace(/\t/g, ' ').trim()).filter(Boolean); if (l.length < 2) return; e.preventDefault(); if (!t.value) this.edit(E.setIn(this.doc, id, what, k, { text: l.shift() })); add(i + 1, l.slice(0, 500)); });
      const g = h('button', { type: 'button', class: 'alf-grip alf-small', tabindex: '-1', 'aria-hidden': 'true', title: 'Drag to move' }, mark('grip')); g.addEventListener('pointerdown', (e) => { if (e.button === 0) this.drag(e, () => line, () => [...list.children], (to) => this.edit(E.moveIn(this.doc, id, what, k, to)), () => this.find(key)?.closest('.alf-one')); });
      const isRight = !!o.right?.includes(k), tick = quiz && h('button', { type: 'button', class: `alf-tick${isRight ? ' on' : ''}`, 'aria-pressed': String(isRight), 'aria-label': `Option ${i + 1} is right`, title: 'This one is right', 'data-k': `${key}:right`, onclick: () => { const l = o.kind === 'choices' ? (isRight ? o.right.filter((r) => r !== k) : [...(o.right || []), k]) : isRight ? [] : [k]; this.set(id, { right: l.length ? l : null, points: o.points || (l.length ? 1 : null) }); } }, mark('check'));
      const line = h('div', { class: 'alf-one' }, g, h('i', { class: `alf-dot alf-dot-${choice ? o.kind : 'none'}` }, choice && o.kind === 'dropdown' ? `${i + 1}.` : ''), t, tick, goes && select([['', 'Go on'], ...this.names.filter(([p]) => p !== this.partOf(id)).map(([p, s]) => [p, p === 'first' ? 'Back to the beginning' : s]), ['end', 'End the form']], this.names.some(([p]) => p === x.go) || x.go === 'end' ? x.go : '', (v) => this.edit(E.setIn(this.doc, id, what, k, { go: v })), { class: 'alf-select alf-go', 'aria-label': `After ${nameOf(o, what, k)}`, 'data-k': `${key}:go` }),
        h('button', { type: 'button', class: 'alf-tool alf-small', 'aria-label': `Take out ${name} ${i + 1}`, title: 'Take it out', disabled: all.length < 2, onclick: () => { this.edit(E.removeIn(this.doc, id, what, k)); this.point(`${id}:${what}:${(all[i + 1] || all[i - 1])[0]}`); } }, mark('close')));
      list.append(line);
    });
    if (choice && o.other) box.append(list, h('div', { class: 'alf-one alf-otherline' }, h('i', { class: `alf-dot alf-dot-${o.kind}` }, ''), h('span', { class: 'alf-faint' }, 'Other, in their own words'), h('button', { type: 'button', class: 'alf-tool alf-small', 'aria-label': 'Take out Other', title: 'Take it out', onclick: () => { this.set(id, { other: null }); this.focus(`${id}:${what}:add`); } }, mark('close')))); else box.append(list);
    box.append(h('div', { class: 'alf-addline' }, button(`Add ${name === 'option' ? 'an' : 'a'} ${name}`, () => add(all.length, ['']), 'quiet', { 'data-k': `${id}:${what}:add` }), choice && !o.other && button('Add “Other”', () => { this.set(id, { other: 1 }); this.focus(`${id}:${what}:add`); })));
    return box;
  }
  partOf(id) { return Forms.parts(this.doc).find((p) => p.items.some(([k]) => k === id))?.id; }
  /** Whether one can still go there. A part that was taken out can come back, so what pointed to it isn't forgotten. */
  isPart(to) { return to === 'end' || this.names.some(([k]) => k === to); }
  nameOfGo(to) { return to === 'end' ? 'end the form' : to === 'first' ? 'back to the beginning' : this.names.find(([k]) => k === to)?.[1] || 'go on'; }
  nextPart(id, now, act) {
    const at = this.names.findIndex(([k]) => k === id), all = this.names.filter(([k]) => k !== id && k !== 'first');
    return h('label', { class: 'alf-row alf-next' }, mark('way'), h('span', {}, 'After this part'), select([['', at + 1 < this.names.length ? 'Go on with the next one' : 'End the form'], ...all, ...(at + 1 < this.names.length ? [['end', 'End the form']] : [])], all.some(([k]) => k === now) || now === 'end' ? now : '', act, { 'data-k': `${id}:next` }));
  }

  /** What an answer has to be, in words. */
  limits(c) {
    const { id, item: o } = c, now = checkOf(o), text = o.kind === 'short' || o.kind === 'long', KIND = { number: 'range', choices: 'count', date: 'dates', time: 'times' }[o.kind];
    if (!text && !KIND) return null;
    if (!now && !o.whole && !this.asked.has(id)) return h('div', { class: 'alf-addline' }, button('Set limits', () => { this.asked.add(id); this.cards.get(id).item = null; this.draw(); this.point(`${id}:${text ? 'how' : 'min'}`); }, 'quiet', { 'data-k': `${id}:limits` }));
    const put = (change, key) => { const is = checkOf(this.doc.items[id]) || { how: KIND }, next = { ...is, ...change }; for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === '') delete next[k]; this.set(id, { check: Object.keys(next).length > 1 || text ? next : null }, key, key && c); };
    const type = o.kind === 'date' || o.kind === 'time' ? o.kind : 'text', whole = KIND !== 'range';
    const end = (k, label, name) => h('label', { class: 'alf-row' }, h('span', {}, label), h('input', { class: `alf-line alf-num`, type, inputmode: type === 'text' ? 'decimal' : null, value: now?.[k] ?? '', 'aria-label': name, 'data-k': `${id}:${k}`, oninput: (e) => { const s = e.target.value.trim(); let v; if (type !== 'text') v = s || undefined; else { v = s ? Forms.readNumber(s).value : undefined; if (whole && v !== undefined && !(Number.isInteger(v) && v >= 0)) v = undefined; } e.target.classList.toggle('bad', !!s && v === undefined); put({ [k]: v }, k); } }));
    const both = (a, b, one, two) => h('div', { class: 'alf-row alf-wrap' }, end('min', a, one), end('max', b, two)), fields = [];
    if (text) {
      const list = TEXTS.filter(([k]) => !k || Forms.CHECKS[k].includes(o.kind));
      fields.push(h('div', { class: 'alf-row alf-wrap' }, select(list, now?.how || '', (v) => { this.asked.add(id); this.set(id, { check: v ? { how: v, ...(now?.say && { say: now.say }) } : null }); }, { 'aria-label': 'What the answer has to be', 'data-k': `${id}:how` }),
        now && ['has', 'lacks', 'starts', 'ends', 'shape'].includes(now.how) && h('input', { class: 'alf-line', value: now.text || '', placeholder: now.how === 'shape' ? 'AB-1234' : 'Words', maxlength: '500', 'aria-label': now.how === 'shape' ? 'Shape' : 'Words', 'data-k': `${id}:text`, oninput: (e) => put({ text: e.target.value }, 'text') })));
      if (now?.how === 'length') fields.push(both('At least', 'At most', 'Fewest characters', 'Most characters'));
      if (now?.how === 'shape') fields.push(h('p', { class: 'alf-hint' }, 'A letter stands for any letter and a digit for any digit. Everything else has to be there as it is.'));
    } else fields.push(both(...{ range: ['At least', 'At most', 'Smallest number', 'Largest number'], count: ['At least', 'At most', 'Fewest choices', 'Most choices'], dates: ['From', 'Until', 'First day', 'Last day'], times: ['From', 'Until', 'Earliest time', 'Latest time'] }[KIND]));
    if (o.kind === 'number') fields.push(toggle('Only whole numbers', o.whole, (v) => { this.asked.add(id); this.set(id, { whole: v }); }, { 'data-k': `${id}:whole` }));
    if (now) fields.push(h('input', { class: 'alf-line', value: now.say || '', placeholder: 'What to say if it doesn’t fit. It can also be left to Forms', maxlength: '500', 'aria-label': 'What to say if it doesn’t fit', 'data-k': `${id}:say`, oninput: (e) => put({ say: e.target.value }, 'say') }));
    return h('div', { class: 'alf-limits' }, h('h4', {}, 'The answer has to be'), fields);
  }
  points(c) {
    const { id, item: o } = c, one = o.right?.[0], set = (change, how) => this.set(id, change, how, how && c), box = h('div', { class: 'alf-limits' }, h('h4', {}, 'Points'));
    const n = h('input', { class: 'alf-line alf-num', inputmode: 'decimal', value: o.points ?? '', placeholder: '0', 'aria-label': 'Points for the right answer', 'data-k': `${id}:points`, oninput: () => set({ points: Forms.readNumber(n.value).value || null }, 'points') });
    const text = (type, props = {}) => h('input', { class: 'alf-line alf-num', type, value: one ?? '', 'aria-label': 'Right answer', 'data-k': `${id}:right`, ...props });
    let right;
    if (FAMILY[o.kind] === 'choice') right = h('span', { class: 'alf-hint' }, o.right ? 'for what is ticked above' : 'Tick what is right above');
    else if (FAMILY[o.kind] === 'text') right = area((o.right || []).join('\n'), (v) => { const l = v.split('\n').map((s) => s.trim()).filter(Boolean); set({ right: l.length ? l : null }, 'right'); }, { cls: 'alf-line', placeholder: 'Right answers, one on each line', 'aria-label': 'Right answers, one on each line', 'data-k': `${id}:right` });
    else if (FAMILY[o.kind] === 'scale') { const [a, b] = scaleOf(o); right = select([['', 'Right answer'], ...Array.from({ length: b - a + 1 }, (_, i) => [String(a + i), String(a + i)])], one === undefined ? '' : String(one), (v) => set({ right: v ? [+v] : null }), { 'aria-label': 'Right answer', 'data-k': `${id}:right` }); } else right = text(o.kind === 'number' ? 'text' : o.kind, { placeholder: 'Right answer', oninput: (e) => { const v = o.kind === 'number' ? Forms.readNumber(e.target.value).value : e.target.value; set({ right: v === undefined || v === '' ? null : [v] }, 'right'); } });
    box.append(h('div', { class: 'alf-row' }, n, right), area(o.why, (v) => set({ why: v }, 'why'), { cls: 'alf-line', placeholder: 'Why this is right. It shows at the end', 'aria-label': 'Why this is right', 'data-k': `${id}:why`, maxlength: '20000' }));
    return box;
  }

  // ---- what can be done with one -------------------------------------------------------------------------------------------------------------

  more(c, near) {
    const { id, item: o } = c, part = o.kind === 'section', at = E.placeOf(this.doc, id), all = listed(this.doc.items), goes = this.goes.has(id) || Object.values(o.options || {}).some((x) => x.go);
    menu(near, [
      ['Move up', () => this.move(id, -1), { icon: 'up', keys: 'Alt+↑', off: part ? this.names.findIndex(([k]) => k === id) < 2 : at < 1 }], ['Move down', () => this.move(id, 1), { icon: 'below', keys: 'Alt+↓', off: part ? this.names.at(-1)[0] === id : at >= all.length - 1 }], null,
      [o.pic ? 'Another picture' : 'Put in a picture', () => this.askPicture(id), { icon: 'picture' }],
      canGo(o) && [goes ? 'Go on with the next part whatever is chosen' : 'Go to a part depending on the answer', () => { if (goes) { this.goes.delete(id); this.set(id, { options: Object.fromEntries(Object.entries(o.options).map(([k, x]) => { const { go, ...y } = x; return [k, y]; })) }); } else { this.goes.add(id); c.item = null; this.draw(); if (this.names.length < 2) toast('There is only one part so far. Add another one to go to'); } }, { icon: 'way' }],
      FAMILY[o.kind] === 'choice' && ['In another order for everybody', () => this.set(id, { mix: !o.mix }), { on: !!o.mix }],
    ], { right: true });
  }
  move(id, by) {
    const o = this.doc.items[id];
    if (o.kind === 'section') this.edit(E.moveSection(this.doc, id, by)); else { const at = E.placeOf(this.doc, id) + by; if (at >= 0 && at < listed(this.doc.items).length) this.edit(E.moveItem(this.doc, id, at)); }
    const el = this.cards.get(id).el; this.see(el); this.app.say(`${NAME[o.kind]} is now ${E.placeOf(this.doc, id) + 1} of ${listed(this.doc.items).length}`);
  }
  kind(id, kind) {
    const before = this.doc.items[id], r = E.changeKind(this.doc, id, kind);
    if (r.id !== id) { this.active = r.id; toast('The old answers don’t fit this kind. They stay under Answers, with the question as it was'); }
    if (before.kind !== kind) this.edit(r.doc); this.focus(`${r.id}:kind`);
  }
  copy(id) { const r = E.copyItem(this.doc, id); this.active = r.id; this.edit(r.doc); this.point(`${r.id}:title`); }
  add(kind) {
    const at = this.active ? E.placeOf(this.doc, this.active) + 1 : listed(this.doc.items).length, r = E.addItem(this.doc, E.fresh(kind), at);
    this.active = r.id; this.edit(r.doc); this.focus(`${r.id}:title`);
  }
  drop(id) {
    const all = listed(this.doc.items), i = all.findIndex(([k]) => k === id), next = all[i + 1] || all[i - 1], had = E.asked(this.doc, id);
    this.active = null; this.edit(E.removeItem(this.doc, id)); if (next) this.find(`${next[0]}:open`)?.focus({ preventScroll: true });
    toast(had ? 'The question is out. Its answers stay under Answers' : `The ${FAMILY[all[i][1].kind] ? 'question' : 'text'} is out`, 'Undo', () => this.app.undo());
  }
  dropPart(id, near) {
    const n = E.block(this.doc, id).length - 1, go = (all) => { this.active = null; this.edit(all ? E.removeSection(this.doc, id) : E.removeItem(this.doc, id)); toast(all ? 'The part is out, with its questions' : 'The two parts are one now', 'Undo', () => this.app.undo()); };
    if (!n) { go(false); return; }
    menu(near, [['Only the heading, and keep the questions', () => go(false)], [`Also ${n === 1 ? 'the question' : `the ${n} questions`} in it`, () => go(true)]], { right: true });
  }
  addRow() {
    const kinds = (e) => menu(e.currentTarget, KINDS.map((x) => x && [x[1], () => this.add(x[0]), { icon: x[0] }]));
    return h('div', { class: 'alf-adder', role: 'group', 'aria-label': 'Add' }, h('button', { type: 'button', class: 'quiet edge', 'aria-haspopup': 'menu', 'data-k': 'add', onclick: kinds }, mark('add'), 'Question'), h('button', { type: 'button', class: 'quiet', onclick: () => this.add('text') }, mark('text'), 'Text'), h('button', { type: 'button', class: 'quiet', onclick: () => this.addPart() }, mark('section'), 'Part'));
  }
  addPart() { const first = this.names.length === 1; this.add('section'); if (first) this.app.say('The form now has two parts. Everything below this is in the second one'); }

  // ---- pictures ---------------------------------------------------------------------------------------------------------------------------------

  picture(id, o) {
    if (!o.pic) return null;
    const set = (change, how) => (id === 'form' ? this.edit(E.setForm(this.doc, change), how) : this.set(id, change, how, how && this.cards.get(id)));
    const alt = h('input', { class: 'alf-line', value: o.alt || '', placeholder: 'What is in the picture, for those who can’t see it', 'aria-label': 'What is in the picture', maxlength: '1000', 'data-k': `${id}:alt`, oninput: () => { if (id === 'form') this.topCard.typed = true; set({ alt: alt.value }, 'alt'); if (id === 'form') this.topCard.typed = false; } });
    return h('div', { class: 'alf-photo' }, Forms.picture(this.doc, o.pic, o.alt), h('div', { class: 'alf-row' }, alt, tool('drop', 'Take the picture out', () => set({ pic: null, alt: null }))));
  }
  askPicture(id) { const i = h('input', { type: 'file', accept: 'image/*' }); i.addEventListener('change', () => { if (i.files[0]) this.putPicture(id, i.files[0]); }); i.click(); }
  /** It is drawn anew and at most 1600 pixels wide, which also leaves out where and with what it was taken. */
  async putPicture(id, file) {
    let type, data;
    try {
      const pic = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(pic.width, pic.height)), c = h('canvas', { width: Math.max(1, Math.round(pic.width * k)), height: Math.max(1, Math.round(pic.height * k)) }), g = c.getContext('2d'), blob = (t, q) => new Promise((r) => c.toBlob(r, t, q));
      g.drawImage(pic, 0, 0, c.width, c.height);
      let b = await blob('image/webp', 0.86);
      if (b?.type !== 'image/webp') { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); b = await blob('image/jpeg', 0.88); }
      type = b.type; const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); data = btoa(s);
    } catch { toast('This picture can’t be read'); return; }
    if (id !== 'form' && !this.doc.items[id]) return;
    const r = E.addPicture(this.doc, type, data);
    this.edit(id === 'form' ? E.setForm(r.doc, { pic: r.id }) : E.setItem(r.doc, id, { pic: r.id })); this.point(`${id}:alt`);
  }

  // ---- keys and dragging ---------------------------------------------------------------------------------------------------------------------------

  key(e) {
    if (this.readonly || e.defaultPrevented || e.isComposing) return;
    const c = ui.MAC ? e.metaKey : e.ctrlKey, card = e.target.closest?.('.alf-card'), id = card?.dataset.id, onList = e.target.classList.contains('alf-edit'), done = () => { e.preventDefault(); e.stopPropagation(); };
    if (c && e.key === 'Enter') { done(); if (id) this.active = id; const o = id && this.doc.items[id]; this.add(o && FAMILY[o.kind] ? o.kind : 'choice'); return; }
    if (!id) return;
    if (e.altKey && !c && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { done(); const k = document.activeElement.dataset.k; this.move(id, e.key === 'ArrowUp' ? -1 : 1); if (k) this.find(k)?.focus({ preventScroll: true }); return; }
    if (e.key === 'Escape' && this.active === id) { done(); this.active = null; this.draw(); this.find(`${id}:open`)?.focus({ preventScroll: true }); return; }
    if (!onList) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { const all = [...this.list.querySelectorAll('.alf-edit')], to = all[all.indexOf(e.target) + (e.key === 'ArrowUp' ? -1 : 1)]; if (to) { done(); to.focus({ preventScroll: true }); this.see(to); } } else if (e.key === 'Delete' || e.key === 'Backspace') { done(); if (this.doc.items[id].kind === 'section') this.dropPart(id, e.target); else this.drop(id); }
  }
  /** Moves one of several things that lie below each other. The others make room, and it goes where it is let go. */
  drag(e, one, all, drop, there, first) {
    const x0 = e.clientX, y0 = e.clientY, stage = this.app.stage; let el = null, tops, heights, from, at, y = y0, scroll0, frame = 0;
    const begin = () => {
      const was = one().getBoundingClientRect().top; first?.(); el = one(); // an open question is closed first, so the others can be seen
      stage.scrollTop += el.getBoundingClientRect().top - was; scroll0 = stage.scrollTop;
      const l = all(); from = at = l.indexOf(el); tops = l.map((k) => k.getBoundingClientRect().top); heights = l.map((k) => k.getBoundingClientRect().height); this.moved = l;
      el.classList.add('alf-held'); document.body.classList.add('dragging'); if (e.pointerType === 'touch' && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); this.el.classList.add('alf-moving'); step();
    };
    const gap = () => (from + 1 < tops.length ? tops[from + 1] - tops[from] : from ? tops[from] - tops[from - 1] - heights[from - 1] + heights[from] : heights[from]);
    const put = () => {
      const d = y - y0 + stage.scrollTop - scroll0, middle = tops[from] + heights[from] / 2 + d, g = gap(); at = 0;
      for (let i = 0; i < tops.length; i++) if (i !== from && middle > tops[i] + heights[i] / 2) at++;
      el.style.transform = `translateY(${d}px)`;
      this.moved.forEach((k, i) => { if (i !== from) k.style.transform = i > from && i <= at ? `translateY(${-g}px)` : i < from && i >= at ? `translateY(${g}px)` : ''; });
    };
    const step = () => { const b = stage.getBoundingClientRect(), v = y < b.top + 60 ? y - b.top - 60 : y > b.bottom - 60 ? y - b.bottom + 60 : 0; if (v) stage.scrollTop += Math.max(-14, Math.min(14, v / 4)); put(); frame = requestAnimationFrame(step); };
    const move = (m) => { if (m.pointerId !== e.pointerId) return; y = m.clientY; if (!el && Math.hypot(m.clientX - x0, y - y0) > 4) begin(); if (el) m.preventDefault(); };
    const end = (keep) => {
      cancelAnimationFrame(frame); for (const [t, f] of on) removeEventListener(t, f, true);
      if (!el) return;
      const l = this.moved, now = el.getBoundingClientRect().top; for (const k of l) { k.style.transition = 'none'; k.style.transform = ''; }
      el.classList.remove('alf-held'); document.body.classList.remove('dragging'); this.el.classList.remove('alf-moving');
      this.quiet = true; if (keep && at !== from) drop(at); this.quiet = false;
      requestAnimationFrame(() => { for (const k of l) k.style.transition = ''; });
      const to = there() || el, d = to.isConnected ? now - to.getBoundingClientRect().top : 0;
      if (!still() && Math.abs(d) > 1 && Math.abs(d) < 3000) to.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 160, easing: EASE });
    };
    const key = (k) => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); end(false); } };
    const on = [['pointermove', move], ['pointerup', (u) => { if (u.pointerId === e.pointerId) end(true); }], ['pointercancel', () => end(false)], ['keydown', key], ['blur', (b) => { if (b.target === window) end(false); }]];
    for (const [t, f] of on) addEventListener(t, f, { capture: true, passive: false });
  }
}
Object.assign(Forms, { Builder, KIND_NAMES: NAME });
})();
