// What the calendar is drawn with: icons, small windows, messages, and fields for a day, a time and a colour. It can stand inside of another program, so
// everything stays in its own element. Small windows are in there too, and so is every key that is listened for. `h` and ICON are from ../art.js.
'use strict';

(() => {
const { DAY, dayOf, dateOf, weekday, weekStart, weekNumber, dayWords, daysIn, clock, COLOURS, mod } = Calendar;
const div = Math.floor, EASE = 'cubic-bezier(.2,.8,.2,1)', still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- icons, drawn like the ones in art.js ---------------------------------------------------------------------------------------------------------

const p = (d, more = '') => `<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>${more}`;
const DRAWN = {
  back: p('M12 4.5 6.5 10l5.5 5.5'), next: p('M8 4.5 13.500 10 8 15.500'), add: p('M10 4v12M4 10h12'), close: p('m5 5 10 10M15 5 5 15'), search: p('M9 14.400A5.400 5.400 0 1 0 9 3.600a5.400 5.400 0 0 0 0 10.800zM13.200 13.200l3.600 3.600'), check: p('m4.500 10.500 3.700 3.700 7.300-8'), down: p('m6 8 4 4 4-4'),
  more: '<g fill="currentColor"><circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="15.5" cy="10" r="1.5"/></g>', side: p('M3.500 4h13v12h-13zM8 4v12'), menu: p('M3 5h14M3 10h14M3 15h14'),
  time: p('M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM10 6v4.200l2.800 1.700'), place: p('M10 17.200s5.500-4.700 5.500-9a5.500 5.500 0 0 0-11 0c0 4.300 5.500 9 5.500 9zM10 10.200a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'), notes: p('M4 5.500h12M4 10h12M4 14.500h7'), people: p('M7.500 9.800a2.900 2.900 0 1 0 0-5.800 2.900 2.900 0 0 0 0 5.800zM2.500 16c0-2.500 2.200-4 5-4s5 1.500 5 4M13.200 9.500a2.500 2.500 0 0 0 .3-4.900M14.800 12.300c1.700.5 2.700 1.800 2.700 3.700'),
  bell: p('M5.500 13.500V9a4.500 4.500 0 0 1 9 0v4.500l1.300 1.300H4.200zM8.500 17h3'), repeat: p('M4 9V8a2.500 2.500 0 0 1 2.500-2.500H16M13.500 3 16 5.500 13.500 8M16 11v1a2.500 2.500 0 0 1-2.500 2.500H4M6.500 17 4 14.500 6.500 12'), calendar: p('M3.500 5h13v11.500h-13zM3.500 8.700h13M7 3.200v3M13 3.200v3'), edit: p('M4 16l.7-3.200 8.500-8.500 2.500 2.500-8.500 8.500zM11.500 6l2.500 2.500'), drop: p('M3.500 5.500h13M8.400 5.300V3.500h3.200v1.800M5.200 5.800l.7 10.700h8.200l.7-10.700'),
  link: p('M8.500 11.500l3-3M9 6.500l1.700-1.700a3.200 3.200 0 0 1 4.500 4.500L13.500 11M11 13.500l-1.700 1.700a3.200 3.200 0 0 1-4.500-4.500L6.500 9'), eye: p('M2.500 10S5.200 5 10 5s7.500 5 7.500 5-2.700 5-7.500 5-7.500-5-7.500-5zM10 12.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400z'), globe: p('M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM3 10h14M10 3c2 2 3 4.300 3 7s-1 5-3 7c-2-2-3-4.300-3-7s1-5 3-7z'), undo: p('M7.500 4 4 7.500 7.500 11M4.300 7.500h7.200a4.200 4.200 0 0 1 0 8.400H8'), redo: p('M12.500 4 16 7.500 12.500 11M15.700 7.500H8.500a4.200 4.200 0 0 0 0 8.400H12'), gear: p('M10 12.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM10 3v2M10 15v2M3 10h2M15 10h2M5 5l1.500 1.500M13.500 13.500 15 15M15 5l-1.500 1.500M6.500 13.500 5 15'), lock: p('M5 9h10v7.500H5zM7 9V6.500a3 3 0 0 1 6 0V9'),
};
const mark = (name) => { const s = document.createElement('span'); s.className = `icon alcal-icon alcal-i-${name}`; s.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${DRAWN[name]}</svg>`; return s; }; // only ever our own drawings
/** A colour of the file as one of the page. */
const ink = (c) => (!c ? 'var(--alcal-green)' : c[0] === '#' ? c : `var(--alcal-${c})`);
const button = (text, act, kind = 'quiet', more = {}) => h('button', { type: 'button', class: kind, onclick: act, ...more }, text);
const round = (name, label, act, more = {}) => h('button', { type: 'button', class: 'round', 'aria-label': label, title: label, onclick: act, ...more }, mark(name));

/** Whether fingers are what this is mostly used with. Then nothing is said about keys. */
const touch = () => matchMedia('(pointer: coarse)').matches;

// ---- small windows, inside of one element -----------------------------------------------------------------------------------------------------------------

class Layer {
  constructor(root) {
    this.root = root; this.open = []; this.el = h('div', { class: 'alcal-layer' }); this.toasts = h('div', { class: 'alcal-toasts', role: 'status' });
    this.el.append(this.toasts); root.append(this.el);
    this.down = (e) => {
      const top = this.open.at(-1);
      if (!top || top.modal) return;
      for (let i = this.open.length - 1; i >= 0; i--) {
        const w = this.open[i];
        if (w.box.contains(e.target) || w.modal) return;
        const again = w.near instanceof Element && w.near.contains(e.target);
        if (w.stays?.(e)) return;
        this.close(w, true); this.ate = e;
        // A click on the button that opened it only closes it.
        if (again) { e.target.closest('button')?.addEventListener('click', (x) => x.stopImmediatePropagation(), { once: true, capture: true }); return; }
      }
    };
    root.addEventListener('pointerdown', this.down, true);
  }
  get busy() { return this.open.length > 0; }
  /** Something small beside a button or a place, given as { x, y, w, h } in the window. */
  popup(near, content, { right = false, beside = false, back = document.activeElement, focus = true, kind = '', shut, label, stays, inside } = {}) {
    if (!inside) this.closeAll();
    const box = h('div', { class: `popup alcal-popup ${kind}`, role: 'dialog', 'aria-label': label }, content), me = { box, near, back: near instanceof HTMLElement && near.matches('button, input') ? near : back, shut, stays };
    this.el.append(box); this.open.push(me);
    me.put = (at = near) => {
      if (at instanceof Element && !at.isConnected) return; // what it stood beside was drawn again, and jumping would only be in the way
      const R = this.root.getBoundingClientRect(), r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x + (at.w || 0), top: at.y, bottom: at.y + (at.h || 0) }, w = box.offsetWidth, t = box.offsetHeight, W = R.width, H = R.height;
      let x, y, from = '16px 0';
      // On a phone it lies at the bottom, right above the keyboard, and the days stay visible.
      if (kind === 'alcal-pop' && touch() && this.root.matches('.alcal-narrow')) { box.classList.add('alcal-low'); Object.assign(box.style, { left: '0', top: `${H - t}px`, transformOrigin: '50% 100%' }); return; }
      box.classList.remove('alcal-low');
      if (beside && W > 640) {
        x = r.right - R.left + 8; from = '0 20px';
        if (x + w > W - 8) { x = r.left - R.left - w - 8; from = '100% 20px'; }
        if (x < 8) x = Math.max(8, Math.min(W - w - 8, (r.left + r.right) / 2 - R.left - w / 2));
        y = Math.max(8, Math.min(H - t - 8, r.top - R.top - 12));
      } else {
        x = Math.max(8, Math.min(right ? r.right - R.left - w : r.left - R.left, W - w - 8));
        const over = r.bottom - R.top + 6 + t > H - 8 && r.top - R.top - t - 6 > 8;
        y = Math.max(8, Math.min(over ? r.top - R.top - t - 6 : r.bottom - R.top + 6, H - t - 8)); if (over) from = '16px 100%';
      }
      Object.assign(box.style, { left: `${x}px`, top: `${y}px`, transformOrigin: from });
    };
    me.put();
    if (!still()) box.animate([box.matches('.alcal-low') ? { opacity: 0, transform: 'translateY(24px)' } : { opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
    if (focus) (box.querySelector('[data-first]') || box.querySelector('input, textarea, button:not(:disabled)'))?.focus({ preventScroll: true });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(me); } });
    if (near instanceof Element) near.setAttribute('aria-expanded', 'true');
    me.close = (quiet) => this.close(me, quiet);
    return me;
  }
  close(w, quiet) {
    const i = this.open.indexOf(w);
    if (i < 0) return;
    for (const x of this.open.splice(i).reverse()) {
      const had = x.box.contains(document.activeElement);
      x.box.remove();
      if (x.near instanceof Element) x.near.removeAttribute('aria-expanded');
      x.shut?.();
      if (!quiet && had && x === w) (x.back?.isConnected && x.back !== document.body ? x.back : this.root).focus({ preventScroll: true });
    }
  }
  closeAll(quiet = true) { if (this.open[0]) this.close(this.open[0], quiet); }

  /** `entries` are [text, act, { on, keys, icon, off, danger, dot }], a string for a small heading, or null for a gap. */
  menu(near, entries, more = {}) {
    const box = h('div', { class: 'menu alcal-menu', role: 'menu' }), pics = entries.some((e) => Array.isArray(e) && (e[2]?.icon || e[2]?.dot));
    let me;
    for (const e of entries) {
      if (e === undefined || e === false) continue;
      if (e === null) { if (box.lastElementChild && box.lastElementChild.tagName !== 'HR') box.append(h('hr')); continue; }
      if (typeof e === 'string') { box.append(h('p', {}, e)); continue; }
      if (e instanceof Element) { box.append(e); continue; }
      const [text, act, o = {}] = e, dot = o.dot && h('i', { class: 'alcal-dot' });
      if (dot) dot.style.setProperty('--c', ink(o.dot));
      box.append(h('button', { type: 'button', role: o.on === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': o.on === undefined ? null : String(!!o.on), disabled: o.off, class: `${o.on ? 'on' : ''}${o.danger ? ' alcal-danger' : ''}`, onclick: () => { me.close(); act(); } }, dot || (o.icon ? mark(o.icon) : pics && h('span', { class: 'icon alcal-icon alcal-none' })), h('span', {}, text), o.keys && h('kbd', {}, o.keys)));
    }
    box.addEventListener('keydown', (e) => {
      const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); e.stopPropagation(); all[(to + all.length) % all.length]?.focus(); } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey) { e.stopPropagation(); [...all.slice(i + 1), ...all].find((b) => b.textContent.toLowerCase().startsWith(e.key.toLowerCase()))?.focus(); }
    });
    me = this.popup(near, box, { ...more, kind: 'alcal-holds-menu' });
    me.box.querySelector('.on')?.focus({ preventScroll: true });
    return me;
  }
  /** A question in the middle. What is behind it can't be reached until it is answered. */
  dialog(title, content, buttons, { wide = false, shut, back = document.activeElement } = {}) {
    this.closeAll();
    const box = h('div', { class: `box alcal-box${wide ? ' alcal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), content, buttons && h('div', { class: 'actions end' }, buttons)), shade = h('div', { class: 'alcal-shade' }, box);
    const me = { box: shade, near: null, back, shut: () => { for (const x of this.behind || []) x.inert = false; this.behind = null; shut?.(); }, modal: true };
    this.el.append(shade); this.open.push(me);
    this.behind = [...this.root.children].filter((x) => x !== this.el && !x.inert);
    for (const x of this.behind) x.inert = true;
    me.close = (quiet) => this.close(me, quiet);
    shade.addEventListener('pointerdown', (e) => { if (e.target === shade) me.close(); });
    shade.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); me.close(); }
      if (e.key === 'Tab') { const all = [...box.querySelectorAll('button:not(:disabled), input, select, textarea, a[href]')].filter((x) => x.offsetParent), i = all.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all.at(e.shiftKey ? -1 : 0)?.focus(); } }
      if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
    });
    if (!still()) { shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140 }); box.animate([{ transform: 'translateY(10px) scale(.98)' }, { transform: 'none' }], { duration: 200, easing: EASE }); }
    (box.querySelector('[data-first]') || box.querySelector('input, select, button.solid') || box.querySelector('button'))?.focus({ preventScroll: true });
    return me;
  }
  toast(text, label, act) {
    let gone = false;
    const t = h('div', { class: 'toast' }, h('span', {}, text), label && button(label, () => { end(); act(); }, ''));
    const end = () => { if (gone) return; gone = true; if (still() || !t.isConnected) t.remove(); else t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 140 }).onfinish = () => t.remove(); };
    this.toasts.replaceChildren(t);
    if (!still()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
    clearTimeout(this.timer); this.timer = setTimeout(end, label ? 7000 : 4200);
  }
  end() { clearTimeout(this.timer); this.closeAll(); this.root.removeEventListener('pointerdown', this.down, true); }
}

