// The copies on this computer are removed, but only of what the server shows to have. Then the server is gone for good.
import { live, R, sleep, textOf } from './live.mjs';
import { spawn } from 'node:child_process';
import { readdirSync, existsSync, statSync, truncateSync } from 'node:fs';
await live('server-gone', 7480, async (w) => {
  const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', others = [], P = w.port + 1;
  const run = async (args, ready) => { const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; p.stdout.on('data', (d) => (s += d)); others.push(p); for (let i = 0; i < 100 && !ready.test(s); i++) await sleep(50); return { said: s, kill: () => new Promise((r) => { p.once('exit', r); p.kill('SIGKILL'); }) }; };
  const serve = () => run(['serve', w.dir + '/first', `127.0.0.1:${P}`], /Stop with/);
  const foot = (p) => p.js(`$('#foot').textContent`), box = (p) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent||''`), at = (p) => p.js(`$('.holds')?.textContent||''`), toast = (p) => p.js(`document.querySelector('#toast,.toast')?.textContent||''`);
  const connect = async (p, c) => { await p.js(`(()=>{const f=[...document.querySelectorAll('textarea.server-code')].at(-1);f.value=${JSON.stringify(c)}})()`); await p.click(p.text('Connect', 'dialog')); };
  const pick = async (p, what) => { await p.click(p.text('Change', '.holds')); await p.click(p.text(what, '.popup')); }, menu = async (p) => { await p.click(p.text('Change', '.holds')); await w.until('the menu opens', () => p.js(`!!$('.popup')`)); const t = await p.js(`$('.popup').textContent`); await p.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await sleep(200); return t; };
  const pieces = (d) => (existsSync(d) ? readdirSync(d).flatMap((x) => readdirSync(`${d}/${x}`).map((y) => `${d}/${x}/${y}`)) : []), here = () => pieces(w.dir + '/drive/host/pieces');
  w.quiet = /ERR_CONNECTION_REFUSED|Failed to load|status of (401|409|503)/;
  try {
    let one = await serve(); const code = /allodrive1\S+/.exec(one.said)[0];
    const A = await w.browser(), a = await A.window(); await a.ready();
    await a.add([['One.txt', 'secret words here'], ['Large.bin', 5000000], ...Array.from({ length: 12 }, (_, i) => [`${i}.txt`, `number ${i}`])]); await a.safe();
    await a.js(`go('storage')`); await a.click(a.text('Save to a server')); await a.click(a.text('Use my own server', 'dialog')); await connect(a, code); await w.until('it connects', async () => /Connected to/.test(await box(a))); await a.click(a.text('Move them', 'dialog'));
    await w.until('the files are on the server', () => a.js(`!!S.place.server&&S.place.at===S.place.notes&&S.safe&&S.online`), 60000);
    const before = here().length; w.check('the copies are still here', before >= 14, before);
    w.check('no one offers to give up a server that answers', !/permanently gone/.test(await menu(a)));
    const r = await a.js(`real.storage('gone',S.place.at).then(()=>'given up',(e)=>e.message)`); w.check('and the app doesn’t either', /is online, so nothing was changed/.test(r) && await a.js(`!!S.place.server`), r);

    // whoever moves to a server keeps everything here too, until they say otherwise
    w.check('it is all kept here too', /Keep everything on this computer too/.test(await menu(a)) && !/Remove the copies/.test(await menu(a))); await a.js(`real.storage('near',false)`); await w.until('not any more', () => a.js(`S.place.near===false`));
    // one piece is damaged at the server, so its copy has to stay
    const there = pieces(`${w.dir}/first/places/${readdirSync(w.dir + '/first/places')[0]}/pieces`), bad = there.find((f) => statSync(f).size < 100000); truncateSync(bad, 5000);
    await pick(a, 'Remove the copies on this computer'); w.check('it says what that means', /need a connection to open them here/.test(await box(a)) && /checked against the server/.test(await box(a)), await box(a)); await a.shot('server-free');
    await a.click(a.text('Cancel', 'dialog')); await sleep(500); w.check('a no is a no', here().length === before, here().length);
    await a.add([['Waiting.bin', 9000000]]); w.check('not while something is on its way', /Not everything is on the server yet/.test(await a.js(`real.storage('free').then(()=>'',(e)=>e.message)`)) && here().length >= before); await a.safe(60000); await a.js(`go('storage')`);
    await pick(a, 'Remove the copies on this computer'); await a.click(a.text('Remove them', 'dialog')); const kept = () => here().some((f) => f.endsWith(bad.split('/').at(-1))); await w.until('the copies are gone', async () => here().length <= 5, 30000); w.check('but not the one that is damaged there', kept(), here().length); const few = here().length; await sleep(300); await a.shot('server-freed');
    w.check('files still open from the server', await textOf(a, 'One.txt') === 'secret words here' || /One.txt/.test(bad)); w.check('it doesn’t keep them again', here().length <= few, here().length);
    await a.js(`go('storage')`); await a.add([['Kept here.txt', 'written later']]); await a.safe(60000); await a.js(`go('storage')`);

    // the server never comes back
    await one.kill(); await w.until('it can’t be reached', async () => /can’t be reached/.test(await foot(a)), 60000);
    await pick(a, 'The server is permanently gone'); await w.until('it says what is lost', async () => /were only on the server and can’t be opened after this/.test(await box(a)) && /and \d+ more/.test(await box(a))); await a.shot('server-gone-ask');
    await a.click(a.text('Cancel', 'dialog')); await sleep(500); w.check('a no changes nothing', await a.js(`!!S.place.server`));
    one = await serve(); await pick(a, 'The server is permanently gone').catch(() => {}); if (/permanently gone/.test(await box(a))) { await w.until('it has looked', async () => /only on the server/.test(await box(a))); await a.click(a.text('It’s permanently gone', 'dialog')); await w.until('it answers after all', async () => /is online, so nothing was changed/.test(await box(a)), 40000); await a.click(a.text('Cancel', 'dialog')); }
    w.check('so nothing was given up', await a.js(`!!S.place.server`)); await a.safe(60000); await a.js(`go('storage')`);
    // keep all but a few of them here again, by opening them
    await a.js(`real.storage('near',true)`); const missing = () => { const all = new Set(here().map((f) => f.split('/').at(-1))); return pieces(`${w.dir}/first/places/${readdirSync(w.dir + '/first/places')[0]}/pieces`).filter((f) => !all.has(f.split('/').at(-1))); };
    await w.until('everything is here again', async () => !missing().length, 60000); await a.js(`real.storage('near',false)`); await a.add([['Only there.bin', 3000000]]); await a.safe(60000);
    await one.kill(); await w.until('it can’t be reached again', async () => /can’t be reached/.test(await foot(a)), 60000); await a.js(`go('storage')`);
    await pick(a, 'The server is permanently gone'); await w.until('now it is only one or two', async () => /files? (was|were) only on the server/.test(await box(a)) && /Only there\.bin/.test(await box(a)) && !/more/.test(await a.js(`$('.lost').textContent`))); await a.shot('server-gone-few');
    await a.click(a.text('It’s permanently gone', 'dialog')); await w.until('the files go on here', () => a.js(`!S.place.server&&S.place.at===S.place.notes&&S.online`), 60000); await sleep(500); await a.shot('server-gone');
    w.check('they open', await textOf(a, '7.txt') === 'number 7' && await textOf(a, 'One.txt') === 'secret words here'); await a.js(`go('files')`); await sleep(300); w.check('what is lost stays in the list, so that someone can tell', (await a.names()).includes('Only there.bin'));
    await a.js(`go('storage')`); await a.add([['After.txt', 'after it']]); await w.until('it says what is missing, and the new file is kept', () => a.js(`/(isn|aren)’t whole/.test($('#foot').textContent)&&[...S.files.values()].every((f)=>f.sync.state==='safe')&&[...S.files.values()].some((f)=>cur(f).name==='After.txt')`));
    await w.stop(); await w.start(); await a.load(); await a.ready(); w.check('also after a new start', await textOf(a, 'After.txt') === 'after it' && await a.js(`!S.place.server`));
    void toast; void at;
  } finally { for (const p of others) p.kill('SIGKILL'); }
});
