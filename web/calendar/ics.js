// iCalendar files, in and out, as they really come from Google, Apple and Outlook. Nothing here touches the page.
//
// A file from outside is never trusted. It can only become the parts of an event that file.js knows, and what isn't known is kept as text and written out
// again. Everything takes a time that only grows with the size of the file.
'use strict';

(() => {
const { DAY, MS, dayOf, dateOf, weekday, readDay, readWall, dayText, wallText, clockText, toUtc, toWall, isLate, ahead, changesBetween, findZone, isZone, here, WINDOWS, zoneShort, readRule, writeRule, WD, facts, keyOf, wallOfKey, onDate, cleanEvent, cleanCal, address, sameValue: same, forTimes, forDays, COLOURS, SINGLE, mod } = Calendar;
const div = Math.floor, two = (n) => String(n).padStart(2, '0');
const MOST = 100e6, LONG = 64000;

// ---- lines and blocks ---------------------------------------------------------------------------------------------------------------------

/** The text of a file, with its folded lines whole again. Some programs fold in the middle of a letter, so this is done with the bytes. */
function unfold(input) {
  if (typeof input === 'string') return input.replace(/^\ufeff/, '').replace(/\r\n?|\n/g, '\n').replace(/\n[ \t]/g, '');
  let b = input;
  if (b.length > MOST) throw new Error('This file is too large.');
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return unfold(new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b));
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c !== 13 && c !== 10) { out[n++] = c; continue; }
    if (c === 13 && b[i + 1] === 10) i++;
    if (b[i + 1] === 32 || b[i + 1] === 9) i++; else out[n++] = 10;
  }
  b = out.subarray(0, n);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
/** `NAME;KEY=value;KEY="a value":text` as { name, params, value, raw }, or null. */
function property(raw) {
  const m = /^[A-Za-z0-9_.-]{1,100}(?=[;:])/.exec(raw);
  if (!m) return null;
  const params = {};
  let i = m[0].length;
  while (raw[i] === ';') {
    let j = ++i;
    while (j < raw.length && raw[j] !== '=' && raw[j] !== ';' && raw[j] !== ':') j++;
    const key = raw.slice(i, j).toUpperCase();
    let v = '';
    if (raw[j] === '=') {
      j++;
      while (j < raw.length && raw[j] !== ';' && raw[j] !== ':') {
        if (raw[j] === '"') { const e = raw.indexOf('"', j + 1); if (e < 0) { j = raw.length; break; } v += raw.slice(j + 1, e); j = e + 1; } else { let e = j; while (e < raw.length && !';:"'.includes(raw[e])) e++; v += raw.slice(j, e); j = e; }
      }
    }
    if (key && key !== '__PROTO__') params[key] = v.replace(/\^(n|'|\^)/g, (_, c) => ({ n: '\n', "'": '"', '^': '^' })[c]);
    i = j;
  }
  return raw[i] === ':' ? { name: m[0].toUpperCase(), params, value: raw.slice(i + 1), raw } : null;
}
/** The blocks of a file as { name, props, kids, raw }. A block that isn't closed ends with the one around it. */
function blocks(text) {
  const top = { name: '', props: [], kids: [] }, stack = [top];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    const at = stack[stack.length - 1], m = /^(BEGIN|END):\s*([A-Za-z0-9-]{1,60})\s*$/i.exec(raw);
    if (m && m[1].toUpperCase() === 'BEGIN') { const b = { name: m[2].toUpperCase(), props: [], kids: [] }; at.kids.push(b); if (stack.length > 20) throw new Error('This file is damaged.'); stack.push(b); continue; }
    if (m) { const n = m[2].toUpperCase(); for (let i = stack.length - 1; i > 0; i--) if (stack[i].name === n) { stack.length = i; break; } continue; }
    const p = property(raw);
    if (p) at.props.push(p); else if (at.props.length && /^(DESCRIPTION|SUMMARY|LOCATION|COMMENT)$/.test(at.props.at(-1).name)) at.props.at(-1).value += `\\n${raw}`; // some forget to fold
  }
  return top;
}
const rawOf = (b) => [`BEGIN:${b.name}`, ...b.props.map((p) => p.raw), ...b.kids.map(rawOf), `END:${b.name}`].join('\n');
const plain = (s) => s.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c)).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
const first = (b, name) => b.props.find((p) => p.name === name);
const words = (b, name) => { const p = first(b, name); return p ? plain(p.value).trim() || undefined : undefined; };

