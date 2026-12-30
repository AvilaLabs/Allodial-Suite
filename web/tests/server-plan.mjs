// Buying a plan, with the shop's own program and money that isn't real. TILL says where that program is, and without it there is nothing to try.
import { live, R, sleep } from './live.mjs';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
if (!process.env.TILL) { console.log('== server-plan: left out, since TILL doesn’t say where the shop’s program is'); process.exit(0); }
const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', others = [];
const run = (cmd, args, more, ready) => new Promise((ok, no) => { const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], ...more }); let s = ''; p.shop = !!more.cwd; others.push(p); p.on('exit', () => no(new Error(`${cmd} ended: ${s}`))); p.stdout.on('data', (d) => { s += d; const m = ready.exec(s); if (m) ok(m); }); });
const port = +process.env.PORT || 7490, SHOP = port + 2, folder = `/dev/shm/allodial-plan-${process.pid}`;
process.on('exit', () => { for (const p of others) p.shop ? p.stdin.end() : p.kill('SIGTERM'); rmSync(folder, { recursive: true, force: true }); });
mkdirSync(folder + '/places', { recursive: true });
await run('python3', ['-c', `
import sys
from till import demo
demo.pretend_year = lambda *a: None
shop, servers, end = demo.start(${SHOP}, ${SHOP + 1}, wait=3)
shop.conf['redeem'] = 'abc'
print('ready', flush=True)
sys.stdin.read()
end()`], { cwd: process.env.TILL }, /ready/);
writeFileSync(folder + '/plans', `till http://127.0.0.1:${SHOP}\nword abc\npage http://127.0.0.1:${SHOP}\ngb 200\nplaces 27\n`);
process.env.ALLODIAL_PLANS = (await run(bin, ['serve', folder, `127.0.0.1:${port + 1}`], {}, /ALLODIAL_PLANS=(\S+)/))[1];

await live('server-plan', port, async (w) => {
  w.quiet = /Failed to load|status of (401|403|404|409|503)/;
  const box = (p) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent||''`), says = (p) => p.js(`$('.holds')?.textContent||''`);
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.add([['One.txt', 'secret words here'], ['Large.bin', 3000000]]); await a.safe();
  await a.js(`go('storage')`); await a.click(a.text('Save to a server')); await a.shot('plan-sheet');
  await a.click(a.text('See the plan', 'dialog'));
  await w.until('the plan and its prices are there', async () => /200 GB for your files.*3 months.*sats.*One year.*sats/s.test(await box(a))); await a.shot('plan-offer');
  const link = await a.js(`$('dialog a.solid').href`); w.check('the page gets a secret behind the #', /\/plan#from=[0-9a-f]{32}$/.test(link), link);
  /** A customer who goes through the shop's pages and pays with bitcoin. The pretend customer there sends it after three seconds. */
  const pays = async (link, months) => {
    const s = await A.window(link); await sleep(700);
    await s.js(`document.querySelector('[name=months][value="${months}"]').click()`); await s.js(`document.querySelector('form[action="/pay"] button').click()`); await sleep(900);
    await s.js(`[...document.querySelectorAll('button')].find((b) => /bitcoin/i.test(b.textContent) || /bitcoin/i.test(b.value)).click()`); await sleep(500);
    return s;
  };
  await a.js(`$('dialog a.solid').addEventListener('click', (e) => e.preventDefault())`); await a.js(`$('dialog a.solid').click()`);
  w.check('it waits for the payment', /Waiting for your payment/.test(await box(a)), await box(a));
  const s = await pays(link, 12); await s.shot('plan-shop');
  await w.until('Drive notices that it was paid for', async () => /Your plan is ready/.test(await box(a)), 100000); await a.shot('plan-there');
  await a.click(a.text('Move them', 'dialog')); if (/Enter your key/.test(await box(a))) await a.click(a.text('Skip it', 'dialog'));
  await w.until('the files are on the server', () => a.js(`S.place.server&&S.place.at===S.place.ours&&S.place.notes===S.place.at&&S.safe`), 60000);
  await w.until('Storage says how long it goes and how full it is', async () => /server of Avila Labs.*200 GB used/s.test(await says(a)), 30000); await a.shot('plan-storage');
  // The payment gets into a block, and the whole year comes by itself.
  await w.until('the whole plan begins by itself', () => a.js(`Servers.mind(true).then(()=>/Your plan is active until/.test($('.holds')?.textContent))`), 120000); await a.shot('plan-year');
  await a.click(a.text('Renew', '.holds')); await w.until('it can be renewed', async () => /Renew your plan.*Active until/s.test(await box(a)));
  const again = await a.js(`$('dialog a.solid').href`); w.check('that is another secret, and the page lets someone in who has a place', /renew=[0-9a-f]{16}#from=/.test(again) && again.split('=').pop() !== link.split('=').pop(), again);
  await a.js(`$('dialog a.solid').addEventListener('click', (e) => e.preventDefault())`); await a.js(`$('dialog a.solid').click()`); await pays(again, 3);
  await w.until('three months more', async () => /Your plan is active until/.test(await box(a)), 120000); await a.shot('plan-renewed'); await a.click(a.text('Done', 'dialog'));
  // As if the end were near.
  for (const [days, says] of [[29, /Your plan ends on/], [-3, /Your plan ended on.*goes on working until/], [-20, /Your plan has ended/]]) {
    await a.js(`Servers.pretend(${days})`); await w.until(`${days} days before the end it says so`, () => a.js(`$('#plan-line')?.textContent||''`).then((t) => says.test(t))); await a.shot(`plan-line${days}`);
  }
  await a.click(a.text('Not now', '#plan-line')); w.check('it goes away', !(await a.js(`!!$('#plan-line')`)));
  await a.js(`go('files')`);
  for (const [part, says] of [[0.93, /are in use/], [1, /are full/]]) {
    await a.js(`Servers.pretend(300); Servers.pretendFull(${part})`); await w.until(`${part * 100} percent full, it says so`, () => a.js(`$('#plan-line')?.textContent||''`).then((t) => says.test(t))); await a.shot(`plan-full${part * 100}`);
  }
  await a.js(`Servers.pretendFull(0.1)`); w.check('with room again it goes away', !(await a.js(`!!$('#plan-line')`)));
});
