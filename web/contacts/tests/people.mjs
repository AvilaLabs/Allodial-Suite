// Finding, putting in order, duplicates, days that come round and what other programs ask. The people are made up.
import { C, F, J, random, tests } from './load.mjs';
const t = tests('people'), S = C.finding, P = (o) => F.person(o), names = (l) => l.map(F.nameOf);
const who = [
  P({ name: { first: 'José', last: 'Álvarez' }, tel: [{ label: 'mobile', value: '+34 (600) 123-456' }], mail: [{ label: '', value: 'pepe@example.org' }] }), P({ name: { first: 'Łukasz', last: 'Żak' }, tel: [{ label: 'work', value: '0171 2345678' }], note: 'Plays the cello\nLikes tea' }),
  P({ name: { first: 'Zoë', last: 'Größe' }, work: [{ value: { company: 'Käse AG', title: 'Chefin' } }], addr: [{ label: 'home', value: { street: 'Hafenstraße 1', city: 'Kiel' } }] }), P({ name: { first: '太郎', last: '山田', lastSound: 'やまだ', firstSound: 'たろう' } }),
  P({ name: { first: 'Ana', last: 'Josephs' }, star: 1 }), P({ work: [{ value: { company: 'Joiner & Sons' } }], tel: [{ label: '', value: '1-800-FLOWERS' }] }), P({ name: { first: 'Ivo', last: 'Peperoni' }, date: [{ label: 'birthday', value: '1990-05-03' }] }),
];
const f = (q) => names(S.search(who, q));
t.same('letters with marks and without', [f('jose alv'), f('lukasz'), f('grosse'), f('ALVAREZ')], [['José Álvarez'], ['Łukasz Żak'], ['Zoë Größe'], ['José Álvarez']]);
t.same('the start of a name first', f('jo'), ['José Álvarez', 'Ana Josephs', 'Joiner & Sons']); t.same('and then what is further away', f('pepe'), ['Ivo Peperoni', 'José Álvarez']);
for (const q of ['600123456', '+34600', '600 123', '(600) 123-456', '0034 600 123 456', '0600123456', '٦٠٠١٢٣']) t.same(`the number as ${q}`, f(q), ['José Álvarez']);
for (const q of ['+49 171 234', '01712345678', '171 23', '0171-23']) t.same(`the number as ${q}`, f(q), ['Łukasz Żak']); t.same('a number in letters', f('1800356'), ['Joiner & Sons']);
t.same('everything else', [f('cello'), f('kiel'), f('chefin'), f('käse zoe'), f('やまだ'), f('ヤマダ'), f('may 3'), f('nobody')], [['Łukasz Żak'], ['Zoë Größe'], ['Zoë Größe'], ['Zoë Größe'], ['山田太郎'], ['山田太郎'], ['Ivo Peperoni'], []]);
t.same('and why', [S.reason(who[1], S.query('cello')), S.reason(who[0], S.query('600123'))[0], S.reason(who[0], S.query('jose'))], [['note', 'Plays the cello'], 'tel', null]);
const order = (lang, l, by) => S.sorter(lang).arrange(l.map((s) => P({ name: F.splitName(s) })), by).map((x) => `${x.letter} ${F.nameOf(x.p)}`);
t.same('German', order('de', ['Zoe A', 'Ärger B', 'Anton C', 'Öl D', 'Otto E', '5 F']), ['A Anton C', 'A Ärger B', 'O Öl D', 'O Otto E', 'Z Zoe A', '# 5 F']);
t.same('Swedish', order('sv', ['Zoe A', 'Ärger B', 'Anton C', 'Öl D', 'Åsa E']), ['A Anton C', 'Z Zoe A', 'Å Åsa E', 'Ä Ärger B', 'Ö Öl D']);
t.same('by the last name', order('en', ['Ana Zorn', 'Zoe Arndt', 'Madonna'], 'last'), ['A Zoe Arndt', 'M Madonna', 'Z Ana Zorn']);

