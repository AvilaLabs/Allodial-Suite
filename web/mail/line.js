// The connections to the mail providers. This worker holds the TLS, which ends in here, and speaks IMAP and SMTP. The program behind the
// page only passes the scrambled bytes along. It gets the login for the mail and nothing else of Drive, and hands over mails as they
// came, without looking into them.
'use strict';
if (globalThis.location?.host === 'allodial.invalid') importScripts('../phone/send.js'); // the app for phones
importScripts('engine.js');

const { call, both, piece } = Engine, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const patient = (p, ms, why) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Trouble(why, 'cut')), ms); })]).finally(() => clearTimeout(t)); };

// ---- the way out ----------------------------------------------------------------------------------------------------------------

const ME = crypto.getRandomValues(new Uint8Array(16)), lines = new Map();
async function pass(what, ...parts) {
  let r;
  try { r = await fetch('/mail', { method: 'POST', body: join([what], ME, ...parts) }); } catch { throw new Trouble('The program behind this page doesn’t answer.', 'away'); }
  const b = new Uint8Array(await r.arrayBuffer());
  if (!r.ok) throw new Trouble(words(b.slice(0, 300)), 'away');
  return b;
}
let listening = false;
/** One question stays open for all connections, and is answered as soon as something came. */
async function listen() {
  if (listening) return;
  listening = true;
  try {
    while (lines.size) {
      const b = await pass(3), v = new DataView(b.buffer);
      for (let at = 0; at < b.length; ) {
        const id = v.getUint32(at), over = b[at + 4], n = v.getUint32(at + 5), l = lines.get(id);
        if (over) l?.end(new Trouble('The connection was cut.', 'cut')); else l?.came(b.subarray(at + 9, at + 9 + n));
        at += 9 + n;
      }
    }
  } catch (e) { for (const l of [...lines.values()]) l.end(e); } finally { listening = false; }
}

class Line {
  static async open(host, port, later = false) {
    const l = new Line();
    l.host = host;
    l.tls = +words(call('open', [later ? 1 : 0], text(host)));
    l.sending = Promise.resolve();
    l.got = []; l.over = null; l.imap = false;
    try { l.id = new DataView((await pass(1, [port >> 8, port & 255], text(host))).buffer).getUint32(0); } catch (e) { call('close', four(l.tls)); throw e; }
    lines.set(l.id, l);
    listen();
    l.flush();
    return l;
  }
  /** Sends what has to go out, one after the other. */
  flush() {
    const b = call('wire', four(this.tls));
    for (let i = 0; i < b.length; i += 256 << 10) {
      const some = b.slice(i, i + (256 << 10));
      this.sending = this.sending.then(() => (this.over ? null : pass(2, four(this.id), some))).catch((e) => this.end(e));
    }
    return this.sending;
  }
  came(b) {
    if (this.over) return;
    this.heard = Date.now();
    try {
      if (this.imap) {
        const [all, bytes] = both('answers', four(this.tls), b);
        this.flush();
        for (const a of all) this.answer(a, bytes);
        return;
      }
      const plain = call('heard', four(this.tls), b);
      this.flush();
      if (plain.length) { this.got.push(plain); this.wake?.(); }
    } catch (e) {
      // The provider is told why, and what went wrong here counts more than that it hangs up then.
      this.why = e;
      if (e.kind === 'broken') return this.end(e);
      this.flush().finally(() => this.end(e));
    }
  }
  /** The next line of an SMTP server, or of an IMAP server before TLS. */
  async read() {
    for (this.rest ??= ''; !this.rest.includes('\n'); this.rest += words(this.got.shift())) {
      if (this.rest.length > 16384) throw new Trouble('The server sends a line that never ends.');
      while (!this.got.length) { if (this.over) throw this.over; await patient(new Promise((r) => (this.wake = r)), 60e3, 'The server doesn’t answer.'); this.wake = null; }
    }
    const n = this.rest.indexOf('\n'), l = this.rest.slice(0, n).replace(/\r$/, '');
    this.rest = this.rest.slice(n + 1);
    return l;
  }
  say(b) {
    if (this.over) throw this.over;
    call('say', four(this.tls), typeof b === 'string' ? text(b) : b);
    return this.flush();
  }
  begin() {
    if (this.got.length || this.rest) throw new Trouble('The server says too much before the connection is safe. Nothing was sent.');
    call('begin', four(this.tls));
    return this.flush();
  }
  end(why = new Trouble('The connection was closed.', 'cut')) {
    if (this.over) return;
    this.over = this.why ?? why;
    lines.delete(this.id);
    try { call('close', four(this.tls)); } catch {}
    pass(4, four(this.id)).catch(() => {});
    this.wake?.();
    this.ended?.(this.over);
  }
}

