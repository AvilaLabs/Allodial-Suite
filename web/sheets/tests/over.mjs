// What lies over the cells: rules for looks against the same rules worked out the plain way, what may be typed, the names of tables in
// formulas, circles that are allowed, small charts, and all of it out to Excel and back. node web/sheets/tests/over.mjs
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../csv.js');
let seed = 3, bad = 0, n = 0;
const R = (k) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 4294967296) * k); }, of = (l) => l[R(l.length)];
const is = (what, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want) && bad++ < 15) console.log(`BAD  ${what}: ${JSON.stringify(got)?.slice(0, 400)}, not ${JSON.stringify(want)?.slice(0, 400)}`); };

function sheet() {
  const b = S.Book.open(S.blank()), s = b.sheets[0], at = (a) => { const m = /^([A-Z]+)(\d+)$/.exec(a); return [m[2] - 1, S.colIndex(m[1])]; };
  const code = (t, r, c) => { const f = b.parse(t.slice(1), s, r, c); if (f.wrong) throw new Error(`${t}: ${f.wrong}`); return S.encode(f, s.id, r, c, b.places); };
  return { b, s,
    set(a, t) { const [r, c] = at(a), x = { t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: t }; if (typeof t === 'string' && t[0] === '=') { x.f = b.parse(t.slice(1), s, r, c); if (x.f.wrong) throw new Error(t + x.f.wrong); x.e = S.encode(x.f, s.id, r, c, b.places); } b.apply([x]); },
    on: (a) => b.rangeOut(s, S.resolve(S.parse(a, 0, 0, () => null).parts[0], 0, 0)), code: (t, a) => code(t, ...at(a)),
    thing: (kind, id, v) => b.apply([{ t: 'prop', s: s.id, what: 'thing', id: [kind, id], v }]),
    val(a) { b.run(); const v = b.read(s, ...at(a)); return S.isErr(v) ? v.code : v; }, text: (a) => '=' + b.formulaText(s.cell(...at(a))).replace(/^=/, ''), ruled: (a) => S.ruled(b, s, ...at(a)) };
}
const there = async (t) => { const n = S.Book.open(await S.readXlsx(new Uint8Array(await (await S.writeXlsx(t.b.bytes(), 'x')).arrayBuffer()))); n.run(); return n; };

