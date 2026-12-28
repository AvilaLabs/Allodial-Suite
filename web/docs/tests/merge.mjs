// Many random edits on two sides. Every typed word is one of a kind, so it's easy to tell whether something got lost.
import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../merge.js'), F = D.format, { docs, common, weave, letters } = D.merging;
let bad = 0, checks = 0;
const check = (n, ok, extra) => { checks++; if (!ok && bad++ < 12) console.log('BAD ', n, extra === undefined ? '' : JSON.stringify(extra).slice(0, 2500)); };
let seed = Number(process.argv[2]) || 7;
const LONG = Number(process.env.SECONDS_EACH || 12) * 1000;
const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; };
const pick = (l) => l[rnd(l.length)];
const text = (d) => F.textOf(d);

// The longest common row, against the slow way.
for (let t = 0; t < 400; t++) {
  const a = Array.from({ length: rnd(12) }, () => rnd(3)), b = Array.from({ length: rnd(12) }, () => rnd(3)), L = a.map(() => 0);
  const T = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) T[i][j] = a[i] === b[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const p = common(a, b, 100);
  check('common', p.length === T[0][0] && p.every(([i, j], n) => a[i] === b[j] && (!n || (i > p[n - 1][0] && j > p[n - 1][1]))), [a, b, p]);
}
check('letters', letters('a👩‍👩‍👧e\u0301🇩🇪🇫🇷👍🏽').length === 6, letters('a👩‍👩‍👧e\u0301🇩🇪🇫🇷👍🏽'));

