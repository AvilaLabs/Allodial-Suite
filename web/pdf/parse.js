// Reads a PDF into its objects. Names are `Name`, strings are text with one letter for each byte, and an object is read
// when somebody asks for it. A file that is damaged is searched through for what can be found.
'use strict';

(() => {
const { MOST, Trouble, raw } = Pdf;

class Name { constructor(name) { this.name = name; } }
const names = new Map();
/** The same name is always the same object. */
function N(name) { let n = names.get(name); if (!n) { n = new Name(name); if (names.size < 200000) names.set(name, n); } return n; }
class Ref { constructor(num, gen = 0) { this.num = num; this.gen = gen; } }
class Cmd { constructor(cmd) { this.cmd = cmd; } }
const cmds = new Map();
const cmd = (s) => { let c = cmds.get(s); if (!c) { c = new Cmd(s); if (cmds.size < 5000) cmds.set(s, c); } return c; };
const END = new Cmd('the end');
const isName = (x, name) => x instanceof Name && (name === undefined || x.name === name);
const nameOf = (x) => (x instanceof Name ? x.name : null);

class Dict {
  constructor(doc, entries) { this.doc = doc || null; this.map = new Map(entries); }
  get(...keys) { for (const k of keys) { const v = this.map.get(k); if (v !== undefined) { const r = v instanceof Ref ? this.doc?.get(v) : v; if (r !== undefined && r !== null) return r; } } return undefined; }
  raw(key) { return this.map.get(key); }
  has(key) { return this.map.has(key); }
  set(key, v) { if (v === undefined || v === null) this.map.delete(key); else this.map.set(key, v); return this; }
  keys() { return [...this.map.keys()]; }
  copy() { return new Dict(this.doc, this.map); }
  // Whatever stands there in a damaged file, these give what was asked for or nothing.
  dict(...k) { const v = this.get(...k); return v instanceof Dict ? v : v instanceof Stream ? v.dict : null; }
  list(...k) { const v = this.get(...k); return Array.isArray(v) ? v.map((x) => (x instanceof Ref ? this.doc?.get(x) : x)) : null; }
  num(k, or = 0) { const v = this.get(k); return typeof v === 'number' ? v : or; }
  name(...k) { return nameOf(this.get(...k)); }
  numbers(k, n) { const v = this.list(k); return v && v.length >= n && v.slice(0, n).every((x) => typeof x === 'number') ? v.slice(0, n) : null; }
}
class Stream {
  constructor(dict, body) { this.dict = dict; this.body = body; }
  /** Unpacked, or up to a filter that only makes sense for a picture. See filters.js. */
  data(most) { return Pdf.unpack(this, most).bytes; }
}

const SPACE = new Uint8Array(256), STOP = new Uint8Array(256), DIGIT = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) SPACE[c] = STOP[c] = 1;
for (const c of '()<>[]{}/%') STOP[c.charCodeAt(0)] = 1;
for (let c = 48; c < 58; c++) DIGIT[c] = 1;
const hexOf = (c) => (c >= 48 && c < 58 ? c - 48 : c >= 65 && c < 71 ? c - 55 : c >= 97 && c < 103 ? c - 87 : -1);

/** Reads one object after the other. With `doc` it knows references, without it (in the drawing of a page) it doesn't. */
class Reader {
  constructor(b, at = 0, doc = null, end = b.length) { this.b = b; this.at = at; this.doc = doc; this.end = end; }
  space() {
    const { b, end } = this;
    let i = this.at;
    for (; i < end; i++) {
      const c = b[i];
      if (SPACE[c]) continue;
      if (c !== 37) break;
      while (i < end && b[i] !== 10 && b[i] !== 13) i++;
    }
    this.at = i;
  }
  number() {
    const { b, end } = this;
    let i = this.at, sign = 1, v = 0, any = false;
    while (i < end && (b[i] === 43 || b[i] === 45)) { if (b[i] === 45) sign = -1; i++; }
    while (i < end && DIGIT[b[i]]) { v = v * 10 + b[i++] - 48; any = true; }
    let whole = true;
    if (b[i] === 46 && i < end) {
      whole = false;
      let k = 0.1; i++;
      let f = 0, d = 1;
      while (i < end && DIGIT[b[i]]) { if (d < 1e15) { f = f * 10 + b[i] - 48; d *= 10; } i++; any = true; }
      v += f / d; k = 0;
    }
    if (b[i] === 45 && any) while (i < end && !STOP[b[i]]) i++; // "12-34", as some programs wrote it, is 12
    this.whole = whole; this.any = any;
    this.at = i;
    return v ? sign * v : 0;
  }
  string() {
    const { b, end } = this, out = [];
    let i = this.at + 1, deep = 1, s = '';
    for (; i < end; i++) {
      let c = b[i];
      if (c === 40) deep++; else if (c === 41) { if (!--deep) { i++; break; } } else if (c === 13) { if (b[i + 1] === 10) i++; c = 10; } else if (c === 92) {
        c = b[++i];
        if (c === 110) c = 10; else if (c === 114) c = 13; else if (c === 116) c = 9; else if (c === 98) c = 8; else if (c === 102) c = 12;
        else if (c >= 48 && c < 56) { let v = c - 48; for (let k = 0; k < 2 && b[i + 1] >= 48 && b[i + 1] < 56; k++) v = v * 8 + b[++i] - 48; c = v & 255; } else if (c === 13) { if (b[i + 1] === 10) i++; continue; } else if (c === 10) continue;
      }
      out.push(c);
      if (out.length > 4000) { s += String.fromCharCode.apply(null, out); out.length = 0; }
    }
    this.at = i;
    return s + String.fromCharCode.apply(null, out);
  }
  hex() {
    const { b, end } = this, out = [];
    let i = this.at + 1, high = -1, s = '';
    for (; i < end && b[i] !== 62; i++) {
      const h = hexOf(b[i]);
      if (h < 0) continue;
      if (high < 0) high = h; else { out.push(high << 4 | h); high = -1; if (out.length > 4000) { s += String.fromCharCode.apply(null, out); out.length = 0; } }
    }
    if (high >= 0) out.push(high << 4);
    this.at = i + 1;
    return s + String.fromCharCode.apply(null, out);
  }
  name() {
    const { b, end } = this;
    let i = this.at + 1, s = '', from = i, odd = false;
    for (; i < end && !STOP[b[i]]; i++) if (b[i] === 35 && hexOf(b[i + 1]) >= 0 && hexOf(b[i + 2]) >= 0) { s += raw(b, from, i) + String.fromCharCode(hexOf(b[i + 1]) << 4 | hexOf(b[i + 2])); i += 2; from = i + 1; odd = true; }
    s = odd ? s + raw(b, from, i) : raw(b, from, i);
    this.at = i;
    return N(s);
  }
  /** The next object, or a Cmd for a word that isn't one. */
  next(deep = 0) {
    this.space();
    const { b, end } = this, at = this.at;
    if (at >= end) return END;
    const c = b[at];
    if (DIGIT[c] || ((c === 43 || c === 45 || c === 46) && !(b[at + 1] > 57))) {
      const v = this.number();
      if (this.doc && this.whole && this.any && v >= 0 && c !== 43 && c !== 45 && SPACE[b[this.at]]) { // "12 0 R" is a reference
        let i = this.at, g = 0;
        while (SPACE[b[i]] && i < end) i++;
        const from = i;
        while (DIGIT[b[i]] && i < end && i - from < 6) g = g * 10 + b[i++] - 48;
        if (i > from && SPACE[b[i]]) { while (SPACE[b[i]] && i < end) i++; if (b[i] === 82 && (i + 1 >= end || STOP[b[i + 1]])) { this.at = i + 1; return new Ref(v, g); } }
      }
      if (this.at === at) this.at++;
      return v;
    }
    if (c === 47) return this.name();
    if (c === 40) return this.string();
    if (c === 60 && b[at + 1] !== 60) return this.hex();
    if (c === 91) {
      this.at++;
      const out = [];
      if (deep > MOST.depth) throw new Trouble('Its parts lie too deep in each other.');
      for (;;) {
        const x = this.next(deep + 1);
        if (x === END) break;
        if (x instanceof Cmd) { if (x.cmd === ']') break; if (x.cmd === '>>' || x.cmd === 'endobj') { this.at -= x.cmd.length; break; } continue; }
        out.push(x);
      }
      return out;
    }
    if (c === 60) {
      this.at += 2;
      const d = new Dict(this.doc);
      if (deep > MOST.depth) throw new Trouble('Its parts lie too deep in each other.');
      for (;;) {
        const k = this.next(deep + 1);
        if (k === END) break;
        if (k instanceof Cmd) { if (k.cmd === '>>') break; if (k.cmd === 'endobj' || k.cmd === 'stream') { this.at -= k.cmd.length; break; } continue; }
        if (!(k instanceof Name)) continue;
        const v = this.next(deep + 1);
        if (v === END) break;
        if (v instanceof Cmd) { if (v.cmd === '>>') break; if (v.cmd === 'endobj') { this.at -= 6; break; } continue; }
        if (v !== null) d.map.set(k.name, v);
      }
      return d;
    }
    if (c === 62 && b[at + 1] === 62) { this.at += 2; return cmd('>>'); }
    if (STOP[c]) { this.at++; return cmd(String.fromCharCode(c)); }
    let i = at + 1;
    while (i < end && !STOP[b[i]] && i - at < 128) i++;
    this.at = i;
    const s = raw(b, at, i);
    return s === 'true' ? true : s === 'false' ? false : s === 'null' ? null : cmd(s);
  }
}

const find = (b, s, from = 0, to = b.length) => { const c = s.charCodeAt(0), n = s.length; outer: for (let i = from; i <= to - n; i++) { if (b[i] !== c) continue; for (let k = 1; k < n; k++) if (b[i + k] !== s.charCodeAt(k)) continue outer; return i; } return -1; };
const findLast = (b, s, from = b.length, to = 0) => { outer: for (let i = Math.min(from, b.length - s.length); i >= to; i--) { for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) continue outer; return i; } return -1; };

