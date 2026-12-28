// What a large mailbox costs: opening it, a new mail, a mark and a search, and how much is written each time. Made-up mails.
//     node --max-old-space-size=3000 web/mail/tests/size.mjs 20000 100000
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { Shelf } from './shelf.mjs';
const need = createRequire(import.meta.url), Mail = need('../files.js');
const wordsOf = globalThis.wordsOf = need('../words.js');
need('../box.js');
let seed = 5;
const roll = (n) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
// Words as often as in a real language: a few of them everywhere, and many of them hardly ever.
const SOUND = ['ka', 'lo', 'mi', 'ter', 'san', 'du', 'pre', 'von', 'ing', 'est', 'ra', 'be', 'cu', 'no', 'fi', 'gal'], word = (n) => { let s = ''; for (n += 17; n; n = Math.floor(n / 16)) s += SOUND[n % 16]; return s; };
const some = (n) => Array.from({ length: n }, () => word(Math.floor(60000 * (roll(1e6) / 1e6) ** 4))).join(' ');
const mb = (n) => (n < 1e6 ? (n / 1e3).toFixed(1) + ' KB' : (n / 1e6).toFixed(1) + ' MB'), time = async (f) => { const t = performance.now(), v = await f(); return [performance.now() - t, v]; };
const people = Array.from({ length: 900 }, (_, i) => [`${word(i * 7)}@${word(i % 60)}.example`, `${word(i * 3)} ${word(i * 5)}`]);
const made = (i, total) => {
  const text = some(40 + roll(400)), f = people[Math.floor(900 * (roll(1000) / 1000) ** 2)], subject = some(3 + roll(6)), key = Buffer.from(Array.from({ length: 12 }, () => roll(256))).toString('base64url');
  const about = { f: [f], t: [['ana@example.org', 'Ana']], s: subject, p: text.slice(0, 160), i: `${key}@${f[0].split('@')[1]}`, n: 3000 + roll(60000) + i, d: 1.79e12 - (total - i) * 9e5 };
  if (i % 3 === 0 && last) about.r = [last]; last = about.i;
  return { key, about, words: wordsOf([subject, ...f, text].join(' ')), letter: join(deflateRawSync(`Subject: ${subject}\r\n\r\n${text}`), total > 50000 ? 1500 : 7000) };
};
let last = null;
// Real mails are mostly HTML and take about this much after packing. With 100,000 of them the test would need too much memory.
function join(b, more) { const out = new Uint8Array(b.length + roll(2 * more)); out.set(b); return out; }
for (const total of process.argv.slice(2).map(Number)) {
  last = null;
  const shelf = new Shelf(), store = shelf.computer('one'), box = await new Mail.Box(store, { wait: 1e9 }).open();
  box.set('f:a/in', { raw: 'INBOX', name: 'INBOX', role: 'inbox' });
  let letters = 0;
  for (let i = 0; i < total; i++) {
    const m = made(i, total);
    box.add('a', m); letters += m.letter.length;
    box.place('a', 'in', i + 1, m.key, i % 20 ? 's' : '', null, { large: true });
    if ((i + 1) % 2000 === 0) { box.one.state.dirty = true; await box.save(true); }
  }
  const files = await store.list(), size = (r) => files.filter((f) => r.test(f.name)).reduce((n, f) => n + f.size, 0);
  console.log(`\n${total} mails, ${files.length} files: letters ${mb(size(/letters/))}, lists with the words ${mb(size(/list/))}, where they are ${mb(size(/^State/))}`);
  console.log(`  written while fetching all of them: ${mb(shelf.written)} (letters ${mb(shelf.by.Mail)}, state ${mb(shelf.by.State)})`);
  box.mails.clear(); box.closed = true;
  global.gc?.();
  const heap = process.memoryUsage().heapUsed, c = new Mail.Box(store, { wait: 1e9 });
  const [open] = await time(() => c.open());
  global.gc?.();
  const [first, l] = await time(async () => c.list('inbox'));
  console.log(`  opening: ${open.toFixed(0)} ms, and the list of ${l.length} conversations ${first.toFixed(0)} ms${global.gc ? `, in memory ${mb(process.memoryUsage().heapUsed - heap)}` : ''}`);
  const cost = async (name, f) => { const w = shelf.written, [t] = await time(f); console.log(`  ${name}: ${t.toFixed(1)} ms, written ${mb(shelf.written - w)}`); };
  await cost('one new mail', async () => { const m = made(total, total); c.add('a', m); c.place('a', 'in', total + 1, m.key, ''); await c.save(true); });
  await cost('one mark', async () => { c.act([l[5].th.mails.values().next().value], { star: 1 }); await c.save(); });
  await cost('the list again after a change', async () => c.list('inbox'));
  const w = shelf.written;
  for (let i = 0; i < 1000; i++) { const m = [...l[i + 10].th.mails][0]; c.act([m], { see: +!m.seen }); if (i % 5 === 4) await c.save(); }
  console.log(`  1000 marks in 200 saves: written ${mb(shelf.written - w)}, that is ${mb((shelf.written - w) / 200)} for each`);
  const v = shelf.written;
  for (let i = 0; i < 500; i++) { const m = made(total + 1 + i, total); c.add('a', m); c.place('a', 'in', total + 2 + i, m.key, ''); await c.save(true); if (i % 20 === 0) await c.tidy(); }
  console.log(`  500 new mails one by one: written ${mb(shelf.written - v)}, that is ${mb((shelf.written - v) / 500)} for each`);
  const q = [...made(9, 9).words].sort((a, b) => b.length - a.length);
  const [a] = await time(async () => c.find(q[0]));
  console.log(`  the first search: ${a.toFixed(0)} ms`);
  for (const s of [q[0], q[1].slice(0, 3), 'ka', `from:${people[3][0]} ${q[2]}`, 'is:unread after:2026-10-01']) { let n; const [t] = await time(async () => { n = c.find(s).length; }); console.log(`  search “${s}”: ${t.toFixed(0)} ms, ${n} found`); }
  const m = l[Math.floor(l.length / 2)].th.mails.values().next().value;
  const [r] = await time(() => c.letter(m)); console.log(`  reading an old mail: ${r.toFixed(0)} ms, the next in the same file ${(await time(() => c.letter(m)))[0].toFixed(1)} ms`);
  assert.equal(c.mails.size, total + 501);
}
