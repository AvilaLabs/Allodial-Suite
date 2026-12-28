// The notes that are pinned to the text: in the file, in older copies of Docs, and with many random edits on both sides.
//   node web/docs/tests/cards.mjs [seed] [seconds]
import { createRequire } from 'node:module';
const D = createRequire(import.meta.url)('../merge.js'), F = D.format;
let bad = 0, checks = 0, seed = Number(process.argv[2]) || 11;
const check = (n, ok, extra) => { checks++; if (!ok && bad++ < 12) console.log('BAD ', n, extra === undefined ? '' : JSON.stringify(typeof extra === 'function' ? extra() : extra).slice(0, 2000)); };
const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; }, pick = (l) => l[rnd(l.length)];
const same = (a, b) => Buffer.compare(a, b) === 0, P = (id, t = '') => F.para(id, F.NORMAL, t ? [F.run(t)] : []);
const make = (blocks, ...cards) => F.make({ blocks, cards: new Map(cards.map((c) => [c.id, F.card(c)])) });

// ---- the file --------------------------------------------------------------------------------------------------------------
const lines = (d) => new TextDecoder().decode(F.write(d)).trim().split('\n').map((l) => JSON.parse(l));
{
  const d = make([P('a', 'One')], { id: 'c1', at: 'a', x: 24, y: -3.4, edge: 'end', w: 220, color: 'green', text: 'Look it up\nlater', strokes: ['ink 8 10 10 4 4', 'ink 8 10 10 4 4', 'no', 'ink 8'] }), [head, , card] = lines(d);
  check('a card is a line of its own', head.aldoc === 2 && JSON.stringify(card) === '{"card":"c1","at":"a","x":24,"y":-3,"edge":"end","w":220,"color":"green","text":"Look it up\\nlater","strokes":["ink 8 10 10 4 4"]}', card);
  check('it reads back the same', same(F.write(F.read(F.write(d))), F.write(d)));
  check('without one the file stays what it was', lines(make([P('a', 'One')]))[0].aldoc === 1);
  check('it isn’t a part of the text', F.textOf(d) === 'One' && !Docs_text(d).includes('Look') && !JSON.stringify(D.preview(F.write(d))).includes('Look'));
  const odd = F.read(new TextEncoder().encode(['{"aldoc":2}', '{"id":"a"}', '{"card":"x","at":"<b>","x":"1","y":1e99,"w":-4,"h":7,"color":"</style>","text":5,"strokes":[1,"ink 1 a"],"glow":{"b":2}}', '{"card":"<i>"}'].join('\n') + '\n\n'));
  check('a strange one is made plain, and what is new in it stays', JSON.stringify(odd.cards.get('x')) === '{"id":"x","at":"","x":24,"y":5000,"w":120,"h":40,"color":"yellow","text":"5","glow":{"b":2}}', [...odd.cards]);
}
function Docs_text(d) { return D.text(F.write(d)); }

// A copy of Docs from before there were cards keeps each of them as a line that it doesn't know. This does the same as that copy did.
{
  const d = make([P('a', 'One')], { id: 'c1', at: 'a', text: 'Mine' }, { id: 'c2', at: 'a', text: 'Other' }), was = F.read(F.write(d)), old = { ...was, cards: new Map(), odd: new Map([...was.cards].map(([id, { id: _, ...c }]) => [`card ${id}`, { card: id, ...c }])), blocks: [P('a', 'One more')] };
  const back = F.read(F.write(old));
  check('an older copy keeps them', back.cards.size === 2 && back.cards.get('c2').text === 'Other' && back.odd.size === 0 && F.plain(back.blocks[0].runs) === 'One more');
}

// ---- by hand ------------------------------------------------------------------------------------------------------------------
const both = (b, o, x) => { const [B, O, X] = [b, o, x].map(F.write), m = D.merge(B, O, X); check('the same either way', same(m, D.merge(B, X, O)), () => [b, o, x].map(lines)); return F.read(m); };
{
  const base = make([P('a', 'One'), P('b', 'Two'), P('c', 'Three')], { id: 'k', at: 'b', x: 10, y: 5, text: 'a thought', strokes: ['ink 8 1 1'] }), c = base.cards.get('k'), w = (more, blocks = base.blocks) => ({ ...base, blocks, cards: more ? new Map([['k', F.card({ ...c, ...more })]]) : new Map() });
  let m = both(base, w({ x: 90, y: 1 }), w({ text: 'a good thought' })).cards.get('k');
  check('moved here and written in there', m.x === 90 && m.y === 1 && m.text === 'a good thought', m);
  m = both(base, w({ strokes: ['ink 8 1 1', 'red 8 5 5'] }), w({ strokes: ['ink 8 1 1', 'blue 8 9 9'], color: 'pink' })).cards.get('k');
  check('both drew', m.strokes.length === 3 && m.color === 'pink', m);
  m = both(base, w({ strokes: [] }), w({ strokes: ['ink 8 1 1', 'blue 8 9 9'] })).cards.get('k');
  check('one rubbed out, the other drew', JSON.stringify(m.strokes) === '["blue 8 9 9"]', m);
  m = both(base, w({ at: 'a', x: 1, y: 2 }), w({ at: 'c', x: 3, y: 4 })).cards.get('k');
  check('moved by both, one place as a whole', /^(a,1,2|c,3,4)$/.test([m.at, m.x, m.y].join()), m);
  check('deleted here, written in there', both(base, w(null), w({ text: 'a thought more' })).cards.get('k')?.text === 'a thought more');
  check('deleted here, only moved there', both(base, w(null), w({ x: 77 })).cards.size === 0);
  m = both(base, w({}, [P('a', 'One'), P('c', 'Three')]), w({ text: 'still here' }));
  check('its paragraph is deleted: it goes to the one before', m.cards.get('k').at === 'a' && m.cards.get('k').text === 'still here', [...m.cards]);
  m = both(base, w({}, [P('z', 'New')]), w({ color: 'blue' }));
  check('all paragraphs are gone: it goes to the first there is', m.cards.get('k').at === 'z', [...m.cards]);
  check('deleting the first one takes it to the next', D.merging.rehome({ ...base, blocks: base.blocks.slice(2) }, base).cards.get('k').at === 'c');
}

