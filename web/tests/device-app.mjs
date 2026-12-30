// A device that was opened with the Allodial Key app adds another, after the app was asked. Later the key is replaced, and the added device goes along.
// Then a phone comes in, with the page as the Android app shows it. What the app itself does is made up here: its address, its lock and its back button.
import { live, sleep, textOf } from './live.mjs';
import { keyapp, everyday } from './keyapp.mjs';
import { signing } from './signing.mjs';
import { createServer, request } from 'node:http';
import { createECDH, createHash, createHmac, pbkdf2Sync } from 'node:crypto';
/** The part for Drive from the words, as core/src/part.rs has it. Drive doesn't look at the mark, nor yet at the hash-based keys. */
function drivePart(words) {
  const sha = (...b) => { const h = createHash('sha256'); b.forEach((x) => h.update(x)); return h.digest(); }, th = (tag, ...b) => sha(sha(tag), sha(tag), ...b);
  const hmac = (key, ...b) => { const h = createHmac('sha512', key); b.forEach((x) => h.update(x)); return h.digest(); }, N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const four = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }, root = hmac('Bitcoin seed', pbkdf2Sync(words, 'mnemonic', 2048, 64, 'sha512'));
  /** The private key and the chain code at a path, where every step is hardened. */
  const at = (...path) => path.reduce((i, step) => {
    const key = i.subarray(0, 32), next = hmac(i.subarray(32), Buffer.from([0]), key, four(step | 0x80000000)), sum = (BigInt('0x' + next.subarray(0, 32).toString('hex')) + BigInt('0x' + key.toString('hex'))) % N;
    return Buffer.concat([Buffer.from(sum.toString(16).padStart(64, '0'), 'hex'), next.subarray(32)]);
  }, root);
  const KEYS = 75698983, [CHAT, PAY, FILE] = [67726584, 806589, 70737669], context = th('authority/v0/context', 'program:allodial-suite');
  const watch = (wallet) => { const o = at(KEYS, wallet, 0), e = createECDH('secp256k1'); e.setPrivateKey(o.subarray(0, 32)); return Buffer.concat([four(wallet), e.getPublicKey(null, 'compressed'), o.subarray(32), Buffer.alloc(32, 7)]); };
  const own = at(KEYS, 0, 1, 0, ...[0, 4, 8, 12].map((n) => context.readUInt32BE(n)));
  return Buffer.concat([Buffer.from([3]), Buffer.alloc(8, 9), Buffer.from([3, 3]), ...[CHAT, PAY, FILE].map(watch), four(0), at(KEYS, FILE, 1, 0), four(0),
    th('authority/v0/encryption-key-2', th('authority/v0/everyday-hash', own))]).toString('hex');
}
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
  w.check('and knows the number of its key', await c.js(`S.number===1&&S.how==='device'`), await c.js('[S.number,S.how]')); w.check('neither has anything for sharing, as the app gives nothing for that', await a.js('S.sharing') === 'none' && await c.js('S.sharing') === 'none'); w.check('the string at the top is the same', await c.js('Me.string') === await a.js('Me.string')); await press(a, 'Done'); await c.add([['Three.txt', '3']]); await c.safe();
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
  const hand = async (more = {}) => {
    const B = await w.browser(null, [`--host-resolver-rules=MAP allodial.invalid 127.0.0.1:${door.address().port}`, '--unsafely-treat-insecure-origin-as-secure=http://allodial.invalid']);
    const p = await B.window('http://allodial.invalid/'); await p.c('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
    await eyes(p); await p.js(`(()=>{const c=new MessageChannel();window.app=[];window.kin={there:false,can:true,kept:false,choice:0,fetch:{not:0},pay:{kept:false,choice:0}};c.port2.onmessage=(e)=>{const m=JSON.parse(e.data),of=m.app==='pay'?kin.pay:kin,is=()=>({there:m.app!=='pay'&&kin.there,can:kin.can,kept:of.kept,choice:of.choice,people:m.app!=='pay'&&kin.there?!!kin.people:undefined});app.push(m);const r=m.what==='both'?is():m.what==='choose'?(of.choice=m.choice,m.choice&&(of.kept=false),is()):m.what==='keep'?{on:of.kept=kin.can&&!of.choice}:m.what==='fetch'?kin.fetch:m.what==='people'?{on:kin.people=m.on&&!kin.no,...(m.on&&kin.no&&{why:kin.no})}:m.what==='forget'?(kin.kept=kin.pay.kept=false,{on:true}):null;if(r)toPage({n:m.n,...r})};window.toPage=(m)=>c.port2.postMessage(JSON.stringify(m));dispatchEvent(new MessageEvent('message',{data:'allodial',ports:[c.port1]}));Object.assign(kin,${JSON.stringify(more)});toPage({what:'hello',can:true,lock:false,signs:{}})})()`);
    return [B, p];
  };
  // Somebody makes a key on it. The keyboard of the phone never comes up for the words, and there is no password.
  const [, f] = await hand(), secret = () => f.js(`app.filter(m=>m.what==='secret').at(-1)?.on||false`), tap = (x) => f.js(`(()=>{for(const c of ${JSON.stringify(x)}){const b=[...document.querySelectorAll('.letters button')].find(b=>b.textContent===c);if(b.disabled)throw new Error('no '+c);b.click();if([...document.querySelectorAll('.now b')].every(b=>!b.textContent))return}const o=[...document.querySelectorAll('.offers button')].find(b=>b.textContent===${JSON.stringify(x)});o?.click()})()`);
  await is(f, 'Your files, and only yours'); await f.shot('phone-start'); await press(f, 'This is my first one'); await is(f, 'An account you own'); await f.shot('phone-one'); await press(f, 'Next'); await is(f, 'One key for any website'); await f.shot('phone-sites'); await press(f, 'Next'); await is(f, 'Your key is 12 words'); await f.shot('phone-reset'); await press(f, 'On a signing device'); await f.shot('phone-signer'); await press(f, 'Back'); await press(f, 'On this phone'); await is(f, 'These 12 words are your key'); await w.until('the points are the words', () => f.js(`!$('.waits')`)); w.check('the phone beats once', await f.js(`app.filter(m=>m.what==='tick').length`) === 1); await sleep(1500); await f.shot('phone-write'); w.check('Android takes no pictures of the words', await secret());
  const made = await f.js(`[...document.querySelectorAll('.words li')].map(l=>l.textContent)`); await press(f, 'My key is on paper'); await is(f, 'Type three words of your key'); w.check('nor of the page that asks for some', await secret()); w.check('there is no field that a keyboard comes up for', await f.js(`!document.querySelector('dialog.start :is(input,textarea)')`));
  const three = await f.js(`[...document.querySelectorAll('.typed i')].map(e=>+e.textContent)`); await tap(made[three[0] - 1]); await tap(made[three[1] - 1].slice(0, 2)); await f.shot('phone-check'); await f.js(`document.querySelector('.pad').value=${JSON.stringify(`${made[three[0] - 1]} ${made[three[1] - 1]}`)}`); await tap(made[three[2] - 1]);
  await is(f, 'This is a hot seed'); await f.shot('phone-hot'); await press(f, 'Continue'); await is(f, 'Your key now opens Drive'); await sleep(900); await f.shot('phone-opens'); w.check('it says that the files are only here', await f.js(`/files are only on this phone/.test($('dialog.start').textContent)`)); w.check('and pictures are allowed again', !(await secret())); await press(f, 'Open Drive'); await w.until('Drive is open', isOpen(f));
  // The same key on another phone, typed.
  const [, g] = await hand(); await is(g, 'Your files, and only yours'); await press(g, 'I’ve used'); await press(g, 'On paper'); await is(g, 'Type your key'); await g.js(`(()=>{const p=document.querySelector('.pad');p.value=${JSON.stringify(made.slice(0, 7).join(' '))};p.dispatchEvent(new Event('input'))})()`); await g.shot('phone-typing');
  await g.js(`(()=>{const p=document.querySelector('.pad');p.value=${JSON.stringify(made.join(' '))};p.dispatchEvent(new Event('input'))})()`); await press(g, 'Continue'); await w.until('the typed words open it', async () => await isOpen(g)() || /Your Allodial Key opens this too/.test(await says(g))); 
  // Messages gets its part, which the page made while it had the words, and nothing of the words goes with it.
  const kept = (p, app = 'messages') => p.js(`app.filter(m=>m.what==='keep'&&m.app==='${app}').map(m=>m.part)`), [part] = await kept(f);
  w.check('there is a part for Messages', /^03[0-9a-f]{16}0103[0-9a-f]{806}$/.test(part), part); w.check('typed words give the same one', (await kept(g)).join() === part);
  const [money] = await kept(f, 'pay'); w.check('and another one for Pay, of the same key', /^03[0-9a-f]{16}0203[0-9a-f]{872}$/.test(money) && money.slice(0, 18) === part.slice(0, 18), money);
  w.check('Messages hears that Drive has its key', await g.js(`JSON.stringify(app.filter(m=>m.what==='have').map(m=>m.on))`) === '[true]');
  // With Messages on the phone, it has the key already. The part is made up here from the words, in the way that Allodial Key has it.
  const own = drivePart(made.join(' ')), drawing = 'c3'.repeat(16), [, m] = await hand({ there: true });
  await is(m, 'Your files, and only yours'); await m.shot('phone-shared'); await press(m, 'Use the key from Allodial Messages'); await sleep(300); await is(m, 'Your files, and only yours'); w.check('a no changes nothing', !(await m.js('S.ready')));
  for (const [why, title, name] of [[1, 'Messages has nothing for Drive', 'none'], [2, 'You wanted another key here', 'another'], [3, 'The answer of Messages can’t be read', 'wrong'], [4, 'Update both apps first', 'update']]) {
    await m.js(`kin.fetch={not:${why}}`); await press(m, 'Use the key from Allodial Messages'); await is(m, title); await m.shot('phone-shared-' + name); await press(m, 'Back'); await is(m, 'Your files, and only yours');
  }
  await m.js(`kin.fetch={drawing:'${drawing}',part:'00'}`); await press(m, 'Use the key from Allodial Messages'); await is(m, 'The answer of Messages can’t be read'); w.check('something else opens nothing', !(await m.js('S.ready'))); w.check('and it says what to do', /type the key from your paper once/.test(await says(m))); await press(m, 'Back');
  await m.js(`kin.fetch={drawing:'${drawing}',part:'${own}'}`); await press(m, 'Use the key from Allodial Messages'); await is(m, 'Your Allodial Key opens this too'); await sleep(900); await m.shot('phone-shared-opens'); await press(m, 'Open Drive'); await w.until('it opens Drive without any words', isOpen(m));
  w.check('it is the same key', await m.js('Me.string') === await f.js('Me.string')); w.check('and it has no words to make a part from', (await kept(m)).length + (await kept(m, 'pay')).length === 0); w.check('Messages isn’t asked to delete what it has just given', await m.js(`JSON.stringify(app.filter(m=>m.what==='have').map(m=>m.on))`) === '[false]');
  await m.js(`go('computers')`); await w.until('it says that it never saw the words', () => m.js(`/There is no part for Pay\\. Drive has never seen your words/.test($('#page').textContent)`));
  const same = (x) => m.js(`[...document.querySelectorAll('#page .switchrow')].filter(b=>/Both show the same people/.test(b.textContent))${x}`), on = (is) => () => same(`[0].getAttribute('aria-checked')==='${is}'`);
  w.check('only an app that is there can show the same people', await same('.length') === 1 && await on(false)()); await same(`[0].scrollIntoView({block:'center'})`); await m.shot('phone-people');
  await same('[0].click()'); await w.until('Messages said yes', on(true)); w.check('it was asked', await m.js(`JSON.stringify(app.filter(m=>m.what==='people').map(({app,on})=>[app,on]))`) === '[["messages",true]]');
  await same('[0].click()'); await w.until('it can be turned off', on(false)); await m.js(`kin.no='Messages isn’t set up yet'`); await same('[0].click()'); await w.until('and a no is said', () => m.js(`/isn’t set up yet/.test(document.body.textContent)`)); w.check('and it stays off', await on(false)());
  // Somebody wants it in another way.
  const [, o] = await hand(); await is(o, 'Your files, and only yours'); await press(o, 'This is my first one'); await press(o, 'Next'); await press(o, 'Next'); await press(o, 'Advanced'); await is(o, 'Our other apps and this key'); await sleep(400); await o.shot('phone-advanced'); await press(o, 'Messages'); await is(o, 'Messages and this key'); await sleep(400); await o.shot('phone-advanced-one');
  await press(o, 'Another key for Messages'); await is(o, 'Our other apps and this key'); w.check('the app is told', await o.js('kin.choice') === 2 && await o.js('kin.pay.choice') === 0); await press(o, 'Back'); await is(o, 'Your key is 12 words'); await press(o, 'Advanced'); await press(o, 'Messages'); await is(o, 'Messages and this key'); w.check('and it is still chosen', /Another key/.test(await o.js(`document.querySelector('.way[aria-pressed=true]').textContent`)));
  await f.js(`$('dialog.start')&&[...document.querySelectorAll('dialog.start button')].at(-1).click()`); await f.js(`go('computers')`); await w.until('it can be changed later', () => f.js(`/There is a part for Messages/.test($('#page').textContent)`)); await f.js(`[...document.querySelectorAll('#page .way')].find(b=>/Keep nothing/.test(b.textContent)).scrollIntoView({block:'center'})`); await f.shot('phone-settings');
  await f.js(`[...document.querySelectorAll('#page .way')].find(b=>/Keep nothing/.test(b.textContent)).click()`); await w.until('turning it off deletes it', () => f.js(`!kin.kept&&kin.choice===1&&kin.pay.kept&&/There is no part for Messages/.test($('#page').textContent)`));
  const again = async (list) => { await f.js(`(()=>{const p=document.querySelector('dialog.box .pad');p.value=${JSON.stringify(list)};p.dispatchEvent(new Event('input'))})()`); await f.js(`$('dialog.box .solid').click()`); await sleep(500); };
  await f.js(`[...document.querySelectorAll('#page .way')].find(b=>/Keep a part/.test(b.textContent)).click()`); await w.until('turning it on takes the words', () => f.js(`!!$('dialog.box .pad')`)); w.check('which no picture shows', await (async () => { await sleep(500); return secret(); })());
  await again('legal winner thank year wave sausage worth useful legal winner thank yellow'); w.check('others don’t do', await f.js(`!kin.kept&&!!$('dialog.box')`)); await f.shot('phone-again'); await again(made.join(' ')); w.check('and the right ones do', await f.js(`kin.kept&&!$('dialog.box')`)); w.check('with the same part', (await kept(f)).at(-1) === part);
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