// Rules on random numbers and texts.
for (let round = 0; round < 300; round++) {
  const t = sheet(), h = 3 + R(30), v = Array.from({ length: h }, () => (R(6) ? R(20) - 5 : R(2) ? of(['ab', 'Abc', 'zab']) : null)); v.forEach((x, i) => x !== null && t.set(`B${i + 1}`, x));
  const nums = v.filter((x) => typeof x === 'number'), a = R(12) - 4, b = a + R(8), on = [t.on(`B1:B${h}`)], look = { bold: true }, mean = nums.reduce((p, q) => p + q, 0) / nums.length, up = nums.slice().sort((p, q) => p - q), k = 1 + R(4), low = (x) => String(x).toLowerCase();
  const rules = {
    more: [{ type: 'cell', op: '>', a }, (x) => typeof x === 'number' && x > a], between: [{ type: 'cell', op: 'between', a: b, b: a }, (x) => typeof x === 'number' && x >= a && x <= b], outside: [{ type: 'cell', op: 'outside', a, b }, (x) => x !== null && !(typeof x === 'number' && x >= a && x <= b)],
    has: [{ type: 'text', op: 'has', a: 'AB' }, (x) => low(x).includes('ab')], begins: [{ type: 'text', op: 'begins', a: 'ab' }, (x) => low(x).startsWith('ab')],
    top: [{ type: 'top', n: k }, (x) => typeof x === 'number' && x >= up[Math.max(0, up.length - k)]], bottom: [{ type: 'top', op: 'bottom', n: k }, (x) => typeof x === 'number' && x <= up[Math.min(up.length, k) - 1]],
    above: [{ type: 'average' }, (x) => typeof x === 'number' && x > mean], twice: [{ type: 'twice' }, (x) => x !== null && v.filter((y) => low(y) === low(x)).length > 1], once: [{ type: 'twice', op: 'once' }, (x) => x !== null && v.filter((y) => low(y) === low(x)).length === 1],
    blank: [{ type: 'blank' }, (x) => x === null], formula: [{ type: 'formula', f: t.code('=AND(ISNUMBER($B1),$B1>AVERAGE($B$1:$B$' + h + '))', 'B1') }, (x) => typeof x === 'number' && x > mean],
  };
  const [name, [rule, test]] = of(Object.entries(rules)); t.thing('rules', 'x', { on, look, ...rule }); t.b.run();
  is(`${name} ${JSON.stringify(rule)} on ${JSON.stringify(v)}`, v.map((_, i) => !!t.ruled(`B${i + 1}`)), v.map(test));
  const i = R(h); v[i] = 99; t.set(`B${i + 1}`, 99); t.b.run(); // and after a change, from the same place
  if (name === 'more') is('a rule after a change', !!t.ruled(`B${i + 1}`), true);
  if (round % 6 === 0) { const m = await there(t), s = m.sheets[0]; is(`${name} there and back`, v.map((_, j) => !!S.ruled(m, s, j, 1)), v.map((_, j) => !!t.ruled(`B${j + 1}`))); }
}
{ // the first rule counts, and one can end it
  const t = sheet(); t.set('A1', 5);
  t.thing('rules', 'b', { on: [t.on('A1:A9')], order: 1, type: 'cell', op: '>', a: 1, look: { color: '#b3261e' } }); t.thing('rules', 'a', { on: [t.on('A1:A9')], order: 2, type: 'cell', op: '>', a: 2, look: { color: '#11604f', bold: true } }); t.b.run();
  is('order of rules', t.ruled('A1').look, { bold: true, color: '#b3261e' });
  t.thing('rules', 'b', { on: [t.on('A1:A9')], order: 1, type: 'cell', op: '>', a: 1, stop: true, look: { color: '#b3261e' } }); is('a rule that ends it', t.ruled('A1').look, { color: '#b3261e' });
}
{ // tables and their names
  const t = sheet(); [['Item', 'Amount', 'a]b'], ['x', 2, 5], ['y', 3, 6], ['z', 4, 7]].forEach((l, r) => l.forEach((v, c) => t.set('ABC'[c] + (r + 1), v)));
  t.thing('tables', 't', { on: [t.on('A1:C4')], name: 'Sales' });
  t.set('E1', '=SUM(Sales[Amount])'); t.set('D2', '=Sales[@Amount]*2'); t.set('E2', "=SUM(Sales[a']b])"); t.set('E3', '=ROWS(Sales[#All])'); t.set('E4', '=INDEX(Sales[#Headers],1,2)'); t.set('E5', '=SUM(sales[[Amount]:[a\']b]])'); t.set('E6', '="Sales[Amount]"');
  is('values by name', ['E1', 'D2', 'E2', 'E3', 'E4', 'E5', 'E6'].map(t.val), [9, 4, 18, 4, 'Amount', 27, 'Sales[Amount]']);
  is('shown by name', ['E1', 'E2', 'E5'].map(t.text), ['=SUM(Sales[Amount])', "=SUM(Sales[a']b])", "=SUM(Sales[[Amount]:[a']b]])"]);
  t.set('B1', 'Sum'); is('a heading with another name', t.text('E1'), '=SUM(Sales[Sum])');
  is('no such column', S.untabled(t.b, 'SUM(Sales[Nope])', t.s, 0, 9), 'SUM(Sales[Nope])');
  const m = await there(t), s = m.sheets[0]; is('a table there and back', [...s.things.tables.values()].map((x) => [x.name, x.on[0].r2, x.on[0].c2]), [['Sales', 3, 2]]); is('and its formulas', m.formulaText(s.cell(0, 4)).replace(/^=/, ''), 'SUM(Sales[Sum])');
}
{ // what may be typed
  const t = sheet(), ok = (x, v) => S.checked(t.b, t.s, { f: {}, ...x }, 0, 0, v) === null;
  is('list', [ok({ type: 'list', items: ['Yes', 'No', '5'] }, 'yes'), ok({ type: 'list', items: ['Yes', 'No', '5'] }, 5), ok({ type: 'list', items: ['Yes', 'No'] }, 'Maybe'), ok({ type: 'list', items: ['a', 'b'], many: true }, 'a, b')], [true, true, false, true]);
  is('numbers', [ok({ type: 'whole' }, 3), ok({ type: 'whole' }, 3.5), ok({ type: 'number', op: 'between', a: 1, b: 5 }, 5), ok({ type: 'number', op: 'between', a: 1, b: 5 }, 6), ok({ type: 'number' }, 'x')], [true, false, true, false, false]);
  is('texts', [ok({ type: 'text', op: 'mail' }, 'a@b.org'), ok({ type: 'text', op: 'mail' }, 'a@b'), ok({ type: 'length', op: '<=', a: 3 }, 'abcd'), ok({ type: 'text', op: 'pattern', a: '^[A-Z]{2}\\d+$' }, 'AB12'), ok({ type: 'text', op: 'pattern', a: '^[A-Z]{2}\\d+$' }, 'ab')], [true, false, false, true, false]);
  is('nothing is fine unless something has to be there', [ok({ type: 'whole' }, null), ok({ type: 'whole', need: true }, null)], [true, false]);
  t.set('H1', 'red'); t.set('H2', 'blue'); t.set('H3', 'red'); t.thing('checks', 'c', { on: [t.on('A1:A5')], type: 'list', from: t.code('=$H$1:$H$9', 'A1') });
  is('a list from cells', S.choices(t.b, t.s, S.checkAt(t.s, 2, 0), 2, 0).map((x) => x[0]), ['red', 'blue']);
}
{ // circles
  const t = sheet(); t.set('A1', 100); t.set('B1', '=A1+C1'); t.set('C1', '=B1*0.1'); t.set('D1', '=B1*2');
  is('a circle is an error', [t.val('B1'), t.val('D1')], ['#CIRC!', '#CIRC!']);
  t.thing('page', 'p', { loops: 100 }); is('and is worked out if the file asks for it', [t.val('B1'), t.val('C1'), t.val('D1')].map((v) => Math.round(v * 100) / 100), [111.11, 11.11, 222.22]);
  t.set('A1', 200); is('also after a change', Math.round(t.val('D1') * 100) / 100, 444.44);
  t.thing('page', 'p', null); is('and not any more', t.val('B1'), '#CIRC!');
}
{ // everything there and back
  const t = sheet(); for (let i = 1; i < 13; i++) { t.set(`A${i}`, i === 1 ? 'Kind' : of(['a', 'b', 'c'])); t.set(`B${i}`, i === 1 ? 'One' : R(50)); t.set(`C${i}`, i === 1 ? 'Two' : R(50)); }
  const rules = [{ type: 'scale', colours: S.SCALES[2] }, { type: 'bar', colour: '#7ba3e0', only: true }, { type: 'icons', icons: 'quarters', reverse: true }, { type: 'date', op: 'lastweek', look: { fill: '#fdf3c4' } }, { type: 'top', n: 3, percent: true, look: { underline: true } }];
  rules.forEach((x, i) => t.thing('rules', `r${i}`, { on: [t.on('B2:B12'), t.on('C2:C5')], order: i + 1, ...x }));
  t.thing('talks', 'x', { cell: '1,2', by: 'Ann', when: '2026-12-01T10:00:00', text: 'Is it?\nReally <b>', done: true, '+1': ['Bo', '2026-12-01T11:00:00', 'Yes & no'] });
  const charts = [{ type: 'combo', series: { 2: { as: 'line', right: true } } }, { type: 'column', stack: 'share', labels: true }, { type: 'scatter', series: { 2: { trend: 'curve' } } }, { type: 'ring' }, { type: 'area', yTitle: 'How much', min: 0, max: 80 }, { type: 'bar', skip: ['1'] }, { type: 'line', series: { 1: { colour: '#5b3fa0', trend: 'average', over: 4 } } }];
  charts.forEach((x, i) => t.b.apply([{ t: 'prop', s: t.s.id, what: 'chart', id: `c${i}`, v: { range: t.on(x.type === 'scatter' ? 'B1:C12' : 'A1:C12'), at: { x: 500, y: 20 + i * 300, w: 480, h: 280 }, ...x } }]));
  const m = await there(t), s = m.sheets[0], plain = (x) => Object.fromEntries(Object.entries(x).filter(([k]) => !/^(f|src|was|on|order|points|below|range|at|src|heads|first)$/.test(k)));
  is('rules', [...s.things.rules.values()].filter((x) => x.type !== 'date' || x.on[0].c1 === 1).map(plain), rules.map((x) => ({ ...x })).map((x) => Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)))));
  is('comments', S.talks(s).map(([, x, r, c]) => [x.by, x.text, x.done, r, c, S.replies(x).map((y) => [y[1], y[3]])]), [['Ann', 'Is it?\nReally <b>', true, 2, 1, [['Bo', 'Yes & no']]]]);
  const sort = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([p], [q]) => (p < q ? -1 : 1))) : v)));
  const got = [...s.charts.values()].sort((p, q) => p.at.y - q.at.y).map((x) => { const y = sort(plain(x)); if (y.type === 'combo') delete y.series[1]; return y; });
  is('charts', got, charts.map(sort));
}
console.log(`${bad ? 'BAD ' : 'ok  '} ${n} checks, ${bad} wrong`);
process.exit(bad ? 1 : 0);
