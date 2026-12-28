// Two people change one file. Whatever they do, both ways round give the same bytes, and nothing is lost: either the result has
// the work of both, or merge says it can't, and Drive keeps both versions.
import { Pdf, check, same, done, seed, tools } from './lib.mjs';

const N = +(process.env.CASES || 1500), r = seed(+(process.env.SEED || 3)), pick = (l) => l[Math.floor(r() * l.length)], int = (n) => Math.floor(r() * n), eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const F = (n, y) => [`<</Type/Annot/Subtype/Widget/FT/Tx/T(${n})/Rect[100 ${y} 300 ${y + 18}]/F 4/DA(/Helv 0 Tf 0 g)>>`];
const one = Pdf.bytes(Pdf.raw(tools.pdf([F('a', 700), F('b', 670), F('c', 640), ['<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']], 'BT /F1 12 Tf 72 740 Td (First page of the form) Tj ET', '/Font<</F1 4 0 R>>', [0, 0, 612, 792], '/Annots[1 0 R 2 0 R 3 0 R]')).replace('/Type/Catalog', '/Type/Catalog/AcroForm<</Fields[1 0 R 2 0 R 3 0 R]>>'));
const start = new Pdf.Book(one); // five pages, with a few marks
start.do('', (t) => { const l = [1, 2, 3, 4].map((i) => { const p = Pdf.blankPage(t, 0); t.edit(p, (d) => d.set('Contents', t.add(Pdf.stream(t.doc, [], `BT /F1 12 Tf 72 700 Td (Page number ${i}) Tj ET`))).set('Resources', t.dict([['Font', t.dict([['F1', new Pdf.Ref(4)]])]]))); return p; }); Pdf.arrange(t, [0, null, null, null, null], l); });
for (let i = 0; i < 4; i++) start.do('', (t) => Pdf.addMark(t, start.doc.pages[i].ref, { kind: 'box', rect: [50, 50, 90, 90], color: [1, 0, 0], text: `old ${i}`, by: 'Ann' }));
const BASES = [start.bytes(), Pdf.clean(start.doc)];

