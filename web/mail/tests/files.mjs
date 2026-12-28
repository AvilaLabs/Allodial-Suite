// The files of Mail: reading, writing, and putting two versions together. Without a browser.
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import assert from 'node:assert/strict';
const need = createRequire(import.meta.url), Mail = need('../files.js'), wordsOf = need('../words.js'), F = Mail.files;
let seed = +process.env.SEED || 7;
const roll = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const rows = (f) => JSON.stringify([...f.rows]), eq = (a, b, why) => assert.ok(F.same(a, b), why);

// Unpacking gives what the packing of others was made from.
for (let i = 0; i < 400; i++) {
  const n = roll(i < 380 ? 3000 : 300000), kind = roll(4), b = Uint8Array.from({ length: n }, () => (kind === 0 ? roll(256) : kind === 1 ? 97 + roll(3) : kind === 2 ? 65 : 32 + roll(90)));
  eq(F.unpack(new Uint8Array(deflateRawSync(b, { level: roll(10) })), n), b, 'unpack');
}
let refused = 0;
for (let i = 0; i < 20000; i++) {
  const b = new Uint8Array(deflateRawSync(Buffer.from('some words, some more words and some words again '.repeat(1 + roll(9))))), n = 48 * 3;
  for (let k = 0; k <= roll(4); k++) b[roll(b.length)] = roll(256);
  try { F.unpack(b, n); } catch (e) { assert.ok(!(e instanceof RangeError)); refused++; }
}
console.log('unpacking is right, and', refused, 'of 20000 damaged ones are refused');

// Any file is read again as it was, packed or not.
const some = (kind) => {
  const r = new Map(), body = [];
  let at = 0;
  for (let i = 0; i < roll(8); i++) {
    const b = Uint8Array.from({ length: roll(30) }, () => roll(256));
    r.set(['k', 'm:', 'd:', 'x'][roll(4)] + roll(6), [roll(5), JSON.stringify(['letters', 'fresh'].includes(kind) ? { b: [at, b.length], ...(roll(2) ? { m: [1] } : {}) } : [null, { html: 'a'.repeat(roll(4)), to: [] }, { v: roll(4) }][roll(3)])]);
    if (['letters', 'fresh'].includes(kind)) { body.push(b); at += b.length; }
  }
  const more = ['letters', 'fresh'].includes(kind) ? [F.join(body)] : kind === 'list' ? F.index([...r].map(() => Array.from({ length: roll(5) }, () => 'wort' + roll(9)))) : [];
  return F.make(kind, r, more);
};
const KINDS = ['accounts', 'state', 'changes', 'drafts', 'letters', 'list', 'fresh'];
for (let i = 0; i < 700; i++) {
  const f = some(KINDS[i % 7]), b = F.write(f), small = await F.writeSmall(f);
  eq(F.write(F.read(b)), b); eq(F.write(F.read(small)), b); eq(F.write(await F.readLater(small)), b);
}

// The rules of PROGRAMS.md.
const change = (f) => {
  const g = F.read(F.write(f)), o = some(f.kind);
  if (['letters', 'list', 'fresh'].includes(f.kind)) return F.read(F.merge(new Uint8Array(), F.write(f), F.write(o)));
  for (const [n, r] of o.rows) if (roll(2)) g.rows.set(n, [r[0] + 3, r[1]]);
  for (const n of [...g.rows.keys()]) if (!roll(5)) g.rows.delete(n);
  return g;
};
let merged = 0;
for (let i = 0; i < 21000; i++) {
  const base = some(KINDS[i % 7]), one = change(base), other = change(base), [b, x, y] = [base, one, other].map(F.write);
  const m = Mail.merge(b, x, y);
  eq(m, Mail.merge(b, y, x), `both ways ${i}`);
  eq(Mail.merge(b, x, b), x); eq(Mail.merge(b, b, x), x); eq(Mail.merge(b, x, x), x);
  const g = F.read(m);
  for (const [n, r] of one.rows) {
    const was = base.rows.get(n), has = g.rows.get(n);
    if (['letters', 'list', 'fresh'].includes(base.kind)) assert.ok(has, 'no mail is lost');
    else if (!was || was[1] !== r[1]) {
      const all = [...g.rows].filter(([k]) => k === n || k.startsWith(n + '~')).map(([, v]) => v[1]);
      if (n.startsWith('d:') && r[1] !== 'null') assert.ok(all.some((v) => { const a = JSON.parse(v), z = JSON.parse(r[1]); return v === r[1] || (a?.html || '').startsWith(z.html ?? '~'); }), `no draft is lost ${i} ${n} ${r} in ${all}`);
      else assert.ok(has);
    }
  }
  eq(Mail.merge(b, m, x), Mail.merge(b, x, m));
  merged++;
}
console.log(merged, 'pairs put together, the same both ways round');

// The index finds the beginnings of words.
const lists = Array.from({ length: 300 }, () => wordsOf(Array.from({ length: roll(40) }, () => 'abcdefgh'[roll(8)] + 'xyz'[roll(3)] + roll(200)).join(' '))), x = F.openIndex(F.index(lists));
for (const q of ['a', 'bx', 'cy1', 'hz199', 'q', '']) {
  const got = new Set();
  x.find(q, (n) => got.add(n));
  assert.deepEqual([...got].sort((a, b) => a - b), lists.flatMap((l, i) => (l.some((w) => w.startsWith(q)) ? [i] : [])));
}
assert.deepEqual(F.wordsBack(F.index(lists), 300).map((l) => l.sort()), lists.map((l) => [...l].sort()));
assert.deepEqual(wordsOf('Grüße, Müller-Lüdenscheidt! 東京都 a1'), ['gruße', 'muller', 'ludenscheidt', '東京', '京都', 'a1']);

// Damage gives a message, and never anything else.
let said = 0;
for (let i = 0; i < 30000; i++) {
  const b = F.write(some(KINDS[i % 7])).slice();
  for (let k = 0; k <= roll(3); k++) b[roll(b.length)] = roll(256);
  try { const f = F.read(roll(3) ? b : b.slice(0, roll(b.length))); F.write(f); if (f.kind === 'list') F.openIndex(f.more).find('w', () => {}); } catch (e) { assert.match(e.message, /Allodial Mail/, e.stack); said++; }
}
assert.throws(() => F.read(Uint8Array.from([...Buffer.from('ALMAIL2\n'), 0])), /newer version/);
console.log('30000 damaged files,', said, 'refused, and none did harm');
