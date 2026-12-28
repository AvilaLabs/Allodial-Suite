// What becomes of 007, long numbers and 1-2 when they are typed, pasted or opened from a CSV file, what formulas make of them, and how
// they are turned into numbers. node web/sheets/tests/typing.mjs
import { createRequire } from 'node:module';
import { random } from './random.mjs';

const need = createRequire(import.meta.url), said = [];
need('../csv.js');
const S = globalThis.Sheets;
S.ui = { toast: (t, label, go) => said.push([t, label, go]) };
need('../field.js'); need('../view.js'); need('../clip.js');

let bad = 0, n = 0;
const same = (what, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want) && bad++ < 30) console.log(`BAD  ${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); };
const enc = (s) => new TextEncoder().encode(s), code = (x) => (S.isErr(x) ? x.code : x);
function open() {
  const v = Object.create(S.View.prototype), none = () => {};
  Object.assign(v, { file: {}, at: { r: 0, c: 0 }, end: { r: 0, c: 0 }, ranges: [{ r1: 0, c1: 0, r2: 0, c2: 0 }], undos: [], redos: [], spots: new Map(), editing: null, clip: null, open: new Set(), told: none, say: none, save: none, chosen: none, clamp: none, helped: none, taller: () => [], cell: { focus: none, set: none }, grid: { ask: none, extent: none, resize: none, see: none, draw: none, fits: () => 30, fitsCol: () => 80 }, pick(r, c) { this.choose({ r1: r, c1: c, r2: r, c2: c }); }, work() { this.size = null; this.book.run(); } });
  v.load(S.blank());
  return v;
}
const where = (a) => { const m = /^([A-Z]+)(\d+)$/.exec(a); return [m[2] - 1, S.colIndex(m[1])]; };
const type = (v, a, text) => { const [r, c] = where(a); v.choose({ r1: r, c1: c, r2: r, c2: c }); v.editing = { sheet: v.sheet, r, c, text, was: v.editable(r, c), warned: null }; return v.commit(); };
const val = (v, a) => code(v.book.read(v.sheet, ...where(a))), look = (v, a) => S.shownText(v.sheet, ...where(a));
const format = (v, a, f) => { const [r, c] = where(a); v.style({ format: f }, [{ r1: r, c1: c, r2: r, c2: c }]); };

// ---- every character is kept, in every way in -----------------------------------------------------------------------------------------

const KEPT = ['007', '-007', '+007', '00', '000', '00.5', '0123.45', '01,234', '01E5', '0049 30 1234', '030 12/34', '+4930123456', '1234567890123456', '-1234567890123456', '12345678901234567890', '1,234,567,890,123,456', '1234 5678 9012 3456', '1234-5678-9012-3456', 'DE89 3704 0044 0532 0130 00', '89370400440532013000', '978-3-16-148410-0', '0012345678905', '192.168.0.1'];
for (const t of KEPT) {
  const v = open(); type(v, 'A1', t);
  same(`typed ${t}`, val(v, 'A1'), t); same(`shown ${t}`, look(v, 'A1'), t);
  if (!/^\+/.test(t)) same(`opened for typing ${t}`, v.editable(0, 0), t);
  v.pick(1, 0); v.pasted('', t); same(`pasted ${t}`, val(v, 'A2'), t);
  const again = S.Book.open(v.book.bytes()); same(`in the file ${t}`, again.sheets[0].cell(0, 0).v, t);
  const q = `"${t}"`; for (const text of [`Code\n${q}\n`, `Code,n\n${q},1\nx,2\n`, `Code;n\n${q};1\n5;2\n`]) same(`CSV ${JSON.stringify(text)}`, S.Book.open(await S.readCsv(enc(text))).sheets[0].cell(1, 0).v, t);
}
for (const [t, want] of [['0', 0], ['-0', 0], ['0.5', 0.5], ['-0.5', -0.5], ['.5', 0.5], ['0.007', 0.007], ['7', 7], ['+5', 5], ['100', 100], ['1,234', 1234], ['05%', 0.05], ['0,5', '0,5'], ['123456789012345', 123456789012345], ['3.14159265358979323', 3.14159265358979], ['0.12345678901234567', 0.123456789012346]]) { const v = open(); type(v, 'A1', t); same(`typed ${t}`, val(v, 'A1'), want); }
for (const [t, want] of [['01/02/2026', '1/2/2026'], ['08:30', '8:30'], ['05 Jan 2026', '5-Jan-26'], ['2026-01-05', '2026-01-05']]) { const v = open(); type(v, 'A1', t); same(`a day or time ${t}`, [typeof val(v, 'A1'), look(v, 'A1')], ['number', want]); }
{ // cells that show it just so, and cells where only numbers may be typed
  const v = open(); format(v, 'A1', '00000'); type(v, 'A1', '01234'); same('01234 as 00000', [val(v, 'A1'), look(v, 'A1')], [1234, '01234']); type(v, 'A1', '001234'); same('one more zero than it shows', val(v, 'A1'), '001234');
  format(v, 'A2', '0.00'); type(v, 'A2', '007'); same('007 as 0.00', val(v, 'A2'), '007'); format(v, 'A3', '@'); type(v, 'A3', '5'); same('a text cell', val(v, 'A3'), '5');
  v.run([v.thingStep(v.sheet, 'checks', 'k', { type: 'whole', op: '>', a: 0, on: [v.book.rangeOut(v.sheet, { r1: 0, c1: 1, r2: 9, c2: 1 })] })]);
  same('05 where a number is asked for', [type(v, 'B1', '05'), val(v, 'B1')], [true, 5]); same('but not twenty digits', type(v, 'B2', '12345678901234567890'), false);
}
// The window for CSV files shows what the sheet gets, and times are times with and without a zero in front.
same('times', S.Book.open(await S.readCsv(enc('a,b\n08:30,x\n10:30,y\n'))).sheets[0].rows.slice(1).map((l) => typeof l.cells[0].v), ['number', 'number']);
same('days that could be two', S.meaning('01/02/2026').v, '01/02/2026');
{ const R = random(5), bits = ['0', '00', '7', '123', '-', '+', '.', ',', '1234567890123456', '%', ':', '/', ' ', 'e5', '$']; for (let i = 0; i < 6000; i++) { const t = Array.from({ length: 1 + R.int(5) }, () => R.of(bits)).join(''), a = S.meaning(t).v, b = S.readTyped(t).v, digits = (/^\s*[+-]?([\d,]+)/.exec(t)?.[1] || '').replace(/\D/g, ''); if (/^0\d/.test(digits) && /^\s*[+-]?\d[\d.,]*$/.test(t)) { same(`typing and pasting ${t}`, [a, b], [t, t]); same(`opened again ${t}`, S.readTyped(S.editable(t, '')).v, t); } } }

// ---- 1-2 -------------------------------------------------------------------------------------------------------------------------------

for (const t of ['1-2', '1/2', 'Jan 5', '3/2020', '05-06']) {
  const v = open(); type(v, 'A1', 'was'); const u = v.undos.length, st = v.book.bytes().length; type(v, 'A1', t); const day = val(v, 'A1');
  same(`${t} is a day`, [typeof day, v.undos.length - u], ['number', 2]);
  v.undo(); same(`${t}, first undo`, [val(v, 'A1'), look(v, 'A1'), v.sheet.styleId(0, 0)], [t, t, '']); v.undo(); same(`${t}, second undo`, [val(v, 'A1'), v.book.bytes().length], ['was', st]);
  v.redo(); v.redo(); same(`${t}, done again`, val(v, 'A1'), day);
}
{ const v = open(); for (const t of ['12/28/2026', '2026-12-27', '10:30', '5', 'x']) { const u = v.undos.length; type(v, 'A1', t); same(`one undo for ${t}`, v.undos.length - u, 1); } format(v, 'B1', 'm/d/yyyy'); const u = v.undos.length; type(v, 'B1', '1-2'); same('one undo where days are shown', v.undos.length - u, 1); }
{ // a table takes in the row, also when it turns out to be a text
  const v = open(), A = (a) => v.sheet.things.tables.get('t').on[0].r2; ['When', 'a', 'b'].forEach((t, i) => type(v, 'A' + (i + 1), t)); v.run([v.thingStep(v.sheet, 'tables', 't', { name: 'T', on: [v.book.rangeOut(v.sheet, { r1: 0, c1: 0, r2: 2, c2: 0 })] })]);
  type(v, 'A4', '1-2'); same('in the table', A(), 3); v.undo(); same('still in it', [A(), val(v, 'A4')], [3, '1-2']); v.undo(); same('and out again', [A(), val(v, 'A4')], [2, null]);
}
{ // guarded cells ask once and get the day
  const v = open(); v.run([v.thingStep(v.sheet, 'guards', 'g', { on: [v.book.rangeOut(v.sheet, { r1: 0, c1: 0, r2: 0, c2: 0 })] })]); let ask; v.told = (w, x) => { if (w === 'guard') ask = x; };
  type(v, 'A1', '1-2'); same('asked first', [val(v, 'A1'), !!ask], [null, true]); ask?.again(); same('then a day', typeof val(v, 'A1'), 'number');
}

// ---- what formulas make of 007, today as before ---------------------------------------------------------------------------------------

{
  const v = open(); ['007', '12', '010', '3', 'x'].forEach((t, i) => { type(v, 'A' + (i + 1), t); type(v, 'B' + (i + 1), String(i + 1)); });
  for (const [f, want] of [['SUM(A1:A5)', 15], ['SUM(A1,A2)', 12], ['AVERAGE(A1:A5)', 7.5], ['COUNT(A1:A5)', 2], ['COUNTA(A1:A5)', 5], ['MAX(A1:A5)', 12], ['A1+A2', 19], ['A1*1', 7], ['SUMPRODUCT(A1:A4*1)', 32], ['VALUE(A1)', 7], ['A1=7', false], ['A1="007"', true], ['A1="7"', false], ['A1&""', '007'], ['LEN(A1)', 3],
    ['VLOOKUP("007",A1:B5,2,FALSE)', 1], ['VLOOKUP(7,A1:B5,2,FALSE)', '#N/A'], ['VLOOKUP(TEXT(7,"000"),A1:B5,2,FALSE)', 1], ['MATCH("007",A1:A5,0)', 1], ['MATCH(7,A1:A5,0)', '#N/A'], ['XLOOKUP("007",A1:A5,B1:B5)', 1], ['XLOOKUP(7,A1:A5,B1:B5)', '#N/A'], ['COUNTIF(A1:A5,7)', 1], ['COUNTIF(A1:A5,"007")', 1], ['SUMIF(A1:A5,7,B1:B5)', 1], ['ARRAYTOTEXT(SORT(A1:A5))', '3, 12, 007, 010, x']]) { type(v, 'D1', '=' + f); same(f, val(v, 'D1'), want); }
  v.sort({ r1: 0, c1: 0, r2: 4, c2: 1 }, [{ c: 0 }]); same('sorted', [1, 2, 3, 4, 5].map((i) => val(v, 'A' + i)), [3, 12, '007', '010', 'x']);
}

// ---- which texts a sum leaves out -----------------------------------------------------------------------------------------------------

{
  const v = open(), left = (f) => { type(v, 'E1', '=' + f); return v.passed(v.sheet.cell(0, 4)).map(([, r, c]) => S.cellName(r, c)).join(); };
  ['Code', '007', '010', 'x', '01/02/2026x', '5'].forEach((t, i) => type(v, 'A' + (i + 1), t)); ['Cost', '1', '02', '3', '4', '5'].forEach((t, i) => type(v, 'B' + (i + 1), t));
  for (const [f, want] of [['SUM(A1:A6)', 'A2,A3'], ['SUM(A:A)', 'A2,A3'], ['SUM(B1:B6)', 'B3'], ['SUM(B4:B6)', ''], ['ROUND(AVERAGE(B2:B6)*2,1)', 'B3'], ['SUM(A2,A2:A3)', 'A2,A3'], ['SUBTOTAL(9,B2:B6)', 'B3'], ['AGGREGATE(9,5,B2:B6)', 'B3'], ['SUMIF(A2:A6,"007",B2:B6)', 'B3'], ['SUMIF(B2:B6,">1")', 'B3'], ['SUMIFS(B2:B6,A2:A6,"007")', 'B3'], ['COUNTIF(A2:A6,"007")', ''], ['VLOOKUP("007",A2:B6,2,FALSE)', ''], ['A2+B3', ''], ['COUNTA(A2:A6)', ''], ['SUM(1,2)', '']]) same(`left out of ${f}`, left(f), want);
  type(v, 'E1', '=SUM(B2:B6)'); type(v, 'E2', '=COUNTIF(A2:A6,"007")'); type(v, 'E3', '=E1+B3'); same('sums over B3', v.sumsOver(v.sheet.cell(2, 1)).map((x) => S.cellName(x.r, x.c)), ['E1']); same('nothing sums the codes', v.sumsOver(v.sheet.cell(1, 0)), []);
  const t0 = performance.now(), big = open(); big.run(Array.from({ length: 60000 }, (_, i) => big.value(big.sheet, i, 0, i % 2 ? '007' : 'abc'))); type(big, 'C1', '=SUM(A:A)'); const t1 = performance.now(); same('many', big.passed(big.sheet.cell(0, 2)).length > 20000, true); const ms = performance.now() - t1; same('fast enough', ms < 400, true); if (process.env.LOUD) console.log(ms, t1 - t0);
}
console.log(`${bad ? 'BAD ' : 'ok  '} ${n} checks of what is typed, pasted and opened, ${bad} wrong`);
process.exit(bad ? 1 : 0);
