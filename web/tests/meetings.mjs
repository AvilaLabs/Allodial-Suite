// Meetings from inside of Drive, over a server like somebody would run it: a new one, one in the calendar, and a guest with nothing but the link.
import { live, R, sleep } from './live.mjs';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', port = +process.env.PORT || 7494, folder = `/dev/shm/allodial-meet-${process.pid}`, WEB = 'http://127.0.0.1:7392';
let server; const serve = () => new Promise((ok, no) => { server = spawn(bin, ['serve', folder, `127.0.0.1:${port + 1}`, WEB], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; server.stdout.on('data', (d) => { s += d; if (/Stop with/.test(s)) ok(s); }); server.on('exit', (n) => no(new Error(`the server ended: ${n}`))); });
process.on('exit', () => { server?.kill('SIGKILL'); rmSync(folder, { recursive: true, force: true }); });
const code = /allodrive1\S+/.exec(await serve())[0];

await live('meetings', port, async (w) => {
  w.quiet = /Failed to load|status of (401|403|404|409|503)/;
  const box = (p) => p.js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent||''`);
  const FAKE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-popup-blocking'], A = await w.browser(undefined, FAKE), a = await A.window(); await a.ready(); await a.add([['One.txt', 'words']]); await a.safe();
  w.check('without a server it says what is needed', await a.js(`(Meetings.start(),true)`) && /A server passes everything on/.test(await box(a))); await a.js(`document.querySelector('dialog[open]').close()`);
  await a.js(`real.storage('look', ${JSON.stringify(code)}).then(() => real.storage('yes'))`); await w.until('Drive is on the server', () => a.js(`Servers.away()`));
  const made = await a.js(`Meetings.make({})`), again = await a.js(`Meetings.make({lead:${JSON.stringify(made.lead)}})`);
  w.check('a link for browsers', /^http:\/\/127\.0\.0\.1:7392\/meet\/#[\w-]{44}$/.test(made.link), made); w.check('and the same one again', again.link === made.link);
  const free = await a.js(`Meetings.other(${JSON.stringify(made.lead)}, true)`); w.check('another kind is another link', free.link !== made.link && await a.js(`Meetings.isFree(${JSON.stringify(free.lead)})`));
  // In the calendar: an event gets a meeting, and whoever made the event can start it from there.
  await a.program('calendar'); await w.until('the calendar is open', () => a.js(`!!document.querySelector('.alcal')`)); await sleep(700);
  await a.js(`(document.querySelector('.alcal').focus(),1)`); await a.key('c'); await sleep(500); await a.click(a.text('More')); await w.until('a new event', () => a.js(`!!document.querySelector('.alcal-form')`));
  await a.js(`(()=>{const i=document.querySelector('.alcal-form input');i.focus();i.value='Planning';i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await a.click(a.text('Add a meeting')); await w.until('it has a meeting', () => a.js(`!!document.querySelector('.alcal-meet')`)); await a.shot('meeting-form');
  await a.click(a.text('Save', '.alcal-form')); await sleep(900); await a.js(`[...document.querySelectorAll('.alcal [data-k]')].find((e)=>/Planning/.test(e.textContent)).click()`); await w.until('it can be started there', () => a.js(`[...document.querySelectorAll('.alcal-card button')].some((b)=>b.textContent==='Start the meeting')`)); await a.shot('meeting-card');
  const two = await A.opened(() => a.click(a.text('Start the meeting'))); await w.until('and it opens', () => two.js(`/Your meeting/.test(document.body.textContent)`)); await two.close();
  // The page itself is tried in web/meet/tests/page.mjs. Here it only has to get its key, and find the server from Drive's address.
  const page = await A.opened(() => a.js(`Meetings.start(${JSON.stringify(made.lead)})`)); await w.until('the page opens as the one who leads', () => page.js(`/Your meeting/.test(document.body.textContent)`));
  w.check('from Drive and not from the server', (await page.js(`location.origin`)).endsWith(`:${port}`)); w.check('and its address has no key', !(await page.js(`location.href`)).includes('#'));
  await page.js(`(()=>{const i=document.querySelector('input');i.value='Ann';i.dispatchEvent(new Event('input'));i.form.requestSubmit()})()`); await w.until('it is in', () => page.js(`!!document.querySelector('.room')`)); await sleep(500); await page.shot('meeting-alone');
  const B = await w.browser(undefined, FAKE), b = await B.window(made.link); await w.until('a guest gets the page from the server', () => b.js(`/You’re invited/.test(document.body.textContent)`));
  await b.js(`(()=>{const i=document.querySelector('input');i.value='Ben';i.dispatchEvent(new Event('input'));i.form.requestSubmit()})()`); await w.until('and waits', () => page.js(`/Ben wants to join/.test(document.body.textContent)`)); await page.js(`[...document.querySelectorAll('button')].find((x)=>x.textContent==='Let in').click()`); await w.until('and is in', () => b.js(`!!document.querySelector('.room')&&meeting.s.people.length===1`));
  w.quiet = /Failed to load|status of (401|403|404|409|503)|meet\/line' failed/; // the windows that are open try until the server is there again
  server.removeAllListeners('exit'); server.kill('SIGKILL'); await sleep(300); await serve();
  const c = await B.window(free.link); await c.js(`(()=>{const i=document.querySelector('input');i.value='Cat';i.dispatchEvent(new Event('input'));i.form.requestSubmit()})()`); await w.until('the open kind is there after a new start of the server, without who made it', () => c.js(`!!document.querySelector('.room')`));
});