// ---- by hand -------------------------------------------------------------------------------------------------------
const P = (id, t, a) => F.para(id, F.shape(a), typeof t === 'string' ? (t ? [F.run(t)] : []) : t.map(([s, l]) => F.run(s, F.look(l))));
const doc = (...b) => F.make({ blocks: b });
const both = (b, o, x) => { const [B, O, X] = [b, o, x].map(F.write), one = D.merge(B, O, X), two = D.merge(B, X, O); check('the same either way', Buffer.compare(one, two) === 0); return F.read(one); };
const show = (d) => d.blocks.map((b) => (b.kind === 'p' ? `${b.id}:${F.plain(b.runs)}` : b.kind + JSON.stringify(b.rows?.map((r) => [r.id, ...r.cells.map((c) => c.map((p) => F.plain(p.runs)).join('/'))])))).join('|');
const is = (n, d, ...want) => check(n, want.includes(show(d)), show(d));
is('two words', both(doc(P('a', 'The cat sat')), doc(P('a', 'The black cat sat')), doc(P('a', 'The cat sat down'))), 'a:The black cat sat down');
is('two letters in one word', both(doc(P('a', 'abcdef')), doc(P('a', 'abXcdef')), doc(P('a', 'abcdeYf'))), 'a:abXcdeYf');
is('the same change twice', both(doc(P('a', 'teh cat')), doc(P('a', 'the cat')), doc(P('a', 'the cat'), P('b', 'x'))), 'a:the cat|b:x');
is('split and typed after it', both(doc(P('a', 'one two three')), doc(P('a', 'one '), P('n', 'two three')), doc(P('a', 'one two three four'))), 'a:one |n:two three four');
is('joined and typed in it', both(doc(P('a', 'one'), P('b', 'two')), doc(P('a', 'onetwo')), doc(P('a', 'one'), P('b', 'two more'))), 'a:onetwo more');
is('deleted and written in', both(doc(P('a', 'one'), P('b', 'two'), P('c', 'three')), doc(P('a', 'one'), P('c', 'three')), doc(P('a', 'one'), P('b', 'two more'), P('c', 'three'))), 'a:one|b:two more|c:three');
is('moved and written in', both(doc(P('a', 'one'), P('b', 'two'), P('c', 'three')), doc(P('b', 'two'), P('c', 'three'), P('a', 'one')), doc(P('a', 'one more'), P('b', 'two'), P('c', 'three'))), 'b:two|c:three|a:one more');
is('typed at the end, new paragraph after', both(doc(P('a', 'one'), P('c', 'three')), doc(P('a', 'one more'), P('c', 'three')), doc(P('a', 'one'), P('b', 'two'), P('c', 'three'))), 'a:one more|b:two|c:three');
is('two new paragraphs', both(doc(P('a', 'one')), doc(P('a', 'one'), P('b', 'two')), doc(P('a', 'one'), P('c', 'three'))), 'a:one|b:two|c:three', 'a:one|c:three|b:two');
is('a word replaced twice', both(doc(P('a', 'a cat here')), doc(P('a', 'a dog here')), doc(P('a', 'a horse here'))), 'a:a dog horse here', 'a:a horse dog here');
is('Chinese', both(doc(P('a', '今天天气很好')), doc(P('a', '今天的天气很好')), doc(P('a', '今天天气非常好'))), 'a:今天的天气非常好');
{
  const m = both(doc(P('a', 'the cat sat')), doc(P('a', [['the ', {}], ['cat', { b: 1 }], [' sat', {}]])), doc(P('a', [['the ', {}], ['cat', { i: 1 }], [' sat', {}]], { style: 'h1' })));
  check('two looks on one word', JSON.stringify(m.blocks[0].runs[1].a) === '{"b":1,"i":1}' && m.blocks[0].a.style === 'h1', m.blocks);
  const n = both(doc(P('a', 'the old cat sat')), doc(P('a', [['the old cat sat', { b: 1 }]])), doc(P('a', 'the old gray cat sat')));
  check('typed into what got bold', n.blocks[0].runs.length === 1 && n.blocks[0].runs[0].a.b === 1, n.blocks);
}
{
  const T = (cells, cols = ['c1', 'c2'], rows = cells.map((_, i) => 'r' + (i + 1))) => ({ id: 't', kind: 'table', cols: cols.map((id) => ({ id, w: 100 })), rows: cells.map((r, i) => ({ id: rows[i], cells: r.map((t, j) => [P(`${rows[i]}${cols[j]}`, t)]) })) });
  const cellsOf = (d) => d.blocks[0].rows.map((r) => r.cells.map((c) => c.map((p) => F.plain(p.runs)).join('/')).join(',')).join('|');
  const b = doc(T([['a', 'b'], ['c', 'd']]), P('e', ''));
  const m = both(b, doc(T([['a', 'b'], ['x', 'y'], ['c', 'd']], ['c1', 'c2'], ['r1', 'r9', 'r2']), P('e', '')), doc(T([['a', 'q', 'b2'], ['c', 'w', 'd']], ['c1', 'c9', 'c2']), P('e', '')));
  check('a row here and a column there', cellsOf(m) === 'a,q,b2|x,,y|c,w,d', cellsOf(m));
  const n = both(b, doc(T([['a', 'b']]), P('e', '')), doc(T([['a', 'b'], ['c', 'd more']]), P('e', '')));
  check('a deleted row that was written in', cellsOf(n) === 'a,b|c,d more', cellsOf(n));
  const k = both(b, doc(P('e', '')), doc(T([['a', 'b'], ['c', 'd more']]), P('e', '')));
  check('a deleted table that was written in', k.blocks.length === 2 && cellsOf(k) === 'a,b|c,d more', k.blocks);
}
{
  const note = (t) => new Map([['n', [P('np', t)]]]), ref = F.run(F.OBJECT, F.PLAIN, F.thing({ note: 'n' }));
  const w = (t, on = true) => F.make({ blocks: [F.para('a', F.NORMAL, F.join([F.run('hi')], on ? [ref] : [], [F.run(' there')]))], notes: on ? note(t) : new Map() });
  check('a deleted footnote that was written in', F.plain(both(w('x'), w('x', false), w('x y')).notes.get('n')?.[0].runs || []) === 'x y');
  check('a deleted footnote', both(w('x'), w('x', false), F.make({ ...w('x'), first: 1 })).notes.size === 0);
  is('a word that one deleted and the other changed', both(doc(P('a', 'it is so')), doc(P('a', 'so')), doc(P('a', 'its is so'))), 'a:its so', 'a:itsso');
}
{ // Both already have something from a third computer that the old version doesn't.
  const m = both(doc(P('a', 'one')), doc(P('a', 'one'), P('n', 'new words')), doc(P('a', 'one'), P('n', 'new words typed')));
  is('new in both', m, 'a:one|n:new words typed');
}
// Two people have it open and take in what the other one writes. What Drive takes for the version both come from isn't always it.
{
  const v = (words, seen) => F.write({ ...doc(P('p', 'Start.' + words)), seen }), old = [v('', {}), v(' a1', { a: 1 }), v(' b1', { b: 1 }), v(' a1 b1', { a: 1, b: 1 })];
  const words = (b, o, x, m = old) => { const [one, two] = [D.merge(b, o, x, m), D.merge(b, x, o, m)]; check('the same either way with older ones', Buffer.compare(one, two) === 0); return text(F.read(one)).trim().replace('Start. ', '').split(' ').sort().join(); };
  const a2 = v(' a1 b1 a2', { a: 2, b: 1 }), b2 = v(' a1 b1 b2', { a: 1, b: 2 }), late = v(' b1 b2', { b: 2 });
  check('what both have is not new twice', words(old[0], a2, b2) === 'a1,a2,b1,b2', words(old[0], a2, b2));
  check('what one has not seen is not deleted', words(old[3], a2, late) === 'a1,a2,b1,b2', words(old[3], a2, late));
  check('who has everything stays', words(old[0], a2, old[3]) === 'a1,a2,b1');
  check('it asks for older ones only if it needs them', D.merge.wants(old[0], a2, b2) && D.merge.wants(old[3], a2, late) && !D.merge.wants(old[3], a2, b2) && !D.merge.wants(old[0], a2, old[3]));
  const [o, x] = [v(' a1 north', { a: 1 }), v(' a1 south', { a: 1 })];
  check('changed by something that does not count', words(old[1], o, x) === 'a1,north,south', words(old[1], o, x));
}
{ const w = weave(['a', 'b', 'c', 'd'], ['d', 'a', 'x', 'b', 'c'], ['a', 'c', 'b', 'y', 'd']).join(''); check('weave', w.length === 6 && w.indexOf('d') < w.indexOf('a') && w.indexOf('c') < w.indexOf('b') && w.includes('ax'), w); }

