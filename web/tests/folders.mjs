import { live, sleep, F } from './live.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, renameSync } from 'node:fs';
// The page beside two computers with real folders.
await live('folders', 7444, async (w) => {
  await w.stop(); console.log(await w.start(['demo', w.dir + '/demo', String(w.port)]));
  const L = w.dir + '/demo/laptop', D = w.dir + '/demo/desktop';
  const A = await w.browser(), a = await A.window(); await a.ready();
  await w.until('the folders are made', () => existsSync(L) && existsSync(D));
  mkdirSync(L + '/Trip'); writeFileSync(L + '/Trip/list.txt', 'tent'); writeFileSync(D + '/top.md', '# hi');
  await w.until('the page shows them', async () => (await a.names()).join() === 'Trip,top.md', 20000);
  await w.until('what is inside comes a moment later', () => a.js(`!!${F('list.txt')}`));
  w.check('who did it', await a.js(`cur(${F('list.txt')}).by`) === 'Laptop' && await a.js(`cur(${F('top.md')}).by`) === 'Desktop', await a.js(`[...S.files.values()].map(f=>cur(f).by)`));
  await a.add([['From the page.txt', 'hello folder']]);
  await a.js(`(()=>{const f=${F('list.txt')};change([[f,{body:words2body('tent, stove'),size:11,ver:null}]],'edited')})()`);
  await w.until('they are in the folders', () => [L, D].every((d) => existsSync(d + '/From the page.txt') && readFileSync(d + '/Trip/list.txt', 'utf8') === 'tent, stove'), 20000);
  await a.js(`change([[${F('Trip')},{name:'Journey'}]],'renamed')`);
  await w.until('a folder gets its new name', () => existsSync(D + '/Journey/list.txt') && !existsSync(D + '/Trip'), 20000);
  rmSync(D + '/Journey', { recursive: true });
  await w.until('deleted on the page', async () => !(await a.names()).includes('Journey'), 20000);
  await a.js(`bringBack([[...S.files.values()].find(f=>cur(f).name==='Journey').id])`);
  await w.until('back on both computers', () => [L, D].every((d) => existsSync(d + '/Journey/list.txt') && readFileSync(d + '/Journey/list.txt', 'utf8') === 'tent, stove'), 20000);
  await a.js(`go('computers')`); await sleep(400); await a.shot('live-computers2');
  console.log(w.said().split('\n').slice(-4).join('\n'));
});
