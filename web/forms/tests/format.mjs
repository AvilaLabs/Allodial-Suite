// The file of a form and the file with answers: there and back, from other versions, damaged, and made to do harm.
import { F, E, step, random, from, words, bytes, tester } from './lib.mjs';
const t = tester('format'), { check, same, says } = t;

// ---- there and back
let odd = 0;
for (let seed = 1; seed <= 600; seed++) { from(seed); const R = random(seed); let i = 0, d = F.make(); for (let k = 0; k < 25; k++) d = step(R, d, () => `t${i++}`); const a = words(F.write(d)), b = words(F.write(F.read(bytes(a)))); if (a !== b && odd++ < 3) console.log(a, b); }
check('600 forms are the same bytes after reading them', !odd, odd);
check('a new form can be read, and an empty file is one too', F.read(F.blank()).id.length === 10 && !Object.keys(F.read(new Uint8Array()).items).length);
check('two new forms have different names', F.read(F.blank()).id !== F.read(F.blank()).id);

const FILE = `{"allodial":"forms","version":1,"id":"form1",
"form":{"about":"We need to know how many come.","title":"Summer party"},
"items":{
"q1":{"kind":"short","need":1,"order":"V","title":"Your name"},
"q2":{"kind":"choice","options":{"o1":{"order":"V","text":"Yes"},"o2":{"go":"end","order":"W","text":"No"}},"order":"W","title":"Do you come?"},
"s1":{"kind":"section","order":"X","title":"Food"},
"q3":{"kind":"grid","cols":{"c1":{"order":"V","text":"A lot"},"c2":{"order":"W","text":"None"}},"order":"Y","rows":{"r1":{"order":"V","text":"Bread"}},"title":"What do you eat?"}},
"answers":{
"a1":{"at":1766900000000,"in":{"q1":"Ana","q2":["o1"],"q3":{"r1":["c1"]}}}},
"gone":["a0"]}
`;
const canonical = FILE.replace('{"kind":"grid","cols":{"c1":{"order":"V","text":"A lot"},"c2":{"order":"W","text":"None"}},', '{"cols":{"c1":{"order":"V","text":"A lot"},"c2":{"order":"W","text":"None"}},"kind":"grid",').replace(/("q1":\{"kind.*\n)("q2".*\}),\n("s1".*),\n("q3".*)\}\},/, '$1$2,\n$4},\n$3},');
same('the file from the docs is read, and written the same', words(F.write(F.read(bytes(FILE)))), canonical);
const later = F.read(bytes(FILE.replace('"need":1,', '"glow":{"b":1,"a":[2]},"need":1,').replace('"gone":["a0"]', '"gone":["a0"],\n"moon":{"x":1}').replace('"about":', '"tint":"red","about":').replace('"s1":{"kind":"section"', '"s1":{"kind":"hologram"').replace('"at":1766900000000', '"at":1766900000000,"by":"x"')));
const wrote = words(F.write(later));
check('what a later version added stays in the file', ['"glow":{"a":[2],"b":1}', '"moon":{"x":1}', '"tint":"red"', '"kind":"hologram"', '"by":"x"'].every((s) => wrote.includes(s)), wrote);
check('and isn’t shown or sent', !JSON.stringify(F.toSend(later)).match(/glow|moon|tint|hologram/) && F.parts(later)[0].items.length === 3);
check('a later version is refused with a message', /newer version/.test(says(() => F.read(bytes(FILE.replace('"version":1', '"version":2'))))));
check('and isn’t merged', /newer version/.test(says(() => F.merge(bytes(FILE), bytes(FILE.replace('Ana', 'Bo')), bytes(FILE.replace('"version":1', '"version":2'))))));

// ---- damage
let threw = 0, fine = 0, wrong = 0;
const raw = bytes(FILE), R = random(77);
for (let i = 0; i < 6000; i++) {
  const b = raw.slice(0, R.maybe(0.2) ? R.int(raw.length) : raw.length); for (let k = 0; k < 1 + R.int(3); k++) b[R.int(b.length)] = R.maybe(0.5) ? R.one([34, 44, 58, 91, 93, 123, 125, 48]) : R.int(256);
  try { const d = F.read(b); const w = F.write(d); F.read(w); F.preview(w); F.text(w); for (const [id] of F.sums.questions(d)) F.sums.sum(d, id); F.sums.csv(d); fine++; } catch (e) { if (/damaged|isn’t a file|newer version|too large/.test(e.message)) threw++; else if (wrong++ < 3) console.log(e.stack); }
}
check(`damaged files are read or refused (${fine} and ${threw})`, !wrong && threw > 500, wrong);
const J = (o) => bytes(JSON.stringify({ allodial: 'forms', version: 1, id: 'f', ...o }));
for (const [what, o] of [['a list instead of questions', { items: [] }], ['a question that is a number', { items: { a: 5 } }], ['a question without a kind', { items: { a: { title: 'x' } } }], ['a bad name', { items: { 'a b': { kind: 'short' } } }], ['a name from the language', { items: { constructor: { kind: 'short' } } }], ['a script as a picture', { pictures: { a: ['text/html', 'PGI+'] } }], ['a drawing as a picture', { pictures: { a: ['image/svg+xml', 'PGI+'] } }], ['a picture with a quote', { pictures: { a: ['image/png', 'aa" onerror="x'] } }], ['a question called end', { items: { end: { kind: 'section' } } }], ['no name', { id: undefined }]]) check(`${what} is damage`, /damaged/.test(says(() => F.read(J(o)))), says(() => F.read(J(o))));
check('something very deep is damage and no crash', /damaged/.test(says(() => F.read(bytes(`{"allodial":"forms","version":1,"id":"f","x":${'['.repeat(50000)}${']'.repeat(50000)}}`)))));
check('a name such as __proto__ changes nothing', !says(() => F.read(bytes('{"allodial":"forms","version":1,"id":"f","form":{"__proto__":{"closed":1},"title":"x"}}'))) && {}.closed === undefined);
check('something else isn’t a form', /isn’t a file/.test(says(() => F.read(bytes('hello')))) && /isn’t a file/.test(says(() => F.read(bytes('{"allodial":"sheets","version":1}')))));

// ---- answers from outside
const doc = F.read(bytes(FILE)), file = (values, more = {}, d = doc) => JSON.stringify({ ...JSON.parse(F.answerFile(d, 'b1', 2e12, values)), ...more });
const take = (s, d = doc) => E.takeAnswer(d, F.readAnswerFile(s));
const good = { q1: 'Bo', q2: ['o2'], q3: { r1: ['c2'] } }, first = take(file(good));
same('a file with answers is taken in', [first.what, first.doc.answers.b1], ['new', { at: 2e12, in: good, how: 'file' }]);
same('the same one twice counts once', take(file(good), first.doc).what, 'again');
check('text around it doesn’t matter', take(`Here you are:\n${file(good)}\nBest, Bo`).what === 'new');
const newer = take(file({ ...good, q1: 'Bob' }, { at: 2e12 + 5 }), first.doc);
same('answers that were changed and sent again replace the old ones', [newer.what, newer.doc.answers.b1.in.q1, Object.keys(newer.doc.answers).length], ['changed', 'Bob', 2]);
same('and the old ones don’t come back', take(file(good), newer.doc).what, 'again');
const without = E.removeAnswers(first.doc, ['b1']);
same('a deleted one stays deleted', [take(file(good), without).what, E.takeAnswer(without, F.readAnswerFile(file(good)), { force: true }).what], ['deleted', 'new']);
same('answers to another form aren’t taken', take(file(good, { form: 'other' })).what, 'other');
// the form has changed since it was sent
let now = E.removeIn(doc, 'q2', 'options', 'o2'); now = E.setItem(now, 'q1', { title: 'What are you called?' }); now = E.removeItem(E.setIn(now, 'q3', 'cols', 'c2', { text: 'Nothing' }), 'nothing-there');
const old = take(file(good), now);
same('an option that is gone is kept in words', [old.doc.answers.b1.in, old.doc.answers.b1.left], [{ q1: 'Bo', q3: { r1: ['c2'] } }, { q2: ['Do you come?', 'No'] }]);
same('and it says so, and which names have changed', old.notes.map((n) => [n.why, n.text]), [['option', 'No'], ['name', '“None” is now called “Nothing”']]);
const kind = take(file(good), { ...doc, answers: {}, items: { q1: { kind: 'number', order: 'V', title: 'Age' } } });
same('a question of another kind takes no old answers, and none is lost', [kind.doc.answers.b1.in, kind.doc.answers.b1.left], [{}, { q1: ['Age', 'Bo'], q2: ['Do you come?', 'No'], q3: ['What do you eat?', 'Bread: None'] }]);
const back = E.addItem(kind.doc, doc.items.q2, 1, 'q2').doc;
same('if more of it fits later, the same file fills it in', [take(file(good), back).what, take(file(good), back).doc.answers.b1.in], ['changed', { q2: ['o2'] }]);
for (const [what, s] of [['nothing', ''], ['a picture', '\u0089PNG'], ['another file', '{"a":1}'], ['a newer one', file({}, { version: 9 })], ['a bad name', file({}, { id: '../x' })], ['half of one', file(good).slice(0, 60)]]) check(`${what} is refused with a message`, says(() => take(s)).length > 10);
const evil = JSON.parse(file(good)); Object.assign(evil, { at: 'x', title: '<script>', in: { q1: '=cmd()|x\u0000\ud800', q2: ['o1', 'o1', { other: '<img src=x onerror=1>' }, { a: 1 }, 7, null, '__proto__'], q3: { r1: 'c1', zz: ['c1'], r2: [{}] }, constructor: 'x', q9: { deep: [[[]]] } }, asked: { q9: 'x', q8: { title: { a: 1 }, options: [1] } } });
const got = take(JSON.stringify(evil).replace('"in":{', '"in":{"__proto__":{"x":["y"]},'));
same('what isn’t an answer is left out', got.doc.answers.b1, { at: 0, in: { q1: '=cmd()|x\ufffd', q2: ['o1', { other: '<img src=x onerror=1>' }] }, how: 'file', left: { q3: ['What do you eat?', 'something that isn’t there'] } });
check('and the file of the form can still be written and read', words(F.write(F.read(F.write(got.doc)))) === words(F.write(got.doc)));
{ let bad = 0; const s = bytes(file(good)); for (let i = 0; i < 6000; i++) { const b = s.slice(); for (let k = 0; k < 1 + R.int(3); k++) b[R.int(b.length)] = R.maybe(0.5) ? R.one([34, 44, 58, 91, 93, 123, 125, 48]) : R.int(256); try { const d = take(words(b)).doc; F.read(F.write(d)); } catch (e) { if (!/no answers|damaged|newer version/.test(e.message) && bad++ < 3) console.log(e.stack); } } check('6000 damaged files with answers do no harm', !bad, bad); }

// ---- what is sent to somebody
const quiz = E.setItem(E.setForm(first.doc, { quiz: 1, closed: 1, shut: 'secret shut' }), 'q2', { points: 5, right: ['o1'], why: 'secret why' }), sent = JSON.stringify(F.toSend(quiz));
check('it has no answers of others and no right answers', !/Ana|"Bo"|secret|right|points|answers|gone/.test(sent), sent);
check('it has the right answers only if they are shown at the end', /secret why/.test(JSON.stringify(F.toSend(E.setForm(quiz, { show: 1 })))));
const nasty = E.setForm(doc, { title: '</script><script>alert(1)</script>"\'<!--' }), html = await F.pageToSend(nasty, 'x');
check('a text can’t end the script it is in', html.split('</script>').length === 3 && !html.includes('<script>alert') && !/<title>[^<]*<[^/]/.test(html));
check('its rules allow no connection and only its own script', /default-src 'none'; script-src 'sha256-[^']+'; style-src 'sha256-[^']+'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"/.test(html));
check('nothing in it is loaded from anywhere', !/\bsrc="|href="|url\(|@import/.test(html.replace(/<script[^]*?<\/script>/g, '')));

// ---- what is saved always opens again
{
  const many = (n, p) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${p}${i}`, { at: 1, in: { q1: 'x' } }])), q = F.read(bytes(FILE)), full = { ...q, answers: many(100000, 'a') };
  const more = E.addAnswer(full, { q1: 'x' }, 2, 'late');
  check('a full form refuses one more answer and says so', /100,000 answers/.test(F.tooMany(full, more) || ''));
  check('it can still be changed, and answers can be deleted', !F.tooMany(full, E.setForm(full, { title: 'x' })) && !F.tooMany(more, E.removeAnswers(more, ['a1'])) && !F.tooMany({ ...q, answers: many(99999, 'a') }, full));
  same('two halves from two computers open after they meet', Object.keys(F.read(F.merge(F.write(q), F.write({ ...q, answers: many(100000, 'c') }), F.write({ ...q, answers: many(100000, 'b') }))).answers).length, 200000);
  const list = { ...q, items: { ...q.items, q2: { ...q.items.q2, options: Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`o${i}`, { order: 'V', text: `${i}` }])) } } };
  check('the same goes for the options of a question', /2,000 options/.test(F.tooMany(q, list) || '') && Object.keys(F.read(F.write(list)).items.q2.options).length === 2001);
}
t.end();
