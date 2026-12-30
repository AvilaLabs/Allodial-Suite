// All that Mail knows, in memory, and how it gets into files and back. `store` keeps the files, which are those of docs/MAIL.md. It has
//   list() → [{ id, name, size, ver }], read(id) → bytes, write(name, bytes, id) → id, remove(id), on(f), me
// where `me` is a name for this computer. Nothing here touches the page or the network.
'use strict';

Mail.Box = class {
  static FRESH = 256 << 10; static PACK = 10 << 20; static MOST = 2000; static JOURNAL = 48 << 10;

  constructor(store, { now = Date.now, wait = 3000 } = {}) {
    Object.assign(this, { store, now, wait, me: store.me, last: 0, ready: false, busy: new Map() });
    this.one = Object.fromEntries(['accounts', 'state', 'changes', 'drafts'].map((k) => [k, { kind: k, id: null, ver: null, rows: new Map(), base: new Map(), dirty: false, size: 0 }]));
    this.mails = new Map(); this.folders = new Map(); this.places = new Map(); this.in = new Map(); this.wishes = new Map();
    this.packs = new Map(); // by the id of the file with the list or the new mails
    this.letters = new Map(); // from the name of a pack to the file with its letters
    this.fresh = new Map(); // mails that are in no file yet
    this.threads = new Map(); this.threadOf = new Map();
    this.hears = new Set(); this.cache = new Map(); this.names = new Map(); this.sizes = new Map(); this.count = 0;
    this.off = store.on(() => this.look().catch((e) => this.trouble(e)));
  }
  on(f) { this.hears.add(f); return () => this.hears.delete(f); }
  /** Tells once for many changes. */
  tell(what = 'mail') {
    this.count++;
    if (what !== 'soft') (this.what ??= new Set()).add(what);
    if (this.telling || !this.what) return;
    this.telling = true;
    queueMicrotask(() => { this.telling = false; const w = this.what; this.what = null; if (w) for (const f of [...this.hears]) f(w); });
  }
  trouble(e) { this.problem = e; this.tell('trouble'); }
  time() { return (this.last = Math.max(this.now(), this.last + 1)); }
  same(s) { const x = this.names.get(s); if (x) return x; this.names.set(s, s); return s; }

  // ---- opening ----------------------------------------------------------------------------------------------------------------------------

  /** What goes from the files into the memory or back happens in turns. Otherwise something that was read before this computer wrote would undo that in the
   *  memory, and what is written after somebody else's news were read, but before they are in the memory, would undo them in the file.
   *  Nothing in a turn waits for contents from the host, so a host that doesn't answer keeps nobody from storing. */
  turn(f) { return (this.turns = (this.turns ?? Promise.resolve()).catch(() => {}).then(f)); }
  /** A turn for something that needs letters and can begin again at any moment. They are fetched before it begins again. */
  async turnWith(f) {
    for (const brought = new Map(); ; ) {
      try { return await this.turn(async () => { this.brought = brought; try { return await f(); } finally { this.brought = null; } }); } catch (e) { if (!e.needs || brought.has(e.needs)) throw e; brought.set(e.needs, await this.lettersOf(e.needs)); }
      if (this.closed) return;
    }
  }

  async open() { await this.look(); this.ready = true; this.tell(); return this; }
  /** Reads what is new in the store, whoever wrote it. Asked again while it runs, it looks once more. */
  look() {
    if (this.looking) return (this.again ??= this.looking.then(() => { this.again = null; return this.look(); }));
    return (this.looking = this.lookNow().finally(() => { this.looking = null; }));
  }
  async lookNow() {
    const F = Mail.files, list = async () => (this.files = (await this.store.list()).filter((f) => f.name.endsWith('.almail')));
    const files = await list();
    for (const [id, ver] of this.damaged ?? []) if (!files.some((f) => f.id === id && f.ver === ver)) this.damaged.delete(id);
    const known = (f) => Object.values(this.one).some((o) => o.id === f.id && o.ver === f.ver) || this.packs.get(f.id)?.ver === f.ver || [...this.letters.values()].some((l) => l.id === f.id) || this.parts?.has(f.id);
    const some = files.filter((f) => !known(f) && !(this.damaged?.get(f.id) === f.ver));
    const rank = (f) => (/^(Accounts|State|Changes|Drafts)/.test(f.name) ? 0 : /^New/.test(f.name) ? 1 : / list/.test(f.name) ? 2 : 3);
    some.sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? 1 : -1));
    let shown = Date.now(), late = false;
    // A few at a time, so that the newest are on the screen before all of them are read.
    for (let i = 0; i < some.length; ) {
      const now = [], r = rank(some[i]);
      for (; i < some.length && (now.length < 6 || r === 0 || r === 3) && rank(some[i]) === r; i++) now.push(some[i]);
      const got = await Promise.all(now.map(async (f) => { try { return [f, r === 3 ? null : await F.readLater(await this.store.read(f.id, { later: true }))]; } catch (e) { (this.damaged ??= new Map()).set(f.id, f.ver); this.trouble(e); return null; } }));
      if (this.closed) return;
      await this.turn(async () => {
        const there = new Map((await list()).map((f) => [f.id, f.ver])), singles = [];
        if (this.closed) return;
        for (const x of got) {
          if (!x) continue;
          const [f, file] = x;
          if (there.get(f.id) !== f.ver) { late ||= there.has(f.id); continue; } // somebody has written it since
          if (r === 3) { this.lettersFile(f); continue; }
          this.store.knows?.(f.id, f.ver);
          if (this.one[file.kind]) singles.push(x); else if (file.kind === 'part') (this.parts ??= new Set()).add(f.id); else if (file.kind === 'letters') this.lettersFile(f, file.head.id); else this.pack(f, file);
        }
        for (const k of ['accounts', 'state', 'changes', 'drafts']) this.takeSingles(singles.filter((x) => x[1].kind === k));
      });
      if (Date.now() - shown > 150) { shown = Date.now(); this.tell(); await new Promise((r) => setTimeout(r)); }
    }
    await this.turn(async () => {
      const there = new Set((await list()).map((f) => f.id));
      if (this.closed) return;
      for (const [id, p] of this.packs) if (!there.has(id)) this.unpack(p);
      for (const [n, l] of this.letters) if (!there.has(l.id)) this.letters.delete(n);
      for (const id of this.parts ?? []) if (!there.has(id)) this.parts.delete(id);
    });
    this.tell();
    if (late && !this.closed) { await new Promise((r) => setTimeout(r, 20)); return this.lookNow(); }
  }
  lettersFile(f, id = /^Mail (\S+) letters/.exec(f.name)?.[1]) { if (id) { this.letters.set(id, { id: f.id, size: f.size }); this.held?.delete(id); } }

  takeSingles(list) {
    // Two computers that began at the same time made two. The first in order stays, and gets the rows of the others.
    list.sort((a, b) => (a[0].id < b[0].id ? -1 : 1));
    for (const [f, { rows }] of list) {
      const o = this.one[list[0][1].kind], F = Mail.files;
      if (o.id && o.id !== f.id) {
        const keep = o.id < f.id && this.files.some((x) => x.id === o.id);
        o.rows = F.mergeRows(new Map(), o.rows, rows); o.dirty = true;
        if (keep) this.extra(f.id); else { this.extra(o.id); o.id = f.id; o.ver = f.ver; o.base = rows; }
      } else {
        o.rows = o.dirty || o.id ? F.mergeRows(o.base, o.rows, rows) : rows;
        o.id = f.id; o.ver = f.ver; o.base = new Map(rows);
        o.dirty = o.rows.size !== rows.size || [...o.rows].some(([n, r]) => { const s = rows.get(n); return !s || s[0] !== r[0] || s[1] !== r[1]; });
      }
      this.took(o);
      if (o.dirty) this.later();
    }
  }
  extra(id) { (this.leftover ??= new Set()).add(id); this.later(); }
  took(o) {
    if (o.kind === 'state' || o.kind === 'changes') {
      const all = new Set([...this.one.state.rows.keys(), ...this.one.changes.rows.keys()]);
      const gone = [...this.places.keys(), ...[...this.folders.keys()].map((k) => `f:${k}`), ...[...this.wishes.keys()].map((k) => `w:${k}`), ...(this.rest ? this.rest.keys() : [])].filter((n) => !all.has(n));
      const had = new Map([...this.wishes].map(([k, w]) => [k, w.text]));
      for (const n of [...gone, ...all]) this.row(n);
      // What was done in another window or on another computer goes to the provider from here too, if this window is faster.
      if ([...this.wishes].some(([k, w]) => had.get(k) !== w.text)) this.tell('wish');
    }
    this.tell(o.kind === 'state' || o.kind === 'changes' ? 'mail' : o.kind);
  }

  // ---- rows ---------------------------------------------------------------------------------------------------------------------------------

  /** What counts for a name, from the large file and the small one with what changed since. */
  cell(n) { const a = this.one.changes.rows.get(n), b = this.one.state.rows.get(n); return a && (!b || a[0] >= b[0]) ? a : b; }
  /** Takes a row into the memory, if it is another than before. */
  row(n) {
    const c = this.cell(n), text = c && c[1] !== 'null' ? c[1] : null, kind = n[0], id = n.slice(2);
    const was = kind === 'p' ? this.places.get(n) : kind === 'f' ? this.folders.get(id) : kind === 'w' ? this.wishes.get(id) : (this.rest ??= new Map()).get(n);
    if ((was?.text ?? null) === text) return;
    let v = null;
    if (text != null) { try { v = JSON.parse(text); } catch { return; } }
    if (kind === 'p') {
      const [a, f, uid] = id.split('/');
      if (was) { this.places.delete(n); this.in.get(`${a}/${f}`)?.delete(+uid); const m = this.mails.get(was.mail); if (m) { m.at = m.at.filter((p) => p !== was); this.fresher(m); } else { const w = this.waiting?.get(was.mail)?.filter((p) => p !== was); if (w?.length) this.waiting.set(was.mail, w); else this.waiting?.delete(was.mail); } }
      if (!Array.isArray(v)) return;
      const p = { row: n, text, a: this.same(a), f: this.same(f), uid: +uid, mail: `${a}/${v[0]}`, flags: this.same(String(v[1] ?? '')), labels: Array.isArray(v[2]) ? v[2].map((l) => this.same(String(l))) : null };
      this.places.set(n, p);
      let l = this.in.get(`${a}/${f}`);
      if (!l) this.in.set(`${a}/${f}`, (l = new Map()));
      l.set(p.uid, p);
      const m = this.mails.get(p.mail);
      if (m) { m.at.push(p); this.fresher(m); } else { let w = (this.waiting ??= new Map()).get(p.mail); if (!w) this.waiting.set(p.mail, (w = [])); w.push(p); }
    } else if (kind === 'f') { if (v && typeof v === 'object') this.folders.set(id, { ...v, text, id, a: id.split('/')[0] }); else this.folders.delete(id); this.again_(id); this.tell('folders'); } else if (kind === 'w') {
      if (v && typeof v === 'object') this.wishes.set(id, Object.assign(v, { text })); else this.wishes.delete(id);
      const m = this.mails.get(id);
      if (m) this.fresher(m);
    } else if (v) this.rest.set(n, { v, text }); else this.rest?.delete(n);
  }
  /** All mails of a folder whose use has changed. */
  again_(id) { const l = this.in.get(id); if (l) for (const p of l.values()) { const m = this.mails.get(p.mail); if (m) this.fresher(m); } }
  /** `soft` is written with the next thing that is worth it. With `large` it goes into the large file at once, for many new mails. */
  set(n, v, { soft = false, large = false } = {}) {
    const text = v == null ? 'null' : JSON.stringify(v), was = this.cell(n);
    if ((was ? was[1] : 'null') === text) return;
    const o = large ? this.one.state : this.one.changes;
    if (large && v == null) o.rows.delete(n); else o.rows.set(n, [large ? 0 : this.time(), text]);
    if (large) this.one.changes.rows.delete(n);
    o.dirty ||= !soft;
    if (soft) o.soft = true;
    this.row(n);
    this.tell(n[0] === 'p' || n[0] === 'w' ? 'mail' : 'soft');
    if (!soft && !large) this.later();
  }
  get(n) { const c = this.cell(n); return c && c[1] !== 'null' ? JSON.parse(c[1]) : null; }

  /** Accounts and settings, and drafts. */
  keep(kind, n, v) {
    const o = this.one[kind], text = JSON.stringify(v ?? null);
    if (v == null ? !o.rows.has(n) : o.rows.get(n)?.[1] === text) return;
    if (v == null) o.rows.delete(n); else o.rows.set(n, [this.time(), text]);
    o.dirty = true;
    o.parsed = null;
    this.tell(kind);
    this.later();
  }
  all(kind, start) { return [...this.one[kind].rows].filter(([n]) => n.startsWith(start)).flatMap(([n, [t, v]]) => { try { const x = JSON.parse(v); return x && typeof x === 'object' ? [{ ...x, id: n.slice(start.length), t }] : []; } catch { return []; } }); }
  setting(n, usual) { try { return JSON.parse(this.one.accounts.rows.get(`s:${n}`)?.[1] ?? 'null') ?? usual; } catch { return usual; } }
  get accounts() { const k = this.one.accounts; if (k.of !== k.rows || !k.parsed) { k.parsed = this.all('accounts', 'a:').sort((a, b) => (a.added || 0) - (b.added || 0) || (a.id < b.id ? -1 : 1)); k.of = k.rows; } return k.parsed; }

  // ---- mails ----------------------------------------------------------------------------------------------------------------------------------

  /** A list, or the file with new mails of one computer. */
  pack(f, { kind, head, rows, more }) {
    const was = this.packs.get(f.id), keys = [...rows.keys()].sort((a, b) => (a < b ? -1 : 1));
    const p = { file: f.id, ver: f.ver, size: f.size, kind, id: head.id, tier: kind === 'fresh' ? 0 : head.tier || 1, by: head.by, made: head.made || 0, keys, words: kind === 'list' ? more : null, body: kind === 'fresh' ? more[0] : null, rows };
    this.packs.set(f.id, p);
    for (const k of keys) {
      let x;
      try { x = JSON.parse(rows.get(k)[1]); } catch { continue; }
      this.mail(k, kind === 'fresh' ? x.s : x, p, kind === 'fresh' ? x : null);
    }
    p.rows = kind === 'fresh' ? rows : null;
    if (was) { const now = new Set(keys); for (const k of was.keys) if (!now.has(k)) this.leave(k, was); for (const k of keys) { const m = this.mails.get(k); if (m) m.packs = m.packs.filter((x) => x !== was); } }
  }
  unpack(p) { this.packs.delete(p.file); for (const k of p.keys) this.leave(k, p); }
  leave(k, p) { const m = this.mails.get(k); if (!m) return; m.packs = m.packs.filter((x) => x !== p); if (!m.packs.length && !this.fresh.has(k)) this.forget(m); }
  forget(m) { this.mails.delete(m.id); this.sizes.get(m.acct)?.delete(m.about.n); if (m.th) { m.th.mails.delete(m); if (!m.th.mails.size) this.threads.delete(m.th.id); } for (const p of m.at) { const w = (this.waiting ??= new Map()); w.set(p.mail, [...(w.get(p.mail) || []), p]); } this.tell(); }
  mail(id, about, pack, more) {
    if (!about || typeof about !== 'object' || !Array.isArray(about.f)) about = { f: [], t: [], s: '', p: '', d: 0, ...about, ...(Array.isArray(about?.f) ? {} : { f: [] }) };
    let m = this.mails.get(id);
    if (!m) {
      const i = id.indexOf('/');
      m = { id, acct: this.same(id.slice(0, i)), key: id.slice(i + 1), about, packs: [], at: this.waiting?.get(id) || [], seen: true, star: false, boxes: [], th: null };
      this.waiting?.delete(id);
      this.mails.set(id, m);
      let s = this.sizes.get(m.acct);
      if (!s) this.sizes.set(m.acct, (s = new Set()));
      s.add(about.n);
      this.thread(m);
    }
    if (pack) m.packs.push(pack);
    if (more) m.more = more.m;
    this.fresher(m);
    return m;
  }

  /** Mails that belong together, by what Gmail says or by the mails they answer. */
  thread(m) {
    const { g, i, r = [] } = m.about, ids = this.apart ? [m.id] : g ? [`${m.acct}/g${g}`] : [i, ...r].filter(Boolean).map((x) => `${m.acct}/${x}`);
    if (!ids.length) ids.push(m.id);
    const found = new Set(ids.map((x) => this.threadOf.get(x)).filter(Boolean));
    let th = [...found].sort((a, b) => b.ids.length - a.ids.length)[0];
    if (!th) { th = { id: m.id, ids: [], mails: new Set() }; this.threads.set(th.id, th); }
    for (const o of found) if (o !== th) { for (const x of o.ids) this.threadOf.set(x, th); th.ids.push(...o.ids); for (const x of o.mails) { x.th = th; th.mails.add(x); } this.threads.delete(o.id); }
    for (const x of ids) if (this.threadOf.get(x) !== th) { this.threadOf.set(x, th); th.ids.push(x); }
    if (!this.threads.has(th.id)) this.threads.set(th.id, th);
    th.mails.add(m);
    m.th = th;
  }

  /** Somebody can have every mail on its own instead of conversations. The setting is in a file, so it can change at any moment. */
  tie() {
    const apart = !!this.setting('apart', 0);
    if (apart === !!this.apart) return;
    this.apart = apart;
    this.threads.clear(); this.threadOf.clear(); this.cache.clear();
    for (const m of this.mails.values()) this.thread(m);
  }

  /** Where a mail is and if it was read, as far as the provider knows. */
  real(m) {
    const boxes = new Set();
    let seen = m.at.length > 0, star = false, answered = false, forwarded = false;
    for (const p of m.at) {
      const f = this.folders.get(`${p.a}/${p.f}`), role = f?.role;
      if (!p.flags.includes('s')) seen = false;
      if (p.flags.includes('f')) star = true;
      if (p.flags.includes('a')) answered = true;
      if (p.flags.includes('w')) forwarded = true;
      if (!f) continue;
      if (p.labels && role === 'all') {
        for (const l of p.labels) { const r = Mail.LABELS[l.toLowerCase()]; if (r === 'starred') star = true; else if (r) boxes.add(r); else if (!l.startsWith('\\')) boxes.add(this.same(`l:${p.a}/${l}`)); }
        if (!['inbox', 'drafts', 'sent'].some((r) => boxes.has(r))) boxes.add('archive');
      } else boxes.add(role && role !== 'all' ? role : role === 'all' ? 'archive' : this.same(`f:${p.a}/${p.f}`));
    }
    return { seen: seen || !m.at.length, star, boxes, answered, forwarded };
  }
  /** The same with what somebody wants, which the provider may not have heard yet. */
  wished(m, r = this.real(m), w = this.wishes.get(m.id)) {
    if (!w) return r;
    const labels = [...r.boxes].filter((b) => b.startsWith('l:')), g = this.isGmail(m.acct);
    let { seen, star } = r, boxes = new Set(r.boxes);
    if (w.see != null) seen = !!w.see;
    if (w.star != null) star = !!w.star;
    if (w.to === 'gone') boxes = new Set();
    else if (w.to) {
      if (g && !['trash', 'junk'].includes(w.to)) { for (const b of ['inbox', 'archive', 'trash', 'junk']) boxes.delete(b); if (w.to === 'inbox') boxes.add('inbox'); else if (!['sent', 'drafts'].some((b) => boxes.has(b))) boxes.add('archive'); } else boxes = new Set(g ? [w.to, ...labels] : [w.to]);
    }
    for (const l of w.del || []) boxes.delete(`l:${m.acct}/${l}`);
    for (const l of w.add || []) boxes.add(`l:${m.acct}/${l}`);
    return { ...r, seen, star, boxes };
  }
  fresher(m) { const w = this.wished(m); m.seen = w.seen; m.star = w.star; m.answered = w.answered; m.forwarded = w.forwarded; m.boxes = [...w.boxes]; this.tell(); }
  isGmail(a) { return !!this.rest?.get(`g:${a}`)?.v; }

  /** What somebody does with mails. It counts at once, and the provider hears it as soon as it can. Gives back a function that undoes it. */
  act(mails, what) {
    const before = mails.map((m) => ({ m, seen: m.seen, star: m.star, boxes: [...m.boxes] }));
    for (const m of mails) this.wish(m, what);
    this.tell('wish');
    return () => {
      for (const { m, seen, star, boxes } of before) {
        const back = {}, mine = boxes.filter((b) => b.startsWith('l:')).map((b) => b.slice(m.acct.length + 3));
        if ('see' in what) back.see = +seen;
        if ('star' in what) back.star = +star;
        if (what.to) back.to = ['trash', 'junk', 'inbox', 'archive', 'sent', 'drafts'].find((b) => boxes.includes(b)) ?? boxes.find((b) => b.startsWith('f:')) ?? 'inbox';
        if (what.add) back.del = what.add.filter((l) => !mine.includes(l));
        if (what.del) back.add = what.del.filter((l) => mine.includes(l));
        const now = this.mails.get(m.id);
        if (now) this.wish(now, back);
      }
      this.tell('wish');
    };
  }
  wish(m, what) {
    const { text, ...w } = this.wishes.get(m.id) || {}, both = (a = [], b = [], not = []) => [...new Set([...a, ...b])].filter((x) => !not.includes(x));
    const n = { ...w, ...what, add: both(w.add, what.add, what.del), del: both(w.del, what.del, what.add) };
    for (const k of ['add', 'del']) if (!n[k].length) delete n[k];
    this.settle(m, n);
  }
  /** A wish that has come true isn't kept. While one is on its way it stays, as what the provider last said may be over in a moment. */
  settle(m, w = this.wishes.get(m.id)) {
    if (!w) return;
    if (this.busy.get(m.acct)?.has(m.id)) { const { text, ...plain } = w; return this.set(`w:${m.id}`, plain); }
    const r = this.real(m), x = this.wished(m, r, w), done = r.seen === x.seen && r.star === x.star && r.boxes.size === x.boxes.size && [...x.boxes].every((b) => r.boxes.has(b)) && (m.at.length > 0 || w.to === 'gone');
    const { text, ...plain } = w;
    this.set(`w:${m.id}`, done ? null : plain);
  }

  // ---- what came from the provider ----------------------------------------------------------------------------------------------------------------

  place(a, f, uid, key, flags, labels, o) { this.set(`p:${a}/${f}/${uid}`, key == null ? null : labels ? [key, flags, [...labels].sort()] : [key, flags], o); }
  /** If a mail is here with its text. One can be in a list whose letters are gone, and then it only looks as if it were. */
  whole(id) { return this.fresh.has(id) || !!this.mails.get(id)?.packs.some((p) => p.kind === 'fresh' || this.letters.has(p.id)); }
  /** A mail that wasn't here, or not with its text. It is in the memory until it is written. */
  add(a, { key, about, words, letter, parts }) {
    const id = `${a}/${key}`;
    if (this.whole(id)) return this.mails.get(id);
    this.never?.delete(id);
    this.fresh.set(id, { about, words, letter, parts, t: this.now() });
    this.unsaved = (this.unsaved || 0) + letter.length;
    const m = this.mail(id, about, null, parts ? { m: parts } : null);
    return m;
  }

  /** The whole mail as it came, or the beginning of it if it is large. */
  async letter(m) {
    const F = Mail.files, own = this.fresh.get(m.id);
    if (own) return { raw: await this.open_(own.letter), parts: own.parts };
    for (const p of [...m.packs].sort((a, b) => b.tier - a.tier)) {
      try {
        if (p.kind === 'fresh') { const x = JSON.parse(p.rows.get(m.id)[1]); return { raw: await this.open_(p.body.subarray(x.b[0], x.b[0] + x.b[1])), parts: x.m }; }
        const f = await this.lettersOf(p.id), x = JSON.parse(f.rows.get(m.id)[1]);
        return { raw: await this.open_(f.more[0].subarray(x.b[0], x.b[0] + x.b[1])), parts: x.m };
      } catch (e) { this.lost = e; }
    }
    throw F.bad(this.whole(m.id) ? 'This mail isn’t on your computer yet. It comes as soon as Drive has it.'
      : this.never?.has(m.id) || !m.at.length ? 'The text of this mail is missing in Drive, and your provider doesn’t have the mail any more either.'
        : 'The text of this mail is missing in Drive. Mail fetches it from your provider again, unless it still comes from another computer.');
  }
  async open_(b) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
  /** The last few files with letters stay in the memory. */
  lettersOf(id) {
    const held = (this.held ??= new Map());
    let f = held.get(id);
    held.delete(id);
    if (!f) { const l = this.letters.get(id); if (!l) throw Mail.files.bad(); f = this.store.read(l.id).then((b) => Mail.files.readLater(b)); f.catch(() => held.delete(id)); }
    held.set(id, f);
    if (held.size > 4) held.delete(held.keys().next().value);
    return f;
  }

  // ---- writing ----------------------------------------------------------------------------------------------------------------------------------------

  later(ms = this.wait) { if (this.closed || (this.timer && this.due <= Date.now() + ms)) return; clearTimeout(this.timer); this.due = Date.now() + ms; this.timer = setTimeout(() => { this.timer = null; this.save().catch(() => {}); }, ms); this.timer.unref?.(); }
  /** Something that somebody did and that isn't stored. What only came from the provider can come again. */
  get owed() { return this.one.accounts.dirty || this.one.drafts.dirty || (this.one.changes.dirty && this.wishes.size > 0); }
  get dirty() { return Object.values(this.one).some((o) => o.dirty) || this.fresh.size > 0; }
  /** Writes everything that isn't in a file yet. `mails` says if new mails too, which wait for a moment since another computer may have them. */
  save(mails = false) {
    const run = async () => { try { await this.saveNow(mails); this.problem = null; this.failed = 0; } catch (e) { this.failed = (this.failed || 0) + 1; this.trouble(e); this.later(Math.min(60e3, 4000 * 2 ** this.failed)); throw e; } finally { this.tell('saved'); } };
    return this.turn(run);
  }
  async saveNow(mails) {
    const F = Mail.files, { state, changes } = this.one;
    if (mails) await this.saveMails();
    // Rows about mails that are only in the memory wait, or another computer would think it has them.
    const size = [...changes.rows].reduce((n, [k, r]) => n + k.length + r[1].length + 16, 0);
    if (size > Mail.Box.JOURNAL || (state.dirty && changes.rows.size)) {
      for (const [n, r] of changes.rows) { const s = state.rows.get(n); if (s && s[0] > r[0]) continue; if (r[1] === 'null') state.rows.delete(n); else state.rows.set(n, r); }
      changes.rows = new Map();
      state.dirty = changes.dirty = true;
    }
    for (const o of [this.one.accounts, this.one.drafts, state, changes]) {
      if (!o.dirty) continue;
      const rows = new Map(o.rows), name = `${{ accounts: 'Accounts', state: 'State', changes: 'Changes', drafts: 'Drafts' }[o.kind]}.almail`, put = this.held_(rows);
      o.dirty = false;
      try { o.id = await this.store.write(name, await F.writeSmall(F.make(o.kind, put)), o.id); o.base = put; o.ver = this.store.version?.(o.id) ?? o.ver; if (put.size !== rows.size) o.dirty = true; } catch (e) { o.dirty = true; throw e; }
    }
    for (const id of this.leftover ?? []) { this.leftover.delete(id); await this.store.remove(id); }
  }
  held_(rows) { if (!this.fresh.size) return rows; const out = new Map(); for (const [n, r] of rows) { if (n[0] === 'p' && r[1] !== 'null') { const p = this.places.get(n); if (p && this.fresh.has(p.mail)) continue; } out.set(n, r); } return out; }

  id() { return Date.now().toString(36) + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => (b % 36).toString(36)).join(''); }
  /** New mails go into the small file of this computer, or into a pack of their own if they are many. */
  async saveMails() {
    const F = Mail.files, some = [...this.fresh].filter(([id]) => { return this.mails.has(id) && !this.mails.get(id).packs.some((p) => p.kind === 'fresh' || this.letters.has(p.id)); });
    for (const [id] of this.fresh) if (!some.some((x) => x[0] === id)) this.fresh.delete(id);
    if (!some.length) return;
    const mine = [...this.packs.values()].find((p) => p.kind === 'fresh' && p.by === this.me), size = some.reduce((n, [, x]) => n + x.letter.length, 0);
    const old = mine ? await this.takeOut(mine) : [];
    if (size + (mine?.size || 0) > Mail.Box.FRESH || some.length + old.length > 200) {
      // Those that are in a pack by now stay out. That they are in the small file of another computer isn't enough, since that one may leave them
      // out at this moment for the same reason, and then nobody has them. What is stored twice after this is tidied up later.
      const all = [...old.filter(([id]) => !this.mails.get(id)?.packs.some((p) => p.kind === 'list' && this.letters.has(p.id))), ...some];
      for (const part of this.portions(all)) await this.writePack(part);
      if (mine) { this.unpack(mine); await this.store.remove(mine.file); }
    } else {
      const rows = new Map(), bodies = [], all = [...old, ...some].sort((a, b) => (a[0] < b[0] ? -1 : 1));
      let at = 0;
      for (const [id, x] of all) { rows.set(id, [0, JSON.stringify({ b: [at, x.letter.length], ...(x.parts ? { m: x.parts } : {}), s: x.about, w: x.words })]); bodies.push(x.letter); at += x.letter.length; }
      const f = F.make('fresh', rows, [F.join(bodies)], { by: this.me }), b = await F.writeSmall(f), id = await this.store.write(`New ${this.me}.almail`, b, mine?.file);
      this.pack({ id, ver: this.store.version?.(id) ?? 0, size: b.length }, f);
    }
    for (const [id] of some) this.fresh.delete(id);
    this.unsaved = 0;
  }
  *portions(all) { let part = [], n = 0; for (const x of all) { if (part.length && (part.length >= Mail.Box.MOST || n + x[1].letter.length > Mail.Box.PACK)) { yield part; part = []; n = 0; } part.push(x); n += x[1].letter.length; } if (part.length) yield part; }
  /** `by` is the computer that it counts as, which stays the same when another one takes something out of its pack. */
  async writePack(all, by = this.me) {
    const F = Mail.files, id = this.id(), rows = new Map(), list = new Map(), bodies = [];
    all.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    let at = 0;
    for (const [k, x] of all) { rows.set(k, [0, JSON.stringify({ b: [at, x.letter.length], ...(x.parts ? { m: x.parts } : {}) })]); list.set(k, [0, JSON.stringify(x.about)]); bodies.push(x.letter); at += x.letter.length; }
    const tier = at > 4 << 20 || all.length >= Mail.Box.MOST ? 3 : at > 1 << 20 ? 2 : 1, head = { id, tier, by, made: this.now() };
    const letters = await F.writeSmall(F.make('letters', rows, [F.join(bodies)], head)), l = F.make('list', list, F.index(all.map(([, x]) => x.words)), head), lb = await F.writeSmall(l);
    const lid = await this.store.write(`Mail ${id} letters.almail`, letters);
    this.letters.set(id, { id: lid, size: letters.length });
    const fid = await this.store.write(`Mail ${id} list.almail`, lb);
    this.pack({ id: fid, ver: this.store.version?.(fid) ?? 0, size: lb.length }, l);
  }
  /** The mails of a pack again, for writing them into another. */
  async takeOut(p) {
    if (p.kind !== 'fresh' && this.brought && !this.brought.has(p.id)) throw Object.assign(new Error('These letters have to be there first.'), { needs: p.id });
    const f = p.kind === 'fresh' ? null : this.brought?.get(p.id) ?? await this.lettersOf(p.id), words = p.kind === 'fresh' ? null : Mail.files.wordsBack(p.words, p.keys.length), out = [];
    p.keys.forEach((k, i) => {
      const x = JSON.parse((f ? f.rows : p.rows).get(k)?.[1] ?? 'null'), m = this.mails.get(k);
      if (x && m) out.push([k, { about: m.about, words: words ? words[i] : x.w, letter: (f ? f.more[0] : p.body).slice(x.b[0], x.b[0] + x.b[1]), parts: x.m }]);
    });
    return out;
  }

  /** Small packs become larger ones, and what is stored twice becomes one. Called now and then by the window that talks to the providers.
   *
   *  Several computers do this at the same time, and each sees what the others did a while later. So a mail only leaves a pack for one of a computer
   *  whose name comes earlier, or for another one of the same computer, and that only the computer itself decides. The first of all that have a mail
   *  never lets go of it for somebody else, however old the news are that the others go by. In doubt a mail stays twice. */
  tidy() { return this.turnWith(() => this.tidyNow()); }
  async tidyNow() {
    const lists = () => [...this.packs.values()].filter((p) => p.kind === 'list' && this.letters.has(p.id)), better = (a, b) => a.tier - b.tier || (a.id < b.id ? 1 : -1);
    let did = false;
    // What looks deleted or left behind may only look so because of a file that can't be read, so then everything stays.
    if (this.damaged?.size) return did;
    // A list without its letters only goes when all of its mails are somewhere else with their text.
    for (const p of [...this.packs.values()].filter((x) => x.kind === 'list').sort(better)) {
      const mine = p.by === this.me, bare = !this.letters.has(p.id), twice = (k) => this.mails.get(k)?.packs.some((o) => o !== p && o.kind === 'list' && this.letters.has(o.id) && (o.by < p.by || (mine && o.by === p.by && (bare || better(o, p) > 0))));
      if (!p.keys.some(twice)) continue;
      if (!p.keys.every(twice)) {
        if (!mine || bare) continue;
        for (const part of this.portions((await this.takeOut(p)).filter(([k]) => !twice(k)))) await this.writePack(part);
      }
      await this.drop(p);
      did = true;
    }
    for (const [tier, many] of [[1, 8], [2, 5]]) {
      const some = lists().filter((p) => p.tier === tier && p.by === this.me);
      if (some.length < many) continue;
      const all = [], seen = new Set(), old = this.now() - 30 * 864e5;
      // What has been nowhere for a month was deleted for good.
      for (const p of some) for (const x of await this.takeOut(p)) { const m = this.mails.get(x[0]); if (seen.has(x[0]) || (!m.at.length && p.made < old)) continue; seen.add(x[0]); all.push(x); }
      for (const part of this.portions(all)) await this.writePack(part);
      for (const p of some) await this.drop(p);
      did = true;
    }
    // What was deleted for good has to go out of the large packs too. One at a time, and only once something in it is gone for a month.
    const past = this.now() - 30 * 864e5, gone = (k) => { const m = this.mails.get(k); return !m || !m.at.length; };
    const worn = did || this.mails.size === 0 ? null : lists().find((p) => p.made < past && (p.by === this.me || p.made < past - 30 * 864e5) && p.keys.some(gone));
    if (worn) {
      const rest = (await this.takeOut(worn)).filter(([k]) => !gone(k));
      for (const part of this.portions(rest)) await this.writePack(part, worn.by);
      await this.drop(worn);
      did = true;
    }
    // Letters whose list never came were left by a computer that was stopped in between.
    const have = new Set([...this.packs.values()].filter((p) => p.kind === 'list').map((p) => p.id));
    for (const [id, l] of this.letters) if (!have.has(id) && parseInt(id.slice(0, 8), 36) < this.now() - 2 * 864e5) { this.letters.delete(id); await this.store.remove(l.id); }
    return did;
  }
  async drop(p) { const l = this.letters.get(p.id); this.unpack(p); this.letters.delete(p.id); this.held?.delete(p.id); await this.store.remove(p.file); if (l) await this.store.remove(l.id); }
  /** Takes everything of an account out of the files. */
  clear(a) { return this.turnWith(() => this.clearNow(a)); }
  async clearNow(a) {
    for (const [id] of this.fresh) if (id.startsWith(`${a}/`)) { this.fresh.delete(id); const m = this.mails.get(id); if (m) this.forget(m); }
    for (const p of [...this.packs.values()]) {
      const mine = p.keys.filter((k) => k.startsWith(`${a}/`)).length;
      if (!mine) continue;
      const rest = mine === p.keys.length ? [] : (await this.takeOut(p)).filter(([k]) => !k.startsWith(`${a}/`));
      for (const part of this.portions(rest)) await this.writePack(part, p.by);
      if (p.kind === 'list') await this.drop(p); else { this.unpack(p); await this.store.remove(p.file); }
    }
    this.tell();
  }
  async close() { clearTimeout(this.timer); this.timer = null; let n = 0; while (this.dirty && n++ < 3) await this.save(true); this.closed = true; this.off?.(); }
  /** After it was closed. The browser can keep the last text box, and through it Mail. That is little without the mails. */
  empty() { for (const m of ['mails', 'folders', 'places', 'in', 'packs', 'letters', 'threads', 'threadOf', 'cache', 'names', 'sizes']) this[m].clear(); }

  // ---- lists and the search ----------------------------------------------------------------------------------------------------------------------------

  /** Conversations that have a mail in a place, the newest first: [{ th, mails, last }]. `acct` can be null for all. */
  list(box, acct = null) {
    this.tie();
    const name = `${box} ${acct}`, had = this.cache.get(name);
    if (had?.at === this.count) return had.list;
    const fits = box === 'starred' ? (m) => m.star && !m.boxes.includes('trash') && !m.boxes.includes('junk') : box === 'all' ? (m) => m.boxes.length && !m.boxes.includes('trash') && !m.boxes.includes('junk') : (m) => m.boxes.includes(box);
    const list = this.group((f) => { for (const m of this.mails.values()) if ((!acct || m.acct === acct) && fits(m)) f(m); }, ['trash', 'junk'].includes(box));
    if (this.cache.size > 30) this.cache.clear();
    this.cache.set(name, { at: this.count, list });
    return list;
  }
  group(each, all = false) {
    const by = new Map();
    each((m) => { const l = by.get(m.th); if (!l) by.set(m.th, m.about.d); else if (m.about.d > l) by.set(m.th, m.about.d); });
    return [...by].map(([th, last]) => ({ th, last })).sort((a, b) => b.last - a.last || (a.th.id < b.th.id ? -1 : 1));
  }
  /** The mails of a conversation in order. What is in the bin or junk only shows there, and one that is there twice only once. */
  of(th, box) {
    const bad = ['trash', 'junk'], seen = new Map(), l = [...th.mails].filter((m) => m.boxes.length && (box === 'any' ? true : bad.includes(box) ? m.boxes.includes(box) : !m.boxes.some((b) => bad.includes(b)))).sort((a, b) => a.about.d - b.about.d || (a.id < b.id ? -1 : 1));
    for (const m of l) { const i = m.about.i || m.id, o = seen.get(i); if (!o || (o.boxes.includes('sent') && !m.boxes.includes('sent'))) seen.set(i, m); }
    return l.filter((m) => seen.get(m.about.i || m.id) === m);
  }
  unread(box, acct = null) { const name = `u${box} ${acct}`, had = this.cache.get(name); if (had?.at === this.count) return had.n; const t = new Set(); for (const m of this.mails.values()) if (!m.seen && m.boxes.includes(box) && (!acct || m.acct === acct)) t.add(m.th); this.cache.set(name, { at: this.count, n: t.size }); return t.size; }

  /** `q` is what somebody typed, as Mail.query reads it. */
  find(q, acct = null) {
    this.tie();
    const { words = [], test, away } = typeof q === 'string' ? Mail.query(q) : q;
    let hits = null;
    if (words.length) {
      hits = new Set();
      for (const p of this.packs.values()) {
        if (p.kind === 'fresh') { p.look ??= p.keys.map((k) => JSON.parse(p.rows.get(k)[1]).w); p.look.forEach((l, i) => { if (words.every((w) => l.some((x) => x.startsWith(w)))) hits.add(p.keys[i]); }); continue; }
        p.index ??= Mail.files.openIndex(p.words);
        let some = null;
        for (const w of [...words].sort((a, b) => b.length - a.length)) { const now = new Set(); p.index.find(w, (n) => { if (!some || some.has(n)) now.add(n); }); some = now; if (!some.size) break; }
        for (const n of some) hits.add(p.keys[n]);
      }
      for (const [id, x] of this.fresh) if (words.every((w) => x.words.some((y) => y.startsWith(w)))) hits.add(id);
    }
    let more = 0;
    const list = this.group((f) => { for (const m of hits ? [...hits].map((id) => this.mails.get(id)).filter(Boolean) : this.mails.values()) if (m.boxes.length && (!acct || m.acct === acct) && test(m)) { if (away(m)) more++; else f(m); } });
    list.more = more; // what fits too, but is in the bin or in junk
    return list;
  }
};

