// A meeting as one person has it: the connection to the server, who is there, and the keys. It knows nothing of cameras and screens.
// The messages are described in host/src/meet.rs, and the keys in core/src/meet.rs.
'use strict';

const Meet = {};

/** The engine with the keys. `bytes` is what stands in engine.wasm. */
Meet.engine = async (bytes) => {
  let e = null;
  const { instance } = await WebAssembly.instantiate(bytes, { page: { random: (at, len) => crypto.getRandomValues(new Uint8Array(e.memory.buffer, at, len)) } });
  e = instance.exports;
  /** Gives bytes, or null if it wasn't done. */
  return (what, ...parts) => {
    const all = parts.map((p) => (typeof p === 'number' ? [p] : p)), len = all.reduce((n, p) => n + p.length, 0), at = e.room(len);
    let to = at;
    const memory = new Uint8Array(e.memory.buffer);
    for (const p of all) { memory.set(p, to); to += p.length; }
    return e.call(what, at, len) ? new Uint8Array(e.memory.buffer, e.out(), e.out_len()).slice() : null;
  };
};

const ASK = { begin: 0, knock: 1, heard: 2, writeList: 3, takeList: 4, came: 5, left: 6, change: 7, takeGive: 8, handOver: 9, takeOver: 10, seal: 11, open: 12, beat: 13, takeBeat: 14, people: 15, goOn: 16, giveAgain: 17, list: 18 };
// What goes from one to another begins with one of these.
const KNOCK = 1, LIST = 2, GIVE = 3, LEAD = 4, BEAT = 5;
const WORDS = 4, SEATS = 10, WAITING = 100, PART = 16 * 1024;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const number = (n) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n)); return b; };
const join = (...parts) => { const all = parts.map((p) => (typeof p === 'number' ? [p] : p)), b = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of all) { b.set(p, at); at += p.length; } return b; };
const utf8 = new TextEncoder(), text = new TextDecoder();

/** What stands behind the # of a link. */
Meet.readLink = (s) => { try { const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)); return b.length === 33 && b[0] < 2 ? b : null; } catch { return null; } };
Meet.writeLink = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

/**
 * `on` is told what happens: changed() when anything about the people is different, frame(seat, stream, flags, bytes), send(stream, how) with 0 nobody
 * wants it, 1 somebody does, 2 a whole picture is needed, chat(seat, text), and over(why).
 */
