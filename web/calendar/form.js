// What opens for one event: a small card to read, a line to write a new one, and the form with everything. The form shows what it does in the calendar behind
// it, and nothing is kept before somebody says so.
'use strict';

(() => {
const { DAY, WD, dayOf, dateOf, daysIn, weekday, dayWords, clock, clocks, facts, onDate, cleanEvent, whenOf, whenWords, readRule, writeRule, ruleWords, movedRule, forDays, forTimes, toWall, toUtc, isLate, sameValue: same, plainNotes, zoneCity, zoneShort, findZone, address, NAMES, MONTHS, ordinal, mod } = Calendar;
const { mark, ink, button, round, dayField, timeField, colours, linked, link, choice, tick, long } = Calendar.ui;
const div = Math.floor, WHENS = ['at', 'to', 'zone', 'toZone'];
const line = (name, ...kids) => h('div', { class: 'alcal-line-of' }, mark(name), h('div', {}, kids));

// ---- words for things ------------------------------------------------------------------------------------------------------------------------

/** 10 minutes before, or for whole days, the day before at 17:00. */
function remindWords(m, day, how) {
  if (!day) return m === 0 ? 'When it begins' : m < 0 ? `${long(-m)} after it begins` : `${m % (7 * DAY) === 0 ? `${m / 7 / DAY} ${m === 7 * DAY ? 'week' : 'weeks'}` : long(m)} before`;
  const n = Math.ceil(m / DAY), at = clock(mod(-m, DAY), how);
  return n <= 0 ? (n === 0 ? `On the day at ${at}` : `${-n} ${n === -1 ? 'day' : 'days'} later at ${at}`) : n === 1 ? `The day before at ${at}` : n === 7 ? `A week before at ${at}` : `${n} days before at ${at}`;
}
const REMIND = [0, 5, 10, 15, 30, 60, 120, DAY, 2 * DAY, 7 * DAY], REMIND_DAY = [-540, 420, 900, 2340, 9540];
const ANSWER = { yes: ['Coming', 'check'], maybe: ['Maybe', 'time'], no: ['Not coming', 'close'], open: ['No answer yet', 'more'] };
const nameOf = (g, mail) => g?.name || mail;

/** A field for a time zone. Cities can be typed, and the time that it is there now stands beside each. */
function zoneField(app, zone, label, changed, none, when = app.now) {
  let now = zone, pop = null, box = null;
  const say = (z) => (z ? `${zoneCity(z)} (${zoneShort(z, when)})` : none), field = h('input', { class: 'alcal-field', role: 'combobox', 'aria-expanded': 'false', 'aria-label': label, autocomplete: 'off', spellcheck: 'false', value: say(zone) || '' });
  let all = null;
  const zones = () => (all ??= ['UTC', ...(Intl.supportedValuesOf?.('timeZone') || [])].map((z) => [z, Calendar.foldText(z.replace(/[_/]/g, ' '))]));
  const set = (z) => { now = z; field.value = say(z) || ''; pop?.close(true); changed(z); };
  const fill = (text) => {
    const words = Calendar.foldText(text).split(/[\s/]+/).filter(Boolean), exact = findZone(text), l = zones().filter(([z, t]) => z === exact || words.every((w) => t.includes(w))).slice(0, 80);
    box.replaceChildren(...(none && !text ? [h('button', { type: 'button', role: 'option', tabindex: '-1', onclick: () => set(undefined) }, none)] : []), ...l.map(([z]) => h('button', { type: 'button', role: 'option', tabindex: '-1', onclick: () => set(z) }, h('span', {}, zoneCity(z), h('small', {}, z.includes('/') ? z.split('/')[0] : '')), h('small', {}, clock(div(toWall(z, app.now)), app.clock)))), ...(l.length ? [] : [h('p', {}, 'No place is called that. Try a larger city nearby.')]));
  };
  const open = () => { if (pop) return; box = h('div', { class: 'alcal-times alcal-zones', role: 'listbox' }); fill(''); pop = app.layer.popup(field, box, { focus: false, inside: true, label, shut: () => { pop = null; field.value = say(now) || ''; } }); };
  field.addEventListener('focus', () => field.select()); field.addEventListener('click', open); field.addEventListener('input', () => { open(); fill(field.value); });
  field.addEventListener('blur', () => setTimeout(() => { if (pop && !pop.box.contains(document.activeElement) && document.activeElement !== field) pop.close(true); }, 150));
  field.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); open(); box.querySelector('button')?.focus(); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); box?.querySelector('button')?.click(); } else if (e.key === 'Escape' && pop) { e.stopPropagation(); e.preventDefault(); pop.close(true); } else if (e.key === 'Tab') pop?.close(true); });
  return field;
}

// ---- how something repeats -----------------------------------------------------------------------------------------------------------------------

