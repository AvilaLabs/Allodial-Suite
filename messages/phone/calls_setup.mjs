// What try_calls.mjs and try_sleep.mjs have in common: an emulator with the app in it, a host, and a program and a browser as the other person.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { begin as start } from './begin.mjs';

export const [serial, apk, program, browser, shots] = process.argv.slice(2), APP = 'org.avilalabs.allodialmessages';
const SDK = process.env.ANDROID_SDK || join(process.env.HOME, 'Android/Sdk');
if (!/^emulator-\d+$/.test(serial || '') || !browser) { console.log(`node ${process.argv[1]} emulator-5554 messages.apk allodial-messages brave-browser [FOLDER]`); process.exit(2); }
export const raw = (...a) => execFileSync(join(SDK, 'platform-tools/adb'), ['-s', serial, ...a], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
export const adb = (...a) => { try { return raw(...a).toString(); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; } };
export const sh = (s) => adb('shell', s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The app's own folder, and a file in it that belongs to the app. */
export const HERE = `/data/data/${APP}`;
export const put = (path, text) => { sh(`echo '${text}' > ${path}; chown $(stat -c %u:%g ${HERE}) ${path}; restorecon ${path}`); };
const dir = mkdtempSync(join(tmpdir(), 'calls-'));
let bad = 0;
export const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + JSON.stringify(extra).slice(0, 600)}`); return ok; };
export async function until(what, f, ms = 25000) {
  const t = Date.now();
  let v, e;
  do { try { e = null; v = await f(); } catch (x) { v = null; e = x.message; } if (v) break; await sleep(150); } while (Date.now() - t < ms);
  check(`${what} (${Date.now() - t} ms)`, !!v, e || v);
  return v;
}

/** The keys of the app's own keyboard, as they were seen the last time. They are no part of the pages. */
let board = [];
export function screen() {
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
export const find = (words, all = screen()) => all.find((n) => typeof words === 'string' ? n.says === words : words.test(n.says));
export const touch = (n) => sh(`input tap ${(n.left + n.right) >> 1} ${(n.top + n.low) >> 1}`);
export async function press(words, rest = 700, last = false) {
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
export async function type(s) {
  for (let at = 0; at < s.length; at += 16) {
    sh(`input text '${s.slice(at, at + 16)}'`);
    const so = s.slice(0, at + 16);
    for (const t = Date.now(); Date.now() - t < 12000 && !screen().some((n) => n.says.includes(so));) await sleep(200);
  }
}
export const noKeys = async () => { screen(); if (board.length > 20 || /mInputShown=true/.test(sh('dumpsys input_method'))) { sh('input keyevent BACK'); await sleep(900); } };
export const picture = async (name) => { if (shots) { await sleep(300); writeFileSync(join(shots, `${name}.png`), raw('exec-out', 'screencap', '-p')); } };

const ours = [];
function run(...a) { const p = spawn(program, a, { stdio: ['pipe', 'pipe', 'inherit'] }); ours.push(p); return p; }
let server = null;
/** Ends the host, and starts it again after some time. */
export async function hostAgain(ms) { server.kill('SIGKILL'); await sleep(ms); await host('127.0.0.1'); }
/** Starts the host and gives its code, which has the address in it. */
async function host(address) {
  let told = '';
  const p = server = run('host', join(dir, 'host'), '7640', address, '127.0.0.1');
  p.stdout.on('data', (d) => { told += d; });
  return [p, await until(`the host tells its code for ${address}`, () => /^\s*(allohost1\S+)\s*$/m.exec(told)?.[1])];
}
let ben, code = '', rest = '', answer = null, begun = false;
/** What the page in the browser said last about the call. */
export let seen = null;
/** What the program or the page say after each call about how even the pictures were. */
export const told = [];
export function say(line) {
  return new Promise((ok, no) => {
    const late = setTimeout(() => { answer = null; no(new Error(`no answer to ${line}`)); }, 20000);
    answer = (s) => { clearTimeout(late); answer = null; if (s.startsWith('!')) no(new Error(s)); else ok(s); };
    ben.stdin.write(`${line}\n`);
  });
}
export const state = async () => JSON.parse(await say('state'));
let open = null, how = '', opened = 0;
/** The browser with the page. `to` is "answer" or "call1". */
export async function page(link, to) {
  if (how === to) return;
  if (open) { const p = open; try { process.kill(-p.pid, 'SIGKILL'); } catch { /* it has ended */ } await sleep(1000); }
  seen = null; open = null; how = to;
  open = to && browse(link, to);
  if (to) await sleep(6000);
}
const more = [];
function browse(link, to) {
  // Each time with a folder of its own. A browser that still runs with the same one would only open a second tab.
  return spawn(browser, ['--headless=new', `--user-data-dir=${join(dir, `browser${++opened}`)}`, '--no-first-run', '--disable-sync', '--disable-background-networking', '--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800', `${link}:${to}`], { detached: true, stdio: 'ignore' });
}

let over = {};
export const last = async () => {
  const s = JSON.parse(await say('call-state|0|0'));
  if (s.state === 'over') over = s;
  return s;
};
export const inCall = async (what) => (await last()).state === what;
/** To the conversation. The list has the last call in it, with the same words as the buttons. */
export const talk = async () => { sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1200); if (!inTalk()) await press('Ben', 1500, true); };
/** The conversation has the two buttons for a call at its top. */
export const inTalk = () => screen().some((n) => n.says === 'Video call' && n.top < 200);
/** Whether the call is a small window in the corner of other apps. */
export const isSmall = () => /mWindowingMode=pinned|windowingMode=2|mode=pinned/.test(sh('dumpsys activity activities | grep -A12 CallPage'));
export const on = async () => ['calling', 'rings', 'incoming', 'talking'].includes((await last()).state);
let shown = '';
export const none = async () => {
  await last();
  const ok = await until('there is no call left', async () => !(await on()) && !/CallPage/.test(sh('dumpsys activity activities | grep ResumedActivity')));
  steps();
  return ok;
};
/** When the pictures gave way or came back, and why, as both sides wrote it down. */
export function steps() {
  for (const l of over.steps || []) console.log(`     Ben, ${l}`);
  over = {};
  let g = [];
  try { g = JSON.parse(sh(`cat /data/data/${APP}/no_backup/gauge.json`)); } catch { /* no call yet that was long enough */ }
  const id = JSON.stringify([g[0]?.at, g[0]?.steps]);
  if (g[0] && id !== shown) for (const l of g[0].steps || []) console.log(`     the app, ${l}`);
  shown = id;
}

/** The clock of the phone, in seconds. */
export const clock = () => Number(sh('date +%s'));
/** At which steps the app was between two moments of its last call, by its own account of that call. Nothing if it has none. */
export function stepsIn(from, to) {
  let g;
  try { [g] = JSON.parse(sh(`cat /data/data/${APP}/no_backup/gauge.json`)); } catch { /* there was no call that was long enough */ }
  if (!g?.steps || g.at > from) return [];
  let step = 0;
  const at = [];
  for (const [, s, next] of g.steps.map((l) => /^([\d.]+) s: step \d to (\d)/.exec(l)).filter(Boolean)) at.push([Number(s), Number(next)]);
  const all = new Set();
  for (const [s, next] of at) { if (s > to - g.at) break; if (s > from - g.at) all.add(step); step = next; }
  return [...all.add(step)];
}

/** A host, somebody on this computer, and the app from its first start until the two are connected. Without `allowed`, Android still has to be asked. */
export async function begin(allowed = ['CAMERA', 'RECORD_AUDIO', 'POST_NOTIFICATIONS']) {
  if (shots) mkdirSync(shots, { recursive: true });
  const [first, theirs] = await host('10.0.2.2');
  first.kill(); await sleep(500);
  [, code] = await host('127.0.0.1');
  ben = run('person', join(dir, 'ben'), code, '2', 'Ben', '1');
  ben.stdout.on('data', (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) {
      if (l.startsWith('result ')) seen = JSON.parse(l.slice(7));
      else if (/^(echo|page): /.test(l)) told.push(l);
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
  sh('input keyevent WAKEUP; wm dismiss-keyguard; cmd statusbar collapse; wm size 540x1200; wm density 210; settings put global hide_error_dialogs 1; settings put secure show_ime_with_hard_keyboard 1; settings put system accelerometer_rotation 0; settings put system user_rotation 0; cmd uimode night no; logcat -G 8M; logcat -c');
  for (const p of allowed) sh(`pm grant ${APP} android.permission.${p}`);

  // Reading the screen takes longer here than the buttons of a call stay, so they stay longer.
  sh('settings put secure accessibility_interactive_ui_timeout_ms 60000');
  console.log('\nThe first start');
  sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500);
  await start({ press, type, noKeys, screen, touch, sleep, sees: (what, t) => until(what, () => find(t)), picture }, theirs, 'Ann');
  await meets('Ben', say);
}

/** The app takes an invitation of somebody. */
async function meets(name, says) {
  await says('invite|Ann');
  const all = async () => JSON.parse(await says('state')).contacts, { letters } = (await all()).pop();
  await press('Add someone'); await press('I have an invitation');
  await press('Their name'); await type(name); await noKeys();
  await press('Invitation code'); await type(letters); await noKeys();
  await press('Add', 1500);
  await until(`${name} is connected`, async () => (await all())[0].standing === 'connected');
}

/** One more person whom the app knows. It gives what `say` is for the first one, and `page` opens a page of theirs. */
export async function another(name, words) {
  const p = run('person', join(dir, name.toLowerCase()), code, words, name, '1');
  let rest = '', begun = false, answer = null;
  p.stdout.on('data', (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) {
      if (l.startsWith('open-old')) begun = true;
      else if (begun && l && !/^(result|echo:|page:) /.test(l)) answer?.(l);
    }
  });
  const says = (line) => new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error(`no answer to ${line}`)), 20000);
    answer = (s) => { clearTimeout(late); answer = null; if (s.startsWith('!')) no(new Error(s)); else ok(s); };
    p.stdin.write(`${line}\n`);
  });
  await until(`${name} is there`, () => begun);
  await sleep(500);
  sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500);
  while (!find('Add someone')) { sh('input keyevent BACK'); await sleep(1200); }
  await meets(name, says);
  // Somebody who sends nothing at all is gone for the app after 20 seconds.
  says.page = async (port, to) => { more.push(browse(/http:\S+/.exec(await says(`calls|${port}`))[0], to)); await sleep(6000); };
  return says;
}

/** Leaves everything as it was, and says how it went. */
export async function end() {
  await page('', '');
  // Android writes it down when a thread had to wait for another one. A second is a lot, and the page of a call waits for the same thread.
  const pids = new Set([...sh('logcat -d -v brief -s ActivityManager:I').matchAll(new RegExp(`Start proc (\\d+):${APP}/`, 'g'))].map((m) => m[1]));
  const waits = sh('logcat -d -v brief').split('\n').filter((l) => /Long monitor contention/.test(l) && [...pids].some((p) => l.includes(`(${p.padStart(5)})`)) && l.includes(APP.slice(4)) && / for \d+(\.\d+)?s\s*$/.test(l));
  check('no part of the app waited for another one for a second', !waits.length, waits.map((l) => l.slice(l.indexOf(' at '))));
  for (const p of more) try { process.kill(-p.pid, 'SIGKILL'); } catch { /* it has ended */ }
  sh('settings delete secure accessibility_interactive_ui_timeout_ms; wm size reset; wm density reset; settings put system font_scale 1.0; settings put system user_rotation 0; cmd uimode night no');
  for (const p of ours.reverse()) p.kill();
  await sleep(1000);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  console.log(bad ? `\n${bad} went wrong` : '\nAll went well');
  process.exit(bad ? 1 : 0);
}
