// What is asked of an answer, the way through a form, points, what the results come to, and the tables that go out.
import { createRequire } from 'node:module';
import { F, E, random, answerTo, words, tester } from './lib.mjs';
const t = tester('answers'), { check, same } = t, S = F.sums;
const says = (item, v) => F.problem({ order: 'V', title: 'x', ...item }, v);

// ---- what is typed
const numbers = [['12', 12], ['-3.5', -3.5], ['3,5', 3.5], ['1 234', 1234], ['1,234.50', 1234.5], ['1.234,50', 1234.5], ['1,234,567', 1234567], ['+7', 7], ['0,125', 0.125], ['−4', -4], ['.5', 0.5], ['0', 0]];
same('numbers as people write them', numbers.map(([s]) => F.readNumber(s).value), numbers.map(([, n]) => n));
check('1,234 isn’t guessed', /1234 or 1\.234/.test(F.readNumber('1,234').wrong), F.readNumber('1,234'));
check('and what isn’t a number says so', ['', 'abc', '1e5', '1..2', '--1', '1,2,3', '12a', 'Infinity', '9'.repeat(30)].every((s) => F.readNumber(s).wrong));
const cases = [
  [{ kind: 'short' }, undefined, ''], [{ kind: 'short', need: 1 }, undefined, 'Write something here.'], [{ kind: 'choice', need: 1 }, undefined, 'Choose one of these.'],
  [{ kind: 'email' }, 'ana@example.org', ''], [{ kind: 'email' }, 'ana@example', 'Write an email address, such as ana@example.org.'], [{ kind: 'email' }, 'a b@example.org', 'Write an email address, such as ana@example.org.'],
  [{ kind: 'number', whole: 1 }, 2.5, 'Write a whole number, such as 12.'], [{ kind: 'number', check: { how: 'range', min: 1, max: 10 } }, 11, 'Write a number from 1 to 10.'], [{ kind: 'number', check: { how: 'range', min: 0 } }, -1, 'Write a number of at least 0.'], [{ kind: 'number', check: { how: 'range', max: 0 } }, 0, ''],
  [{ kind: 'short', check: { how: 'length', min: 3 } }, 'ab', 'Write at least 3 characters. It has 2 now.'], [{ kind: 'long', check: { how: 'length', max: 3 } }, '👩‍🌾', ''], [{ kind: 'long', check: { how: 'length', max: 1 } }, 'ab', 'Write at most 1 character. It has 2 now.'],
  [{ kind: 'short', check: { how: 'shape', text: 'AB-1234' } }, 'xy-0001', ''], [{ kind: 'short', check: { how: 'shape', text: 'AB-1234' } }, 'x1-0001', 'Write it like AB-1234.'], [{ kind: 'short', check: { how: 'digits' } }, '007', ''], [{ kind: 'short', check: { how: 'digits' } }, '7a', 'Write only digits, such as 1234.'],
  [{ kind: 'short', check: { how: 'letters' } }, 'Zoë O’Hara-Łuk', ''], [{ kind: 'short', check: { how: 'phone' } }, '+49 (0)30 123-456', ''], [{ kind: 'short', check: { how: 'phone' } }, '12', 'Write a phone number, such as +1 555 010 0199.'], [{ kind: 'short', check: { how: 'web' } }, 'example.org/a?b', ''], [{ kind: 'short', check: { how: 'web' } }, 'javascript:alert(1)', 'Write a web address, such as example.org.'],
  [{ kind: 'short', check: { how: 'has', text: 'Oak' } }, 'the oak', ''], [{ kind: 'short', check: { how: 'lacks', text: 'oak' } }, 'the Oak', 'Write it without “oak”.'], [{ kind: 'short', check: { how: 'starts', text: 'a', say: 'Begin with an a.' } }, 'b', 'Begin with an a.'],
  [{ kind: 'choices', check: { how: 'count', min: 2, max: 2 } }, ['a'], 'Choose at least 2. You have 1 now.'], [{ kind: 'choices', check: { how: 'count', max: 1 } }, ['a', 'b'], 'Choose at most 1. You have 2 now.'],
  [{ kind: 'date', check: { how: 'dates', min: '2027-01-01' } }, '2026-12-31', 'Choose 1 January 2027 or later.'], [{ kind: 'date', check: { how: 'dates', min: '2027-01-01', max: '2027-02-01' } }, '2027-01-15', ''], [{ kind: 'time', check: { how: 'times', min: '09:00', max: '17:00' } }, '08:59', 'Choose a time from 09:00 to 17:00.'],
  [{ kind: 'grid', need: 1, rows: { a: { order: 'V', text: 'Bread' }, b: { order: 'W' } }, cols: { c: { order: 'V' } } }, { b: ['c'] }, 'Choose something in each row. “Bread” is still open.'], [{ kind: 'grid', once: 1, rows: { a: { order: 'V' }, b: { order: 'W' } }, cols: { c: { order: 'V', text: 'First' } } }, { a: ['c'], b: ['c'] }, 'Choose each column only once. “First” is there more than once.'],
  [{ kind: 'date', check: { how: 'length', min: 5 } }, '2026-12-31', ''],
];
let wrong = 0; for (const [o, v, want] of cases) if (says(o, v) !== want) { wrong++; console.log('BAD ', JSON.stringify([o, v, says(o, v), want])); }
check(`${cases.length} answers and what is said about them`, !wrong);
check('no such day', !F.isDate('2026-02-30') && F.isDate('2028-02-29') && !F.isTime('24:00'));