/** The usual rules for something that begins on a day, as [rule, words]. */
function usualRules(day, first) {
  const [, m, d] = dateOf(day), w = WD[weekday(day)], n = div((d - 1) / 7) + 1, last = d + 7 > daysIn(dateOf(day)[0], m), l = ['FREQ=DAILY', `FREQ=WEEKLY;BYDAY=${w}`, 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', `FREQ=WEEKLY;INTERVAL=2;BYDAY=${w}`, `FREQ=MONTHLY;BYMONTHDAY=${d}`, ...(n < 5 ? [`FREQ=MONTHLY;BYDAY=${n}${w}`] : []), ...(last ? [`FREQ=MONTHLY;BYDAY=-1${w}`] : []), 'FREQ=YEARLY'];
  return l.map((r) => [r, ruleWords(r, day * DAY, first)]);
}
/** The part of the form where a rule can be put together. `changed(rule)` hears of every change. */
function ruleMaker(app, rule, day, changed, old) {
  const r = { every: 1, freq: 'WEEKLY', ...(readRule(rule || '') || {}) }, el = h('div', { class: 'alcal-rule' }), [y, m, d] = dateOf(day), n = div((d - 1) / 7) + 1, last = d + 7 > daysIn(y, m);
  let ends = r.until !== undefined ? 'until' : r.times ? 'times' : 'never', until = r.until ?? Calendar.laterMonth(day, 3), times = r.times || 10, days = new Set(r.freq === 'WEEKLY' && r.days ? r.days.map(([, w]) => w) : [weekday(day)]), by = r.freq === 'MONTHLY' && r.days?.[0]?.[0] ? (r.days[0][0] < 0 ? 'last' : 'nth') : r.freq === 'MONTHLY' && r.dates?.[0] === -1 ? 'end' : 'date';
  let every = r.every, freq = r.freq;
  const tell = () => { const x = { freq, every, wkst: old ? r.wkst ?? 1 : app.first }; if (freq === 'WEEKLY') x.days = [...days].sort((a, b) => mod(a - app.first, 7) - mod(b - app.first, 7)).map((w) => [0, w]); if (freq === 'MONTHLY') { if (by === 'date') x.dates = [d]; else if (by === 'end') x.dates = [-1]; else x.days = [[by === 'last' ? -1 : n, weekday(day)]]; } if (ends === 'until') x.until = until; if (ends === 'times') x.times = times; changed(writeRule(x)); };
  const draw = () => {
    const num = h('input', { class: 'alcal-field alcal-number', type: 'text', inputmode: 'numeric', 'aria-label': 'Every how many', value: String(every) });
    num.addEventListener('input', () => { const v = parseInt(num.value, 10); if (v > 0 && v < 1000) { every = v; tell(); } }); num.addEventListener('blur', () => { num.value = String(every); });
    const unit = choice([['DAILY', 'days'], ['WEEKLY', 'weeks'], ['MONTHLY', 'months'], ['YEARLY', 'years']], freq, 'Days, weeks, months or years', (v) => { freq = v; tell(); draw(); el.querySelector('select').focus(); });
    const rowsOf = [h('div', { class: 'alcal-inline' }, 'Every', num, unit)];
    if (freq === 'WEEKLY') rowsOf.push(h('div', { class: 'alcal-weekdays', role: 'group', 'aria-label': 'On these days' }, Array.from({ length: 7 }, (_, i) => { const w = (app.first + i) % 7; const b = h('button', { type: 'button', 'aria-pressed': String(days.has(w)), 'aria-label': NAMES[w], title: NAMES[w], onclick: () => { if (days.has(w) && days.size > 1) days.delete(w); else days.add(w); b.setAttribute('aria-pressed', String(days.has(w))); tell(); } }, NAMES[w].slice(0, 2)); return b; })));
    if (freq === 'MONTHLY') rowsOf.push(h('div', { class: 'alcal-inline' }, 'On', choice([['date', `the ${ordinal(d)}`], ...(n < 5 ? [['nth', `the ${Calendar.nthWord(n)} ${NAMES[weekday(day)]}`]] : []), ...(last ? [['last', `the last ${NAMES[weekday(day)]}`]] : []), ...(d === daysIn(y, m) || by === 'end' ? [['end', 'the last day of the month']] : [])], by, 'Which day of the month', (v) => { by = v; tell(); })));
    const more = [];
    if (ends === 'until') more.push(dayField(app, until, 'The last day', (v) => { until = Math.max(day, v); tell(); }).el);
    if (ends === 'times') { const t = h('input', { class: 'alcal-field alcal-number', type: 'text', inputmode: 'numeric', 'aria-label': 'How many times', value: String(times) }); t.addEventListener('input', () => { const v = parseInt(t.value, 10); if (v > 0 && v < 10000) { times = v; tell(); } }); more.push(t, 'times'); }
    rowsOf.push(h('div', { class: 'alcal-inline' }, choice([['never', 'It goes on'], ['until', 'Until'], ['times', 'After']], ends, 'When it ends', (v) => { ends = v; tell(); draw(); }), more));
    el.replaceChildren(...rowsOf);
  };
  draw();
  return { el, tell };
}

// ---- the form ---------------------------------------------------------------------------------------------------------------------------------------------

class Form {
  /** `at` is { id, key } of an event that is there, or null for a new one, and then `event` is what is known of it. */
  constructor(app, at, event) {
    this.app = app; this.at = at; this.own = false; this.custom = false; this.steps = 0;
    this.orig = at ? this.read() : null; this.now = { ...(this.orig || event) };
    if (this.now.notes) this.now.notes = plainNotes(this.now.notes);
    this.wasNotes = this.now.notes; this.start0 = this.now.at;
    this.el = h('div', { class: 'alcal-form', role: 'dialog', 'aria-label': at ? 'Edit the event' : 'New event' });
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); this.keep(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.leave(); } });
    this.draw();
  }
  read() { const e = this.app.book.events.get(this.at.id); if (!e) return null; const f = facts(e), x = f.repeats || e.changed ? onDate(e, this.at.key ?? Calendar.keyOf(e, f.start)) : e; return { ...x, repeat: e.repeat, uid: e.uid }; }
  /** Only what is different from the event as it was. A time is one thing, whatever part of it has changed. */
  get diff() {
    const a = this.orig || {}, b = this.now, out = {};
    for (const k of ['title', 'place', 'link', 'lead', 'color', 'free', 'secret', 'remind', 'guests', 'by', 'repeat', 'cal', 'others', 'mine']) if (!same(a[k] ?? undefined, clean(b[k]))) out[k] = clean(b[k]);
    if ((b.notes || '') !== (this.wasNotes || '') || (!this.orig && b.notes)) out.notes = b.notes || undefined;
    const w = whenOf(cleanEvent({ id: 'x', ...pickWhen(b) }));
    if (!this.orig || !same(w, whenOf(cleanEvent({ id: 'x', ...pickWhen(a) })))) Object.assign(out, { to: undefined, zone: undefined, toZone: undefined }, w);
    return out;
  }
  get dirty() { const d = this.diff; return this.at ? Object.keys(d).length > 0 : !!(this.now.title || this.now.place || this.now.notes || this.now.guests); }
  facts() { return facts(cleanEvent({ id: 'x', ...pickWhen(this.now) })); }
  set(change, redraw) { Object.assign(this.now, change); this.show(); if (redraw) this.draw(redraw); else this.head(); }
  show() { this.app.trying(this.now, this.at); }
  head() { const off = this.at && !this.dirty && !this.steps; if (this.saver) this.saver.disabled = !!off; }

  // ---- times
  times(a, b, f = this.facts()) { return { to: undefined, zone: undefined, toZone: undefined, ...forTimes(a, b, f.zone, this.now.toZone) }; }
  setStart(a) { const f = this.facts(), by = a - f.start; this.fit(f, a); this.set(f.day ? { to: undefined, ...forDays(div(a / DAY), div(a / DAY) + (f.end - f.start) / DAY - 1) } : this.times(a, f.end + by), 'when'); }
  setEnd(b) { const f = this.facts(); if (f.day) { const d = div(b / DAY), s = div(f.start / DAY); this.set({ to: undefined, ...(d < s ? forDays(d, d) : forDays(s, d)) }, 'when'); } else if (toUtc(f.toZone, b) < toUtc(f.zone, f.start)) { if (div(b / DAY) === div(f.start / DAY)) this.set(this.times(f.start, b + DAY), 'when'); else this.set(this.times(b - (f.end - f.start), b), 'when'); } else this.set(this.times(f.start, b), 'when'); }
  /** A rule that was chosen here goes along when the day changes, so "every Friday" becomes "every Saturday". */
  fit(f, a) { if (this.now.repeat && this.now.repeat !== this.orig?.repeat) this.now.repeat = movedRule(this.now.repeat, div(f.start / DAY), div(a / DAY)); }
  setDay(on) {
    const f = this.facts(), d = div(f.start / DAY), { app } = this;
    if (on) { this.timed = [mod(f.start, DAY), f.end - f.start, this.now.zone, this.now.toZone]; this.set({ zone: undefined, toZone: undefined, to: undefined, ...forDays(d, Math.max(d, div((f.end - 1) / DAY))), free: this.at ? this.now.free : true, remind: this.now.remind && this.now.remind.length ? undefined : this.now.remind }, 'when'); } else { const [t, l, z, z2] = this.timed || [app.nextHalf(), app.long, app.zone], n = (f.end - f.start) / DAY - 1, e = Math.max(d * DAY + t + 15, (l < DAY ? d + n : d) * DAY + t + l); this.now.toZone = z2; this.set({ to: undefined, ...forTimes(d * DAY + t, e, z || app.zone, z2), free: this.at ? this.now.free : undefined }, 'when'); }
    this.draw('remind'); this.draw('last');
  }

  // ---- drawing
  draw(part) {
    if (!part) {
      this.parts = {};
      const title = h('input', { class: 'alcal-title-field', 'data-first': true, placeholder: 'Title', 'aria-label': 'Title', maxlength: '1000', value: this.now.title || '' });
      title.addEventListener('input', () => this.set({ title: title.value })); title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.keep(); } });
      this.saver = button('Save', () => this.keep(), 'solid');
      const more = this.at ? round('drop', 'Delete', () => this.app.remove(this.app.book.shown(this.at.id, this.at.key), this.saver)) : null;
      for (const k of ['others', 'when', 'repeat', 'place', 'guests', 'remind', 'last']) this.parts[k] = h('div', { class: `alcal-part alcal-part-${k}` });
      const notes = h('textarea', { class: 'alcal-field', rows: '3', placeholder: 'Notes', 'aria-label': 'Notes', maxlength: '100000' }); notes.value = this.now.notes || '';
      const grow = () => { notes.style.height = 'auto'; notes.style.height = `${Math.min(320, notes.scrollHeight + 2)}px`; }; notes.addEventListener('input', () => { grow(); this.set({ notes: notes.value }); });
      const P = this.parts;
      this.body = h('div', { class: 'alcal-form-body' }, title, P.others, line('time', P.when), line('repeat', P.repeat), line('place', P.place), line('people', P.guests), line('bell', P.remind), line('notes', notes), line('calendar', P.last));
      this.el.replaceChildren(h('header', {}, round('close', 'Close', () => this.leave()), h('span', {}), more, this.saver), this.body);
      for (const k of Object.keys(P)) this.draw(k);
      requestAnimationFrame(grow);
      this.head();
      return;
    }
    const el = this.parts[part], had = el.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
    el.replaceChildren(...[this[`${part}Part`]()].flat().filter(Boolean));
    if (had) el.querySelector(`[aria-label="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
    if (part === 'when') this.draw('repeat');
    this.head();
  }
  whenPart() {
    const { app, now } = this, f = this.facts(), a = div(f.start / DAY), b = f.day ? f.end / DAY - 1 : div(f.end / DAY), all = tick('All day', f.day, (v) => this.setDay(v)), from = dayField(app, a, 'First day', (d) => this.setStart(d * DAY + mod(f.start, DAY))), out = [];
    out.push(h('div', { class: 'alcal-inline alcal-first' }, from.el, all));
    if (f.day) out.push(h('div', { class: 'alcal-inline' }, h('span', { class: 'alcal-to' }, 'to'), dayField(app, b, 'Last day', (d) => this.setEnd(d * DAY)).el));
    else {
      const t1 = timeField(app, mod(f.start, DAY), 'Begins at', (m) => this.setStart(a * DAY + m)), t2 = timeField(app, mod(f.end, DAY), 'Ends at', (m) => this.setEnd((a === b || m > mod(f.start, DAY) ? a : a + 1) * DAY + m), () => mod(f.start, DAY)), away = b !== a;
      out.push(h('div', { class: 'alcal-inline' }, t1.el, 'to', t2.el, away && dayField(app, b, 'Last day', (d) => this.setEnd(d * DAY + mod(f.end, DAY))).el));
      const u = toUtc(f.zone, f.start, f.late), other = this.zones || (now.zone && now.zone !== app.zone) || now.toZone;
      if (other) {
        out.push(h('div', { class: 'alcal-inline alcal-zone' }, zoneField(app, now.zone, 'Time zone', (z) => { this.now.zone = z; const g = this.facts(); this.set(this.times(g.start, g.end, { ...g, zone: z }), 'when'); }, 'The time wherever you are', u), now.toZone || this.ends2 ? ['to', zoneField(app, now.toZone || now.zone, 'Time zone of the end', (z) => { this.now.toZone = z; this.set({ to: undefined, ...forTimes(f.start, f.end, this.now.zone, z) }, 'when'); }, undefined, u)] : button('Ends elsewhere', () => { this.ends2 = true; this.draw('when'); }, 'quiet alcal-small-button')));
        const e = toUtc(f.toZone, f.end, f.toLate); if (e < u) out.push(h('p', { class: 'alcal-hint alcal-wrong' }, 'It ends before it begins. Have a look at the zones.'));
        else if (now.zone && now.zone !== app.zone) out.push(h('p', { class: 'alcal-hint' }, `That is ${whenWords(app.shownOf(now), { clock: app.clock, today: app.today })} here.`));
      }
      // A time that the clocks leave out or have twice
      if (toWall(f.zone, u) !== f.start) out.push(h('p', { class: 'alcal-hint' }, `The clocks go forward then, and ${clock(f.start, app.clock)} is left out. It begins at ${clock(toWall(f.zone, u), app.clock)}.`));
      else if (isLate(f.zone, toUtc(f.zone, f.start, true))) out.push(h('p', { class: 'alcal-hint' }, `The clocks go back then, and ${clock(f.start, app.clock)} comes twice. It begins the ${f.late ? 'second' : 'first'} time. `, button(`Take the ${f.late ? 'first' : 'second'}`, () => this.set({ to: undefined, ...forTimes(f.start, f.end, now.zone, now.toZone, !f.late, f.toLate) }, 'when'), 'link')));
    }
    if (!f.day && !this.zones && (!now.zone || now.zone === app.zone) && !now.toZone) out.push(button('Time zone', () => { this.zones = true; this.draw('when'); this.parts.when.querySelector('.alcal-zone input')?.focus(); }, 'quiet alcal-small-button'));
    return out;
  }
  repeatPart() {
    const { app, now } = this, day = div(this.facts().start / DAY);
    if (this.orig?.part || (this.at && app.book.events.get(this.at.id)?.part)) return h('p', { class: 'alcal-hint' }, 'You were invited to this date of a repeating event only.');
    // If only the day has changed, the rule moves with it once this is kept, and is shown that way.
    const rule = now.repeat && now.repeat === this.orig?.repeat ? movedRule(now.repeat, div(facts(cleanEvent({ id: 'x', ...pickWhen(this.orig) })).start / DAY), day) : now.repeat, l = usualRules(day, app.first), words = rule && ruleWords(rule, day * DAY, app.first), here = !rule || l.some(([r]) => r === rule);
    const el = [choice([['', 'Doesn’t repeat'], ...l, ...(here || this.custom ? [] : [[rule, words]]), ['+', this.custom ? 'As set here' : 'In another way …']], this.custom ? '+' : rule || '', 'Repeats', (v) => { this.custom = v === '+'; if (v === '+') { this.now.repeat ||= l[1][0]; this.set({}, 'repeat'); this.parts.repeat.querySelector('.alcal-number')?.focus(); } else this.set({ repeat: v || undefined }, 'repeat'); })];
    if (this.custom) { const say = h('p', { class: 'alcal-hint' }, words || ''), make = ruleMaker(app, rule, day, (r) => { this.set({ repeat: r }); say.textContent = ruleWords(r, day * DAY, app.first); }, !!now.repeat && now.repeat === this.orig?.repeat); el.push(make.el, say); }
    return el;
  }
  placePart() {
    const field = (k, name, more = {}) => { const i = h('input', { class: 'alcal-field', placeholder: name, 'aria-label': name, maxlength: '2000', value: this.now[k] || '', ...more }); i.addEventListener('input', () => this.set({ [k]: i.value.trim() || undefined })); return i; };
    const { meet } = this.app.options, { now } = this;
    if (now.lead && now.link) {
      const kinds = choice([[0, 'You let people in'], [1, 'Anybody with the link comes in']], +(meet ? meet.isFree(now.lead) : 0), 'Who comes in', (v) => meet.other(now.lead, v === 1).then((m) => { if (m) this.set(m, 'place'); }, (e) => this.app.layer.toast(e.message)));
      return [field('place', 'Place'), h('div', { class: 'alcal-inline' }, h('span', { class: 'alcal-meet' }, 'Meeting'), meet && kinds, button('Copy the link', () => navigator.clipboard.writeText(now.link).then(() => this.app.layer.toast('Copied')), 'quiet alcal-small-button'), round('close', 'Take the meeting off', () => this.set({ link: undefined, lead: undefined }, 'place')))];
    }
    const adds = meet && !now.link && !this.linkOpen && (!now.by || this.app.isMe(now.by.mail)) && button('Add a meeting', (e) => { const b = e.currentTarget; b.disabled = true; meet.make().then((m) => { if (m) this.set(m, 'place'); else b.disabled = false; }, (x) => { b.disabled = false; this.app.layer.toast(x.message); }); }, 'quiet alcal-small-button');
    return [field('place', 'Place'), adds, now.link || this.linkOpen ? field('link', 'Link for a call', { inputmode: 'url' }) : button('Add a link for a call', () => { this.linkOpen = true; this.draw('place'); this.parts.place.querySelectorAll('input')[1].focus(); }, 'quiet alcal-small-button')];
  }
  guestsPart() {
    const { app, now } = this, g = now.guests || {}, me = app.me, mine = !now.by || app.isMe(now.by.mail), add = h('input', { class: 'alcal-field', placeholder: 'Guests, by email address', 'aria-label': 'Add a guest', autocomplete: 'off', inputmode: 'email' });
    const list = Object.entries(g).map(([mail, x]) => h('div', { class: 'alcal-guest' }, h('span', {}, nameOf(x, mail), h('small', {}, app.isMe(mail) ? 'You' : (ANSWER[x.answer] || ANSWER.open)[0], now.by?.mail === mail && !app.isMe(mail) ? ', made it' : '')), mine && !app.isMe(mail) && round('close', `Take ${nameOf(x, mail)} off`, () => { const n = { ...g }; delete n[mail]; this.set({ guests: Object.keys(n).some((m) => !app.isMe(m)) ? n : undefined }, 'guests'); })));
    if (!mine) return [...list, h('p', { class: 'alcal-hint' }, `${nameOf(now.by, now.by.mail)} made this event. What you change here is only changed for you.`)];
    const take = () => {
      const n = { ...g }; let bad = '';
      for (const t of add.value.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) { const m = /^(.*?)<([^<>]+)>$/.exec(t), mail = address(m ? m[2] : t); if (!mail) { bad ||= t; continue; } n[mail] ??= m && m[1].trim() ? { name: m[1].trim().replace(/^"|"$/g, '').slice(0, 400) } : {}; }
      if (bad) app.layer.toast(`“${bad.slice(0, 60)}” isn’t an email address`);
      if (Object.keys(n).length === Object.keys(g).length) return;
      if (me[0] && !n[me[0].mail]) n[me[0].mail] = { ...(me[0].name && { name: me[0].name }), answer: 'yes' };
      this.set({ guests: n, ...(me[0] && { by: { ...me[0] } }) }, 'guests'); this.parts.guests.querySelector('[aria-label="Add a guest"]').focus();
    };
    add.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); e.stopPropagation(); if (add.value.trim()) take(); else if (e.key === 'Enter') this.keep(); } }); add.addEventListener('change', () => { if (add.value.trim()) take(); });
    return [...list, add, list.length > 0 && h('p', { class: 'alcal-hint' }, app.options.send ? 'When you have saved this, you can write to them.' : 'This calendar can’t write to anybody. Once it is saved, you can give your guests the invitation as a file.')];
  }
  remindPart() {
    const { app, now } = this, f = this.facts(), l = now.remind || [], usual = f.day ? REMIND_DAY : REMIND, put = (n) => this.set({ remind: n.length ? [...new Set(n)].sort((a, b) => a - b) : undefined }, 'remind');
    return [...l.map((m, i) => h('div', { class: 'alcal-inline' }, choice([...new Set([...usual, m])].sort((a, b) => a - b).map((x) => [x, remindWords(x, f.day, app.clock)]), m, `Reminder ${i + 1}`, (v) => put(l.map((x, k) => (k === i ? +v : x)))), round('close', 'Take this reminder off', () => put(l.filter((_, k) => k !== i))))), l.length < 5 && button(l.length ? 'Another reminder' : 'Add a reminder', () => { put([...l, usual.find((x) => !l.includes(x) && (f.day || x >= 10)) ?? 0]); this.parts.remind.querySelectorAll('select')[(this.now.remind || []).length - 1]?.focus(); }, 'quiet alcal-small-button'), l.length > 0 && h('p', { class: 'alcal-hint' }, 'You are reminded while a calendar is open. When none is open, nothing can remind you.')];
  }
  lastPart() {
    const { app, now } = this, cals = app.book.calsInOrder();
    return [cals.length > 1 && choice(cals.map((c) => [c.cal, c.name || 'No name']), app.book.calOf(now)?.cal, 'Calendar', (v) => this.set({ cal: v })), colours(now.color, (c) => this.set({ color: c }), 'The color of the calendar'), h('div', { class: 'alcal-inline' }, choice([['', 'You are busy then'], ['1', 'You are free then']], now.free ? '1' : '', 'Busy or free', (v) => this.set({ free: v ? true : undefined })), tick('Private', now.secret, (v) => this.set({ secret: v || undefined })))];
  }
  othersPart() { return othersOf(this.app, this.now, (field, value, use) => { const others = this.now.others.filter(([k, v]) => !(k === field && same(v, value))), change = { others: others.length ? others : undefined }; if (use) Object.assign(change, field === 'when' ? { to: undefined, zone: undefined, toZone: undefined, ...value } : { [field]: value }); this.set(change); this.draw(); this.show(); }); }

  // ---- keeping it
  /** Asks which dates are meant if there are several, and keeps it. */
  async keep() {
    const { app } = this;
    if (this.asking) return;
    const add = this.parts.guests.querySelector('[aria-label="Add a guest"]'); if (add?.value.trim()) { add.dispatchEvent(new Event('change')); if (add.isConnected && add.value.trim()) return; }
    if (this.at && !this.dirty && !this.steps) { app.closeForm(); return; }
    this.back(); // what was only written down so that it isn't lost
    const d = this.diff, e = this.at && app.book.events.get(this.at.id);
    let scope = 'all';
    if (e && Calendar.several(e) && !e.part) { this.asking = true; scope = await app.which('Change', this.saver, 'cal' in d || 'repeat' in d ? ['later', 'all'] : undefined); this.asking = false; if (!scope) { this.show(); return; } }
    app.closeForm(true);
    if (e) app.changed(this.at, scope, d); else { const { id, uid, ...n } = this.now; app.added(cleanNew({ ...n, notes: n.notes || undefined })); }
  }
  /** Writes down what is in the form, so that it isn't lost if the window goes away. The form stays, and Cancel still takes it back. */
  commit() {
    if (!this.dirty) return false;
    const { app } = this, d = this.diff;
    if (this.at && app.book.events.get(this.at.id)) { const e = app.book.events.get(this.at.id), all = !Calendar.several(e) || 'repeat' in d || 'cal' in d; this.at0 ??= this.at; this.at = app.book.change(this.at.id, this.at.key, all ? 'all' : 'one', d) || this.at; } else { const { id, uid, ...n } = this.now; const e = app.book.add(cleanNew(n)); this.fresh = true; this.at = { id: e.id, key: null }; }
    this.steps++; this.top = app.book.undos.at(-1); this.orig0 ??= this.orig; this.notes0 ??= this.wasNotes; this.orig = this.read(); this.wasNotes = this.now.notes;
    return true;
  }
  /** Takes back what commit() has written, if nothing else has happened since. */
  back() {
    const { app } = this;
    if (!this.steps || app.book.undos.at(-1) !== this.top) { this.steps = 0; return false; }
    while (this.steps > 0) { app.book.undo(); this.steps--; }
    if (this.fresh) { this.at = null; this.orig = null; this.fresh = false; } else { this.at = this.at0 || this.at; this.orig = this.read(); }
    this.wasNotes = this.orig ? plainNotes(this.orig.notes || '') || undefined : undefined; this.at0 = this.top = null;
    return true;
  }
  leave() {
    const { app } = this;
    if (!this.dirty && !this.steps) { app.closeForm(); return; }
    const box = app.layer.dialog('Keep what you changed?', h('p', {}, this.at && !this.fresh ? 'This event has changes that aren’t kept yet.' : 'This event isn’t in your calendar yet.'), [button('Don’t keep it', () => { box.close(true); const was = this.back(); app.closeForm(); if (was) app.kept(); }), button('Go on', () => box.close()), button('Save', () => { box.close(true); this.keep(); }, 'solid')]);
  }
  /** Somebody else has changed the file. What was typed here stays. */
  renew() {
    const d = this.diff, was = this.now;
    if (!this.at) return;
    const o = this.read();
    if (!o) { this.orig = null; this.at = null; this.gone = true; this.app.layer.toast('Somebody has deleted this event. If you save it, it is there again'); this.head(); return; }
    this.orig = o; this.now = { ...o, notes: o.notes ? plainNotes(o.notes) : undefined }; const notes0 = this.now.notes; for (const [k, v] of Object.entries(d)) this.now[k] = v; this.wasNotes = notes0;
    if (same(was, this.now)) return;
    const el = document.activeElement, on = this.el.contains(el) && el.getAttribute('aria-label'), sel = on && 'selectionStart' in el ? [el.selectionStart, el.selectionEnd, el.value] : null;
    this.draw(); if (on) { const n = this.el.querySelector(`[aria-label="${CSS.escape(on)}"]`); n?.focus({ preventScroll: true }); if (sel && n && 'setSelectionRange' in n) try { n.setSelectionRange(sel[0], sel[1]); } catch { /* not a text field */ } }
    this.show();
  }
}
const clean = (v) => (v === '' || v === null || v === false || (Array.isArray(v) && !v.length) ? undefined : v);
/** A new event as it goes into the file, which gives it a name of its own. The first date is one that its rule has. */
const cleanNew = (e) => { const { id, ...x } = cleanEvent({ id: 'x', ...e }); return x.repeat ? { ...x, to: undefined, zone: undefined, toZone: undefined, ...Calendar.firstDate(whenOf(x), x.repeat) } : x; };
const pickWhen = (e) => Object.fromEntries(WHENS.filter((k) => e[k] !== undefined).map((k) => [k, e[k]]));
/** What two people have written into the same place at the same time. The other one is kept until somebody chooses. */
function othersOf(app, e, pick) {
  const NAME = { title: 'title', place: 'place', link: 'link', repeat: 'repeating', when: 'time' };
  return (e.others || []).map(([k, v]) => h('div', { class: 'alcal-other' }, h('p', {}, `Another ${NAME[k] || k} was written at the same time. `, h('strong', {}, k === 'when' ? whenWords(app.shownOf({ ...v }), { clock: app.clock, today: app.today }) : k === 'repeat' ? (v ? ruleWords(v, facts(cleanEvent({ id: 'x', ...pickWhen(e) })).start, app.first) : 'Doesn’t repeat') : String(v ?? 'Nothing'))), !app.readonly && h('div', { class: 'actions' }, button('Take that one', () => pick(k, v, true)), button('Leave it as it is', () => pick(k, v, false)))));
}

// ---- the card -------------------------------------------------------------------------------------------------------------------------------------------------------

/** What there is to know about one event. */
function card(app, s) {
  const { e } = s, series = app.book.events.get(s.id), cal = app.book.calOf(series), f = facts(series), guests = Object.entries(e.guests || {}), mine = !e.by || app.isMe(e.by.mail), dot = h('i', { class: 'alcal-dot' }), hrs = e.zone && !s.day && e.zone !== app.zone && zoneShort(e.zone, s.from) !== zoneShort(app.zone, s.from);
  dot.style.setProperty('--c', ink(e.color || cal?.color));
  const asked = !app.readonly && !mine && (e.mine || e.guests) && e.state !== 'cancelled', out = [];
  if (e.others) out.push(...othersOf(app, e, (k, v, use) => app.settle(s, k, v, use)));
  if (e.state === 'cancelled') out.push(h('p', { class: 'alcal-hint alcal-wrong' }, 'This has been canceled.'));
  if (e.place) out.push(line('place', h('p', {}, linked(e.place))));
  const { meet } = app.options;
  if (e.link && e.lead && meet) out.push(line('link', h('p', {}, button('Start the meeting', () => meet.start(e.lead), 'solid alcal-small-button'), ' ', button('Copy the link', () => navigator.clipboard.writeText(e.link).then(() => app.layer.toast('Copied')), 'quiet alcal-small-button'))));
  else if (e.link) { const l = /^https?:/i.test(e.link) ? link(e.link, 'Join the call') : h('p', {}, e.link); if (meet) l.addEventListener('click', (x) => { if (meet.join(e.link)) x.preventDefault(); }); out.push(line('link', l)); if (e.lead) out.push(h('p', { class: 'alcal-hint' }, 'Start this meeting from Drive in a browser on a computer. With the link you only come in as a guest.')); }
  if (e.notes) out.push(line('notes', h('p', { class: 'alcal-notes' }, linked(plainNotes(e.notes)))));
  if (guests.length) { const n = (a) => guests.filter(([, g]) => (g.answer || 'open') === a).length, some = ['yes', 'maybe', 'no', 'open'].filter(n).map((a) => `${n(a)} ${{ yes: 'coming', maybe: 'maybe', no: 'not coming', open: 'haven’t answered' }[a]}`.replace('1 haven’t', '1 hasn’t')); out.push(line('people', h('p', {}, `${guests.length} ${guests.length === 1 ? 'guest' : 'guests'}`, h('small', {}, some.join(', '))), h('div', { class: 'alcal-guests' }, guests.slice(0, 200).map(([m, g]) => h('div', { class: `alcal-guest alcal-a-${g.answer || 'open'}` }, mark((ANSWER[g.answer] || ANSWER.open)[1]), h('span', {}, app.isMe(m) ? `${nameOf(g, m)} (you)` : nameOf(g, m), g.words ? h('small', {}, `“${g.words}”`) : null), h('span', { class: 'alcal-sr' }, (ANSWER[g.answer] || ANSWER.open)[0])))))); }
  if (e.remind?.length) out.push(line('bell', h('p', {}, e.remind.map((m) => remindWords(m, s.day, app.clock)).map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join(', '))));
  out.push(line('calendar', h('p', {}, cal?.name || 'No name', !mine && h('small', {}, `Made by ${nameOf(e.by, e.by.mail)}`), e.secret && h('small', {}, 'Private'))));
  const act = (name, label, f2) => round(name, label, f2);
  return h('div', { class: 'alcal-card' }, h('header', {}, !app.readonly && act('edit', 'Edit', () => app.edit(s)), !app.readonly && act('drop', 'Delete', (x) => app.remove(s, x.currentTarget)), act('more', 'More', (x) => app.eventMenu(s, x.currentTarget, true)), act('close', 'Close', () => app.layer.closeAll(false))),
    h('div', { class: 'alcal-card-body' }, h('div', { class: 'alcal-card-title' }, dot, h('h2', { class: e.state === 'cancelled' ? 'alcal-struck' : null }, e.title || 'No title'), h('p', {}, whenWords(s, { clock: app.clock, today: app.today })), hrs && h('p', { class: 'alcal-hint' }, `${clocks(mod(toWall(e.zone, s.from), DAY), mod(toWall(e.toZone || e.zone, s.to), DAY), app.clock)} in ${zoneCity(e.zone)}`), series.repeat && !series.part && h('p', { class: 'alcal-hint' }, ruleWords(series.repeat, f.start, app.first))), out),
    asked && h('footer', {}, h('span', {}, 'Are you going?'), h('div', { class: 'alcal-answers', role: 'group', 'aria-label': 'Are you going?' }, [['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'No']].map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(e.mine === k), onclick: () => app.answer(s, k) }, t)))));
}

// ---- a new one -----------------------------------------------------------------------------------------------------------------------------------------------------------

/**
 * A line for a new event. With `w`, somebody has drawn the time already and only the name is missing. Without, all of it can be written, and what was
 * understood stands below.
 */
function composer(app, w) {
  const typed = !w, field = h('input', { class: 'alcal-title-field', 'data-first': true, 'aria-label': typed ? 'New event, in your own words' : 'Title', placeholder: typed ? 'Lunch with Ana friday 12:30 to 14:00' : 'Title', maxlength: '500', autocomplete: 'off', spellcheck: typed ? 'false' : null }), say = h('div', { class: 'alcal-understood', 'aria-live': 'polite' }), cals = app.book.calsInOrder();
  let cal = app.book.home, now = null;
  const read = () => {
    if (!typed) { const e = { title: field.value.trim(), cal, ...app.whenOf(w), ...(w.day && { free: true }) }; return { ...e, remind: w.day ? undefined : app.book.head.remind }; }
    const g = Calendar.fromWords(field.value, { today: app.today, now: app.nowWall, zone: app.zone, long: app.long }), when = g.when || forTimes(app.nextSlot(), app.nextSlot() + app.long, app.zone), day = !when.at.includes('T');
    return { title: g.title, place: g.place, repeat: g.repeat, cal, ...when, ...(day && { free: true }), remind: g.remind || (day ? undefined : app.book.head.remind) };
  };
  const show = () => {
    now = read();
    const s = app.shownOf(now), l = [line('time', h('p', {}, whenWords(s, { clock: app.clock, today: app.today }), s.day && s.b - s.a === DAY ? h('small', {}, 'All day') : null))];
    if (now.repeat) l.push(line('repeat', h('p', {}, ruleWords(now.repeat, facts(cleanEvent({ id: 'x', ...pickWhen(now) })).start, app.first))));
    if (now.place) l.push(line('place', h('p', {}, now.place)));
    if (typed && now.remind?.length) l.push(line('bell', h('p', {}, now.remind.map((m) => remindWords(m, s.day, app.clock)).join(', '))));
    if (typed && field.value.trim()) l.unshift(h('strong', {}, now.title || 'No title'));
    say.replaceChildren(...l);
    save.disabled = typed && !field.value.trim();
    app.trying({ ...now, title: now.title || undefined }, null, !typed);
  };
  const keep = () => { now = read(); if (typed && !field.value.trim()) return; pop.kept = true; app.layer.closeAll(); app.added(cleanNew(now)); };
  const save = button('Save', keep, 'solid');
  field.addEventListener('input', () => { show(); pop?.put(); }); field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); keep(); } });
  const el = h('div', { class: `alcal-compose${typed ? ' alcal-typed' : ''}` }, field, say, cals.length > 1 && line('calendar', choice(cals.map((c) => [c.cal, c.name || 'No name']), cal, 'Calendar', (v) => { cal = v; show(); })), h('div', { class: 'actions end' }, button('More', () => { const e = read(); pop.kept = true; app.layer.closeAll(); app.form(null, e); }), save));
  let pop = null;
  return { el, show, opened(p) { pop = p; } };
}

Object.assign(Calendar.ui, { Form, card, composer, zoneField, remindWords, REMIND, usualRules, ruleMaker, line, cleanNew });
})();
