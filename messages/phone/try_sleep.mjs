// Whether the app in an emulator rings when nobody has touched the phone for a while. The app there is deleted first.
//
//   node messages/phone/try_sleep.mjs emulator-5554 messages.apk allodial-messages none [FOLDER]
//
// It takes the same files as try_calls.mjs and needs no browser. Android is told that the phone lies there unplugged and asleep, which cuts the
// network of ordinary apps and holds back their alarms. The processor of an emulator never stops, though, so whether a packet wakes a real phone can only
// be seen on one. It takes about an hour.
import { APP, HERE, adb, apk, begin, check, end, find, hostAgain, inCall, last, on, picture, press, put, say, screen, sh, sleep, state, talk, until } from './calls_setup.mjs';

const doze = () => { sh('input keyevent SLEEP; dumpsys battery unplug; dumpsys deviceidle enable; dumpsys deviceidle force-idle deep'); };
const wake = () => { sh('dumpsys deviceidle unforce; dumpsys battery reset; input keyevent WAKEUP; wm dismiss-keyguard'); };
const dozes = () => /mState=IDLE/.test(sh('dumpsys deviceidle | grep mState='));
const rang = [];
/** The other one calls, and gives up as soon as it rings here or the time is over. */
async function call(what, most = 45000) {
  const t = Date.now();
  await say('call-start|1|0');
  let is = '';
  while (Date.now() - t < most && !['rings', 'over'].includes(is = (await last()).state)) await sleep(20);
  const took = Date.now() - t, shown = /category=call/.test(sh(`dumpsys notification --noredact | grep -A25 "NotificationRecord.*${APP}"`));
  if (is === 'rings') rang.push(took);
  check(`${what}: it rings (${took} ms)`, is === 'rings' && shown, [is, shown, await last()]);
  await say('call-end').catch(() => {});
  await until('and that is over', async () => { await say('call-seen').catch(() => {}); return !(await on()); }, 10000);
  await sleep(3200);
  return is === 'rings';
}
/** When the last missed call was shown, by the clock of the phone. */
const missed = () => Math.max(0, ...sh('dumpsys notification --noredact').split('NotificationRecord(').filter((n) => n.includes(APP) && /missed call/i.test(n)).map((n) => Number(/mRankingTimeMs=(\d+)/.exec(n)?.[1])));
const pid = () => sh(`pidof ${APP}`).trim();
/** The system ends the app, and starts it again. It reads then what shall go wrong (CallFaults.java). */
async function again(what) { const p = pid(); sh(`kill -9 ${p}`); await until(what, () => pid() && pid() !== p, 120000); await sleep(4000); }
const mine = () => Number(/userId=(\d+)|appId=(\d+)/.exec(sh(`dumpsys package ${APP} | grep -m1 -E "userId=|appId="`))?.slice(1).find(Boolean));
/** The connections of the app to the host, by the port on this end. */
const ports = () => [...sh(`cat /proc/net/tcp /proc/net/tcp6`).matchAll(/:([0-9A-F]{4}) [0-9A-F]+:1DD8 01 .{8}:.{8} .{11} .{8}\s+(\d+)/g)].filter((m) => Number(m[2]) === mine()).map((m) => parseInt(m[1], 16));
/** From now on nothing gets through on the connections that the app has, and nobody is told. */
const cut = () => {
  const all = ports();
  for (const p of all) for (const c of ['iptables', 'ip6tables']) sh(`${c} -A OUTPUT -p tcp --sport ${p} -j DROP; ${c} -A INPUT -p tcp --dport ${p} -j DROP`);
  return all;
};
/** Seconds until the alarm of the app, or nothing if it has none. */
const alarm = () => {
  const now = Number(sh('cat /proc/uptime').split(' ')[0]);
  const all = [...sh('dumpsys alarm').matchAll(/Alarm\{\S+ type 2 origWhen \d+ whenElapsed (\d+) (\S+?)\}/g)].filter((m) => m[2] === APP).map((m) => Number(m[1]) / 1000 - now);
  return all.length ? Math.min(...all) : null;
};

