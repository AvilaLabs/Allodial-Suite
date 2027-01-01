// From one server to another, with a second computer that goes along when somebody says so, and back to this computer.
import { live, R, sleep, textOf } from './live.mjs';
import { spawn } from 'node:child_process';
await live('server-on', 7475, async (w) => {
  const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', others = [];
  const run = async (args, ready) => { const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; p.stdout.on('data', (d) => (s += d)); others.push(p); for (let i = 0; i < 100 && !ready.test(s); i++) await sleep(50); return { said: s, kill: () => new Promise((r) => { p.once('exit', r); p.kill('SIGKILL'); }) }; };
  const serve = (name, port) => run(['serve', `${w.dir}/${name}`, `127.0.0.1:${port}`], /Stop with/), codeIn = (s) => /allodrive1\S+/.exec(s)?.[0];
  const foot = (p) => p.js(`$('#foot').textContent`), box = (p) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent||''`), at = (p) => p.js(`$('.holds')?.textContent||''`);
  const connect = async (p, c) => { await p.js(`(()=>{const f=[...document.querySelectorAll('textarea.server-code')].at(-1);f.value=${JSON.stringify(c)}})()`); await p.click(p.text('Connect', 'dialog')); };
  const there = (p, port) => p.js(`(S.place.server?.address||'').endsWith(':${port}')&&S.place.at===S.place.notes&&S.safe&&S.online`), pick = async (p, what) => { await p.click(p.text('Change', '.holds')); await p.click(p.text(what, '.popup')); };
  const P = w.port + 1, Q = w.port + 2;
  w.quiet = /ERR_CONNECTION_REFUSED|Failed to load|status of (401|503)/;
  try {
    let one = await serve('first', P), two = await serve('second', Q); const codes = [one, two].map((s) => codeIn(s.said));
    const A = await w.browser(), a = await A.window(); await a.ready();
    await a.add([['One.txt', 'secret words here'], ['Large.bin', 9000000], ...Array.from({ length: 12 }, (_, i) => [`${i}.txt`, `number ${i}`])]); await a.safe();
    await a.js(`go('storage')`); await a.click(a.text('Save to a server')); await a.click(a.text('Use my own server', 'dialog')); await connect(a, codes[0]); await w.until('it connects', async () => /Connected to/.test(await box(a))); await a.click(a.text('Move them', 'dialog'));
    await w.until('the files are on the first server', () => there(a, P), 60000);
    await run(['web', w.dir + '/two', String(w.port + 3)], /http:/); const B = await w.browser(), b = await B.window(`http://127.0.0.1:${w.port + 3}/`);
    await w.until('the other computer asks', () => b.js(`!!$('dialog.start')`)); await b.click(b.text('My files are on a server', 'dialog')); await connect(b, codes[0]); await w.until('it is connected', async () => /Connected to/.test(await box(b)));
    await b.ready(); await w.until('everything is there', async () => (await b.names()).length === 14); await b.safe(60000);

    // on to the second one
    await pick(a, 'Move to another server'); await connect(a, codes[1]);
    await w.until('it asks first, and says what the others and the old server have to do with it', async () => /no files of yours yet/.test(await box(a)) && /14 files, .* will be uploaded/.test(await box(a)) && /other computers will ask you/.test(await box(a)) && /stay there, encrypted/.test(await box(a))); await a.shot('server-on-ask');
    w.check('nothing has moved yet', await there(a, P)); await a.click(a.text('Move them', 'dialog'), { wait: 60 }); await two.kill(); await sleep(1500);
    w.check('and it isn’t there while the new one is away', !(await there(a, Q)), await foot(a)); two = await serve('second', Q);
    await w.until('it is on the second', () => there(a, Q), 90000); await a.add([['After.txt', 'after the move']]); await a.safe(60000); await sleep(300); await a.shot('server-on-moved');
    await a.js(`go('storage')`); await a.js(`(window.boxes=new Set(),window.lines=new Set(),window.seeing=setInterval(()=>{const k=[/All changes saved/.test($('#foot').textContent),/All files are saved there/.test($('.holds').textContent)].join();boxes.add(k);if(k==='false,true')lines.add($('#foot').textContent)},0))`); await a.js(`(async()=>{await addReal([new File(['x'],'Said.txt')]);go('storage')})()`); await a.safe(60000); await sleep(300); // Storage stays on screen, so the box is one that somebody sees
    w.check('the box says the same as the line all the time', !(await a.js(`[...boxes]`)).some((x) => x === 'false,true') && /All files are saved there/.test(await at(a)), [await a.js(`(clearInterval(seeing),[...lines])`), await a.js(`[...boxes]`), await at(a)]); await a.js(`remove([[...S.files.values()].find((f)=>cur(f)?.name==='Said.txt').id])`); await a.safe(60000); await a.js(`go('files')`);

    // the other one hears of it and stays where it is until somebody says so
    await b.js(`go('storage')`); await w.until('the other computer hears of it', async () => new RegExp(`moved your files to 127.0.0.1:${Q}`).test(await foot(b)) && /until you switch/.test(await at(b)), 60000); await b.shot('server-on-other');
    w.check('and has gone nowhere', await there(b, P) && !(await b.names()).includes('After.txt'));
    await b.add([['Before.txt', 'still at the first']]); await w.until('it goes on using the old one', () => there(b, P), 60000); await b.js(`go('storage')`); await sleep(500);
    await b.click(b.text('Switch', '.holds')); w.check('it says when not to', /don’t switch/.test(await box(b)), await box(b)); await b.shot('server-on-along'); await b.click(b.text('Not now', 'dialog')); await sleep(1500); w.check('a no is a no', await b.js(`S.place.server.address.endsWith(':${P}')&&!S.place.next&&S.place.at===S.place.notes`), await b.js(`JSON.stringify(S.place)`));
    await b.click(b.text('Switch', '.holds')); await b.click(b.text('Switch', 'dialog')); await w.until('the server knows the key', async () => /already has/.test(await box(b))); await b.click(b.text('Move them', 'dialog'));
    await w.until('it is there too', () => there(b, Q), 90000); await b.js(`go('files')`); await w.until('and both have the same', async () => (await b.names()).length === 16 && (await a.names()).length === 16, 40000);
    w.check('the texts', await textOf(b, 'After.txt') === 'after the move' && await textOf(a, 'Before.txt') === 'still at the first'); w.check('nothing says any more that they moved', !/moved/.test(await foot(b) + await at(b)), await at(b));
    await one.kill(); await b.add([['No first.txt', 'x']]); await w.until('the first server isn’t needed any more', async () => (await a.names()).includes('No first.txt'), 60000);

    // back to this computer
    await a.js(`go('storage')`); await pick(a, 'Move back to this computer'); w.check('it says what that means', /18 files/.test(await box(a)) && /you’ll lose anything/.test(await box(a)) && /keep using the server/.test(await box(a)), await box(a)); await a.shot('server-on-back');
    await a.click(a.text('Cancel', 'dialog')); await sleep(1200); w.check('a no is a no here too', await there(a, Q));
    await pick(a, 'Move back to this computer'); await a.click(a.text('Move them back', 'dialog'));
    await w.until('they are here', () => a.js(`!S.place.server&&S.place.at===S.place.notes&&S.safe`), 60000); await sleep(300); w.check('and it says so', /Saved on this computer/.test(await foot(a)) && /Your files are on this computer/.test(await at(a)), await foot(a));
    await two.kill(); await w.stop(); await w.start(); await a.load(); await a.ready(); w.check('everything opens without any server', (await a.names()).length === 17 && await textOf(a, 'Before.txt') === 'still at the first' && await textOf(a, 'After.txt') === 'after the move');
    await a.add([['Home.txt', 'home']]); await a.safe(); two = await serve('second', Q); await sleep(15000); w.check('the other one gets nothing more, and is told to go nowhere', !(await b.names()).includes('Home.txt') && await there(b, Q) && !/moved/.test(await foot(b)), await foot(b));
  } finally { for (const p of others) p.kill('SIGKILL'); }
});
