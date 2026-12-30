// What belongs to calls beside talking: a second call, an ordinary one, waiting, a camera that is turned on later, declining with a message, calling
// back. The app in the emulator is deleted first.
//
//   node messages/phone/try_more.mjs emulator-5554 messages.apk allodial-messages brave-browser [FOLDER]
//
// The files and ports are those of try_calls.mjs, and 7643 for the page of the second person. The emulator's own modem makes the ordinary call. A Bluetooth headset can't be tried here.
import { APP, adb, another, begin, check, end, find, inCall, last, none, page, picture, press, say, screen, sh, sleep, talk, touch, until } from './calls_setup.mjs';

try {
  await begin();
  const link = /http:\S+/.exec(await say('calls|7642'))[0];
  const cem = await another('Cem', '3');
  const his = async () => JSON.parse(await cem('call-state|0|0'));
  const telecom = () => sh('dumpsys telecom');

  console.log('\nHe calls, and is declined with a message');
  sh('input keyevent HOME'); await talk(); await sleep(500);
  await say('call-start|1|0'); await until('it rings', () => find('Answer'), 20000); await picture('01-incoming');
  check('Android knows that a call comes in', /allodialmessages/.test(telecom()));
  sh('input keyevent VOLUME_DOWN'); await sleep(1200);
  { const all = sh(`dumpsys notification --noredact | grep "NotificationRecord.*${APP}" | grep -v ranker_group`);
    check('the volume key silences it', /channel=call /.test(all) && !/channel=ring /.test(all), all); }
  check('it can still be answered', !!find('Answer'));
  await press('Decline with a message', 1000); await picture('02-messages'); await press("I'll call you back.", 100);
  await until('he is told', async () => (await last()).why === 'declined');
  await until('he gets the message', async () => (await say('talk|1')).includes("I'll call you back."), 40000);
  await none();

  console.log('\nCalling back from a missed call');
  sh('input keyevent HOME'); await sleep(800); await say('call-start|1|0'); await sleep(3500); await say('call-end'); await sleep(2500);
  sh('cmd statusbar expand-notifications'); await sleep(1500); await picture('03-missed');
  await page(link, 'answer');
  sh('cmd statusbar expand-notifications'); await sleep(1500);
  await press(/^call back$/i, 500); await until('they talk', () => inCall('talking'), 40000);

  console.log('\nHe turns on the camera in a voice call');
  await say('call-picture|1|0'); await until('it is asked first', () => find('Watch'), 20000); await picture('04-camera-asked');
  await press('Watch', 1500); check('it is decided', !find('Watch')); await picture('05-watching'); await say('call-picture|0|0');

  console.log('\nSomebody else calls');
  await cem.page(7643, 'sound');
  await cem('call-start|1|0'); await until('it knocks', () => find('Hold and answer'), 20000); await picture('06-second');
  await until('he hears that it rings', async () => (await his()).state === 'rings');
  await press('Hold and answer', 500);
  await until('they talk', async () => (await his()).state === 'talking');
  await until('the first one waits', async () => (await last()).their_held === true);
  await sleep(1000); await picture('07-one-waits');
  await press('Switch', 500); await until('they change places', async () => (await last()).their_held === false && (await his()).their_held === true);
  await say('call-end'); await until('the other one goes on by itself', async () => (await his()).their_held === false, 20000);
  await sleep(1500); await picture('08-goes-on');

  console.log('\nBack in the app');
  sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1800); await picture('09-strip');
  const strip = find('Back to the call with Cem'); check('the app leads back to the call', !!strip); if (strip) touch(strip); await sleep(1500);
  check('it is there again', /CallPage/.test(sh('dumpsys activity activities | grep ResumedActivity')));

  console.log('\nAn ordinary call');
  adb('emu', 'gsm', 'call', '5550100'); await sleep(5000); await picture('10-ordinary');
  sh('input keyevent CALL'); await until('ours waits', async () => (await his()).their_held === true, 25000);
  await sleep(1500); await picture('11-ours-waits');
  adb('emu', 'gsm', 'cancel', '5550100');
  await sleep(4000); sh(`am start -n ${APP}/.CallPage`); await sleep(1500);
  if ((await his()).their_held) { await picture('12-go-on'); await press('Go on', 500); }
  await until('ours goes on', async () => (await his()).their_held === false, 25000);

  console.log('\nThe buttons of the notification');
  sh('input keyevent HOME'); await sleep(1000); sh('cmd statusbar expand-notifications'); await sleep(1500); await picture('13-notification');
  // The clock in it never stands still for a second, and without that the tool that reads the screen gives nothing. So these are places.
  // The buttons were seen from 400 to 447. A touch at 455 went past them once, though it had met them before.
  const mutes = () => sh('input tap 270 438');
  mutes(); await until('he sees that the microphone is off', async () => (await his()).their_muted === true);
  await sleep(1200); await picture('14-muted');
  mutes(); await until('and that it is on again', async () => (await his()).their_muted === false); sh('cmd statusbar collapse'); await sleep(800);
  // A short press hangs up, as Android does it for all calls, and a long one turns off the microphone.
  sh('input keyevent HEADSETHOOK'); await until('the button of a headset hangs up', async () => (await his()).state !== 'talking', 15000);
  await cem('call-end').catch(() => {}); await none();
  check('Android has no call left', !/mState=(ACTIVE|ON_HOLD|RINGING)/.test(telecom()));

  console.log('\nThe list of calls');
  const list = async () => {
    for (let i = 0; i < 12 && !find('Settings'); i++) {
      if (i) { sh('input keyevent BACK'); await sleep(1200); }
      sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500);
    }
    await press('Settings', 1500);
    // It is touched only once it stands still and is clear of the system's own buttons. Otherwise the touch may go to those, and home.
    // The system's buttons begin at 1116 with large letters, and lower otherwise.
    const clear = (n) => (n.top + n.low) / 2 < 1090;
    let was = -1, n;
    await until('there is a line for it', async () => {
      n = find('Recent calls');
      if (n && clear(n) && n.top === was) return true;
      was = n ? n.top : -1;
      if (!n) { sh('input swipe 270 900 270 400 300'); await sleep(600); } else if (!clear(n)) { sh('input swipe 270 800 270 600 400'); await sleep(600); }
      return false;
    });
    console.log(`     the line is from ${n?.top} to ${n?.low}`);
    await press('Recent calls', 1500);
  };
  await list(); await picture('15-list'); check('the calls are in it', screen().filter((n) => /^(Voice call|Missed call|They|You|No answer)/.test(n.says)).length >= 3, screen().map((n) => n.says));

  /** No button lies under another one, however large the letters are. */
  const apart = (words) => {
    const all = screen(), n = [...words, 'Hang up'].map((w) => find(w, all));
    check('its buttons are apart', n.every(Boolean) && n.every((a, i) => n.every((b, k) => i >= k || a.right <= b.left || b.right <= a.left || a.low <= b.top || b.low <= a.top)), n);
  };
  // The page that answers for him still runs.
  for (const [name, on, off] of [['dark', 'cmd uimode night yes', 'cmd uimode night no'], ['large', 'settings put system font_scale 2.0; wm density 280', 'settings put system font_scale 1.0; wm density 210']]) {
    console.log(`\nPages: ${name}`);
    sh(on); await sleep(2500); await list(); await picture(`20-${name}-list`);
    // The app stays open. What rings on top of the first page is only in the picture 14 of try_calls.mjs, since its window can't be read.
    await say('call-start|1|0'); await until('it rings', () => find('Answer'), 20000); await press('Answer', 500); await until('they talk', () => inCall('talking'), 20000);
    await say('call-picture|1|0'); await until('it is asked first', () => find('Watch'), 20000); apart(['Watch', 'Turn on my camera']); await picture(`21-${name}-camera`); await say('call-picture|0|0'); await sleep(800);
    await cem('call-start|1|0'); await until('it knocks', () => find('Hold and answer'), 20000); apart(['Hold and answer', 'End and answer', 'Decline']); await picture(`22-${name}-second`);
    await press('Hold and answer', 1500); await picture(`23-${name}-one-waits`);
    sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1800); await picture(`24-${name}-strip`);
    await cem('call-end').catch(() => {}); await sleep(1500); await say('call-end').catch(() => {}); await none(); sh(off); await sleep(2500);
  }

  const crash = sh('logcat -d -b crash');
  check('nothing crashed', !crash.includes(APP), crash.slice(0, 2000));
} catch (e) {
  check('it got to the end', false, e.stack);
  await picture('error');
}
await end();
