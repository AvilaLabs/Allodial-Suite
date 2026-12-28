// The file of a deck, and its shape in memory. docs/SLIDES.md describes it. Nothing here touches the page.
//
// In memory a deck never changes. An edit makes a new one that shares every slide and object it didn't touch. Text is the
// same as in Docs, a list of paragraphs, so its functions for typing and merging are used here too.
'use strict';
var Slides = globalThis.Slides || { ending: 'alslides' };

(() => {
  const inNode = typeof module !== 'undefined', D = inNode ? require('../docs/format.js') : Docs, F = D.format;
  if (inNode) { require('../docs/merge.js'); require('../docs/edit.js'); }
  const VERSION = 1, { newId, derive, known, clean, rest } = F;
  const MOST = { slides: 3000, objects: 3000, paras: 20000, deep: 40 };

  // ---- what is allowed ----------------------------------------------------------------------------------------

  const yes = (v) => (v ? 1 : undefined);
  const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
  const oneOf = (...all) => (v) => (all.includes(v) ? v : undefined);
  const round = (n) => Math.round(n * 100) / 100 || 0;
  const number = (from, to) => (v) => (typeof v === 'number' && v >= from && v <= to ? round(v) : undefined);
  const whole = (from, to) => (v) => (Number.isInteger(v) && v >= from && v <= to ? v : undefined);
  const words = (most) => (v) => (typeof v === 'string' && v ? clean(v).slice(0, most) || undefined : undefined);
  /** A colour of the theme by its name, also a part of it mixed into the background, or a colour of its own. */
  const paint = (v) => (typeof v === 'string' && /^(bg|ink|soft|dim|a[1-6])(~[1-9]0)?$/.test(v) ? v : hex(v));
  /** One colour, `none`, or an angle with two or three colours that run into each other. */
  const fill = (v) => {
    if (v === 'none') return v;
    if (!Array.isArray(v)) return paint(v);
    const l = v.slice(1).map(paint);
    return v.length >= 3 && v.length <= 4 && Number.isFinite(v[0]) && l.every(Boolean) ? [((Math.round(v[0]) % 360) + 360) % 360, ...l] : undefined;
  };
  /** The name of a typeface. It ends up in a style, so nothing but letters, digits and a few signs is taken. */
  const face = (v) => (typeof v === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._&+-]{0,60}$/u.test(v) ? v.trim() : undefined);
  const names = (v) => { const l = Array.isArray(v) ? v.filter(known).slice(0, 12) : []; return l.length ? l : undefined; };
  const numbers = (most, from, to) => (v) => (Array.isArray(v) && v.length && v.length <= most && v.every((n) => typeof n === 'number' && n >= from && n <= to) ? v.map((n) => Math.round(n * 1e5) / 1e5 || 0) : undefined);
  const four = (from, to) => (v) => (Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number' && n >= from && n <= to) ? v.map(round) : undefined);
  /** An outline as letters and numbers, in a box of 1000 by 1000. Only moving, lines and curves. */
  const path = (v) => (typeof v === 'string' && v.length <= 60000 && /^M[-\d. MLCQZ]*$/.test(v) ? v.replace(/\s+/g, ' ').trim() : undefined);
  const tie = (v) => (Array.isArray(v) && v.length === 2 && known(v[0]) && whole(0, 3)(v[1]) !== undefined ? v : undefined);

  // How letters and paragraphs look. The names that Docs has too mean the same. `bold` and `slant` can be 0, against a style that has them.
  const LOOK = { bold: whole(0, 1), slant: whole(0, 1), u: yes, s: yes, up: oneOf('super', 'sub'), mark: hex, link: F.target, face, ink: paint, pt: number(1, 2000) };
  const PARA = { list: oneOf('bullet', 'number'), level: whole(1, 8), start: whole(1, 99999), align: oneOf('left', 'center', 'right', 'justify'), line: number(0.8, 4), above: number(0, 400), below: number(0, 400), sign: words(4) };
  const CELL = { paint: fill, across: oneOf('middle', 'bottom'), of: (v) => (Array.isArray(v) && v.length === 2 && v.every(known) ? v : undefined) };
  const TABLE = { head: yes, lines: oneOf('rows', 'none', 'bands') }, ROW = { tall: number(1, 4000) };
  const KINDS = ['text', 'shape', 'line', 'pic', 'table'];
  const OBJECT = {
    role: oneOf('title', 'subtitle', 'body', 'body2', 'body3', 'body4', 'caption', 'picture', 'picture2', 'number', 'footer', 'date'),
    group: names, name: words(200), alt: words(2000), turn: number(0, 360), flip: oneOf('h', 'v', 'hv'),
    form: (v) => (typeof v === 'string' && /^[a-z][a-z0-9]{0,39}$/i.test(v) ? v : undefined), adj: numbers(8, -400, 400), path,
    fill, clear: whole(0, 100), stroke: (v) => (v === 'none' ? v : paint(v)), thick: number(0, 200), dash: oneOf('dash', 'dot'), shade: yes, see: whole(0, 99),
    across: oneOf('top', 'middle', 'bottom'), pad: four(0, 400), fit: oneOf('grow', 'shrink', 'none'), link: F.target,
    pic: known, crop: F.crop, bend: oneOf('elbow', 'curve'), start: oneOf('arrow', 'dot', 'none'), end: oneOf('arrow', 'dot', 'none'), tie0: tie, tie1: tie, lock: yes,
  };
  const SLIDE = { fill, back: known, skip: yes, trans: oneOf('fade', 'push', 'move'), wait: number(0, 3600), bare: yes };
  const STEP = { on: known, how: oneOf('appear', 'fade', 'move'), from: oneOf('left', 'right', 'top', 'bottom'), out: yes, by: oneOf('para'), start: oneOf('with', 'after') };
  const ROLE = { size: number(1, 2000), sizes: numbers(9, 1, 2000), face, weight: whole(100, 900), i: yes, u: yes, ink: paint, dot: paint, align: PARA.align, across: OBJECT.across, line: PARA.line, track: number(-1, 1), pad: OBJECT.pad, list: PARA.list, above: PARA.above, below: PARA.below, upper: yes };
  const LAYOUT = { kind: oneOf('title', 'section', 'content', 'two', 'picture', 'blank'), name: words(200), fill };

  /** Takes only what the rules allow, in the order of the rules, and what a newer version added after it. */
  function take(from, rules, also) {
    const out = {};
    if (!from || typeof from !== 'object') return out;
    for (const k of Object.keys(rules)) { const v = from[k] == null ? undefined : rules[k](from[k]); if (v !== undefined) out[k] = v; }
    return also ? Object.assign(out, rest(from, { ...rules, ...also })) : out;
  }
  const look = (o) => F.look(take(o, LOOK)), shape = (o) => F.shape(take(o, PARA));
  const cell = (o) => F.cell(take(o, CELL)), table = (o) => F.table(take(o, TABLE)), row = (o) => F.row(take(o, ROW));
  const para = (id, a, runs) => F.para(id, a, runs), run = (t, a = F.PLAIN) => F.run(t, a);
  /** Text from strings, one for each paragraph. */
  const text = (...lines) => (lines.length ? lines : ['']).map((s) => para(newId(), F.NORMAL, s ? [run(clean(s))] : []));
  const box = (v) => { const b = four(-1e5, 1e5)(v); return b ? [b[0], b[1], Math.max(0, b[2]), Math.max(0, b[3])] : null; };

  // ---- reading --------------------------------------------------------------------------------------------------

  const bad = (why = 'This presentation is damaged, and can’t be read.') => new Error(why), newer = 'This presentation was made by a newer version of Allodial Slides.';
  function own(id, ids) {
    if (!known(id)) throw bad();
    let mine = id;
    for (let n = 2; ids.has(mine); n++) mine = derive(id, n);
    ids.add(mine);
    return mine;
  }
  function readRuns(list) {
    if (list === undefined) return [];
    if (!Array.isArray(list)) throw bad();
    return F.join(list.map((r) => {
      if (typeof r === 'string') return run(clean(r));
      if (!Array.isArray(r) || typeof r[0] !== 'string') throw bad();
      return run(clean(r[0]), look(r[1]));
    }));
  }
  function readText(list, ids = new Set(), seed = 'text') {
    if (!Array.isArray(list) || list.length > MOST.paras) throw bad();
    const out = list.map((o) => { if (!o || typeof o !== 'object') throw bad(); return para(own(o.id, ids), shape(o), readRuns(o.text)); });
    return out.length ? out : [para(derive(seed, 'first'), F.NORMAL, [])];
  }
  function readTable(o) {
    if (!o || !Array.isArray(o.cols) || !Array.isArray(o.rows) || !o.cols.length || !o.rows.length || o.cols.length > 200 || o.rows.length > 2000) throw bad();
    const ids = new Set(), some = new Set(), more = new Set();
    const cols = o.cols.map((c) => { if (!Array.isArray(c)) throw bad(); return { id: own(c[0], some), w: Math.min(10000, Math.max(10, Math.round(c[1]))) || 100, a: F.col({}) }; });
    const rows = o.rows.map((r) => {
      if (!r || !Array.isArray(r.cells) || r.cells.length !== cols.length) throw bad();
      const id = own(r.id, more), looks = {};
      if (r.looks && typeof r.looks === 'object') for (const c of cols) if (Object.hasOwn(r.looks, c.id)) { const a = cell(r.looks[c.id]); if (a !== F.BARE) looks[c.id] = a; }
      return { id, a: row(r), looks, cells: r.cells.map((c, i) => readText(c, ids, id + cols[i].id)) };
    });
    return { id: 'table', kind: 'table', a: table(o), cols, rows };
  }
  const OWN = { id: 1, kind: 1, box: 1, text: 1, table: 1, objects: 1, notes: 1, steps: 1 };
  function readObject(o, ids) {
    if (!o || typeof o !== 'object' || typeof o.kind !== 'string') throw bad();
    const id = own(o.id, ids);
    if (!KINDS.includes(o.kind)) { const raw = { ...o }; delete raw.id; delete raw.box; return { id, kind: 'other', box: box(o.box) || [0, 0, 100, 60], a: {}, raw }; }
    return object({ id, kind: o.kind, box: o.box === undefined ? null : box(o.box), a: take(o, OBJECT, OWN), text: o.text, table: o.table });
  }
  /** Puts an object together, so that each kind surely has what it needs. */
  function object({ id = newId(), kind, box: b = null, a = {}, text: t, table: tab }) {
    if (!b && !a.role) b = [0, 0, 100, 60];
    const out = { id, kind, box: b, a: take(a, OBJECT, OWN) };
    if (kind === 'text' || kind === 'shape') out.text = Array.isArray(t) && t[0]?.runs ? t : readText(t || [], undefined, id);
    if (kind === 'table') out.table = tab?.kind === 'table' && tab.cols?.[0]?.id ? tab : readTable(tab);
    return out;
  }
  function readObjects(list) {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.length > MOST.objects) throw bad();
    const ids = new Set();
    return list.map((o) => readObject(o, ids));
  }
  function readSteps(list) {
    const ids = new Set(), out = [];
    for (const s of Array.isArray(list) ? list.slice(0, 5000) : []) if (known(s?.id) && known(s.on)) out.push({ id: own(s.id, ids), a: { how: 'appear', ...take(s, STEP, { id: 1 }) } });
    return out;
  }
  function readSlide(o, ids) {
    return { id: own(o.id, ids), layout: known(o.layout) || 'blank', a: take(o, SLIDE, { ...OWN, layout: 1 }), objects: readObjects(o.objects), notes: readText(o.notes || [], undefined, 'notes'), steps: readSteps(o.steps) };
  }
  function readLayout(o) {
    const roles = {};
    if (o.roles && typeof o.roles === 'object') for (const r of Object.keys(o.roles).sort()) if (OBJECT.role(r)) { const v = o.roles[r]; roles[r] = { ...(box(v?.box) ? { box: box(v.box) } : {}), ...take(v, ROLE) }; }
    return { id: o.layout, a: { kind: 'content', ...take(o, LAYOUT, { layout: 1, roles: 1, objects: 1 }) }, roles, objects: readObjects(o.objects) };
  }
  const PLAIN = Object.freeze({ name: 'plain' });
  function readTheme(o) {
    const out = { name: typeof o?.name === 'string' && /^[a-z]{1,20}$/.test(o.name) ? o.name : 'plain' }, colours = {};
    if (o?.colours && typeof o.colours === 'object') for (const k of ['bg', 'ink', 'soft', 'dim', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6']) if (hex(o.colours[k])) colours[k] = hex(o.colours[k]);
    if (Object.keys(colours).length) out.colours = colours;
    for (const k of ['head', 'body']) if (face(o?.[k])) out[k] = face(o[k]);
    return Object.assign(out, rest(o, { name: 1, colours: 1, head: 1, body: 1 }));
  }
  const HEAD = { alslides: 1, size: 1, theme: 1, numbers: 1, footer: 1, missed: 1, seen: 1, pics: 1 };
  const size = (v) => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && n >= 100 && n <= 5000) ? v.map(round) : [960, 540]);
  /** What an import had to leave out, until somebody has seen it. */
  const left = (l) => { const out = Array.isArray(l) ? l.filter((t) => typeof t === 'string' && t).slice(0, 40).map((t) => t.slice(0, 200)) : []; return out.length ? out : undefined; };
  const make = (o = {}) => ({ size: [960, 540], theme: PLAIN, numbers: undefined, footer: undefined, missed: undefined, seen: {}, more: {}, slides: [], layouts: new Map(), odd: new Map(), pics: new Map(), ...o });

  /** Something nested very deep would make the program run out of room later, so it is turned away before it is read. */
  function deep(s) {
    let n = 0, quoted = false;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (quoted) { if (c === 92) i++; else if (c === 34) quoted = false; } else if (c === 34) quoted = true;
      else if (c === 91 || c === 123) { if (++n > MOST.deep) return true; } else if (c === 93 || c === 125) n--;
    }
    return false;
  }
  function read(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    const not = 'This isn’t a presentation of Allodial Slides.';
    if (!bytes.length) return first();
    if (bytes[0] !== 123) throw bad(not);
    let end = 0;
    while (end < bytes.length && !(bytes[end] === 10 && bytes[end + 1] === 10)) end++;
    if (end >= bytes.length) throw bad();
    let lines;
    try { lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end)).split('\n').map((l) => { if (deep(l)) throw bad(); return JSON.parse(l); }); } catch { throw bad(); }
    const head = lines[0];
    if (!Number.isInteger(head?.alslides)) throw bad(not);
    if (head.alslides > VERSION) throw bad(newer);
    const deck = make({ size: size(head.size), theme: readTheme(head.theme), numbers: yes(head.numbers), footer: words(500)(head.footer), missed: left(head.missed), more: rest(head, HEAD) });
    for (const [k, n] of Object.entries(head.seen || {})) if (known(k) && Number.isSafeInteger(n) && n > 0) deck.seen[k] = n;
    let at = end + 2;
    for (const p of Array.isArray(head.pics) ? head.pics : []) {
      const [id, type, long] = Array.isArray(p) ? p : [];
      if (!known(id) || !Number.isSafeInteger(long) || long < 0 || at + long > bytes.length) throw bad();
      if (F.PICTURES.includes(type)) deck.pics.set(id, { type, bytes: bytes.slice(at, at + long) });
      at += long;
    }
    const ids = new Set();
    if (lines.length > MOST.slides * 2) throw bad('This presentation has too many slides to be opened here.');
    for (const o of lines.slice(1)) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) throw bad();
      if (o.id !== undefined) deck.slides.push(readSlide(o, ids));
      else if (known(o.layout)) deck.layouts.set(o.layout, readLayout(o));
      else { const k = Object.keys(o)[0]; if (/^[a-z][a-z0-9]{0,30}$/i.test(k || '')) deck.odd.set(`${k} ${typeof o[k] === 'string' ? o[k] : ''}`, o); }
    }
    return deck.slides.length ? deck : { ...deck, slides: first().slides };
  }

  // ---- writing ----------------------------------------------------------------------------------------------------

  const made = new WeakMap();
  const kept = (o, f) => { let s = made.get(o); if (s === undefined) made.set(o, s = f(o)); return s; };
  const textLine = (l) => `[${l.map(F.lineOf)}]`, fields = (o) => { const s = JSON.stringify(o); return s === '{}' ? '' : ',' + s.slice(1, -1); };
  /** Whether text is only one empty paragraph that looks like nothing. */
  const hollow = (l) => l.length === 1 && !l[0].runs.length && l[0].a === F.NORMAL;
  /** An object as it stands in the file. Two are the same if these are. */
  const objectLine = (o) => kept(o, () => {
    if (o.kind === 'other') return JSON.stringify({ id: o.id, ...o.raw, box: o.box });
    return `{"id":${JSON.stringify(o.id)},"kind":"${o.kind}"${o.box ? `,"box":${JSON.stringify(o.box)}` : ''}${fields(o.a)}${o.text ? `,"text":${textLine(o.text)}` : ''}${o.table ? `,"table":${F.lineOf(o.table)}` : ''}}`;
  });
  const slideLine = (s) => kept(s, () => `{"id":${JSON.stringify(s.id)},"layout":"${s.layout}"${fields(s.a)},"objects":[${s.objects.map(objectLine)}]${hollow(s.notes) && s.notes[0].id === derive('notes', 'first') ? '' : `,"notes":${textLine(s.notes)}`}${s.steps.length ? `,"steps":${JSON.stringify(s.steps.map((t) => ({ id: t.id, ...t.a })))}` : ''}}`);
  const layoutLine = (l) => kept(l, () => `{"layout":"${l.id}"${fields(l.a)},"roles":${JSON.stringify(l.roles)},"objects":[${l.objects.map(objectLine)}]}`);
  const sorted = (l) => [...l].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const same = (a, b) => a === b || (!!a && !!b && objectLine(a) === objectLine(b)), sameSlide = (a, b) => a === b || (!!a && !!b && slideLine(a) === slideLine(b));
  /** The pictures and layouts that are used. The rest isn't written down. */
  function used(deck) {
    const pics = new Set(), layouts = new Set(), see = (l) => { for (const o of l) if (o.a.pic) pics.add(o.a.pic); };
    for (const s of deck.slides) { see(s.objects); if (s.a.back) pics.add(s.a.back); if (deck.layouts.has(s.layout)) layouts.add(s.layout); }
    for (const l of layouts) see(deck.layouts.get(l).objects);
    return { pics: sorted(pics).filter((p) => deck.pics.has(p)), layouts: sorted(layouts) };
  }
  function write(deck) {
    const { pics, layouts } = used(deck), seen = {};
    for (const k of sorted(Object.keys(deck.seen))) seen[k] = deck.seen[k];
    const head = { alslides: VERSION, size: deck.size, theme: deck.theme, ...(deck.numbers ? { numbers: 1 } : {}), ...(deck.footer ? { footer: deck.footer } : {}), ...(deck.missed ? { missed: deck.missed } : {}), ...rest(deck.more, HEAD), seen, pics: pics.map((p) => [p, deck.pics.get(p).type, deck.pics.get(p).bytes.length]) };
    const lines = [JSON.stringify(head), ...layouts.map((l) => layoutLine(deck.layouts.get(l))), ...deck.slides.map(slideLine), ...sorted(deck.odd.keys()).map((k) => JSON.stringify(deck.odd.get(k)))];
    const start = new TextEncoder().encode(lines.join('\n') + '\n\n');
    if (!pics.length) return start;
    const all = new Uint8Array(pics.reduce((n, p) => n + deck.pics.get(p).bytes.length, start.length));
    all.set(start);
    let at = start.length;
    for (const p of pics) { all.set(deck.pics.get(p).bytes, at); at += deck.pics.get(p).bytes.length; }
    return all;
  }

  // ---- for Drive ----------------------------------------------------------------------------------------------------

  /** A new deck has a title slide. Everybody's first one is the same, so two of them can be merged. */
  function first() {
    const hold = (role) => object({ id: role, kind: 'text', a: { role } });
    return make({ slides: [{ id: 'first', layout: 'title', a: {}, objects: [hold('title'), hold('subtitle')], notes: readText([], undefined, 'notes'), steps: [] }] });
  }
  const plain = (l) => l.map((p) => F.plain(p.runs)).join('\n');
  /** All words of an object. */
  function wordsOf(o) {
    if (o.text) return plain(o.text);
    if (o.table) return o.table.rows.map((r) => r.cells.map(plain).join('\t')).join('\n');
    return '';
  }
  const titleOf = (s) => { const t = s.objects.find((o) => o.a.role === 'title' && wordsOf(o).trim()) || s.objects.find((o) => o.text && wordsOf(o).trim()); return t ? wordsOf(t).replace(/\s+/g, ' ').trim() : ''; };
  function preview(bytes) {
    const deck = read(bytes), one = deck.slides[0], cut = (s, n) => s.replace(/\s+/g, ' ').trim().slice(0, n), title = cut(titleOf(one), 120);
    const more = one.objects.map((o) => cut(wordsOf(o), 240)).filter((s) => s && s !== title), next = deck.slides.slice(1, 14).map((s) => cut(titleOf(s), 120)).filter(Boolean);
    return { title: title || next[0] || '', paras: [...more, ...(title ? next : next.slice(1))].slice(0, 13) };
  }
  const textOf = (bytes) => read(bytes).slides.map((s) => [...s.objects.flatMap((o) => [wordsOf(o), o.a.alt || '']), plain(s.notes)].filter(Boolean).join('\n')).join('\n');

  Slides.format = { VERSION, KINDS, LOOK, PARA, OBJECT, SLIDE, STEP, ROLE, LAYOUT, TABLE, CELL, ROW, OWN, HEAD, MOST, newId, derive, known, clean, rest, round, hex, paint, fill, face, path, take, look, shape, cell, table, row, para, run, text, box, object, readText, readTable, readTheme, readSteps, size,
    make, read, write, first, objectLine, slideLine, layoutLine, same, sameSlide, sorted, used, plain, hollow, wordsOf, titleOf, bad, docs: F, edit: D.edit };
  Slides.blank = () => write(first());
  Slides.preview = preview;
  Slides.text = textOf;
})();
if (typeof module !== 'undefined') module.exports = Slides;