/** Google writes notes as a page of the web. This is what they say. */
function plainNotes(s) {
  if (!s || !/<\/?(br|p|a|b|i|u|ul|ol|li|span|div|strong|em|html-blob|h[1-6]|table|tr|td|font)\b[^<>]*>/i.test(s)) return s || '';
  const links = [];
  let t = s.replace(/<(\/?)([a-z0-9-]+)([^<>]*)>/gi, (all, close, tag, rest) => {
    const n = tag.toLowerCase();
    if (n === 'br') return '\n';
    if (n === 'a') { if (!close) { links.push(/\bhref\s*=\s*["']?([^"'\s<>]+)/i.exec(rest)?.[1] || ''); return '\u0001'; } return `\u0002${links.pop() || ''}\u0003`; }
    if (n === 'li' && !close) return '\n• ';
    return /^(p|div|ul|ol|h[1-6]|tr|table|html-blob)$/.test(n) && (close || n === 'html-blob') ? '\n' : '';
  });
  t = t.replace(/\u0001([^\u0001-\u0003]*)\u0002([^\u0003]*)\u0003/g, (_, a, h) => (!h || h === a || h === `mailto:${a}` || a.includes(h) ? a || h : `${a} (${h})`)).replace(/[\u0001-\u0003]/g, '');
  return t.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|amp|lt|gt|quot|nbsp|apos);/gi, (all, e) => { const k = e.toLowerCase(); if (k[0] !== '#') return { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', apos: '’' }[k]; const c = k[1] === 'x' ? parseInt(k.slice(2), 16) : +k.slice(1); return c > 31 && c < 0x110000 && (c < 0xd800 || c > 0xdfff) ? String.fromCodePoint(c) : ' '; }).replace(/\n{3,}/g, '\n\n').trim();
}

// ---- times ------------------------------------------------------------------------------------------------------------------------------------

/** `20270104T093000Z` as { day } or { wall, z }. Seconds are rounded, so 23:59:59 is midnight. */
function stamp(s) {
  const m = /^\s*(\d{4})-?(\d\d)-?(\d\d)(?:T(\d\d):?(\d\d):?(\d\d)?(?:\.\d+)?(Z?))?\s*$/i.exec(s);
  if (!m) return null;
  const day = readDay(`${m[1]}-${m[2]}-${m[3]}`);
  if (day === null) return null;
  if (m[4] === undefined) return { day };
  if (+m[4] > 24 || +m[5] > 59 || +(m[6] || 0) > 60) return null;
  return { wall: day * DAY + m[4] * 60 + +m[5] + (+(m[6] || 0) > 29 ? 1 : 0), z: !!m[7], up: +(m[6] || 0) > 29 };
}
/** Minutes of `P1DT2H30M`, as { days, minutes }. */
function duration(s) {
  const m = /^\s*([+-]?)P(?:(\d{1,5})W)?(?:(\d{1,6})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,7})M)?(?:(\d{1,8})S)?)?\s*$/i.exec(s);
  if (!m) return null;
  const f = m[1] === '-' ? -1 : 1, n = (i) => +(m[i] || 0);
  return { days: f * (n(2) * 7 + n(3)) || 0, minutes: f * (n(4) * 60 + n(5) + Math.round(n(6) / 60)) || 0 };
}
const offset = (s) => { const m = /^\s*([+-])(\d\d):?(\d\d)(?::?\d\d)?\s*$/.exec(s || ''); return m ? (m[1] === '-' ? -1 : 1) * (m[2] * 60 + +m[3]) : null; };

/** The rules of a VTIMEZONE as a function from a moment to minutes ahead of Greenwich. */
function ownZone(b) {
  const parts = [];
  for (const k of b.kids.slice(0, 200)) {
    const s = stamp(first(k, 'DTSTART')?.value || ''), from = offset(first(k, 'TZOFFSETFROM')?.value), to = offset(first(k, 'TZOFFSETTO')?.value);
    if (!s || s.wall === undefined || to === null) continue;
    let rule = first(k, 'RRULE')?.value;
    if (rule) { const r = readRule(rule), u = stamp(/UNTIL=(\d{8}T\d{6}Z)/i.exec(rule)?.[1] || ''); if (r && u) r.until = div((u.wall + (from ?? to)) / DAY); rule = r && !r.hours && !r.minutes ? writeRule(r) : null; }
    parts.push({ start: s.wall, from: from ?? to, to, rule, also: k.props.filter((p) => p.name === 'RDATE').flatMap((p) => p.value.split(',')).slice(0, 500).map(stamp).filter((x) => x?.wall !== undefined).map((x) => x.wall), name: k.name });
  }
  if (!parts.length) return null;
  const years = new Map(), begins = (y) => {
    if (!years.has(y)) {
      const l = [], a = dayOf(y - 1, 1, 1), z = dayOf(y + 1, 1, 1);
      for (const p of parts) for (const w of [...(p.rule ? [Calendar.lastOf(p.rule, p.start) ?? p.start, ...Calendar.repeatTimes(p.rule, p.start, a, z)] : [p.start]), ...p.also]) if (w < z * DAY) l.push([w - p.from, p.to]);
      years.set(y, l.sort((x, y) => x[0] - y[0]));
    }
    return years.get(y);
  };
  const base = (parts.find((p) => p.name === 'STANDARD') || parts[0]).to;
  return (utc) => { let o = base; for (const [t, to] of begins(dateOf(div(utc / DAY))[0])) { if (t > utc) break; o = to; } return o; };
}
/** The zone of the browser's list that behaves like one, seen around some year. */
function likeZone(off, name, year) {
  const points = [];
  for (let d = dayOf(year, 1, 1); d < dayOf(year + 2, 1, 1); d += 5) points.push(d * DAY + 721);
  const want = points.map(off), fits = (z) => points.every((t, i) => ahead(z, t) === want[i]);
  const known = [here(), ...new Set(Object.values(WINDOWS))], good = known.filter((z) => isZone(z) && fits(z)), low = name.toLowerCase();
  const city = good.find((z) => low.includes(Calendar.zoneCity(z).toLowerCase()));
  if (city || good.length) return city || good[0];
  return want.every((o) => o === want[0]) && want[0] % 60 === 0 && Math.abs(want[0]) <= 720 ? (want[0] ? `Etc/GMT${want[0] > 0 ? '-' : '+'}${Math.abs(want[0]) / 60}` : 'UTC') : null;
}

// ---- an event ------------------------------------------------------------------------------------------------------------------------------------

const PARTSTAT = { ACCEPTED: 'yes', TENTATIVE: 'maybe', DECLINED: 'no' };
// The colours of our own as names that CSS has, which is what iCalendar wants.
const CSS = { green: 'seagreen', blue: 'royalblue', red: 'crimson', orange: 'darkorange', yellow: 'gold', purple: 'mediumpurple', pink: 'hotpink', teal: 'teal', brown: 'sienna', grey: 'gray' };
const NAMED = { ...Object.fromEntries(Object.entries(CSS).map(([k, v]) => [v, k])), green: 'green', darkgreen: 'green', forestgreen: 'green', mediumseagreen: 'green', blue: 'blue', navy: 'blue', dodgerblue: 'blue', steelblue: 'blue', cornflowerblue: 'blue', deepskyblue: 'blue', red: 'red', tomato: 'red', firebrick: 'red', darkred: 'red', orange: 'orange', coral: 'orange', yellow: 'yellow', goldenrod: 'yellow', purple: 'purple', violet: 'purple', rebeccapurple: 'purple', darkviolet: 'purple', slateblue: 'purple', pink: 'pink', deeppink: 'pink', magenta: 'pink', cyan: 'teal', turquoise: 'teal', darkcyan: 'teal', lightseagreen: 'teal', brown: 'brown', chocolate: 'brown', saddlebrown: 'brown', grey: 'grey', gray: 'grey', slategray: 'grey', silver: 'grey', black: 'grey' };
const colourOf = (s) => { const v = (s || '').trim().toLowerCase(), m = /^(#[0-9a-f]{6})([0-9a-f]{2})?$/.exec(v); return m ? m[1] : NAMED[v]; };
/** Known, and either in the event already or worth nothing later. */
const KNOWN = new Set(['UID', 'DTSTART', 'DTEND', 'DURATION', 'SUMMARY', 'LOCATION', 'DESCRIPTION', 'URL', 'SEQUENCE', 'STATUS', 'TRANSP', 'CLASS', 'COLOR', 'ORGANIZER', 'ATTENDEE', 'RRULE', 'EXDATE', 'RDATE', 'RECURRENCE-ID', 'DTSTAMP', 'CREATED', 'LAST-MODIFIED', 'X-ALT-DESC', 'X-MICROSOFT-CDO-ALLDAYEVENT', 'X-MICROSOFT-CDO-BUSYSTATUS', 'X-MICROSOFT-CDO-INTENDEDSTATUS', 'X-MOZ-GENERATION', 'X-MOZ-LASTACK', 'X-LIC-ERROR', 'X-APPLE-TRAVEL-ADVISORY-BEHAVIOR']);

function mailOf(p) {
  const s = p.value.trim(), m = /^mailto:/i.test(s) ? s.slice(7) : p.params.EMAIL || s;
  let v = m.replace(/^mailto:/i, '');
  try { v = decodeURIComponent(v); } catch {}
  return address(v.replace(/^<|>$/g, ''));
}
function person(p) { const mail = mailOf(p), name = plain(p.params.CN || '').trim(); return mail || name ? { ...(mail && { mail }), ...(name && name.toLowerCase() !== mail && { name }) } : undefined; }
/** A number that is the same for the same text, for events that came without a name. */
function hash(s) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }

/**
 * A VEVENT as { uid, date, e, seq, moment, broken }. `date` is the wall time of RECURRENCE-ID and its zone. `T` knows the zones of the file, `home` is the zone
 * for single events that are in Greenwich time, which is how Google writes them.
 */
function eventOf(b, T, home, tell) {
  const time = (p) => {
    const s = p && stamp(p.value);
    if (!s) return null;
    if (s.day !== undefined) return s;
    if (s.z) return { wall: s.wall, zone: 'UTC', late: false };
    const name = p.params.TZID;
    if (!name) return { wall: s.wall, zone: undefined, late: false };
    const z = T(name, dateOf(div(s.wall / DAY))[0]);
    if (z.zone) return { wall: s.wall, zone: z.zone, late: false };
    if (z.off) { let u = s.wall - z.off(s.wall); u = s.wall - z.off(u); return { wall: u, zone: 'UTC', late: false }; }
    return { wall: s.wall, zone: undefined, late: false };
  };
  let start = time(first(b, 'DTSTART')), end = time(first(b, 'DTEND'));
  const cdo = (n) => first(b, `X-MICROSOFT-CDO-${n}`)?.value.trim().toUpperCase(), e = {}, more = [];
  if (!start) return null;
  const long = first(b, 'DURATION') && duration(first(b, 'DURATION').value), repeats = b.props.some((p) => p.name === 'RRULE' || p.name === 'RDATE' || p.name === 'RECURRENCE-ID');
  if (start.day === undefined && cdo('ALLDAYEVENT') === 'TRUE' && mod(start.wall, DAY) === 0 && (!end || (end.wall !== undefined && mod(end.wall, DAY) === 0))) { start = { day: start.wall / DAY }; end = end && { day: end.wall / DAY }; }
  if (start.day !== undefined) {
    let last = start.day;
    if (end) last = end.day !== undefined ? end.day - 1 : div((end.wall - 1) / DAY); else if (long) last = start.day + long.days + Math.ceil(long.minutes / DAY) - 1;
    Object.assign(e, forDays(start.day, Math.max(start.day, last)));
  } else {
    if (end && end.day !== undefined) end = { wall: end.day * DAY, zone: start.zone, late: false };
    if (!end && long) { const u = toUtc(start.zone || 'UTC', start.wall + long.days * DAY) + long.minutes; end = long.minutes ? { wall: toWall(start.zone || 'UTC', u), zone: start.zone, late: isLate(start.zone || 'UTC', u) } : { wall: start.wall + long.days * DAY, zone: start.zone, late: false }; }
    end ||= start;
    if (start.zone === undefined) end.zone = undefined;
    else if (end.zone === undefined) end.zone = start.zone;
    if (start.zone === 'UTC' && !repeats && home && home !== 'UTC') [start, end] = [start, end].map((t) => { const u = toUtc(t.zone, t.wall, t.late); return { wall: toWall(home, u), zone: home, late: isLate(home, u) }; });
    // An end that would be before the start as the clocks go, on the night they are turned back.
    if (start.zone && end.zone === start.zone && end.wall < start.wall && toUtc(end.zone, end.wall, true) > toUtc(start.zone, start.wall, start.late)) end.late = true;
    Object.assign(e, forTimes(start.wall, end.wall, start.zone, end.zone, start.late, end.late));
  }
  e.title = words(b, 'SUMMARY'); e.place = words(b, 'LOCATION'); e.link = words(b, 'URL');
  e.notes = words(b, 'DESCRIPTION') ?? (first(b, 'X-ALT-DESC') ? plainNotes(plain(first(b, 'X-ALT-DESC').value)) || undefined : undefined);
  const status = first(b, 'STATUS')?.value.trim().toUpperCase(), transp = first(b, 'TRANSP')?.value.trim().toUpperCase(), cls = first(b, 'CLASS')?.value.trim().toUpperCase();
  if (status === 'CANCELLED') e.state = 'cancelled'; else if (status === 'TENTATIVE') e.state = 'maybe';
  if (transp ? transp === 'TRANSPARENT' : cdo('BUSYSTATUS') === 'FREE') e.free = true;
  if (cls === 'PRIVATE' || cls === 'CONFIDENTIAL') e.secret = cls.toLowerCase();
  if (first(b, 'COLOR')) { e.color = colourOf(first(b, 'COLOR').value); if (!e.color) more.push(first(b, 'COLOR').raw); }
  const by = first(b, 'ORGANIZER');
  if (by) e.by = person(by);
  const guests = {};
  for (const p of b.props) {
    if (p.name === 'ATTENDEE') {
      const mail = mailOf(p);
      if (!mail) { if (p.raw.length < LONG) more.push(p.raw); continue; }
      const { CN, PARTSTAT: a, ROLE, RSVP, EMAIL, CUTYPE, 'X-NUM-GUESTS': n, 'X-RESPONSE-COMMENT': say, SCHEDULE, ...rest } = p.params, name = plain(CN || '').trim(), g = {};
      if (name && name.toLowerCase() !== mail) g.name = name;
      if (PARTSTAT[(a || '').toUpperCase()]) g.answer = PARTSTAT[a.toUpperCase()];
      if (ROLE === 'OPT-PARTICIPANT') g.may = true; else if (ROLE && ROLE !== 'REQ-PARTICIPANT') g.role = ROLE.slice(0, 60);
      if (CUTYPE && CUTYPE !== 'INDIVIDUAL') g.kind = CUTYPE.slice(0, 60);
      if (say) g.words = plain(say).slice(0, 2000);
      if (n && n !== '0') g.with = n.slice(0, 20);
      guests[mail] = g;
    } else if (!KNOWN.has(p.name)) { if (p.raw.length < LONG) more.push(p.raw); else tell('large'); }
  }
  if (Object.keys(guests).length) e.guests = guests;
  const remind = [];
  for (const k of b.kids) {
    if (k.name === 'VALARM') {
      const t = first(k, 'TRIGGER'), a = first(k, 'ACTION')?.value.trim().toUpperCase() || 'DISPLAY', d = t && duration(t.value);
      if (a === 'NONE' || !t) continue;
      if (d && (a === 'DISPLAY' || a === 'AUDIO') && (t.params.RELATED || 'START').toUpperCase() === 'START') { remind.push(-(d.days * DAY + d.minutes) || 0); continue; }
    }
    const raw = rawOf(k);
    if (raw.length < LONG) more.push(raw); else tell('large');
  }
  if (remind.length) e.remind = remind;
  const rules = b.props.filter((p) => p.name === 'RRULE'), f = start.day !== undefined ? null : { zone: start.zone, wall: start.wall };
  if (rules.length) {
    const r = readRule(rules[0].value.trim());
    if (!r) e.repeat = rules[0].value.trim();
    else {
      const u = /UNTIL=(\d{8}T\d{6}Z?)/i.exec(rules[0].value), s = u && stamp(u[1]);
      if (s && f) { const w = (s.z && f.zone ? toWall(f.zone, s.wall) : s.wall) - (s.up ? 1 : 0); r.until = div(w / DAY) - (!r.hours && mod(w, DAY) < mod(f.wall, DAY) ? 1 : 0); if (r.until < div(f.wall / DAY)) r.until = div(f.wall / DAY); }
      e.repeat = writeRule(r);
    }
    for (const p of rules.slice(1)) more.push(p.raw);
  }
  if (more.length) e.more = more;
  // Other dates are compared with the clock where the event is.
  const own = (t) => (t.day !== undefined ? t.day * DAY + (f ? mod(f.wall, DAY) : 0) : !f ? div(t.wall / DAY) * DAY : t.zone && f.zone && t.zone !== f.zone ? toWall(f.zone, toUtc(t.zone, t.wall)) : t.wall);
  const dates = (name) => b.props.filter((p) => p.name === name).flatMap((p) => p.value.split(',').slice(0, 20000).map((v) => time({ value: v.split('/')[0], params: p.params }))).filter(Boolean).map(own);
  const at = first(b, 'RECURRENCE-ID'), t = at && time(at), seq = Math.max(0, Math.min(1e9, parseInt(first(b, 'SEQUENCE')?.value, 10) || 0)), made = stamp(first(b, 'DTSTAMP')?.value || ''), edited = stamp(first(b, 'LAST-MODIFIED')?.value || '');
  if (seq) e.seq = seq;
  return { uid: words(b, 'UID')?.slice(0, 1000) || `x-${hash(rawOf(b))}`, e, skip: dates('EXDATE'), also: dates('RDATE'), date: t || null, later: /THISANDFUTURE/i.test(at?.params.RANGE || ''), seq, moment: made?.wall ?? 0, edited: edited?.wall ?? 0, said: words(b, 'COMMENT') };
}
/** An event and the dates of it that were changed, as one event. `list` are results of eventOf with one UID. */
function together(list, keepCancelled, tell) {
  const newer = (x, y) => y.seq - x.seq || y.edited - x.edited || y.moment - x.moment, bases = list.filter((x) => !x.date).sort(newer), base = bases[0], singles = list.filter((x) => x.date).sort((x, y) => newer(y, x));
  if (bases.length > 1) tell('twice', bases.length - 1);
  let e;
  if (base) {
    e = cleanEvent({ ...base.e, id: base.uid });
    if (!e) return null;
    const key = (w) => keyOf(e, w);
    e = cleanEvent({ ...e, also: base.also.length ? base.also.map((w) => (!facts(e).day && mod(w, DAY) !== mod(facts(e).start, DAY) ? wallText(w) : key(w))) : undefined, skip: undefined });
    if (e.repeat || e.also) e = cleanEvent({ ...e, skip: base.skip.map(key) });
  } else {
    const s = singles[0]; // only single dates of something that isn't here
    e = cleanEvent({ ...s.e, id: s.uid, repeat: undefined, more: undefined, state: undefined });
    if (!e) return null;
    const t = s.date, f = facts(e);
    const w = t.day !== undefined ? t.day * DAY + (f.day ? 0 : mod(f.start, DAY)) : t.zone && f.zone && t.zone !== f.zone ? toWall(f.zone, toUtc(t.zone, t.wall)) : t.wall;
    if (!f.day && t.day === undefined) e = cleanEvent({ ...e, to: undefined, ...forTimes(w, w + f.end - f.start, f.zone, e.toZone) });
    e = { ...e, part: true };
  }
  if (!singles.length) return e;
  const f = facts(e), changed = {}, skip = new Set(e.skip);
  for (const s of singles) {
    const t = s.date, w = t.day !== undefined ? t.day * DAY + (f.day ? 0 : mod(f.start, DAY)) : f.day ? div(t.wall / DAY) * DAY : t.zone && f.zone && t.zone !== f.zone ? toWall(f.zone, toUtc(t.zone, t.wall)) : t.wall, key = keyOf(e, w);
    if (s.later) tell('later');
    if (s.e.state === 'cancelled' && !keepCancelled) { skip.add(key); delete changed[key]; continue; }
    skip.delete(key);
    changed[key] = difference(e, key, s.e);
  }
  if (e.part && !Object.keys(changed).length) return null;
  return cleanEvent({ ...e, skip: [...skip], changed });
}
/** What a date has that is different from the others. */
function difference(e, key, own) {
  const usual = onDate({ ...e, changed: undefined }, key), x = cleanEvent({ ...own, id: 'x' }) || {}, out = {};
  if (!same(Calendar.whenOf(usual), Calendar.whenOf(x))) Object.assign(out, Calendar.whenOf(x));
  for (const k of SINGLE) { if (k === 'seq' || k === 'stamp' || k === 'others' || k === 'mine') continue; if (!same(usual[k], x[k])) out[k] = x[k] ?? null; }
  if (x.seq > (e.seq || 0)) out.seq = x.seq;
  return out;
}

/** What a file has in it: { method, calendars: [{ name, color, about, events }], left }, where `left` says what didn't come in and why. */
function readIcs(input, { keepCancelled = false, home } = {}) {
  const top = blocks(unfold(input)), cals = top.kids.filter((k) => k.name === 'VCALENDAR'), counts = {}, tell = (what, n = 1) => { counts[what] = (counts[what] || 0) + n; };
  if (!cals.length && !top.kids.some((k) => k.name === 'VEVENT')) throw new Error('There is no calendar in this file.');
  const calendars = [], strange = new Set(), raw = [];
  let method = '';
  for (const c of cals.length ? cals : [top]) {
    method ||= first(c, 'METHOD')?.value.trim().toUpperCase() || '';
    const own = new Map(c.kids.filter((k) => k.name === 'VTIMEZONE').map((k) => [first(k, 'TZID')?.value.trim() || '', k])), found = new Map();
    const T = (name, year) => {
      const n = name.trim();
      let z = found.get(n);
      if (!z) {
        const b = own.get(n);
        z = { zone: findZone(n) || findZone(b && first(b, 'X-LIC-LOCATION')?.value) || findZone(b && first(b, 'TZURL')?.value) };
        if (!z.zone) { const off = b && ownZone(b); if (off) z = { zone: likeZone(off, n, Math.max(1980, Math.min(2100, year))), off }; if (!z.zone) strange.add(n.slice(0, 100)); }
        found.set(n, z);
      }
      return z;
    };
    const name = words(c, 'X-WR-CALNAME') || words(c, 'NAME'), zone = home ?? (findZone(words(c, 'X-WR-TIMEZONE')) || undefined), by = new Map();
    for (const k of c.kids) {
      if (k.name !== 'VEVENT') { if (k.name !== 'VTIMEZONE') tell(k.name === 'VTODO' ? 'todo' : k.name === 'VJOURNAL' ? 'journal' : 'other'); continue; }
      const x = eventOf(k, T, zone, tell);
      if (!x) { tell('broken'); continue; }
      raw.push(x);
      if (by.has(x.uid)) by.get(x.uid).push(x); else by.set(x.uid, [x]);
    }
    const events = [];
    for (const l of by.values()) { const e = together(l, keepCancelled, tell); if (e) { events.push(e); if (e.repeat && !readRule(e.repeat)) tell('rule'); } else tell('broken'); }
    calendars.push({ name, color: colourOf(first(c, 'X-APPLE-CALENDAR-COLOR')?.value || first(c, 'COLOR')?.value), about: words(c, 'X-WR-CALDESC'), events });
  }
  const n = (k, a, b) => counts[k] && `${counts[k].toLocaleString('en')} ${counts[k] === 1 ? a : b}`, left = [
    n('broken', 'event has no date that can be read.', 'events have no date that can be read.'), n('todo', 'to-do stayed out, as this calendar only has events.', 'to-dos stayed out, as this calendar only has events.'),
    n('journal', 'journal entry stayed out.', 'journal entries stayed out.'), n('other', 'thing of another kind stayed out.', 'things of another kind stayed out.'), n('large', 'attachment inside of an event stayed out, as it is too large.', 'attachments inside of events stayed out, as they are too large.'),
    n('twice', 'event was there twice, and the newer one is in.', 'events were there twice, and the newer ones are in.'), n('later', 'change was for one date and all later ones. Only that date has it.', 'changes were for one date and all later ones. Only those dates have them.'),
    n('rule', 'event repeats in a way that can’t be shown here. You see it once.', 'events repeat in a way that can’t be shown here. You see them once.'),
    strange.size && `The time zone ${Calendar.listWords([...strange].slice(0, 3).map((s) => `“${s}”`))} isn’t known. Please check the times.`,
  ].filter(Boolean);
  return { method, calendars, left, raw };
}

// ---- writing --------------------------------------------------------------------------------------------------------------------------------------------

const encoder = new TextEncoder();
/** At most 75 bytes in a line, and never a letter in two parts. */
function fold(line) {
  if (line.length < 26 || (line.length <= 75 && encoder.encode(line).length <= 75)) return line;
  let out = '', n = 0;
  for (const c of line) { const p = c.codePointAt(0), k = p < 0x80 ? 1 : p < 0x800 ? 2 : p < 0x10000 ? 3 : 4; if (n + k > 74) { out += '\r\n '; n = 0; } out += c; n += k; }
  return out;
}
const clean = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
const esc = (s) => clean(s).replace(/\r\n?/g, '\n').replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
const param = (s) => { const v = clean(s).replace(/\^/g, '^^').replace(/\r?\n/g, '^n').replace(/"/g, "^'"); return /[;:,]/.test(v) ? `"${v}"` : v; };
const dateIcs = (day) => dayText(day).replace(/-/g, ''), wallIcs = (w) => `${dateIcs(div(w / DAY))}T${clockText(mod(w, DAY)).replace(':', '')}00`;
const nowIcs = (ms = Date.now()) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');

/** What a zone does from one year to another, as Outlook wants to have it. Years that follow the same rule are one line. */
function zoneIcs(name, from, to) {
  const off = (n) => `${n < 0 ? '-' : '+'}${two(div(Math.abs(n) / 60))}${two(Math.abs(n) % 60)}`, out = ['BEGIN:VTIMEZONE', `TZID:${name}`], start = dayOf(from, 1, 1) * DAY, groups = [];
  const part = (std, wall, was, now, utc, rule) => { const s = zoneShort(name, utc); out.push(`BEGIN:${std ? 'STANDARD' : 'DAYLIGHT'}`, `DTSTART:${wallIcs(wall)}`, ...(rule ? [rule] : []), `TZOFFSETFROM:${off(was)}`, `TZOFFSETTO:${off(now)}`, `TZNAME:${esc(s)}`, `END:${std ? 'STANDARD' : 'DAYLIGHT'}`); };
  for (const [utc, was, now] of changesBetween(name, start, dayOf(to + 1, 1, 1) * DAY)) {
    const wall = utc + was, day = div(wall / DAY), [y, m, d] = dateOf(day), n = Calendar.daysIn(y, m), last = d + 7 > n, at = mod(wall, DAY);
    const g = groups.find((g) => g.y === y - 1 && g.m === m && g.wd === weekday(day) && g.at === at && g.was === was && g.now === now && ((last && g.last) || g.nth === div((d - 1) / 7) + 1));
    if (g) { g.y = y; g.n++; g.end = utc; if (!last) g.last = false; if (g.nth !== div((d - 1) / 7) + 1) g.nth = 0; } else groups.push({ y, m, wd: weekday(day), at, was, now, last, nth: div((d - 1) / 7) + 1, n: 1, wall, utc, end: utc });
  }
  const before = ahead(name, start), steady = groups.length ? Math.min(before, ...groups.map((g) => g.now)) : before;
  part(before === steady, start, before, before, start);
  for (const g of groups) part(g.now === steady, g.wall, g.was, g.now, g.utc, g.n > 1 ? `RRULE:FREQ=YEARLY;BYMONTH=${g.m};BYDAY=${g.last ? -1 : g.nth}${WD[g.wd]}${g.y < to ? `;UNTIL=${wallIcs(g.end)}Z` : ''}` : null);
  return [...out, 'END:VTIMEZONE'];
}
/** A line that we don't know, or null if it could be more than one thing. */
function kept(s) {
  if (/^BEGIN:/i.test(s)) { try { const [b, ...rest] = blocks(s).kids; if (!b || rest.length || /^V(EVENT|CALENDAR|TIMEZONE)$/.test(b.name) || rawOf(b) !== s) return null; return s.split('\n'); } catch { return null; } }
  return /[\r\n]/.test(s) || !property(s) || /^(BEGIN|END)\b/i.test(s) ? null : [s];
}

/** One event and its changed dates as lines. `o.guests` replaces the guests, `o.only` writes just one date, and `o.mail` leaves out what is only for yourself. */
function eventIcs(e, o, zones) {
  const f = facts(e), out = [], uid = e.uid || e.id, single = !f.repeats && !e.changed;
  const time = (name, wall, late, zone, alone) => {
    if (late || (late === false && alone && zone && zone !== 'UTC' && toWall(zone, toUtc(zone, wall)) !== wall)) return `${name}:${wallIcs(toUtc(zone, wall, late))}Z`; // an hour that comes twice or not at all can only be said in Greenwich time
    if (!zone) return `${name}:${wallIcs(wall)}`;
    if (zone === 'UTC') return `${name}:${wallIcs(wall)}Z`;
    const y = dateOf(div(wall / DAY))[0], z = zones.get(zone);
    zones.set(zone, z ? [Math.min(z[0], y), Math.max(z[1], y)] : [y, y]);
    return `${name};TZID=${zone}:${wallIcs(wall)}`;
  };
  const onTheDay = (name, wall) => (f.day ? `${name};VALUE=DATE:${dateIcs(div(wall / DAY))}` : time(name, wall, null, f.zone));
  const one = (v, key) => {
    const g = facts(v), l = ['BEGIN:VEVENT', `UID:${esc(uid)}`, `DTSTAMP:${nowIcs(o.now)}`];
    if (key !== null) l.push(onTheDay('RECURRENCE-ID', wallOfKey(e, key)));
    if (g.day) l.push(`DTSTART;VALUE=DATE:${dateIcs(g.start / DAY)}`, `DTEND;VALUE=DATE:${dateIcs(g.end / DAY)}`);
    else {
      const alone = single || key !== null, a = time('DTSTART', g.start, alone ? !!g.late : null, g.zone, alone); l.push(a);
      const b = time('DTEND', g.end, alone ? !!g.toLate : null, g.toZone, alone); if (g.end !== g.start || g.toZone !== g.zone || !!g.late !== !!g.toLate) l.push(b);
    }
    if (key === null) {
      if (e.repeat) {
        const r = readRule(e.repeat);
        if (r && r.until !== undefined && !f.day) { const w = r.until * DAY + (r.hours ? DAY - 1 : mod(f.start, DAY)); l.push(`RRULE:${writeRule({ ...r, until: undefined })};UNTIL=${f.zone ? `${wallIcs(toUtc(f.zone, w))}Z` : wallIcs(w)}`); } else if (r || /^[A-Z0-9=;,+-]+$/i.test(e.repeat)) l.push(`RRULE:${e.repeat}`);
      }
      for (const k of e.skip || []) l.push(onTheDay('EXDATE', wallOfKey(e, k)));
      for (const k of e.also || []) l.push(onTheDay('RDATE', wallOfKey(e, k)));
    }
    if (v.title) l.push(`SUMMARY:${esc(v.title)}`);
    if (v.place) l.push(`LOCATION:${esc(v.place)}`);
    if (v.notes) l.push(`DESCRIPTION:${esc(v.notes)}`);
    if (v.link) l.push(`URL:${clean(v.link).replace(/\s/g, '%20')}`);
    if (v.seq || o.mail) l.push(`SEQUENCE:${Math.max(v.seq || 0, e.seq || 0)}`);
    l.push(`STATUS:${o.cancel || v.state === 'cancelled' ? 'CANCELLED' : v.state === 'maybe' ? 'TENTATIVE' : 'CONFIRMED'}`, `TRANSP:${v.free ? 'TRANSPARENT' : 'OPAQUE'}`);
    if (v.secret) l.push(`CLASS:${v.secret.toUpperCase()}`);
    if (v.color && !o.mail) l.push(`COLOR:${CSS[v.color] || v.color}`);
    const by = o.by || v.by, guests = o.guests || v.guests || {};
    if (by) l.push(`ORGANIZER${by.name ? `;CN=${param(by.name)}` : ''}:${by.mail ? `mailto:${by.mail}` : 'invalid:nomail'}`);
    for (const [mail, g] of Object.entries(guests)) l.push(`ATTENDEE${g.kind ? `;CUTYPE=${param(g.kind)}` : ''};ROLE=${g.may ? 'OPT-PARTICIPANT' : param(g.role || 'REQ-PARTICIPANT')};PARTSTAT=${{ yes: 'ACCEPTED', maybe: 'TENTATIVE', no: 'DECLINED' }[g.answer] || 'NEEDS-ACTION'}${o.mail && !g.answer ? ';RSVP=TRUE' : ''}${g.name ? `;CN=${param(g.name)}` : ''}${g.with ? `;X-NUM-GUESTS=${param(g.with)}` : ''}${g.words ? `;X-RESPONSE-COMMENT=${param(g.words)}` : ''}:mailto:${mail}`);
    if (!o.mail) for (const m of v.remind || []) { const n = Math.abs(m); l.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(v.title || 'Reminder')}`, `TRIGGER:${m > 0 ? '-' : ''}P${n % DAY === 0 && n ? `${n / DAY}D` : `T${n % 60 === 0 && n ? `${n / 60}H` : `${n}M`}`}`, 'END:VALARM'); }
    for (const x of v.more || []) { const k = kept(x); if (k) l.push(...k); }
    out.push(...l, 'END:VEVENT');
  };
  if (!e.part && o.only === undefined) one({ ...e, changed: undefined }, null);
  for (const k of Object.keys(e.changed || {})) if (o.only === undefined || k === o.only) one(onDate(e, k), k);
  if (o.only !== undefined && !e.changed?.[o.only]) one(onDate(e, o.only), o.only);
  return out;
}
/** Events as the text of an .ics file. */
function writeIcs(events, o = {}) {
  const zones = new Map(), body = events.flatMap((e) => eventIcs(e, o, zones)), year = new Date(o.now ?? Date.now()).getFullYear();
  const top = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Allodial Suite//Calendar//EN', 'CALSCALE:GREGORIAN'];
  if (o.method) top.push(`METHOD:${o.method}`);
  if (o.name) top.push(`X-WR-CALNAME:${esc(o.name)}`);
  if (o.about) top.push(`X-WR-CALDESC:${esc(o.about)}`);
  if (o.color) top.push(`X-APPLE-CALENDAR-COLOR:${HEX[o.color] || o.color}`, `COLOR:${CSS[o.color] || o.color}`);
  for (const [z, [a, b]] of [...zones].sort()) top.push(...zoneIcs(z, Math.max(1900, a - 1), Math.max(b, Math.min(2100, year)) + 3));
  return [...top, ...body, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
// What the names of the colours are for programs that want numbers, the same as in calendar.css.
const HEX = { green: '#1c7f5f', blue: '#3b6fc4', red: '#c5413a', orange: '#c96f1e', yellow: '#b08a12', purple: '#7a55c7', pink: '#b8447f', teal: '#14839a', brown: '#8a6248', grey: '#6b7280' };

// ---- a whole file, for Drive -----------------------------------------------------------------------------------------------------------------------------------

/** Takes calendars into a file. `into` is the name of one that is there, or nothing to make new ones. Gives { data, added, changed, same }. */
function takeIn(d, calendars, { into, name = 'Calendar', me = [] } = {}) {
  const cals = new Map(d.cals), events = new Map(d.events), out = { added: 0, changed: 0, same: 0 }, spare = COLOURS.filter((c) => ![...cals.values()].some((k) => k.color === c));
  for (const c of calendars) {
    let id = into;
    if (!id) {
      const n = (c.name || name).slice(0, 400), twin = [...cals.values()].find((k) => k.name === n && k.from);
      id = twin?.cal || Calendar.tag(6);
      if (!twin) cals.set(id, cleanCal({ cal: id, name: n, color: c.color || spare.shift() || 'grey', about: c.about, from: 'ics', order: Math.max(0, ...[...cals.values()].map((k) => k.order || 0)) + 1 }));
    }
    const mails = new Set([...me.map((m) => m.mail), address(c.name || '')].filter(Boolean).map((m) => m.toLowerCase()));
    for (const x of c.events) {
      let e = x;
      const mine = Object.keys(e.guests || {}).find((g) => mails.has(g));
      if (mine && e.by && !mails.has(e.by.mail)) e = cleanEvent({ ...e, mine: e.guests[mine].answer || 'open' });
      // The same event can be in several calendars, and then each has its own.
      let old = events.get(e.id);
      if (old && old.cal !== id) { const k = `${e.id} ${id}`; e = { ...e, id: k, uid: x.id }; old = events.get(k); }
      e = cleanEvent({ ...e, cal: id });
      if (!old) out.added++; else if (same(old, e) || (old.seq || 0) > (e.seq || 0)) { out.same++; continue; } else out.changed++;
      events.set(e.id, e);
    }
  }
  return { ...out, data: { ...d, cals, events } };
}
/** The calendars in an .ics file, or in a zip that Google gives. Gives what readIcs gives. */
async function readFiles(bytes, name) {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) { const r = readIcs(bytes), only = r.calendars.length === 1; for (const c of r.calendars) c.name ||= only ? name : undefined; return r; }
  const out = { method: '', calendars: [], left: [] }, parts = await Zip.unzip(bytes, { most: MOST });
  let n = 0, room = 3 * MOST;
  for (const [path, get] of parts) {
    if (!/\.ics$/i.test(path) || /(^|\/)(__MACOSX|\._)/.test(path)) continue;
    const file = path.split('/').pop().replace(/\.ics$/i, '');
    if (++n > 500) { out.left.push('Only the first 500 files were read.'); break; }
    try { const b = await get(); if ((room -= b.length) < 0) { out.left.push('The rest is too much for one calendar.'); break; } const r = readIcs(b); for (const c of r.calendars) { c.name ||= file.replace(/_[a-z0-9]+@.*$|@.*$/i, ''); out.calendars.push(c); } out.left.push(...r.left.map((s) => `${file}: ${s}`)); } catch (e) { out.left.push(`${file} couldn’t be read. ${e.message}`); }
  }
  if (!n) throw new Error('There is no calendar in this file.');
  return out;
}
const importer = async (bytes, name) => {
  const r = await readFiles(bytes, name), d = Calendar.readFile(Calendar.blank());
  if (r.calendars.length) d.cals.clear();
  const { data } = takeIn(d, r.calendars, { name });
  return Calendar.writeFile(data.cals.size ? data : Calendar.readFile(Calendar.blank()));
};
const eventsIn = (d, id) => [...d.events.values()].filter((e) => (d.cals.has(e.cal) ? e.cal : [...d.cals.keys()][0]) === id);
const calendarIcs = (d, c, o = {}) => writeIcs(eventsIn(d, c.cal), { name: c.name, color: c.color, about: c.about, ...o });
/** All calendars in one file. Other programs make one calendar of it. */
const exportIcs = (bytes, name) => { const d = Calendar.readFile(bytes), l = [...d.cals.values()]; return new Blob([l.length === 1 ? calendarIcs(d, l[0]) : writeIcs([...d.events.values()], { name })], { type: 'text/calendar' }); };
/** A zip with one file for each calendar, as Google does it. */
async function exportZip(bytes) {
  const d = Calendar.readFile(bytes), names = new Set(), files = [];
  for (const c of d.cals.values()) { const n = (c.name || 'Calendar').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').slice(0, 100); let k = n; for (let i = 2; names.has(k.toLowerCase()); i++) k = `${n} ${i}`; names.add(k.toLowerCase()); files.push({ name: `${k}.ics`, data: calendarIcs(d, c) }); }
  return Zip.zip(files, { pack: true });
}

Object.assign(Calendar, { readIcs, writeIcs, takeIn, readFiles, plainNotes, calendarIcs, eventsIn, HEX, icsParts: { unfold, property, blocks, duration, stamp, zoneIcs, ownZone, fold }, imports: { ics: importer, ical: importer, zip: importer }, exports: { ics: async (b, n) => exportIcs(b, n), zip: async (b) => exportZip(b) } });
if (typeof module !== 'undefined') module.exports = Calendar;
})();
