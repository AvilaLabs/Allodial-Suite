// Where the picture of a call stood still, from the file that the phone wrote (CallLog.java), and from Ben's if he sent the pictures back and
// wrote it down too (echo|log).
//
//   node gaps.mjs call-1766000000.txt [ben.log] [at least so many ms, 100 if nothing is given]
//
// Each picture that came is followed back: seen, decoded, given to the decoder, complete, and with Ben's file left Ben, reached Ben, left the
// phone, encoded, from the camera. For each gap it says how large it was at each of these places, and where it began.
import { readFileSync } from 'node:fs';

const [mine, ...more] = process.argv.slice(2);
const least = Number(more.find((m) => /^\d+$/.test(m)) || 100), theirs = more.find((m) => !/^\d+$/.test(m));
const lines = (f) => readFileSync(f, 'utf8').split('\n').map((l) => l.split(' ')).filter((l) => l.length > 1);

/** What one of the two knows: for each number when it was given to be sent, left, was complete and went to the decoder, on its own clock. */
function read(all) {
  const o = { sent: new Map(), left: new Map(), came: new Map(), looked: new Map(), from: new Map(), missed: [], asked: [] };
  let mark;
  for (const [k, ...v] of all) {
    const n = v.map(Number);
    if (k === 's') { o.sent.set(n[0], n[4]); if (mark !== undefined) o.from.set(n[0], mark); mark = undefined; }
    if (k === 'z') o.left.set(n[0], n[1]);
    if (k === 'r') o.came.set(n[0], n[5]);
    if (k === 'l') o.looked.set(n[0], n[1]);
    if (k === 'b') mark = n[0];
    if (k === 'x') o.missed.push(n[0]);
    if (k === 'w') o.asked.push(v[1]);
  }
  return o;
}

const all = lines(mine), core = read(all), ben = theirs && read(lines(theirs));
// The core has its own clock. `K` is the phone's right before the core says its own.
let shift, seen = [], taken = [], coded = [], decoded = new Map(), left = {}, events = [], waits = 0;
for (let i = 0; i < all.length; i++) {
  const [k, ...v] = all[i], n = v.map(Number);
  if (k === 'K' && all[i + 1]?.[0] === 'k') { const s = n[0] - Number(all[i + 1][1]); shift = shift === undefined ? s : Math.min(shift, s); }
  if (k === 'k') waits = Math.max(waits, n[1]);
  if (k === 'v') seen.push(n);
  if (k === 'c') taken.push(n[1]);
  if (k === 'e') coded.push([n[1], n[2]]);
  if (k === 'd') decoded.set(n[0], [n[1], n[2]]);
  if (k === 'o') left[v[1]] = (left[v[1]] || 0) + 1;
  if (k === '!') events.push([n[0], v.slice(1).join(' ')]);
}
const before = (list, at, of) => { let a = 0, b = list.length; while (a < b) { const m = (a + b) >> 1; if (of(list[m]) <= at) a = m + 1; else b = m; } return list[a - 1]; };

/** When a picture was at each place, the last place first. Times of one place are only compared with each other. */
function way(n, at) {
  const w = [['seen', at], ['decoded', decoded.get(n)?.[1]], ['given to the decoder', decoded.get(n)?.[0]], ['complete', core.came.get(n)]];
  if (!ben) return w;
  const m = ben.from.get(n), sent = core.sent.get(m), e = sent === undefined ? undefined : before(coded, sent + shift + 1000, (x) => x[1]);
  return [...w, ['left Ben', ben.left.get(n)], ['reached Ben', ben.came.get(m)], ['left the phone', core.left.get(m)], ['encoded', e?.[1]], ['into the encoder', e?.[0]],
    ['from the camera', e && before(taken, e[0], (x) => x)]];
}

seen = seen.filter((v) => v[0] >= 0);
const why = {}, start = seen[0]?.[1];
let gaps = 0;
for (let i = 1; i < seen.length; i++) {
  const [n, at] = seen[i], [p, was] = seen[i - 1], gap = (at - was) / 1000;
  if (gap < least) continue;
  gaps++;
  const a = way(p, was), b = way(n, at);
  const each = b.map(([name, t], j) => [name, (t - a[j][1]) / 1000]).filter((x) => Number.isFinite(x[1]));
  // It began at the earliest place that has most of it already, without a place after that where it was gone.
  let first = 0;
  while (first + 1 < each.length && each[first + 1][1] >= gap * 0.6) first++;
  why[each[first][0]] = (why[each[first][0]] || 0) + 1;
  const near = events.filter((e) => e[0] > was - 1.5e6 && e[0] < at + 1.5e6).map((e) => e[1]);
  console.log(`${((at - start) / 1e6).toFixed(1)} s: ${Math.round(gap)} ms, began at: ${each[first][0]}, ${n - p - 1} between not seen\n   ${each.map(([k, g]) => `${k} ${Math.round(g)}`).join(', ')}${near.length ? '\n   near it: ' + near.join('; ') : ''}`);
}
const long = seen.length > 1 ? (seen.at(-1)[1] - start) / 1e6 : 0;
console.log(`\n${seen.length} pictures seen in ${long.toFixed(0)} s, ${gaps} gaps of ${least} ms or more. They began at: ${JSON.stringify(why)}`);
console.log(`left out before the encoder: ${JSON.stringify(left)}, never decoded: ${core.missed.length}, whole ones asked for: ${core.asked.length}, longest wait for the core: ${(waits / 1000).toFixed(1)} ms`);
for (const [at, e] of events.filter((e) => e[1] === 'froze')) {
  const near = seen.slice(1).map((v, i) => [(v[1] - seen[i][1]) / 1000, v[1]]).filter((g) => g[1] > at - 3e6 && g[1] < at + 1e6).map((g) => g[0]);
  console.log(`"froze" at ${((at - start) / 1e6).toFixed(1)} s, longest gap in the 3 s before: ${Math.round(Math.max(0, ...near))} ms`);
}
