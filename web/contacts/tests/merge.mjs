// Two people change one book at random and the versions are merged. node web/contacts/tests/merge.mjs [how many] [first seed]
import { C, F, J, text, bytes, random, tests } from './load.mjs';
const t = tests('merge'), N = +process.argv[2] || 6000, FIRST = +process.argv[3] || 1, { KINDS, PARTS } = F;

function edits(R, book, n, who) {
  const b = F.read(F.write(book)); let i = 0;
  const word = () => `${who}${i++}`, ids = () => [...b.people.keys()], put = (p) => b.people.set(p.id, p), id = (k) => `${k}${who}${i++}`;
  for (let k = 0; k < n; k++) {
    const p = b.people.get(R.of(R.yes(0.7) ? ids().slice(0, 2) : ids())), act = R.int(p ? 17 : 1);
    if (act === 0 || !p) put(F.person({ id: id('p'), name: { first: word(), last: R.yes(0.6) ? word() : '' }, tel: [{ id: id('i'), label: 'mobile', value: word() }] }));
    else if (act <= 2) put(F.with(p, { name: { ...p.name, [R.of(['first', 'last', 'middle', 'nick', 'as'])]: R.yes(0.85) ? word() : '' } }));
    else if (act <= 6) {
      const kind = R.of(KINDS), l = [...p[kind]], at = R.int(l.length), how = R.int(l.length ? 5 : 1), v = () => (PARTS[kind] ? Object.fromEntries(PARTS[kind].filter(() => R.yes(0.5)).map((x) => [x, word()]).concat([[PARTS[kind][0], word()]])) : word());
      if (how === 0) l.splice(R.int(l.length + 1), 0, { id: id('i'), label: R.of(['home', 'work', word()]), value: v() });
      else if (how === 1) l[at] = { ...l[at], value: PARTS[kind] ? { ...l[at].value, [R.of(PARTS[kind])]: word() } : word() };
      else if (how === 2) l[at] = { ...l[at], label: word() };
      else if (how === 3) l.splice(at, 1);
      else l.push(...l.splice(at, 1));
      put(F.with(p, { [kind]: l }));
    } else if (act <= 8) { const l = p.note ? p.note.split('\n') : []; const at = R.int(l.length + 1); if (R.yes(0.6)) l.splice(at, 0, word()); else if (R.yes(0.5) && l.length) l[Math.min(at, l.length - 1)] = word(); else l.splice(at, 1); put(F.with(p, { note: l.join('\n') })); }
    else if (act === 9) put(F.with(p, { star: p.star ? 0 : 1 }));
    else if (act === 10) { const l = id('l'); b.labels.set(l, { id: l, name: word() }); put(F.with(p, { labels: [...p.labels, l] })); }
    else if (act === 11) { const l = R.of([...b.labels.keys(), '']); if (l) put(F.with(p, { labels: p.labels.includes(l) ? p.labels.filter((x) => x !== l) : [...p.labels, l] })); }
    else if (act === 12) { const l = R.of([...b.labels.keys(), '']); if (l && R.yes(0.5)) b.labels.set(l, { id: l, name: word() }); else if (l) { b.labels.delete(l); F.tidy(b); } }
    else if (act === 13) put(F.with(p, { gone: p.gone ? 0 : 1000 + R.int(1000) }));
    else if (act === 14) { if (p.gone) { b.people.delete(p.id); F.tidy(b); } else put(F.with(p, { pics: [{ type: 'image/png', data: bytes(word()) }, ...(R.yes(0.5) ? p.pics : [])] })); }
    else if (act === 15) put(F.with(p, { vcard: [...p.vcard, `X-${word()}:1`] }));
    else { const o = R.of(ids()); if (o !== p.id) { b.apart = [...b.apart, [p.id, o]]; F.tidy(b); } else b.sort = b.sort === 'last' ? 'first' : 'last'; }
  }
  b.seen = {};
  return b;
}
/** Every word in a person, with where it is. */
function facts(p) {
  const m = new Map(), put = (k, v) => { if (v !== undefined && v !== '') m.set(k, v); };
  for (const [k, v] of Object.entries(p.name)) put(`name.${k}`, v);
  for (const k of KINDS) for (const i of p[k]) { put(`${k}.${i.id}.label`, i.label); if (PARTS[k]) for (const [q, v] of Object.entries(i.value)) put(`${k}.${i.id}.${q}`, v); else put(`${k}.${i.id}`, i.value); }
  put('star', p.star); put('gone', p.gone ? 'gone' : '');
  for (const l of p.labels) put(`labels.${l}`, l); for (const x of p.vcard) put(`raw.${x}`, x); for (const x of p.pics) put(`pic.${x.sum}`, text(x.data));
  return m;
}
const wordsIn = (s) => new Set(String(s).match(/[xyb]\d+/g) || []);
const allWords = (d) => wordsIn([...d.people.values()].map((p) => F.lineOf(p) + p.pics.map((x) => ' ' + text(x.data)).join()).join() + [...d.labels.values()].map((l) => l.name).join());
let clashes = 0, looked = 0, back = 0;
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), b = edits(R, F.make(), 3 + R.int(16), 'b'), x = edits(R, b, 1 + R.int(12), 'x'), y = edits(R, b, 1 + R.int(12), 'y'), [B, X, Y] = [b, x, y].map(F.write);
  let m;
  try { m = C.merge(B, X, Y); } catch (e) { t.check(`seed ${seed} merges`, false, e.stack); continue; }
  const s = `seed ${seed}: `;
  t.check(s + 'the other way round', text(m) === text(C.merge(B, Y, X)), [text(m), text(C.merge(B, Y, X))]);
  t.check(s + 'one side only', text(C.merge(B, X, B)) === text(X) && text(C.merge(B, B, X)) === text(X) && text(C.merge(B, X, X)) === text(X));
  t.check(s + 'the result is written the same again', text(F.write(F.read(m))) === text(m), [text(m), text(F.write(F.read(m)))]);
  t.check(s + 'merged again with a side it has already', text(C.merge(X, m, X)) === text(m));
  const M = F.read(m);
  for (const [A, O, who] of [[x, y, 'x'], [y, x, 'y']]) {
    // A word typed on one side is there, unless its person was taken away on that side and not touched on the other.
    const words = allWords(M), here = allWords(A);
    for (const w of here) if (w[0] === who) t.check(s + `${w} is lost`, words.has(w), text(m));
    for (const [id, p] of A.people) {
      const o = b.people.get(id), q = O.people.get(id), r = M.people.get(id);
      if (!o) { t.check(s + `${id} is lost`, !!r); continue; }
      const mine = facts(p), was = facts(o), theirs = q ? facts(q) : new Map(), now = r ? facts(r) : new Map(), edited = [...mine].some(([k, v]) => k !== 'gone' && !k.startsWith('labels.') && was.get(k) !== v);
      if (edited && !p.gone) t.check(s + `${id} was edited and is gone`, r && !r.gone, [F.lineOf(o), F.lineOf(p), q && F.lineOf(q), r && F.lineOf(r)]);
      if (edited && (!q || (q.gone && !o.gone)) && r) back++;
      if (!r || !q) continue;
      for (const [k, v] of mine) {
        looked++;
        if (was.get(k) === v || k === 'gone') continue;
        if (k.startsWith('labels.')) { t.check(s + `the label ${v} of ${id}`, now.has(k) || !M.labels.has(v)); continue; }
        if (now.get(k) === v) continue;
        const other = theirs.get(k);
        if (/label$/.test(k)) { t.check(s + `${k} of ${id}`, String(now.get(k)).split(' / ').includes(v), [now.get(k), v]); continue; }
        // Shown is something else, so the other side has to have changed the same thing, and this one is kept next to it.
        const item = k.split('.').slice(0, 2).join('.'), touched = k.startsWith('name.') ? other !== was.get(k) : [...new Set([...was.keys(), ...theirs.keys()])].some((z) => z.startsWith(item) && theirs.get(z) !== was.get(z));
        clashes++; t.check(s + `${k} of ${id} was changed on one side only and shows something else`, touched, [v, now.get(k)]); t.check(s + `${v} isn’t with ${id}`, wordsIn(F.lineOf(r)).has(v) || k === 'star', F.lineOf(r));
      }
      // What was taken out here and not touched there stays out.
      for (const [k, v] of was) if (!mine.has(k) && theirs.get(k) === v && !/^name|label$/.test(k) && k !== 'gone') { const item = k.split('.').slice(0, 2).join('.'), whole = [...new Set([...was.keys(), ...theirs.keys()])].filter((z) => z.startsWith(item)).every((z) => theirs.get(z) === was.get(z)); if (whole) t.check(s + `${k} of ${id} was taken out and is back`, !now.has(k), [v, now.get(k)]); }
    }
    for (const [id, o] of b.people) if (!A.people.has(id) && O.people.has(id) && F.lineOf(O.people.get(id)) === F.lineOf(o)) t.check(s + `${id} was taken away and is back`, !M.people.has(id));
    for (const l of M.people.values()) t.check(s + 'labels point to something', l.labels.every((i) => M.labels.has(i)));
  }
  if (!(seed % 10)) for (const none of [null, new Uint8Array()]) t.check(s + 'without a common start', text(C.merge(none, X, Y)) === text(C.merge(none, Y, X)) && [...allWords(x), ...allWords(y)].every((w) => allWords(F.read(C.merge(none, X, Y))).has(w)));
}
t.say(`${N} merges, ${looked} fields looked at, ${clashes} changed on both sides, ${back} people deleted on one side and edited on the other`);

