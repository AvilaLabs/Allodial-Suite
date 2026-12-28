// Has LibreOffice work out tests/formulas.txt and compares, with a profile of its own that is thrown away. It is left out if there is no
// LibreOffice here. Beside the list, it makes up formulas inside formulas. node web/sheets/tests/office.mjs [how many] [seed]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url)), S = createRequire(import.meta.url)('../csv.js'), Zip = createRequire(import.meta.url)('../../zip.js');
const OFFICE = process.env.OFFICE || ['/usr/bin/soffice', '/usr/bin/libreoffice'].find(existsSync);
if (!OFFICE) { console.log('left out, there is no LibreOffice here'); process.exit(0); }

const data = {
  A: [3, 7, 1, 9, 4, 12, 7, 2, 15, 6], B: [2, 5, 1, 7, 3, 8, 6, 2, 11, 4],
  C: ['apple', 'banana', 'cherry', 'apple', 'blueberry', 'date', 'apple', 'fig', 'banana', 'grape'],
  D: [1, 'x', true, null, 5, false, '7', 2], E: [4, S.E.DIV, 9, 2, S.E.NA, 7],
  F: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100], G: [100, 90, 80, 70, 60, 50, 40, 30, 20, 10], H: [5, 3, 5, 8, 3, 5, 9, 1, 2, 4],
  I: [-10000, 2750, 4250, 3250, 2750], J: [39448, 39508, 39751, 39859, 39904],
  L: ['Tree', 'Apple', 'Pear', 'Cherry', 'Apple', 'Pear', 'Apple'], M: ['Age', 20, 12, 14, 15, 8, 9], N: ['Yield', 14, 10, 9, 10, 8, 6],
  P: ['Tree', 'Apple', 'Pear', null, 'Tree', 'Cherry'], Q: ['Age', '>10', null, null, 'Age', 14],
};
const lines = readFileSync(join(here, 'formulas.txt'), 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => { const m = /^(~)?(.*?)(?: ⇒ (.*))?$/.exec(l); return { differs: !!m[1], text: m[2], excel: m[3] }; });

