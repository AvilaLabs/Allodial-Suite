import { live, sleep, F, setText, textOf } from './live.mjs';
import { readdirSync } from 'node:fs';
await live('forgood', 7413, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.add([['Plan.txt', 'one'], ['Letter.txt', 'dear you'], ['Old.txt', 'long ago']]); await a.safe();
  const B = await w.browser(), b = await B.window(); await b.ready();
  await w.until('both have them', async () => (await b.names()).length === 3);
  const leaving = () => readdirSync(w.dir + '/drive/host/leaving').length;
  await sleep(1100); await setText(a, 'Plan.txt', 'two'); await a.safe(); await sleep(1100); await setText(a, 'Plan.txt', 'three'); await a.safe();
  await a.js(`remove([${F('Letter.txt')}.id,${F('Old.txt')}.id])`); await a.safe();
  // a folder goes with what is in it
  await a.js(`(()=>{const d=add('folder','Trip');S.folder=null;change([[${F('Plan.txt')},{}]].slice(1),'moved');window.trip=d.id;})()`); await a.safe();
  await a.js(`go('files',window.trip)`); await a.add([['Tickets.txt', 'two seats'], ['Map.txt', 'north']]); await a.safe(); await a.js(`go('files')`);
  await a.js(`remove([window.trip])`); await a.safe();
  await a.js(`go('deleted')`); await sleep(400);
  w.check('three are deleted', (await a.names()).join() === 'Letter.txt,Old.txt,Trip', await a.names());
  await a.js(`S.picked.add(${F('Letter.txt')}.id);render()`); await a.click(a.text('Delete permanently', '#top, header, main'));
  await sleep(300); await a.shot('forgood-ask'); await a.click(a.text('Delete permanently', 'dialog'));
  await w.until('it is gone', async () => (await a.names()).join() === 'Old.txt,Trip'); await a.shot('forgood-toast');
  await w.until('the host heard of it', () => leaving() === 1);
  await a.click(a.text('Undo', '#toasts')); await w.until('it is back', async () => (await a.names()).join() === 'Letter.txt,Old.txt,Trip');
  await w.until('the host keeps it', () => leaving() === 0);
  await a.js(`forGood([${F('Letter.txt')}.id])`); await a.click(a.text('Delete permanently', 'dialog'));
  await b.js(`go('deleted')`); await w.until('the other one sees that', async () => (await b.names()).join() === 'Old.txt,Trip');
  await a.js(`forGood([window.trip])`); await a.click(a.text('Delete permanently', 'dialog'));
  await w.until('a folder goes with all that was in it', async () => (await b.names()).join() === 'Old.txt' && await b.js('S.files.size') === 2 && leaving() === 3);
  // old versions
  await a.js(`go('storage')`); await sleep(400); await a.shot('forgood-storage');
  await a.js(`$('.free', page).scrollIntoView()`); await a.click(a.text('Remove old versions', '#page')); await a.shot('forgood-old'); await a.click(a.text('Remove old versions', 'dialog'));
  await w.until('only the newest is left', async () => await a.js(`${F('Plan.txt')}.v.length`) === 1 && leaving() === 5);
  w.check('and it is right', await textOf(a, 'Plan.txt') === 'three' && await textOf(b, 'Plan.txt') === 'three');
  w.check('what is deleted stays', (await a.js(`[...S.files.values()].length`)) === 2);
  await a.click(a.text('Undo', '#toasts')); await w.until('and that can be taken back too', async () => await a.js(`${F('Plan.txt')}.v.length`) === 3 && leaving() === 3);
  // all that is deleted, from the storage page
  await a.click(a.text('Delete permanently', '#page')); await a.click(a.text('Delete permanently', 'dialog'));
  await w.until('nothing is deleted any more', async () => await a.js('S.files.size') === 1 && leaving() === 4); await a.safe();
  const N = await w.browser(), n = await N.window(); await n.ready();
  await w.until('a new browser knows it too', async () => await n.js('S.files.size') === 1 && await textOf(n, 'Plan.txt') === 'three');
});
