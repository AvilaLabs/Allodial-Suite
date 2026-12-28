// Random edits on two and three sides. What one side did is there, nothing typed is lost, and it never matters who comes first.
import { C, check, same, done, dice } from './base.mjs';

const { merging: M } = C, text = (b) => new TextDecoder().decode(b), r = dice(+process.argv[2] || 7), N = +process.argv[3] || 6000;
let word = 0;
const W = () => `w${++word}x`;
const at = () => C.wallText((C.dayOf(2027, 1, 1) + r.to(60)) * 1440 + r.to(96) * 15), day = () => C.dayText(C.dayOf(2027, 1, 1) + r.to(60));
const timed = () => { const a = at(), w = C.readWall(a).wall; return { at: a, to: C.wallText(w + r.to(300)), zone: r.of(['Europe/Berlin', 'America/New_York', undefined]), toZone: undefined }; };
const make = (cal) => C.cleanEvent({ id: C.tag(6), cal, title: W(), ...(r() < 0.3 ? { at: day() } : timed()), ...(r() < 0.5 && { repeat: r.of(['FREQ=DAILY', 'FREQ=WEEKLY;BYDAY=MO', 'FREQ=MONTHLY;COUNT=5']) }), ...(r() < 0.3 && { guests: { 'a@x.org': { name: 'A' }, 'b@x.org': {} } }), ...(r() < 0.2 && { notes: W() }) });
/** One edit, and what has to be true of it afterwards if nobody else touched the same thing. */
function edit(d) {
  const ev = new Map(d.events), cals = new Map(d.cals), e = r.of([...ev.values()]), put = (c) => { const n = C.editEvent(e, c); ev.set(n.id, n); }, k = r.to(17);
  let what = '', typed = null, head = d.head;
  if (k < 2 || !e) { const n = make(r.of([...cals.keys()])); ev.set(n.id, n); what = 'new'; typed = n.title; }
  else if (k === 2) { ev.delete(e.id); what = `gone ${e.id}`; }
  else if (k < 5) { typed = W(); put({ title: typed }); }
  else if (k === 5) { typed = W(); put({ place: typed }); }
  else if (k === 6) { typed = W(); put({ notes: e.notes ? `${e.notes} ${typed}` : typed }); }
  else if (k < 9) put(r() < 0.8 ? timed() : { at: day(), to: undefined, zone: undefined, toZone: undefined });
  else if (k === 9) put({ repeat: r.of([undefined, 'FREQ=DAILY', 'FREQ=WEEKLY;BYDAY=TU', 'FREQ=YEARLY']) });
  else if (k === 10) put({ skip: [...(e.skip || []), day()], repeat: e.repeat || 'FREQ=DAILY' });
  else if (k < 13) { typed = W(); const key = day(); put({ repeat: e.repeat || 'FREQ=DAILY', skip: e.skip?.filter((x) => x !== key), changed: { ...e.changed, [key]: { ...e.changed?.[key], [r.of(['title', 'place'])]: typed, ...(r() < 0.3 && { at: at() }) } } }); }
  else if (k === 13) put({ color: r.of(C.COLOURS), free: r() < 0.5 || undefined, remind: [r.to(60)] });
  else if (k === 14) put({ guests: { ...e.guests, [`g${r.to(9)}@x.org`]: { answer: r.of(['yes', 'no', 'maybe']), stamp: 1 + r.to(1e6) } } });
  else if (k === 15) { const c = C.cleanCal({ cal: C.tag(4), name: W(), color: r.of(C.COLOURS) }); cals.set(c.cal, c); if (r() < 0.4 && cals.size > 1) { const x = r.of([...cals.keys()]); cals.delete(x); for (const v of [...ev.values()]) if (v.cal === x) ev.delete(v.id); } }
  else head = C.cleanHead({ ...head, first: r.to(7), weeks: r() < 0.5 || undefined });
  return { d: { ...d, head, events: ev, cals }, what, typed };
}
const several = (d, n) => { const typed = [], gone = []; for (let i = 0; i < n; i++) { const x = edit(d); d = x.d; if (x.typed) typed.push(x.typed); } return { d, typed }; };
const has = (d, w) => text(C.writeFile(d)).includes(w);

