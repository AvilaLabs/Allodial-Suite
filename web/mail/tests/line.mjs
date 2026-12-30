// The connection to a provider: signing in, folders, mails, flags, moving, sending, and servers that misbehave. Without a browser.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { Provider } from './provider.mjs';
import { pipe, worker } from './pipe.mjs';
const need = createRequire(import.meta.url), Mail = need('../files.js');
need('../workers.js');
const PASS = 'abcd efgh ijkl mnop', USER = 'ana@example.org', sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, bad = 0;
const t0 = Date.now(), way = pipe({ 993: 7961, 465: 7962, 143: 7963, 587: 7964 });
const it = async (name, f) => { try { await f(); console.log('ok  ', name); } catch (e) { bad++; console.log('BAD ', name, e.stack.split('\n').slice(0, 5).join('\n')); } };
const server = (o = {}) => ({ host: 'localhost', port: 993, user: USER, pass: PASS, ...o });
const mail = (s, text = 'Hello', more = '') => `From: Bo <bo@example.com>\r\nTo: ana@example.org\r\nSubject: ${s}\r\nMessage-ID: <${++n}@example.com>\r\n${more}\r\n${text}\r\n`;
const refuses = async (p, like, kind) => { const e = await p.then(() => null, (e) => e); assert.ok(e, 'it should have failed'); assert.match(e.message, like); if (kind) assert.equal(e.kind, kind, e.message); assert.ok(!e.message.includes(PASS) && !e.message.includes(btoa(`\0${USER}\0${PASS}`)), 'the password is in the error'); };
const live = async (p, f) => { await p.start(7961, 7962, 7963, 7964); const w = Mail.workers((name) => worker(name, name === 'line.js' ? way : null)); try { await f(w, p); } finally { w.stop(); p.stop(); way.stop(); await sleep(20); } };

for (const kind of ['gmail', 'icloud', 'yahoo', 'dovecot', 'old']) for (const pieces of [0, 7]) await it(`${kind}${pieces ? ', in small pieces' : ''}`, () => live(new Provider(kind), async (w, p) => {
  way.pieces = pieces;
  for (let i = 0; i < 5; i++) p.put(mail(`Nr ${i} Grüße`), { flags: i % 2 ? ['\\Seen'] : [] });
  const news = [];
  w.on((m) => news.push(m));
  const c = await w.line('connect', { id: 'a', server: server() });
  assert.equal(c.gmail, kind === 'gmail');
  const f = await w.line('folders', { id: 'a' });
  assert.equal(f.length, p.folders.size);
  if (kind === 'dovecot') assert.equal(f.at(-1).name, 'INBOX.Büro');
  const box = kind === 'gmail' ? '[Gmail]/All Mail' : 'INBOX', at = await w.line('place', { id: 'a', folder: box, listen: true });
  assert.deepEqual([at.exists, at.next], [5, 6]);
  assert.deepEqual(await w.line('search', { id: 'a', folder: box, where: { all: 1 } }), [1, 2, 3, 4, 5]);
  assert.deepEqual(await w.line('search', { id: 'a', folder: box, where: { from: 9 } }), []);
  assert.deepEqual(await w.line('search', { id: 'a', folder: box, where: { id: '2@example.com' } }).then((l) => l.length <= 1), true);
  const about = await w.line('about', { id: 'a', folder: box, uids: [1, 2, 3, 5] });
  assert.equal(about.length, 4);
  assert.ok(about[0][1].size > 100 && Math.abs(about[0][1].date - Date.now()) < 60e3);
  if (kind === 'gmail') assert.ok(about[0][1].gmid && about[0][1].labels[0] === '\\Inbox');
  const [[uid, raw]] = await w.line('mails', { id: 'a', folder: box, uids: [4] });
  assert.ok(uid === 4 && Buffer.from(raw).equals(p.folder(box).mails[3].raw));
  await w.line('store', { id: 'a', folder: box, uids: [1, 2], how: '+', what: ['\\Seen', '\\Flagged'] });
  assert.ok(p.folder(box).mails[0].flags.has('\\Flagged'));
  assert.deepEqual((await w.line('flags', { id: 'a', folder: box, which: '1:*', since: at.modseq })).length, c.changes ? 2 : 5);
  if (kind === 'gmail') { await w.line('store', { id: 'a', folder: box, uids: [3], how: '+', what: ['Büro & "mehr"', '\\Starred'], labels: true }); assert.ok(p.folder(box).mails[2].labels.has('Büro & "mehr"')); const [[, x]] = await w.line('about', { id: 'a', folder: box, uids: [3] }); assert.ok(x.labels.includes('Büro & "mehr"'), x.labels); }
  await w.line('folder', { id: 'a', how: 'make', raw: 'Neu' });
  const moved = await w.line('move', { id: 'a', folder: box, uids: [1, 2], to: 'Neu' });
  if (kind !== 'old') assert.deepEqual(moved, [[1, 1], [2, 2]]);
  assert.deepEqual([p.folder('Neu').mails.length, p.folder(box).mails.length], [2, 3]);
  await w.line('append', { id: 'a', folder: 'Neu', flags: ['\\Seen'], bytes: new Uint8Array(Buffer.from(mail('added'))) });
  assert.equal(p.folder('Neu').mails.length, 3);
  await w.line('remove', { id: 'a', folder: 'Neu', uids: [1] });
  assert.equal(p.folder('Neu').mails.length, 2);
  if (kind !== 'old') { await sleep(700); news.length = 0; p.put(mail('new')); for (let i = 0; i < 60 && !news.length; i++) await sleep(30); assert.deepEqual(news[0], { about: 'a', news: box }); assert.equal((await w.line('search', { id: 'a', folder: box, where: { from: 6 } })).length, 1); }
  assert.ok(!p.log.some((l) => /BAD|ERROR|CLEAR/.test(l)), p.log.filter((l) => /BAD|ERROR|CLEAR/.test(l)));
}));
way.pieces = 0;

