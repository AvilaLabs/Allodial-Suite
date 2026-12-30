// The calendar as a whole: the bar, the side, what the keys do, reminders, and keeping the file. It stands in an element of another program or of its own
// page, and leaves everything outside of that element alone.
'use strict';

(() => {
const { DAY, MS, dayOf, dateOf, weekday, weekStart, weekNumber, dayWords, clock, clocks, habits, facts, shown, cleanEvent, forDays, forTimes, toWall, toUtc, isLate, whenWords, sameValue: same, tag, mod, NAMES, Book, several } = Calendar;
const { mark, ink, button, round, Layer, SmallMonth, timeField, colours, choice, tick, still, touch, EASE, Form, card, composer, zoneField, remindWords, REMIND, long } = Calendar.ui;
const { Days, Month, List, Found, track, above, lastDay, keyOfShown } = Calendar.views;
const div = Math.floor, MODES = [['day', 'Day', 'd'], ['week', 'Week', 'w'], ['month', 'Month', 'm'], ['list', 'List', 'a']], MAC = /Mac|iP/.test(navigator.platform || ''), K = (s) => (MAC ? s.replace('Ctrl+', '⌘').replace('Shift+', '⇧').replace('Alt+', '⌥') : s);
/** What belongs to this computer and not to the file: which view was open, and which reminders were put away. */
const own = { read() { try { return JSON.parse(localStorage.getItem('calendar')) || {}; } catch { return {}; } }, write(o) { try { localStorage.setItem('calendar', JSON.stringify({ ...own.read(), ...o })); } catch { /* it isn't allowed here, and nothing depends on it */ } } };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

class App {
  constructor(element, file, options = {}) {
    this.file = file; this.options = options; this.readonly = !!file.readonly; this.me = (options.me || []).map((p) => ({ mail: Calendar.address(p?.mail || ''), ...(p?.name && { name: String(p.name) }) })).filter((p) => p.mail);
    this.root = h('div', { class: 'alcal', tabindex: '-1' }); element.append(this.root);
    this.query = ''; this.slot = null; this.lit = null; this.hold = null; this.unsavedBook = false; this.bells = new Map();
  }
  async start() {
    let bytes;
    try { bytes = await this.file.read(); if (this.gone) return; this.book = new Book(bytes); } catch (e) { if (this.gone) return; this.dead = true; this.root.append(h('div', { class: 'alcal-sorry' }, h('h2', {}, 'This calendar can’t be opened'), h('p', {}, e.message || 'The file is damaged.'))); return; }
    this.base = bytes; this.clockNow();
    const mine = own.read(); this.mode = MODES.some(([m]) => m === mine.view) ? mine.view : 'week'; this.day = this.today;
    this.build(); this.layer = new Layer(this.root); this.size();
    if (this.mode === 'week' && mine.view === undefined && this.narrow) this.mode = 'list';
    this.show(); this.sideDraw();
    this.watch = new ResizeObserver(() => { cancelAnimationFrame(this.sized); this.sized = requestAnimationFrame(() => !this.gone && this.size(true)); }); this.watch.observe(this.root);
    this.timer = setInterval(() => this.minute(), 5000);
    this.root.addEventListener('keydown', (e) => this.keys(e));
    // Its keys work right away, also in a window whose close button has the focus. Somebody who is writing elsewhere isn't interrupted.
    const has = document.activeElement, around = this.root.closest('dialog');
    if (!has || has === document.body || this.root.parentNode.contains(has) || (around?.contains(has) && !has.matches('input, textarea, select, [contenteditable]'))) this.root.focus({ preventScroll: true });
    // What was due while no calendar was open, if it hasn't begun yet.
    this.bellFrom = this.now - DAY; this.ring(true);
  }

  // ---- what the file and this computer say
  get zone() { return this.book.zone; }
  get clock() { return this.book.head.clock || habits.clock; }
  get first() { return this.book.head.first ?? habits.first; }
  get long() { return this.book.head.long || 60; }
  clockNow() { this.now = Calendar.now(); this.nowWall = div(toWall(this.zone, this.now)); this.today = div(this.nowWall / DAY); }
  isMe(mail) { return this.me.some((p) => p.mail === mail); }
  list(from, to) { return this.book.between(from, to); }
  nextSlot() { const day = this.view && this.today >= this.view.from && this.today < this.view.to ? this.today : this.view?.from > this.today ? this.day : this.today; return day === this.today ? div(this.nowWall / 60) * 60 + 60 : day * DAY + (this.book.head.work?.[0] ?? 540); }
  nextHalf() { return mod(this.nextSlot(), DAY); }
  /** The fields of an event for a time that was drawn on the screen. An event keeps the zone that it was made in. */
  whenOf(w, s) {
    if (w.day) return { to: undefined, zone: undefined, toZone: undefined, ...forDays(div(w.a / DAY), div(w.b / DAY) - 1) };
    const e = s && !s.day ? s.e : null, z = e ? e.zone : this.zone, z2 = e?.toZone, blank = { to: undefined, zone: undefined, toZone: undefined };
    if (!z) return { ...blank, ...forTimes(w.a, w.b) };
    if (z === this.zone && !z2) return { ...blank, ...forTimes(w.a, w.b, z, undefined, e && w.a === s.a && isLate(z, s.from), e && w.b === s.b && isLate(z, s.to)) };
    const u = e && w.a === s.a ? s.from : toUtc(this.zone, w.a), u2 = e && w.b === s.b ? s.to : e && w.b - w.a === s.b - s.a ? u + s.to - s.from : toUtc(this.zone, w.b);
    return { ...blank, ...forTimes(toWall(z, u), toWall(z2 || z, u2), z, z2, isLate(z, u), isLate(z2 || z, u2)) };
  }
  shownOf(e) { return shown(cleanEvent({ ...e, id: 'x', repeat: undefined, also: undefined, skip: undefined, changed: undefined, part: undefined }), null, this.zone); }

  // ---- the frame
  build() {
    const seg = h('div', { class: 'alcal-modes', role: 'radiogroup', 'aria-label': 'View' }, MODES.map(([m, name, key]) => h('button', { type: 'button', role: 'radio', 'data-mode': m, title: touch() ? name : `${name} (${key})`, onclick: () => this.setMode(m) }, name)));
    this.modes = seg; this.title = h('button', { type: 'button', class: 'alcal-title', onclick: (e) => this.jump(e.currentTarget) }); this.live = h('div', { class: 'alcal-sr', 'aria-live': 'polite' });
    this.find = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search events', autocomplete: 'off', spellcheck: 'false' });
    this.find.addEventListener('input', () => this.searchSoon()); this.find.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); this.find.value = ''; this.search(''); this.root.focus({ preventScroll: true }); } else if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); this.asks?.(); this.view.el.querySelector('.alcal-ev')?.focus(); } });
    this.adder = h('button', { type: 'button', class: 'solid alcal-new', title: touch() ? 'New event' : 'New event (c)', onclick: () => this.quick() }, mark('add'), h('span', {}, 'New'));
    this.bar = h('div', { class: 'alcal-bar' }, round('menu', 'Calendars', () => this.sideShow(), { class: 'round alcal-b-side' }), h('button', { type: 'button', class: 'quiet edge alcal-b-today', title: touch() ? 'Today' : 'Today (t)', onclick: () => this.toToday() }, 'Today'), h('div', { class: 'alcal-turns' }, round('back', 'Before', () => this.turn(-1)), round('next', 'After', () => this.turn(1))), this.title, h('span', { class: 'alcal-gap' }), h('label', { class: 'alcal-search' }, mark('search'), this.find, h('button', { type: 'button', 'aria-label': 'Close the search', onclick: (e) => { e.preventDefault(); this.find.value = ''; this.search(''); this.root.focus(); } }, mark('close'))), seg, round('more', 'More', (e) => this.menu(e.currentTarget), { class: 'round alcal-b-more' }), !this.readonly && this.adder);
    this.side = h('div', { class: 'alcal-side' }); this.stage = h('div', { class: 'alcal-stage' }); this.panel = h('div', { class: 'alcal-panel', hidden: true }); this.veil = h('div', { class: 'alcal-veil', onclick: () => this.sideShow(false) }); this.ringer = h('div', { class: 'alcal-bells', role: 'alert' });
    this.stage.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); } }); this.stage.addEventListener('drop', (e) => { const f = [...(e.dataTransfer?.files || [])]; if (f.length && !this.readonly) { e.preventDefault(); e.stopPropagation(); this.importing(f); } });
    this.root.append(this.bar, h('div', { class: 'alcal-body' }, this.side, this.veil, this.stage, this.panel), this.ringer, this.live);
  }
  /** How much room there is decides what is shown beside each other. It is the room of this element and not of the window. */
  size(again) {
    const w = this.root.clientWidth, H = this.root.clientHeight, narrow = w < 700, mid = w < 1040, was = this.narrow;
    if (again && w === this.wide && H === this.high) return;
    this.wide = w; this.high = H; this.narrow = narrow; this.root.classList.toggle('alcal-narrow', narrow); this.root.classList.toggle('alcal-mid', mid);
    if (again && this.view) { if (was !== narrow) { this.show(); this.sideShow(false, true); } else if (!this.stopDrag) { this.view.draw(); this.view.tick(); } this.layer.open.forEach((x) => x.put?.()); }
    this.modes.querySelector('[data-mode=week]').textContent = narrow ? '3 days' : 'Week';
    this.adder?.setAttribute('aria-label', 'New event');
  }
  make() {
    if (this.query) return new Found(this);
    if (this.mode === 'month') return new Month(this, this.day);
    if (this.mode === 'list') return new List(this, this.day);
    if (this.mode === 'day') return new Days(this, this.day, 1);
    return this.narrow ? new Days(this, this.day, 3) : new Days(this, weekStart(this.day, this.first), 7);
  }
  /** Puts up a view. `way` is 1 or -1 for later or earlier days, and `from` is what was clicked to get here. */
  show({ way = 0, from, slide = 0 } = {}) {
    const old = this.view, next = this.make(), top = way && old instanceof Days && next instanceof Days ? old.scroll.scrollTop : undefined, R = this.stage.getBoundingClientRect(), f = from?.isConnected && from.getBoundingClientRect();
    this.settleDown?.();
    this.stage.append(next.el); this.view = next; next.draw(); next.start?.(top);
    if (old) {
      old.end(); old.el.inert = true; old.el.setAttribute('aria-hidden', 'true');
      if (still() || !R.width) old.el.remove();
      else {
        const full = this.narrow || slide, by = way * (full ? R.width : 56), o = { duration: way ? 220 : 180, easing: EASE, fill: 'both' };
        const a = way ? [[{ transform: `translateX(${slide}px)`, opacity: 1 }, { transform: `translateX(${-by}px)`, opacity: full ? 1 : 0 }], [{ transform: `translateX(${full ? by + slide : by}px)`, opacity: full ? 1 : 0 }, { transform: 'none', opacity: 1 }]] : [[{ opacity: 1 }, { opacity: 0 }], [{ opacity: 0, transform: f ? 'scale(.94)' : 'scale(.985)' }, { opacity: 1, transform: 'none' }]];
        if (f) next.el.style.transformOrigin = `${f.left + f.width / 2 - R.left}px ${f.top + f.height / 2 - R.top}px`;
        const x = old.el.animate(a[0], { ...o, duration: way ? 220 : 110 }), y = next.el.animate(a[1], o);
        this.settleDown = () => { this.settleDown = null; x.cancel(); y.cancel(); old.el.remove(); }; y.onfinish = this.settleDown;
      }
    }
    this.heading();
  }
  heading() {
    const v = this.view, how = this.narrow ? 'short' : 'long', my = (d) => dayWords(d, { month: how, year: 'numeric' });
    this.root.classList.toggle('alcal-searching', !!this.query);
    let t;
    if (this.query) t = 'Search'; else if (this.mode === 'day') t = dayWords(this.day, { weekday: !this.narrow ? 'long' : touch() ? undefined : 'short', day: 'numeric', month: how, year: 'numeric' }); else if (v instanceof Days) { const a = v.from, b = v.to - 1, [y1, m1] = dateOf(a), [y2, m2] = dateOf(b); t = y1 === y2 && m1 === m2 ? my(a) : `${dayWords(a, { month: 'short', ...(y1 !== y2 && { year: 'numeric' }) })} – ${dayWords(b, { month: 'short', year: 'numeric' })}`; } else t = my(this.day);
    this.title.textContent = t; this.title.setAttribute('aria-label', `${t}. Go to a day`);
    for (const b of this.modes.children) { const on = b.dataset.mode === this.mode && !this.query; b.setAttribute('aria-checked', String(on)); b.tabIndex = on || (this.query && b === this.modes.firstChild) ? 0 : -1; }
    this.small?.show(this.day);
  }
  titled(day) { if (this.query || this.mode !== 'list') return; const t = dayWords(day, { month: this.narrow ? 'short' : 'long', year: 'numeric' }); if (t !== this.title.textContent) this.title.textContent = t; }
  /** Draws again what is there, and what has moved glides to its new place. */
  refresh({ glide = true } = {}) {
    const v = this.view, all = () => { const m = new Map(), n = new Map(); for (const b of v.el.querySelectorAll('.alcal-ev[data-k]')) { const k = b.dataset.k, i = n.get(k) || 0; n.set(k, i + 1); m.set(`${k}#${i}`, b); } return m; };
    const act = document.activeElement, on = v.el.contains(act) ? act.dataset?.k || act.dataset?.go : null, go = glide && !still(), before = go ? new Map([...all()].slice(0, 400).map(([k, b]) => [k, b.getBoundingClientRect()])) : null;
    v.draw();
    if (go) for (const [k, b] of [...all()].slice(0, 400)) { const p = before.get(k), q = b.getBoundingClientRect(); if (!p) { b.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: EASE }); continue; } const x = p.left - q.left, y = p.top - q.top; if (Math.abs(x) + Math.abs(y) > 1.5) b.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 200, easing: EASE }); }
    if (on) (v.el.querySelector(`[data-k="${CSS.escape(this.focusOn || on)}"], [data-go="${CSS.escape(on)}"]`) || this.root).focus({ preventScroll: true });
    this.focusOn = null;
    this.small?.draw();
  }
  say(t) { this.live.textContent = ''; this.live.textContent = t; }

  // ---- going somewhere
  setMode(m, from) { if (this.query) { this.query = ''; this.find.value = ''; } else if (m === this.mode) return; this.layer.closeAll(); this.mode = m; own.write({ view: m }); this.clearSlot(); this.show({ from }); }
  go(day, mode, from) {
    this.layer.closeAll(); const was = this.day, v = this.view, m = mode && mode !== this.mode, q = !!this.query;
    this.query = ''; this.find.value = ''; this.day = day; if (m) { this.mode = mode; own.write({ view: mode }); }
    if (!m && !q && this.mode !== 'list' && day >= v.from && day < v.to && !(this.mode === 'month' && dateOf(day)[1] !== v.month)) { this.heading(); if (v.below) this.refresh(); return; }
    this.show({ from, way: m || q ? 0 : Math.sign(day - was) });
  }
  pick(day) { if (this.mode !== 'month' || dateOf(day)[1] === this.view.month) { this.day = day; this.view.draw(); this.small?.show(day); } else this.go(day); this.say(dayWords(day, Calendar.LONG)); }
  toToday() { const v = this.view; if (!this.query && this.today >= v.from && this.today < v.to && this.mode !== 'month' && this.mode !== 'list') { this.day = this.today; v.start(); this.heading(); } else this.go(this.today); }
  dayAfter(n) { const { mode } = this; return mode === 'month' || mode === 'list' ? Calendar.laterMonth(this.day, n) : this.day + n * (mode === 'day' ? 1 : this.narrow ? 3 : 7); }
  turn(n, slide) {
    if (this.query) return;
    this.layer.closeAll();
    this.day = this.dayAfter(n);
    this.show({ way: n, slide }); this.say(this.title.textContent);
  }
  /** A finger pulls the days to the side. */
  swipe(dx, done) {
    const el = this.view.el;
    if (this.query) return;
    const n = dx < 0 ? 1 : -1, was = this.beside;
    if (was && (done || was.n !== n)) { was.view.end(); was.view.el.remove(); this.beside = null; }
    if (!done) {
      this.settleDown?.();
      // The days that come next are there already while the finger pulls.
      if (!this.beside && dx && !this.query) {
        const { day } = this; this.day = this.dayAfter(n);
        try { const view = this.make(); view.el.inert = true; view.el.setAttribute('aria-hidden', 'true'); view.el.classList.add('alcal-beside'); this.stage.append(view.el); view.draw(); view.start?.(this.view.scroll?.scrollTop); this.beside = { n, view }; } finally { this.day = day; }
      }
      el.style.transform = `translateX(${dx}px)`; if (this.beside) this.beside.view.el.style.transform = `translateX(${dx + n * this.stage.clientWidth}px)`;
      return;
    }
    el.style.transform = '';
    if (Math.abs(dx) > 60) this.turn(dx < 0 ? 1 : -1, dx); else if (!still()) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 160, easing: EASE });
  }
  jump(near) { const m = new SmallMonth(this.day, { first: () => this.first, today: () => this.today, weeks: () => this.book.head.weeks, mark: true, pick: (d) => this.go(d) }); this.layer.popup(near, m.el, { label: 'Go to a day' }).box.querySelector('[tabindex="0"]')?.focus(); }
  /** The letter shows first, and what is found after it. */
  searchSoon() { if (this.asks) return; const now = (this.asks = () => { if (this.asks === now && !this.gone) this.search(this.find.value); }); requestAnimationFrame(() => setTimeout(now)); }
  search(q) { this.asks = null; const was = !!this.query; this.query = q.trim(); if (this.query && was) this.view.draw(); else if (!!this.query !== was) this.show(); }
  clearSlot() { this.slot = null; this.view?.showSlot(null); }
  moveSlot(key, s) {
    const v = this.view, hours = v instanceof Days, at = this.slot || (s ? { day: div(s.a / DAY), min: hours && !above(s) ? div(mod(s.a, DAY) / 30) * 30 : null } : null);
    if (!at) { const day = this.today >= v.from && this.today < v.to ? this.today : Math.max(v.from, Math.min(v.to - 1, this.day)); this.slot = { day, min: hours ? div(this.nextHalf() / 30) * 30 : null }; } else {
      let { day, min } = at;
      if (key === 'ArrowLeft') day--; else if (key === 'ArrowRight') day++; else if (!hours) day += key === 'ArrowUp' ? -7 : 7; else if (key === 'ArrowUp') min = min === null ? null : min === 0 ? null : min - 30; else min = min === null ? 0 : Math.min(DAY - 30, min + 30);
      this.slot = { day, min };
    }
    const { day, min } = this.slot;
    if (day < v.from || day >= v.to) { const way = day < v.from ? -1 : 1; this.day = day; this.show({ way }); }
    this.root.focus({ preventScroll: true }); this.view.showSlot(this.slot, true);
    const l = this.list(day, day + 1).filter((x) => (min === null ? !hours || above(x) : !above(x) && x.a < day * DAY + min + 30 && x.b > day * DAY + min));
    this.say(`${dayWords(day, { weekday: 'long', day: 'numeric', month: 'long' })}${min === null ? '' : `, ${clock(min, this.clock)}`}. ${l.length ? l.map((x) => x.e.title || 'No title').join(', ') : 'Free'}`);
  }

  // ---- making and changing
  quick() { if (this.readonly) return; this.closeForm(true); this.clearSlot(); const c = composer(this); this.pop(this.adder, c, { right: true }); }
  compose(w) {
    if (this.readonly) return;
    if (this.panelForm) { if (this.panelForm.dirty) { this.view.trial(null); this.panelForm.leave(); return; } this.closeForm(true); }
    this.clearSlot(); const near = this.view.trial(w), c = composer(this, w); this.pop(near || this.adder, c, { beside: true });
  }
  pop(near, c, more) {
    const p = this.layer.popup(near, c.el, { ...more, kind: 'alcal-pop', label: 'New event', back: this.root, shut: () => { if (!p.kept) this.view.trial(null); } });
    c.opened(p); c.show(); const t = more.beside && this.view.el.querySelector('.alcal-trial'); if (t) { p.near = t; p.put(t); } else p.put();
  }
  /** Shows in the calendar what somebody is writing. */
  trying(e, at) {
    const s = this.shownOf(e), day = div(s.a / DAY), v = this.view;
    this.hold = at ? `${at.id}|${at.key ?? ''}` : null;
    if (this.panelForm && !this.query && !this.narrow && (lastDay(s) < v.from || day >= v.to)) { const way = Math.sign(day - v.from); this.day = day; this.show({ way }); }
    for (const x of this.view.el.querySelectorAll('.alcal-lifted')) x.classList.remove('alcal-lifted');
    if (this.hold) for (const x of this.view.el.querySelectorAll(`[data-k="${CSS.escape(this.hold)}"]`)) x.classList.add('alcal-lifted');
    this.view.trial({ day: s.day, a: s.a, b: s.b, title: e.title, color: e.color, cal: e.cal }, null);
    if (this.panelForm) this.view.see?.(s);
  }
  form(at, event) {
    if (this.readonly) return;
    this.layer.closeAll(); this.closeForm(true); this.clearSlot(); this.back = document.activeElement;
    const f = (this.panelForm = new Form(this, at, event)); this.panel.replaceChildren(f.el); this.panel.hidden = false; this.root.classList.add('alcal-editing');
    this.view.draw(); f.show();
    if (!still()) this.panel.animate([{ transform: this.narrow ? 'translateY(24px)' : 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: EASE });
    const t = f.el.querySelector('[data-first]'); if (at && touch()) { this.root.focus({ preventScroll: true }); return; } // the keyboard comes when somebody taps a field
    t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length);
  }
  closeForm(quiet) {
    if (!this.panelForm) return;
    this.panelForm = null; this.hold = null; this.panel.replaceChildren(); this.panel.hidden = true; this.root.classList.remove('alcal-editing'); this.view.trial(null); this.view.draw(); this.small?.draw();
    if (!quiet) (this.back?.isConnected ? this.back : this.root).focus({ preventScroll: true }); else this.root.focus({ preventScroll: true });
  }
  edit(s) {
    const open = () => this.form({ id: s.id, key: s.key }, null), f = this.panelForm;
    if (f?.dirty) { f.leave(); return; }
    open();
  }
  card(s, el) {
    if (this.panelForm && !this.panelForm.dirty && !this.narrow) { this.edit(s); return; }
    this.lit = keyOfShown(s); const mark = (on) => { for (const x of this.view.el.querySelectorAll(`[data-k="${CSS.escape(keyOfShown(s))}"]`)) x.classList.toggle('alcal-open', on); };
    const p = this.layer.popup(el, card(this, s), { beside: true, kind: 'alcal-pop', label: s.e.title || 'No title', back: el, focus: false, shut: () => { this.lit = null; mark(false); } }); mark(true); this.cardOf = [p, s];
    p.box.tabIndex = -1; p.box.focus({ preventScroll: true });
  }
  which(verb, near, only = ['one', 'later', 'all']) {
    return new Promise((done) => {
      const NAME = { one: 'Only this one', later: 'This and later ones', all: 'All of them' };
      this.layer.menu(near, [`${verb} which ones?`, ...only.map((k) => [NAME[k], () => done(k)])], { inside: true, right: near === this.panelForm?.saver, shut: () => setTimeout(() => done(null), 0) });
    });
  }
  async dropped(s, next, el) {
    const v = this.view, off = () => { v.trial(null); if (this.view === v) v.draw(); };
    if (!next || (next.a === s.a && next.b === s.b && !next.day === !s.day)) { off(); return; }
    let scope = 'all'; const e = this.book.events.get(s.id);
    if (several(e) && !e.part) scope = await this.which('Move', v.el.querySelector('.alcal-trial') || el);
    if (!scope || !this.book.events.has(s.id)) { off(); return; }
    v.trial(null);
    this.changed({ id: s.id, key: s.key }, scope, { ...this.whenOf(next, s), ...(s.day && !next.day && { free: undefined }) }, 'Moved');
  }
  /** Keeps a change to an event, and says so with a way back. */
  changed(at, scope, change, say = 'Changed') {
    const before = this.book.events.get(at.id), to = this.book.change(at.id, at.key, scope, change);
    if (!to) return;
    this.focusOn = `${to.id}|${to.key ?? ''}`; this.kept(); this.see(to);
    const e = this.book.events.get(to.id), s = this.book.shown(to.id, to.key);
    if (s) this.undoable(change.at !== undefined ? `${say} to ${whenWords(s, { clock: this.clock, today: this.today })}` : say === 'Changed' ? 'Saved' : say);
    if (e && this.tells(e, change, before)) this.ask(e, 'Tell your guests?', 'Your guests still have the event as it was.');
  }
  tells(e, change, before) { const g = Object.keys(e.guests || {}).some((m) => !this.isMe(m)); return g && this.options.send && this.me.length && (!e.by || this.isMe(e.by.mail)) && (!before?.guests || ['at', 'repeat', 'place', 'title', 'guests', 'link'].some((k) => k in change)); }
  added(e) {
    const x = this.book.add(e); this.focusOn = keyOfShown(this.book.shown(x.id)); this.closeForm(true); this.kept(); this.see({ id: x.id, key: null });
    this.undoable(`Added on ${whenWords(this.book.shown(x.id), { clock: this.clock, today: this.today })}`);
    if (this.tells(x, {}, null)) this.ask(x, 'Invite your guests?', 'They don’t know about this event yet.');
  }
  see(at) { const s = this.book.shown(at.id, at.key); if (!s || this.query) return; const d = div(s.a / DAY); if (lastDay(s) < this.view.from || d >= this.view.to) this.go(d); else if (this.view.below) this.pick(d); this.view.see?.(s); }
  async remove(s, near) {
    const e = this.book.events.get(s.id);
    if (!e || this.readonly) return;
    const many = several(e) && !e.part, scope = many ? await this.which('Delete', near || this.view.el.querySelector(`[data-k="${CSS.escape(keyOfShown(s))}"]`) || this.adder) : e.part ? 'one' : 'all';
    if (!scope) return;
    this.layer.closeAll(); this.closeForm(true);
    const told = scope !== 'later' && this.tells(e, { at: 1 }, null); this.book.remove(s.id, s.key, scope); this.kept(); this.undoable(many && scope !== 'one' ? 'Deleted, with its other dates' : 'Deleted');
    if (told) this.ask(e, 'Tell your guests?', 'Your guests don’t know that you have canceled this.', { method: 'CANCEL', date: many && scope === 'one' ? s.key : undefined });
  }
  ask(e, title, text, o = {}) { const box = this.layer.dialog(title, h('p', {}, text), [button('Not now', () => box.close()), button('Write the email', () => { box.close(); this.write(e, o); }, 'solid')], { back: this.root }); }
  /** Opens an email to the guests, if there is a program for that around this one. */
  write(e, { method = 'REQUEST', date } = {}) {
    const me = this.me[0], ics = method === 'CANCEL' ? Calendar.cancel(e, me, undefined, date) : Calendar.invite(e, me), to = Object.entries(e.guests || {}).filter(([m]) => !this.isMe(m)).map(([mail, g]) => ({ mail, ...(g.name && { name: g.name }) })), s = date ? shown(e, date, this.zone) : shown(e, null, this.zone), when = whenWords(s, { clock: this.clock });
    this.options.send({ method, ics, to, subject: `${method === 'CANCEL' ? 'Cancelled: ' : e.seq ? 'Changed: ' : ''}${e.title || 'No title'}, ${when}`, text: [e.title || 'No title', when, e.repeat && !date ? Calendar.ruleWords(e.repeat, facts(e).start, this.first) : '', e.place || '', e.link || ''].filter(Boolean).join('\n'), event: e });
  }
  answer(s, how) {
    const e = this.book.events.get(s.id), who = this.me.find((p) => s.e.guests?.[p.mail]), g = who && { guests: { ...s.e.guests, [who.mail]: { ...s.e.guests[who.mail], answer: how } } };
    this.layer.closeAll(false); this.book.change(s.id, s.key, e.part ? 'one' : 'all', { mine: how, ...g }, 'Answer'); this.kept(); this.undoable({ yes: 'Kept as coming', maybe: 'Kept as maybe', no: 'Kept as not coming' }[how]);
    if (this.options.send && this.me.length && e.by) { const inv = Calendar.invitation(Calendar.writeIcs([this.book.events.get(s.id)], { method: 'REQUEST', mail: true })), me = who || this.me[0]; if (inv) this.options.send({ method: 'REPLY', ics: Calendar.answer(inv, me, how), to: [{ ...e.by }], subject: `${{ yes: 'Coming', maybe: 'Maybe', no: 'Not coming' }[how]}: ${e.title || 'No title'}`, text: '', event: e }); }
  }
  settle(s, field, value, use) { const e = this.book.events.get(s.id), others = s.e.others.filter(([k, v]) => !(k === field && same(v, value))); this.layer.closeAll(); this.book.change(s.id, s.key, e.part || (several(e) && e.changed?.[s.key]?.others) ? 'one' : 'all', { others: others.length ? others : undefined, ...(use && (field === 'when' ? { to: undefined, zone: undefined, toZone: undefined, ...value } : { [field]: value ?? undefined })) }); this.kept(); }
  eventMenu(s, near, inside) {
    const { e } = s, all = this.book.events.get(s.id), mine = !e.by || this.isMe(e.by.mail), ro = this.readonly;
    this.layer.menu(near, [!ro && ['Edit', () => this.edit(s), { icon: 'edit', keys: 'E' }], !ro && ['Make a copy', () => { this.layer.closeAll(); const { id, uid, key, by, mine: m, guests, seq, stamp, others, repeat, changed, skip, also, part, state, lead, link, ...x } = e; this.form(null, { ...x, ...(link && !lead && { link }) }); }, { icon: 'add' }], ['Save as a file', () => { this.layer.closeAll(); this.give(Calendar.writeIcs([all], {}), `${e.title || 'Event'}.ics`); }, { icon: 'down' }], e.guests && mine && ['Invitation as a file', () => { this.layer.closeAll(); this.give(Calendar.invite(all, this.me[0] || e.by || { mail: Object.keys(e.guests)[0] }), `${e.title || 'Invitation'}.ics`); }, { icon: 'people' }], e.guests && mine && this.options.send && this.me.length > 0 && ['Write to the guests', () => { this.layer.closeAll(); this.write(all); }, { icon: 'edit' }], !ro && null, !ro && h('div', { class: 'alcal-menu-colours' }, colours(e.color, (c) => { this.layer.closeAll(); this.book.change(s.id, s.key, 'all', { color: c }, 'Color'); this.kept(); }, 'The color of the calendar')), !ro && null, !ro && ['Delete', () => this.remove(s, near instanceof Element && near.isConnected ? near : undefined), { icon: 'drop', danger: true, keys: MAC ? '⌫' : 'Del' }]], { inside, right: inside });
  }
  undoable(text) { this.layer.toast(text, 'Undo', () => this.undo()); }
  undo() { this.step(this.book.undo(), 'Undone'); }
  redo() { this.step(this.book.redo(), 'Done again'); }
  step(r, word) {
    if (!r) { this.layer.toast(word === 'Undone' ? 'There is nothing to undo' : 'There is nothing to do again'); return; }
    this.panelForm?.renew(); this.kept(); const id = r.ids.find((x) => this.book.events.has(x)), v = this.view; if (id && !this.query && !this.list(v.from, v.to).some((s) => r.ids.includes(s.id))) this.see({ id, key: null });
    this.layer.toast(r.left ? 'Somebody else has changed this since, so some of it was left as it is' : `${word}: ${r.say[0].toLowerCase()}${r.say.slice(1)}`);
  }
  nudge(s, e) {
    const grow = e.shiftKey, by = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[e.key], up = e.key === 'ArrowUp' || e.key === 'ArrowDown', hours = this.view instanceof Days, d = up ? (above(s) ? (hours ? 0 : 7 * DAY) : hours ? 15 : 7 * DAY) : DAY, a = grow ? s.a : s.a + by * d, b = s.b + by * d;
    if (!d || b - a < (s.day ? DAY : 15)) return;
    const next = { day: s.day, a, b }; this.view.trial(next, s); this.dropped(s, next, e.target);
  }
  /** After every change: draws it and writes it down soon. */
  kept() { if (!document.activeElement || document.activeElement === document.body) this.root.focus({ preventScroll: true }); this.clockNow(); this.refresh(); this.sideDraw(true); this.save(); }

  /** For the back button of a phone. Says if there was something to close. */
  goBack() {
    const top = this.layer.open.at(-1), c = this.root.classList;
    if (this.stopDrag) this.stopDrag();
    else if (top) top.close();
    else if (this.panelForm) this.panelForm.leave();
    else if (c.contains('alcal-side-open')) this.sideShow(false);
    else if (this.query || this.root.contains(document.activeElement) && document.activeElement === this.find) { this.find.value = ''; this.search(''); this.root.focus({ preventScroll: true }); }
    else return false;
    return true;
  }

  // ---- keys
  keys(e) {
    const t = e.target, typing = t.matches?.('input:not([type=checkbox]), textarea, select'), k = e.key, ctrl = e.ctrlKey || e.metaKey, inLayer = this.layer.el.contains(t), low = k.toLowerCase(), done = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Escape' && this.stopDrag) { done(); this.stopDrag(); return; }
    if (ctrl && !e.altKey) {
      if ((low === 'z' || low === 'y') && !typing && !this.layer.open.some((x) => x.modal)) { done(); this.layer.closeAll(); if (low === 'y' || e.shiftKey) this.redo(); else this.undo(); } else if (low === 'p') { done(); this.print(); } else if (low === 'f' && !this.layer.busy) { done(); this.find.focus(); this.find.select(); }
      return;
    }
    if (typing) return;
    if (inLayer) { const [p, s] = this.cardOf || []; if (p && this.layer.open.at(-1) === p && !this.readonly) { if (low === 'e') { done(); this.edit(s); } else if (k === 'Delete' || k === 'Backspace') { done(); this.remove(s, p.box); } } return; }
    if (this.panel.contains(t)) return;
    const s = t.closest?.('.alcal-ev')?.shown, arrow = k.startsWith('Arrow');
    if (arrow && e.altKey && s && !this.readonly) { done(); this.nudge(s, e); return; }
    if (e.altKey) return;
    if (t.closest?.('[role=radiogroup]') && arrow) { done(); const l = [...this.modes.children], i = l.indexOf(document.activeElement); l[mod(i + (k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 1), l.length)].click(); this.modes.querySelector('[tabindex="0"]').focus(); return; }
    if (arrow && (t === this.root || this.view.el.contains(t))) {
      done();
      if (this.view instanceof List || this.view instanceof Found) { const l = [...this.view.el.querySelectorAll('.alcal-ev')], i = l.indexOf(t), n = l[i < 0 ? 0 : Math.max(0, Math.min(l.length - 1, i + (k === 'ArrowUp' || k === 'ArrowLeft' ? -1 : 1)))]; n?.focus({ preventScroll: true }); n?.scrollIntoView({ block: 'nearest' }); } else this.moveSlot(k, s);
      return;
    }
    if (k === 'Enter' && this.slot && !s && (t === this.root || this.view.el.contains(t))) { done(); const { day, min } = this.slot, a = day * DAY + (min || 0); this.compose(min === null ? { day: true, a, b: a + DAY } : { a, b: a + this.long }); return; }
    if ((k === 'Delete' || k === 'Backspace') && s) { done(); this.remove(s, t); return; }
    if (k === 'Escape') { if (this.slot) { done(); this.clearSlot(); } else if (this.query) { done(); this.find.value = ''; this.search(''); } else if (this.root.classList.contains('alcal-side-open')) { done(); this.sideShow(false); } return; }
    if (k === 'PageUp' || k === 'PageDown') { done(); this.turn(k === 'PageUp' ? -1 : 1); return; }
    const m = MODES.findIndex(([, , x], i) => x === low || String(i + 1) === k), act = m >= 0 ? () => this.setMode(MODES[m][0]) : { c: () => this.quick(), n: () => this.turn(1), j: () => this.turn(1), p: () => this.turn(-1), k: () => this.turn(-1), t: () => this.toToday(), g: () => this.jump(this.title), '/': () => { this.find.focus(); this.find.select(); }, e: s && (() => this.edit(s)), '?': () => this.keysHelp() }[k === '?' ? k : low];
    if (act) { done(); act(); }
  }
  keysHelp() {
    const L = [['New event', 'C'], ['Today', 'T'], ['Later, earlier', 'N and P'], ['Day, week, month, list', 'D, W, M, A'], ['Go to a day', 'G'], ['Search', '/'], ['Choose a place', 'Arrow keys, then Enter'], ['Go through the events', 'Tab'], ['Edit, delete', 'E, Del'], ['Move an event', K('Alt+arrow keys')], ['Make it longer or shorter', K('Alt+Shift+arrow keys')], ['Undo, redo', `${K('Ctrl+Z')}, ${K('Ctrl+Shift+Z')}`]];
    const box = this.layer.dialog('Keys', h('dl', { class: 'alcal-keys' }, L.map(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])), [button('Done', () => box.close(), 'solid')]);
  }

  // ---- the side
  /** On a wide element the side stands beside the days, and otherwise it slides over them. */
  sideShow(on, quiet) {
    const over = this.wide < 1040, c = this.root.classList; on ??= over ? !c.contains('alcal-side-open') : c.contains('alcal-side-shut');
    if (over) { c.toggle('alcal-side-open', on); if (on && !quiet) this.side.querySelector('button')?.focus({ preventScroll: true }); } else { c.remove('alcal-side-open'); if (!quiet) { c.toggle('alcal-side-shut', !on); this.view.draw(); } }
  }
  sideDraw(soft) {
    const b = this.book, cals = b.calsInOrder(), on = this.side.contains(document.activeElement) ? document.activeElement.dataset.cal : null;
    if (!soft || !this.small) { this.small = new SmallMonth(this.day, { first: () => this.first, today: () => this.today, weeks: () => b.head.weeks, lit: (d) => this.view && (this.mode === 'week' || this.mode === 'day') && !this.query && d >= this.view.from && d < this.view.to, has: (x, y) => { const s = new Set(); for (const z of this.list(x, y)) for (let d = Math.max(x, div(z.a / DAY)); d <= Math.min(y - 1, lastDay(z)); d++) s.add(d); return s; }, pick: (d) => { this.go(d); if (this.wide < 1040) this.sideShow(false); } }); }
    const list = h('div', { class: 'alcal-cals' }, h('header', {}, h('span', {}, 'Calendars'), !this.readonly && round('add', 'Add a calendar', (e) => this.menu2(e.currentTarget))), cals.map((c) => {
      const box = h('button', { type: 'button', role: 'checkbox', 'aria-checked': String(!c.off), 'data-cal': c.cal, class: 'alcal-cal', onclick: () => this.toggleCal(c.cal) }, h('i', {}, mark('check')), h('span', {}, c.name || 'No name')); box.style.setProperty('--c', ink(c.color));
      return h('div', { class: 'alcal-calrow' }, box, round('more', `More for ${c.name || 'this calendar'}`, (e) => this.calMenu(c, e.currentTarget)));
    }));
    this.side.replaceChildren(this.small.el, list);
    if (on) this.side.querySelector(`[data-cal="${CSS.escape(on)}"]`)?.focus();
  }
  toggleCal(id) { const c = this.book.cals.get(id); this.book.setCal(id, { off: c.off ? undefined : true }, { quiet: true }); this.kept(); }
  menu2(near) { this.layer.menu(near, [['New calendar', () => this.calDialog(null), { icon: 'calendar' }], ['Take in a file', () => this.pickFile(), { icon: 'add' }]], { right: true }); }
  calMenu(c, near) {
    const others = this.book.calsInOrder().filter((x) => x.cal !== c.cal), ro = this.readonly;
    this.layer.menu(near, [!ro && h('div', { class: 'alcal-menu-colours' }, colours(c.color, (x) => { this.layer.closeAll(); this.book.setCal(c.cal, { color: x }); this.kept(); })), !ro && null, !ro && ['Change', () => this.calDialog(c), { icon: 'edit' }], others.length > 0 && ['Show only this one', () => { this.book.run('', this.book.calsInOrder().filter((x) => !!x.off !== (x.cal !== c.cal)).map((x) => ['cals', x.cal, Calendar.cleanCal({ ...x, off: x.cal !== c.cal || undefined })]), { quiet: true }); this.kept(); }, { icon: 'eye' }], others.some((x) => x.off) && ['Show all', () => { this.book.run('', this.book.calsInOrder().filter((x) => x.off).map((x) => ['cals', x.cal, Calendar.cleanCal({ ...x, off: undefined })]), { quiet: true }); this.kept(); }, { icon: 'eye' }], ['Save as a file', () => this.give(Calendar.calendarIcs(this.book.data, c), `${c.name || 'Calendar'}.ics`), { icon: 'down' }], others.length > 0 && !ro && null, others.length > 0 && !ro && ['Delete', () => this.calDelete(c), { icon: 'drop', danger: true }]], { right: true });
  }
  calDelete(c) { const n = Calendar.eventsIn(this.book.data, c.cal).length, go = () => { this.book.removeCal(c.cal); this.kept(); this.undoable(`${c.name || 'The calendar'} is deleted`); }; if (!n) { go(); return; } const box = this.layer.dialog(`Delete ${c.name || 'this calendar'}?`, h('p', {}, `${plural(n, 'event')} in it ${n === 1 ? 'goes' : 'go'} with it. You can still undo this while the calendar is open.`), [button('Keep it', () => box.close()), button('Delete', () => { box.close(); go(); }, 'solid danger')]); }
  calDialog(c) {
    const used = new Set(this.book.calsInOrder().map((x) => x.color)); let color = c?.color || Calendar.COLOURS.find((x) => !used.has(x)) || 'blue';
    const name = h('input', { class: 'alcal-field', 'aria-label': 'Name', placeholder: 'Name', maxlength: '200', value: c?.name || '' }), keep = () => { const n = name.value.trim(); if (!n) { name.focus(); return; } box.close(); this.book.setCal(c?.cal || tag(8), { name: n, color, ...(usual?.querySelector('input').checked && {}) }); if (usual?.querySelector('input').checked && c) this.book.setHead({ home: c.cal }); this.kept(); };
    const usual = c && this.book.cals.size > 1 && this.book.home !== c.cal ? tick('New events go here', false, () => {}) : null;
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); keep(); } });
    const box = this.layer.dialog(c ? 'Calendar' : 'New calendar', h('div', { class: 'alcal-fields' }, name, colours(color, (x) => { color = x; }), usual), [button('Cancel', () => box.close()), button(c ? 'Save' : 'Add', keep, 'solid')]);
  }

  // ---- the menu, settings and files
  menu(near) {
    const b = this.book, ro = this.readonly;
    this.layer.menu(near, [!ro && ['Undo', () => this.undo(), { icon: 'undo', keys: K('Ctrl+Z'), off: !b.undos.length }], !ro && ['Redo', () => this.redo(), { icon: 'redo', keys: K('Ctrl+Shift+Z'), off: !b.redos.length }], null, !ro && ['Take in a file', () => this.pickFile(), { icon: 'add' }], ['Save all as files', () => this.giveAll(), { icon: 'down' }], ['Print', () => this.print(), { icon: 'notes', keys: K('Ctrl+P') }], null, !ro && ['Settings', () => this.settings(), { icon: 'gear' }], typeof Servers !== 'undefined' && Servers.entry('Have it on my other computers', 'others') || false, !touch() && ['Keys', () => this.keysHelp(), { icon: 'more', keys: '?' }]], { right: true });
  }
  give(data, name) { const a = h('a', { href: URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: 'text/calendar' })), download: name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').slice(0, 150) }); this.root.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  async giveAll() { const l = this.book.calsInOrder(); if (l.length === 1) this.give(Calendar.calendarIcs(this.book.data, l[0]), `${l[0].name || 'Calendar'}.ics`); else this.give(await Calendar.exports.zip(this.book.bytes(), this.file.name || 'Calendars'), `${this.file.name || 'Calendars'}.zip`); }
  pickFile() { const p = h('input', { type: 'file', accept: '.ics,.ical,.zip', multiple: true, hidden: true }); this.root.append(p); p.addEventListener('change', () => { const f = [...p.files]; p.remove(); if (f.length) this.importing(f); }); p.addEventListener('cancel', () => p.remove()); p.click(); }
  /** Shows what is in the files first, and asks where it should go. */
  async importing(files) {
    const calendars = [], left = [], bad = [];
    for (const f of files) try { if (f.size > 200e6) throw new Error('It is too large.'); const r = await Calendar.readFiles(new Uint8Array(await f.arrayBuffer()), f.name); for (const c of r.calendars) calendars.push({ ...c, name: c.name || f.name.replace(/\.\w+$/, '') }); left.push(...r.left); } catch (e) { bad.push(`${f.name} can’t be read. ${e.message || ''}`); }
    if (this.gone) return;
    const n = calendars.reduce((a, c) => a + c.events.length, 0), note = [...bad, ...left];
    if (!n) { const box = this.layer.dialog('Nothing to take in', h('div', {}, h('p', {}, bad.length ? '' : 'There are no events in this file.'), this.notes(note)), [button('Done', () => box.close(), 'solid')]); return; }
    const say = calendars.length === 1 ? `${plural(n, 'event')} in ${calendars[0].name}.` : `${plural(n, 'event')} in ${plural(calendars.length, 'calendar')}, ${Calendar.listWords(calendars.slice(0, 6).map((c) => c.name))}${calendars.length > 6 ? ' and more' : ''}.`;
    let into = ''; const where = choice([['', calendars.length === 1 ? 'A new calendar' : 'New calendars'], ...this.book.calsInOrder().map((c) => [c.cal, c.name || 'No name'])], '', 'Where they go', (v) => { into = v; });
    const box = this.layer.dialog('Take in these events?', h('div', { class: 'alcal-fields' }, h('p', {}, say), h('label', { class: 'alcal-labelled' }, h('span', {}, 'They go into'), where), this.notes(note)), [button('Cancel', () => box.close()), button('Take in', () => {
      box.close(); const r = Calendar.takeIn(this.book.data, calendars, { ...(into && { into }), me: this.me }), list = [];
      for (const k of ['cals', 'events']) for (const [id, x] of r.data[k]) if (this.book[k].get(id) !== x) list.push([k, id, x]);
      this.book.run('Events taken in', list); this.kept();
      const parts = [r.added && `${plural(r.added, 'event')} came in.`, r.changed && `${plural(r.changed, 'event')} ${r.changed === 1 ? 'was' : 'were'} there already and ${r.changed === 1 ? 'is' : 'are'} newer now.`, r.same && `${plural(r.same, 'event')} ${r.same === 1 ? 'was' : 'were'} there already, just the same.`].filter(Boolean).join(' ') || 'Nothing has changed.';
      const end = this.layer.dialog('Done', h('div', {}, h('p', {}, parts), this.notes(note)), [list.length > 0 && button('Undo', () => { end.close(); this.undo(); }), button('Done', () => end.close(), 'solid')].filter(Boolean));
    }, 'solid')]);
  }
  notes(l) { return l.length ? h('ul', { class: 'alcal-left-out' }, l.slice(0, 40).map((x) => h('li', {}, x)), l.length > 40 && h('li', {}, `And ${l.length - 40} more.`)) : null; }
  settings() {
    const d = this.book.head, put = (c) => { const v = this.first, z = this.zone; this.book.setHead(c); this.clockNow(); this.kept(); if (this.first !== v || this.zone !== z) { this.show(); this.sideDraw(); } }, row = (t, ...f) => h('div', { class: 'alcal-labelled' }, h('span', {}, t), h('div', {}, f)), body = h('div', { class: 'alcal-fields alcal-settings' });
    const draw = () => {
      const x = this.book.head, work = x.work || null, days = x.days || [1, 2, 3, 4, 5];
      body.replaceChildren(
        row('The week begins on', choice([['', `${NAMES[habits.first]}, as usual here`], ...[1, 0, 6].map((n) => [n, NAMES[n]])], x.first ?? '', 'The week begins on', (v) => put({ first: v === '' ? undefined : +v }))),
        row('Clock', choice([['', `${clock(870, habits.clock)}, as usual here`], [24, '14:30'], [12, '2:30 pm']], x.clock ?? '', 'Clock', (v) => put({ clock: v === '' ? undefined : +v }))),
        row('A new event takes', choice([15, 20, 25, 30, 45, 50, 60, 90, 120].map((n) => [n, long(n)]), this.long, 'A new event takes', (v) => put({ long: +v === 60 ? undefined : +v }))),
        row('Reminder for new events', choice([['', 'None'], ...REMIND.slice(0, 8).map((m) => [m, remindWords(m, false, this.clock)])], x.remind?.[0] ?? '', 'Reminder for new events', (v) => put({ remind: v === '' ? undefined : [+v] }))),
        row('Time zone', zoneField(this, x.zone, 'Time zone', (z) => put({ zone: z }), touch() ? 'The one of this device' : 'The one of this computer')),
        row('A second time zone', zoneField(this, x.beside, 'A second time zone', (z) => put({ beside: z }), 'None')),
        row('', tick('Show the numbers of the weeks', x.weeks, (v) => put({ weeks: v || undefined }))),
        row('', tick('Show when you work', work, (v) => { put({ work: v ? [540, 1020] : undefined }); draw(); })),
        ...(work ? [row('From', h('div', { class: 'alcal-inline' }, timeField(this, work[0], 'Work begins at', (m) => { const w = this.book.head.work; put({ work: [m, Math.max(m + 15, w[1])] }); draw(); }).el, 'to', timeField(this, work[1] % DAY, 'Work ends at', (m) => { const w = this.book.head.work; put({ work: [Math.min(w[0], (m || DAY) - 15), m || DAY] }); draw(); }).el)), row('On', h('div', { class: 'alcal-weekdays', role: 'group', 'aria-label': 'Days on which you work' }, Array.from({ length: 7 }, (_, i) => { const w = (this.first + i) % 7; return h('button', { type: 'button', 'aria-pressed': String(days.includes(w)), 'aria-label': NAMES[w], onclick: (e) => { const l = this.book.head.days || [1, 2, 3, 4, 5], n = l.includes(w) ? l.filter((y) => y !== w) : [...l, w].sort(); put({ days: n }); e.currentTarget.setAttribute('aria-pressed', String(n.includes(w))); } }, NAMES[w].slice(0, 2)); })))] : []),
        ...('Notification' in globalThis && isSecureContext && Notification.permission !== 'denied' ? [row('', tick('Reminders also outside of this window', own.read().outside && Notification.permission === 'granted', (v) => this.outside(v, draw)))] : []),
        h('p', { class: 'alcal-hint' }, 'You are reminded while a calendar is open. When none is open, nothing can remind you.'));
    };
    draw(); void d;
    const box = this.layer.dialog('Settings', body, [button('Done', () => box.close(), 'solid')]);
  }
  /** Asks the browser, and tries it at once. If it doesn't work here, that is said and not kept. */
  async outside(on, draw) {
    if (!on) { own.write({ outside: false }); return; }
    let ok = false; try { ok = await Notification.requestPermission() === 'granted'; if (ok) new Notification('Reminders come here', { body: 'As long as a calendar is open.' }); } catch { ok = false; }
    if (this.gone) return; own.write({ outside: ok }); if (!ok) this.layer.toast('This browser doesn’t show reminders outside of its window'); draw();
  }

  // ---- reminders
  minute() {
    const m = this.nowWall, day = this.today; this.clockNow();
    if (this.nowWall === m) return;
    if (this.today !== day) { if (this.day === day && !this.panelForm) this.day = this.today; if (!this.stopDrag) { if (this.today >= this.view.to && !this.layer.busy && !this.panelForm) this.show(); else this.refresh({ glide: false }); } this.small?.draw(); } else this.view.tick();
    this.ring();
  }
  ring(first) {
    const from = this.bellFrom, to = this.now + 1 / 60; if (to <= from) return; this.bellFrom = to;
    const away = own.read().away || [], out = own.read().outside;
    for (const [at, s, m] of this.book.due(from, to)) {
      const k = `${keyOfShown(s)}@${Math.round(at)}`;
      if (away.includes(k) || (first && s.from <= this.now) || this.bells.has(k)) continue;
      this.bell(k, s, m);
      if (out && !first && document.hidden) try { new Notification(s.e.title || 'No title', { body: whenWords(s, { clock: this.clock, today: this.today }), tag: k }); } catch { /* the card is there */ }
    }
  }
  bell(k, s) {
    const away = () => { el.remove(); this.bells.delete(k); }, close = () => { own.write({ away: [...(own.read().away || []), k].slice(-60) }); away(); }, dot = h('i', { class: 'alcal-dot' }); dot.style.setProperty('--c', ink(s.e.color || this.book.calOf(s.e)?.color));
    const el = h('div', { class: 'alcal-bell' }, mark('bell'), h('div', {}, h('strong', {}, s.e.title || 'No title'), h('span', {}, whenWords(s, { clock: this.clock, today: this.today })), s.e.place && h('span', {}, s.e.place)), h('div', { class: 'actions' }, button('In 5 minutes', () => { away(); const t = setTimeout(() => { this.laters.delete(t); if (!this.gone) this.bell(k, s); }, 5 * MS); (this.laters ??= new Set()).add(t); }), button('Put away', close, 'quiet edge')));
    this.bells.set(k, el); this.ringer.append(el);
    if (!still()) el.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
  }

  // ---- keeping the file
  save() {
    if (this.readonly) return;
    this.unsavedBook = true; clearTimeout(this.wait); this.since ??= performance.now();
    const been = performance.now() - this.since, pause = this.file.pause || 0;
    this.wait = setTimeout(() => this.flush(), been > Math.max(2500, pause) ? 0 : Math.max(500, pause - been));
  }
  async flush() {
    clearTimeout(this.wait);
    if (this.saving) { await this.saving; return this.flush(); }
    if (!this.unsavedBook || this.readonly) return;
    this.unsavedBook = false; this.since = undefined; const data = this.book.data, bytes = this.book.toSave();
    this.saving = (async () => { try { await this.file.save(bytes); this.base = bytes; this.failed = false; } catch { this.unsavedBook = true; if (!this.failed && !this.gone) this.layer.toast('This couldn’t be saved. It is tried again'); this.failed = true; void data; clearTimeout(this.wait); if (!this.gone) this.wait = setTimeout(() => this.flush(), 5000); } })();
    await this.saving; this.saving = null;
  }
  /** Writes down everything at once, also what is only in the form so far. The form stays open. */
  async saveAll() { if (this.panelForm && !this.readonly && this.panelForm.commit()) { this.save(); this.view.draw(); this.panelForm.show(); this.panelForm.head(); } await this.flush(); }
  get unsaved() { return !this.readonly && (this.unsavedBook || !!this.saving || !!this.panelForm?.dirty); }
  /** Somebody else has saved this file. Both are put together, and what somebody is just typing stays. */
  async take(bytes) {
    if (this.saving) await this.saving;
    while (this.stopDrag) await new Promise((r) => setTimeout(r, 100));
    if (this.gone) return;
    const r = this.book.take(bytes); this.base = bytes;
    if (r.ahead) this.save(); else { this.unsavedBook = false; clearTimeout(this.wait); }
    if (r.changed) { this.clockNow(); this.panelForm?.renew(); this.refresh(); this.sideDraw(true); }
  }
  async close() {
    if (this.gone) return;
    if (!this.dead) { await this.saveAll(); if (this.unsaved) throw new Error('This couldn’t be saved, so it is still open.'); }
    this.end();
  }
  end() {
    this.gone = true; clearInterval(this.timer); clearTimeout(this.wait); cancelAnimationFrame(this.sized); for (const t of this.laters || []) clearTimeout(t);
    this.stopDrag?.(); this.watch?.disconnect(); this.layer?.end(); this.printed?.(); this.root.remove();
  }

  // ---- on paper
  print() {
    this.printed?.(); this.layer.closeAll();
    const v = this.view, how = this.clock, week = v instanceof Days, line = (s, d) => { const p = h('p', { class: s.e.state === 'cancelled' ? 'alcal-struck' : null }, h('i'), !week && !s.day && div(s.a / DAY) === d ? h('b', {}, clock(mod(s.a, DAY), how, true), ' ') : null, s.e.title || 'No title'); const c = s.e.color || this.book.calOf(s.e)?.color || 'green'; p.firstChild.style.background = Calendar.HEX[c] || c; return p; };
    const on = (d) => this.list(d, d + 1), table = v instanceof Month || (v instanceof Days && v.count > 1);
    let body;
    if (table) { const n = v.count || 7, w = v instanceof Month ? v.n : 1; body = h('table', { class: w > 1 ? 'alcal-p-month' : 'alcal-p-week' }, h('thead', {}, h('tr', {}, Array.from({ length: n }, (_, i) => h('th', {}, dayWords(v.from + i, { weekday: 'long', ...(w === 1 && { day: 'numeric', month: 'short' }) }))))), h('tbody', {}, Array.from({ length: w }, (_, k) => h('tr', {}, Array.from({ length: n }, (_, i) => { const d = v.from + k * 7 + i; return h('td', { class: w > 1 && dateOf(d)[1] !== v.month ? 'alcal-out' : null }, w > 1 && h('strong', {}, String(dateOf(d)[2])), on(d).map((s) => { const p = line(s, d); if (w === 1 && !above(s)) p.append(h('small', {}, `${clocks(mod(s.a, DAY), mod(s.b, DAY), how)}${s.e.place ? `, ${s.e.place}` : ''}`)); return p; })); }))))); } else {
      const days = v instanceof Found ? null : Array.from({ length: Math.min(400, v.to - v.from) }, (_, i) => v.from + i), item = (s, d) => h('tr', {}, h('td', {}, s.day || d === undefined && s.day ? 'All day' : clocks(mod(s.a, DAY), mod(s.b, DAY), how)), h('td', {}, h('b', {}, s.e.title || 'No title'), s.e.place && h('small', {}, s.e.place), s.e.notes && h('small', {}, Calendar.plainNotes(s.e.notes).slice(0, v.count === 1 ? 2000 : 400))));
      body = h('div', { class: 'alcal-p-list' }, days ? days.map((d) => [d, on(d)]).filter(([, l]) => l.length).map(([d, l]) => h('section', {}, h('h2', {}, dayWords(d, Calendar.LONG)), h('table', {}, h('tbody', {}, l.map((s) => item(s, d)))))) : h('table', {}, h('tbody', {}, this.book.search(this.query, this.now).map((s) => h('tr', {}, h('td', {}, whenWords(s, { clock: how })), h('td', {}, h('b', {}, s.e.title || 'No title'), s.e.place && h('small', {}, s.e.place)))))));
    }
    // Only while it prints, and gone right after, as the page around belongs to somebody else.
    const paper = h('div', { class: 'alcal-paper' }, h('h1', {}, this.query ? `Search for ${this.query}` : this.title.textContent), body), css = new CSSStyleSheet();
    css.replaceSync(`@page { size: ${table ? 'landscape' : 'portrait'}; margin: 12mm; } @media screen { .alcal-paper { display: none; } } @media print { body > :not(.alcal-paper) { display: none !important; } html, body { height: auto !important; overflow: visible !important; background: #fff !important; } }`);
    document.body.append(paper); document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
    this.printed = () => { this.printed = null; paper.remove(); document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== css); removeEventListener('afterprint', this.printedNow); };
    this.printedNow = () => this.printed?.(); addEventListener('afterprint', this.printedNow);
    globalThis.print();
  }
}

