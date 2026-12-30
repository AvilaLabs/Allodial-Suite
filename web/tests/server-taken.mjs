// Somebody who has the key names one of their own as the next at the server, before the owner has named theirs. Then the server can't be taken
// back, and the files go on in another place, on both computers.
import { live, R, sleep, textOf } from './live.mjs';
import { signing, ABOUT } from './signing.mjs';
import { spawn } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
const sha = (...b) => { const h = createHash('sha256'); b.forEach((x) => h.update(x)); return h.digest(); }, th = (tag, ...b) => sha(sha(tag), sha(tag), ...b);
const hmac = (key, ...b) => { const h = createHmac('sha512', key); b.forEach((x) => h.update(x)); return h.digest(); }, N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const four = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }, root = hmac('Bitcoin seed', pbkdf2Sync(ABOUT, 'mnemonic', 2048, 64, 'sha512'));
const at = (...path) => path.reduce((i, step) => {
  const next = hmac(i.subarray(32), Buffer.from([0]), i.subarray(0, 32), four(step | 0x80000000)), sum = (BigInt('0x' + next.subarray(0, 32).toString('hex')) + BigInt('0x' + i.subarray(0, 32).toString('hex'))) % N;
  return Buffer.concat([Buffer.from(sum.toString(16).padStart(64, '0'), 'hex'), next.subarray(32)]);
}, root);
const context = th('authority/v0/context', 'program:allodial-suite'), own = (g) => th('authority/v0/encryption-key', at(75698983, 0, 1, g, ...[0, 4, 8, 12].map((n) => context.readUInt32BE(n))).subarray(0, 32));

