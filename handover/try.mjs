// One key for two apps, tried in an emulator: what goes over, and everything that has to be refused. Both apps there are deleted first, and the screen
// lock of the emulator is changed.
//
//   node handover/try.mjs emulator-5554 allodial-suite-emulator.apk messages.apk allodial-messages [FOLDER]
// With LAST=1 it begins at the Drive that isn't ours.
//
// Both are builds for the emulator. They are signed here with one key that is thrown away afterwards, as an app only gives something to another one that
// has the same certificate. The fourth is the program from messages/run, and with a folder there are pictures.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [serial, driveApk, messagesApk, program, shots] = process.argv.slice(2), HOME = process.env.HOME, SDK = process.env.ANDROID_SDK || join(HOME, 'Android/Sdk');
if (!/^emulator-\d+$/.test(serial || '') || !program) { console.log('node handover/try.mjs emulator-5554 allodial-suite-emulator.apk messages.apk allodial-messages [FOLDER]'); process.exit(2); }
const JDK = process.env.JDK || join(HOME, 'Android/jdk21'), TOOLS = join(SDK, 'build-tools/36.0.0'), JAR = join(SDK, 'platforms/android-36/android.jar');
const DRIVE = 'org.avilalabs.allodialsuite', MESSAGES = 'org.avilalabs.allodialmessages', PIN = '1379', WORDS = `${'abandon '.repeat(11)}about`;
const raw = (...a) => execFileSync(join(SDK, 'platform-tools/adb'), ['-s', serial, ...a], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const adb = (...a) => { try { return raw(...a).toString(); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; } };
const sh = (s) => adb('shell', s), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'handover-'));
let bad = 0;
const check = (what, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}${ok ? '' : ' ' + JSON.stringify(extra).slice(0, 400)}`); return ok; };
async function until(what, f, ms = 25000) {
  ms *= process.env.PATIENCE || 1;
  const t = Date.now();
  let v, e;
  do { try { e = null; v = await f(); } catch (x) { v = null; e = x.message; } if (v) break; await sleep(250); } while (Date.now() - t < ms);
  check(what, !!v, e || v);
  return v;
}

// ---- the screen

const front = () => /topResumedActivity=.*?u0 ([^ }]+)/.exec(sh('dumpsys activity activities'))?.[1] || '';
function screen() {
  sh('rm -f /data/local/tmp/seen.xml; uiautomator dump /data/local/tmp/seen.xml');
  const words = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/’/g, "'");
  return [...sh('cat /data/local/tmp/seen.xml').matchAll(/<node (?:"[^"]*"|'[^']*'|[^'">])*>/g)].map(([n]) => {
    const at = (k) => { const m = new RegExp(` ${k}=(?:"([^"]*)"|'([^']*)')`).exec(n); return words(m?.[1] ?? m?.[2] ?? ''); };
    const [a, b, c, d] = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(n).slice(1).map(Number);
    return { says: at('text') || at('content-desc'), x: (a + c) >> 1, y: (b + d) >> 1, room: c > a && d > b };
  }).filter((n) => n.says && n.room);
}
const find = (words, all = screen()) => all.find((n) => typeof words === 'string' ? n.says === words || n.says.startsWith(`${words} `) || n.says.startsWith(`${words}\n`) : words.test(n.says));
const all = () => screen().map((n) => n.says).join(' / ');
async function sees(what, words, ms = 25000) {
  ms *= process.env.PATIENCE || 1;
  const t = Date.now();
  let n;
  while (!(n = find(words)) && Date.now() - t < ms) await sleep(250);
  check(what, !!n, all());
  return n;
}
const taps = new Map(); // each button, how often it was pressed and how often that took another tap
const tapped = (b, more) => { const t = taps.get(b) || [0, 0]; taps.set(b, [t[0] + 1, t[1] + (more > 0)]); if (more) console.log(`     tapped ${more + 1} times: ${b}`); };
/** A lost tap happens to any button. One that never works at the first tap has something wrong with it. */
function countTaps() {
  const again = [...taps].filter(([, t]) => t[1]);
  console.log(`     ${again.reduce((n, [, t]) => n + t[1], 0)} of ${[...taps.values()].reduce((n, t) => n + t[0], 0)} presses took another tap${again.length ? `: ${again.map(([b, t]) => `${b} (${t[1]} of ${t[0]})`).join(', ')}` : ''}`);
  for (const [b, t] of again) if (t[0] > 1 && t[0] === t[1]) check(`${b} works at the first tap`, false, t);
}
async function press(words, rest = 900) {
  const n = await sees(`there is ${words}`, words);
  if (!n) return;
  // On a busy computer the finger comes up so late that Android takes it for a long press. Then it taps again, as anybody would.
  let i = 0;
  for (const was = process.env.PATIENCE && all(); ; i++) { sh(`input tap ${n.x} ${n.y}`); await sleep(rest); if (!was || i > 2 || all() !== was) break; }
  tapped(n.says.split('\n')[0], i);
}
async function picture(name) {
  if (!shots) return;
  await sleep(500);
  writeFileSync(join(shots, `${name}.png`), raw('exec-out', 'screencap', '-p'));
}
const back = async () => { sh('input keyevent BACK'); await sleep(900); };
/** Android's own page for the screen lock. */
async function pin(code = PIN) {
  await until('Android asks who it is', () => /BiometricPrompt|ConfirmDeviceCredential|Biometric/i.test(sh('dumpsys window windows | grep -i "Window #"')), 15000);
  await sleep(1200);
  sh(`input text ${code}; input keyevent ENTER`);
  await sleep(1500);
}