try {
  await begin([]);
  check('it receives from the start', /ServiceRecord.*\.Stay/.test(sh(`dumpsys activity services ${APP}`)));
  console.log('\nIt asks for what it needs');
  sh('input keyevent BACK'); await sleep(1200);
  await until('the list says so', () => find('Let calls and messages reach you')); await picture('50-list');
  sh('input keyevent HOME'); await sleep(1500);
  { const t = Date.now(); await say('call-start|1|0'); await until('the other phone is reached', async () => (await last()).reached);
    await sleep(3000); const s = await last(); check('without notifications nobody claims that it rings', s.state === 'calling' && !s.rang, [s, Date.now() - t]);
    await say('call-end'); await sleep(3000); await say('call-seen'); }
  sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500);
  await press('Let calls and messages reach you', 1500); await picture('51-asks'); await press('Allow', 1500); await picture('52-notifications');
  await press(/^allow$/i, 1800); await picture('53-battery'); await press(/^allow$/i, 1800); await picture('54-done');
  check('Android has exempted the app', sh('dumpsys deviceidle whitelist').includes(APP));
  check('nothing is left to ask', !find('Let calls and messages reach you') && !find('Calls may not reach you'), screen().map((n) => n.says));

  console.log('\nSomebody has taken something away again');
  wake(); sh(`dumpsys deviceidle whitelist -${APP}`); await talk(); sh('input keyevent BACK'); await sleep(2500);
  await until('the app has noticed', () => find('Calls may not reach you')); await picture('55-broken');
  sh(`dumpsys deviceidle whitelist +${APP}`); sh('input keyevent HOME'); await sleep(500); sh(`am start -W -n ${APP}/.MainActivity`); await sleep(3000);
  check('and that it is right again', !find('Calls may not reach you'));

  console.log('\nA call for trying');
  sh('input keyevent HOME'); await sleep(500); sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500);
  await press('Settings', 1500); await press('Calls', 1500, true); await press('Does this phone ring?', 1800); await picture('56-try'); await press('Call this phone', 1500); doze();
  await until('it rings', () => /category=call/.test(sh(`dumpsys notification --noredact | grep -A25 "NotificationRecord.*${APP}"`)), 40000); await sleep(1500); await picture('57-test-call');
  // Android asks for the microphone, so the test call still rings when the phone sleeps, and that silences it. The next call may not inherit that.
  await press('Answer', 1000); await picture('58-it-works'); await sleep(3000);

  console.log('\nThe phone sleeps');
  sh('input keyevent HOME'); doze(); await sleep(5000);
  check('Android says that it sleeps', dozes(), sh('dumpsys deviceidle | grep mState='));
  await call('right after');
  for (const [name, a, b] of [['an app that is hardly used', `am set-standby-bucket ${APP} rare; am set-inactive ${APP} true`, `am set-standby-bucket ${APP} active; am set-inactive ${APP} false`],
    ['battery saver', 'settings put global low_power 1', 'settings put global low_power 0'], ['data saver', 'cmd netpolicy set restrict-background true', 'cmd netpolicy set restrict-background false']]) {
    sh(a); doze(); await sleep(4000); await call(name); sh(b);
  }

  console.log('\nA quiet connection dies without a word');
  doze(); await sleep(3000);
  { const t = Date.now(), old = cut(); console.log(`     its connections: ${old}`);
    await until('the app has a new one', () => { const p = ports(); return p.length && p.some((x) => !old.includes(x)); }, 1000000);
    console.log(`     after ${Math.round((Date.now() - t) / 1000)} s`); await sleep(1500); await call('over the new one');
    sh('iptables -F; ip6tables -F'); }

  console.log('\nIt dies while the phone reads the messages');
  // Without an answer the connection gives itself up shortly before the alarm. On a phone that sleeps this time stands still with the processor, and
  // only the alarm is left. The processor of an emulator never stops, so the app is told to act as if it did.
  put(`${HERE}/no_backup/faults`, 'stopped 1'); await again('it runs as if the processor stopped');
  doze(); await sleep(3000); await call('it still rings then');
  // The alarm moves on with each answer, so the connection has to die some time before.
  { let left = null; await until('the alarm is near', () => { left = alarm(); return left > 40 && left <= 60; }, 1400000);
    const at = Date.now() + left * 1000, before = async (s) => { await sleep(Math.max(0, at - s * 1000 - Date.now())); };
    console.log(`     ${Math.round(left)} s before the alarm, its connections: ${cut()}`);
    // Somebody looks at the phone, so the messages have a new connection. That one dies as well, and each time the screen goes off, the app reads.
    // The two of them take longer than somebody lets it ring.
    await before(14); wake(); await before(8); console.log(`     and then ${cut()}`);
    sh('input keyevent SLEEP'); await sleep(700); sh('input keyevent WAKEUP'); await sleep(700); doze(); await before(3);
    check('the alarm is still to come', at - Date.now() > 1000, at - Date.now());
    await call('although it reads'); sh('iptables -F; ip6tables -F'); }
  sh(`rm ${HERE}/no_backup/faults`); await again('it runs as always');

  console.log('\nWhat happens to a phone');
  sh('svc wifi disable'); await sleep(6000); doze(); await call('without Wi-Fi, over mobile data');
  sh('svc wifi enable'); await sleep(12000); doze(); await call('back in the Wi-Fi');
  sh('svc wifi disable; svc data disable'); await sleep(4000);
  const before = missed();
  { await say('call-start|1|0'); await until('no network: the caller is told', async () => { const s = await last(); return s.state === 'over' && s.why === 'failed' && !s.reached; }, 60000); await say('call-seen'); }
  sh('svc wifi enable; svc data enable');
  await until('the missed call is shown when it is back', () => missed() > before, 60000); await sleep(3000);
  doze(); await call('back in the network');
  await hostAgain(20000); await sleep(3000); await until('the server was gone for a while, and the app is back', () => ports().length > 0, 200000); await sleep(1500);
  await call('after that');
  await again('the system ended it, and it runs again'); doze(); await call('after its end');
  check('a new version is put on it', /Success/.test(adb('install', '-r', apk))); await until('it runs', () => pid(), 60000); await sleep(5000); doze(); await call('with the new version');
  adb('reboot'); await sleep(15000); adb('wait-for-device'); await until('the phone was started again', () => sh('getprop sys.boot_completed').trim() === '1', 240000);
  adb('root'); await sleep(2000); adb('wait-for-device'); sh('input keyevent WAKEUP; wm dismiss-keyguard'); await until('it runs', () => pid(), 120000); await sleep(8000); doze(); await call('after that');

  console.log('\nTen quiet minutes');
  sh('dumpsys batterystats --reset; dumpsys batterystats enable full-wake-history'); doze();
  { const t = Date.now(); while (Date.now() - t < 600000) await sleep(5000);
    check('it still sleeps', dozes()); const s = sh(`dumpsys batterystats ${APP}`);
    console.log([...s.matchAll(/^.*(?:Wake lock .*messages:\S+.*|Wi-?Fi .*(?:received|sent).*|Wakeup alarm.*|TOTAL wake.*)$/gmi)].map((m) => `     ${m[0].trim()}`).join('\n')); }
  await call('after ten minutes');
  // Long enough for the phone to be asleep again.
  await sleep(90000); await say('write|1|Good night||0|0'); await sleep(2000);
  { const t = Date.now(); await until('a message is shown', () => /new message/i.test(sh('dumpsys notification --noredact')), 1100000); const s = Math.round((Date.now() - t) / 1000);
    check(`it was shown ${s} s after it was written`, s < 30 && dozes(), sh('dumpsys deviceidle | grep mState='));
    // Many calls were missed before, one of them without a network. None of them counts as a message.
    const says = /android\.text=String \((.*new message.*)\)/i.exec(sh('dumpsys notification --noredact'))?.[1]; check(`it says "${says}"`, /^New message, \d+ missed calls$/.test(says)); }

  console.log('\nThe other one can\'t be reached');
  wake(); await talk(); await say('quit').catch(() => {});
  { const n = screen().find((x) => x.says === 'Call' && x.top < 200); sh(`pm grant ${APP} android.permission.RECORD_AUDIO`); if (n) sh(`input tap ${(n.left + n.right) >> 1} ${(n.top + n.low) >> 1}`); }
  await until('the app says so', () => find("Can't reach their phone"), 40000); await picture('59-not-reached');
  await until('and offers a message', () => find('Voice message'), 70000); await picture('60-leave'); await press('Voice message', 2500); await picture('61-speaks');
  check('it records', !!find('Send'), screen().map((n) => n.says));

  console.log(`\n${rang.length} times it rang, after ${Math.min(...rang)} to ${Math.max(...rang)} ms`);
  const crash = sh('logcat -d -b crash');
  check('nothing crashed', !crash.includes(APP), crash.slice(0, 2000));
} catch (e) {
  check('it got to the end', false, e.stack);
  await picture('error');
}
wake(); sh('iptables -F; ip6tables -F; settings put global low_power 0; svc wifi enable; svc data enable');
await end();
