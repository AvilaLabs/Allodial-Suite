// Opening, scrolling, zooming, marking text, copying, searching, links and the keyboard, with real keys and a real mouse.
import { live, sleep } from './live.mjs';
import { start } from './tools.mjs';
import { Pdf, tools } from './lib.mjs';

live('open', 8101, async (w) => {
  const p = await start(w); await p.calm(); await p.shot('open');
  same('three pages', await p.js('page.app.view.sheets.length'), 3); function same(...a) { return w.same(...a); }
  // marking and copying
  let a = await p.word(0, 'house'), z = await p.word(0, 'shed'); await p.drag(a.a, z.z);
  const copied = () => p.js("(() => { const d = new DataTransfer(), e = new ClipboardEvent('copy', { clipboardData: d, cancelable: true, bubbles: true }); document.dispatchEvent(e); return d.getData('text/plain'); })()");
  same('marked with the mouse', await copied(), 'house, the yard behind it and the shed'); await p.shot('marked');
  a = await p.word(0, 'covers'); await p.click(a.m, { times: 2 }); same('a double click takes the word', await copied(), 'covers');
  await sleep(500); await p.click(a.m, { times: 3 }); same('a third one the line', (await copied()).trim(), 'This lease covers the house, the yard behind it and the shed.');
  await p.click(a.a); await p.key('ArrowRight', 8); await p.key('ArrowRight', 8 | 2); w.check('the keyboard marks too', (await copied()).length > 2, await copied());
  await p.key('a', 2); const all = await copied(); w.check('everything can be marked, and lines of a paragraph are joined', all.includes('either side, and the last month is settled') && all.includes('stay there.'), all);
  await p.key('Escape'); same('Escape lets go', await p.js('page.app.view.sel'), null);
  // scrolling and zooming
  const at = () => p.js('[page.app.view.at, Math.round(page.app.view.scale * 100), page.app.view.el.scrollTop]'); const c = await p.pos('.alpdf-view');
  const wheel = async (dy, modifiers = 0) => { await p.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c[0], y: c[1], deltaX: 0, deltaY: dy, modifiers }); await sleep(150); };
  const before = await at(); await wheel(400); const after = await at(); w.check('the wheel scrolls and nothing else', after[1] === before[1] && after[2] > before[2] + 300, [before, after]);
  await wheel(-120, 2); const big = await at(); w.check('with Ctrl it makes larger', big[1] > after[1], big); await p.calm(); await p.key('0', 2); same('Ctrl and 0 is the real size', (await at())[1], 100);
  await p.js('page.app.view.zoomTo(4)'); await p.calm(); w.check('a sharp part at 400 %', await p.js("(() => { const d = page.app.view.sheets[page.app.view.at]; return !d.detail || d.canvas.width * d.canvas.height <= 6.2e6; })()")); await p.shot('large');
  await p.js("page.app.view.zoomTo('width')"); await p.click('.alpdf-page'); await p.keys('3'); await p.key('Enter'); await sleep(800); same('to page 3 by its number', (await at())[0], 2);
  // searching
  await p.key('f', 2); await p.type('SHED'); await w.until('found', () => p.js("/of 5$/.test(page.app.search.say.textContent)")); await p.shot('search'); const one = await p.js('page.app.search.say.textContent'); await p.key('Enter'); w.check('the next one', one !== await p.js('page.app.search.say.textContent'));
  await p.key('Escape'); await sleep(50); same('what was found stays marked', (await copied()).toLowerCase(), 'shed'); same('and the search is closed', await p.js('page.app.search.el.hidden'), true);
  // the panel
  await p.click('[aria-label="Pages, contents and notes"]'); await w.until('small pages', () => p.js("[...document.querySelectorAll('.alpdf-small canvas')].filter((c) => c.width > 60).length === 3")); await p.shot('pages');
  await p.click('.alpdf-tabs [aria-label=Contents]'); await p.click('(() => [...document.querySelectorAll(".alpdf-entry")].find((e) => e.textContent === "The house"))()'); await sleep(400); same('contents lead there', (await at())[0], 1); await p.shot('contents');
  // links
  const link = tools.pdf([['<</Type/Annot/Subtype/Link/Rect[100 690 200 712]/A<</S/URI/URI(https://example.org/a?b=1)>>>>'], ['<</Type/Annot/Subtype/Link/Rect[100 640 200 662]/A<</S/JavaScript/JS(app.alert\\(1\\))>>>>'], ['<</Type/Annot/Subtype/Link/Rect[100 590 200 612]/A<</S/URI/URI(javascript:alert\\(1\\))>>>>']], 'BT /F1 14 Tf 100 695 Td (A web link) Tj 0 -50 Td (A script) Tj 0 -50 Td (Another) Tj ET', '/Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>', [0, 0, 612, 792], '/Annots[1 0 R 2 0 R 3 0 R]');
  await p.open(link); await p.calm(); await p.click(await p.spot(0, 130, 700)); same('a link shows where it leads first', await p.js("[document.querySelector('.alpdf-address').textContent, document.querySelector('.alpdf-goes a').getAttribute('rel')]"), ['https://example.org/a?b=1', 'noopener noreferrer']); await p.shot('link'); await p.key('Escape');
  for (const y of [650, 600]) { await p.click(await p.spot(0, 130, y)); w.check('a script is never followed', await p.js("!document.querySelector('.alpdf-goes') && /run|followed/.test(document.querySelector('.alpdf-toasts')?.textContent)"), y); }
  // where somebody stopped
  await p.js("globalThis.kept = Pdf.sample(), page.show(kept, 'Again').then(() => true)"); await p.js('page.app.view.go(1)'); await sleep(700); await p.js("page.show(kept, 'Again').then(() => true)"); await sleep(200); same('it opens again where one stopped', (await at())[0], 1);
  // for screen readers
  await w.until('the text is there for screen readers', () => p.js("(() => { const e = page.app.view.sheets[1].read.children[0]; return e?.tagName === 'H2' && e.textContent === 'The house'; })()"));
  void Pdf;
});
