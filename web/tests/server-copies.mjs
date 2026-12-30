// The copies on this computer are removed, but only of what the server shows to have, and not while everything is to be kept here too.
import { live, R, sleep, textOf } from './live.mjs';
import { spawn } from 'node:child_process';
import { readdirSync, existsSync, statSync, truncateSync } from 'node:fs';
await live('server-copies', 7480, async (w) => {
  const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', others = [], P = w.port + 1;
  const serve = async () => { const p = spawn(bin, ['serve', w.dir + '/first', `127.0.0.1:${P}`], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; p.stdout.on('data', (d) => (s += d)); others.push(p); for (let i = 0; i < 100 && !/Stop with/.test(s); i++) await sleep(50); return s; };
  const box = (p) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent||''`);
  const connect = async (p, c) => { await p.js(`(()=>{const f=[...document.querySelectorAll('textarea.server-code')].at(-1);f.value=${JSON.stringify(c)}})()`); await p.click(p.text('Connect', 'dialog')); };
  const pick = async (p, what) => { await p.click(p.text('Change', '.holds')); await p.click(p.text(what, '.popup')); }, menu = async (p) => { await p.click(p.text('Change', '.holds')); const t = await p.js(`$('.popup').textContent`); await p.key('Escape'); await sleep(200); return t; };
  const free = (p) => p.js(`real.storage('free').then(()=>'removed',(e)=>e.message)`);
  const pieces = (d) => (existsSync(d) ? readdirSync(d).flatMap((x) => readdirSync(`${d}/${x}`).map((y) => `${d}/${x}/${y}`)) : []), here = () => pieces(w.dir + '/drive/host/pieces');
  w.quiet = /ERR_CONNECTION_REFUSED|Failed to load|status of (401|409|503)/;
  try {
    const code = /allodrive1\S+/.exec(await serve())[0];
    const A = await w.browser(), a = await A.window(); await a.ready();
    await a.add([['One.txt', 'secret words here'], ['Large.bin', 5000000], ...Array.from({ length: 12 }, (_, i) => [`${i}.txt`, `number ${i}`])]); await a.safe();
    await a.js(`go('storage')`); await a.click(a.text('Save to a server')); await a.click(a.text('Use my own server', 'dialog')); await connect(a, code); await w.until('it connects', async () => /Connected to/.test(await box(a))); await a.click(a.text('Move them', 'dialog'));
    await w.until('the files are on the server', () => a.js(`!!S.place.server&&S.place.at===S.place.notes&&S.safe&&S.online`), 60000);
    const before = here().length; w.check('the copies are still here', before >= 14, before);

    await a.js(`real.storage('near',true)`); await w.until('everything is to be kept here too', () => a.js(`S.place.near===true`));
    const offered = await menu(a); w.check('then removing isn’t offered', !/Remove the copies/.test(offered), offered);
    const no = await free(a); w.check('and the app doesn’t do it either', /set to keep a copy of everything/.test(no) && here().length === before, [no, here().length]);
    await a.js(`real.storage('near',false)`); await w.until('not any more', () => a.js(`S.place.near===false`));

    // one piece is damaged at the server, so its copy has to stay
    const there = pieces(`${w.dir}/first/places/${readdirSync(w.dir + '/first/places')[0]}/pieces`); truncateSync(there.find((f) => statSync(f).size < 100000), 5000);
    await pick(a, 'Remove the copies on this computer'); w.check('it says what that means', /need a connection to open them here/.test(await box(a)) && /checked against the server/.test(await box(a)), await box(a)); await a.shot('server-free');
    await a.click(a.text('Cancel', 'dialog')); await sleep(500); w.check('a no is a no', here().length === before, here().length);
    await a.add([['Waiting.bin', 9000000]]); const early = await free(a); w.check('not while something is on its way', /Not everything is on the server yet/.test(early) && here().length >= before, early); await a.safe(60000); await a.js(`go('storage')`);
    await pick(a, 'Remove the copies on this computer'); await a.click(a.text('Remove them', 'dialog')); 
    await w.until('it says that one stayed', () => a.js(`/stayed, since the server couldn’t show/.test(document.body.textContent)`)); await a.shot('server-freed');
    // Of the pieces that the notes name, only the damaged one is still here. What no version names isn't asked about, and stays.
    const lacks = JSON.parse(await A.inWorker(`(()=>JSON.stringify(told('lacks',new Bytes().raw(new Uint8Array(32)).num(0))))()`)), left = here().length;
    w.check('the copies are gone but for the one', lacks.all > 20 && lacks.lacks.length === lacks.all - 1 && !here().some((f) => statSync(f).size > 100000), [lacks.all, lacks.lacks.length, left]);
    w.check('files open, from the server or from here', await textOf(a, 'One.txt') === 'secret words here' && await textOf(a, '7.txt') === 'number 7'); w.check('it doesn’t keep them again', here().length === left, [left, here().length]);
  } finally { for (const p of others) p.kill('SIGKILL'); }
});