// Formulas nobody has thought of: each part is a number, a text, a day or true or false, and is put where one of its kind belongs.
const MANY = Number(process.argv[2] ?? 3000); let seed = Number(process.argv[3] ?? 11);
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, any = (l) => l[Math.floor(rnd() * l.length)], int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const col = () => `Data!${any(['A1:A10', 'B1:B10', 'F1:F10', 'G1:G10', 'H1:H10'])}`, pair = () => { const l = ['A1:A10', 'B1:B10', 'F1:F10', 'G1:G10', 'H1:H10'], a = any(l); return [`Data!${a}`, `Data!${any(l.filter((x) => x !== a))}`]; };
const num = (d) => (d <= 0 ? any([() => String(int(-9, 40)), () => (int(-900, 900) / 100).toFixed(2), () => `Data!${any(['A', 'B', 'F', 'G', 'H'])}${int(1, 10)}`, () => String(int(1, 5000))])() : any([
  () => `(${num(d - 1)}${any(['+', '-', '*'])}${num(d - 1)})`, () => `(${num(d - 1)}/${int(2, 9)})`, () => `(${num(d - 1)}^${int(0, 3)})`, () => `-${num(d - 1)}`, () => `(${num(d - 1)}%)`, () => `ROUND(${num(d - 1)},${int(-2, 4)})`, () => `ROUNDUP(${num(d - 1)},${int(-1, 3)})`, () => `ROUNDDOWN(${num(d - 1)},${int(-1, 3)})`, () => `INT(${num(d - 1)})`, () => `TRUNC(${num(d - 1)},${int(0, 2)})`, () => `MOD(${num(d - 1)},${any([2, 3, 7, 10, -4, 1.5])})`, () => `QUOTIENT(${num(d - 1)},${int(2, 9)})`,
  () => `ABS(${num(d - 1)})`, () => `SIGN(${num(d - 1)})`, () => `SQRT(ABS(${num(d - 1)}))`, () => `LN(1+ABS(${num(d - 1)}))`, () => `LOG(1+ABS(${num(d - 1)}),${any([2, 3, 10])})`, () => `ATAN(${num(d - 1)})`, () => `SIN(${num(0)})`, () => `COS(${num(0)})`, () => `EVEN(${num(d - 1)})`, () => `ODD(${num(d - 1)})`, () => `CEILING.MATH(${num(d - 1)},${int(1, 7)})`, () => `FLOOR.MATH(${num(d - 1)},${int(1, 7)})`, () => `MROUND(ABS(${num(d - 1)}),${int(2, 9)})`,
  () => `${any(['MAX', 'MIN', 'SUM', 'AVERAGE', 'MEDIAN', 'COUNT', 'SUMSQ', 'DEVSQ', 'AVEDEV'])}(${num(d - 1)},${num(d - 1)},${any([num, () => col()])(d - 1)})`, () => `${any(['STDEV.S', 'STDEV.P', 'VAR.S', 'VAR.P', 'SUM', 'PRODUCT', 'SKEW', 'KURT', 'COUNT', 'GEOMEAN', 'HARMEAN'])}(${col()})`, () => `LARGE(${col()},${int(1, 10)})`, () => `SMALL(${col()},${int(1, 10)})`, () => `PERCENTILE.INC(${col()},${int(0, 20) / 20})`, () => `PERCENTILE.EXC(${col()},${int(2, 18) / 20})`, () => `QUARTILE.INC(${col()},${int(0, 4)})`, () => { const [a, b] = pair(); return `${any(['CORREL', 'SLOPE', 'INTERCEPT', 'COVARIANCE.P', 'RSQ', 'STEYX', 'SUMXMY2', 'SUMPRODUCT'])}(${a},${b})`; },
  () => { const [a, b] = pair(); return `SUMIFS(${a},${b},"${any(['>', '<', '>=', '<>', ''])}${int(1, 60)}")`; }, () => { const [a, b] = pair(); return `COUNTIFS(${a},"${any(['>', '<', '>=', '<>'])}${int(1, 60)}",${b},"<${int(5, 90)}")`; }, () => `COUNTIF(Data!C1:C10,"${any(['a*', '*e*', 'apple', '?????', '<>apple', 'fig', '*rr*'])}")`, () => `SUMIF(Data!C1:C10,"${any(['a*', 'banana', '*e', '<c'])}",Data!A1:A10)`, () => `IF(${yes(d - 1)},${num(d - 1)},${num(d - 1)})`, () => `CHOOSE(${int(1, 3)},${num(d - 1)},${num(d - 1)},${num(d - 1)})`, () => `INDEX(${col()},${int(1, 10)})`, () => `MATCH(${int(1, 100)},Data!F1:F10,1)`, () => `VLOOKUP(${int(10, 99)},Data!F1:H10,${int(2, 3)},TRUE)`, () => `LEN(${text(d - 1)})`, () => `CODE(SUBSTITUTE(${text(d - 1)}&"x","Ü",""))`, () => `FIND("${any(['a', 'e', 'n'])}",${text(d - 1)}&"aen")`, () => `SEARCH("${any(['A', 'E', 'a?', 'n*'])}",${text(d - 1)}&"aenx")`,
  () => `${any(['YEAR', 'MONTH', 'DAY', 'WEEKDAY', 'ISOWEEKNUM'])}(${day(d - 1)})`, () => `(${day(d - 1)}-${day(d - 1)})`, () => `DAYS360(${day(d - 1)},${day(d - 1)})`, () => `YEARFRAC(${day(0)},${day(0)},${any([0, 2, 3, 4])})`, () => `NETWORKDAYS(${day(d - 1)},${day(d - 1)})`, () => `DATEDIF(DATE(2019,${int(1, 12)},${int(1, 28)}),DATE(2024,${int(1, 12)},${int(1, 28)}),"${any(['y', 'm', 'd', 'ym', 'yd'])}")`,
  () => `PMT(${int(1, 12) / 100},${int(2, 40)},${int(100, 9000)})`, () => `FV(${int(1, 12) / 100},${int(2, 40)},-${int(10, 900)})`, () => `PV(${int(1, 12) / 100},${int(2, 40)},-${int(10, 900)})`, () => `NPER(0.0${int(1, 6)},-${int(500, 900)},${int(1000, 5000)})`, () => `NPV(0.${int(10, 30)},${col()})`, () => `RATE(${int(6, 60)},-${int(200, 400)},${int(1000, 1200)})`, () => `SLN(${int(5000, 9000)},${int(100, 900)},${int(3, 12)})`, () => `DDB(${int(5000, 9000)},${int(100, 900)},10,${int(1, 10)})`, () => `IPMT(0.01,${int(1, 24)},24,${int(1000, 9000)})`,
  () => `NORM.DIST(${num(0)},10,${int(3, 20)},${any(['TRUE', 'FALSE'])})`, () => `NORM.S.INV(${int(1, 99) / 100})`, () => `T.DIST(${int(-30, 30) / 10},${int(2, 30)},TRUE)`, () => `CHISQ.DIST(${int(1, 200) / 10},${int(1, 20)},TRUE)`, () => `BINOM.DIST(${int(0, 9)},10,0.${int(1, 9)},${any(['TRUE', 'FALSE'])})`, () => `GAMMA.DIST(${int(1, 90) / 10},${int(1, 9)},${int(1, 4)},TRUE)`, () => `COMBIN(${int(5, 20)},${int(0, 5)})`, () => `PERMUT(${int(5, 12)},${int(0, 5)})`, () => `FACT(${int(0, 12)})`, () => `GCD(${int(1, 500)},${int(1, 500)})`, () => `LCM(${int(1, 60)},${int(1, 60)})`, () => `BITXOR(${int(0, 900)},${int(0, 900)})`, () => `HEX2DEC("${int(0, 65535).toString(16).toUpperCase()}")`, () => `VALUE("${int(1, 900)}.${int(0, 99)}")`, () => `IFERROR(${num(d - 1)}/${any(['0', num(0)])},${num(0)})`, () => `N(${yes(d - 1)})`, () => `SUBTOTAL(${any([1, 2, 4, 5, 9, 109])},${col()})`, () => `AGGREGATE(${any([1, 4, 5, 9, 12])},6,Data!E1:E6)`, () => `RANK.EQ(Data!H${int(1, 10)},Data!H1:H10,${int(0, 1)})`, () => `SUMPRODUCT((${col()}>${int(1, 50)})*${col()})`,
])());
const text = (d) => (d <= 0 ? any([() => `"${any(['Hello world', 'a-b-c', 'Ünïcode', '', '  two  spaces ', 'x', 'Cake, 12', 'MiXed'])}"`, () => `Data!C${int(1, 10)}`])() : any([
  () => `(${text(d - 1)}&${text(d - 1)})`, () => `UPPER(${text(d - 1)})`, () => `LOWER(${text(d - 1)})`, () => `PROPER(${text(d - 1)})`, () => `TRIM(${text(d - 1)})`, () => `LEFT(${text(d - 1)},${int(0, 6)})`, () => `RIGHT(${text(d - 1)},${int(0, 6)})`, () => `MID(${text(d - 1)},${int(1, 5)},${int(0, 6)})`, () => `SUBSTITUTE(${text(d - 1)},"${any(['a', 'e', ' ', '-'])}","${any(['', '_', 'zz'])}"${any(['', ',1', ',2'])})`, () => `REPLACE(${text(d - 1)},${int(1, 4)},${int(0, 3)},"${any(['', 'Q'])}")`, () => `REPT(${text(d - 1)},${int(0, 3)})`, () => `CONCAT(${text(d - 1)},${int(1, 99)},${text(0)})`, () => `TEXTJOIN("${any([',', '', '; '])}",${any(['TRUE', 'FALSE'])},Data!C1:C${int(2, 10)})`,
  () => `TEXT(${num(0)},"${any(['0', '0.00', '#,##0', '#,##0.00', '0%', '0.0%', '000', '0.00E+00', '0;(0)', '#,##0;-#,##0;""zero""'])}")`, () => `TEXT(${day(0)},"${any(['yyyy-mm-dd', 'd/m/yy', 'dd.mm.yyyy', 'dddd', 'mmm yyyy', 'mmmm d', 'ddd dd mmm'])}")`, () => `IF(${yes(d - 1)},${text(d - 1)},${text(d - 1)})`, () => `FIXED(${num(0)},${int(0, 3)}${any(['', ',TRUE'])})`, () => `DEC2BIN(${int(0, 500)})`, () => `DEC2HEX(${int(0, 9000)})`, () => `ROMAN(${int(1, 3999)})`, () => `BASE(${int(0, 9000)},${int(2, 36)})`, () => `ADDRESS(${int(1, 90)},${int(1, 90)},${int(1, 4)})`, () => `CHAR(${int(65, 122)})`, () => `INDEX(Data!C1:C10,${int(1, 10)})`, () => `HLOOKUP("Age",Data!L1:N7,${int(1, 7)},FALSE)&""`,
])());
const day = (d) => (d <= 0 ? any([() => `DATE(${int(1990, 2030)},${int(1, 12)},${int(1, 28)})`, () => `Data!J${int(1, 5)}`])() : any([() => `EDATE(${day(d - 1)},${int(-30, 30)})`, () => `EOMONTH(${day(d - 1)},${int(-30, 30)})`, () => `(${day(d - 1)}+${int(-400, 400)})`, () => `WORKDAY(${day(d - 1)},${int(-60, 60)})`, () => `DATE(${int(1990, 2030)},${int(-14, 30)},${int(-50, 80)})`, () => `DATEVALUE("${int(1990, 2030)}-0${int(1, 9)}-${int(10, 28)}")`])());
const yes = (d) => (d <= 0 ? any([() => any(['TRUE', 'FALSE']), () => `(${num(0)}${any(['>', '<', '>=', '<=', '=', '<>'])}${num(0)})`])() : any([() => `AND(${yes(d - 1)},${yes(d - 1)})`, () => `OR(${yes(d - 1)},${yes(d - 1)})`, () => `NOT(${yes(d - 1)})`, () => `XOR(${yes(d - 1)},${yes(d - 1)})`, () => `ISNUMBER(${any([num, text])(d - 1)})`, () => `ISTEXT(${any([num, text])(d - 1)})`, () => `ISERROR(${num(d - 1)})`, () => `ISEVEN(${num(d - 1)})`, () => `EXACT(${text(d - 1)},${text(d - 1)})`, () => `(${text(d - 1)}${any(['=', '<>'])}${text(d - 1)})`, () => `(${num(d - 1)}>${num(d - 1)})`])());
const listed = lines.length;
for (let i = 0; i < MANY; i++) lines.push({ differs: false, text: any([num, num, num, text, text, day, yes])(int(1, 3)) });

