// The program inside of Drive, with Drive's made-up files.
import { live, sleep } from './live.mjs';
import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';

live('drive', 8106, async (w) => {
  const p = await w.window('/pdf/index.html'), { same, check } = w, page = 'file://' + join(dirname(fileURLToPath(import.meta.url)), '../../index.html');
  await p.c('Page.navigate', { url: page }); await w.until('Drive is there', () => p.js("typeof PROGRAMS === 'object' && document.querySelectorAll('.thumb').length > 3"));
  const open = (n) => p.js(`(() => { const f = [...S.files.values()].find((f) => cur(f).name === '${n}'); view(f); return f.type; })()`);
  same('Drive knows a PDF', await open('Train tickets.pdf'), 'pdf'); await w.until('it opens in the program', () => p.js("!!document.querySelector('dialog.viewer .alpdf canvas')")); await sleep(500); await p.shot('drive');
  const before = await p.js("[...S.files.values()].find((f) => cur(f).name === 'Train tickets.pdf').v.length");
  await p.click('[data-tool=text]'); await p.click([400, 620]); await p.type('Bring a jumper'); await p.key('Escape'); await p.key('Escape'); await sleep(200); check('Escape leaves the tool and not the file', await p.js("!!document.querySelector('dialog.viewer .alpdf')")); await p.shot('drive');
  await w.until('Drive has a new version', () => p.js(`[...S.files.values()].find((f) => cur(f).name === 'Train tickets.pdf').v.length > ${before}`), 5000);
  check('with the words in it', await p.js("(async () => { const f = [...S.files.values()].find((f) => cur(f).name === 'Train tickets.pdf'); const all = await Pdf.text(await bytesOf(f, cur(f))); return /Bring a jumper/.test(all) && /Coach 7/.test(all); })()"));
  await p.key('Escape'); await p.js("document.querySelector('dialog.viewer [aria-label=Close]')?.click()"); await w.until('it closes', () => p.js("!document.querySelector('dialog.viewer')")); await p.shot('drive list');
  await p.js("newFile('pdf')"); await w.until('a new one opens', () => p.js("!!document.querySelector('dialog.viewer .alpdf canvas')")); same('with one page', await p.js("Pdf.preview(Pdf.blank()) && new Pdf.Doc(Pdf.blank()).pages.length"), 1); await p.js("document.querySelector('dialog.viewer [aria-label=Close]')?.click()"); await sleep(400);
  same('and the search of Drive finds what is in one', await p.js("(async () => { const f = [...S.files.values()].find((f) => cur(f).name === 'Boiler manual.pdf'); return /pilot/.test(await textIn(f, cur(f))); })()").catch((e) => String(e).slice(0, 80)), true);
  // two computers changed it
  same('two versions become one', await p.js(`(() => { const base = Pdf.sample(), put = (text, y) => { const k = new Pdf.Book(base); k.do('', (t) => Pdf.addMark(t, k.doc.pages[0].ref, { kind: 'text', rect: [90, y, 200, y + 20], text, color: [0] })); return k.bytes(); }, m = Pdf.merge(base, put('One', 100), put('Other', 200)); return Pdf.marksOf(new Pdf.Doc(m), 0).map((q) => q.text).sort(); })()`), ['One', 'Other']);
});
