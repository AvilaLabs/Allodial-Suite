// Goes through the app in an emulator, with a person in the terminal on the other side. The app there is deleted first.
//
//   node messages/phone/try.mjs emulator-5554 messages.apk allodial-messages [FOLDER]
//
// The second file is the build for the emulator, the third the program from messages/run. With a folder it also puts a picture of
// each page there, light and dark. With LOOKS=1 it leaves out what comes between writing and those pages, and with FIRST=1 it ends after
// the first start. It wants an emulator that `adb root` works in, and never touches anything else that is connected.
//
// Which pages can't be in a picture is only seen in the build that nobody can look into, `build.sh closed`. With that one this also looks
// if they really come out black, and if the others don't.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { begin, PART } from './begin.mjs';

const [serial, apk, program, shots] = process.argv.slice(2), APP = 'org.avilalabs.allodialmessages';
const SDK = process.env.ANDROID_SDK || join(process.env.HOME, 'Android/Sdk');
if (!/^emulator-\d+$/.test(serial || '') || !apk || !program) { console.log('node messages/phone/try.mjs emulator-5554 messages.apk allodial-messages [FOLDER]'); process.exit(2); }
const raw = (...a) => execFileSync(join(SDK, 'platform-tools/adb'), ['-s', serial, ...a], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const adb = (...a) => { try { return raw(...a).toString(); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; } };
const sh = (s) => adb('shell', s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'messages-')), PLACE = 'Quillfeather';
let bad = 0;
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + JSON.stringify(extra).slice(0, 400)}`); return ok; };
async function until(what, f, ms = 25000) {
  ms *= process.env.PATIENCE || 1;
  const t = Date.now();
  let v, e;
  do { try { e = null; v = await f(); } catch (x) { v = null; e = x.message; } if (v) break; await sleep(200); } while (Date.now() - t < ms);
  check(what, !!v, e || v);
  return v;
}

// ---- what is on the screen, the way Android tells it to somebody who can't see it

/** The keys of the app's own keyboard, as they were seen the last time. They are no part of the pages. */
let board = [];
const front = () => /topResumedActivity=.*?u0 ([^/]+)/.exec(sh('dumpsys activity activities'))?.[1];
function screen() {
  const all = everything();
  board = all.filter((n) => n.key);
  return all.filter((n) => !n.key);
}
function everything() {
  sh('rm -f /data/local/tmp/seen.xml; uiautomator dump /data/local/tmp/seen.xml');
  const words = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return [...sh('cat /data/local/tmp/seen.xml').matchAll(/<node (?:"[^"]*"|'[^']*'|[^'">])*>/g)].map(([n]) => {
    // Words with quotes in them stand between single ones.
    const at = (k) => { const m = new RegExp(` ${k}=(?:"([^"]*)"|'([^']*)')`).exec(n); return words(m?.[1] ?? m?.[2] ?? ''); };
    const [a, b, c, d] = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(n).slice(1).map(Number);
    return { key: at('class').endsWith('Keyboard$Key'), says: at('text') || at('content-desc'), app: at('package'), tap: at('clickable') === 'true', on: [at('selected'), at('checked')].includes('true'), left: a, top: b, right: c, low: d };
  }).filter((n) => n.says && n.right > n.left && n.low > n.top);
}
const find = (words, all = screen()) => all.find((n) => typeof words === 'string' ? n.says === words : words.test(n.says));
const sees = (what, words, ms) => until(what, () => find(words), ms);
const away = async (what, words) => { await sleep(500); check(what, !find(words), screen().map((x) => x.says).join(' / ')); };
const touch = (n) => sh(`input tap ${(n.left + n.right) >> 1} ${(n.top + n.low) >> 1}`);
const taps = new Map(); // each button, how often it was pressed and how often that took another tap
const tapped = (b, more) => { const t = taps.get(b) || [0, 0]; taps.set(b, [t[0] + 1, t[1] + (more > 0)]); if (more) console.log(`     tapped ${more + 1} times: ${b}`); };
/** A lost tap happens to any button. One that never works at the first tap has something wrong with it. */
function countTaps() {
  const again = [...taps].filter(([, t]) => t[1]);
  console.log(`     ${again.reduce((n, [, t]) => n + t[1], 0)} of ${[...taps.values()].reduce((n, t) => n + t[0], 0)} presses took another tap${again.length ? `: ${again.map(([b, t]) => `${b} (${t[1]} of ${t[0]})`).join(', ')}` : ''}`);
  for (const [b, t] of again) if (t[0] > 1 && t[0] === t[1]) check(`${b} works at the first tap`, false, t);
}
async function press(words, rest = 700, last = false) {
  const t = Date.now();
  let n;
  while (!(n = last ? screen().filter((x) => x.says === words).pop() : find(words)) && Date.now() - t < 20000 * (process.env.PATIENCE || 1)) await sleep(200);
  if (!n) { check(`there is ${words}`, false, screen().map((x) => x.says).join(' / ')); return; }
  // On a busy computer the finger comes up so late that Android takes it for a long press. Then it taps again, as anybody would.
  const seen = () => JSON.stringify(screen().map((x) => [x.says, x.left, x.top, x.on]));
  let i = 0;
  // What is chosen already stays as it is, such as the photos when the panel opens.
  for (const was = process.env.PATIENCE && !n.on && seen(); ; i++) { touch(n); await sleep(rest); if (!was || i > 2 || seen() !== was) break; }
  tapped(n.says, i);
}
async function hold(words) {
  const n = await sees(`there is ${words}`, words);
  if (n) { const x = /(^|\. )You: /.test(n.says) ? n.right - 130 : n.right - n.left > 700 ? n.left + 130 : (n.left + n.right) >> 1, y = Math.round(n.top + (n.low - n.top) * (/^(Today|Yesterday)/.test(n.says) ? .7 : .5)); sh(`input swipe ${x} ${y} ${x} ${y} 800`); await sleep(900); }
}
const theirs = () => /mInputShown=true/.test(sh('dumpsys input_method'));
const keys = () => { screen(); return board.length > 20; };
async function type(s) {
  if (front() !== APP) return check('the app is in front to be typed into', false, front());
  if (theirs()) check('the keyboard of the phone stays away', false, s);
  // A slow emulator throws away keys that had to wait, so they go in short pieces, and each has to be there before the next.
  for (let at = 0; at < s.length; at += 16) {
    sh(`input text '${s.slice(at, at + 16).replace(/ /g, '%s')}'`);
    const so = s.slice(0, at + 16);
    for (const t = Date.now(); Date.now() - t < 12000 * (process.env.PATIENCE || 1) && !screen().some((n) => n.says.includes(so) || so.includes('$$') && n.says.includes('₿'));) await sleep(200);
  }
}
/** Fingers on the keys of the app. A key is called as it is read aloud. The words over the keys come first, and "I" can be one of them. */
const key = (n) => board.findLast((k) => k.says.toLowerCase().replace('capital ', '') === n), middle = (k) => [(k.left + k.right) >> 1, (k.top + k.low) >> 1];
async function fingers(...names) {
  if (!keys()) return check('there are keys to press', false);
  for (const n of names) {
    const k = key(n);
    if (!k) return check(`there is a key ${n}`, false, board.map((x) => x.says).join(' '));
    sh(`input tap ${middle(k).join(' ')}`);
  }
  await sleep(500);
}
/** Holds a key, and slides from there to the sign that is `right` keys to the side. Without that, it is the first one. */
async function holdKey(n, right = 0) {
  keys();
  const k = key(n);
  if (!k) return check(`there is a key ${n} to hold`, false, board.map((x) => x.says).join(' '));
  const [x, y] = middle(k), to = x + Math.round(right * sh('wm size').match(/(\d+)x/)[1] / 10), up = y - (k.low - k.top);
  const slide = right ? `input motionevent MOVE ${to} ${up + 40}; input motionevent MOVE ${to} ${up}; sleep .2; input motionevent UP ${to} ${up}` : `input motionevent UP ${x} ${y}`;
  sh(`input motionevent DOWN ${x} ${y}; sleep .7; ${slide}`);
  await sleep(900);
}
async function glide(word) {
  keys();
  const p = [...word].map((c) => middle(key(c))), all = [`input motionevent DOWN ${p[0].join(' ')}`];
  for (let i = 1; i < p.length; i++) for (let t = 1; t <= 4; t++) all.push(`input motionevent MOVE ${p[i - 1].map((v, a) => Math.round(v + (p[i][a] - v) * t / 4)).join(' ')}`);
  sh(`${all.join('; ')}; input motionevent UP ${p.at(-1).join(' ')}`);
  await sleep(800);
}
const SEND = 'Send. Hold for effects', plus = () => press('Photos, games and more', 900);
const back = async (rest = 900) => { sh('input keyevent BACK'); await sleep(rest); };
/** Until nothing moves any more. */
async function still() {
  for (let i = 0, was = ''; i < 8; i++) {
    const now = JSON.stringify(screen());
    if (now === was) return;
    was = now;
  }
}
const noKeys = async () => { if (keys()) { await back(600); await still(); } };
const start = async () => { sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500); };
async function list() {
  for (let i = 0; i < 6 && !find('Messages'); i++) {
    if (front() !== APP) await start();
    else await back();
  }
}