let serial = 0;
const marks = (d) => d.pages.flatMap((_, i) => Pdf.marksOf(d, i)), all = (d) => marks(d).flatMap((m) => [m, ...(m.replies || [])]), pageName = (d, p) => Pdf.textOf(d, p).s;
function edit(k, log, tell) {
  const n = k.doc.pages.length, i = int(n), page = k.doc.pages[i].ref, m = pick(marks(k.doc)), what = int(13);
  if (tell) console.log(log.id, 'step', what, 'page', i, 'mark', m?.num, m?.text);
  if (what < 4) { const text = `new ${++serial}`; k.do('', (t) => Pdf.addMark(t, page, { kind: pick(['box', 'note', 'text', 'line', 'draw']), rect: [10, 10, 60, 40], points: [0, 0, 9, 9], lines: [[1, 1, 5, 5, 9, 1]], color: [0, 0, 1], text })); log.add.push(text); } else if (what === 4 && m) { const text = `changed ${++serial}`; k.do('', (t) => Pdf.changeMark(t, m.ref, { text })); log.add.push(text); log.off(m.text); log.hit.add(m.num); } else if (what === 5 && m) { k.do('', (t) => Pdf.moveMark(t, m.ref, m.rect.map((v) => v + 5))); log.hit.add(m.num); } else if (what === 6 && m) { k.do('', (t) => Pdf.dropMarks(t, k.doc.pages[m.page].ref, [m.num])); log.off(m.text); for (const q of m.replies || []) log.off(q.text); } else if (what === 7 && m) { const text = `reply ${++serial}`; k.do('', (t) => Pdf.reply(t, k.doc.pages[m.page].ref, m.ref, { text })); log.add.push(text); } else if (what === 8 || what === 9) { const f = pick(Pdf.fields(k.doc)); if (f) { const v = `value ${++serial}`; k.do('', (t) => Pdf.setField(t, f, v)); log.fields.set(f.name, v); } } else if (what === 10) k.do('', (t) => Pdf.turnPages(t, [i], 90)); else if (what === 11 && n > 1) { const l = Array.from({ length: n }, (_, q) => q), [x] = l.splice(i, 1); l.splice(int(n), 0, x); k.do('', (t) => Pdf.arrange(t, l)); } else if (what === 12 && r() < 0.6 && n > 2) { log.pages.push(pageName(k.doc, k.doc.pages[i])); for (const q of Pdf.marksOf(k.doc, i)) for (const z of [q, ...(q.replies || [])]) log.off(z.text); if (i === 0) log.formGone = true; k.do('', (t) => Pdf.arrange(t, Array.from({ length: n }, (_, q) => q).filter((q) => q !== i))); } else k.do('', (t) => { const b = Pdf.blankPage(t, 0); Pdf.arrange(t, [...Array.from({ length: i + 1 }, (_, q) => q), null, ...Array.from({ length: n - i - 1 }, (_, q) => q + i + 1)], [b]); });
}
const logs = () => { const l = { add: [], gone: new Set(), hit: new Set(), fields: new Map(), pages: [], formGone: false }; l.off = (t) => { l.gone.add(t); l.add = l.add.filter((v) => v !== t); }; return l; };
let joined = 0, refused = 0, longest = 0;
for (let c = 0; c < N; c++) {
  const only = process.env.ONLY && c === +process.env.ONLY;
  const base = pick(BASES), A = new Pdf.Book(base), B = new Pdf.Book(base), la = logs(), lb = logs(); la.id = 'A'; lb.id = 'B';
  for (let i = 1 + int(3); i--; ) edit(A, la, only); for (let i = 1 + int(3); i--; ) edit(B, lb, only);
  const a = r() < 0.2 ? Pdf.clean(A.doc) : A.bytes(), b = r() < 0.2 ? Pdf.clean(B.doc) : B.bytes();
  let m = null, w = null, t = performance.now();
  try { m = Pdf.merge(base, a, b); } catch (e) { if (!(e instanceof Pdf.Trouble)) { check(`case ${c}: a plain message`, false, e.stack); continue; } }
  longest = Math.max(longest, performance.now() - t);
  try { w = Pdf.merge(base, b, a); } catch {}
  if (!m || !w) { refused++; if (!!m !== !!w) check(`case ${c}: both ways agree`, false); if (![...la.hit].some((n) => lb.hit.has(n)) && ![...la.fields.keys()].some((k) => lb.fields.has(k)) && process.env.WHY) console.log(c, 'refused', JSON.stringify([la, lb], (k, v) => (v instanceof Set || v instanceof Map ? [...v] : v))); continue; }
  joined++;
  if (!eq(m, w)) check(`case ${c}: the same bytes both ways`, false);
  const d = new Pdf.Doc(m), said = new Set(all(d).map((x) => x.text)), names = d.pages.map((p) => pageName(d, p));
  if (d.repaired) check(`case ${c}: a sound file`, false);
  for (const x of [...la.add, ...lb.add]) if (!said.has(x) && !la.gone.has(x) && !lb.gone.has(x)) { const onGone = la.pages.length || lb.pages.length; check(`case ${c}: "${x}" is there`, false, { onGone, a: [...la.add], b: [...lb.add] }); }
  for (const [l, o] of [[la, lb], [lb, la]]) for (const [f, v] of l.fields) if (!o.fields.has(f) && !l.formGone) { const q = Pdf.fields(d).find((x) => x.name === f); if (q?.value !== v) check(`case ${c}: the field ${f}`, false, [q?.value, v, o.formGone]); }
  for (let i = 1; i < 5; i++) { const p = `Page number ${i}`, had = names.filter((x) => x === p).length; if (had > 1 || (!had && !la.pages.includes(p) && !lb.pages.includes(p))) check(`case ${c}: ${p} once`, false, had); }
  if (new Set(d.pages.map((p) => p.ref.num)).size !== d.pages.length || d.root.dict('Pages').num('Count') !== d.pages.length) check(`case ${c}: pages are counted right`, false, [d.root.dict('Pages').num('Count'), d.pages.length]);
  if (c % 5 === 0) { // one of them already has the work of both
    let again = null; try { again = Pdf.merge(base, m, a); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; }
    if (again) { const e = new Pdf.Doc(again), l = all(e).map((x) => x.text).sort(); same(`case ${c}: taking it in once more adds nothing`, l, all(d).map((x) => x.text).sort()); }
  }
  if (!eq(Pdf.merge(base, a, base), a) || !eq(Pdf.merge(base, b, b), b)) check(`case ${c}: with nothing on the other side`, false);
}
check('most can be put together', joined > N * 0.7, { joined, refused });
console.log(`${N} cases, ${joined} put together, ${refused} kept apart, the longest took ${longest.toFixed(0)} ms`);
{ // two people have it open: each takes in what the other saved, while the common version stays the old one
  const base = BASES[0], A = new Pdf.Book(base), p = (k) => k.doc.pages[1].ref, put = (k, text) => k.do('', (t) => Pdf.addMark(t, p(k), { kind: 'note', rect: [5, 5, 25, 25], color: [1, 1, 0], text }));
  put(A, 'from A'); const a1 = A.bytes(), B = new Pdf.Book(a1); put(B, 'from B'); put(A, 'A again');
  const d = new Pdf.Doc(Pdf.merge(base, A.bytes(), B.bytes())); same('nothing is there twice', all(d).filter((x) => /A|B/.test(x.text)).map((x) => x.text).sort(), ['A again', 'from A', 'from B']);
}
{ // What one side took out for good doesn't come back with what the other side did.
  const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } }, k = new Pdf.Book(Pdf.sample()); k.do('', (t) => Pdf.addMark(t, k.doc.pages[0].ref, { kind: 'note', rect: [10, 10, 30, 30], text: 'Hushhush', color: [1, 1, 0] })); const base = k.bytes();
  const all = (b) => { const d = new Pdf.Doc(b); let s = Pdf.raw(b); for (const n of d.numbers()) { const x = d.get(new Pdf.Ref(n)); s += x instanceof Pdf.Stream ? Pdf.raw(x.data()) : Pdf.write(x); } return s; }, make = (f) => { const q = new Pdf.Book(base); q.do('', (t) => f(t, q)); return q.bytes(); };
  const hid = run(Pdf.WORK.dropHidden(base, { kinds: ['marks'] })).bytes, black = run(Pdf.WORK.blackout(base, { map: [[0, [[80, 560, 500, 760]]]] })).bytes; check('it was there before', /Hushhush/.test(all(base)) && /covers the/.test(all(base)));
  for (const [n, y] of [['a mark', make((t, q) => Pdf.addMark(t, q.doc.pages[0].ref, { kind: 'text', rect: [10, 10, 90, 30], text: 'Mine', color: [0] }))], ['a turned page', make((t) => Pdf.turnPages(t, [1], 90))]]) for (const [w, x, r] of [['a note', hid, /Hushhush/], ['blacked out words', black, /covers the/]]) for (const o of [Pdf.merge(base, x, y), Pdf.merge(base, y, x)]) check(`${w} stay away beside ${n}`, !r.test(all(o)));
}
done();