await live('server-taken', 7485, async (w) => {
  const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', others = [], { eyes, press, own: typed, title, is } = signing(w);
  const run = async (args, ready) => { const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; p.stdout.on('data', (d) => (s += d)); others.push(p); for (let i = 0; i < 100 && !ready.test(s); i++) await sleep(50); return { said: s, p }; };
  const serve = (name, port) => run(['serve', `${w.dir}/${name}`, `127.0.0.1:${port}`], /Stop with/), codeIn = (s) => /allodrive1\S+/.exec(s)?.[0], P = w.port + 1, Q = w.port + 2;
  const foot = (p) => p.js(`$('#foot').textContent`), box = (p) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent||''`), holds = (p) => p.js(`$('.holds')?.textContent||''`);
  const connect = async (p, c) => { await p.js(`(()=>{const f=[...document.querySelectorAll('textarea.server-code')].at(-1);f.value=${JSON.stringify(c)}})()`); await press(p, 'Connect'); };
  const words = (p) => p.js(`(()=>{const f=[...document.querySelectorAll('dialog[open] .typing textarea')].at(-1);f.value=${JSON.stringify(ABOUT)};f.dispatchEvent(new Event('input'))})()`);
  const there = (p, port) => p.js(`(S.place.server?.address||'').endsWith(':${port}')&&S.place.at===S.place.notes&&S.safe&&S.online`), menu = async (p, what) => { await p.click(p.text('Change', '.holds')); await p.click(p.text(what, '.popup')); };
  /** What a program with the key of the generation `g` can say at the server that is in use. It is said from the worker, as the page can't connect to anything. */
  const names = (B, g, id) => B.inWorker(`(async()=>{const at=place.at,hex=(s)=>Uint8Array.from(s.match(/../g),(x)=>parseInt(x,16));const r=await fetch('/',{method:'POST',body:new Blob([Uint8Array.of(16),hex(at),hex(${JSON.stringify('SECRET')}),Uint8Array.of(19),hex(${JSON.stringify(id)})])});return [r.status,await r.text()]})()`.replace('SECRET', secret(g)));
  let host = null; const secret = (g) => th('allodial-suite/v0/place', own(g), Buffer.from(host, 'hex')).toString('hex'), THIEF = '77'.repeat(32);
  const locked = async (p) => { await p.js(`stolen({name:'Old laptop',id:7})`); await press(p, 'Put nothing back'); await words(p); await press(p, 'Continue'); await press(p, 'Lock it out'); };
  // As somebody sees it on a phone, light and dark.
  const look = async (p, name) => { for (const value of ['light', 'dark']) { await p.c('Emulation.setDeviceMetricsOverride', { width: 400, height: 860, deviceScaleFactor: 1, mobile: false }); await p.c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] }); await sleep(400); await p.shot(`${name}-${value}`); } await p.c('Emulation.clearDeviceMetricsOverride'); await p.c('Emulation.setEmulatedMedia', { features: [] }); await sleep(400); };
  w.quiet = /ERR_CONNECTION_REFUSED|Failed to load|status of (401|403|503)/;
  try {
    const one = await serve('first', P), two = await serve('second', Q), codes = [one, two].map((s) => codeIn(s.said));
    const A = await w.browser(), a = await A.window(); await eyes(a); await typed(a); await a.add([['One.txt', 'first'], ['Large.bin', 3000000]]); await a.safe();
    await a.js(`go('storage')`); await a.click(a.text('Save to a server')); await press(a, 'Use my own server'); await connect(a, codes[0]); await w.until('it connects', async () => /Connected to/.test(await box(a)));
    await press(a, 'Move them'); await is(a, 'Type your key once'); w.check('it says why', /only your words can then take the files over/.test(await box(a)), await box(a)); await look(a, 'taken-words');
    await press(a, 'Leave it out'); await w.until('they are on the server all the same', () => there(a, P), 60000);
    await w.until('Storage says that this is open', async () => /could take over your place/.test(await holds(a))); await look(a, 'taken-open');
    await a.js(`S.how='app';document.querySelector('.holds-open button').click()`); await sleep(300); w.check('with the app, words that were only on a signing device stay there', /only ever been on a signing device, leave them there/.test(await box(a)), await box(a)); await look(a, 'taken-protect-app'); await press(a, 'Not now'); await a.js(`S.how='words'`);
    await a.click(a.text('Prevent that', '.holds')); await look(a, 'taken-protect'); await press(a, 'Don’t show this again'); await sleep(300);
    w.check('the line can be put away', !/could take over/.test(await holds(a))); await a.click(a.text('Change', '.holds')); w.check('and it can still be done', await a.js(`!!${a.text('Protect it', '.popup')}`)); await a.key('Escape');

    // The thief comes before another computer of the owner has named the right one, as each does when it starts with the words.
    await a.js(`go('storage')`); await menu(a, 'Protect it'); host = await a.js('S.place.at'); const said = await names(A, 0, THIEF); w.check('the thief names a key', said[0] === 200, said);
    await words(a); await press(a, 'Use them'); await w.until('the words find out', async () => /somebody else who has your key was there first/.test(await box(a))); await look(a, 'taken-late'); await press(a, 'Not now');

    await run(['web', w.dir + '/two', String(w.port + 3)], /http:/); const B = await w.browser(), b = await B.window(`http://127.0.0.1:${w.port + 3}/`); await eyes(b);
    await w.until('the other computer asks', () => b.js(`!!$('dialog.start')`)); await press(b, 'My files are on a server'); await connect(b, codes[0]); await w.until('the other computer is connected', async () => /Connected to/.test(await box(b))); await typed(b);
    await w.until('and has the files', async () => (await b.names()).length === 2, 40000); await b.safe(60000);

    // one computer after the other gives the server up
    await locked(a); await is(a, 'This server can’t be taken back', 40000); w.check('it says that nothing is lost', /All of your files are on this computer/.test(await box(a)), await box(a)); await look(a, 'taken-first');
    await press(a, 'Cancel'); await w.until('a no changes nothing', async () => await a.js(`S.number===0`) && await there(a, P), 60000); await a.add([['Later.txt', 'later']]); await a.safe(60000);
    await locked(a); await is(a, 'This server can’t be taken back', 40000); await press(a, 'Keep them here'); await w.until('it is locked out', async () => /is locked out/.test(await box(a)), 60000); w.check('and says where the files are', /on this computer now\. You can save them/.test(await box(a)), await box(a)); await look(a, 'taken-done'); await press(a, 'Done');
    await w.until('here, under the new key', () => a.js(`S.number===1&&!S.place.server&&S.place.at===S.place.notes&&S.safe`), 40000); w.check('with every file', (await a.names()).length === 3 && await textOf(a, 'Later.txt') === 'later');
    await b.add([['From two.txt', 'two']]); await b.safe(60000);
    await locked(b); await is(b, 'This server can’t be taken back', 40000); w.check('it names what is only there', /files are only on that server: .*Large\.bin/.test(await box(b)), await box(b)); await look(b, 'taken-second');
    await press(b, 'Keep them here'); await w.until('the other one is done as well', async () => /is locked out/.test(await box(b)), 90000); w.check('nothing is missing', !/except/.test(await box(b)), await box(b)); await press(b, 'Done');
    await w.until('here too', () => b.js(`S.number===1&&!S.place.server&&S.place.at===S.place.notes&&S.safe`), 40000);

    // both to another server, where the next key is named first
    await a.js(`go('storage')`); await a.click(a.text('Save to a server')); await press(a, 'Use my own server'); await connect(a, codes[1]); await w.until('it connects', async () => /Connected to/.test(await box(a))); await press(a, 'Move them'); await words(a); await press(a, 'Move them');
    await w.until('they are on the second server', () => there(a, Q), 60000); await sleep(1500); w.check('nothing is open there', !/could take over/.test(await holds(a)), await holds(a));
    host = await a.js('S.place.at'); const late = await names(A, 1, THIEF); w.check('the thief comes too late', late[0] === 403, late);
    await b.js(`go('storage')`); await b.click(b.text('Save to a server')); await press(b, 'Use my own server'); await connect(b, codes[1]); await w.until('its key is known there', async () => /has a place on it already/.test(await box(b))); await press(b, 'Move them'); w.check('and needs no words', await title(b) !== 'Type your key once');
    await b.js(`go('files')`); await a.js(`go('files')`); await w.until('both have the same', async () => (await a.names()).length === 4 && (await b.names()).length === 4, 90000); w.check('the texts', await textOf(a, 'From two.txt') === 'two' && await textOf(b, 'Later.txt') === 'later' && await b.js(`(async()=>{const f=[...S.files.values()].find((f)=>cur(f).name==='Large.bin');return (await real.blob(cur(f))).size})()`) === 3000000);
    await locked(a); await w.until('there the lock-out works', async () => /is locked out/.test(await box(a)), 60000); await press(a, 'Done'); await w.until('under the third key', () => a.js('S.number===2')); const again = await names(A, 2, THIEF); w.check('and the one after it is named already', again[0] === 403, again);

    // nothing is called safe before that is known
    await a.c('Page.addScriptToEvaluateOnNewDocument', { source: `window.feet=new Set();setInterval(()=>{const f=document.querySelector('#foot');if(f)feet.add(f.textContent)},5)` });
    two.p.kill('SIGSTOP'); await a.load(); await eyes(a); await is(a, 'Welcome back', 40000); await a.js(`(()=>{const f=$('dialog .secret');f.value='four quiet hedgehogs';f.dispatchEvent(new Event('input'))})()`); await press(a, 'Open'); await sleep(6000);
    const feet = await a.js(`[...feet]`); two.p.kill('SIGCONT'); w.check('without an answer it says nothing about safe', feet.length > 1 && !feet.some((x) => /is safe|Saved/.test(x)), feet); await w.until('and says it when it knows', async () => /Everything is safe/.test(await foot(a)), 60000);
  } finally { for (const { pid } of others) try { process.kill(pid, 'SIGKILL'); } catch {} }
});