// ---- the way through
const opt = (l) => Object.fromEntries(l.map(([k, text, go], i) => [k, { order: 'VWXYZ'[i], text, ...(go && { go }) }]));
const doc = { ...F.make(), form: { title: 'T' }, items: {
  q1: { kind: 'choice', order: 'A', title: 'Do you come?', options: opt([['y', 'Yes'], ['n', 'No', 's3'], ['m', 'Maybe', 'end'], ['g', 'Ghost', 'nowhere']]) }, s2: { kind: 'section', order: 'B', next: 'end' }, q2: { kind: 'short', order: 'C', title: 'Food' }, s3: { kind: 'section', order: 'D', next: 's2' }, q3: { kind: 'short', order: 'E', title: 'Why not' } } };
const all = F.parts(doc), path = (v) => F.way(all, v);
same('the way depends on the answer', [{}, { q1: ['y'] }, { q1: ['n'] }, { q1: ['m'] }, { q1: ['g'] }].map(path), [[0, 1], [0, 1], [0, 2, 1], [0], [0, 1]]);
same('a circle ends', F.way(F.parts({ ...doc, items: { ...doc.items, s2: { ...doc.items.s2, next: 's3' } } }), { q1: ['n'] }), [0, 2, 1]);

// ---- points
const quiz = { ...F.make(), form: { quiz: 1 }, items: { a: { kind: 'choice', order: 'A', points: 2, right: ['x'], options: opt([['x', 'X'], ['y', 'Y']]) }, b: { kind: 'choices', order: 'B', points: 3, right: ['x', 'y'], options: opt([['x', 'X'], ['y', 'Y'], ['z', 'Z']]) }, c: { kind: 'short', order: 'C', points: 1, right: ['Berlin', 'Berlin, Germany'] }, d: { kind: 'number', order: 'D', points: 0.5, right: [4] }, e: { kind: 'short', order: 'E' } } };
same('points', [{}, { a: ['x'], b: ['y', 'x'], c: ' berlin ', d: 4 }, { a: ['y'], b: ['x', 'y', 'z'], c: 'Bern', d: 5 }, { b: ['x'] }].map((v) => F.score(quiz, v)), [{ got: 0, of: 6.5 }, { got: 6.5, of: 6.5 }, { got: 0, of: 6.5 }, { got: 0, of: 6.5 }]);

// ---- counting, against a count made in another way
const R = random(5); let n = 0; const word = () => R.one(['red', 'green', ' green', 'blue', '=1+1']);
let d = F.make(); const ids = {};
for (const k of ['short', 'number', 'choice', 'choices', 'dropdown', 'scale', 'rating', 'grid', 'date', 'time']) { const f = E.fresh(k); if (f.options) f.options = opt([['a', 'A'], ['b', 'B'], ['c', 'C']]); if (k === 'choices') f.other = 1; const r = E.addItem(d, { ...f, title: k }, 99); d = r.doc; ids[k] = r.id; }
for (let i = 0; i < 300; i++) { const v = {}; for (const [k, o] of F.listed(d.items)) if (R.maybe(0.7)) { const x = answerTo(R, o, word); if (x !== undefined && (typeof x !== 'object' || Object.keys(x).length)) v[k] = x; if (o.kind === 'choices' && R.maybe(0.2)) v[k] = [...(v[k] || []), { other: word() }]; } d = E.addAnswer(d, v, 1e12 + i); }
const A = Object.values(d.answers), count = (q, f) => A.filter((a) => a.in[q] !== undefined && f(a.in[q])).length;
for (const k of ['choice', 'choices', 'dropdown']) { const s = S.sum(d, ids[k]); n++; check(`${k}: each bar is the number of people who chose it`, s.n === count(ids[k], () => true) && s.bars.every((b) => b.n === count(ids[k], (v) => (b.other ? v.some((x) => x.other) : v.includes(b.id)))) && (k === 'choices' || s.bars.reduce((p, b) => p + b.n, 0) === s.n), s); }
for (const k of ['scale', 'rating', 'number']) { const s = S.sum(d, ids[k]); check(`${k}: the bars have everybody once, also the empty ones`, s.bars.reduce((p, b) => p + b.n, 0) === s.n && (k === 'number' || s.bars.length === 5), s.bars); }
{ const s = S.sum(d, ids.grid), rows = F.listed(d.items[ids.grid].rows), cols = F.listed(d.items[ids.grid].cols); check('grid', s.rows.every((r, i) => r.cells.every((c, j) => c === count(ids.grid, (v) => v[rows[i][0]]?.includes(cols[j][0]))))); }
{ const s = S.sum(d, ids.short); check('the same text is there once with how often it came', s.texts.length === 4 && s.texts.reduce((p, x) => p + x.n, 0) === s.n, s.texts.map((x) => [x.text, x.n])); }
same('steps are equal and none is left out', S.spread([1, 2, 2, 5]).map((b) => b.n), [1, 2, 0, 0, 1]);
same('large numbers', S.spread([0, 99, 100, 1000]).map((b) => [b.name, b.n]), [['0 to 99', 2], ['100 to 199', 1], ...[2, 3, 4, 5, 6, 7, 8, 9].map((i) => [`${i}00 to ${i}99`, 0]), ['1000 to 1099', 1]]);
{ let bad = 0; for (let i = 0; i < 500; i++) { const l = Array.from({ length: 1 + R.int(40) }, () => R.maybe(0.5) ? R.int(5000) - 2500 : Math.round(R.next() * 1e4) / 1e3 - 5), b = S.spread(l); if (b.reduce((p, x) => p + x.n, 0) !== l.length || b.length > 14) bad++; } check('500 lists of numbers, everybody in one bar', !bad, bad); }
{ const s = S.sum(E.changeKind(d, ids.scale, 'rating').doc, ids.scale); check('a scale that became stars keeps its answers', s.n && !s.odd); const c = E.changeKind(d, ids.choice, 'short'); check('a choice that became a text is a new question, and the old one is still in the results', c.id !== ids.choice && S.questions(c.doc).some(([q, o]) => q === ids.choice && o.gone) && S.sum(c.doc, ids.choice).n === S.sum(d, ids.choice).n); }