// ---- a small month --------------------------------------------------------------------------------------------------------------------------------------------------

/** A month to choose a day from. `o` has `first`, `today`, `weeks`, `picked(day)`, `lit(day)` for the days that are shown, and `has(from, to)` for those with something on them. */
class SmallMonth {
  constructor(day, o) {
    this.o = o; this.day = day; this.focus = day; [this.y, this.m] = dateOf(day);
    this.title = h('strong', { 'aria-live': 'polite' }); this.grid = h('div', { class: 'alcal-small-days', role: 'grid' });
    this.el = h('div', { class: 'alcal-small' }, h('header', {}, this.title, round('back', 'Month before', () => this.go(-1)), round('next', 'Next month', () => this.go(1))), this.grid);
    this.grid.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) this.o.pick(+b.dataset.day); });
    this.grid.addEventListener('keydown', (e) => {
      const to = { ArrowLeft: this.focus - 1, ArrowRight: this.focus + 1, ArrowUp: this.focus - 7, ArrowDown: this.focus + 7, Home: weekStart(this.focus, this.o.first()), End: weekStart(this.focus, this.o.first()) + 6, PageUp: Calendar.laterMonth(this.focus, -1), PageDown: Calendar.laterMonth(this.focus, 1) }[e.key];
      if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); e.stopPropagation(); this.focus = to; this.show(to); this.grid.querySelector('[tabindex="0"]')?.focus();
    });
    this.draw();
  }
  go(n) { [this.y, this.m] = dateOf(dayOf(this.y, this.m + n, 1)); const [, , d] = dateOf(this.focus); this.focus = dayOf(this.y, this.m, Math.min(d, daysIn(this.y, this.m))); this.draw(n); }
  show(day) { const [y, m] = dateOf(day), n = (y - this.y) * 12 + m - this.m; this.day = day; this.focus = day; [this.y, this.m] = [y, m]; this.draw(Math.sign(n)); }
  draw(way = 0) {
    const first = this.o.first(), today = this.o.today(), start = weekStart(dayOf(this.y, this.m, 1), first), weeks = this.o.weeks?.(), has = this.o.has?.(start, start + 42) || new Set(), out = [];
    this.title.textContent = dayWords(dayOf(this.y, this.m, 1), { month: 'long', year: 'numeric' });
    this.grid.classList.toggle('alcal-numbered', !!weeks);
    const head = h('div', { role: 'row' }, weeks && h('span'), Array.from({ length: 7 }, (_, i) => h('span', { role: 'columnheader', 'aria-label': Calendar.NAMES[(first + i) % 7] }, Calendar.NAMES[(first + i) % 7][0])));
    for (let w = 0; w < 6; w++) out.push(h('div', { role: 'row' }, weeks && h('span', { class: 'alcal-week', 'aria-label': `Week ${weekNumber(start + w * 7, first)}` }, String(weekNumber(start + w * 7, first))), Array.from({ length: 7 }, (_, i) => {
      const d = start + w * 7 + i, [, m, n] = dateOf(d), lit = this.o.lit?.(d);
      return h('button', { type: 'button', role: 'gridcell', tabindex: d === this.focus ? '0' : '-1', 'data-day': d, class: `${m === this.m ? '' : 'alcal-out'}${d === today ? ' alcal-today' : ''}${lit ? ' alcal-lit' : ''}${has.has(d) ? ' alcal-has' : ''}${d === this.day && this.o.mark ? ' alcal-this' : ''}`, 'aria-label': dayWords(d, Calendar.LONG) + (d === today ? ', today' : '') + (has.has(d) ? ', has events' : ''), 'aria-current': d === today ? 'date' : null, 'aria-selected': lit ? 'true' : null }, String(n));
    })));
    this.grid.replaceChildren(head, ...out);
    if (way && !still()) this.grid.animate([{ opacity: 0, transform: `translateX(${way * 14}px)` }, { opacity: 1, transform: 'none' }], { duration: 160, easing: EASE });
  }
}

