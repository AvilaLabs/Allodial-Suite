// A made-up file, to have something to look at: a small bakery with its sales, its costs and a loan.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./csv.js') : globalThis.Sheets;
const { Book, colIndex, styleId, toSerial } = Sheets;

/** Writes texts into a sheet the way somebody would type them. `looks` are [area, style], and later ones add to earlier ones. */
function write(book, s, rows, looks = []) {
  const style = new Map(), steps = [];
  for (const [where, look] of looks) {
    const [, c1, r1, c2 = c1, r2 = r1] = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(where);
    for (let r = r1 - 1; r < r2; r++) for (let c = colIndex(c1); c <= colIndex(c2); c++) style.set(`${r},${c}`, { ...style.get(`${r},${c}`), ...look });
  }
  const set = (r, c, v) => {
    const st = styleId(style.get(`${r},${c}`) || {}); style.delete(`${r},${c}`);
    const f = typeof v === 'string' && v[0] === '=' ? book.parse(v.slice(1), s, r, c) : null;
    steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(f ? Sheets.encode(f, s.id, r, c, book.places) : v, st), ...(f && { f }) });
  };
  rows.forEach((l, r) => l.forEach((v, c) => { if (v !== null) set(r, c, v); }));
  for (const k of [...style.keys()]) set(...k.split(',').map(Number), null);
  book.apply(steps);
}
const HEAD = { bold: true, bottom: 'thin #a6a6a6' }, MONEY = { format: '$#,##0' }, TITLE = { size: 18 };

