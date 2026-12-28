// The file: there and back, damage, what a newer version wrote, and files that somebody made to do harm.
import { C, F, J, text, bytes, random, tests } from './load.mjs';
const t = tests('file'), pic = (s) => ({ type: 'image/png', data: bytes(s) });
const p = F.person({ id: 'a', name: { prefix: 'Dr.', first: 'Ana', last: 'Ruiz', order: 'last' }, tel: [{ id: 't', label: 'home', value: '1' }], addr: [{ id: 'q', label: '', value: { street: 'A 1\nB', city: 'Graz', planet: 'Earth' } }], labels: ['l'], star: 1, note: 'one\ntwo', pics: [pic('first'), pic('second\n\n')], also: [['first', 'Anna']], vcard: ['X-A:1'], gone: 5, into: 'b' });
const book = F.make({ people: new Map([['a', p], ['b', F.person({ id: 'b', name: { first: 'Bo' }, pics: [pic('third')] })]]), labels: new Map([['l', { id: 'l', name: 'Choir', colour: 'red' }]]), sort: 'last', apart: [['a', 'b']], seen: { z: 3 } });
const file = F.write(book);
t.same('there and back', text(F.write(F.read(file))), text(file));
t.same('the pictures', F.read(file).people.get('a').pics.map((x) => text(x.data)), ['first', 'second\n\n']);
t.same('nothing in it', [F.read(new Uint8Array()).people.size, F.read(C.blank()).people.size], [0, 0]);
const lines = (f) => { const s = text(file).split('\n'); return bytes(f(s).join('\n')); };
t.same('what a newer version adds stays', (() => { const f = lines((s) => { const h = JSON.parse(s[0]), a = JSON.parse(s[1]); h.theme = { b: 1, a: [2] }; a.mood = 'good'; a.name.maiden = 'Sol'; a.tel[0][3] = { sms: true }; return [J(h), J(a), ...s.slice(2)]; }), o = F.read(F.write(F.read(f))), q = o.people.get('a'); return [o.more, q.more, q.name.maiden, q.tel[0].sms, q.addr[0].value.planet, o.labels.get('l').colour]; })(), [{ a: undefined, theme: { b: 1, a: [2] } }, { mood: 'good' }, 'Sol', true, 'Earth', 'red']);
t.check('and is still there when the person is changed', F.lineOf(F.with(F.person({ id: 'x', more: { mood: 1 } }), { note: 'n' })).includes('mood'));
t.fails('a newer version', () => F.read(bytes('{"alcontacts":2}\n\n')), /newer version/); t.fails('something else', () => F.read(bytes('hello')), /isn’t an address book/); t.fails('a list', () => F.read(bytes('[1]\n\n')), /isn’t an address book/);
for (let i = 1; i < file.length; i += 3) t.fails(`cut off at ${i}`, () => F.read(file.slice(0, i)));
{ const f = file.slice(); f[f.length - 1] ^= 1; const b = F.read(f); t.same('a broken picture is left out, the person stays', [b.people.size, b.people.get('a').pics.length, b.people.get('b').pics.length], [2, 2, 0]); }
{ const R = random(4); for (let i = 0; i < 4000; i++) { const f = file.slice(); for (let k = R.int(4); k >= 0; k--) f[R.int(f.length)] = R.int(256); try { const b = F.read(f); F.write(b); C.preview(f); C.text(f); } catch (e) { if (e.constructor !== Error) t.check('a damaged file', false, e.stack); } } }
{ let deep = 1; for (let i = 0; i < 60; i++) deep = [deep]; const f = bytes(['{"alcontacts":1}', J({ id: 'a', deep, tel: [['__proto__', 5, { a: 1 }], 7, ['t', 'x'.repeat(9999), 'y'.repeat(99999)]], name: 'x', labels: 'no', note: 7, pics: [['image/svg+xml', 0, 0]], gone: -1, also: [['zzz', 'a']] }), '{"id":"a"}', '{"id":"../x","name":{"first":"<b>"}}', '', ''].join('\n')), b = F.read(f), a = b.people.get('a'); t.same('nonsense is cleaned', [b.people.size, a.more, a.tel.length, a.tel[0].value, a.tel.at(-1).value.length, a.tel.at(-1).label.length, a.gone, {}.a], [3, {}, 2, '', 4000, 200, null, undefined].map((x) => x ?? undefined)); }
t.check('ids are random and of the right length', new Set(Array.from({ length: 5000 }, () => F.newId())).size === 5000 && /^[a-z2-9]{16}$/.test(F.newId()));

// Names
const N = (s) => F.splitName(s), show = (n) => F.composed(F.person({ name: n }).name);
t.same('names in parts', ['Ana Ruiz', 'Dr. Ana María Ruiz', 'Ruiz, Ana', 'Ludwig van Beethoven', 'Madonna', 'Bo Lind Jr.', 'Prof. Dr. med. Eva Berg', 'Martin Luther King, Jr.'].map(N), [{ first: 'Ana', last: 'Ruiz' }, { prefix: 'Dr.', first: 'Ana', middle: 'María', last: 'Ruiz' }, { first: 'Ana', last: 'Ruiz' }, { first: 'Ludwig', last: 'van Beethoven' }, { first: 'Madonna' }, { first: 'Bo', last: 'Lind', suffix: 'Jr.' }, { prefix: 'Prof. Dr. med.', first: 'Eva', last: 'Berg' }, { first: 'Martin', middle: 'Luther', last: 'King', suffix: 'Jr.' }]);
t.same('and put together', [show({ first: 'Ana', last: 'Ruiz', suffix: 'PhD' }), show({ first: '太郎', last: '山田' }), show({ first: 'Anna', last: 'Nagy', order: 'last' }), show({ first: 'マリア', last: 'ルイス' })], ['Ana Ruiz, PhD', '山田太郎', 'Nagy Anna', 'ルイス マリア']);
t.same('addresses', [F.addressLines({ street: '1 Main St', city: 'Springfield', region: 'IL', code: '62701' }), F.addressLines({ street: 'Weg 1', city: 'Kiel', code: '24103', country: 'Germany' })], [['1 Main St', 'Springfield, IL 62701'], ['Weg 1', '24103 Kiel', 'Germany']]);
t.same('dates', ['1990-05-03', '--02-29', '2023-02-29', '1990-13-01', '1990', '1990-05', 'May'].map(F.dateOf).map((d) => d && [d.y, d.m, d.d]), [[1990, 5, 3], [undefined, 2, 29], null, null, [1990, undefined, undefined], [1990, 5, undefined], null]);
t.end();