// ---- the other one

const ours = [];
function run(...a) { const p = spawn(program, a, { stdio: ['pipe', 'pipe', 'inherit'] }); ours.push(p); return p; }
let answer = null, rest = '';
let ben;
function say(line) {
  return new Promise((ok, no) => {
    const late = setTimeout(() => { answer = null; no(new Error(`no answer to ${line}`)); }, 20000);
    answer = (s) => { clearTimeout(late); answer = null; if (s.startsWith('!')) no(new Error(s)); else ok(s === '' ? {} : JSON.parse(s)); };
    ben.stdin.write(`${line}\n`);
  });
}
const talk = async () => (await say('talk|1')).entries;
const last = async (f) => (await talk()).filter(f).pop();

// ---- pictures of the pages

const night = (on) => sh(`cmd uimode night ${on ? 'yes' : 'no'}`);
let closed = false;
/** The code of a server, the words, and those that are typed back. */
const HIDDEN = /^1-(half|words|prove)$/;
/** How much of a picture is black, without the bars of the phone. The dark pages of the app aren't as black as what Android puts there. */
function black() {
  const b = raw('exec-out', 'screencap'), wide = b.readUInt32LE(0), high = b.readUInt32LE(4), from = b.length - wide * high * 4;
  let n = 0, all = 0;
  for (let y = Math.round(high * .08); y < high * .92; y += 3) for (let x = 0; x < wide; x += 3, all++) if (!(b.readUInt32LE(from + (y * wide + x) * 4) & 0xffffff)) n++;
  return n / all;
}
async function picture(name) {
  if (!shots && !closed) return;
  await sleep(500);
  if (shots) writeFileSync(join(shots, `${name}.png`), raw('exec-out', 'screencap', '-p'));
  if (!closed) return;
  const n = black();
  check(`a picture of ${name} ${HIDDEN.test(name) ? 'is black' : 'shows it'}`, HIDDEN.test(name) ? n > .999 : n < .5, n);
}

