// Two people edit one file at random and the results are merged. node web/sheets/tests/merge.mjs [how many] [first seed]
import { S, random, step, text } from './random.mjs';

const N = +process.argv[2] || 1200, FIRST = +process.argv[3] || 1;
let bad = 0;
const fail = (seed, why) => { if (bad++ < 8) console.log(`BAD  seed ${seed}: ${why}`); };
function edit(R, bytes, n, who) { const b = S.Book.open(bytes); let i = 0; const word = () => `${who}${i++}`; for (let k = 0; k < n; k++) b.apply(step(R, b, word)); b.run(); return b.bytes(); }
/** Every value, note, name and title in a file, with where it is. */
function all(bytes) {
  const d = S.readFile(bytes), at = new Map(), any = new Set();
  for (const [id, s] of d.sheets) { any.add(s.name); for (const c of s.charts.values()) if (c.title) any.add(c.title); for (const m of Object.values(s.things)) for (const x of m.values()) for (const [k, w] of Object.entries(x)) { if (k === 'name' || k === 'text') any.add(w); if (k[0] === '+') any.add(w[2]); } for (const r in s.cells) for (const c in s.cells[r]) { const [v, st, n, x] = S.openCell(s.cells[r][c]); at.set(`${id}!${c},${r}`, { v, st: st || '', n: n || '', x: x || [] }); } }
  for (const [, v] of d.kept) any.add(v);
  for (const n of d.names.values()) any.add(n[1]);
  return { d, at, any };
}
const t0 = performance.now();
let clashes = 0, cells = 0;
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), base = edit(R, S.blank(), 5 + R.int(30), 'b'), one = edit(R, base, 1 + R.int(12), 'x'), two = edit(R, base, 1 + R.int(12), 'y');
  let m;
  try { m = S.merge(base, one, two); } catch (e) { fail(seed, `merging threw ${e.stack}`); continue; }
  if (text(m) !== text(S.merge(base, two, one))) fail(seed, 'the other way round gives something else');
  if (text(S.merge(base, one, base)) !== text(one) || text(S.merge(base, base, one)) !== text(one) || text(S.merge(base, one, one)) !== text(one)) fail(seed, 'nothing changed on one side, but the result isn’t the other');
  let again;
  try { const b = S.Book.open(m); b.run(); again = b.bytes(); } catch (e) { fail(seed, `the result can’t be opened: ${e.stack}`); continue; }
  // An area may end at a row that one side took away. Once it is open it is written with an end that exists, and it is the same area.
  const plain = (t) => text(t).replace(/"range":"[^"]*"/g, '').replace(/"on":\[[^\]]*(?:\][^\]"]*"[^\]]*)*\]/g, '').replace(/"(a|b|f)":"=[^"]*"/g, '').replace(/"merged":\{[^}]*\},?/g, ''), areas = (t) => JSON.stringify(S.Book.open(t).sheets.map((s) => [s.merged.map((a) => [a.r1, a.c1, a.r2, a.c2].join()).sort(), [...s.charts].map(([k, v]) => [k, v.range && [v.range.sheet.id, v.range.r1, v.range.c1, v.range.r2, v.range.c2]]), Object.values(s.things).map((m) => [...m].map(([k, v]) => [k, v.on && v.on.map((a) => [a.r1, a.c1, a.r2, a.c2]), v.f && Object.values(v.f).map((f) => f.key)]))]));
  if (plain(again) !== plain(m)) fail(seed, 'the result is written differently once it was open');
  if (areas(again) !== areas(m)) fail(seed, `the areas are others once it was open: ${areas(m)} ${areas(again)}`);
  if (text(S.Book.open(again).bytes()) !== text(again)) fail(seed, 'it is written differently the second time');
  const B = all(base), M = all(m), sides = [all(one), all(two)];
  sides.forEach((A, i) => {
    const O = sides[1 - i];
    for (const [k, e] of A.at) {
      const was = B.at.get(k), now = M.at.get(k), theirs = O.at.get(k); cells++;
      if (e.v !== null && !(was && was.v === e.v)) { // typed here
        if (!now) fail(seed, `${JSON.stringify(e.v)} at ${k} is lost`);
        else if (now.v !== e.v) { clashes++; if (!now.x.includes(e.v)) fail(seed, `${JSON.stringify(e.v)} at ${k} can’t be found any more`); if (!theirs || theirs.v === (was ? was.v : null)) fail(seed, `${k} changed on one side only, and shows something else`); }
      }
      if (e.n && e.n !== was?.n && !now?.n.includes(e.n)) fail(seed, `the note ${e.n} is lost`);
      if (e.st !== (was?.st || '') && now && theirs && theirs.st === (was?.st || '') && now.st !== e.st) fail(seed, `the style at ${k} is lost`);
    }
    for (const w of A.any) if (/^[xy]\d/.test(w) && !B.any.has(w) && !M.any.has(w)) fail(seed, `${w} is lost`);
    for (const [k, was] of B.at) if (was.v !== null && !A.at.has(k) && O.at.has(k) && O.at.get(k).v === was.v && O.at.get(k).n === was.n && M.at.get(k)?.v === was.v) { const [id, c, r] = k.split(/[!,]/), a = A.d.sheets.get(id), there = (x, i) => (i.includes('+') ? x.fresh.has(i) : !x.gone.has(+i)); /* a row that was taken away comes back with all of it if the other side typed there */ if (a && O.d.sheets.has(id) && there(a.rows, r) && there(a.cols, c)) fail(seed, `${k} was emptied, and is back`); }
  });
}
// Without a common start nothing is lost either.
{ const R = random(5), a = edit(R, S.blank(), 20, 'x'), b = edit(R, S.blank(), 20, 'y'); for (const base of [null, new Uint8Array()]) if (text(S.merge(base, a, b)) !== text(S.merge(base, b, a))) fail(0, 'without a start the sides matter'); }
console.log(`${bad ? 'BAD ' : 'ok  '} ${N} merges, ${cells} cells looked at, ${clashes} clashes, ${bad} wrong, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
