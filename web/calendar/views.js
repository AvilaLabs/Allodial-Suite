// The four ways to look at a calendar: a month, a few days with their hours, one day, and a list. Each draws a range of days into its own element and says
// which day and minute is under the pointer. Changes are made by calendar.js.
'use strict';

(() => {
const { DAY, dayOf, dateOf, daysIn, weekday, weekStart, weekNumber, dayWords, clock, clocks, NAMES, columns, rows, mod, toWall, toUtc } = Calendar;
const { ink, mark, still, EASE } = Calendar.ui;
const div = Math.floor, SNAP = 15, pc = (n) => `${(n * 100).toFixed(4)}%`;
/** Appends what is there, and leaves out what isn't. */
const put = (el, ...kids) => el.append(...kids.filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
const keyOfShown = (s) => `${s.id}|${s.key ?? ''}`;
/** Whether something lies above the hours, because it is for whole days or longer than one. */
const above = (s) => s.day || s.b - s.a >= DAY;
const lastDay = (s) => (s.b > s.a ? Math.ceil(s.b / DAY) - 1 : div(s.a / DAY));

/** One event as a button. `kind` is block, bar, line or row. */
function eventButton(app, s, kind, more = {}) {
  const { e } = s, cal = app.book.calOf(e), how = app.clock, untitled = !e.title, name = e.title || 'No title', cls = ['alcal-ev', `alcal-${kind}`];
  if (e.state === 'cancelled' || e.mine === 'no') cls.push('alcal-off');
  if (e.mine === 'open' || e.mine === 'maybe' || e.state === 'maybe') cls.push('alcal-unsure');
  if (s.to <= app.now) cls.push('alcal-past');
  if (untitled) cls.push('alcal-untitled');
  if (app.lit === keyOfShown(s)) cls.push('alcal-open');
  if (more.before) cls.push('alcal-before'); if (more.after) cls.push('alcal-after');
  const from = div(s.a / DAY), to = lastDay(s), say = [name, s.day ? 'all day' : clocks(mod(s.a, DAY), mod(s.b, DAY), how), from === to ? dayWords(from, Calendar.LONG) : `${dayWords(from, Calendar.LONG)} to ${dayWords(to, Calendar.LONG)}`, e.place, cal?.name, app.book.events.get(s.id)?.repeat && 'repeats', e.state === 'cancelled' && 'cancelled', e.mine === 'open' && 'not answered yet'].filter(Boolean).join(', ');
  const b = h('button', { type: 'button', class: cls.join(' '), 'data-k': keyOfShown(s), 'aria-label': say, title: kind === 'row' ? null : name + (s.day ? '' : `\n${clocks(mod(s.a, DAY), mod(s.b, DAY), how)}`) });
  b.style.setProperty('--c', ink(e.color || cal?.color)); b.shown = s;
  return b;
}

/** Follows a pointer. With a mouse it is a drag after a few pixels, with a finger after holding still for a moment. */
function track(app, el, e, o) {
  const touch = e.pointerType === 'touch', x0 = e.clientX, y0 = e.clientY;
  let on = false, swipe = false, inside = false, x = x0, y = y0, frame = 0, hold = 0;
  const begin = () => { if (!o.start || o.start() === false) { end(false); return; } on = true; app.root.classList.add('alcal-dragging'); try { el.setPointerCapture(e.pointerId); } catch { /* it is gone already */ } if (touch && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(12); o.move(x, y); frame = requestAnimationFrame(roll); };
  /** Near the edge of what scrolls, it scrolls along, but not when it has only just come in over that edge. */
  const roll = () => {
    const s = o.scroll;
    if (s) { const r = s.getBoundingClientRect(), by = y < r.top + 30 ? y - r.top - 30 : y > r.bottom - 30 ? y - r.bottom + 30 : 0; inside ||= !by; if (by && inside && o.rolls?.(x, y) !== false) { const was = s.scrollTop; s.scrollTop += Math.max(-14, Math.min(14, by / 3)); if (s.scrollTop !== was) o.move(x, y); } }
    frame = requestAnimationFrame(roll);
  };
  const move = (m) => {
    if (m.pointerId !== e.pointerId) return;
    x = m.clientX; y = m.clientY;
    if (on) { o.move(x, y); return; }
    const dx = x - x0, dy = y - y0;
    if (swipe) { o.swipe(dx, false); return; }
    if (touch) { if (Math.hypot(dx, dy) > 9) { clearTimeout(hold); if (o.swipe && Math.abs(dx) > Math.abs(dy) * 1.4) { swipe = true; try { el.setPointerCapture(e.pointerId); } catch { /* gone */ } } else end(false); } } else if (Math.hypot(dx, dy) > 4) begin();
  };
  const end = (kept) => {
    clearTimeout(hold); cancelAnimationFrame(frame);
    for (const [t, f] of L) el.removeEventListener(t, f);
    app.stopDrag = null; app.root.classList.remove('alcal-dragging');
    if (on || swipe) { app.dragged = true; setTimeout(() => { app.dragged = false; }, 0); }
    if (swipe) o.swipe(kept ? x - x0 : 0, true); else if (on) (kept ? o.drop(x, y) : o.cancel?.());
    on = swipe = false;
  };
  const up = (m) => { if (m.pointerId === e.pointerId) end(true); }, cancel = (m) => { if (m.pointerId === e.pointerId) end(false); }, hush = (m) => { if (on || swipe) m.preventDefault(); };
  const L = [['pointermove', move], ['pointerup', up], ['pointercancel', cancel]];
  for (const [t, f] of L) el.addEventListener(t, f);
  el.addEventListener('touchmove', hush, { passive: false }); L.push(['touchmove', hush]);
  if (touch) hold = setTimeout(begin, 380);
  app.stopDrag = () => end(false);
}

class View {
  constructor(app, kind) { this.app = app; this.el = h('div', { class: `alcal-pane alcal-${kind}` }); this.el.addEventListener('click', (e) => this.click(e)); this.el.addEventListener('dblclick', (e) => { const b = e.target.closest('.alcal-ev'); if (b?.shown) app.edit(b.shown); }); this.el.addEventListener('pointerdown', (e) => this.down(e)); this.el.addEventListener('contextmenu', (e) => { const b = e.target.closest('.alcal-ev'); if (b?.shown) { e.preventDefault(); if (!app.dragged && e.pointerType !== 'touch') app.eventMenu(b.shown, { x: e.clientX, y: e.clientY }); } }); }
  click(e) {
    const { app } = this;
    if (app.dragged) return;
    const b = e.target.closest('.alcal-ev'), d = e.target.closest('[data-go]'), m = e.target.closest('[data-more]');
    if (b?.shown) { app.card(b.shown, b); return; }
    if (d) { app.go(+d.dataset.go, 'day', d); return; }
    if (m) { this.more(+m.dataset.more, m); return; }
    if (app.layer.ate === this.pressed) return; // it only closed something
    const at = this.hit(e.clientX, e.clientY);
    if (at && !e.target.closest('button, a, input')) this.tapped(at, e);
  }
  tapped() {} hit() { return null; } trial() {} showSlot() {} tick() {} end() {}
  /** What the pointer does with an event or with an empty place. `swipe` turns to the next or the last days. */
  down(e) {
    if (e.button || !e.isPrimary) return;
    this.pressed = e;
    const { app } = this, b = e.target.closest('.alcal-ev'), edge = e.target.dataset?.edge, swipe = (dx, done) => app.swipe(dx, done);
    if (app.dragged || app.stopDrag) return;
    if (b?.shown && !app.readonly) {
      const s = b.shown, at = this.hit(e.clientX, e.clientY);
      let next = null;
      track(app, this.el, e, { swipe, scroll: this.scroll, rolls: (x, y) => this.rolls(x, y),
        start: () => { if (!at) return false; app.layer.closeAll(); for (const x of this.el.querySelectorAll('.alcal-ev')) if (x.dataset.k === b.dataset.k) x.classList.add('alcal-lifted'); },
        move: (x, y) => { const to = this.hit(x, y, true); if (!to) return; next = edge ? stretched(s, edge, to) : moved(app, s, at, to); this.trial(next, s); },
        drop: () => app.dropped(s, next, b), cancel: () => { this.trial(null); this.draw(); } });
    } else if (!e.target.closest('button, a, input') && !app.readonly && this.makes) {
      const at = this.hit(e.clientX, e.clientY);
      if (!at) { return; }
      let next = null;
      track(app, this.el, e, { swipe, scroll: this.scroll, rolls: (x, y) => this.rolls(x, y),
        start: () => { app.layer.closeAll(); app.clearSlot(); },
        move: (x, y) => { const to = this.hit(x, y, true); if (!to) return; next = at.min === null || to.min === null ? { day: true, a: Math.min(at.day, to.day) * DAY, b: (Math.max(at.day, to.day) + 1) * DAY } : drawn(at, to); this.trial(next); },
        drop: () => { if (next) app.compose(next); }, cancel: () => this.trial(null) });
    } else if (e.pointerType === 'touch') track(app, this.el, e, { swipe });
  }
  rolls() { return true; }
}
/** A time that is drawn with the pointer, within one day. */
function drawn(at, to) { const t = at.day * DAY, raw = to.day > at.day ? DAY : to.day < at.day ? 0 : to.raw; return raw >= at.min ? { a: t + at.min, b: t + Math.max(at.min + SNAP, Math.ceil(raw / SNAP) * SNAP) } : { a: t + div(raw / SNAP) * SNAP, b: t + at.min + SNAP }; }
function moved(app, s, at, to) {
  const days = to.day - at.day;
  if (to.min === null || at.min === null) {
    if (to.min === at.min) return { day: s.day, a: s.a + days * DAY, b: s.b + days * DAY };
    if (to.min === null) { const n = s.day ? s.b - s.a : DAY; return { day: true, a: to.day * DAY, b: to.day * DAY + n }; } // up to the whole days
    const a = to.day * DAY + div(to.min / 30) * 30; return { a, b: a + app.long };
  }
  const by = Math.round((to.day * DAY + to.raw - at.day * DAY - at.raw) / SNAP) * SNAP;
  return { a: s.a + by, b: s.b + by };
}
function stretched(s, edge, to) {
  if (s.day || to.min === null) { const least = s.day ? DAY : SNAP, t = (to.day + (edge === 'b' ? 1 : 0)) * DAY; if (!s.day) { const a = edge === 'a' ? to.day * DAY + mod(s.a, DAY) : s.a, b = edge === 'b' ? to.day * DAY + mod(s.b, DAY) : s.b; return b - a >= least ? { a, b } : { a: s.a, b: s.b }; } return edge === 'a' ? { day: true, a: Math.min(t, s.b - least), b: s.b } : { day: true, a: s.a, b: Math.max(t, s.a + least) }; }
  const t = to.day * DAY + Math.round(to.raw / SNAP) * SNAP;
  return edge === 'a' ? { a: Math.min(t, s.b - SNAP), b: s.b } : { a: s.a, b: Math.max(t, s.a + SNAP) };
}

// ---- days with their hours ---------------------------------------------------------------------------------------------------------------------------------

class Days extends View {
  constructor(app, from, count) {
    super(app, 'time'); this.from = from; this.count = count; this.to = from + count; this.makes = true; this.hour = app.narrow ? 52 : 48;
    this.heads = h('div', { class: 'alcal-heads' }); this.strip = h('div', { class: 'alcal-strip' }); this.grid = h('div', { class: 'alcal-grid' }); this.scroll = h('div', { class: 'alcal-scroll', tabindex: '-1' }, this.grid);
    this.el.append(this.heads, this.strip, this.scroll); this.el.style.setProperty('--n', count); this.el.style.setProperty('--hour', `${this.hour}px`);
    this.el.classList.toggle('alcal-single', count === 1);
  }
  /** What to look at first: the time now if today is here, or the morning. */
  start(top) {
    if (top !== undefined) { this.scroll.scrollTop = top; return; }
    const { app } = this, l = this.list?.filter((s) => !above(s)).map((s) => mod(s.a, DAY)) || [], work = app.book.head.work?.[0] ?? 480, now = mod(app.nowWall, DAY), today = app.today >= this.from && app.today < this.to;
    this.scroll.scrollTop = today ? now / 60 * this.hour - this.scroll.clientHeight * 0.45 : Math.max(0, Math.min(work, ...l) - 40) / 60 * this.hour;
  }
  draw() {
    const { app, from, to, count } = this, head = app.book.head, how = app.clock, list = (this.list = app.list(from, to)), work = head.work, busyDays = head.days || [1, 2, 3, 4, 5], beside = head.beside && head.beside !== app.zone ? head.beside : null;
    this.el.classList.toggle('alcal-two-zones', !!beside);
    const week = head.weeks ? h('span', { class: 'alcal-week' }, `W ${weekNumber(from, app.first)}`) : null;
    this.heads.replaceChildren(h('div', { class: 'alcal-corner' }, beside ? [h('small', { title: beside }, Calendar.zoneShort(beside, app.now)), h('small', { title: app.zone }, Calendar.zoneShort(app.zone, app.now))] : week), ...Array.from({ length: count }, (_, i) => { const d = from + i, words = dayWords(d, { weekday: count === 1 ? 'long' : 'short' }); return h('button', { type: 'button', class: `alcal-head${d === app.today ? ' alcal-today' : ''}${d < app.today ? ' alcal-gone' : ''}`, 'data-go': count === 1 ? null : d, 'aria-label': dayWords(d, Calendar.LONG) + (d === app.today ? ', today' : '') }, h('span', {}, words), h('strong', {}, String(dateOf(d)[2]))); }));
    // Whole days
    const lay = rows(list.filter(above), from, to), high = Math.max(0, ...lay.map((x) => x.row + 1)), area = h('div', { class: 'alcal-area' }, Array.from({ length: count }, () => h('i')), lay.map((x) => { const b = this.bar(x); return b; }));
    area.style.height = `${high * 24 + 6}px`; this.area = area;
    const top = this.strip.scrollTop; this.strip.replaceChildren(h('div', { class: 'alcal-corner' }, high ? h('small', {}, 'All day') : null), area); this.strip.scrollTop = top;
    // Hours
    const hours = (zone) => h('div', { class: 'alcal-hours', 'aria-hidden': 'true' }, Array.from({ length: 23 }, (_, i) => { let m = (i + 1) * 60; if (zone) m = mod(toWall(zone, toUtc(app.zone, from * DAY + m)), DAY); const t = h('span', {}, how === 12 ? clock(m, 12, true) : clock(m, how)); t.style.top = `${(i + 1) * this.hour}px`; return t; }));
    this.cols = Array.from({ length: count }, (_, i) => {
      const d = from + i, a = d * DAY, col = h('div', { class: `alcal-col${d === app.today ? ' alcal-now-col' : ''}`, 'data-day': d });
      if (work) for (const [x, y] of busyDays.includes(weekday(d)) ? [[0, work[0]], [work[1], DAY]] : [[0, DAY]]) if (y > x) { const r = h('i', { class: 'alcal-rest' }); r.style.top = pc(x / DAY); r.style.height = pc((y - x) / DAY); col.append(r); }
      const here = list.filter((s) => !above(s) && s.a < a + DAY && (s.b > a || (s.b === s.a && s.a >= a))).map((s) => ({ s, a: Math.max(s.a, a), b: Math.min(s.b, a + DAY) }));
      for (const x of columns(here, 20)) { const b = this.block(x.s.s, x.s.a - a, x.s.b - a, { before: x.s.s.a < a, after: x.s.s.b > a + DAY }); b.style.left = pc(x.col / x.of); b.style.width = `calc(${pc(x.wide / x.of)} - 2px)`; col.append(b); }
      return col;
    });
    this.over = h('div', { class: 'alcal-over' }); this.line = h('i', { class: 'alcal-line', hidden: true });
    this.grid.replaceChildren(...(beside ? [hours(beside)] : []), hours(), h('div', { class: 'alcal-cols' }, this.cols));
    this.tick();
    const bar = this.scroll.offsetWidth - this.scroll.clientWidth; this.el.style.setProperty('--bar', `${bar}px`);
    if (this.kept) this.trial(this.kept);
    this.showSlot(app.slot);
  }
  bar(x) {
    const b = eventButton(this.app, x.s, 'bar', x), { s } = x, n = this.count;
    b.append(h('span', {}, !s.day && !x.before ? h('small', {}, `${clock(mod(s.a, DAY), this.app.clock, true)} `) : null, s.e.title || 'No title'));
    if (!this.app.readonly) { if (!x.before) b.append(h('i', { class: 'alcal-left', 'data-edge': 'a' })); if (!x.after) b.append(h('i', { class: 'alcal-right', 'data-edge': 'b' })); }
    Object.assign(b.style, { left: pc((x.a - this.from) / n), width: `calc(${pc((x.b - x.a) / n)} - 4px)`, top: `${x.row * 24 + 2}px` });
    return b;
  }
  block(s, a, b, more) {
    const el = eventButton(this.app, s, 'block', more), px = Math.max(18, (b - a) / 60 * this.hour - 2), { e } = s, how = this.app.clock;
    el.style.top = `${a / 60 * this.hour}px`; el.style.height = `${px}px`;
    const time = px < 38 ? clock(mod(s.a, DAY), how, true) : clocks(mod(s.a, DAY), mod(s.b, DAY), how);
    put(el, h('span', { class: 'alcal-t' }, e.title || 'No title', px < 38 && h('small', {}, `, ${time}`)), px >= 38 && h('small', {}, time), px >= 62 && e.place && h('small', {}, e.place));
    if (px < 24) el.classList.add('alcal-tiny');
    if (px >= 38) el.style.setProperty('--lines', String(Math.max(1, div((px - 8 - 16 * (1 + !!(px >= 62 && e.place))) / 17))));
    if (!this.app.readonly) { if (!more?.before) el.append(h('i', { class: 'alcal-top', 'data-edge': 'a' })); if (!more?.after) el.append(h('i', { class: 'alcal-bottom', 'data-edge': 'b' })); }
    return el;
  }
  /** The line of the time now. */
  tick() {
    const { app } = this, i = app.today - this.from;
    this.line.hidden = i < 0 || i >= this.count;
    if (!this.line.hidden) { this.line.style.top = `${mod(app.nowWall, DAY) / 60 * this.hour}px`; if (this.line.parentNode !== this.cols[i]) this.cols[i].append(this.line); }
  }
  hit(x, y, loose) {
    const g = this.grid.lastElementChild.getBoundingClientRect(), s = this.scroll.getBoundingClientRect(), st = this.strip.getBoundingClientRect();
    if (!loose && x < g.left) return null;
    const day = this.from + Math.max(0, Math.min(this.count - 1, div((x - g.left) / g.width * this.count)));
    if (y < s.top) return !loose && y < st.top ? null : { day, min: null, raw: 0 };
    const raw = Math.max(0, Math.min(DAY, (Math.min(y, s.bottom) - g.top) / this.hour * 60));
    return { day, raw, min: Math.min(DAY - SNAP, div(raw / SNAP) * SNAP) };
  }
  rolls(x, y) { return y >= this.scroll.getBoundingClientRect().top; }
  tapped(at) { const { app } = this; app.compose(at.min === null ? { day: true, a: at.day * DAY, b: at.day * DAY + DAY } : { a: at.day * DAY + div(at.min / 30) * 30, b: at.day * DAY + div(at.min / 30) * 30 + app.long }); }
  /** Shows a time that isn't kept yet. Gives the element, so that something can stand beside it. */
  trial(w, s = this.of) {
    this.kept = w; this.of = w ? s : null;
    for (const x of this.el.querySelectorAll('.alcal-trial')) x.remove();
    if (!w) return null;
    const { app } = this, name = w.title ?? s?.e.title, fake = { ...(s || {}), id: '', key: null, day: !!w.day, a: w.a, b: w.b, from: 0, to: Infinity, e: { ...(s?.e || {}), title: name || (s ? 'No title' : 'New event'), color: w.color || s?.e.color, cal: w.cal || s?.e.cal || app.book.home, mine: undefined, state: undefined } };
    let first = null;
    const put = (b, into) => { b.classList.add('alcal-trial'); b.tabIndex = -1; delete b.shown; b.removeAttribute('data-k'); into.append(b); first ??= b; };
    if (above(fake)) { for (const x of rows([fake], this.from, this.to)) { const b = this.bar({ ...x, row: 0 }); put(b, this.area); if (this.area.offsetHeight < 30) this.area.style.height = '30px'; } } else for (const col of this.cols) { const a = +col.dataset.day * DAY; if (w.a < a + DAY && w.b > a) { const b = this.block(fake, Math.max(w.a, a) - a, Math.min(w.b, a + DAY) - a, {}); b.style.left = '0'; b.style.width = 'calc(100% - 2px)'; put(b, col); } }
    return first;
  }
  /** The place that the arrow keys have moved to. */
  showSlot(slot, see) {
    this.mark?.remove(); this.mark = null;
    if (!slot || slot.day < this.from || slot.day >= this.to) return;
    const i = slot.day - this.from; this.mark = h('i', { class: 'alcal-slot' });
    if (slot.min === null) { Object.assign(this.mark.style, { left: pc(i / this.count), width: pc(1 / this.count), top: '0', bottom: '0' }); this.area.append(this.mark); } else { Object.assign(this.mark.style, { top: `${slot.min / 60 * this.hour}px`, height: `${this.hour / 2}px`, left: '0', right: '0' }); this.cols[i].append(this.mark); if (see) { const t = slot.min / 60 * this.hour, s = this.scroll; if (t < s.scrollTop + 10) s.scrollTop = t - 30; else if (t + this.hour > s.scrollTop + s.clientHeight) s.scrollTop = t + this.hour + 20 - s.clientHeight; } }
  }
  see(s) { if (above(s)) return; const t = mod(s.a, DAY) / 60 * this.hour, c = this.scroll; if (t < c.scrollTop || t > c.scrollTop + c.clientHeight - 60) c.scrollTop = Math.max(0, t - c.clientHeight / 3); }
}

// ---- a month ------------------------------------------------------------------------------------------------------------------------------------------------------

class Month extends View {
  constructor(app, day) {
    super(app, 'month'); const [y, m] = dateOf(day); this.month = m; this.first = dayOf(y, m, 1); this.last = this.first + daysIn(y, m) - 1; this.makes = !app.narrow;
    this.heads = h('div', { class: 'alcal-names', 'aria-hidden': 'true' }); this.weeksEl = h('div', { class: 'alcal-weeks' }); this.el.append(this.heads, this.weeksEl);
    if (app.narrow) { this.el.classList.add('alcal-dots'); this.below = h('div', { class: 'alcal-below' }); this.el.append(this.below); }
    this.range();
  }
  range() { this.from = weekStart(this.first, this.app.first); this.n = div((this.last - this.from) / 7) + 1; this.to = this.from + this.n * 7; }
  draw() {
    this.range();
    const { app, from, to, n } = this, weeks = app.book.head.weeks && !app.narrow, list = (this.list = app.list(from, to));
    this.el.classList.toggle('alcal-numbered', !!weeks); this.el.style.setProperty('--weeks', n);
    this.heads.replaceChildren(...Array.from({ length: 7 }, (_, i) => h('span', {}, app.narrow ? NAMES[(app.first + i) % 7][0] : dayWords(from + i, { weekday: 'short' }))));
    const high = this.weeksEl.clientHeight / n, room = Math.max(1, div((high - 32) / 22));
    this.rowsEl = Array.from({ length: n }, (_, w) => this.week(from + w * 7, list, room, weeks));
    this.weeksEl.replaceChildren(...this.rowsEl);
    if (this.below) this.dayBelow();
    if (this.kept) this.trial(this.kept);
    this.showSlot(app.slot);
  }
  week(a, all, room, weeks) {
    const { app } = this, list = all.filter((s) => div(s.a / DAY) < a + 7 && lastDay(s) >= a), el = h('div', { class: 'alcal-mweek', 'data-from': a });
    for (let i = 0; i < 7; i++) {
      const d = a + i, [, m, n] = dateOf(d), today = d === app.today, cell = h('div', { class: `alcal-mday${m === this.month ? '' : ' alcal-out'}${today ? ' alcal-today' : ''}${[0, 6].includes(weekday(d)) ? ' alcal-weekend' : ''}${this.below && d === app.day ? ' alcal-chosen' : ''}`, 'data-day': d });
      const number = n === 1 && !app.narrow ? dayWords(d, { day: 'numeric', month: 'short' }) : String(n);
      cell.append(h('button', { type: 'button', class: 'alcal-num', 'data-go': this.below ? null : d, 'data-pick': this.below ? d : null, 'aria-label': dayWords(d, Calendar.LONG) + (today ? ', today' : '') }, h('span', {}, number)));
      if (this.below) { const cols = [...new Set(list.filter((s) => div(s.a / DAY) <= d && lastDay(s) >= d).map((s) => ink(s.e.color || app.book.calOf(s.e)?.color)))].slice(0, 4); cell.append(h('span', { class: 'alcal-dotrow' }, cols.map((c) => { const x = h('i'); x.style.background = c; return x; }))); }
      el.append(cell);
    }
    if (weeks) el.append(h('span', { class: 'alcal-week', 'aria-label': `Week ${weekNumber(a, app.first)}` }, String(weekNumber(a, app.first))));
    if (this.below) return el;
    const wide = (s) => s.day || lastDay(s) > div(s.a / DAY), start = (s) => Math.max(a, div(s.a / DAY));
    const laid = rows([...list].sort((x, y) => start(x) - start(y) || wide(y) - wide(x) || (wide(x) ? lastDay(y) - lastDay(x) : 0) || x.a - y.a), a, a + 7), full = new Set();
    for (const x of laid) if (x.row >= room) for (let d = x.a; d < x.b; d++) full.add(d);
    const hidden = new Map(), layer = h('div', { class: 'alcal-bars' });
    for (const x of laid) {
      let off = x.row >= room;
      if (x.row === room - 1) for (let d = x.a; d < x.b; d++) off ||= full.has(d);
      if (off) { for (let d = x.a; d < x.b; d++) hidden.set(d, (hidden.get(d) || 0) + 1); continue; }
      layer.append(this.chip(x, a));
    }
    for (const [d, k] of [...hidden].sort((x, y) => x[0] - y[0])) { const b = h('button', { type: 'button', class: 'alcal-more', 'data-more': d, 'aria-label': `${k} more on ${dayWords(d, Calendar.LONG)}` }, `${k} more`); Object.assign(b.style, { left: pc((d - a) / 7), width: `calc(${pc(1 / 7)} - 6px)`, top: `${(room - 1) * 22}px` }); layer.append(b); }
    el.append(layer);
    return el;
  }
  chip(x, a) {
    const { s } = x, { app } = this, wide = s.day || lastDay(s) > div(s.a / DAY), b = eventButton(app, s, wide ? 'bar' : 'line', x), time = s.day || x.before ? null : h('small', {}, clock(mod(s.a, DAY), app.clock, true));
    b.append(...(wide ? [h('span', {}, time, time && ' ', s.e.title || 'No title')] : [h('i', { class: 'alcal-dot' }), h('span', {}, time, ' ', s.e.title || 'No title')]));
    if (wide && !app.readonly) { if (!x.before) b.append(h('i', { class: 'alcal-left', 'data-edge': 'a' })); if (!x.after) b.append(h('i', { class: 'alcal-right', 'data-edge': 'b' })); }
    Object.assign(b.style, { left: pc((x.a - a) / 7), width: `calc(${pc((x.b - x.a) / 7)} - 6px)`, top: `${x.row * 22}px` });
    return b;
  }
  hit(x, y, loose) {
    const r = this.weeksEl.getBoundingClientRect(), first = this.rowsEl[0].firstElementChild.getBoundingClientRect(), w = first.width * 7;
    if (!loose && (x < first.left || y < r.top || y > r.bottom)) return null;
    const i = Math.max(0, Math.min(6, div((x - first.left) / w * 7))), k = Math.max(0, Math.min(this.n - 1, div((y - r.top) / r.height * this.n)));
    return { day: this.from + k * 7 + i, min: null, raw: 0 };
  }
  click(e) { const p = e.target.closest('[data-pick]') || (this.below && e.target.closest('.alcal-mday')); if (p && !this.app.dragged) { this.app.pick(+(p.dataset.pick || p.dataset.day)); return; } super.click(e); }
  tapped(at) { this.app.compose({ day: true, a: at.day * DAY, b: at.day * DAY + DAY }); }
  trial(w, s = this.of) {
    this.kept = w; this.of = w ? s : null;
    for (const x of this.el.querySelectorAll('.alcal-trial')) x.remove();
    if (!w || this.below) return null;
    const { app } = this, fake = { ...(s || {}), id: '', key: null, day: !!w.day, a: w.a, b: w.b, from: 0, to: Infinity, e: { ...(s?.e || {}), title: (w.title ?? s?.e.title) || (s ? 'No title' : 'New event'), color: w.color || s?.e.color, cal: w.cal || s?.e.cal || app.book.home, mine: undefined, state: undefined } };
    let first = null;
    this.rowsEl.forEach((el, k) => { const a = this.from + k * 7; for (const x of rows([fake], a, a + 7)) { const b = this.chip({ ...x, row: 0 }, a); b.classList.add('alcal-trial'); b.classList.replace('alcal-line', 'alcal-bar'); b.tabIndex = -1; b.removeAttribute('data-k'); delete b.shown; el.querySelector('.alcal-bars').append(b); first ??= b; } });
    return first;
  }
  /** Everything on a day that has more than fits. */
  more(day, near) {
    const { app } = this, list = app.list(day, day + 1), box = h('div', { class: 'alcal-daylist' }, h('header', {}, h('span', {}, dayWords(day, { weekday: 'long' })), h('strong', {}, dayWords(day, { day: 'numeric', month: 'long' }))), list.map((s) => { const b = eventButton(app, s, 'line'); b.append(h('i', { class: 'alcal-dot' }), h('span', {}, s.day ? null : h('small', {}, `${clock(mod(s.a, DAY), app.clock, true)} `), s.e.title || 'No title')); b.onclick = () => app.card(s, near); return b; }));
    app.layer.popup(near.closest('.alcal-mweek').querySelector(`[data-day="${day}"]`), box, { label: dayWords(day, Calendar.LONG), kind: 'alcal-daypop' });
  }
  dayBelow() { const { app } = this, d = app.day, list = app.list(d, d + 1); this.below.replaceChildren(h('h3', {}, dayWords(d, { weekday: 'long', day: 'numeric', month: 'long' })), ...(list.length ? list.map((s) => row(app, s, d)) : [h('p', { class: 'alcal-none-here' }, 'Nothing on this day')])); }
  showSlot(slot) { this.mark?.classList.remove('alcal-cursor'); this.mark = slot && this.el.querySelector(`.alcal-mday[data-day="${slot.day}"]`); this.mark?.classList.add('alcal-cursor'); }
}

// ---- a list -------------------------------------------------------------------------------------------------------------------------------------------------------

/** An event as one line, for the list, the phone and what was found. */
function row(app, s, day) {
  const b = eventButton(app, s, 'row'), a = div(s.a / DAY), n = lastDay(s) - a + 1, how = app.clock;
  let time = s.day ? 'All day' : clocks(mod(s.a, DAY), mod(s.b, DAY), how);
  if (n > 1 && day !== undefined) { const k = day - a + 1; time = s.day ? `Day ${k} of ${n}` : k === 1 ? `From ${clock(mod(s.a, DAY), how)}` : k === n ? `Until ${clock(mod(s.b, DAY) || DAY, how)}` : 'All day'; }
  b.append(h('i', { class: 'alcal-dot' }), h('span', { class: 'alcal-rtime' }, time), h('span', { class: 'alcal-rname' }, h('span', {}, s.e.title || 'No title'), s.e.place && h('small', {}, s.e.place)));
  return b;
}
function dayGroup(app, d, list, extra) {
  const today = d === app.today;
  return h('section', { class: `alcal-group${today ? ' alcal-today' : ''}`, 'data-day': d, 'aria-label': dayWords(d, Calendar.LONG) }, h('button', { type: 'button', class: 'alcal-gday', 'data-go': d, 'aria-label': `Open ${dayWords(d, Calendar.LONG)}` }, h('strong', {}, String(dateOf(d)[2])), h('span', {}, dayWords(d, { weekday: 'short' }), h('small', {}, dayWords(d, { month: 'short', ...(dateOf(d)[0] !== dateOf(app.today)[0] && { year: 'numeric' }) })))), h('div', {}, list.length ? list.map((s) => row(app, s, d)) : h('p', { class: 'alcal-none-here' }, extra)));
}
class List extends View {
  constructor(app, from) {
    super(app, 'list'); this.from = from; this.days = 45; this.scroll = h('div', { class: 'alcal-scroll alcal-agenda' }); this.el.append(this.scroll);
    this.scroll.addEventListener('scroll', () => { if (this.scroll.scrollTop + this.scroll.clientHeight > this.scroll.scrollHeight - 300 && this.days < 1500 && !this.all) { this.days += 60; this.draw(); } app.titled(this.at()); }, { passive: true });
  }
  get to() { return this.from + this.days; }
  /** The day at the top. */
  at() { const top = this.scroll.getBoundingClientRect().top; for (const g of this.scroll.querySelectorAll('.alcal-group')) if (g.getBoundingClientRect().bottom > top + 20) return +g.dataset.day; return this.from; }
  draw() {
    const { app } = this;
    let list = app.list(this.from, this.to);
    while (list.length < 30 && this.days < 800) { this.days += 120; list = app.list(this.from, this.to); }
    this.list = list; this.all = this.days >= 800 && list.length < 30;
    const by = new Map(); for (const s of list) for (let d = Math.max(this.from, div(s.a / DAY)); d <= Math.min(this.to - 1, lastDay(s)); d++) { if (!by.has(d)) by.set(d, []); by.get(d).push(s); }
    if (app.today >= this.from && app.today < this.to && !by.has(app.today)) by.set(app.today, []);
    const top = this.scroll.scrollTop, out = [...by].sort((a, b) => a[0] - b[0]).map(([d, l]) => dayGroup(app, d, l, 'Nothing today'));
    this.scroll.replaceChildren(h('button', { type: 'button', class: 'quiet alcal-earlier', onclick: () => app.turn(-1) }, 'Show earlier days'), ...out, h('p', { class: 'alcal-end' }, this.all ? (list.length ? `Nothing else until ${dayWords(this.to, { month: 'long', year: 'numeric' })}` : `There is nothing here yet. ${matchMedia('(pointer: coarse)').matches ? 'Tap the plus' : 'Press New, or type c,'} to add an event.`) : ''));
    this.scroll.scrollTop = top;
  }
  start() { this.scroll.scrollTop = 0; }
  see(s) { this.scroll.querySelector(`[data-k="${CSS.escape(keyOfShown(s))}"]`)?.scrollIntoView({ block: 'nearest' }); }
}
const FIRST = 40;
/** What was found, those that are still to come first. */
class Found extends View {
  constructor(app) { super(app, 'list'); this.from = this.to = app.day; this.scroll = h('div', { class: 'alcal-scroll alcal-agenda alcal-found' }); this.el.append(this.scroll); }
  draw() {
    const { app } = this, l = app.book.search(app.query, app.now), next = l.filter((s) => s.to >= app.now), past = l.filter((s) => s.to < app.now);
    const line = (s) => { if (typeof s === 'string') return h('h3', {}, s); const b = row(app, s); b.querySelector('.alcal-rtime').replaceChildren(dayWords(div(s.a / DAY), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), h('small', {}, s.day ? 'All day' : clocks(mod(s.a, DAY), mod(s.b, DAY), app.clock))); if (app.book.events.get(s.id)?.repeat) b.append(mark('repeat')); return b; };
    // The first of them show at once, and the others when nobody types for a moment.
    const all = [...(next.length ? ['Coming up', ...next] : []), ...(past.length ? ['Before', ...past] : [])], { scroll } = this; let n = this.asked === app.query ? Math.max(FIRST, scroll.childElementCount) : FIRST;
    const more = () => { scroll.append(...all.slice(n, n + FIRST).map(line)); n += FIRST; if (n < all.length) this.rest = setTimeout(more, 20); };
    this.asked = app.query; clearTimeout(this.rest); if (n < all.length) this.rest = setTimeout(more, 250);
    scroll.replaceChildren(...(all.length ? all.slice(0, n).map(line) : [h('p', { class: 'alcal-end' }, `Nothing has “${app.query}” in its title, place, notes or guests.`)]));
    app.say(l.length ? `${l.length} found` : 'Nothing found');
  }
  start() { this.scroll.scrollTop = 0; } see() {} end() { clearTimeout(this.rest); super.end?.(); }
}

Calendar.views = { Days, Month, List, Found, eventButton, row, track, above, lastDay, keyOfShown, still, EASE };
})();
