// Calls between the app in an emulator and a browser without a window on this computer. The app there is deleted first.
//
//   node messages/phone/try_calls.mjs emulator-5554 messages.apk allodial-messages brave-browser [FOLDER]
//
// The second file is the build for the emulator, the third the program from messages/run. With a folder it puts pictures of the pages there. The
// browser makes its sound and pictures itself, with the time written into them, and the emulator has a camera that is made up too. It uses the
// ports 7640 (host) and 7642 (page) of 127.0.0.1. The emulator gets to the first one, over UDP as well, as 10.0.2.2.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

function screen() {
  sh('rm -f /data/local/tmp/seen.xml; uiautomator dump /data/local/tmp/seen.xml');
  const words = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return [...sh('cat /data/local/tmp/seen.xml').matchAll(/<node (?:"[^"]*"|'[^']*'|[^'">])*>/g)].map(([n]) => {
    const at = (k) => { const m = new RegExp(` ${k}=(?:"([^"]*)"|'([^']*)')`).exec(n); return words(m?.[1] ?? m?.[2] ?? ''); };
    const [a, b, c, d] = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(n).slice(1).map(Number);
    return { says: at('text') || at('content-desc'), left: a, top: b, right: c, low: d };
  }).filter((n) => n.says && n.right > n.left && n.low > n.top);
}
const find = (words, all = screen()) => all.find((n) => typeof words === 'string' ? n.says === words : words.test(n.says));
const touch = (n) => sh(`input tap ${(n.left + n.right) >> 1} ${(n.top + n.low) >> 1}`);
async function press(words, rest = 700, last = false) {
  const t = Date.now();
  let n;
  while (!(n = last ? screen().filter((x) => x.says === words).pop() : find(words)) && Date.now() - t < 20000) await sleep(200);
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
const noKeys = async () => { if (/mInputShown=true/.test(sh('dumpsys input_method'))) { sh('input keyevent BACK'); await sleep(900); } };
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
let open = null;
/** The browser with the page. `how` is "answer" or "call1". */
async function page(link, how) {
  if (open) { try { process.kill(-open.pid, 'SIGTERM'); } catch { /* it has ended */ } await sleep(1500); }
  seen = null;
  open = how && spawn(browser, ['--headless=new', `--user-data-dir=${join(dir, 'browser')}`, '--no-first-run', '--disable-sync', '--disable-background-networking', '--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800', `${link}:${how}`], { detached: true, stdio: 'ignore' });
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
  sh('settings put secure show_ime_with_hard_keyboard 1; settings put system accelerometer_rotation 0; settings put system user_rotation 0; cmd uimode night no; logcat -c');
  for (const p of ['CAMERA', 'RECORD_AUDIO', 'POST_NOTIFICATIONS']) sh(`pm grant ${APP} android.permission.${p}`);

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

  console.log('\nThe app calls with video');
  await page(link, 'answer'); await sleep(2500);
  await press('Video call', 100);
  await until('the browser gets pictures', () => seen?.pictures.length > 5, 40000);
  await sleep(4000);
  await picture('1-talk');
  const before = seen.pictures.length, t = Date.now();
  await sleep(8000);
  check('at more than ten a second', (seen.pictures.length - before) / (Date.now() - t) * 1000 > 10, seen.numbers);
  console.log(`     ${((seen.pictures.length - before) / (Date.now() - t) * 1000).toFixed(1)} pictures a second of ${seen.lines} lines there, ${JSON.stringify(seen.numbers)}`);
  sh('input tap 540 900'); await sleep(500);
  await picture('2-talk-keys');
  sh('settings put system user_rotation 1'); await sleep(2500); await picture('3-wide');
  sh('settings put system user_rotation 0'); await sleep(2000);
  sh('input keyevent HOME'); await sleep(2000); await picture('4-small');
  const small = seen.pictures.length; await sleep(2000);
  check('it goes on in the small window', seen.pictures.length > small + 10, seen.pictures.length - small);
  sh(`am start -n ${APP}/.CallPage`); await sleep(1500);
  sh('input tap 540 900'); await press('Hang up', 1500);
  await until('the other one knows that it is over', async () => !(await say('call-state|0|0')).includes('"talking"'));
  await picture('5-after');

  console.log('\nThe browser calls a locked phone');
  await page(link, ''); sh('input keyevent HOME; input keyevent SLEEP'); await sleep(2500);
  await page(link, 'call1');
  await until('the screen goes on', () => /mWakefulness=Awake/.test(sh('dumpsys power')), 30000);
  await sleep(1200); await picture('6-rings');
  check('it rings on it', !!find('Answer'), screen().map((n) => n.says));
  await press('Answer', 1500);
  await until('they talk', () => seen?.pictures.length > 5, 30000);
  await sleep(2500); await picture('7-answered');
  sh('input tap 540 900'); await press('Hang up', 1500);

  console.log('\nDeclining, and nobody there');
  sh('input keyevent WAKEUP; wm dismiss-keyguard'); await page(link, 'call1');
  await until('it rings', () => find('Decline'), 30000);
  await picture('8-rings-open');
  await press('Decline', 1500);
  await until('the caller is told', async () => /declined|"state":""|^\{"version":\d+\}$/.test(await say('call-state|0|0')));
  await page(link, ''); await page(link, 'call1');
  await until('it rings again', () => find('Decline'), 30000);
  await page(link, ''); await say('call-end').catch(() => {});
  await sleep(2500);
  sh('cmd statusbar expand-notifications'); await sleep(1200);
  check('a missed call is shown', !!find(/Missed/), screen().map((n) => n.says));
  await picture('9-missed'); sh('cmd statusbar collapse');
  sh('cmd uimode night yes'); await sleep(500);
  sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500);
  await press(/^Ben/, 1500); await picture('10-conversation');
  sh('cmd uimode night no');
  const crash = sh('logcat -d -b crash');
  check('nothing crashed', !crash.includes(APP), crash.slice(0, 2000));
} catch (e) {
  check('it got to the end', false, e.stack);
  await picture('error');
} finally {
  await page('', '');
  for (const p of ours.reverse()) p.kill();
  await sleep(1000);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
console.log(bad ? `\n${bad} went wrong` : '\nAll went well');
process.exit(bad ? 1 : 0);
