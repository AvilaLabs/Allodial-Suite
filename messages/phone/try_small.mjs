// The small window of a call: how the page shrinks to it, and that the call goes on in it without a picture of theirs too.
//
//   node messages/phone/try_small.mjs emulator-5554 messages.apk allodial-messages brave-browser [FOLDER]
//
// The rest is as in try_calls.mjs. With a folder it also keeps a film of leaving and coming back.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { APP, adb, begin, check, end, find, inCall, isSmall, last, page, picture, say, screen, seen, serial, sh, shots, sleep, talk, touch, until } from './calls_setup.mjs';

const SDK = process.env.ANDROID_SDK || join(process.env.HOME, 'Android/Sdk');
/** Films the screen while something is done. */
async function film(name, f) {
  const p = spawn(join(SDK, 'platform-tools/adb'), ['-s', serial, 'shell', `screenrecord --time-limit 7 /data/local/tmp/${name}.mp4`], { stdio: 'ignore' });
  await sleep(1200); await f(); await new Promise((r) => p.once('exit', r)); await sleep(300);
  if (shots) adb('pull', `/data/local/tmp/${name}.mp4`, join(shots, `${name}.mp4`));
}
const home = () => sh('input keyevent HOME');
/** Touches the small window, and then the button in its middle, as somebody does who wants the call back. */
const back = async () => {
  const at = /mBounds=Rect\((-?\d+), (-?\d+) - (-?\d+), (-?\d+)\)/.exec(sh('dumpsys activity activities | grep -A12 "mode=pinned"'))?.slice(1).map(Number);
  if (!check('the small window has a place', at)) return;
  const tap = `input tap ${(at[0] + at[2]) >> 1} ${(at[1] + at[3]) >> 1}`;
  sh(tap); await sleep(900); sh(tap);
  await until('it is large again', () => !isSmall());
};
const dial = async (what) => { await talk(); const n = screen().find((x) => x.says === what && x.top < 200); if (n) touch(n); else check(`there is ${what}`, false, screen().map((x) => x.says)); };
/** Pictures of the app that arrive at the other one in some seconds. */
const goes = async (ms) => { const a = seen?.pictures.length || 0; await sleep(ms); return (seen?.pictures.length || 0) - a; };

const late = setTimeout(() => { check('it ends within nine minutes', false); end(); }, 540000);
try {
  await begin();
  const link = /http:\S+/.exec(await say('calls|7646'))[0];

  console.log('\nLeaving while it rings');
  await dial('Video call');
  await until('it rings or calls', async () => (await inCall('calling')) || (await inCall('rings')) || (await inCall('incoming')), 20000);
  await sleep(2500); await picture('0-calling'); home();
  await until('it is a small window', isSmall, 8000); await sleep(1500); await picture('1-while-it-rings');
  await page(link, 'answer');
  await until('they talk', () => inCall('talking'), 60000);
  await until('the camera goes on in the small window', () => goes(3000), 40000);
  await sleep(2500); await picture('2-answered');
  await back(); await sleep(2500); await picture('3-large');

  console.log('\nLeaving during a call');
  await film('leaving', async () => { home(); });
  check('it is a small window', isSmall()); await picture('4-small');
  const lines = (await last()).their_lines;
  check('the camera goes on', (await goes(4000)) > 2, lines);
  await film('coming back', back); await picture('5-back');

  console.log('\nWithout a picture of theirs');
  await say('call-picture|0|0'); await sleep(2500);
  home(); await until('it is a small window', isSmall, 8000); await sleep(1500); await picture('6-only-mine');
  await back();
  sh('input tap 270 560'); await sleep(500);
  const n = find('Turn the camera off'); if (n) touch(n);
  await sleep(1500); home(); await sleep(2500);
  check('with the voice alone there is no small window', !isSmall()); check('and the call goes on', await inCall('talking'));
  await say('call-end');
} catch (e) { check('it went through', false, e.stack); }
clearTimeout(late);
await end();
