// PIVOT, GROUPBY and PIVOTBY against totals added up the plain way, over random tables, and how a pivot table is written down.
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../csv.js');
let seed = 7, bad = 0, n = 0;
const R = (k) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 4294967296) * k); };
const wrong = (t, ...x) => { if (bad++ < 12) console.log('BAD ', t, ...x.map((y) => JSON.stringify(y)?.slice(0, 300))); };
const near = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));

/** A sheet with these rows. */
function table(rows) {
  const b = S.Book.open(S.blank()), s = b.sheets[0];
  const put = (r, c, t) => {
    const x = { t: 'cell', s: s.id, r, c };
    if (typeof t === 'string' && t[0] === '=') { const f = b.parse(t.slice(1), s, r, c); if (f.wrong) throw new Error(`${t}: ${f.wrong}`); x.e = S.encode(f, s.id, r, c, b.places); x.f = f; } else x.e = t;
    return x;
  };
  b.apply(rows.flatMap((l, r) => l.map((v, c) => put(r, c, v))));
  b.run();
  return { b, s, set(r, c, t) { b.apply([put(r, c, t)]); b.run(); }, at(r, c) { const v = s.cell(r, c)?.val ?? null; return v?.code || v; } };
}
/** Reads a result as rows of values. */
function grid(t, r, c) { const a = t.s.cell(r, c).arr; if (!a) return [[t.at(r, c)]]; return Array.from({ length: a.h }, (_, i) => Array.from({ length: a.w }, (_, k) => t.at(r + i, c + k))); }
const add = (l) => l.reduce((a, b) => a + b, 0);
const HOW = { sum: add, average: (l) => add(l) / l.length, count: (l) => l.length, max: (l) => Math.max(...l), min: (l) => Math.min(...l) };
const empty = (v) => (v === '' || v === undefined ? null : v);

for (let round = 0; round < 400; round++) {
  const regions = ['North', 'South', 'East', 'West'].slice(0, 1 + R(4)), things = ['Apples', 'Pears', 'Plums', 'Figs'].slice(0, 1 + R(4)), h = 1 + R(40);
  const rows = Array.from({ length: h }, () => [regions[R(regions.length)], things[R(things.length)], R(1000) / 4 - 60]);
  const t = table([['Region', 'Thing', 'Amount'], ...rows]), how = Object.keys(HOW)[R(5)], fun = how.toUpperCase(), src = `$A$1:$C$${h + 1}`;
  const of = (f) => { const l = rows.filter(f).map((r) => r[2]); return l.length ? HOW[how](l) : null; };
  const rs = [...new Set(rows.map((r) => r[0]))].sort(), cs = [...new Set(rows.map((r) => r[1]))].sort();
  // One field down and one across, with totals.
  t.set(0, 5, `=PIVOT(${src},"[Region]","[Thing]","${how} [Amount]")`);
  const g = grid(t, 0, 5), top = g.findIndex((l) => l[0] === rs[0]), head = g.slice(0, top).findLast((l) => cs.every((c) => l.includes(c)));
  n++;
  if (!head) { wrong('no headings', g.slice(0, 4)); continue; }
  for (const r of rs) for (const c of cs) { const l = g.find((x, i) => i >= top && x[0] === r), v = empty(l?.[head.indexOf(c)]), w = of((x) => x[0] === r && x[1] === c); if (!near(v, w)) wrong(`PIVOT ${how} ${r} ${c}`, v, w); }
  const last = g.at(-1);
  if (!near(last.at(-1), of(() => true))) wrong('PIVOT total', last, of(() => true));
  for (const c of cs) if (!near(last[head.indexOf(c)], of((x) => x[1] === c))) wrong('PIVOT column total', last, c);
  // The same with the functions of Excel.
  t.set(0, 20, `=GROUPBY($A$2:$A$${h + 1},$C$2:$C$${h + 1},${fun},0,1)`);
  const k = grid(t, 0, 20);
  for (const r of rs) { const l = k.find((x) => x[0] === r), w = of((x) => x[0] === r); if (!near(l?.[1], w)) wrong(`GROUPBY ${fun} ${r}`, l, w); }
  if (!near(k.at(-1)[1], of(() => true))) wrong('GROUPBY total', k.at(-1));
  t.set(0, 30, `=PIVOTBY($A$2:$A$${h + 1},$B$2:$B$${h + 1},$C$2:$C$${h + 1},${fun},0)`);
  const p = grid(t, 0, 30);
  for (const r of rs) for (const c of cs) { const v = empty(p.find((x) => x[0] === r)?.[p[0].indexOf(c)]), w = of((x) => x[0] === r && x[1] === c); if (!near(v, w)) wrong(`PIVOTBY ${fun} ${r} ${c}`, v, w); }
  // It follows the data.
  const i = R(h);
  rows[i][2] = 5000 + R(100); t.set(i + 1, 2, rows[i][2]);
  const g2 = grid(t, 0, 5);
  if (!near(g2.at(-1).at(-1), of(() => true))) wrong('PIVOT after a change', g2.at(-1), of(() => true));
}
console.log(`     ${n} pivot tables`);

