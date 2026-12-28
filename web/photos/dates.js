// Dates: out of the names of files, in plain words, and out of what somebody types into the search. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, { wall } = P.reader;
const DAY = 86400, lang = () => { const l = globalThis.navigator?.language; return /^en/.test(l || '') ? l : 'en-GB'; };

// ---- names of files ----------------------------------------------------------------------------------------------

/** The date in a name such as `IMG_20240305_143012.jpg` or `Screenshot 2024-03-05 at 14.30.12.png`, as { t, day }, or null. `day` says that there was no time. */
function fromName(name) {
  const s = name.replace(/\.[^.]*$/, '');
  let m = /(?<!\d)(19\d\d|20\d\d)([-_. ]?)(0[1-9]|1[0-2])\2(0[1-9]|[12]\d|3[01])(?:(?:[-_. T]| at )+([01]\d|2[0-3])([-_.:h ]?)([0-5]\d)(?:\6([0-5]\d))?(?=\d{3}(?!\d)|\D|$))?/i.exec(s);
  if (m && (m[5] !== undefined || !/^\d/.test(s.slice(m.index + m[0].length)))) {
    const t = wall(+m[1], +m[3], +m[4], +(m[5] || 0), +(m[7] || 0), +(m[8] || 0));
    if (t !== null) return m[5] === undefined ? { t, day: true } : { t };
  }
  // Some programs write the milliseconds since 1970.
  m = /(?<!\d)(1[0-9]{12})(?!\d)/.exec(s);
  return m && +m[1] > 9e11 ? { t: Math.floor(m[1] / 1000), utc: true } : null;
}

// ---- in words -------------------------------------------------------------------------------------------------------

