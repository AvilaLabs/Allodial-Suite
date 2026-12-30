// Tries the app out with a server of somebody's own, in an emulator, with the build for it. Everything in the app there is deleted first.
//
//   node phone/try-server.mjs emulator-5554 allodial-suite-emulator.apk path/to/allodial-drive
//
// The server runs on this computer and is only reached through adb. Every byte between the two is counted on the way.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [serial, apk, drive] = process.argv.slice(2), APP = 'org.avilalabs.allodialsuite', SDK = process.env.ANDROID_SDK || join(process.env.HOME, 'Android/Sdk');
if (!/^emulator-\d+$/.test(serial || '') || !apk || !drive) { console.log('node phone/try-server.mjs emulator-5554 allodial-suite-emulator.apk path/to/allodial-drive'); process.exit(2); }
const raw = (...a) => execFileSync(join(SDK, 'platform-tools/adb'), ['-s', serial, ...a], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const adb = (...a) => { try { return raw(...a).toString(); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; } };
const sh = (s) => adb('shell', s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'phone-')), WORDS = `${'abandon '.repeat(11)}about`, PORT = Number(process.env.PORT || 7765);
let bad = 0, page = null, server = null;
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + JSON.stringify(extra).slice(0, 500)}`); };
async function until(what, f, ms = 20000) {
  const t = Date.now();
  let v, e;
  do { try { e = null; v = await f(); } catch (x) { v = null; e = x.message; } if (v) break; await sleep(200); } while (Date.now() - t < ms * (process.env.PATIENCE || 1));
  check(`${what} (${Date.now() - t} ms)`, !!v, e || v);
  return v;
}

const errors = [];
async function attach() {
  page?.ws.close();
  page = null;
  const pid = sh(`pidof ${APP}`).trim();
  if (!pid) throw new Error('not running');
  const port = adb('forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`).trim();
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.url === 'https://allodial.invalid/');
  if (!t) throw new Error('no page');
  const ws = new WebSocket(t.webSocketDebuggerUrl), waits = new Map();
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no way in')); });
  let n = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { waits.get(m.id)?.(m); waits.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { waits.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => no(new Error(`no answer to ${method}`)), 30000).unref(); });
  page = { ws, send };
  await send('Runtime.enable');
}
async function js(code) {
  const { result: r } = await page.send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const start = () => sh(`am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/.MainActivity`), leave = () => sh('input keyevent HOME');
const ready = (what) => until(what, async () => { if (!page) await attach(); return js('typeof S !== "undefined" && S.ready'); }, 40000);
const shot = (n) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `phone-app-${n}.png`), raw('exec-out', 'screencap', '-p')); };
const press = (t, where = 'dialog') => js(`(() => { const b = [...document.querySelectorAll('${where} button')].filter((b) => b.offsetParent || b.closest('dialog')).find((b) => b.textContent.trim().startsWith(${JSON.stringify(t)})); if (!b) throw new Error('no button ' + ${JSON.stringify(t)}); b.click(); })()`);
const foot = () => js(`document.querySelector('#foot').textContent`), box = () => js(`[...document.querySelectorAll('dialog[open]')].at(-1)?.textContent || ''`);
const add = (name, size) => js(`addReal([new File([new Uint8Array(${size}).map((_, i) => i * 7 + (i >> 8))], ${JSON.stringify(name)})])`);

// ---- the server, and the way to it