// Shares, filters, dates, and fields that are not there.
const t = table([['Date', 'Who', 'Hours'], [46023, 'Ann', 2], [46040, 'Bo', 6], [46060, 'Ann', 8], [46420, 'Bo', 4]]);
const has = (name, f, ok) => { t.set(0, 6, f); const g = grid(t, 0, 6); n++; if (!ok(g)) wrong(name, g); };
has('share', '=PIVOT($A$1:$C$5,"[Who]",,"sum [Hours] % of all")', (g) => near(g.find((l) => l[0] === 'Ann')?.[1], 0.5));
has('PERCENTOF', '=GROUPBY($B$2:$B$5,$C$2:$C$5,PERCENTOF,0,0)', (g) => near(g.find((l) => l[0] === 'Bo')?.[1], 0.5));
has('filter', '=PIVOT($A$1:$C$5,"[Who]",,"sum [Hours]","[Who] = ""Ann""")', (g) => g.flat().includes(10) && !g.flat().includes('Bo'));
has('by year', '=PIVOT($A$1:$C$5,"[Date] year",,"count [Hours]")', (g) => g.some((l) => String(l[0]) === '2026' && l[1] === 3));
has('a field that isn’t there', '=PIVOT($A$1:$C$5,"[Nobody]",,"sum [Hours]")', (g) => String(g[0][0])[0] === '#');

// What is written is what is read, over random choices.
const name = () => ['Region', 'A ]b', 'Say "x"', 'Date', 'Amount', 'a; b', '[x'][R(7)], some = (k, f) => Array.from({ length: R(k) }, f), parts = Object.keys(S.PIVOT_PARTS), hows = Object.keys(S.PIVOT_TOTALS), ways = Object.keys(S.PIVOT_SHOWN);
for (let i = 0; i < 3000; i++) {
  const start = S.pivotRead(['', '', '', '', '']), field = S.pivotRead(['[x]'])?.rows[0], value = S.pivotRead(['', '', 'sum [x]'])?.values[0];
  const p = { ...start, rows: some(3, () => ({ ...field, name: name(), ...(R(2) && { by: parts[R(parts.length)] }), ...(R(3) === 0 && { down: true }) })), cols: some(2, () => ({ ...field, name: name() })), values: some(3, () => ({ ...value, name: name(), as: hows[R(hows.length)], ...(R(2) && { shown: ways[R(ways.length)] }) })), totals: !!R(2), sub: !!R(2), repeat: !!R(2) };
  const text = S.pivotWrite(p), one = S.pivotRead(text), again = S.pivotWrite(one);
  n++;
  if (JSON.stringify(again) !== JSON.stringify(text) || one.rows.length !== p.rows.length || one.rows.some((x, k) => x.name !== p.rows[k].name) || one.rows.some((x, k) => x.by !== p.rows[k].by) || one.values.some((x, k) => x.name !== p.values[k].name || x.as !== p.values[k].as || x.shown !== p.values[k].shown)) wrong('there and back', p, text, again);
}
console.log(`${bad ? 'BAD ' : 'ok  '} ${n} checks, ${bad} wrong`);
process.exit(bad ? 1 : 0);