/** What isn't damage, but a password that is missing or wrong, or a kind of encryption that can't be opened. */
const shut = (e) => e instanceof Trouble && (e.kind === 'locked' || e.kind === 'sealed');

class Doc {
  constructor(bytes, password = '') {
    const start = find(bytes, '%PDF-', 0, Math.min(bytes.length, 4096));
    this.whole = bytes;
    this.shift = Math.max(0, start); // some have a few lines of something else in front
    this.b = this.shift ? bytes.subarray(this.shift) : bytes;
    this.table = new Map(); // number → [where, generation] or [the stream it is in, which one, true]. null has been deleted
    this.kept = new Map(); this.packs = new Map(); this.changed = new Map(); this.busy = new Set();
    this.trailer = null; this.repaired = false; this.old = 0; this.starts = [];
    this.lock = null; this.password = password; // `lock` opens what is read, if the file is encrypted. See filters.js
    if (start < 0 && find(this.b, ' obj', 0, Math.min(this.b.length, 1 << 20)) < 0) throw new Trouble('This isn’t a PDF.', 'other');
    try { this.follow(); } catch (e) { if (shut(e)) throw e; if (!this.repaired) this.trailer = null; }
    if (this.trailer) this.unlock();
    if (!this.trailer || !this.good()) this.repair();
    this.password = null;
    if (!this.root) throw new Trouble('Nothing in this file can be read any more.', 'broken');
  }
  get root() { const r = this.trailer?.get('Root'); return r instanceof Dict ? r : null; }
  good() { try { const p = this.root?.get('Pages'); return p instanceof Dict && (p.has('Kids') || p.has('Type')); } catch { return false; } }
  /** Finds the key of an encrypted file. What was read before that is read again. */
  unlock() {
    if (this.lock || (this.trailer.raw('Encrypt') ?? null) === null) return;
    let d = this.trailer.get('Encrypt'); if (this.lock) return;
    if (!(d instanceof Dict) && !this.repaired) { this.repair(); if (this.lock) return; d = this.trailer.get('Encrypt'); }
    const lock = Pdf.unlock(this, d instanceof Dict ? d : new Dict(this), this.password || '');
    this.kept.clear(); this.packs.clear(); this.before = null; this.lock = lock;
  }

