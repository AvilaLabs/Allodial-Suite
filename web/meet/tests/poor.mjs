// How late voices and pictures are over a poor network. For a machine that nobody uses, since it changes the network inside of it: sudo is needed.
//   node web/meet/tests/poor.mjs SECONDS "ONE-WAY-MS LOSS-%[ RATE]" ...
import { execSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { secp } from './lead.mjs';
const R = fileURLToPath(new URL('../../..', import.meta.url)), Meet = createRequire(import.meta.url)('../line.js'), wasm = readFileSync(R + 'web/meet/engine.wasm');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), hex = (b) => Buffer.from(b).toString('hex'), net = (s) => execSync('sudo ' + s, { stdio: 'pipe' });
const [seconds, ...kinds] = process.argv.slice(2);
net('ip link set lo mtu 1500'); net('ethtool -K lo tso off gso off gro off');
let port = 7690;
for (const kind of kinds) {
  const [ms, loss, rate] = kind.split(' '), at = port++, lead = secp.secret(), link = Uint8Array.from([1, ...secp.point(lead)]), first = (await Meet.engine(wasm))(0, link, lead);
  const p = spawn((process.env.CARGO_TARGET_DIR || R + 'target') + '/debug/examples/meet', [at, 'free', hex(first.slice(32, 48)), createHash('sha256').update(first.slice(48)).digest('hex')], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => p.stdout.once('data', r));
  net(`tc qdisc replace dev lo root netem delay ${ms}ms loss ${loss}% limit 10000${rate ? ` rate ${rate}` : ''}`);
  const late = [[], [], []], sent = [0, 0, 0], all = []; let measure = false, need = true; const wants = [];
  for (let i = 0; i < 4; i++) {
    const heard = new Map(), x = { gaps: [], seen: new Map() };
    x.line = new Meet.Line({ ask: await Meet.engine(wasm), url: `ws://127.0.0.1:${at}/meet/line`, link, name: 'P' + i, on: { changed() {}, chat() {}, over: (w) => console.log('over', w), send: (s, how) => { if (i === 0 && s === 2 && how === 2) need = true; if (s === 1 && how === 2) wants[i] = true; },
      frame: (seat, stream, flags, b) => { if (!measure) return; const l = performance.now() - new DataView(b.buffer, b.byteOffset).getFloat64(0); late[stream].push(l); if (stream === 0) { const k = heard.get(seat) || []; k.push([performance.now(), l]); heard.set(seat, k); } } } });
    x.heard = heard; all.push(x);
  }
  for (let i = 0; i < 200 && !all.every((x) => x.line.people.size === 3); i++) await sleep(50);
  await sleep(2000);
  for (const x of all) x.line.want([...x.line.people.keys()].map((s) => [s, 1]).concat(x === all[0] ? [] : [[all[0].line.seat, 2]]));
  await sleep(1500);
  const say = (x, stream, flags, n) => { const b = Buffer.alloc(n); b.writeDoubleBE(performance.now(), 0); x.line.send(stream, flags, b); if (measure) sent[stream]++; };
  const start = performance.now(); let n = 0;
  while (performance.now() - start < seconds * 1000 + 3000) {
    measure = performance.now() - start > 3000;
    for (const [i, x] of all.entries()) { say(x, 0, 0, 80); if (n % 3 === 0) { const whole = wants[i]; wants[i] = false; say(x, 1, whole ? 1 : n % 6 ? 2 : 0, whole ? 6000 : 1200); } }
    if (n % 2 === 0) { const good = all[0].line.share, whole = need; need = false; say(all[0], 2, whole ? 1 : n % 4 ? 2 : 0, Math.round((whole ? 40000 : 6000) * good)); }
    n++; await sleep(Math.max(0, start + n * 20 - performance.now()));
  }
  await sleep(1500);
  const part = (l, p) => (l.sort((a, b) => a - b), Math.round(l[Math.min(l.length - 1, Math.floor(l.length * p))] ?? -1));
  const receivers = [12, 12, 3], runs = all.flatMap((x) => [...x.heard.values()]), minutes = runs.length * seconds / 60;
  // With so much kept ready, how much of a voice would be missing, and how often for longer than 200 ms.
  const ready = [60, 100, 150, 200, 300].map((b) => {
    let missing = 0, holes = 0;
    for (const r of runs) { let hole = 0; for (const [, l] of r) { if (l > +ms * 2 + b) { missing++; hole++; } else { if (hole >= 10) holes++; hole = 0; } } }
    return `${b} ms: ${(missing / late[0].length * 100).toFixed(2)} %, ${(holes / minutes).toFixed(2)} a minute`;
  });
  console.log(`== ${ms} ms one way, ${loss} % lost${rate ? ', ' + rate : ''}`);
  ['voice', 'small', 'big'].forEach((s, i) => console.log(`${s}: ${(late[i].length / (sent[i] * receivers[i] / (i === 2 ? 1 : 4)) * 100).toFixed(1)} % came, half within ${part(late[i], 0.5)}, 95 % ${part(late[i], 0.95)}, 99 % ${part(late[i], 0.99)}, all ${part(late[i], 1)} ms`));
  console.log('missing with this much ready, and holes over 200 ms: ' + ready.join(' | ') + ` | large ones at ${Math.round(all[0].line.share * 100)} %`);
  for (const x of all) x.line.leave();
  net('tc qdisc del dev lo root'); await sleep(300); p.kill();
}
