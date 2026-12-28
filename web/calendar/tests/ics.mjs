// iCalendar files of others, what goes out read by libical, which others wrote, and files that want to do harm.
import { spawnSync } from 'node:child_process';
import { C, check, same, done, dice } from './base.mjs';
import { GOOGLE, APPLE, OUTLOOK, CUSTOM, crlf } from './files.mjs';

const r = dice(3), enc = (s) => new TextEncoder().encode(s), parts = C.icsParts;

// ---- as they come
{
  const { calendars: [c], left, method } = C.readIcs(enc(GOOGLE)), by = Object.fromEntries(c.events.map((e) => [e.id, e]));
  same('Google: calendar', [c.name, c.events.length, left, method], ['ana@example.org', 3, [], 'PUBLISH']);
  const l = by['1abcdefghijk2lmnop@google.com'];
  same('Google: an event in Greenwich time is where the calendar is', [l.at, l.to, l.zone, l.title, l.place, l.remind], ['2027-01-15T12:30', '14:00', 'Europe/Berlin', 'Lunch with Bo 🥗', 'Café Müller, Hauptstraße 4, 10115 Berlin', [30]]);
  same('Google: notes', C.plainNotes(l.notes), 'Bring the map.\n\nSee the plot (https://example.org/plot) & the river');
  check('Google: the reminder by email is kept', l.more?.length === 1 && l.more[0].startsWith('BEGIN:VALARM\nACTION:EMAIL'), l.more);
  const w = by['weekly123@google.com'];
  same('Google: weekly', [w.at, w.to, w.repeat, w.skip, w.seq, w.by], ['2026-10-05T09:00', '09:30', 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20270301', ['2026-12-21', '2026-12-28'], 2, { mail: 'bo@example.org', name: 'Bo Lind' }]);
  same('Google: guests', w.guests, { 'ana@example.org': {}, 'bo@example.org': { name: 'Bo Lind', answer: 'yes' }, 'c_188abc@resource.calendar.google.com': { kind: 'RESOURCE', name: 'Room 2, north', answer: 'yes' } });
  same('Google: only what is different', C.steady(w.changed), C.steady({ '2026-11-09': { at: '2026-11-10T10:00', seq: 3, title: 'Standup, on Tuesday', to: '10:30', zone: 'Europe/Berlin' } }));
  const day = (e, a, b) => C.datesOf(e, C.readDay(a), C.readDay(b), 'Europe/Berlin').sort(C.inOrder).map((s) => C.wallText(s.a));
  same('Google: dates', day(w, '2026-11-02', '2026-11-20'), ['2026-11-02T09:00', '2026-11-10T10:00', '2026-11-16T09:00']);
  same('Google: the last one', day(w, '2027-02-20', '2027-04-01'), ['2027-02-22T09:00', '2027-03-01T09:00']);
  same('Google: whole days', [by['holiday77@google.com'].at, by['holiday77@google.com'].to, by['holiday77@google.com'].free, by['holiday77@google.com'].secret], ['2027-05-01', '2027-05-03', true, 'private']);
  const { data, added } = C.takeIn(C.readFile(C.blank()), [c]);
  same('Google: my own answer', [data.events.get(w.id).mine, added], ['open', 3]);
  same('again changes nothing', (({ added, changed, same }) => [added, changed, same])(C.takeIn(data, [c])), [0, 0, 3]);
  // Folded in the middle of a letter
  const b = enc(GOOGLE.replace('Café Müller', 'Café Mü\u0001ller')), i = b.indexOf(1), cut = new Uint8Array([...b.slice(0, i - 1), 13, 10, 32, ...b.slice(i - 1, i), ...b.slice(i + 1)]);
  same('folded inside of a letter', C.readIcs(cut).calendars[0].events.find((e) => e.title.startsWith('Lunch')).place, l.place);
  same('only line feeds', C.readIcs(GOOGLE.replace(/\r/g, '')).calendars[0].events, c.events);
}
{
  const { calendars: [c] } = C.readIcs(enc(APPLE)), [f, w] = c.events;
  same('Apple: calendar', [c.name, c.color], ['Home', '#1badf8']);
  same('Apple: a flight from one zone to another', [f.at, f.zone, f.to, f.toZone, f.link, f.remind], ['2027-02-09T19:00', 'America/New_York', '2027-02-10T07:00', 'Europe/London', 'https://example.org/ticket?x=1;y=2', [120]]);
  const s = C.shown(f, null, 'Europe/Berlin'); same('Apple: seen from Berlin', [C.wallText(s.a), C.wallText(s.b)], ['2027-02-10T01:00', '2027-02-10T08:00']);
  check('Apple: what isn’t known is kept', f.more.length === 1 && f.more[0].startsWith('X-APPLE-STRUCTURED-LOCATION'), f.more);
  same('Apple: monthly', [w.repeat, w.remind, C.datesOf(w, C.readDay('2027-01-01'), C.readDay('2028-01-01'), 'UTC').map((x) => C.dayText(x.a / 1440))], ['FREQ=MONTHLY;BYDAY=2SU;COUNT=4', [900], ['2027-03-14', '2027-04-11', '2027-05-09', '2027-06-13']]);
}
{
  const { calendars: [c], left } = C.readIcs(enc(OUTLOOK)), [e] = c.events;
  same('Outlook', [e.zone, e.at, e.to, e.repeat, e.skip, e.place, left], ['Europe/Berlin', '2027-02-01T09:00', '17:00', 'FREQ=MONTHLY;BYDAY=1MO;UNTIL=20271101', ['2027-04-05'], 'Room 4; second floor', []]);
  same('Outlook: people', [e.by, e.guests], [{ mail: 'mara.holt@example.com', name: 'Mara Holt' }, { 'ana@example.org': { name: 'Lind, Ana' }, 'bo@example.org': { name: 'Bo Lind', may: true } }]);
  const d = C.readIcs(enc(CUSTOM)), [x, y] = d.calendars[0].events;
  same('an unknown zone is found by what it does', [y.zone && C.ahead(y.zone, C.readDay('2027-07-05') * 1440), C.ahead(y.zone, C.readDay('2027-01-05') * 1440), y.at, y.to], [120, 60, '2027-07-05T14:00', '15:30']);
  same('from midnight to midnight is a whole day', [x.at, x.to, x.free], ['2027-07-05', undefined, true]);
  same('what stayed out is said', d.left, ['1 to-do stayed out, as this calendar only has events.']);
}
const cal = (s) => C.readIcs(crlf(`BEGIN:VCALENDAR\nVERSION:2.0\n${s}\nEND:VCALENDAR\n`)), ev = (s) => cal(`BEGIN:VEVENT\nUID:u\n${s}\nEND:VEVENT`).calendars[0].events[0];
same('no end', [ev('DTSTART:20270101T100000'), ev('DTSTART;VALUE=DATE:20270101')], [{ id: 'u', at: '2027-01-01T10:00' }, { id: 'u', at: '2027-01-01' }]);
same('to the last second', ev('DTSTART:20270101T100000\nDTEND:20270101T235959').to, '2027-01-02T00:00');
same('days as a duration', ev('DTSTART;VALUE=DATE:20270101\nDURATION:P1W').to, '2027-01-07');
same('a day off in Greenwich time', ev('DTSTART;TZID=America/New_York:20270104T200000\nDURATION:PT1H\nRRULE:FREQ=DAILY\nEXDATE:20270107T010000Z').skip, ['2027-01-06']);
same('until in Greenwich time', ev('DTSTART;TZID=America/New_York:20270104T200000\nRRULE:FREQ=DAILY;UNTIL=20270107T010000Z').repeat, 'FREQ=DAILY;UNTIL=20270106');
same('until just before', ev('DTSTART;TZID=America/New_York:20270104T200000\nRRULE:FREQ=DAILY;UNTIL=20270107T005959Z').repeat, 'FREQ=DAILY;UNTIL=20270105');
same('the second 1:30', ev('DTSTART:20271107T063000Z\nDTEND:20271107T064500Z'), { id: 'u', at: '2027-11-07T06:30', to: '06:45', zone: 'UTC' });
{ const e = C.readIcs(crlf('BEGIN:VCALENDAR\nX-WR-TIMEZONE:America/New_York\nBEGIN:VEVENT\nUID:u\nDTSTART:20271107T053000Z\nDTEND:20271107T061500Z\nEND:VEVENT\nEND:VCALENDAR')).calendars[0].events[0]; same('from the first 1:30 to the second 1:15', [e.at, e.to, C.momentsOf(e).map((u) => new Date(u * 6e4).toISOString().slice(11, 16))], ['2027-11-07T01:30', '01:15~', ['05:30', '06:15']]); }
{ const e = cal('BEGIN:VEVENT\nUID:u\nRECURRENCE-ID;TZID=Europe/Berlin:20270112T090000\nDTSTART;TZID=Europe/Berlin:20270113T100000\nDTEND;TZID=Europe/Berlin:20270113T110000\nSUMMARY:Only this\nEND:VEVENT').calendars[0].events[0]; same('one date of something that isn’t here', [e.part, C.datesOf(e, C.readDay('2027-01-01'), C.readDay('2028-01-01'), 'Europe/Berlin').map((s) => [s.key, C.wallText(s.a), s.e.title])], [true, [['2027-01-12', '2027-01-13T10:00', 'Only this']]]); }
same('a cancelled date is gone', cal('BEGIN:VEVENT\nUID:u\nDTSTART:20270101T100000\nRRULE:FREQ=DAILY\nEND:VEVENT\nBEGIN:VEVENT\nUID:u\nRECURRENCE-ID:20270103T100000\nDTSTART:20270103T100000\nSTATUS:CANCELLED\nEND:VEVENT').calendars[0].events[0].skip, ['2027-01-03']);
same('without a UID it is always the same', cal('BEGIN:VEVENT\nDTSTART:20270101T100000\nEND:VEVENT').calendars[0].events[0].id, cal('BEGIN:VEVENT\nDTSTART:20270101T100000\nEND:VEVENT').calendars[0].events[0].id);
{ const e = ev('DTSTART:20270101T100000\nRRULE:FREQ=HOURLY;INTERVAL=3'); same('a rule we don’t know is kept', [e.repeat, C.writeIcs([e]).includes('RRULE:FREQ=HOURLY;INTERVAL=3')], ['FREQ=HOURLY;INTERVAL=3', true]); }

// ---- there and back
const zones = ['Europe/Berlin', 'America/New_York', 'Asia/Kolkata', 'Australia/Lord_Howe', 'UTC', undefined, 'America/Sao_Paulo', 'Europe/Dublin', 'Asia/Tokyo'];
const day = () => C.dayOf(2025, 1, 1) + r.to(900), rules = ['FREQ=DAILY;COUNT=20', 'FREQ=DAILY;INTERVAL=3;UNTIL=20271231', 'FREQ=WEEKLY;BYDAY=MO,TH', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;COUNT=9', 'FREQ=MONTHLY;BYDAY=-1FR', 'FREQ=MONTHLY;BYMONTHDAY=31', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 'FREQ=YEARLY;UNTIL=20300101', 'FREQ=YEARLY;BYMONTH=11;BYDAY=4TH'];
const texts = ['Plain', 'Commas, and; semicolons\\ and "quotes"', 'Zeile\nzwei\n\nvier', 'Ünïcödé 🥗🇩🇪 '.repeat(9).trim(), 'BEGIN:VEVENT', 'a:b=c;d'];
function make(i, own) {
  const e = { id: `e${i}@x`, title: r.of(texts) }, d = day(), z = r.of(zones);
  if (r() < 0.3) Object.assign(e, C.forDays(d, d + r.to(4))); else { const a = d * 1440 + r.to(96) * 15; Object.assign(e, C.forTimes(a, a + r.to(40) * 15, z)); }
  if (r() < 0.6) e.repeat = r.of(rules);
  // Programs don't agree on a first date that its own rule leaves out, so ours always fit.
  if (e.repeat) { const c = C.cleanEvent(e), l = C.datesOf(c, d, d + 800, 'UTC').sort(C.inOrder), k = l[1] && C.onDate(C.cleanEvent({ ...c, repeat: 'FREQ=DAILY' }), l[1].key); if (k) Object.assign(e, { to: undefined }, C.whenOf(k)); }
  if (e.repeat) { const l = C.datesOf(C.cleanEvent(e), d, d + 200, 'UTC'); if (r() < 0.6 && l.length > 3) e.skip = [r.of(l).key, r.of(l).key]; if (own && r() < 0.5 && l.length > 3) e.changed = { [r.of(l).key]: { title: 'Other', ...(r() < 0.5 && C.forDays(day())) }, [r.of(l).key]: { place: 'There', notes: null } }; }
  if (r() < 0.4) e.notes = r.of(texts); if (r() < 0.4) e.place = r.of(texts); if (r() < 0.2) e.free = true; if (r() < 0.2) e.remind = [0, 10, 1440, 90]; if (r() < 0.2) e.color = r.of(C.COLOURS); if (r() < 0.2) e.seq = 3;
  if (r() < 0.2) Object.assign(e, { by: { mail: 'a@x.org', name: 'A "B"; C, D' }, guests: { 'b@x.org': { name: 'Bö', answer: 'maybe', may: true }, 'c@x.org': {} } });
  if (r() < 0.2) e.more = ['X-SOMETHING;A="b;c":text\\, more', 'BEGIN:X-BLOCK\nX-A:1\nEND:X-BLOCK'];
  return C.cleanEvent(e);
}
for (let i = 0; i < 3000; i++) {
  const e = make(i, true), s = C.writeIcs([e]), back = C.readIcs(enc(s)).calendars[0].events[0];
  same('there and back', C.steady(back), C.steady(e));
  if (s.split('\r\n').some((l) => enc(l).length > 75)) check('lines are short', false, s);
}
// Hours that come twice or not at all
for (const [a, b, z] of [['2027-10-31T02:30~', '02:45~', 'Europe/Berlin'], ['2027-10-31T01:30', '02:15~', 'Europe/Berlin'], ['2027-11-07T01:30', '01:15~', 'America/New_York'], ['2027-03-28T02:30', '04:00', 'Europe/Berlin']]) {
  const e = C.cleanEvent({ id: 'e', at: a, to: b, zone: z }), x = C.readIcs(C.writeIcs([e])).calendars[0].events[0]; same(`the same moments, ${a}`, C.momentsOf(x), C.momentsOf(e));
}

// ---- what libical makes of it
const ask = (list) => { const p = spawnSync('python3', ['-I', '-c', `
import ctypes,json,sys
L=ctypes.CDLL('libical.so.3');V=ctypes.c_void_p
class T(ctypes.Structure): _fields_=[(n,ctypes.c_int) for n in 'year month day hour minute second is_date is_daylight'.split()]+[('zone',V)]
class S(ctypes.Structure): _fields_=[('start',ctypes.c_long),('end',ctypes.c_long),('is_busy',ctypes.c_int)]
L.icalparser_parse_string.restype=V;L.icalparser_parse_string.argtypes=[ctypes.c_char_p]
L.icalcomponent_get_first_component.restype=V;L.icalcomponent_get_first_component.argtypes=[V,ctypes.c_int]
L.icalcomponent_get_next_component.restype=V;L.icalcomponent_get_next_component.argtypes=[V,ctypes.c_int]
L.icalcomponent_count_errors.argtypes=[V];L.icalcomponent_get_summary.restype=ctypes.c_char_p;L.icalcomponent_get_summary.argtypes=[V]
L.icalcomponent_free.argtypes=[V];L.icaltimezone_get_utc_timezone.restype=V
L.icaltime_from_timet_with_zone.restype=T;L.icaltime_from_timet_with_zone.argtypes=[ctypes.c_long,ctypes.c_int,V]
CB=ctypes.CFUNCTYPE(None,V,ctypes.POINTER(S),V)
L.icalcomponent_foreach_recurrence.argtypes=[V,T,T,CB,V]
u=L.icaltimezone_get_utc_timezone();out=[]
for s,a,b in json.load(sys.stdin):
    c=L.icalparser_parse_string(s.encode());o=[]
    f=CB(lambda k,p,d:o.append([p.contents.start//60,p.contents.end//60]))
    e=L.icalcomponent_get_first_component(c,4)
    L.icalcomponent_foreach_recurrence(e,L.icaltime_from_timet_with_zone(a,0,u),L.icaltime_from_timet_with_zone(b,0,u),f,None)
    out.append([L.icalcomponent_count_errors(c),(L.icalcomponent_get_summary(e) or b'').decode(),o]);L.icalcomponent_free(c)
print(json.dumps(out))`], { input: JSON.stringify(list), encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, TZ: 'UTC' } }); if (p.status) throw new Error(p.stderr + p.signal); return JSON.parse(p.stdout); };
if (spawnSync('python3', ['-I', '-c', "import ctypes;ctypes.CDLL('libical.so.3')"]).status) console.log('     libical isn’t here, so nothing was compared with it');
else {
  const list = [];
  for (let i = 0; i < 1200; i++) { const e = make(i, false); if (e.zone === undefined && e.at.length > 10) continue; list.push(e); }
  const from = C.dayOf(2025, 1, 1), to = C.dayOf(2028, 6, 1), got = ask(list.map((e) => [C.writeIcs([e]), from * 86400, to * 86400]));
  list.forEach((e, i) => {
    const [bad, title, theirs] = got[i], mine = C.datesOf(e, from, to, 'UTC').map((s) => [s.from, s.to]).sort((a, b) => a[0] - b[0]);
    check('libical finds nothing wrong', bad === 0, C.writeIcs([e])); same('libical reads the title', title, e.title);
    // An event without a length isn't always counted there, and it keeps the exact length where we keep the time by the clock.
    if (mine.some(([a, b]) => a === b)) return;
    // Of an hour that comes twice the standard means the first, and libical takes the second.
    const A = theirs.map((x) => x[0]), B = mine.map((x) => x[0]); check('libical has the same dates', A.length === B.length && A.every((x) => B.includes(x) || (B.includes(x - 60) && e.zone && C.toUtc(e.zone, C.toWall(e.zone, x)) === x - 60)), [A.filter((x) => !B.includes(x)).map((x) => C.wallText(x)), B.filter((x) => !A.includes(x)).map((x) => C.wallText(x)), C.lineOf(e)]);
  });
  console.log(`     ${list.length} events read by libical`);
}
// The rules of the zones that we write give the hours that the browser knows.
for (const z of ['Europe/Berlin', 'America/New_York', 'Australia/Lord_Howe', 'Africa/Casablanca', 'America/Sao_Paulo', 'Asia/Kolkata', 'Europe/Dublin', 'Asia/Tehran', 'Europe/Istanbul', 'America/Santiago', 'Pacific/Apia', 'Asia/Gaza']) {
  const f = parts.ownZone(parts.blocks(parts.zoneIcs(z, 2005, 2032).join('\n')).kids[0]); let wrong = 0;
  for (let u = C.dayOf(2005, 1, 2) * 1440; u < C.dayOf(2032, 12, 1) * 1440; u += 3 * 1440 + 97) if (f(u) !== C.ahead(z, u)) wrong++;
  for (const [u] of C.changesBetween(z, C.dayOf(2005, 1, 1) * 1440, C.dayOf(2032, 12, 1) * 1440)) for (const d of [-1, 0, 1]) if (f(u + d) !== C.ahead(z, u + d)) wrong++;
  check(`the rules of ${z}`, wrong === 0, wrong);
}
check('two lines for a zone with two rules', parts.zoneIcs('Europe/Berlin', 2020, 2030).filter((l) => l.startsWith('RRULE')).length === 2, parts.zoneIcs('Europe/Berlin', 2020, 2030));

// ---- files that want to do harm
const quick = (n, f, ms = 1500) => { const t = performance.now(); let e; try { f(); } catch (x) { e = x; } const d = performance.now() - t; check(`${n} is quick`, d < ms, d); check(`${n} says something sensible`, !e || (e.message.length < 90 && e.message.endsWith('.')), e?.stack); };
const wrap = (s) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u\r\nDTSTART:20270101T100000Z\r\n${s}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
quick('nothing', () => C.readIcs(new Uint8Array())); quick('zeros', () => C.readIcs(new Uint8Array(5e6)));
quick('deep blocks', () => C.readIcs('BEGIN:VCALENDAR\n' + 'BEGIN:X\n'.repeat(2e5)));
quick('one long line', () => C.readIcs(wrap('DESCRIPTION:' + '<'.repeat(3e6)))); quick('many tags', () => C.plainNotes('<a '.repeat(3e5) + '<br>')); quick('open links', () => C.plainNotes('<a href=x>'.repeat(1e5) + '<br>')); quick('white space', () => C.plainNotes(' '.repeat(3e5) + '<br>')); quick('white space again', () => C.plainNotes('\n\n'.repeat(3e5) + 'x' + ' '.repeat(2e5)+ '<b>'));
quick('many quotes', () => C.readIcs(wrap('ATTENDEE;CN="' + '";CN="'.repeat(2e5) + ':mailto:a@b.c'))); quick('many people', () => C.readIcs(wrap(Array.from({ length: 50000 }, (_, i) => `ATTENDEE:mailto:g${i}@x.org`).join('\r\n'))), 3000);
quick('many dates', () => { const e = C.readIcs(wrap(`RRULE:FREQ=DAILY\r\nEXDATE:${Array.from({ length: 1e5 }, (_, i) => '20270102T100000Z').join()}`)).calendars[0].events[0]; C.datesOf(e, 20000, 21000, 'UTC'); });
quick('a rule that never fits', () => { const e = C.readIcs(wrap('RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30;INTERVAL=7')).calendars[0].events[0]; for (let i = 0; i < 50; i++) C.datesOf(e, 30000 + i, 30050 + i, 'UTC'); });
quick('the end of time', () => { for (const s of ['DTSTART:99991231T235959Z', 'DTSTART:00010101T000000Z', 'DTSTART;TZID=Europe/Berlin:99991231T235959']) { const e = C.readIcs(wrap('').replace('DTSTART:20270101T100000Z', s)).calendars[0].events[0]; if (e) { C.datesOf(e, 0, 50000, 'Europe/Berlin'); C.writeIcs([e]); } } });
{ const s = C.writeIcs([C.cleanEvent({ id: 'u\r\nEND:VEVENT', at: '2027-01-01', title: 'a\r\nATTACH:x', link: 'http://x\r\nX:1', more: ['X-A:1\r\nEND:VEVENT\r\nBEGIN:VEVENT', 'END:VEVENT', 'BEGIN:VALARM\nEND:VALARM\nBEGIN:VEVENT\nEND:VEVENT', 'BEGIN:VEVENT\nEND:VEVENT', 'no colon', 'X-FINE:1'], guests: { 'a@b.c': { name: 'x"\r\nATTACH:y' } }, by: { mail: 'a@b.c', name: 'q;":z' } })]); same('nothing in an event becomes a line of its own', [s.match(/^BEGIN:VEVENT/gm).length, /^(ATTACH|X:1)/m.test(s), s.includes('X-FINE:1'), C.readIcs(s).calendars[0].events.length], [1, false, true, 1]); }
const all = [GOOGLE, APPLE, OUTLOOK, CUSTOM].map(enc);
for (let i = 0; i < 2500; i++) { const b = r.of(all).slice(); for (let k = 0; k < 1 + r.to(20); k++) { const at = r.to(b.length); if (r() < 0.3) b.copyWithin(at, r.to(b.length), r.to(b.length)); else b[at] = r.of([10, 58, 59, 61, 34, 0, 255, 44, 48 + r.to(10), r.to(256)]); } try { const x = C.readIcs(b), { data } = C.takeIn(C.readFile(C.blank()), x.calendars); C.writeFile(data); for (const e of data.events.values()) { C.datesOf(e, C.dayOf(2026, 1, 1), C.dayOf(2027, 12, 1), 'Europe/Berlin'); C.readIcs(C.writeIcs([e])); } } catch (e) { check('damage gives a message', /[.]$/.test(e.message) && e.message.length < 80, e.stack); } }
{ const n = 20000, big = `BEGIN:VCALENDAR\r\n${Array.from({ length: n }, (_, i) => `BEGIN:VEVENT\r\nUID:g${i}\r\nDTSTART;TZID=Europe/Berlin:20270104T0900${10 + i % 50}\r\nDTEND;TZID=Europe/Berlin:20270104T100000\r\nSUMMARY:Number ${i}\r\nDESCRIPTION:${'words '.repeat(20)}\r\nEND:VEVENT\r\n`).join('')}END:VCALENDAR\r\n`, t = performance.now(), l = C.readIcs(enc(big)).calendars[0].events.length; console.log(`     ${l.toLocaleString('en')} events read in ${Math.round(performance.now() - t)} ms`); }

// ---- files as a program
{
  const b = await C.imports.ics(enc(GOOGLE), 'ana'), d = C.readFile(b); same('a file from it', [d.cals.size, d.events.size, [...d.cals.values()][0].name], [1, 3, 'ana@example.org']);
  const two = C.takeIn(d, C.readIcs(enc(APPLE)).calendars).data, z = new Uint8Array(await (await C.exports.zip(C.writeFile(two))).arrayBuffer()), back = C.readFile(await C.imports.zip(z, 'all'));
  same('a zip there and back', [back.cals.size, back.events.size, [...back.cals.values()].map((c) => c.name).sort()], [2, 5, ['Home', 'ana@example.org']]);
  const g = await Zip.zip([{ name: 'Takeout/Calendar/ana@example.org.ics', data: GOOGLE }, { name: 'Takeout/Calendar/Copy.ics', data: GOOGLE.replace('X-WR-CALNAME:ana@example.org', 'X-WR-CALNAME:Copy') }, { name: 'Takeout/Calendar/empty.ics', data: 'hello' }, { name: 'Takeout/archive_browser.html', data: 'x' }], { pack: true }), rf = await C.readFiles(new Uint8Array(await g.arrayBuffer()), 'takeout');
  same('Google’s zip', [rf.calendars.map((c) => c.name), rf.left], [['ana@example.org', 'Copy'], ['empty couldn’t be read. There is no calendar in this file.']]);
  const m = C.takeIn(C.readFile(C.blank()), rf.calendars).data; same('the same event in two calendars', [m.events.size, [...m.events.values()].filter((e) => (e.uid || e.id) === 'weekly123@google.com').length], [6, 2]);
  same('and out again under its own name', C.readIcs(await (await C.exports.ics(C.writeFile(m), 'x')).text()).raw.filter((x) => x.uid === 'weekly123@google.com').length, 4);
}
done('ics');