  // ---- where the objects are ------------------------------------------------------------------------------------------------

  follow() {
    const at = findLast(this.b, 'startxref', this.b.length, Math.max(0, this.b.length - 4096));
    if (at < 0) throw new Trouble('no start');
    const r = new Reader(this.b, at + 9), seen = new Set();
    let next = [r.next()];
    this.last = next[0];
    while (next.length) {
      const o = next.shift();
      if (typeof o !== 'number' || o < 0 || o >= this.b.length || seen.has(o)) { if (!this.trailer) throw new Trouble('no table'); continue; }
      seen.add(o); this.starts.push(o);
      if (seen.size > 4096) break;
      const t = this.section(o);
      if (!this.trailer) this.trailer = t;
      const more = [];
      if (typeof t.raw('XRefStm') === 'number') more.push(t.raw('XRefStm'));
      if (typeof t.raw('Prev') === 'number') more.push(t.raw('Prev')); else if (t.raw('Prev') instanceof Ref) more.push(t.raw('Prev').num);
      next = [...more, ...next];
    }
  }
  section(at) {
    const r = new Reader(this.b, at, this);
    let x = r.next();
    if (x instanceof Cmd && x.cmd === 'xref') {
      for (;;) {
        x = r.next();
        if (x instanceof Cmd) { if (x.cmd === 'trailer') break; throw new Trouble('no trailer'); }
        let from = x;
        const n = r.next();
        if (typeof from !== 'number' || typeof n !== 'number' || n > MOST.objects) throw new Trouble('bad table');
        for (let i = 0; i < n; i++) {
          const keep = r.at, o = r.next(), g = r.next(), k = r.next();
          if (!(k instanceof Cmd) || typeof o !== 'number') { r.at = keep; break; }
          if (i === 0 && from === 1 && k.cmd === 'f' && g === 65535) from = 0; // some begin to count one too late
          if (!this.table.has(from + i)) this.table.set(from + i, k.cmd === 'n' ? [o, g] : null);
        }
      }
      const t = r.next();
      if (!(t instanceof Dict)) throw new Trouble('no trailer');
      this.style ??= 'table';
      return t;
    }
    if (typeof x !== 'number') throw new Trouble('no table');
    r.next(); r.next();
    const s = this.streamAt(r, r.next());
    if (!(s instanceof Stream) || !s.dict.list('W')) throw new Trouble('no table');
    this.style ??= 'stream';
    const w = s.dict.list('W'), b = s.data(), size = s.dict.num('Size'), index = s.dict.list('Index') || [0, size], long = w[0] + w[1] + w[2];
    if (!(long > 0 && long < 40)) throw new Trouble('bad table');
    const read = (o, n) => { let v = 0; while (n--) v = v * 256 + b[o++]; return v; };
    let o = 0;
    for (let i = 0; i + 1 < index.length; i += 2) for (let k = 0; k < index[i + 1] && o + long <= b.length; k++, o += long) {
      const kind = w[0] ? read(o, w[0]) : 1, x = read(o + w[0], w[1]), y = read(o + w[0] + w[1], w[2]), num = index[i] + k;
      if (!this.table.has(num)) this.table.set(num, kind === 1 ? [x, y] : kind === 2 ? [x, y, true] : null);
    }
    return s.dict;
  }

