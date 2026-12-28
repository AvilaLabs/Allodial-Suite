// The order of rows, against a plain list that does the same the slow way, and what files made to be costly may cost. node web/sheets/tests/axis.mjs
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../csv.js'), enc = new TextEncoder();
let wrong = 0, checks = 0;
const same = (what, a, b) => { checks++; if (JSON.stringify(a) !== JSON.stringify(b)) { if (wrong++ < 6) console.log('BAD ', what, JSON.stringify(a)?.slice(0, 300), JSON.stringify(b)?.slice(0, 300)); } };
const MOST = 60, set = (m) => JSON.stringify([...m].map(([k, v]) => [String(k), v]).sort());

for (let seed = 1; seed <= 1500; seed++) {
  let a = Math.imul(seed, 2654435761) >>> 0; const R = () => { a = (Math.imul(a ^ (a >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return a / 2 ** 32; }, I = (n) => Math.floor(R() * n);
  let A = new S.Axis(1048576, 24), l = Array.from({ length: 400 }, (_, i) => i), at = new Map();
  const place = (id) => at.get(id) ?? id;
  for (let k = 0; k < 25; k++) {
    const p = I(MOST), n = 1 + I(6), what = I(5);
    if (what < 2) { const ids = S.between(p ? A.slot(p - 1) : null, A.slot(p), n); A.insert(p, ids); l.splice(p, 0, ...ids); } else if (what === 2) { A.remove(p, n); for (const id of l.splice(p, n)) { at.delete(id); A.at.delete(id); } A.close(); } else if (what === 3) {
      const slots = l.slice(p, p + n).map(place), ids = l.slice(p, p + n).sort(() => R() - 0.5);
      ids.forEach((id, i) => { if (id === slots[i]) { at.delete(id); A.at.delete(id); } else { at.set(id, slots[i]); A.at.set(id, slots[i]); } }); l.splice(p, n, ...ids); A.put(ids.map((id, i) => [p + i, id]));
    } else { const x = S.axisInto(A), B = S.axisFrom(x, 1048576, 24), y = S.axisInto(B); same(`${seed} written and read`, [[...x.fresh].sort(), x.gone.l, set(x.at)], [[...y.fresh].sort(), y.gone.l, set(y.at)]); A = B; }
    const got = Array.from({ length: 200 }, (_, i) => A.id(i));
    same(`${seed} order`, got, l.slice(0, 200));
    for (let i = 0; i < 6; i++) { const q = I(120); same(`${seed} pos`, A.pos(l[q]), q); same(`${seed} find`, A.find(place(l[q])), { i: q, live: true }); }
    const lost = I(120), is = l.some((id) => place(id) === lost), next = l.findIndex((id) => S.order(place(id), lost) > 0); // a place where nothing is
    if (!is) same(`${seed} a place that is gone`, A.find(lost), { i: next, live: false });
    if (A.parts.some((x, i) => x.p !== (i ? A.parts[i - 1].p + A.parts[i - 1].n : 0) || (x.list && x.list.length !== x.n))) same(`${seed} parts`, A.parts, 'in a row');
  }
}
console.log(`ok   ${checks} checks of the order of rows`);

// Small files that would cost a lot if every row were written out. Each has to be done, or refused, in a moment.
const N = 1000, name = (i) => 'A' + String(i).padStart(4, '0') + '1';
const make = (f, n = N) => enc.encode(JSON.stringify({ allodial: 'sheets', version: 1, styles: {}, names: {}, sheets: Object.fromEntries(Array.from({ length: n }, (_, i) => ['s' + i, { name: 'S' + i, order: name(i), ...f(i) }])) }));
const far = { gone: () => ({ rows: { gone: '0-1048570' } }), 'a row after the last': () => ({ rows: { new: ['1048575+aa'] } }), 'the last row': () => ({ cells: { 1048575: { 0: 1 } } }), 'five rows far apart': () => ({ cells: { 9: { 0: 1 }, 5000: { 0: 1 }, 25000: { 0: 1 }, 200000: { 0: 1 }, 1048575: { 0: '=SUM([$0,$0:$0,$200000])' } } }), 'the last column': () => ({ cells: { 0: { 16383: 1 } } }) };
const time = (what, most, f) => { const t = performance.now(); let say = 'done'; try { f(); } catch (e) { say = e.message; } const ms = Math.round(performance.now() - t); console.log(`${ms < most ? 'ok  ' : 'BAD '} ${what}: ${say} in ${ms} ms`); if (ms >= most) wrong++; };
for (const [k, f] of Object.entries(far)) {
  time(`${k}, ${N} times, opened and written`, 15000, () => { const b = S.Book.open(make(f)); b.run(); b.bytes(); });
  time(`${k}, merged`, 15000, () => S.merge(make(f), make((i) => ({ ...f(i), frozen: [1, 0] })), make((i) => ({ ...f(i), plain: true }))));
}
time('100,000 rows with one cell in the last column', 15000, () => S.Book.open(make(() => ({ cells: Object.fromEntries(Array.from({ length: 1e5 }, (_, i) => [i, { 16383: 1 }])) }), 1)));
const tall = () => ({ merged: Object.fromEntries(Array.from({ length: 16000 }, (_, i) => [`${i},0`, `${i},5000`])) });
time('16,000 tall merged areas, merged', 15000, () => S.merge(make(tall, 1), make((i) => ({ ...tall(i), frozen: [1, 0] }), 1), make((i) => ({ ...tall(i), plain: true }), 1)));
time('and opened', 15000, () => { const b = S.Book.open(make(tall, 1)); b.run(); b.bytes(); });
console.log(`== axis: ${wrong} wrong, ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
process.exit(wrong ? 1 : 0);
