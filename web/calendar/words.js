// What somebody typed, such as "lunch with Ana friday 12:30 to 14:00 at Joe's", as an event. It is only ever a proposal, and the page shows what was understood
// before anything is kept. Words that mean nothing here stay in the title. Nothing here touches the page.
'use strict';

(() => {
const { DAY, WD, LANGUAGE = globalThis.navigator?.language || 'en-GB', dayOf, dateOf, daysIn, weekday, weekStart, readDay, forDays, forTimes, repeatTimes, facts, cleanEvent, mod } = Calendar;
const div = Math.floor;
const NUMBER = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, half: 0.5, 'half an': 0.5, 'half a': 0.5, other: 2, second: 2 };
const NUM = '(\\d{1,3}(?:[.,]\\d)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|half an?)', number = (s) => NUMBER[s.toLowerCase()] ?? +s.replace(',', '.');
const DAYS = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|weds?|thu(?:rs?)?|fri|sat)', dayNumber = (s) => ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'].indexOf(s.slice(0, 2).toLowerCase());
const MONTH = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.?', monthNumber = (s) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(s.slice(0, 3).toLowerCase()) + 1;
const NTH = '(\\d{1,2})(?:st|nd|rd|th)?', CLOCK = '(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)?', TO = '\\s*(?:to|until|till|-|–|—)\\s*', END = '(?![\\w:/])';
const PART = { morning: [540, 'am'], afternoon: [840, 'pm'], evening: [1140, 'pm'], night: [1200, 'pm'] };
/** Whether 3/1 is the third of January here. */
const dayFirst = !/-(US|PH|FM|PW)$/.test(LANGUAGE) && LANGUAGE !== 'en';

/** Hours and minutes as minutes. Without am or pm it is what people usually mean, so 5 is in the afternoon and 9 in the morning. */
function minutes(h, m, half, part) {
  h = +h; m = +(m || 0);
  if (h > 24 || m > 59 || (half && (h > 12 || !h))) return null;
  half = half?.[0].toLowerCase();
  if (half) return (h % 12 + (half === 'p' ? 12 : 0)) * 60 + m;
  if (part === 'pm' && h < 12 && h > 0) return (h + 12) * 60 + m;
  return ((h >= 1 && h <= 6 && part !== 'am' ? h + 12 : h) * 60 + m) % (DAY + 1);
}

