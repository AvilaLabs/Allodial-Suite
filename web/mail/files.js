// The files of Mail, as docs/MAIL.md describes them. Nothing here touches the page. All of them are rows with a name, a time and a
// value, and some have bytes behind the rows. Any two versions of a file can be put together, the same way on every computer.
'use strict';

const Mail = {};
if (typeof module !== 'undefined') { module.exports = Mail; globalThis.Mail = Mail; }

Mail.files = (() => {
  const MARK = [0x41, 0x4c, 0x4d, 0x41, 0x49, 0x4c], VERSION = 0x31; // ALMAIL1
  const KINDS = ['accounts', 'state', 'changes', 'drafts', 'letters', 'list', 'fresh', 'part'];
  const LARGEST = 256 << 20, enc = new TextEncoder(), dec = new TextDecoder();
  const bad = (why = 'This isn’t a file of Allodial Mail, or it is damaged.') => new Error(why);
  const join = (l) => { const b = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { b.set(x, at); at += x.length; } return b; };
  const four = (n) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);
  const less = (a, b) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
  const same = (a, b) => a.length === b.length && !less(a, b);

  // ---- unpacking, without waiting ---------------------------------------------------------------------------------------------------

  // Two versions have to be put together at once, and the unpacking of the browser makes one wait.
  function table(lengths) {
    const count = new Uint16Array(16), at = new Uint16Array(16), signs = new Uint16Array(lengths.length);
    for (const l of lengths) count[l]++;
    count[0] = 0;
    for (let i = 1; i < 16; i++) at[i] = at[i - 1] + count[i - 1];
    lengths.forEach((l, i) => { if (l) signs[at[l]++] = i; });
    return { count, signs };
  }
  const FIXED = [table([...Array(288).keys()].map((i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))), table(Array(30).fill(5))];
  const LONG = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LONG_MORE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const FAR = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], FAR_MORE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  /** `size` is how long the result is, which is written in front of it. */
  function unpack(b, size) {
    if (size > LARGEST) throw bad();
    const out = new Uint8Array(size);
    let at = 0, bits = 0, have = 0, to = 0;
    const take = (n) => { while (have < n) { if (at >= b.length) throw bad(); bits |= b[at++] << have; have += 8; } const v = bits & ((1 << n) - 1); bits >>>= n; have -= n; return v; };
    const sign = ({ count, signs }) => {
      let code = 0, first = 0, index = 0;
      for (let n = 1; n < 16; n++) {
        code |= take(1);
        const c = count[n];
        if (code - c < first) return signs[index + (code - first)];
        index += c; first = (first + c) << 1; code <<= 1;
      }
      throw bad();
    };
    for (let last = 0; !last; ) {
      last = take(1);
      const how = take(2);
      if (how === 0) {
        bits = have = 0;
        const n = b[at] | b[at + 1] << 8;
        at += 4;
        if (at + n > b.length || to + n > size) throw bad();
        out.set(b.subarray(at, at + n), to);
        at += n; to += n;
        continue;
      }
      let [lit, far] = FIXED;
      if (how === 2) {
        const n = take(5) + 257, m = take(5) + 1, c = take(4) + 4, l = new Uint8Array(19), all = [];
        for (let i = 0; i < c; i++) l[ORDER[i]] = take(3);
        const t = table([...l]);
        while (all.length < n + m) {
          const s = sign(t);
          if (s < 16) all.push(s);
          else { const v = s === 16 ? all.at(-1) ?? 0 : 0; for (let k = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7); k; k--) all.push(v); }
        }
        lit = table(all.slice(0, n)); far = table(all.slice(n, n + m));
      } else if (how === 3) throw bad();
      for (;;) {
        const s = sign(lit);
        if (s < 256) { if (to >= size) throw bad(); out[to++] = s; continue; }
        if (s === 256) break;
        if (s > 285) throw bad();
        const n = LONG[s - 257] + take(LONG_MORE[s - 257]), d = sign(far);
        if (d > 29) throw bad();
        const back = FAR[d] + take(FAR_MORE[d]);
        if (back > to || to + n > size) throw bad();
        for (let i = 0; i < n; i++, to++) out[to] = out[to - back];
      }
    }
    if (to !== size) throw bad();
    return out;
  }
  const pack = async (b) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const unpackLater = async (b) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());

  // ---- a file --------------------------------------------------------------------------------------------------------------------------

  // { kind, head, rows: Map from a name to [time, value as JSON], more: [bytes] }
  const make = (kind, rows = new Map(), more = [], head = {}) => ({ kind, head, rows, more });

  /** The parts of a file, still packed: [is it packed, how long it is, its bytes]. */
  function cut(b) {
    if (b.length < 8 || MARK.some((c, i) => b[i] !== c)) throw bad();
    if (b[6] !== VERSION) throw bad('A newer version of Allodial Mail made this file. Get that one to open it.');
    const v = new DataView(b.buffer, b.byteOffset, b.length), out = [];
    for (let at = 8; at < b.length; ) {
      if (at + 9 > b.length) throw bad();
      const n = v.getUint32(at + 5);
      if (b[at] > 1 || at + 9 + n > b.length) throw bad();
      out.push([b[at], v.getUint32(at + 1), b.subarray(at + 9, at + 9 + n)]);
      at += 9 + n;
    }
    if (!out.length) throw bad();
    return out;
  }
  function parse(parts) {
    const text = dec.decode(parts[0]), end = text.indexOf('\n'), rows = new Map();
    let head;
    try { head = JSON.parse(end < 0 ? text : text.slice(0, end)); } catch { throw bad(); }
    if (!head || !KINDS.includes(head.kind)) throw bad();
    for (let at = end + 1; at && at < text.length; ) {
      let to = text.indexOf('\n', at);
      if (to < 0) to = text.length;
      const a = text.indexOf('\t', at), z = text.indexOf('\t', a + 1), t = +text.slice(a + 1, z);
      if (a < 0 || z < 0 || z > to || !Number.isFinite(t)) throw bad();
      rows.set(text.slice(at, a), [t, text.slice(z + 1, to)]);
      at = to + 1;
    }
    const { kind, ...more } = head;
    return { kind, head: more, rows, more: parts.slice(1) };
  }
  const read = (b) => parse(cut(b).map(([how, size, x]) => (how ? unpack(x, size) : x)));
  const readLater = async (b) => parse(await Promise.all(cut(b).map(async ([how, size, x]) => { if (!how) return x; if (size > LARGEST) throw bad(); const y = await unpackLater(x); if (y.length !== size) throw bad(); return y; })));

  function rowsText({ kind, head, rows }) {
    const names = [...rows.keys()].sort((a, b) => (a < b ? -1 : 1)), out = [JSON.stringify({ kind, ...head })];
    for (const n of names) { const [t, v] = rows.get(n); out.push(`${n}\t${t}\t${v}`); }
    return enc.encode(out.join('\n') + '\n');
  }
  const FRONT = Uint8Array.of(...MARK, VERSION, 10);
  /** The same rows give the same bytes everywhere. */
  const write = (f) => join([FRONT, ...[rowsText(f), ...f.more].flatMap((x) => [Uint8Array.of(0), four(x.length), four(x.length), x])]);
  /** Smaller, for storing. Browsers may pack a little differently, so what is put together stays as `write` gives it. */
  async function writeSmall(f) {
    const parts = await Promise.all([rowsText(f), ...f.more].map(async (x, i) => {
      if (i && f.kind !== 'list') return [0, x.length, x]; // the mails in it are packed already
      const p = await pack(x);
      return p.length < x.length ? [1, x.length, p] : [0, x.length, x];
    }));
    return join([FRONT, ...parts.flatMap(([how, size, x]) => [Uint8Array.of(how), four(size), four(x.length), x])]);
  }

  // ---- words, and in which mails they are ------------------------------------------------------------------------------------------------

  // The words are in order, so all that begin the same way are beside each other. Each has the numbers of its mails, as steps from one to
  // the next, in groups of seven bits.
  function index(lists) {
    const all = new Map();
    lists.forEach((words, i) => { for (const w of words) { const l = all.get(w); if (l) l.push(i); else all.set(w, [i]); } });
    const words = [...all.keys()].sort((a, b) => (a < b ? -1 : 1)), out = [];
    for (const w of words) {
      const l = all.get(w);
      num(out, l.length);
      let last = 0;
      for (const n of l) { num(out, n - last); last = n; }
    }
    return [enc.encode(words.join('\n')), Uint8Array.from(out)];
  }
  function num(out, n) { while (n > 127) { out.push(n & 127 | 128); n >>>= 7; } out.push(n); }
  function openIndex([words, numbers = new Uint8Array()]) {
    const list = words?.length && numbers.length ? dec.decode(words).split('\n') : [], from = new Uint32Array(list.length + 1);
    let at = 0;
    const next = () => { let n = 0, s = 0, c; do { c = numbers[at++]; n |= (c & 127) << s; s += 7; } while (c > 127); return n >>> 0; };
    for (let i = 0; i < list.length; i++) { from[i] = at; for (let n = next(); n > 0 && at < numbers.length; n--) while (numbers[at++] > 127); }
    from[list.length] = at;
    const get = (i, f) => { at = from[i]; let n = next(), v = 0; while (n-- > 0 && at < from[i + 1]) f(v += next()); };
    return {
      words: list, get,
      /** Calls `f` with the number of each mail that has a word beginning like this. */
      find(start, f) {
        let a = 0, z = list.length;
        while (a < z) { const m = (a + z) >> 1; if (list[m] < start) a = m + 1; else z = m; }
        for (; a < list.length && list[a].startsWith(start); a++) get(a, f);
      },
    };
  }
  /** The words of each mail again, for making a new list out of some. */
  function wordsBack(more, count) {
    const x = openIndex(more), out = Array.from({ length: count }, () => []);
    x.words.forEach((w, i) => x.get(i, (n) => out[n]?.push(w)));
    return out;
  }

  // ---- two versions become one -----------------------------------------------------------------------------------------------------------------

  const cell = (r) => (r ? `${r[0]}\t${r[1]}` : null);
  const newer = (a, b) => (a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1]) ? a : b;
  // Not for safety, only to give the other version of a draft a name that is the same everywhere.
  function short(s) { let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 0x01000193); b = Math.imul(b ^ a, 0x5bd1e995) ^ (b >>> 13); } return ((a >>> 0).toString(36) + (b >>> 0).toString(36)).slice(0, 10); }

  /** What only one side changed is taken from there. If both changed a row the later one counts, and a draft is kept twice. */
  function mergeRows(base, one, other) {
    const out = new Map();
    for (const n of new Set([...one.keys(), ...other.keys()])) {
      const a = one.get(n), b = other.get(n), was = cell(base.get(n)), ca = cell(a), cb = cell(b);
      let r;
      if (ca === cb) r = a;
      else if (ca === was) r = b;
      else if (cb === was) r = a;
      else if (!a || !b) r = a || b;
      else {
        r = newer(a, b);
        const l = r === a ? b : a;
        if (n.startsWith('d:') && l[1] !== 'null' && r[1] !== l[1] && !within(l[1], r[1])) out.set(`${n}~${short(l[1])}`, l);
      }
      if (r) out.set(n, r);
    }
    return out;
  }
  /** A draft that only goes on where the other one stopped doesn't have to be there twice. */
  function within(a, b) {
    const LISTS = ['to', 'cc', 'bcc', 'files'], TEXTS = ['subject', 'html'];
    const rest = (d) => JSON.stringify(Object.keys(d).filter((k) => !LISTS.includes(k) && !TEXTS.includes(k)).sort().map((k) => [k, d[k]]));
    try {
      const x = JSON.parse(a), y = JSON.parse(b);
      return x != null && y != null && rest(x) === rest(y)
        && LISTS.every((k) => (x[k] || []).every((p) => (y[k] || []).some((q) => JSON.stringify(p) === JSON.stringify(q))))
        && TEXTS.every((k) => (y[k] || '').startsWith((x[k] || '').replace(/(<\/(p|div)>|<br>)*$/, '')));
    } catch { return false; }
  }

  const parts = (f) => new Map([...f.rows].map(([n, [t, v]]) => { const x = JSON.parse(v), [at = 0, size = 0] = x.b || []; return [n, { t, x, body: f.more[0]?.subarray(at, at + size) ?? new Uint8Array() }]; }));
  /** The mails of both. If both have one, the more complete one stays. */
  function mergeLetters(one, other) {
    const a = parts(one), b = parts(other), rows = new Map(), bodies = [];
    let at = 0;
    for (const n of [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => (x < y ? -1 : 1))) {
      const x = a.get(n), y = b.get(n);
      const better = (x, y) => { const m = (e) => e.x.m?.length || 0; return m(x) - m(y) || y.t - x.t || y.body.length - x.body.length || less(x.body, y.body) || (JSON.stringify(x.x) < JSON.stringify(y.x) ? -1 : 1); };
      const r = !x ? y : !y ? x : better(x, y) <= 0 ? x : y;
      rows.set(n, [r.t, JSON.stringify({ ...r.x, b: [at, r.body.length] })]);
      bodies.push(r.body);
      at += r.body.length;
    }
    return make(one.kind, rows, [join(bodies)], one.head);
  }
  function mergeList(one, other) {
    const names = (f) => [...f.rows.keys()].sort((x, y) => (x < y ? -1 : 1)), rows = new Map(), words = new Map();
    for (const f of [one, other]) {
      const w = wordsBack(f.more, f.rows.size);
      names(f).forEach((n, i) => { const r = f.rows.get(n), was = rows.get(n); rows.set(n, was ? newer(was, r) : r); words.set(n, new Set([...(words.get(n) || []), ...w[i]])); });
    }
    const all = [...rows.keys()].sort((x, y) => (x < y ? -1 : 1));
    return make('list', rows, index(all.map((n) => words.get(n))), one.head);
  }
  function merge(base, one, other) {
    if (same(one, other) || same(base, other)) return one;
    if (same(base, one)) return other;
    const a = read(one), b = read(other);
    if (a.kind !== b.kind) throw bad('These are two different files.');
    const [x, y] = less(one, other) < 0 ? [a, b] : [b, a];
    if (a.kind === 'letters' || a.kind === 'fresh') return write(mergeLetters(x, y));
    if (a.kind === 'list') return write(mergeList(x, y));
    if (a.kind === 'part') return less(one, other) < 0 ? other : one;
    return write(make(a.kind, mergeRows(read(base).rows, x.rows, y.rows), [], x.head));
  }

  return { make, read, readLater, write, writeSmall, pack, unpack, merge, mergeRows, index, openIndex, wordsBack, join, same, bad, short };
})();

// What Drive asks of a program. Drive shows these files as they are, and Mail opens all of them together.
Object.assign(Mail, {
  ending: 'almail',
  blank: () => Mail.files.write(Mail.files.make('accounts')),
  merge: (base, one, other) => Mail.files.merge(base, one, other),
  preview(bytes) {
    const says = { accounts: 'Your accounts', state: 'Where your mail is', changes: 'What changed last', drafts: 'Drafts', letters: 'Mail', list: 'A list of mail', fresh: 'New mail', part: 'A file for a draft' }, f = Mail.files.read(bytes);
    return { title: says[f.kind], paras: [['letters', 'list', 'fresh'].includes(f.kind) ? `${f.rows.size} mails` : 'Allodial Mail looks after this file.'] };
  },
  text: () => '', // Mail has a search of its own
  imports: {}, exports: {},
});
