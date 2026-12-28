// Random books go out as Excel files and CSV and come back. node web/sheets/tests/xlsx.mjs [how many] [first seed]
import { S, random, step } from './random.mjs';
import { createRequire } from 'node:module';
const Zip = createRequire(import.meta.url)('../../zip.js');

const N = +process.argv[2] || 250, FIRST = +process.argv[3] || 1;
let bad = 0, cells = 0;
const fail = (seed, why) => { if (bad++ < 8) console.log(`BAD  seed ${seed}: ${why}`); };
const is = (what, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log(`BAD  ${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`); } };
const show = (v) => (S.isErr(v) ? v.code : typeof v === 'number' ? +v.toPrecision(12) : v === '' ? null : v);
const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), b = S.Book.open(S.blank()); let i = 0;
  for (let k = 0; k < 30; k++) b.apply(step(R, b, () => R.of(['a & b', '<x>', ' two  ', 'line\nbreak', '_x0041_', 'é漢😀', '007', '\u0001']) + i++));
  b.run();
  let n;
  try { n = S.Book.open(await S.readXlsx(await bytes(await S.writeXlsx(b.bytes(), 'x')))); n.run(); } catch (e) { fail(seed, e.stack); continue; }
  if (n.sheets.length !== b.sheets.length) { fail(seed, 'not all of the sheets came back'); continue; }
  const circular = (b) => b.sheets.some((s) => s.rows.some((l) => l?.cells.some((x) => x && (x.val === S.E.CIRC || x.val === S.E.SPILL))));
  const buried = b.sheets.some((s) => s.merged.some((m) => { for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) if ((r > m.r1 || c > m.c1) && s.cell(r, c)?.empty === false) return true; return false; })); // what is under a merged cell is lost, and formulas may use it
  b.sheets.forEach((s, k) => {
    const o = n.sheets[k];
    if (s.name !== o.name) fail(seed, `the sheet ${s.name} is called ${o.name}`);
    for (let r = 0; r < s.rows.length; r++) for (let c = 0; c < s.wide; c++) {
      const x = s.cell(r, c), y = o.cell(r, c), at = S.cellName(r, c), m = s.mergedAt(r, c); cells++;
      if (m && (m.r1 !== r || m.c1 !== c)) continue; // Excel has nothing under merged cells
      if (x?.f?.wrong) { if (y?.v !== '=' + x.f.raw) fail(seed, `${at} should show the broken formula as text`); continue; }
      const fx = x?.f ? b.formulaText(x) : null, fy = y?.f ? n.formulaText(y) : null;
      if (fx !== fy) fail(seed, `${at} was =${fx} and is =${fy}`);
      if (!buried && !circular(b) && ![...b.names.values()].some((q) => q.f.parts.some((x) => x.k === 'gone')) && !circular(n) && !b.sheets.some((q) => q.rows.some((l) => l?.cells.some((z) => z?.f?.wrong))) && show(x?.val ?? null) !== show(y?.val ?? null)) fail(seed, `${at} =${fx} was ${show(x?.val)} and is ${show(y?.val)}`);
      if ((x?.n || '').trim() !== (y?.n || '') && !S.talks(s).some((t) => t[2] === r && t[3] === c)) fail(seed, `the note at ${at} was ${JSON.stringify(x?.n)} and is ${JSON.stringify(y?.n)}`);
      if ((x?.s || '') !== (y?.s || '') && s.styleId(r, c) !== o.styleId(r, c)) fail(seed, `${at} looked like ${JSON.stringify(S.styleOf(x?.s))} and now ${JSON.stringify(S.styleOf(y?.s))}`);
      if ((s.R.sizeAt(r) !== o.R.sizeAt(r) && s.hidden(r) !== 2 && !buried) || s.C.sizeAt(c) !== o.C.sizeAt(c)) fail(seed, `${at} was ${s.C.sizeAt(c)} by ${s.R.sizeAt(r)} and is ${o.C.sizeAt(c)} by ${o.R.sizeAt(r)}`);
    }
    is(`merged cells of seed ${seed}`, o.merged.map((m) => Object.values(m).join()).sort(), s.merged.map((m) => Object.values(m).join()).sort());
    is(`charts of seed ${seed}`, [...o.charts.values()].filter((c) => c.range).length <= [...s.charts.values()].filter((c) => c.range).length, true);
  });
}
// Files that mean harm, or are broken.
const enc = (s) => new TextEncoder().encode(s), sorry = async (what, f) => { const t = performance.now(); let e = null; try { await f(); } catch (x) { e = x; } if (!e || !/^(This|A newer)/.test(e.message) || performance.now() - t > 20000) { bad++; console.log(`BAD  ${what}: ${e ? e.stack : 'no error'}, ${Math.round(performance.now() - t)} ms`); } };
await sorry('not a zip', () => S.readXlsx(enc('hello')));
await sorry('old xls', () => S.readXlsx(new Uint8Array([0xd0, 0xcf, 1, 2, 3])));
await sorry('a zip with nothing in it', async () => S.readXlsx(await bytes(await Zip.zip([{ name: 'a.txt', data: 'x' }], { pack: true }))));
const pack = async (sheet, extra = []) => bytes(await Zip.zip([{ name: 'xl/workbook.xml', data: '<workbook><sheets><sheet name="A" r:id="r1"/></sheets></workbook>' }, { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="r1" Type="x/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' }, { name: 'xl/worksheets/sheet1.xml', data: sheet }, ...extra], { pack: true }));
await sorry('a row far away', async () => S.readXlsx(await pack('<worksheet><sheetData><row r="99999999"><c><v>1</v></c></row></sheetData></worksheet>')));
await sorry('a bomb', async () => S.readXlsx(await pack('<worksheet>' + ' '.repeat(260 << 20) + '</worksheet>')));
{ // outside things are never asked for, and XML entities mean nothing
  const n = S.Book.open(await S.readXlsx(await pack('<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b SYSTEM "file:///etc/passwd">]><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&a;&b;&#65;</t></is></c><c r="B1"><f>[1]Other!A1+1</f><v>7</v></c><c r="C1"><f>WEBSERVICE("http://x")</f></c><c r="D1" t="str"><f>"&lt;img src=x onerror=alert(1)&gt;"</f></c></row></sheetData></worksheet>')));
  n.run();
  is('entities', n.sheets[0].cell(0, 0).v, '&a;&b;A'); is('a link to another file keeps its value', n.sheets[0].cell(0, 1).val, 7); is('WEBSERVICE', n.sheets[0].cell(0, 2).val.code, '#NAME?'); is('text that looks like HTML', n.sheets[0].cell(0, 3).val, '<img src=x onerror=alert(1)>');
}
{ // tables
  const n = S.Book.open(await S.readXlsx(await pack('<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>Item</v></c><c r="B1" t="str"><v>Price</v></c><c r="C1" t="str"><v>Twice</v></c></row><row r="2"><c r="B2"><v>3</v></c><c r="C2"><f>T[[#This Row],[Price]]*2</f></c></row><row r="3"><c r="B3"><v>4</v></c><c r="C3"><f>T[@Price]*2</f></c></row><row r="4"><c r="A4"><f>SUM(T[Price])</f></c><c r="B4"><f>SUM(T[[Price]:[Twice]])</f></c><c r="C4"><f>T[[#Headers],[Price]]</f></c></row></sheetData></worksheet>', [{ name: 'xl/worksheets/_rels/sheet1.xml.rels', data: '<Relationships><Relationship Id="r1" Type="x/table" Target="../tables/table1.xml"/></Relationships>' }, { name: 'xl/tables/table1.xml', data: '<table displayName="T" ref="A1:C3"><tableColumns><tableColumn name="Item"/><tableColumn name="Price"/><tableColumn name="Twice"/></tableColumns></table>' }])));
  n.run(); is('tables', [[1, 2], [2, 2], [3, 0], [3, 1], [3, 2]].map(([r, c]) => n.sheets[0].cell(r, c).val), [6, 8, 7, 21, 'Price']);
}
{ // CSV
  const b = async (t, n) => S.Book.open(await S.readCsv(typeof t === 'string' ? enc(t) : t, n)), grid = (b) => b.sheets[0].rows.map((l) => l?.cells.map((x) => (x ? x.v : null)));
  is('commas', grid(await b('a,b\n1,"x, ""y""\nz"\n')), [['a', 'b'], [1, 'x, "y"\nz']]);
  is('semicolons', grid(await b('a;b,c\r\n1;2,5\r\n')), [['a', 'b,c'], [1, 2.5]]);
  is('tabs', grid(await b('a\tb\n3\tTRUE')), [['a', 'b'], [3, true]]);
  is('days in both orders', grid(await b('when,n\n25/12/2026,1\n01/02/2026,2\n')).slice(1).map((r) => r[0]), [46381, 46054]);
  is('months first', grid(await b('when\n12/25/2026\n01/02/2026\n')).slice(1).map((r) => r[0]), [46381, 46024]);
  is('a code stays a code', grid(await b('a,b\n007,1\n12,2\n')).map((r) => r[0]), ['a', '007', '12']);
  is('fractions and names of genes stay', grid(await b('3/4\n1-2\nMARCH1\n')).map((r) => r[0]), ['3/4', '1-2', 'MARCH1']);
  is('nothing is lost', grid(await b('007,+49123,12345678901234567890,1e5,=1+1,-5,(3)')), [['007', '+49123', '12345678901234567890', '1e5', '=1+1', -5, -3]]);
  is('an older encoding', grid(await b(new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x2c, 0x31]))), [['café', 1]]);
  const out = await b('x'); const s = out.sheets[0];
  ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\t=1', -5, '-5', 'ok'].forEach((v, i) => { const x = s.make(i, 0); x.v = x.val = v; });
  is('formulas are guarded', S.sheetCsv(out, s), { text: '"\'=HYPERLINK(""http://x"")"\r\n\'+1+1\r\n\'-2+3\r\n\'@SUM(A1)\r\n\'\t=1\r\n-5\r\n-5\r\nok\r\n', guarded: 5 });
}
console.log(`${bad ? 'BAD ' : 'ok  '} ${N} Excel files with ${cells} cells there and back, tables, CSV and bad files, ${bad} wrong`);
process.exit(bad ? 1 : 0);
