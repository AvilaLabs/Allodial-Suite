// Gives a Word file made here to LibreOffice, if there is one, and reads what it makes of it. It runs without a window and with
// a profile of its own, so one that is open is left alone.
//   node web/docs/tests/office.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
require('../edit.js'); require('../convert.js');
const D = require('../docx.js'), F = D.format, E = D.edit;
const SOFFICE = ['/usr/bin/soffice', '/usr/local/bin/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'].find(existsSync);
if (!SOFFICE) { console.log('no LibreOffice here, nothing was tried'); process.exit(0); }
const TMP = existsSync('/dev/shm') ? '/dev/shm/allodial-docs' : join(tmpdir(), 'allodial-docs');
mkdirSync(TMP, { recursive: true });
const dir = mkdtempSync(TMP + '/office-');
let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'BAD ', name, ok ? '' : String(extra).slice(0, 1500)); };
try {
  let d = D.read.markdown('# Title\n\n## Heading\n\nSome **bold** and *italic* with [a link](https://example.org/) and a note[^1].\n\n5. five\n6. six\n    1. deep\n7. seven\n\nBetween.\n\n1. again\n\n- a\n    - b\n\n- [x] done\n- [ ] open\n\n> A quote.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nThe end.\n\n[^1]: The note.\n');
  d = E.addBreak(d, E.caret(d.blocks[d.blocks.length - 1].id)).doc;
  const c = E.addComment(d, { a: { id: d.blocks[2].id, at: 0 }, h: { id: d.blocks[2].id, at: 4 } }, 'A comment', 'Mara');
  d = { ...c.doc, header: ['Left', '', 'Right'], footer: ['', '{page} / {pages}', ''] };
  writeFileSync(dir + '/a.docx', new Uint8Array(await (await D.exports.docx(F.write(d), 'Test')).arrayBuffer()));
  const make = (to, out) => execFileSync(SOFFICE, [`-env:UserInstallation=file://${dir}/profile`, '--headless', '--convert-to', to, '--outdir', dir + out, dir + '/a.docx'], { stdio: 'ignore', timeout: 100000 });
  make('docx', '/again'); make('txt:Text', '');
  const said = readFileSync(dir + '/a.txt', 'utf8');
  check('LibreOffice reads the text and the numbers of the lists', ['Title', 'Some bold and italic', '5. five', '6. six', 'a. deep', '7. seven', '1. again', 'A quote.', 'The end.'].every((x) => said.includes(x)), said);
  const back = F.read(await D.imports.docx(new Uint8Array(readFileSync(dir + '/again/a.docx'))));
  // Its own file says the same things in its own way.
  check('and what it writes is read here again', D.write.markdown(back) === D.write.markdown(d), D.write.markdown(back));
  check('with the comment, the header and the footer', [...back.comments.values()].map((x) => x.text + x.quote).join() === 'A commentSome' && back.header.join('|') === 'Left||Right' && back.footer.join('|') === '|{page} / {pages}|', JSON.stringify([[...back.comments.values()], back.header, back.footer]));
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`${bad} bad`);
process.exit(bad ? 1 : 0);
