// The page as the app for phones shows it, with a server of somebody's own. The app itself is made up here: its address and its lock. What it does out
// of sight is counted at the door, since every request goes through there.
import { live, R, sleep, F, textOf } from './live.mjs';
import { spawn } from 'node:child_process';
import { createServer, request } from 'node:http';
import { createServer as silent } from 'node:net';
await live('phone-server', 7446, async (w) => {
  const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', others = [], where = `127.0.0.1:${w.port + 1}`;
  const serve = async () => { const p = spawn(bin, ['serve', w.dir + '/server', where], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; p.stdout.on('data', (d) => (s += d)); others.push(p); for (let i = 0; i < 100 && !/Stop with/.test(s); i++) await sleep(50); return { code: /allodrive1\S+/.exec(s)?.[0], kill: () => new Promise((r) => { p.once('exit', r); p.kill('SIGKILL'); }) }; };
  // The app passes on bytes, and here it has to refuse the same things.
  const BYTES = `{const f=self.fetch;self.fetch=async(to,o)=>{if(o?.body!=null&&!(o.body instanceof Uint8Array))throw new TypeError('only bytes');return f(to,o)}}`;
  let asked = 0;
  const door = createServer((q, r) => {
    if (q.url === '/lock') return r.end(Buffer.alloc(32, 7));
    if (q.url === '/phone/send.js') { r.setHeader('content-type', 'text/javascript'); return r.end(BYTES); }
    if (q.method === 'POST') asked++;
    const there = `127.0.0.1:${w.port}`, to = request({ host: '127.0.0.1', port: w.port, path: q.url, method: q.method, headers: { ...q.headers, host: there, ...(q.headers.origin && { origin: `http://${there}` }) } }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); });
    to.on('error', () => r.destroy()); r.on('close', () => to.destroy()); q.pipe(to);
  });
  await new Promise((ok) => door.listen(0, '127.0.0.1', ok));
  try {
    let server = await serve();
    const phone = async () => {
      const B = await w.browser(null, [`--host-resolver-rules=MAP allodial.invalid 127.0.0.1:${door.address().port}`, '--unsafely-treat-insecure-origin-as-secure=http://allodial.invalid']);
      const p = await B.window('http://allodial.invalid/'); await p.c('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
      await w.until('it asks for a key', () => p.js(`!!$('dialog.start')`)); // the app speaks once the page is there
      await p.js(`(()=>{const c=new MessageChannel();c.port2.onmessage=(e)=>{const m=JSON.parse(e.data);if(m.what==='both')c.port2.postMessage(JSON.stringify({n:m.n,there:false,can:true,kept:false,choice:0}))};dispatchEvent(new MessageEvent('message',{data:'allodial',ports:[c.port1]}));c.port2.postMessage(JSON.stringify({what:'hello',can:true,lock:false,signs:{}}))})()`);
      return p;
    };
    const a = await phone(), box = (p) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent||''`), foot = (p) => p.js(`$('#foot').textContent`), at = (p) => p.js(`$('.holds')?.textContent||''`);
    const connect = async (p, c) => { await p.js(`(()=>{const f=[...document.querySelectorAll('textarea.server-code')].at(-1);f.value=${JSON.stringify(c)}})()`); await p.click(p.text('Connect', 'dialog')); };
    const see = (p, there) => p.js(`(()=>{Object.defineProperty(document,'hidden',{value:${!there},configurable:true});document.dispatchEvent(new Event('visibilitychange',{bubbles:true}))})()`);
    await sleep(300); await a.shot('phone-server-first');
    w.check('and offers a server', await a.js(`[...document.querySelectorAll('dialog.start button')].some(b=>/My files are on a server/.test(b.textContent))`));
    await a.ready(); await a.add([['One.txt', 'secret words here'], ...Array.from({ length: 12 }, (_, i) => [`${i}.txt`, `number ${i}`])]); await a.safe();
    w.check('the line says where they are', /Saved on this phone/.test(await foot(a)), await foot(a));
    await a.js(`go('storage')`); await w.until('Storage says so too', async () => /Your files are on this phone/.test(await at(a))); await a.shot('phone-server-before');
    await a.click(a.text('Save to a server')); await a.shot('phone-server-sheet'); await a.click(a.text('Use my own server', 'dialog')); await a.shot('phone-server-code');
    await connect(a, server.code); await w.until('it says what would be sent', async () => /13 files, .* will be sent there, encrypted/.test(await box(a)), 20000); await a.shot('phone-server-yes');
    await a.click(a.text('Move them', 'dialog'));
    await w.until('they are on the server', () => a.js(`/Everything is safe/.test($('#foot').textContent)&&S.place.at===S.place.notes&&/[1-9a-f]/.test(S.place.at)`), 60000); await sleep(500); await a.shot('phone-server-after');
    await a.js(`go('computers')`); await sleep(400); w.check('the page about the phone says so', /On your server/.test(await a.js(`$('#page').textContent`)), await a.js(`$('#page').textContent`)); await a.shot('phone-server-page');

    // out of sight, with nothing left to do
    await a.safe(); await see(a, false); await sleep(1500);
    let before = asked; await sleep(25000); w.check('it asks for nothing while nobody sees it', asked === before, [before, asked]);
    // the computer writes something meanwhile, and it is there soon after somebody comes back
    const C = await w.browser(), two = spawn(bin, ['web', w.dir + '/two', String(w.port + 2)], { stdio: 'ignore' }); others.push(two); await sleep(800);
    const c = await C.window(`http://127.0.0.1:${w.port + 2}/`); await w.until('a computer asks', () => c.js(`!!$('dialog.start')`)); await c.click(c.text('My files are on a server', 'dialog')); await connect(c, server.code); await w.until('it is connected', async () => /Connected to 127/.test(await box(c)));
    await c.ready(); await w.until('it has the files of the phone', async () => (await c.names()).length === 13); await c.add([['From the computer.txt', 'hello phone']]); await c.safe(40000);
    before = asked; await see(a, true); await w.until('the phone has it as soon as somebody looks', async () => { await a.js(`go('files')`); return (await a.names()).includes('From the computer.txt'); }, 8000); w.check('and its text', await textOf(a, 'From the computer.txt') === 'hello phone');

    // somebody writes something and leaves at once
    await a.add([['Quick.txt', 'written and gone']]); await sleep(300); await see(a, false); await w.until('what was written last is still sent', async () => /Everything is safe/.test(await foot(a)), 9000); before = asked; await sleep(12000); w.check('and then it is quiet', asked === before, [before, asked]);
    await w.until('the computer has it', async () => (await c.names()).includes('Quick.txt'), 30000); await see(a, true);

    // out of sight without a connection, with something that waits
    w.quiet = /ERR_CONNECTION_REFUSED|Failed to load|status of (401|503)/;
    await server.kill(); await a.add([['Waits.bin', 3000000]]); await w.until('it says what waits', async () => /The server can’t be reached\. 1 change is waiting here/.test(await foot(a)), 30000); await a.shot('phone-server-away');
    // something takes the connection and never answers, so each try is long
    const mute = silent((c) => { others.push({ kill: () => c.destroy() }); c.on('error', () => {}); }); await new Promise((ok) => mute.listen(w.port + 1, '127.0.0.1', ok));
    const said = new Set(); for (let i = 0; i < 100; i++) { said.add(await foot(a)); await sleep(200); }
    w.check('and goes on saying so while it tries again', [...said].every((s) => /The server can’t be reached\. 1 change is waiting here/.test(s)), [...said]); mute.close(); others.at(-1).kill(); for (const o of others) if (!o.pid) o.kill();
    await see(a, false); await sleep(11500); before = asked; await sleep(20000); w.check('it doesn’t go on trying', asked === before, [before, asked]);
    server = await serve(); await sleep(6000); w.check('also not once the server is back', asked === before, [before, asked]);
    await see(a, true); await w.until('it sends the rest when somebody looks', async () => /Everything is safe/.test(await foot(a)), 40000); await w.until('and the computer gets it', async () => (await c.names()).includes('Waits.bin'), 40000);
    // left in the middle of sending
    await a.add([['Long.bin', 60000000]]); await sleep(150); await see(a, false); await sleep(12000); before = asked; await sleep(4000); w.check('what is on its way stops too', asked === before, [before, asked]); await see(a, true); await a.safe(60000);
    await w.until('the computer has it whole', () => c.js(`(async()=>{const f=${F('Long.bin')};if(!f)return false;const x=new Uint8Array(await (await real.blob(cur(f))).arrayBuffer());return x.length===60000000&&x.every((v,i)=>v===(i*7+(i>>8)&255))})()`), 60000);
  } finally { for (const p of others) p.kill('SIGKILL'); door.close(); door.closeAllConnections(); }
});
