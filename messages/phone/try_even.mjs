// How even the picture of the app is, without another device's codecs: somebody who only sends back what the app sends. The app in the emulator is
// deleted first.
//
//   node messages/phone/try_even.mjs emulator-5554 messages.apk allodial-messages brave-browser [FOLDER] [SECONDS] [CODEC]
//
// The files and ports are those of try_calls.mjs. The browser isn't used, and may be any word. In an emulator the processors do what a phone has a
// chip for, so its numbers say nothing about a phone. What this shows is that the pictures come back and are counted.
import { APP, begin, check, end, inCall, last, picture, say, screen, sh, sleep, steps, talk, told, touch, until } from './calls_setup.mjs';

const seconds = Number(process.argv[7] || 45), codec = process.argv[8] || '';
try {
  await begin();
  await say(`echo|quiet${codec && `|${codec}`}`);
  await talk();
  const call = screen().find((x) => x.says === 'Video call' && x.top < 200);
  if (call) touch(call); else check('there is Video call', false, screen().map((x) => x.says));
  await until('it is answered', () => inCall('talking'), 30000);
  await sleep(5000); await picture('even-1');
  await sleep(seconds * 1000 - 5000); await picture('even-2');
  const n = JSON.parse(await say('call-numbers'));
  console.log(`     ${JSON.stringify(n)}`);
  await say('call-end');
  await until('the program says what came', () => told.length, 10000);
  told.forEach((l) => console.log(`     ${l}`));
  check('pictures came', /[1-9][\d.]* pictures\/s/.test(told.join()), told);
  await last(); await sleep(3000);
  adbRows(); steps();
} catch (e) { check('no error', false, e.stack); }
await end();

function adbRows() {
  // Only a build for tests lets root look at it.
  const all = JSON.parse(sh(`cat /data/data/${APP}/no_backup/gauge.json`))[0];
  check('the page with what a call takes has it', all.rows.length > 0, all);
  for (const r of all.rows) console.log(`     camera ${r.film}/s, sent ${r.out}/s of ${r.out_lines} (gap ${r.out_gap}, ${r.out_100} > 100, ${r.out_250} > 250, ${r.out_ms} ms, ${r.out_by}), shown ${r.in}/s of ${r.in_lines} (gap ${r.in_gap}, ${r.in_100} > 100, ${r.in_250} > 250, ${r.in_ms} ms, ${r.in_by}), step ${r.step}`);
}