// ---- the page of Drive, as the tools for developers show it

async function drive(code) {
  const pid = sh(`pidof ${DRIVE}`).trim().split(' ')[0], port = adb('forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`).trim();
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.url === 'https://allodial.invalid/');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no way in')); });
  const r = await new Promise((ok) => { ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id === 1) ok(m.result); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true, userGesture: true } })); });
  ws.close();
  adb('forward', '--remove', `tcp:${port}`);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const startDrive = async () => { sh(`am start -W -n ${DRIVE}/.MainActivity`); await sleep(2500); }, startMessages = async () => { sh(`am start -W -n ${MESSAGES}/.MainActivity`); await sleep(2000); };
/** Opens Drive with the words, from the first page on. */
async function typeInDrive(list) {
  await press("I've used an Allodial app before"); await press('On paper'); await sees('Drive asks for the words', 'Type your words');
  await drive(`(()=>{const p=document.querySelector('.pad');p.value=${JSON.stringify(list)};p.dispatchEvent(new Event('input'));[...document.querySelectorAll('dialog.start button')].find(b=>b.textContent==='Continue').click()})()`);
  await until('Drive is open', () => drive(`S.ready&&S.how==='words'`), 40000);
}
const kept = (app) => Number(sh(`stat -c %s /data/data/${app}/no_backup/handover`)) || 0;
const clear = (app) => { sh(`am force-stop ${app}; pm clear ${app}`); };

// ---- other apps, made here