for (let i = 0; i < N; i++) {
  let base = C.readFile(C.blank());
  base = several(base, r.to(8)).d;
  const one = several(base, 1 + r.to(5)), two = several(base, 1 + r.to(5)), b = C.writeFile(base), o = C.writeFile(one.d), t = C.writeFile(two.d);
  const x = C.merge(b, o, t), y = C.merge(b, t, o), X = text(x);
  check('it is the same both ways', X === text(y));
  check('with only one side', text(C.merge(b, o, b)) === text(o) && text(C.merge(b, o, o)) === text(o) && text(C.merge(b, b, o)) === text(o));
  check('the result is a file', text(C.writeFile(C.readFile(x))) === X);
  check('merged again nothing changes', text(C.merge(o, x, o)) === X && text(C.merge(b, x, x)) === X);
  // What is typed and still there on a side is there afterwards.
  for (const s of [one, two]) for (const w of s.typed) if (has(s.d, w)) check('nothing typed is lost', X.includes(w), { w, base: text(b), one: text(o), two: text(t), got: X });
  // An event that both sides left alone, or only one changed, is just as on that side.
  const m = C.readFile(x);
  for (const id of new Set([...base.events.keys(), ...one.d.events.keys(), ...two.d.events.keys()])) {
    const [B, O, T, G] = [base, one.d, two.d, m].map((d) => (d.events.has(id) ? C.lineOf(d.events.get(id)) : null));
    if (O === B) check('only the other side', G === T, [B, O, T, G]); else if (T === B) check('only one side', G === O, [B, O, T, G]);
    if (O === null && T !== null && T !== B) check('deleted and edited', G !== null); if (O === null && T === B) check('deleted', G === null);
  }
  for (const e of m.events.values()) check('every event has a calendar', !e.cal || m.cals.has(e.cal) || !base.cals.has(e.cal));
}

// Parts by themselves
const E = (o) => C.cleanEvent({ id: 'e', cal: 'home', title: 'Lunch', at: '2027-01-04T12:00', to: '13:00', zone: 'Europe/Berlin', repeat: 'FREQ=WEEKLY;BYDAY=MO', ...o }), file = (...l) => { const d = C.readFile(C.blank()); for (const e of l) d.events.set(e.id, e); return C.writeFile(d); };
const both = (b, o, t) => { const x = C.merge(file(b), file(...[o].filter(Boolean)), file(...[t].filter(Boolean))); return C.readFile(x).events.get('e'); };
const K = '2027-01-11', L = '2027-01-18';
same('moved and renamed', both(E(), E({ at: '2027-01-04T14:00', to: '15:00' }), E({ title: 'Late lunch' })), E({ title: 'Late lunch', at: '2027-01-04T14:00', to: '15:00' }));
same('two dates of a series', both(E(), E({ changed: { [K]: { title: 'One' } } }), E({ changed: { [L]: { title: 'Two' } } })).changed, { [K]: { title: 'One' }, [L]: { title: 'Two' } });
same('two parts of one date', both(E({ changed: { [K]: { title: 'One' } } }), E({ changed: { [K]: { title: 'One', place: 'Here' } } }), E({ changed: { [K]: { title: 'Two' } } })).changed, { [K]: { title: 'Two', place: 'Here' } });
{ const e = both(E(), E({ skip: [K] }), E({ changed: { [K]: { title: 'Keep me' } } })); same('a date deleted here and changed there stays', [e.skip, e.changed], [undefined, { [K]: { title: 'Keep me' } }]); }
{ const e = both(E({ changed: { [K]: { title: 'X' } } }), E({ skip: [K] }), E({ changed: { [K]: { title: 'X' } }, title: 'New' })); same('a changed date that was deleted is gone', [e.skip, e.changed, e.title], [[K], undefined, 'New']); }
{ const e = both(E(), E({ skip: [K] }), E({ skip: [L] })); same('two deleted dates', e.skip, [K, L]); }
{ const e = both(E(), E({ at: '2027-01-04T10:00', to: '11:00' }), E({ at: '2027-01-05T09:00', to: '10:00' })); same('moved to two times', [e.at, e.others], ['2027-01-05T09:00', [['when', { at: '2027-01-04T10:00', to: '11:00', zone: 'Europe/Berlin' }]]]); }
{ const e = both(E(), E({ title: 'Apple' }), E({ title: 'Pear' })); same('two titles', [e.title, e.others], ['Pear', [['title', 'Apple']]]); }
{ const e = both(E({ notes: 'a' }), E({ notes: 'a one' }), E({ notes: 'a two' })); same('two notes', e.notes, 'a two\n\na one'); }
{ const g = (x) => ({ guests: { 'a@x.org': x } }), e = both(E(g({})), E(g({ answer: 'yes', stamp: 5 })), E(g({ answer: 'no', stamp: 3 }))); same('the later answer', e.guests, { 'a@x.org': { answer: 'yes', stamp: 5 } }); }
same('deleted and edited', both(E(), null, E({ title: 'Stay' })).title, 'Stay');

