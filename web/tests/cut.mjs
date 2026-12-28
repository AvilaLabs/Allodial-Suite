import { live, sleep, F, textOf } from './live.mjs';
import { readdirSync, readFileSync } from 'node:fs'; import { execSync } from 'node:child_process';
await live('cut', 7404, async (w) => {
  const A = await w.browser(), B = await w.browser(), a = await A.window(), b = await B.window(); await a.ready(); await b.ready();
  await a.js(`add('folder','Work',undefined,0)`); await a.add([['One.txt', 'secret words here']]); await a.safe();
  await a.js(`moveTo([${F('One.txt')}.id],${F('Work')}.id)`); await a.safe();
  w.quiet = /ERR_CONNECTION_REFUSED|Failed to load/;
  await w.stop();
  await w.until('it says there is no connection', () => a.js(`$('#foot').textContent.includes('No connection')`), 6000);
  await a.add([['Offline.txt', 'written without a connection'], ['Large.bin', 5000000]]); await a.js(`change([[${F('Work')},{name:'Job'}]],'renamed');render()`);
  await sleep(1500); await a.shot('live-offline'); w.check('they show already', (await a.names()).join() === 'Job,Large.bin,Offline.txt', await a.names());
  await w.start();
  await w.until('they arrive in the other browser', async () => (await b.names()).join() === 'Job,Large.bin,Offline.txt', 15000); await a.safe();
  w.check('the text', await textOf(b, 'Offline.txt') === 'written without a connection');
  // deleting a folder with what is in it, and back
  await b.js(`remove([${F('Job')}.id])`); await w.until('the folder is gone', async () => !(await a.names()).includes('Job'));
  await a.js(`go('deleted')`); await sleep(500); w.check('only the folder shows as deleted', (await a.names()).join() === 'Job', await a.names());
  await a.js(`bringBack([${F('Job')}.id])`); await a.js(`go('files')`); await a.safe();
  await b.js(`go('files')`); await w.until('it is back', async () => (await b.names()).includes('Job')); await b.click(b.item('Job'), { times: 2, wait: 700 });
  await w.until('with what was in it', async () => (await b.names()).join() === 'One.txt'); w.check('and its text', await textOf(b, 'One.txt') === 'secret words here');
  // download
  await b.js(`download(${F('One.txt')})`); await w.until('downloaded', () => readdirSync(B.down).includes('One.txt') && readFileSync(B.down + '/One.txt', 'utf8') === 'secret words here');
  // what is on the disks
  const find = (d) => { try { return execSync(`grep -rlaE "secret words|Offline.txt|One.txt" ${d} || true`).toString().trim(); } catch (e) { return String(e); } };
  w.check('the host has nothing readable', find(w.dir + '/drive') === '', find(w.dir + '/drive'));
  await sleep(500); console.log('in the browser profile:', find(A.prof) || 'nothing');
  // the computer page
  await a.js(`go('computers')`); await sleep(400); await a.shot('live-computers'); await a.js(`go('storage')`); await sleep(500); await a.shot('live-storage');
  await a.c('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 2, mobile: true }); await a.js(`go('files')`); await sleep(500); await a.shot('live-phone');
});
