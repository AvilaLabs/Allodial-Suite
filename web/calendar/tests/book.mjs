// Every change to an event or to dates of it, exact undo, searching, reminders, and how events lie beside each other.
process.env.TZ = 'Europe/Berlin';
const { C, check, same, done, dice } = await import('./base.mjs');
const r = dice(11), D = C.readDay, text = (b) => new TextDecoder().decode(b), Z = 'Europe/Berlin';
const book = (...l) => { const b = new C.Book(C.blank()); for (const e of l) b.add({ zone: e.at.length > 10 ? Z : undefined, ...e }); b.undos = []; return b; };
const list = (b, from, to, f = (s) => `${C.dayText(Math.floor(s.a / 1440)).slice(5)}${s.day ? '' : ` ${C.clockText(s.a % 1440)}`} ${s.e.title}`) => b.between(D(from), D(to)).map(f);
const W = { id: 'w', title: 'Run', at: '2027-01-04T09:00', to: '10:00', repeat: 'FREQ=WEEKLY;BYDAY=MO' }, MONTH = ['2027-01-01', '2027-02-02'];

{ const b = book(W); b.change('w', '2027-01-11', 'one', { title: 'Walk' }); same('one', list(b, ...MONTH), ['01-04 09:00 Run', '01-11 09:00 Walk', '01-18 09:00 Run', '01-25 09:00 Run', '02-01 09:00 Run']); b.change('w', '2027-01-11', 'one', { title: 'Run' }); same('and as the others again', b.events.get('w').changed, undefined); b.undo(); b.undo(); same('undone', C.lineOf(b.events.get('w')), C.lineOf(book(W).events.get('w'))); }
{ const b = book(W); b.change('w', '2027-01-11', 'one', { at: '2027-01-12T14:00', to: '15:30', zone: Z }); same('one moves', list(b, ...MONTH), ['01-04 09:00 Run', '01-12 14:00 Run', '01-18 09:00 Run', '01-25 09:00 Run', '02-01 09:00 Run']); b.change('w', '2027-01-18', 'all', { at: '2027-01-18T11:00', to: '12:00', zone: Z }); same('then all, and that one stays where it was put', list(b, ...MONTH), ['01-04 11:00 Run', '01-12 14:00 Run', '01-18 11:00 Run', '01-25 11:00 Run', '02-01 11:00 Run']); }
{ const b = book({ ...W, skip: ['2027-01-25'] }), at = b.change('w', '2027-01-11', 'all', { at: '2027-01-13T08:00', to: '08:30', zone: Z }); same('all move to another day', [list(b, ...MONTH), b.events.get('w').repeat, at], [['01-06 08:00 Run', '01-13 08:00 Run', '01-20 08:00 Run'], 'FREQ=WEEKLY;BYDAY=WE', { id: 'w', key: '2027-01-13' }]); }
{ const b = book({ ...W, repeat: 'FREQ=WEEKLY;BYDAY=MO;COUNT=4', changed: { '2027-01-18': { place: 'Park' } } }), at = b.change('w', '2027-01-11', 'later', { title: 'Swim' }); same('this and later', [list(b, ...MONTH), [...b.events.values()].map((e) => e.repeat).sort(), b.events.get(at.id).changed, b.events.get('w').changed], [['01-04 09:00 Run', '01-11 09:00 Swim', '01-18 09:00 Swim', '01-25 09:00 Swim'], ['FREQ=WEEKLY;BYDAY=MO;COUNT=3', 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20270110'], { '2027-01-18': { place: 'Park' } }, undefined]); b.undo(); same('undone in one step', [b.events.size, list(b, ...MONTH).length], [1, 4]); b.redo(); same('and again', b.events.size, 2); }
{ const b = book(W); b.change('w', '2027-01-04', 'later', { title: 'X' }); same('from the first on is all', [b.events.size, b.events.get('w').title], [1, 'X']); }
{ const b = book(W); b.change('w', '2027-01-18', 'later', { at: '2027-01-19T09:00', to: '10:00', zone: Z }); same('later ones move', list(b, ...MONTH), ['01-04 09:00 Run', '01-11 09:00 Run', '01-19 09:00 Run', '01-26 09:00 Run', '02-02 09:00 Run'].slice(0, 4)); }
{ const b = book(W); b.change('w', '2027-01-11', 'all', { repeat: 'FREQ=WEEKLY;BYDAY=TU,TH' }); same('another rule', list(b, '2027-01-01', '2027-01-15'), ['01-05 09:00 Run', '01-07 09:00 Run', '01-12 09:00 Run', '01-14 09:00 Run']); }
{ const b = book(W); b.change('w', '2027-01-11', 'all', { repeat: undefined }); same('no rule any more', list(b, ...MONTH), ['01-11 09:00 Run']); }
{ const b = book(W); b.change('w', '2027-01-11', 'all', { at: '2027-01-11', to: undefined }); same('for the whole day', [list(b, ...MONTH).slice(0, 2), b.events.get('w').zone], [['01-04 Run', '01-11 Run'], undefined]); b.change('w', '2027-01-18', 'all', { at: '2027-01-18T07:00', to: '08:00', zone: Z }); same('and back', list(b, ...MONTH).slice(0, 2), ['01-04 07:00 Run', '01-11 07:00 Run']); }
{ const b = book(W); b.remove('w', '2027-01-11', 'one'); b.remove('w', '2027-01-25', 'later'); same('deleted', list(b, '2027-01-01', '2027-06-01'), ['01-04 09:00 Run', '01-18 09:00 Run']); b.remove('w', '2027-01-04', 'one'); b.remove('w', '2027-01-18', 'one'); same('nothing is left', b.events.size, 0); for (let i = 0; i < 4; i++) b.undo(); same('all back', list(b, ...MONTH).length, 5); }
{ const b = book({ id: 'm', title: 'Rent', at: '2027-01-31', repeat: 'FREQ=MONTHLY;BYMONTHDAY=-1' }, { id: 'n', title: 'Club', at: '2027-01-07T19:00', to: '20:00', repeat: 'FREQ=MONTHLY;BYDAY=1TH' }); b.change('n', '2027-02-04', 'all', { at: '2027-02-12T19:00', to: '20:00', zone: Z }); same('the first Thursday becomes the second Friday', [b.events.get('n').repeat, b.events.get('n').at], ['FREQ=MONTHLY;BYDAY=2FR', '2027-01-08T19:00']); }
{ const b = book({ id: 's', title: 'One', at: '2027-01-04T09:00', to: '10:00' }); b.change('s', null, 'all', { repeat: 'FREQ=WEEKLY;BYDAY=WE' }); same('a rule moves the first one to a day that it has', b.events.get('s').at, '2027-01-06T09:00'); b.change('s', '2027-01-13', 'one', { free: true }); same('one of them only', Object.values(b.events.get('s').changed), [{ free: true }]); }
{ const b = book({ id: 'g', title: 'With guests', at: '2027-01-04T09:00', to: '10:00', guests: { 'a@x.org': {} } }); b.change('g', null, 'all', { at: '2027-01-04T10:00', to: '11:00', zone: Z }); b.change('g', null, 'all', { color: 'red' }); b.change('g', null, 'all', { place: 'Here' }); same('guests can tell which one is newer', b.events.get('g').seq, 2); }
// Somebody else changes the same event before this is taken back.
{ const b = book(W); b.change('w', '2027-01-11', 'all', { title: 'Mine' }); const e = b.events.get('w'); b.put([['events', 'w', C.editEvent(e, { place: 'Theirs' })]]); const u = b.undo(); same('only my part is taken back', [b.events.get('w').title, b.events.get('w').place, u.left], ['Run', 'Theirs', 0]); b.redo(); same('and done again', [b.events.get('w').title, b.events.get('w').place], ['Mine', 'Theirs']); }

// Random changes and all of them undone
for (let i = 0; i < 400; i++) {
  const b = book(W, { id: 'd', title: 'Days', at: '2027-01-05', to: '2027-01-07', repeat: 'FREQ=MONTHLY' }, { id: 'o', title: 'Once', at: '2027-01-09T23:00', to: '2027-01-10T01:00' }), states = [text(b.bytes())];
  for (let k = 0; k < 8; k++) {
    const l = b.between(D('2027-01-01'), D('2027-04-01')); if (!l.length) break;
    const s = r.of(l), scope = r.of(['one', 'later', 'all']), day = D('2027-01-01') + r.to(80), n = r.to(7), w = day * 1440 + r.to(96) * 15;
    const c = n === 0 ? { title: `t${k}` } : n < 3 ? { ...C.forTimes(w, w + 15 + r.to(200), Z) } : n === 3 ? C.forDays(day, day + r.to(3)) : n === 4 ? { repeat: r.of([undefined, 'FREQ=DAILY;COUNT=9', 'FREQ=WEEKLY;BYDAY=FR']) } : null;
    let at; if (c) at = b.change(s.id, s.key, scope, c); else b.remove(s.id, s.key, scope);
    const now = text(b.bytes()); if (now !== states.at(-1)) states.push(now);
    if (at && n > 0 && n < 4) { const x = b.shown(at.id, at.key), want = C.whenOf(C.cleanEvent({ id: 'x', ...c })); same('it is where it was put', C.whenOf(x.e), want); if (scope === 'one') check('it can be seen there', b.between(day, day + 1).some((y) => y.id === at.id), [s, scope, c]); }
    check('the file is right', text(C.writeFile(C.readFile(b.bytes()))) === now);
  }
  const top = states.length; for (let k = top - 2; k >= 0; k--) { b.undo(); same('undo is exact', text(b.bytes()), states[k]); } for (let k = 1; k < top; k++) { b.redo(); same('redo is exact', text(b.bytes()), states[k]); }
}
// Two windows with one file
{ const a = new C.Book(C.blank()), b = new C.Book(C.blank()); a.add({ title: 'A', at: '2027-01-01' }); b.add({ title: 'B', at: '2027-01-02' }); const x = a.toSave(), y = b.toSave(), p = a.take(y), q = b.take(x); same('both have both', [text(a.bytes()) === text(b.bytes()), a.events.size, p.changed, p.ahead], [true, 2, true, true]); const z = a.bytes(), w = b.take(z); same('and it ends', [w.changed, w.ahead], [false, false]); a.undo(); same('undo takes back what was done here', [...a.events.values()].map((e) => e.title), ['B']); }

// Across the change of the clocks
{ const b = book({ id: 'e', title: 'Early', at: '2027-03-27T02:30', to: '03:30', repeat: 'FREQ=DAILY;COUNT=3' }, { id: 'ny', title: 'Call', at: '2027-03-12T09:00', to: '10:00', zone: 'America/New_York', repeat: 'FREQ=WEEKLY;COUNT=4' }, { id: 'n', title: 'Night', at: '2027-10-30T22:00', to: '2027-10-31T06:00' }); const F = (s) => `${C.wallText(s.a)} ${C.wallText(s.b).slice(11)} ${s.to - s.from}`;
  same('2:30 when it doesn’t exist', b.between(D('2027-03-27'), D('2027-03-30')).filter((s) => s.id === 'e').map(F), ['2027-03-27T02:30 03:30 60', '2027-03-28T03:30 04:30 60', '2027-03-29T02:30 03:30 60']);
  same('nine in New York', b.between(D('2027-03-10'), D('2027-04-10')).filter((s) => s.id === 'ny').map(F), ['2027-03-12T15:00 16:00 60', '2027-03-19T14:00 15:00 60', '2027-03-26T14:00 15:00 60', '2027-04-02T15:00 16:00 60']);
  same('a night of nine hours', b.between(D('2027-10-30'), D('2027-11-01')).map(F), ['2027-10-30T22:00 06:00 540']); }
{ const b = book({ id: 'u', title: 'Twice', at: '2027-10-31T00:30', to: '01:15', zone: 'UTC' }); same('from the first 2:30 to the second 2:15', b.between(D('2027-10-31'), D('2027-11-01')).map((s) => [C.wallText(s.a).slice(11), s.b - s.a, s.to - s.from]), [['02:30', 45, 45]]); }
{ const b = book({ id: 'u', title: 'Late', at: '2027-01-04T23:00', to: '23:30', zone: 'America/Los_Angeles' }); same('it is the next day here', list(b, ...MONTH), ['01-05 08:00 Late']); b.setHead({ zone: 'Asia/Tokyo' }); same('and elsewhere', list(b, ...MONTH), ['01-05 16:00 Late']); }

// Searching and reminders
{ const now = C.toUtc(Z, C.readWall('2027-01-12T12:00').wall), b = book({ ...W, changed: { '2027-01-18': { title: 'Marathon' } } }, { id: 'c', title: 'Café', place: 'Lisbôa', at: '2026-05-05' }, { id: 'g', title: 'Talk', at: '2027-02-02T10:00', notes: 'about <b>rivers</b><br>', guests: { 'bo@example.org': { name: 'Bo Lind' } } }), S = (q) => b.search(q, now).map((s) => [s.id, C.dayText(Math.floor(s.a / 1440))]);
  same('found', [S('cafe lisboa'), S('run'), S('marathon'), S('bo rivers'), S('nothing here'), S('  '), S('my calendar').length], [[['c', '2026-05-05']], [['w', '2027-01-18']], [['w', '2027-01-18']], [['g', '2027-02-02']], [], [], 3]);
  const d = book({ ...W, remind: [10, 1440], changed: { '2027-01-18': { remind: null } } }, { id: 'a', title: 'Day', at: '2027-01-12', remind: [-540, 900] }), at = (s) => C.toUtc(Z, C.readWall(s).wall); same('reminders', d.due(at('2027-01-10T00:00'), at('2027-01-19T00:00')).map(([t, s, m]) => [C.wallText(C.toWall(Z, t)), s.e.title, m]), [['2027-01-10T09:00', 'Run', 1440], ['2027-01-11T08:50', 'Run', 10], ['2027-01-11T09:00', 'Day', 900], ['2027-01-12T09:00', 'Day', -540]]); }

// Beside each other: nothing overlaps, all is used, and what is alone is wide.
for (let i = 0; i < 600; i++) {
  const l = Array.from({ length: 1 + r.to(14) }, () => { const a = r.to(80) * 15; return { a, b: a + (r() < 0.1 ? 0 : 15 * (1 + r.to(16))) }; }).sort((x, y) => x.a - y.a || y.b - x.b), c = C.columns(l, 15);
  for (const x of c) { check('inside', x.col + x.wide <= x.of); for (const y of c) if (x !== y && x.a < y.b && y.a < x.b) { check('not over each other', x.of === y.of && (x.col + x.wide <= y.col || y.col + y.wide <= x.col), [x, y]); } }
  if (!c.some((x) => c.some((y) => x !== y && x.a < y.b && y.a < x.b))) check('alone it is wide', c.every((x) => x.of === 1));
  const w = C.rows(l.map((x) => ({ a: Math.floor(x.a / 60) * 1440, b: Math.ceil((x.b + 1) / 60) * 1440 })), 0, 20); for (const x of w) for (const y of w) if (x !== y && x.row === y.row) check('rows', x.b <= y.a || y.b <= x.a);
}
{ const b = C.preview(book(W).bytes()); check('a small picture', typeof b.title === 'string' && Array.isArray(b.paras)); same('its words', C.text(book({ ...W, place: 'Park' }).bytes()), 'My calendar\nRun\nPark'); }
{ const b = new C.Book(C.blank()), l = []; for (let i = 0; i < 10000; i++) l.push(['events', `e${i}`, C.cleanEvent({ id: `e${i}`, title: `Event ${i}`, cal: 'home', at: C.wallText((D('2020-01-01') + r.to(4000)) * 1440 + r.to(96) * 15), zone: Z, ...(i % 20 ? {} : { repeat: 'FREQ=WEEKLY' }) })]); b.run('x', l); let t = performance.now(); b.between(D('2027-01-01'), D('2027-02-01')); const t1 = performance.now() - t; t = performance.now(); b.between(D('2027-02-01'), D('2027-03-01')); const t2 = performance.now() - t; t = performance.now(); b.search('event 77', C.now()); console.log(`     a month of 10,000 events: ${t1.toFixed(1)} ms, the next ${t2.toFixed(1)} ms, searched in ${Math.round(performance.now() - t)} ms`); check('it is quick', t2 < 60); }
done('book');
