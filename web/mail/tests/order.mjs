// Several computers put away and tidy up the same mailbox, and this test decides who goes first at each step at the store. Every number makes another
// order, always the same one. In every third one a computer stops for good in the middle of something, and some
// are repeated with a stop after each single step. After each step, every mail that was ever stored
// has to be in a file, and in the end none is stored twice, unless a computer stopped. Without a browser.
//   node web/mail/tests/order.mjs           the usual numbers
//   node web/mail/tests/order.mjs 17 1      one, beginning with 17
//   OTHER=/path/to/web/mail/box.js          some of the computers have that version of Mail
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import { Shelf } from './shelf.mjs';
const need = createRequire(import.meta.url), Mail = need('../files.js');
globalThis.wordsOf = need('../words.js');
need('../box.js');
const Now = Mail.Box, { OTHER } = process.env; let Other = null;
if (OTHER) { need(OTHER); Other = Mail.Box; Mail.Box = Now; }
const FIRST = +(process.argv[2] ?? 1), MANY = +(process.argv[3] ?? 120), t0 = Date.now(), key = (i) => `k${String(i).padStart(5, '0')}`, next = () => new Promise(setImmediate);
const random = (n) => () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const kinds = { steps: 0, stops: 0, three: 0 };

/** Everything that the computers do goes through here one step at a time. */
class Order {
  constructor(seed) { Object.assign(this, { r: random(seed), shelf: new Shelf(), waits: [], keys: new Map(), stored: new Set(), dead: new Set(), wrong: null, n: 0 }); }
  pick(n) { return Math.floor(this.r() * n); }
  chance(p) { return this.r() < p; }
  /** The mails that were in a file once and are in none now. A list only counts together with its letters. */
  lost() {
    const files = [...this.shelf.files.values()], letters = new Set(files.map((f) => / (\S+) letters/.exec(f.name)?.[1])), have = new Set();
    for (const f of files) { const id = / (\S+) list/.exec(f.name)?.[1]; if (/^New/.test(f.name) || (id && letters.has(id))) for (const k of this.keys.get(f.bytes)) have.add(k); }
    for (const k of have) this.stored.add(k);
    return [...this.stored].filter((k) => !have.has(k));
  }
  box(me, Box = Now) {
    const c = this.shelf.computer(me), store = { ...c }; c.away = true; // nobody is told anything, they look when it is their turn
    for (const n of ['list', 'read', 'write', 'remove']) store[n] = async (...a) => {
      await new Promise((go) => this.waits.push({ me, go, n: this.n++ }));
      if (n === 'write' && /^New| list/.test(a[0])) this.keys.set(a[1], [...Mail.files.read(a[1]).rows.keys()]);
      const x = await c[n](...a);
      kinds.steps++;
      if (n === 'write' || n === 'remove') { const l = this.lost(); if (l.length) this.wrong ??= `${l.length} mails are in no file after ${me} did: ${n} ${n === 'write' ? a[0] : ''}`; }
      return x;
    };
    // Which of two files is the better one depends on their names. The clocks of the computers aren't the same, so any of them can be the later one.
    return Object.assign(new Box(store, { wait: 1e9 }), { name: me, id: () => (t0 + this.pick(1e6)).toString(36) + this.pick(36 ** 5).toString(36).padStart(5, '0') });
  }
  /** All of `l` do `what` at the same time. Somebody whose file was taken away in the meantime tries again another time. */
  async all(l, what) {
    let left = 0, failed = null;
    for (const b of l) if (!this.dead.has(b.name)) { left++; b.left = true; what(b).catch((e) => { if (!/isn’t there|isn’t a file of/.test(e.message)) failed = e; }).then(() => { if (b.left) left--; b.left = false; }); }
    for (let still = 0; left && !failed; ) {
      await next();
      this.waits = this.waits.filter((x) => !this.dead.has(x.me));
      if (!left || failed) break;
      // Packing takes one computer longer than the other, so everybody has to be at a step first, or the same number would make different orders.
      if (l.some((b) => b.left && !this.waits.some((x) => x.me === b.name))) { if (++still > 1e6) throw new Error('nothing goes on'); continue; }
      still = 0;
      this.waits.sort((x, y) => (x.me < y.me ? -1 : x.me > y.me ? 1 : x.n - y.n));
      const x = this.waits.splice(this.pick(this.waits.length), 1)[0];
      if (this.stop?.me === x.me && !this.stop.after--) { this.dead.add(x.me); kinds.stops++; const b = l.find((y) => y.name === x.me); if (b.left) left--; b.left = false; } else x.go();
    }
    if (failed) throw failed;
  }
}

