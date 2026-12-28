// Number formats, typed text, and what LibreOffice can't check. node web/sheets/tests/engine.mjs
import { S } from './random.mjs';
let bad = 0, n = 0;
const is = (what, a, b) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log(`BAD  ${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`); } };
const code = (v) => (S.isErr(v) ? v.code : v);

const FORMATS = [[1234.567,'#,##0.00','1,234.57'],[1.005,'0.00','1.01'],[-5,'0;(0)','(5)'],[0,'0;(0);"zero"','zero'],[0.256,'0.0%','25.6%'],[1234567,'0.0,,"M"','1.2M'],[1234567,'#,##0,','1,235'],[5,'000','005'],[1234567890,'(000) 000-0000','(123) 456-7890'],[12345.678,'0.00E+00','1.23E+04'],[12345.678,'##0.0E+0','12.3E+3'],[1.25,'# ?/?','1 1/4'],[0.333,'# ?/?',' 1/3'],[46384,'yyyy-mm-dd','2026-12-28'],[46384.75,'d mmm yyyy h:mm AM/PM','28 Dec 2026 6:00 PM'],[1.5,'[h]:mm','36:00'],[60,'d mmmm yyyy','29 February 1900'],[0.5,'mm:ss','00:00'],[46384,'dddd','Monday'],[-1234.5,'$#,##0.00','-$1,234.50'],[1234,'_($* #,##0.00_)',' $1,234.00 '],['hi','@" there"','hi there'],[5,'[>3]"big";"small"','big'],[2,'[>3]"big";"small"','small'],[0.1,'#.##','.1'],[1,'#.##','1.'],[12,'?0.0?','12.0 '],[1234.5,'#,##0.00 [$€-407]','1,234.50 €'],[-3,'[Red]0','-3'],[123456789012,'General','1.23457E+11'],[1/3,'General','0.333333333'],[0.00001234,'General','1.234E-05'],[12345678901,'General','12345678901'],[0.0001234,'General','0.0001234'],[99999.999,'0.00','100000.00'],[0,'#',''],[0,'#,###',''],[1000,'#,###','1,000'],[7,'0000-00','0000-07'],[-0.001,'0.00','-0.00'],[44927.999994213,'h:mm:ss','0:00:00'],[0.999999,'h:mm','23:59'],[3.7,'s.00','0.00'],[12,'0"%"','12%'],[123456.789,'#,##0.###','123,456.789'],[1.5,'0.0"x"','1.5x'],[1e15,'#,##0','1,000,000,000,000,000'],[-1.5,'General;-General','-1.5']];
for (const [v, f, want] of FORMATS) is(`${v} as ${f}`, S.show(v, f).text, want);
const TYPED = [['12', 12], ['1,200.50', 1200.5, '#,##0.00'], ['$5', 5, '$#,##0'], ['5%', 0.05, '0%'], ['2026-12-28', 46384, 'yyyy-mm-dd'], ['12/28/2026', 46384, 'm/d/yyyy'], ['28 Dec 2026', 46384, 'd-mmm-yy'], ['3:45 PM', 0.65625, 'h:mm AM/PM'], ['(5)', -5], ['1 1/2', 1.5, '# ?/?'], ['1,2', '1,2'], ['12abc', '12abc'], ['1-2-3', '1-2-3'], ['13/1/2026', '13/1/2026'], ['2/30/2026', '2/30/2026'], ['1.2.3', '1.2.3'], ['true', true], ['#N/A', S.E.NA], ["'5", '5'], ['1234567890123456', '1234567890123456'], ['Infinity', 'Infinity'], ['0x10', '0x10'], ['1e999', '1e999'], ['MARCH', 'MARCH']];
for (const [t, v, f] of TYPED) { const x = S.readTyped(t); is(`typing ${t}`, code(x.v), code(v)); if (f) is(`the format of ${t}`, x.nf, f); }
for (const t of ['12', '-0.5', '1/3/2026', '1:30:15', '1e-7', '0.1', '123456789012345', '1.5e300']) { const { v, nf } = S.readTyped(t); is(`${t} opened for typing and closed again`, S.readTyped(S.editable(v, nf), nf).v, v); }