// ---- at random ------------------------------------------------------------------------------------------------------------
// The first letters say whose it is. The rest is random, so that a word shares next to nothing with the others.
const fresh = (side) => { let w = { base: 'B', left: 'L', right: 'R', third: 'T', fourth: 'F' }[side] ; for (let i = 0; i < 9; i++) w += String.fromCharCode(97 + rnd(26)); return w + (side === 'base' ? 'Q' : 'Z'); };
const SMALL = ['the', 'a', 'of', 'and', 'cat', 'dog', 'house', 'garden', 'it', 'is', 'water', 'walks'];
const start = () => {
  const n = 1 + rnd(8), blocks = [];
  for (let i = 0; i < n; i++) {
    if (rnd(8) === 0) blocks.push({ id: 't' + i, kind: 'table', cols: [{ id: 'x', w: 100 }, { id: 'y', w: 100 }], rows: [0, 1, 2].map((r) => ({ id: 'r' + r, cells: [0, 1].map((c) => [P(`t${i}${r}${c}`, fresh('base'))]) })) });
    else blocks.push(P('p' + i, rnd(6) ? Array.from({ length: 1 + rnd(12) }, () => (rnd(3) ? pick(SMALL) : fresh('base'))).join(' ') : ''));
  }
  return F.make({ blocks: F.whole(blocks, 's') });
};
/** Some edits by one side. Gives the new version, what was typed, and which words of the old one it took away. */
function edit(d, side, n) {
  let { blocks } = d; const typed = [];
  const at = (i, b) => (blocks = [...blocks.slice(0, i), ...b, ...blocks.slice(i + 1)]);
  for (let e = 0; e < n; e++) {
    const i = rnd(blocks.length), b = blocks[i];
    if (b.kind === 'table') {
      const r = rnd(b.rows.length), c = rnd(b.cols.length), what = rnd(5), w = fresh(side);
      if (what === 0 && b.rows.length > 1) at(i, [{ ...b, rows: b.rows.filter((_, k) => k !== r) }]);
      else if (what === 1) { typed.push(w); at(i, [{ ...b, rows: [...b.rows.slice(0, r), { id: F.newId(), cells: b.cols.map((_, k) => [P(F.newId(), k ? '' : w)]) }, ...b.rows.slice(r)] }]); }
      else if (what === 2) { typed.push(w); const k = F.newId(); at(i, [{ ...b, cols: [...b.cols.slice(0, c), { id: k, w: 100 }, ...b.cols.slice(c)], rows: b.rows.map((q, z) => ({ ...q, cells: [...q.cells.slice(0, c), [P(F.newId(), z ? '' : w)], ...q.cells.slice(c)] })) }]); }
      else { typed.push(w); at(i, [{ ...b, rows: b.rows.map((q, z) => (z !== r ? q : { ...q, cells: q.cells.map((l, y) => (y !== c ? l : [F.para(l[0].id, l[0].a, F.join(l[0].runs, [F.run(' ' + w)])), ...l.slice(1)])) })) }]); }
      continue;
    }
    const long = F.length(b.runs), p = rnd(long + 1), q = Math.min(long, p + rnd(8)), what = rnd(12);
    if (what < 5) { const w = rnd(3) ? fresh(side) : ` ${fresh(side)} `; typed.push(w.trim()); at(i, [F.para(b.id, b.a, F.join(F.slice(b.runs, 0, p), [F.run(w)], F.slice(b.runs, p)))]); }
    else if (what < 7) at(i, [F.para(b.id, b.a, F.join(F.slice(b.runs, 0, p), F.slice(b.runs, q)))]);
    else if (what === 7) at(i, [F.para(b.id, b.a, F.slice(b.runs, 0, p)), F.para(F.newId(), b.a, F.slice(b.runs, p))]);
    else if (what === 8 && blocks[i + 1]?.kind === 'p') blocks = [...blocks.slice(0, i), F.para(b.id, b.a, F.join(b.runs, blocks[i + 1].runs)), ...blocks.slice(i + 2)];
    else if (what === 9 && blocks.length > 1) { blocks = blocks.filter((_, k) => k !== i); }
    else if (what === 10) { const rest = blocks.filter((_, k) => k !== i), to = rnd(rest.length + 1); blocks = [...rest.slice(0, to), b, ...rest.slice(to)]; }
    else at(i, [F.para(b.id, F.shape({ ...b.a, style: pick(['h1', 'h2', 'quote']) }), F.join(F.slice(b.runs, 0, p), F.slice(b.runs, p, q).map((r) => F.run(r.t, F.look({ ...r.a, [pick(['b', 'i', 'u'])]: 1 }), r.o)), F.slice(b.runs, q)))]);
  }
  return { doc: { ...d, blocks: F.whole(blocks, side) }, typed };
}
// If "Z" is deleted and "abcZ" is typed right next to it, nobody can tell from the text which Z is the old one. So the first and
// last letter of a word don't count here. About one in 20000 of these words has one that ended up elsewhere.
const t0 = performance.now(), count = (s, w) => s.split(w.slice(1, -1)).length - 1;
let runs = 0, kept = 0, twice = 0;
while (performance.now() - t0 < LONG) {
  const b = start(), o = edit(b, 'left', 1 + rnd(6)), x = edit(b, 'right', 1 + rnd(6)), [B, O, X] = [b, o.doc, x.doc].map(F.write), s0 = runs++;
  check('writing and reading again gives the same bytes', Buffer.compare(F.write(F.read(O)), O) === 0);
  let m;
  try { m = D.merge(B, O, X); } catch (e) { check('no error ' + e.stack, false, [b.blocks, o.doc.blocks, x.doc.blocks]); continue; }
  const M = F.read(m), all = text(M), was = text(b), to = text(o.doc), tx = text(x.doc), story = () => [show(b), show(o.doc), show(x.doc), show(M)];
  check('symmetric', Buffer.compare(m, D.merge(B, X, O)) === 0, story());
  check('the result is written plainly', Buffer.compare(F.write(M), m) === 0, story());
  check('merge(base, one, base) is one', Buffer.compare(D.merge(B, O, B), O) === 0 && Buffer.compare(D.merge(B, B, O), O) === 0 && Buffer.compare(D.merge(B, O, O), O) === 0);
  // Letters typed by one side can end up split if the same side split them again later, so look for what is still whole there.
  for (const w of o.typed) if (to.includes(w)) check('typed on the left is there once', count(all, w) === 1, [w, ...story()]);
  for (const w of x.typed) if (tx.includes(w)) check('typed on the right is there once', count(all, w) === 1, [w, ...story()]);
  for (const w of new Set(was.match(/B[a-z0-9]+Q/g) || [])) {
    const [i, j] = [to.includes(w), tx.includes(w)];
    // One that was moved into another paragraph while its old one was written in can be there twice. It's never gone.
    if (i && j) { check('an old word that both kept is still there', count(all, w) > 0, [w, ...story()]); kept++; if (count(all, w) > 1) twice++; }
  }
  // A third version merged on top of a merge.
  const y = edit(M, 'third', 1 + rnd(4)), z = edit(F.read(X), 'fourth', 1 + rnd(4));
  const again = D.merge(X, F.write(y.doc), F.write(z.doc)), at = text(F.read(again)), ty = text(y.doc), tz = text(z.doc);
  for (const w of [...y.typed, ...o.typed]) if (ty.includes(w)) check('merged again, typed is there', count(at, w) === 1, [w, show(x.doc), show(y.doc), show(z.doc), show(F.read(again))]);
  for (const w of z.typed) if (tz.includes(w)) check('merged again, the other is there', count(at, w) === 1, [w, show(x.doc), show(y.doc), show(z.doc), show(F.read(again))]);
}
// ---- a long document --------------------------------------------------------------------------------------------------------
{
  const b = F.make({ blocks: Array.from({ length: 5000 }, (_, i) => P('p' + i, Array.from({ length: 40 }, () => pick(SMALL)).join(' '))) });
  const o = edit(b, 'left', 200), x = edit(b, 'right', 200), [B, O, X] = [b, o.doc, x.doc].map(F.write), t = performance.now(), m = D.merge(B, O, X), ms = performance.now() - t;
  const all = text(F.read(m)), to = text(o.doc), tx = text(x.doc);
  check('nothing lost in a long one', [...o.typed].every((w) => !to.includes(w) || all.includes(w)) && x.typed.every((w) => !tx.includes(w) || all.includes(w)));
  const t1 = performance.now(); F.read(B); const t2 = performance.now(); F.write(o.doc); console.log(`200000 words, ${(B.length / 1e6).toFixed(1)} MB: merge ${ms.toFixed(0)} ms, read ${(t2 - t1).toFixed(0)} ms, write ${(performance.now() - t2).toFixed(0)} ms`);
  const all2 = F.make({ blocks: b.blocks.map((p) => F.para(F.newId(), p.a, p.runs)) }), t3 = performance.now();
  D.merge(B, F.write(all2), X); console.log(`every paragraph replaced: ${(performance.now() - t3).toFixed(0)} ms`);
}
console.log(`== merge: ${bad} bad of ${checks} checks, ${runs} random documents, ${twice} of ${kept} old words twice`);
process.exit(bad ? 1 : 0);