let bytes = 0, open = 0;
const between = createServer((a) => {
  const b = connect(PORT, '127.0.0.1');
  open++;
  for (const [x, y] of [[a, b], [b, a]]) { x.on('data', (d) => { bytes += d.length; y.write(d); }); x.on('error', () => y.destroy()); x.on('close', () => y.destroy()); }
  a.on('close', () => open--);
});
const folder = join(dir, 'server');
async function serve() {
  server = spawn(drive, ['serve', folder, `127.0.0.1:${PORT}`], { stdio: ['ignore', 'pipe', 'inherit'] });
  let said = '';
  server.stdout.on('data', (d) => (said += d));
  for (let i = 0; i < 100 && !/Stop with/.test(said); i++) await sleep(50);
  return said;
}
const size = (d) => { try { return readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(join(d, e.name)) : statSync(join(d, e.name)).size), 0); } catch { return 0; } };
const there = () => { try { return readdirSync(join(folder, 'places')).reduce((n, p) => n + size(join(folder, 'places', p, 'pieces')), 0); } catch { return 0; } };
/** No answer to anything, as where there is no signal. */
const silent = (on) => sh(`iptables -${on ? 'I' : 'D'} OUTPUT -o lo -p tcp --dport ${PORT} -j DROP; iptables -${on ? 'I' : 'D'} INPUT -i lo -p tcp --sport ${PORT} -j DROP`);
/** Looks at the line again and again until it says safe, and it may never say so before the server has that much. */
let early = null;
const safe = (what, least, ms = 90000) => until(what, async () => { const f = await foot(), n = there(); if (!/Everything is safe/.test(f)) return false; if (n < least) early ??= [f, n, least]; return true; }, ms);
const quiet = async (what) => { await sleep(14000); const [a, b] = [bytes, open]; await sleep(15000); check(what, bytes === a && open === 0 && b === 0, [bytes - a, b, open]); };

