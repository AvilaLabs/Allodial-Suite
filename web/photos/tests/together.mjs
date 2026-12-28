// Two to four people who have the same albums open. Each sees what the others saved a while later, merges it and saves again, with
// the same code as the page. In the end all have the same. node web/photos/tests/together.mjs [rounds] [seed]
import { P, F, J, text, random, tests } from './load.mjs';
const t = tests('together'), N = +process.argv[2] || 400, FIRST = +process.argv[3] || 1, tick = () => new Promise((r) => setImmediate(r));
let merges = 0;
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), Q = random(seed + 5e5), n = 2 + R.int(3), ids = Array.from({ length: 8 }, (_, i) => `f${i}`), start = F.write(F.make({ albums: new Map([['a', F.joined(F.album({ id: 'a', name: 'A' }), ids.slice(0, 3))]]) })), all = [];
  for (let i = 0; i < n; i++) { const w = { post: [], notes: [], put: new Set(), i: 0 }; w.book = new P.Book({ save: async (b) => { for (const o of all) if (o !== w) o.post.push(b); } }, start); w.book.later = () => {}; w.book.me = `2026${i}w${i}`; all.push(w); }
  const act = async (w, k) => {
    const b = w.book, me = all.indexOf(w), a = b.album('a'), id = R.of(ids);
    if (k === 0) b.change({ pics: [F.pic({ ...b.pic(id), star: 1 })] });
    else if (k <= 2) { const s = `n${me}-${w.i++}`; w.notes.push(s); const p = b.pic('f0'); b.change({ pics: [F.pic({ ...p, note: [p.note, s].filter(Boolean).join('\n') })] }); }
    else if (k <= 4) { const x = `p${me}-${w.i++}`; w.put.add(x); b.change({ albums: [F.joined(a, [x])] }); }
    else if (k === 5) { const now = F.sorted(a); b.change({ albums: [F.moved(a, now, [R.of(now)], R.of(now))] }); }
    else if (k === 6) { const x = F.album({ id: `z${me}${w.i++}`, name: 'x' }); b.change({ albums: [x] }); await b.undo(); t.check(`${seed}: undone`, !b.album(x.id)); }
    else if (k === 7) { const mine = [...w.put]; if (mine.length) { w.put.delete(mine[0]); b.change({ albums: [F.without(a, [mine[0]])] }); } }
    if (Q.yes(0.1)) b.change({ show: { ...b.doc.show, secs: 2 + Q.int(20), clock: Q.int(2) } });
  };
  for (let k = 0; k < 40; k++) { const w = R.of(all), what = R.int(15); if (what < 8) await act(w, what); else if (what < 11) { w.book.save(); await tick(); } else if (w.post.length) { merges++; w.book.changed(w.post.shift()); } }
  let r = 0;
  for (; r < 300 && all.some((w) => w.book.dirty || w.post.length); r++) for (const w of all) { w.book.save(); await tick(); if (w.post.length) { merges++; w.book.changed(w.post.shift()); } }
  t.check(`${seed}: they come to rest`, r < 300);
  const ends = all.map((w) => text(F.write({ ...w.book.doc, seen: {} })));
  t.check(`${seed}: all have the same`, ends.every((e) => e === ends[0]), ends);
  const doc = all[0].book.doc, notes = (doc.pics.get('f0')?.note || '').split('\n');
  all.forEach((w, i) => { for (const s of w.notes) t.check(`${seed}: ${s} is there once`, notes.filter((x) => x === s).length === 1, notes); const got = [...doc.albums.get('a').pics.keys()].filter((x) => x.startsWith(`p${i}-`)).sort(); t.same(`${seed}: the pictures of ${i}`, got, [...w.put].sort()); });
}
t.say(`${N} rounds, ${merges} merges`);
{ // undo with something from elsewhere in between, and with a step in Drive
  const b = new P.Book({ save: async () => {} }, F.write(F.make({ albums: new Map([['a', F.album({ id: 'a', name: 'Coast', pics: [['f1', ''], ['f2', '']] })]]) }))); b.later = () => {};
  const other = (f) => { const o = F.read(F.write(b.doc)); f(o); o.seen = { ...o.seen, zz: (o.seen.zz || 0) + 1 }; return F.write(o); };
  b.change({ albums: [F.without(b.album('a'), ['f1'])] }, { what: 'taking it out' }); await b.save();
  b.changed(other((o) => o.albums.set('a', F.changed(F.joined(o.albums.get('a'), ['f3']), { name: 'Sea' }))));
  t.same('both', [b.album('a').name, [...b.album('a').pics.keys()]], ['Sea', ['f2', 'f3']]);
  await b.undo(); t.same('only what was done here is undone', [b.album('a').name, [...b.album('a').pics.keys()].sort()], ['Sea', ['f1', 'f2', 'f3']]);
  await b.redo(); t.same('and again', [...b.album('a').pics.keys()].sort(), ['f2', 'f3']);
  for (const s of 'abc') b.change({ pics: [F.pic({ ...b.pic('f2'), note: b.pic('f2').note + s })] }, { key: 'k' }); await b.undo(); t.same('typing is one step', b.pic('f2').note, '');
  let drive = 1; b.change({}, { what: 'deleting', act: { undo: async () => { drive = 2; }, redo: async () => { drive = 3; } } }); await b.undo(); t.same('a step in Drive', drive, 2); await b.redo(); t.same('and again', drive, 3);
  b.change({ away: ['a'] }); t.check('an album is gone', !b.album('a')); await b.undo(); t.check('and back', b.album('a').pics.size === 2);
  let fail = true; const said = [], c = new P.Book({ save: async () => { if (fail) throw new Error('The disk is full.'); } }, new Uint8Array()); c.on('says', (s) => said.push(s)); c.change({ pics: [F.pic({ id: 'a', star: 1 })] });
  let threw = ''; await c.close().catch((e) => (threw = e.message)); t.check('closing says that it can’t be saved', /couldn’t be saved/.test(threw) && c.unsaved && said.length === 1, [threw, said]); fail = false; await c.close(); t.check('and works later', !c.unsaved);
  const d = new P.Book({ save: async () => {} }, F.write(F.make({ pics: new Map([['a', F.pic({ id: 'a', star: 1 })]]) }))); d.later = () => {}; d.absorb(F.write(F.make({ pics: new Map([['b', F.pic({ id: 'b', hide: 1 })]]), albums: new Map([['q', F.album({ id: 'q', name: 'Q' })]]) }))); t.same('two files as one', [d.pic('a').star, d.pic('b').hide, d.album('q').name], [1, 1, 'Q']);
}
t.end();