// People who have the file open at once. Everybody saves and takes in what others saved, in any order, and all end with the same.
for (let i = 0; i < Math.ceil(N / 12); i++) {
  const start = C.readFile(C.blank()), n = 2 + r.to(3), P = Array.from({ length: n }, (_, k) => ({ name: `2027010${k}abc`, had: [start], d: start, box: [], typed: [] }));
  const send = (p) => { p.had.push(p.d); for (const q of P) if (q !== p) q.box.push(p.d); }, take = (p) => { const x = p.box.shift(); if (!x) return; const m = M.meet(p.had, p.d, x); p.had.push(x); const news = C.steady(M.seenOf(m)) !== C.steady(M.seenOf(x)); if (m !== p.d) { p.d = m; if (news) send(p); } };
  const last = new Map();
  for (let s = 0; s < 14; s++) { const p = r.of(P); if (r() < 0.5) { const e = [...p.d.events.values()][0], v = r() < 0.5 && e; let d; if (v) { const w = W(); d = new Map(p.d.events).set(v.id, C.editEvent(v, { title: w })); last.set(v.id, w); p.d = C.stamped({ ...p.d, events: d }, p.name); } else p.d = C.stamped(edit(p.d).d, p.name); send(p); } else take(p); }
  let rounds = 0; while (P.some((p) => p.box.length) && rounds++ < 400) for (const p of P) take(p);
  check('everybody has the same', new Set(P.map((p) => text(C.writeFile(p.d)))).size === 1 && rounds < 400, P.map((p) => text(C.writeFile(p.d))));
}
// An old value doesn't come back because the version that both had is older than what both know.
{
  const s = C.readFile(file(E())), A = '20270101aaaaa', B = '20270101bbbbb', set = (d, n, c) => C.stamped({ ...d, events: new Map(d.events).set('e', C.editEvent(d.events.get('e'), c)) }, n);
  const a1 = set(s, A, { title: 'Zebra' }), b1 = set(s, B, { place: 'Here' }), ab = M.meet([s], a1, b1), a2 = set(ab, A, { title: 'Ant' }), b2 = set(ab, B, { notes: 'x' }), w = C.writeFile;
  check('it wants older versions', C.merge.wants(w(s), w(a2), w(b2)) && !C.merge.wants(w(s), w(a1), w(b1)));
  const x = C.readFile(C.merge(w(s), w(a2), w(b2), [w(s), w(ab)])).events.get('e');
  same('the newer title', [x.title, x.place, x.notes, x.others], ['Ant', 'Here', 'x', undefined]);
}

