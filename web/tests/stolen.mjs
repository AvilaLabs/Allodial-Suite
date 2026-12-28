import { live, sleep, F, setText, textOf } from './live.mjs';
await live('stolen', 7411, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.add([['Plan.txt', 'mine'], ['Photo.txt', 'a photo']]); await a.safe();
  const B = await w.browser(), b = await B.window(); await b.ready();
  await b.add([['From the desk.txt', 'desk']]); await b.safe();
  const T = await w.browser(), t = await T.window(); await t.ready();
  await w.until('all three have everything', async () => (await a.names()).length === 3 && (await t.names()).length === 3);
  await sleep(1500);
  // somebody takes the third computer
  await t.js(`remove([${F('Photo.txt')}.id])`); await t.safe(); await sleep(1500);
  await setText(t, 'Plan.txt', 'spoiled'); await t.safe();
  await w.until('the damage is everywhere', async () => (await a.names()).length === 2 && await textOf(a, 'Plan.txt') === 'spoiled');
  await a.click('[data-go=computers]', { wait: 500 }); await a.shot('stolen-computers');
  const rows = () => a.js(`[...document.querySelectorAll('#page .row')].map(r=>r.innerText.replace(/\\s+/g,' '))`);
  w.check('three computers', (await rows()).length === 3, await rows());
  const thief = await t.js('S.computers.find(c=>c.here).id');
  await a.js(`stolen(S.computers.find(c=>c.id===${thief}))`); await sleep(600);
  await a.js(`$('dialog .tape').focus()`); await a.key('End'); await sleep(500);
  await a.key('ArrowLeft'); await sleep(500); await a.key('ArrowLeft'); await sleep(700); await a.shot('stolen-when');
  await a.click(a.text('Continue', 'dialog')); await a.shot('stolen-lock');
  // the first time the host stops answering when the key is changed already
  await a.js(`{ const next = real.nextKey; real.nextKey = async (to, only) => { real.nextKey = next; await next(null); return -1; }; }`);
  await a.click(a.text('Lock it out', 'dialog'));
  await w.until('it offers to put the files back once more', () => a.js(`!!${a.text('Put them back', 'dialog')}`)); await a.shot('stolen-half');
  w.check('they are as the thief left them', await textOf(a, 'Plan.txt') === 'spoiled');
  await a.click(a.text('Put them back', 'dialog'));
  await w.until('it says that it is done', () => a.js(`$('dialog h2')?.textContent.endsWith('is locked out')&&!!${a.text('Done', 'dialog')}`)); await a.shot('stolen-done');
  await a.click(a.text('Done', 'dialog')); await a.js(`go('files')`);
  await w.until('everything is back', async () => (await a.names()).join() === 'From the desk.txt,Photo.txt,Plan.txt' && await textOf(a, 'Plan.txt') === 'mine');
  await a.safe();
  // the other two hear of it, and one of them is ours
  await w.until('the desk says so', () => b.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000); await b.shot('stolen-other');
  await b.click(b.text('Later', 'dialog'));
  w.check('and it still says so below', await b.js(`$('#foot').textContent.includes('needs the new key')`), await b.js(`$('#foot').textContent`));
  await b.add([['Meanwhile.txt', 'written before the new key']]);
  await b.click(b.text('Use it', '#foot')); await b.click(b.text('Use the new key', 'dialog'));
  await w.until('the desk is back, with what was written there', async () => (await b.names()).join() === 'From the desk.txt,Meanwhile.txt,Photo.txt,Plan.txt', 15000);
  await b.safe(); w.check('no window is left open', !(await b.js(`!!$('dialog')`)));
  await w.until('the first one has that too', async () => (await a.names()).includes('Meanwhile.txt'), 15000);
  // the thief goes on
  await t.js(`document.querySelector('dialog')?.close()`);
  await setText(t, 'Plan.txt', 'spoiled again'); await t.add([['Hello.txt', 'from the thief']]); await sleep(4000);
  await setText(a, 'Plan.txt', 'mine, and new'); await a.safe();
  await w.until('ours agree', async () => await textOf(b, 'Plan.txt') === 'mine, and new', 15000);
  w.check('nothing from the thief', !(await a.names()).includes('Hello.txt') && !(await b.names()).includes('Hello.txt'));
  w.check('and nothing to the thief', !(await t.names()).includes('Meanwhile.txt') && await textOf(t, 'Plan.txt') === 'spoiled again', await t.names());
  await a.js(`go('computers')`); await sleep(400); await a.shot('stolen-after');
  w.check('one doesn’t have the new key', (await rows()).filter((r) => r.includes('No new key yet')).length === 1, await rows());
  // a new browser gets it all from the host
  const N = await w.browser(), n = await N.window(); await n.ready();
  await w.until('a new browser is under the new key', async () => (await n.names()).length === 4 && await textOf(n, 'Plan.txt') === 'mine, and new', 15000);
});