function sample() {
  const b = Book.open(Sheets.blank()), sales = b.sheets[0], add = (id, name, order) => { b.apply([{ t: 'sheet', id, doc: { ...Sheets.emptySheet(), name, order } }]); return b.sheet(id); };
  const wide = (s, l) => b.apply(Object.entries(l).map(([c, v]) => ({ t: 'prop', s: s.id, what: 'csize', id: s.C.id(colIndex(c)), v })));
  b.apply([{ t: 'prop', s: sales.id, what: 'name', v: 'Sales' }, { t: 'prop', s: sales.id, what: 'order', v: 'A' }]);
  const costs = add('costs', 'Costs', 'B'), loan = add('loan', 'Oven loan', 'C');

  const months = [[4120, 2310, 890], [4385, 2290, 940], [5010, 2475, 1220], [4760, 2650, 1580], [5230, 2820, 1710], [4890, 3105, 1405], [4310, 3350, 980], [4275, 3280, 1010], [5120, 2790, 1490], [5480, 2610, 1835], [5905, 2540, 2260], [7340, 2875, 4120]];

  write(b, costs, [['What', 'Kind', 'A month', 'A year'], ...[['Flour and grain', 'Goods', 1180], ['Butter and milk', 'Goods', 860], ['Coffee', 'Goods', 540], ['Rent', 'Fixed', 1650], ['Power', 'Fixed', 420], ['Insurance', 'Fixed', 135], ['Paper bags', 'Goods', 95]].map((l, i) => [...l, `=C${i + 2}*12`]), ['Total', null, '=SUM(C2:C8)', '=SUM(D2:D8)'], [], ['Goods', null, '=SUMIFS(C2:C8,B2:B8,"Goods")', '=C11/C9'], ['Fixed', null, '=SUMIFS(C2:C8,B2:B8,"Fixed")', '=C12/C9']],
    [['A1:D1', HEAD], ['C1:D1', { align: 'right' }], ['C2:D9', MONEY], ['A9:D9', { bold: true, top: 'thin #a6a6a6' }], ['C11:C12', MONEY], ['D11:D12', { format: '0%' }]]);
  write(b, sales, [
    ['The corner bakery'], ['Everything on these pages is made up'], [],
    ['Month', 'Bread', 'Coffee', 'Cakes', 'Total', 'Share of the year', 'After costs'],
    ...months.map((l, i) => [toSerial(2026, i, 1), ...l, `=SUM(B${i + 5}:D${i + 5})`, `=E${i + 5}/E$17`, `=E${i + 5}-Costs!$C$9`]),
    ['Year', '=SUM(B5:B16)', '=SUM(C5:C16)', '=SUM(D5:D16)', '=SUM(E5:E16)', '=SUM(F5:F16)', '=SUM(G5:G16)'], [],
    ['Best month', '=INDEX(A5:A16,MATCH(MAX(E5:E16),E5:E16,0))'], ['On average', '=AVERAGE(E5:E16)'], ['Top three', '=TAKE(SORT(E5:E16,,-1),3)'],
  ], [['A1', TITLE], ['A2', { color: '#737373' }], ['A4:G4', HEAD], ['B4:G4', { align: 'right' }], ['A5:A16', { format: 'mmmm', align: 'left' }], ['B5:E17', MONEY], ['F5:F17', { format: '0.0%' }], ['G5:G17', { format: '$#,##0;[Red]-$#,##0' }], ['A17:G17', { bold: true, top: 'thin #a6a6a6' }], ['B19', { format: 'mmmm', align: 'right' }], ['B20:B23', MONEY]]);
  wide(sales, { A: 120, F: 130 }); wide(costs, { A: 150 });
  write(b, loan, [['Borrowed', 18000], ['Interest a year', 0.059], ['Years', 5], ['Payment a month', '=-PMT(Rate/12,Years*12,Borrowed)'], ['Paid in all', '=B4*Years*12'], [], ['Month', 'Payment', 'Interest', 'Paid back', 'Still owed'],
    ['=SEQUENCE(Years*12)', '=IF(A8#,B4)', '=-IPMT(Rate/12,A8#,Years*12,Borrowed)', '=-PPMT(Rate/12,A8#,Years*12,Borrowed)', '=Borrowed-SCAN(0,D8#,LAMBDA(a,x,a+x))']],
    [['B1', MONEY], ['B2', { format: '0.0%' }], ['B4:B5', { format: '$#,##0.00', bold: true }], ['A1:A5', { color: '#5d5d5d' }], ['A7:E7', HEAD], ['A7:E7', { align: 'right' }], ['A8:A67', {}], ['B8:E67', { format: '#,##0.00' }]]);
  wide(loan, { A: 130 });
  const name = (n, at) => { const f = b.parse(`'Oven loan'!${at}`, sales, 0, 0); b.apply([{ t: 'name', id: n.toLowerCase(), v: [n, Sheets.encode(f, sales.id, 0, 0, b.places)] }]); };
  name('Borrowed', '$B$1'); name('Rate', '$B$2'); name('Years', '$B$3');
  const chart = (s, id, on, a, more) => b.apply([{ t: 'prop', s: s.id, what: 'chart', id, v: { range: b.rangeOut(s, { sheet: on, ...a }), ...more } }]);
  chart(sales, 'c1', sales, { r1: 3, c1: 0, r2: 15, c2: 3 }, { type: 'column', title: 'Sales by month', at: { x: 780, y: 122, w: 520, h: 330 } });
  chart(costs, 'c2', costs, { r1: 1, c1: 0, r2: 7, c2: 2 }, { type: 'pie', title: 'Where the money goes', at: { x: 490, y: 24, w: 440, h: 280 } });
  chart(loan, 'c3', loan, { r1: 6, c1: 2, r2: 66, c2: 3 }, { type: 'line', title: 'Interest gives way to paying back', at: { x: 590, y: 24, w: 500, h: 300 } });
  b.apply([{ t: 'prop', s: sales.id, what: 'frozen', v: [4, 0] }, { t: 'prop', s: sales.id, what: 'size', id: 0, v: 38 }, { t: 'prop', s: loan.id, what: 'frozen', v: [7, 0] }, { t: 'cell', s: sales.id, r: 15, c: 3, e: Sheets.pack(4120, styleId(MONEY), 'The Christmas orders') }]);
  b.run();
  return b.bytes();
}
Sheets.sample = sample;
if (typeof module !== 'undefined') module.exports = Sheets;
})();