// ---- at random -----------------------------------------------------------------------------------------------------------------
const word = (s) => s + Array.from({ length: 7 }, () => String.fromCharCode(97 + rnd(26))).join(''), stroke = () => `${pick(['ink', 'red', 'blue'])} 8 ${rnd(500)} ${rnd(500)} ${rnd(50) - 25} ${rnd(50) - 25}`;
const start = () => make(Array.from({ length: 1 + rnd(5) }, (_, i) => P('p' + i, word('B'))), ...Array.from({ length: rnd(4) }, (_, i) => ({ id: 'c' + i, at: 'p' + rnd(5), x: rnd(300), y: rnd(90), text: Array.from({ length: rnd(4) }, () => word('B')).join(' '), strokes: Array.from({ length: rnd(3) }, stroke) })));
function edit(d, side) {
  const new_ = [];
  for (let e = 1 + rnd(5); e; e--) { // the editor looks after the notes with every edit
    let { blocks } = d; const cards = new Map(d.cards), id = pick([...cards.keys(), '']), c = cards.get(id), set = (o) => cards.set(id, F.card({ ...c, ...o })), what = rnd(10);
    if (what < 2 && blocks.length > 1) { const gone = rnd(blocks.length); blocks = blocks.filter((_, i) => i !== gone); }
    else if (what === 2) { const i = rnd(blocks.length + 1); blocks = [...blocks.slice(0, i), P(side + rnd(1e6), word(side)), ...blocks.slice(i)]; }
    else if (!c) { const w = word(side), k = side.toLowerCase() + rnd(1e6); new_.push(w); cards.set(k, F.card({ id: k, at: pick(blocks).id, x: rnd(200), y: 0, text: w })); }
    else if (what < 5) { const w = word(side), at = c.text.split(' '); at.splice(rnd(at.length + 1), 0, w); new_.push(w); set({ text: at.join(' ').trim() }); }
    else if (what === 5) set({ at: pick(blocks).id, x: rnd(200), y: rnd(50) });
    else if (what === 6) { const s = stroke(); new_.push(s); set({ strokes: [...(c.strokes || []), s] }); }
    else if (what === 7) set(pick([{ fold: c.fold ? 0 : 1 }, { color: pick(F.TINTS) }, { clear: 1 }, { w: 150 + rnd(300) }, { h: 100 + rnd(100) }]));
    else if (what === 8) set({ strokes: (c.strokes || []).slice(1) });
    else cards.delete(id);
    d = D.merging.rehome({ ...d, blocks: F.whole(blocks, side), cards }, d);
  }
  return { doc: d, new: new_ };
}
const t0 = performance.now(), LONG = (Number(process.argv[3]) || 8) * 1000, all = (d) => [...d.cards.values()].map((c) => [c.text, ...(c.strokes || [])].join('\n')).join('\n');
let runs = 0;
while (performance.now() - t0 < LONG) {
  runs++;
  const b = start(), l = edit(b, 'L'), r = edit(b, 'R'), [B, O, X] = [b, l.doc, r.doc].map(F.write), m = D.merge(B, O, X), d = F.read(m), show = () => [b, l.doc, r.doc, d].map((x) => lines(x).slice(1));
  check('symmetric', same(m, D.merge(B, X, O)), show);
  check('written plainly', same(F.write(d), m), show);
  check('one side alone stays as it is', same(D.merge(B, O, B), O) && same(D.merge(B, O, O), O), show);
  for (const s of [l, r]) for (const w of s.new) if (all(s.doc).includes(w)) check('nothing typed or drawn in a note is lost', all(d).split(w).length === 2, () => [w, ...show()]);
  const ids = new Set(d.blocks.map((p) => p.id));
  for (const c of d.cards.values()) if (b.blocks.some((p) => p.id === c.at) || /^[LR]/.test(c.at)) check('every note is at a paragraph that is there', ids.has(c.at), () => [c, ...show()]);
  // Taking back an edit while somebody else has written, as the editor does it.
  const undone = D.merging.docs(l.doc, F.read(m), b);
  for (const w of r.new) if (all(d).includes(w)) check('taking back one’s own edit keeps what the other wrote', all(undone).includes(w), () => [w, ...show(), lines(undone)]);
}
console.log(`== cards: ${bad} bad of ${checks} checks, ${runs} random documents`);
process.exit(bad ? 1 : 0);
