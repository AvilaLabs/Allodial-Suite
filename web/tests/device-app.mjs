// A device that was opened with the Allodial Key app adds another, after the app was asked. Later the key is replaced, and the added device goes along.
import { live, sleep, textOf } from './live.mjs';
import { keyapp, everyday } from './keyapp.mjs';
import { signing } from './signing.mjs';
await live('device-app', 7466, async (w) => {
  const { asked, reply, earlier, says, give, sure, start, opened } = keyapp(w), { eyes, window, is, press, begin, add, meet, choose, see, shown } = signing(w);
  const me = 'me', goOn = async (B, p, g) => { await p.js(`theNextKey(dialog(),null,()=>window.went=true)`); await p.js(`$('dialog.box').showModal()`); await give(B, p, 'Continue', me, g); await w.until('the new key is there', () => p.js('window.went')); await p.js(`($('dialog.box').shut(),window.went=false,real.nextKey(null))`); await w.until('and in use', () => p.js(`S.number===${g}&&!S.over`), 15000); };
  const [A, a] = await start(me, 0); await sure(a); await w.until('it is open', opened(a)); await a.add([['Mine.txt', 'under the first key']]); await a.safe(); await goOn(A, a, 1); await a.add([['Two.txt', 'under the second']]); await a.safe(); await eyes(a);
  const ready = () => w.until('it asks the app', () => a.js(`/Say yes in the Allodial Key app/.test($('dialog.device-box')?.textContent)`));
  // Somebody else's answer, and then the app without the key in use.
  const C = await w.browser(), c = await window(C); const code = await begin(c);
  await add(a, null); await ready(); await a.shot('device-app-asks'); await reply(A, 'forger', await asked(a), 1); await w.until('an answer without the key in use doesn’t do', async () => /isn’t the key that your files here are under/.test(await says(a))); await a.shot('device-app-other');
  w.check('and it may not go on', /Start again/.test(await a.js(`real.keys.device('look',Uint8Array.from(${JSON.stringify(code)})).then(()=>'',(e)=>e.message)`)));
  await press(a, 'Ask for it'); let url = await asked(a); w.check('it asks for the one in use', earlier(url) === '1', url); await reply(A, 'forger', url, 1); await w.until('still not', async () => /doesn’t have the key/.test(await says(a)));
  await press(a, 'Try again'); await reply(A, me, await asked(a), 2); await is(a, 'Read the code on the new device');
  w.check('nothing else came of the answer', await a.js('S.number===1&&!S.newer&&!S.over'), await a.js('[S.number,S.newer,S.over]'));
  // An answer can't be used for the other thing.
  w.check('a newer key isn’t taken from it', /isn't here yet/.test(await a.js(`real.nextKey(null).then(()=>'',(e)=>e.message)`)));
  await meet(c, a); await press(c, 'Yes, the same'); await choose(c); await w.until('the new one opens', opened(c)); await w.until('with everything, also from under the key before', async () => (await c.names()).join() === 'Mine.txt,Two.txt' && await textOf(c, 'Mine.txt') === 'under the first key' && await textOf(c, 'Two.txt') === 'under the second');
  w.check('and knows the number of its key', await c.js(`S.number===1&&S.how==='device'`), await c.js('[S.number,S.how]')); w.check('the string at the top is the same', await c.js('Me.string') === await a.js('Me.string')); await press(a, 'Done'); await c.add([['Three.txt', '3']]); await c.safe();
  // the key is replaced
  await goOn(A, a, 2); await a.safe(); await w.until('the added one hears of it', () => c.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000); await press(c, 'Later');
  await c.js(`Device.add()`); await is(c, 'That can’t be done now'); await c.shot('device-over'); w.check('it adds nothing before it has the new key', /Use the new key here first/.test(await says(c))); await press(c, 'Close');
  await c.click(c.text('Use it', '#foot')); await press(c, 'Use the new key'); await w.until('it asks where the key is', async () => /Where is your key/.test(await says(c))); await c.shot('device-next'); await press(c, 'In the Allodial Key app'); await give(C, c, 'Continue', me, 2);
  await w.until('its app never gave the key from before', async () => /key you have now is missing/.test(await says(c))); url = await give(C, c, 'Ask for it', me, 2); w.check('and is asked for that', earlier(url) === '1', url);
  await w.until('and goes along', () => c.js(`!$('dialog')&&S.number===2&&!S.over`), 15000); await c.add([['Four.txt', '4']]); await c.safe(); await a.js(`go('files')`); await w.until('they go on together', async () => (await a.names()).includes('Four.txt'), 15000);
  await sleep(1500); await c.load(); await is(c, 'Welcome back'); await c.js(`(()=>{const f=$('dialog .secret');f.value='four quiet hedgehogs'})()`); await press(c, 'Open'); await w.until('the password opens the new key too', async () => await opened(c)() && await c.js('S.number===2'));
});
