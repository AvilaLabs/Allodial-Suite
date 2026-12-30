// Keeps a mailbox in step with its provider. Only one window of a computer does this at a time. What somebody wants is written down as
// a wish, and wishes are carried out here as soon as there is a connection, however often it takes.
'use strict';

/** What a folder is for, by what the server says and otherwise by its name. */
Mail.roleOf = (() => {
  const USE = { '\\all': 'all', '\\sent': 'sent', '\\drafts': 'drafts', '\\junk': 'junk', '\\trash': 'trash', '\\archive': 'archive', '\\flagged': 'skip', '\\important': 'skip', '\\spam': 'junk', '\\allmail': 'all', '\\starred': 'skip' };
  const NAMES = { sent: ['sent', 'sent messages', 'sent mail', 'sent items', 'gesendet', 'gesendete objekte', 'enviados', 'envoyés'], drafts: ['drafts', 'draft', 'entwürfe', 'borradores', 'brouillons'], junk: ['junk', 'spam', 'bulk', 'bulk mail', 'junk e-mail', 'junk mail'], trash: ['trash', 'deleted messages', 'deleted items', 'deleted', 'bin', 'papierkorb', 'papelera', 'corbeille'], archive: ['archive', 'archives', 'archiv'] };
  return (f) => {
    if (f.name.toUpperCase() === 'INBOX') return 'inbox';
    for (const x of f.flags) if (USE[x]) return USE[x];
    const last = (f.between ? f.name.split(f.between) : [f.name]), n = last.at(-1).toLowerCase();
    if (last.length > 2 || (last.length === 2 && last[0].toUpperCase() !== 'INBOX')) return '';
    return Object.keys(NAMES).find((k) => NAMES[k].includes(n)) ?? '';
  };
})();