// ---- tables
let g = E.addItem(F.make(), { kind: 'short', title: '=HYPERLINK("http://x","y")' }, 0, 'q').doc; g = E.addItem(g, { kind: 'number', title: 'Number' }, 1, 'm').doc; g = E.addItem(g, { kind: 'date', title: 'Day' }, 2, 'k').doc;
const bad = ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '  =1+1', '=cmd|"/c calc"!A1', 'a "quoted", text\nin two lines', '\uff1d1+1', 'plain', '007', '1e5']; bad.forEach((s, i) => { g = E.addAnswer(g, { q: s, m: -i, k: '2026-12-28' }, 1.7e12 + i * 1000, `a${i}`); });
const csv = S.csv(g), Sh = createRequire(import.meta.url)('../../sheets/csv.js'), rows = Sh.csvCells(csv, ',');
check('a text can’t become a formula in another program', rows.length === 13 + 0 && rows.every((r) => r.every((c) => !/^\s*[=+@\uff1d]/.test(c) && !(/^\s*-/.test(c) && isNaN(c)))) && rows[8][1] === bad[7] && rows[1][2] === '0' && rows[3][2] === '-2', rows);
globalThis.Sheets = Sh;
const blob = await F.exports.alsheet(F.write(g), 'Answers'), book = Sh.Book.open(new Uint8Array(await blob.arrayBuffer())); book.run();
const sheet = book.sheets[0], at = (r, c) => sheet.cell(r, c);
check('in Sheets every text is the text that was typed, and not a formula', bad.every((s, i) => at(i + 1, 1).val === s && !at(i + 1, 1).f) && !at(0, 1).f, bad.map((s, i) => [s, at(i + 1, 1).val]));
check('numbers are numbers and days are days', at(3, 2).val === -2 && Sh.shownText(sheet, 1, 3) === '2026-12-28' && typeof at(1, 0).val === 'number', [at(3, 2).val, Sh.shownText(sheet, 1, 3)]);
delete globalThis.Sheets; check('without Sheets there is only the text', await F.exports.alsheet(F.write(g), 'x') === null && words(new Uint8Array(await (await F.exports.csv(F.write(g))).arrayBuffer())).includes('"\'=HYPERLINK(""http://x"",""y"")"'));

// ---- a large one
{ let b = d; const t0 = performance.now(); const answers = {}; for (let i = 0; i < 5000; i++) answers[`p${i}`] = A[i % A.length]; b = { ...d, answers }; const w = F.write(b), t1 = performance.now(), r = F.read(w), t2 = performance.now(); for (const [q] of S.questions(r)) S.sum(r, q); const t3 = performance.now(); F.merge(w, F.write(E.addAnswer(b, {}, 1)), F.write(E.setForm(b, { title: 'y' }))); const t4 = performance.now(); console.log(`     5000 answers, ${(w.length / 1e6).toFixed(1)} MB: written ${(t1 - t0).toFixed()} ms, read ${(t2 - t1).toFixed()}, counted ${(t3 - t2).toFixed()}, merged ${(t4 - t3).toFixed()}`); check('5000 answers are quick', t4 - t0 < 6000); }
void n; t.end();
