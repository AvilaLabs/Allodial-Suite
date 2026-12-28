// Many random edits on two sides. Every typed word is one of a kind, so it's easy to tell whether something got lost.
//   node web/notes/tests/merge.mjs [seed]
import { createRequire } from 'node:module';
const N = createRequire(import.meta.url)('../merge.js'), F = N.format, M = N.merging;
let bad = 0, checks = 0;
const check = (n, ok, extra) => { checks++; if (!ok && bad++ < 12) console.log('BAD ', n, extra === undefined ? '' : JSON.stringify(extra).slice(0, 2500)); };
let seed = Number(process.argv[2]) || 7;
const LONG = Number(process.env.SECONDS_EACH || 15) * 1000;
const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; };
const pick = (l) => l[rnd(l.length)];
const equal = (a, b) => Buffer.compare(a, b) === 0;

// ---- by hand -------------------------------------------------------------------------------------------------------
const L = (id, t, a) => F.row(id, F.shape(a), typeof t === 'string' ? (t ? [F.run(t)] : []) : t.map(([s, l]) => F.run(s, F.look(l))));
const note = (o, ...body) => F.note({ id: 'n', made: 1, at: 1, ...o, body }), board = (...notes) => F.make({ notes });
const both = (b, o, x) => { const [B, O, X] = [b, o, x].map(F.write), one = N.merge(B, O, X), two = N.merge(B, X, O); check('the same either way', equal(one, two)); return F.read(one); };
const show = (d) => d.notes.map((n) => `${n.id}${n.title ? `(${n.title})` : ''}${n.gone ? '-' : ''}:${n.body.map((l) => (l.a.done ? '+' : '') + F.plain(l.runs)).join('/')}`).join('|');
const is = (n, d, ...want) => check(n, want.includes(show(d)), show(d));
const milk = (...l) => board(note({}, ...l)), C = { is: 'check' }, T = { is: 'check', done: 1 };
is('two words', both(milk(L('a', 'The cat sat')), milk(L('a', 'The black cat sat')), milk(L('a', 'The cat sat down'))), 'n:The black cat sat down');
is('ticked and another one added', both(milk(L('a', 'Milk', C), L('b', 'Bread', C)), milk(L('a', 'Milk', T), L('b', 'Bread', C)), milk(L('a', 'Milk', C), L('b', 'Bread', C), L('c', 'Eggs', C))), 'n:+Milk/Bread/Eggs');
is('ticked and written in', both(milk(L('a', 'Milk', C)), milk(L('a', 'Milk', T)), milk(L('a', 'Oat Milk', C))), 'n:+Oat Milk');
is('moved and written in', both(milk(L('a', 'one', C), L('b', 'two', C), L('c', 'three', C)), milk(L('b', 'two', C), L('c', 'three', C), L('a', 'one', C)), milk(L('a', 'one more', C), L('b', 'two', C), L('c', 'three', C))), 'n:two/three/one more');
is('an item deleted and written in', both(milk(L('a', 'one', C), L('b', 'two', C)), milk(L('a', 'one', C)), milk(L('a', 'one', C), L('b', 'two more', C))), 'n:one/two more');
is('an item deleted', both(milk(L('a', 'one', C), L('b', 'two', C)), milk(L('a', 'one', C)), milk(L('a', 'one', T), L('b', 'two', C))), 'n:+one');
is('split and typed after it', both(milk(L('a', 'one two three')), milk(L('a', 'one '), L('z', 'two three')), milk(L('a', 'one two three four'))), 'n:one /two three four');
is('a title on both sides', both(board(note({ title: 'Trip' })), board(note({ title: 'Trip to Rome' })), board(note({ title: 'Long Trip' }))), 'n(Long Trip to Rome):');
is('thrown away and edited', both(milk(L('a', 'one')), board(note({ gone: 5 }, L('a', 'one'))), milk(L('a', 'one two'))), 'n:one two');
is('thrown away and left alone', both(board(note({}, L('a', 'one')), F.note({ id: 'm' })), board(note({ gone: 5 }, L('a', 'one')), F.note({ id: 'm' })), board(note({}, L('a', 'one')), F.note({ id: 'm', title: 'x' }))), 'n-:one|m(x):');
is('deleted for good and edited', both(board(note({}, L('a', 'one')), F.note({ id: 'm' })), board(F.note({ id: 'm' })), board(note({}, L('a', 'one two')), F.note({ id: 'm' }))), 'n:one two|m:');
is('deleted for good and brought back', both(board(note({ gone: 5 }, L('a', 'one')), F.note({ id: 'm' })), board(F.note({ id: 'm' })), board(note({}, L('a', 'one')), F.note({ id: 'm' }))), 'n:one|m:');
is('thrown away on both', both(milk(L('a', 'one')), board(note({ gone: 5 }, L('a', 'one'))), board(note({ gone: 6 }, L('a', 'one')))), 'n-:one');
is('a note moved and another edited', both(board(...['a', 'b', 'c'].map((id) => F.note({ id }))), board(...['c', 'a', 'b'].map((id) => F.note({ id }))), board(F.note({ id: 'a', title: 'A' }), ...['b', 'c'].map((id) => F.note({ id })))), 'c:|a(A):|b:');
{
  const labels = (...l) => new Map(l), m = both({ ...milk(L('a', 'x')), labels: labels(['l1', 'Home'], ['l2', 'Work']) }, { ...board(note({ labels: ['l1'], color: 'sand' }, L('a', 'x'))), labels: labels(['l1', 'Home'], ['l2', 'Work'], ['l3', 'New']) }, { ...board(note({ labels: ['l2'], pin: 1 }, L('a', 'x'))), labels: labels(['l1', 'House'], ['l2', 'Work']) }), n = m.notes[0];
  check('labels, a colour and a pin', JSON.stringify([n.labels, n.color, n.pin, [...m.labels]]) === '[["l1","l2"],"sand",1,[["l1","House"],["l2","Work"],["l3","New"]]]', [n, [...m.labels]]);
  const k = both({ ...board(note({ labels: ['l1'] })), labels: labels(['l1', 'Home']) }, { ...board(note({})), labels: labels() }, { ...board(note({ labels: ['l1'] }), F.note({ id: 'm', labels: ['l1'] })), labels: labels(['l1', 'Home']) });
  check('a deleted label that got a new note', k.labels.get('l1') === 'Home' && !k.notes[0].labels.length && k.notes[1].labels[0] === 'l1', k.notes);
  const d = (...strokes) => board(note({ media: [{ draw: 'd', w: 100, h: 100, strokes }] })), z = both(d('ink 4 1 1 2 2', 'red 4 1 1 2 2'), d('red 4 1 1 2 2', 'blue 4 5 5 1 1'), d('ink 4 1 1 2 2', 'red 4 1 1 2 2', 'green 4 9 9 1 1')).notes[0].media[0].strokes;
  check('strokes of a drawing', z.length === 3 && !z.includes('ink 4 1 1 2 2'), z);
  const w = both(milk(L('a', 'the cat sat')), milk(L('a', [['the ', {}], ['cat', { b: 1 }], [' sat', {}]])), milk(L('a', [['the ', {}], ['cat', { i: 1 }], [' sat', {}]], { is: 'h1' }))).notes[0].body[0];
  check('two looks on one word', JSON.stringify(w.runs[1].a) === '{"b":1,"i":1}' && w.a.is === 'h1', w);
}
is('new in both', both(milk(L('a', 'one')), milk(L('a', 'one'), L('z', 'new words')), milk(L('a', 'one'), L('z', 'new words typed'))), 'n:one/new words typed');
is('a note new in both', both(board(), milk(L('a', 'one'), L('b', 'mine')), milk(L('a', 'one'), L('c', 'yours'))), 'n:one/mine/yours', 'n:one/yours/mine');
{ // What Drive takes for the version both come from isn't always it.
  const v = (words, seen) => F.write({ ...milk(L('p', 'Start.' + words)), seen }), old = [v('', {}), v(' a1', { a: 1 }), v(' b1', { b: 1 }), v(' a1 b1', { a: 1, b: 1 })];
  const words = (b, o, x) => { const [one, two] = [N.merge(b, o, x, old), N.merge(b, x, o, old)]; check('the same either way with older ones', equal(one, two)); return F.plain(F.read(one).notes[0].body[0].runs).replace('Start. ', '').split(' ').sort().join(); };
  const a2 = v(' a1 b1 a2', { a: 2, b: 1 }), b2 = v(' a1 b1 b2', { a: 1, b: 2 }), late = v(' b1 b2', { b: 2 });
  check('what both have is not new twice', words(old[0], a2, b2) === 'a1,a2,b1,b2', words(old[0], a2, b2));
  check('what one has not seen is not deleted', words(old[3], a2, late) === 'a1,a2,b1,b2', words(old[3], a2, late));
  check('who has everything stays', words(old[0], a2, old[3]) === 'a1,a2,b1');
  check('it asks for older ones only if it needs them', N.merge.wants(old[0], a2, b2) && N.merge.wants(old[3], a2, late) && !N.merge.wants(old[3], a2, b2) && !N.merge.wants(old[0], a2, old[3]));
}