/** A moment as the clock on the wall here, in seconds as if it were in Greenwich. */
function here(t) { const d = new Date(t * 1000); return t - d.getTimezoneOffset() * 60; }
const kept = new Map();
const says = (t, how) => { const k = JSON.stringify(how), l = lang(); let f = kept.get(k + l); if (!f) kept.set(k + l, (f = new Intl.DateTimeFormat(l, { ...how, timeZone: 'UTC' }))); return f.format(t * 1000); };
const said = {
  year: (t) => String(new Date(t * 1000).getUTCFullYear()),
  month: (t) => says(t, { month: 'long', year: 'numeric' }),
  short: (t) => says(t, { month: 'short', year: 'numeric' }),
  day: (t) => says(t, { weekday: 'long', day: 'numeric', month: 'long' }),
  brief: (t) => says(t, { weekday: 'short', day: 'numeric', month: 'short' }),
  date: (t) => says(t, { day: 'numeric', month: 'long', year: 'numeric' }),
  time: (t) => says(t, { hour: 'numeric', minute: '2-digit' }),
  full: (t) => says(t, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  /** From one day to another, without saying anything twice. */
  span(a, b) { const f = new Intl.DateTimeFormat(lang(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); return f.formatRange ? f.formatRange(a * 1000, b * 1000).replace(/\u2009/g, ' ') : `${f.format(a * 1000)} – ${f.format(b * 1000)}`; },
  long(s) { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, z = (n) => String(n).padStart(2, '0'); return h ? `${h}:${z(m)}:${z(s % 60)}` : `${m}:${z(s % 60)}`; },
};
/** `2024-03-05T14:30:12` to seconds and back. */
const toText = (t, day) => new Date(t * 1000).toISOString().slice(0, day ? 10 : 19);
const fromText = (s) => { const t = Date.parse(s.length === 10 ? `${s}T00:00:00Z` : `${s}Z`); return Number.isFinite(t) ? t / 1000 : null; };

// ---- what somebody types ------------------------------------------------------------------------------------------------

const MONTHS = 'january february march april may june july august september october november december'.split(' ');
const DAYS = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ');
const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const SEASONS = { spring: [2, 3], summer: [5, 3], autumn: [8, 3], fall: [8, 3], winter: [11, 3] }; // from which month and how many, in the north
const FEASTS = { christmas: [12, 24, 3], xmas: [12, 24, 3], "new year's eve": [12, 31, 1], 'new years eve': [12, 31, 1], "new year's": [12, 31, 2], 'new year': [12, 31, 2], halloween: [10, 31, 1], "valentine's day": [2, 14, 1] };
const utc = (y, m, d = 1) => Date.UTC(y, m, d) / 1000, up = (s) => s[0].toUpperCase() + s.slice(1);
const month = (s) => { const i = MONTHS.findIndex((m) => m === s || (s.length >= 3 && m.slice(0, 3) === s) || (s === 'sept' && m === 'september')); return i; };
const MONTH = `(${MONTHS.join('|')}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)`, YEAR = '((?:19|20)\\d\\d)', NTH = '(\\d{1,2})(?:st|nd|rd|th)?';

/** Ways to say a date. Each gives a time from and to, or something that comes back every year, and how it is to be called. */
function ways(now) {
  const today = Math.floor(here(now) / DAY) * DAY, d = new Date(today * 1000), [Y, M, D] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()], week = today - ((d.getUTCDay() + 6) % 7) * DAY;
  const span = (from, to, name) => ({ from, to, name }), year = (y) => span(utc(y, 0), utc(y + 1, 0), String(y)), mon = (y, m) => span(utc(y, m), utc(y, m + 1), said.month(utc(y, m)));
  const day = (t) => span(t, t + DAY, said.date(t)), real = (y, m, dd) => dd >= 1 && dd <= new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const season = (s, y) => { const [m, n] = SEASONS[s]; return span(utc(y, m), utc(y, m + n), s === 'winter' ? `Winter ${y}/${String(y + 1).slice(2)}` : `${up(s)} ${y}`); };
  /** The newest one that has begun, or the one before that. */
  const lastSeason = (s, last) => { let y = Y; if (utc(y, SEASONS[s][0]) > today) y--; const x = season(s, y); return last && x.to > today ? season(s, y - 1) : x; };
  const feast = (s, y) => { const [m, dd, n] = FEASTS[s]; return span(utc(y, m - 1, dd), utc(y, m - 1, dd + n), `${up(s)} ${y}`); };
  const back = (n, unit) => (unit === 'day' ? today - n * DAY : unit === 'week' ? today - n * 7 * DAY : unit === 'month' ? utc(Y, M - n, Math.min(D, new Date(Date.UTC(Y, M - n + 1, 0)).getUTCDate())) : utc(Y - n, M, D));
  const S = `(${Object.keys(SEASONS).join('|')})`, H = `(${Object.keys(FEASTS).join('|')})`, count = (s) => NUMBERS[s] || +s;
  return [
    [`${YEAR}-(\\d\\d)-(\\d\\d)`, (y, m, dd) => m >= 1 && m <= 12 && real(+y, m - 1, +dd) && day(utc(+y, m - 1, +dd))],
    [`${NTH}(?: of)? ${MONTH},? ${YEAR}`, (dd, m, y) => real(+y, month(m), +dd) && day(utc(+y, month(m), +dd))],
    [`${MONTH} ${NTH},? ${YEAR}`, (m, dd, y) => real(+y, month(m), +dd) && day(utc(+y, month(m), +dd))],
    [`${MONTH},? ${YEAR}`, (m, y) => mon(+y, month(m))],
    [`${YEAR} ${MONTH}`, (y, m) => mon(+y, month(m))],
    [`${YEAR}[-/](\\d\\d)`, (y, m) => m >= 1 && m <= 12 && mon(+y, m - 1)],
    [`(\\d\\d?)[/.]${YEAR}`, (m, y) => m >= 1 && m <= 12 && mon(+y, m - 1)],
    [`${YEAR} ?(?:-|–|to|until) ?${YEAR}`, (a, b) => +a <= +b && span(utc(+a, 0), utc(+b + 1, 0), `${a} to ${b}`)],
    [`${S},? ${YEAR}`, (s, y) => season(s, +y)],
    [`(last|this) ${S}`, (w, s) => lastSeason(s, w === 'last')],
    [`${H},? ${YEAR}`, (s, y) => feast(s, +y)],
    [`last ${H}`, (s) => { const x = feast(s, Y); return x.from > today ? feast(s, Y - 1) : x; }],
    [H, (s) => { const [m, dd, n] = FEASTS[s]; return { days: Array.from({ length: n }, (_, i) => { const x = new Date(Date.UTC(2001, m - 1, dd + i)); return (x.getUTCMonth() + 1) * 100 + x.getUTCDate(); }), name: up(s) }; }],
    [`(?:the )?(?:last|past) (\\d{1,3}|${Object.keys(NUMBERS).join('|')}) (day|week|month|year)s?`, (n, u) => span(back(count(n), u) + (u === 'day' ? DAY : 0), today + DAY, `Last ${count(n) === 1 ? '' : count(n) + ' '}${u}${count(n) === 1 ? '' : 's'}`)],
    [`(\\d{1,3}|${Object.keys(NUMBERS).join('|')}) (day|week|month|year)s? ago`, (n, u) => { const t = back(count(n), u), x = new Date(t * 1000); return u === 'day' ? day(t) : u === 'week' ? span(t - ((x.getUTCDay() + 6) % 7) * DAY, t - ((x.getUTCDay() + 6) % 7) * DAY + 7 * DAY, `${up(n)} week${count(n) === 1 ? '' : 's'} ago`) : u === 'month' ? mon(x.getUTCFullYear(), x.getUTCMonth()) : year(x.getUTCFullYear()); }],
    ['on this day|this day', () => ({ days: [(M + 1) * 100 + D], name: `Every ${says(today, { day: 'numeric', month: 'long' })}` })],
    ['today', () => ({ ...day(today), name: 'Today' })],
    ['yesterday', () => ({ ...day(today - DAY), name: 'Yesterday' })],
    ['last weekend', () => span(week - 2 * DAY, week, 'Last weekend')],
    ['last week', () => span(week - 7 * DAY, week, 'Last week')], ['this week', () => span(week, week + 7 * DAY, 'This week')],
    ['last month', () => mon(Y, M - 1)], ['this month', () => mon(Y, M)], ['last year', () => year(Y - 1)], ['this year', () => year(Y)],
    [`last ${MONTH}`, (m) => { const y = utc(Y, month(m) + 1) > today ? Y - 1 : Y; return mon(y, month(m)); }],
    [`last (${DAYS.join('|')})`, (s) => { const n = (d.getUTCDay() - DAYS.indexOf(s) + 7) % 7 || 7; return day(today - n * DAY); }],
    [`${NTH}(?: of)? ${MONTH}`, (dd, m) => real(2000, month(m), +dd) && { days: [(month(m) + 1) * 100 + +dd], name: `Every ${+dd} ${up(MONTHS[month(m)])}` }],
    [`${MONTH} (\\d{1,2})(?:st|nd|rd|th)?`, (m, dd) => real(2000, month(m), +dd) && { days: [(month(m) + 1) * 100 + +dd], name: `Every ${+dd} ${up(MONTHS[month(m)])}` }],
    [YEAR, (y) => year(+y)], [`(\\d{3})0s`, (y) => span(utc(+y * 10, 0), utc(+y * 10 + 10, 0), `${y}0s`)],
    [S, (s) => { const [m, n] = SEASONS[s]; return { months: Array.from({ length: n }, (_, i) => (m + i) % 12), name: `Every ${s}` }; }],
    [`in ${MONTH}|${MONTH}`, (a, b) => ({ months: [month(a || b)], name: `Every ${up(MONTHS[month(a || b)])}` })],
  ];
}
/** Takes the dates out of a search. Gives { dates: [{ from, to, months, days, name }], rest }, where rest is what else was typed. */
function find(query, now = Date.now() / 1000) {
  let s = ` ${query.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim()} `;
  const dates = [];
  for (const [how, make] of ways(now)) {
    const alone = how === YEAR || how.startsWith('in (') ? '(?:in |from |of )?' : '(?:in |from |on |of |at |the |during )?';
    s = s.replace(new RegExp(`(?<=[\\s(])(before |until |after |since |between )?${alone}(?:${how})(?=[\\s,.)]|'s )`, 'g'), (all, edge, ...m) => {
      if (/^may$/.test(all.trim()) && s.trim() !== 'may') return all; // it is a name and a word too
      let x = make(...m.slice(0, -2).filter((y) => typeof y !== 'object'));
      if (!x) return all;
      edge = edge?.trim();
      if (x.from !== undefined && edge && edge !== 'between') x = edge === 'before' ? { to: x.from, name: `Before ${x.name}` } : edge === 'until' ? { to: x.to, name: `Until ${x.name}` } : edge === 'after' ? { from: x.to, name: `After ${x.name}` } : { from: x.from, name: `Since ${x.name}` };
      dates.push({ ...x, ...(edge === 'between' && { between: true }) });
      return ` \u0001${dates.length - 1}\u0001 `;
    });
  }
  // "between X and Y", and "X to Y"
  s = s.replace(/\u0001(\d+)\u0001\s+(and|to|until|-|–)\s+\u0001(\d+)\u0001/g, (all, a, word, b) => {
    const [x, y] = [dates[a], dates[b]];
    if (x?.from === undefined || y?.to === undefined || (word === 'and' && !x.between) || x.from >= y.to) return all;
    dates[a] = { from: x.from, to: y.to, name: `${x.name} to ${y.name}` }; dates[b] = null;
    return ' ';
  });
  return { dates: dates.filter(Boolean), rest: s.replace(/\u0001\d+\u0001/g, ' ').replace(/\s+/g, ' ').trim() };
}
/** If a time fits to one of the dates that were found. */
function fits(x, t) {
  if (x.from !== undefined && t < x.from) return false;
  if (x.to !== undefined && t >= x.to) return false;
  if (!x.months && !x.days) return true;
  const d = new Date(t * 1000);
  return x.months ? x.months.includes(d.getUTCMonth()) : x.days.includes((d.getUTCMonth() + 1) * 100 + d.getUTCDate());
}
P.dates = { fromName, here, said, toText, fromText, find, fits, DAY };
})();
