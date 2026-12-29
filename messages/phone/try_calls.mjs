// Calls between the app in an emulator and a browser without a window on this computer. The app there is deleted first.
//
//   node messages/phone/try_calls.mjs emulator-5554 messages.apk allodial-messages brave-browser [FOLDER]
//
// The second file is the build for the emulator, the third the program from messages/run. With a folder it puts pictures of the pages there. The
// browser makes its sound and pictures itself, with the time written into them, and the emulator has a camera that is made up too. It uses the
// ports 7640 (host) and 7642 (page) of 127.0.0.1. The emulator gets to the first one, over UDP as well, as 10.0.2.2.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [serial, apk, program, browser, shots] = process.argv.slice(2), APP = 'org.avilalabs.allodialmessages';
const SDK = process.env.ANDROID_SDK || join(process.env.HOME, 'Android/Sdk');
if (!/^emulator-\d+$/.test(serial || '') || !browser) { console.log('node messages/phone/try_calls.mjs emulator-5554 messages.apk allodial-messages brave-browser [FOLDER]'); process.exit(2); }
const raw = (...a) => execFileSync(join(SDK, 'platform-tools/adb'), ['-s', serial, ...a], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const adb = (...a) => { try { return raw(...a).toString(); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; } };
const sh = (s) => adb('shell', s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'calls-'));
let bad = 0;
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + JSON.stringify(extra).slice(0, 600)}`); return ok; };
async function until(what, f, ms = 25000) {
  const t = Date.now();
  let v, e;
  do { try { e = null; v = await f(); } catch (x) { v = null; e = x.message; } if (v) break; await sleep(150); } while (Date.now() - t < ms);
  check(`${what} (${Date.now() - t} ms)`, !!v, e || v);
  return v;
}

/** The keys of the app's own keyboard, as they were seen the last time. They are no part of the pages. */
let board = [];
function screen() {
  const all = everything();
  board = all.filter((n) => n.key);
  return all.filter((n) => !n.key);
}
function everything() {
  sh('rm -f /data/local/tmp/seen.xml; uiautomator dump /data/local/tmp/seen.xml');
  const words = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return [...sh('cat /data/local/tmp/seen.xml').matchAll(/<node (?:"[^"]*"|'[^']*'|[^'">])*>/g)].map(([n]) => {
    const at = (k) => { const m = new RegExp(` ${k}=(?:"([^"]*)"|'([^']*)')`).exec(n); return words(m?.[1] ?? m?.[2] ?? ''); };
    const [a, b, c, d] = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(n).slice(1).map(Number);
    return { key: at('class').endsWith('Keyboard$Key'), says: at('text') || at('content-desc'), left: a, top: b, right: c, low: d };
  }).filter((n) => n.says && n.right > n.left && n.low > n.top);
}
const find = (words, all = screen()) => all.find((n) => typeof words === 'string' ? n.says === words : words.test(n.says));
const touch = (n) => sh(`input tap ${(n.left + n.right) >> 1} ${(n.top + n.low) >> 1}`);
async function press(words, rest = 700, last = false) {
  const t = Date.now();
  let n;
  while (!(n = last ? screen().filter((x) => x.says === words).pop() : find(words)) && Date.now() - t < 40000) {
    // A slow emulator complains about its own parts.
    const slow = find(/isn't responding/) && find('Wait');
    if (slow) touch(slow);
    await sleep(200);
  }
  if (!n) { check(`there is ${words}`, false, screen().map((x) => x.says).join(' / ')); return; }
  touch(n);
  await sleep(rest);
}
async function type(s) {
  for (let at = 0; at < s.length; at += 16) {
    sh(`input text '${s.slice(at, at + 16)}'`);
    const so = s.slice(0, at + 16);
    for (const t = Date.now(); Date.now() - t < 12000 && !screen().some((n) => n.says.includes(so));) await sleep(200);
  }
}
const noKeys = async () => { screen(); if (board.length > 20 || /mInputShown=true/.test(sh('dumpsys input_method'))) { sh('input keyevent BACK'); await sleep(900); } };
const picture = async (name) => { if (shots) { await sleep(300); writeFileSync(join(shots, `${name}.png`), raw('exec-out', 'screencap', '-p')); } };

const ours = [];
function run(...a) { const p = spawn(program, a, { stdio: ['pipe', 'pipe', 'inherit'] }); ours.push(p); return p; }
/** Starts the host and gives its code, which has the address in it. */
async function host(address) {
  let told = '';
  const p = run('host', join(dir, 'host'), '7640', address, '127.0.0.1');
  p.stdout.on('data', (d) => { told += d; });
  return [p, await until(`the host tells its code for ${address}`, () => /^\s*(allohost1\S+)\s*$/m.exec(told)?.[1])];
}
let ben, rest = '', answer = null, begun = false, seen = null;
function say(line) {
  return new Promise((ok, no) => {
    const late = setTimeout(() => { answer = null; no(new Error(`no answer to ${line}`)); }, 20000);
    answer = (s) => { clearTimeout(late); answer = null; if (s.startsWith('!')) no(new Error(s)); else ok(s); };
    ben.stdin.write(`${line}\n`);
  });
}
const state = async () => JSON.parse(await say('state'));
let open = null, how = '', opened = 0;
/** The browser with the page. `to` is "answer" or "call1". */
async function page(link, to) {
  if (how === to) return;
  if (open) { const p = open; try { process.kill(-p.pid, 'SIGKILL'); } catch { /* it has ended */ } await sleep(1000); }
  seen = null; open = null; how = to;
  // Each time with a folder of its own. A browser that still runs with the same one would only open a second tab.
  open = to && spawn(browser, ['--headless=new', `--user-data-dir=${join(dir, `browser${++opened}`)}`, '--no-first-run', '--disable-sync', '--disable-background-networking', '--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800', `${link}:${to}`], { detached: true, stdio: 'ignore' });
  if (to === 'answer') await sleep(6000);
}

try {
  if (shots) mkdirSync(shots, { recursive: true });
  const [first, theirs] = await host('10.0.2.2');
  first.kill(); await sleep(500);
  const [, code] = await host('127.0.0.1');
  ben = run('person', join(dir, 'ben'), code, '2', 'Ben', '1');
  ben.stdout.on('data', (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) {
      if (l.startsWith('result ')) seen = JSON.parse(l.slice(7));
      else if (l.startsWith('open-old')) begun = true;
      else if (begun && l) answer?.(l);
    }
  });
  await until('the other one is there', () => begun);
  await sleep(500);

  adb('root'); await sleep(1500); adb('wait-for-device');
  sh(`pm uninstall ${APP}`);
  check('it installs', /Success/.test(adb('install', apk)));
  // A quarter of the points, since an emulator draws all of them with the processor.
  sh('input keyevent WAKEUP; wm dismiss-keyguard; wm size 540x1200; wm density 210; settings put global hide_error_dialogs 1; settings put secure show_ime_with_hard_keyboard 1; settings put system accelerometer_rotation 0; settings put system user_rotation 0; cmd uimode night no; logcat -c');
  for (const p of ['CAMERA', 'RECORD_AUDIO', 'POST_NOTIFICATIONS']) sh(`pm grant ${APP} android.permission.${p}`);

  // Reading the screen takes longer here than the buttons of a call stay, so they stay longer.
  sh('settings put secure accessibility_interactive_ui_timeout_ms 60000');
  console.log('\nThe first start');
  sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500);
  await press('Paste a code'); await press(/^allo/); await type(theirs); await press('Use it', 1200);
  await press('Create a key', 1500);
  await until('it shows the words', () => find('I wrote them down'));
  const mine = screen().map((n) => /^Word (\d+), (\S+)$/.exec(n.says)).filter(Boolean).map((m) => m[2]);
  await press('I wrote them down', 1500);
  const asked = screen().map((n) => /^Word (\d+)\b/.exec(n.says)).filter(Boolean).map((m) => mine[m[1] - 1]);
  const keys = screen().filter((n) => /^[a-z]$/.test(n.says));
  for (const w of asked) {
    for (const l of w.slice(0, 4)) { const k = keys.find((n) => n.says === l); if (k) touch(k); }
    await sleep(300);
    await press(w, 500, true);
  }
  await press('Your name', 700, true); await type('Ann'); await noKeys();
  await press('Begin', 2500);
  await say('invite|Ann');
  const { letters } = (await state()).contacts.pop();
  await press('Add someone'); await press('I got an invitation');
  await press('Name'); await type('Ben'); await noKeys();
  await press('Letters of the invitation'); await type(letters); await noKeys();
  await press('Add', 1500);
  await until('they are connected', async () => (await state()).contacts[0].standing === 'connected');
  const link = /http:\S+/.exec(await say('calls|7642'))[0];

  const last = async () => JSON.parse(await say('call-state|0|0'));
  const inCall = async (what) => (await last()).state === what;
  /** The buttons of a call go away after a while, and a tap brings them back. */
  const shows = async (words) => {
    let n;
    for (let i = 0; i < 8 && !(n = find(words)); i++) { sh('input tap 270 560'); await sleep(500); }
    return n || check(`there is ${words}`, false, screen().map((x) => x.says));
  };
  /** Presses one of them until it has worked, since it may go away just before the tap. */
  const does = async (what, words, f) => {
    await until(what, async () => { const n = await shows(words); if (n) touch(n); await sleep(700); return f(); }, 40000);
  };
  const hangs = () => does('the other one knows that it is over', 'Hang up', async () => !(await inCall('talking')) && !(await inCall('incoming')));
  /** To the conversation. The list has the last call in it, with the same words as the buttons. */
  const talk = async () => { sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1200); if (!find('Check who it is')) await press('Ben', 1500, true); };
  const dial = async (what) => {
    await talk();
    const n = screen().find((x) => x.says === what && x.top < 200);
    if (n) touch(n); else check(`there is ${what}`, false, screen().map((x) => x.says));
  };
  const on = async () => ['calling', 'rings', 'incoming', 'talking'].includes((await last()).state);
  const none = () => until('there is no call left', async () => !(await on()) && !/CallPage/.test(sh('dumpsys activity activities | grep ResumedActivity')));
  const measure = async (what, ms = 10000) => {
    const a = seen, t = Date.now();
    await sleep(ms);
    const b = seen, s = (Date.now() - t) / 1000, n = (k) => b.numbers[k] - a.numbers[k];
    const r = { pictures: (b.pictures.length - a.pictures.length) / s, lines: b.lines, heard: n('voice_heard') / s, made: n('voice_made') / Math.max(1, n('voice_played')) };
    console.log(`     ${what}: ${r.pictures.toFixed(1)} pictures a second of ${r.lines} lines, ${r.heard.toFixed(1)} packets with voice a second, ${(r.made * 100).toFixed(1)} % of it made up, `
      + `${b.numbers.rate / 1000 | 0} kbit/s, load ${readFileSync('/proc/loadavg', 'utf8').split(' ')[0]} here and ${sh('cat /proc/loadavg').split(' ')[0]} there`);
    return r;
  };

  console.log('\nThe app calls');
  await page(link, 'answer');
  await dial('Call');
  await until('they talk', () => inCall('talking'));
  await sleep(3000); await picture('01-voice');
  await until('the browser hears', () => seen?.numbers.voice_heard > 100, 40000);
  check('the voice arrives', (await measure('voice')).heard > 40);
  await hangs(); await picture('02-over'); await none();

  console.log('\nThe app calls with video');
  await talk(); await picture('03-conversation');
  await dial('Video call');
  await until('the browser gets pictures', () => seen?.pictures.length > 5, 40000);
  await sleep(3000); await picture('04-video');
  check('the picture moves', (await measure('video')).pictures > 3);
  await shows('Hang up'); await picture('05-video-keys');
  sh('settings put system user_rotation 1'); await sleep(4000); await picture('06-wide');
  sh('input tap 600 270'); await sleep(700); await picture('07-wide-keys');
  sh('settings put system user_rotation 0'); await sleep(3000);
  sh('input keyevent HOME');
  await until('it is a small window', () => /mWindowingMode=pinned|windowingMode=2|mode=pinned/.test(sh('dumpsys activity activities | grep -A12 CallPage')), 15000);
  await sleep(2500); await picture('08-small');
  check('it goes on in the small window', (await measure('small window', 5000)).heard > 25);
  sh(`am start -n ${APP}/.CallPage`); await sleep(2500);
  await picture('09-back');
  await does('the other one sees that the camera is off', 'Turn the camera off', async () => !(await last()).their_picture);
  await sleep(500); await picture('09b-camera-off');
  await say('call-end'); await sleep(700); await picture('10-they-hung-up');
  // The page says so for two seconds, and reading the screen takes longer here. The picture shows it.
  await none();

  console.log('\nThe other one calls');
  await page(link, '');
  // Without this it only rings while the app is open.
  sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1200); if (find('Check who it is')) { sh('input keyevent BACK'); await sleep(1200); }
  await press('Get messages and calls while the app is closed?', 1500); await press('Right away', 2000);
  sh('input keyevent HOME; input keyevent SLEEP'); await sleep(2500);
  await say('call-start|1|1');
  await until('the screen goes on', () => /mWakefulness=Awake/.test(sh('dumpsys power')), 30000);
  await sleep(2500); await picture('11-rings-locked');
  check('it rings on the locked phone', !!find('Answer'), screen().map((n) => n.says));
  await press('Answer', 100);
  await until('they talk', () => inCall('talking'));
  await sleep(2500); await picture('12-answered');
  await say('call-end'); await none();
  sh('input keyevent WAKEUP; wm dismiss-keyguard'); await sleep(1000);
  await talk(); await say('call-start|1|0');
  await until('it rings in the open app', () => find('Decline'), 15000); await picture('13-rings-open');
  await press('Decline', 100);
  await until('the caller is told', async () => (await last()).why === 'declined');
  await none();
  sh('input keyevent HOME'); await sleep(800); await say('call-start|1|1'); await sleep(2500); await picture('14-rings-elsewhere');
  await say('call-end'); await sleep(2500);
  sh('cmd statusbar expand-notifications'); await sleep(1500);
  { const all = screen(); check('a missed call is shown, once', !!find(/Missed/, all) && !find('New message', all), all.map((n) => n.says)); }
  await picture('15-missed'); sh('cmd statusbar collapse'); await none();

  console.log('\nNobody answers, and somebody is slow');
  // The page is closed, so it only rings there.
  await dial('Call'); await sleep(100);
  await until('it says that it rings', () => find('Ringing'), 8000); await picture('16-ringing');
  await hangs(); await none();

  for (const [name, on, end] of [['dark', 'cmd uimode night yes', 'cmd uimode night no'], ['large', 'settings put system font_scale 2.0; wm density 280', 'settings put system font_scale 1.0; wm density 210']]) {
    console.log(`\nPages: ${name}`);
    sh(on); await sleep(2500); await talk(); await picture(`20-${name}-conversation`);
    await say('call-start|1|1'); await until('it rings', () => find('Answer'), 15000); await picture(`21-${name}-incoming`);
    await press(name === 'dark' ? 'Voice only' : 'Answer', 100); await until('they talk', () => inCall('talking')); await sleep(2500);
    await shows('Hang up'); await picture(`22-${name}-talking`); await hangs(); await none();
    sh(end); await sleep(2500);
  }

  console.log('\nThe app is ended during a call');
  await talk(); await say('call-start|1|0'); await press('Answer', 100); await until('they talk', () => inCall('talking'));
  await sleep(1500); sh(`kill -9 $(pidof ${APP})`);
  await until('the other one notices', async () => !(await inCall('talking')), 60000);
  await sleep(2500); await talk(); await sleep(800); await picture('30-after-the-end');
  check('no call is left in the notifications', !/category=call/.test(sh('dumpsys notification --noredact | grep -A25 "NotificationRecord.*' + APP + '"')));
  await say('call-seen').catch(() => {}); await say('call-start|1|0'); await until('it rings again', () => find('Answer'), 20000); await press('Decline', 100); await none();

  console.log('\nWithout permission');
  for (const p of ['CAMERA', 'RECORD_AUDIO']) sh(`pm revoke ${APP} android.permission.${p}; pm set-permission-flags ${APP} android.permission.${p} user-set; pm clear-permission-flags ${APP} android.permission.${p} user-fixed`);
  await sleep(1000); await dial('Call'); await sleep(1500); await picture('31-asks-microphone');
  await press(/^don.t allow$/i, 1500); await picture('32-no-microphone');
  check('there is no call', !(await on()));
  await say('call-start|1|1'); await until('it rings all the same', () => find('Answer'), 15000);
  await press('Answer', 1500); await picture('33-answer-asks'); const no = find(/^don.t allow$/i);
  if (no) { touch(no); await sleep(1500); } await picture('34-answer-no-microphone');
  await say('call-end').catch(() => {}); await none();
  sh(`pm grant ${APP} android.permission.RECORD_AUDIO`); await sleep(1000);
  // Android doesn't ask again after the second time, so it forgets the first ones.
  sh(`pm clear-permission-flags ${APP} android.permission.CAMERA user-set; pm clear-permission-flags ${APP} android.permission.CAMERA user-fixed`);
  await dial('Video call'); await sleep(1500); await picture('35-asks-camera'); await press(/^don.t allow$/i, 1500); await picture('36-no-camera');
  check('there is no call without the camera', !(await on()));

  const crash = sh('logcat -d -b crash');
  check('nothing crashed', !crash.includes(APP), crash.slice(0, 2000));
} catch (e) {
  check('it got to the end', false, e.stack);
  await picture('error');
} finally {
  await page('', '');
  sh('settings delete secure accessibility_interactive_ui_timeout_ms; wm size reset; wm density reset; settings put system font_scale 1.0; settings put system user_rotation 0; cmd uimode night no');
  for (const p of ours.reverse()) p.kill();
  await sleep(1000);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
console.log(bad ? `\n${bad} went wrong` : '\nAll went well');
process.exit(bad ? 1 : 0);