// ---- at random ------------------------------------------------------------------------------------------------------------
const fresh = (side) => { let w = side; for (let i = 0; i < 9; i++) w += String.fromCharCode(97 + rnd(26)); return w + (side === 'B' ? 'Q' : 'Z'); };
const SMALL = ['the', 'a', 'of', 'and', 'cat', 'milk', 'house', 'garden', 'it', 'was'];
const line = (id = F.lineId()) => L(id, Array.from({ length: 1 + rnd(7) }, () => (rnd(3) ? pick(SMALL) : fresh('B'))).join(' '), pick([{}, C, C, T, { is: 'bullet', in: 1 }, { is: 'h1' }]));
const some = () => F.make({ labels: new Map([['l1', 'Home'], ['l2', 'Work']]), notes: Array.from({ length: 1 + rnd(5) }, (_, i) => F.note({ id: 'n' + i, title: rnd(2) ? `${fresh('B')} ${pick(SMALL)}` : '', body: Array.from({ length: rnd(6) }, () => line()), labels: rnd(3) ? [] : ['l1'], made: 1, at: 1, gone: rnd(6) ? undefined : 9 })) });
/** Some edits by one side: the new board, what was typed and in which note. */
function edit(d, side, n) {
  let { notes, labels } = d; const typed = [], w = () => { const x = fresh(side); return x; };
  for (let e = 0; e < n; e++) {
    const i = rnd(Math.max(1, notes.length)), q = notes[i], what = rnd(20);
    const set = (o, word) => { if (word) typed.push([word, q.id]); notes = notes.map((x, k) => (k === i ? { ...x, ...o, at: 1 + rnd(1000) } : x)); };
    if (!q || what === 0) { const x = w(), id = F.newId(); typed.push([x, id]); notes = [F.note({ id, title: x, made: 5, at: 5, body: [line()] }), ...notes]; continue; }
    if (what === 1) { notes = notes.filter((x) => x !== q); continue; }
    if (what === 2) { const l = notes.filter((x) => x !== q), to = rnd(l.length + 1); notes = [...l.slice(0, to), q, ...l.slice(to)]; continue; }
    if (what === 3) { set({ gone: q.gone ? undefined : 7 }); continue; }
    if (what === 4) { set(pick([{ pin: 1 }, { pin: undefined }, { away: 1 }, { color: pick(F.COLOURS) }, { remind: { at: `2027-01-0${1 + rnd(9)}T09:00` } }])); continue; }
    if (what === 5) { set({ labels: F.some(rnd(2) ? [...q.labels, pick(['l1', 'l2'])] : [], labels) }); continue; }
    if (what === 6) { const x = w(); set({ title: rnd(2) ? `${q.title} ${x}`.trim() : `${x} ${q.title}`.trim() }, x); continue; }
    const at = rnd(Math.max(1, q.body.length)), l = q.body[at], put = (...b) => [...q.body.slice(0, at), ...b, ...q.body.slice(at + 1)];
    if (!l || what === 7) { const x = w(); set({ body: [...q.body.slice(0, at), L(F.lineId(), x, C), ...q.body.slice(at)] }, x); continue; }
    const long = F.length(l.runs), p = rnd(long + 1), to = Math.min(long, p + rnd(8));
    if (what < 12) { const x = w(); set({ body: put(F.row(l.id, l.a, F.join(F.slice(l.runs, 0, p), [F.run(rnd(3) ? x : ` ${x} `)], F.slice(l.runs, p)))) }, x); }
    else if (what === 12) set({ body: put(F.row(l.id, l.a, F.join(F.slice(l.runs, 0, p), F.slice(l.runs, to)))) });
    else if (what === 13) set({ body: put(F.row(l.id, l.a, F.slice(l.runs, 0, p)), F.row(F.lineId(), l.a, F.slice(l.runs, p))) });
    else if (what === 14 && q.body[at + 1]) set({ body: [...q.body.slice(0, at), F.row(l.id, l.a, F.join(l.runs, q.body[at + 1].runs)), ...q.body.slice(at + 2)] });
    else if (what === 15) set({ body: q.body.filter((x) => x !== l) });
    else if (what === 16) { const r = q.body.filter((x) => x !== l), k = rnd(r.length + 1); set({ body: [...r.slice(0, k), l, ...r.slice(k)] }); }
    else if (what === 17) set({ body: put(F.row(l.id, F.shape({ ...l.a, done: !l.a.done }), l.runs)) });
    else if (what === 18) set({ body: put(F.row(l.id, l.a, F.join(F.slice(l.runs, 0, p), F.slice(l.runs, p, to).map((r) => F.run(r.t, F.look({ ...r.a, [pick(['b', 'i', 'u'])]: 1 }))), F.slice(l.runs, to)))) });
    else if (!rnd(4)) { labels = new Map(labels); labels.delete('l1'); notes = notes.map((x) => (x.labels.includes('l1') ? { ...x, labels: F.some(x.labels.filter((k) => k !== 'l1')) } : x)); }
  }
  return { board: { ...d, notes, labels }, typed };
}
const all = (d) => d.notes.map((n) => F.factsOf(n).text).join('\n'), of = (d, id) => { const n = d.notes.find((x) => x.id === id); return n ? F.factsOf(n).text : ''; };
// If "Z" is deleted and "abcZ" is typed right next to it, nobody can tell which Z is the old one. So the first and last letter
// of a word don't count here.
const t0 = performance.now(), count = (s, w) => s.split(w.slice(1, -1)).length - 1;
let runs = 0, kept = 0, twice = 0, stayed = 0;
while (performance.now() - t0 < LONG) {
  const b = some(), o = edit(b, 'L', 1 + rnd(7)), x = edit(b, 'R', 1 + rnd(7)), [B, O, X] = [b, o.board, x.board].map(F.write);
  runs++;
  check('writing and reading again gives the same bytes', equal(F.write(F.read(O)), O));
  let m;
  try { m = N.merge(B, O, X); } catch (e) { check('no error ' + e.stack, false, [b.notes, o.board.notes, x.board.notes]); continue; }
  const R = F.read(m), text = all(R), to = all(o.board), tx = all(x.board), story = () => [show(b), show(o.board), show(x.board), show(R)];
  check('symmetric', equal(m, N.merge(B, X, O)), story());
  check('the result is written plainly', equal(F.write(R), m), story());
  check('merge(base, one, base) is one', equal(N.merge(B, O, B), O) && equal(N.merge(B, B, O), O) && equal(N.merge(B, O, O), O));
  const here = new Set(R.notes.map((n) => n.id)), base = new Map(b.notes.map((n) => [n.id, n]));
  check('no note twice', here.size === R.notes.length);
  for (const [side, other] of [[o, x], [x, o]]) for (const [w, id] of side.typed) {
    if (!of(side.board, id).includes(w)) continue;
    if (base.get(id)?.gone && !other.board.notes.some((n) => n.id === id) && side.board.notes.find((n) => n.id === id).gone) continue; // it was in the trash on both
    check('what was typed is there once, in its note', count(text, w) === 1 && count(of(R, id), w) === 1, [w, id, ...story()]);
    const [p, q, r] = [b, other.board, R].map((d) => d.notes.find((n) => n.id === id));
    if (p && !p.gone && (!q || q.gone) && !side.board.notes.find((n) => n.id === id).gone) { check('deleted here and edited there stays', r && !r.gone, [id, ...story()]); stayed++; }
  }
  for (const w of new Set(all(b).match(/B[a-z]+Q/g) || [])) if (to.includes(w) && tx.includes(w)) { check('an old word that both kept is still there', count(text, w) > 0, [w, ...story()]); kept++; if (count(text, w) > 1) twice++; }
  for (const id of new Set([...base.keys()])) { const [q, r] = [o, x].map((s) => s.board.notes.find((n) => n.id === id)); if (q && r) check('a note that both have is there', here.has(id), [id, ...story()]); }
  // A third version on top of a merge.
  const y = edit(R, 'T', 1 + rnd(4)), z = edit(F.read(X), 'F', 1 + rnd(4)), again = all(F.read(N.merge(X, F.write(y.board), F.write(z.board))));
  for (const s of [y, z]) for (const [w, id] of s.typed) { const n = s.board.notes.find((n) => n.id === id); if (n && !n.gone && F.factsOf(n).text.includes(w)) check('merged again, typed is there', count(again, w) === 1, [w, show(x.board), show(y.board), show(z.board)]); }
}
// ---- a large board --------------------------------------------------------------------------------------------------------
{
  const b = F.make({ notes: Array.from({ length: 2000 }, (_, i) => F.note({ id: 'q' + i, title: `${pick(SMALL)} ${i}`, made: 1, at: 1, body: Array.from({ length: 8 }, () => line()) })) }), o = edit(b, 'L', 300), x = edit(b, 'R', 300), [B, O, X] = [b, o.board, x.board].map(F.write);
  const t = performance.now(), m = N.merge(B, O, X), t1 = performance.now(); F.read(B); const t2 = performance.now(); F.write(o.board);
  console.log(`     2000 notes, ${(B.length / 1e6).toFixed(2)} MB: merge ${(t1 - t).toFixed(0)} ms, read ${(t2 - t1).toFixed(0)} ms, write ${(performance.now() - t2).toFixed(0)} ms`);
  check('nothing lost in a large one', [o, x].every((s) => s.typed.every(([w, id]) => !of(s.board, id).includes(w) || s.board.notes.find((n) => n.id === id).gone || all(F.read(m)).includes(w))));
}
console.log(`== merge: ${bad} bad of ${checks} checks, ${runs} random boards, ${stayed} edits in deleted notes, ${twice} of ${kept} old words twice`);
process.exit(bad ? 1 : 0);