Mail.Sync = class {
  static SMALL = 200 << 10; static CUT = 200 << 10;

  constructor(box, workers, { online = () => true, pause = 1 } = {}) {
    Object.assign(this, { box, workers, online, pause, accounts: new Map(), over: false });
    this.hears = new Set();
    this.offs = [workers.on((m) => this.accounts.get(m.about?.split(' ')[0])?.heard(m)), box.on((w) => { if (w.has('accounts')) this.look(); if (w.has('wish')) for (const a of this.accounts.values()) a.poke(); if (w.has('drafts')) this.post(); })];
    this.look();
    this.post();
    this.tidy = setInterval(() => this.neat(), 10 * 60e3 * pause); this.tidy.unref?.();
  }
  on(f) { this.hears.add(f); return () => this.hears.delete(f); }
  tell(m) { for (const f of this.hears) f(m); }
  /** Begins with accounts that are new and ends with those that are gone. */
  look() {
    if (this.over) return;
    const now = this.box.accounts, ids = new Set(now.map((a) => a.id));
    for (const [id, a] of this.accounts) { const n = now.find((x) => x.id === id), login = (x) => JSON.stringify([x.imap, x.user, x.pass]); if (!ids.has(id) || login(n) !== login(a.about)) { a.stop(); this.accounts.delete(id); } else a.about = n; }
    for (const a of now) if (a.imap && !this.accounts.has(a.id)) { const s = new Mail.Sync.Account(this, a); this.accounts.set(a.id, s); s.run(); }
    this.tell('state');
  }
  async neat() { if (!this.over) try { await this.box.tidy(); } catch (e) { this.box.trouble(e); } }
  /** Tries again at once, as when the network is back or somebody asks for it. */
  now() { for (const a of this.accounts.values()) a.again(); this.post(); }
  stop() { this.over = true; clearInterval(this.tidy); clearTimeout(this.mailTimer); clearTimeout(this.timer); for (const f of this.offs) f(); for (const a of this.accounts.values()) a.stop(); }

  /** New mails are written a little later. Until then another computer may have written them, and then they don't have to be. */
  keepSoon(ms = (4000 + Math.random() * 12000) * this.pause) { if (this.mailTimer) return; this.mailTimer = setTimeout(() => { this.mailTimer = null; this.box.save(true).catch(() => {}); }, ms); this.mailTimer.unref?.(); }

  // ---- sending ----------------------------------------------------------------------------------------------------------------------------

  /** Sends what is due. A mail is only ever sent by the computer where somebody pressed the button. */
  async post() {
    clearTimeout(this.timer);
    if (this.over) return;
    if (this.posting) { this.postAgain = true; return; }
    this.posting = true;
    let next = Infinity;
    try {
      for (const o of this.box.all('drafts', 'o:')) {
        if (o.by !== this.box.me || !['waiting', 'going'].includes(o.state)) continue;
        // It was on its way when Mail was closed, so nobody knows if it went.
        if (o.state === 'going') { this.mark(o, { state: 'unsure', why: 'Mail was closed while this was being sent, so it isn’t sure if it went out.' }); continue; }
        const due = Math.max(o.when, o.not || 0) - this.box.now();
        if (due > 0) { next = Math.min(next, due); continue; }
        await this.send(o);
      }
    } finally { this.posting = false; }
    if (this.postAgain) { this.postAgain = false; return this.post(); }
    if (next < Infinity && !this.over) { this.timer = setTimeout(() => this.post(), Math.min(next + 20, 3600e3)); this.timer.unref?.(); }
  }
  mark(o, what) { const { id, t, ...now } = this.box.all('drafts', 'o:').find((x) => x.id === o.id) || o; this.box.keep('drafts', `o:${id}`, { ...now, ...what }); this.tell('post'); }
  async send(o) {
    const a = this.box.accounts.find((x) => x.id === o.acct);
    if (!a) return this.mark(o, { state: 'refused', why: 'The account it was to be sent from isn’t connected any more.' });
    let bytes, went = false;
    try {
      bytes = await Mail.letterOf(this.box, this.workers, o, a);
      this.mark(o, { state: 'going' });
      // This has to be known before the first byte goes out, or a mail could be sent twice.
      await this.box.save();
      if (this.over) return;
      await this.workers.line('send', { server: { ...a.smtp, user: a.smtpUser || a.user, pass: a.pass }, from: a.mail, to: Mail.everybody(o), bytes });
      went = true;
      this.box.keep('drafts', `o:${o.id}`, null);
      if (o.of && ['reply', 'all', 'forward'].includes(o.how)) this.accounts.get(a.id)?.answered(o.of, o.how === 'forward' ? 'w' : 'a');
      for (const f of o.files || []) if (f.part) this.box.store.remove(f.part).catch(() => {});
      this.tell({ sent: o });
      await this.accounts.get(a.id)?.sent(o.mid, bytes);
    } catch (e) {
      if (went) return;
      if (e.kind === 'unsure') return this.mark(o, { state: 'unsure', why: e.message });
      if (e.kind === 'login' || e.kind === 'no' || e.kind === 'broken') return this.mark(o, { state: 'refused', why: e.message });
      const tries = (o.tries || 0) + 1;
      this.mark(o, { state: 'waiting', tries, not: this.box.now() + Math.min(15 * 60e3, 5000 * 2 ** tries) * this.pause, why: e.message });
    }
  }
};

Mail.everybody = (d) => [...new Map(['to', 'cc', 'bcc'].flatMap((k) => d[k] || []).map(([a]) => [a.toLowerCase(), a])).values()];

/** The bytes of a mail that somebody wrote. Those who get a blind copy aren't in it. */
Mail.letterOf = async (box, workers, d, a) => {
  const F = Mail.files, person = ([m, n = '']) => `${m}\n${n}`, fields = [['from', person([a.mail, a.name || ''])]];
  for (const k of ['to', 'cc']) for (const p of d[k] || []) fields.push([k, person(p)]);
  fields.push(['subject', d.subject || ''], ['id', d.mid], ['answers', d.answers || ''], ['when', String(Math.max(d.when, d.made || 0))], ['mark', `m${d.mid.split('@')[0]}`], ['text', d.text || '']);
  for (const b of d.before || []) fields.push(['before', b]);
  if (d.html) fields.push(['html', d.html]);
  if (d.calendar) fields.push(['calendar', `${d.calendar[0]}\n${d.calendar[1]}`]);
  for (const f of d.files || []) {
    let b;
    try { b = f.part ? (await F.readLater(await box.store.read(f.part))).more[0] : f.drive ? await box.store.fetch(f.drive) : null; } catch { b = null; }
    if (!b) throw Mail.trouble(`The file ${f.name} can’t be read, so the mail wasn’t sent.`, 'no');
    fields.push(['file', [f.name, f.kind || '', f.cid || '', b]]);
  }
  return workers.read('write', { fields }, 60e3);
};