  /** Goes through the whole file and notes every object it finds. The last one with a number counts. */
  repair() {
    if (this.repaired) return;
    // Damage can show late. What was read until then stays, if it can't be found any more.
    const { b, busy } = this, was = this.trailer, had = this.table;
    this.repaired = true; this.busy = new Set(); this.table = new Map(); this.before = new Map([...this.kept].filter(([, x]) => x !== null)); this.kept.clear(); this.packs.clear();
    const packs = [], tails = [];
    for (let i = find(b, 'obj'); i >= 0; i = find(b, 'obj', i)) {
      let k = i - 1;
      const before = i; i += 3;
      if (b[before - 1] === 100) continue; // endobj
      const digits = () => { while (k >= 0 && SPACE[b[k]]) k--; let v = 0, m = 1, n = 0; while (k >= 0 && DIGIT[b[k]] && n < 10) { v += (b[k--] - 48) * m; m *= 10; n++; } return n ? v : -1; };
      const gen = digits(); if (gen < 0 || !SPACE[b[k]]) continue;
      const num = digits(); if (num < 0 || num > MOST.objects) continue;
      this.table.set(num, [k + 1, gen]);
      // Files inside of this file have objects too, so a stream is jumped over.
      const r = new Reader(b, i, this);
      let x; try { x = r.next(); } catch { continue; }
      if (!(x instanceof Dict)) { i = Math.max(i, Math.min(r.at, i + 64)); continue; }
      i = r.at;
      r.space();
      if (raw(b, r.at, r.at + 6) !== 'stream') continue;
      const type = nameOf(x.raw('Type')), long = x.raw('Length'), from = r.at + 6;
      let end = typeof long === 'number' && long >= 0 && from + long < b.length ? find(b, 'endstream', from + long, Math.min(b.length, from + long + 32)) : -1;
      if (end < 0) end = find(b, 'endstream', from);
      if (end > 0) i = end + 9;
      if (type === 'ObjStm') packs.push(num);
      if (type === 'XRef') tails.push(x);
    }
    // The key has to be known before the packs are read.
    for (let i = find(b, 'trailer'); i >= 0; i = find(b, 'trailer', i + 7)) { try { const t = new Reader(b, i + 7, this).next(); if (t instanceof Dict) tails.push(t); } catch {} }
    this.trailer = new Dict(this);
    for (const t of tails) for (const k of ['Root', 'Info', 'ID', 'Encrypt']) if (t.has(k)) this.trailer.set(k, t.raw(k));
    if (was) for (const k of ['Root', 'Info', 'ID', 'Encrypt']) if (!this.trailer.has(k)) this.trailer.set(k, was.raw(k));
    if (had) { const r = this.trailer.raw('Encrypt'); if (r instanceof Ref && !this.table.has(r.num) && had.get(r.num)) this.table.set(r.num, had.get(r.num)); }
    this.unlock(); this.busy = busy;
    for (const num of packs) { const p = this.pack(num); if (p) p.nums.forEach((n, i) => { const e = this.table.get(n); if (!e || e[2]) this.table.set(n, [num, i, true]); }); }
    if (had) for (const [n, e] of had) if (e && !this.table.has(n)) this.table.set(n, e);
    if (this.good()) return;
    let pages = null, root = null;
    for (const [num, e] of this.table) {
      const x = e && this.get(new Ref(num, 0));
      if (!(x instanceof Dict)) continue;
      if (isName(x.raw('Type'), 'Catalog') && x.get('Pages') instanceof Dict) root = new Ref(num);
      if (isName(x.raw('Type'), 'Pages') && !x.has('Parent')) pages = new Ref(num);
    }
    if (root) this.trailer.set('Root', root);
    else this.trailer.set('Root', new Dict(this, [['Type', N('Catalog')], ['Pages', pages || new Dict(this, [['Type', N('Pages')], ['Kids', []]])]]));
  }

