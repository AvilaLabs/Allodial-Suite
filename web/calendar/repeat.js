// Which days a repeating event falls on. The rules are written as in iCalendar, such as FREQ=WEEKLY;BYDAY=MO,WE. Nothing here touches the page.
//
// In our own files UNTIL is the last day, in the zone of the event, and that day counts. iCalendar has a moment there, and ics.js turns one into the other.
'use strict';

(() => {
const { DAY, dayOf, dateOf, daysIn, weekday, weekStart, dayWords, mod } = Calendar;
const FREQ = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'], WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const div = Math.floor, LAST = dayOf(2400, 1, 1); // nothing is worked out after this

/** Numbers between two others, without 0 if it makes no sense. Null if one of them is wrong. */
function numbers(s, lo, hi, zero = false) {
  const out = [...new Set(s.split(',').map(Number))];
  return out.length <= 400 && out.every((n) => Number.isInteger(n) && n >= lo && n <= hi && (zero || n !== 0)) ? out.sort((a, b) => a - b) : null;
}
const rules = new Map();
/** The rule as an object, or null if it is of a kind that we don't work out. */
function readRule(text) {
  if (typeof text !== 'string' || text.length > 2000) return null;
  if (!rules.has(text)) { if (rules.size > 5000) rules.clear(); rules.set(text, read(text)); }
  return rules.get(text);
}
function read(text) {
  const r = { freq: '', every: 1, wkst: 1 };
  for (const part of text.toUpperCase().split(';')) {
    if (!part) continue;
    const [k, v = ''] = part.split('=');
    if (k === 'FREQ') r.freq = v;
    else if (k === 'INTERVAL') { r.every = +v; if (!Number.isInteger(r.every) || r.every < 1 || r.every > 10000) return null; }
    else if (k === 'COUNT') { r.times = +v; if (!Number.isInteger(r.times) || r.times < 1) return null; }
    else if (k === 'UNTIL') { const m = /^(\d{4})(\d\d)(\d\d)(?:T\d{6}Z?)?$/.exec(v); if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return null; r.until = dayOf(+m[1], +m[2], +m[3]); }
    else if (k === 'WKST') { r.wkst = WD.indexOf(v); if (r.wkst < 0) return null; }
    else if (k === 'BYDAY') {
      r.days = [];
      for (const d of v.split(',')) { const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d); if (!m || r.days.length > 400) return null; r.days.push([+(m[1] || 0), WD.indexOf(m[2])]); }
    } else {
      const f = { BYMONTHDAY: ['dates', -31, 31], BYMONTH: ['months', 1, 12], BYSETPOS: ['places', -366, 366], BYYEARDAY: ['yeardays', -366, 366], BYWEEKNO: ['weeks', -53, 53], BYHOUR: ['hours', 0, 23, true], BYMINUTE: ['minutes', 0, 59, true] }[k];
      if (!f) { if (k === 'BYSECOND' && v === '0') continue; return null; }
      if (!(r[f[0]] = numbers(v, f[1], f[2], f[3]))) return null;
    }
  }
  if (!FREQ.includes(r.freq)) return null;
  if (r.freq === 'DAILY' || r.freq === 'WEEKLY') { if (r.weeks || r.yeardays || (r.freq === 'WEEKLY' && r.dates)) return null; }
  if (r.freq === 'MONTHLY' && (r.weeks || r.yeardays)) return null;
  if (r.days && (r.freq === 'DAILY' || r.freq === 'WEEKLY')) r.days = r.days.map(([, d]) => [0, d]);
  return r;
}
/** The same rule with its parts always in the same order. */
function writeRule(r) {
  const [y, m, d] = r.until === undefined ? [] : dateOf(r.until), p = (n, l = 2) => String(n).padStart(l, '0');
  return [`FREQ=${r.freq}`, r.every > 1 && `INTERVAL=${r.every}`, r.months && `BYMONTH=${r.months}`, r.weeks && `BYWEEKNO=${r.weeks}`, r.yeardays && `BYYEARDAY=${r.yeardays}`, r.dates && `BYMONTHDAY=${r.dates}`,
    r.days && `BYDAY=${r.days.map(([n, w]) => (n || '') + WD[w])}`, r.hours && `BYHOUR=${r.hours}`, r.minutes && `BYMINUTE=${r.minutes}`, r.places && `BYSETPOS=${r.places}`,
    r.wkst !== 1 && `WKST=${WD[r.wkst]}`, r.times && `COUNT=${r.times}`, r.until !== undefined && `UNTIL=${p(y, 4)}${p(m)}${p(d)}`].filter(Boolean).join(';');
}

// ---- the days in one month, week or year --------------------------------------------------------------------------------------------------

/** Days of the week between two days, the last one not included. [0, 1] is every Monday, [2, 1] the second and [-1, 1] the last. */
function weekdays(from, to, days) {
  const out = [];
  for (const [n, w] of days) {
    const first = from + mod(w - weekday(from), 7), last = to - 1 - mod(weekday(to - 1) - w, 7);
    if (!n) for (let d = first; d < to; d += 7) out.push(d);
    else { const d = n > 0 ? first + (n - 1) * 7 : last + (n + 1) * 7; if (d >= from && d < to) out.push(d); }
  }
  return out;
}
const inMonth = (y, m, dates) => { const from = dayOf(y, m, 1), n = daysIn(y, m); return dates.map((d) => (d > 0 ? d : n + 1 + d)).filter((d) => d >= 1 && d <= n).map((d) => from + d - 1); };
/** The days in the part of time with number `i`, counted from the one with the first day in it. */
function daysOf(r, start, i) {
  const [y0, m0, d0] = dateOf(start), byDay = r.days && ((l) => l.filter((d) => r.days.some(([, w]) => w === weekday(d))));
  let out;
  if (r.freq === 'DAILY') {
    out = [start + i * r.every];
    if (r.dates) out = out.filter((d) => { const [y, m, n] = dateOf(d); return r.dates.some((x) => x === n || daysIn(y, m) + 1 + x === n); });
    if (byDay) out = byDay(out);
  } else if (r.freq === 'WEEKLY') {
    const from = weekStart(start, r.wkst) + i * 7 * r.every;
    out = (r.days ? r.days.map(([, w]) => w) : [weekday(start)]).map((w) => from + mod(w - r.wkst, 7));
  } else if (r.freq === 'MONTHLY') {
    const n = y0 * 12 + m0 - 1 + i * r.every, y = div(n / 12), m = mod(n, 12) + 1;
    if (r.months && !r.months.includes(m)) return [];
    out = r.dates ? inMonth(y, m, r.dates) : r.days ? weekdays(dayOf(y, m, 1), dayOf(y, m + 1, 1), r.days) : inMonth(y, m, [d0]);
    if (r.dates && byDay) out = byDay(out);
  } else {
    const y = y0 + i * r.every, from = dayOf(y, 1, 1), to = dayOf(y + 1, 1, 1);
    if (r.yeardays) out = r.yeardays.map((n) => (n > 0 ? from + n - 1 : to + n)).filter((d) => d >= from && d < to);
    if (r.weeks) {
      const one = (y) => weekStart(dayOf(y, 1, 4), r.wkst), first = one(y), n = (one(y + 1) - first) / 7, days = r.days ? r.days.map(([, w]) => w) : [weekday(start)];
      const w = r.weeks.map((k) => (k > 0 ? k : n + 1 + k)).filter((k) => k >= 1 && k <= n).flatMap((k) => days.map((d) => first + (k - 1) * 7 + mod(d - r.wkst, 7)));
      out = out ? out.filter((d) => w.includes(d)) : w;
    } else if (r.dates) {
      const l = (r.months || [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).flatMap((m) => inMonth(y, m, r.dates));
      out = out ? out.filter((d) => l.includes(d)) : l;
      if (byDay) out = byDay(out);
    } else if (r.days) {
      const l = r.months ? r.months.flatMap((m) => weekdays(dayOf(y, m, 1), dayOf(y, m + 1, 1), r.days)) : weekdays(from, to, r.days);
      out = out ? out.filter((d) => l.includes(d)) : l;
    } else if (!out) out = (r.months || [m0]).flatMap((m) => inMonth(y, m, [d0]));
  }
  if (r.months) out = out.filter((d) => r.months.includes(dateOf(d)[1]));
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Times by the clock from the first one on, as a generator of wall times. `skipTo` leaves out what is long before a day, and only works without COUNT. */
function* each(r, start, skipTo = -Infinity) {
  const first = div(start / DAY), at = mod(start, DAY), clocks = [];
  for (const h of r.hours || [div(at / 60)]) for (const m of r.minutes || [at % 60]) clocks.push(h * 60 + m);
  let i = 0, empty = 0, n = 0;
  if (!r.times && skipTo > first) { const long = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[r.freq] * r.every; i = Math.max(0, div((skipTo - first) / long) - 1); }
  // The first one always counts, also if the rule would leave it out. Google and Apple do the same.
  if (i === 0) { yield start; if (r.times && ++n >= r.times) return; }
  const end = Math.min(LAST, r.until ?? LAST);
  for (; empty < 1500; i++) {
    let days = daysOf(r, first, i), some = false;
    if (days.length && days[0] > end) return;
    if (r.places && r.freq !== 'DAILY' && clocks.length === 1) days = [...new Set(r.places.map((p) => days[p > 0 ? p - 1 : days.length + p]))].filter((d) => d !== undefined).sort((a, b) => a - b);
    let list = clocks.length === 1 ? days.map((d) => d * DAY + clocks[0]) : days.flatMap((d) => clocks.map((c) => d * DAY + c));
    if (r.places && (clocks.length > 1 || r.freq === 'DAILY')) list = [...new Set(r.places.map((p) => list[p > 0 ? p - 1 : list.length + p]))].filter((d) => d !== undefined).sort((a, b) => a - b);
    for (const w of list) {
      if (w > (end + 1) * DAY - 1) return;
      some = true;
      if (w <= start) continue;
      yield w;
      if (r.times && ++n >= r.times) return;
    }
    empty = some ? 0 : empty + 1;
  }
}
const ends = new Map();
/** The last time of a rule that ends, or null if it goes on. */
function lastOf(text, start) {
  const r = readRule(text), k = `${text} ${start}`;
  if (!r || (!r.times && r.until === undefined)) return null;
  if (!ends.has(k)) {
    if (ends.size > 5000) ends.clear();
    let last = start, n = 0;
    if (r.times) { for (const w of each(r, start)) { last = w; if (++n > 200000) break; } } else for (const w of each(r, start, r.until - 400 * Math.max(1, r.freq === 'YEARLY' ? r.every * 8 : r.every))) { last = Math.max(last, w); if (++n > 200000) break; }
    ends.set(k, last);
  }
  return ends.get(k);
}
/** The wall times of a rule from one day on and before another. */
function times(text, start, from, to) {
  const r = readRule(text), out = [];
  if (!r) return start >= from * DAY && start < to * DAY ? [start] : out;
  if (start >= to * DAY) return out;
  let rule = r;
  if (r.times) { const last = lastOf(text, start); if (last < from * DAY) return out; if (from > div(start / DAY) + 400 && !r.places) rule = { ...r, times: undefined, until: div(last / DAY) }; }
  for (const w of each(rule, start, from)) { if (w >= to * DAY) break; if (w >= from * DAY) { if (r.times && w > lastOf(text, start)) break; out.push(w); if (out.length > 20000) break; } }
  return out;
}

// ---- an event and its dates ------------------------------------------------------------------------------------------------------------

const { readDay, readWall, dayText, wallText, toUtc, toWall, clocks: clocksOf, clock } = Calendar;
const known = new WeakMap();
/** The times of an event as numbers. `start` and `end` are wall times where the event is, and for whole days `end` is the midnight after the last one. */
function facts(e) {
  let f = known.get(e);
  if (f) return f;
  const day = readDay(e.at);
  if (day !== null) f = { day: true, start: day * DAY, end: ((readDay(e.to) ?? day) + 1) * DAY };
  else {
    const a = readWall(e.at), b = e.to ? readWall(e.to.length < 7 ? `${e.at.slice(0, 10)}T${e.to}` : e.to) : a;
    f = { day: false, start: a.wall, late: a.late, end: b.wall, toLate: b.late, zone: e.zone, toZone: e.toZone || e.zone };
  }
  f.repeats = !!e.repeat || !!e.also;
  const r = e.repeat && readRule(e.repeat);
  f.often = !!r && ((r.hours?.length || 1) * (r.minutes?.length || 1)) > 1;
  known.set(e, f);
  return f;
}
/** The name of one date: the day it would have been on, with the time only if there are several a day. */
const keyOf = (e, wall) => (facts(e).often ? wallText(wall) : dayText(div(wall / DAY)));
const wallOfKey = (e, key) => (key.length > 10 ? readWall(key).wall : readDay(key) * DAY + mod(facts(e).start, DAY));
const views = new WeakMap();
/** An event the way it is on one date, with what that date has of its own. */
function onDate(e, key) {
  let m = views.get(e);
  if (!m) views.set(e, (m = new Map()));
  let v = m.get(key);
  if (v) return v;
  const c = e.changed?.[key], f = facts(e), by = wallOfKey(e, key) - f.start;
  const { repeat, skip, also, changed, part, ...rest } = e;
  if (c?.at === undefined && by) Object.assign(rest, { to: undefined }, f.day ? Calendar.forDays((f.start + by) / DAY, (f.end + by) / DAY - 1) : Calendar.forTimes(f.start + by, f.end + by, f.zone, e.toZone));
  if (c) { if (c.at !== undefined) for (const k of ['to', 'zone', 'toZone']) delete rest[k]; Object.assign(rest, c); }
  for (const k of Object.keys(rest)) if (rest[k] === null || rest[k] === undefined) delete rest[k];
  if (m.size > 3000) m.clear();
  m.set(key, rest);
  return rest;
}
/** From when to when an event is, as moments. If an hour that doesn't exist would leave nothing of it, it keeps its length. */
function momentsOf(e, zone) {
  const f = facts(e);
  if (f.day) return [toUtc(zone, f.start), toUtc(zone, f.end)];
  const a = toUtc(f.zone || zone, f.start, f.late), b = toUtc(f.toZone || zone, f.end, f.toLate);
  return [a, b > a ? b : f.toZone === f.zone && f.end > f.start ? a + f.end - f.start : a];
}
/** One date as it is shown in a zone. `a` and `b` are what the clocks there show, and `from` and `to` are moments. */
function shown(e, key, zone) {
  const v = key === null ? e : onDate(e, key), f = facts(v), [from, to] = momentsOf(v, zone);
  if (f.day) return { id: e.id, key, e: v, day: true, a: f.start, b: f.end, from, to };
  const a = toWall(zone, from), b = toWall(zone, to);
  return { id: e.id, key, e: v, day: false, a, b: b > a || to === from ? b : a + to - from, from, to };
}
const spans = new WeakMap();
/** All dates of an event that touch the days from one to another, the last not included, as they are shown in a zone. */
function datesOf(e, from, to, zone) {
  const f = facts(e), out = [], lo = from * DAY, hi = to * DAY, fits = (s) => (s.a < hi && (s.b > lo || (s.b === s.a && s.a >= lo)) ? out.push(s) : 0);
  if (!f.repeats && !e.changed) {
    // Most events are like this, and most of them are somewhere else.
    if (f.start > hi + 2 * DAY || f.end < lo - 2 * DAY) return out;
    let s = spans.get(e);
    if (!s || s[0] !== zone) spans.set(e, (s = [zone, shown(e, null, zone)]));
    fits(s[1]);
    return out;
  }
  const changed = e.changed || {}, done = new Set(e.skip), long = Math.ceil((f.end - f.start) / DAY) + 1;
  for (const k of Object.keys(changed)) { if (done.has(k)) continue; done.add(k); fits(shown(e, k, zone)); }
  if (e.part) return out;
  for (const w of e.repeat ? times(e.repeat, f.start, from - long - 1, to + 2) : [f.start]) { const k = keyOf(e, w); if (!done.has(k)) { done.add(k); fits(shown(e, k, zone)); } }
  for (const k of e.also || []) if (!done.has(k)) { const d = readDay(k); if (d !== null && (d > to + 1 || d < from - long)) continue; done.add(k); fits(shown(e, k, zone)); }
  return out;
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** What comes first, and of those that begin together the longer one. */
const inOrder = (x, y) => (x.day !== y.day && div(x.a / DAY) === div(y.a / DAY) ? (x.day ? -1 : 1) : x.a - y.a || y.b - x.b || cmp(x.e.title || '', y.e.title || '') || cmp(x.id, y.id) || cmp(x.key || '', y.key || ''));
/** The first date that isn't over at a moment, or null. */
function nextDate(e, utc, zone) {
  const f = facts(e), day = div(toWall(zone, utc) / DAY);
  for (const reach of f.repeats || e.changed ? [40, 400, 4000] : [Math.max(2, div(f.start / DAY) - day + 3)]) { const l = datesOf(e, day - 1, day + reach, zone).filter((s) => s.to > utc || s.from >= utc).sort((x, y) => x.from - y.from); if (l.length) return l[0]; }
  return null;
}
/** The last date that is over at a moment, or null. */
function lastDate(e, utc, zone) {
  const day = div(toWall(zone, utc) / DAY), first = div(facts(e).start / DAY);
  for (const reach of facts(e).repeats || e.changed ? [40, 400, 4000] : [Math.max(2, day - first + 3)]) { const l = datesOf(e, day - reach, day + 1, zone).filter((s) => s.from <= utc).sort((x, y) => y.from - x.from); if (l.length) return l[0]; }
  return null;
}
/** "Fri 1 January 2027, 12:30 to 14:00". `o` can have `clock`, and `today` leaves out the year if it is this one. */
function whenWords(s, o = {}) {
  const A = div(s.a / DAY), B = s.day ? s.b / DAY - 1 : div((s.b > s.a && s.b % DAY === 0 ? s.b - 1 : s.b) / DAY), year = o.today === undefined || dateOf(A)[0] !== dateOf(o.today)[0] || dateOf(B)[0] !== dateOf(o.today)[0];
  const say = (d, y) => dayWords(d, { weekday: 'short', day: 'numeric', month: 'long', ...(y && { year: 'numeric' }) });
  if (s.day) return A === B ? say(A, year) : `${say(A, year && dateOf(A)[0] !== dateOf(B)[0])} to ${say(B, year)}`;
  return A === B ? `${say(A, year)}, ${clocksOf(mod(s.a, DAY), mod(s.b, DAY), o.clock)}` : `${say(A, year && dateOf(A)[0] !== dateOf(B)[0])}, ${clock(s.a, o.clock)} to ${say(B, year)}, ${clock(s.b, o.clock)}`;
}

// ---- in words ---------------------------------------------------------------------------------------------------------------------------

const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const list = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
const nth = (n) => (n === -1 ? 'last' : n < 0 ? `${nth(-n)} to last` : ['', 'first', 'second', 'third', 'fourth', 'fifth'][n] || ordinal(n));
const ordinal = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** "Every 2 weeks on Monday and Friday, 10 times". `start` is the first wall time. */
function ruleWords(text, start, first = 1) {
  const r = readRule(text);
  if (!r) return 'In a way that this calendar can’t show';
  const [, m, d] = dateOf(div(start / DAY)), unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[r.freq], days = r.days || [], n = r.every;
  const sorted = [...days].sort((a, b) => mod(a[1] - first, 7) - mod(b[1] - first, 7)), five = days.length === 5 && days.every(([k, w]) => !k && w > 0 && w < 6), seven = days.length === 7 && days.every(([k]) => !k);
  const some = () => (seven ? 'day' : five ? 'weekday' : list(sorted.map(([, w]) => NAMES[w])));
  const dates = (l) => list(l.map((x) => (x > 0 ? ordinal(x) : x === -1 ? 'last day' : `${ordinal(-x)} to last day`)));
  let out = n === 1 ? `Every ${unit}` : n === 2 && unit !== 'day' ? `Every other ${unit}` : `Every ${n} ${unit}s`;
  if (r.freq === 'WEEKLY') out = five && n === 1 ? 'Every weekday' : seven && n === 1 ? 'Every day' : `${out} on ${days.length ? (five ? 'weekdays' : some()) : NAMES[weekday(div(start / DAY))]}`;
  else if (r.freq === 'DAILY') { if (days.length && !seven) out = five && n === 1 ? 'Every weekday' : `${out} that is a ${some()}`; } else {
    const on = r.places && days.length && !r.dates ? `the ${list(r.places.map(nth))} ${five || seven ? some() : list(sorted.map(([, w]) => NAMES[w]))}` : r.dates ? `the ${dates(r.dates)}${days.length ? ` if it is a ${some()}` : ''}`
      : days.length ? (days.every(([k]) => k) ? `the ${list(days.map(([k, w]) => `${nth(k)} ${NAMES[w]}`))}` : `every ${some()}`) : r.freq === 'MONTHLY' ? `the ${ordinal(d)}` : '';
    const months = r.months ? list(r.months.map((x) => MONTHS[x - 1])) : '';
    if (r.freq === 'MONTHLY') out += ` on ${on}${months ? ` in ${months}` : ''}`;
    else if (r.weeks) out += ` in week ${list(r.weeks.map(String))}${days.length ? ` on ${some()}` : ''}`; else if (r.yeardays) out += ` on day ${list(r.yeardays.map(String))}`;
    else out += on ? ` on ${on}${months ? ` ${r.dates || days.length ? 'of' : 'in'} ${months}` : ''}` : ` on ${d} ${months || MONTHS[m - 1]}`;
  }
  if (r.hours && r.hours.length > 1) out += `, ${r.hours.length} times a day`;
  if (r.until !== undefined) out += `, until ${dayWords(r.until, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  if (r.times) out += r.times === 1 ? ', once' : `, ${r.times} times`;
  return out;
}

Object.assign(Calendar, { facts, keyOf, wallOfKey, onDate, momentsOf, shown, datesOf, inOrder, nextDate, lastDate, whenWords, WD, readRule, writeRule, repeatTimes: times, lastOf, ruleWords, NAMES, MONTHS, ordinal, listWords: list, nthWord: nth });
if (typeof module !== 'undefined') module.exports = Calendar;
})();
