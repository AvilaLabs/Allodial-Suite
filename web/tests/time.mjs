import { live, sleep, F, lifeOf, textOf, setText } from './live.mjs';
await live('time', 7402, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.add([['Plan.txt', 'one'], ['Old.txt', 'x']]); await a.safe(); await sleep(1100);
  // Drive tells changes apart by the second, and a busy computer may take two of them at once.
  await setText(a, 'Plan.txt', 'one two'); await a.safe(); await sleep(1100);
  await a.js(`change([[${F('Plan.txt')},{name:'Better plan.txt'}]],'renamed')`); await a.safe(); await sleep(1100);
  await setText(a, 'Better plan.txt', 'one two three'); await a.safe(); await sleep(1100);
  await a.js(`remove([${F('Old.txt')}.id])`); await a.safe(); await sleep(500);
  const l = await lifeOf(a, 'Better plan.txt'); w.check('four steps', l.length === 4, l);
  await a.click(a.text('Go back in time', '#foot')); await a.shot('live-time');
  for (let i = 0; i < 4; i++) { await a.click('[aria-label="One change back"]', { wait: 500 }); }
  await a.shot('live-time-back');
  w.check('the old names are back on the screen', (await a.names()).join() === 'Old.txt,Plan.txt', [await a.names(), await a.js(`$('.moment').textContent`)]);
  await a.click(a.item('Plan.txt'), { times: 2, wait: 900 }); 
  w.check('and what was in it', await a.js(`$('dialog.viewer .paper')?.textContent`) === 'one' , await a.js(`$('dialog.viewer .stage')?.textContent`));
  await a.key('Escape'); await sleep(400);
  await a.click(a.text('Put everything back', '#foot'), { wait: 900 });
  await a.safe();
  w.check('everything is put back', (await a.names()).join() === 'Old.txt,Plan.txt' && await textOf(a, 'Plan.txt') === 'one', [await a.names(), await textOf(a, 'Plan.txt').catch(String)]);
  await a.mouse('mouseMoved', ...await a.pos('#toasts .toast'), { button: 'none' }); // it stays while the pointer is on it, however long the other browser takes to start
  const B = await w.browser(), b = await B.window(); await b.ready();
  await w.until('another browser agrees', async () => (await b.names()).join() === 'Old.txt,Plan.txt' && await textOf(b, 'Plan.txt') === 'one');
  await a.click(a.text('Undo', '#toasts'), { wait: 300 });
  await w.until('undo reaches the other browser', async () => (await b.names()).join() === 'Better plan.txt' && await textOf(b, 'Better plan.txt') === 'one two three');
  // versions of one file, on the other browser
  await b.click(b.item('Better plan.txt'), { times: 2, wait: 900 }); await b.click(b.text('History', 'dialog'), { wait: 700 }); await b.shot('live-history');
  for (let i = 0; i < 5; i++) await b.click('[aria-label="Older version"]', { wait: 400 });
  await b.shot('live-history-back');
  w.check('the first version shows', await b.js(`$('dialog.viewer .paper')?.textContent`) === 'one', await b.js(`$('dialog.viewer').textContent`));
  await b.click(b.text('Bring this version back', 'dialog'), { wait: 500 });
  await w.until('it is back everywhere', async () => (await a.names()).join() === 'Plan.txt' && await textOf(a, 'Plan.txt') === 'one');
  w.check('nothing pending', await b.safe());
});
