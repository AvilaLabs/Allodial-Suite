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
const DRIVE = 'org.avilalabs.allodialsuite', MESSAGES = 'org.avilalabs.allodialmessages', PAY = 'org.avilalabs.allodialpay', PIN = '1379', WORDS = `${'abandon '.repeat(11)}about`;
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
/** An app that has a key says so to the other one, and Android comes back to it when that is over. Whoever opens the other app in the middle of it
 *  is brought back too, so the test waits. */
async function calm() {
  for (let quiet = 0, n = 0; quiet < 3 && n < 40; n++) { await sleep(1000); quiet = /Hist .*\.(Ask|Give)\b/.test(sh('dumpsys activity activities')) ? 0 : quiet + 1; }
}
/** Opens Drive with the words, from the first page on. */
async function typeInDrive(list) {
  await press("I've used an Allodial app before"); await press('On paper'); await sees('Drive asks for the words', 'Type your key');
  await drive(`(()=>{const p=document.querySelector('.pad');p.value=${JSON.stringify(list)};p.dispatchEvent(new Event('input'));[...document.querySelectorAll('dialog.start button')].find(b=>b.textContent==='Continue').click()})()`);
  await until('Drive is open', () => drive(`S.ready&&S.how==='words'`), 40000); await calm();
}
/** How long what an app keeps for another one is, with its salt and its seal. */
const kept = (app, whose = app === DRIVE ? MESSAGES : DRIVE) => Number(sh(`stat -c %s /data/data/${app}/no_backup/handover.${whose}`)) || 0, FOR = { [MESSAGES]: 414, [PAY]: 447, [DRIVE]: 418 }, LONG = (whose) => 32 + FOR[whose] + 16;
/** Whether an app has noted that it shows the same people as another one. */
const people = (app, other) => new RegExp(`name="people\\.${other}" value="true"`).test(sh(`cat /data/data/${app}/shared_prefs/handover.xml`));
const keep = (app = 'messages') => drive(`(async()=>{await Phone.both.choose('${app}',0);return Phone.both.keep('${app}',await real.keys.forApp('${app}',${JSON.stringify(WORDS)}))})()`);
const clear = (app) => { sh(`am force-stop ${app}; pm clear ${app}`); };

// ---- other apps, made here