/** `gives` is what its page answers with, as an expression in Java. */
let fakes = 0;
function fake(name, label, key, gives) {
  const at = join(dir, `${label.replace(/ /g, '')}-${key}-${++fakes}`), src = join(at, 'src'), run = (p, a, cwd = at) => execFileSync(p, a, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, JAVA_HOME: JDK, PATH: `${JDK}/bin:${process.env.PATH}` } });
  mkdirSync(src, { recursive: true }); mkdirSync(join(at, 'classes'));
  writeFileSync(join(at, 'AndroidManifest.xml'), `<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${name}"><queries><package android:name="${DRIVE}"/><package android:name="${MESSAGES}"/></queries>
    <application android:label="${label}"><activity android:name=".MainActivity" android:exported="true"/><activity android:name=".Give" android:exported="true"/></application></manifest>`);
  writeFileSync(join(src, 'MainActivity.java'), `package ${name};
    public class MainActivity extends android.app.Activity {
      protected void onCreate(android.os.Bundle b) {
        super.onCreate(b);
        String to = getIntent().getStringExtra("to");
        if (to == null) return;
        byte[] q = new byte[33];
        String x = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
        for (int i = 0; i < 33; i++) q[i] = (byte) Integer.parseInt(x.substring(2 * i, 2 * i + 2), 16);
        var i = new android.content.Intent().setClassName(to, to + ".Give").putExtra("version", getIntent().getIntExtra("version", 1)).putExtra("question", q).putExtra("package", "${MESSAGES}");
        if (getIntent().getBooleanExtra("plain", false)) startActivity(i); else startActivityForResult(i, 1);
      }
      protected void onActivityResult(int n, int r, android.content.Intent d) { android.util.Log.i("FAKE", "result " + r + " " + (d == null ? "nothing" : d.getExtras())); }
    }`);
  writeFileSync(join(src, 'Give.java'), `package ${name};
    public class Give extends android.app.Activity {
      protected void onCreate(android.os.Bundle b) { super.onCreate(b); setResult(RESULT_OK, new android.content.Intent().putExtra("answer", ${gives})); finish(); }
    }`);
  run(join(TOOLS, 'aapt2'), ['link', '-o', 'raw.apk', '-I', JAR, '--manifest', 'AndroidManifest.xml', '--min-sdk-version', '30', '--target-sdk-version', '36', '--version-code', '1']);
  run(join(JDK, 'bin/javac'), ['--release', '17', '-nowarn', '-cp', JAR, '-d', 'classes', 'src/MainActivity.java', 'src/Give.java']);
  run(join(TOOLS, 'd8'), ['--min-api', '30', '--lib', JAR, '--output', '.', join('classes', ...name.split('.'), 'MainActivity.class'), join('classes', ...name.split('.'), 'Give.class')]);
  run('zip', ['-q', 'raw.apk', 'classes.dex']);
  return sign(join(at, 'raw.apk'), key);
}
function sign(apk, key) {
  const store = join(dir, `${key}.keystore`), env = { ...process.env, JAVA_HOME: JDK, PATH: `${JDK}/bin:${process.env.PATH}` }, out = join(dir, `${apk.replace(/\W/g, '').slice(-40)}-${key}.apk`);
  try { execFileSync(join(JDK, 'bin/keytool'), ['-genkeypair', '-keystore', store, '-storepass', 'throwaway', '-alias', 'try', '-keyalg', 'EC', '-groupname', 'secp256r1', '-validity', '10000', '-dname', `CN=${key}`], { stdio: 'ignore' }); } catch { /* it is there */ }
  execFileSync(join(TOOLS, 'zipalign'), ['-f', '-P', '16', '4', apk, `${out}.a`]);
  execFileSync(join(TOOLS, 'apksigner'), ['sign', '--ks', store, '--ks-pass', 'pass:throwaway', '--v4-signing-enabled', 'false', '--out', out, `${out}.a`], { env });
  return out;
}
const install = (apk) => check('it installs', /Success/.test(adb('install', '-r', apk)));
const swap = (app, apk) => { sh(`pm uninstall ${app}`); install(apk); };
async function asks(app, more = '') {
  sh('logcat -c'); sh(`am start -W -S -n org.example.notes/.MainActivity --es to ${app} ${more}`);
  await sleep(1500);
}
const told = () => /FAKE *: (.*)/.exec(sh('logcat -d -s FAKE:I'))?.[1];

// ---- one key for both