  // ---- objects ----------------------------------------------------------------------------------------------------------------

  /** Follows a reference to the end. */
  get(x) {
    for (let i = 0; x instanceof Ref; i++) { if (i > 30) return null; x = this.object(x.num, x.gen); }
    return x === undefined ? null : x;
  }
  object(num, gen) {
    if (this.changed.has(num)) return this.changed.get(num);
    if (this.kept.has(num)) return this.kept.get(num);
    const e = this.table.get(num);
    if (!e || this.busy.has(num)) return null;
    this.busy.add(num);
    let x = null;
    try { x = e[2] ? this.inPack(num, e) : this.read(num, e[0]); } catch (err) { if (shut(err)) throw err; if (err === this) { this.busy.delete(num); return this.object(num, gen); } x = null; } finally { this.busy.delete(num); }
    x ??= this.before?.get(num) ?? null;
    this.kept.set(num, x);
    return x;
  }
  read(num, at) {
    const r = new Reader(this.b, at, this), n = r.next(), g = r.next(), o = r.next();
    if (n !== num || typeof g !== 'number' || !(o instanceof Cmd) || !o.cmd.startsWith('obj')) {
      if (this.repaired || !this.trailer) return null;
      const t = this.trailer; // the table is wrong
      this.repair();
      if (!this.root) this.trailer = t;
      throw this;
    }
    if (o.cmd.length > 3) r.at -= o.cmd.length - 3;
    const x = this.streamAt(r, r.next());
    return this.lock ? this.lock.open(x, num, g) : x;
  }
  /** Behind a dictionary there can be a stream. */
  streamAt(r, x) {
    if (x instanceof Cmd) return null;
    if (!(x instanceof Dict)) return x;
    const { b } = r;
    r.space();
    let at = r.at;
    if (b[at] !== 115 || raw(b, at, at + 6) !== 'stream') return x;
    at += 6;
    if (b[at] === 32) while (b[at] === 32) at++;
    if (b[at] === 13) at++;
    if (b[at] === 10) at++;
    const long = x.get('Length');
    let end = -1;
    if (typeof long === 'number' && long >= 0 && at + long <= b.length) {
      let k = at + long;
      while (k < at + long + 4 && SPACE[b[k]]) k++;
      if (raw(b, k, k + 9) === 'endstream' || raw(b, k, k + 6) === 'endobj') end = at + long;
    }
    if (end < 0) {
      end = find(b, 'endstream', at);
      if (end < 0) end = find(b, 'endobj', at);
      if (end < 0) end = b.length; else if (b[end - 1] === 10) { end--; if (b[end - 1] === 13) end--; } else if (b[end - 1] === 13) end--;
      end = Math.max(at, end);
    }
    return new Stream(x, b.subarray(at, end));
  }
  pack(num) {
    if (this.packs.has(num)) return this.packs.get(num);
    this.packs.set(num, null);
    const e = this.table.get(num);
    const s = e && !e[2] ? this.object(num, 0) : null;
    if (!(s instanceof Stream)) return null;
    const b = s.data(), r = new Reader(b, 0, this), nums = [], offs = [], first = s.dict.num('First');
    for (let i = 0; i < Math.min(s.dict.num('N'), MOST.objects); i++) { const n = r.next(), o = r.next(); if (typeof n !== 'number' || typeof o !== 'number') break; nums.push(n); offs.push(first + o); }
    const p = { b, nums, offs };
    this.packs.set(num, p);
    return p;
  }
  inPack(num, [from, i]) {
    const p = this.pack(from);
    if (!p) return null;
    if (p.nums[i] !== num) i = p.nums.indexOf(num);
    if (i < 0) return null;
    const x = new Reader(p.b, p.offs[i], this).next();
    return x instanceof Cmd ? null : x;
  }
  /** All numbers that are in use, in order. */
  numbers() {
    const all = new Set();
    for (const [n, e] of this.table) if (e && !(this.changed.has(n) && this.changed.get(n) === null)) all.add(n);
    for (const [n, x] of this.changed) if (x !== null) all.add(n);
    return [...all].sort((a, b) => a - b);
  }
  get top() { if (this.high === undefined) { this.high = 0; for (const n of this.table.keys()) if (n > this.high) this.high = n; const s = this.trailer?.num('Size'); if (s > this.high && s < MOST.objects) this.high = s - 1; } for (const n of this.changed.keys()) if (n > this.high) this.high = n; return this.high; }

