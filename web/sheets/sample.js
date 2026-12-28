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
  wide(sales, { A: 120, F: 140 }); wide(costs, { A: 150 });
  write(b, loan, [['Borrowed', 18000], ['Interest a year', 0.059], ['Years', 5], ['Payment a month', '=-PMT(Rate/12,Years*12,Borrowed)'], ['Paid in all', '=B4*Years*12'], [], ['Month', 'Payment', 'Interest', 'Paid back', 'Still owed'],
    ['=SEQUENCE(Years*12)', '=IF(A8#,B4)', '=-IPMT(Rate/12,A8#,Years*12,Borrowed)', '=-PPMT(Rate/12,A8#,Years*12,Borrowed)', '=Borrowed-SCAN(0,D8#,LAMBDA(a,x,a+x))']],
    [['B1', MONEY], ['B2', { format: '0.0%' }], ['B4:B5', { format: '$#,##0.00', bold: true }], ['A1:A5', { color: '#5d5d5d' }], ['A7:E7', HEAD], ['A7:E7', { align: 'right' }], ['A8:A67', {}], ['B8:E67', { format: '#,##0.00' }]]);
  wide(loan, { A: 130 });
  const name = (n, at) => { const f = b.parse(`'Oven loan'!${at}`, sales, 0, 0); b.apply([{ t: 'name', id: n.toLowerCase(), v: [n, Sheets.encode(f, sales.id, 0, 0, b.places)] }]); };
  name('Borrowed', '$B$1'); name('Rate', '$B$2'); name('Years', '$B$3');
  const chart = (s, id, on, a, more) => b.apply([{ t: 'prop', s: s.id, what: 'chart', id, v: { range: b.rangeOut(s, { sheet: on, ...a }), ...more } }]);
  chart(sales, 'c1', sales, { r1: 3, c1: 0, r2: 15, c2: 3 }, { type: 'column', title: 'Sales by month', at: { x: 790, y: 122, w: 510, h: 330 } });
  chart(costs, 'c2', costs, { r1: 1, c1: 0, r2: 7, c2: 2 }, { type: 'pie', title: 'Where the money goes', at: { x: 490, y: 24, w: 440, h: 280 } });
  chart(loan, 'c3', loan, { r1: 6, c1: 2, r2: 66, c2: 3 }, { type: 'line', title: 'Interest gives way to paying back', at: { x: 590, y: 24, w: 500, h: 300 } });
  b.apply([{ t: 'prop', s: sales.id, what: 'frozen', v: [4, 0] }, { t: 'prop', s: sales.id, what: 'size', id: 0, v: 38 }, { t: 'prop', s: loan.id, what: 'frozen', v: [7, 0] }, { t: 'cell', s: sales.id, r: 15, c: 3, e: Sheets.pack(4120, styleId(MONEY), 'The Christmas orders') }]);
  b.run();
  return b.bytes();
}

// ---- files to start from ------------------------------------------------------------------------------------------------------------------------

/** A new file with some helpers to fill it. */
function begin(name) {
  const b = Book.open(Sheets.blank()), first = b.sheets[0]; b.apply([{ t: 'prop', s: first.id, what: 'name', v: name }, { t: 'prop', s: first.id, what: 'order', v: 'A' }]);
  const area = (t) => { const [, c1, r1, c2 = c1, r2 = r1] = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(t); return { r1: r1 - 1, c1: colIndex(c1), r2: r2 - 1, c2: colIndex(c2) }; };
  return { b, first,
    add: (id, title, order) => { b.apply([{ t: 'sheet', id, doc: { ...Sheets.emptySheet(), name: title, order } }]); return b.sheet(id); },
    prop: (s, what, id, v) => b.apply([{ t: 'prop', s: s.id, what, id, v }]),
    wide: (s, l) => b.apply(Object.entries(l).map(([c, v]) => ({ t: 'prop', s: s.id, what: 'csize', id: s.C.id(colIndex(c)), v }))),
    /** A rule, a list, a table: whatever lies over the cells. A part that begins with = is seen from the first cell. */
    thing: (s, kind, id, on, v) => { const a = area(on), x = { ...v }; for (const k of ['a', 'b', 'f', 'from']) if (typeof x[k] === 'string' && x[k][0] === '=') x[k] = Sheets.encode(b.parse(x[k].slice(1), s, a.r1, a.c1), s.id, a.r1, a.c1, b.places); b.apply([{ t: 'prop', s: s.id, what: 'thing', id: [kind, id], v: { ...x, on: [b.rangeOut(s, a)] } }]); },
    chart: (s, id, on, where, more) => b.apply([{ t: 'prop', s: s.id, what: 'chart', id, v: { range: b.rangeOut(s, { sheet: on, ...area(where) }), ...more } }]),
    page: (s, v) => b.apply([{ t: 'prop', s: s.id, what: 'thing', id: ['page', 'p'], v }]),
    end: () => { b.relink(); b.all(); b.run(); return b.bytes(); } };
}
const SOFT = { color: '#737373' }, IN = { color: '#2456a6' }, CASH = { format: '#,##0.00' }, DAY = { format: 'd mmm yyyy', align: 'left' };

