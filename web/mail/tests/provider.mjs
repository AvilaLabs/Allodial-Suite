// A small mail provider for the tests, with TLS, IMAP and SMTP, on this computer only. It has the habits of Gmail, iCloud, Yahoo and
// Dovecot as far as they are documented, and it can misbehave. The mails in it are made up.
import tls from 'node:tls';
import net from 'node:net';
import { readFileSync } from 'node:fs';

const CA = process.env.MAIL_TEST || '/dev/shm/allodial-mail/ca';
const pem = (n) => ({ key: readFileSync(`${CA}/${n}.key`), cert: readFileSync(`${CA}/${n}.pem`) });

const HABITS = {
  gmail: { caps: 'IMAP4rev1 UNSELECT IDLE NAMESPACE QUOTA ID XLIST CHILDREN X-GM-EXT-1 UIDPLUS COMPRESS=DEFLATE ENABLE MOVE CONDSTORE ESEARCH UTF8=ACCEPT LIST-EXTENDED LIST-STATUS LITERAL- SPECIAL-USE APPENDLIMIT=35651584', hello: 'IMAP4rev1 UNSELECT IDLE NAMESPACE QUOTA ID XLIST CHILDREN X-GM-EXT-1 XYZZY SASL-IR AUTH=XOAUTH2 AUTH=PLAIN AUTH=PLAIN-CLIENTTOKEN AUTH=OAUTHBEARER', between: '/',
    folders: { INBOX: '', '[Gmail]': '\\Noselect', '[Gmail]/All Mail': '\\All', '[Gmail]/Drafts': '\\Drafts', '[Gmail]/Important': '\\Important', '[Gmail]/Sent Mail': '\\Sent', '[Gmail]/Spam': '\\Junk', '[Gmail]/Starred': '\\Flagged', '[Gmail]/Trash': '\\Trash' }, keepsSent: true },
  icloud: { caps: 'IMAP4rev1 IDLE UIDPLUS NAMESPACE CONDSTORE QRESYNC ENABLE ESEARCH AUTH=PLAIN SASL-IR XAPPLEPUSHSERVICE', between: '/', folders: { INBOX: '', Archive: '', 'Deleted Messages': '', Drafts: '', Junk: '', 'Sent Messages': '', Notes: '' } },
  yahoo: { caps: 'IMAP4rev1 ID MOVE NAMESPACE XYMHIGHESTMODSEQ UIDPLUS LITERAL+ CHILDREN UNSELECT AUTH=PLAIN AUTH=LOGIN IDLE', between: '/', folders: { INBOX: '', Archive: '\\Archive', Bulk: '\\Junk', Draft: '\\Drafts', Sent: '\\Sent', Trash: '\\Trash' }, keepsSent: true },
  dovecot: { caps: 'IMAP4rev1 LOGIN-REFERRALS ID ENABLE IDLE SORT THREAD=REFERENCES MOVE UIDPLUS LITERAL+ NAMESPACE SPECIAL-USE ESEARCH CONDSTORE QRESYNC LIST-EXTENDED', hello: 'IMAP4rev1 SASL-IR LOGIN-REFERRALS ID ENABLE IDLE LITERAL+ AUTH=PLAIN', between: '.', folders: { INBOX: '', 'INBOX.Drafts': '\\Drafts', 'INBOX.Junk': '\\Junk', 'INBOX.Sent': '\\Sent', 'INBOX.Trash': '\\Trash', 'INBOX.B&APw-ro': '' } },
  old: { caps: 'IMAP4rev1', between: '.', folders: { INBOX: '', Sent: '', Trash: '' } },
};
const enc = (s) => Buffer.from(s, 'utf8');
const quote = (s) => (/^[\x20-\x7e]*$/.test(s) ? `"${s.replace(/(["\\])/g, '\\$1')}"` : `{${enc(s).length}}\r\n${s}`);
const DAYS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const stamp = (t) => { const d = new Date(t), z = (n) => String(n).padStart(2, '0'); return `${String(d.getUTCDate()).padStart(2, ' ')}-${DAYS[d.getUTCMonth()]}-${d.getUTCFullYear()} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}:${z(d.getUTCSeconds())} +0000`; };
const encode7 = (s) => s.replace(/&/g, '&-').replace(/[^\x20-\x7e]+/g, (x) => '&' + Buffer.from(x, 'utf16le').swap16().toString('base64').replace(/=+$/, '').replace(/\//g, ',') + '-');
const decode7 = (s) => s.replace(/&([^-]*)-/g, (_, x) => (x ? Buffer.from(x.replace(/,/g, '/'), 'base64').swap16().toString('utf16le') : '&'));

export class Provider {
  constructor(kind, { user = 'ana@example.org', pass = 'abcd efgh ijkl mnop', host = 'localhost', cert = 'good', odd = {} } = {}) {
    Object.assign(this, { kind, user, pass, host, cert, odd, habits: HABITS[kind], sent: [], log: [], mod: 1000, ids: 1700000000000000000n, sockets: new Set(), store: new Map(), validity: 1 + kind.length });
    this.folders = new Map(Object.entries(this.habits.folders).map(([name, use]) => [name, { name, use, next: 1, mails: [], validity: this.validity * 1000 + 7 }]));
  }
  get gmail() { return this.kind === 'gmail'; }
  folder(n) { return this.folders.get(n.toUpperCase() === 'INBOX' ? 'INBOX' : n); }
  /** Puts a mail there as if it had just come. With Gmail every mail is in All Mail, and folders are labels. */
  put(raw, { folder = 'INBOX', flags = [], labels = ['\\Inbox'], date = Date.now(), thread } = {}) {
    raw = Buffer.isBuffer(raw) ? raw : Buffer.from(raw, 'latin1');
    if (this.gmail && folder === 'INBOX') folder = '[Gmail]/All Mail';
    const f = this.folder(folder), m = { uid: f.next++, raw, flags: new Set(flags), labels: new Set(folder === '[Gmail]/All Mail' ? labels : []), date, mod: ++this.mod, id: ++this.ids, thread: thread ?? this.ids };
    if (this.gmail && !thread) {
      const head = raw.toString('latin1').split(/\r?\n\r?\n/)[0], ids = [...(/^(?:references|in-reply-to):((?:.|\n[ \t])*)/gim[Symbol.match](head) || []).join(' ').matchAll(/<([^>]+)>/g)].map((x) => x[1]);
      m.thread = ids.map((i) => this.store.get(i)).find(Boolean) ?? m.id;
      const own = /^message-id:\s*<([^>]+)>/im.exec(head)?.[1];
      if (own) this.store.set(own, m.thread);
    }
    f.mails.push(m);
    this.tell(f, `* ${f.mails.length} EXISTS\r\n`);
    return m;
  }
  view(name) {
    if (!this.gmail || name !== 'INBOX') return this.folder(name)?.mails;
    return this.folder('[Gmail]/All Mail').mails.filter((m) => m.labels.has('\\Inbox'));
  }
  drop(f, m, seen = null) {
    const i = f.mails.indexOf(m);
    if (i < 0) return;
    f.mails.splice(i, 1);
    this.tell(f, `* ${i + 1} EXPUNGE\r\n`, seen);
  }
  change(f, m, seen = null) { m.mod = ++this.mod; this.tell(f, `* ${f.mails.indexOf(m) + 1} FETCH (UID ${m.uid} FLAGS (${[...m.flags].join(' ')})${/CONDSTORE/.test(this.habits.caps) ? ` MODSEQ (${m.mod})` : ''})\r\n`, seen); }
  tell(f, s, but) { for (const c of this.sockets) if (c.on === f && c !== but && !c.over) { if (c.idles) c.write(s); else c.later += s; } }
  cut() { for (const c of this.sockets) c.socket.destroy(); }

  async start(imaps, smtps, imap, smtp) {
    const secure = (port, f) => new Promise((ok, no) => { const s = tls.createServer(pem(this.cert), (x) => f(x)); s.on('tlsClientError', () => {}); s.on('error', no); s.listen(port, '127.0.0.1', () => ok(s)); });
    const plain = (port, f) => new Promise((ok, no) => { const s = net.createServer((x) => f(x)); s.on('error', no); s.listen(port, '127.0.0.1', () => ok(s)); });
    this.servers = [];
    if (imaps) this.servers.push(await secure(imaps, (s) => this.imap(s, true)));
    if (smtps) this.servers.push(await secure(smtps, (s) => this.smtp(s, true)));
    if (imap) this.servers.push(await plain(imap, (s) => this.imap(s, false)));
    if (smtp) this.servers.push(await plain(smtp, (s) => this.smtp(s, false)));
    return this;
  }
  stop() { this.cut(); for (const s of this.servers) s.close(); }

  // ---- IMAP --------------------------------------------------------------------------------------------------------------------

  imap(socket, safe) {
    const c = { socket, on: null, later: '', idles: null, over: false, in: false, buf: Buffer.alloc(0), need: 0, parts: [] };
    c.write = (s) => { if (!c.over) socket.write(typeof s === 'string' ? Buffer.from(s, 'utf8') : s); };
    this.sockets.add(c);
    socket.on('error', () => {});
    socket.on('close', () => { c.over = true; this.sockets.delete(c); });
    const hear = (d) => {
      c.buf = Buffer.concat([c.buf, d]);
      for (;;) {
        if (c.need) { if (c.buf.length < c.need) return; c.parts.push(c.buf.subarray(0, c.need)); c.buf = c.buf.subarray(c.need); c.need = 0; continue; }
        const n = c.buf.indexOf('\r\n');
        if (n < 0) return;
        const l = c.buf.subarray(0, n).toString('utf8');
        c.buf = c.buf.subarray(n + 2);
        const m = /\{(\d+)(\+?)\}$/.exec(l);
        if (m && !c.login) {
          c.parts.push(l.slice(0, m.index)); c.need = +m[1] || 0;
          if (m[2] && !/LITERAL[+-]/.test(this.habits.caps)) { this.log.push('BAD LITERAL'); return socket.destroy(); }
          if (!m[2]) c.write('+ go ahead\r\n');
          if (!c.need) c.parts.push(Buffer.alloc(0));
          continue;
        }
        const parts = [...c.parts, l];
        c.parts = [];
        try { this.command(c, parts, safe, hear); } catch (e) { this.log.push(`ERROR ${e.stack}`); c.write('* BAD something broke\r\n'); }
      }
    };
    socket.on('data', hear);
    if (this.odd.hello) return void socket.write(this.odd.hello);
    c.write(`* OK ${this.odd.silent ? '' : `[CAPABILITY ${safe ? this.habits.hello || this.habits.caps : 'IMAP4rev1 STARTTLS LOGINDISABLED'}] `}ready\r\n`);
  }
  command(c, parts, safe, hear) {
    // Bytes that were counted stand for themselves, and everything else is words.
    const flat = parts.map((p) => (Buffer.isBuffer(p) ? '\u0001' : p)).join(''), bytes = parts.filter(Buffer.isBuffer);
    if (c.login) return c.login(flat);
    if (c.idles) { if (/^done$/i.test(flat.trim())) { const t = c.idles; c.idles = null; return c.write(`${t} OK idle over\r\n`); } }
    const [, tag, what, rest = ''] = /^(\S+) ((?:UID )?\S+) ?([^]*)$/i.exec(flat) || [];
    if (!tag) return c.write('* BAD what\r\n');
    const W = what.toUpperCase();
    this.log.push(`${W} ${W === 'LOGIN' || W === 'AUTHENTICATE' ? '…' : rest}`.trim());
    const flush = () => { const s = c.later; c.later = ''; return s; };
    const ok = (s = '', code = '') => c.write(`${s}${/FETCH|STORE|SEARCH/.test(W) && !/UID/.test(W) ? '' : flush()}${tag} OK ${code}${W} done\r\n`), no = (s) => c.write(`${tag} NO ${s}\r\n`);
    const args = []; { let k = 0; for (const [x, q] of rest.matchAll(/"((?:[^"\\]|\\.)*)"|\u0001|[^\s"\u0001]+/g)) args.push(x === '\u0001' ? bytes[k++].toString('utf8') : q !== undefined ? q.replace(/\\(.)/g, '$1') : x); }
    const o = this.odd[W];
    if (o) { const r = typeof o === 'function' ? o(c, tag, rest, this) : o; if (r !== false) { if (typeof r === 'string' || Buffer.isBuffer(r)) c.write(typeof r === 'string' ? r.replaceAll('TAG', tag) : r); return; } }
    if (W === 'CAPABILITY') return ok(`* CAPABILITY ${!safe && !c.tls ? 'IMAP4rev1 STARTTLS LOGINDISABLED' : c.in ? this.habits.caps : this.habits.hello || this.habits.caps}\r\n`);
    if (W === 'STARTTLS') {
      c.write(`${tag} OK begin\r\n${this.odd.injected || ''}`);
      c.socket.removeAllListeners('data');
      const t = new tls.TLSSocket(c.socket, { isServer: true, ...pem(this.cert) });
      t.on('error', () => {}); t.on('data', hear); t.on('close', () => { c.over = true; });
      c.write = (s) => { if (!c.over) t.write(s); }; c.tls = true;
      return;
    }
    if (W === 'NOOP') return ok();
    if (W === 'LOGOUT') { c.write(`* BYE over\r\n${tag} OK LOGOUT done\r\n`); return c.socket.end(); }
    if (!safe && !c.tls) { this.log.push('IN THE CLEAR'); return no('not without TLS'); }
    const enter = (user, pass) => {
      if (user !== this.user || pass !== this.pass) return no('[AUTHENTICATIONFAILED] Invalid credentials (Failure)');
      c.in = true;
      c.write(`${this.gmail ? `* CAPABILITY ${this.habits.caps}\r\n` : ''}${tag} OK ${this.gmail ? '' : `[CAPABILITY ${this.habits.caps}] `}in\r\n`);
    };
    if (W === 'LOGIN') return enter(args[0], args[1]);
    if (W === 'AUTHENTICATE') {
      const plain = (b) => { const [, u, p] = Buffer.from(b, 'base64').toString('utf8').split('\0'); enter(u, p); };
      if (args[1]) return plain(args[1]);
      c.login = (l) => { c.login = null; plain(l); };
      return c.write('+ \r\n');
    }
    if (!c.in) return no('log in first');
    if (W === 'ENABLE') return ok(`* ENABLED ${rest}\r\n`);
    if (W === 'LIST') return ok([...this.folders.values()].map((f) => `* LIST (${f.use ? f.use : '\\HasNoChildren'}) "${this.habits.between}" ${quote(f.name)}\r\n`).join(''));
    if (W === 'SUBSCRIBE') return ok();
    if (W === 'SELECT') {
      const f = this.folder(args[0]);
      c.on = null; c.later = '';
      if (!f || /noselect/i.test(f.use)) return no('[NONEXISTENT] Unknown Mailbox');
      c.on = f;
      const l = this.view(f.name);
      return ok(`* FLAGS (\\Answered \\Flagged \\Draft \\Deleted \\Seen)\r\n* OK [PERMANENTFLAGS (\\Answered \\Flagged \\Draft \\Deleted \\Seen \\*)] ok\r\n* OK [UIDVALIDITY ${f.validity}] ok\r\n* ${this.odd.count ?? l.length} EXISTS\r\n* 0 RECENT\r\n* OK [UIDNEXT ${f.next}] ok\r\n${/CONDSTORE/.test(this.habits.caps) ? `* OK [HIGHESTMODSEQ ${this.mod}] ok\r\n` : ''}`, '[READ-WRITE] ');
    }
    if (W === 'CREATE') { this.folders.set(args[0], { name: args[0], use: '', next: 1, mails: [], validity: 5000 + this.folders.size }); return ok(); }
    if (W === 'RENAME') { const f = this.folder(args[0]); this.folders.delete(f.name); f.name = args[1]; this.folders.set(f.name, f); return ok(); }
    if (W === 'DELETE') { this.folders.delete(args[0]); return ok(); }
    if (W === 'APPEND') {
      const f = this.folder(args[0]);
      if (!f) return no('[TRYCREATE] no such place');
      const m = this.put(bytes.at(-1), { folder: f.name, flags: (/\(([^)]*)\)/.exec(rest)?.[1] || '').split(' ').filter(Boolean), labels: [] });
      return ok('', /UIDPLUS/.test(this.habits.caps) ? `[APPENDUID ${f.validity} ${m.uid}] ` : '');
    }
    if (!c.on) return c.write(`${tag} BAD nothing is selected\r\n`);
    if (W === 'IDLE') { if (!/IDLE/.test(this.habits.caps)) return c.write(`${tag} BAD what\r\n`); c.write(`+ idling\r\n${flush()}`); c.idles = tag; return; }
    const f = c.on, all = this.view(f.name), top = all.at(-1)?.uid || 0;
    const pick = (s) => { const r = s.split(',').map((x) => x.split(':').map((n) => (n === '*' ? top : +n))).map(([a, z = a]) => [Math.min(a, z), Math.max(a, z)]); return all.filter((m) => r.some(([a, z]) => m.uid >= a && m.uid <= z)); };
    const squeeze = (l) => { const r = []; for (const n of l) { const x = r.at(-1); if (x && n === x[1] + 1) x[1] = n; else r.push([n, n]); } return r.map(([a, z]) => (a === z ? a : `${a}:${z}`)).join(','); };
    if (W === 'UID SEARCH') {
      let l = all;
      const id = /HEADER Message-ID "([^"]*)"/i.exec(rest)?.[1], from = /UID (\d+):\*/.exec(rest)?.[1];
      if (id) l = l.filter((m) => m.raw.toString('latin1').split('\r\n\r\n')[0].includes(id)); else if (from) l = pick(`${from}:*`); else if (/in:inbox/.test(rest)) l = l.filter((m) => m.labels.has('\\Inbox')); else if (/DELETED/.test(rest)) l = l.filter((m) => m.flags.has('\\Deleted'));
      if (/RETURN/.test(rest)) return ok(`* ESEARCH (TAG "${tag}") UID${l.length ? ` ALL ${squeeze(l.map((m) => m.uid))}` : ''}\r\n`);
      return ok(`* SEARCH${l.map((m) => ` ${m.uid}`).join('')}\r\n`);
    }
    if (W === 'UID FETCH') {
      const since = +(/CHANGEDSINCE (\d+)/.exec(rest)?.[1] || 0), l = pick(args[0]).filter((m) => m.mod > since);
      const want = rest.slice(rest.indexOf('(')), out = [];
      for (const m of l) {
        out.push(Buffer.from(`* ${all.indexOf(m) + 1} FETCH (UID ${m.uid}`));
        const say = (s) => out.push(typeof s === 'string' ? Buffer.from(s, 'utf8') : s), body = (n, b) => { say(` ${n} {${b.length}}\r\n`); say(b); };
        if (since || /MODSEQ/.test(want)) say(` MODSEQ (${m.mod})`);
        if (/FLAGS/.test(want)) say(` FLAGS (${[...m.flags].join(' ')})`);
        if (/INTERNALDATE/.test(want)) say(` INTERNALDATE "${stamp(m.date)}"`);
        if (/RFC822.SIZE/.test(want)) say(` RFC822.SIZE ${m.raw.length}`);
        if (/X-GM-MSGID/.test(want)) say(` X-GM-THRID ${m.thread} X-GM-MSGID ${m.id}`);
        if (/X-GM-LABELS/.test(want)) say(` X-GM-LABELS (${[...m.labels].map((x) => (x.startsWith('\\') ? `"\\\\${x.slice(1)}"` : /^[\w]+$/.test(x) ? x : quote(encode7(x)))).join(' ')})`);
        if (/BODYSTRUCTURE/.test(want)) say(` BODYSTRUCTURE ${structure(m.raw)}`);
        const split = m.raw.indexOf('\r\n\r\n') + 4;
        for (const [, n, a, z] of want.matchAll(/BODY\.PEEK\[([^\]]*)\](?:<(\d+)\.(\d+)>)?/g)) {
          let b = n === '' ? m.raw : n === 'HEADER' ? m.raw.subarray(0, split) : n === 'TEXT' ? m.raw.subarray(split) : section(m.raw, n);
          if (z) b = b.subarray(+a, +a + +z);
          body(`BODY[${n}]${z ? `<${a}>` : ''}`, b);
        }
        say(')\r\n');
      }
      c.write(Buffer.concat(out));
      return ok();
    }
    if (W === 'UID STORE') {
      const l = pick(args[0]), how = args[1], add = how[0], labels = /LABELS/.test(how), inside = args.slice(2).map((x) => x.replace(/^\(|\)$/g, '')).filter(Boolean).flatMap((x) => (labels ? [x] : x.split(' ')));
      for (const m of l) { const s = labels ? m.labels : m.flags; for (const x of inside) { const v = labels && !x.startsWith('\\') ? decode7(x) : x; if (add === '+') s.add(v); else s.delete(v); if (labels && add === '+' && !x.startsWith('\\') && !this.folders.has(x)) this.folders.set(x, { name: x, use: '', next: 1, mails: [], validity: 9 }); } this.change(f, m, c); }
      return ok();
    }
    if (W === 'UID COPY' || W === 'UID MOVE') {
      if (W === 'UID MOVE' && !/MOVE/.test(this.habits.caps)) return c.write(`${tag} BAD what\r\n`);
      const l = pick(args[0]), to = this.folder(args.slice(1).join(' '));
      if (!to) return no('[TRYCREATE] no such place');
      const now = l.map((m) => { const n = { ...m, flags: new Set(m.flags), labels: new Set(this.gmail && to.use === '\\All' ? [] : [...m.labels].filter((x) => x !== '\\Inbox')), uid: to.next++, mod: ++this.mod }; to.mails.push(n); this.tell(to, `* ${to.mails.length} EXISTS\r\n`, c); return n; });
      const code = l.length && /UIDPLUS/.test(this.habits.caps) ? `COPYUID ${to.validity} ${l.map((m) => m.uid).join(',')} ${squeeze(now.map((m) => m.uid))}` : '';
      if (W === 'UID MOVE') { let s = code ? `* OK [${code}] moved\r\n` : ''; for (const m of l) { s += `* ${f.mails.indexOf(m) + 1} EXPUNGE\r\n`; this.drop(f, m, c); } return ok(s); }
      return ok('', code ? `[${code}] ` : '');
    }
    if (W === 'EXPUNGE' || W === 'UID EXPUNGE') {
      let s = '';
      for (const m of W === 'EXPUNGE' ? [...all] : pick(args[0])) if (m.flags.has('\\Deleted')) { s += `* ${f.mails.indexOf(m) + 1} EXPUNGE\r\n`; this.drop(f, m, c); }
      return ok(s);
    }
    c.write(`${tag} BAD what is ${W}\r\n`);
  }

  // ---- SMTP ------------------------------------------------------------------------------------------------------------------------

  smtp(socket, safe) {
    let s = socket, buf = '', from = null, to = [], data = false, inside = false, login = null;
    this.sockets.add({ socket });
    const say = (x) => s.write(x + '\r\n');
    const hear = (d) => {
      buf += d.toString('latin1');
      for (;;) {
        if (data) {
          const n = buf.startsWith('.\r\n') ? 0 : buf.indexOf('\r\n.\r\n');
          if (n < 0) return;
          const raw = buf.slice(0, n ? n + 2 : 0).replace(/^\./gm, '');
          buf = buf.slice(n ? n + 5 : 3); data = false;
          if (this.odd.cutAfter) { this.sent.push({ from, to, raw }); this.odd.cutAfter = false; return socket.destroy(); }
          if (this.odd.refuse) { say(`554 ${this.odd.refuse}`); continue; }
          this.sent.push({ from, to, raw });
          if (this.habits.keepsSent) this.put(Buffer.from(raw, 'latin1'), { folder: this.gmail ? 'INBOX' : 'Sent', flags: ['\\Seen'], labels: ['\\Sent'] });
          say('250 2.0.0 OK'); from = null; to = [];
          continue;
        }
        const n = buf.indexOf('\r\n');
        if (n < 0) return;
        const l = buf.slice(0, n), W = l.split(' ')[0].toUpperCase();
        buf = buf.slice(n + 2);
        if (login) { login(l); continue; }
        this.log.push(`SMTP ${W === 'AUTH' ? 'AUTH …' : l}`);
        const plain = (b) => { const [, u, p] = Buffer.from(b, 'base64').toString('utf8').split('\0'); if (u === this.user && p === this.pass) { inside = true; say('235 2.7.0 Accepted'); } else say('535-5.7.8 Username and Password not accepted.\r\n535 5.7.8 Learn more'); };
        if (W === 'EHLO') say(`250-${this.host} at your service\r\n250-SIZE ${this.odd.size || 35882577}\r\n250-8BITMIME\r\n${safe ? (this.kind === 'old' ? '250-AUTH LOGIN\r\n' : '250-AUTH LOGIN PLAIN\r\n') : this.odd.bare ? '' : '250-STARTTLS\r\n'}250 ENHANCEDSTATUSCODES`);
        else if (W === 'STARTTLS') { say('220 go ahead'); socket.removeAllListeners('data'); s = new tls.TLSSocket(socket, { isServer: true, ...pem(this.cert) }); s.on('error', () => {}); s.on('data', hear); safe = true; return; }
        else if (W === 'QUIT') { say('221 bye'); s.end(); return; }
        else if (!safe) { this.log.push('IN THE CLEAR'); say('530 Must issue a STARTTLS command first'); }
        else if (W === 'AUTH') { const [, how, b] = l.split(' '); if (how.toUpperCase() === 'PLAIN') plain(b); else { say('334 VXNlcm5hbWU6'); login = (u) => { say('334 UGFzc3dvcmQ6'); login = (p) => { login = null; plain(Buffer.from(`\0${Buffer.from(u, 'base64')}\0${Buffer.from(p, 'base64')}`).toString('base64')); }; }; } }
        else if (!inside) say('530 5.7.0 Authentication Required');
        else if (W === 'MAIL') { from = /<([^>]*)>/.exec(l)[1]; say('250 OK'); }
        else if (W === 'RCPT') { const a = /<([^>]*)>/.exec(l)[1]; if (/nobody/.test(a)) say('550 5.1.1 No such user'); else { to.push(a); say('250 OK'); } }
        else if (W === 'DATA') { data = true; say('354 go ahead'); }
        else say('502 what');
      }
    };
    s.on('data', hear); s.on('error', () => {});
    say(this.odd.smtpHello || `220 ${this.host} ESMTP`);
  }
}