// ---- IMAP ------------------------------------------------------------------------------------------------------------------------------

const upper = (s) => String(s ?? '').toUpperCase(), list = (v) => (Array.isArray(v) ? v : []), number = (v) => (/^\d{1,19}$/.test(v) ? +v : 0);
/** Numbers as a server gives and takes them, such as 4:7,9. */
const ranges = (l) => { const out = []; for (const n of [...l].sort((a, b) => a - b)) { const r = out.at(-1); if (r && n <= r[1] + 1) r[1] = Math.max(n, r[1]); else out.push([n, n]); } return out.map(([a, z]) => (a === z ? `${a}` : `${a}:${z}`)).join(','); };
function* spread(s) { let left = 1e6; for (const r of String(s || '').split(',')) { const m = /^(\d+)(?::(\d+))?$/.exec(r); if (m) for (let a = Math.min(+m[1], +(m[2] ?? m[1])), z = Math.max(+m[1], +(m[2] ?? m[1])); a <= z && left-- > 0; a++) yield a; } }
const pairs = (l) => { const m = new Map(); for (let i = 0; i + 1 < l.length; i += 2) if (typeof l[i] === 'string') m.set(l[i].toUpperCase(), l[i + 1]); return m; };

class Imap {
  constructor(line, tell) { Object.assign(this, { line, tell, caps: new Set(), n: 0, asked: null, on: null, queue: Promise.resolve(), exists: 0 }); }

  static async open({ host, port, later, user, pass: secret }, tell) {
    const line = await patient(Line.open(host, port, later), 30e3, `${host} doesn’t answer.`), me = new Imap(line, tell);
    try {
      if (later) {
        // Before TLS only two things are said, and nothing that comes back is kept.
        await line.read();
        await line.say('a STARTTLS\r\n');
        let l;
        do l = await line.read(); while (l.startsWith('*'));
        if (!/^a OK/i.test(l)) throw new Trouble('The server doesn’t offer an encrypted connection there. Nothing was sent.');
        await line.begin();
      }
      line.answer = (a, bytes) => me.answer(a, bytes);
      line.ended = (e) => me.over(e);
      line.imap = true;
      if (!later) await patient(new Promise((ok, no) => { me.hello = [ok, no]; }), 30e3, `${host} doesn’t answer.`);
      if (!me.caps.size || later) await me.ask('CAPABILITY');
      await me.login(user, secret);
      if (!me.fresh) await me.ask('CAPABILITY');
      if (me.caps.has('ENABLE') && (me.caps.has('CONDSTORE') || me.caps.has('QRESYNC')) && !me.gmail) await me.ask('ENABLE CONDSTORE').catch(() => {});
      return me;
    } catch (e) { line.end(e); throw line.over && line.over !== e && e.kind !== 'login' ? line.over : e; }
  }
  get gmail() { return this.caps.has('X-GM-EXT-1'); }
  get changes() { return this.caps.has('CONDSTORE') || this.caps.has('QRESYNC'); }

  async login(user, secret) {
    if (/[\r\n\0]/.test(user + secret)) throw new Trouble('The address or the password has something in it that can’t be sent.', 'login');
    this.fresh = false;
    try {
      // PLAIN takes any letters, and LOGIN is what every server knows.
      if (this.caps.has('AUTH=PLAIN')) {
        const b = btoa(String.fromCharCode(...text(`\0${user}\0${secret}`)));
        await (this.caps.has('SASL-IR') ? this.ask(`AUTHENTICATE PLAIN ${b}`) : this.ask('AUTHENTICATE PLAIN', [text(b)], true));
      } else if (this.caps.has('LOGINDISABLED')) throw new Trouble('This server doesn’t take a password.', 'login');
      else await this.ask('LOGIN ', [text(user), ' ', text(secret)]);
    } catch (e) {
      if (e.kind !== 'no') throw e;
      // What the server says goes along, but never what was sent to it.
      const said = e.said && ![secret, btoa(String.fromCharCode(...text(`\0${user}\0${secret}`)))].some((x) => e.said.includes(x)) ? ` It says “${e.said.slice(0, 200)}”` : '';
      throw new Trouble(e.code === 'UNAVAILABLE' ? `The server can’t check the password at the moment.${said}` : `The server doesn’t take this address with this password.${said}`, e.code === 'UNAVAILABLE' ? 'line' : 'login');
    }
  }

