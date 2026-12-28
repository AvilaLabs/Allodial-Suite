// The first start, with nothing but Allodial Key, and what comes after it.
import { live, sleep, textOf } from './live.mjs';
import { keyapp } from './keyapp.mjs';
await live('start', 7414, async (w) => {
  const { says, give, sure, start, opened } = keyapp(w), me = 'me';
  const A = await w.browser(), a = await A.window(), h1 = (p) => p.js(`$('dialog.start h1')?.textContent`);
  await w.until('it starts with a question', async () => await h1(a) === 'Your files, and only yours'); await a.shot('start-welcome');
  // Drive makes no words and takes none.
  const ways = await a.js(`[...document.querySelectorAll('dialog .way strong')].map((e)=>e.textContent).join()`); w.check('there is one way in', ways === 'Use Allodial Key', ways);
  const seed = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
  w.check('nothing takes words', await a.js(`!real.keys.words&&!real.keys.newWords`));
  for (const what of ['words', 'newWords']) {
    // Somebody who gets around the page finds nothing behind it either.
    await a.js(`new Promise((r)=>{const s=new SharedWorker('worker.js');s.port.onmessage=()=>{};s.port.start?.();s.port.postMessage({do:'${what}',id:99,value:'${seed}'});setTimeout(r,600)})`);
    w.check(`not behind the page either (${what})`, await h1(a) === 'Your files, and only yours' && !(await a.js('S.ready||false')));
  }
  await give(A, a, 'Use Allodial Key', me, 0); await sure(a);
  await w.until('it is open', opened(a)); await a.shot('start-open');
  await a.add([['Mine.txt', 'under my own key']]); await a.safe();
  w.check('it says that it is early', (await a.js(`$('.low p').textContent`)).startsWith('An early version'));
  // a second window, and the page again, need nothing
  const a2 = await A.window(); await w.until('another window is open at once', opened(a2));
  await a.load(); await w.until('and so is the page when it is loaded again beside it', opened(a)); await a2.close();
  await a.load(); await w.until('alone it asks for the key again', async () => await h1(a) === 'Open your files'); await a.shot('start-locked');
  w.check('and only for that', !(await a.js(`!!$('dialog.start :is(input,textarea)')`)));
  await give(A, a, 'Use Allodial Key', me, 0); await w.until('and has everything', async () => (await a.names()).join() === 'Mine.txt');
  // another browser with the same key
  const [B, b] = await start(me, 0); await sure(b, 'Mine.txt'); await w.until('the file is there', async () => await textOf(b, 'Mine.txt') === 'under my own key');
  await b.add([['Also.txt', 'x']]); await b.safe();
  // somebody with the test words sees none of it
  const T = await w.browser(), t = await T.window(); await t.ready(); w.check('test words show nothing of it', (await t.names()).length === 0 && (await t.js(`$('.low p').textContent`)).includes('test words'));
  // stolen, which takes a new key
  await a.js(`go('computers')`); await sleep(600); const other = await a.js(`S.computers.find(c=>!c.here).id`);
  await a.js(`stolen(S.computers.find(c=>c.id===${other}))`); await sleep(500); await a.click(a.text('Put nothing back', 'dialog'));
  await a.shot('start-again'); await give(A, a, 'I replaced it', 'somebody else', 1);
  await w.until('another Allodial Key doesn’t do', async () => /key you have now is missing/.test(await says(a))); await give(A, a, 'Ask for it', me, 1);
  await w.until('mine does', () => a.js(`$('dialog.box h2')?.textContent.startsWith('Lock out')`));
  await a.click(a.text('Lock it out', 'dialog')); await w.until('it is locked out', () => a.js(`$('dialog h2')?.textContent.endsWith('is locked out')`), 15000); await a.click(a.text('Done', 'dialog'));
  await w.until('the other one asks for the new key', () => b.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000);
  await b.click(b.text('Use the new key', 'dialog')); await give(B, b, 'Continue', me, 1);
  await w.until('and has it', () => b.js(`!$('dialog')&&!S.over`), 15000); await b.add([['After.txt', 'y']]); await b.safe();
  await w.until('they go on together', async () => { await a.js(`S.view==='files'||go('files')`); return (await a.names()).includes('After.txt'); }, 15000);
  // forgetting
  await b.js(`go('computers')`); await sleep(400); await b.shot('start-forget'); await b.click(b.text('Forget everything here', '#page')); await b.unwatched(() => b.click(b.text('Forget it', 'dialog'), { wait: 900 }));
  await w.until('it asks again', async () => await h1(b) === 'Your files, and only yours');
  const left = await b.js(`(async()=>{let n=0;for(const {name} of await indexedDB.databases()){const d=await new Promise(r=>{const q=indexedDB.open(name);q.onsuccess=()=>r(q.result)});for(const s of d.objectStoreNames)n+=await new Promise(r=>{const q=d.transaction(s).objectStore(s).count();q.onsuccess=()=>r(q.result)});d.close()}return n})()`);
  w.check('nothing is left in the browser', left === 0, left);
  await give(B, b, 'Use Allodial Key', me, 1); await sure(b, 'Mine.txt'); await w.until('and opens again', async () => (await b.names()).length === 3, 15000);
});