function budget() {
  const o = begin('Budget'), { b, first: s } = o, t = o.add('spent', 'Spending', 'B'), d = Math.floor(Sheets.nowSerial()), kinds = [['Rent', 1150], ['Food', 480], ['Power and water', 140], ['Getting around', 120], ['Phone and internet', 55], ['Insurance', 90], ['Fun', 150], ['Clothes', 60], ['Everything else', 100]];
  write(b, t, [['Date', 'What', 'Kind', 'Amount'], [d, 'Rent', 'Rent', 1150], [d, 'Groceries', 'Food', 64.2], [d, 'Bus pass', 'Getting around', 49], [d, 'Cinema', 'Fun', 24]], [['A2:A5', { format: 'd mmm', align: 'left' }], ['D2:D5', CASH]]);
  o.thing(t, 'tables', 't', 'A1:D5', { name: 'Spent', look: 'green' });
  write(b, s, [['Budget'], ['Put what you spend on the next sheet, and this one adds it up'], [], ['Coming in', 2600, null, null, 'Left to spend', '=B4-SUM(B8:B16)'], [], [], ['Kind', 'Planned', 'Spent', 'Left', 'Used'], ...kinds.map(([k, n], i) => [k, n, `=SUMIFS(Spending!$D$2:$D$5,Spending!$C$2:$C$5,A${i + 8})`, `=B${i + 8}-C${i + 8}`, `=IF(B${i + 8}=0,0,C${i + 8}/B${i + 8})`]), ['Together', '=SUM(B8:B16)', '=SUM(C8:C16)', '=SUM(D8:D16)', '=IF(B17=0,0,C17/B17)']],
    [['A1', TITLE], ['A2', SOFT], ['A4:F4', { size: 12 }], ['B4', { ...CASH, ...IN, bold: true }], ['F4', { ...CASH, bold: true }], ['E4', { align: 'right' }], ['A7:E7', HEAD], ['B7:E7', { align: 'right' }], ['B8:D17', CASH], ['B8:B16', IN], ['E8:E17', { format: '0%' }], ['A17:E17', { bold: true, top: 'thin #a6a6a6' }]]);
  o.thing(s, 'rules', 'bar', 'E8:E17', { type: 'bar', colour: '#63b39d', from: { type: 'number', v: 0 }, to: { type: 'number', v: 1 }, order: 2 }); o.thing(s, 'rules', 'red', 'D8:D17', { type: 'cell', op: '<', a: 0, look: { color: '#b3261e', bold: true }, order: 1 });
  o.thing(t, 'checks', 'kind', 'C2:C5', { type: 'list', from: '=Budget!$A$8:$A$16' }); o.thing(t, 'checks', 'day', 'A2:A5', { type: 'date' });
  o.wide(s, { A: 170, E: 120 }); o.wide(t, { A: 100, B: 200, C: 150 }); o.prop(s, 'size', 0, 38);
  o.chart(s, 'c', s, 'A7:C16', { type: 'bar', title: 'Planned and spent', at: { x: 640, y: 120, w: 460, h: 340 } });
  return o.end();
}
function invoice() {
  const o = begin('Invoice'), { b, first: s } = o, d = Math.floor(Sheets.nowSerial());
  write(b, s, [['Invoice', null, null, 'Your name'], ['Number', '2027-001', null, 'Your street and number'], ['Date', d, null, 'Your town'], ['To pay by', '=B3+30', null, 'you@example.org'], [], ['For'], ['Name of the customer'], ['Street and number'], ['Town'], [], ['What', 'How many', 'Price', 'Amount'], ['Design of a small page', 6, 85, null], ['Printing', 250, 0.42, null], ['Delivery', 1, 18, null], [null, null, null, null], [null, null, null, null], [null, null, 'Together', '=SUM(D12:D16)'], [null, 'Tax', 0.2, '=ROUND(D17*C18,2)'], [null, null, 'To pay', '=D17+D18'], [], ['Please pay into account 0000 0000 0000. Thank you.']].map((l, r) => (r >= 11 && r <= 15 ? [...l.slice(0, 3), `=IF(B${r + 1}="","",B${r + 1}*C${r + 1})`] : l)),
    [['A1', { size: 24 }], ['D1', { bold: true, align: 'right' }], ['D2:D4', { ...SOFT, align: 'right' }], ['A2:A4', SOFT], ['B2:B4', { align: 'left' }], ['B3:B4', DAY], ['A6', SOFT], ['A7', { bold: true }], ['A11:D11', HEAD], ['B11:D11', { align: 'right' }], ['A12:A16', { wrap: true }], ['C12:D16', CASH], ['D17:D19', CASH], ['C17:C19', { align: 'right' }], ['B18', { align: 'right' }], ['C18', { format: '0%', ...IN }], ['A17:D17', { top: 'thin #a6a6a6' }], ['C19:D19', { bold: true, size: 12, top: 'medium #11604f' }], ['A21', SOFT]]);
  o.wide(s, { A: 280, B: 110, C: 110, D: 160 }); o.prop(s, 'size', 0, 44); o.b.apply([{ t: 'prop', s: s.id, what: 'plain', v: true }]); o.page(s, { numbers: false });
  return o.end();
}
function project() {
  const o = begin('Plan'), { b, first: s } = o, d = Math.floor(Sheets.nowSerial()), mon = d - ((((d - 2) % 7) + 7) % 7), L = [['Talk to the people who will use it', 'Ada', 'Done', 0, 3], ['Write down what it has to do', 'Ada', 'Done', 2, 3], ['First drawings', 'Ben', 'In progress', 4, 5], ['Build the first version', 'Cleo', 'In progress', 7, 8], ['Try it with five people', 'Ben', 'Open', 14, 3], ['Mend what they found', 'Cleo', 'Open', 17, 4], ['Open it to everybody', 'Ada', 'Open', 23, 1]], n = L.length, last = n + 5, days = 35;
  const head = ['Task', 'Who', 'Where it stands', 'Start', 'Days', 'End'], line = Array.from({ length: days }, (_, i) => (i ? `=${Sheets.colName(5 + i)}5+1` : '=MIN(D6:D' + last + ')-WEEKDAY(MIN(D6:D' + last + '),3)'));
  write(b, s, [['Project plan'], ['Change a start or a number of days, and the bars follow'], ['Done', `=COUNTIF(C6:C${last},"Done")/COUNTA(A6:A${last})`], [...Array(6).fill(null), ...line.map((_, i) => (i % 7 ? null : `=TEXT(${Sheets.colName(6 + i)}5,"d mmm")`))], [...head, ...line], ...L.map(([a, w, st, at, k], i) => [a, w, st, mon + at, k, `=WORKDAY(D${i + 6}-1,E${i + 6})`])],
    [['A1', TITLE], ['A2', SOFT], ['B3', { format: '0%', align: 'left', bold: true }], ['G4:AO4', { format: 'd mmm', color: '#737373', size: 9 }], ['A5:F5', HEAD], ['G5:AO5', { format: 'd', align: 'center', color: '#737373', size: 8, bottom: 'thin #a6a6a6' }], [`D6:D${last}`, { format: 'ddd d mmm', align: 'right' }], [`F6:F${last}`, { format: 'ddd d mmm', align: 'right' }], ['D5:F5', { align: 'right' }]]);
  o.thing(s, 'checks', 'st', `C6:C${last}`, { type: 'list', items: ['Open', 'In progress', 'Done', 'Waiting'], colours: { Open: '#dbe7fa', 'In progress': '#fdf3c4', Done: '#d5ede6', Waiting: '#fbdcd8' } }); o.thing(s, 'checks', 'day', `D6:D${last}`, { type: 'date' });
  const grid = `G6:AO${last}`; o.thing(s, 'rules', 'done', grid, { type: 'formula', f: '=AND(G$5>=$D6,G$5<=$F6,WEEKDAY(G$5,2)<6,$C6="Done")', look: { fill: '#a9d3c6' }, order: 1 }); o.thing(s, 'rules', 'on', grid, { type: 'formula', f: '=AND(G$5>=$D6,G$5<=$F6,WEEKDAY(G$5,2)<6)', look: { fill: '#11604f' }, order: 2 }); o.thing(s, 'rules', 'end', grid, { type: 'formula', f: '=WEEKDAY(G$5,2)>5', look: { fill: '#f3f3f3' }, order: 4 }); o.thing(s, 'rules', 'now', 'G5:AO5', { type: 'formula', f: '=G$5=TODAY()', look: { fill: '#11604f', color: '#ffffff', bold: true }, order: 3 });
  o.wide(s, { A: 240, B: 70, C: 120, D: 90, E: 50, F: 90, ...Object.fromEntries(line.map((_, i) => [Sheets.colName(6 + i), 22])) }); o.prop(s, 'size', 0, 38); b.apply([{ t: 'prop', s: s.id, what: 'frozen', v: [5, 1] }]); o.page(s, { turned: true });
  return o.end();
}
function loan() {
  const o = begin('Loan'), { b, first: s } = o, d = Sheets.fromSerial(Sheets.nowSerial());
  const head = ['Month', 'Date', 'Payment', 'Interest', 'Still owed'];
  // The table stands at the right, so that it can be as long as the loan.
  write(b, s, [[], [], [null, null, null, ...head], [null, null, null, '=SEQUENCE(B6*12)', '=EDATE(B8,D4#-1)', '=LET(p,B10+B7,s,SCAN(B4,D4#,LAMBDA(a,m,MAX(0,a*(1+B5/12)-p))),v,VSTACK(B4,DROP(s,-1)),v*(1+B5/12)-s)', '=LET(p,B10+B7,s,SCAN(B4,D4#,LAMBDA(a,m,MAX(0,a*(1+B5/12)-p))),v,VSTACK(B4,DROP(s,-1)),v*B5/12)', '=SCAN(B4,D4#,LAMBDA(a,m,MAX(0,a*(1+B5/12)-B10-B7)))']], [['D3:H3', HEAD], ['D3:H3', { align: 'right' }], ['E4:E483', { format: 'mmm yyyy', align: 'right' }], ['F4:H483', CASH]]);
  write(b, s, [['Loan'], ['Change the blue numbers'], [], ['Borrowed', 240000], ['Interest a year', 0.038], ['Years', 20], ['Paid extra each month', 0], ['First payment', toSerial(d.y, d.m + 1, 1)], [], ['Payment a month', '=-PMT(B5/12,B6*12,B4)'], ['Paid off after', '=COUNTIF(F4#,">0.005")/12'], ['Interest in all', '=SUM(G4#)']],
    [['A1', TITLE], ['A2', SOFT], ['B4:B8', IN], ['B4', { format: '#,##0' }], ['B5', { format: '0.00%' }], ['B7', { format: '#,##0' }], ['B8', { format: 'd mmm yyyy', align: 'right' }], ['A10:B12', { bold: true }], ['B10', CASH], ['B11', { format: '0.0" years"' }], ['B12', CASH]]);
  o.thing(s, 'checks', 'years', 'B6', { type: 'whole', op: 'between', a: 1, b: 40 });
  o.wide(s, { A: 170, B: 110, C: 30, H: 110 }); o.prop(s, 'size', 0, 38); b.apply([{ t: 'prop', s: s.id, what: 'frozen', v: [3, 0] }]);
  o.chart(s, 'c', s, 'H3:H243', { type: 'area', title: 'Still owed', at: { x: 850, y: 90, w: 480, h: 300 } });
  return o.end();
}
Sheets.TEMPLATES = [{ id: 'budget', name: 'Budget', what: 'What comes in, what goes out, and what is left', make: budget }, { id: 'invoice', name: 'Invoice', what: 'One page, ready to print', make: invoice }, { id: 'project', name: 'Project plan', what: 'Tasks with dates and bars over the weeks', make: project }, { id: 'loan', name: 'Loan', what: 'Payments, interest and what is still owed', make: loan }];
Sheets.sample = sample;
Sheets.starts = Sheets.TEMPLATES;
if (typeof module !== 'undefined') module.exports = Sheets;
})();
