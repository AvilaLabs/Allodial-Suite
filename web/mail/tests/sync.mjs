// A mailbox in step with its provider, on one computer and on two, on and off, against the small provider. Without a browser.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { Provider } from './provider.mjs';
import { pipe, worker } from './pipe.mjs';
import { Shelf } from './shelf.mjs';
const need = createRequire(import.meta.url), Mail = need('../files.js');
globalThis.wordsOf = need('../words.js');
for (const n of ['workers', 'box', 'sync']) need(`../${n}.js`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0;
const only = process.argv[2], t0 = Date.now();
const it = async (name, f) => { if (only && !name.includes(only)) return; const t = Date.now(); try { await f(); console.log('ok  ', name, `${Date.now() - t} ms`); } catch (e) { bad++; console.log('BAD ', name, e.stack.split('\n').slice(0, 7).join('\n')); } for (const f of ends.splice(0).reverse()) await f(); };
const ends = [];
const until = async (what, f, ms = 8000) => { const t = Date.now(); let v, e; do { try { v = await f(); e = null; } catch (x) { e = x; v = false; } if (v) return v; await sleep(15); } while (Date.now() - t < ms); throw new Error(`never: ${what}${e ? ` (${e.message})` : ''}`); };
const mail = (s, { text = 'Hello', from = 'Bo <bo@example.com>', re, more = '' } = {}) => `From: ${from}\r\nTo: Ana <ana@example.org>\r\nSubject: ${s}\r\nMessage-ID: <${++n}@example.com>\r\nDate: Mon, 28 Dec 2026 12:00:00 +0000\r\n${re ? `In-Reply-To: <${re}@example.com>\r\nReferences: <${re}@example.com>\r\n` : ''}${more}\r\n${text}\r\n`;
async function provider(kind, o) { const p = await new Provider(kind, o).start(7971, 7972); ends.push(() => p.stop()); return p; }
const ACCOUNT = { mail: 'ana@example.org', name: 'Ana', user: 'ana@example.org', pass: 'abcd efgh ijkl mnop', imap: { host: 'localhost', port: 7971 }, smtp: { host: 'localhost', port: 7972 }, added: 1 };
async function computer(shelf, me = 'one', { account = true, pause = 0.02, sync = true } = {}) {
  const way = pipe(), workers = Mail.workers((name) => worker(name, name === 'line.js' ? way : null)), store = shelf.computer(me), box = await new Mail.Box(store, { wait: 60 }).open();
  if (account && !box.accounts.length) box.keep('accounts', 'a:a1', ACCOUNT);
  const s = sync ? new Mail.Sync(box, workers, { online: () => !way.off, pause }) : null, c = { way, workers, store, box, sync: s, told: [] };
  s?.on((m) => typeof m === 'object' && c.told.push(m));
  c.stop = async () => { s?.stop(); await box.close(); workers.stop(); way.stop(); store.away = true; };
  c.acct = () => s.accounts.get('a1');
  c.on = () => until('connected', () => c.acct()?.checked && !c.acct().filling);
  c.subjects = (b) => box.list(b).map(({ th }) => { const l = box.of(th, b); if (!l.length) throw new Error(JSON.stringify([[...th.mails].map((m) => [m.about.s, m.boxes, m.at.map((p) => p.row), m.about.i, m.packs.length, box.mails.get(m.id) === m]), box.wishes.size, me])); return l.at(-1).about.s; });
  c.m = (s) => [...box.mails.values()].find((m) => m.about.s === s);
  ends.push(() => c.stop());
  return c;
}
const boxOf = (kind) => (kind === 'gmail' ? '[Gmail]/All Mail' : 'INBOX'), trash = { gmail: '[Gmail]/Trash', icloud: 'Deleted Messages', yahoo: 'Trash', dovecot: 'INBOX.Trash', old: 'Trash' }, junk = { gmail: '[Gmail]/Spam', icloud: 'Junk', yahoo: 'Bulk', dovecot: 'INBOX.Junk', old: 'Junk' };
const has = (p, f, s) => p.folder(f)?.mails.some((m) => m.raw.includes(`Subject: ${s}\r\n`));

for (const kind of ['gmail', 'icloud', 'yahoo', 'dovecot', 'old']) await it(`${kind}: read, star, archive, delete, junk, undo, and new mail`, async () => {
  const p = await provider(kind), shelf = new Shelf();
  for (let i = 0; i < 90; i++) p.put(mail(`M${i}`, { text: `word${i} common`, re: i % 10 === 9 ? n : 0 }), { flags: i % 2 ? ['\\Seen'] : [], date: Date.now() - (90 - i) * 60e3 });
  const c = await computer(shelf), box = boxOf(kind);
  await c.on();
  assert.equal(c.box.mails.size, 90);
  assert.equal(c.box.list('inbox').length, 81);
  assert.equal(c.subjects('inbox')[0], 'M89');
  assert.equal(c.box.unread('inbox'), 45);
  const at = (f, s) => p.folder(f).mails.find((m) => m.raw.includes(`Subject: ${s}\r\n`));
  c.box.act([c.m('M80'), c.m('M82')], { see: 1 });
  c.box.act([c.m('M80')], { star: 1 });
  await until('seen and starred there', () => at(box, 'M80').flags.has('\\Seen') && at(box, 'M80').flags.has('\\Flagged') && at(box, 'M82').flags.has('\\Seen'));
  const undo = c.box.act([c.m('M71'), c.m('M72')], { to: 'archive' });
  assert.ok(!c.subjects('inbox').includes('M71'));
  await until('archived there', () => (kind === 'gmail' ? !at(box, 'M71').labels.has('\\Inbox') : !has(p, 'INBOX', 'M71')) && !c.box.wishes.size);
  assert.ok(c.subjects('archive').includes('M71'), c.subjects('archive'));
  undo();
  assert.ok(c.subjects('inbox').includes('M71'));
  await until('back there', () => (kind === 'gmail' ? at(box, 'M71').labels.has('\\Inbox') : has(p, 'INBOX', 'M71')) && !c.box.wishes.size);
  const back = c.box.act([c.m('M73')], { to: 'trash' });
  await until('in the bin there', () => has(p, trash[kind], 'M73') && !has(p, box, 'M73') && !c.box.wishes.size);
  back();
  await until('out of the bin', () => has(p, box, 'M73') && !has(p, trash[kind], 'M73') && !c.box.wishes.size);
  assert.ok(c.subjects('inbox').includes('M73'), [c.m('M73').boxes, c.m('M73').at]);
  c.box.act([c.m('M74')], { to: 'junk' });
  await until('junk there', () => has(p, junk[kind], 'M74') && !c.box.wishes.size);
  c.box.act([c.m('M75')], { to: 'trash' });
  await until('deleted', () => has(p, trash[kind], 'M75') && !c.box.wishes.size);
  c.box.act([c.m('M75')], { to: 'gone' });
  await until('deleted for good', () => !has(p, trash[kind], 'M75') && !c.box.wishes.size);
  assert.deepEqual(c.m('M75').boxes, []);
  if (kind === 'gmail') { c.box.act([c.m('M60')], { add: ['Reise & Büro'] }); await until('a label', () => at(box, 'M60').labels.has('Reise & Büro') && !c.box.wishes.size); assert.ok(c.m('M60').boxes.includes('l:a1/Reise & Büro')); }
  // Somebody uses another program.
  at(box, 'M50').flags.add('\\Seen'); p.change(p.folder(box), at(box, 'M50'));
  p.drop(p.folder(box), at(box, 'M51'));
  p.put(mail('New one', { from: 'Cy <cy@example.net>' }));
  await until('news arrive', () => c.m('New one')?.boxes.includes('inbox') && c.m('M50').seen && !c.m('M51').boxes.length, kind === 'old' ? 15000 : 8000);
  assert.ok(c.told.some((m) => m.came?.[0].about.s === 'New one'));
  assert.deepEqual(c.box.find('word44').map(({ th }) => [...th.mails].map((m) => m.about.s)), [['M44']]);
  assert.equal(c.box.find('from:cy new').length, 1);
  assert.equal(c.box.find('from:cy -subject:new').length, 0);
  const { raw } = await c.box.letter(c.m('M44'));
  assert.ok(Buffer.from(raw).equals(p.folder(box).mails.find((m) => m.raw.includes('Subject: M44\r\n')).raw));
  // Closed and opened again, everything is there without the provider.
  await c.stop();
  const d = await computer(shelf, 'one', { sync: false });
  assert.deepEqual(d.subjects('inbox'), c.subjects('inbox'));
  assert.equal(d.box.unread('inbox'), c.box.unread('inbox'));
  assert.equal(d.box.find('word44').length, 1);
  assert.ok(!p.log.some((l) => /BAD |ERROR/.test(l)), p.log.filter((l) => /BAD |ERROR/.test(l)));
});

await it('away from the network and back', async () => {
  const p = await provider('gmail'), shelf = new Shelf();
  for (let i = 0; i < 30; i++) p.put(mail(`M${i}`));
  const c = await computer(shelf);
  await c.on();
  c.way.off = true; p.cut(); c.way.stop();
  await until('it knows', () => c.acct().state === 'wait');
  c.box.act([c.m('M1'), c.m('M2')], { see: 1 });
  c.box.act([c.m('M1')], { to: 'archive' });
  c.box.act([c.m('M3')], { to: 'trash' });
  c.box.act([c.m('M3')], { to: 'inbox' });
  p.put(mail('Meanwhile'));
  await c.box.save();
  c.way.off = false;
  c.sync.now();
  await until('all of it', () => !c.box.wishes.size && c.m('Meanwhile'));
  const l = p.folder('[Gmail]/All Mail').mails;
  assert.ok(l[1].flags.has('\\Seen') && l[2].flags.has('\\Seen') && !l[1].labels.has('\\Inbox') && l[3].labels.has('\\Inbox'));
});

for (const kind of ['gmail', 'dovecot', 'yahoo']) await it(`mail that comes at any moment, ${kind}`, async () => {
  const p = await provider(kind);
  p.put(mail('first'));
  const c = await computer(new Shelf());
  await c.on();
  for (let i = 0; i < 24; i++) {
    if (i % 3 === 1) c.box.act([c.m('first')], { star: i % 2 }); // so that the connection is busy with something else
    if (i % 3 === 2) c.sync.now();
    await sleep(i * 31 % 97);
    p.put(mail(`N${i}`));
    if (i % 4 === 3) await until(`N${i} is there`, () => c.m(`N${i}`), 4000);
  }
  const asked = p.log.length;
  await sleep(1500);
  assert.ok(p.log.length - asked < 14, 'it comes to rest');
});
for (const kind of ['gmail', 'dovecot']) await it(`changing one's mind while it is on its way, ${kind}`, async () => {
  const p = await provider(kind), box = kind === 'gmail' ? p.folder('[Gmail]/All Mail') : p.folder('INBOX');
  p.put(mail('one')); p.put(mail('two'));
  const c = await computer(new Shelf());
  await c.on();
  for (let i = 0; i < 25; i++) {
    const back = c.box.act([c.m('one')], i % 2 ? { to: 'archive' } : { star: 1 });
    await sleep(i % 9 * 3);
    back();
    await sleep(i % 4 * 5);
  }
  await until('it is as at first', () => !c.box.wishes.size && c.subjects('inbox').length === 2 && !c.m('one').star).catch((e) => { throw new Error(`${e.message} ${JSON.stringify([[...c.box.wishes], c.subjects('inbox'), c.m('one').at.map((x) => [x.row, x.flags, x.labels]), box.mails.map((m) => [m.uid, [...m.flags], [...m.labels]]), c.acct().state])} ${p.log.slice(-14).join('\n')}`); });
  await sleep(300);
  const there = kind === 'gmail' ? box.mails.filter((m) => m.labels.has('\\Inbox')) : box.mails;
  assert.equal(there.length, 2); assert.ok(there.every((m) => !m.flags.has('\\Flagged'))); assert.equal(c.subjects('inbox').length, 2);
});
await it('the numbers of the mails begin again', async () => {
  const p = await provider('dovecot'), shelf = new Shelf();
  for (let i = 0; i < 40; i++) p.put(mail(`M${i}`));
  const c = await computer(shelf);
  await c.on();
  const before = p.log.filter((l) => /BODY.PEEK\[\]/.test(l)).length, f = p.folder('INBOX');
  f.validity++; f.mails.reverse(); f.mails.forEach((m, i) => { m.uid = i + 1; });
  p.cut();
  await until('all are there again', () => c.acct().up && c.box.in.get(c.acct().main)?.get(1)?.mail === c.m('M39').id && c.subjects('inbox').length === 40);
  assert.equal(p.log.filter((l) => /BODY.PEEK\[\]/.test(l)).length, before, 'nothing is fetched twice');
});

await it('a mailbox that says it has mails and shows none', async () => {
  const p = await provider('dovecot'), shelf = new Shelf();
  for (let i = 0; i < 10; i++) p.put(mail(`M${i}`));
  const c = await computer(shelf);
  await c.on();
  p.odd['UID SEARCH'] = '* SEARCH\r\nTAG OK x\r\n';
  p.put(mail('x')); p.cut();
  await sleep(600);
  assert.equal(c.subjects('inbox').length, 10);
});

await it('two computers, and nothing stays twice', async () => {
  const p = await provider('icloud'), shelf = new Shelf();
  for (let i = 0; i < 700; i++) p.put(mail(`M${i}`, { text: `text ${i} `.repeat(60) }), { folder: i % 7 ? 'INBOX' : 'Archive' });
  const a = await computer(shelf, 'one'), b = await computer(shelf, 'two');
  await a.on(); await b.on();
  a.box.act([a.m('M1')], { see: 1 }); b.box.act([b.m('M2')], { star: 1 }); b.box.act([b.m('M1')], { to: 'trash' });
  for (let i = 0; i < 5; i++) p.put(mail(`Both ${i}`));
  const same = () => { const f = (c) => JSON.stringify([...c.box.mails.values()].filter((m) => m.boxes.length).map((m) => [m.about.s, m.seen, m.star, [...m.boxes].sort()]).sort()); return f(a) === f(b) && a.box.mails.size === 705 && a.m('M1').boxes[0] === 'trash' && a.m('M1').seen && a.m('M2').star; };
  await until('both show the same', same, 15000);
  await until('all is written', async () => { await a.box.save(true); await b.box.save(true); return !a.box.fresh.size && !b.box.fresh.size && !a.box.dirty && !b.box.dirty; });
  for (let i = 0; i < 4; i++) { await a.box.tidy(); await sleep(50); await b.box.tidy(); await sleep(50); }
  await until('both know it', () => a.box.packs.size === b.box.packs.size);
  const times = [...a.box.mails.values()].map((m) => m.packs.filter((x) => x.kind === 'list').length);
  assert.ok(times.every((x) => x <= 1), `some are stored ${Math.max(...times)} times`);
  assert.ok([...a.box.mails.values()].every((m) => m.packs.length), 'some are nowhere');
  await a.stop(); await b.stop();
  const c = await computer(shelf, 'three', { sync: false });
  assert.equal(c.box.mails.size, 705);
  assert.deepEqual(c.subjects('inbox').sort(), a.subjects('inbox').sort());
  for (const m of [...c.box.mails.values()].slice(0, 30)) assert.ok((await c.box.letter(m)).raw.length > 100);
});

for (const kind of ['gmail', 'icloud', 'dovecot']) await it(`${kind}: a mail that is in no file any more is fetched again, and one that was deleted isn’t`, async () => {
  const p = await provider(kind), shelf = new Shelf(), at = boxOf(kind), there = (s) => p.folder(at).mails.find((m) => m.raw.includes(`Subject: ${s}\r\n`));
  for (let i = 0; i < 30; i++) p.put(mail(`M${i}`, { text: `word${i}` }));
  const a = await computer(shelf, 'one'); await a.on();
  // One is deleted for good and one goes to the bin, both here.
  a.box.act([a.m('M6')], { to: 'gone' }); a.box.act([a.m('M7')], { to: 'trash' });
  await until('both are done', () => !there('M6') && !there('M7') && !a.box.wishes.size);
  if (kind === 'gmail') { a.box.act([a.m('M6')], { to: 'gone' }); await until('gone', () => !p.folder(trash.gmail).mails.some((m) => m.raw.includes('Subject: M6\r\n')) && !a.box.wishes.size); }
  await until('all is written', async () => { await a.box.save(true); return !a.box.dirty; });
  const all = (await Promise.all([...a.box.packs.values()].map((x) => a.box.takeOut(x)))).flat(), out = ['M3', 'M4', 'M5', 'M6', 'M8'];
  await a.stop();
  // Now five of them are in no file, though their places are known, as an older version could leave it behind.
  const e = await computer(shelf, 'one', { sync: false });
  await e.box.writePack(all.filter(([, x]) => !out.includes(x.about.s)));
  for (const x of [...e.box.packs.values()].slice(0, -1)) await e.box.drop(x);
  for (const s of out) assert.ok(!e.m(s), `${s} is still there`);
  await e.stop();
  // In the meantime one of them is deleted at the provider, and one is deleted here before Mail has it back.
  p.drop(p.folder(at), there('M5'));
  let asked = 0; const b = await computer(shelf, 'two'), read = b.workers.read; b.workers.read = (what, m, ...r) => { if (what === 'take') asked += m.mails.length; return read.call(b.workers, what, m, ...r); };
  const id = all.find(([, x]) => x.about.s === 'M8')[0]; b.box.set(`w:${id}`, { to: 'gone', t: Date.now() });
  await b.on();
  await until('they are back', () => { b.acct().poke(); return b.m('M3') && b.m('M4'); }, 15000);
  await sleep(600); b.acct().poke(); await sleep(300);
  assert.ok(new TextDecoder().decode((await b.box.letter(b.m('M3'))).raw).includes('word3'));
  assert.deepEqual([b.m('M3').boxes, b.m('M4').boxes], [['inbox'], ['inbox']]);
  assert.ok(!b.m('M5') && !b.m('M6'), 'a deleted mail came back');
  assert.ok(!b.m('M8')?.boxes.length, 'a mail came back that was to be deleted');
  assert.deepEqual(b.m('M7').boxes, ['trash']);
  assert.ok(asked <= 3, `${asked} mails were fetched`);
  await until('they are stored', async () => { await b.box.save(true); return !b.box.dirty; });
  const c = await computer(shelf, 'three', { sync: false });
  assert.ok(c.m('M3') && c.m('M4') && !c.m('M5') && !c.m('M6'));
});

await it('what was deleted for good goes out of the packs after a while', async () => {
  const p = await provider('dovecot'), shelf = new Shelf();
  for (let i = 0; i < 12; i++) p.put(mail(`M${i}`, { text: `secret${i}`, date: Date.now() - (60 - i) * 60e3 }));
  const c = await computer(shelf); await c.on(); await c.box.save(true);
  const all = [...c.box.fresh]; for (const part of all.length ? [] : [await c.box.takeOut([...c.box.packs.values()][0])]) { const old = [...c.box.packs.values()]; await c.box.writePack(part); for (const o of old) { c.box.unpack(o); await shelf.computer('x').remove(o.file); } }
  c.box.act([c.m('M3')], { to: 'gone' }); await until('gone there', () => !has(p, 'INBOX', 'M3') && !c.box.wishes.size); await c.box.save(true);
  const inside = async () => { let n = 0; for (const x of c.box.packs.values()) if (x.kind === 'list' && x.keys.length) n += x.keys.length; return n; };
  assert.equal(await inside(), 12); await c.box.tidy(); assert.equal(await inside(), 12, 'not at once');
  const now = c.box.now; c.box.now = () => now.call(c.box) + 31 * 864e5;
  await c.box.tidy(); assert.equal(await inside(), 11); c.box.now = now;
  assert.equal([...shelf.files.values()].filter((f) => / letters/.test(f.name)).length, 1);
  const raw = await c.box.letter(c.m('M4')); assert.ok(new TextDecoder().decode(raw.raw).includes('Subject: M4'));
});

for (const kind of ['gmail', 'icloud', 'dovecot']) await it(`${kind}: a mail that has lost its text gets it back`, async () => {
  const p = await provider(kind), shelf = new Shelf(), at = boxOf(kind), there = (s) => p.folder(at).mails.find((m) => m.raw.includes(`Subject: ${s}\r\n`)), text = async (b, s) => new TextDecoder().decode((await b.letter([...b.mails.values()].find((m) => m.about.s === s))).raw);
  for (let i = 0; i < 30; i++) p.put(mail(`M${i}`, { text: `word${i} ` }));
  const a = await computer(shelf, 'one'); await a.on(); await a.box.save(true);
  a.box.act([a.m('M7')], { to: 'trash' }); await until('in the bin', () => !there('M7') && !a.box.wishes.size);
  const all = (await Promise.all([...a.box.packs.values()].map((x) => a.box.takeOut(x)))).flat(), was = [...a.box.packs.values()], part = (l) => all.filter(([, x]) => l.includes(x.about.s)), out = ['M3', 'M4', 'M5', 'M6', 'M7', 'M8'];
  await a.box.writePack(all.filter(([, x]) => !out.includes(x.about.s))); await a.box.writePack(part(out));
  for (const x of was) await a.box.drop(x);
  await until('all is written', async () => { await a.box.save(true); return !a.box.dirty; }); await a.stop();
  // The letters of six mails are gone, and their list is still there. One of them was deleted at the provider since, one is to be deleted, and one is there but
  // the provider doesn't give it.
  const bare = [...shelf.files].find(([, f]) => f.name.endsWith(' letters.almail') && Mail.files.read(f.bytes).rows.size === 6)[0], kept = shelf.files.get(bare); shelf.files.delete(bare);
  p.drop(p.folder(at), there('M5'));
  const store = shelf.computer('two'), e = await new Mail.Box(store, { wait: 1e9 }).open(); store.away = true;
  assert.ok([...e.mails.values()].some((m) => m.about.s === 'M3')); await assert.rejects(text(e, 'M3'), /missing in Drive. Mail fetches it/);
  const line = Mail.Sync.Account.prototype.line, none = there('M6').uid; ends.push(() => { Mail.Sync.Account.prototype.line = line; });
  Mail.Sync.Account.prototype.line = async function (what, m, ...r) { const l = await line.call(this, what, m, ...r); return what === 'about' && m.folder === at ? l.filter(([n]) => n !== none) : l; };
  let asked = 0; const b = await computer(shelf, 'two'), read = b.workers.read; b.workers.read = (what, m, ...r) => { if (what === 'take') asked += m.mails.length; return read.call(b.workers, what, m, ...r); };
  b.box.set(`w:${part(['M8'])[0][0]}`, { to: 'gone', t: Date.now() });
  await b.on();
  await until('the text is back', async () => { b.acct().poke(); b.acct().all = true; return (await text(b.box, 'M3')).includes('word3 ') && (await text(b.box, 'M4')).includes('word4 ') && (await text(b.box, 'M7')).includes('word7 '); }, 15000);
  await sleep(600); b.acct().poke(); await sleep(300);
  await assert.rejects(text(b.box, 'M6'), /your provider doesn’t have the mail any more/);
  assert.deepEqual(['M3', 'M5', 'M7', 'M8'].map((s) => b.m(s)?.boxes ?? []), [['inbox'], [], ['trash'], []], 'a deleted mail came back');
  assert.ok(asked <= 5, `${asked} mails were fetched`);
  assert.ok(!b.told.some((x) => x.came), 'an old mail was announced as new');
  assert.equal([...b.box.mails.values()].filter((m) => ['M3', 'M4', 'M7'].includes(m.about.s)).length, 3);
  await until('it is stored', async () => { await b.box.save(true); return !b.box.dirty; }); await b.stop();
  const c = await computer(shelf, 'three', { sync: false });
  assert.ok((await text(c.box, 'M3')).includes('word3 ')); await c.stop();
  // If the letters only came late, everything is there once in the end.
  shelf.files.set(bare, kept);
  const l = []; for (const me of ['one', 'two']) l.push(await computer(shelf, me, { sync: false }));
  for (let i = 0; i < 4; i++) for (const x of l) { await x.box.save(true); await x.box.look(); await x.box.tidy(); await sleep(30); }
  assert.ok((await text(l[0].box, 'M4')).includes('word4 ')); assert.ok(l[0].box.mails.size >= 27);
});

await it('a file that can’t be read for a moment isn’t taken for a lost one', async () => {
  const p = await provider('icloud'), shelf = new Shelf();
  for (let i = 0; i < 20; i++) p.put(mail(`M${i}`));
  const a = await computer(shelf, 'one'); await a.on(); await a.box.save(true); const was = [...a.box.packs.values()]; await a.box.writePack((await Promise.all(was.map((x) => a.box.takeOut(x)))).flat()); for (const x of was) await a.box.drop(x);
  await a.box.save(true); await a.stop();
  for (const name of [/ letters/, / list/]) {
    const make = shelf.computer; shelf.computer = function (me) { const c = make.call(shelf, me), read = c.read; c.read = (id, o) => (name.test(shelf.files.get(id)?.name) ? Promise.reject(new Error('The host can’t be reached.')) : read(id, o)); return c; };
    let asked = 0; const b = await computer(shelf, 'two'), read = b.workers.read; b.workers.read = (what, m, ...r) => { if (what === 'take') asked += m.mails.length; return read.call(b.workers, what, m, ...r); };
    await b.on(); for (let i = 0; i < 8; i++) { b.acct().poke(); await sleep(400); }
    assert.equal(asked, 0, `${asked} fetched, though only ${name} couldn’t be read`);
    if (b.m('M3')) await assert.rejects(b.box.letter(b.m('M3')), /isn’t on your computer yet/);
    shelf.computer = make; await b.stop();
  }
});

await it('while a file can’t be read, nothing is deleted because of it', async () => {
  const p = await provider('dovecot'), shelf = new Shelf();
  for (let i = 0; i < 30; i++) p.put(mail(`M${i}`));
  const a = await computer(shelf, 'one'); await a.on(); await a.box.save(true); await a.box.writePack((await Promise.all([...a.box.packs.values()].map((x) => a.box.takeOut(x)))).flat());
  for (const x of [...a.box.packs.values()].slice(0, -1)) await a.box.drop(x);
  a.box.act([a.m('M1')], { star: 1 }); await until('all is written', async () => { await a.box.save(true); return !a.box.dirty && !a.box.wishes.size; }); await a.stop();
  assert.deepEqual([...shelf.files.values()].map((f) => f.name.split(' ').at(-1)).filter((x) => x !== 'Accounts.almail').sort(), ['Changes.almail', 'letters.almail', 'list.almail']);
  for (const name of [/ list/, /^(State|Changes)/]) {
    const store = shelf.computer('one'), read = store.read; let fails = true;
    store.read = (id, o) => (fails && name.test(shelf.files.get(id)?.name) ? Promise.reject(new Error('The host can’t be reached.')) : read(id, o));
    const b = await new Mail.Box(store, { wait: 1e9 }).open(); b.now = () => Date.now() + 70 * 864e5;
    for (let i = 0; i < 3; i++) await b.tidy();
    await b.look(); await b.close(); store.away = true; fails = false;
    const c = await computer(shelf, 'three', { sync: false });
    assert.equal(c.box.mails.size, 30, `after ${name}`);
    assert.ok((await c.box.letter(c.m('M3'))).raw.length > 100);
    await c.stop();
  }
});

/** Two windows, on two computers or on one, that look, store and tidy at the same time, in another order for each seed. On one computer only one window
 *  at a time brings new mails, and it changes which one. With `stop` one of them is gone in the middle of a step. Tells what is lost. */
async function mixed(seed, { me: names = ['one', 'two'], stop = false } = {}) {
  let r = seed, left = Infinity; const pick = (k) => (r = (r * 48271) % 2147483647) % k, wrong = [], one = names[0] === names[1], never = new Promise(() => {});
  const shelf = new Shelf(), boxes = [], put = new Map(), stored = new Set();
  if (stop) left = 40 + pick(150);
  for (const [j, me] of names.entries()) {
    const c = shelf.computer(me), store = { ...c }; c.away = true;
    const slow = async () => { for (let i = pick(6); i > 0; i--) await new Promise(setImmediate); if (stop && !j && --left < 0) await never; };
    for (const k of ['list', 'read', 'write', 'remove']) store[k] = async (...a) => { await slow(); const x = await c[k](...a); await slow(); return x; };
    boxes.push(await new Mail.Box(store, { wait: 1e9 }).open());
  }
  const lacks = (b, who, l) => { for (const k of l) if (!b.mails.get(k)?.at.length) wrong.push(`${seed}: ${who} has ${b.mails.has(k) ? 'no place for' : 'not'} ${k}`); };
  for (let round = 0; round < 6; round++) {
    await Promise.race([never, Promise.all(boxes.map(async (b, j) => {
      const mine = put.get(j) ?? new Set(); put.set(j, mine);
      for (let i = 0; i < 3; i++) {
        const uid = 1 + j * 1000 + round * 10 + i, k = `u${uid}`, brings = !one || j === round % 2;
        if (brings) b.add('a1', { key: k, about: { f: ['Bo', 'bo@example.com'], t: [], s: k, p: '', d: uid, n: uid }, words: [], letter: Buffer.from(k) });
        if (brings) { mine.add(`a1/${k}`); b.set(`p:a1/INBOX/${uid}`, [k, ''], { large: pick(2) > 0 }); } else b.set(`x:${uid}`, 1);
        const does = ([['look', 'save'], ['save', 'look'], ['look', 'save', 'tidy']][pick(3)]).filter((x) => brings || x !== 'tidy').map((x) => b[x](true).catch((e) => { if (!/isn’t there/.test(e.message)) throw e; }));
        await (stop && !j ? Promise.race([Promise.all(does), until('it goes on or was stopped', () => left < 0, 1e4)]) : Promise.all(does));
        if (stop && !j && left < 0) return;
        for (const x of mine) if (b.mails.get(x)?.at.length && !b.fresh.has(x) && !b.dirty) stored.add(x);
        lacks(b, `window ${j + 1}`, mine);
      }
      // Before another window brings mails, the one that did it stores everything.
      if (one && j === round % 2) await b.save(true);
    }))]);
  }
  for (let i = 0; i < 4; i++) for (const b of boxes.slice(stop ? 1 : 0)) { await b.look(); await b.save(true); if (!one) await b.tidy(); }
  const last = await new Mail.Box(shelf.computer('three'), { wait: 1e9 }).open();
  if (stop && left >= 0) wrong.push(`${seed}: nobody was stopped`); if (stored.size < 5) wrong.push(`${seed}: only ${stored.size} were stored`);
  lacks(last, 'a new computer', stop ? stored : [...put.values()].flatMap((x) => [...x]));
  return wrong;
}

await it('looking, storing and tidying at the same moment lose nothing', async () => {
  for (const [what, o] of [['two computers', {}], ['two windows of one computer', { me: ['one', 'one'] }], ['one stops in the middle', { stop: true }], ['one of two windows stops', { me: ['one', 'one'], stop: true }]]) {
    const wrong = []; for (let seed = 1; seed <= 12; seed++) wrong.push(...await mixed(seed, o));
    assert.equal(wrong.length, 0, `${what}: ${wrong.length} times, first ${wrong.slice(0, 4).join(', ')}`);
  }
});

await it('a window that takes over doesn’t remove what it hasn’t read', async () => {
  const shelf = new Shelf(), open = async (me) => { const c = shelf.computer(me); c.away = true; return new Mail.Box(c, { wait: 1e9 }).open(); }, add = (b, i) => { b.add('a1', { key: `u${i}`, about: { f: ['Bo', 'bo@example.com'], t: [], s: `u${i}`, p: '', d: i, n: i }, words: [], letter: Buffer.from(`u${i}`) }); b.set(`p:a1/INBOX/${i}`, [`u${i}`, '']); };
  const a = await open('one'); add(a, 1); await a.save(true);
  const b = await open('one'); add(a, 2); await a.save(true);
  const most = Mail.Box.FRESH; Mail.Box.FRESH = 1; try { add(b, 3); await b.save(true); } finally { Mail.Box.FRESH = most; }
  for (const x of [b, await open('three')]) { await x.look(); assert.deepEqual([1, 2, 3].filter((i) => !x.mails.get(`a1/u${i}`)?.at.length), []); }
});

await it('a host that doesn’t answer keeps nobody from storing', async () => {
  const add = (b, n) => { for (let i = n; i < n + 5; i++) { b.add('a1', { key: `u${i}`, about: { f: ['Bo', 'bo@example.com'], t: [], s: `u${i}`, p: '', d: i, n: i }, words: [], letter: Buffer.from(`u${i}`) }); b.set(`p:a1/INBOX/${i}`, [`u${i}`, ''], { large: true }); } };
  const soon = (what, p) => Promise.race([p, sleep(3000).then(() => { throw new Error(`${what} waits for the host`); })]);
  for (const name of [/^State/, /^New/, / list/, / letters/]) {
    const shelf = new Shelf(), c = shelf.computer('one'), a = await new Mail.Box(c, { wait: 1e9 }).open(), other = shelf.computer('two'), b = await new Mail.Box(other, { wait: 1e9 }).open(); c.away = other.away = true;
    for (let i = 0; i < 9; i++) { add(a, i * 5); await a.save(true); const [p] = [...a.packs.values()].filter((x) => x.kind === 'fresh'); await a.writePack(await a.takeOut(p)); await a.drop(p); }
    a.held?.clear();
    await b.look(); add(b, 100); await b.save(true); await b.writePack((await b.takeOut([...b.packs.values()].find((x) => x.kind === 'fresh')))); await b.save(true);
    let asked = 0; const read = c.read; c.read = (id, o) => (name.test(shelf.files.get(id)?.name) ? (asked++, new Promise(() => {})) : read(id, o));
    a.look().catch(() => {}); if (/letters/.test(name)) a.tidy().catch(() => {});
    await until(`somebody waits for ${name}`, () => asked);
    add(a, 200); await soon('storing', a.save(true)); assert.ok(!a.dirty, 'not all is stored');
    add(a, 300); a.keep('accounts', 's:x', 1); await soon('closing', a.close());
    const last = await new Mail.Box(shelf.computer('three'), { wait: 1e9 }).open();
    for (const n of [0, 44, 100, 104, 200, 204, 300, 304]) assert.ok(last.mails.get(`a1/u${n}`)?.at.length, `u${n} after ${name}`);
    assert.equal(last.setting('x'), 1);
  }
});

await it('sending, and the copy of it is there once', async () => {
  for (const kind of ['gmail', 'icloud']) {
    const p = await provider(kind), shelf = new Shelf(), c = await computer(shelf);
    p.put(mail('Question'));
    await c.on();
    const post = (o) => c.box.keep('drafts', `o:${o.id}`, { acct: 'a1', to: [['bo@example.com', 'Bo']], subject: 'Answer', text: 'Yes', html: '<p>Yes</p>', by: 'one', state: 'waiting', when: Date.now(), made: Date.now(), mid: `${o.id}@example.org`, files: [], ...o });
    post({ id: 'x1', bcc: [['secret@example.com']], of: c.m('Question').id, how: 'reply', answers: c.m('Question').about.i, before: [c.m('Question').about.i] });
    await until('it went', () => p.sent.length === 1);
    assert.deepEqual(p.sent[0].to, ['bo@example.com', 'secret@example.com']);
    assert.ok(!/secret|bcc|X-Mailer|User-Agent/i.test(p.sent[0].raw) && /\+0000/.test(p.sent[0].raw), p.sent[0].raw);
    await until('it is in the conversation', () => c.box.list('inbox').some(({ th }) => c.box.of(th).length === 2) && !c.box.all('drafts', 'o:').length);
    await sleep(200);
    assert.equal(c.box.list('sent').length, 1);
    assert.equal(p.folder(kind === 'gmail' ? '[Gmail]/All Mail' : 'Sent Messages').mails.filter((m) => m.raw.includes('x1@example.org')).length, 1);
    await until('the question is marked', () => c.m('Question').answered);
    post({ id: 'x2', when: Date.now() + 400 });
    await sleep(200); assert.equal(p.sent.length, 1); await until('later', () => p.sent.length === 2);
    p.odd.cutAfter = true;
    post({ id: 'x3' });
    await until('it isn’t sure', () => c.box.all('drafts', 'o:')[0]?.state === 'unsure');
    post({ id: 'x3', state: 'none' }); post({ id: 'x4', to: [['nobody@example.com']] });
    await until('refused', () => c.box.all('drafts', 'o:').find((o) => o.id === 'x4').state === 'refused');
    post({ id: 'x5', by: 'two' });
    await sleep(200); assert.equal(p.sent.length, 3, 'only the computer where it was written sends it');
    await c.stop(); p.stop();
  }
});

await it('a wrong password isn’t tried again by itself', async () => {
  const p = await provider('gmail', { pass: 'other' }), c = await computer(new Shelf());
  await until('it says so', () => c.acct().state === 'login');
  await sleep(500);
  assert.equal(p.log.filter((l) => /AUTHENTICATE|LOGIN/.test(l)).length, 1);
  c.box.keep('accounts', 'a:a1', { ...ACCOUNT, pass: 'other' });
  await until('the right one', () => c.acct()?.state === 'on');
});

await it('the host can’t be reached for a while', async () => {
  const p = await provider('dovecot'), shelf = new Shelf();
  const c = await computer(shelf);
  await c.on();
  shelf.down = true;
  p.put(mail('Kept'));
  await until('it is shown', () => c.m('Kept'));
  c.box.act([c.m('Kept')], { star: 1 });
  await sleep(400);
  assert.ok(c.box.dirty && c.box.problem);
  shelf.down = false;
  await c.box.save(true);
  assert.ok(!c.box.dirty && !c.box.problem);
  await c.stop();
  assert.ok((await computer(shelf, 'one', { sync: false })).m('Kept').star);
});
console.log(`${bad} bad, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