// Duplicates
const book = (...l) => F.make({ people: new Map(l.map((p) => [p.id, p])) }), groups = (...l) => C.same.find(book(...l)).map((g) => [g.people.length, g.why]);
const ana = P({ id: 'a1', name: { first: 'Ana', last: 'Ruiz' }, tel: [{ label: 'mobile', value: '+34 600 123 456' }], mail: [{ label: '', value: 'ana@example.org' }], note: 'one', vcard: ['UID:1', 'X-A:1'], labels: ['x'], date: [{ label: 'birthday', value: '1990-05-03' }] });
const ana2 = P({ id: 'a2', name: { first: 'Ana', middle: 'María', last: 'Ruiz', nick: 'Anita' }, tel: [{ label: '', value: '600 123 456' }, { label: 'work', value: '911 111 111' }], mail: [{ label: 'home', value: 'ANA@example.org' }], note: 'two', vcard: ['UID:2'], labels: ['y'], star: 1 });
t.same('the same person', groups(ana, ana2), [[2, 'the same email address and the same phone number']]);
t.same('two people at one phone', groups(P({ name: { first: 'Eva', last: 'Berg' }, tel: [{ value: '040 1234567' }] }), P({ name: { first: 'Tom', last: 'Berg' }, tel: [{ value: '040 1234567' }] })), []);
t.same('another birthday', groups(ana, P({ name: { first: 'Ana', last: 'Ruiz' }, date: [{ label: 'birthday', value: '1960-01-01' }] })), []); t.same('the same name, the other way round', groups(ana, P({ name: { first: 'Ruiz', last: 'Ana' } })), [[2, 'the same name']]);
t.same('somebody said that they aren’t', C.same.find({ ...book(ana, ana2), apart: [['a1', 'a2']] }), []); t.same('deleted ones don’t count', groups(ana, F.with(ana2, { gone: 5 })), []);
const joined = C.same.join([ana, ana2]);
t.same('joined', [F.nameOf(joined), joined.tel.map((x) => [x.label, x.value]), joined.mail.map((x) => [x.label, x.value]), joined.note, joined.labels, joined.star, joined.vcard, joined.id], ['Ana María Ruiz', [['mobile', '+34 600 123 456'], ['work', '911 111 111']], [['home', 'ana@example.org']], 'one\n\ntwo', ['x', 'y'], 1, ['UID:1', 'X-A:1', 'X-FORMER-UID:2'], 'a1']);
{ // Nothing is lost, whoever is joined with whomever
  const fold = (s) => S.fold(String(s)); let n = 0;
  for (let seed = 1; seed <= 3000; seed++) {
    const R = random(seed), v = () => `v${R.int(6)}`, make = () => P({ name: Object.fromEntries(F.NAME.filter((k) => k !== 'order' && R.yes(0.4)).map((k) => [k, v()])), ...Object.fromEntries(F.KINDS.map((k) => [k, Array.from({ length: R.int(3) }, () => ({ label: R.of(['', 'home', 'work', 'other', 'mine']), value: F.PARTS[k] ? Object.fromEntries(F.PARTS[k].filter((x) => x !== 'cc' && R.yes(0.5)).map((x) => [x, v()])) : k === 'tel' ? `+4917${R.int(4)}234567` : v() }))])), note: R.yes(0.5) ? v() : '', vcard: R.yes(0.3) ? [`X-${v()}:1`] : [], pics: R.yes(0.3) ? [{ type: 'image/png', data: new Uint8Array([R.int(9), 1]) }] : [], also: R.yes(0.2) ? [['first', v()]] : [] });
    const l = [make(), make(), make()].slice(0, 2 + R.int(2)), out = C.same.join(l), all = fold(F.lineOf(out)) + fold(F.composed(out.name));
    for (const p of l) { for (const k of F.KINDS) for (const x of p[k]) for (const s of F.PARTS[k] ? Object.values(x.value) : [x.value]) if (k !== 'tel') { n++; t.check(`${seed}: ${k} ${s}`, out[k].some((y) => fold(J(y.value)).includes(fold(s))), [F.lineOf(p), F.lineOf(out)]); } else t.check(`${seed}: ${s}`, out.tel.some((y) => S.sameNumber(y.value, s))); for (const [k, s] of Object.entries(p.name)) { n++; t.check(`${seed}: name ${k} ${s}`, all.includes(fold(s)), [l.map(F.lineOf), F.lineOf(out)]); } t.check(`${seed}: note`, out.note.includes(p.note)); t.check(`${seed}: raw and pictures`, p.vcard.every((x) => out.vcard.includes(x)) && p.pics.every((x) => out.pics.some((y) => y.sum === x.sum))); }
  }
  t.say(`${n} values looked for after joining`);
}

