// Days, clocks and time zones. Nothing here touches the page.
//
// A day is a number, counted from 1 January 1970. A time is a number of minutes, counted from the same midnight. There are two kinds.
// What a clock on a wall shows is a `wall` time and belongs to a zone. A moment that is the same everywhere is counted in Greenwich
// and called `utc`. The zones come from the browser, which knows when their clocks change.
'use strict';

(() => {
const Calendar = globalThis.Calendar ??= {};
const DAY = 1440, MS = 60000;
const div = Math.floor, mod = (a, n) => ((a % n) + n) % n, two = (n) => String(n).padStart(2, '0');

// ---- days --------------------------------------------------------------------------------------------------------------------

/** The number of a day. The month begins at 1 and may be any number, so 13 is January of the next year. */
function dayOf(y, m, d) {
  y += div((m - 1) / 12); m = mod(m - 1, 12) + 1;
  const a = m <= 2 ? y - 1 : y, era = div(a / 400), of = a - era * 400, n = div((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  return era * 146097 + of * 365 + div(of / 4) - div(of / 100) + n - 719468;
}
/** [year, month from 1, day] */
function dateOf(day) {
  const z = day + 719468, era = div(z / 146097), e = z - era * 146097, y = div((e - div(e / 1460) + div(e / 36524) - div(e / 146096)) / 365);
  const n = e - (365 * y + div(y / 4) - div(y / 100)), p = div((5 * n + 2) / 153), m = p < 10 ? p + 3 : p - 9;
  return [y + era * 400 + (m <= 2 ? 1 : 0), m, n - div((153 * p + 2) / 5) + 1];
}
const daysIn = (y, m) => dayOf(y, m + 1, 1) - dayOf(y, m, 1);
/** 0 is Sunday. */
const weekday = (day) => mod(day + 4, 7);
const weekStart = (day, first) => day - mod(weekday(day) - first, 7);
/** The number of a week. If it begins on a Monday, week 1 is the one with the first Thursday, and otherwise the one with 1 January. */
function weekNumber(day, first) {
  const start = weekStart(day, first), reach = first === 1 ? 3 : 6, [y] = dateOf(start + reach), one = weekStart(dayOf(y, 1, first === 1 ? 4 : 1), first);
  return div((start - one) / 7) + 1;
}

const dayText = (day) => { const [y, m, d] = dateOf(day); return `${String(y).padStart(4, '0')}-${two(m)}-${two(d)}`; };
const clockText = (min) => `${two(div(min / 60))}:${two(min % 60)}`;
/** A number for `2026-12-28`, or null if there is no such day. */
function readDay(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  return y >= 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysIn(y, mo) ? dayOf(y, mo, d) : null;
}
/** `2026-12-28T12:30` as { wall, late }, or null. A `~` at the end means the second time that the clock shows this, on the night it is turned back. */
function readWall(s) {
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)(~?)$/.exec(s), day = m && readDay(m[1]);
  return m && day !== null && +m[2] < 24 && +m[3] < 60 ? { wall: day * DAY + m[2] * 60 + +m[3], late: !!m[4] } : null;
}
const wallText = (wall, late) => `${dayText(div(wall / DAY))}T${clockText(mod(wall, DAY))}${late ? '~' : ''}`;

// ---- zones ---------------------------------------------------------------------------------------------------------------------

const zones = new Map();
function zoneOf(name) {
  let z = zones.get(name);
  if (z === undefined) {
    try { z = { format: new Intl.DateTimeFormat('en-US', { timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }), years: new Map() }; } catch { z = null; }
    if (zones.size > 2000) zones.clear(); // a file could name any number of them
    zones.set(name, z);
  }
  return z;
}
const isZone = (name) => typeof name === 'string' && name.length < 64 && /^[A-Za-z]/.test(name) && !!zoneOf(name);
let place = null, asked = 0;
/** The zone of this computer. Asking takes long, and somebody may travel, so it is asked again each minute. */
const here = () => { const t = Date.now(); if (!place || t - asked > MS || t < asked) { place = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; asked = t; } return place; };

/** How many minutes a zone is ahead of Greenwich, asked of the browser. */
function ask(z, utc) {
  const [m, d, y, h, mi, s] = z.format.format(utc * MS).match(/\d+/g).map(Number);
  return Math.round(dayOf(y, m, d) * DAY + (h % 24) * 60 + mi + s / 60 - utc);
}
/** When the clocks change in a year, as [[utc, ahead], ...], beginning with the start of the year. Asking for each time by itself would be slow. */
function changes(z, year) {
  let list = z.years.get(year);
  if (list) return list;
  const from = dayOf(year, 1, 1) * DAY, to = dayOf(year + 1, 1, 1) * DAY;
  let at = from, now = ask(z, from);
  list = [[from, now]];
  while (at < to) {
    const next = Math.min(at + 4 * DAY, to), then = ask(z, next);
    if (then !== now) {
      let a = at, b = next;
      while (b - a > 1) { const m = div((a + b) / 2); if (ask(z, m) === now) a = m; else b = m; }
      if (b < to) list.push([b, ask(z, b)]);
      at = b; now = ask(z, b);
    } else at = next;
  }
  z.years.set(year, list);
  return list;
}
/** Minutes that a zone is ahead of Greenwich at a moment. */
function ahead(name, utc) {
  if (name === 'UTC') return 0;
  const z = zoneOf(name);
  if (!z) return 0;
  const list = changes(z, dateOf(div(utc / DAY))[0]);
  let i = list.length - 1;
  while (i > 0 && list[i][0] > utc) i--;
  return list[i][1];
}
/** The moment at which a clock in a zone shows `wall`. An hour that is left out counts as if the clocks hadn't changed yet, so 2:30 becomes 3:30. One
 *  that comes twice is the first of the two, or the second with `late`. */
function toUtc(name, wall, late = false) {
  if (!name) name = here();
  const before = ahead(name, wall - DAY), after = ahead(name, wall + DAY);
  if (before === after && ahead(name, wall - before) === before) return wall - before;
  const a = wall - before, b = wall - after, okA = ahead(name, a) === before, okB = ahead(name, b) === after;
  if (okA && okB) return late ? Math.max(a, b) : Math.min(a, b);
  return okB && !okA ? b : a;
}
/** What a clock in a zone shows at a moment. */
const toWall = (name, utc) => utc + ahead(name || here(), utc);
/** Whether the clock shows the same time twice around a moment, and this is the second. */
function isLate(name, utc) {
  const wall = toWall(name, utc);
  return toUtc(name, wall) !== utc && toUtc(name, wall, true) === utc;
}
/** All changes of the clock between two moments, as [utc, before, after]. */
function changesBetween(name, from, to) {
  const z = zoneOf(name), out = [];
  if (!z) return out;
  for (let y = dateOf(div(from / DAY))[0], end = dateOf(div(to / DAY))[0], was = ahead(name, dayOf(y, 1, 1) * DAY - 1); y <= end; y++)
    for (const [utc, now] of changes(z, y)) { if (now !== was && utc >= from && utc < to) out.push([utc, was, now]); was = now; }
  return out;
}
const zoneNames = new Map();
/** What people call a zone at a moment, such as CET or GMT+3. */
function zoneShort(name, utc) {
  try {
    let f = zoneNames.get(name);
    if (!f) zoneNames.set(name, (f = new Intl.DateTimeFormat(LANG, { timeZone: name, timeZoneName: 'short' })));
    return f.formatToParts(utc * MS).find((p) => p.type === 'timeZoneName')?.value || name;
  } catch { return name; }
}
const zoneCity = (name) => name.split('/').pop().replace(/_/g, ' ');

// ---- names from other programs -----------------------------------------------------------------------------------------------------

/** What Windows and Outlook call the zones. Each has the place that stands for it in Unicode's own list. */
const WINDOWS = {};
for (const [area, list] of Object.entries({
  Africa: 'E. Africa:Nairobi|W. Central Africa:Lagos|South Africa:Johannesburg|Egypt:Cairo|Morocco:Casablanca|South Sudan:Juba|Sudan:Khartoum|Sao Tome:Sao_Tome|Libya:Tripoli|Namibia:Windhoek',
  America: 'Aleutian:Adak|Alaskan:Anchorage|SA Western:La_Paz|Tocantins:Araguaina|Argentina:Buenos_Aires|Paraguay:Asuncion|SA Pacific:Bogota|Bahia:Bahia|Central (Mexico):Mexico_City|SA Eastern:Cayenne|Central America:Guatemala|Mountain:Denver|Central Brazilian:Cuiaba|Eastern (Mexico):Cancun|Venezuela:Caracas|Central:Chicago|Magallanes:Punta_Arenas|US Mountain:Phoenix|Yukon:Whitehorse|Eastern:New_York|Pacific (Mexico):Tijuana|Atlantic:Halifax|Turks And Caicos:Grand_Turk|Cuba:Havana|US Eastern:Indianapolis|Pacific:Los_Angeles|Mountain (Mexico):Mazatlan|Saint Pierre:Miquelon|Montevideo:Montevideo|Greenland:Godthab|Haiti:Port-au-Prince|Canada Central:Regina|Pacific SA:Santiago|E. South America:Sao_Paulo|Newfoundland:St_Johns',
  Asia: 'SE Asia:Bangkok|West Asia:Tashkent|Central Asia:Bishkek|Arab:Riyadh|Jordan:Amman|Russia Time Zone 11:Kamchatka|Kamchatka:Kamchatka|Arabic:Baghdad|Azerbaijan:Baku|Altai:Barnaul|Middle East:Beirut|Singapore:Singapore|Transbaikal:Chita|China:Shanghai|Sri Lanka:Colombo|Syria:Damascus|Bangladesh:Dhaka|Tokyo:Tokyo|Arabian:Dubai|West Bank:Hebron|W. Mongolia:Hovd|North Asia East:Irkutsk|Israel:Jerusalem|Afghanistan:Kabul|Pakistan:Karachi|Nepal:Katmandu|Yakutsk:Yakutsk|India:Calcutta|North Asia:Krasnoyarsk|Magadan:Magadan|N. Central Asia:Novosibirsk|Omsk:Omsk|North Korea:Pyongyang|Qyzylorda:Qyzylorda|Sakhalin:Sakhalin|Korea:Seoul|Russia Time Zone 10:Srednekolymsk|Taipei:Taipei|Georgian:Tbilisi|Iran:Tehran|Tomsk:Tomsk|Ulaanbaatar:Ulaanbaatar|Vladivostok:Vladivostok|Myanmar:Rangoon|Ekaterinburg:Yekaterinburg|Caucasus:Yerevan',
  Atlantic: 'Greenwich:Reykjavik|Azores:Azores|Cape Verde:Cape_Verde',
  Australia: 'Tasmania:Hobart|Cen. Australia:Adelaide|E. Australia:Brisbane|AUS Eastern:Sydney|AUS Central:Darwin|Aus Central W.:Eucla|Lord Howe:Lord_Howe|W. Australia:Perth',
  Etc: 'UTC-02:GMT+2|Mid-Atlantic:GMT+2|UTC-11:GMT+11|Dateline:GMT+12|UTC-08:GMT+8|UTC-09:GMT+9|UTC+12:GMT-12|UTC+13:GMT-13',
  Europe: 'Romance:Paris|W. Europe:Berlin|GTB:Bucharest|Turkey:Istanbul|GMT:London|Astrakhan:Astrakhan|Central Europe:Budapest|E. Europe:Chisinau|FLE:Kiev|Kaliningrad:Kaliningrad|Russian:Moscow|Belarus:Minsk|Russia Time Zone 3:Samara|Central European:Warsaw|Saratov:Saratov|Volgograd:Volgograd',
  Indian: 'Mauritius:Mauritius',
  Pacific: 'Central Pacific:Guadalcanal|West Pacific:Port_Moresby|New Zealand:Auckland|Hawaiian:Honolulu|Line Islands:Kiritimati|Samoa:Apia|Bougainville:Bougainville|Chatham Islands:Chatham|Easter Island:Easter|Fiji:Fiji|Marquesas:Marquesas|Norfolk:Norfolk|Tonga:Tongatapu',
})) for (const pair of list.split('|')) {
  const [w, place] = pair.split(':'), full = /^(UTC|Russia Time Zone)/.test(w) ? w : /\(Mexico\)$/.test(w) ? w.replace(' (', ' Standard Time (') : `${w} Standard Time`;
  WINDOWS[full.toLowerCase()] = `${area}/${place}`;
}
/** The zone that a name in a file from another program means, or null. */
function findZone(name) {
  if (typeof name !== 'string' || !name || name.length > 300) return null;
  const s = name.trim().replace(/^"|"$/g, ''), w = WINDOWS[s.toLowerCase()] || WINDOWS[s.toLowerCase().replace(/ (daylight|summer) time/, ' standard time')];
  if (/^(utc|gmt|z|etc\/utc|etc\/gmt|tzone:\/\/microsoft\/utc|coordinated universal time|greenwich mean time)$/i.test(s)) return 'UTC';
  if (w) return w;
  if (/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(s) && isZone(s) && (s.includes('/') || !/^(est|mst|hst)$/i.test(s))) return s;
  // Some put their own path in front, such as /mozilla.org/20050126_1/Europe/Berlin.
  const m = /(?:^|\/)((?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?)$/.exec(s);
  return m && isZone(m[1]) ? m[1] : null;
}

// ---- how people read it ---------------------------------------------------------------------------------------------------------------

const LANGUAGE = globalThis.navigator?.language || 'en-GB';
// The words are English like the rest, in the way this browser's English writes them.
const LANG = /^en/.test(LANGUAGE) ? LANGUAGE : 'en-GB';
const formats = new Map();
/** A day in words. `how` is what Intl.DateTimeFormat takes. */
function dayWords(day, how) {
  const k = JSON.stringify(how);
  let f = formats.get(k);
  if (!f) formats.set(k, (f = new Intl.DateTimeFormat(LANG, { ...how, timeZone: 'UTC' })));
  const s = f.format(day * DAY * MS);
  return LANG === 'en-US' ? s : s.replace(/^(\p{L}+), (?=\d)/u, '$1 '); // some versions put a comma after the day of the week and some don't
}
const LONG = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, SHORT = { weekday: 'short', day: 'numeric', month: 'short' };
/** What this browser's language does if nobody has said otherwise. */
const habits = (() => {
  let first = 1, twelve = false;
  try { twelve = /^h1[12]$/.test(new Intl.DateTimeFormat(LANGUAGE, { hour: 'numeric' }).resolvedOptions().hourCycle); } catch {}
  try {
    const l = new Intl.Locale(LANGUAGE), info = l.getWeekInfo?.() ?? l.weekInfo;
    if (info) first = info.firstDay % 7;
    else first = /^(US|CA|MX|BR|JP|KR|IL|IN|TW|HK|ZA|PH|TH|CO|PE|VE|SA|AU)$/.test(l.maximize().region) ? 0 : 1;
  } catch {}
  return { first, clock: twelve ? 12 : 24 };
})();
/** Minutes after midnight, as 14:30 or 2:30 pm. With `short`, 2 pm. */
function clock(min, how = habits.clock, short = false) {
  min = mod(min, DAY);
  const h = div(min / 60), m = min % 60;
  if (how === 24) return `${two(h)}:${two(m)}`;
  return `${h % 12 || 12}${short && !m ? '' : `:${two(m)}`} ${h < 12 ? 'am' : 'pm'}`;
}
/** From one time to another, and am or pm only once if both have the same. */
function clocks(a, b, how = habits.clock) {
  if (a === b) return clock(a, how);
  const x = clock(a, how), y = clock(b, how);
  return `${how === 12 && x.slice(-2) === y.slice(-2) ? x.slice(0, -3) : x} to ${y}`;
}

const now = () => Date.now() / MS;
/** A name that nobody else has. */
function tag(n = 12) {
  const L = 'abcdefghijklmnopqrstuvwxyz0123456789', out = [];
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n))) if (b < 252 && out.length < n) out.push(L[b % 36]);
  return out.join('');
}

Object.assign(Calendar, { DAY, MS, LANG, LONG, SHORT, habits, dayOf, dateOf, daysIn, weekday, weekStart, weekNumber, dayText, clockText, readDay, readWall, wallText, isZone, here, ahead, toUtc, toWall, isLate, changesBetween, zoneShort, zoneCity, findZone, WINDOWS, dayWords, clock, clocks, now, tag, mod });
if (typeof module !== 'undefined') module.exports = Calendar;
})();
