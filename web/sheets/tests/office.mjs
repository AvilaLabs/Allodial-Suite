// Has LibreOffice work out tests/formulas.txt and compares, with a profile of its own that is thrown away. It is left out if there is no
// LibreOffice here. node web/sheets/tests/office.mjs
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
console.log(`${lines.length} formulas with ${used.size} functions, ${bad} differ, ${known} are known to`);
if (process.env.LOUD) console.log('not in here:', [...S.FUNCTIONS.keys()].filter((f) => !used.has(f)).join(' '));
process.exit(bad ? 1 : 0);
