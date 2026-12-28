// Three people edit one file at random without hearing of each other, and the results are merged in every order. As long as nobody takes
// rows, columns or sheets away or sorts, every order gives the same bytes. If somebody does, a size or a look can depend on the order, but
// nothing typed is lost, and when the results meet they are the same again. node web/sheets/tests/three.mjs [how many] [first seed]
import { S, random, step, text } from './random.mjs';

const N = +process.argv[2] || 900, FIRST = +process.argv[3] || 1;
let bad = 0, clashes = 0, differ = 0;
const fail = (seed, why) => { if (bad++ < 6) console.log(`BAD  seed ${seed}: ${why}`); };
const takes = (l) => l.some((x) => x.t === 'remove' || x.t === 'order' || x.t === 'sheet' || (x.t === 'prop' && x.what === 'merged'));
function edit(R, bytes, n, who, calm) { const b = S.Book.open(bytes); let i = 0; const word = () => `${who}${i++}`; for (let k = 0; k < n; k++) { const l = step(R, b, word); if (!calm || !takes(l)) b.apply(l); } b.run(); return b.bytes(); }
/** What is typed, and not the values that a filter hides. */
const words = (bytes) => new Set(text(bytes).replace(/\\n/g, " ").replace(/"hide":\[[^\]]*\]/g, '').match(/\b[xyz]\d+\b/g));
const t0 = performance.now();
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), calm = seed % 2 === 0, base = edit(R, S.blank(), 5 + R.int(25), 'b'), sides = ['x', 'y', 'z'].map((w) => edit(R, base, 1 + R.int(9), w, calm)), [x, y, z] = sides;
  const m = (a, b) => S.merge(base, a, b);
  let all;
  try { all = [m(m(x, y), z), m(m(x, z), y), m(m(y, z), x), m(z, m(y, x))]; } catch (e) { fail(seed, `merging threw ${e.stack}`); continue; }
  const t = all.map(text), i = t.findIndex((a) => a !== t[0]);
  if (i > 0) {
    differ++;
    const p = t[0].split('\n'), q = t[i].split('\n'), k = p.findIndex((l, j) => l !== q[j]);
    if (calm) fail(seed, `another order gives something else: ${p[k]?.slice(0, 260)}  AND  ${q[k]?.slice(0, 260)}`);
    const met = m(all[0], all[i]);
    if (text(met) !== text(m(all[i], all[0])) || text(m(met, all[0])) !== text(met) || text(m(all[i], met)) !== text(met)) fail(seed, 'the results don’t come together again');
    all.push(met);
  }
  const old = words(base);
  for (const side of sides) for (const w of words(side)) if (!old.has(w)) for (const [k, a] of all.entries()) if (!words(a).has(w)) fail(seed, `${w} is lost in order ${k}`);
  try { const b = S.Book.open(all[0]); b.run(); b.bytes(); } catch (e) { fail(seed, `the result can’t be opened: ${e.stack}`); }
  if (/,\["[^\]]*\]\]/.test(t[0])) clashes++;
}
console.log(`${bad ? 'BAD ' : 'ok  '} ${N} times three people, ${clashes} with clashes, ${differ} where the order showed, ${bad} wrong, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