/** Sets cells and gives what they come to. */
function sheet(cells) { const b = S.Book.open(S.blank()), s = b.sheets[0]; for (const [at, t] of Object.entries(cells)) set(b, s, at, t); b.run(); return { b, s, at: (a) => { const [r, c] = where(a); return code(b.read(s, r, c)); }, set: (a, t) => { set(b, s, a, t); b.run(); } }; }
const where = (a) => { const m = /^([A-Z]+)(\d+)$/.exec(a); return [m[2] - 1, S.colIndex(m[1])]; };
function set(b, s, at, t) { const [r, c] = where(at), id = { t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c) }; if (typeof t === 'string' && t[0] === '=') { const f = b.parse(t.slice(1), s, r, c); b.apply([{ ...id, e: S.encode(f, s.id, r, c, b.places), f }]); } else b.apply([{ ...id, e: t }]); }
const val = (f, cells = {}) => sheet({ ...cells, Z50: '=' + f }).at('Z50');
const list = { A1: 3, A2: 1, A3: 2, B1: 'x', B2: 'y', B3: 'z' };
for (const [f, want] of [
  ['SUM(MAP(A1:A3,LAMBDA(x,x*x)))', 14], ['REDUCE(0,A1:A3,LAMBDA(a,x,a+x))', 6], ['SUM(SCAN(0,A1:A3,LAMBDA(a,x,a+x)))', 13], ['SUM(BYROW(A1:B3,LAMBDA(r,MAX(r))))', 6], ['INDEX(BYCOL(A1:A3,SUM),1)', 6], ['SUM(MAKEARRAY(2,3,LAMBDA(r,c,r*c)))', 18], ['LAMBDA(x,y,x+y)(2,3)', 5], ['LET(f,LAMBDA(n,n*2),f(4))', 8], ['LET(x,1,x,2)', '#VALUE!'],
  ['LET(f,LAMBDA(g,n,IF(n<2,1,n*g(g,n-1))),f(f,10))', 3628800], ['LAMBDA(x,y,IF(ISOMITTED(y),"none",y))(1)', 'none'], ['ARRAYTOTEXT({1,2;3,"a"})', '1, 2, 3, a'], ['ARRAYTOTEXT({1,2;3,"a"},1)', '{1,2;3,"a"}'], ['VALUETOTEXT("a",1)', '"a"'], ['SUM(MODE.MULT({1,1,2,2,3}))', 3], ['ROWS(TRIMRANGE(A1:A9))', 3],
  ['HYPERLINK("https://x.org","there")', 'there'], ['ISNUMBER(NOW())', true], ['AND(RAND()>=0,RAND()<1)', true], ['TRUE()', true], ['PERCENTRANK({1,2,3},2)', 0.5], ['FORMULATEXT(C1)', '=1+A1'], ['ASC("a")', 'a'], ['CELL("address",B2)', '$B$2'],
  ['0.5-0.4-0.1', 0], ['(0.5-0.4-0.1)', -2.7755575615628914e-17], ['1/3*3=1', true], ['0.1+0.2=0.3', true], ['-2^2', 4], ['2^3^2', 64], ['1=TRUE', false], ['"10">9', true], ['A9=0', true], ['A9=""', true], ['A1:A3+1', 4], ['@A1:A3', '#VALUE!'], ['SUM(A1:A3*{1;0;1})', 5], ['A1:A2 A2:A3', 1], ['A1 B1', '#NULL!'],
  ['REGEXMATCH("a","b")', '#NAME?'], ['WEBSERVICE("http://x")', '#NAME?'], ['NOPE(1)', '#NAME?'], ['constructor', '#NAME?'], ['__proto__(1)', '#NAME?'], ['SUM', '#NAME?'], ['toString()', '#NAME?'], ['SUM(1', '#NAME?'], ['VLOOKUP(1)', '#VALUE!'], ['1/0', '#DIV/0!'], ['IFERROR(1/0,)', 0], ['LAMBDA(x,x)', '#CALC!'], ['Sheet9!A1', '#REF!'],
]) is('=' + f, val(f, { ...list, C1: '=1+A1' }), want);