// Files that are damaged, or from a later version
const enc = (s) => new TextEncoder().encode(s), fails = (n, b) => { try { C.readFile(b); check(n, false); } catch (e) { check(n, e instanceof Error && /[.]$/.test(e.message) && !/JSON|undefined|token/i.test(e.message), e.message); } };
fails('nothing', enc('')); fails('a text', enc('hello\n')); fails('cut off', file(E()).slice(0, -5)); fails('newer', enc('{"alcal":2}\n')); fails('not JSON', enc('{"alcal":1}\n{"id":\n')); fails('zeros', new Uint8Array(1000)); fails('deep', enc(`{"alcal":1}\n{"id":"a","x":${'['.repeat(1e5)}${']'.repeat(1e5)}}\n`));
const later = '{"alcal":1,"colourful":true}\n{"cal":"home","name":"A","sound":[3,1]}\n{"id":"e","at":"2027-01-04","mood":{"b":1,"a":2},"changed":{"2027-01-11":{"mood":4,"title":"x"}}}\n{"note":"what is this"}\n';
same('what is unknown stays', text(C.writeFile(C.readFile(enc(later)))), later.replace('{"b":1,"a":2}', '{"a":2,"b":1}'));
same('and is merged', text(C.merge(enc(later), enc(later.replace('"at"', '"title":"T","at"')), enc(later.replace('"sound":[3,1]', '"sound":[4]')))).includes('"sound":[4]'), true);
{ const d = C.readFile(enc('{"alcal":1}\n{"id":"a","at":"2027-99-04"}\n{"id":"b","at":"2027-01-04T10:00","to":"09:00","zone":"Mars/Base","title":7,"guests":{"x":{},"__proto__":{"y":1}},"changed":{"__proto__":{}},"repeat":"FREQ=WEEKLY\\n"}\n{"id":"__proto__","at":"2027-01-04","__proto__":{"z":1}}\n')); same('nonsense', [d.odd.length, d.events.get('b'), ({}).z, d.events.has('__proto__')], [1, { id: 'b', at: '2027-01-04T10:00' }, undefined, true]); }
for (let i = 0; i < 3000; i++) { const b = file(E({ notes: 'some', guests: { 'a@x.org': {} } })).slice(); for (let k = 0; k < 1 + r.to(4); k++) b[r.to(b.length)] = r.to(256); try { const d = C.readFile(b); C.writeFile(d); } catch (e) { if (!/calendar/.test(e.message)) check('damage gives a message', false, e.stack); } }

// An edit without a mark isn't taken for an old version.
{
  const start = C.stamped(C.readFile(C.blank()), 'a1'), ev = (d, title) => { const e = { ...make([...d.cals.keys()][0]), title }; return { ...d, events: new Map(d.events).set(e.id, e) }; };
  const plain = ev(start, 'Unmarked'), marked = C.stamped(ev(start, 'Marked'), 'b1'), [b, x, y] = [start, plain, marked].map(C.writeFile), titles = (m) => [...C.readFile(m).events.values()].map((e) => e.title).sort();
  same('both edits stay', [titles(C.merge(b, x, y)), titles(C.merge(b, y, x))], [['Marked', 'Unmarked'], ['Marked', 'Unmarked']]);
  same('a version that was only left as it was adds nothing', titles(C.merge(b, C.writeFile(start), y)), ['Marked']);
}

// Large ones
{ const d = C.readFile(C.blank()); for (let i = 0; i < 10000; i++) { const e = make('home'); d.events.set(e.id, e); } let t0 = performance.now(); const b = C.writeFile(d), t1 = performance.now(), d2 = C.readFile(b), t2 = performance.now(); const o = C.writeFile(edit(d2).d), t = C.writeFile(edit(d2).d), t3 = performance.now(); C.merge(b, o, t); const t4 = performance.now(); console.log(`     10,000 events: ${Math.round(b.length / 1000)} KB, written in ${Math.round(t1 - t0)} ms, read in ${Math.round(t2 - t1)} ms, merged in ${Math.round(t4 - t3)} ms`); check('large ones are quick', t2 - t1 < 1500 && t4 - t3 < 4000); }
done('merge');