const book = S.Book.open(S.blank()), calc = book.sheets[0];
const table = book.addSheet('2', { ...S.emptySheet(), name: 'Data', order: 'W' });
for (const [k, l] of Object.entries(data)) l.forEach((v, r) => { if (v === null) return; const x = table.make(r, S.colIndex(k)); x.v = x.val = v; });
lines.forEach((l, r) => { const x = calc.make(r, 0); x.f = book.parse(l.text, calc, r, 0); if (x.f.wrong) console.log('can’t be read:', l.text, x.f.wrong); });
book.relink(); book.all(); book.run();

const TMP = existsSync('/dev/shm') ? '/dev/shm/allodial-sheets' : join(tmpdir(), 'allodial-sheets');
mkdirSync(TMP, { recursive: true });
const dir = mkdtempSync(join(TMP, 'office-'));
const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
let bad = 0, known = 0;
try {
  writeFileSync(join(dir, 'in.xlsx'), new Uint8Array(await (await S.writeXlsx(book, 'in', { values: false })).arrayBuffer()));
  const r = spawnSync(OFFICE, ['-env:UserInstallation=file://' + join(dir, 'profile'), '--headless', '--norestore', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), join(dir, 'in.xlsx')], { encoding: 'utf8', timeout: 120000 });
  if (!existsSync(join(dir, 'out/in.xlsx'))) throw new Error('LibreOffice gave nothing: ' + r.stdout + r.stderr);
  const theirs = new Uint8Array(readFileSync(join(dir, 'out/in.xlsx'))), back = S.Book.open(await S.readXlsx(theirs)); // the same file through this reader
  const parts = await Zip.unzip(theirs), text = async (n) => new TextDecoder().decode(await parts.get(n)());
  const strings = [...(await text('xl/sharedStrings.xml')).matchAll(/<si>([^]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => plain(t[1])).join(''));
  const got = new Map([...(await text('xl/worksheets/sheet1.xml')).matchAll(/<c r="A(\d+)"([^>]*)>([^]*?)<\/c>/g)].map((m) => { const v = /<v>([^<]*)<\/v>/.exec(m[3])?.[1], t = / t="(\w+)"/.exec(m[2])?.[1]; return [+m[1] - 1, v === undefined ? '' : t === 's' ? strings[v] : t === 'str' ? plain(v) : t === 'b' ? v === '1' : t === 'e' ? v : +v]; }));
  // Complex numbers are texts, and their last digits may differ.
  const nearText = (a, b) => { const n = (s) => String(s).match(/[+-]?[\d.]+(?:E[+-]?\d+)?/g) || [], x = n(a), y = n(b); return x.length === y.length && x.length > 0 && x.every((v, i) => Math.abs(v - y[i]) < 1e-12 * Math.max(1, Math.abs(v))); };
  const say = (v) => (typeof v === 'string' ? JSON.stringify(v) : String(v));
  lines.forEach((l, i) => {
    let mine = book.read(calc, i, 0), his = got.get(i);
    if (S.isErr(mine)) mine = mine.code;
    if (i >= listed && typeof mine === 'boolean' && typeof his === 'number') mine = +mine; // LibreOffice shows true as 1 after some functions
    const same = mine === his || (typeof mine === 'number' && typeof his === 'number' && Math.abs(mine - his) <= 1e-9 * Math.max(1e-300, Math.abs(mine), Math.abs(his))) || (typeof mine === 'number' && typeof his === 'number' && Math.abs(mine - his) < 1e-15) || (/^IM/.test(l.text) && nearText(mine, his));
    if (l.differs) { known++; if (l.excel !== undefined && String(mine) !== l.excel) { bad++; console.log(`BAD  ${l.text}\n     here ${say(mine)}, Excel ${l.excel}`); } else if (same) console.log(`note ${l.text} is the same by now`); return; }
    if (!same) { bad++; console.log(`BAD  ${l.text}\n     here ${say(mine)}, LibreOffice ${say(his)}`); }
  });
  back.run();
  let read = 0;
  lines.forEach((l, i) => { const a = book.read(calc, i, 0), b = back.read(back.sheets[0], i, 0), x = S.isErr(a) ? a.code : a, y = S.isErr(b) ? b.code : b; if (x !== y && !(typeof x === 'number' && Math.abs(x - y) <= 1e-9 * Math.abs(x)) && !l.differs) { bad++; console.log(`BAD  ${l.text}\n     here ${say(x)}, and ${say(y)} as =${back.formulaText(back.sheets[0].cell(i, 0))} from the file LibreOffice wrote`); } else read++; });
  console.log(`${read} of them come to the same when the file LibreOffice wrote is opened here`);
} finally { rmSync(dir, { recursive: true, force: true }); }
const used = new Set(lines.flatMap((l) => [...l.text.matchAll(/([A-Z][A-Z0-9.]*)\(/g)].map((m) => m[1])));
console.log(`${listed} formulas and ${lines.length - listed} made up ones with ${used.size} functions, ${bad} differ, ${known} are known to`);
if (process.env.LOUD) console.log('not in here:', [...S.FUNCTIONS.keys()].filter((f) => !used.has(f)).join(' '));
process.exit(bad ? 1 : 0);
