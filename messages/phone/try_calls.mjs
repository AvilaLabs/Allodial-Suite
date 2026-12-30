// Calls between the app in an emulator and a browser without a window on this computer. The app there is deleted first.
//
//   node messages/phone/try_calls.mjs emulator-5554 messages.apk allodial-messages brave-browser [FOLDER]
//
// The second file is the build for the emulator, the third the program from messages/run. With a folder it puts pictures of the pages there. The
// browser makes its sound and pictures itself, with the time written into them, and the emulator has a camera that is made up too. It uses the
// ports 7640 (host) and 7642 (page) of 127.0.0.1. The emulator gets to the first one, over UDP as well, as 10.0.2.2.
import { readFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { APP, adb, begin, check, clock, end, find, inCall, isSmall, last, none, on, page, picture, press, say, screen, seen, sh, sleep, stepsIn, talk, touch, until } from './calls_setup.mjs';

try {
  await begin();
  const link = /http:\S+/.exec(await say('calls|7642'))[0];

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
  const dial = async (what) => {
    await talk();
    const n = screen().find((x) => x.says === what && x.top < 200);
    if (n) touch(n); else check(`there is ${what}`, false, screen().map((x) => x.says));
  };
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
  // An emulator encodes with the processor, so on a busy computer it may give the pictures up. Then the other side has to be told why. With a
  // free one there is no excuse.
  const why = [], busy = loadavg()[0] > cpus().length;
  await until('the browser gets pictures, or knows why there are none', async () => {
    const s = await last();
    if (s.their_busy || s.their_narrow) why.push(s.their_busy ? 'their phone has too much to do' : 'their network is too slow');
    return seen?.pictures.length > 5 || busy && why.length > 20;
  }, 40000);
  if (why.length) console.log(`     the browser was told: ${[...new Set(why)].join(', ')}. The load is ${loadavg()[0]} with ${cpus().length} processors`);
  await sleep(3000); await picture('04-video');
  // An emulator can't keep up on a busy computer. Then the picture gives way, and the voice has to be there.
  const from = clock(), film = await measure('video'), to = clock(), load = loadavg()[0], off = !(await last()).their_picture;
  if (off) check('the voice goes on without a picture', film.heard > 40, film);
  await shows('Hang up'); await picture('05-video-keys');
  sh('settings put system user_rotation 1'); await sleep(4000); await picture('06-wide');
  sh('input tap 600 270'); await sleep(700); await picture('07-wide-keys');
  sh('settings put system user_rotation 0'); await sleep(3000);
  // The sentence is only in view together with the buttons.
  await shows('Hang up');
  const waits = !!find(/too much to do/);
  sh('input keyevent HOME');
  // Without a picture of theirs it goes to the back like a call with the voice only. try_faults.mjs has a window with a picture.
  if (waits) console.log('     no small window, since the pictures are given up');
  else await until('it is a small window', isSmall, 15000);
  await sleep(2500); await picture('08-small');
  check('it goes on in the small window', (await measure('small window', 5000)).heard > 25);
  sh(`am start -n ${APP}/.CallPage`); await sleep(2500);
  await picture('09-back');
  await does('the other one sees that the camera is off', 'Turn the camera off', async () => !(await last()).their_picture);
  await sleep(500); await picture('09b-camera-off');
  await say('call-end'); await sleep(700); await picture('10-they-hung-up');
  // The page says so for two seconds, and reading the screen takes longer here. The picture shows it.
  await none();
  if (!off) {
    // The app writes its steps down when the call is over. At step 3 it sends three pictures a second, so then no more than that can come.
    const at = stepsIn(from, to), few = at.length === 1 && at[0] === 3 && load > 8, least = few ? 2 : 3;
    console.log(`     the app was at step ${at.join(' and ') || '?'} and the load ${load}, so more than ${least} pictures a second are asked for`);
    check('the picture moved', film.pictures > least, [film, at]);
  }

  console.log('\nThe other one calls');
  await page(link, '');
  // Without this Android cuts the connection when the phone sleeps.
  sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1200); if (find('Check who it is')) { sh('input keyevent BACK'); await sleep(1200); }
  await press('Let calls and messages reach you', 1500); await press('Allow', 1500); await press(/^allow$/i, 2000);
  sh('input keyevent HOME; input keyevent SLEEP'); await sleep(2500);
  await say('call-start|1|1');
  await until('the screen goes on', () => /mWakefulness=Awake/.test(sh('dumpsys power')), 30000);
  await until('it rings on the locked phone', () => find('Answer'), 15000); await picture('11-rings-locked');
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

  console.log('\nSomebody whose conversation is muted');
  const holds = async (what) => {
    sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1200); if (find('Check who it is')) { sh('input keyevent BACK'); await sleep(1200); }
    const n = screen().find((x) => /^Ben/.test(x.says));
    sh(`input swipe ${(n.left + n.right) >> 1} ${(n.top + n.low) >> 1} ${(n.left + n.right) >> 1} ${(n.top + n.low) >> 1} 900`); await sleep(1500);
    await press(what, 1200, true);
  };
  await holds('Mute'); sh('input keyevent HOME; input keyevent SLEEP'); await sleep(2000);
  await say('call-start|1|0'); await until('the caller sees that it rings', async () => (await last()).state === 'rings', 20000); await sleep(2500);
  { const all = sh(`dumpsys notification --noredact | grep "NotificationRecord.*${APP}"`);
    check('it is shown and makes no sound', /channel=call /.test(all) && !/channel=ring /.test(all), all);
    check('the screen stays dark', !/mWakefulness=Awake/.test(sh('dumpsys power'))); }
  await say('call-end'); await none(); sh('input keyevent WAKEUP; wm dismiss-keyguard'); await sleep(1000); await holds('Unmute');

  console.log('\nNobody answers, and somebody is slow');
  // Nobody there has the page open, so nobody would notice. Then it doesn't say that it rings.
  await dial('Call'); await sleep(4000); check('it only says that it rings if somebody could notice', !find('Ringing') && !!find(/Calling|Can't reach their phone/)); await hangs(); await none();
  // The page is open now, and doesn't answer.
  await page(link, 'rings');
  await dial('Call'); await sleep(100);
  await until('it says that it rings', () => find('Ringing'), 20000); await picture('16-ringing');
  await hangs(); await none(); await page(link, '');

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
}
await end();
