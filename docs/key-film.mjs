// Films what is drawn on the page "One key for any website", and nothing else of it, from the code of the app itself.
//
//   node docs/key-film.mjs OUT
//
// OUT gets one picture for each moment. The animations stand still and are put to each moment by hand, so a slow computer makes the same film as a fast
// one. At the end the logins come back, and the last picture is followed by the first.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(process.argv[2] || 'film'), PAGE = new URL('../web/welcome-try/index.html', import.meta.url).href, PORT = Number(process.env.PORT) || 7673;
const [WIDTH, HEIGHT, STEP, END] = [900, 400, 60, 6600], dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'key-film-'));
mkdirSync(OUT, { recursive: true });
const browser = spawn(process.env.BROWSER || '/usr/bin/brave-browser', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, '--no-first-run', '--password-store=basic', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-browser.pid, 'SIGKILL'); } catch { /* it is gone */ } try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* it is in the temporary folder */ } };
process.on('exit', stop); setTimeout(() => { console.log('it took too long'); process.exit(1); }, 170000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tab;
for (let i = 0; i < 100 && !tab; i++) { await sleep(200); try { tab = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page'); } catch { /* not yet */ } }
const ws = new WebSocket(tab.webSocketDebuggerUrl), wait = new Map();
let id = 0;
await new Promise((r) => { ws.onopen = r; });
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)(d.result || d); wait.delete(d.id); } };
const c = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => { const r = await c('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };

await c('Page.enable');
await c('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
await c('Page.navigate', { url: PAGE });
for (let i = 0; i < 50 && !await js(`document.readyState === 'complete' && typeof KeyArt === 'object' && typeof APPS === 'object'`); i++) await sleep(100);
// The clock of the page is ours from here on. The class name is the one that the app gives it.
await js(`(() => {
  const timer = window.setTimeout; window.setTimeout = () => 0;
  document.body.innerHTML = '<div id="app" class="key" style="position:fixed;inset:0;width:100%;height:100%;border-radius:0;box-shadow:none;background:var(--main)"></div>';
  const all = KeyArt.sites(APPS, 3); document.querySelector('#app').append(all); window.setTimeout = timer;
  const turns = (first, each) => all.querySelectorAll('.site').forEach((s, i) => s.style.setProperty('--turn', first + each * i + 'ms'));
  turns(0, 340);
  const begun = new Map(), todo = [[600, () => all.classList.add('lit')], [5200, () => { turns(0, 90); all.classList.remove('lit'); }]];
  window.moment = (t) => {
    while (todo.length && todo[0][0] <= t) todo.shift()[1]();
    all.offsetWidth;
    for (const a of all.getAnimations({ subtree: true })) { if (!begun.has(a)) { begun.set(a, t); a.pause(); } const end = a.effect.getComputedTiming().endTime; if (t - begun.get(a) >= end) a.finish(); else a.currentTime = t - begun.get(a); }
  };
})()`);
await sleep(300);
let n = 0;
for (let t = 0; t < END; t += STEP) { await js(`moment(${t})`); writeFileSync(join(OUT, `${String(n++).padStart(3, '0')}.png`), Buffer.from((await c('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
console.log(`${n} pictures, ${STEP} ms each`);
process.exit(0);
