// The file of a document, and its shape in memory. docs/DOCS.md describes it. Nothing here touches the page.
//
// In memory a document never changes. An edit makes a new one that shares every paragraph it didn't touch, so an old
// version costs almost nothing to keep, and `===` tells whether something is still the same.
'use strict';
var Docs = globalThis.Docs || { ending: 'aldoc' };

(() => {
  const VERSION = 1;
  const OBJECT = '\ufffc'; // stands in the text for a picture or a footnote, so each of them counts as one letter
  const ID = /^[a-z0-9][a-z0-9.~-]{0,63}$/i;
  const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => LETTERS[x & 31]).join('');
  /** An id that every computer makes the same from the same parts. */
  function derive(...parts) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (const c of parts.join('\n')) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return 'm' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  // ---- what is allowed ----------------------------------------------------------------------------------------

  const yes = (v) => (v ? 1 : undefined);
  const colour = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
  const oneOf = (...all) => (v) => (all.includes(v) ? v : undefined);
  const whole = (from, to) => (v) => (Number.isInteger(v) && v >= from && v <= to ? v : undefined);
  const known = (v) => (typeof v === 'string' && ID.test(v) ? v : undefined);
  /** Only addresses that open a page or a letter. Anything else could run a script. */
  function link(v) {
    if (typeof v !== 'string') return undefined;
    v = v.trim();
    if (!v || v.length > 4000 || /[\u0000-\u001f\u007f\s]/.test(v) || !/^(https?:\/\/[^/]|mailto:[^/])/i.test(v)) return undefined;
    return v;
  }
  const some = (v) => { const l = Array.isArray(v) ? [...new Set(v.filter(known))].sort() : []; return l.length ? l : undefined; };

  // How letters look. The order is the one they are written in, so the same look always gives the same bytes.
  const LOOK = {
    b: yes, i: yes, u: yes, s: yes, code: yes, up: oneOf('super', 'sub'),
    size: (v) => (typeof v === 'number' && v >= 4 && v <= 200 ? Math.round(v * 2) / 2 : undefined),
    color: colour, mark: colour, link, comments: some, added: known, removed: known,
  };
  const STYLES = ['title', 'subtitle', 'h1', 'h2', 'h3', 'h4', 'quote', 'code'];
  const PARA = {
    style: oneOf(...STYLES), list: oneOf('bullet', 'number', 'check'), done: yes, level: whole(1, 8), start: whole(1, 99999),
    align: oneOf('center', 'right', 'justify'), line: (v) => (typeof v === 'number' && v >= 0.8 && v <= 4 ? Math.round(v * 100) / 100 : undefined),
  };
  /** The same looks are the same object, so comparing them is one step. */
  function keeper(rules) {
    const all = new Map(), names = Object.keys(rules);
    return (from) => {
      const o = {};
      if (from) for (const n of names) { const v = from[n] == null ? undefined : rules[n](from[n]); if (v !== undefined) o[n] = v; }
      const key = JSON.stringify(o);
      if (!all.has(key)) all.set(key, Object.freeze(o));
      return all.get(key);
    };
  }
  const look = keeper(LOOK), shape = keeper(PARA), PLAIN = look({}), NORMAL = shape({});
  const things = new Map();
  /** A picture or a footnote in the text. */
  function thing(o) {
    let t;
    if (known(o?.pic)) {
      const n = (v) => Math.min(4000, Math.max(8, Math.round(v))) || 200;
      t = { pic: o.pic, w: n(o.w), h: n(o.h), ...(typeof o.alt === 'string' && o.alt ? { alt: clean(o.alt).slice(0, 2000) } : {}) };
    } else if (known(o?.note)) t = { note: o.note };
    else return null;
    const key = JSON.stringify(t);
    if (!things.has(key)) things.set(key, Object.freeze(t));
    return things.get(key);
  }
  /** Text without anything that can't be shown or written back the same. */
  const clean = (s) => {
    s = String(s);
    if (!/[^\n\t -~\u00a0-\u1fff\u3000-\ud7ff]/.test(s)) return s;
    return s.replace(/\r\n?|[\u2028\u2029\u000b\u000c]/g, '\n').replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u009f\ufffc\ufeff\ufffe\uffff]/g, '')
      .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (c) => (c.length === 2 ? c : '\ufffd'));
  };

  // ---- text with looks ---------------------------------------------------------------------------------------------
  // A run is { t: text, a: look } or { t: OBJECT, a: look, o: thing }. Runs next to each other never look the same.

  const length = (runs) => { let n = 0; for (const r of runs) n += r.t.length; return n; };
  const plain = (runs) => { let s = ''; for (const r of runs) s += r.t; return s; };
  function join(...lists) {
    const out = [];
    for (const runs of lists) for (const r of runs) {
      if (!r.t) continue;
      const last = out[out.length - 1];
      if (last && !last.o && !r.o && last.a === r.a) out[out.length - 1] = { t: last.t + r.t, a: r.a };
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
  const run = (t, a = PLAIN, o) => (o ? { t: OBJECT, a, o } : { t, a });

  const para = (id, a, runs) => ({ id, kind: 'p', a, runs });
  const empty = (a = NORMAL) => para(newId(), a, []);
  const isPara = (b) => b.kind === 'p';

  // ---- reading ---------------------------------------------------------------------------------------------------------

  const bad = (why = 'This document is damaged, and can’t be read.') => new Error(why);
  function readRuns(list) {
    if (!Array.isArray(list)) throw bad();
    return join(list.map((r) => {
      if (typeof r === 'string') return run(clean(r));
      if (Array.isArray(r)) { if (typeof r[0] !== 'string') throw bad(); return run(clean(r[0]), look(r[1])); }
      const o = thing(r);
      if (!o) throw bad();
      return run(OBJECT, look(r.look), o);
    }));
  }
  /** `ids` has every id so far. If somebody made a file with the same one twice, the second gets another. */
  function own(id, ids) {
    if (!known(id)) throw bad();
    let mine = id;
    for (let n = 2; ids.has(mine); n++) mine = derive(id, n);
    ids.add(mine);
    return mine;
  }
  function readBlock(o, ids, inside) {
    if (!o || typeof o !== 'object') throw bad();
    if (o.kind === undefined) return para(own(o.id, ids), shape(o), readRuns(o.text ?? []));
    if (o.kind === 'break' && !inside) return { id: own(o.id, ids), kind: 'break' };
    if (o.kind === 'table' && !inside) {
      const id = own(o.id, ids);
      if (!Array.isArray(o.cols) || !Array.isArray(o.rows) || !o.cols.length || !o.rows.length || o.cols.length > 200) throw bad();
      const some = new Set(), more = new Set();
      const cols = o.cols.map((c) => { if (!Array.isArray(c)) throw bad(); return { id: own(c[0], some), w: Math.min(10000, Math.max(10, Math.round(c[1]))) || 100 }; });
      const rows = o.rows.map((r) => {
        if (!r || !Array.isArray(r.cells) || r.cells.length !== cols.length) throw bad();
        const rid = own(r.id, more);
        return { id: rid, cells: r.cells.map((c) => whole2(readList(c, ids, true), id + rid)) };
      });
      return { id, kind: 'table', cols, rows };
    }
    throw bad();
  }
  function readList(list, ids, inside) {
    if (!Array.isArray(list)) throw bad();
    return list.map((b) => readBlock(b, ids, inside));
  }
  /** There is always a paragraph to write in, also after a table at the end. */
  function whole2(blocks, seed = '') {
    const last = blocks[blocks.length - 1];
    return last && isPara(last) ? blocks : [...blocks, para(derive(seed, last ? last.id : 'first'), NORMAL, [])];
  }

  const PAGE = Object.freeze({ size: 'a4', margins: Object.freeze([25, 25, 25, 25]) });
  function readPage(p) {
    const m = Array.isArray(p?.margins) && p.margins.length === 4 && p.margins.every((x) => typeof x === 'number' && x >= 0 && x <= 120) ? p.margins.map((x) => Math.round(x * 10) / 10) : PAGE.margins;
    return { size: p?.size === 'letter' ? 'letter' : 'a4', ...(p?.wide ? { wide: 1 } : {}), margins: m };
  }
  const three = (l) => [0, 1, 2].map((i) => (typeof l?.[i] === 'string' ? clean(l[i]).replace(/\n/g, ' ').slice(0, 500) : ''));
  const stamp = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const says = (v) => ({ by: clean(v.by ?? '').slice(0, 200), at: stamp(v.at), text: clean(v.text ?? '').slice(0, 100000) });
  function readComment(o) {
    const c = { id: o.comment, ...says(o), quote: clean(o.quote ?? '').slice(0, 1000), replies: [] };
    if (o.done) c.done = 1;
    const ids = new Set();
    for (const r of Array.isArray(o.replies) ? o.replies : []) if (known(r?.id) && !ids.has(r.id)) { ids.add(r.id); c.replies.push({ id: r.id, ...says(r) }); }
    return c;
  }

  const make = (o = {}) => ({ page: PAGE, header: ['', '', ''], footer: ['', '', ''], first: undefined, seen: {}, blocks: [empty()],
    notes: new Map(), comments: new Map(), suggestions: new Map(), pics: new Map(), ...o });

  function read(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (!bytes.length) return make();
    let end = 0;
    while (end < bytes.length && !(bytes[end] === 10 && bytes[end + 1] === 10)) end++;
    if (bytes[0] !== 123 || end >= bytes.length) throw bad(bytes[0] === 123 ? undefined : 'This isn’t a document of Allodial Docs.');
    let lines;
    try { lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end)).split('\n').map((l) => JSON.parse(l)); } catch { throw bad(); }
    const head = lines[0];
    if (!Number.isInteger(head?.aldoc)) throw bad('This isn’t a document of Allodial Docs.');
    if (head.aldoc > VERSION) throw bad('This document was made by a newer version of Allodial Docs.');
    const ids = new Set(), blocks = [], doc = make({ page: readPage(head.page), header: three(head.header), footer: three(head.footer), first: yes(head.first) });
    for (const [k, n] of Object.entries(head.seen || {})) if (known(k) && Number.isSafeInteger(n) && n > 0) doc.seen[k] = n;
    let at = end + 2;
    for (const p of Array.isArray(head.pics) ? head.pics : []) {
      const [id, type, size] = Array.isArray(p) ? p : [];
      if (!known(id) || !Number.isSafeInteger(size) || size < 0 || at + size > bytes.length) throw bad();
      if (PICTURES.includes(type)) doc.pics.set(id, { type, bytes: bytes.slice(at, at + size) });
      at += size;
    }
    for (let i = 1; i < lines.length; i++) {
      const o = lines[i];
      if (known(o?.note)) doc.notes.set(o.note, whole2(readList(o.text, ids, true), o.note));
      else if (known(o?.comment)) doc.comments.set(o.comment, readComment(o));
      else if (known(o?.suggestion)) doc.suggestions.set(o.suggestion, { by: clean(o.by ?? '').slice(0, 200), at: stamp(o.at) });
      else blocks.push(readBlock(o, ids, false));
    }
    doc.blocks = whole2(blocks);
    return doc;
  }

  // ---- writing ------------------------------------------------------------------------------------------------------------

  const bare = (a) => a === PLAIN;
  const writeRun = (r) => (r.o ? (bare(r.a) ? r.o : { ...r.o, look: r.a }) : bare(r.a) ? r.t : [r.t, r.a]);
  function writeBlock(b) {
    if (b.kind === 'break') return { id: b.id, kind: 'break' };
    if (b.kind === 'table') return { id: b.id, kind: 'table', cols: b.cols.map((c) => [c.id, c.w]), rows: b.rows.map((r) => ({ id: r.id, cells: r.cells.map((c) => c.map(writeBlock)) })) };
    return { id: b.id, ...b.a, ...(b.runs.length ? { text: b.runs.map(writeRun) } : {}) };
  }
  const lines = new WeakMap();
  /** A block as its line in the file. Two blocks are the same if their lines are. */
  function lineOf(b) {
    let l = lines.get(b);
    if (l === undefined) lines.set(b, l = JSON.stringify(writeBlock(b)));
    return l;
  }
  const facts = new WeakMap();
  /** What is in a block, remembered: the pictures, footnotes and comments, its text and how many words it has. */
  function factsOf(b) {
    let f = facts.get(b);
    if (f) return f;
    f = { pics: [], notes: [], comments: [], text: '', words: 0 };
    if (b.kind === 'p') {
      for (const r of b.runs) {
        if (r.o?.pic) f.pics.push(r.o.pic);
        if (r.o?.note) f.notes.push(r.o.note);
        if (r.a.comments) for (const c of r.a.comments) if (!f.comments.includes(c)) f.comments.push(c);
      }
      f.text = plain(b.runs).replaceAll(OBJECT, '');
      f.words = countWords(f.text);
    } else if (b.kind === 'table') {
      const parts = [];
      for (const r of b.rows) {
        const cells = [];
        for (const c of r.cells) {
          const one = [];
          for (const p of c) { const g = factsOf(p); f.pics.push(...g.pics); f.notes.push(...g.notes); f.comments.push(...g.comments); f.words += g.words; one.push(g.text); }
          cells.push(one.join('\n'));
        }
        parts.push(cells.join('\t'));
      }
      f.text = parts.join('\n');
    }
    facts.set(b, f);
    return f;
  }
  // Chinese and Japanese have no spaces, so there every letter counts, as in other programs.
  const WORD = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[^\s\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u2013\u2014]*[\p{L}\p{N}][^\s\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u2013\u2014]*/gu;
  const countWords = (s) => (s.match(WORD) || []).length;

  /** Every list of blocks: the text itself and then the footnotes. */
  const stories = (doc) => [doc.blocks, ...doc.notes.values()];
  function used(doc) {
    const pics = new Set(), notes = new Set();
    for (const b of doc.blocks) { const f = factsOf(b); f.pics.forEach((p) => pics.add(p)); f.notes.forEach((n) => notes.add(n)); }
    for (const n of notes) for (const b of doc.notes.get(n) || []) factsOf(b).pics.forEach((p) => pics.add(p));
    return { pics, notes };
  }
  const sorted = (m) => [...(m instanceof Map ? m.keys() : m)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  function write(doc) {
    const { pics, notes } = used(doc), mine = sorted(pics).filter((p) => doc.pics.has(p));
    const seen = {};
    for (const k of sorted(Object.keys(doc.seen))) seen[k] = doc.seen[k];
    const head = { aldoc: VERSION, page: doc.page, ...(doc.header.some(Boolean) ? { header: doc.header } : {}), ...(doc.footer.some(Boolean) ? { footer: doc.footer } : {}),
      ...(doc.first ? { first: 1 } : {}), seen, pics: mine.map((p) => [p, doc.pics.get(p).type, doc.pics.get(p).bytes.length]) };
    const out = [JSON.stringify(head), ...doc.blocks.map(lineOf)];
    for (const n of sorted(notes)) if (doc.notes.has(n)) out.push(`{"note":${JSON.stringify(n)},"text":[${doc.notes.get(n).map(lineOf)}]}`);
    for (const c of sorted(doc.comments)) {
      const { id, by, at, text, quote, done, replies } = doc.comments.get(c);
      out.push(JSON.stringify({ comment: id, by, at, text, quote, ...(done ? { done: 1 } : {}), replies }));
    }
    for (const s of sorted(doc.suggestions)) out.push(JSON.stringify({ suggestion: s, ...doc.suggestions.get(s) }));
    const text = new TextEncoder().encode(out.join('\n') + '\n\n');
    if (!mine.length) return text;
    const all = new Uint8Array(mine.reduce((n, p) => n + doc.pics.get(p).bytes.length, text.length));
    all.set(text);
    let at = text.length;
    for (const p of mine) { all.set(doc.pics.get(p).bytes, at); at += doc.pics.get(p).bytes.length; }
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
    if (b[0] === 0xff && b[1] === 0xd8) {
      let turned = false;
      for (let at = 2; at + 9 < b.length;) {
        if (b[at] !== 0xff) return null;
        const m = b[at + 1], n = v.getUint16(at + 2);
        if (m === 0xe1 && tag(at + 4, 'Exif')) turned = sideways(v, at + 10, Math.min(b.length, at + 2 + n));
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { const h = v.getUint16(at + 5), w = v.getUint16(at + 7); return { type: 'image/jpeg', ...(turned ? { w: h, h: w } : { w, h }) }; }
        at += 2 + n;
      }
    }
    return null;
  }
  /** Phones store a photo lying on its side and write next to it that it is to be turned. */
  function sideways(v, at, end) {
    try {
      const small = v.getUint16(at) === 0x4949, dir = at + v.getUint32(at + 4, small);
      for (let i = 0, n = v.getUint16(dir, small); i < n && dir + 14 + i * 12 <= end; i++) if (v.getUint16(dir + 2 + i * 12, small) === 0x112) return v.getUint16(dir + 10 + i * 12, small) >= 5;
    } catch {}
    return false;
  }

  // ---- for Drive ------------------------------------------------------------------------------------------------------------------

  /** The text of blocks, with a line for each paragraph. */
  const textOf = (doc) => stories(doc).flatMap((l) => l.map((b) => factsOf(b).text)).join('\n');
  function preview(bytes) {
    const doc = read(bytes), all = doc.blocks.filter((b) => factsOf(b).text.trim());
    const cut = (b) => factsOf(b).text.replace(/\s+/g, ' ').trim().slice(0, 240);
    return { title: all.length ? cut(all[0]).slice(0, 120) : '', paras: all.slice(1, 14).map(cut) };
  }

  Docs.format = { VERSION, OBJECT, STYLES, PICTURES, PLAIN, NORMAL, LOOK, PARA, ID, PAGE, newId, derive, look, shape, thing, clean, link, length, plain, join, slice, run, para, empty, isPara,
    make, read, write, whole: whole2, lineOf, factsOf, countWords, stories, used, picture, textOf, bad, known, three };
  Docs.blank = () => write(make());
  Docs.preview = preview;
  Docs.text = (bytes) => textOf(read(bytes));
})();
if (typeof module !== 'undefined') module.exports = Docs;