all: try {
  const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
  if (shots) mkdirSync(shots, { recursive: true });
  let told = '';
  run('host', join(dir, 'host'), String(port), '127.0.0.1').stdout.on('data', (d) => { told += d; });
  const code = await until('the host tells its code', () => /^\s*(allohost1\S+)\s*$/m.exec(told)?.[1]);
  ben = run('person', join(dir, 'ben'), code, '2', 'Ben', '1');
  let begun = false;
  ben.stdout.on('data', (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) { if (l.startsWith('open-old')) begun = true; else if (begun) answer?.(l); }
  });
  await until('the other one is there', () => begun);

  adb('root'); await sleep(1500); adb('wait-for-device');
  sh(`pm uninstall ${APP}`);
  check('it installs', /Success/.test(adb('install', apk)));
  adb('reverse', `tcp:${port}`, `tcp:${port}`);
  sh('settings put secure show_ime_with_hard_keyboard 1; settings put system font_scale 1.0; settings put system accelerometer_rotation 0; settings put system user_rotation 0; wm size reset; wm density reset');
  night(false);
  const about = sh(`dumpsys package ${APP}`), uid = /(?:appId|userId)=(\d+)/.exec(about)[1];
  closed = !/^\s*flags=\[.*\bDEBUGGABLE\b/m.test(about);
  // Everything of this app that tries to leave the phone is counted, and stays here.
  for (const t of ['iptables', 'ip6tables']) sh(`${t} -N chat; ${t} -F chat; ${t} -A chat -j REJECT; ${t} -D OUTPUT ! -o lo -m owner --uid-owner ${uid} -j chat; ${t} -I OUTPUT ! -o lo -m owner --uid-owner ${uid} -j chat`);
  const left = () => ['iptables', 'ip6tables'].map((t) => Number(/^\s*(\d+)\s/.exec(sh(`${t} -nvxL chat`).split('\n')[2])?.[1])).reduce((a, b) => a + b);
  sh('logcat -c');
  // A keyboard that another app left open would still count as shown, behind this one.
  sh('input keyevent HOME'); await sleep(1500);

  console.log('\nThe first start');
  await start();
  const { mine, asked } = await begin({ gone: away, press, type, noKeys, screen, touch, sleep, sees, picture: (n) => picture(`1-${n}`) }, code, 'Ann');
  check('there are twelve words', mine.length === 12, mine.length);
  check('it asks for three of them', asked.length === 3 && new Set(asked).size === 3, asked.length);
  await sees('the list is empty and says what to do', /Add someone|invit/i);
  await picture('1-empty');
  if (process.env.FIRST) break all;

  console.log('\nAn invitation');
  const letters = (await say('invite|Ann').then(() => say('state'))).contacts.pop().letters;
  await press('Add someone');
  await picture('2-add');
  await press('I got an invitation');
  await press('Name'); await type('Ben'); await noKeys();
  await press('Letters of the invitation'); await type(letters.slice(0, 90)); await noKeys();
  await press('Add', 1500);
  await sees('half an invitation is told as such', PART); await picture('3-half');
  await press(letters.slice(0, 90)); sh('input keyevent MOVE_END'); await type(letters.slice(90)); await away('the rest of it takes that away', PART); await noKeys();
  await press('Add', 1500);
  await sees('answering leads into the conversation', /^Message$/);
  await sees('with an offer to compare the words', 'Compare');
  await picture('3-new');
  await say('compared|1|1');

  console.log('\nThe keyboard of the app');
  check('Android has it in none of its lists', !/allodialmessages/.test(sh('ime list -s -a')));
  await press('Message', 1300);
  check('it is there at the first tap', keys());
  check('and the one of the phone is not', !theirs());
  await picture('3-keyboard');
  await fingers(...'thwre', 'space');
  await sees('what fingers hit beside the keys comes out right', /^There ?$/);
  await fingers(...'how');
  // A thumb in a hurry slips on the space bar. That used to take the word with it.
  const bar = key('space'), mid = (bar.left + bar.right) >> 1, y = (bar.top + bar.low) >> 1;
  sh(`input swipe ${mid} ${y} ${mid + 58} ${y + 2} 90`); await sleep(300);
  await glide('are'); await glide('things');
  await sees('gliding writes words and keeps the ones before', /^There how are things ?$/);
  await fingers('signs'); await holdKey('bitcoin sign'); await holdKey('bitcoin sign');
  await sees('two dollar signs from its keys become the sign of Bitcoin', /things ?₿$/);
  await fingers('delete');
  await sees('one step back undoes it', /things ?\$\$$/);
  await fingers('letters'); await fingers('emoji'); await sleep(800);
  await back(700);
  check('Back closes the emoji first', keys() && key('q'), board.length);
  await back(900);
  check('and then the keyboard', !keys() && find(/^There how/));
  await press(/^There how/, 1300);
  sh('settings put system user_rotation 1'); await sleep(2500);
  check('it stays when the phone is turned on its side', keys() && find(/^There how/));
  sh('settings put system user_rotation 0'); await sleep(2500);
  check('and when it is turned back', keys());
  await holdKey('comma', 1); await sleep(1500);
  check('holding the comma leads to the keyboard of the phone', theirs() && !keys());
  await back(1500);
  await press(/^There how/, 1500);
  check('and only once', keys() && !theirs());
  const high0 = find(SEND).top - 500, foot = 2200;
  sh(`input motionevent DOWN 540 ${high0}; ${[.1, .2, .4, .6, .8, 1].map((t) => `input motionevent MOVE 540 ${Math.round(high0 + (foot - high0) * t)}`).join('; ')}; input motionevent UP 540 ${foot}`); await sleep(1200);
  check('a finger takes it down', !keys());
  const empty = async (words) => { await press(words, 900); sh(`input keyevent MOVE_END; ${'input keyevent DEL; '.repeat(40)}`); await sleep(800); };
  await empty(/^There how/); await noKeys();

  const keyboard = async () => { await list(); await press('Settings', 1000); await press(/^Keyboard/, 1000); };
  const ben1 = async () => { await list(); await press(/^Ben/, 1200); };
  const down = async (words) => { for (let i = 0; i < 6 && !find(words); i++) { sh('input swipe 540 1700 540 900 300'); await sleep(700); } };
  await keyboard(); await down('Show the key over the finger');
  await sees('the sign of money is ₿ until another one is chosen', /^(Money sign\n)?₿/);
  await press(/^Money sign/, 800);
  await ben1(); await press('Message', 1300); await fingers('signs');
  check('the chosen one takes its key', keys() && key('$') && !key('bitcoin sign'), board.map((k) => k.says).join(' '));
  await fingers('$', '$');
  await sees('and two dollar signs stay what they are', '$$');
  await holdKey('$');
  await sees('₿ is behind it', '$$₿');
  await empty('$$₿'); await noKeys();
  await keyboard(); await down('Show the key over the finger'); for (let i = 0; i < 9 && !find(/^(Money sign\n)?₿/); i++) await press(/^Money sign/, 500);
  await sees('and it can be put back', /^(Money sign\n)?₿/);
  await ben1();

  console.log('\nWriting');
  await press('Message', 1200);
  await type('We need 20$$');
  await sees('two dollar signs become the sign of Bitcoin', 'We need 20₿');
  sh('input keyevent DEL'); await sleep(500);
  await sees('and one step back undoes it', 'We need 20$$');
  await press(SEND, 1200);
  await until('it arrives', () => last((e) => e.text === 'We need 20$$'));
  await say('write|1|I have it||0|0'); await say('write|1|See you at eight||0|0');
  await sees('the answer is shown', /See you at eight/);
  check('the keyboard is still open', keys());
  const where = () => find(/See you at eight/)?.top, high = where(), stays = (what) => until(what, () => where() === high, 25000);
  await plus();
  if (keys()) check('plus puts the keyboard away', false);
  await stays('the bubbles stay where they were when a panel takes the place of the keyboard');
  await press('Games', 900);
  await stays('and when it shows the games');
  await picture('4-games');
  await press('Message', 1300);
  check('the keyboard comes back', keys());
  await stays('and they stay for that too');
  await type('half a thought');
  sh(`am force-stop ${APP}`);
  await start();
  await press(/^Ben/, 1200);
  await sees('what was begun is still there after the app was killed', 'half a thought');
  await press('half a thought'); sh('input keyevent MOVE_END'); for (let i = 0; i < 14; i++) sh('input keyevent DEL');
  await noKeys();

  if (!process.env.LOOKS) {
  console.log('\nA photo');
  // A picture with a place written into it, as cameras do.
  const png = raw('exec-out', 'screencap', '-p'), note = Buffer.from(`tEXtLocation\0${PLACE}`, 'latin1');
  const number = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  writeFileSync(join(dir, 'place.png'), Buffer.concat([png.subarray(0, 33), number(note.length - 4), note, number(crc32(note)), png.subarray(33)]));
  check('the picture tells where it was taken', readFileSync(join(dir, 'place.png')).includes(PLACE));
  adb('push', join(dir, 'place.png'), '/sdcard/Pictures/place.png');
  sh('content call --uri content://media --method scan_volume --arg external_primary');
  for (const p of ['READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_VISUAL_USER_SELECTED', 'CAMERA', 'RECORD_AUDIO']) sh(`pm grant ${APP} android.permission.${p}`);
  await plus();
  await press('Photos and videos', 1500);
  await picture('5-photos');
  const files = async () => (await talk()).filter((e) => e.kind === 'file' && !e.mine);
  await press(/^Photo, /, 1200);
  await sees('it is with the message that is being written', 'Photo. Tap to remove');
  await press(/^Smaller, /, 900);
  await press('Add a message', 1200); await type('Look at this');
  await picture('6-tray');
  await sleep(4000);
  check('choosing a photo and writing to it sends nothing', !(await files()).length, await files());
  await noKeys();
  await press(SEND, 2500);
  const photo = await until('it arrives with its words', () => last((e) => e.kind === 'file' && !e.mine && e.words === 'Look at this'));
  check('as one message', (await files()).length === 1 && !(await talk()).some((e) => e.text === 'Look at this'), await files());
  await sees('and stands here as one', /^You: Photo\. Look at this/);
  if (photo) {
    await until('all of it', () => say(`save|1|${photo.id}|${join(dir, 'got')}`).then(() => true));
    const got = readFileSync(join(dir, 'got'));
    check('it is the picture', got.length > png.length * 0.5, [got.length, png.length]);
    check('without the place', !got.includes(PLACE));
  }
  await picture('6-with-words');

  console.log('\nA file');
  writeFileSync(join(dir, 'plan.txt'), 'At eight, by the bridge.\n');
  adb('push', join(dir, 'plan.txt'), '/sdcard/Download/plan.txt');
  sh('content call --uri content://media --method scan_volume --arg external_primary');
  await plus();
  await press('File', 2500);
  await press(/^plan\.txt/, 2500);
  await sees('a file waits like a photo, with its name and its size', /^plan\.txt, 25 B\. Tap to remove/);
  await press('Add a message', 1200); await type('For tonight'); await sleep(1500);
  sh(`am force-stop ${APP}`);
  await start();
  await press(/^Ben/, 1200);
  await sees('it is still there after the app was killed', /^plan\.txt, 25 B\. Tap to remove/);
  await sees('and so is what was written to it', 'For tonight');
  check('and nothing was sent', (await files()).length === 1, await files());
  await press(SEND, 2500);
  const file = await until('it arrives with its words', () => last((e) => e.kind === 'file' && e.text === 'plan.txt' && e.words === 'For tonight'));
  check('as one message too', (await files()).length === 2 && !(await talk()).some((e) => e.text === 'For tonight'), await files());
  if (file) {
    await until('all of the file', () => say(`save|1|${file.id}|${join(dir, 'plan')}`).then(() => true));
    check('it is the file', readFileSync(join(dir, 'plan')).equals(readFileSync(join(dir, 'plan.txt'))));
  }

  console.log('\nUnsending');
  await noKeys();
  await press('Message', 900); await type('Oh no'); await press(SEND, 1200); await noKeys();
  await until('it arrives', () => last((e) => e.text === 'Oh no'));
  await hold(/Oh no/);
  await sees('it can be unsent', /^Unsend/);
  await sees('or deleted for me', /^Delete for me/);
  await picture('7-held');
  await press(/^Unsend\n/, 1500);
  await sees('it says that the other one may have seen it', /may have seen it/);
  await press('Unsend', 1200);
  await until('it is gone on the other phone', async () => !(await talk()).some((e) => e.text === 'Oh no'));

  console.log('\nGames');
  const play = async (who) => {
    await plus(); await press('Games', 900); await press('Four in a row', 1000, true);
    if (find(who)) await press(who, 600);
    await press(/^Play$/, 2200);
  };
  await plus(); await press('Games', 2500);
  sh(`dumpsys gfxinfo ${APP} reset`); await sleep(2000);
  const drawn = Number(/Total frames rendered: (\d+)/.exec(sh(`dumpsys gfxinfo ${APP}`))?.[1]);
  check('nothing is drawn while the games only lie there', drawn < 10, drawn);
  await press('Back to the keyboard', 1000); await noKeys();
  await play('Ben first');
  await sees('if the other one begins, it stays in the conversation', /^Message$/);
  const game = await until('the game arrives', () => last((e) => e.kind === 'game'));
  await play('Me first');
  check('if I begin, the board opens', !find('Message'), screen().map((n) => n.says).join(' / '));
  await picture('8-board');
  await back(1500);
  if (game) await say(`play|1|${game.id}|03`).catch((e) => check('the other one can move', false, e.message));

  console.log('\nIs it really Ben?');
  await press('Check who it is', 1500);
  if (!find(/^Ask Ben/)) await press(/^Check that it's really Ben/, 1200);
  await picture('9-check');
  await press(/^Your question/, 900); await type('Is this your new number?'); await noKeys();
  await press(/^Ask Ben/, 1500);
  const ask = await until('the question arrives', () => last((e) => e.kind === 'ask' || e.kind === 'prove' || /ask|prove/.test(e.kind)));
  if (ask) {
    await say(`prove|1|${ask.id}|1`); await say('approve').catch(() => {});
    await sees('the answer is shown', /really Ben|Confirmed with Ben/);
    await picture('10-checked');
  }

  console.log('\nWhat the keyboard learns');
  const learned = async () => { await keyboard(); await press(/^What it has learned/, 1500); const s = screen().map((n) => n.says).join(' / '); await ben1(); return s; };
  const word = async (w) => { await press('Message', 1300); for (let i = 0; i < 3; i++) await fingers(...w, 'space'); await press(SEND, 1200); await noKeys(); };
  const gone = async (time) => { await plus(); await press('Disappearing messages', 900); await press(time, 900); await press('Back to the keyboard', 1200); await noKeys(); };
  await ben1();
  await word('zorblat');
  let knows = await learned();
  check('a word of my own is kept', /zorblat/i.test(knows), knows);
  await gone('1 day');
  await word('quimbly');
  knows = await learned();
  check('but not where messages disappear', /zorblat/i.test(knows) && !/quimbly/i.test(knows), knows);
  await gone('Off');
  await keyboard(); await picture('11-keyboard'); await press(/^What it has learned/, 1500); await picture('12-learned');
  await down('Delete all of it'); await press('Delete all of it', 1200); await press('Delete', 1500);
  check('all of it can be deleted', !find(/zorblat/i) && find(/^(What it has learned|Words you use)/));
  await keyboard(); await press(/^The phone's own/, 900); await ben1(); await press('Message', 1800);
  check('whoever wants the one of the phone gets it', theirs() && !keys());
  await back(900); await keyboard(); await press(/^Allodial/, 900);
  await ben1(); await press('Message', 1300);
  check('and the one of the app again', !theirs() && keys());
  await noKeys();

  console.log('\nNotes to oneself');
  await list();
  check('they are not in the list before there are any', !find(/^Note to self/));
  await say('write|1|The key is under the mat||0|0');
  await sees('something of Ben is there to forward', /The key is under the mat/);
  const before = (await talk()).length;
  // It has to go without a host, so there is none for a while.
  adb('reverse', '--remove', `tcp:${port}`);
  await press('Add someone', 900); await press('Note to self', 1500);
  await sees('it says once that a lost phone loses them', /only on this phone\. If you lose it/);
  await press('Got it', 700);
  check('and not again', !find(/If you lose it/));
  await press('Message', 1200); await type('Rent 20$$'); await sees('two dollar signs become the sign of Bitcoin here too', 'Rent 20₿');
  await press('Send', 1200); await noKeys();
  await sees('it stands here', /(^|\. )You: Rent 20₿/);
  await plus();
  check('nothing is offered that takes another person', !['Games', 'Send with an effect', 'Check who it is'].some((s) => find(s)));
  await press('Photos and videos', 1500); await press(/^Photo, /, 1200);
  await press('Add a message', 1200); await type('The meter'); await press('Send', 2500); await noKeys();
  await sees('a photo with words is one note', /(^|\. )You: Photo\. The meter/);
  check('nothing says how far it got', !screen().some((n) => /Delivered|Sending|Sent\b|No connection/.test(n.says)), screen().map((n) => n.says).join(' / '));
  await hold(/(^|\. )You: Rent 20/);
  check('it can be deleted and not unsent', find('Delete') && !find(/^Unsend/) && !find('Delete for me'), screen().map((n) => n.says).join(' / '));
  await press('Edit', 1200); sh('input keyevent MOVE_END'); await type(' and gas'); await press('Save', 1200); await noKeys();
  await sees('and changed', /(^|\. )You: Rent 20₿ and gas/);
  sh(`am force-stop ${APP}`);
  await start(); await list();
  await sees('they are in the list now, also after the app was killed', /^Note to self, /);
  await press(/^Ben/, 1200); await hold(/The key is under the mat/); await press('Forward', 1200);
  await sees('there is a page with whom to forward to', 'Note to self');
  const all = screen(), first = find('Note to self', all), second = all.filter((n) => n.says === 'Ben').pop();
  check('forwarding offers them first', first && second && first.top < second.top, [first, second]);
  await press('Note to self', 1500); await list();
  await press(/^Note to self, /, 1200);
  await sees('and it is there', /(^|\. )You: The key is under the mat/);
  await sees('with the photo from before', /(^|\. )You: Photo\. The meter/);
  adb('reverse', `tcp:${port}`, `tcp:${port}`);
  await list(); await press(/^Ben/, 1200); await press('Message', 900); await type('Back again'); await press(SEND, 1200); await noKeys();
  await until('what is for Ben arrives once the host is back', () => last((e) => e.text === 'Back again'), 60000);
  check('and nothing else did', (await talk()).length === before + 1, (await talk()).slice(before));

  }

  console.log('\nEvery page, light and dark');
  await list();
  for (const dark of shots ? [true, false] : [false]) {
    const k = dark ? 'dark' : 'light', p = (n) => picture(`${k}-${n}`);
    night(dark);
    await sleep(1800);
    await list();
    await say('write|1|See you at eight||0|0');
    await p('list');
    await press(/^Ben/, 1200); await p('talk');
    await press('Message', 1200); await p('writing');
    await plus(); await press('Games', 900); await p('games'); await press('Send with an effect', 900); await p('effects'); await back(); if (!find('Disappearing messages')) await plus(); await press('Disappearing messages', 900); await p('timer');
    await back(); if (find('Back to the keyboard')) await back(); await noKeys();
    await hold(/See you at eight/); await p('held'); await back();
    await press('Ben', 1500); await p('person'); await back();
    await list();
    if (!process.env.LOOKS) { await press(/^Note to self, /, 1200); await p('self'); await press('Note to self', 1500); await p('self-details'); await list(); }
    await press('Search', 900); await type('eight'); await p('search'); await list();
    await press('Settings', 1000); await p('settings');
    await press(/^Lock old messages/, 900); await p('lock-old'); await back();
    await press(/^Storage/, 1200); await p('storage'); await list();
    await press('Add someone', 900); await p('add');
    await press(/^Show my code/, 900); await p('add-name'); await list();
  }
  night(false);

  console.log('\nOther sizes');
  const odd = async (what, set, unset, name) => {
    sh(set); await sleep(2500);
    if (front() !== APP) await start();
    await list(); await picture(`${name}-list`);
    await press(/^Ben/, 1500);
    await sees(`${what}, the conversation can be written in`, 'Message');
    await picture(`${name}-talk`);
    await press('Message', 1300); await type('ok');
    const all = screen(), field = find('ok', all), wide = Number(/(\d+)x\d+/.exec(sh('wm size').split('\n').filter(Boolean).pop())[1]);
    check(`${what}, the field and the button to send are inside`, field && find(SEND, all) && field.left >= 0 && (field.right <= wide || /rotation/.test(set)), field);
    await picture(`${name}-writing`);
    sh('input keyevent DEL; input keyevent DEL'); await noKeys(); await list();
    await press('Settings', 1000); await picture(`${name}-settings`); await list();
    sh(unset); await sleep(2000);
  };
  await odd('with text twice as large', 'settings put system font_scale 2.0', 'settings put system font_scale 1.0', 'large-text');
  await odd('on a small phone', 'wm size 720x1280; wm density 320', 'wm size reset; wm density reset', 'small');
  await odd('on its side', 'settings put system user_rotation 1', 'settings put system user_rotation 0', 'side');

  console.log('\nAt the end');
  check('nothing tried to leave the phone', left() === 0, left());
  // The tool that reads the screen writes down what it sees. That isn't the app.
  const log = sh('logcat -d').split('\n').filter((l) => !l.includes('AccessibilityNodeInfoDumper')).join('\n');
  check('it never crashed', !new RegExp(`FATAL EXCEPTION[\\s\\S]{0,200}${APP}|ANR in ${APP}`).test(log), /FATAL EXCEPTION[\s\S]{0,900}/.exec(log)?.[0]);
  check('and wrote no words of anybody into the log', !/half a thought|See you at eight/.test(log));
} catch (e) {
  check('it went through', false, e.stack);
} finally {
  sh('settings put system font_scale 1.0; settings put system user_rotation 0; wm size reset; wm density reset; cmd uimode night no; rm -f /sdcard/Pictures/place.png /sdcard/Download/plan.txt /data/local/tmp/seen.xml');
  for (const p of ours) p.kill();
  rmSync(dir, { recursive: true, force: true });
}
countTaps();
console.log(bad ? `\n${bad} BAD` : '\nAll of it works.');
process.exit(bad ? 1 : 0);
