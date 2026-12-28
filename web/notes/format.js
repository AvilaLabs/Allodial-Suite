// The file of a board, and its shape in memory. docs/NOTES.md describes it. Nothing here touches the page.
//
// In memory a board never changes. An edit makes a new one that shares every note it didn't touch, so an old version costs
// almost nothing to keep, and `===` tells whether something is still the same.
'use strict';
var Notes = globalThis.Notes || { ending: 'alnotes' };

(() => {
  const VERSION = 1;
  // More than this isn't read, as a small file could otherwise fill the memory. Nobody gets there by writing.
  const MOST = { notes: 50000, lines: 20000, letters: 2e6, media: 200, strokes: 20000, deep: 24 };
  const ID = /^[a-z0-9][a-z0-9.~-]{0,63}$/i, WORD = /^[a-z][a-z0-9]{0,30}$/i;
  const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
  const newId = (n = 10) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => LETTERS[x & 31]).join('');
  /** Lines are only told apart within one note, and there are many of them, so theirs are shorter. */
  const lineId = () => newId(7);
  /** Two numbers from many, the same on every computer. */
  function mixed(each) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    each((n) => { a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); });
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }
  /** An id that every computer makes the same from the same parts. */
  const derive = (...parts) => 'm' + mixed((put) => { for (const c of parts.join('\n')) put(c.codePointAt(0)); });
  /** A picture is called by what is in it, so the same one is only there once. */
  const nameOf = (bytes) => 'p' + mixed((put) => { put(bytes.length); for (let i = 0; i < bytes.length; i++) put(bytes[i]); });

  // ---- what is allowed ----------------------------------------------------------------------------------------

  const yes = (v) => (v ? 1 : undefined);
  const word = (v) => (typeof v === 'string' && WORD.test(v) ? v : undefined);
  const whole = (from, to) => (v) => (Number.isInteger(v) && v >= from && v <= to ? v : undefined);
  const known = (v) => (typeof v === 'string' && ID.test(v) ? v : undefined);
  const stamp = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e15 ? Math.floor(v) : undefined);
  /** Only addresses that open a page or a letter. Anything else could run a script. */
  function link(v) {
    if (typeof v !== 'string') return undefined;
    v = v.trim();
    if (!v || v.length > 4000 || /[\u0000-\u001f\u007f\s]/.test(v) || !/^(https?:\/\/[^/]|mailto:[^/])/i.test(v)) return undefined;
    return v;
  }
  /** Text without anything that can't be shown or written back the same. */
  const clean = (s) => {
    s = String(s);
    if (!/[^\n\t -~\u00a0-\u1fff\u3000-\ud7ff]/.test(s)) return s;
    return s.replace(/\r\n?|[\u2028\u2029\u000b\u000c]/g, '\n').replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u009f\ufffc\ufeff\ufffe\uffff]/g, '')
      .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (c) => (c.length === 2 ? c : '\ufffd'));
  };
  const oneLine = (s, most = 2000) => { const t = clean(s ?? '').replace(/\s*\n\s*/g, ' '); return t.length > most ? clean(t.slice(0, most)) : t; };

  // How letters look and what a line is. A kind that this version doesn't know is shown as plain text and stays in the file.
  const LOOK = { b: yes, i: yes, u: yes, s: yes, link };
  const KINDS = ['h1', 'h2', 'bullet', 'number', 'check'], LISTS = ['bullet', 'number', 'check'], DEEP = 5;
  const LINE = { is: word, in: whole(1, DEEP), done: yes };
  const COLOURS = ['rose', 'clay', 'sand', 'moss', 'sea', 'sky', 'iris', 'stone'];
  const INKS = ['ink', 'grey', 'red', 'yellow', 'green', 'blue', 'purple'];
  const EVERY = ['day', 'week', 'month', 'year'];

  /** How many lists or objects lie inside of each other, up to a limit. */
  function deep(v, most) { return !v || typeof v !== 'object' ? true : most > 0 && Object.values(v).every((x) => deep(x, most - 1)); }
  /** What a newer version wrote and this one doesn't know. It isn't shown and never becomes a part of the page, but it stays in the file. */
  function rest(from, names) {
    const out = {};
    if (from) for (const n of Object.keys(from).sort()) if (!(n in names) && WORD.test(n) && from[n] !== undefined && from[n] !== null && deep(from[n], MOST.deep)) out[n] = from[n];
    return out;
  }
  const equal = (p, q) => p === q || (!!p && !!q && typeof p === 'object' && typeof q === 'object' && JSON.stringify(p) === JSON.stringify(q));
  /** The same looks are the same object, so comparing them is one step. */
  function keeper(rules, tidy = (o) => o) {
    const all = new Map([['{}', Object.freeze({})]]), names = Object.keys(rules);
    return (from) => {
      let o = {};
      if (from) {
        for (const n of names) { const v = from[n] == null ? undefined : rules[n](from[n]); if (v !== undefined) o[n] = v; }
        for (const n of Object.keys(from)) if (!(n in rules)) { Object.assign(o, rest(from, rules)); break; }
      }
      o = tidy(o);
      const key = JSON.stringify(o);
      if (!all.has(key)) { if (all.size > 20000) { const none = all.get('{}'); all.clear(); all.set('{}', none); } all.set(key, Object.freeze(o)); }
      return all.get(key);
    };
  }
  const look = keeper(LOOK), PLAIN = look({});
  // Only a line of a list can be indented, and only one with a box can be ticked.
  const shape = keeper(LINE, (o) => { if (o.is === 'h1' || o.is === 'h2' || !o.is) delete o.in; if (o.is !== 'check') delete o.done; return o; }), NORMAL = shape({});

  // ---- text with looks ---------------------------------------------------------------------------------------------
  // A run is { t: text, a: look }. Runs next to each other never look the same. A line is { id, a: what it is, runs }.

  const length = (runs) => { let n = 0; for (const r of runs) n += r.t.length; return n; };
  const plain = (runs) => { if (runs.length === 1) return runs[0].t; let s = ''; for (const r of runs) s += r.t; return s; };
  const alike = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  function join(...lists) {
    const out = [];
    for (const runs of lists) for (const r of runs) {
      if (!r.t) continue;
      const last = out[out.length - 1];
      if (last && alike(last.a, r.a)) out[out.length - 1] = { t: last.t + r.t, a: r.a };
      else out.push(r);
    }
    return out;
  }
  function slice(runs, from, to = Infinity) {
    const out = [];
    let at = 0;
    for (const r of runs) {
      const a = Math.max(from - at, 0), b = Math.min(to - at, r.t.length);
      if (a < b) out.push(a === 0 && b === r.t.length ? r : { t: r.t.slice(a, b), a: r.a });
      at += r.t.length;
      if (at >= to) break;
    }
    return out;
  }
  const run = (t, a = PLAIN) => ({ t, a });
  const row = (id, a = NORMAL, runs = []) => ({ id, a, runs });
  /** A line from words, for whoever makes notes out of something else. */
  const say = (text = '', a, id = lineId()) => row(id, shape(a), text ? [run(clean(text))] : []);

  // ---- pictures and drawings in a note -----------------------------------------------------------------------------

  const size = (v, or) => Math.min(20000, Math.max(8, Math.round(v))) || or;
  const PIC = { pic: 1, w: 1, h: 1, alt: 1 }, DRAW = { draw: 1, w: 1, h: 1, strokes: 1 };
  // A stroke is its colour, how thick it is, where it starts and how far each point is from the one before.
  const STROKE = /^[a-z]{1,12} \d{1,3}(?: -?\d{1,5} -?\d{1,5})+$/;
  function thing(o) {
    if (known(o?.pic)) return { pic: o.pic, w: size(o.w, 400), h: size(o.h, 300), ...(typeof o.alt === 'string' && o.alt ? { alt: oneLine(o.alt) } : {}), ...rest(o, PIC) };
    if (known(o?.draw)) {
      const all = Array.isArray(o.strokes) ? o.strokes : [];
      if (all.length > MOST.strokes) throw bad(LARGE);
      return { draw: o.draw, w: size(o.w, 1000), h: size(o.h, 750), strokes: [...new Set(all.filter((s) => typeof s === 'string' && s.length < 60000 && STROKE.test(s)))], ...rest(o, DRAW) };
    }
    const odd = o && typeof o === 'object' && !Array.isArray(o) ? rest(o, {}) : {};
    return known(odd.id) ? { odd } : null;
  }
  const thingId = (m) => m.pic || m.draw || m.odd?.id;

  // ---- notes --------------------------------------------------------------------------------------------------------

  /** A time as it stands on the clock, wherever you are: 2026-12-31T09:00. */
  const clock = (v) => { const m = typeof v === 'string' && /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(v); return m && +m[1] > 1900 && +m[2] > 0 && +m[2] < 13 && +m[3] > 0 && +m[3] <= new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate() && +m[4] < 24 && +m[5] < 60 ? v : undefined; };
  const REMIND = { at: 1, every: 1, done: 1 };
  /** When somebody wants to be reminded: { at, every, done }. */
  function remind(o) {
    const at = clock(o?.at);
    if (!at) return undefined;
    return { at, ...(word(o.every) ? { every: o.every } : {}), ...(o.done ? { done: 1 } : {}), ...rest(o, REMIND) };
  }
  const NOTE = { id: 1, title: 1, body: 1, media: 1, color: 1, labels: 1, pin: 1, away: 1, gone: 1, remind: 1, made: 1, at: 1 };
  const NONE = Object.freeze({}), EMPTY = Object.freeze([]);
  /** A note with everything in it. Only what differs from an empty one is written down. */
  const note = (o = {}) => ({ id: newId(), title: '', body: EMPTY, media: EMPTY, color: undefined, labels: EMPTY, pin: undefined, away: undefined, gone: undefined, remind: undefined, made: 0, at: 0, more: NONE, ...o });
  /** If there is nothing in it that somebody could want to keep. */
  const bare = (n) => !n.title.trim() && !n.media.length && n.body.every((l) => !plain(l.runs).trim());

  // ---- reading ---------------------------------------------------------------------------------------------------------

  const NOT = 'This isn’t a board of Allodial Notes.', LARGE = 'This board is larger than Allodial Notes can read.';
  const bad = (why = 'This board is damaged, and can’t be read.') => new Error(why), newer = 'This board was made by a newer version of Allodial Notes.';
  /** `ids` has every id so far. If somebody made a file with the same one twice, the second gets another. */
  function own(id, ids) {
    if (!known(id)) throw bad();
    let mine = id;
    for (let n = 2; ids.has(mine); n++) mine = derive(id, n);
    ids.add(mine);
    return mine;
  }
  function readRuns(v) {
    if (typeof v === 'string') return v ? join([run(clean(v))]) : [];
    if (!Array.isArray(v)) throw bad();
    return join(v.map((r) => {
      if (typeof r === 'string') return run(clean(r));
      if (Array.isArray(r) && typeof r[0] === 'string') return run(clean(r[0]), look(r[1]));
      throw bad();
    }));
  }
  function readBody(list) {
    if (list === undefined) return EMPTY;
    if (!Array.isArray(list)) throw bad();
    if (list.length > MOST.lines) throw bad(LARGE);
    const ids = new Set();
    return list.map((l) => { if (!Array.isArray(l)) throw bad(); return row(own(l[0], ids), shape(l[2]), readRuns(l[1] ?? '')); });
  }
  function readNote(o, ids, labels) {
    const seen = new Set(), media = (Array.isArray(o.media) ? o.media.slice(0, MOST.media) : []).map(thing).filter((m) => m && !seen.has(thingId(m)) && seen.add(thingId(m)));
    const n = note({ id: own(o.id, ids), title: oneLine(o.title), body: readBody(o.body), media, color: word(o.color), labels: some(o.labels, labels), pin: yes(o.pin), away: yes(o.away), gone: stamp(o.gone), remind: remind(o.remind), made: stamp(o.made) || 0, at: stamp(o.at) || 0, more: rest(o, NOTE) });
    if (length(n.body.flatMap((l) => l.runs)) > MOST.letters) throw bad(LARGE);
    return n;
  }
  const some = (v, labels) => { const l = Array.isArray(v) ? [...new Set(v.filter((x) => known(x) && (!labels || labels.has(x))))].sort() : []; return l.length ? l : EMPTY; };
  const labelName = (v) => oneLine(v, 200).trim();

  const make = (o = {}) => ({ labels: new Map(), notes: [], pics: new Map(), seen: {}, more: NONE, odd: new Map(), ...o });
  const HEAD = { alnotes: 1, labels: 1, seen: 1, pics: 1 };
  function read(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (!bytes.length) return make();
    let end = 0;
    while (end < bytes.length && !(bytes[end] === 10 && bytes[end + 1] === 10)) end++;
    if (bytes[0] !== 123) throw bad(NOT);
    let head, lines;
    try { lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end)).split('\n'); head = JSON.parse(lines[0]); } catch { throw bad(); }
    if (!Number.isInteger(head?.alnotes)) throw bad(NOT);
    if (head.alnotes > VERSION) throw bad(newer);
    if (end >= bytes.length) throw bad();
    if (lines.length > MOST.notes) throw bad(LARGE);
    try { lines = lines.map((l) => JSON.parse(l)); } catch { throw bad(); }
    const board = make({ more: rest(head, HEAD) }), ids = new Set();
    for (const l of Array.isArray(head.labels) ? head.labels : []) if (Array.isArray(l) && known(l[0]) && typeof l[1] === 'string' && labelName(l[1])) board.labels.set(l[0], labelName(l[1]));
    if (head.seen && typeof head.seen === 'object') for (const [k, n] of Object.entries(head.seen)) if (known(k) && Number.isSafeInteger(n) && n > 0) board.seen[k] = n;
    let at = end + 2;
    for (const p of Array.isArray(head.pics) ? head.pics : []) {
      const [id, type, long] = Array.isArray(p) ? p : [];
      if (!known(id) || !Number.isSafeInteger(long) || long < 0 || at + long > bytes.length) throw bad();
      if (PICTURES.includes(type)) board.pics.set(id, { type, bytes: bytes.slice(at, at + long) });
      at += long;
    }
    for (const o of lines.slice(1)) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) throw bad();
      if (o.id !== undefined) board.notes.push(readNote(o, ids, board.labels));
      else { const k = Object.keys(o)[0]; if (k && WORD.test(k) && deep(o, MOST.deep)) board.odd.set(typeof o[k] === 'string' ? `${k} ${o[k]}` : k, o); }
    }
    return board;
  }

  // ---- writing ------------------------------------------------------------------------------------------------------------

  const writeRuns = (runs) => (!runs.length ? '' : runs.length === 1 && runs[0].a === PLAIN ? runs[0].t : runs.map((r) => (r.a === PLAIN ? r.t : [r.t, r.a])));
  const rows = new WeakMap(), lines = new WeakMap();
  /** A line as it is in the file. Two are the same if this is. */
  function rowOf(l) {
    let s = rows.get(l);
    if (s === undefined) rows.set(l, s = JSON.stringify(l.a === NORMAL ? [l.id, writeRuns(l.runs)] : [l.id, writeRuns(l.runs), l.a]));
    return s;
  }
  function lineOf(n) {
    let s = lines.get(n);
    if (s !== undefined) return s;
    const o = JSON.stringify({ color: n.color, ...(n.labels.length ? { labels: n.labels } : {}), pin: n.pin, away: n.away, gone: n.gone, remind: n.remind, ...(n.media.length ? { media: n.media.map((m) => m.odd || m) } : {}), made: n.made || undefined, at: n.at || undefined, ...rest(n.more, NOTE) });
    s = `{"id":${JSON.stringify(n.id)}${n.title ? `,"title":${JSON.stringify(n.title)}` : ''}${n.body.length ? `,"body":[${n.body.map(rowOf)}]` : ''}${o === '{}' ? '}' : ',' + o.slice(1)}`;
    lines.set(n, s);
    return s;
  }
  const sorted = (m) => [...(m instanceof Map ? m.keys() : m)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  /** The pictures that some note shows. */
  function used(board) { const out = new Set(); for (const n of board.notes) for (const m of n.media) if (m.pic && board.pics.has(m.pic)) out.add(m.pic); return sorted(out); }
  function write(board) {
    const mine = used(board), seen = {};
    for (const k of sorted(Object.keys(board.seen))) seen[k] = board.seen[k];
    const head = { alnotes: VERSION, ...(board.labels.size ? { labels: sorted(board.labels).map((k) => [k, board.labels.get(k)]) } : {}), ...rest(board.more, HEAD), ...(Object.keys(seen).length ? { seen } : {}), ...(mine.length ? { pics: mine.map((p) => [p, board.pics.get(p).type, board.pics.get(p).bytes.length]) } : {}) };
    const text = new TextEncoder().encode([JSON.stringify(head), ...board.notes.map(lineOf), ...sorted(board.odd).map((k) => JSON.stringify(board.odd.get(k)))].join('\n') + '\n\n');
    if (!mine.length) return text;
    const all = new Uint8Array(mine.reduce((n, p) => n + board.pics.get(p).bytes.length, text.length));
    all.set(text);
    let at = text.length;
    for (const p of mine) { all.set(board.pics.get(p).bytes, at); at += board.pics.get(p).bytes.length; }
    return all;
  }

  // ---- pictures ---------------------------------------------------------------------------------------------------------------

  const PICTURES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  /** What kind of picture some bytes are and how large, from the bytes and never from what a file says about itself. */
  function picture(b) {
    if (b.length < 26) return null;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (at, s) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
    if (v.getUint32(0) === 0x89504e47) return { type: 'image/png', w: v.getUint32(16), h: v.getUint32(20) };
    if (tag(0, 'GIF8')) return { type: 'image/gif', w: v.getUint16(6, true), h: v.getUint16(8, true) };
    if (tag(0, 'RIFF') && tag(8, 'WEBP')) {
      if (tag(12, 'VP8X') && b.length > 30) return { type: 'image/webp', w: 1 + (b[24] | b[25] << 8 | b[26] << 16), h: 1 + (b[27] | b[28] << 8 | b[29] << 16) };
      if (tag(12, 'VP8L')) { const n = v.getUint32(21, true); return { type: 'image/webp', w: 1 + (n & 0x3fff), h: 1 + (n >> 14 & 0x3fff) }; }
      return b.length > 30 ? { type: 'image/webp', w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff } : null;
    }
    if (b[0] === 0xff && b[1] === 0xd8) for (let at = 2; at + 9 < b.length;) {
      if (b[at] !== 0xff) return null;
      const m = b[at + 1], n = v.getUint16(at + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: 'image/jpeg', w: v.getUint16(at + 7), h: v.getUint16(at + 5) };
      at += 2 + n;
    }
    return null;
  }

  // ---- finding, and what Drive asks for -------------------------------------------------------------------------------------------

  const folds = new Map();
  /** Small letters without accents. Every letter stays one letter, so a place in the result is the same place in the text. */
  function fold(s) {
    s = s.toLowerCase().length === s.length ? s.toLowerCase() : [...s].map((c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('');
    return /[^\u0000-\u007f]/.test(s) ? s.replace(/[\u00c0-\u1fff]/g, (c) => { let f = folds.get(c); if (f === undefined) { f = c.normalize('NFD')[0]; folds.set(c, f); } return f; }) : s;
  }
  const facts = new WeakMap();
  /** What is in a note, remembered: its words for finding, and which kinds of things it has. */
  function factsOf(n) {
    let f = facts.get(n);
    if (f) return f;
    const text = [n.title, ...n.body.map((l) => plain(l.runs)), ...n.media.map((m) => m.alt || '')].join('\n');
    let boxes = 0, done = 0;
    for (const l of n.body) if (l.a.is === 'check') { boxes++; if (l.a.done) done++; }
    f = { text, folded: fold(text), boxes, done, pics: n.media.some((m) => m.pic), draws: n.media.some((m) => m.draw), links: n.body.some((l) => l.runs.some((r) => r.a.link)) };
    facts.set(n, f);
    return f;
  }
  const textOf = (board) => board.notes.filter((n) => !n.gone).map((n) => [factsOf(n).text, ...n.labels.map((l) => board.labels.get(l) || '')].join('\n').trim()).join('\n\n');
  /** The name of a note, or what it begins with. */
  const nameOfNote = (n, most = 120) => { const s = (n.title.trim() || n.body.map((l) => plain(l.runs).trim()).find(Boolean) || n.media.find((m) => m.alt)?.alt || (n.media.length ? (n.media[0].draw ? 'A drawing' : 'A picture') : '')).replace(/\s+/g, ' '); return s.length > most ? s.slice(0, most - 1).trimEnd() + '…' : s; };
  function preview(bytes) {
    const board = read(bytes), here = board.notes.filter((n) => !n.gone && !n.away), all = [...here.filter((n) => n.pin), ...here.filter((n) => !n.pin)];
    const start = (n) => { const s = factsOf(n).text.replace(/\s+/g, ' ').trim(); return s ? s.slice(0, 160) : nameOfNote(n); };
    return { title: all.length ? nameOfNote(all[0]) : '', paras: all.slice(1, 14).map(start) };
  }

  Notes.format = { VERSION, MOST, KINDS, LISTS, DEEP, COLOURS, INKS, EVERY, PICTURES, PLAIN, NORMAL, LOOK, LINE, NOTE, HEAD, PIC, DRAW, ID, newId, lineId, derive, nameOf, look, shape, clean, oneLine, link, known, word, stamp, clock, remind, thing, thingId, labelName, some, equal, rest,
    length, plain, join, slice, run, row, say, note, bare, make, read, write, rowOf, lineOf, used, sorted, picture, fold, factsOf, textOf, nameOfNote, bad };
  Notes.blank = () => write(make());
  Notes.preview = preview;
  Notes.text = (bytes) => textOf(read(bytes));
})();
if (typeof module !== 'undefined') module.exports = Notes;