  over(e) { this.gone = e; this.hello?.[1](e); const a = this.asked; this.asked = null; a?.no(e); this.tell({ over: e.message, kind: e.kind }); }

  answer(a, bytes) {
    const k = a.kind, take = (v) => (v && !Array.isArray(v) && typeof v === 'object' ? bytes.slice(v.at, v.at + v.n) : v);
    const code = upper(a.code[0]);
    if (code === 'CAPABILITY') this.learn(a.code.slice(1));
    if (a.tag === '*') {
      if (k === 'CAPABILITY') this.learn(a.data);
      else if (k === 'BYE') this.bye = a.text;
      else if (this.hello) { const [ok, no] = this.hello; this.hello = null; if (k === 'OK' || k === 'PREAUTH') ok(); else no(new Trouble('The server doesn’t want to talk at the moment.')); }
      if (k === 'EXISTS') { this.exists = a.n; this.news(); }
      if (k === 'EXPUNGE' || k === 'VANISHED') { if (k === 'EXPUNGE') this.exists = Math.max(0, this.exists - 1); this.news(); }
      // What a mail holds may be somewhere in the answer, so all counted bytes are taken out of it.
      const deep = (v) => (Array.isArray(v) ? v.map(deep) : take(v));
      if (k === 'FETCH' && !this.asked?.fetch) this.news();
      this.asked?.heard?.({ ...a, data: a.data.map(deep) });
      return;
    }
    const q = this.asked;
    if (a.tag === '+') return q?.more?.();
    if (!q || a.tag !== q.tag) return;
    this.asked = null;
    if (k === 'OK') q.ok(a); else q.no(Object.assign(new Trouble(`The server refused (${a.text.slice(0, 200) || k}).`, 'no'), { said: a.text, code }));
  }
  learn(l) { this.caps = new Set(l.filter((x) => typeof x === 'string').map((x) => x.toUpperCase())); this.fresh = true; }
  /** Something changed in the folder. If the connection isn't listening at this moment, it is told as soon as it does. */
  news() { if (!this.idles) this.missed = true; else { this.missed = false; clearTimeout(this.bell); this.bell = setTimeout(() => this.tell({ news: this.on }), 300); } }

  /** One question after the other. In `more` bytes are said as counted, so nothing in them can be taken for a question. */
  ask(what, more = [], bare = false, o = {}) {
    if (this.gone) return Promise.reject(this.gone);
    const tag = `m${++this.n}`, wait = (ms) => new Promise((r) => { const t = setTimeout(() => { this.asked.more = null; r(false); }, ms); this.asked.more = () => { clearTimeout(t); this.asked.more = null; r(true); }; });
    const heard = [], all = new Promise((ok, no) => { this.asked = { tag, ok: (a) => ok({ heard, end: a }), no, heard: o.heard ?? ((a) => heard.push(a)), fetch: o.fetch }; });
    all.catch(() => {});
    (async () => {
      let line = `${tag} ${what}`;
      for (const m of more) {
        if (typeof m === 'string') { line += m; continue; }
        const soft = !bare && (this.caps.has('LITERAL+') || (this.caps.has('LITERAL-') && m.length <= 4096));
        this.line.say(bare ? `${line}\r\n` : `${line}{${m.length}${soft ? '+' : ''}}\r\n`);
        if (!soft && !(await wait(30e3))) return; // it was refused, and `all` knows
        this.line.say(m);
        line = '';
      }
      this.line.say(`${line}\r\n`);
    })().catch((e) => this.over(e));
    // A server may take long, but not without a sign of life.
    const watch = setInterval(() => { if (Date.now() - Math.max(this.line.heard || 0, since) > (o.patience || 90e3)) this.line.end(new Trouble('The server doesn’t answer any more.', 'cut')); }, 5000), since = Date.now();
    return all.finally(() => clearInterval(watch));
  }