{ // results that fill cells
  const t = sheet({ A1: 1, A2: 2, A3: 3, C1: '=A1:A3*2', D1: '=SUM(C1#)', E1: '=C3+1' });
  is('spilled', [t.at('C1'), t.at('C2'), t.at('C3'), t.at('D1'), t.at('E1')], [2, 4, 6, 12, 7]);
  t.set('C2', 'x'); is('no room', [t.at('C1'), t.at('C2'), t.at('C3'), t.at('D1'), t.at('E1')], ['#SPILL!', 'x', null, '#SPILL!', 1]);
  t.set('C2', null); is('room again', [t.at('C1'), t.at('C2'), t.at('C3'), t.at('D1')], [2, 4, 6, 12]);
}
{ // circles
  const t = sheet({ A1: '=B1+1', B1: '=A1+1', C1: '=A1', D1: '=IFERROR(A1,"no")', E1: 5 });
  is('a circle', [t.at('A1'), t.at('B1'), t.at('C1'), t.at('D1'), t.at('E1')], ['#CIRC!', '#CIRC!', '#CIRC!', 'no', 5]);
  t.set('B1', 1); is('and broken', [t.at('A1'), t.at('C1'), t.at('D1')], [2, 2, 2]);
}
{ // copying, moving, rows that come and go
  const { b, s } = sheet({}), f = (t) => b.parse(t, s, 4, 4), out = (g, r, c) => S.textOf(g, r, c, b.sheetName).slice(1);
  is('copied', out(S.fit(f('A1+$A1+A$1+$A$1+SUM(B2:C3)'), 6, 5), 6, 5), 'B3+$A3+B$1+$A$1+SUM(C4:D5)');
  is('copied off the sheet', out(S.fit(f('A1'), 0, 0), 0, 0), '#REF!');
  const down = (t, at, n) => out(S.shift(f(t), '1', 4, 4, 4, 4, '1', 'rows', at, n), 4, 4);
  is('a row goes in', [down('A3:A9', 5, 1), down('A3:A9', 1, 2), down('A3:A9', 9, 1), down('3:3', 0, 1), down('B:B', 0, 1)], ['A3:A10', 'A5:A11', 'A3:A9', '4:4', 'B:B']);
  is('rows go', [down('A3:A9', 3, -2), down('A7', 6, -1), down('A7:A9', 6, -1), down('A6:A7', 5, -2)], ['A3:A7', '#REF!', 'A7:A8', '#REF!']);
}
{ // another sheet, names, and a sheet that is renamed
  const b = S.Book.open(S.blank()), s = b.sheets[0];
  b.apply([{ t: 'sheet', id: '2', doc: { ...S.emptySheet(), name: 'My data', order: 'W' } }, { t: 'cell', s: '2', r: 0, c: 0, e: 42 }, { t: 'name', id: 'rate', v: ['Rate', '=[2!$0,$0]'] }]);
  set(b, s, 'A1', "='My data'!A1+1"); set(b, s, 'A2', '=Rate*2'); b.run();
  is('another sheet', [s.cell(0, 0).val, s.cell(1, 0).val], [43, 84]);
  b.apply([{ t: 'prop', s: '2', what: 'name', v: 'Data' }]); b.run();
  is('renamed', [b.formulaText(s.cell(0, 0)), s.cell(0, 0).val], ['=Data!A1+1', 43]);
}
{ // the days a 32 bit clock or the 1900 leap year get wrong
  is('days', ['DATE(1900,2,28)', 'DATE(1900,2,29)', 'DATE(1900,3,1)', 'DATE(9999,12,31)', 'WEEKDAY(1)', 'TEXT(60,"d mmm yyyy")'].map((f) => val(f)), [59, 60, 61, 2958465, 1, '29 Feb 1900']);
}
{ // names that mean something in JavaScript are only names
  const b = S.Book.open(S.merge(new Uint8Array(), new TextEncoder().encode('{"allodial":"sheets","version":1,"sheets":{"1":{"name":"__proto__","order":"V","cells":{"0":{"0":"=constructor","1":"=[0,0]"}}}}}'), S.blank())); b.run();
  is('odd names', code(b.sheets[0].cell(0, 1).val), '#NAME?');
  for (const t of ['{}', '[]', 'null', '{"allodial":"sheets","version":1}', '{"allodial":"sheets","version":9,"sheets":{}}', '{"allodial":"sheets","version":1,"sheets":{"1":{"name":"a","order":"V","cells":{"-5":{"0":1}}}}}', '{"allodial":"sheets","version":1,"sheets":{"1":{"name":"a","order":"V","cells":{"0":{"0":{"x":1}}}}}}', '{"allodial":"sheets","version":1,"sheets":{"1":{"name":"a","order":"V","rows":{"gone":"0-99999999"},"cells":{}}}}']) { let e = ''; try { S.Book.open(new TextEncoder().encode(t)); } catch (x) { e = x.message; } is(`refused ${t.slice(0, 60)}`, /^(This|A newer)/.test(e), true); }
}
console.log(`${bad ? 'BAD ' : 'ok  '} ${n} checks, ${bad} wrong`);
process.exit(bad ? 1 : 0);