  // ---- pages --------------------------------------------------------------------------------------------------------------------

  /** Every page as { ref, dict }. What a page takes over from above is found with `inherited`. */
  get pages() {
    if (this.list) return this.list;
    const out = [], seen = new Set();
    const walk = (x, up, deep) => {
      const d = this.get(x), key = x instanceof Ref ? x.num : d;
      if (!(d instanceof Dict) || seen.has(key) || deep > MOST.depth || out.length >= MOST.pages) return;
      seen.add(key);
      const kids = d.get('Kids');
      if (Array.isArray(kids) && !isName(d.get('Type'), 'Page')) { const above = [...up, d]; for (const k of kids) walk(k, above, deep + 1); return; }
      if (isName(d.get('Type'), 'Pages') || isName(d.get('Type'), 'Catalog')) return;
      if (!isName(d.get('Type'), 'Page') && !d.has('Contents') && !d.has('Parent')) return; // something else that was put there by damage
      out.push({ ref: x instanceof Ref ? x : null, dict: d, up });
    };
    walk(this.root.raw('Pages'), [], 0); const walked = out.length;
    // Without a list of pages the ones that are found count, in the order of their numbers. `loose` says that no other program finds them.
    if (!out.length) for (const n of this.numbers()) { const d = this.get(new Ref(n)); if (d instanceof Dict && isName(d.get('Type'), 'Page')) out.push({ ref: new Ref(n), dict: d, up: [] }); }
    this.loose = !walked && out.length > 0;
    return (this.list = out);
  }
  inherited(page, key) { let v = page.dict.get(key); for (let i = page.up.length - 1; v == null && i >= 0; i--) v = page.up[i].get(key); return v; }
  /** Its size and how it is turned: { box, turn }, where the box is what is seen of it. */
  frame(page) {
    const box = (k) => { const v = this.inherited(page, k), l = Array.isArray(v) ? v.map((x) => this.get(x)) : []; if (l.length < 4 || !l.slice(0, 4).every((n) => typeof n === 'number' && isFinite(n))) return null; const u = Pdf.upright(l); return u[2] - u[0] > 0.5 && u[3] - u[1] > 0.5 ? u : null; };
    const media = box('MediaBox') || [0, 0, 612, 792], crop = box('CropBox');
    const r = this.get(this.inherited(page, 'Rotate')), turn = typeof r === 'number' ? ((Math.round(r / 90) * 90) % 360 + 360) % 360 : 0;
    const unit = page.dict.num('UserUnit', 1);
    return { box: (crop && Pdf.meet(crop, media)) || media, media, turn, unit: unit > 0.1 && unit < 1000 ? unit : 1 };
  }
}