Mail.Sync.Account = class {
  constructor(sync, about) { Object.assign(this, { sync, about, a: about.id, box: sync.box, state: 'off', why: '', fails: 0, over: false, todo: 0, done: 0, gone: new Set() }); }
  tell() { this.sync.tell('state'); }
  line(what, m = {}, which = 'main') { return this.sync.workers.line(what, { id: `${this.a} ${which}`, ...m }); }
  is(state, why = '') { if (this.state !== state || this.why !== why) { this.state = state; this.why = why; this.tell(); } }

  /** Everything that has to be done runs one after the other, and the most important first. */
  async run() {
    while (!this.over) {
      try {
        if (!this.sync.online()) throw Mail.trouble('Your computer isn’t connected to the internet.', 'away');
        this.is('connecting');
        this.can = await this.line('connect', { server: { ...this.about.imap, user: this.about.user, pass: this.about.pass } });
        this.up = true;
        await this.places();
        this.fails = 0;
        this.is('on');
        this.first = true;
        await this.round();
        this.fill();
        for (this.first = false; this.up && !this.over; ) {
          await new Promise((r) => { this.wake = r; if (this.poked) r(); else { this.clock = setTimeout(() => { this.all = true; r(); }, 5 * 60e3 * this.sync.pause); this.clock.unref?.(); } });
          clearTimeout(this.clock);
          this.poked = false;
          if (this.up && !this.over) await this.round();
        }
        if (!this.over) throw this.cut ?? Mail.trouble('The connection was cut.', 'cut');
      } catch (e) {
        this.up = false;
        this.line('leave').catch(() => {}); this.line('leave', {}, 'bulk').catch(() => {});
        if (this.over) return;
        this.is(e.kind === 'login' ? 'login' : 'wait', e.message);
        if (e.kind === 'broken' && this.fails > 3) return this.is('login', e.message);
        // A wrong password isn't tried again by itself, or the provider would lock the account.
        await new Promise((r) => { this.retry = r; if (e.kind !== 'login') { this.clock = setTimeout(r, Math.min(300e3, 2000 * 2 ** this.fails++) * this.sync.pause); this.clock.unref?.(); } });
        this.retry = null;
      }
    }
  }
  poke() { this.poked = true; this.wake?.(); }
  again() { this.fails = 0; if (this.retry) { clearTimeout(this.clock); this.retry(); } else { this.all = true; this.poke(); } }
  stop() { this.over = true; this.up = false; clearTimeout(this.clock); this.wake?.(); this.retry?.(); this.line('leave').catch(() => {}); this.line('leave', {}, 'bulk').catch(() => {}); }
  heard(m) {
    if (m.about.endsWith('bulk')) return;
    if (m.over) { this.up = false; this.cut = Mail.trouble(m.over, m.kind); this.wake?.(); } else if (m.news) { this.news = true; this.poke(); }
  }

  // ---- folders ------------------------------------------------------------------------------------------------------------------------------

  async places() {
    const found = await this.line('folders'), box = this.box, taken = new Set(), now = new Set();
    // Without the folder with all mails, Gmail is like any other provider, and labels are folders.
    this.gmail = this.can.gmail && found.some((f) => f.flags.includes('\\all') && f.can);
    box.set(`g:${this.a}`, this.gmail ? 1 : null);
    const order = (f) => (f.flags.some((x) => /^\\(sent|drafts|junk|trash|archive|all)$/.test(x)) ? 0 : 1);
    this.list = [];
    for (const f of [...found].sort((a, b) => order(a) - order(b))) {
      if (!f.can) continue;
      let role = Mail.roleOf(f);
      if (role && role !== 'skip') { if (taken.has(role)) role = ''; else taken.add(role); }
      const id = `${this.a}/${Mail.files.short(f.raw)}`, was = box.get(`f:${id}`), sync = role !== 'skip' && (!this.gmail || ['all', 'junk', 'trash'].includes(role));
      now.add(id);
      const label = this.gmail && !role && !f.name.startsWith('[Gmail]') && !f.name.startsWith('[Google Mail]');
      const about = { ...was, raw: f.raw, name: f.name, between: f.between, role: role === 'skip' ? '' : role };
      if (label) about.label = 1; else delete about.label;
      if (role === 'skip' || (this.gmail && !label && !sync)) about.hide = 1; else delete about.hide;
      box.set(`f:${id}`, about);
      if (sync) this.list.push(id);
    }
    // A folder that is gone takes its mails along.
    for (const [id, f] of [...box.folders]) if (f.a === this.a && !now.has(id)) { for (const p of [...(box.in.get(id)?.values() || [])]) box.set(p.row, null); box.set(`f:${id}`, null); }
    const rank = { inbox: 0, all: 0, sent: 1, drafts: 2, archive: 3, '': 4, junk: 5, trash: 6 };
    this.list.sort((x, y) => rank[box.folders.get(x).role] - rank[box.folders.get(y).role]);
    this.main = this.list[0];
    if (!this.main) throw Mail.trouble('This account has no inbox.', 'login');
  }
  folder(role) { return this.list.find((id) => this.box.folders.get(id)?.role === role); }
  raw(id) { return this.box.folders.get(id).raw; }

  // ---- in step --------------------------------------------------------------------------------------------------------------------------------

  async round() {
    const all = this.first || this.all;
    this.all = this.news = false;
    if (this.renew) { this.renew = false; await this.places(); }
    await this.wishes();
    await this.check(this.main, { most: 60 });
    for (const id of new Set([...this.gone, ...(all ? this.list : [])])) if (this.up && id !== this.main && this.list.includes(id)) await this.check(id, { most: 60 });
    await this.wishes();
    // Back to the inbox, where the connection waits for news.
    const at = await this.line('place', { folder: this.raw(this.main), listen: true }), was = this.seen.get(this.main) || {};
    // Something may have come since it was looked at. A server whose numbers never rest isn't asked again and again.
    if (['next', 'exists', 'modseq'].some((k) => at[k] !== was[k]) && (this.twice = (this.twice || 0) + 1) < 4) { this.news = true; this.poke(); } else this.twice = 0;
    this.checked = this.box.now();
    this.tell();
  }

  /** Finds out what changed in a folder. The newest mails are fetched at once, and the others later. */
  async check(id, { most = Infinity } = {}) {
    const { box } = this, f = box.folders.get(id);
    if (!f) return;
    const at = await this.line('place', { folder: f.raw, listen: id === this.main });
    this.gone.delete(id);
    const state = (this.seen ??= new Map()).get(id) || {}, have = () => box.in.get(id) || new Map();
    this.seen.set(id, state);
    const anew = f.validity && at.validity && f.validity !== at.validity;
    // The numbers of the mails count from the beginning again, so they are all looked up anew. Their letters are still here.
    if (anew) for (const p of [...have().values()]) box.set(p.row, null);
    const quiet = !anew && state.next === at.next && state.exists === at.exists && state.modseq && state.modseq === at.modseq;
    if (!quiet) {
      if (!state.uids || anew || state.next > at.next) state.uids = new Set(await this.line('search', { folder: f.raw, where: { all: 1 } }));
      else if (at.next !== state.next || !at.next) for (const n of await this.line('search', { folder: f.raw, where: { from: state.next || 1 } })) state.uids.add(n);
      if (state.uids.size !== at.exists) state.uids = new Set(await this.line('search', { folder: f.raw, where: { all: 1 } }));
      // Nothing at all from a folder that says it has mails is a server with a problem, and no reason to forget anything.
      if (state.uids.size || !at.exists) for (const p of [...have().values()]) if (!state.uids.has(p.uid)) box.set(p.row, null);
      const known = [...have().keys()].filter((n) => state.uids.has(n));
      if (known.length) {
        if (this.can.changes && f.modseq && !anew) { if (at.modseq !== f.modseq) this.flags(id, await this.line('flags', { folder: f.raw, which: '1:*', since: f.modseq })); }
        else { const some = known.sort((a, b) => b - a).slice(0, this.whole ? undefined : 2000); this.flags(id, await this.line('flags', { folder: f.raw, which: this.some(some) })); }
      }
      box.set(`f:${id}`, { ...box.get(`f:${id}`), validity: at.validity, modseq: at.modseq }, { soft: true });
      Object.assign(state, { next: at.next, exists: at.exists, modseq: at.modseq });
    }
    const missing = this.missing(id).slice(0, most);
    if (missing.length) await this.bring(id, missing);
  }
  some(uids) { const s = new Set(uids), out = []; let from = null, last = null; for (const n of [...s].sort((a, b) => a - b)) { if (last != null && n !== last + 1) { out.push(from === last ? from : `${from}:${last}`); from = n; } from ??= n; last = n; } if (last != null) out.push(from === last ? from : `${from}:${last}`); return out.join(','); }
  /** What the server has in a folder and this mailbox hasn't. A mail that has its place there but is in no file is fetched again, and so is one that
   *  has lost its text. The file may only be on its way from another computer, so that takes a while, and it doesn't happen while a file can't be read. */
  missing(id) {
    const { box } = this, all = this.seen?.get(id)?.uids, have = box.in.get(id), lost = (this.lost ??= new Map()), now = box.now(), sure = !box.looking && !box.damaged?.size;
    if (!all) return [];
    return [...all].filter((n) => {
      const p = have?.get(n);
      if (!p) return true;
      if (box.whole(p.mail)) { lost.delete(p.mail); return false; }
      if (!lost.has(p.mail)) lost.set(p.mail, now);
      return sure && lost.get(p.mail) <= now - 120e3 * this.sync.pause;
    }).sort((a, b) => b - a);
  }

  static FLAGS = { '\\seen': 's', '\\flagged': 'f', '\\answered': 'a', $forwarded: 'w', '\\draft': 'd', '\\deleted': 'x' };
  short(flags) { return [...new Set(flags.map((f) => Mail.Sync.Account.FLAGS[f.toLowerCase()]).filter(Boolean))].sort().join(''); }
  flags(id, list) {
    const have = this.box.in.get(id), [a, f] = id.split('/');
    for (const [uid, { flags, labels }] of list) { const p = have?.get(uid); if (p) this.put(a, f, uid, p.mail.slice(a.length + 1), this.short(flags), this.gmail ? labels ?? p.labels : null); }
  }
  put(a, f, uid, key, flags, labels, o) { this.box.place(a, f, uid, key, flags, labels, o); const m = this.box.mails.get(`${a}/${key}`); if (m) this.box.settle(m); }

  /** Fetches mails. Those that are here already, from another folder or by another computer, only get their place. */
  async bring(id, uids, which = 'main', large = false) {
    const { box, a } = this, f = box.folders.get(id), fid = id.split('/')[1], ask = (what, m) => this.line(what, { folder: f.raw, ...m }, which), taken = [], again = new Map();
    for (const n of uids) { const p = box.in.get(id)?.get(n); if (p) again.set(n, p.mail); }
    for (let i = 0; i < uids.length; i += 100) {
      const about = (await ask('about', { uids: uids.slice(i, i + 100) })).sort((x, y) => y[0] - x[0]), rest = [];
      const place = (uid, m, key) => this.put(a, fid, uid, key, this.short(m.flags), this.gmail ? m.labels || [] : null, { large });
      const maybe = [];
      for (const [uid, m] of about) {
        if (m.gmid) { if (box.whole(`${a}/g${m.gmid}`)) place(uid, m, `g${m.gmid}`); else rest.push([uid, m]); } else (box.sizes.get(a)?.has(m.size) ? maybe : rest).push([uid, m]);
      }
      if (maybe.length) {
        const heads = new Map(await ask('heads', { uids: maybe.map((x) => x[0]) })), l = maybe.filter(([uid]) => heads.has(uid));
        const names = await this.sync.workers.read('names', { mails: l.map(([uid, m]) => ({ raw: heads.get(uid), size: m.size })) });
        l.forEach(([uid, m], k) => { if (box.whole(`${a}/${names[k]}`)) place(uid, m, names[k]); else rest.push([uid, m]); });
      }
      rest.sort((x, y) => y[0] - x[0]);
      for (let k = 0; k < rest.length; ) {
        const now = [], big = rest[k][1].size > Mail.Sync.SMALL;
        for (let n = 0; k < rest.length && (rest[k][1].size > Mail.Sync.SMALL) === big && now.length < (big ? 4 : 50) && (now.length === 0 || n + rest[k][1].size < 2 << 20); k++) { now.push(rest[k]); n += rest[k][1].size; }
        const by = new Map(now), got = (await ask('mails', { uids: now.map((x) => x[0]), cut: big ? Mail.Sync.CUT : 0 })).filter(([uid]) => by.has(uid));
        const mails = got.map(([uid, raw, parts]) => ({ uid, raw, parts, size: by.get(uid).size, gmid: by.get(uid).gmid }));
        const read = await this.read(mails);
        mails.forEach(({ uid }, n) => {
          const m = by.get(uid), x = read[n];
          if (!x) return;
          if (m.date) x.about.d = m.date;
          if (m.thread) x.about.g = m.thread;
          taken.push(box.add(a, x));
          place(uid, m, x.key);
        });
        if (large) this.done += now.length;
        this.tell();
      }
      if (large) await this.portion();
    }
    // What was asked for again and didn't come is lost, and somebody who opens it hears that.
    for (const m of again.values()) if (!box.whole(m)) (box.never ??= new Set()).add(m);
    if (!large && taken.length) { this.sync.keepSoon(); const old = new Set(again.values()), fresh = taken.filter((m) => !old.has(m.id) && !m.seen && m.boxes.includes('inbox')); if (fresh.length && !this.first) this.sync.tell({ came: fresh }); }
  }
  /** One mail that can't be read doesn't keep the others away. */
  async read(mails) {
    try { return await this.sync.workers.read('take', { mails }, 60e3); } catch {
      const out = [];
      for (const m of mails) try { out.push((await this.sync.workers.read('take', { mails: [m] }, 15e3))[0]); } catch {
        const [key] = await this.sync.workers.read('names', { mails: [m] });
        out.push({ key, about: { f: [], t: [], s: 'A mail that can’t be read', p: '', i: '', n: m.size, d: 0 }, words: [], letter: await Mail.files.pack(m.raw) });
      }
      return out;
    }
  }

  // ---- everything that is older ------------------------------------------------------------------------------------------------------------------

  /** On a connection of its own, so that new mail and what somebody does never wait for it. */
  async fill() {
    if (this.filling || !this.up) return;
    this.filling = true;
    const { box, a } = this;
    try {
      const left = () => this.list.reduce((n, id) => n + this.missing(id).length, 0);
      if (!left()) return;
      // Another computer may be at it. Both would fetch the same, so this one waits until it is done or has stopped.
      for (;;) { const l = box.get(`i:${a}`); if (!l || l.by === box.me || l.t < box.now() - 10 * 60e3) break; await this.rest(60e3); if (!this.up) return; }
      await this.line('connect', { server: { ...this.about.imap, user: this.about.user, pass: this.about.pass } }, 'bulk');
      this.done = 0; this.todo = left();
      box.set(`i:${a}`, { by: box.me, t: box.now() });
      this.started = box.now();
      // First the newest of every folder, then all of it.
      for (const most of [300, Infinity]) for (const id of this.list) for (let l; this.up && (l = this.missing(id).filter((n) => !this.bad?.has(`${id} ${n}`)).slice(0, Math.min(most, 1000))).length; ) {
        await this.bring(id, l, 'bulk', true);
        // What the server lists and then doesn't give isn't asked for again and again.
        const still = new Set(this.missing(id));
        for (const n of l) if (still.has(n)) (this.bad ??= new Set()).add(`${id} ${n}`);
        if (most < Infinity) break;
      }
      await this.portion(true);
      box.set(`i:${a}`, null);
      this.todo = this.done = 0;
      await this.sync.neat();
    } catch (e) {
      if (this.up && !this.over) { this.sync.tell({ slow: e.message }); this.filling = false; await this.rest(30e3); return this.fill(); }
    } finally { this.filling = false; this.line('leave', {}, 'bulk').catch(() => {}); this.tell(); }
  }
  rest(ms) { return new Promise((r) => { const t = setTimeout(r, ms * this.sync.pause); t.unref?.(); }); }
  async portion(end = false) {
    const { box } = this, waits = box.now() - this.started;
    if (!end && (box.unsaved || 0) < Mail.Box.PACK * 0.8 && box.fresh.size < Mail.Box.MOST && waits < 3 * 60e3) return;
    this.started = box.now();
    box.set(`i:${this.a}`, { by: box.me, t: box.now() }, { soft: true });
    box.one.state.dirty = true;
    await box.save(true);
  }

  // ---- what somebody wants -----------------------------------------------------------------------------------------------------------------------------

  async wishes() {
    const { box, a, gmail } = this, groups = new Map(), lost = [];
    const group = (f, how, what, p, labels = false) => { const k = JSON.stringify([f, how, what, labels]); let g = groups.get(k); if (!g) groups.set(k, (g = [])); g.push(p); };
    const mine = [...box.wishes].filter(([id]) => id.startsWith(`${a}/`));
    for (const [id, w] of mine) {
      const m = box.mails.get(id);
      if (!m) { if (box.ready && w.at < box.now() - 864e5) box.set(`w:${id}`, null); continue; }
      const r = box.real(m);
      if (!m.at.length) { lost.push(m); continue; }
      for (const p of m.at) {
        const f = `${p.a}/${p.f}`, role = box.folders.get(f)?.role, has = (l) => p.labels?.some((x) => x.toLowerCase() === l);
        if (!this.list.includes(f)) continue;
        if (w.see != null && p.flags.includes('s') !== !!w.see) group(f, w.see ? '+' : '-', '\\Seen', p);
        if (w.star != null && p.flags.includes('f') !== !!w.star) group(f, w.star ? '+' : '-', '\\Flagged', p);
        if (w.star === 0 && has('\\starred')) group(f, '-', '\\Starred', p, true);
        if (gmail) {
          for (const l of w.add || []) if (!p.labels?.includes(l)) group(f, '+', l, p, true);
          for (const l of w.del || []) if (p.labels?.includes(l)) group(f, '-', l, p, true);
          if (w.to === 'gone') { if (role === 'trash') group(f, 'remove', '', p); else group(f, 'move', 'trash', p); } else if (['trash', 'junk'].includes(w.to)) { if (role !== w.to) group(f, 'move', w.to, p); } else if (w.to) {
            if (role !== 'all') group(f, 'move', 'all', p);
            else if ((w.to === 'inbox') !== has('\\inbox')) group(f, w.to === 'inbox' ? '+' : '-', '\\Inbox', p, true);
          }
        } else if (w.to === 'gone') group(f, 'remove', '', p);
        else if (w.to && !r.boxes.has(w.to)) group(f, 'move', w.to, p);
        else if (w.to && r.boxes.size > 1 && (role || `f:${f}`) !== w.to) group(f, 'remove', '', p); // the same mail is in two folders, and one is enough
      }
    }
    // First the marks and then the moves, since a mail has another number afterwards.
    const all = [...groups].map(([k, ps]) => [...JSON.parse(k), ps]).sort((x, y) => (x[1] === 'move' || x[1] === 'remove') - (y[1] === 'move' || y[1] === 'remove'));
    box.busy.set(a, new Set(all.flatMap(([, , , , ps]) => ps.map((p) => p.mail))));
    try { for (const [f, how, what, labels, ps] of all) for (let i = 0; i < ps.length; i += 200) try { await this.carry(f, how, what, labels, ps.slice(i, i + 200)); } catch (e) {
      if (e.kind !== 'no') throw e;
      for (const p of ps) { box.set(`w:${p.mail}`, null); this.gone.add(f); }
      this.sync.tell({ refused: `${this.about.mail} didn’t allow this. ${e.message}` });
    } } finally { box.busy.delete(a); }
    for (const [id] of mine) { const m = box.mails.get(id); if (m) box.settle(m); }
    // A mail that is nowhere was moved, and the server didn't say where to. It is looked for where it should be.
    for (const m of lost) { const w = box.wishes.get(m.id), f = w && (w.to?.startsWith('f:') ? w.to.slice(2) : this.folder(gmail && !['trash', 'junk'].includes(w.to) ? 'all' : w.to)); if (f && !w.sought) { box.set(`w:${m.id}`, { ...this.plain(w), sought: 1 }); this.gone.add(f); } else if (w) box.set(`w:${m.id}`, null); }
  }
  plain({ text, ...w }) { return w; }

  async carry(id, how, what, labels, ps) {
    const { box, a } = this, folder = this.raw(id), uids = ps.map((p) => p.uid), key = (p) => p.mail.slice(a.length + 1);
    if (how === 'move') {
      const to = what.startsWith('f:') ? what.slice(2) : this.folder(what) ?? await this.make(what);
      if (to === id) return;
      const now = new Map(await this.line('move', { folder, uids, to: this.raw(to) })), role = box.folders.get(to)?.role;
      for (const x of ps) {
        const p = box.places.get(x.row) ?? x, n = now.get(p.uid);
        box.set(p.row, null);
        if (n) { this.put(a, to.split('/')[1], n, key(p), p.flags, this.gmail ? (role === 'all' ? (p.labels || []).filter((l) => l.toLowerCase() !== '\\inbox') : p.labels || []) : null); this.seen?.get(to)?.uids?.add(n); }
        this.seen?.get(id)?.uids?.delete(p.uid);
      }
      this.gone.add(to);
      if (this.gmail && role === 'all') this.poked = true; // a label may still be missing there
      return;
    }
    if (how === 'remove') { await this.line('remove', { folder, uids }); for (const p of ps) { box.set(p.row, null); this.seen?.get(id)?.uids?.delete(p.uid); } return; }
    await this.line('store', { folder, uids, how, what: [what], labels });
    const letter = Mail.Sync.Account.FLAGS[what.toLowerCase()];
    for (const { row, mail, uid } of ps) {
      // What was known may have changed since, by the question before this one, so this change is added to what is known now.
      const p = box.places.get(row);
      if (p?.mail !== mail) continue;
      const flags = labels ? p.flags : how === '+' ? [...new Set([...p.flags, letter])].sort().join('') : p.flags.replace(letter, '');
      const l = !labels ? p.labels : how === '+' ? [...new Set([...p.labels || [], what])] : (p.labels || []).filter((x) => x.toLowerCase() !== what.toLowerCase());
      box.place(a, id.split('/')[1], uid, key(p), flags, l);
    }
  }
  /** Not every provider has a folder for everything. */
  async make(role) {
    const name = { archive: 'Archive', trash: 'Trash', junk: 'Junk', sent: 'Sent', drafts: 'Drafts', inbox: 'INBOX' }[role], under = this.list.map((id) => this.box.folders.get(id)).find((f) => /^INBOX.+/i.test(f.name));
    if (!name) throw Mail.trouble('There is no such folder any more.', 'no');
    await this.line('folder', { how: 'make', raw: under ? `INBOX${under.between}${name}` : name });
    await this.places();
    const id = this.folder(role);
    if (!id) throw Mail.trouble('The folder couldn’t be made.', 'no');
    return id;
  }
  /** Makes, renames or deletes a folder or a label. */
  async change(how, name, to) {
    const raw = await this.line('encode', { name }), next = to == null ? undefined : await this.line('encode', { name: to });
    await this.line('folder', { how, raw, to: next });
    this.renew = this.all = true;
    this.seen = new Map();
    this.poke();
  }

  /** The mail with all its files, from the provider, if only the beginning of it is here. */
  async part(m, path, encoding) {
    if (!this.up) throw Mail.trouble('This file is still at your provider, and there is no connection to it.', 'cut');
    const p = m.at.find((x) => this.list.includes(`${x.a}/${x.f}`));
    if (!p) throw Mail.trouble('Your provider doesn’t have this mail any more.', 'no');
    return this.line('part', { folder: this.raw(`${p.a}/${p.f}`), uid: p.uid, path, encoding });
  }

  /** Marks the mail that somebody answered or passed on. */
  answered(id, letter) {
    const m = this.box.mails.get(id);
    for (const p of m?.at || []) { const f = `${p.a}/${p.f}`; if (!p.flags.includes(letter) && this.up) this.line('store', { folder: this.raw(f), uids: [p.uid], how: '+', what: [letter === 'a' ? '\\Answered' : '$Forwarded'] }).then(() => this.box.place(p.a, p.f, p.uid, m.key, [...p.flags, letter].sort().join(''), p.labels)).catch(() => {}); }
  }
  /** Some providers put what was sent into the folder for it, and some leave that to the program. Both would make two. */
  async sent(mid, bytes) {
    if (!this.up) return;
    const id = this.gmail ? this.main : this.folder('sent') ?? await this.make('sent'), folder = this.raw(id);
    for (let i = 0; i < 3; i++) {
      if ((await this.line('search', { folder, where: { id: mid } })).length) break;
      if (i === 2 && !this.gmail) await this.line('append', { folder, flags: ['\\Seen'], bytes });
      else await this.rest(1500);
    }
    this.gone.add(id);
    this.poke();
  }
};