/** Shows a file in `element`. `file` and `options` are what docs/PROGRAMS.md and docs/CALENDAR.md describe. */
Calendar.open = function open(element, file, options) {
  const a = new App(element, file, options), ready = a.start();
  const open = {
    ready,
    async changed(bytes) { await ready; if (!a.dead && !a.gone) await a.take(bytes); },
    async close() { await ready; await a.close(); },
    save: () => (a.dead || a.gone || !a.book ? undefined : a.saveAll()),
    get unsaved() { return !a.dead && !a.gone && !!a.book && a.unsaved; },
    /** The file as it is on the screen, for the draft. It isn't saved with that. */
    bytes: () => (a.dead || a.gone || a.readonly || !a.book ? null : a.book.asSaved()),
    /** Goes to an event and opens it. */
    async show(uid) { await ready; if (a.dead || a.gone) return false; const e = a.book.find(uid); if (!e) return false; const s = Calendar.nextDate(e, a.now, a.zone) || Calendar.lastDate(e, a.now, a.zone) || a.book.shown(e.id); a.go(div(s.a / DAY)); a.settleDown?.(); a.view.see?.(s); const el = a.view.el.querySelector(`[data-k="${CSS.escape(keyOfShown(s))}"]`); a.card(s, el || a.title); return true; },
    async goTo(ms) { await ready; if (!a.dead && !a.gone) a.go(div(toWall(a.zone, ms / MS) / DAY)); },
    back: () => !a.dead && !a.gone && !!a.layer && a.goBack(),
    app: a, // for the tests
  };
  if (options?.show) ready.then(() => open.show(options.show)).catch(() => {});
  return open;
};
void track; void weekNumber; void weekday; void dayOf;
})();
