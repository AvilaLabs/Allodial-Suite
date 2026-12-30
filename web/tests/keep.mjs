// How long old versions stay. The days themselves pass in core/tests, as no browser waits a month.
import { live, sleep, F } from './live.mjs';
import { readdirSync } from 'node:fs';
await live('keep', 7419, async (w) => {
  const A = await w.browser(), B = await w.browser(), a = await A.window(), b = await B.window();
  await a.ready(); await b.ready();
  const soon = () => readdirSync(w.dir + '/drive/host/soon').length;
  await a.click(a.text('Add')); await a.click('[data-new=doc]');
  await w.until('a new document opens', () => a.js(`!!$('dialog.viewer .docs-edit')`));
  await sleep(500); await a.click('.docs-edit');
  for (const t of ['One. ', 'Two. ', 'Three. ']) { await a.type(t); await sleep(3500); }
  await w.until('what is saved while somebody writes is stored for a short time', async () => soon() >= 2, 12000);
  await a.click('.viewbar [aria-label=Close]'); await w.until('it closes', () => a.js(`!$('dialog.viewer')`));
  await a.add([['Plan.txt', 'one']]); await a.safe(20000);
  const before = soon();
  await a.add([['Other.txt', 'two']]); await a.safe(20000);
  w.check('another file stays right away', soon() === before, [before, soon()]);
  // the setting
  await a.click('[data-go=storage]', { wait: 500 });
  const says = (p) => p.js(`$('.free', page)?.textContent || ''`);
  w.check('it says for how long', (await says(a)).includes('Kept for 30 days'), await says(a));
  await a.js(`$('.free', page).scrollIntoView()`); await a.click(a.text('Change', '.free')); await sleep(200); await a.shot('keep-menu');
  await a.click(a.text('Forever', '.menu'));
  await w.until('it is set', async () => (await says(a)).includes('Kept forever'));
  await b.click('[data-go=storage]', { wait: 300 });
  await w.until('and on the other computer', async () => (await says(b)).includes('Kept forever'), 15000);
  await w.until('the host keeps every save now', async () => soon() === 0, 15000);
  await a.shot('keep-forever');
  // shorter again, which asks first
  await b.js(`$('.free', page).scrollIntoView()`); await b.click(b.text('Change', '.free')); await b.click(b.text('30 days', '.menu')); await sleep(300); await b.shot('keep-ask');
  await b.click(b.text('Remove what is older', 'dialog'));
  await w.until('back to a month on both', async () => (await says(a)).includes('Kept for 30 days') && (await says(b)).includes('Kept for 30 days'), 15000);
  w.check('nothing is lost by that today', await a.js(`${F('Untitled.aldoc')}.v.length`) >= 3);
});