await it('a large mail comes in parts', () => live(new Provider('dovecot'), async (w, p) => {
  const file = 'QUJD'.repeat(15).concat('\r\n').repeat(9000);
  p.put(`Subject: large\r\nContent-Type: multipart/mixed; boundary="x"\r\n\r\n--x\r\nContent-Type: multipart/alternative; boundary="y"\r\n\r\n--y\r\nContent-Type: text/plain\r\n\r\nHello\r\n--y\r\nContent-Type: text/html\r\n\r\n<b>Hello</b>\r\n--y--\r\n--x\r\nContent-Type: application/pdf; name="a.pdf"\r\nContent-Disposition: attachment; filename="a.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${file}\r\n--x--\r\n`);
  await w.line('connect', { id: 'a', server: server() });
  const [[, raw, parts]] = await w.line('mails', { id: 'a', folder: 'INBOX', uids: [1], cut: 100000 });
  assert.ok(raw.length < 101000);
  assert.deepEqual(parts.map((x) => [x[0], x[1], x[2], x[6]]), [['1.1', 'text/plain', '', false], ['1.2', 'text/html', '', false], ['2', 'application/pdf', 'a.pdf', true]]);
  const [m] = await w.read('take', { mails: [{ raw, size: p.folder('INBOX').mails[0].raw.length, parts }] });
  assert.ok(m.letter.length < 500 && m.about.a === 1 && m.words.includes('hello') && m.words.includes('pdf'));
  const b = await w.line('part', { id: 'a', folder: 'INBOX', uid: 1, path: '2', encoding: 'base64' });
  assert.equal(b.length, 9000 * 45);
}));

await it('sending, with TLS from the start and with STARTTLS', () => live(new Provider('icloud'), async (w, p) => {
  const bytes = new Uint8Array(Buffer.from('Subject: x\r\n\r\n.\r\n..a\r\nend'));
  await w.line('send', { server: server({ port: 465 }), from: USER, to: ['b@example.com', 'c@example.com'], bytes });
  await w.line('send', { server: server({ port: 587, later: true }), from: USER, to: ['b@example.com'], bytes });
  assert.deepEqual(p.sent.map((m) => [m.to.length, m.raw]), [[2, 'Subject: x\r\n\r\n.\r\n..a\r\nend\r\n'], [1, 'Subject: x\r\n\r\n.\r\n..a\r\nend\r\n']]);
  assert.ok(p.log.includes('SMTP EHLO [127.0.0.1]') && !p.log.includes('IN THE CLEAR'));
  await refuses(w.line('send', { server: server({ port: 465 }), from: USER, to: ['nobody@example.com'], bytes }), /nobody@example.com\. Nothing was sent/);
  await refuses(w.line('send', { server: server({ port: 465 }), from: USER, to: ['a@b.c>\r\nDATA'], bytes }), /isn’t a valid email address/);
  await refuses(w.line('send', { server: server({ port: 465, pass: 'wrong' }), from: USER, to: ['b@example.com'], bytes }), /didn’t accept this address/, 'login');
  p.odd.size = 10;
  await refuses(w.line('send', { server: server({ port: 465 }), from: USER, to: ['b@example.com'], bytes }), /too large/, 'no');
  p.odd.size = 0; p.odd.cutAfter = true;
  await refuses(w.line('send', { server: server({ port: 465 }), from: USER, to: ['b@example.com'], bytes }), /may or may not/, 'unsure');
  p.odd.bare = true;
  await refuses(w.line('send', { server: server({ port: 587, later: true }), from: USER, to: ['b@example.com'], bytes }), /encrypted connection/);
  assert.equal(p.sent.length, 3);
  p.kind = 'old';
  await w.line('send', { server: server({ port: 465 }), from: USER, to: ['b@example.com'], bytes });
}));

