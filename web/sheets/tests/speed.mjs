// How long things take in a large sheet, against limits that leave room for a busy computer. node web/sheets/tests/speed.mjs
import { S } from './random.mjs';
let bad = 0;
const time = (what, most, f, times = 1) => { let least = Infinity, v; for (let i = 0; i < times; i++) { const t = performance.now(); v = f(i); least = Math.min(least, performance.now() - t); } const ok = least <= most; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'SLOW'} ${what}: ${least.toFixed(0)} ms, at most ${most}`); return v; };
const book = S.Book.open(S.blank()), s = book.sheets[0], N = 20000;
{
  const steps = [], put = (r, c, t) => { if (t[0] !== '=') return steps.push({ t: 'cell', s: '1', r, c, e: +t }); const f = book.parse(t.slice(1), s, r, c); steps.push({ t: 'cell', s: '1', r, c, e: S.encode(f, '1', r, c, book.places), f }); };
  for (let r = 0; r < N; r++) { put(r, 0, String(r + 1)); put(r, 1, String((r * 7919) % 1000)); put(r, 2, `=A${r + 1}*2+$B$1`); put(r, 3, `=SUM(A$1:A${r + 1})`); put(r, 4, `=IF(B${r + 1}>500,C${r + 1},ROUND(B${r + 1}/3,2))`); }
  time('fill 100,000 cells', 4000, () => { book.apply(steps); book.run(); });
}
const bytes = time('write the file', 4000, () => book.bytes());
time('write it again after one edit', 400, (i) => { book.apply([{ t: 'cell', s: '1', r: 5, c: 1, e: i }]); return book.bytes(); }, 3);
const again = time('open 100,000 cells, 60,000 of them formulas, and work them out', 4000, () => { const b = S.Book.open(bytes); b.run(); return b; }, 3);
if (again.sheets[0].cell(N - 1, 3).val !== (N * (N + 1)) / 2) { bad++; console.log('BAD  a wrong sum'); }
time('an edit that 40,000 formulas depend on', 200, (i) => { book.apply([{ t: 'cell', s: '1', r: 0, c: 1, e: 10 + i }]); book.run(); }, 5);
time('an edit under 20,000 growing sums', 200, (i) => { book.apply([{ t: 'cell', s: '1', r: 0, c: 0, e: 10 + i }]); book.run(); }, 5);
time('put in a row and work it all out', 4000, () => { book.apply([{ t: 'insert', s: '1', axis: 'rows', ids: S.between(4, 5, 1) }]); book.run(); });
{
  const b = S.Book.open(S.blank()), t = b.sheets[0], steps = [{ t: 'cell', s: '1', r: 0, c: 0, e: 1 }];
  for (let r = 0; r < 10000; r++) for (const [c, x] of [[1, '=$A$1+ROW()'], [2, `=VLOOKUP(${r},D$1:E$10000,2,FALSE)`], [5, `=COUNTIF(D$1:D$10000,D${r + 1})`]]) { const f = b.parse(x.slice(1), t, r, c); steps.push({ t: 'cell', s: '1', r, c, e: S.encode(f, '1', r, c, b.places), f }); }
  for (let r = 0; r < 10000; r++) steps.push({ t: 'cell', s: '1', r, c: 3, e: r }, { t: 'cell', s: '1', r, c: 4, e: r * 2 });
  b.apply(steps); time('10,000 lookups and 10,000 counts in 10,000 rows', 3000, () => b.run());
  if (t.cell(777, 2).val !== 1554 || t.cell(777, 5).val !== 1) { bad++; console.log('BAD  a wrong lookup'); }
  time('an edit that 10,000 formulas depend on', 100, (i) => { b.apply([{ t: 'cell', s: '1', r: 0, c: 0, e: i }]); b.run(); }, 5);
}
{ // things made to take forever or all of the memory
  const cost = (f) => { const b = S.Book.open(S.blank()), t = b.sheets[0], x = t.make(0, 9); x.f = b.parse(f, t, 0, 9); b.relink(); b.all(); b.run(); return x.val; };
  for (const f of ['SEQUENCE(1048576,16384)', 'REPT(REPT("abcdefghij",3000),3000)', 'SUM(MAP(SEQUENCE(3000,3000),LAMBDA(x,x*x)))', 'LET(f,LAMBDA(g,n,IF(n=0,0,g(g,n-1)+g(g,n-1))),f(f,60))', 'LET(f,LAMBDA(g,g(g)),f(f))', 'COMBIN(1E9,5E8)', 'REDUCE("a",SEQUENCE(100000),LAMBDA(a,b,a&a))', 'SUBSTITUTE(REPT("a",32767),"a",REPT("b",32767))', 'SEARCH(REPT("*a",15)&"b",REPT("a",32000))']) time(`give up on ${f.slice(0, 50)}`, 3000, () => cost(f));
}
{ const t = '['.repeat(1e6), u = '('.repeat(1e5), b = S.Book.open(S.blank()); time('a formula with 100,000 brackets', 1000, () => { b.parse(u, b.sheets[0], 0, 0); b.parse('1' + '+1'.repeat(50000), b.sheets[0], 0, 0); }); time('a damaged file', 1000, () => { try { S.Book.open(new TextEncoder().encode(t)); bad++; } catch (e) { if (!/damaged/.test(e.message)) { bad++; console.log(e); } } }); }
process.exit(bad ? 1 : 0);