Mail.LABELS = { '\\inbox': 'inbox', '\\sent': 'sent', '\\draft': 'drafts', '\\drafts': 'drafts', '\\starred': 'starred', '\\trash': 'trash', '\\junk': 'junk', '\\spam': 'junk' };

/** Words to look for, and conditions such as from:, to:, subject:, in:, is:, has:, before: and after:. */
Mail.query = (s) => {
  const cut = typeof wordsOf === 'function' ? wordsOf : globalThis.wordsOf, tests = [], words = [];
  const flat = (x) => (cut(x || '').join(' ')), people = (m, ks) => ks.flatMap((k) => (m.about[k] || []).flat()).map((x) => x.toLowerCase());
  const day = (v) => { const [y, mo = 1, d = 1] = v.split(/[-/.]/).map(Number); return y > 1900 ? new Date(y, mo - 1, d).getTime() : NaN; };
  for (const [, no, key, q1, v1, q2, plain] of s.matchAll(/(-)?(?:(from|to|subject|in|label|is|has|before|after):(?:"([^"]*)"?|(\S*)))|"([^"]*)"?|(\S+)/gi)) {
    const v = (q1 ?? v1 ?? '').toLowerCase(), add = (f) => tests.push(no ? (m) => !f(m) : f);
    if (!key) { words.push(...cut(q2 ?? plain)); continue; }
    if (!v) continue;
    const parts = cut(v), k = key.toLowerCase();
    if (k === 'from' || k === 'to') add((m) => { const l = people(m, k === 'from' ? ['f'] : ['t', 'c', 'b']); return l.some((x) => x.includes(v)) || (parts.length && l.some((x) => { const w = flat(x).split(' '); return parts.every((p) => w.some((y) => y.startsWith(p))); })); });
    if (k === 'subject') add((m) => { const w = flat(m.about.s).split(' '); return parts.every((p) => w.some((y) => y.startsWith(p))); });
    if (k === 'in' || k === 'label') add((m) => v === 'anywhere' || m.boxes.some((b) => b === v || (b.includes('/') && flat(Mail.boxName?.(b) ?? b).startsWith(parts.join(' ')))));
    if (k === 'is') add((m) => (v === 'unread' ? !m.seen : v === 'read' ? m.seen : v === 'starred' ? m.star : true));
    if (k === 'has') add((m) => (v.startsWith('attach') || v === 'file' ? !!m.about.a : true));
    if (k === 'before' || k === 'after') { const t = day(v); if (t) add((m) => (k === 'before' ? m.about.d < t : m.about.d >= t)); }
  }
  const only = /\bin:|\blabel:/i.test(s);
  return { words: [...new Set(words)], test: (m) => tests.every((f) => f(m)), away: (m) => !only && m.boxes.some((b) => b === 'trash' || b === 'junk') };
};
