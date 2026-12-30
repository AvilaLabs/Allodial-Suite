// The text of a formula that goes down a column is read only once. This compares that with reading each one by itself, also where a range
// has one fixed end and turns around on the way, and after rows were moved, put in and taken out. node web/sheets/tests/again.mjs
import { S, random, step } from './random.mjs';
let bad = 0, n = 0, seed = 7;
const rnd = (k) => (seed = (seed * 48271) % 2147483647) % k, pick = (l) => l[rnd(l.length)], d = () => (rnd(2) ? '$' : '');
const at = (r) => `${d()}${pick(['A', 'B', 'C', 'D', 'E'])}${d()}${r + 1}`;
const near = (r) => (rnd(3) ? r : rnd(40)), ref = (r) => pick([() => at(near(r)), () => `${at(near(r))}:${at(near(r))}`, () => 'B:B', () => '$C:D', () => '3:3'])();
for (let round = 0; round < 60; round++) {
  const b = S.Book.open(S.blank()), s = b.sheets[0];
  // The same few formulas in many rows, with each reference either fixed or going along.
  const shapes = Array.from({ length: 6 }, () => ({ c: rnd(6), a: d(), b: d(), x: rnd(40), y: rnd(40), two: rnd(3) > 0, own: rnd(2) }));
  const steps = [];
  for (const { c, a, b: e, x, y, two, own } of shapes) for (let r = 0; r < 40; r++) {
    const t = two ? `SUM(A${a}${(a ? x : r) + 1}:B${e}${(e ? y : r) + 1})` : own ? `${ref(r)}+1` : `D${a}${(a ? x : r) + 1}*2`, f = b.parse(t, s, r, c);
    if (!f.wrong) steps.push({ t: 'cell', s: s.id, r, c, e: S.encode(f, s.id, r, c, b.places), f });
  }
  b.apply(steps);
  const R = random(round);
  if (round % 2) for (let i = 0; i < 25; i++) b.apply(step(R, b, () => 'word'));
  const bytes = b.bytes(), one = S.Book.open(bytes), own = S.Book.prototype.decode;
  S.Book.prototype.decode = function (src, cell) { return S.decode(src, cell.sheet.id, cell.r, cell.c, this.places, this.formulas); };
  const all = S.Book.open(bytes);
  S.Book.prototype.decode = own;
  for (const k in all.sheets) all.sheets[k].each((x) => {
    const y = one.sheets[k].rows[x.r].cells[x.c]; n++;
    if ((x.f?.key ?? null) !== (y.f?.key ?? null) || x.lost !== y.lost || (x.f && all.formulaText(x) !== one.formulaText(y))) { bad++; if (bad < 9) console.log('BAD ', x.r, x.c, x.src, x.f && all.formulaText(x), y.f && one.formulaText(y)); }
  });
}
console.log(`${n} cells, ${bad} bad`);
process.exit(bad || n < 1000 ? 1 : 0);
