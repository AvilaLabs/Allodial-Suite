import { live, sleep, textOf } from './live.mjs';
import { readdirSync } from 'node:fs';
await live('start', 7414, async (w) => {
  const A = await w.browser(), a = await A.window();
  const h1 = () => a.js(`$('dialog.start h1')?.textContent`);
  await w.until('it starts with a question', async () => await h1() === 'Your files, and only yours'); await a.shot('start-welcome');
  // new words
  await a.click(a.text('Use 12 words', 'dialog')); await a.click(a.text('Make new words', 'dialog'));
  await w.until('there are words', async () => (await h1()).startsWith('Write these')); await a.shot('start-words');
  const words = await a.js(`[...document.querySelectorAll('.words li')].map(l=>l.textContent)`);
  w.check('twelve, and not the example', words.length === 12 && words.join(' ') !== 'legal winner thank year wave sausage worth useful legal winner thank yellow', words);
  await a.click(a.text('I wrote them down', 'dialog'));
  for (let i = 0; i < 3; i++) {
    const n = +/\d+/.exec(await h1())[0];
    if (!i) { await a.shot('start-which'); await a.js(`[...document.querySelectorAll('.choices button')].find(b=>b.textContent!==${JSON.stringify(words[n - 1])}).click()`); w.check('a wrong one is noticed', (await a.js(`$('dialog .hint').textContent`)).includes(`isn’t word ${n}`)); }
    await a.js(`[...document.querySelectorAll('.choices button')].find(b=>b.textContent===${JSON.stringify(words[n - 1])}).click()`); await sleep(300);
  }
  await w.until('it is open', () => a.js(`S.ready&&!$('dialog.start')`)); await a.shot('start-open');
  await a.add([['Mine.txt', 'under my own words']]); await a.safe();
  w.check('it says that it is early', (await a.js(`$('.low p').textContent`)).startsWith('An early version'));
  // a second window, and the page again, need nothing
  const a2 = await A.window(); await w.until('another window is open at once', () => a2.js(`S.ready&&!$('dialog.start')`)); 
  await a.load(); await w.until('and so is the page when it is loaded again beside it', () => a.js(`S.ready&&!$('dialog.start')`)); await a2.close();
  await a.load(); await w.until('alone it takes the words again', async () => await h1() === 'Type your words'); await a.shot('start-locked');
  await a.type(words.join(' ')); await a.click(a.text('Continue', 'dialog')); await w.until('and has everything', async () => (await a.names()).join() === 'Mine.txt');
  // another browser, with the words typed
  const B = await w.browser(), b = await B.window(); await w.until('the other one asks', () => b.js(`!!$('dialog.start')`));
  await b.click(b.text('Use 12 words', 'dialog')); await b.click(b.text('I have words', 'dialog')); await b.type(words.slice(0, 11).join(' ') + ' zebr'); await sleep(200);
  await b.click(b.text('Continue', 'dialog')); await w.until('a word that isn’t one is noticed', async () => /word 12/i.test(await b.js(`$('dialog .hint').textContent`))); await b.shot('start-typed');
  await b.js(`(()=>{const t=$('dialog textarea');t.value=${JSON.stringify(' ' + words.join('  ').toUpperCase() + ' ')};t.dispatchEvent(new Event('input'))})()`);
  await b.click(b.text('Continue', 'dialog')); await w.until('the file is there', async () => (await b.names()).join() === 'Mine.txt' && await textOf(b, 'Mine.txt') === 'under my own words');
  await b.add([['Also.txt', 'x']]); await b.safe();
  // somebody with the test words sees none of it
  const T = await w.browser(), t = await T.window(); await t.ready(); w.check('test words show nothing of it', (await t.names()).length === 0 && (await t.js(`$('.low p').textContent`)).includes('test words'));
  // stolen, which takes the words again
  await a.js(`go('computers')`); await sleep(600); const other = await a.js(`S.computers.find(c=>!c.here).id`);
  await a.js(`stolen(S.computers.find(c=>c.id===${other}))`); await sleep(500); await a.click(a.text('Put nothing back', 'dialog'));
  await a.shot('start-again'); await a.type('legal winner thank year wave sausage worth useful legal winner thank yellow'); await a.click(a.text('Continue', 'dialog'));
  await w.until('other words don’t do', async () => /aren’t the ones|aren't the ones/.test(await a.js(`$('dialog .hint').textContent`)));
  await a.js(`(()=>{const t=$('dialog textarea');t.value=${JSON.stringify(words.join(' '))};t.dispatchEvent(new Event('input'))})()`); await a.click(a.text('Continue', 'dialog'));
  await a.click(a.text('Lock it out', 'dialog')); await w.until('it is locked out', () => a.js(`$('dialog h2')?.textContent.endsWith('is locked out')`), 15000); await a.click(a.text('Done', 'dialog'));
  await w.until('the other one asks for the new key', () => b.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000);
  await b.click(b.text('Use the new key', 'dialog')); await b.type(words.join(' ')); await b.click(b.text('Continue', 'dialog'));
  await w.until('and has it', () => b.js(`!$('dialog')&&!S.over`), 15000); await b.add([['After.txt', 'y']]); await b.safe();
  await w.until('they go on together', async () => { await a.js(`S.view==='files'||go('files')`); return (await a.names()).includes('After.txt'); }, 15000);
  // forgetting
  await b.js(`go('computers')`); await sleep(400); await b.shot('start-forget'); await b.click(b.text('Forget everything here', '#page')); await b.unwatched(() => b.click(b.text('Forget it', 'dialog'), { wait: 900 }));
  await w.until('it asks again', () => b.js(`$('dialog.start h1')?.textContent==='Your files, and only yours'`));
  const left = await b.js(`(async()=>{let n=0;for(const {name} of await indexedDB.databases()){const d=await new Promise(r=>{const q=indexedDB.open(name);q.onsuccess=()=>r(q.result)});for(const s of d.objectStoreNames)n+=await new Promise(r=>{const q=d.transaction(s).objectStore(s).count();q.onsuccess=()=>r(q.result)});d.close()}return n})()`);
  w.check('nothing is left in the browser', left === 0, left);
  await b.click(b.text('Use 12 words', 'dialog')); await b.click(b.text('I have words', 'dialog')); await b.type(words.join(' ')); await b.click(b.text('Continue', 'dialog'));
  await w.until('and opens again', async () => (await b.names()).length === 3, 15000);
});
