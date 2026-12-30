// Whether a call goes on when a part of the phone fails: the encoder can't be made, takes pictures and gives none, or a drawing doesn't get in, and the
// decoder can't begin. The app in the emulator is made to fail (CallFaults.java), and it is deleted first.
//
//   node messages/phone/try_faults.mjs emulator-5554 messages.apk allodial-messages brave-browser [FOLDER]
//
// Somebody sends back what comes, so the pictures have to go through the encoder and the decoder. The browser isn't used, and may be any word.
import { APP, begin, check, end, inCall, isSmall, picture, say, screen, sh, sleep, talk, touch, until } from './calls_setup.mjs';

const HERE = `/data/data/${APP}`, LOGS = `/sdcard/Android/data/${APP}/files`;
const put = (path, text) => { sh(`echo '${text}' > ${path}; chown $(stat -c %u:%g ${HERE}) ${path}; restorecon ${path}`); };

/** A call with these faults, and what the app wrote down about it. */
async function call(name, faults, seconds, small = false) {
  put(`${HERE}/no_backup/faults`, `steady 1 ${faults}`);
  sh(`rm -f ${LOGS}/call-*`);
  await talk();
  const video = screen().find((x) => x.says === 'Video call' && x.top < 200);
  if (!video) { check(`${name}: there is Video call`, false, screen().map((x) => x.says)); return null; }
  touch(video);
  await until(`${name}: it is answered`, () => inCall('talking'), 30000);
  // An emulator can do little more than that.
  await say('call-sees|180');
  if (small) {
    await sleep(6000);
    sh('input keyevent HOME');
    await until('it is a small window', isSmall, 15000);
  }
  await sleep(seconds * 1000);
  await picture(`fault-${name.replace(/\W+/g, '-')}`);
  await say('call-end');
  await sleep(4000);
  const all = sh(`cat ${LOGS}/call-*`).split('\n').map((l) => l.split(' '));
  const at = (k, i) => all.filter((l) => l[0] === k).map((l) => Number(l[i]));
  const gap = (t) => t.slice(1).reduce((m, x, i) => Math.max(m, x - t[i]), 0) / 1000;
  const o = { camera: at('c', 2), out: at('e', 3), seen: at('v', 2), events: all.filter((l) => l[0] === '!').map((l) => [Number(l[1]), l.slice(2).join(' ')]) };
  o.gaps = { camera: gap(o.camera), out: gap(o.out), seen: gap(o.seen) };
  const last = Math.max(...o.camera, 0), late = (t) => t.filter((x) => x > last - 5e6).length;
  o.end = { out: late(o.out), seen: late(o.seen) };
  console.log(`     ${name}: longest gap camera ${o.gaps.camera.toFixed(0)} ms, encoded ${o.gaps.out.toFixed(0)} ms, seen ${o.gaps.seen.toFixed(0)} ms; in the last 5 s ${o.end.out} encoded, ${o.end.seen} seen`);
  o.events.filter((e) => /fail|gives none|encoder|decoder/.test(e[1])).forEach((e) => console.log(`       ${((e[0] - o.camera[0]) / 1e6).toFixed(2)} s ${e[1]}`));
  check(`${name}: pictures go out at the end`, o.end.out > 5, o.end);
  check(`${name}: and they are seen`, o.end.seen > 5, o.end);
  return o;
}
const has = (o, what) => !!o?.events.some((e) => what.test(e[1]));

try {
  await begin();
  await say('echo|quiet');
  await talk();
  sh(`am force-stop ${APP}`);
  sh(`mkdir -p ${HERE}/shared_prefs`);
  const kept = sh(`cat ${HERE}/shared_prefs/calls.xml 2>/dev/null`);
  put(`${HERE}/shared_prefs/calls.xml`, kept.includes('</map>') ? kept.replaceAll('\n', ' ').replace('</map>', '<boolean name="log" value="true" /></map>') : '<map><boolean name="log" value="true" /></map>');
  await talk();
  await until('they find each other again', async () => (await say('state')).includes('connected'));

  await call('nothing fails', '', 12);
  let o = await call('the encoder fails once', 'make 1', 12);
  check('it was made to fail', has(o, /made to fail: make/));
  o = await call('the encoder fails three times', 'make 3', 20);
  check('another one came', has(o, /so another one comes/));
  o = await call('the encoder gives nothing', 'mute 1', 20);
  check('that was noticed', has(o, /takes pictures and gives none/));
  console.log(`     the camera's thread ${o?.gaps.camera > 700 ? 'stood still and went on' : 'never stood still, so this shows nothing about a hang'}`);
  o = await call('a drawing does not get in', 'draw 1', 12);
  check('a new encoder came', has(o, /encoder \d \d+ lines failed/));
  o = await call('the decoder cannot begin twice', 'begin 2', 20);
  check('it failed twice and asked for another picture', o?.events.filter((e) => /made to fail: begin/.test(e[1])).length === 2 && has(o, /decoder can't go on/), o?.events);
  // Every start takes as long as on a phone that has much to do. If it was given up before, it would begin again and again.
  o = await call('the decoder begins slowly', 'late 100', 12);
  check('it was slow, and not ended for that', has(o, /made to fail: late/) && !has(o, /the decoder is stuck/), o?.events);
  // The page stays there after that, so it is the last one.
  await call('in the small window', '', 12, true);
} catch (e) { check('no error', false, e.stack); }
await end();