// ---- fields -------------------------------------------------------------------------------------------------------------------------------------------------------------

/** With a finger one picks, and no keyboard comes over the list. A second tap on the field is for typing. */
function picked(field, open) {
  if (!touch()) return;
  field.inputMode = 'none';
  field.addEventListener('click', () => { if (!open() || field.inputMode !== 'none') return; field.inputMode = 'text'; field.blur(); field.focus(); });
  field.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== field) field.inputMode = 'none'; }));
}
/** A day that can be typed or picked. `changed(day)` hears about it. */
function dayField(app, day, label, changed) {
  let now = day, pop = null;
  const say = (d) => dayWords(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), field = h('input', { class: 'alcal-field alcal-day-field', 'aria-label': label, autocomplete: 'off', spellcheck: 'false', value: say(day) });
  const set = (d, tell) => { now = d; field.value = say(d); if (tell) changed(d); };
  const read = () => { const t = field.value.trim(); if (t === say(now)) return; const g = Calendar.fromWords(t, { today: app.today, now: app.nowWall }), d = g.dated && g.when ? Calendar.readDay(g.when.at.slice(0, 10)) : null; if (d === null) { field.value = say(now); if (t) app.layer.toast(`“${t.slice(0, 40)}” isn’t a day`); } else set(d, true); };
  const open = () => { if (pop) return; const m = new SmallMonth(now, { first: () => app.first, today: () => app.today, weeks: () => app.book.head.weeks, mark: true, pick: (d) => { set(d, true); pop?.close(); field.focus(); field.select(); } }); pop = app.layer.popup(field, m.el, { focus: false, inside: true, label, shut: () => { pop = null; } }); };
  picked(field, () => pop); field.addEventListener('click', open); field.addEventListener('focus', () => { if (field.inputMode !== 'none') field.select(); });
  field.addEventListener('change', read); field.addEventListener('blur', read);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && pop) { e.preventDefault(); pop.box.querySelector('[tabindex="0"]')?.focus(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); read(); set(now + (e.key === 'ArrowUp' ? 1 : -1), true); } else if (e.key === 'Enter') { read(); pop?.close(true); } else if (e.key === 'Escape' && pop) { e.stopPropagation(); e.preventDefault(); pop.close(true); field.focus(); } else if (e.key === 'Tab') pop?.close(true);
  });
  return { el: field, set: (d) => set(d, false), get value() { return now; } };
}
/** A time that can be typed or picked from a list. `from()` is the time that lengths are counted from, if the list should have them. */
function timeField(app, min, label, changed, from) {
  let now = min, pop = null, list = null;
  const how = () => app.clock, say = (m) => clock(m, how()), field = h('input', { class: 'alcal-field alcal-time-field', role: 'combobox', 'aria-expanded': 'false', 'aria-label': label, autocomplete: 'off', spellcheck: 'false', value: say(min) });
  const set = (m, tell) => { now = mod(m, DAY); field.value = say(now); if (tell) changed(now); };
  const read = () => { const t = field.value.trim(); if (t === say(now)) return; const m = readTime(t); if (m === null) { field.value = say(now); if (t) app.layer.toast(`“${t.slice(0, 40)}” isn’t a time`); } else set(m, true); };
  const choose = (b) => { set(+b.dataset.min, true); pop?.close(); field.focus(); };
  const open = () => {
    if (pop) return;
    const start = from?.(), steps = start === undefined ? Array.from({ length: 96 }, (_, i) => i * 15) : Array.from({ length: 48 }, (_, i) => (i < 4 ? i * 15 : (i - 2) * 30) + start);
    list = h('div', { class: 'alcal-times', role: 'listbox' }, steps.map((m) => h('button', { type: 'button', role: 'option', tabindex: '-1', 'data-min': mod(m, DAY), 'aria-selected': mod(m, DAY) === now ? 'true' : null, onclick: (e) => choose(e.currentTarget) }, say(mod(m, DAY)), start !== undefined && m > start && h('small', {}, long(m - start)))));
    pop = app.layer.popup(field, list, { focus: false, inside: true, label, shut: () => { pop = null; } });
    const near = list.querySelector('[aria-selected]') || [...list.children].findLast((b) => +b.dataset.min <= now); if (near) list.scrollTop = near.offsetTop - 60;
  };
  picked(field, () => pop); field.addEventListener('focus', () => { if (field.inputMode !== 'none') field.select(); }); field.addEventListener('click', open); field.addEventListener('change', read); field.addEventListener('blur', () => setTimeout(() => { if (!pop || !pop.box.contains(document.activeElement)) { read(); if (document.activeElement !== field) pop?.close(true); } }, 120));
  field.addEventListener('keydown', (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (step) { e.preventDefault(); read(); open(); const all = [...list.children], i = all.findIndex((b) => +b.dataset.min === now), n = all[i < 0 ? Math.max(0, all.findIndex((b) => +b.dataset.min > now)) : (i + step + all.length) % all.length]; all.forEach((b) => b.removeAttribute('aria-selected')); n.setAttribute('aria-selected', 'true'); n.scrollIntoView({ block: 'nearest' }); set(+n.dataset.min, true); field.select(); } else if (e.key === 'Enter') { read(); if (pop) { e.stopPropagation(); e.preventDefault(); } pop?.close(true); } else if (e.key === 'Escape' && pop) { e.stopPropagation(); e.preventDefault(); pop.close(true); field.focus(); } else if (e.key === 'Tab') { read(); pop?.close(true); }
  });
  return { el: field, set: (m) => set(m, false), get value() { return now; } };
}
/** 9, 9.30, 0930, 9:30, 9pm and noon. */
function readTime(t) {
  const s = t.trim().toLowerCase();
  if (s === 'noon' || s === 'midday') return 720;
  if (s === 'midnight') return 0;
  const m = /^(\d{1,2})(?:[:.h ]?(\d\d))?\s*(a|p)?\.?(?:m\.?)?$/.exec(s);
  if (!m) return null;
  let hour = +m[1]; const min = +(m[2] || 0);
  if (m[3]) { if (hour > 12 || !hour) return null; hour = hour % 12 + (m[3] === 'p' ? 12 : 0); }
  return hour < 24 && min < 60 ? hour * 60 + min : hour === 24 && !min ? 0 : null;
}
/** How long something is: 45 min, 1 hour, 1.5 hours, 1 day. */
function long(m) {
  if (m < 60) return `${m} min`;
  if (m % DAY === 0) return `${m / DAY} ${m === DAY ? 'day' : 'days'}`;
  const n = m / 60;
  return m % 30 ? `${div(n)} h ${m % 60} min` : `${n} ${n === 1 ? 'hour' : 'hours'}`;
}
/** Small round colours to choose from. `none` is what the first one is called that takes the colour away. */
function colours(now, pick, none) {
  const box = h('div', { class: 'alcal-colours', role: 'radiogroup', 'aria-label': 'Color' }), list = [...(none ? [null] : []), ...COLOURS, ...(now && now[0] === '#' ? [now] : [])];
  for (const c of list) { const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String((now || null) === c), 'aria-label': c === null ? none : c[0] === '#' ? 'The color it has' : c, title: c === null ? none : c[0] === '#' ? 'The color it has' : c[0].toUpperCase() + c.slice(1), class: c === null ? 'alcal-no-colour' : null, onclick: () => { for (const x of box.children) x.setAttribute('aria-checked', String(x === b)); pick(c || undefined); } }); if (c) b.style.setProperty('--c', ink(c)); box.append(b); }
  box.addEventListener('keydown', (e) => { const l = [...box.children], i = l.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); e.stopPropagation(); l[(to + l.length) % l.length].focus(); } });
  return box;
}
/** Text with its links made into links. Only addresses of the web and of email become one. */
function linked(text) {
  const out = [], re = /\bhttps?:\/\/[^\s<>"'“”]+|\b[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,5}\b/g;
  let at = 0;
  for (const m of text.slice(0, 50000).matchAll(re)) {
    let s = m[0]; while (/[.,;:!?)\]]$/.test(s) && !(s.endsWith(')') && s.includes('('))) s = s.slice(0, -1);
    out.push(text.slice(at, m.index), link(s.includes('://') ? s : `mailto:${s}`, s)); at = m.index + s.length;
  }
  out.push(text.slice(at));
  return out.filter((x) => x !== '');
}
function link(to, text) {
  let u; try { u = new URL(to); } catch { return text; }
  return /^(https?|mailto):$/.test(u.protocol) ? h('a', { href: u.href, target: '_blank', rel: 'noopener noreferrer' }, text) : text;
}
function choice(options, now, label, changed) {
  const s = h('select', { class: 'alcal-field', 'aria-label': label }, options.map((o) => (o.group ? h('optgroup', { label: o.group }, o.list.map(([v, t]) => h('option', { value: v }, t))) : h('option', { value: o[0] }, o[1]))));
  s.value = now; s.addEventListener('change', () => changed(s.value));
  return s;
}
function tick(text, on, changed) { const i = h('input', { type: 'checkbox' }); i.checked = !!on; i.addEventListener('change', () => changed(i.checked)); return h('label', { class: 'alcal-tick' }, i, h('span', {}, text)); }

Calendar.ui = { mark, ink, button, round, Layer, SmallMonth, dayField, timeField, readTime, long, colours, linked, link, choice, tick, still, touch, EASE, DRAWN };
})();
