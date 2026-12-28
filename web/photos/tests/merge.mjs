// Two people change the albums and what is said about pictures at random, and the versions are merged. node web/photos/tests/merge.mjs [how many] [first seed]
import { P, F, J, text, random, tests } from './load.mjs';
const t = tests('merge'), N = +process.argv[2] || 6000, FIRST = +process.argv[3] || 1, M = P.merging;
const DAYS = ['2020-01-02', '2021-03-04T05:06:07', '2022-02-03T10:00:00', '2023-12-31T23:59:59'];

function edits(R, doc, n, who) {
  const b = F.read(F.write(doc)); let i = 0;
  const word = () => `${who}${i++}`, ids = Array.from({ length: 9 }, (_, k) => `f${k}`), put = (p) => (F.isPlain(p) ? b.pics.delete(p.id) : b.pics.set(p.id, p)), get = (id) => b.pics.get(id) || F.EMPTY(id);
  if (R.yes(0.3)) b.show = F.show({ ...b.show, ...R.of([{ secs: 2 + R.int(9) }, { order: R.of(['old', 'new', 'mixed']) }, { fill: R.int(2) }, { films: R.int(4) - 1 }, { later: word() }]) });
  for (let k = 0; k < n; k++) {
    const id = R.of(R.yes(0.6) ? ids.slice(0, 3) : ids), p = get(id), a = b.albums.get(R.of([...b.albums.keys()])), act = R.int(a ? 15 : 8);
    if (act === 0) put(F.pic({ ...p, star: !p.star })); else if (act === 1) put(F.pic({ ...p, hide: !p.hide }));
    else if (act <= 3) { const l = p.note ? p.note.split('\n') : [], at = R.int(l.length + 1); if (R.yes(0.7)) l.splice(at, 0, word()); else l.splice(at, 1); put(F.pic({ ...p, note: l.join('\n') })); }
    else if (act === 4) put(F.pic({ ...p, when: R.yes(0.8) ? R.of(DAYS) : undefined })); else if (act === 5) put(F.pic({ ...p, place: [R.int(90), R.int(180)] })); else if (act === 6) put(F.pic({ ...p, was: word() }));
    else if (act === 7) { const x = F.album({ id: `a${word()}`, name: word(), pics: new Map() }); b.albums.set(x.id, F.joined(x, ids.filter(() => R.yes(0.4)))); }
    else if (act === 8) b.albums.set(a.id, F.changed(a, { name: word() })); else if (act === 9) { if (R.yes(0.4)) b.albums.delete(a.id); }
    else if (act <= 11) b.albums.set(a.id, F.joined(a, ids.filter(() => R.yes(0.3)))); else if (act === 12) b.albums.set(a.id, F.without(a, ids.filter(() => R.yes(0.3))));
    else if (act === 13 && a.pics.size > 1) { const now = F.sorted(a); b.albums.set(a.id, F.moved(a, now, now.filter(() => R.yes(0.3)), R.yes(0.7) ? R.of(now) : null)); }
    else if (act === 14) { if (a.pics.size) b.albums.set(a.id, F.changed(a, { cover: R.of([...a.pics.keys()]) })); else b.out = R.yes(0.5) ? [...new Set([...b.out, R.of(['d1', 'd2', 'd3'])])].sort() : b.out.slice(1); }
  }
  return b;
}
const words = (s) => new Set(String(s).match(/[xyb]\d+/g) || []);
let looked = 0, orders = 0;
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), b = edits(R, F.make(), 3 + R.int(20), 'b'), x = edits(R, b, 1 + R.int(12), 'x'), y = edits(R, b, 1 + R.int(12), 'y'), [B, X, Y] = [b, x, y].map(F.write), s = `seed ${seed}: `;
  let m; try { m = P.merge(B, X, Y); } catch (e) { t.check(s + 'merges', false, e.stack); continue; }
  t.check(s + 'the other way round', text(m) === text(P.merge(B, Y, X)), [text(m), text(P.merge(B, Y, X))]);
  t.check(s + 'one side only', text(P.merge(B, X, B)) === text(X) && text(P.merge(B, B, X)) === text(X) && text(P.merge(B, X, X)) === text(X));
  t.check(s + 'the result is written the same again', text(F.write(F.read(m))) === text(m), [text(m), text(F.write(F.read(m)))]);
  t.check(s + 'merged again with a side it has already', text(P.merge(X, m, X)) === text(m));
  const D = F.read(m);
  for (const [A, O] of [[x, y], [y, x]]) {
    for (const id of new Set([...A.pics.keys(), ...b.pics.keys()])) {
      const [o, p, q, r] = [b, A, O, D].map((d) => d.pics.get(id) || F.EMPTY(id));
      looked++;
      for (const k of ['star', 'hide', 'place', 'was', 'when']) if (J(p[k]) !== J(o[k])) t.check(s + `${k} of ${id}`, J(r[k]) === J(p[k]) || J(q[k]) !== J(o[k]), [o, p, q, r]);
      if (p.when && p.when !== o.when) t.check(s + `the date of ${id} is still somewhere`, r.when === p.when || r.also?.includes(p.when), [o, p, q, r]);
      for (const w of words(p.note)) if (!words(o.note).has(w)) t.check(s + `${w} is lost`, words(r.note).has(w), [o, p, q, r]);
      for (const w of words(o.note)) if (!words(p.note).has(w) && words(q.note).has(w) && q.note === o.note) t.check(s + `${w} is back`, !words(r.note).has(w), [o, p, q, r]);
    }
    for (const [id, a] of A.albums) {
      const o = b.albums.get(id), q = O.albums.get(id), r = D.albums.get(id);
      if (!o) { t.check(s + `the album ${id} is lost`, !!r); continue; }
      const added = [...a.pics.keys()].filter((i) => !o.pics.has(i)), gone = [...o.pics.keys()].filter((i) => !a.pics.has(i));
      if (added.length || a.name !== o.name) { t.check(s + `the album ${id} was changed and is gone`, !!r); if (r) { t.check(s + `new ones of ${id}`, added.every((i) => r.pics.has(i)), [o, a, q, r].map((z) => z && F.lineOf(z))); if (a.name !== o.name) t.check(s + `the name of ${id}`, r.name.split(' / ').includes(a.name), r.name); } }
      if (r) t.check(s + `what was taken out of ${id} stays out`, gone.every((i) => !r.pics.has(i)), [o, a, q, r].map((z) => z && F.lineOf(z)));
      // An order that only one side changed is the order of the result, for the pictures both have.
      if (r && q && a.by === 'own' && (o.by !== 'own' || J([...o.pics]) !== J([...a.pics])) && F.lineOf(q) === F.lineOf(o)) { orders++; t.check(s + `the order of ${id}`, J(F.sorted(r)) === J(F.sorted(a))); }
    }
    for (const [id, o] of b.albums) if (!A.albums.has(id) && O.albums.has(id) && F.lineOf(O.albums.get(id)) === F.lineOf(o)) t.check(s + `the album ${id} is back`, !D.albums.has(id));
    for (const v of b.out) if (!A.out.includes(v)) t.check(s + `the folder ${v} is back`, !D.out.includes(v) || !b.out.includes(v));
  }
  t.check(s + 'covers are in their albums', [...D.albums.values()].every((a) => !a.cover || a.pics.has(a.cover)));
}
t.say(`${N} pairs, ${looked} pictures and ${orders} orders compared`);

