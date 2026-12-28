// Two to four people who have one book open. Each sees what the others saved a while later, merges it and saves again, with the same
// code as the page. In the end all have the same, and everything is there once. node web/contacts/tests/together.mjs [rounds] [seed]
import { C, F, J, text, random, tests } from './load.mjs';
const t = tests('together'), N = +process.argv[2] || 500, FIRST = +process.argv[3] || 1, tick = () => new Promise((r) => setImmediate(r));
let merges = 0, undos = 0;
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), from = F.make(), n = 2 + R.int(3);
  for (const id of ['p1', 'p2', 'p3']) from.people.set(id, F.person({ id, name: { first: id }, note: 'one\ntwo', tel: [{ id: 't', label: 'home', value: id }] }));
  const start = F.write(from), all = [];
  for (let i = 0; i < n; i++) { const w = { post: [] }; w.book = new C.Book({ save: async (b) => { for (const o of all) if (o !== w) o.post.push(b); } }, start); w.book.later = () => {}; w.book.me = `2026${i}w${i}`; w.i = 0; w.own = new Map(); w.notes = new Set(); all.push(w); }
  const act = (w, k) => {
    const b = w.book, me = all.indexOf(w), p = b.get(R.of(['p1', 'p2', 'p3']));
    if (k < 5 && p) { // a little more into something of one's own
      const id = `m${me}`, v = (w.own.get(p.id) || `${me}:`) + 'q'; w.own.set(p.id, v);
      b.change({ people: [F.with(p, { gone: 0, mail: p.mail.some((m) => m.id === id) ? p.mail.map((m) => (m.id === id ? { ...m, value: v } : m)) : [...p.mail, { id, label: '', value: v }] })] }, { key: `k${p.id}` });
    } else if (k === 5 && p) { const s = `n${me}-${w.i++}`; w.notes.add(s); b.change({ people: [F.with(p, { gone: 0, note: `${p.note}\n${s}` })] }); }
    else if (k === 6 && p) { b.change({ people: [F.with(p, { star: p.star ? 0 : 1 })] }); }
    else if (k === 7) { const x = F.person({ name: { first: 'x' } }), a = [...b.doc.people.keys()].length; b.change({ people: [x] }); b.undo(); undos++; t.check(`${seed}: undone`, b.doc.people.size === a && !b.get(x.id)); }
    else if (k === 8) b.change({ labels: new Map(b.doc.labels).set(`l${me}${w.i}`, { id: `l${me}${w.i++}`, name: `L${me}${w.i}` }) });
  };
  for (let k = 0; k < 40; k++) { const w = R.of(all), what = R.int(16); if (what < 9) act(w, what); else if (what < 12) { w.book.save(); await tick(); } else if (w.post.length) { merges++; w.book.changed(w.post.shift()); } }
  let r = 0;
  for (; r < 300 && all.some((w) => w.book.dirty || w.post.length); r++) for (const w of all) { w.book.save(); await tick(); if (w.post.length) { merges++; w.book.changed(w.post.shift()); } }
  t.check(`${seed}: they come to rest`, r < 300);
  const ends = all.map((w) => text(F.write({ ...w.book.doc, seen: {} })));
  t.check(`${seed}: all have the same`, ends.every((e) => e === ends[0]), ends);
  const doc = all[0].book.doc;
  all.forEach((w, i) => { for (const [id, v] of w.own) { const got = doc.people.get(id)?.mail.filter((m) => m.value.startsWith(`${i}:`)).map((m) => m.value); t.check(`${seed}: ${v} of ${id} is there once`, J(got) === J([v]), [got, F.lineOf(doc.people.get(id))]); } const notes = [...doc.people.values()].map((p) => p.note).join('\n').split('\n'); for (const s of w.notes) t.check(`${seed}: ${s} is there once`, notes.filter((x) => x === s).length === 1, notes); });
}
t.say(`${N} books, ${merges} merges, ${undos} steps undone`);

// Undo, with something from another computer in between
{
  const p = F.person({ id: 'a', name: { first: 'Ana', last: 'Ruiz' }, tel: [{ id: 't', label: 'home', value: '1' }], note: 'x' }), base = F.write(F.make({ people: new Map([['a', p]]) }));
  const b = new C.Book({ save: async () => {} }, base), other = (c) => { const o = F.read(F.write(b.doc)); o.people.set('a', F.with(o.people.get('a'), c)); o.seen = { ...o.seen, zz: (o.seen.zz || 0) + 1 }; return F.write(o); };
  b.later = () => {};
  b.change({ people: [F.with(p, { name: { first: 'Anna', last: 'Ruiz' } })] }, { what: 'the name' }); await b.save();
  b.changed(other({ tel: [{ id: 't', label: 'home', value: '2' }] }));
  t.same('both are there', [b.get('a').name.first, b.get('a').tel[0].value], ['Anna', '2']);
  t.same('undone is only what was done here', [b.undo().what, b.get('a').name.first, b.get('a').tel[0].value], ['the name', 'Ana', '2']);
  b.redo(); t.same('and done again', [b.get('a').name.first, b.get('a').tel[0].value], ['Anna', '2']);
  await b.save(); b.changed(other({ name: { first: 'Anita', last: 'Ruiz' } })); b.undo();
  t.same('what somebody wrote since then stays', [b.get('a').name.first, b.get('a').also], ['Anita', []]);
  b.change({ people: [F.with(b.get('a'), { gone: Date.now() })] }); b.undo(); t.check('deleted and back', !b.get('a').gone);
  for (const s of 'abc') b.change({ people: [F.with(b.get('a'), { note: b.get('a').note + s })] }, { key: 'k' }); b.change({ people: [F.with(b.get('a'), { star: 1 })] }); b.revert('k');
  t.same('one thing taken back from further down', [b.get('a').note, b.get('a').star], ['x', 1]);
  const l = { id: 'l', name: 'Choir' }; b.change({ labels: new Map([['l', l]]), people: [F.with(b.get('a'), { labels: ['l'] })] }); b.change({ labels: new Map() }); t.same('a label that is gone', b.get('a').labels, []); b.undo(); t.same('and back', [b.get('a').labels, b.doc.labels.get('l')], [['l'], l]);
  b.change({ people: [F.person({ id: 'old', name: { first: 'Old' }, gone: Date.now() - 31 * 864e5 }), F.person({ id: 'new', name: { first: 'New' }, gone: Date.now() - 29 * 864e5 })] }); await b.save(); t.check('who was deleted long ago is let go', !b.get('old') && b.get('new'));
}
// Saving that fails
{
  let fail = true; const said = [], b = new C.Book({ save: async () => { if (fail) throw new Error('The disk is full.'); } }, C.blank()); b.on('says', (s) => said.push(s));
  b.change({ people: [F.person({ name: { first: 'A' } })] });
  let threw = ''; await b.close().catch((e) => (threw = e.message)); t.check('closing says that it can’t be saved', /couldn’t be saved/.test(threw) && b.unsaved && said.length === 1, [threw, said]);
  fail = false; await b.close(); t.check('and works later', !b.unsaved && b.shut);
  const r = new C.Book({ readonly: true, save: async () => { throw new Error('no'); } }, C.blank()); t.check('a book that is only for reading stays as it is', r.change({ people: [F.person({ name: { first: 'A' } })] }) === false && !r.unsaved); await r.close();
}
t.end();
