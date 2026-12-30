// Tries the app out in an emulator, with the build for it. Everything in the app there is deleted first.
//
//   node phone/try.mjs emulator-5554 allodial-suite-emulator.apk
//
// It wants an emulator that `adb root` works in, and never touches anything else that is connected.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [serial, apk] = process.argv.slice(2), APP = 'org.avilalabs.allodialsuite', SDK = process.env.ANDROID_SDK || join(process.env.HOME, 'Android/Sdk');
if (!/^emulator-\d+$/.test(serial || '') || !apk) { console.log('node phone/try.mjs emulator-5554 allodial-suite-emulator.apk'); process.exit(2); }
const raw = (...a) => execFileSync(join(SDK, 'platform-tools/adb'), ['-s', serial, ...a], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const adb = (...a) => { try { return raw(...a).toString(); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; } };
const sh = (s) => adb('shell', s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'phone-')), WORDS = `${'abandon '.repeat(11)}about`, SECRET = 'Quillfeather';
let bad = 0, page = null;
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + JSON.stringify(extra).slice(0, 500)}`); };
async function until(what, f, ms = 20000) {
  ms *= process.env.PATIENCE || 1;
  const t = Date.now();
  let v, e;
  do { try { e = null; v = await f(); } catch (x) { v = null; e = x.message; } if (v) break; await sleep(150); } while (Date.now() - t < ms);
  check(what, !!v, e || v);
  return v;
}

const taps = new Map(); // each button, how often it was pressed and how often that took another tap
const tapped = (b, more) => { const t = taps.get(b) || [0, 0]; taps.set(b, [t[0] + 1, t[1] + (more > 0)]); if (more) console.log(`     tapped ${more + 1} times: ${b}`); };
/** A lost tap happens to any button. One that never works at the first tap has something wrong with it. */
function countTaps() {
  const again = [...taps].filter(([, t]) => t[1]);
  console.log(`     ${again.reduce((n, [, t]) => n + t[1], 0)} of ${[...taps.values()].reduce((n, t) => n + t[0], 0)} presses took another tap${again.length ? `: ${again.map(([b, t]) => `${b} (${t[1]} of ${t[0]})`).join(', ')}` : ''}`);
  for (const [b, t] of again) if (t[0] > 1 && t[0] === t[1]) check(`${b} works at the first tap`, false, t);
}

// ---- the page, as the tools for developers show it. Only the build for the emulator lets them in.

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
    if (m.method === 'Target.attachedToTarget') page.workers[m.params.targetInfo.url] = m.params.sessionId;
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url || ''}`);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waits.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params, sessionId })); setTimeout(() => no(new Error(`no answer to ${method}`)), 30000).unref(); });
  page = { ws, send, workers: {} };
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
}
const worker = (code) => js(code, page.workers['https://allodial.invalid/worker.js']);
async function js(code, session) {
  const { result: r } = await page.send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const start = (extra = `-a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/.MainActivity`) => sh(`am start -W ${extra}`);
const ready = async (what) => { await until(what, async () => { if (!page) await attach(); return js('typeof S !== "undefined" && S.ready'); }, 40000); };
const fresh = async (what) => { page?.ws.close(); page = null; sh(`am force-stop ${APP}`); start(); await ready(what); };
const front = () => /topResumedActivity=.*?u0 ([^/]+)/.exec(sh('dumpsys activity activities'))?.[1];
/** Where something is in the picture of another app, by its words. */
function seen(words) {
  sh('uiautomator dump /data/local/tmp/seen.xml');
  for (const [n] of sh('cat /data/local/tmp/seen.xml').matchAll(/<node [^>]*>/g)) {
    if (!words.test(/ text="([^"]*)"/.exec(n)[1]) && !words.test(/content-desc="([^"]*)"/.exec(n)[1])) continue;
    const [a, b, c, d] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n).slice(1).map(Number);
    return [(a + c) >> 1, (b + d) >> 1];
  }
  return null;
}
const press = async (what, words) => { const at = await until(what, () => seen(words), 15000); if (at) sh(`input tap ${at.join(' ')}`); await sleep(700); };
const back = async () => { sh('input keyevent BACK'); await sleep(900); };
const names = () => js('[...S.files.values()].filter((f) => !cur(f).gone).map((f) => cur(f).name).sort().join()');
const file = (name) => `[...S.files.values()].find((f) => cur(f).name === ${JSON.stringify(name)} && !cur(f).gone)`;
const hash = (e) => js(`(async () => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await (${e}).arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join(''))()`);
const settle = () => until('everything is written', () => js(`[...S.files.values()].every((f) => f.sync.state === 'safe') && /^(Saved.*)?$/.test(document.querySelector('.viewer .saves')?.textContent || '')`));