/** `gives` is what its page answers with, as an expression in Java, and `code` is the result beside it. */
let fakes = 0;
function fake(name, label, key, gives, code = 'RESULT_OK') {
  const at = join(dir, `${label.replace(/ /g, '')}-${key}-${++fakes}`), src = join(at, 'src'), run = (p, a, cwd = at) => execFileSync(p, a, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, JAVA_HOME: JDK, PATH: `${JDK}/bin:${process.env.PATH}` } });
  mkdirSync(src, { recursive: true }); mkdirSync(join(at, 'classes'));
  writeFileSync(join(at, 'AndroidManifest.xml'), `<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${name}"><queries><package android:name="${DRIVE}"/><package android:name="${MESSAGES}"/><package android:name="${PAY}"/></queries>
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
        var i = new android.content.Intent().setClassName(to, to + ".Give").putExtra("version", getIntent().getIntExtra("version", 2)).putExtra("package", "${MESSAGES}");
        String people = getIntent().getStringExtra("people");
        if (getIntent().getBooleanExtra("have", false)) i.putExtra("have", true);
        else if (people == null) i.putExtra("question", q);
        else {
          byte[] mark = new byte[people.length() / 2];
          for (int k = 0; k < mark.length; k++) mark[k] = (byte) Integer.parseInt(people.substring(2 * k, 2 * k + 2), 16);
          i.putExtra("people", mark);
        }
        if (getIntent().getBooleanExtra("plain", false)) startActivity(i); else startActivityForResult(i, 1);
      }
      protected void onActivityResult(int n, int r, android.content.Intent d) { android.util.Log.i("FAKE", "result " + r + " " + (d == null ? "nothing" : d.getExtras())); }
    }`);
  writeFileSync(join(src, 'Give.java'), `package ${name};
    public class Give extends android.app.Activity {
      protected void onCreate(android.os.Bundle b) { super.onCreate(b); setResult(${code}, new android.content.Intent().putExtra("answer", ${gives})); finish(); }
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
  for (const a of [DRIVE, MESSAGES, PAY, 'org.example.notes']) sh(`pm uninstall ${a}`);
  const [d, m] = [sign(driveApk, 'one'), sign(messagesApk, 'one')];
  install(d); adb('reverse', `tcp:${port}`, `tcp:${port}`);

  if (process.env.LAST) sh(`locksettings set-pin ${PIN}`); else {
  console.log('-- without a screen lock');
  await startDrive(); await typeInDrive(WORDS); await sleep(1000);
  check('nothing is kept', kept(DRIVE) + kept(DRIVE, PAY) === 0, kept(DRIVE));
  install(m); await toKey(); await picture('messages-ask'); await press('Use the key from Allodial Drive', 2000);
  await sees('Messages says that there is nothing', /^Drive has nothing for Messages/); await picture('messages-none');

  console.log('-- the part goes over');
  check('there is a screen lock now', /set to/.test(sh(`locksettings set-pin ${PIN}`)));
  clear(DRIVE); clear(MESSAGES);
  await startDrive(); await sees('Drive offers the key of Messages', /^Use the key from Allodial Messages/); await picture('drive-ask'); await press('Use another key'); await typeInDrive(WORDS);
  await until('a part is kept, with a salt and a seal', () => kept(DRIVE) === LONG(MESSAGES), 8000); await until('and one for Pay', () => kept(DRIVE, PAY) === LONG(PAY), 8000);
  await toKey(); await press('Use the key from Allodial Drive', 2000);
  await sees('Drive asks', 'Let Messages use your key?'); check('and it is Drive', front().startsWith(DRIVE), front()); await sees('the page says that the same people can be shown', 'Both show the same people'); await picture('drive-allow');
  await press('Not now'); check('a no changes nothing', !!(await sees('Messages is back', 'All you need now is a key')) && kept(DRIVE) > 0);
  await press('Use the key from Allodial Drive', 2000); await press('Allow'); await picture('drive-who'); await pin();
  await sees('Messages has the key', 'Your Allodial Key opens this too'); await sleep(900); await picture('messages-too');
  check('Drive has no part for it any more', kept(DRIVE) === 0, kept(DRIVE)); check('but the one for Pay', kept(DRIVE, PAY) === LONG(PAY)); check('both show the same people', people(DRIVE, MESSAGES) && people(MESSAGES, DRIVE));
  await press('Open Messages', 1500); check('Messages is open', front().startsWith(MESSAGES));
  check('Messages has nothing to give either', kept(MESSAGES) + kept(MESSAGES, PAY) === 0);

  console.log('-- the same people');
  /** Drive's switch. The answer comes once somebody has pressed something in Messages. */
  const asksPeople = async () => { await drive(`(()=>{window.said=null;Phone.both.people('messages',true).then(r=>window.said=r)})()`); await sees('Messages asks', /^Show the same people in Messages and Drive\?/); check('and it is Messages', front().startsWith(MESSAGES), front()); };
  await startDrive(); await until('Drive opens', () => drive('S.ready')); await drive(`Phone.both.people('messages',false)`); check('Drive ends it alone', !people(DRIVE, MESSAGES)); check('what Messages has noted stays', people(MESSAGES, DRIVE));
  await asksPeople(); await picture('messages-people'); await press('Not now'); await until('a no is a no', () => drive('window.said&&window.said.on===false')); check('and nothing is noted', !people(DRIVE, MESSAGES));
  await asksPeople(); await press('Allow'); await until('a yes is a yes', () => drive('window.said&&window.said.on===true')); check('and it is noted', people(DRIVE, MESSAGES) && people(MESSAGES, DRIVE));

  console.log('-- a key that was used before');
  clear(MESSAGES);
  await startDrive(); await until('Drive opens', () => drive('S.ready'));
  await keep(); check('there is a part again', kept(DRIVE) > 0);
  await toKey(); await press('Use the key from Allodial Drive', 2000); await press('Allow'); await pin();
  await sees('it notices, and doesn\'t begin again', "You've used Messages with this key"); await sees('and asks for the paper', /type the key from your paper/); await picture('messages-before');

  console.log('-- another key is wanted');
  clear(MESSAGES); await startDrive(); await drive(`Phone.both.choose('messages',2)`); await toKey(); await press('Use the key from Allodial Drive', 2000);
  await sees('Messages knows', 'You wanted another key here'); await picture('messages-another');

  console.log('-- something kept by another version');
  clear(MESSAGES); await startDrive(); await drive(`(async()=>{await Phone.both.choose('messages',0);const p=await real.keys.forApp('messages',${JSON.stringify(WORDS)});return Phone.both.keep('messages','02'+p.slice(2))})()`);
  await toKey(); await press('Use the key from Allodial Drive', 2000); await press('Allow'); await pin(); await sees('it says what to do', /Drive kept this for another version of Messages, so type the key from your paper once\./); await picture('messages-old'); await press('Type my key'); await sees('and leads there', 'Type your key'); clear(MESSAGES); await toKey();

  console.log('-- the screen lock is taken away');
  await startDrive(); await keep(); check('there is a part', kept(DRIVE) > 0);
  sh(`locksettings clear --old ${PIN}`); await startMessages(); await press('Use the key from Allodial Drive', 2000);
  await sees('nothing is given', /^Drive has nothing for Messages/); check('and the part is gone', kept(DRIVE) === 0);

  console.log('-- apps of somebody else');
  // Drive said yes to the same people further up.
  sh(`locksettings set-pin ${PIN}`); await startDrive(); await drive(`Phone.both.people('messages',false)`); await keep(); const size = kept(DRIVE); check('there is a part', size > 0);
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
  sh('logcat -c'); sh(`am start -W -S -n ${MESSAGES}/.MainActivity --es to ${DRIVE} --ei version 3`); await sleep(2000); check('a later question hears that an update is needed', told() === 'result 3 nothing', told()); check('and the part is still there', kept(DRIVE) === size);
  const ours2 = async (app, more, to = DRIVE) => { sh('logcat -c'); sh(`am start -W -S -n ${app}/.MainActivity --es to ${to} ${more}`); await sleep(2000); };
  await ours2(MESSAGES, '--ei version 1'); check('and so does an earlier one', told() === 'result 3 nothing', told());
  await ours2(MESSAGES, '--es people 0011223344556677'); await sees('another key is not joined', 'Messages has another key'); await picture('drive-other-key'); await press('Close'); check('it hears that', told() === 'result 2 nothing', told()); check('and nothing is noted', !people(DRIVE, MESSAGES));
  await ours2(MESSAGES, '--es people 00112233'); check('half a mark gets nothing', told() === 'result 0 nothing', told());
  await ours2(MESSAGES, '--ez have true'); check('whoever has a key can have its part deleted', kept(DRIVE) === 0, kept(DRIVE)); check('and hears that Drive has one too', told() === 'result -1 nothing', told()); check('and no other one', kept(DRIVE, PAY) === LONG(PAY));
  console.log('-- Pay, made here');
  // Android has thrown away what opens the part from before the screen lock was taken away, so there has to be another one.
  await keep(); await keep('pay'); install(fake(PAY, 'Allodial Pay', 'one', 'new byte[100]')); await ours2(PAY, ''); await sees('Drive asks for Pay too', 'Let Pay use your key?'); await sees('and says that it can spend', /it can spend what you have in Pay/); await picture('drive-allow-pay');
  await press('Allow'); await pin(); check('Pay gets an answer', /^result -1 /.test(told()), told()); check('its part is gone, and that of Messages is not', kept(DRIVE, PAY) === 0 && kept(DRIVE) === size); await ours2(PAY, ''); check('there is no second one', told() === 'result 1 nothing', told()); sh(`pm uninstall ${PAY}`);
  await startDrive(); await drive('Phone.both.forget()'); check('what is forgotten is gone', kept(DRIVE) + kept(DRIVE, PAY) === 0);
  }

  console.log('-- a Drive that isn\'t ours');
  swap(MESSAGES, m); swap(DRIVE, fake(DRIVE, 'Allodial Drive', 'two', 'new byte[100]')); await toKey();
  check('Messages doesn\'t even offer it', !find(/^Use the key from Allodial Drive/) && !!find(/^This is my first one/), all());
  swap(DRIVE, fake(DRIVE, 'Allodial Drive', 'one', 'new byte[100]')); clear(MESSAGES); await toKey(); await press('Use the key from Allodial Drive', 2000);
  await sees('a wrong answer is noticed', "Drive's answer can't be read"); await picture('messages-wrong');
  swap(DRIVE, fake(DRIVE, 'Allodial Drive', 'one', 'new byte[5000]')); await back(); await press('Use the key from Allodial Drive', 2000); await sees('and a long one', "Drive's answer can't be read");
  swap(DRIVE, fake(DRIVE, 'Allodial Drive', 'one', 'new byte[0]', 'RESULT_FIRST_USER + 2')); await back(); await press('Use the key from Allodial Drive', 2000); await sees('and one that needs an update', 'Update both apps first'); await picture('messages-update');

  /** Opens Messages with the words, from the first page on. */
  const typeInMessages = async () => {
  await toKey(); await press('Use another key'); await press("I've used an Allodial app before"); await press('On paper'); await sees('Messages asks for the words', 'Type your key');
  for (const w of WORDS.split(' ')) { const s = screen(); for (const l of w.slice(0, 4)) { const k = s.find((n) => n.says === l); if (k) sh(`input tap ${k.x} ${k.y}`); } await sleep(250); const n = screen().filter((n) => n.says === w).pop(); if (n) sh(`input tap ${n.x} ${n.y}`); await sleep(200); }
  await press('Continue', 1500); await sees('it shows whose key it is', 'Your Allodial Key opens this too'); await press('Continue', 4000);
  // The host has an address book for these words by now, so this phone takes the place of the one before.
  if (find("You've used Messages with this key")) { await press('Move to this phone'); await press('Bring my contacts here', 5000); }
  await calm();
  };
  console.log('-- both were opened with the words');
  swap(DRIVE, d); clear(MESSAGES); await startDrive(); await press('Use another key'); await typeInDrive(WORDS); await until('Drive keeps a part for Messages', () => kept(DRIVE) > 0, 8000);
  await typeInMessages(); await until('Messages keeps a part for Pay', () => kept(MESSAGES, PAY) === LONG(PAY), 30000);
  await until('Drive has deleted what it kept for Messages', () => kept(DRIVE) === 0, 8000); await until('and Messages what it kept for Drive, as nobody needs that either', () => kept(MESSAGES) === 0, 8000); check('but not what Drive kept for Pay', kept(DRIVE, PAY) > 0);

  console.log('-- the other way round');
  clear(DRIVE); clear(MESSAGES); await typeInMessages();
  await until('Messages keeps a part for Drive', () => kept(MESSAGES) === LONG(DRIVE), 30000); check('and one for Pay', kept(MESSAGES, PAY) === LONG(PAY)); await sleep(3000); check('and goes on keeping it, as Drive has no key yet', kept(MESSAGES) === LONG(DRIVE));
  await startDrive(); await press('Use the key from Allodial Messages', 2000); await sees('Messages asks', 'Let Drive use your key?'); check('and it is Messages', front().startsWith(MESSAGES), front()); await picture('messages-allow');
  await press('Allow'); await pin(); await sees('Drive has the key', 'Your Allodial Key opens this too'); await sleep(900); await picture('drive-too'); await press('Open Drive', 1500);
  await until('Drive is open', () => drive('S.ready')); check('Messages has no part for it any more', kept(MESSAGES) === 0);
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