  /** Everything that is wanted waits for what came before. Between them the connection listens for new mail. */
  run(f) {
    const r = this.queue.then(async () => { if (this.gone) throw this.gone; clearTimeout(this.rest); await this.wakeUp(); return f(); });
    this.queue = r.catch(() => {});
    this.queue.then(() => { clearTimeout(this.rest); if (!this.gone && this.listens) this.rest = setTimeout(() => { this.queue = this.queue.then(() => this.idle()).catch(() => {}); }, 400); });
    return r;
  }
  async idle() {
    if (this.gone || this.idles || !this.listens) return;
    // Another folder may have been open in between.
    const was = this.known, at = await this.select(this.listens);
    if (was && ['next', 'exists', 'modseq'].some((k) => at[k] !== was[k])) this.missed = true;
    this.known = at;
    if (!this.caps.has('IDLE')) { this.idles = { end: async () => clearInterval(t) }; const t = setInterval(() => { const { idles } = this; this.idles = null; this.queue = this.queue.then(() => this.ask('NOOP')).catch(() => {}).then(() => { if (!this.gone) this.idles = idles; }); }, 60e3); return; }
    const all = this.ask('IDLE', [], false, { patience: 1e12 });
    let on;
    const ready = new Promise((r) => (on = r));
    this.asked.more = () => on(true);
    all.catch(() => {}).then(() => on(false));
    if (!(await patient(ready, 30e3, 'The server doesn’t answer any more.').catch((e) => { this.line.end(e); }))) return;
    // Servers hang up after half an hour, and some networks after a few minutes without a word.
    const again = setTimeout(() => this.run(() => this.ask('NOOP')).catch(() => {}), 9 * 60e3);
    this.idles = { end: async () => { clearTimeout(again); this.line.say('DONE\r\n'); await patient(all, 20e3, 'The server doesn’t answer any more.').catch((e) => { if (e.kind === 'cut') this.line.end(e); }); } };
    if (this.missed) this.news();
  }
  async wakeUp() { const i = this.idles; this.idles = null; if (i) await i.end(); if (this.gone) throw this.gone; }

