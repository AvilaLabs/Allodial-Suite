// An open file: every change that can be made to it, taking changes back, and finding things. Nothing here touches the page.
//
// Things in the file are never changed in place. A change puts a new one there and remembers the old one, so taking it back gives exactly what was. If somebody
// else has changed the same thing since, only the parts of this change are taken back.
'use strict';

(() => {
const { DAY, WD, dayOf, dateOf, daysIn, weekday, readDay, dayText, wallText, readFile, writeFile, cleanEvent, cleanCal, cleanHead, facts, keyOf, wallOfKey, onDate, shown, datesOf, inOrder, nextDate, lastDate, readRule, writeRule, repeatTimes, forDays, forTimes, firstDate, whenOf, sameValue: same, stamped, windowName, merging, here, tag, mod, SINGLE, WHEN } = Calendar;
const div = Math.floor;

class Book {
  constructor(bytes) {
    this.data = readFile(bytes); this.had = [this.data]; this.name = windowName();
    this.undos = []; this.redos = []; this.turn = 0; this.cache = new Map();
  }
  get events() { return this.data.events; }
  get cals() { return this.data.cals; }
  get head() { return this.data.head; }
  /** The zone in which everything is shown. */
  get zone() { return this.head.zone || here(); }
  bytes() { return writeFile(this.data); }
  calsInOrder() { return [...this.cals.values()].sort((a, b) => (a.order || 0) - (b.order || 0) || (a.cal < b.cal ? -1 : 1)); }
  calOf(e) { return this.cals.get(e.cal) || this.calsInOrder()[0]; }
  /** Where new events go. */
  get home() { const c = this.cals.get(this.head.home); return c && !c.off ? c.cal : (this.calsInOrder().find((x) => !x.off && !x.from) || c || this.calsInOrder()[0]).cal; }

  // ---- changing and taking back -------------------------------------------------------------------------------------------------------------

  put(list) {
    const d = { ...this.data, events: new Map(this.data.events), cals: new Map(this.data.cals) };
    for (const [kind, id, to] of list) if (kind === 'head') d.head = to; else if (to) d[kind].set(id, to); else d[kind].delete(id);
    this.data = d; this.turn++; this.cache.clear();
  }
  now(kind, id) { return kind === 'head' ? this.data.head : this.data[kind].get(id); }
  /** Does several things as one step. `list` has [kind, id, new one or undefined], and `say` is what it was, in a few words. */
  run(say, list, { quiet = false } = {}) {
    const step = [];
    for (const [kind, id, to] of list) { const from = this.now(kind, id); if (from !== to && !(from && to && same(from, to))) step.push([kind, id, from, to]); }
    if (!step.length) return null;
    this.put(step.map(([k, id, , to]) => [k, id, to]));
    if (quiet) return step;
    const u = { say, step };
    this.undos.push(u); if (this.undos.length > 500) this.undos.shift();
    this.redos = [];
    return u;
  }
  back(from, to) {
    const u = from.pop();
    if (!u) return null;
    const list = [], other = [];
    let left = 0;
    for (const [kind, id, a, b] of [...u.step].reverse()) {
      const cur = this.now(kind, id);
      let next;
      if (cur === b || (cur && b && same(cur, b))) next = a;
      else if (!cur || !a || !b) { left++; continue; } // somebody else has deleted it, or changed what this step had made
      else next = kind === 'events' ? merging.mergeEvent(b, a, cur) : kind === 'cals' ? cleanCal({ ...cur, ...parts(b, a) }) : cleanHead({ ...cur, ...parts(b, a) });
      list.push([kind, id, next]); other.push([kind, id, cur, next]);
    }
    this.put(list);
    to.push({ say: u.say, step: other });
    return { say: u.say, left, ids: other.filter((x) => x[0] === 'events').map((x) => x[1]) };
  }
  undo() { return this.back(this.undos, this.redos); }
  redo() { return this.back(this.redos, this.undos); }
  /** Marks what is here as saved by this window, and gives the bytes. */
  toSave() { this.data = stamped(this.data, this.name); this.keep(this.data); return this.bytes(); }
  /** The same bytes without marking anything. */
  asSaved() { return writeFile(stamped(this.data, this.name)); }
  keep(d) { this.had.push(d); if (this.had.length > 30) this.had.splice(1, 1); }
  /** Takes in what somebody else saved. Gives whether anything is new here, and whether there is anything here that they don't have. */
  take(bytes) {
    const other = readFile(bytes), was = this.data, met = merging.meet(this.had, was, other), a = writeFile(met);
    this.keep(other); this.data = met; this.turn++; this.cache.clear();
    return { changed: !Calendar.equalBytes(a, writeFile(was)), ahead: !Calendar.equalBytes(a, bytes) };
  }

  // ---- what is when ------------------------------------------------------------------------------------------------------------------------------

  /** Everything that touches the days from one to another, the last not included, in order. */
  between(from, to, { all = false } = {}) {
    const k = `${from} ${to} ${all} ${this.zone}`;
    let l = this.cache.get(k);
    if (l) return l;
    l = [];
    const off = new Set(all ? [] : [...this.cals.values()].filter((c) => c.off).map((c) => c.cal)), first = this.calsInOrder()[0]?.cal;
    for (const e of this.events.values()) if (!off.size || !off.has(this.cals.has(e.cal) ? e.cal : first)) for (const s of datesOf(e, from, to, this.zone)) l.push(s);
    l.sort(inOrder);
    if (this.cache.size > 60) this.cache.clear();
    this.cache.set(k, l);
    return l;
  }
  shown(id, key = null) { const e = this.events.get(id); if (!e) return null; const f = facts(e), k = f.repeats || e.changed ? key ?? keyOf(e, f.start) : null; return shown(e, k, this.zone); }
  find(uid) { return Calendar.findEvent(this.data, uid); }
  /** The date of an event that is next, or the last one. Somebody who types a word asks for the same ones after each letter. */
  nearest(e, utc) {
    if (this.nearAt?.[0] !== utc || this.nearAt[1] !== this.zone) { this.nearAt = [utc, this.zone]; this.near = new WeakMap(); }
    let s = this.near.get(e);
    if (s === undefined) this.near.set(e, (s = nextDate(e, utc, this.zone) || lastDate(e, utc, this.zone)));
    return s;
  }
  /** Events that have all of the words, each with the date that is next, or the last one. */
  search(text, utc, most = 200) {
    const words = fold(text).split(/\s+/).filter(Boolean).slice(0, 12), next = [], past = [];
    if (!words.length) return [];
    for (const e of this.events.values()) {
      const h = hay(e), c = fold(this.calOf(e)?.name || '');
      if (!words.every((w) => h.all.includes(w) || c.includes(w))) continue;
      // If only a single date has the words, it is that one.
      const keys = !h.dates.length ? [] : h.dates.filter(([, t]) => words.some((w) => t.includes(w) && !h.base.includes(w))).map(([k]) => k), l = keys.length ? keys.map((k) => shown(e, k, this.zone)) : [this.nearest(e, utc)];
      for (const s of l) if (s) (s.to >= utc ? next : past).push(s);
    }
    next.sort((a, b) => a.from - b.from); past.sort((a, b) => b.from - a.from);
    return [...next.slice(0, most), ...past.slice(0, most)];
  }
  /** Reminders that are due from one moment to another, as [moment, what is shown, minutes before]. */
  due(from, to) {
    const out = [], day = div(Calendar.toWall(this.zone, from) / DAY);
    for (const e of this.events.values()) {
      const all = [...(e.remind || []), ...Object.values(e.changed || {}).flatMap((c) => c.remind || [])];
      if (!all.length) continue;
      const far = Math.ceil(Math.max(...all, 0) / DAY), late = Math.ceil(Math.max(0, -Math.min(...all)) / DAY);
      for (const s of datesOf(e, day - 1 - late, day + far + 3, this.zone)) if (s.e.state !== 'cancelled' && s.e.mine !== 'no') for (const m of s.e.remind || []) { const at = s.from - m; if (at >= from && at < to) out.push([at, s, m]); }
    }
    return out.sort((a, b) => a[0] - b[0]);
  }

  // ---- events --------------------------------------------------------------------------------------------------------------------------------------

  add(event, say = 'New event') { const e = cleanEvent({ id: tag(), cal: this.home, ...event }); this.run(say, [['events', e.id, e]]); return e; }
  /**
   * Changes an event, or one or several dates of it. `scope` is 'one', 'later' or 'all', and `change` has the new parts, with undefined for those to take
   * out. If it has `at`, that is the new time of the date that was changed, and with it come `to`, `zone` and `toZone`. Gives the id and key of what it is now.
   */
  change(id, key, scope, change, say = 'Change') {
    const e = this.events.get(id);
    if (!e) return null;
    const { list, at } = changed(e, key, scope, change);
    this.run(say, list.map(([i, x]) => ['events', i, x && this.counted(this.events.get(i), x)]));
    return at;
  }
  /** Guests are told by a number which version of an event is the newer one. */
  counted(old, e) { return old?.guests && e.guests && !e.part && [...WHEN, 'repeat', 'place', 'title', 'state', 'skip'].some((k) => !same(old[k], e[k])) && old.seq === e.seq ? cleanEvent({ ...e, seq: (old.seq || 0) + 1 }) : e; }
  remove(id, key, scope, say = 'Delete') {
    const e = this.events.get(id);
    if (!e) return;
    this.run(say, removed(e, key, scope).map(([i, x]) => ['events', i, x && this.counted(e, x)]));
  }
  setCal(id, change, o) { const c = cleanCal({ ...(this.cals.get(id) || { order: Math.max(0, ...[...this.cals.values()].map((x) => x.order || 0)) + 1 }), cal: id, ...change }); return this.run(this.cals.has(id) ? 'Change of a calendar' : 'New calendar', [['cals', id, c]], o); }
  removeCal(id) { const first = this.calsInOrder()[0]?.cal; this.run('Delete a calendar', [['cals', id, undefined], ...[...this.events.values()].filter((e) => (this.cals.has(e.cal) ? e.cal : first) === id).map((e) => ['events', e.id, undefined])]); }
  setHead(change) { return this.run('Settings', [['head', '', cleanHead({ ...this.head, ...change })]]); }
}
/** The parts in which two things differ, the way the second one has them. */
function parts(a, b) { const out = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (k !== 'seen' && !same(a[k], b[k])) out[k] = b[k]; return out; }
const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const hays = new WeakMap();
function hay(e) {
  let h = hays.get(e);
  if (!h) {
    const say = (x) => fold([x.title, x.place, Calendar.plainNotes(x.notes || ''), x.by?.name, x.by?.mail, ...Object.entries(x.guests || {}).flatMap(([m, g]) => [m, g.name])].filter(Boolean).join('\n')), base = say(e), dates = Object.entries(e.changed || {}).map(([k, c]) => [k, say(c)]).filter(([, t]) => t);
    hays.set(e, (h = { base, dates, all: [base, ...dates.map(([, t]) => t)].join('\n') }));
  }
  return h;
}

// ---- a date, later ones, or all ---------------------------------------------------------------------------------------------------------------------------

/** Whether there is more than one date, so that somebody has to be asked which is meant. */
const several = (e) => !!e && facts(e).repeats;
const shiftKey = (k, days) => (k.length > 10 ? wallText(Calendar.readWall(k).wall + days * DAY) : dayText(readDay(k) + days));
/** The same rule for a series that has moved from one day to another. */
function movedRule(rule, from, to) {
  const r = readRule(rule);
  if (!r || from === to) return rule;
  const a = weekday(from), b = weekday(to), n = { ...r }, [, m0, d0] = dateOf(from), [y, m, d] = dateOf(to), nth = (day) => div((dateOf(day)[2] - 1) / 7) + 1, last = d + 7 > daysIn(y, m);
  if (r.until !== undefined) n.until = Math.max(to, r.until + to - from);
  if (r.freq === 'WEEKLY' && r.days) n.days = [...new Map(r.days.map(([, w]) => [w === a ? b : w, [0, w === a ? b : w]])).values()];
  if ((r.freq === 'MONTHLY' || r.freq === 'YEARLY') && r.days?.length === 1 && r.days[0][1] === a && r.days[0][0]) n.days = [[r.days[0][0] < 0 && last ? -1 : nth(to) > 4 ? -1 : nth(to), b]];
  if (r.dates?.length === 1 && r.dates[0] === d0) n.dates = [d];
  if (r.months?.length === 1 && r.months[0] === m0) n.months = [m];
  return writeRule(n);
}
/** `when` that begins at the wall time `start`, and lasts as long as another one. */
function moveTo(w, start) { const f = facts(cleanEvent({ id: 'x', ...w })), long = f.end - f.start; return f.day ? forDays(div(start / DAY), div(start / DAY) + long / DAY - 1) : forTimes(start, start + long, f.zone, w.toZone); }
/** With `at` in it, the other parts of a time are always there too, so that none is left over from before. */
const withTime = (c) => (c.at === undefined ? c : { ...c, to: c.to, zone: c.zone, toZone: c.toZone });

function changed(e, key, scope, change) {
  const c = withTime(change), f = facts(e);
  if (!f.repeats && !e.changed) {
    let n = cleanEvent({ ...e, ...c });
    if (n.repeat) n = cleanEvent({ ...n, to: undefined, ...firstDate(whenOf(n), n.repeat) });
    return { list: [[e.id, n]], at: { id: e.id, key: null } };
  }
  const first = keyOf(e, f.start);
  key ??= first;
  if (scope === 'later' && !e.part && firstKey(e) >= key) scope = 'all';
  if (scope === 'one' || e.part) {
    const usual = onDate({ ...e, changed: undefined }, key), full = cleanEvent({ ...onDate(e, key), ...c, id: 'x' }), out = { ...e.changed?.[key] };
    delete out.repeat;
    for (const k of Object.keys(c)) if (SINGLE.has(k)) { if (same(full[k], usual[k])) delete out[k]; else out[k] = full[k] ?? null; }
    if (c.at !== undefined) { for (const k of WHEN) delete out[k]; if (!same(whenOf(full), whenOf(usual)) || e.part) Object.assign(out, whenOf(full)); }
    return { list: [[e.id, cleanEvent({ ...e, changed: { ...e.changed, [key]: out } })]], at: { id: e.id, key } };
  }
  const was = whenOf(onDate(e, key)), usual = wallOfKey(e, key), rest = {}, times = {};
  for (const [k, v] of Object.entries(c)) if (WHEN.includes(k)) times[k] = v; else rest[k] = v;
  const moves = c.at !== undefined && !same(whenOf(cleanEvent({ id: 'x', ...times })), was), after = moves ? facts(cleanEvent({ id: 'x', ...times })) : null;
  // How far this date is now from where the rule has it, and all others move as far.
  const by = moves ? div(after.start / DAY) - div(usual / DAY) : 0, newRule = 'repeat' in rest && rest.repeat !== e.repeat;
  /** The series, beginning with the date `k`, with everything that was changed. */
  const series = (x, k) => {
    const w0 = wallOfKey(x, k), from = div(w0 / DAY);
    let n = { ...x, ...rest };
    if (moves) {
      n = { ...n, to: undefined, zone: undefined, toZone: undefined, ...moveTo(times, (from + by) * DAY + mod(after.start, DAY)) };
      if (!newRule && n.repeat && by) n.repeat = movedRule(n.repeat, div(usual / DAY), div(usual / DAY) + by);
    }
    const r = by && !newRule && readRule(n.repeat || '');
    let to = (y) => shiftKey(y, by);
    if (r && (r.freq === 'MONTHLY' || r.freq === 'YEARLY') && (r.days || r.dates)) {
      // The months aren't alike, so the first one has to be found again, and the third date is still the third.
      const [y, m] = dateOf(from + by), f = facts(cleanEvent(n)), at = mod(f.start, DAY), first = Calendar.fitsRule(n.repeat, dayOf(y, m, 1)) ? forDays(dayOf(y, m, 1)) : firstDate(forDays(dayOf(y, m, 1)), n.repeat);
      Object.assign(n, moveTo(whenOf(n), readDay(first.at) * DAY + at));
      const most = Object.keys(n.changed || {}).concat(n.skip || [], key).sort().at(-1), a = repeatTimes(x.repeat, facts(x).start, from, readDay(most.slice(0, 10)) + 1).map((w) => dayText(div(w / DAY))), b = repeatTimes(n.repeat, readDay(first.at) * DAY + at, readDay(first.at), readDay(most.slice(0, 10)) + Math.abs(by) + 400).map((w) => dayText(div(w / DAY)));
      to = (y) => b[a.indexOf(y.slice(0, 10))] || shiftKey(y, by);
    }
    if (by) { n.skip = n.skip?.map(to); n.also = n.also?.map((y) => shiftKey(y, by)); n.changed = n.changed && Object.fromEntries(Object.entries(n.changed).map(([y, v]) => [to(y), v])); }
    // What was different on this very date and is now true of all of them is nothing special any more.
    const here = to(key), own = n.changed?.[here];
    if (own) { const o = { ...own }; if (moves) for (const y of WHEN) delete o[y]; for (const y of Object.keys(rest)) delete o[y]; n.changed = { ...n.changed, [here]: o }; if (!Object.keys(o).length) delete n.changed[here]; }
    n = cleanEvent(n);
    if (newRule && n.repeat) n = cleanEvent({ ...n, to: undefined, ...firstDate(whenOf(n), n.repeat) });
    if (!n.repeat && !n.also) n = cleanEvent({ ...n, skip: undefined, changed: undefined }); // it doesn't repeat any more
    return [n, here];
  };
  if (scope === 'all') {
    if (newRule && !rest.repeat) { const n = cleanEvent({ ...onDate(e, key), ...c, id: e.id, uid: e.uid, repeat: undefined }); return { list: [[e.id, n]], at: { id: e.id, key: null } }; } // only the one that was open stays
    const [n, to] = series(e, first);
    return { list: [[e.id, n]], at: { id: e.id, key: n.repeat || n.also ? to : null } };
  }
  const [one, two] = split(e, key), [n] = series(two, key);
  return { list: [[e.id, one], [n.id, n]], at: { id: n.id, key: n.repeat || n.also ? keyOf(n, facts(n).start) : null } };
}
/** The first date that is really there. */
function firstKey(e) { const f = facts(e), k = keyOf(e, f.start); if (!e.skip?.includes(k) || !e.repeat) return k; const gone = new Set(e.skip); for (const w of repeatTimes(e.repeat, f.start, div(f.start / DAY), div(f.start / DAY) + 4000)) if (!gone.has(keyOf(e, w))) return keyOf(e, w); return k; }
/** One series as two, the second beginning with a date. */
function split(e, key) {
  const f = facts(e), day = readDay(key.slice(0, 10)), r = readRule(e.repeat || ''), side = (o, late) => { const x = o && Object.fromEntries(Object.entries(o).filter(([k]) => (k >= key) === late)); return x && Object.keys(x).length ? x : undefined; }, list = (l, late) => l?.filter((k) => (k >= key) === late);
  let one = e.repeat, two = e.repeat;
  if (r) {
    one = writeRule({ ...r, times: undefined, until: day - 1 });
    if (r.times) { const past = repeatTimes(e.repeat, f.start, div(f.start / DAY), day).length; two = writeRule({ ...r, times: Math.max(1, r.times - past) }); }
  }
  const a = cleanEvent({ ...e, repeat: one, skip: list(e.skip, false), also: list(e.also, false), changed: side(e.changed, false) });
  const b = cleanEvent({ ...e, id: tag(), uid: undefined, seq: undefined, stamp: undefined, repeat: two, skip: list(e.skip, true), also: list(e.also, true), changed: side(e.changed, true), to: undefined, ...moveTo(whenOf(e), wallOfKey(e, key)) });
  return [a, b];
}
function removed(e, key, scope) {
  if (!facts(e).repeats && !e.changed) return [[e.id, undefined]];
  key ??= keyOf(e, facts(e).start);
  if (scope === 'all' || (scope === 'later' && !e.part && firstKey(e) >= key)) return [[e.id, undefined]];
  if (scope === 'later' && !e.part) return [[e.id, split(e, key)[0]]];
  const changed = { ...e.changed }; delete changed[key];
  const n = cleanEvent({ ...e, changed, ...(!e.part && { skip: [...(e.skip || []), key] }) });
  if (e.part && !Object.keys(changed).length) return [[e.id, undefined]];
  // If that was the last one, nothing is left of it.
  if (!e.part && !Object.keys(changed).length && !e.also) { const r = readRule(e.repeat || ''), gone = new Set(n.skip); if (!r && !e.repeat) return [[e.id, undefined]]; if (r && (r.times || r.until !== undefined)) { const last = Calendar.lastOf(e.repeat, facts(e).start), l = div(facts(e).start / DAY); if (last - l * DAY < 4000 * DAY && repeatTimes(e.repeat, facts(e).start, l, div(last / DAY) + 1).every((w) => gone.has(keyOf(e, w)))) return [[e.id, undefined]]; } }
  return [[e.id, n]];
}

// ---- how events lie beside each other ------------------------------------------------------------------------------------------------------------------------------

/** For a day with times: each gets a column, how many there are, and how many it may take. `list` has { a, b }, in order. */
function columns(list, least = 0) {
  const out = [];
  let group = [], end = -Infinity;
  const close = () => {
    const n = group.reduce((m, x) => Math.max(m, x.col + 1), 0);
    for (const x of group) { x.of = n; x.wide = 1; while (x.col + x.wide < n && !group.some((y) => y.col === x.col + x.wide && y.a < x.b && y.b > x.a)) x.wide++; }
    group = [];
  };
  for (const s of list) {
    const x = { s, a: s.a, b: Math.max(s.b, s.a + least), col: 0 };
    if (x.a >= end) { close(); end = -Infinity; }
    const taken = new Set(group.filter((y) => y.b > x.a).map((y) => y.col));
    while (taken.has(x.col)) x.col++;
    group.push(x); out.push(x); end = Math.max(end, x.b);
  }
  close();
  return out;
}
/** For whole days: each gets the first row in which it fits. `from` and `to` are days, and what is outside of them is cut off. */
function rows(list, from, to) {
  const ends = [], out = [];
  for (const s of list) {
    const a = Math.max(from, div(s.a / DAY)), b = Math.min(to, s.b > s.a ? Math.ceil(s.b / DAY) : div(s.a / DAY) + 1);
    if (a >= to || b <= from) continue;
    let row = 0;
    while (ends[row] > a) row++;
    ends[row] = b;
    out.push({ s, row, a, b, before: div(s.a / DAY) < from, after: Math.ceil(s.b / DAY) > to });
  }
  return out;
}

Object.assign(Calendar, { Book, movedRule, several, columns, rows, changedEvent: changed, removedEvent: removed, foldText: fold, preview, text });

// ---- what Drive asks for ---------------------------------------------------------------------------------------------------------------------------------------------------

/** The next few events, for the small picture. */
function preview(bytes) {
  const b = new Book(bytes), day = div(Calendar.toWall(b.zone, Calendar.now()) / DAY), now = Calendar.now(), l = [];
  for (const n of [14, 90, 400]) { l.length = 0; l.push(...b.between(day, day + n).filter((s) => s.to > now || s.day)); if (l.length > 5) break; }
  return { title: Calendar.dayWords(day, { month: 'long', year: 'numeric' }), paras: l.slice(0, 7).map((s) => `${Calendar.dayWords(Math.max(day, div(s.a / DAY)), { weekday: 'short', day: 'numeric' })}  ${s.e.title || 'No title'}`) };
}
/** All words in a file, for searching. */
function text(bytes) {
  const d = readFile(bytes), out = [];
  const say = (e) => { for (const s of [e.title, e.place, e.notes && Calendar.plainNotes(e.notes), e.by?.name, ...Object.values(e.guests || {}).map((g) => g.name)]) if (s) out.push(s); };
  for (const c of d.cals.values()) if (c.name) out.push(c.name);
  for (const e of d.events.values()) { say(e); for (const c of Object.values(e.changed || {})) say(c); }
  return out.join('\n');
}
if (typeof module !== 'undefined') module.exports = Calendar;
})();