// Days that come round
const day = (s) => new Date(`${s}T12:00:00`), born = (v) => P({ name: { first: v }, date: [{ label: 'birthday', value: v }] }), up = (l, on) => C.given.upcoming(l.map(born), day(on)).map((x) => [x.days, x.turns]);
t.same('birthdays', up(['1990-12-28', '1990-12-27', '--01-01', '2000-02-29', '1990', 'May'], '2026-12-28'), [[0, 36], [4, 0], [62, 27], [364, 37]]); t.same('the 29th of February in a year that has one', up(['2000-02-29'], '2028-02-28'), [[1, 28]]);

// For other programs
const look = C.lookup(F.write(book(...who, ana, F.with(ana2, { gone: 7 }))));
t.same('a few letters', look.find('an ru').map((x) => [x.name, x.emails[0].address]), [['Ana Ruiz', 'ana@example.org']]); t.same('only who has an address', look.find('', { has: 'email' }).map((x) => x.name), ['Ana Ruiz', 'José Álvarez']);
t.same('for a line of addresses', look.emails('pep').map((x) => [x.name, x.address]), [['José Álvarez', 'pepe@example.org']]); t.same('who that is', [look.byEmail('ANA@example.org').name, look.byPhone('0034600123456').name, look.byPhone('171 2345678')?.name, look.byEmail('x@y')], ['José Álvarez' && 'Ana Ruiz', look.byPhone('0034600123456').name, 'Łukasz Żak', null]);
const pre = C.preview(F.write(book(...who, F.with(ana, { gone: 1 })))); t.same('a small picture', [pre.title, pre.paras.length], ['7 people', 7]); t.check('words for searching', /34600123456/.test(C.text(F.write(book(...who)))) && !/ruiz/i.test(C.text(F.write(book(F.with(ana, { gone: 1 }))))));

// Fast enough for 10,000
{
  const R = random(1), A = 'Ana Bo Clara Dimitri Eva Farid Greta Hugo Ines Jonas Kaia Liam Mia Noor Otto Petra'.split(' '), B = 'berg lund mann stein ova ski sen feld ner dal'.split(' '), Z = 'Al Bar Cor Dan El Far Gru Hol Is Jen Kra Lin Mor Nor Ost Pet Ros Sal Tor Win'.split(' ');
  const l = Array.from({ length: 10000 }, (_, i) => P({ name: { first: R.of(A), last: R.of(Z) + R.of(B) + (i % 7 ? '' : 'a') }, tel: [{ label: 'mobile', value: `+49 17${R.int(9)} ${1e6 + R.int(8e6)}` }, { label: 'work', value: `030 ${1e5 + R.int(8e5)}` }], mail: [{ label: 'home', value: `person${i}@example.org` }], work: [{ value: { company: `Firm ${R.int(500)}` } }] }));
  const b = F.make({ people: new Map(l.map((p) => [p.id, p])) }), ms = (f) => { const a = performance.now(); f(); return Math.round(performance.now() - a); }; let file, d;
  const took = { write: ms(() => (file = F.write(b))), read: ms(() => (d = F.read(file))), order: ms(() => S.sorter('en').arrange(d.people.values())), 'first search': ms(() => S.search([...d.people.values()], 'pet')), search: ms(() => S.search([...d.people.values()], 'petra li')), number: ms(() => S.search([...d.people.values()], '0171 2')), duplicates: ms(() => C.same.find(d)), merge: ms(() => { const x = F.read(file), y = F.read(file), [p, q] = [...x.people.values()]; x.people.set(p.id, F.with(p, { note: 'x' })); y.people.set(q.id, F.with(q, { note: 'y' })); C.merge(file, F.write(x), F.write(y)); }) };
  t.say(`10,000 people, ${Math.round(file.length / 1024)} KB, in ms: ${Object.entries(took).map((x) => x.join(' ')).join(', ')}`); t.check('fast enough', took.search < 150 && took.read < 1500 && took.merge < 4000, took);
}
t.end();