// The files with what Photos knows
for (let seed = FIRST; seed < FIRST + N / 3; seed++) {
  const R = random(seed), S = P.small, G = P.facts;
  const some = (d, n) => { const o = { facts: new Map(d.facts), packs: new Map(d.packs) }; for (let i = 0; i < n; i++) { const id = `f${R.int(9)}`; if (R.yes(0.2)) o.facts.delete(id); else o.facts.set(id, P.fact({ id, is: String(R.int(1e6)), t: R.int(1e9), how: 1 + R.int(4), w: 1 + R.int(99), h: 1 + R.int(99), kind: 'jpeg', pack: R.yes(0.7) ? `pack${R.int(3)}` : '', camera: R.of(['', 'A', 'B']), lat: R.yes(0.5) ? R.int(90) : null, lon: 5, zone: R.yes(0.5) ? 60 : null })); } for (const f of o.facts.values()) if (f.pack && !o.packs.has(f.pack)) o.packs.set(f.pack, `d${R.int(99)}`); return o; };
  const b = some(G.make(), 9), x = some(b, 1 + R.int(6)), y = some(b, 1 + R.int(6)), [B, X, Y] = [b, x, y].map(G.write), m = G.merge(B, X, Y);
  t.check(`facts ${seed}: the other way round`, text(m) === text(G.merge(B, Y, X))); t.check(`facts ${seed}: one side`, text(G.merge(B, X, B)) === text(X) && text(G.merge(B, B, X)) === text(X)); t.check(`facts ${seed}: the same again`, text(G.write(G.read(m))) === text(m));
  for (const [id, f] of G.read(m).facts) t.check(`facts ${seed}: from one of them`, [x, y].some((d) => d.facts.has(id) && J(d.facts.get(id)) === J(f)), [f, x.facts.get(id), y.facts.get(id)]);
  const tiny = (d, n) => { const o = new Map(d); for (let i = 0; i < n; i++) { const id = `f${R.int(9)}`; if (R.yes(0.2)) o.delete(id); else o.set(id, { is: String(R.int(1e6)), data: Uint8Array.from({ length: R.int(20) }, () => R.int(256)) }); } return o; };
  const bs = tiny(new Map(), 9), [B2, X2, Y2] = [bs, tiny(bs, 1 + R.int(6)), tiny(bs, 1 + R.int(6))].map((pics) => S.write({ key: 'abcd', pics })), m2 = S.merge(B2, X2, Y2);
  t.check(`small ${seed}: the other way round`, !M.compare(m2, S.merge(B2, Y2, X2))); t.check(`small ${seed}: one side`, !M.compare(S.merge(B2, X2, B2), X2) && !M.compare(S.merge(B2, B2, X2), X2)); t.check(`small ${seed}: the same again`, !M.compare(S.write(S.read(m2)), m2));
}
t.end();