const ours = [];
try {
  if (shots) mkdirSync(shots, { recursive: true });
  const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
  let said = '';
  const host = spawn(program, ['host', join(dir, 'host'), String(port), '127.0.0.1'], { stdio: ['ignore', 'pipe', 'inherit'] });
  ours.push(host);
  host.stdout.on('data', (d) => { said += d; });
  const code = await until('the host tells its code', () => /^\s*(allohost1\S+)\s*$/m.exec(said)?.[1]);
  /** Messages from its first page to the one where the key is asked for. */
  const toKey = async () => {
    await startMessages(); await press('I want to invite somebody'); await press('Paste the code'); await press(/^The whole message/);
    // A busy emulator can lose letters that the test types, and then the code is no code.
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < code.length; i += 100) sh(`input text '${code.slice(i, i + 100)}'`);
      await sleep(600);
      const is = screen().find((n) => n.says.includes('allohost1') || n.says.length > 60 && /^[a-z0-9]+$/.test(n.says))?.says;
      if (is === code) break;
      console.log(`     the code arrived with ${is?.length ?? 0} of ${code.length} letters`);
      sh('input keycombination 113 29; input keyevent DEL');
    }
    await press('Use it', 1500); const field = await sees('there is a field for the name', /^(Your name|Ana)$/); sh(`input tap ${field.x} ${field.y}`); await sleep(700); if (!find('Ana')) sh('input text Ana'); await sleep(600);
    if (!find('Next')) await back();
    await press('Next', 1500); await sees('it needs a key', 'All you need now is a key');
  };

  adb('root'); await sleep(1500); adb('wait-for-device');
  sh('settings put system font_scale 1.0; cmd uimode night no; svc power stayon true');
  sh(`locksettings clear --old ${PIN}; locksettings set-disabled false`);
  for (const a of [DRIVE, MESSAGES, 'org.example.notes']) sh(`pm uninstall ${a}`);
  const [d, m] = [sign(driveApk, 'one'), sign(messagesApk, 'one')];
  install(d); adb('reverse', `tcp:${port}`, `tcp:${port}`);

  if (process.env.LAST) sh(`locksettings set-pin ${PIN}`); else {
  console.log('-- without a screen lock');
  await startDrive(); await typeInDrive(WORDS); await sleep(1000);
  check('nothing is kept', kept(DRIVE) === 0, kept(DRIVE));
  install(m); await toKey(); await picture('messages-ask'); await press('Use the key from Allodial Drive', 2000);
  await sees('Messages says that there is nothing', /^Drive has nothing for Messages/); await picture('messages-none');

  console.log('-- the part goes over');
  check('there is a screen lock now', /set to/.test(sh(`locksettings set-pin ${PIN}`)));
  clear(DRIVE); clear(MESSAGES);
  await startDrive(); await sees('Drive offers the key of Messages', /^Use the key from Allodial Messages/); await picture('drive-ask'); await press('Use another key'); await typeInDrive(WORDS);
  await until('a part is kept, with a salt and a seal', () => kept(DRIVE) === 32 + 170 + 16, 8000);
  await toKey(); await press('Use the key from Allodial Drive', 2000);
  await sees('Drive asks', 'Let Messages use your key?'); check('and it is Drive', front().startsWith(DRIVE), front()); await picture('drive-allow');
  await press('Not now'); check('a no changes nothing', !!(await sees('Messages is back', 'All you need now is a key')) && kept(DRIVE) > 0);
  await press('Use the key from Allodial Drive', 2000); await press('Allow'); await picture('drive-who'); await pin();
  await sees('Messages has the key', 'Your Allodial Key opens this too'); await sleep(900); await picture('messages-too');
  check('Drive has no part any more', kept(DRIVE) === 0, kept(DRIVE));
  await press('Open Messages', 1500); check('Messages is open', front().startsWith(MESSAGES));
  check('Messages has nothing to give either', kept(MESSAGES) === 0);

  console.log('-- a key that was used before');
  clear(MESSAGES);
  await startDrive(); await until('Drive opens', () => drive('S.ready'));
  await drive(`(async()=>{await Phone.both.choose(0);return Phone.both.keep(await real.keys.forMessages(${JSON.stringify(WORDS)}))})()`); check('there is a part again', kept(DRIVE) > 0);
  await toKey(); await press('Use the key from Allodial Drive', 2000); await press('Allow'); await pin();
  await sees('it notices, and doesn\'t begin again', "You've used Messages with this key"); await sees('and asks for the paper', /needs the words from your paper/); await picture('messages-before');

  console.log('-- another key is wanted');
  clear(MESSAGES); await startDrive(); await drive('Phone.both.choose(2)'); await toKey(); await press('Use the key from Allodial Drive', 2000);
  await sees('Messages knows', 'You wanted another key here'); await picture('messages-another');

  console.log('-- the screen lock is taken away');
  await startDrive(); await drive(`(async()=>{await Phone.both.choose(0);return Phone.both.keep(await real.keys.forMessages(${JSON.stringify(WORDS)}))})()`); check('there is a part', kept(DRIVE) > 0);
  sh(`locksettings clear --old ${PIN}`); await startMessages(); await back(); await press('Use the key from Allodial Drive', 2000);
  await sees('nothing is given', /^Drive has nothing for Messages/); check('and the part is gone', kept(DRIVE) === 0);

  console.log('-- apps of somebody else');
  sh(`locksettings set-pin ${PIN}`); await startDrive(); await drive(`(async()=>Phone.both.keep(await real.keys.forMessages(${JSON.stringify(WORDS)})))()`); const size = kept(DRIVE); check('there is a part', size > 0);
  install(fake('org.example.notes', 'Allodial Notes', 'two', 'new byte[100]'));
  await asks(DRIVE); await sees('Drive says who it was', 'Another app asked for your key'); await sees('by the name that it gives itself', /It calls itself "Allodial Notes", and it isn't from the maker of this app\. It got nothing\./); await picture('drive-refuses');
  await press('Close'); check('it got nothing', told() === 'result 0 nothing', told()); check('and the part is still there', kept(DRIVE) === size);
  await asks(DRIVE, '--ez plain true'); await sees('without a name from Android', /Android doesn't say which one it was/); await press('Close'); check('it is refused too', kept(DRIVE) === size);
  await asks(MESSAGES); await sees('Messages does the same', 'Another app asked for your key'); await press('Close');
  sh('pm uninstall org.example.notes'); install(fake('org.example.notes', 'Allodial Notes', 'one', 'new byte[100]'));
  await asks(DRIVE); await sees('our certificate alone doesn\'t do under another name', 'Another app asked for your key'); await press('Close');
  // Somebody else's app under the name of ours.
  swap(MESSAGES, fake(MESSAGES, 'Allodial Messages', 'two', 'new byte[100]'));
  sh('logcat -c'); sh(`am start -W -S -n ${MESSAGES}/.MainActivity --es to ${DRIVE}`); await sees('nor our name with another certificate', 'Another app asked for your key'); await press('Close'); check('it got nothing', told() === 'result 0 nothing', told()); check('and the part is still there', kept(DRIVE) === size);
  // With both it is one of ours, and one of a later version may ask in a way that this one doesn't know.
  swap(MESSAGES, fake(MESSAGES, 'Allodial Messages', 'one', 'new byte[100]'));
  sh('logcat -c'); sh(`am start -W -S -n ${MESSAGES}/.MainActivity --es to ${DRIVE} --ei version 2`); await sleep(2000); check('a later question gets a no', told() === 'result 0 nothing', told()); check('and the part is still there', kept(DRIVE) === size);
  }

  console.log('-- a Drive that isn\'t ours');
  swap(MESSAGES, m); swap(DRIVE, fake(DRIVE, 'Allodial Drive', 'two', 'new byte[100]')); await toKey();
  check('Messages doesn\'t even offer it', !find(/^Use the key from Allodial Drive/) && !!find(/^This is my first one/), all());
  swap(DRIVE, fake(DRIVE, 'Allodial Drive', 'one', 'new byte[100]')); clear(MESSAGES); await toKey(); await press('Use the key from Allodial Drive', 2000);
  await sees('a wrong answer is noticed', "Drive's answer can't be read"); await picture('messages-wrong');
  swap(DRIVE, fake(DRIVE, 'Allodial Drive', 'one', 'new byte[5000]')); await back(); await press('Use the key from Allodial Drive', 2000); await sees('and a long one', "Drive's answer can't be read");

  console.log('-- the other way round');
  swap(DRIVE, d); clear(MESSAGES); await toKey(); await press('Use another key'); await press("I've used an Allodial app before"); await press('On paper'); await sees('Messages asks for the words', 'Type your words');
  for (const w of WORDS.split(' ')) { const s = screen(); for (const l of w.slice(0, 4)) { const k = s.find((n) => n.says === l); if (k) sh(`input tap ${k.x} ${k.y}`); } await sleep(250); const n = screen().filter((n) => n.says === w).pop(); if (n) sh(`input tap ${n.x} ${n.y}`); await sleep(200); }
  await press('Continue', 1500); await sees('it shows whose key it is', 'Your Allodial Key opens this too'); await press('Continue', 4000);
  // The host has an address book for these words by now, so this phone takes the place of the one before.
  if (find("You've used Messages with this key")) { await press('Move to this phone'); await press('Bring my contacts here', 5000); }
  await until('Messages keeps a part for Drive', () => kept(MESSAGES) > 0, 30000);
  await startDrive(); await press('Use the key from Allodial Messages', 2000); await sees('Messages asks', 'Let Drive use your key?'); check('and it is Messages', front().startsWith(MESSAGES), front()); await picture('messages-allow');
  await press('Allow'); await pin(); await sees('Drive has the key', 'Your Allodial Key opens this too'); await sleep(900); await picture('drive-too'); await press('Open Drive', 1500);
  await until('Drive is open', () => drive('S.ready')); check('Messages has no part any more', kept(MESSAGES) === 0);
  await drive(`real.keys.check(${JSON.stringify(WORDS)})`).then(() => check('it is the key of these words', true), (e) => check('it is the key of these words', false, e.message));
  await drive(`real.keys.check('legal winner thank year wave sausage worth useful legal winner thank yellow')`).then(() => check('and of no others', false), () => check('and of no others', true));
} catch (e) { check('it goes through to the end', false, e.stack); } finally {
  sh(`locksettings clear --old ${PIN}`);
  for (const p of ours) p.kill();
  rmSync(dir, { recursive: true, force: true });
}
countTaps();
console.log(bad ? `${bad} bad` : 'all good');
process.exit(bad ? 1 : 0);