// ---- what a mail is made of ---------------------------------------------------------------------------------------------------------------

function cutUp(raw, path = '') {
  const s = raw.toString('latin1'), n = s.indexOf('\r\n\r\n'), head = s.slice(0, n).replace(/\r\n[ \t]+/g, ' '), body = s.slice(n + 4);
  const h = (k) => new RegExp(`^${k}:\\s*(.*)$`, 'im').exec(head)?.[1] || '', type = h('content-type') || 'text/plain', mark = /boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (/^multipart/i.test(type) && mark) { const p = body.split(`--${mark}`).slice(1).filter((x) => !x.startsWith('--')).map((x) => x.replace(/^\r\n/, '').replace(/\r\n$/, '')); return { type, parts: p.map((x, i) => cutUp(Buffer.from(x.startsWith('\r\n') ? '\r\n' + x : x, 'latin1'), path ? `${path}.${i + 1}` : `${i + 1}`)) }; }
  return { type, path: path || '1', body, enc: h('content-transfer-encoding') || '7BIT', dispo: h('content-disposition'), id: h('content-id') };
}
const find = (p, path) => (p.parts ? p.parts.map((x) => find(x, path)).find((x) => x) : p.path === path ? p : null);
const section = (raw, path) => Buffer.from(find(cutUp(raw), path)?.body || '', 'latin1');
function structure(raw) {
  const q = (s) => (s ? `"${s.replace(/["\\]/g, '')}"` : 'NIL'), params = (s) => { const l = [...s.matchAll(/;\s*([\w*-]+)="?([^";]*)"?/g)].flatMap(([, k, v]) => [q(k), q(v)]); return l.length ? `(${l.join(' ')})` : 'NIL'; };
  const go = (p) => { if (p.parts) return `(${p.parts.map(go).join('')} "${/multipart\/(\w+)/i.exec(p.type)[1]}" ${params(p.type)} NIL NIL)`; const [a, b] = p.type.split(';')[0].split('/'); return `("${a}" "${b}" ${params(p.type)} ${q(p.id)} NIL "${p.enc}" ${p.body.length}${/^text/i.test(a) ? ` ${p.body.split('\n').length}` : ''} NIL ${p.dispo ? `("${p.dispo.split(';')[0]}" ${params(p.dispo)})` : 'NIL'} NIL)`; };
  return go(cutUp(raw));
}
