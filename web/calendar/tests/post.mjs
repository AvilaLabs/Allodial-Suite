// Invitations as they come in an email, answers, and what strangers can and can't do.
process.env.TZ = 'Europe/Berlin';
const { C, check, same, done } = await import('./base.mjs');
const { OUTLOOK, GOOGLE, crlf } = await import('./files.mjs');

const me = { mail: 'ana@example.org', name: 'Ana Lind' }, mara = 'mara.holt@example.com', blank = C.blank(), MARA = { sender: mara, me };
const inv = C.invitation(new TextEncoder().encode(OUTLOOK));
same('what an invitation says', [inv.kind, inv.title, inv.place, inv.when, inv.repeats, inv.by, inv.guests, inv.seq, inv.day], ['invitation', 'River plot: survey', 'Room 4; second floor', 'Mon 1 February 2027, 09:00 to 17:00', 'Every month on the first Monday, until 1 November 2027', { mail: mara, name: 'Mara Holt' }, [{ mail: 'ana@example.org', name: 'Lind, Ana', answer: 'open' }, { mail: 'bo@example.org', name: 'Bo Lind', answer: 'open' }], 0, false]);
same('it can be put away as JSON', C.withInvitation(blank, JSON.parse(JSON.stringify(inv)), 'yes', MARA).does, 'add');
same('what isn’t one', [C.invitation('hello'), C.invitation(''), C.invitation(new Uint8Array(3)), C.invitation('BEGIN:VCALENDAR\nEND:VCALENDAR')], [null, null, null, null]);
same('sent along only', C.invitation(GOOGLE).kind, 'event');

const change = (o, edit) => { let s = OUTLOOK; for (const [a, b] of edit) { if (!s.includes(a)) throw new Error(a); s = s.replaceAll(a, b); } return C.invitation(s); };
const later = ['DTSTAMP:20261227T183000Z', 'DTSTAMP:20261229T100000Z'];
const add = C.withInvitation(blank, inv, 'yes', MARA), E = (b) => C.event(b, inv.uid);
same('it goes in', [add.does, add.sure, add.say, add.before, add.after.title], ['add', true, 'This puts “River plot: survey” into your calendar, Mon 1 February 2027, 09:00 to 17:00, every month on the first Monday, until 1 November 2027.', null, 'River plot: survey']);
same('with my answer', [E(add.bytes).mine, E(add.bytes).guests['ana@example.org'].answer, E(add.bytes).cal], ['yes', 'yes', 'home']);
check('the first file is as it was', C.readFile(blank).events.size === 0);
same('the same again', (({ does, why, bytes }) => [does, why, bytes])(C.withInvitation(add.bytes, inv, 'yes', MARA)), ['nothing', 'same', null]);
{ const x = C.withInvitation(add.bytes, inv, 'no', MARA); same('another answer', [x.does, E(x.bytes).mine, x.say], ['change', 'no', 'Your answer to “River plot: survey” is kept as no.']); }