/** Text as people read it: UTF-16 or UTF-8 if it says so, otherwise PDF's own letters. */
const OWN = { 24: '˘', 25: 'ˇ', 26: 'ˆ', 27: '˙', 28: '˝', 29: '˛', 30: '˚', 31: '˜', 128: '•', 129: '†', 130: '‡', 131: '…', 132: '—', 133: '–', 134: 'ƒ', 135: '⁄', 136: '‹', 137: '›', 138: '−', 139: '‰', 140: '„', 141: '“', 142: '”', 143: '‘', 144: '’', 145: '‚', 146: '™', 147: 'ﬁ', 148: 'ﬂ', 149: 'Ł', 150: 'Œ', 151: 'Š', 152: 'Ÿ', 153: 'Ž', 154: 'ı', 155: 'ł', 156: 'œ', 157: 'š', 158: 'ž', 160: '€' };
function words(s) {
  if (typeof s !== 'string') return '';
  const a = s.charCodeAt(0), b = s.charCodeAt(1);
  if ((a === 254 && b === 255) || (a === 255 && b === 254)) {
    let t = '';
    for (let i = 2; i + 1 < s.length; i += 2) t += String.fromCharCode(a === 254 ? s.charCodeAt(i) << 8 | s.charCodeAt(i + 1) : s.charCodeAt(i + 1) << 8 | s.charCodeAt(i));
    return t.replace(/\u001b[^\u001b]*\u001b/g, '');
  }
  if (a === 239 && b === 187 && s.charCodeAt(2) === 191) return new TextDecoder().decode(Pdf.bytes(s.slice(3)));
  return s.replace(/[\x18-\x1f\x80-\xa0]/g, (c) => OWN[c.charCodeAt(0)] ?? c);
}
const BACK = new Map(Object.entries(OWN).map(([k, v]) => [v, String.fromCharCode(k)]));
/** The other way: PDF's own letters if they are enough, otherwise UTF-16. */
function string(t) {
  let s = '';
  for (const c of t) { const n = c.codePointAt(0); if (BACK.has(c)) s += BACK.get(c); else if ((n >= 32 && n < 127) || n === 10 || n === 13 || n === 9 || (n > 160 && n < 256 && n !== 173)) s += c; else { s = '\xfe\xff'; for (let i = 0; i < t.length; i++) { const u = t.charCodeAt(i); s += String.fromCharCode(u >> 8, u & 255); } return s; } }
  return s;
}

Object.assign(Pdf, { Name, N, Ref, Cmd, END, Dict, Stream, Reader, Doc, isName, nameOf, words, string, find, findLast, SPACE, STOP });
})();