  name(raw) { return /^[\x20-\x7e]*$/.test(raw) && !/["\\]/.test(raw) ? `"${raw}"` : text(raw); }
  async select(raw, force = false) {
    if (this.on === raw && !force) return this.place;
    const n = this.name(raw), end = this.changes ? ' (CONDSTORE)' : '', p = { exists: 0, validity: 0, next: 0, modseq: 0, keeps: null };
    this.on = null;
    const { heard } = await this.ask('SELECT ', [n, end]);
    for (const a of heard) {
      const c = upper(a.code[0]), v = a.code[1];
      if (a.kind === 'EXISTS') p.exists = a.n;
      if (c === 'UIDVALIDITY') p.validity = number(v); if (c === 'UIDNEXT') p.next = number(v); if (c === 'HIGHESTMODSEQ') p.modseq = number(v);
      if (c === 'PERMANENTFLAGS') p.keeps = list(v).includes('\\*');
    }
    this.on = raw; this.exists = p.exists; this.missed = false;
    return (this.place = p);
  }

  async folders() {
    const special = this.caps.has('SPECIAL-USE') && !this.gmail && !this.caps.has('XLIST');
    let heard;
    // Some say that they know this and then don't.
    try { ({ heard } = await this.ask(special ? 'LIST "" "*" RETURN (SPECIAL-USE)' : 'LIST "" "*"')); } catch (e) { if (e.kind !== 'no' || !special) throw e; ({ heard } = await this.ask('LIST "" "*"')); }
    return heard.filter((a) => a.kind === 'LIST' && a.data.length >= 3).slice(0, 2000).map(({ data: [flags, between, name] }) => {
      const raw = name instanceof Uint8Array ? words(name) : String(name), f = list(flags).map((x) => String(x).toLowerCase());
      return { raw, name: words(call('name', text(raw))), between: typeof between === 'string' ? between : '', flags: f, can: !f.includes('\\noselect') && !f.includes('\\nonexistent') };
    });
  }

  async search(where) {
    // Only what is made here is ever asked.
    const what = where.all ? 'ALL' : where.from ? `UID ${+where.from}:*` : where.id ? `HEADER Message-ID "${where.id.replace(/[^\x21-\x7e]|["\\]/g, '')}"` : where.gmail === 'inbox' ? 'X-GM-RAW "in:inbox"' : where.since ? `SINCE ${day(where.since)}` : 'ALL';
    const short = this.caps.has('ESEARCH') && !where.id, { heard } = await this.ask(`UID SEARCH ${short ? 'RETURN (ALL) ' : ''}${what}`);
    const out = [];
    for (const a of heard) {
      if (a.kind === 'SEARCH') for (const n of a.data) { if (number(n)) out.push(+n); }
      if (a.kind === 'ESEARCH') for (let i = 0; i < a.data.length - 1; i++) if (upper(a.data[i]) === 'ALL') for (const n of spread(a.data[i + 1])) out.push(n);
    }
    return where.from ? out.filter((n) => n >= where.from) : out;
  }

  /** What is known about mails without reading them. */
  async fetch(uids, what, each, o = {}) {
    const which = typeof uids === 'string' ? uids : ranges(uids);
    if (!which) return;
    await this.ask(`UID FETCH ${which} (${what})${o.since ? ` (CHANGEDSINCE ${o.since})` : ''}`, [], false, { fetch: true, heard: (a) => {
      if (a.kind !== 'FETCH') return;
      const m = pairs(list(a.data[0])), uid = number(m.get('UID'));
      if (uid) each(uid, m, a.n);
    } });
  }
  what(m) {
    const o = { flags: list(m.get('FLAGS')).map(String), modseq: number(list(m.get('MODSEQ'))[0]) };
    if (m.has('X-GM-LABELS')) o.labels = list(m.get('X-GM-LABELS')).map((l) => words(call('name', typeof l === 'string' ? text(l) : l instanceof Uint8Array ? l : text(String(l)))));
    if (m.has('X-GM-MSGID')) { o.gmid = String(m.get('X-GM-MSGID')); o.thread = String(m.get('X-GM-THRID')); }
    if (m.has('RFC822.SIZE')) { o.size = number(m.get('RFC822.SIZE')); o.date = Date.parse(m.get('INTERNALDATE')) || 0; }
    return o;
  }
  async flags(which, since) {
    const out = [];
    await this.fetch(which, `UID FLAGS${this.gmail ? ' X-GM-LABELS' : ''}`, (uid, m) => { if (m.has('FLAGS')) out.push([uid, this.what(m)]); }, { since: this.changes ? since : 0 });
    return out;
  }
  async about(uids) {
    const out = [];
    await this.fetch(uids, `UID FLAGS INTERNALDATE RFC822.SIZE${this.gmail ? ' X-GM-MSGID X-GM-THRID X-GM-LABELS' : ''}`, (uid, m) => { if (m.has('RFC822.SIZE')) out.push([uid, this.what(m)]); });
    return out;
  }
  /** Whole mails, or only how each begins and what it is made of. */
  async mails(uids, cut) {
    const out = [];
    await this.fetch(uids, cut ? `UID BODYSTRUCTURE BODY.PEEK[HEADER] BODY.PEEK[TEXT]<0.${cut}>` : 'UID BODY.PEEK[]', (uid, m) => {
      let raw = null;
      const at = (n) => { const v = [...m].find(([k]) => k.startsWith(n))?.[1]; return v instanceof Uint8Array ? v : typeof v === 'string' ? text(v) : null; };
      if (cut) { const h = at('BODY[HEADER]'); if (h) raw = join(h, at('BODY[TEXT]') ?? []); } else raw = at('BODY[]');
      if (raw) out.push([uid, raw, cut ? leaves(m.get('BODYSTRUCTURE')) : null]);
    });
    return out;
  }
  /** Only the tops, to find out which mails are here already. */
  async heads(uids) {
    const out = [];
    await this.fetch(uids, 'UID BODY.PEEK[HEADER]', (uid, m) => { for (const [k, v] of m) if (k.startsWith('BODY[')) out.push([uid, v instanceof Uint8Array ? v : text(v ?? '')]); });
    return out;
  }
  /** One part of a mail, as it was before it was packed for the way. */
  async part(uid, path, encoding) {
    if (!/^\d{1,3}(\.\d{1,3}){0,9}$/.test(path)) throw new Trouble('This part isn’t there.', 'no');
    let raw = null;
    await this.fetch([uid], `UID BODY.PEEK[${path}]`, (_, m) => { for (const [k, v] of m) if (k.startsWith('BODY[')) raw = v instanceof Uint8Array ? v : text(v ?? ''); });
    if (!raw) throw new Trouble('The provider doesn’t have this mail any more.', 'no');
    const head = text(`Content-Type: application/octet-stream\r\nContent-Transfer-Encoding: ${/^[a-z0-9-]{1,30}$/i.test(encoding) ? encoding : '8bit'}\r\n\r\n`);
    return call('part', piece('1'), piece(join(head, raw)));
  }
  async store(uids, how, what, labels = false) {
    const which = ranges(uids);
    if (!which || !what.length) return;
    // Labels are names that somebody gave, so they are said as counted.
    if (labels) await this.ask(`UID STORE ${which} ${how}X-GM-LABELS.SILENT (`, [...what.flatMap((l, i) => [i ? ' ' : '', l.startsWith('\\') ? l.replace(/[^\\a-z]/gi, '') : text(words(call('encode', text(l))))]), ')']);
    else await this.ask(`UID STORE ${which} ${how}FLAGS.SILENT (${what.filter((f) => /^[\\$]?[a-z0-9]+$/i.test(f)).join(' ')})`);
  }
  /** Where they are then, as far as the server says it. */
  async move(uids, to) {
    const which = ranges(uids), n = this.name(to), moved = new Map();
    const learn = (a) => { if (upper(a.code[0]) === 'COPYUID') { const from = [...spread(a.code[2])], now = [...spread(a.code[3])]; if (from.length === now.length) from.forEach((u, i) => moved.set(u, now[i])); } };
    if (this.caps.has('MOVE')) { const { heard, end } = await this.ask(`UID MOVE ${which} `, [n]); [...heard, end].forEach(learn); } else {
      learn((await this.ask(`UID COPY ${which} `, [n])).end);
      await this.remove(uids);
    }
    return [...moved];
  }
  /** Deletes for good. Only these, if the server can do that. */
  async remove(uids) {
    const which = ranges(uids);
    await this.ask(`UID STORE ${which} +FLAGS.SILENT (\\Deleted)`);
    if (this.caps.has('UIDPLUS')) return void await this.ask(`UID EXPUNGE ${which}`);
    // An old server deletes everything that is marked, so what others marked is spared for the moment.
    const { heard } = await this.ask('UID SEARCH DELETED'), mine = new Set(uids), others = heard.flatMap((a) => (a.kind === 'SEARCH' ? a.data.map(Number) : [])).filter((n) => n && !mine.has(n));
    if (others.length) await this.store(others, '-', ['\\Deleted']);
    await this.ask('EXPUNGE');
    if (others.length) await this.store(others, '+', ['\\Deleted']);
  }
  async append(raw, flags, bytes) {
    const { end } = await this.ask('APPEND ', [this.name(raw), ` (${flags.join(' ')}) `, bytes], false, { patience: 10 * 60e3 });
    return upper(end.code[0]) === 'APPENDUID' ? number(end.code[2]) : 0;
  }
  async folder(how, raw, to) {
    if (how === 'make') await this.ask('CREATE ', [this.name(raw)]); else if (how === 'rename') await this.ask('RENAME ', [this.name(raw), ' ', this.name(to)]); else await this.ask('DELETE ', [this.name(raw)]);
    if (this.on === raw) this.on = null;
    if (how === 'make') await this.ask('SUBSCRIBE ', [this.name(raw)]).catch(() => {});
  }
  close() { this.listens = null; clearTimeout(this.rest); if (!this.gone) { this.tell = () => {}; try { this.line.say(this.idles ? 'DONE\r\nz LOGOUT\r\n' : 'z LOGOUT\r\n').finally(() => this.line.end()); } catch { this.line.end(); } } }
}
const day = (t) => { const d = new Date(t); return `${d.getUTCDate()}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}-${d.getUTCFullYear()}`; };

/** The parts of a mail from BODYSTRUCTURE that aren't text to read: [path, kind, name, bytes, encoding, id]. Nothing in it is believed. */
function leaves(s) {
  const out = [], str = (v) => (v instanceof Uint8Array ? words(v) : typeof v === 'string' ? v : '');
  const param = (l, k) => { const m = pairs(list(l)); for (const n of [k, `${k}*`]) if (m.has(n)) return str(m.get(n)).replace(/^[\w-]*'[\w-]*'/, (x) => (n.endsWith('*') ? '' : x)); return ''; };
  (function go(p, path, deep) {
    if (!Array.isArray(p) || deep > 20 || out.length > 300) return;
    if (Array.isArray(p[0])) { let i = 0; for (const x of p) if (Array.isArray(x) && (Array.isArray(x[0]) || typeof x[0] === 'string') && i === p.indexOf(x)) go(x, path ? `${path}.${++i}` : `${++i}`, deep + 1); else break; return; }
    const kind = `${str(p[0])}/${str(p[1])}`.toLowerCase(), dispo = p.slice(7).find((x) => Array.isArray(x) && /^(attachment|inline)$/i.test(str(x[0])) && (x[1] === null || Array.isArray(x[1])));
    let name = param(dispo?.[1], 'FILENAME') || param(p[2], 'NAME');
    if (/%[0-9a-f]{2}/i.test(name)) try { name = decodeURIComponent(name); } catch {}
    const file = /^attachment$/i.test(str(dispo?.[0])) || !!name || !/^text\/(plain|html|calendar)$/.test(kind);
    out.push([path || '1', kind.slice(0, 100), name.slice(0, 1000), number(p[6]), str(p[5]).toLowerCase().slice(0, 30), str(p[3]).replace(/^<|>$/g, '').slice(0, 500), file]);
  })(s, '', 0);
  return out;
}

// ---- SMTP ------------------------------------------------------------------------------------------------------------------------------------

/** Sends one mail. If it is cut off after everything was said nobody knows if it went, and `kind` is 'unsure' then. */
async function send({ host, port, later, user, pass: secret }, from, to, bytes, test) {
  const plain = (a) => { if (!/^[\x21-\x3b\x3d\x3f-\x7e]+@[a-z0-9.-]+$/i.test(a)) throw new Trouble(`${a} isn’t an address that mail can be sent to.`, 'no'); return a; };
  const line = await patient(Line.open(host, port, later), 30e3, `${host} doesn’t answer.`);
  let sure = true;
  const answer = async () => { const all = []; let l; do { l = await line.read(); all.push(l.slice(4)); } while (/^\d{3}-/.test(l) && all.length < 100); return [+l.slice(0, 3), all]; };
  const ask = async (s, want, kind = 'no') => { if (s != null) line.say(typeof s === 'string' ? `${s}\r\n` : s); const [n, all] = await answer(); if (Math.floor(n / 100) !== want) throw Object.assign(new Trouble(`The server refused (${n} ${all.join(' ').slice(0, 300)}).`, n >= 400 && n < 500 && kind === 'no' ? 'line' : kind), { n }); return all; };
  try {
    await ask(null, 2, 'line');
    // The computer's own name or address stays out of it.
    let can = await ask('EHLO [127.0.0.1]', 2);
    if (later) {
      if (!can.some((x) => /^STARTTLS$/i.test(x))) throw new Trouble('The server doesn’t offer an encrypted connection there. Nothing was sent.');
      await ask('STARTTLS', 2);
      await line.begin();
      can = await ask('EHLO [127.0.0.1]', 2);
    }
    const ways = upper(can.find((x) => /^AUTH[ =]/i.test(x))), b64 = (s) => btoa(String.fromCharCode(...text(s)));
    try {
      if (/ PLAIN\b/.test(ways) || !/ LOGIN\b/.test(ways)) await ask(`AUTH PLAIN ${b64(`\0${user}\0${secret}`)}`, 2, 'login'); else { await ask('AUTH LOGIN', 3, 'login'); await ask(b64(user), 3, 'login'); await ask(b64(secret), 2, 'login'); }
    } catch (e) { if (e.kind === 'login') throw new Trouble(e.n >= 400 && e.n < 500 ? 'The server for sending can’t check the password at the moment.' : 'The server for sending doesn’t take this address with this password.', e.n < 500 ? 'line' : 'login'); throw e; }
    if (test) return void line.say('QUIT\r\n');
    const most = +/^SIZE (\d+)$/im.exec(can.join('\n'))?.[1] || 0;
    if (most && bytes.length > most) throw new Trouble(`This mail is too large. The provider takes ${Math.floor(most / 1.4e6)} MB with all files.`, 'no');
    await ask(`MAIL FROM:<${plain(from)}>${most ? ` SIZE=${bytes.length}` : ''}`, 2);
    // Either everybody gets it or nobody, so nobody has to find out who did.
    for (const a of to) try { await ask(`RCPT TO:<${plain(a)}>`, 2); } catch (e) { if (e.n) e.message = `The server doesn’t take mail for ${a}. Nothing was sent. (${e.message})`; throw e; }
    await ask('DATA', 3);
    sure = false;
    line.say(dots(bytes));
    line.say('.\r\n');
    const [n, all] = await answer();
    sure = true;
    if (Math.floor(n / 100) !== 2) throw new Trouble(`The server refused the mail (${n} ${all.join(' ').slice(0, 300)}).`, n < 500 ? 'line' : 'no');
    try { line.say('QUIT\r\n'); } catch {}
  } catch (e) { throw sure ? e : new Trouble('The connection was cut while the mail was being sent, so it isn’t sure if it went out.', 'unsure'); } finally { line.sending.finally(() => line.end()); }
}
/** A line that begins with a dot gets a second one, and it ends with a line. */
function dots(b) {
  const at = [];
  for (let i = 0; i < b.length; i++) if (b[i] === 46 && (i === 0 || b[i - 1] === 10)) at.push(i);
  const end = b.at(-1) === 10, out = new Uint8Array(b.length + at.length + (end ? 0 : 2));
  let from = 0, to = 0;
  for (const i of [...at, b.length]) { out.set(b.subarray(from, i), to); to += i - from; if (i < b.length) out[to++] = 46; from = i; }
  if (!end) out.set([13, 10], to);
  return out;
}

// ---- what the page asks for ----------------------------------------------------------------------------------------------------------------------

const open = new Map();
const on = (id, f) => { const c = open.get(id); if (!c || c.gone) throw c?.gone ?? new Trouble('There is no connection.', 'cut'); return c.run(() => f(c)); };
const within = (id, folder, f) => on(id, async (c) => { await c.select(folder); return f(c); });
const DO = {
  /** `id` is chosen by the page. */
  async connect({ id, server }) {
    open.get(id)?.close();
    let c = null;
    c = await Imap.open(server, (e) => { if (c && open.get(id) === c) { if (e.over) open.delete(id); postMessage({ about: id, ...e }); } });
    open.set(id, c);
    return { gmail: c.gmail, changes: c.changes, move: c.caps.has('MOVE'), idle: c.caps.has('IDLE') };
  },
  leave: ({ id }) => { open.get(id)?.close(); open.delete(id); },
  folders: ({ id }) => on(id, (c) => c.folders()),
  /** The place is looked at anew, and news from it are told from now on if `listen`. */
  place: ({ id, folder, listen }) => on(id, async (c) => { const at = await c.select(folder, true); if (listen) { c.listens = folder; c.known = at; } return at; }),
  search: ({ id, folder, where }) => within(id, folder, (c) => c.search(where)),
  flags: ({ id, folder, which, since }) => within(id, folder, (c) => c.flags(which, since)),
  about: ({ id, folder, uids }) => within(id, folder, (c) => c.about(uids)),
  mails: ({ id, folder, uids, cut }) => within(id, folder, (c) => c.mails(uids, cut)),
  heads: ({ id, folder, uids }) => within(id, folder, (c) => c.heads(uids)),
  part: ({ id, folder, uid, path, encoding }) => within(id, folder, (c) => c.part(uid, path, encoding)),
  store: ({ id, folder, uids, how, what, labels }) => within(id, folder, (c) => c.store(uids, how, what, labels)),
  move: ({ id, folder, uids, to }) => within(id, folder, (c) => c.move(uids, to)),
  remove: ({ id, folder, uids }) => within(id, folder, (c) => c.remove(uids)),
  append: ({ id, folder, flags, bytes }) => on(id, (c) => c.append(folder, flags, bytes)),
  folder: ({ id, how, raw, to }) => on(id, (c) => c.folder(how, raw, to)),
  encode: ({ name }) => words(call('encode', text(name))),
  send: ({ server, from, to, bytes, test }) => send(server, from, to, bytes, test),
};

const started = (async () => {
  const module = await WebAssembly.compileStreaming(fetch('engine.wasm'));
  await Engine.start(module);
  return module;
})();
started.then((module) => postMessage({ module }), () => postMessage({ broken: 'The part of Mail that connects can’t start in this browser.' }));

self.onmessage = async ({ data: { n, ask, ...m } }) => {
  try { await started; postMessage({ n, ok: await DO[ask](m) }); } catch (e) { postMessage({ n, why: e instanceof Trouble ? e.message : 'Something went wrong in Mail itself.', kind: e.kind || 'broken', at: e instanceof Trouble ? undefined : String(e.stack).slice(0, 600) }); }
};