const moved = change({}, [['SEQUENCE:0', 'SEQUENCE:1'], ['T090000\r\nDTEND', 'T100000\r\nDTEND'], ['Room 4', 'Room 9'], later]);
const kept = C.writeFile((() => { const d = C.readFile(add.bytes); d.events.set(inv.uid, C.editEvent(E(add.bytes), { color: 'red', remind: [5] })); return d; })());
{
  const x = C.withInvitation(kept, moved, null, MARA), e = E(x.bytes);
  same('a change', [moved.kind, x.does, x.before.when, x.after.when, x.say], ['change', 'change', 'Mon 1 February 2027, 09:00 to 17:00', 'Mon 1 February 2027, 10:00 to 17:00', 'This moves “River plot: survey” to Mon 1 February 2027, 10:00 to 17:00, every month on the first Monday, until 31 October 2027 and sets the place to Room 9; second floor.']);
  same('what is my own stays, and I am asked again', [e.color, e.remind, e.mine, e.at], ['red', [5], 'open', '2027-02-01T10:00']);
  same('the older one doesn’t come back', (({ does, why, bytes }) => [does, why, bytes])(C.withInvitation(x.bytes, inv, 'yes', MARA)), ['nothing', 'older', null]);
  same('nor one with the same number that was written earlier', C.withInvitation(x.bytes, change({}, [['SEQUENCE:0', 'SEQUENCE:1'], ['Room 4', 'Room 1']]), 'yes', MARA).why, 'older');
}
// Strangers
for (const [n, i, o] of [['an email from somebody else', moved, { sender: 'eve@evil.example', me }], ['somebody who says it is theirs', change({}, [['Mara.Holt@Example.com', 'eve@evil.example'], ['SEQUENCE:0', 'SEQUENCE:9'], later]), { sender: 'eve@evil.example', me }]]) {
  const x = C.withInvitation(add.bytes, i, 'yes', o); same(n, [x.does, x.why, x.sure, x.bytes], ['nothing', 'stranger', false, null]);
}
{ const x = C.withInvitation(add.bytes, moved, null, { me }); same('if Mail doesn’t know who sent it', [x.does, x.sure], ['change', false]); }
{ const x = C.withInvitation(blank, inv, 'yes', { sender: 'eve@evil.example', me }); same('a new one that is sent on says so', [x.does, x.sure, x.say.endsWith('The email is from eve@evil.example, and the invitation is said to be from Mara Holt.')], ['add', false, true]); }
const cancelled = (edit = []) => change({}, [['METHOD:REQUEST', 'METHOD:CANCEL'], ['STATUS:CONFIRMED', 'STATUS:CANCELLED'], ['SEQUENCE:0', 'SEQUENCE:2'], later, ...edit]);
{
  const c = cancelled(), x = C.withInvitation(add.bytes, c, null, MARA);
  same('called off', [c.kind, x.does, E(x.bytes).state, x.say], ['cancellation', 'cancel', 'cancelled', 'Mara Holt has cancelled “River plot: survey”. It stays in your calendar, crossed out, until you delete it.']);
  same('twice', C.withInvitation(x.bytes, c, null, MARA).why, 'same'); same('not mine to cancel', C.withInvitation(add.bytes, c, null, { sender: 'bo@example.org', me }).why, 'stranger'); same('not there', C.withInvitation(blank, c, null, MARA).why, 'unknown');
  same('an old invitation doesn’t bring it back', C.withInvitation(x.bytes, moved, 'yes', MARA).why, 'older');
}
// One date of it
const oneDate = (m, extra) => C.invitation(crlf(`BEGIN:VCALENDAR\nVERSION:2.0\nMETHOD:${m}\nBEGIN:VEVENT\nUID:${inv.uid}\nORGANIZER;CN=Mara Holt:mailto:${mara}\nATTENDEE;CN=Ana:mailto:ana@example.org\nATTENDEE;CN=Bo Lind;ROLE=OPT-PARTICIPANT:mailto:bo@example.org\nSUMMARY:River plot: survey\nRECURRENCE-ID:20270301T080000Z\nSEQUENCE:3\nDTSTAMP:20261230T100000Z\n${extra}\nEND:VEVENT\nEND:VCALENDAR`));
{
  const o = oneDate('REQUEST', 'LOCATION:Room 4\\; second floor\nDTSTART;TZID=Europe/Berlin:20270302T110000\nDTEND;TZID=Europe/Berlin:20270302T120000'), x = C.withInvitation(add.bytes, o, 'yes', MARA), e = E(x.bytes);
  same('one date moves', [o.date, x.does, Object.keys(e.changed), e.changed['2027-03-01'].at, e.changed['2027-03-01'].mine, e.at, x.say], ['2027-03-01', 'change', ['2027-03-01'], '2027-03-02T11:00', 'yes', '2027-02-01T09:00', 'This moves “River plot: survey” to Tue 2 March 2027, 11:00 to 12:00.']);
  const c = oneDate('CANCEL', 'STATUS:CANCELLED\nDTSTART;TZID=Europe/Berlin:20270301T090000'), y = C.withInvitation(add.bytes, c, null, MARA);
  same('one date is called off', [y.does, E(y.bytes).changed, y.say], ['cancel', { '2027-03-01': { state: 'cancelled', seq: 3, stamp: E(y.bytes).changed['2027-03-01'].stamp } }, 'Mara Holt has cancelled “River plot: survey” on Monday 1 March 2027. The other dates stay.']);
  const z = C.withInvitation(blank, o, 'maybe', MARA), only = E(z.bytes); same('invited to one date only', [z.does, only.part, only.changed['2027-03-01'].mine || only.mine, C.datesOf(only, 20000, 23000, 'Europe/Berlin').length], ['add', true, 'maybe', 1]);
  const all = C.withInvitation(z.bytes, inv, 'yes', MARA), f = E(all.bytes); same('and later to all of them', [all.does, f.part, Object.keys(f.changed || {}), f.repeat], ['change', undefined, ['2027-03-01'], 'FREQ=MONTHLY;BYDAY=1MO;UNTIL=20271101']);
  const s = C.answer(o, me, 'yes'); check('the answer names the date', /RECURRENCE-ID;TZID=Europe\/Berlin:20270301T090000/.test(s) && !/RRULE/.test(s.split('BEGIN:VEVENT')[1]), s);
}
// Answers out
{
  const s = C.answer(inv, me, 'maybe', 'I may be late;\nsorry'), back = C.invitation(s), un = s.replace(/\r\n /g, '');
  same('an answer', [back.kind, back.who, back.uid === inv.uid, back.by.mail], ['answer', { mail: 'ana@example.org', name: 'Ana Lind', answer: 'maybe', words: 'I may be late;\nsorry' }, true, mara]);
  check('there is nothing in it that isn’t needed', !/DESCRIPTION|X-MICROSOFT|bo@example|VALARM|RSVP|STATUS/.test(un) && un.includes('METHOD:REPLY') && un.includes('PARTSTAT=TENTATIVE') && (un.match(/ATTENDEE/g).length === 1), un);
  for (const bad of [[inv, {}, 'yes'], [inv, me, 'perhaps'], [null, me, 'yes']]) { let e; try { C.answer(...bad); } catch (x) { e = x; } check('a wrong answer fails', e?.message === 'This can’t be answered.'); }
}
// My own event with guests
const mine = C.cleanEvent({ id: 'own1', cal: 'home', title: 'Dinner, at ours', at: '2027-03-05T19:00', to: '22:00', zone: 'Europe/Berlin', color: 'red', remind: [30], notes: 'Bring nothing', by: me, guests: { 'bo@example.org': { name: 'Bo Lind' }, 'cy@example.org': {} }, others: [['title', 'secret']], more: ['X-PRIVATE:1', 'X-GOOGLE-CONFERENCE:https://meet.google.com/x'] });
const own = (e = mine) => { const d = C.readFile(blank); d.events.set(e.id, e); return C.writeFile(d); };
{
  const s = C.invite(mine, me), i = C.invitation(s);
  same('an invitation of mine', [i.kind, i.title, i.when, i.by, i.guests], ['invitation', 'Dinner, at ours', 'Fri 5 March 2027, 19:00 to 22:00', me, [{ ...me, answer: 'yes' }, { mail: 'bo@example.org', name: 'Bo Lind', answer: 'open' }, { mail: 'cy@example.org', name: '', answer: 'open' }]]);
  check('what is mine stays here', !/COLOR|VALARM|secret|PRIVATE/.test(s) && /RSVP=TRUE/.test(s) && /X-GOOGLE-CONFERENCE/.test(s) && /VTIMEZONE/.test(s), s);
  same('with other guests', C.invitation(C.invite(mine, me, [{ mail: 'Dee@example.org', name: 'Dee' }, { mail: 'not an address' }])).guests.map((g) => g.mail), ['ana@example.org', 'dee@example.org']);
  const c = C.invitation(C.cancel(mine, me)); same('called off by me', [c.kind, c.seq], ['cancellation', 1]);
  // Bo takes it, answers, and the answer comes back.
  const bo = { mail: 'bo@example.org', name: 'Bo' }, theirs = C.withInvitation(blank, i, 'yes', { sender: me.mail, me: bo }), reply = C.invitation(C.answer(i, bo, 'yes', 'With cake')), got = C.withInvitation(own(), reply, null, { sender: bo.mail, me });
  same('there and back', [theirs.does, reply.kind, got.does, got.say, C.event(got.bytes, 'own1').guests['bo@example.org'].answer, C.event(got.bytes, 'own1').guests['bo@example.org'].words], ['add', 'answer', 'answer', 'Bo is coming to “Dinner, at ours”.', 'yes', 'With cake']);
  same('answered for somebody else', C.withInvitation(own(), reply, null, { sender: 'cy@example.org', me }).why, 'stranger');
  same('not a guest', C.withInvitation(own(), C.invitation(C.answer(i, { mail: 'eve@evil.example' }, 'yes')), null, { sender: 'eve@evil.example', me }).why, 'stranger');
  same('to a time that has changed', C.withInvitation(own(C.editEvent(mine, { seq: 2 })), reply, null, { sender: bo.mail, me }).why, 'older');
  same('the older answer', C.withInvitation(got.bytes, { ...reply, stamp: reply.stamp - 60, who: { ...reply.who, answer: 'no' } }, null, { sender: bo.mail, me }).why, 'older');
  same('my own event can’t be changed from outside', C.withInvitation(own(), { ...i, seq: 5, by: { mail: 'eve@evil.example' }, events: [C.editEvent(i.events[0], { by: { mail: 'eve@evil.example' }, title: 'Gone' })] }, 'yes', { sender: 'eve@evil.example', me }).why, 'stranger');
  { const plain = C.editEvent(mine, { by: undefined, guests: undefined }); same('nor one that only I know of', C.withInvitation(own(plain), i, 'yes', { sender: 'eve@evil.example', me }).why, 'stranger'); }
}
// Two calendars that took the same invitation are the same afterwards, and don't have it twice.
{ const a = add.bytes, b = C.withInvitation(blank, inv, 'no', MARA).bytes, m = C.merge(blank, a, b); same('taken on two computers', [C.readFile(m).events.size, new TextDecoder().decode(m) === new TextDecoder().decode(C.merge(blank, b, a))], [1, true]); }
// Free
const at = (s) => C.toUtc('Europe/Berlin', C.readWall(s).wall) * 60000, F = (b, x, y, o) => { const f = C.free(b, at(x), at(y), o); return [f.free, f.busy.map((x) => x.title), f.days.map((x) => x.title)]; };
{
  const b = own(); same('busy', F(b, '2027-03-05T21:00', '2027-03-05T23:00'), [false, ['Dinner, at ours'], []]); same('just after', F(b, '2027-03-05T22:00', '2027-03-05T23:00'), [true, [], []]); same('except itself', F(b, '2027-03-05T21:00', '2027-03-05T23:00', { except: 'own1' }), [true, [], []]);
  same('a holiday', F(own(C.editEvent(mine, { at: '2027-03-05', to: undefined, free: true })), '2027-03-05T21:00', '2027-03-05T23:00'), [true, [], ['Dinner, at ours']]);
  same('a date of one that repeats', F(add.bytes, '2027-06-07T12:00', '2027-06-07T13:00'), [false, ['River plot: survey'], []]); same('one that is left out', F(add.bytes, '2027-04-05T12:00', '2027-04-05T13:00'), [true, [], []]);
  same('called off or refused', [F(own(C.editEvent(mine, { state: 'cancelled' })), '2027-03-05T21:00', '2027-03-05T23:00')[0], F(own(C.editEvent(mine, { mine: 'no' })), '2027-03-05T21:00', '2027-03-05T23:00')[0]], [true, true]);
}
done('post');
