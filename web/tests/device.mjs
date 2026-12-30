// Somebody has Drive open on one device and signs in on another with it. Each reads a code from the other one.
import { live, sleep, textOf } from './live.mjs';
import { signing } from './signing.mjs';
await live('device', 7464, async (w) => {
  const { eyes, window, title, is, press, hint, letters, shown, see, says, fill, choose, opened, own, begin, add, meet, notes } = signing(w);
  /** From here on the worker of a browser counts what it sends to the host. */
  const count = (B) => B.inWorker(`(()=>{self.sent=0;const f=self.fetch;self.fetch=(...a)=>{self.sent++;return f(...a)};const s=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.send=function(...a){self.sent++;return s.apply(this,a)};return 1})()`);
  const A = await w.browser(), a = await window(A); await own(a);
  await a.add([['Plan.txt', 'from the laptop'], ['Second.txt', '2']]); await a.safe();
  const B = await w.browser(), b = await window(B); const first = await begin(b); await count(B); await b.shot('device-new-1');
  w.check('the first code is a version and a point', first.length === 34 && first[0] === 1 && [2, 3].includes(first[1]), first);
  // the open one asks for its password first
  await add(a, null); await is(a, 'Add a device'); await w.until('it asks for the password', () => a.js(`!!$('dialog.device-box .secret')`)); await a.shot('device-old-password');
  await fill(a, 'four quiet hedgehog'); await press(a, 'Continue'); await w.until('a wrong one doesn’t do', async () => /isn't the password/.test(await hint(a)));
  for (const [step, value] of [['look', first], ['give', []]]) w.check(`nor is there a way around it with ${step}`, /expired or was already used|Start again/.test(await a.js(`real.keys.device('${step}',Uint8Array.from(${JSON.stringify(value)})).then(()=>'',(e)=>e.message)`)));
  await fill(a, 'four quiet hedgehogs'); await press(a, 'Continue'); await is(a, 'Scan the code on the new device'); await a.shot('device-old-1');
  // codes that aren't one
  const off = [1, 2, ...Array(31).fill(0), 5];
  for (const [what, bytes, re] of [['something else', [1, 2, 3], /isn’t a code for signing in/], ['a link', [...Buffer.from('https://example.org/')], /isn’t a code/], ['a cut one', first.slice(0, 33), /isn’t a code/], ['one that is no point', off, /isn’t a code/], ['another version', [0, ...first.slice(1)], /another version/]]) await says(a, bytes, re), w.check(`${what} changes nothing`, await title(a) === 'Scan the code on the new device');
  // the letters differ
  await see(a, first); await is(a, 'Do both devices show the same letters?'); await a.shot('device-old-2');
  w.check('they are those of the new one', await letters(a) === await letters(b), [await letters(a), await letters(b)]); w.check('and nothing else is shown yet', await shown(a) === null);
  await press(a, 'No'); await is(a, 'No device was added'); w.check('not after a no either', await shown(a) === null); w.check('and the worker forgot it', /Start again/.test(await a.js(`real.keys.device('give').then(()=>'',(e)=>e.message)`))); await a.shot('device-old-no');
  await press(a, 'Start again'); await w.until('it asks for the password again', () => a.js(`!!$('dialog.device-box .secret')`)); await fill(a, 'four quiet hedgehogs'); await press(a, 'Continue'); await is(a, 'Scan the code on the new device');
  await see(a, first); await is(a, 'Do both devices show the same letters?'); await press(a, 'Yes, the same'); await is(a, 'Show this to the new device'); await a.shot('device-old-3');
  const second = await shown(a); w.check('the second code has its size', second[0] === 1 && second.length > 154 && second.length <= 192, second.length);
  // the new one reads
  await press(b, 'Read its code'); await is(b, 'Scan the code on the other device'); await b.shot('device-new-2');
  const spoiled = [...second]; spoiled[60] ^= 1;
  for (const [bytes, re] of [[first, /the code of a new device/], [spoiled, /for another device, or a part of it is damaged/], [second.slice(0, -1), /damaged/], [[9, 9], /isn’t a code/]]) await says(b, bytes, re);
  await see(b, second); await is(b, 'Do both devices show the same letters?'); await b.shot('device-new-3'); w.check('the letters of the second code', await letters(a) === await letters(b));
  await sleep(1500); w.check('nothing is written down or sent before someone says yes', await notes(b) === 0 && await B.inWorker('self.sent') === 0 && !(await b.js('S.ready')), [await notes(b), await B.inWorker('self.sent')]);
  await press(b, 'No'); await is(b, 'Nothing was opened'); await b.shot('device-new-no');
  for (const step of ['yes', 'use', 'read']) w.check(`after a no there is no ${step}`, /Start again/.test(await b.js(`real.keys.device('${step}',Uint8Array.from(${JSON.stringify(second)})).then(()=>'',(e)=>e.message)`)));
  // Once more. The code from before is over, on both.
  await press(b, 'Start again'); await is(b, 'Show this to your other device'); const next = await shown(b); w.check('another code this time', next.join() !== first.join());
  await press(a, 'Done'); w.check('the box is closed', !(await a.js(`!!$('dialog')`))); await add(a); await says(a, first, /used already/); await see(a, next); await is(a, 'Do both devices show the same letters?'); await press(a, 'Yes, the same'); await is(a, 'Show this to the new device'); await press(b, 'Read its code'); await is(b, 'Scan the code on the other device');
  await says(b, second, /for another device/); await see(b, await shown(a)); await is(b, 'Do both devices show the same letters?');
  w.check('a second code counts once', /Start again/.test(await b.js(`real.keys.device('read',Uint8Array.from(${JSON.stringify(await shown(a))})).then(()=>'',(e)=>e.message)`)));
  await press(b, 'Yes, the same'); await is(b, 'Choose a password'); await b.shot('device-new-4'); w.check('still nothing is written or sent', await notes(b) === 0 && await B.inWorker('self.sent') === 0);
  await choose(b, 'another good password'); await w.until('it is open', opened(b));
  await w.until('with the same files', async () => (await b.names()).join() === 'Plan.txt,Second.txt'); w.check('and what is in them', await textOf(b, 'Plan.txt') === 'from the laptop'); await b.shot('device-new-open');
  w.check('it is the same Drive', await b.js('Me.string') === await a.js('Me.string') && (await b.js(`$('.low p').textContent`)).startsWith('Early version'));
  w.check('and both have the same for sharing', await a.js('S.sharing') === 'ready' && await b.js('S.sharing') === 'ready', [await a.js('S.sharing'), await b.js('S.sharing')]);
  // both ways
  await press(a, 'Done'); await b.add([['Third.txt', 'from the phone']]); await b.safe(); await a.js(`go('files')`); await w.until('the first one sees what the new one adds', async () => (await a.names()).length === 3 && await textOf(a, 'Third.txt') === 'from the phone');
  // the next start, and this one can add a device itself
  await sleep(1500); await b.load(); await eyes(b); await is(b, 'Welcome back'); await press(b, 'I forgot it'); await is(b, 'Without the password'); await b.shot('device-forgot'); await press(b, 'Back'); await is(b, 'Welcome back'); await fill(b, 'another good password'); await press(b, 'Open'); await w.until('its own password opens it', opened(b));
  await b.js(`go('computers')`); await sleep(400); await b.shot('device-computers'); w.check('it says how it opens', /locked with your password/.test(await b.js(`$('#page').textContent`)));
  await b.click('#top .me'); await b.shot('device-profile'); await b.click(b.text('Add a device', '.popup')); await w.until('it asks for its own password', () => b.js(`!!$('dialog.device-box .secret')`)); await press(b, 'Cancel');
  w.check('a device with a Drive can’t join another', /already has a Drive/.test(await b.js(`real.keys.device('new').then(()=>'',(e)=>e.message)`)));
  // The third one has a key store of its own, as the desktop app and a phone do, and wants no password.
  const C = await w.browser(), c = await window(C); await is(c, 'Private file storage'); await C.inWorker(`(lock=new Uint8Array(32).fill(9),say({online:true,safe:true,notes:[],needs:'new',password:false}),1)`); await w.until('it has a key store', () => c.js('S.kept'));
  await begin(c); await add(b, 'another good password'); await meet(c, b); await press(c, 'Yes, the same'); await w.until('it opens without a password', opened(c)); await w.until('with everything', async () => (await c.names()).length === 3); await press(b, 'Done');
  await add(c, null); await w.until('and says that whoever sits there can add one', () => c.js(`/anyone using this computer/.test($('dialog.device-box')?.textContent)`)); await c.shot('device-old-nothing'); await press(c, 'Cancel');
  // with the test words
  const T = await w.browser(), t = await window(T); await t.ready(); await eyes(t); await add(t, null); await w.until('test words are said to be that', () => t.js(`/test words that everyone knows/.test($('dialog.device-box')?.textContent)`)); await press(t, 'Continue'); await is(t, 'Scan the code on the new device');
});