// By hand, as docs/CONTACTS.md says it.
{
  const p = F.person({ id: 'a', name: { first: 'Ana', last: 'Ruiz' }, tel: [{ id: 't', label: 'home', value: '1' }], addr: [{ id: 'q', label: 'home', value: { street: 'Old 1', city: 'Graz' } }], note: 'one\ntwo' });
  const book = (...l) => F.write(F.make({ people: new Map(l.map((q) => [q.id, q])) })), m = (a, b) => F.read(C.merge(book(p), book(...a), book(...b))).people.get('a'), W = (c) => F.with(p, c);
  t.same('two fields', [m([W({ name: { first: 'Anna', last: 'Ruiz' } })], [W({ tel: [{ id: 't', label: 'home', value: '2' }] })])].map((r) => [r.name.first, r.tel[0].value]), [['Anna', '2']]);
  t.same('the same number', m([W({ tel: [{ id: 't', label: 'home', value: '3' }] })], [W({ tel: [{ id: 't', label: 'home', value: '2' }] })]).tel.map((i) => i.value), ['2', '3']);
  t.same('the same name', [m([W({ name: { first: 'Anna', last: 'Ruiz' } })], [W({ name: { first: 'Anita', last: 'Ruiz' } })])].map((r) => [r.name.first, r.also]), [['Anita', [['first', 'Anna']]]]);
  t.same('two parts of an address', m([W({ addr: [{ id: 'q', label: 'home', value: { street: 'New 2', city: 'Graz' } }] })], [W({ addr: [{ id: 'q', label: 'home', value: { street: 'Old 1', city: 'Graz', code: '8010' } }] })]).addr.map((i) => i.value), [{ street: 'New 2', city: 'Graz', code: '8010' }]);
  t.same('the same part of an address', m([W({ addr: [{ id: 'q', label: 'home', value: { street: 'New 2', city: 'Graz' } }] })], [W({ addr: [{ id: 'q', label: 'home', value: { street: 'New 3', city: 'Wien' } }] })]).addr.map((i) => i.value.street), ['New 2', 'New 3']);
  t.same('two lines of a note', m([W({ note: 'ONE\ntwo' })], [W({ note: 'one\ntwo\nthree' })]).note, 'ONE\ntwo\nthree');
  t.same('deleted and edited', [m([], [W({ note: 'x' })])].map((r) => [r.gone, r.note]), [[undefined, 'x']]);
  t.same('put away and edited', [m([W({ gone: 5 })], [W({ note: 'x' })])].map((r) => [r.gone, r.note]), [[undefined, 'x']]);
  // Two who are the same, joined on two computers. Whoever stays on the one is the one that goes on the other, and still one has to stay.
  const two = [F.with(p, { id: 'a' }), F.with(p, { id: 'b' })], join = (stays, goes) => [C.same.join([stays, goes]), F.with(goes, { gone: 7, into: stays.id })], here = (x, y, base = two) => { const [B, X, Y] = [base, x, y].map((l) => book(...l)), l = (z) => [...F.read(z).people.values()].filter((q) => !q.gone).map((q) => q.id); t.same('the other way round', l(C.merge(B, Y, X)), l(C.merge(B, X, Y))); return l(C.merge(B, X, Y)); }, [a, b] = two;
  t.same('joined both ways', here(join(a, b), join(b, a)).length, 1);
  t.same('joined the same way', here(join(a, b), join(a, b)), ['a']);
  t.same('joined here and the one that stays deleted there', here(join(a, b), [F.with(a, { gone: 5 }), b]).length, 1);
  t.same('joined, and then deleted', here([F.with(a, { gone: 9 }), F.with(b, { gone: 7, into: 'a' })], join(a, b)), []);
  t.same('both deleted', here([F.with(a, { gone: 5 }), b], [a, F.with(b, { gone: 5 })]), []);
  const c = F.with(p, { id: 'c' }); t.same('three in a ring', here([...join(a, b), c], [a, ...join(b, c)], [a, b, c]).length >= 1, true);
  t.same('both add the same number', m([W({ tel: [...p.tel, { id: 'u', label: 'work', value: '9' }] })], [W({ tel: [...p.tel, { id: 'v', label: 'work', value: '9' }] })]).tel.map((i) => i.id), ['t', 'u']);
}
t.end();
