// Tries a meeting in the app, in an emulator, with a guest in a browser on this computer. Everything in the app there is deleted first.
//
//   node phone/try-meeting.mjs emulator-5554 allodial-suite-emulator.apk
//
// The server runs on this computer (cargo build -p allodial-drive) and the emulator reaches it through adb.
import { live, R, sleep } from '../web/tests/live.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [serial, apk] = process.argv.slice(2), APP = 'org.avilalabs.allodialsuite', SDK = process.env.ANDROID_SDK || join(process.env.HOME, 'Android/Sdk');
if (!/^emulator-\d+$/.test(serial || '') || !apk) { console.log('node phone/try-meeting.mjs emulator-5554 allodial-suite-emulator.apk'); process.exit(2); }
const raw = (...a) => execFileSync(join(SDK, 'platform-tools/adb'), ['-s', serial, ...a], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const adb = (...a) => { try { return raw(...a).toString(); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; } }, sh = (s) => adb('shell', s);
const shot = (n) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `phone-app-${n}.png`), raw('exec-out', 'screencap', '-p')); };
const bin = (process.env.CARGO_TARGET_DIR || R + '/target') + '/debug/allodial-drive', port = +process.env.PORT || 7490, folder = `/dev/shm/allodial-meet-${process.pid}`, WEB = 'http://127.0.0.1:7392';
let server; const serve = () => new Promise((ok, no) => { server = spawn(bin, ['serve', folder, `127.0.0.1:${port + 1}`, WEB], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = ''; server.stdout.on('data', (d) => { s += d; if (/Stop with/.test(s)) ok(s); }); server.on('exit', (n) => no(new Error(`the server ended: ${n}`))); });
process.on('exit', () => { server?.kill('SIGKILL'); rmSync(folder, { recursive: true, force: true }); for (const p of [port + 1, 7392]) adb('reverse', '--remove', `tcp:${p}`); });

/** The page of one of the app's processes, as the tools for developers show it. */
async function inside(process_, url) {
  const pid = sh(`pidof ${process_}`).trim(); if (!pid) throw new Error('not running');
  const at = adb('forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`).trim(), t = (await (await fetch(`http://127.0.0.1:${at}/json`)).json()).find((x) => x.url === url);
  if (!t) throw new Error('no page');
  const ws = new WebSocket(t.webSocketDebuggerUrl), waits = new Map(); let n = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no way in')); });
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); waits.get(m.id)?.(m); waits.delete(m.id); };
  return { pid, async js(code) { const { result: r } = await new Promise((ok) => { waits.set(++n, ok); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true, userGesture: true } })); }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; } };
}

const code = /allodrive1\S+/.exec(await serve())[0];
await live('phone-meeting', port, async (w) => {
  for (const p of [port + 1, 7392]) adb('reverse', `tcp:${p}`, `tcp:${p}`);
  sh(`pm uninstall ${APP}`); w.check('it installs', /Success/.test(adb('install', apk))); for (const p of ['CAMERA', 'RECORD_AUDIO']) sh(`pm grant ${APP} android.permission.${p}`); sh('logcat -c');
  sh(`am start -W -n ${APP}/.MainActivity`); let a = null, m = null;
  await w.until('Drive starts', async () => { a ??= await inside(APP, 'https://allodial.invalid/'); return a.js(`!!document.querySelector('dialog.start[open] h1')`); }, 60000);
  await a.js(`(real.keys.look(),1)`); await w.until('and is open', () => a.js(`S.ready&&!document.querySelector('dialog.start')`), 30000);
  await a.js(`real.storage('look', ${JSON.stringify(code)}).then(() => real.storage('yes'))`); await w.until('it is on the server', () => a.js(`Servers.away()`), 30000);
  await a.js(`(Meetings.start(),1)`);
  await w.until('the meeting has a window and a process of its own', async () => { m ??= await inside(`${APP}:meeting`, 'https://allodial.invalid/meet/'); return m.js(`/Your meeting/.test(document.body.innerText)`); }, 40000);
  w.check('which isn’t that of Drive', m.pid !== a.pid);
  w.check('and has nothing else of Drive', await m.js(`fetch('/app.js').then((r)=>r.status===404,()=>true)`) && await m.js(`fetch('/store').then((r)=>r.status===404,()=>true)`));
  await w.until('it hears and sees', () => m.js(`!!meeting.media.tracks.voice&&!!meeting.media.tracks.camera`), 20000); await sleep(1500); shot('meeting-before');
  await m.js(`(()=>{const i=document.querySelector('input');i.value='Ann';i.dispatchEvent(new Event('input'));i.form.requestSubmit()})()`); await w.until('it is in', () => m.js(`!!document.querySelector('.room')`), 20000);
  const invite = await m.js(`fetch('given').then((r)=>r.json()).then((x)=>x.invite)`);
  const B = await w.browser(undefined, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required']), b = await B.window(invite);
  await w.until('a guest comes', () => b.js(`/You’re invited/.test(document.body.textContent)`)); await b.js(`(()=>{const i=document.querySelector('input');i.value='Ben';i.dispatchEvent(new Event('input'));i.form.requestSubmit()})()`);
  await w.until('the phone is asked', () => m.js(`/Ben wants to join/.test(document.body.textContent)`), 30000); shot('meeting-asks'); await m.js(`[...document.querySelectorAll('button')].find((x)=>x.textContent==='Let in').click()`);
  const sees = `(()=>[...document.querySelectorAll('.who canvas')].some((c)=>!c.hidden))()`;
  await w.until('the guest sees the phone', () => b.js(sees), 40000); await w.until('and the phone sees the guest', () => m.js(sees), 40000); await sleep(1500); shot('meeting'); await b.shot('meeting-guest');
  sh('input keyevent HOME'); await sleep(12000); w.check('it goes on while something else is in front', await m.js(`meeting.s.people.length`) === 1 && await b.js(`!meeting.s.people[0].away`)); w.check('Android says so too', /Meeting\$Stay/.test(sh(`dumpsys activity services ${APP}`)));
  w.check('without the picture, which Android would take away', await b.js(`!meeting.s.people[0].cam`)); sh(`am start -W -n ${APP}/.MainActivity`); await sleep(800); await a.js(`(Meetings.start(),1)`); await w.until('which comes back with the app', () => b.js(`meeting.s.people[0].cam`), 15000);
  await m.js(`(meeting.leave(),1)`); await w.until('and it can be left', () => m.js(`/You left/.test(document.body.innerText)`));
  const log = sh('logcat -d -b crash'); w.check('nothing crashed', !log.includes(APP), log.slice(0, 600));
});
