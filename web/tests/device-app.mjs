// A device that was opened with the Allodial Key app adds another, after the app was asked. Later the key is replaced, and the added device goes along.
// Then a phone comes in, with the page as the Android app shows it. What the app itself does is made up here: its address, its lock and its back button.
import { live, sleep, textOf } from './live.mjs';
import { keyapp, everyday } from './keyapp.mjs';
import { signing } from './signing.mjs';
import { createServer, request } from 'node:http';
await live('device-app', 7466, async (w) => {
  const { asked, reply, earlier, says, give, sure, start, opened } = keyapp(w), { lit, letters, opened: isOpen, eyes, window, is, press, begin, add, meet, choose, see, shown } = signing(w);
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

  // ---- a phone ----
  // The page is under the address that it has in the app. `send.js` puts what is sent into a header for Android, and there is no Android here.
  const door = createServer((q, r) => {
    if (q.url === '/lock') return r.end(Buffer.alloc(32, 7));
    if (q.url === '/phone/send.js') { r.setHeader('content-type', 'text/javascript'); return r.end(''); }
    const there = `127.0.0.1:${w.port}`, to = request({ host: '127.0.0.1', port: w.port, path: q.url, method: q.method, headers: { ...q.headers, host: there, ...(q.headers.origin && { origin: `http://${there}` }) } }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); });
    to.on('error', () => r.destroy()); r.on('close', () => to.destroy()); q.pipe(to);
  });
  await new Promise((ok) => door.listen(0, '127.0.0.1', ok));
  const hand = async () => {
    const B = await w.browser(null, [`--host-resolver-rules=MAP allodial.invalid 127.0.0.1:${door.address().port}`, '--unsafely-treat-insecure-origin-as-secure=http://allodial.invalid']);
    const p = await B.window('http://allodial.invalid/'); await p.c('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
    await eyes(p); await p.js(`(()=>{const c=new MessageChannel();window.app=[];c.port2.onmessage=(e)=>app.push(JSON.parse(e.data));window.toPage=(m)=>c.port2.postMessage(JSON.stringify(m));dispatchEvent(new MessageEvent('message',{data:'allodial',ports:[c.port1]}));toPage({what:'hello',can:true,lock:false,signs:{}})})()`);
    return [B, p];
  };
  // Somebody makes a key on it. The keyboard of the phone never comes up for the words, and there is no password.
  const [, f] = await hand(), secret = () => f.js(`app.filter(m=>m.what==='secret').at(-1)?.on||false`), tap = (x) => f.js(`(()=>{for(const c of ${JSON.stringify(x)}){const b=[...document.querySelectorAll('.letters button')].find(b=>b.textContent===c);if(b.disabled)throw new Error('no '+c);b.click();if([...document.querySelectorAll('.now b')].every(b=>!b.textContent))return}const o=[...document.querySelectorAll('.offers button')].find(b=>b.textContent===${JSON.stringify(x)});o?.click()})()`);
  await is(f, 'Your files, and only yours'); await f.shot('phone-start'); await press(f, 'This is my first one'); await is(f, 'An account you own'); await f.shot('phone-one'); await press(f, 'Next'); await f.shot('phone-reset'); await press(f, 'On a signing device'); await f.shot('phone-signer'); await press(f, 'Back'); await press(f, 'On this phone'); await is(f, 'This is your Allodial Key'); await w.until('it has settled', () => f.js(`!$('.waits')`)); w.check('the phone beats once', await f.js(`app.filter(m=>m.what==='tick').length`) === 1); await sleep(700); await f.shot('phone-made'); await press(f, 'Write it down'); await is(f, 'Write these words on paper'); await sleep(900); await f.shot('phone-write'); w.check('Android takes no pictures of the words', await secret());
  const made = await f.js(`[...document.querySelectorAll('.words li')].map(l=>l.textContent)`); await press(f, 'They’re on my paper'); await is(f, 'Look at your paper'); w.check('nor of the page that asks for some', await secret()); w.check('there is no field that a keyboard comes up for', await f.js(`!document.querySelector('dialog.start :is(input,textarea)')`));
  const three = await f.js(`[...document.querySelectorAll('.typed i')].map(e=>+e.textContent)`); await tap(made[three[0] - 1]); await tap(made[three[1] - 1].slice(0, 2)); await f.shot('phone-check'); await f.js(`document.querySelector('.pad').value=${JSON.stringify(`${made[three[0] - 1]} ${made[three[1] - 1]}`)}`); await tap(made[three[2] - 1]);
  await is(f, 'Your key now opens Drive'); await sleep(900); await f.shot('phone-opens'); w.check('it says that the files are only here', await f.js(`/files are only on this phone/.test($('dialog.start').textContent)`)); w.check('and pictures are allowed again', !(await secret())); await press(f, 'Open Drive'); await w.until('Drive is open', isOpen(f));
  // The same key on another phone, typed.
  const [, g] = await hand(); await is(g, 'Your files, and only yours'); await press(g, 'I’ve used'); await press(g, 'On paper'); await is(g, 'Type your words'); await g.js(`(()=>{const p=document.querySelector('.pad');p.value=${JSON.stringify(made.slice(0, 7).join(' '))};p.dispatchEvent(new Event('input'))})()`); await g.shot('phone-typing');
  await g.js(`(()=>{const p=document.querySelector('.pad');p.value=${JSON.stringify(made.join(' '))};p.dispatchEvent(new Event('input'))})()`); await press(g, 'Continue'); await w.until('the typed words open it', async () => await isOpen(g)() || /Your Allodial Key opens this too/.test(await says(g))); 
  const [D, d] = await hand();
  const back = async () => { await d.js(`toPage({what:'back'})`); await sleep(400); }, left = () => d.js(`app.filter(m=>m.what==='leave').length`);
  await eyes(c); await is(d, 'Your files, and only yours'); await press(d, 'I’ve used'); await is(d, 'Where is your key?'); await d.shot('phone-where'); w.check('the Allodial Key app isn’t offered on a phone', !(await d.js(`/Allodial Key app/.test($('dialog.start').textContent)`)));
  await begin(d); await back(); await is(d, 'Where is your key?'); w.check('back goes back, and not out of the app', await left() === 0);
  await begin(d); await d.shot('phone-shows'); await add(c); await see(c, await shown(d)); await is(c, 'Do both show the same letters?'); await press(c, 'Yes, the same'); await is(c, 'Show this to the new device'); await press(d, 'Read its code'); await is(d, 'Read the code on the other one'); await see(d, await shown(c)); await is(d, 'Do both show the same letters?'); w.check('the letters are the same', await letters(c) === await letters(d));
  await back(); await is(d, 'Nothing was opened'); w.check('back is no, when it asks', await left() === 0 && !(await d.js('S.ready'))); await press(c, 'Done');
  await press(d, 'Start again'); await is(d, 'Show this to your other device'); await add(c); await meet(d, c); await press(d, 'Yes, the same'); await w.until('the phone opens without a password', isOpen(d)); await press(c, 'Done');
  await w.until('with the files', async () => (await d.names()).join() === 'Four.txt,Mine.txt,Three.txt,Two.txt'); w.check('its camera is off', await lit(d) === 0);
  await d.js(`go('computers')`); await sleep(400); await d.shot('phone-page'); w.check('the page about the phone can add a device', await d.js(`/A new device/.test($('#page').textContent)`));
  // It adds a laptop.
  const E = await w.browser(), e = await window(E); await begin(e); await add(d, null); await w.until('it says who can do that', () => d.js(`/Whoever holds this phone/.test($('dialog.device-box')?.textContent)`)); await d.shot('phone-adds'); await press(d, 'Continue'); await is(d, 'Read the code on the new device');
  await back(); w.check('back closes the box', !(await d.js(`!!$('dialog')`)) && await lit(d) === 0); await add(d, null); await w.until('again', () => d.js(`/Whoever holds this phone/.test($('dialog.device-box')?.textContent)`)); await press(d, 'Continue'); await is(d, 'Read the code on the new device'); await meet(e, d); await press(e, 'Yes, the same'); await choose(e); await w.until('the laptop opens', isOpen(e)); await w.until('with the files too', async () => (await e.names()).length === 4); await press(d, 'Done');
  // The camera was refused for good.
  await d.js(`filmed.refuse='NotAllowedError'`); await add(d, null); await w.until('once more', () => d.js(`/Whoever holds this phone/.test($('dialog.device-box')?.textContent)`)); await press(d, 'Continue'); await is(d, 'The camera can’t be used'); await d.shot('phone-refused'); await d.click(d.text('Open the settings', 'dialog')); w.check('the settings of Android open', await d.js(`app.some(m=>m.what==='settings')`));
  door.closeAllConnections(); door.close();
});
