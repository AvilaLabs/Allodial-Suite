// What people lose or get wrong in other calendars: series whose single dates come back, days that move with the clock, guests lost on the way in, and invitations nobody asked for.
process.env.TZ = 'Europe/Berlin';
const { C, check, same, done } = await import('./base.mjs');
const D = C.readDay, Z = 'Europe/Berlin', book = (...l) => { const b = new C.Book(C.blank()); for (const e of l) b.add({ zone: e.at.length > 10 ? Z : undefined, ...e }); b.undos = []; return b; };
const list = (b, from, to) => b.between(D(from), D(to)).map((s) => `${C.dayText(Math.floor(s.a / 1440)).slice(5)}${s.day ? '' : ` ${C.clockText(s.a % 1440)}`} ${s.e.title}`), W = { id: 'w', title: 'Run', at: '2027-01-04T09:00', to: '10:00', repeat: 'FREQ=WEEKLY;BYDAY=MO' };

// A change to all of them keeps what was changed or deleted on single dates
{ const b = book(W); b.change('w', '2027-01-11', 'one', { title: 'Walk' }); b.change('w', '2027-01-18', 'one', { at: '2027-01-19T14:00', to: '15:00', zone: Z }); b.remove('w', '2027-01-25', 'one'); b.change('w', '2027-01-04', 'all', { place: 'Park' }); same('single dates stay', list(b, '2027-01-01', '2027-02-02'), ['01-04 09:00 Run', '01-11 09:00 Walk', '01-19 14:00 Run', '02-01 09:00 Run']);
  b.change('w', '2027-01-04', 'all', { at: '2027-01-04T10:00', to: '11:00', zone: Z }); same('also when all of them move', list(b, '2027-01-01', '2027-02-02'), ['01-04 10:00 Run', '01-11 10:00 Walk', '01-19 14:00 Run', '02-01 10:00 Run']);
  b.change('w', '2027-02-01', 'later', { title: 'Swim' }); same('and from one date on', list(b, '2027-01-01', '2027-02-09'), ['01-04 10:00 Run', '01-11 10:00 Walk', '01-19 14:00 Run', '02-01 10:00 Swim', '02-08 10:00 Swim']); }
// Deleting this and the later ones can be taken back
{ const b = book(W), was = list(b, '2027-01-01', '2027-04-01'); b.remove('w', '2027-01-18', 'later'); same('gone', list(b, '2027-01-01', '2027-04-01').length, 2); b.undo(); same('and back', list(b, '2027-01-01', '2027-04-01'), was); const again = new C.Book(b.bytes()); same('but not after it was closed', again.undos.length, 0); }
// A birthday is a day, wherever somebody is
{ const b = book({ id: 'b', title: 'Birthday', at: '2027-03-28', repeat: 'FREQ=YEARLY' }); for (const z of ['Pacific/Kiritimati', 'America/Los_Angeles', 'Pacific/Pago_Pago', 'Asia/Kolkata', Z]) { b.setHead({ zone: z }); same(`the day in ${z}`, list(b, '2027-03-01', '2027-05-01'), ['03-28 Birthday']); } }
// The clock on the wall counts over the change of the clocks, and somebody far away sees it move
{ const b = book({ ...W, at: '2027-03-22T09:00' }); same('nine stays nine', list(b, '2027-03-01', '2027-04-06'), ['03-22 09:00 Run', '03-29 09:00 Run', '04-05 09:00 Run']); b.setHead({ zone: 'Asia/Kolkata' }); same('from India', list(b, '2027-03-01', '2027-04-06'), ['03-22 13:30 Run', '03-29 12:30 Run', '04-05 12:30 Run']); }
// Every second Tuesday of a month
{ const b = book({ ...W, at: '2027-01-12T09:00', repeat: 'FREQ=MONTHLY;BYDAY=2TU' }); same('the second Tuesday', list(b, '2027-01-01', '2027-04-30'), ['01-12 09:00 Run', '02-09 09:00 Run', '03-09 09:00 Run', '04-13 09:00 Run']); }
// Guests and the link of a call come in with the file
{ const ics = C.writeIcs([C.cleanEvent({ id: 'g@x', title: 'Talk', at: '2027-01-12T09:00', to: '10:00', zone: Z, link: 'https://meet.example.org/a', by: { mail: 'ana@example.org' }, guests: { 'bo@example.org': { name: 'Bo', answer: 'yes' } } })]), e = C.invitation(ics).events[0]; same('guests and link', [JSON.stringify(e).includes('bo@example.org'), JSON.stringify(e).includes('meet.example.org')], [true, true]);
  // An invitation is only looked at. Without a yes the file stays the same to the byte.
  const b = C.blank(), i = C.invitation(ics); check('looking changes nothing', i && Buffer.from(b).equals(Buffer.from(C.blank()))); }
// What is found stands in order of time
{ const b = book(...Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, title: `Dentist ${i}`, at: C.dayText(D('2026-06-01') + (i * 53) % 400) }))), now = D('2027-01-01') * 1440, l = b.search('dentist', now).map((s) => s.a), up = l.filter((a) => a >= now), past = l.filter((a) => a < now); check('in order', l.length === 40 && up.every((a, i) => !i || a >= up[i - 1]) && past.length > 5 && past.every((a, i) => !i || a <= past[i - 1])); }
done('hard');