async function order(seed, stop) {
  const o = new Order(seed), l = ['one', 'two', 'three'].slice(0, 2 + o.pick(2)).map((me, i) => o.box(me, Other && i !== 1 && o.chance(0.7) ? Other : Now));
  if (l.length > 2) kinds.three++;
  if (stop) o.stop = { me: l[stop.who % l.length].name, after: stop.after };
  else if (seed % 3 === 0) o.stop = { me: l[o.pick(l.length)].name, after: 10 + o.pick(90) };
  await o.all(l, (b) => b.open());
  let top = 0;
  for (let n = 0; n < 6; n++) {
    top += 30 + o.pick(120);
    // Each one gets some of the newest mails, and never exactly the same ones. The numbers are drawn first, so that they don't depend on who is faster.
    const plan = new Map(l.map((b) => [b, Array.from({ length: 3 }, () => { const to = top - o.pick(60); return [o.chance(0.7) ? [Math.max(0, to - 40 - o.pick(140)), to] : null, ['save', 'look', 'tidy'][o.pick(3)]]; })]));
    await o.all(l, async (b) => {
      for (const [some, what] of plan.get(b)) {
        if (some) for (let i = some[0]; i < some[1]; i++) b.add('a1', { key: key(i), about: { f: ['Bo', 'bo@example.com'], t: [], s: `M${i}`, p: '', d: i, n: i }, words: [], letter: deflateRawSync(Buffer.from(`M${i}`)) });
        await b[what](true);
      }
    });
  }
  // Then nothing new comes, and everybody finishes.
  for (const m of l.flatMap((b) => [...b.mails.values()])) m.at = [{ flags: '', a: 'a1', f: 'INBOX' }];
  for (let n = 0; n < 8; n++) for (const what of ['save', 'look', 'tidy', 'look']) await o.all(l, (b) => b[what](true));
  const last = o.box('last');
  await o.all([last], (b) => b.open());
  const alive = l.filter((b) => !o.dead.has(b.name)), hers = new Set(alive.flatMap((b) => [...b.mails.keys()])), twice = [...last.mails.values()].filter((m) => m.packs.filter((p) => p.kind === 'list').length > 1).length;
  if (stop && !o.dead.size) return 'over';
  if (!hers.size) o.wrong ??= 'there was nothing to try';
  if ([...hers].some((k) => !last.mails.has(k))) o.wrong ??= `a new computer only sees ${last.mails.size} of ${hers.size} mails`;
  if (twice && !o.dead.size) o.wrong ??= `${twice} mails are stored twice in the end`;
  return o.wrong;
}

const bad = [];
let each = 0;
for (let n = FIRST; n < FIRST + MANY; n++) { const e = await order(n).catch((x) => x.stack.split('\n').slice(0, 4).join(' | ')); if (e) bad.push([n, e]); }
// Then the same order again and again, and every time a computer stops one step later.
if (process.argv.length < 3) for (const [seed, who] of [[1, 0], [1, 1], [1, 2], [7, 0], [7, 1]]) for (let after = 0; ; after++) {
  const e = await order(seed, { who, after }).catch((x) => x.stack.split('\n').slice(0, 4).join(' | '));
  if (e === 'over') break;
  each++; if (e) bad.push([`${seed}, stopped after step ${after}`, e]);
}
for (const [n, e] of bad.slice(0, 5)) console.log(`BAD  order ${n}: ${e}`);
console.log(`${bad.length ? 'BAD ' : 'ok  '} ${MANY + each - bad.length} of ${MANY + each} orders keep every mail and none twice. ${kinds.steps} steps, ${kinds.three} with three computers, ${kinds.stops} computers stopped, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad.length ? 1 : 0);