await it('IMAP with STARTTLS', () => live(new Provider('dovecot'), async (w, p) => {
  await w.line('connect', { id: 'a', server: server({ port: 143, later: true }) });
  assert.ok((await w.line('folders', { id: 'a' })).length > 3 && !p.log.includes('IN THE CLEAR'));
}));
await it('words that are put in before TLS end the connection', () => live(new Provider('dovecot', { odd: { injected: '* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] hi\r\nm1 OK x\r\n' } }), (w) => refuses(w.line('connect', { id: 'a', server: server({ port: 143, later: true }) }), /Nothing was sent|TLS|encrypted|certificate/i)));
await it('a wrong password', () => live(new Provider('gmail'), (w) => refuses(w.line('connect', { id: 'a', server: server({ pass: 'nope' }) }), /didn’t accept this address and password/, 'login')));
await it('a server that says the password back', () => live(new Provider('dovecot', { odd: { AUTHENTICATE: (c, tag, rest) => `${tag} NO I don’t know ${rest} ${PASS}\r\n` } }), (w) => refuses(w.line('connect', { id: 'a', server: server() }), /doesn’t take/, 'login')));
for (const cert of ['old', 'other', 'self']) await it(`a certificate that is ${cert}`, () => live(new Provider('gmail', { cert }), async (w, p) => { await refuses(w.line('connect', { id: 'a', server: server() }), /certificate.*Nothing was sent/); assert.equal(p.log.length, 0); }));

// What a bad server may do.
const odd = (name, odd, f) => it(name, () => live(new Provider('dovecot', { odd }), async (w, p) => { p.put(mail('a')); p.put(mail('b')); await f(w, p); }));
const into = (w) => w.line('connect', { id: 'a', server: server() });
await odd('it hangs up in the middle', { 'UID FETCH': (c) => { c.write('* 1 FETCH (UID 1 BODY[] {5000}\r\nabc'); c.socket.destroy(); return ''; } }, async (w) => { await into(w); await refuses(w.line('mails', { id: 'a', folder: 'INBOX', uids: [1] }), /cut/, 'cut'); });
await odd('it announces a huge piece', { 'UID FETCH': '* 1 FETCH (UID 1 BODY[] {99999999999}\r\n' }, async (w) => { await into(w); await refuses(w.line('mails', { id: 'a', folder: 'INBOX', uids: [1] }), /too large/); });
await odd('it sends a line without an end', { 'UID SEARCH': (c) => { for (let i = 0; i < 200; i++) c.write('x'.repeat(50000)); return ''; } }, async (w) => { await into(w); await refuses(w.line('search', { id: 'a', folder: 'INBOX', where: { all: 1 } }), /invalid response/); });
await odd('it counts wrongly', { count: 4000000, 'UID SEARCH': '* SEARCH 1 2 2 abc 99999999999999999999 4\r\n* ESEARCH (TAG "x") UID ALL 1:4000000000\r\nTAG OK x\r\n' }, async (w) => { await into(w); const l = await w.line('search', { id: 'a', folder: 'INBOX', where: { all: 1 } }); assert.ok(l.length <= 1000010); });
await odd('it answers what no one asked', { 'UID FETCH': '* 1 FETCH (UID 77 FLAGS (\\Seen))\r\n* 2 FETCH NIL\r\n* 3 FETCH ((((\r\n* garbage\r\nzz OK x\r\nTAG OK x\r\n' }, async (w) => { await into(w); assert.deepEqual(await w.line('mails', { id: 'a', folder: 'INBOX', uids: [1] }), []); });
await odd('it says no', { SELECT: 'TAG NO [UNAVAILABLE] later\r\n' }, async (w) => { await into(w); await refuses(w.line('place', { id: 'a', folder: 'INBOX' }), /refused \(later\)/, 'no'); assert.ok((await w.line('folders', { id: 'a' })).length); });
await odd('names of folders with a line in them', {}, async (w, p) => { await into(w); await w.line('folder', { id: 'a', how: 'make', raw: 'x"\r\nm9 DELETE INBOX\r\n' }); assert.ok(p.folder('INBOX') && p.folder('x"\r\nm9 DELETE INBOX\r\n')); });
await it('something else is there', () => live(new Provider('gmail', { odd: { hello: 'HTTP/1.1 400 Bad Request\r\n\r\n' } }), (w) => { const t = setTimeout(() => w.stop(), 1500); return refuses(into(w), /closed|answer|want/).finally(() => clearTimeout(t)); }));
console.log(`${bad} bad, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
