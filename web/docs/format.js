// The file of a document, and its shape in memory. docs/DOCS.md describes it. Nothing here touches the page.
//
// In memory a document never changes. An edit makes a new one that shares every paragraph it didn't touch, so an old
// version costs almost nothing to keep, and `===` tells whether something is still the same.
'use strict';
var Docs = globalThis.Docs || { ending: 'aldoc' };

(() => {
  // A file says 1 as long as it has nothing that the first version didn't know. That one leaves out what it doesn't know, so
  // anything newer has to say 2, and then it isn't opened there instead of being damaged. From 2 on, what isn't known is kept.
  const VERSION = 2;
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
  /** An address, or a place in the document itself, as # and the id of a paragraph. */
  const target = (v) => (typeof v === 'string' && v[0] === '#' && ID.test(v.slice(1)) ? v : link(v));
  function points(v) { return typeof v === 'number' && v >= 4 && v <= 200 ? Math.round(v * 2) / 2 : undefined; }
  function apart(v) { return typeof v === 'number' && v >= 0.8 && v <= 4 ? Math.round(v * 100) / 100 : undefined; }
  const some = (v) => { const l = Array.isArray(v) ? [...new Set(v.filter(known))].sort() : []; return l.length ? l : undefined; };

  // How letters look. The order is the one they are written in, so the same look always gives the same bytes.
  const LOOK = {
    b: yes, i: yes, u: yes, s: yes, code: yes, up: oneOf('super', 'sub'),
    size: points, color: colour, mark: colour, link: target, comments: some, added: known, removed: known,
    font: oneOf('serif', 'mono'), changed: known, was: (v) => before(v, LOOK),
  };
  const STYLES = ['title', 'subtitle', 'h1', 'h2', 'h3', 'h4', 'quote', 'code', 'caption'];
  const PARA = {
    style: oneOf(...STYLES), list: oneOf('bullet', 'number', 'check'), done: yes, level: whole(1, 8), start: whole(1, 99999),
    align: oneOf('center', 'right', 'justify', 'left'), line: apart, added: known, removed: known, changed: known, was: (v) => before(v, PARA),
  };
  // What a style can be given for the whole document. 0 turns off what the style has by itself.
  const STYLE = { font: oneOf('sans', 'serif', 'mono'), size: points, color: colour, b: whole(0, 1), i: whole(0, 1), u: whole(0, 1), align: oneOf('left', 'center', 'right', 'justify'), line: apart, above: whole(0, 120), below: whole(0, 120) };
  // Blocks that aren't text: a page break, a line across, and a table of contents. And what tables, rows, columns and cells can have.
  const KINDS = { break: {}, rule: {}, toc: { levels: whole(1, 4) } }, SUGGESTED = { added: known, removed: known };
  const TABLE = { head: yes, lines: oneOf('rows', 'none', 'bands'), ...SUGGESTED }, ROW = { ...SUGGESTED }, COL = {};
  // `of` says that a cell is part of a larger one, by the row and the column where that one begins.
  const CELL = { fill: colour, across: oneOf('middle', 'bottom'), of: (v) => (Array.isArray(v) && v.length === 2 && v.every(known) ? v : undefined) };

  // What a newer version wrote and this one doesn't know. It isn't shown and never becomes a part of the page, but it stays in the file.
  const EXTRA = /^[a-z][a-z0-9]{0,30}$/i;
  function rest(from, names) {
    const out = {};
    if (from) for (const n of Object.keys(from).sort()) if (!(n in names) && EXTRA.test(n) && from[n] !== undefined && from[n] !== null) out[n] = from[n];
    return out;
  }
  const equal = (p, q) => p === q || (typeof p === 'object' && typeof q === 'object' && JSON.stringify(p) === JSON.stringify(q));
  /** The same looks are the same object, so comparing them is one step. */
  function keeper(rules) {
    const all = new Map(), names = Object.keys(rules);
    return (from) => {
      const o = {};
      if (from) {
        for (const n of names) { const v = from[n] == null ? undefined : rules[n](from[n]); if (v !== undefined) o[n] = v; }
        for (const n of Object.keys(from)) if (!(n in rules)) { Object.assign(o, rest(from, rules)); break; }
      }
      const key = JSON.stringify(o);
      if (!all.has(key)) all.set(key, Object.freeze(o));
      return all.get(key);
    };
  }
  const look = keeper(LOOK), shape = keeper(PARA), PLAIN = look({}), NORMAL = shape({}), table = keeper(TABLE), row = keeper(ROW), col = keeper(COL), cell = keeper(CELL), styled = keeper(STYLE), BARE = cell({});
  const kinds = Object.fromEntries(Object.entries(KINDS).map(([k, r]) => [k, keeper(r)]));
  /** How something looked before a suggested change. */
  function before(v, rules) { const o = {}; if (v && typeof v === 'object') for (const n of Object.keys(rules)) if (!['was', 'changed', 'added', 'removed', 'comments'].includes(n) && v[n] != null) { const x = rules[n](v[n]); if (x !== undefined) o[n] = x; } return o; }
  const things = new Map();
  const PIC = { pic: 1, w: 1, h: 1, alt: 1, side: 1, crop: 1, look: 1 };
  /** How much of a picture is cut off at the top, right, bottom and left, as parts of the whole. */
  function crop(v) {
    if (!Array.isArray(v) || v.length !== 4 || !v.every((x) => typeof x === 'number' && x >= 0 && x < 1)) return undefined;
    v = v.map((x) => Math.round(x * 1000) / 1000);
    return v.some(Boolean) && v[0] + v[2] <= 0.95 && v[1] + v[3] <= 0.95 ? v : undefined;
  }
  /** A picture, a footnote or an equation in the text, or something that a newer version put there. */
  function thing(o) {
    let t;
    if (known(o?.pic)) {
      const n = (v) => Math.min(4000, Math.max(8, Math.round(v))) || 200, cut = crop(o.crop);
      t = { pic: o.pic, w: n(o.w), h: n(o.h), ...(typeof o.alt === 'string' && o.alt ? { alt: clean(o.alt).slice(0, 2000) } : {}), ...(/^(left|right)$/.test(o.side) ? { side: o.side } : {}), ...(cut ? { crop: cut } : {}), ...rest(o, PIC) };
    } else if (known(o?.note)) t = { note: o.note, ...rest(o, { note: 1, look: 1 }) };
    else if (typeof o?.eq === 'string') t = { eq: clean(o.eq).replace(/\s+/g, ' ').trim().slice(0, 4000), ...rest(o, { eq: 1, look: 1 }) };
    else { t = o && typeof o === 'object' ? rest(o, { look: 1 }) : {}; if (!Object.keys(t).length) return null; }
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
  /** A page break, a line across or a table of contents. */
  const mark = (kind, a, id = newId()) => ({ id, kind, a: kinds[kind](a) });

  // ---- reading ---------------------------------------------------------------------------------------------------------

  const bad = (why = 'This document is damaged, and can’t be read.') => new Error(why), newer = 'This document was made by a newer version of Allodial Docs.';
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
  const PARTS = { id: 1, text: 1, kind: 1, cols: 1, rows: 1, cells: 1, looks: 1 };
  const less = (o, names) => { const out = {}; for (const k of Object.keys(o)) if (!(k in names)) out[k] = o[k]; return out; };
  function readBlock(o, ids, inside) {
    if (!o || typeof o !== 'object') throw bad();
    if (o.kind === undefined) return para(own(o.id, ids), shape(less(o, PARTS)), readRuns(o.text ?? []));
    if (inside) throw bad(newer);
    if (Object.hasOwn(KINDS, o.kind)) return mark(o.kind, less(o, PARTS), own(o.id, ids));
    if (o.kind === 'table') {
      const id = own(o.id, ids);
      if (!Array.isArray(o.cols) || !Array.isArray(o.rows) || !o.cols.length || !o.rows.length || o.cols.length > 200) throw bad();
      const some = new Set(), more = new Set();
      const cols = o.cols.map((c) => { if (!Array.isArray(c)) throw bad(); return { id: own(c[0], some), w: Math.min(10000, Math.max(10, Math.round(c[1]))) || 100, a: col(c[2]) }; });
      const rows = o.rows.map((r) => {
        if (!r || !Array.isArray(r.cells) || r.cells.length !== cols.length) throw bad();
        const rid = own(r.id, more);
        const looks = {};
        if (r.looks && typeof r.looks === 'object') for (const c of cols) { const a = Object.hasOwn(r.looks, c.id) ? cell(r.looks[c.id]) : BARE; if (a !== BARE) looks[c.id] = a; }
        return { id: rid, a: row(less(r, PARTS)), looks, cells: r.cells.map((c) => whole2(readList(c, ids, true), id + rid)) };
      });
      return { id, kind: 'table', a: table(less(o, PARTS)), cols, rows };
    }
    // A kind that a newer version has. It is shown as a box, and stays what it is.
    if (typeof o.kind === 'string' && known(o.id)) return { id: own(o.id, ids), kind: 'other', raw: less(o, { id: 1 }) };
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
    return { size: p?.size === 'letter' ? 'letter' : 'a4', ...(p?.wide ? { wide: 1 } : {}), margins: m, ...(whole(2, 3)(p?.columns) ? { columns: p.columns } : {}), ...rest(p, { size: 1, wide: 1, margins: 1, columns: 1 }) };
  }
  const three = (l) => [0, 1, 2].map((i) => (typeof l?.[i] === 'string' ? clean(l[i]).replace(/\n/g, ' ').slice(0, 500) : ''));
  const stamp = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const says = (v) => ({ by: clean(v.by ?? '').slice(0, 200), at: stamp(v.at), text: clean(v.text ?? '').slice(0, 100000) });
  const SAID = { id: 1, comment: 1, by: 1, at: 1, text: 1, quote: 1, done: 1, replies: 1 };
  function readComment(o) {
    const c = { id: o.comment, ...says(o), quote: clean(o.quote ?? '').slice(0, 1000), replies: [], ...rest(o, SAID) };
    if (o.done) c.done = 1;
    const ids = new Set();
    for (const r of Array.isArray(o.replies) ? o.replies : []) if (known(r?.id) && !ids.has(r.id)) { ids.add(r.id); c.replies.push({ id: r.id, ...says(r), ...rest(r, SAID) }); }
    return c;
  }

  // A card is a note of whoever writes, pinned beside a paragraph or over it. `x` counts from the left edge of the text, or from its right
  // edge if `edge` says so, and `y` from the top of the paragraph, so a card stays with its words when anything around them changes.
  // A line in its drawing is the ink, how thick it is, where it starts and how far each point is from the one before, in quarters of a pixel.
  const CARD = { card: 1, id: 1, at: 1, x: 1, y: 1, edge: 1, w: 1, h: 1, color: 1, text: 1, fold: 1, clear: 1, strokes: 1 }, TINTS = ['yellow', 'green', 'blue', 'pink', 'grey'];
  const STROKE = /^[a-z]{1,12} \d{1,3}(?: -?\d{1,5} -?\d{1,5})+$/, STROKES = 5000;
  function card(o) {
    const n = (v, from, to, or) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(to, Math.max(from, Math.round(v))) : or), h = n(o.h, 40, 4000), all = (Array.isArray(o.strokes) ? o.strokes : []).filter((s) => typeof s === 'string' && s.length < 40000 && STROKE.test(s));
    return Object.freeze({ id: o.id ?? o.card, at: known(o.at) || '', x: n(o.x, -5000, 5000, 24), y: n(o.y, -5000, 5000, 0), ...(o.edge === 'end' ? { edge: 'end' } : {}), w: n(o.w, 120, 3000, 220), ...(h ? { h } : {}),
      color: typeof o.color === 'string' && /^[a-z]{1,12}$/.test(o.color) ? o.color : 'yellow', text: clean(o.text ?? '').slice(0, 100000), ...(o.fold ? { fold: 1 } : {}), ...(o.clear ? { clear: 1 } : {}), ...(all.length ? { strokes: [...new Set(all)].slice(0, STROKES) } : {}), ...rest(o, CARD) });
  }

  /** The styles that were changed for the whole document: { h1: { size: 18 } }. `normal` is the text without one. */
  function readStyles(o) {
    const out = {};
    if (o && typeof o === 'object') for (const n of ['normal', ...STYLES]) if (o[n] && typeof o[n] === 'object') { const a = styled(o[n]); if (Object.keys(a).length) out[n] = a; }
    return Object.keys(out).length ? out : NONE;
  }
  const NONE = Object.freeze({});

  // `more` is what a newer version put in the first line, and `odd` has whole lines of it.
  const make = (o = {}) => ({ page: PAGE, header: ['', '', ''], footer: ['', '', ''], first: undefined, styles: NONE, goal: undefined, more: NONE, odd: new Map(), seen: {}, blocks: [empty()],
    notes: new Map(), comments: new Map(), suggestions: new Map(), cards: new Map(), pics: new Map(), ...o });
  const HEAD = { aldoc: 1, page: 1, header: 1, footer: 1, first: 1, styles: 1, goal: 1, seen: 1, pics: 1 };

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
    if (head.aldoc > VERSION) throw bad(newer);
    const ids = new Set(), blocks = [], doc = make({ page: readPage(head.page), header: three(head.header), footer: three(head.footer), first: yes(head.first), styles: readStyles(head.styles), goal: whole(1, 9999999)(head.goal), more: rest(head, HEAD) });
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
      else if (known(o?.suggestion)) doc.suggestions.set(o.suggestion, { by: clean(o.by ?? '').slice(0, 200), at: stamp(o.at), ...rest(o, { by: 1, at: 1, suggestion: 1 }) });
      else if (known(o?.card)) doc.cards.set(o.card, card({ ...o, id: o.card }));
      else if (o && typeof o === 'object' && o.id === undefined && o.kind === undefined && !Array.isArray(o) && EXTRA.test(Object.keys(o)[0])) { const k = Object.keys(o)[0]; doc.odd.set(typeof o[k] === 'string' ? `${k} ${o[k]}` : k, o); }
      else blocks.push(readBlock(o, ids, false));
    }
    doc.blocks = whole2(blocks);
    return doc;
  }

  // ---- writing ------------------------------------------------------------------------------------------------------------

  const bare = (a) => a === PLAIN;
  const writeRun = (r) => (r.o ? (bare(r.a) ? r.o : { ...r.o, look: r.a }) : bare(r.a) ? r.t : [r.t, r.a]);
  function writeBlock(b) {
    if (b.kind === 'other') return { id: b.id, ...b.raw };
    if (b.kind === 'table') return { id: b.id, kind: 'table', ...b.a, cols: b.cols.map((c) => (c.a && Object.keys(c.a).length ? [c.id, c.w, c.a] : [c.id, c.w])), rows: b.rows.map((r) => { const looks = {}; let some = false; if (r.looks) for (const c of b.cols) if (r.looks[c.id] && r.looks[c.id] !== BARE) { looks[c.id] = r.looks[c.id]; some = true; } return { id: r.id, ...r.a, ...(some ? { looks } : {}), cells: r.cells.map((c) => c.map(writeBlock)) }; }) };
    if (b.kind !== 'p') return { id: b.id, kind: b.kind, ...b.a };
    return { id: b.id, ...b.a, ...(b.runs.length ? { text: b.runs.map(writeRun) } : {}) };
  }
  const lines = new WeakMap();
  /** A block as its line in the file. Two blocks are the same if their lines are. */
  function lineOf(b) {
    let l = lines.get(b);
    if (l === undefined) lines.set(b, l = JSON.stringify(writeBlock(b)));
    return l;
  }
  // What the first version knows. A block with anything else in it makes the file one of version 2.
  const OLD = { look: new Set(['b', 'i', 'u', 's', 'code', 'up', 'size', 'color', 'mark', 'link', 'comments', 'added', 'removed']), para: new Set(['style', 'list', 'done', 'level', 'start', 'align', 'line']), thing: new Set(['pic', 'w', 'h', 'alt', 'note']) };
  const within = (o, names) => { for (const k in o) if (!names.has(k)) return false; return true; };
  const olds = new WeakMap(), lookOld = (a) => within(a, OLD.look) && !(a.link && a.link[0] === '#');
  function isOld(b) {
    if (olds.has(b)) return olds.get(b);
    const bareOf = (a) => !a || !Object.keys(a).length;
    const is = b.kind === 'p' ? within(b.a, OLD.para) && b.a.style !== 'caption' && b.a.align !== 'left' && b.runs.every((r) => lookOld(r.a) && (!r.o || within(r.o, OLD.thing)))
      : b.kind === 'break' ? bareOf(b.a) : b.kind === 'table' ? bareOf(b.a) && b.cols.every((c) => bareOf(c.a)) && b.rows.every((r) => bareOf(r.a) && (!r.looks || b.cols.every((c) => bareOf(r.looks[c.id]))) && r.cells.every((l) => l.every(isOld))) : false;
    olds.set(b, is);
    return is;
  }
  const facts = new WeakMap();
  /** What is in a block, remembered: the pictures, footnotes and comments, its text and how many words it has. */
  function factsOf(b) {
    let f = facts.get(b);
    if (f) return f;
    f = { pics: [], notes: [], comments: [], edits: [], text: '', words: 0 };
    const edit = (a) => { if (a) for (const k of ['added', 'removed', 'changed']) if (a[k] && !f.edits.includes(a[k])) f.edits.push(a[k]); };
    edit(b.a);
    if (b.kind === 'p') {
      for (const r of b.runs) {
        if (r.o?.pic) f.pics.push(r.o.pic);
        if (r.o?.note) f.notes.push(r.o.note);
        edit(r.a);
        if (r.a.comments) for (const c of r.a.comments) if (!f.comments.includes(c)) f.comments.push(c);
      }
      f.text = plain(b.runs).replaceAll(OBJECT, '');
      f.words = countWords(f.text);
    } else if (b.kind === 'table') {
      const parts = [];
      for (const r of b.rows) {
        const cells = [];
        edit(r.a);
        for (const c of r.cells) {
          const one = [];
          for (const p of c) { const g = factsOf(p); f.pics.push(...g.pics); f.notes.push(...g.notes); f.comments.push(...g.comments); for (const x of g.edits) if (!f.edits.includes(x)) f.edits.push(x); f.words += g.words; one.push(g.text); }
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
    const lists = [doc.blocks, ...[...notes].filter((n) => doc.notes.has(n)).map((n) => doc.notes.get(n))], edits = new Set();
    for (const l of lists) for (const b of l) for (const x of factsOf(b).edits) edits.add(x);
    const all1 = Object.keys(doc.page).every((k) => /^(size|wide|margins)$/.test(k)) && doc.styles === NONE && !doc.goal && !Object.keys(doc.more).length && !doc.odd.size && !doc.cards.size && lists.every((l) => l.every(isOld))
      && [...doc.comments.values()].every((c) => !Object.keys(rest(c, SAID)).length && c.replies.every((r) => !Object.keys(rest(r, SAID)).length));
    const head = { aldoc: all1 ? 1 : 2, page: doc.page, ...(doc.header.some(Boolean) ? { header: doc.header } : {}), ...(doc.footer.some(Boolean) ? { footer: doc.footer } : {}),
      ...(doc.first ? { first: 1 } : {}), ...(doc.styles === NONE ? {} : { styles: doc.styles }), ...(doc.goal ? { goal: doc.goal } : {}), ...rest(doc.more, HEAD), seen, pics: mine.map((p) => [p, doc.pics.get(p).type, doc.pics.get(p).bytes.length]) };
    const out = [JSON.stringify(head), ...doc.blocks.map(lineOf)];
    for (const n of sorted(notes)) if (doc.notes.has(n)) out.push(`{"note":${JSON.stringify(n)},"text":[${doc.notes.get(n).map(lineOf)}]}`);
    for (const c of sorted(doc.comments)) {
      const one = doc.comments.get(c), { id, by, at, text, quote, done, replies } = one;
      out.push(JSON.stringify({ comment: id, by, at, text, quote, ...(done ? { done: 1 } : {}), replies, ...rest(one, SAID) }));
    }
    for (const s of sorted(doc.suggestions)) if (edits.has(s)) out.push(JSON.stringify({ suggestion: s, ...doc.suggestions.get(s) }));
    for (const k of sorted(doc.cards)) { const { id, ...c } = doc.cards.get(k); out.push(JSON.stringify({ card: id, ...c })); }
    for (const k of sorted(doc.odd)) out.push(JSON.stringify(doc.odd.get(k)));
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

  Docs.format = { VERSION, OBJECT, STYLES, PICTURES, PLAIN, NORMAL, LOOK, PARA, ID, PAGE, newId, derive, look, shape, thing, clean, link, target, equal, rest, table, row, col, cell, styled, kinds, mark, crop, readStyles, NONE, BARE, page: readPage, KINDS, SAID, HEAD, CARD, TINTS, STROKES, card, STYLE, isOld, length, plain, join, slice, run, para, empty, isPara,
    make, read, write, whole: whole2, lineOf, factsOf, countWords, stories, used, picture, textOf, bad, known, three };
  Docs.blank = () => write(make());
  Docs.preview = preview;
  Docs.text = (bytes) => textOf(read(bytes));
})();
if (typeof module !== 'undefined') module.exports = Docs;