try {
  adb('root'); await sleep(1500); adb('wait-for-device');
  sh(`pm uninstall ${APP}`);
  check('it installs', /Success/.test(adb('install', apk)));
  const uid = /(?:appId|userId)=(\d+)/.exec(sh(`dumpsys package ${APP}`))[1];
  // Everything of this app that tries to leave is counted, and stays here.
  for (const t of ['iptables', 'ip6tables']) { sh(`${t} -N suite; ${t} -F suite; ${t} -A suite -j REJECT; ${t} -D OUTPUT ! -o lo -m owner --uid-owner ${uid} -j suite; ${t} -I OUTPUT ! -o lo -m owner --uid-owner ${uid} -j suite`); }
  const left = () => ['iptables', 'ip6tables'].map((t) => Number(/^\s*(\d+)\s/.exec(sh(`${t} -nvxL suite`).split('\n')[2])?.[1])).reduce((a, b) => a + b);
  sh('logcat -c');

  console.log('\nThe first start');
  start();
  await until('the first question is there', async () => { if (!page) await attach(); return js(`!!document.querySelector('dialog.start[open] h1')`); }, 40000);
  const first = await js(`document.querySelector('dialog.start').innerText`);
  check('it offers no app with keys, since there is none on a phone', !/Allodial Key app|on this computer/i.test(first), first);
  check('but a server, since the files may be on one already', /My files are on a server/.test(first), first);
  // Somebody makes a key, with a finger. The words that come here are thrown away afterwards. Android would take no pictures of them, but it
  // does in this build, since a test has to see.
  const PICS = process.env.SHOTS, shot = (n) => { if (PICS) writeFileSync(join(PICS, `phone-${n}.png`), raw('exec-out', 'screencap', '-p')); };
  // Android draws the bars, and the page says which color they have. At the edge nothing else is drawn.
  const plain = () => { const b = raw('exec-out', 'screencap'), [w, high] = [b.readUInt32LE(0), b.readUInt32LE(4)], from = b.length - w * high * 4, at = (y) => b.subarray(from + (y * w + 2) * 4).subarray(0, 3).toString('hex'); plain.saw = [at(4), at(high >> 1), at(high - 4)]; return new Set(plain.saw).size === 1; };
  // The page can begin below the bar at the top, and a finger is counted from the edge of the screen. So the first press, at a place where nothing
  // is, tells how far that is.
  let below = null;
  const edge = async () => {
    await js(`addEventListener('pointerdown', (e) => { window.edge = (e.screenY - e.clientY) * devicePixelRatio; }, { capture: true, once: true })`);
    const [w, high] = sh('wm size').match(/\d+x\d+/g).at(-1).split('x').map(Number);
    sh(`input tap ${w >> 1} ${Math.round(high * 0.8)}`);
    await until('a press arrives', () => js(`window.edge !== undefined`), 5000);
    return js(`window.edge`);
  };
  const title = () => js(`document.querySelector('dialog.start h1')?.textContent`), touch = async (e) => { below ??= await edge(); const name = await js(`(${e})?.textContent?.slice(0, 40)`) || e; const at = await js(`(() => { const r = (${e}).getBoundingClientRect(); return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio]; })()`); at[1] += below; await js(`window.clicks === undefined && (window.clicks = 0, addEventListener('click', () => window.clicks++, true)), window.clicks = 0`);
    // On a busy computer the finger comes up so late that Android takes it for a long press. Then it taps again, as anybody would.
    let i = 0;
    for (; i < 4 && !await js('window.clicks'); i++) { sh(`input tap ${at.map(Math.round).join(' ')}`); for (let k = 0; k < 20 && !await js('window.clicks'); k++) await sleep(150); }
    tapped(name, i - 1);
    await sleep(350);
  };
  const button = (t) => `[...document.querySelectorAll('dialog.start button')].find((b) => b.textContent.startsWith(${JSON.stringify(t)}))`, keyboard = () => /mInputShown=true/.test(sh('dumpsys input_method'));
  const fits = () => js(`(() => { const d = document.querySelector('dialog.start'); return d.scrollHeight <= d.clientHeight + 1 && [...d.querySelectorAll('button')].every((b) => { const r = b.getBoundingClientRect(); return !r.width || r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }); })()`);
  await sleep(800); shot('start');
  await touch(button('I’m new')); await until('it says what a key is', async () => await title() === 'An account you own'); await sleep(4500); shot('one'); check('it fits', await fits()); check('the bars are as dark as the page', plain(), plain.saw);
  await touch(button('Next')); await until('and that any website can accept it', async () => await title() === 'One key for any website'); await sleep(4500); shot('sites'); check('it fits', await fits());
  await touch(button('Next')); await until('it says that no one can reset it', async () => await title() === 'Your key is 12 words'); await sleep(1500); shot('where'); check('it fits', await fits(), await js(`(() => { const d = document.querySelector('dialog.start'); return [d.scrollHeight, d.clientHeight, innerHeight, ...[...d.querySelectorAll('button')].map((b) => [b.textContent.slice(0, 12), Math.round(b.getBoundingClientRect().bottom)])]; })()`));
  await touch(button('On this phone')); await until('the points become the words', async () => await title() === 'These 12 words are your key' && await js(`!document.querySelector('.waits')`)); await sleep(1500); shot('words'); check('it fits', await fits());
  const made = await js(`[...document.querySelectorAll('.words li')].map((l) => l.textContent)`);
  await touch(button('I wrote it down')); await until('three are asked for', async () => await title() === 'Check your key'); check('it fits', await fits());
  for (const n of await js(`[...document.querySelectorAll('.typed i')].map((e) => +e.textContent)`)) {
    const w = made[n - 1];
    for (const c of w.slice(0, 4)) await touch(`[...document.querySelectorAll('.letters button')].find((b) => b.textContent === '${c}')`);
    // A short word is taken by itself, and after the last one the page is gone already.
    if (await js(`[...document.querySelectorAll('.offers button')].some((b) => b.textContent === '${w}')`)) await touch(`[...document.querySelectorAll('.offers button')].find((b) => b.textContent === '${w}')`);
  }
  // The page goes on by itself after the third right word, and that can be sooner than this looks.
  const typed = await js(`document.querySelector('.pad')?.value.split(' ').length ?? document.querySelector('dialog.start h1')?.textContent`); check('three words came from the finger', typed === 3 || typed === 'This is a hot seed', typed);
  check('and the keyboard of the phone never came up', !keyboard()); shot('three');
  await until('it goes on by itself, and says what a hot seed is', async () => await title() === 'This is a hot seed'); await sleep(700); shot('hot'); check('it fits', await fits());
  await touch(button('Continue')); await until('the key opens Drive', async () => await title() === 'Your key now opens Drive'); await sleep(3000); shot('opens'); check('the bars are as light as the page', plain(), plain.saw); check('the drawing of the key is there', await js(`document.querySelector('.opened .mark svg')?.getBoundingClientRect().width > 60`)); check('and no word any more', await js(`!document.querySelector('.words') && !document.querySelector('.pad')`)); check('it fits', await fits());
  await touch(button('Open Drive')); await ready('Drive opens with the new key'); await until('and its first page is gone', () => js(`!document.querySelector('dialog.start')`));
  await js(`real.keys.leave()`); await sleep(1500); await until('that key is thrown away', async () => { await attach(); return await title() === 'Private file storage'; });
  await js(`[...document.querySelectorAll('dialog button')].find((b) => /^I’ve used/.test(b.textContent)).click()`);
  await until('it asks where the key is', () => js(`!![...document.querySelectorAll('dialog button')].find((b) => /^On paper/.test(b.textContent))`));
  await js(`[...document.querySelectorAll('dialog button')].find((b) => /^On paper/.test(b.textContent)).click()`);
  await until('the words can be typed, with letters of the page', () => js(`!!document.querySelector('dialog .pad') && !document.querySelector('dialog textarea')`));
  await js(`{ const f = document.querySelector('dialog .pad'); f.value = ${JSON.stringify(WORDS)}; f.dispatchEvent(new Event('input', { bubbles: true })); [...document.querySelectorAll('dialog button')].find((b) => b.textContent === 'Continue').click(); }`);
  await until('it says that nothing is here yet', () => js(`/Your Allodial Key opens this too/.test(document.querySelector('dialog.start')?.innerText)`));
  await js(`[...document.querySelectorAll('dialog button')].find((b) => b.textContent === 'Open Drive').click()`);
  await ready('typed words open it');
  const bottom = () => js(`document.querySelector('#foot .state').textContent`), shown = () => js(`document.body.innerText`), computer = /this computer/i;
  await until('the line at the bottom says where the files are', async () => await bottom() === 'Saved on this phone');
  for (const v of ['files', 'storage', 'computers']) { await js(`go('${v}')`); await sleep(900); shot(`page-${v}`); const t = await shown(); check(`nothing under ${v} takes the phone for a computer`, !computer.test(t), t.slice(0, 400)); }
  await js(`go('files')`);

  console.log('\nA document');
  await js(`newFile('doc')`);
  const at = await until('a new document opens', () => js(`(() => { const r = document.querySelector('.viewer .docs-text, .viewer [contenteditable=true]')?.getBoundingClientRect(); return r && r.width && [(r.left + r.width / 2) * devicePixelRatio, (r.top + 40) * devicePixelRatio]; })()`));
  await sleep(700);
  const top = Number(/top=(\d+)/.exec(sh('dumpsys window displays | grep -m1 -A3 "mStableInsets\\|stableInsets"'))?.[1] || 0) || 100;
  sh(`input tap ${Math.round(at[0])} ${Math.round(at[1] + top)}`);
  const tall = await js('innerHeight');
  await until('the keyboard comes', async () => (await js('innerHeight')) < Math.min(tall, 700), 15000);
  await sleep(800);
  const low = await js('innerHeight');
  // A slow emulator throws away keys that had to wait.
  for (let i = 0; i < SECRET.length; i += 4) { sh(`input text ${SECRET.slice(i, i + 4)}`); await sleep(600); }
  await until('it takes what is typed', () => js(`document.querySelector('.viewer').innerText.includes('${SECRET}')`));
  check('the keyboard makes the page smaller and covers nothing', low < 700, low);
  await settle();
  await js(`new Promise((r) => setTimeout(r, 1500))`);
  await fresh('it opens again after it was killed');
  check('the document is there', (await names()) === 'Untitled.aldoc', await names());
  check('with its words', (await js(`(async () => { const f = ${file('Untitled.aldoc')}; return Docs.text(await real.blob(cur(f)).then((b) => b.arrayBuffer()).then((b) => new Uint8Array(b))); })()`).catch((e) => e.message)).includes?.(SECRET));

  console.log('\nIn from other apps');
  const pixels = Buffer.alloc(3 << 20); for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 2654435761) >>> 13;
  writeFileSync(join(dir, 'given.bin'), pixels);
  const sum = (b) => execFileSync('sha256sum', { input: b }).toString().slice(0, 64);
  adb('push', join(dir, 'given.bin'), '/sdcard/Download/given.bin');
  sh('content call --uri content://media --method scan_volume --arg external_primary');
  const uri = `content://media/external/file/${/_id=(\d+)/.exec(sh(`content query --uri content://media/external/file --projection _id --where "_display_name='given.bin'"`))?.[1]}`;
  sh(`su 2000 am start -W -a android.intent.action.SEND -d ${uri} -t application/octet-stream --eu android.intent.extra.STREAM ${uri} --grant-read-uri-permission -n ${APP}/.MainActivity`);
  await until('a shared file arrives', async () => (await names()).includes('given.bin'));
  check('it is the same file', (await hash(`await real.blob(cur(${file('given.bin')}))`)) === sum(pixels));
  sh(`am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'some shared words' --es android.intent.extra.SUBJECT 'A note' -n ${APP}/.MainActivity`);
  await until('shared text becomes a file', async () => (await names()).includes('A note.txt'));
  sh(`am start -W -a android.intent.action.SEND -t text/plain --eu android.intent.extra.STREAM content://${APP}.shelf/x -n ${APP}/.MainActivity`);
  sh(`am start -W -a android.intent.action.SEND -t text/plain --eu android.intent.extra.STREAM file:///data/data/${APP}/no_backup/lock -n ${APP}/.MainActivity`);
  await sleep(1500);
  check('it takes nothing of its own from outside', (await names()) === 'A note.txt,Untitled.aldoc,given.bin', await names());
  await settle();

  console.log('\nOut to a file');
  sh('rm -f /sdcard/Download/given*');
  await js(`download(${file('given.bin')})`);
  await press('Android asks where to', /^save$/i);
  await until('the page says when it is saved', () => js(`[...document.querySelectorAll('.toast')].some((t) => t.textContent.startsWith('Saved'))`));
  const saved = sh('ls /sdcard/Download /sdcard/Documents 2>/dev/null').split(/\s+/).find((n) => n.startsWith('given'));
  check('the saved file is the same', saved && sum(raw('exec-out', `cat /sdcard/Download/${saved}`)) === sum(pixels), saved);

  console.log('\nBack');
  await js(`{ const f = add('folder', 'Things', undefined, 0); render(); go('files', f.id); } newFile('doc')`);
  await until('a document is open in a folder', () => js(`!!document.querySelector('dialog.viewer[open]') && !!S.folder`));
  await sleep(800);
  await js(`document.querySelector('.viewer .dots').click()`);
  await sleep(500);
  const where = () => js(`[!!popped, !!document.querySelector('dialog.viewer[open]'), !!S.folder].map(Number).join('')`);
  const steps = [await where()];
  for (let i = 0; i < 3; i++) { await back(); steps.push(await where()); }
  check('it closes the menu, then the file, then the folder', steps.join() === '111,011,001,000', steps);
  check('and is still there', front() === APP, front());
  await back();
  check('and then leaves', front() !== APP, front());

  start();
  await sleep(1500);
  page = null;
  await ready('it opens again');
  await js(`newFile('contacts')`);
  await until('the address book is open', () => js(`!!document.querySelector('.viewer .alc-listbox, .viewer .alc-scroll')`));
  await js(`[...document.querySelectorAll('.viewer button')].find((b) => /^Add someone/.test(b.ariaLabel || b.textContent)).click()`);
  await sleep(800);
  await until('there is a form in it', () => js(`!!document.querySelector('.alc-form')`));
  await js('document.activeElement.blur()');
  // A keyboard that is still open, or only on its way, takes the first Back for itself, as anywhere in Android.
  await sleep(1500); await until('the keyboard is gone', () => { if (!/mInputShown=true/.test(sh('dumpsys input_method'))) return true; sh('input keyevent BACK'); return false; });
  await back();
  if (!await until('in a program it closes the inner page first', () => js(`!document.querySelector('.alc-form') && !!document.querySelector('dialog.viewer[open]')`))) console.log('     form, viewer, front:', await js(`[!!document.querySelector('.alc-form'), !!document.querySelector('dialog.viewer[open]')]`), front());
  await back();
  await until('and then the file', () => js(`!document.querySelector('dialog.viewer[open]')`));

  console.log('\nThe camera');
  const film = `globalThis.said = ''; Phone.film().then((s) => { globalThis.film = s; said = s.getTracks().map((t) => t.kind + ' ' + t.readyState).join(); }, (e) => { said = e.message + e.settings; }); 0`;
  const using = () => !/Active Camera Clients:\s*\[\s*\]/.test(sh('dumpsys media.camera'));
  const allowed = () => /permission\.CAMERA: granted=true/.test(sh(`dumpsys package ${APP}`));
  check('it isn\'t allowed at first', !allowed());
  await js(film);
  await press('Android asks, and someone says no', /don.t allow/i);
  await until('the page hears about it', () => js(`said === 'Drive may not use the camera.true'`));
  await js(film);
  await press('it asks once more, and now it is allowed', /while using/i);
  await until('the page gets the picture, and no sound', () => js(`said === 'video live'`));
  check('the camera is on', using());
  for (const what of ['{ audio: true }', '{ audio: true, video: true }']) check(`nothing for ${what}`, await js(`navigator.mediaDevices.getUserMedia(${what}).then(() => 'got it', (e) => e.name)`) === 'NotAllowedError');
  sh('input keyevent HOME');
  const left0 = Date.now();
  await until('it is off when the app is left', () => !using(), 15000);
  console.log(`     after ${Date.now() - left0} ms`);
  start();
  await sleep(1500);
  check('and the page knows', await js(`film.getTracks()[0].readyState === 'ended'`));

  console.log('\nTurning the phone');
  await js(`view(${file('Untitled.aldoc')})`);
  await sleep(800);
  await js('window.same = 1');
  sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
  await until('the page is wide', () => js('innerWidth > innerHeight'));
  check('it is the same page with the same document open', await js(`window.same === 1 && !!document.querySelector('dialog.viewer[open]')`));
  sh('settings put system user_rotation 0');
  await until('and high again', () => js('innerWidth < innerHeight'));

  console.log('\nDark and light');
  sh('cmd uimode night yes');
  await until('the page gets dark with the phone', () => js(`matchMedia('(prefers-color-scheme: dark)').matches`), 8000);
  check('without starting again', await js('window.same === 1'));
  sh('cmd uimode night no');
  await until('and light again', () => js(`!matchMedia('(prefers-color-scheme: dark)').matches`), 8000);

  console.log('\nAndroid ends the app while it is away');
  sh('input keyevent HOME');
  // Android only ends it once it's in the background, and that takes a slow emulator longer.
  await until('it is gone', async () => { await sleep(2500); sh(`am kill ${APP}`); await sleep(800); return !sh(`pidof ${APP}`).trim(); }, 20000);
  page = null;
  start();
  await ready('it comes back');
  await until('with the document that was open', () => js(`!!document.querySelector('dialog.viewer[open]')`), 8000);

  console.log('\nThe signs of the programs');
  const signs = () => [...sh(`cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER`).matchAll(/org\.avilalabs\.allodialsuite\/(\S+)/g)].map((m) => m[1]);
  check('only Drive has one at first', signs().length === 1, signs());
  await js(`document.querySelector('dialog.viewer')?.leave(true)`);
  await js(`go('computers')`);
  await sleep(500);
  await js(`[...document.querySelectorAll('.signs button')].find((b) => /Calendar/.test(b.textContent)).click()`);
  await sleep(1500);
  check('one more after it is turned on', signs().some((s) => /Calendar/.test(s)), signs());
  sh(`am start -W -n ${APP}/.sign.Calendar -a android.intent.action.MAIN -c android.intent.category.LAUNCHER`);
  await until('and it opens there', () => js(`document.querySelector('.viewer[open]')?.file && S.files.get(document.querySelector('.viewer[open]').file).type === 'calendar'`));

  console.log('\nThe network');
  await js(`(async () => { for (const u of ['https://example.com/x', 'http://10.0.2.2:80/x', 'https://1.1.1.1/x']) { await fetch(u, { mode: 'no-cors' }).catch(() => {}); new Image().src = u; } try { new WebSocket('wss://1.1.1.1/x'); } catch {} })()`);
  await sleep(2000);
  check('nothing at all left the app', left() === 0, left());
  const nets = () => Object.fromEntries(sh(`for p in $(pgrep -f ${APP}); do echo $(cat /proc/$p/cmdline | tr '\\0' ' ') $(grep Groups /proc/$p/status); done`).split('\n').filter((l) => l.startsWith(APP)).map((l) => [l.split(' ')[0], / 3003( |$)/.test(l)]));
  const line = await worker(`(async () => { const b = new Uint8Array(26); b[0] = 1; b.set([3, 225], 17); b.set(new TextEncoder().encode('1.1.1.1'), 19); const r = new Uint8Array(await (await fetch('/mail', { method: 'POST', body: b })).arrayBuffer()); return new TextDecoder().decode(r); })()`);
  check('only what carries Mail may use the network at all', JSON.stringify(nets()) === JSON.stringify({ [APP]: false, [`${APP}:line`]: true }), nets());
  check('and it does try to reach a server for mail', left() > 0 && /doesn.t answer|isn.t responding|Can.t reach|can.t reach/.test(line), [left(), line]);
  check('the page can\'t make a connection that Android doesn\'t show', await js(`typeof RTCPeerConnection + typeof webkitRTCPeerConnection + typeof WebTransport`) === 'undefinedundefinedundefined');

  console.log('\nWhat is stored');
  await js(`addReal([new File([${JSON.stringify('Halfmoonbay is in every line of a large file\n')}.repeat(1e6)], 'large.txt')])`);
  await until('a large file is written', () => js(`${file('large.txt')}?.sync.state === 'safe'`), 40000);
  await fresh('it starts again with it');
  sh('sync');
  const store = `/data/data/${APP}`;
  for (const [what, words] of [['no words of the document', SECRET], ['no words of the key', 'abandon abandon'], ['no names of files', 'Untitled.aldoc'], ['none of the shared text', 'some shared words'], ['nothing of a large file', 'Halfmoonbay']]) {
    const wide = [...words].map((c) => c + '\\x00').join('');
    const hits = sh(`grep -rlaF '${words}' ${store}; grep -rlaP '${wide}' ${store} 2>/dev/null; true`).trim();
    check(what, !hits, hits);
  }
  check('the files of the key are only for the app', /^-rw-------/.test(sh(`ls -l ${store}/no_backup/lock`)), sh(`ls -l ${store}/no_backup`));
  sh('bmgr enable true');
  const bmgr = sh(`bmgr backupnow ${APP}`);
  check('Android refuses to back it up', /not allowed|not eligible/i.test(bmgr), bmgr);
  try { execFileSync(join(SDK, 'platform-tools/adb'), ['-s', serial, 'backup', '-f', join(dir, 'b.ab'), '-noapk', APP], { timeout: 4000, stdio: 'ignore' }); } catch {}
  await press('adb backup asks first', /back up my data/i);
  await sleep(500);
  let size = 0; try { size = readFileSync(join(dir, 'b.ab')).length; } catch {}
  check('and gives nothing', size < 1024, size);
  const log = sh('logcat -d -b crash');
  check('nothing crashed', !log.includes(APP), log.slice(0, 400));
} catch (e) { bad++; console.log('STOPPED', e.stack); }
check('the page had no errors', !errors.filter((e) => !/example\.com|10\.0\.2\.2|1\.1\.1\.1/.test(e)).length, errors);
page?.ws.close();
rmSync(dir, { recursive: true });
countTaps();
console.log(bad ? `\n${bad} bad` : '\nall fine');
process.exit(bad ? 1 : 0);