Meet.Line = class {
  constructor({ ask, url, link, lead, name, on, least = 0, kept = () => {} }) {
    Object.assign(this, { ask, url, link, name, on, kept });
    const b = ask(ASK.begin, link, lead || []);
    if (!b) throw new Error('This link isn’t complete.');
    this.point = b.slice(0, 32); this.room = b.slice(32, 48); this.word = b.slice(48);
    this.free = link[0] === 1;
    this.again = crypto.getRandomValues(new Uint8Array(16));
    this.least = least; // the number of the last list that this computer knows of, for who leads
    this.seat = null; this.over = null; this.open = false;
    this.people = new Map(); // by seat, once their keys are there: point, name, away, state
    this.waiting = new Map(); // by number, only for who leads: point, name
    this.there = new Map(); // who the server says is there, and whether they are away
    this.names = new Map(); // what somebody said before the list with them came
    this.early = []; // keys that came before the list with their sender
    this.mine = { mic: false, cam: false, hand: false, screen: false };
    this.voices = [null, null]; // two connections for voice alone, and each voice goes over both
    this.sent = []; this.out = 0; this.least1 = Infinity; this.cut = {}; this.share = 1; this.shared = 0;
    this.got = 0; this.told = 0; this.tries = 0; this.parts = new Map(); this.wants = [];
    this.connect();
    this.timer = setInterval(() => this.tick(), 1000);
  }
  get leads() { return this.word.length === 32; }

  // ---- the connection ----

  connect() {
    const s = this.socket = new WebSocket(this.url);
    s.binaryType = 'arraybuffer';
    s.onopen = () => { this.got = this.told = this.out = 0; this.sent = []; this.parts.clear(); s.send(join(0, this.room, this.again, this.word)); };
    s.onmessage = (e) => { if (s !== this.socket) return; const b = new Uint8Array(e.data); this.got += b.length; try { this.take(b); } catch (x) { console.warn(x); } this.arrived(); };
    s.onclose = () => { if (s !== this.socket || this.over) return; this.open = false; this.on.changed(); setTimeout(() => { if (!this.over && s === this.socket) this.connect(); }, Math.min(8000, 300 * 2 ** this.tries++)); };
  }
  /** One of the connections for voice. If it doesn't stay open, voices go over the other one or with everything else. */
  voice(k) {
    if (this.over) return;
    const s = this.voices[k] = new WebSocket(this.url); s.binaryType = 'arraybuffer'; s.got = 0;
    s.onopen = () => s.send(join(10, this.room, this.again));
    s.onmessage = (e) => { const b = new Uint8Array(e.data); s.got += b.length; if (b[0] === 2 && b[2] === 0) this.take(b); };
    s.onclose = () => { this.voices[k] = null; if (this.open) setTimeout(() => { if (this.open && !this.voices[k]) this.voice(k); }, 3000); };
  }
  put(...parts) { if (this.socket.readyState !== 1) return; const b = join(...parts); this.socket.send(b); if (b[0]) { this.out += b.length; this.sent.push([this.out, performance.now()]); } }
  /** How many milliseconds what I send waits on its way, more than it has to. */
  get late() { return this.sent.length ? Math.max(0, performance.now() - this.sent[0][1] - (this.least1 === Infinity ? 200 : this.least1) - 60) : 0; }
  confirmed(n) { const now = performance.now(); let t = null; while (this.sent.length && this.sent[0][0] <= n) t = this.sent.shift()[1]; if (t != null) this.least1 = Math.min(this.least1, now - t); }
  to(seat, what, bytes) { if (bytes) this.put(1, seat, what, bytes); }
  /** The server goes by this when it decides how much it sends. */
  arrived(now) {
    if (this.telling && !now) return;
    if (now) { this.telling = null; if (this.got !== this.told) { this.told = this.got; this.put(5, number(this.got)); } return; }
    this.telling = setTimeout(() => this.arrived(true), 40);
  }
  tick() {
    const t = Date.now();
    if (this.open) this.put(5, number(this.got)); // also a sign of life
    for (const s of this.voices) if (s?.readyState === 1) s.send(join(5, number(s.got)));
    if (this.leads && this.seat != null && t - (this.beaten || 0) >= 5000) { this.beaten = t; const b = this.ask(ASK.beat); for (const s of this.people.keys()) this.to(s, BEAT, b); }
    const lost = !this.leads && !this.free && this.seat != null && t - (this.heard || t) > 15000;
    if (lost !== !!this.lost) { this.lost = lost; this.on.changed(); }
  }
  end(why) {
    if (this.over) return;
    this.over = why;
    clearInterval(this.timer); clearTimeout(this.telling);
    if (this.socket.readyState === 1) { if (why === 'left') this.put(7); this.socket.close(); }
    for (const s of this.voices) s?.close();
    this.on.over(why);
  }
  /** Also when the page is closed, so that nobody waits a minute for somebody who is gone. */
  leave() { this.end('left'); }

  // ---- what comes ----

  take(b) {
    const [kind, who] = b;
    if (kind === 2) {
      const [, , stream, flags, part] = b, key = who * 8 + stream, l = part & 1 ? [] : this.parts.get(key);
      if (!l) return;
      l.push(b.subarray(5));
      if (!(part & 2)) return void this.parts.set(key, l);
      this.parts.delete(key);
      const plain = this.ask(ASK.open, who, stream, flags, l.length === 1 ? l[0] : join(...l));
      if (!plain) return;
      if (stream === WORDS) return this.words(who, plain);
      return this.on.frame(who, stream, flags, plain);
    }
    if (kind === 1) return this.from(who, b[2], b.subarray(3));
    if (kind === 3) return this.on.send(b[1], b[2]);
    if (kind === 4) return this.somebody(who, b[2], b[3]);
    if (kind === 5) return this.notice(who);
    if (kind === 6) return this.confirmed(Number(new DataView(b.buffer, b.byteOffset).getBigUint64(1)));
    if (kind === 0) return this.here(who, b.subarray(2));
  }
  notice(n) {
    if (n === 1 || n === 5) { this.thin = n === 1; return this.on.changed(); }
    this.end({ 2: 'removed', 3: 'full', 4: 'none' }[n] || 'lost');
  }
  /** The server says who I am and who else is there. This comes at the beginning, when I get a seat, and after the connection was lost. */
  here(me, others) {
    const back = this.open === false && this.seat != null;
    this.open = true; this.tries = 0; this.number = me;
    this.there = new Map(); for (let i = 0; i + 1 < others.length; i += 2) this.there.set(others[i], !!others[i + 1]);
    for (const [s, p] of this.people) p.away = this.there.get(s) ?? true;
    const seats = [...this.there.keys()].filter((n) => n < WAITING);
    for (const n of this.waiting.keys()) if (!this.there.has(n)) this.waiting.delete(n);
    for (const s of seats) this.to(s, KNOCK, this.ask(ASK.knock, utf8.encode(this.name)));
    this.voices.forEach((s, k) => { if (!s) this.voice(k); });
    if (me >= WAITING) return this.on.changed();
    if (back) for (const s of this.people.keys()) this.giveAgain(s);
    this.want(this.wants);
    this.seat = me;
    if (this.leads && !this.free && !back) {
      // Those who are there already have a list, and it goes on from that.
      if (!seats.length) this.sign(); else setTimeout(() => { if (!this.signed && !this.over) this.sign(); }, 2500);
    }
    this.on.changed();
  }
  somebody(who, how, seat) {
    if (how === 0) {
      this.there.delete(who); this.waiting.delete(who); this.names.delete(who);
      if (who < WAITING) {
        if (this.leads && this.signed && this.people.has(who)) this.sign([who]);
        else if (this.free) this.changes(this.ask(ASK.left, who));
        const p = this.people.get(who); if (p) p.away = true;
      }
    } else if (how === 4) {
      const w = this.waiting.get(who);
      this.there.delete(who); this.waiting.delete(who); this.there.set(seat, false);
      if (w) { this.names.set(seat, w); this.greet(seat); if (w.in) this.sign([], [[seat, w.point]]); }
    } else {
      this.there.set(who, how === 2);
      const p = this.people.get(who); if (p) p.away = how === 2;
      if (who < WAITING && how !== 2) this.greet(who);
      if (how === 3) this.giveAgain(who);
    }
    this.on.changed();
  }
  /** Says to somebody who I am, and which list I have. */
  greet(seat) {
    this.to(seat, KNOCK, this.ask(ASK.knock, utf8.encode(this.name)));
    if (this.list) this.to(seat, LIST, this.list);
  }
  giveAgain(seat) { const b = this.ask(ASK.giveAgain, seat) || []; for (let i = 0; i < b.length; i += 1 + b[i]) this.to(seat, GIVE, b.subarray(i + 1, i + 1 + b[i])); }

  from(who, what, b) {
    if (what === KNOCK) {
      const k = this.ask(ASK.heard, b);
      if (!k) return;
      const p = { point: k.slice(0, 32), name: text.decode(k.subarray(32)).trim() || 'Somebody' };
      if (who >= WAITING) { if (this.leads) this.waiting.set(who, p); return this.on.changed(); }
      this.names.set(who, p);
      const known = this.people.get(who);
      if (known && same(known.point, p.point)) known.name = p.name;
      else if (this.free && !this.list && this.seat != null) this.changes(this.ask(ASK.came, this.seat, who, p.point));
      return this.on.changed();
    }
    if (what === LIST) {
      if (this.leads && !this.free && !this.signed) return this.goOn(b);
      return this.takeList(b);
    }
    if (what === GIVE) { if (!this.ask(ASK.takeGive, who, b)) { this.early.push([who, b.slice()]); if (this.early.length > 40) this.early.shift(); } return; }
    if (what === LEAD) { const word = this.ask(ASK.takeOver, who, b); if (word) { this.word = word; this.signed = true; this.put(8, word); this.on.changed(); } return; }
    if (what === BEAT) {
      const r = this.ask(ASK.takeBeat, b);
      if (r) { this.heard = Date.now(); if (!!r[0] !== !!this.behind) { this.behind = !!r[0]; this.on.changed(); } }
    }
  }

  // ---- the list ----

  /** Who leads and comes later goes on from the newest list of those who are there. */
  goOn(b) {
    const seats = this.ask(ASK.goOn, number(this.least), b);
    if (!seats) return;
    this.base = [];
    for (let i = 0; i < seats.length; i += 33) this.base.push([seats[i], seats.slice(i + 1, i + 33)]);
    clearTimeout(this.soon);
    this.soon = setTimeout(() => { if (!this.signed && !this.over) this.sign(); }, 300); // somebody else may have a newer one
  }
  /** Signs who is in it: all from before but those without, and those who are new. */
  sign(without = [], more = []) {
    if (!this.leads || this.seat == null) return;
    const before = this.signed || this.free ? [...this.people].map(([s, p]) => [s, p.point]) : this.base || [];
    const seats = new Map(before.filter(([s]) => s !== this.seat && !without.includes(s) && (this.signed || this.free || this.there.has(s))));
    for (const [s, p] of more) seats.set(s, p);
    seats.set(this.seat, this.point);
    const list = this.ask(ASK.writeList, number(Date.now()), ...[...seats].flatMap(([s, p]) => [s, p]));
    if (!list) return;
    this.signed = true;
    this.takeList(list);
    for (const s of new Set([...this.there.keys(), ...seats.keys()])) if (s < WAITING && s !== this.seat) this.to(s, LIST, list);
  }
  takeList(b) {
    const list = b.slice(), r = this.ask(ASK.takeList, list);
    if (!r) return;
    this.list = list; this.behind = false; this.heard = Date.now();
    if (!r.length) return this.end('removed');
    if (this.leads) { this.signed = true; this.kept(Number(new DataView(this.ask(ASK.list).buffer).getBigUint64(0))); }
    this.changes(r);
  }
  /** What a new list or somebody who came has changed. */
  changes(r) {
    if (!r) return;
    let at = 1 + r[0]; const came = r.subarray(1, at), went = r.subarray(at + 1, at + 1 + r[at]);
    at += 1 + r[at];
    for (const s of went) this.people.delete(s);
    const all = this.ask(ASK.people);
    for (let i = 0; i < all.length; i += 33) {
      const s = all[i], point = all.slice(i + 1, i + 33), said = this.names.get(s);
      if (!this.people.has(s)) this.people.set(s, { point, name: said && same(said.point, point) ? said.name : '', away: this.there.get(s) ?? !this.free, state: {} });
    }
    while (at < r.length) { this.to(r[at], GIVE, r.subarray(at + 2, at + 2 + r[at + 1])); at += 2 + r[at + 1]; }
    const early = this.early; this.early = [];
    for (const [who, b] of early) if (!this.ask(ASK.takeGive, who, b) && !this.people.has(who)) this.early.push([who, b]);
    // Those who were there before have the new key in a moment. Until then the one from before is used.
    clearTimeout(this.changing);
    this.changing = setTimeout(() => { this.ask(ASK.change); this.tell(); }, went.length && !came.length ? 0 : 1000);
    this.on.changed();
  }

  // ---- what who leads can do ----

  letIn(n) {
    const w = this.waiting.get(n), taken = new Set([this.seat, ...this.people.keys(), ...this.there.keys()]);
    const seat = [...Array(SEATS).keys()].find((s) => !taken.has(s));
    if (!w || seat == null) return false;
    w.in = true;
    this.there.set(seat, false); // so that nobody else gets it meanwhile
    this.put(4, n, seat);
    return true;
  }
  sendAway(n) {
    if (n < WAITING) this.sign([n]);
    this.put(4, n, 255);
    this.waiting.delete(n); this.on.changed();
  }
  /** They can lead this meeting from now on, each time it meets. */
  letLead(seat) { this.to(seat, LEAD, this.ask(ASK.handOver, seat)); }

  // ---- to all ----

  /**
   * Sends to all. Flags: 1 for a whole picture, 2 for one that can be left out. False if nobody would get it.
   * When the line is slow, pictures are left out here, so that nothing waits behind them. `share` says how good the large ones may be.
   */
  send(stream, flags, bytes) {
    if (!this.open || this.seat == null) return false;
    if (stream > 0 && stream < WORDS) {
      const late = this.late, now = performance.now();
      if (late > 150 && now - this.shared > 500) { this.share = Math.max(0.07, this.share * 0.6); this.shared = now; }
      else if (late < 50 && now - this.shared > 2000) { this.share = Math.min(1, this.share * 1.15); this.shared = now; }
      if (late > (stream === 1 ? 500 : 250)) this.cut[stream] = true;
      if (flags & 1 && late < 100) this.cut[stream] = false;
      if (this.cut[stream]) { if (late < 100 && now - (this.asked || 0) > 500) { this.asked = now; this.on.send(stream, 2); } return false; }
      if (flags & 2 && late > 100) return false;
    }
    const b = this.ask(ASK.seal, stream, flags, bytes);
    if (!b) return false;
    const voices = stream ? [] : this.voices.filter((s) => s?.readyState === 1 && s.bufferedAmount < 8000);
    if (voices.length) { const v = join(2, 0, flags, 1, b); for (const s of voices) s.send(v); return true; }
    for (let i = 0; i < b.length; i += PART) this.put(2, stream, flags, i + PART >= b.length ? 1 : 0, b.subarray(i, i + PART));
    return true;
  }
  /** How many bytes still wait here. */
  get waits() { return this.socket.bufferedAmount; }
  /** Which pictures I want to see, as pairs of seat and stream. */
  want(pairs) { this.wants = pairs; if (this.seat != null || this.number < WAITING) this.put(3, pairs.flat()); }
  /** Something of a picture is missing, so a whole one is needed. */
  whole(seat, stream) { this.put(6, seat, stream); }
  set(what) { Object.assign(this.mine, what); this.tell(); this.on.changed(); }
  tell() { this.send(WORDS, 0, utf8.encode(JSON.stringify({ name: this.name, ...this.mine }))); }
  chat(words) { return this.send(WORDS, 0, utf8.encode(JSON.stringify({ chat: String(words).slice(0, 4000) }))); }
  words(who, b) {
    const p = this.people.get(who); let m;
    try { m = JSON.parse(text.decode(b)); } catch { return; }
    if (!p || !m || typeof m !== 'object') return;
    if (typeof m.chat === 'string') return this.on.chat(who, m.chat.slice(0, 4000));
    p.name = String(m.name || p.name).slice(0, 120);
    p.state = { mic: !!m.mic, cam: !!m.cam, hand: !!m.hand, screen: !!m.screen };
    this.on.changed();
  }
};
if (typeof module !== 'undefined') module.exports = Meet;
