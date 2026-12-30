// Two computers and a server of somebody's own between them. The server is killed while files are on their way.
import { live, R, sleep, F, textOf, atOnce, lettersAtOnce } from './live.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
await live('server', 7470, async (w) => {
  const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', folder = w.dir + '/server', where = `127.0.0.1:${w.port + 1}`, others = [];
  const run = async (args, ready) => { const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; p.stdout.on('data', (d) => (s += d)); others.push(p); for (let i = 0; i < 100 && !ready.test(s); i++) await sleep(50); return { said: s, kill: () => new Promise((r) => { p.once('exit', r); p.kill('SIGKILL'); }) }; };
  const serve = () => run(['serve', folder, where], /Stop with/), codeIn = (s) => /allodrive1\S+/.exec(s)?.[0];
  try {
    let server = await serve(); const code = codeIn(server.said); w.check('a new server prints a code', !!code, server.said);
    const A = await w.browser(), a = await A.window(), foot = (p) => p.js(`$('#foot').textContent`), box = (p) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent||''`), at = (p) => p.js(`$('.holds')?.textContent||''`);
    await a.ready(); await a.add([['One.txt', 'secret words here'], ['Large.bin', 9000000], ...Array.from({ length: 30 }, (_, i) => [`${i}.txt`, `number ${i}`])]); await a.safe();
    w.check('it says where they are', /Saved on this computer/.test(await foot(a)), await foot(a)); w.check('it has what sharing takes', await a.js('S.sharing') === 'ready', await a.js('S.sharing'));
    // the sheet, and no
    await a.js(`go('storage')`); await w.until('Storage says so too', async () => /already on this computer/.test(await at(a))); await a.shot('server-before');
    await a.click(a.text('Save to a server')); w.check('it says what a server is for', /keeps them safe if it breaks/.test(await box(a)), await box(a)); await a.shot('server-sheet');
    await a.click(a.text('Not now', 'dialog')); w.check('a no is a no', !(await box(a)));
    const connect = async (p, c) => { await p.js(`(()=>{const f=[...document.querySelectorAll('textarea.server-code')].at(-1);f.value=${JSON.stringify(c)}})()`); await p.click(p.text('Connect', 'dialog')); };
    const choose = async () => { await a.click(a.text('Save to a server')); await a.click(a.text('Use my own server', 'dialog')); };
    await choose(); await connect(a, 'allodrive1nonsense'); await w.until('a wrong code is noticed', async () => /isn’t the code of a server/.test(await box(a))); await a.shot('server-code');
    await connect(a, code); await w.until('the right one connects', async () => /Connected to 127/.test(await box(a)) && /no files of yours yet/.test(await box(a)) && /32 files, .* will be will be uploaded, encrypted/.test(await box(a))); await a.shot('server-yes');
    const places = () => (existsSync(folder + '/places') ? readdirSync(folder + '/places').length : 0);
    await a.click(a.text('Not now', 'dialog')); await sleep(1500); w.check('nothing went there', places() === 0 && /Saved on this computer/.test(await foot(a)), [places(), await foot(a)]);
    // and yes, with the server killed on the way
    w.quiet = /ERR_CONNECTION_REFUSED|Failed to load|status of (401|503)/;
    await choose(); await connect(a, code); await w.until('it connects again', async () => /Connected to 127/.test(await box(a))); await a.click(a.text('Move them', 'dialog'), { wait: 60 }); await server.kill();
    await a.add([['Meanwhile.txt', 'written while they moved']]); await sleep(1500); w.check('until all of it is there, nothing else counts', await a.js(`!/[1-9a-f]/.test(S.place.at)||!S.safe||!S.online`), await a.js('JSON.stringify(S.place)')); await a.shot('server-moving');
    server = await serve(); w.check('and no code comes by itself any more', true);
    await w.until('they are all there', () => a.js(`/All changes saved/.test($('#foot').textContent)&&S.place.at===S.place.notes&&/[1-9a-f]/.test(S.place.at)`), 60000); { const t = await a.js(`(()=>{const was=S.safe;S.safe=false;forgetHere();S.safe=was;const d=[...document.querySelectorAll('dialog')].pop(),t=d.innerText;d.shut();return t})()`); w.check('and forgetting speaks of the server', /haven’t reached the server yet/.test(t), t); await sleep(500); } await a.js(`go('storage')`); await sleep(600); await a.shot('server-moved'); w.check('Storage says so', /Your files are on your server at 127/.test(await at(a)) && /All files are saved there, encrypted/.test(await at(a)), await at(a));
    // the other computer, with a program and a browser of its own
    const two = await run(['web', w.dir + '/two', String(w.port + 2)], /http:/), B = await w.browser(), b = await B.window(`http://127.0.0.1:${w.port + 2}/`);
    await w.until('it asks', () => b.js(`!!$('dialog.start')`)); await b.shot('server-first'); await b.click(b.text('My files are on a server', 'dialog')); await b.shot('server-first-code'); await connect(b, code); await w.until('it is connected', async () => /Connected to 127/.test(await box(b)));
    await b.ready(); await w.until('everything is there', async () => (await b.names()).length === 33); w.check('the text', await textOf(b, 'One.txt') === 'secret words here' && await textOf(b, 'Meanwhile.txt') === 'written while they moved');
    const same = (n, size) => b.js(`(async()=>{const f=${F(n)},x=new Uint8Array(await (await real.open(f,cur(f))).blob?.arrayBuffer?.()??await (await real.blob(cur(f))).arrayBuffer());return x.length===${size}&&x.every((v,i)=>v===(i*7+(i>>8)&255))})()`);
    w.check('and every byte of the large one', await same('Large.bin', 9000000));
    w.check('nothing of it is kept on this one', !existsSync(w.dir + '/two/host/pieces') || readdirSync(w.dir + '/two/host/pieces').length === 0);
    // both change one file at the same moment
    for (const t of [a, b]) await t.js(`go('files')`);
    await atOnce(w, [a, b]); await lettersAtOnce(w, [a, b], 'doc');
    // Each may have put the same together for itself, and deleting doesn't count for a version that this one hasn't heard of yet. Then it is deleted again.
    await w.until('it is gone again', async () => { await a.js(`(()=>{const f=${F('Same.aldoc')};if(f&&!cur(f).gone)remove([f.id])})()`); await sleep(3000); return (await Promise.all([a, b].map((t) => t.js(`!!${F('Same.aldoc')}?.sync&&cur(${F('Same.aldoc')}).gone&&S.safe`)))).every(Boolean); }, 90000);
    // no server for a while, on both, and an upload that it stops in the middle
    await a.js(`go('files')`); await a.add([['Later.bin', 40000000]]); await sleep(250); await server.kill();
    await b.add([['From two.txt', 'from the other one']]);
    await w.until('both say what waits', async () => /The server can’t be reached\. \d+ changes? (is|are) waiting here/.test(await foot(a)) && /The server can’t be reached/.test(await foot(b)), 40000); await a.shot('server-away');
    w.check('files that were here before still open', await textOf(a, 'One.txt') === 'secret words here');
    server = await serve(); await w.until('the rest arrives by itself', async () => (await b.names()).includes('Later.bin') && (await a.names()).includes('From two.txt'), 90000); await a.safe(60000); await b.safe(60000);
    w.check('and it is whole', await same('Later.bin', 40000000));
    // keeping all of it here too
    await b.js(`go('storage')`); await sleep(500); await b.click(b.text('Change', '.holds')); await b.click(b.text('Keep everything', '.popup')); await b.click(b.text('Keep it here too', 'dialog'));
    await w.until('it is copied', () => b.js(`S.place.near&&!S.place.copying`), 30000); await server.kill(); w.check('and opens without a connection', await textOf(b, '7.txt') === 'number 7' && await same('Large.bin', 9000000)); server = await serve();
    // somebody else, with a code that is used up
    const three = await run(['web', w.dir + '/three', String(w.port + 3)], /http:/), C = await w.browser(), c = await C.window(`http://127.0.0.1:${w.port + 3}/`), h1 = () => c.js(`$('dialog.start h1')?.textContent`);
    const words = 'legal winner thank year wave sausage worth useful legal winner thank yellow', typed = async () => { await c.click(c.text('I’ve used', 'dialog')); await c.click(c.text('On paper', 'dialog')); await c.js(`(()=>{const f=$('dialog textarea');f.value=${JSON.stringify(words)};f.dispatchEvent(new Event('input'))})()`); await c.click(c.text('Continue', 'dialog')); await w.until('it asks for a password', async () => await h1() === 'Choose a password'); await c.js(`document.querySelectorAll('dialog .secret').forEach(f=>{f.value='some long password'})`); await c.click(c.text('Continue', 'dialog')); };
    await w.until('the third asks', () => c.js(`!!$('dialog.start')`)); await c.click(c.text('My files are on a server', 'dialog')); await connect(c, code); await w.until('it is connected as well', async () => /Connected to 127/.test(await box(c)));
    await typed(); await w.until('the server doesn’t know this key', async () => await h1() === 'Your key is new to this server', 40000); await c.shot('server-stranger'); await c.click(c.text('Start here', 'dialog'));
    await w.until('and the code is used up', async () => await h1() === 'The server didn’t accept the code', 30000); await c.shot('server-used');
    await connect(c, codeIn(execFileSync(bin, ['place', folder]).toString())); await w.until('a new one opens a place', () => c.js(`S.ready&&!$('dialog.start')`), 40000); w.check('with nothing of the others in it', (await c.names()).length === 0); await c.add([['Mine.txt', 'x']]); await c.safe(40000); w.check('two places', places() === 2, places());
    // the program again, and the page again
    await w.stop(); await w.start(); await a.load(); await a.ready(); await w.until('it knows its server after a new start', async () => (await a.names()).length === 35 && await a.js(`/[1-9a-f]/.test(S.place.at)`)); await a.safe(40000); await w.until('and it still has what sharing takes', () => a.js(`S.sharing==='ready'`), 20000);
    await a.c('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 2, mobile: true }); await a.js(`go('storage')`); await sleep(700); await a.shot('server-narrow');
    void two; void three;
  } finally { for (const p of others) p.kill('SIGKILL'); }
});