function fromWords(input, { today, now = 0, zone, long = 60 } = {}) {
  let s = ` ${String(input).slice(0, 500).replace(/[\u0000-\u001f]/g, ' ')} `;
  const o = { title: '', place: undefined, repeat: undefined, remind: undefined, timed: false, dated: false }, held = [];
  s = s.replace(/["“”]([^"“”]*)["“”]/g, (_, q) => { held.push(q); return `\u0002${held.length - 1}\u0003`; });
  /** Looks for something, and takes it out of the text if `f` can use it. */
  const cut = (re, f) => { const m = new RegExp(`(?<![\\w:/.])${re}`, 'i').exec(s); if (!m || f(m) === false) return false; s = `${s.slice(0, m.index)} \u0001 ${s.slice(m.index + m[0].length)}`; return true; };
  const [Y, M, D] = dateOf(today), soon = (y, m, d) => (y ? (d <= daysIn(y, m) ? dayOf(y, m, d) : null) : d > daysIn(2024, m) || d < 1 ? null : dayOf(Y, m, d) >= today - 1 ? dayOf(Y, m, d) : dayOf(Y + 1, m, d)), year = (t) => (t ? (t.length === 2 ? 2000 + +t : +t) : 0);
  let day = null, last = null, start = null, end = null, part = null, length = null, rule = null, until, times, whole = false;

  cut(`(?:remind me |reminder )${NUM}\\s*(min(?:ute)?s?|h(?:ou)?rs?|days?|weeks?)(?: before| earlier)?${END}`, (m) => { o.remind = [Math.round(number(m[1]) * (/^m/i.test(m[2]) ? 1 : /^h/i.test(m[2]) ? 60 : /^d/i.test(m[2]) ? DAY : 7 * DAY))]; });
  if (cut(`all[ -]day(?: long)?${END}`, () => {})) whole = true;

  // ---- every so often
  cut(`(?:for )?(\\d{1,3}) times${END}`, (m) => { if (+m[1] < 1) return false; times = +m[1]; });
  const dates = `(?:${NTH}(?: of)? ${MONTH},?(?: (\\d{4}))?|${MONTH} ${NTH}(?!:)(?:,? (\\d{4}))?|(\\d{4}-\\d\\d-\\d\\d))`, dated = (m, i) => (m[i + 6] ? readDay(m[i + 6]) : m[i + 1] ? soon(year(m[i + 2]), monthNumber(m[i + 1]), +m[i]) : m[i + 3] ? soon(year(m[i + 5]), monthNumber(m[i + 3]), +m[i + 4]) : null);
  const every = (re, f) => rule || cut(`(?:every|each) ${re}${END}`, (m) => { rule = f(m); if (!rule) return false; });
  every(`(?:(first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th) )${DAYS}(?: (?:of|in) (?:the|every|each) month| of the month)?`, (m) => `FREQ=MONTHLY;BYDAY=${nth(m[1])}${WD[dayNumber(m[2])]}`);
  if (!rule) cut(`(?:on )?(?:the )?(first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th) ${DAYS} (?:of|in) (?:every|each) month${END}`, (m) => { rule = `FREQ=MONTHLY;BYDAY=${nth(m[1])}${WD[dayNumber(m[2])]}`; });
  every('(?:weekday|working day)s?', () => 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
  every(`(?:(other|second|\\d{1,2}(?:nd|rd|th)?) )?(${DAYS}(?:(?:,| and|, and| &) ${DAYS})*)s?`, (m) => { const l = [...m[2].matchAll(new RegExp(DAYS, 'gi'))].map((x) => WD[dayNumber(x[0])]), n = m[1] ? NUMBER[m[1].toLowerCase()] || parseInt(m[1], 10) : 1; return `FREQ=WEEKLY${n > 1 ? `;INTERVAL=${n}` : ''};BYDAY=${[...new Set(l)]}`; });
  every(`(?:(${NUM.slice(1, -1)}|other|second) )?(day|week|month|year)s?(?: on (?:the )?${NTH})?(?: on ${DAYS})?`, (m) => { const n = m[1] ? number(m[1]) : 1, f = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[m[2].toLowerCase()]; if (!Number.isInteger(n) || n < 1) return null; return `FREQ=${f}${n > 1 ? `;INTERVAL=${n}` : ''}${m[3] && f === 'MONTHLY' ? `;BYMONTHDAY=${m[3]}` : ''}${m[4] && f === 'WEEKLY' ? `;BYDAY=${WD[dayNumber(m[4])]}` : ''}`; });
  every(`(?=${dates})`, () => 'FREQ=YEARLY');
  if (!rule) cut(`(daily|weekly|monthly|yearly|annually)${END}`, (m) => { rule = `FREQ=${{ d: 'DAILY', w: 'WEEKLY', m: 'MONTHLY', y: 'YEARLY', a: 'YEARLY' }[m[1][0].toLowerCase()]}`; });
  if (!rule) cut(`(?:on )?${DAYS.replace(/\|sun\|.*\)/, ')')}s${END}`, (m) => { rule = `FREQ=WEEKLY;BYDAY=${WD[dayNumber(m[1])]}`; });
  if (rule) cut(`(?:until|till) (?:the )?(?:end of )?(?:${dates}|${MONTH}(?: (\\d{4}))?)${END}`, (m) => { const d = dated(m, 1); until = d; if (d === null && m[8]) { const y = year(m[9]) || (monthNumber(m[8]) >= M ? Y : Y + 1); until = dayOf(y, monthNumber(m[8]) + 1, 1) - 1; } if (until === null || until === undefined) return false; });

  // ---- which days
  const to = '(?:\\s*(?:to|until|till|-|–|—)\\s*)', lead = '(?:from |on |starting |beginning )?(?:the )?';
  cut(`${lead}${dates}${to}${dates}${END}`, (m) => { const a = dated(m, 1), b = dated(m, 8); if (a === null || b === null) return false; day = a; last = b < a ? dayOf(dateOf(b)[0] + 1, dateOf(b)[1], dateOf(b)[2]) : b; })
  || cut(`${lead}${NTH}${to}(?:the )?${NTH}(?: of)? ${MONTH}(?: (\\d{4}))?${END}`, (m) => { const a = soon(year(m[4]), monthNumber(m[3]), +m[1]), b = a === null ? null : soon(dateOf(a)[0], monthNumber(m[3]), +m[2]); if (b === null || b < a) return false; day = a; last = b; })
  || cut(`${lead}${MONTH} ${NTH}${to}${NTH}(?:,? (\\d{4}))?${END}`, (m) => { const a = soon(year(m[4]), monthNumber(m[1]), +m[2]), b = a === null ? null : soon(dateOf(a)[0], monthNumber(m[1]), +m[3]); if (b === null || b < a) return false; day = a; last = b; })
  || cut(`${lead}${dates}${END}`, (m) => { day = dated(m, 1); if (day === null) return false; })
  || cut(`(?:on )?(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d\\d)?${END}`, (m) => { if (+m[2] < 1 || +m[2] > 12) return false; day = soon(year(m[3]), +m[2], +m[1]); if (day === null) return false; })
  || cut(`(?:on )?(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d\\d))?${END}`, (m) => { let [d, k] = dayFirst ? [+m[1], +m[2]] : [+m[2], +m[1]]; if (k > 12 && d <= 12) [d, k] = [k, d]; if (k < 1 || k > 12) return false; day = soon(year(m[3]), k, d); if (day === null) return false; });
  if (day === null) cut(`(?:in|after) ${NUM} (days?|weeks?|months?|years?)(?: time)?${END}`, (m) => { const n = number(m[1]), u = m[2][0].toLowerCase(); if (!Number.isInteger(n)) return false; day = u === 'd' ? today + n : u === 'w' ? today + 7 * n : later(today, u === 'm' ? n : 12 * n); });
  if (day === null) cut(`in ${NUM}\\s*(min(?:ute)?s?|h(?:ou)?rs?|h)${END}`, (m) => { const w = now + number(m[1]) * (/^m/i.test(m[2]) ? 1 : 60); start = mod(Math.ceil(w / 5) * 5, DAY); day = div(Math.ceil(w / 5) * 5 / DAY); });
  const abbreviated = /(?<![\w])(?:sun|mon|wed|sat)(?=\s*(?:$|\u0001|\d|at\b|from\b|to\b|-|,|morning|afternoon|evening|night|next))/i;
  const weekdayAt = (m, i, next) => { const w = dayNumber(m[i]); if (/^(sun|mon|wed|sat)$/i.test(m[i]) && !next && !/^(on|this|next|from)\s/i.test(m[0]) && !abbreviated.test(s)) return null; if (next) return weekStart(today, 1) + 7 + mod(w - 1, 7); return today + mod(w - weekday(today), 7); };
  let sameDay = false;
  if (day === null) cut(`(?:from |on )?(?:this )?${DAYS}${to}${DAYS}${END}`, (m) => { day = weekdayAt(m, 1); if (day === null) return false; last = day + mod(dayNumber(m[2]) - dayNumber(m[1]), 7); })
  || cut(`(?:on )?${DAYS},? (?:of )?next week${END}`, (m) => { day = weekdayAt(m, 1, true); })
  || cut(`(?:on )?next ${DAYS}${END}`, (m) => { day = weekdayAt(m, 1, true); })
  || cut(`(?:on |this |on this )?${DAYS}${END}`, (m) => { day = weekdayAt(m, 1); if (day === null) return false; sameDay = day === today; });
  const words = [['(?:the )?day after tomorrow', 2], ['(?:tomorrow|tmrw)', 1], ['today', 0], ['tonight', 0]];
  for (const [w, n] of words) if (day === null || (sameDay && !n)) cut(`${w}${END}`, () => { day = today + n; sameDay = false; if (w === 'tonight') part = 'night'; });
  if (day === null) cut(`next (week|month|year)${END}`, (m) => { day = { w: today + 7, m: later(today, 1), y: later(today, 12) }[m[1][0].toLowerCase()]; });
  if (day === null) cut(`(?:on )?the ${'(\\d{1,2})(?:st|nd|rd|th)'}${END}`, (m) => { const d = +m[1]; if (d < 1 || d > 31) return false; day = d >= D && d <= daysIn(Y, M) ? dayOf(Y, M, d) : inMonth(Y, M + 1, d); });
  // "Night" by itself is only a time right after a day, and otherwise somebody's word for what it is.
  cut(`(?:in the |this |at )(morning|afternoon|evening|night)${END}`, (m) => { part = m[1].toLowerCase(); if (/^this /i.test(m[0])) day ??= today; }) || cut(`(?<=\u0001\\s*)(morning|afternoon|evening|night)${END}`, (m) => { part = m[1].toLowerCase(); });

  // ---- which times
  const half = part ? PART[part][1] : /(?<!\w)(?:dinner|supper|party|drinks|cinema|concert)(?!\w)/i.test(s) ? 'pm' : /(?<!\w)breakfast(?!\w)/i.test(s) ? 'am' : null, T = (m, i) => minutes(m[i], m[i + 1], m[i + 2], half), named = '(noon|midday|midnight)', name = (t) => (/^mid?n/i.test(t) ? 0 : 720);
  const span = (a, b, m) => { if (a === null || b === null) return false; if (m && !m[3] && m[6]) { const x = minutes(m[1], m[2], m[6]); a = x !== null && x < b ? x : minutes(m[1], m[2], m[6][0].toLowerCase() === 'p' ? 'am' : m[6]) ?? a; } if (b <= a && m && !m[6] && +m[4] <= 12 && b + 720 > a && b < 720) b += 720; start = a; end = b <= a ? b + DAY : b; return true; };
  if (start === null) cut(`(?:from |between |at |@ ?)?${CLOCK}(?:${TO}| and )${CLOCK}${END}`, (m) => { const clear = /^(from|between|at|@)/i.test(m[0]) || m[2] || m[3] || m[5] || m[6] || /[-–—]/.test(m[0]) || / to /i.test(m[0]); if (!clear || / and /i.test(m[0]) && !/^between/i.test(m[0]) || +m[1] > 24 || +m[4] > 24) return false; return span(T(m, 1), +m[1] > 12 && !m[6] ? minutes(m[4], m[5], null, 'am') : T(m, 4), m); })
  || cut(`(?:from |at )?${CLOCK}${TO}${named}${END}`, (m) => span(T(m, 1), name(m[4]) || DAY))
  || cut(`(?:from |at )?${named}${TO}${CLOCK}${END}`, (m) => span(name(m[1]), T(m, 2)))
  || cut(`(?:at |@ ?|from |by )${CLOCK}(?: o[’']?clock)?${END}`, (m) => { start = T(m, 1); if (start === null) return false; })
  || cut(`(\\d{1,2}):(\\d\\d)\\s*(am|pm|a\\.m\\.|p\\.m\\.)?${END}`, (m) => { start = T(m, 1); if (start === null) return false; })
  || cut(`(\\d{1,2})(\\.\\d\\d)?\\s*(am|pm|a\\.m\\.|p\\.m\\.)${END}`, (m) => { start = minutes(m[1], m[2]?.slice(1), m[3]); if (start === null) return false; })
  || cut(`(\\d{1,2}) o[’']?clock${END}`, (m) => { start = minutes(m[1], 0, null, half); if (start === null) return false; })
  || cut(`(?:at )?${named}${END}`, (m) => { start = name(m[1]); });
  if (end === null) cut(`(?:for )${NUM}(?:\\s*|-)(min(?:ute)?s?|h(?:ou)?rs?|h|days?|weeks?)${END}`, (m) => { const n = number(m[1]), u = m[2][0].toLowerCase(); if (u === 'd' || u === 'w') { if (last !== null || !Number.isInteger(n)) return false; length = -n * (u === 'w' ? 7 : 1); } else length = Math.round(n * (u === 'm' ? 1 : 60)); if (/ and a half/i.test(s)) return true; });
  if (end === null && length === null && start !== null) cut(`(\\d{1,3}(?:[.,]5)?)\\s*(min(?:ute)?s?|h(?:ou)?rs?|h)${END}`, (m) => { length = Math.round(number(m[1]) * (/^m/i.test(m[2]) ? 1 : 60)); });
  if (start === null && part && !whole) start = PART[part][0];

  // ---- where, and what is left
  const birthday = /(?<!\w)(birthday|anniversary)(?!\w)/i.test(s) && start === null && day !== null && !rule;
  if (birthday) rule = 'FREQ=YEARLY';
  const where = /(?<!\w)(?:at|in|@)\s*((?:the )?[A-Z0-9\u00c0-\u00de\u0002][^\u0001]*?)(?=\s*(?:\u0001|$|,|\swith\s|\son\s|\sfor\s))/u.exec(s);
  if (where && where.index > 1 && where[1].trim().length > 1) { o.place = where[1].trim(); s = `${s.slice(0, where.index)} \u0001 ${s.slice(where.index + where[0].length)}`; }
  const back = (t) => t.replace(/\u0002(\d+)\u0003/g, (_, i) => held[i]);
  o.title = back(s.split('\u0001').map((x) => x.trim().replace(/^[,;.:\s-]+|[,;\s-]+$/g, '')).filter(Boolean).join(' ').replace(/\s+/g, ' ').replace(/(?:\s(?:at|on|from|in|for|to|and|every|by|the))+$/i, '').trim());
  if (o.place) o.place = back(o.place);

  // ---- all of it together
  o.dated = day !== null || !!rule; o.timed = start !== null && !whole;
  if (rule) { if (until !== undefined && until !== null) { const [y, m, d] = dateOf(until), t = (n, k = 2) => String(n).padStart(k, '0'); rule += `;UNTIL=${t(y, 4)}${t(m)}${t(d)}`; } else if (times) rule += `;COUNT=${times}`; o.repeat = rule; }
  if (day === null) day = o.timed && start < mod(now, DAY) && !rule ? today + 1 : today; else if (sameDay && o.timed && start < mod(now, DAY)) day += 7;
  let w;
  if (!o.timed) { const n = length !== null && length < 0 ? -length : 1; w = o.dated || whole ? forDays(day, last ?? day + n - 1) : null; } else {
    const stop = end !== null ? (last ?? day) * DAY + end : length !== null ? (length < 0 ? day * DAY + start + (-length - 1) * DAY + long : day * DAY + start + length) : (last ?? day) * DAY + start + long;
    w = forTimes(day * DAY + start, stop, zone);
  }
  o.when = w;
  // The first date has to be one that the rule has.
  if (rule && w) o.when = firstDate(w, rule, today);
  return o;
}
const nth = (s) => ({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5, last: -1 })[s.toLowerCase()] || parseInt(s, 10);
/** The same day some months later, or the last day of that month. */
function later(day, months) { const [y, m, d] = dateOf(day), n = y * 12 + m - 1 + months, a = div(n / 12), b = mod(n, 12) + 1; return dayOf(a, b, Math.min(d, daysIn(a, b))); }
function inMonth(y, m, d) { for (let i = 0; i < 12; i++) { const n = y * 12 + m - 1 + i, a = div(n / 12), b = mod(n, 12) + 1; if (d <= daysIn(a, b)) return dayOf(a, b, d); } return null; }
/** Moves a time to the first day from `from` on that a rule has, counting from that day. */
function firstDate(w, rule, from = 0) {
  const e = cleanEvent({ id: 'x', ...w }), f = facts(e), day = div(f.start / DAY), at = mod(f.start, DAY), long = f.end - f.start, plain = rule.replace(/;(COUNT|UNTIL)=[^;]*/g, ''), start = Math.max(day, from);
  // Asked from a year before, as the first one would always count.
  for (const back of [0, 1, 2, 3, 4, 5, 6]) { const l = repeatTimes(plain, (start - back) * DAY + at, start, start + 1500).filter((x) => back > 0 || x > start * DAY + at); if (fitsRule(plain, start, at)) { const s = start * DAY + at; return f.day ? forDays(s / DAY, (s + long) / DAY - 1) : forTimes(s, s + long, e.zone, e.toZone); } if (l.length) { const s = l[0]; return f.day ? forDays(s / DAY, (s + long) / DAY - 1) : forTimes(s, s + long, e.zone, e.toZone); } }
  return w;
}
/** Whether a day is one that the rule would have by itself. */
function fitsRule(rule, day, at = 0) {
  const r = Calendar.readRule(rule);
  if (!r) return true;
  const [, m, d] = dateOf(day), wd = weekday(day), n = daysIn(dateOf(day)[0], m);
  if (r.months && !r.months.includes(m)) return false;
  if (r.dates && !r.dates.some((x) => x === d || n + 1 + x === d)) return false;
  if (r.days && !r.days.some(([k, w]) => w === wd && (!k || r.freq === 'YEARLY' && !r.months || k === div((d - 1) / 7) + 1 || k === -(div((n - d) / 7) + 1)))) return false;
  if (r.places && r.freq === 'MONTHLY') { const from = dayOf(dateOf(day)[0], m, 1), l = []; for (let i = 0; i < n; i++) if (!r.days || r.days.some(([, w]) => w === weekday(from + i))) l.push(from + i); return r.places.some((p) => l[p > 0 ? p - 1 : l.length + p] === day); }
  return true;
}

Object.assign(Calendar, { fromWords, firstDate, fitsRule, dayFirst, laterMonth: later });
if (typeof module !== 'undefined') module.exports = Calendar;
})();
