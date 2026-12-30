// Somebody else who uses this computer sits at the port of the Allodial Key app and answers with keys of their own. They can store
// what they like at the host as well. Nothing of yours may ever go under such a key.
import { live, sleep, textOf } from './live.mjs';
import { keyapp } from './keyapp.mjs';
import { readdirSync } from 'node:fs';
await live('forged', 7421, async (w) => {
  const { toApp, asked, bring, reply, earlier, says, give, sure, start, opened } = keyapp(w);
  const me = 'me', forger = 'forger', stored = () => readdirSync(w.dir + '/drive', { recursive: true }).filter((f) => !/(^|\/)age$/.test(f)).length;
  const notes = (p) => p.js(`(async()=>{let n=0;for(const d of await indexedDB.databases()){const db=await new Promise((ok,no)=>{const r=indexedDB.open(d.name);r.onsuccess=()=>ok(r.result);r.onerror=no});for(const s of db.objectStoreNames)n+=await new Promise((ok)=>{db.transaction(s).objectStore(s).count().onsuccess=(e)=>ok(e.target.result)});db.close()}return n})()`);
  const fails = (p, x) => p.js(`${x}.then(()=>'',(e)=>e.message)`);
  let url, before = stored();
  // the first key of all, with the number a new app has
  const [A, a] = await start(forger, 0);
  await w.until('it asks whose key that is', async () => /Did your own Allodial Key answer/.test(await says(a))); await a.shot('forged-first'); await sleep(1500);
  w.check('nothing is written down before', [await notes(a), stored() - before, await a.js('S.ready||false')].join() === '0,0,false', [await notes(a), stored() - before]);
  for (const x of ['real.nextKey(null)', 'real.keys.again()']) w.check(`${x.slice(0, 15)} doesn’t get around it`, /confirm the key first/.test(await fails(a, x)), await fails(a, x));
  await a.load(); await w.until('it starts over if the window is closed', async () => /No email or password needed/.test(await says(a)));
  await give(A, a, 'Use Allodial Key', forger, 0); await w.until('and asks again', async () => /Did your own/.test(await says(a))); await a.unwatched(() => a.click(a.text('No, or', 'dialog'), { wait: 900 }));
  await w.until('a no forgets it', async () => /No email or password needed/.test(await says(a))); w.check('altogether', await notes(a) === 0 && stored() === before);
  // files of the forger, so that there is something under that key
  const [X, x] = await start(forger, 0); await sure(x); await x.add([['Welcome.txt', 'hello']]); await x.safe(); before = stored();
  await give(A, a, 'Use Allodial Key', forger, 0); await w.until('planted files are shown and not taken for granted', async () => { const s = await says(a); return /Are these your files/.test(s) && s.includes('Welcome.txt'); }); await a.shot('forged-planted');
  w.check('still nothing written', await notes(a) === 0 && stored() === before); await a.unwatched(() => a.click(a.text('No, they', 'dialog'), { wait: 900 })); await w.until('that is a no as well', async () => /No email or password needed/.test(await says(a)));
  // a no in Allodial Key
  await toApp(a); url = await asked(a); await bring(A, new URL(url).searchParams.get('return') + '#allodial-key=denied'); await w.until('it hears of a no', async () => /declined in Allodial Key/.test(await says(a))); await a.shot('forged-denied');
  // Anybody could have sent that, so the answer to the same question still counts.
  await reply(A, me, url, 0); await sure(a); await w.until('the real one opens', opened(a)); await a.add([['Mine.txt', 'with my key']]); await a.safe();
  // the next start, when the notes know the key
  await a.load(); await w.until('it asks at the next start', async () => /doesn’t store your key/.test(await says(a)));
  for (const n of [0, 5]) {
    await give(A, a, 'Use Allodial Key', forger, n); await w.until(`number ${n} doesn’t open it`, async () => (n ? /Your key was replaced/ : /doesn’t open your files/).test(await says(a)));
    url = await give(A, a, 'Continue', forger, n); w.check('it asks for the one that is missing', earlier(url) === '0', url); await w.until('and leaves it at that', async () => /can’t open the files here/.test(await says(a)));
    await a.click(a.text('Try again', 'dialog')); await w.until('from the start', async () => /doesn’t store your key/.test(await says(a)));
  }
  await give(A, a, 'Use Allodial Key', me, 0); await w.until('the real one does', opened(a)); w.check('with everything', await textOf(a, 'Mine.txt') === 'with my key');
  // a new key for a drive that is open
  const as = async () => { await a.js(`theNextKey(dialog(),null,()=>window.went=true)`); await a.js(`$('dialog.box').showModal()`); };
  const still = async (over = false) => w.check('nothing has moved', await a.js(`!window.went&&S.number===0&&S.generation===0&&S.over===${over}`), await a.js('[window.went,S.number,S.generation,S.over]'));
  const both = async () => {
    await give(A, a, 'Continue', forger, 1); await w.until('a key without mine isn’t taken', async () => /current key is missing/.test(await says(a)));
    w.check('not even by force', /Reload the page/.test(await fails(a, 'real.keys.begin()')) && /isn't here yet/.test(await fails(a, 'real.nextKey(null)')));
    url = await give(A, a, 'Ask for it', forger, 1); w.check('it asks for mine', earlier(url) === '0', url); await w.until('and gives up', async () => /doesn’t have your key/.test(await says(a)));
  };
  await as(); await both(); await a.shot('forged-next'); await still(); await a.js(`$('dialog.box').shut()`);
  // another of my computers has gone on, and the forger has begun to use a key with the same number
  const [B, b] = await start(me, 0); await sure(b, 'Mine.txt'); const [, y] = await start(forger, 1); await w.until('the forger looks', async () => /used Drive before/.test(await says(y))); await y.click(y.text('No, start', 'dialog')); await sure(y); await y.add([['Trap.txt', 'x']]); await y.safe();
  await b.js(`theNextKey(dialog(),null,()=>window.went=true)`); await b.js(`$('dialog.box').showModal()`); await give(B, b, 'Continue', me, 1); await w.until('my other one has the new key', () => b.js('window.went')); await b.js(`($('dialog.box').shut(),real.nextKey(null))`);
  await w.until('this one hears of it', () => a.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000); await a.click(a.text('Use the new key', 'dialog')); await both(); await still(true);
  await a.click(a.text('Try again', 'dialog')); await reply(A, me, await asked(a), 1); await w.until('mine is taken at once', () => a.js(`!$('dialog')&&S.number===1&&!S.over`), 15000); await a.safe();
  w.check('the forger sees nothing', (await x.names()).join() === 'Welcome.txt' && (await y.names()).join() === 'Trap.txt');
});