try {
  await new Promise((ok) => between.listen(PORT + 1, '127.0.0.1', ok));
  const code = /allodrive1\S+/.exec(await serve())[0];
  adb('root'); await sleep(1500); adb('wait-for-device');
  sh(`iptables -D OUTPUT -o lo -p tcp --dport ${PORT} -j DROP; iptables -D INPUT -i lo -p tcp --sport ${PORT} -j DROP`); // from a run that was stopped
  adb('reverse', `tcp:${PORT}`, `tcp:${PORT + 1}`);
  sh(`pm uninstall ${APP}`);
  check('it installs', /Success/.test(adb('install', apk)));
  sh('logcat -c');

  console.log('\nThe first start');
  start();
  await until('it gets to the first question', async () => { if (!page) await attach(); return js(`!!document.querySelector('dialog.start[open] h1')`); }, 40000);
  await press('I’ve used'); await until('it asks where the key is', () => js(`[...document.querySelectorAll('dialog button')].some((b) => /^On paper/.test(b.textContent))`)); await press('On paper');
  await until('the words can be typed', () => js(`!!document.querySelector('dialog .pad')`));
  await js(`{ const f = document.querySelector('dialog .pad'); f.value = ${JSON.stringify(WORDS)}; f.dispatchEvent(new Event('input', { bubbles: true })); }`); await press('Continue');
  await until('nothing is here yet', () => js(`/Your Allodial Key opens this too/.test(document.querySelector('dialog.start')?.innerText)`)); await press('Open Drive');
  await ready('Drive is open');
  await add('First.bin', 3000000);
  await until('it is saved on this phone', async () => /Saved on this phone/.test(await foot()));
  check('nobody has connected to anything', bytes === 0 && open === 0, [bytes, open]);

  console.log('\nA server');
  await js(`go('storage')`); await sleep(700); shot('storage');
  await press('Save to a server', '.holds'); await press('Use my own server');
  await js(`document.querySelector('textarea.server-code').value = ${JSON.stringify(code)}`); await press('Connect');
  await until('the other process opens a connection, and this one can use it', async () => /Connected to 127/.test(await box()), 30000) || console.log('    ', (await box()).slice(-200)); shot('connected');
  check('nothing is there before a yes', there() === 0, there());
  await press('Move them'); await until('the files are on the server', () => js(`!!S.place.server && S.place.at === S.place.notes`), 90000); await safe('and it says so', 3000000);
  const disk = statfsSync(dir), free = disk.bavail * disk.bsize - Math.min(1e9, disk.blocks * disk.bsize / 20), room = () => js(`document.querySelector('.holds .room-says span:last-child')?.textContent || ''`);
  await until('it shows the room on the server and not on the phone', async () => { const [n, unit] = (await room()).split(' '), x = n * { MB: 1e6, GB: 1e9, TB: 1e12 }[unit]; return Math.abs(x - free) < Math.max(3e8, free / 10); }, 15000) || console.log('    ', await room(), free); shot('moved');

  console.log('\nOut of sight');
  leave(); await quiet('nothing is sent and no connection is left while the app is out of sight');
  start(); await sleep(500); await add('Second.txt', 2000); await safe('it goes on when it is back', 3000000);

  console.log('\nLeft while a file is on its way');
  let before = there();
  await add('Long.bin', 30000000); await until('it is on its way', () => there() > before + 2000000, 30000); leave(); const at = there(); await quiet('it stops as well');
  console.log(`     ${at - before} bytes were there when the app was left, and ${there() - before} after that`);
  start(); await sleep(400); const says = await foot(); check('the line doesn’t say safe too early', there() >= before + 30000000 || !/safe/i.test(says), says); shot('back');
  await safe('the rest is sent', before + 30000000, 180000);

  console.log('\nOffline');
  before = there(); silent(true); await add('Offline.bin', 4000000);
  await until('the line says that it waits', async () => /The server can’t be reached\. \d+ changes? (is|are) waiting here/.test(await foot()), 90000); shot('offline');
  const said = new Set(); for (let i = 0; i < 125; i++) { said.add((await foot()).replace('Go back in time', '')); await sleep(200); } check('and goes on saying so while it tries again', [...said].every((s) => /can’t be reached\. \d+ change/.test(s)), [...said]); check('and it isn’t there', there() < before + 4000000, there() - before);
  silent(false); await safe('online again, it is sent by itself', before + 4000000, 120000);
  // Offline and out of sight, and online again before somebody looks
  before = there(); silent(true); await add('Tunnel.bin', 4000000); await sleep(1500); leave(); await sleep(13000); silent(false); await quiet('nothing goes on by itself out of sight');
  start(); await sleep(400); check('the line says what is true when somebody looks', there() >= before + 4000000 || !/safe/i.test(await foot()), await foot()); await safe('and then it is sent', before + 4000000, 120000);
  // The network goes in the middle of a file
  before = there(); await add('Middle.bin', 30000000); await until('it is on its way', () => there() > before + 2000000, 30000); silent(true); await sleep(5000); check('it isn’t called safe', there() >= before + 30000000 || !/safe/i.test(await foot()), await foot()); silent(false); await safe('it goes on where it stopped', before + 30000000, 180000);
  check('it never said safe before the server had it', !early, early);

  console.log('\nA new start');
  page?.ws.close(); page = null; sh(`am force-stop ${APP}`); server.kill('SIGKILL'); start(); await ready('it opens without the server');
  await until('it says that the server can’t be reached', async () => /can’t be reached/.test(await foot()), 60000);
  check('a file that was here still opens', await js(`(async () => { const f = [...S.files.values()].find((f) => cur(f).name === 'Middle.bin'), x = new Uint8Array(await (await real.blob(cur(f))).arrayBuffer()); return x.length === 30000000 && x.every((v, i) => v === (i * 7 + (i >> 8) & 255)); })()`));
  await serve(); await safe('it finds the server again', before + 30000000, 90000);
  const log = sh('logcat -d -b crash'); check('nothing crashed', !log.includes(APP), log.slice(0, 400));
} catch (e) { bad++; console.log('STOPPED', e.stack); }
check('the page had no errors', !errors.length, errors);
sh(`iptables -D OUTPUT -o lo -p tcp --dport ${PORT} -j DROP; iptables -D INPUT -i lo -p tcp --sport ${PORT} -j DROP`);
adb('reverse', '--remove', `tcp:${PORT}`);
page?.ws.close(); server?.kill('SIGKILL'); between.close();
rmSync(dir, { recursive: true });
console.log(bad ? `\n${bad} bad` : '\nall fine');
process.exit(bad ? 1 : 0);
