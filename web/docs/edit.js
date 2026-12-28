// Every change that can be made to a document. Each takes a document with a selection and gives new ones, and never changes the
// old ones. Nothing here touches the page.
//
// A place is { id, at }: a paragraph and how many letters are before it. A selection is { a, h }, from where it was started to
// where the cursor is.
'use strict';
(() => {
  const D = typeof module !== 'undefined' ? require('./format.js') : Docs, F = D.format;
  const { para, isPara, slice, join, length, run, look, shape, newId, NORMAL, PLAIN, OBJECT } = F;

  // ---- finding things ----------------------------------------------------------------------------------------------

  const regions = new WeakMap(), hollow = (l) => l.every((p) => isPara(p) && !p.runs.length);
  /**
   * Which cells of a table are one. A cell that is part of another names it, so rows and columns that somebody else puts in or
   * moves can't shift it. If the parts don't make a full box any more, or somebody wrote in one that is covered, all of them are
   * shown by themselves and nothing is hidden. Gives null, or { at: [r][c] → { down, across } or 0 if it's covered, tied: [r] }.
   */
  function regionsOf(t) {
    if (regions.has(t)) return regions.get(t);
    let out = null;
    const parts = new Map(), R = new Map(t.rows.map((r, i) => [r.id, i])), C = new Map(t.cols.map((c, i) => [c.id, i]));
    t.rows.forEach((row, r) => { if (row.looks) t.cols.forEach((c, k) => { const of = row.looks[c.id]?.of; if (!of || !R.has(of[0]) || !C.has(of[1])) return; const key = R.get(of[0]) * 1000 + C.get(of[1]); if (!parts.has(key)) parts.set(key, []); parts.get(key).push([r, k]); }); });
    if (parts.size) {
      const at = t.rows.map((r) => t.cols.map(() => null)), tied = t.rows.map(() => false);
      for (const [key, list] of [...parts].sort((a, b) => a[0] - b[0])) {
        const r0 = Math.floor(key / 1000), c0 = key % 1000, r1 = Math.max(r0, ...list.map((p) => p[0])), c1 = Math.max(c0, ...list.map((p) => p[1]));
        let good = t.rows[r0].looks?.[t.cols[c0].id]?.of === undefined && list.every(([r, c]) => r >= r0 && c >= c0) && (r1 > r0 || c1 > c0);
        for (let r = r0; r <= r1 && good; r++) for (let c = c0; c <= c1 && good; c++) if (r !== r0 || c !== c0) { const of = t.rows[r].looks?.[t.cols[c].id]?.of; good = at[r][c] === null && !parts.has(r * 1000 + c) && hollow(t.rows[r].cells[c]) && (!of || (of[0] === t.rows[r0].id && of[1] === t.cols[c0].id)); }
        if (!good || at[r0][c0] !== null) continue;
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) at[r][c] = 0;
        at[r0][c0] = { down: r1 - r0 + 1, across: c1 - c0 + 1 };
        for (let r = r0 + 1; r <= r1; r++) tied[r] = true;
        out = { at, tied };
      }
    }
    regions.set(t, out);
    return out;
  }
  /** Whether a cell is hidden under a larger one. */
  const covered = (t, r, c) => regionsOf(t)?.at[r][c] === 0;

  const maps = new WeakMap();
  /** Every paragraph in reading order, and where it is: { story: '' or a footnote, i: block, r, c, j: in a table, n: number }. */
  function places(doc) {
    let m = maps.get(doc);
    if (m) return m;
    m = { all: [], by: new Map() };
    const add = (p) => { p.n = m.all.length; m.all.push(p); m.by.set(p.id, p); };
    const story = (list, story) => list.forEach((b, i) => {
      if (b.kind === 'p') add({ id: b.id, story, i });
      else if (b.kind === 'table') b.rows.forEach((row, r) => row.cells.forEach((l, c) => !covered(b, r, c) && l.forEach((p, j) => add({ id: p.id, story, i, r, c, j }))));
    });
    story(doc.blocks, '');
    for (const n of noteOrder(doc)) if (doc.notes.has(n)) story(doc.notes.get(n), n);
    maps.set(doc, m);
    return m;
  }
  const placeOf = (doc, id) => places(doc).by.get(id);
  const storyOf = (doc, p) => (p.story ? doc.notes.get(p.story) : doc.blocks);
  const listOf = (doc, p) => (p.r === undefined ? storyOf(doc, p) : storyOf(doc, p)[p.i].rows[p.r].cells[p.c]);
  const own = (p) => (p.r === undefined ? p.i : p.j); // its number in that list
  const blockAt = (doc, p) => listOf(doc, p)[own(p)];
  const get = (doc, id) => { const p = placeOf(doc, id); return p ? blockAt(doc, p) : null; };
  const swap = (list, i, n, ...put) => [...list.slice(0, i), ...put, ...list.slice(i + n)];
  function setList(doc, p, list) {
    if (p.r !== undefined) {
      const all = storyOf(doc, p), t = all[p.i];
      const table = { ...t, rows: t.rows.map((row, r) => (r !== p.r ? row : { ...row, cells: row.cells.map((c, k) => (k !== p.c ? c : F.whole(list, t.id + row.id))) })) };
      list = swap(all, p.i, 1, table);
    } else list = F.whole(list, p.story || 'text');
    return p.story ? { ...doc, notes: new Map(doc.notes).set(p.story, list) } : { ...doc, blocks: list };
  }
  /** One paragraph instead of another. The map stays the same, so typing in a long document doesn't make it again. */
  function setPara(doc, p, b) {
    const next = setList(doc, p, swap(listOf(doc, p), own(p), 1, b)), notes = F.factsOf(b).notes;
    if (b.id === p.id && !notes.length && !F.factsOf(blockAt(doc, p)).notes.length) maps.set(next, places(doc));
    return next;
  }
  /** Footnotes in the order they are met. */
  function noteOrder(doc) {
    const out = new Set();
    for (const b of doc.blocks) for (const n of F.factsOf(b).notes) out.add(n);
    return [...out];
  }

  const at = (id, n = 0) => ({ id, at: n });
  const caret = (id, n = 0) => { const p = at(id, n); return { a: p, h: p }; };
  const shut = (sel) => sel.a.id === sel.h.id && sel.a.at === sel.h.at;
  const start = (doc) => caret(places(doc).all[0].id);
  /** A selection that is surely in the document. */
  function inside(doc, sel) {
    const fix = (p) => { const q = placeOf(doc, p.id); return q ? at(p.id, Math.max(0, Math.min(p.at, length(blockAt(doc, q).runs)))) : null; };
    const a = fix(sel.a), h = fix(sel.h);
    return a || h ? { a: a || h, h: h || a } : start(doc);
  }
  const before = (doc, p, q) => { const [x, y] = [placeOf(doc, p.id).n, placeOf(doc, q.id).n]; return x < y || (x === y && p.at <= q.at); };
  const ordered = (doc, sel) => (before(doc, sel.a, sel.h) ? [sel.a, sel.h] : [sel.h, sel.a]);

  /**
   * What a selection covers. Either { list place, i0, at0, i1, at1 }, where a missing `at` means the whole block, or cells of one
   * table as { table, r0, r1, c0, c1 }.
   */
  function span(doc, sel) {
    let [from, to] = ordered(doc, sel), p = placeOf(doc, from.id), q = placeOf(doc, to.id);
    if (p.story !== q.story) { // the text and a footnote can't be selected together
      const keep = placeOf(doc, sel.a.id), all = places(doc).all.filter((x) => x.story === keep.story);
      if (keep === p) { q = all[all.length - 1]; to = at(q.id, length(blockAt(doc, q).runs)); } else { p = all[0]; from = at(p.id); }
    }
    const same = p.i === q.i && p.r === q.r && p.c === q.c;
    if (p.r === undefined && q.r === undefined ? true : same) return { p, q, from, to, i0: own(p), at0: from.at, i1: own(q), at1: to.at };
    if (p.i === q.i) {
      const t = storyOf(doc, p)[p.i], all = regionsOf(t);
      let r0 = Math.min(p.r, q.r), r1 = Math.max(p.r, q.r), c0 = Math.min(p.c, q.c), c1 = Math.max(p.c, q.c);
      if (all) for (let grown = true; grown;) { // a cell that is only partly in it comes in whole
        grown = false;
        all.at.forEach((row, r) => row.forEach((s, c) => { if (!s || r > r1 || c > c1 || r + s.down <= r0 || c + s.across <= c0) return; const was = [r0, r1, c0, c1].join(); r0 = Math.min(r0, r); c0 = Math.min(c0, c); r1 = Math.max(r1, r + s.down - 1); c1 = Math.max(c1, c + s.across - 1); if (was !== [r0, r1, c0, c1].join()) grown = true; }));
      }
      return { p, q, from, to, table: t, r0, r1, c0, c1 };
    }
    const top = (x) => (x.r === undefined ? x : { ...x, r: undefined, c: undefined, j: undefined });
    return { p: top(p), q: top(q), from, to, i0: p.i, at0: p.r === undefined ? from.at : undefined, i1: q.i, at1: q.r === undefined ? to.at : undefined };
  }
  /** Every paragraph that is selected, with the letters from and to. */
  function pieces(doc, sel) {
    const s = span(doc, sel), { all } = places(doc), out = [];
    const first = s.table || s.at0 !== undefined ? s.p.n : all.findIndex((x) => x.story === s.p.story && x.i === s.p.i);
    for (let n = first; n < all.length; n++) {
      const p = all[n];
      if (p.story !== s.p.story || p.i > s.q.i) break;
      if (!s.table && s.at1 !== undefined && n > s.q.n) break;
      if (s.table && !(p.r >= s.r0 && p.r <= s.r1 && p.c >= s.c0 && p.c <= s.c1)) continue;
      const b = blockAt(doc, p), long = length(b.runs), whole = s.table;
      out.push({ p, b, from: !whole && p.id === s.from.id && s.at0 !== undefined ? s.from.at : 0, to: !whole && p.id === s.to.id && s.at1 !== undefined ? s.to.at : long, long });
    }
    return out;
  }

  // ---- writing ------------------------------------------------------------------------------------------------------------

  /** What a letter typed here looks like: like the one before it, but a link or a comment ends where it ends. */
  function lookAt(doc, p) {
    const { runs } = get(doc, p.id), l = slice(runs, p.at - 1, p.at)[0], r = slice(runs, p.at, p.at + 1)[0], a = (l && p.at > 0 ? l : r)?.a || PLAIN;
    const one = p.at > 0 && r ? r.a : PLAIN;
    if (!a.link && !a.comments && !a.added && !a.removed && !a.changed) return a;
    const both = (a.comments || []).filter((c) => one.comments?.includes(c));
    return look({ ...a, link: one.link === a.link ? a.link : undefined, comments: both, added: undefined, removed: undefined, changed: undefined, was: undefined });
  }
  function remove(doc, sel) {
    if (shut(sel)) return { doc, sel };
    const s = span(doc, sel);
    if (s.table) {
      const rows = s.table.rows.map((row, r) => (r < s.r0 || r > s.r1 ? row : { ...row, cells: row.cells.map((l, c) => (c < s.c0 || c > s.c1 ? l : [para(l[0].id, l[0].a, [])])) }));
      const place = { ...s.p, r: undefined };
      return { doc: setList(doc, place, swap(storyOf(doc, s.p), s.p.i, 1, { ...s.table, rows })), sel: caret(s.table.rows[s.r0].cells[s.c0][0].id) };
    }
    const list = listOf(doc, s.p), a = list[s.i0], b = list[s.i1], head = s.at0 !== undefined && slice(a.runs, 0, s.at0), tail = s.at1 !== undefined && slice(b.runs, s.at1);
    let left, where = 0;
    if (head && tail) {
      where = s.at0;
      left = s.at0 === 0 && s.i0 !== s.i1 && tail.length ? para(b.id, b.a, tail) : para(a.id, a.a, join(head, tail));
      if (s.i0 === s.i1) return { doc: setPara(doc, s.p, left), sel: caret(left.id, where) };
    } else if (head) { left = para(a.id, a.a, head); where = s.at0; } else left = tail ? para(b.id, b.a, tail) : para(newId(), NORMAL, []);
    return { doc: setList(doc, s.p, swap(list, s.i0, s.i1 - s.i0 + 1, left)), sel: caret(left.id, where) };
  }
  /** Puts letters where the selection is. */
  function put(doc, sel, runs) {
    if (!shut(sel)) ({ doc, sel } = remove(doc, sel));
    const p = placeOf(doc, sel.h.id), b = blockAt(doc, p), n = sel.h.at;
    return { doc: setPara(doc, p, para(b.id, b.a, join(slice(b.runs, 0, n), runs, slice(b.runs, n)))), sel: caret(b.id, n + length(runs)) };
  }
  function type(doc, sel, text, a) {
    if (!shut(sel)) {
      const first = pieces(doc, sel).find((x) => x.to > x.from);
      if (first) a ??= look({ ...slice(first.b.runs, first.from)[0].a, link: undefined, comments: undefined });
      ({ doc, sel } = remove(doc, sel));
    }
    text = F.clean(text);
    return put(doc, sel, text ? [run(text, a || lookAt(doc, sel.h))] : []);
  }

  const FRESH = { added: undefined, removed: undefined, changed: undefined, was: undefined };
  /** Enter. */
  function split(doc, sel) {
    if (!shut(sel)) ({ doc, sel } = remove(doc, sel));
    const p = placeOf(doc, sel.h.id), b = blockAt(doc, p), n = sel.h.at, long = length(b.runs), list = listOf(doc, p), { a } = b;
    if (!long && (a.list || a.level)) return { doc: setPara(doc, p, para(b.id, a.level ? shape({ ...a, level: a.level - 1 || undefined, done: undefined }) : shape({ align: a.align, line: a.line }), [])), sel };
    if (!long && (a.style === 'quote' || a.style === 'code')) return { doc: setPara(doc, p, para(b.id, shape({ align: a.align, line: a.line }), [])), sel };
    const heading = a.style && a.style !== 'quote' && a.style !== 'code', next = shape({ ...a, ...FRESH, done: undefined, start: undefined, ...(heading && n === long ? { style: undefined } : {}) });
    // At the very start the empty paragraph is the new one, so the text stays the same paragraph.
    if (n === 0 && long) return { doc: setList(doc, p, swap(list, own(p), 0, para(newId(), shape({ ...a, ...FRESH, ...(heading ? { style: undefined } : {}) }), []))), sel };
    const late = para(newId(), next, slice(b.runs, n));
    return { doc: setList(doc, p, swap(list, own(p), 1, para(b.id, a, slice(b.runs, 0, n)), late)), sel: caret(late.id) };
  }
  /** Where the letter before or after a place ends. An emoji of several parts goes at once. */
  function step(b, n, d) {
    const s = F.plain(b.runs);
    if (d > 0) return Math.min(s.length, n + (D.merging.letters(s.slice(n, n + 40))[0] || '').length);
    const l = D.merging.letters(s.slice(Math.max(0, n - 40), n));
    return n - (l[l.length - 1] || '').length;
  }
  function word(b, n, d) {
    const s = F.plain(b.runs);
    return d > 0 ? n + /^(\s*([\p{L}\p{N}\p{M}_'’]+|[^\s\p{L}\p{N}]+)?|[^])/u.exec(s.slice(n))[0].length : n - /(([\p{L}\p{N}\p{M}_'’]+|[^\s\p{L}\p{N}]+)?\s*|[^])$/u.exec(s.slice(0, n))[0].length;
  }
  const lastCell = (t) => { for (let r = t.rows.length - 1; r >= 0; r--) for (let c = t.cols.length - 1; c >= 0; c--) if (!covered(t, r, c)) return t.rows[r].cells[c]; return t.rows[0].cells[0]; };
  /** Backspace and Delete. `far` takes a whole word. */
  function erase(doc, sel, d, far) {
    if (!shut(sel)) return remove(doc, sel);
    const p = placeOf(doc, sel.h.id), b = blockAt(doc, p), n = sel.h.at, to = (far ? word : step)(b, n, d), i = own(p), list = listOf(doc, p);
    if (to !== n) return remove(doc, { a: at(b.id, Math.min(n, to)), h: at(b.id, Math.max(n, to)) });
    if (d < 0) {
      if (b.a.list) return { doc: setPara(doc, p, para(b.id, shape({ ...b.a, list: undefined, done: undefined, start: undefined }), b.runs)), sel };
      if (b.a.level) return { doc: setPara(doc, p, para(b.id, shape({ ...b.a, level: b.a.level - 1 || undefined }), b.runs)), sel };
      const l = list[i - 1];
      if (!l) return b.a.style ? { doc: setPara(doc, p, para(b.id, shape({ ...b.a, style: undefined }), b.runs)), sel } : { doc, sel };
      if (l.kind !== 'p' && l.kind !== 'table') return { doc: setList(doc, p, swap(list, i - 1, 1)), sel };
      if (l.kind === 'table') { const c = lastCell(l), e = c[c.length - 1], next = !length(b.runs) && list[i + 1] ? setList(doc, p, swap(list, i, 1)) : doc; return { doc: next, sel: caret(e.id, length(e.runs)) }; }
      if (!length(l.runs) && length(b.runs)) return { doc: setList(doc, p, swap(list, i - 1, 1)), sel };
      return { doc: setList(doc, p, swap(list, i - 1, 2, para(l.id, l.a, join(l.runs, b.runs)))), sel: caret(l.id, length(l.runs)) };
    }
    const r = list[i + 1];
    if (!r || r.kind === 'table') return { doc, sel };
    if (r.kind !== 'p') return { doc: setList(doc, p, swap(list, i + 1, 1)), sel };
    if (!n && !length(b.runs)) return { doc: setList(doc, p, swap(list, i, 1)), sel: caret(r.id) };
    return { doc: setList(doc, p, swap(list, i, 2, para(b.id, b.a, join(b.runs, r.runs)))), sel };
  }

  /** What is selected, as blocks of their own. */
  function copy(doc, sel) {
    const s = span(doc, sel);
    if (s.table) return [{ ...s.table, cols: s.table.cols.slice(s.c0, s.c1 + 1), rows: s.table.rows.slice(s.r0, s.r1 + 1).map((r) => ({ ...r, cells: r.cells.slice(s.c0, s.c1 + 1) })) }];
    return listOf(doc, s.p).slice(s.i0, s.i1 + 1).map((b, k, all) => {
      const from = k === 0 && s.at0 !== undefined ? s.at0 : 0, to = k === all.length - 1 && s.at1 !== undefined ? s.at1 : Infinity;
      return isPara(b) ? para(b.id, b.a, slice(b.runs, from, to)) : b;
    });
  }
  /**
   * Puts blocks where the selection is. `more` can bring the footnotes and pictures that they need. One paragraph becomes part of
   * the text around it.
   */
  function paste(doc, sel, blocks, more = {}) {
    if (!blocks.length) return { doc, sel };
    if (!shut(sel)) ({ doc, sel } = remove(doc, sel));
    const p = placeOf(doc, sel.h.id), b = blockAt(doc, p), i = own(p), n = sel.h.at, { by } = places(doc);
    const has = new Set(by.keys());
    for (const x of doc.blocks) if (!isPara(x)) has.add(x.id);
    // What was cut and is put back keeps its name, so a paragraph that is moved is still the same one for the merge.
    const name = (id) => { const mine = id && !has.has(id) ? id : newId(); has.add(mine); return mine; };
    const flat = (l) => l.flatMap((x) => (isPara(x) ? [x] : x.kind === 'table' ? x.rows.map((r) => para(newId(), NORMAL, join(...r.cells.flatMap((c, k) => [k ? [run('\t')] : [], ...c.map((y) => y.runs)])))) : []));
    if (p.r !== undefined || p.story) blocks = flat(blocks);
    // What was suggested in another document is only text here.
    const theirs = (a) => ({ added: doc.suggestions.has(a.added) ? a.added : undefined, removed: doc.suggestions.has(a.removed) ? a.removed : undefined, ...(doc.suggestions.has(a.changed) ? {} : { changed: undefined, was: undefined }) });
    const plainer = (a, make) => (a && (a.added || a.removed || a.changed) ? make({ ...a, ...theirs(a) }) : a);
    const notes = new Map(doc.notes), pics = new Map(doc.pics), renamed = new Map();
    for (const [k, v] of more.pics || []) if (!pics.has(k)) pics.set(k, v);
    const letters = (runs) => join(runs.flatMap((r) => {
      let { a, o } = r;
      if (o?.pic && !pics.has(o.pic)) return [];
      if (o?.note) {
        const text = more.notes?.get(o.note) || doc.notes.get(o.note);
        if (p.story || !text) return [];
        if (!renamed.has(o.note)) { const id = noteOrder(doc).includes(o.note) ? newId() : o.note; renamed.set(o.note, id); notes.set(id, flat(text).map((x) => para(name(x.id), x.a, x.runs))); }
        o = F.thing({ note: renamed.get(o.note) });
      }
      if (a.comments || a.added || a.removed || a.changed) a = look({ ...a, ...theirs(a), comments: a.comments?.filter((c) => doc.comments.has(c)) });
      return [o ? run(OBJECT, a, o) : run(r.t, a)];
    }));
    const fresh = (x) => (isPara(x) ? para(name(x.id), plainer(x.a, shape), letters(x.runs)) : x.kind === 'table' ? { ...x, id: name(x.id), a: plainer(x.a, F.table), rows: x.rows.map((r) => ({ ...r, a: plainer(r.a, F.row), cells: r.cells.map((c) => c.map(fresh)) })) } : { ...x, id: name(x.id) });
    const list = blocks.map(fresh), base = () => ({ ...doc, notes, pics });
    if (!list.length) return { doc, sel };
    const last = list[list.length - 1], long = length(b.runs);
    if (list.length === 1 && isPara(last) && (long || !Object.keys(last.a).length)) return put(base(), sel, last.runs);
    const whole = setList(base(), p, swap(listOf(doc, p), i, 1, ...(() => {
      const head = slice(b.runs, 0, n), tail = slice(b.runs, n), out = [...list];
      if (long && isPara(out[0]) && head.length) out[0] = para(b.id, b.a, join(head, out[0].runs)); else if (head.length) out.unshift(para(b.id, b.a, head));
      const e = out[out.length - 1];
      if (!tail.length) return isPara(e) ? out : [...out, para(newId(), NORMAL, [])];
      if (isPara(e)) out[out.length - 1] = para(e.id, e.a, join(e.runs, tail)); else out.push(para(head.length ? newId() : b.id, b.a, tail));
      return out;
    })()));
    // The cursor goes behind what was put in.
    const rest = long - n;
    let e = last;
    if (!isPara(e)) { const l = listOf(whole, { ...p }), k = l.findIndex((x) => x.id === e.id); e = l[k + 1]; return { doc: whole, sel: caret(e.id, 0) }; }
    const now = places(whole).by.has(e.id) ? get(whole, e.id) : get(whole, b.id);
    return { doc: whole, sel: caret(now.id, length(now.runs) - rest) };
  }

  // ---- how things look -------------------------------------------------------------------------------------------------------------

  /** `change` gets a look and gives the new one. */
  function letters(doc, sel, change) {
    for (const { p, b, from, to } of pieces(doc, sel)) {
      if (from === to) continue;
      const mid = slice(b.runs, from, to).map((r) => run(r.t, look({ ...r.a, ...change(r.a) }), r.o));
      doc = setPara(doc, p, para(b.id, b.a, join(slice(b.runs, 0, from), mid, slice(b.runs, to))));
    }
    return { doc, sel };
  }
  /** What all selected letters have in common, for the buttons. */
  function common(doc, sel) {
    if (shut(sel)) return lookAt(doc, sel.h);
    let out = null;
    for (const { b, from, to } of pieces(doc, sel)) for (const r of slice(b.runs, from, to)) {
      if (!out) out = { ...r.a };
      else for (const k of Object.keys(out)) if (out[k] !== r.a[k] && String(out[k]) !== String(r.a[k])) delete out[k];
    }
    return out || lookAt(doc, sel.h);
  }
  function paras(doc, sel, change) {
    let list = pieces(doc, sel);
    // A selection that ends right at the start of a paragraph doesn't look as if it had that one in it.
    if (list.length > 1 && list[list.length - 1].to === 0 && list[list.length - 1].long) list = list.slice(0, -1);
    for (const { p, b } of list) { const a = shape({ ...b.a, ...change(b.a, b) }); if (a !== b.a) doc = setPara(doc, p, para(b.id, a, b.runs)); }
    return { doc, sel };
  }
  const setStyle = (doc, sel, style) => paras(doc, sel, () => (style && style !== 'quote' ? { style, list: undefined, level: undefined, done: undefined, start: undefined } : { style }));
  function toggleList(doc, sel, kind) {
    const all = pieces(doc, sel).every(({ b }) => b.a.list === kind);
    return paras(doc, sel, (a) => (all ? { list: undefined, done: undefined, start: undefined } : { list: kind, done: undefined, style: a.style === 'quote' ? 'quote' : undefined }));
  }
  const indent = (doc, sel, d) => paras(doc, sel, (a) => ({ level: Math.max(0, Math.min(8, (a.level || 0) + d)) || undefined }));
  const ROMAN = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  function label(n, level) {
    if (level % 3 === 0 || n < 1) return `${n}.`;
    if (level % 3 === 1) { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + (n - 1) % 26) + s; return s + '.'; }
    let s = '', v = n;
    if (n > 49) return `${n}.`;
    for (const [w, c] of ROMAN) for (; v >= w; v -= w) s += c;
    return s + '.';
  }
  /** The number in front of each item of a numbered list. */
  function numbers(list, out = new Map()) {
    let count = [];
    for (const b of list) {
      if (b.kind === 'table') for (const r of b.rows) for (const c of r.cells) numbers(c, out);
      if (b.kind !== 'p' || !b.a.list) { if (b.kind !== 'p' || F.factsOf(b).text || !b.a.level) count = []; continue; }
      const l = b.a.level || 0;
      if (b.a.list !== 'number') { count.length = Math.min(count.length, l); continue; }
      count.length = Math.min(count.length, l + 1);
      count[l] = b.a.start || (count[l] || 0) + 1;
      out.set(b.id, label(count[l], l));
    }
    return out;
  }

  /** What was typed at the start of a line can stand for a style. Gives what the paragraph becomes, or null. */
  function shorthand(text, a) {
    if (a.style === 'code') return null;
    const m = /^(#{1,4}|[-*+]|\d{1,3}[.)]|\[[ xX]?\]|>|```) $/.exec(text);
    if (!m) return null;
    const s = m[1];
    if (s[0] === '#') return { ...a, style: 'h' + s.length, list: undefined, level: undefined };
    if (s === '>') return { ...a, style: 'quote' };
    if (s === '```') return { style: 'code' };
    if (a.style && a.style !== 'quote' && a.style !== 'caption') return null;
    if (s[0] === '[') return { ...a, list: 'check', done: /x/i.test(s) ? 1 : undefined };
    if (/\d/.test(s)) { const n = parseInt(s); return a.list ? null : { ...a, list: 'number', start: n > 1 ? n : undefined }; }
    return a.list ? null : { ...a, list: 'bullet' };
  }

  const QUOTES = { de: '„“‚‘', cs: '„“‚‘', sk: '„“‚‘', sl: '„“‚‘', da: '„“‚‘', is: '„“‚‘', pl: '„”‚’', ro: '„”‚’', hu: '„”‚’', sv: '””’’', fi: '””’’', fr: '«»‹›', it: '“”‘’' };
  /**
   * What the letter `c`, typed after `text`, should really be, as { cut: letters before the cursor that go, put: what comes instead }, or
   * null. Two dashes and the like only count once the next letter shows that they weren't the start of something else, such as --help.
   */
  function smart(text, c, lang = 'en') {
    if (c === '"' || c === "'") {
      const q = QUOTES[lang.slice(0, 2).toLowerCase()] || '“”‘’', prev = text.slice(-1), open = !prev || /[\s([{/\-–—“‘„‚«‹]/.test(prev), one = c === "'";
      if (open) return { cut: 1, put: q[one ? 2 : 0] + (q[0] === '«' ? '\u202f' : '') };
      const from = text.lastIndexOf(q[2]);
      if (one && (q[2] === q[3] || from < 0 || text.indexOf(q[3], from + 1) > 0 || !/[\s\p{P}]/u.test(text[from - 1] || ' '))) return { cut: 1, put: '’' };
      return { cut: 1, put: (q[0] === '«' ? '\u202f' : '') + q[one ? 3 : 1] };
    }
    const all = text + c;
    if (/\s--\s$/.test(all)) return { cut: 3, put: '–' + c };
    if (/\d--\d$/.test(all)) return { cut: 3, put: '–' + c };
    if (/[\p{L}\p{N}]--[\p{L}\p{N}]$/u.test(all)) return { cut: 3, put: '—' + c };
    if (/(^|[^.])\.\.\.$/.test(all)) return { cut: 3, put: '…' };
    const arrow = /(^|\s)(->|<-|=>)\s$/.exec(all);
    return arrow ? { cut: 3, put: { '->': '→', '<-': '←', '=>': '⇒' }[arrow[2]] + c } : null;
  }
  const INLINE = [['b', '**'], ['s', '~~'], ['i', '*'], ['i', '_'], ['code', '`'], ['eq', '$$']];
  /** Words between two signs, such as **these**, once the last sign is typed. Gives { doc, sel, look }, or null. */
  function inline(doc, p) {
    const b = get(doc, p.id), from = Math.max(0, p.at - 1000), text = F.plain(slice(b.runs, from, p.at));
    for (const [name, sign] of INLINE) {
      if (!text.endsWith(sign)) continue;
      const n = sign.length, i = text.lastIndexOf(sign, text.length - n - 1), words = text.slice(i + n, text.length - n);
      if (i < 0 || !words || /^\s|\s$/.test(words) || (i && /[\p{L}\p{N}\\]/u.test(text[i - 1])) || words.includes(sign[0]) || text[i - 1] === sign[0]) continue;
      const a = from + i, z = p.at - n, id = b.id;
      if (name === 'eq') return { ...put(doc, { a: at(id, a), h: p }, [run(OBJECT, PLAIN, F.thing({ eq: words.replaceAll(OBJECT, '') }))]), look: null };
      let d = remove(doc, { a: at(id, z), h: p }).doc;
      d = remove(d, { a: at(id, a), h: at(id, a + n) }).doc;
      return { doc: letters(d, { a: at(id, a), h: at(id, z - n) }, () => ({ [name]: 1 })).doc, sel: caret(id, z - n), look: name };
    }
    return null;
  }

  // ---- things in the text --------------------------------------------------------------------------------------------------------------

  /** What stands at a place, if it is a thing and not a letter. */
  const thingAt = (doc, p) => slice(get(doc, p.id)?.runs || [], p.at, p.at + 1)[0]?.o || null;
  const object = (doc, sel, o) => put(doc, sel, [run(OBJECT, PLAIN, F.thing(o))]);
  function addPic(doc, sel, { bytes, type, w, h, alt }) {
    const id = newId();
    return object({ ...doc, pics: new Map(doc.pics).set(id, { type, bytes }) }, sel, { pic: id, w, h, alt });
  }
  /** Changes one letter that is a thing: a new size, other words for it. */
  function setThing(doc, p, change) {
    const place = placeOf(doc, p.id), b = blockAt(doc, place), r = slice(b.runs, p.at, p.at + 1)[0];
    if (!r?.o) return { doc };
    return { doc: setPara(doc, place, para(b.id, b.a, join(slice(b.runs, 0, p.at), [run(OBJECT, r.a, F.thing({ ...r.o, ...change }))], slice(b.runs, p.at + 1)))) };
  }
  function addNote(doc, sel) {
    const id = newId(), text = F.empty(), end = ordered(doc, sel).filter((p) => !placeOf(doc, p.id).story).pop();
    if (!end) return { doc, sel };
    return { ...object({ ...doc, notes: new Map(doc.notes).set(id, [text]) }, { a: end, h: end }, { note: id }), sel: caret(text.id) };
  }
  /** A block of its own, such as a table or a page break. A paragraph follows it. */
  function block(doc, sel, b) {
    if (!shut(sel)) ({ doc, sel } = remove(doc, sel));
    let p = placeOf(doc, sel.h.id);
    if (p.r !== undefined || p.story) return { doc, sel };
    const now = blockAt(doc, p), n = sel.h.at, long = length(now.runs), list = doc.blocks;
    if (!n && long) return { doc: setList(doc, p, swap(list, p.i, 0, b)), sel };
    if (n === long && long && list[p.i + 1]?.kind === 'p') return { doc: setList(doc, p, swap(list, p.i + 1, 0, b)), sel: caret(list[p.i + 1].id) };
    const late = para(newId(), n === long ? NORMAL : now.a, slice(now.runs, n));
    return { doc: setList(doc, p, swap(list, p.i, 1, ...(long || list[p.i - 1]?.kind !== 'p' ? [para(now.id, now.a, slice(now.runs, 0, n))] : []), b, late)), sel: caret(late.id) };
  }
  const addBreak = (doc, sel) => block(doc, sel, F.mark('break'));
  const addRule = (doc, sel) => block(doc, sel, F.mark('rule'));
  const addToc = (doc, sel, levels = 3) => block(doc, sel, F.mark('toc', { levels }));
  const addEquation = (doc, sel, eq) => object(doc, sel, { eq });
  /** Lines under a picture that say what it shows. If there are some, the cursor goes there. */
  function addCaption(doc, p) {
    const place = placeOf(doc, p.id), b = blockAt(doc, place), list = listOf(doc, place), i = own(place), next = list[i + 1];
    if (next?.kind === 'p' && next.a.style === 'caption') return { doc, sel: caret(next.id, length(next.runs)) };
    const c = para(newId(), shape({ style: 'caption', align: b.a.align }), []);
    return { doc: setList(doc, place, swap(list, i + 1, 0, c)), sel: caret(c.id) };
  }

  /** The blocks from a heading up to the next one that isn't below it, as [from, to). */
  function sectionOf(doc, id) {
    const i = doc.blocks.findIndex((b) => b.id === id), deep = (b) => (b.kind === 'p' && /^h\d$/.test(b.a.style || '') ? +b.a.style[1] : 9);
    if (i < 0) return null;
    let e = i + 1;
    while (e < doc.blocks.length && deep(doc.blocks[e]) > deep(doc.blocks[i])) e++;
    return [i, e];
  }
  /** Moves a heading with all that belongs to it in front of block number `to`. */
  function moveSection(doc, sel, id, to) {
    const s = sectionOf(doc, id);
    if (!s || (to >= s[0] && to <= s[1])) return { doc, sel };
    const part = doc.blocks.slice(...s), rest = swap(doc.blocks, s[0], s[1] - s[0]), at = to > s[0] ? to - part.length : to;
    return { doc: { ...doc, blocks: F.whole(swap(rest, at, 0, ...part), 'text') }, sel };
  }
  /** Moves the selected paragraphs, or the row of a table, one up or down. */
  function shift(doc, sel, d) {
    const s = span(doc, sel);
    if (s.p.r !== undefined) {
      const t = storyOf(doc, s.p)[s.p.i], r0 = s.table ? s.r0 : s.p.r, r1 = s.table ? s.r1 : s.p.r, to = d < 0 ? r0 - 1 : r1 + 1;
      if (to < 0 || to >= t.rows.length) return { doc, sel };
      const part = t.rows.slice(r0, r1 + 1), rows = swap(swap(t.rows, r0, part.length), d < 0 ? r0 - 1 : r0 + 1, 0, ...part);
      return { doc: setList(doc, { ...s.p, r: undefined }, swap(storyOf(doc, s.p), s.p.i, 1, { ...t, rows })), sel };
    }
    const list = listOf(doc, s.p), n = s.i1 - s.i0 + 1, to = s.i0 + d;
    if (to < 0 || to + n > list.length) return { doc, sel };
    return { doc: setList(doc, s.p, swap(swap(list, s.i0, n), to, 0, ...list.slice(s.i0, s.i1 + 1))), sel };
  }
  /** Capital letters: `upper`, `lower`, or `title` for the first letter of each word. */
  function changeCase(doc, sel, how) {
    for (const { p, b, from, to } of pieces(doc, sel)) {
      let open = true;
      const mid = slice(b.runs, from, to).map((r) => (r.o ? r : run(how === 'upper' ? r.t.toLocaleUpperCase() : how === 'lower' ? r.t.toLocaleLowerCase() : [...r.t].map((c) => { const out = open ? c.toLocaleUpperCase() : c.toLocaleLowerCase(); open = !/[\p{L}\p{N}\p{M}'’]/u.test(c); return out; }).join(''), r.a)));
      if (from < to) doc = setPara(doc, p, para(b.id, b.a, join(slice(b.runs, 0, from), mid, slice(b.runs, to))));
    }
    return { doc, sel: inside(doc, sel) };
  }
  /** Changes a style for the whole document. */
  function setStyles(doc, name, change) {
    const now = change ? { ...doc.styles[name], ...change } : {};
    return { ...doc, styles: F.readStyles({ ...doc.styles, [name]: now }) };
  }

  // ---- tables ----------------------------------------------------------------------------------------------------------------------------

  const cell = () => [F.empty()];
  function addTable(doc, sel, rows, cols) {
    if (!shut(sel)) ({ doc, sel } = remove(doc, sel));
    const t = { id: newId(), kind: 'table', cols: Array.from({ length: cols }, () => ({ id: newId(), w: 100 })), rows: Array.from({ length: rows }, () => ({ id: newId(), cells: Array.from({ length: cols }, cell) })) };
    const out = block(doc, sel, t);
    return out.doc === doc ? out : { doc: out.doc, sel: caret(t.rows[0].cells[0][0].id) };
  }
  /** The table a place is in, with the row and column of it. */
  function tableAt(doc, id) {
    const p = placeOf(doc, id);
    return p && p.r !== undefined ? { p, t: storyOf(doc, p)[p.i], r: p.r, c: p.c } : null;
  }
  function changeTable(doc, sel, change) {
    const at = tableAt(doc, sel.h.id);
    if (!at) return { doc, sel };
    const t = change(at.t, at), top = { ...at.p, r: undefined }, list = storyOf(doc, at.p);
    if (!t) { const next = swap(list, at.p.i, 1), n = setList(doc, top, next), near = storyOf(n, top)[at.p.i] || storyOf(n, top)[at.p.i - 1]; return { doc: n, sel: near.kind === 'p' ? caret(near.id) : start(n) }; }
    const row = t.rows[Math.min(at.r + (t.down || 0), t.rows.length - 1)], c = row.cells[Math.min(at.c + (t.right || 0), t.cols.length - 1)][0];
    const { down, right, ...plain } = t, next = setList(doc, top, swap(list, at.p.i, 1, plain));
    return { doc: next, sel: down || right || !placeOf(next, sel.h.id) ? caret(c.id) : caret(sel.h.id, sel.h.at) };
  }
  /** What a new cell looks like, from the one beside it: the same colour, and part of a larger cell if it lies in the middle of one. */
  function between(t, a, b) {
    const [p, q] = [a, b].map((x) => (x && t.rows[x[0]] && t.cols[x[1]] ? { ...t.rows[x[0]].looks?.[t.cols[x[1]].id], of: t.rows[x[0]].looks?.[t.cols[x[1]].id]?.of || (regionsOf(t)?.at[x[0]][x[1]] ? [t.rows[x[0]].id, t.cols[x[1]].id] : undefined) } : null)), near = p || q;
    return F.cell({ ...near, of: p?.of && q?.of && F.equal(p.of, q.of) ? p.of : undefined });
  }
  const lookAll = (cols, f) => { const out = {}; cols.forEach((c, i) => { const a = f(i); if (a !== F.BARE) out[c.id] = a; }); return out; };
  function insertRow(t, r, near = r) {
    const head = t.a?.head && near === 0;
    const row = { id: newId(), cells: t.cols.map(cell), looks: lookAll(t.cols, (c) => { const a = between(t, [r - 1, c], [r, c]); return head ? F.cell({ of: a.of }) : near === r ? F.cell({ ...t.rows[r]?.looks?.[t.cols[c].id], of: a.of }) : a; }) };
    return { ...t, rows: swap(t.rows, r, 0, row) };
  }
  function insertColumn(t, c, near = Math.max(0, c - 1)) {
    const col = { id: newId(), w: Math.round(t.cols.reduce((n, k) => n + k.w, 0) / t.cols.length) || t.cols[near].w };
    return { ...t, cols: swap(t.cols, c, 0, col), rows: t.rows.map((r, i) => { const a = between(t, [i, c - 1], [i, c]); return { ...r, looks: a === F.BARE ? r.looks : { ...r.looks, [col.id]: a }, cells: swap(r.cells, c, 0, cell()) }; }) };
  }
  const addRow = (doc, sel, d) => changeTable(doc, sel, (t, { r, c }) => { const n = regionsOf(t)?.at[r][c]?.down || 1; return { ...insertRow(t, d > 0 ? r + n : r, r), down: d > 0 ? n : 0 }; });
  const addColumn = (doc, sel, d) => changeTable(doc, sel, (t, { r, c }) => { const n = regionsOf(t)?.at[r][c]?.across || 1; return { ...insertColumn(t, d > 0 ? c + n : c, c), right: d > 0 ? n : 0 }; });
  /** After a row or a column is gone, what is left of a larger cell is one again, with what was written in it. */
  function mend(was, t) {
    const all = regionsOf(was);
    if (!all) return t;
    let { rows } = t;
    all.at.forEach((line, r) => line.forEach((s, c) => {
      if (!s) return;
      const ids = []; // the parts that are still there
      for (let i = r; i < r + s.down; i++) for (let k = c; k < c + s.across; k++) { const x = rows.findIndex((q) => q.id === was.rows[i].id), y = t.cols.findIndex((q) => q.id === was.cols[k].id); if (x >= 0 && y >= 0) ids.push([x, y]); }
      if (!ids.length || (ids[0][0] === rows.findIndex((q) => q.id === was.rows[r].id) && ids[0][1] === t.cols.findIndex((q) => q.id === was.cols[c].id))) return;
      const [x0, y0] = ids[0], first = was.rows[r].cells[c], look0 = was.rows[r].looks?.[was.cols[c].id];
      rows = rows.map((q, x) => { const mine = ids.filter((p) => p[0] === x); if (!mine.length) return q; const looks = { ...q.looks }; for (const [, y] of mine) looks[t.cols[y].id] = F.cell({ ...look0, of: x === x0 && y === y0 ? undefined : [rows[x0].id, t.cols[y0].id] }); return { ...q, looks, cells: x === x0 ? q.cells.map((l, y) => (y === y0 && !hollow(first) ? first : l)) : q.cells }; });
    }));
    return { ...t, rows };
  }
  const area = (doc, sel) => { const s = span(doc, sel), t = tableAt(doc, sel.h.id); return s.table ? s : { r0: t.r, r1: t.r, c0: t.c, c1: t.c }; };
  const dropRow = (doc, sel) => changeTable(doc, sel, (t) => { const s = area(doc, sel), rows = t.rows.filter((_, i) => i < s.r0 || i > s.r1); return rows.length ? mend(t, { ...t, rows }) : null; });
  const dropColumn = (doc, sel) => changeTable(doc, sel, (t) => {
    const s = area(doc, sel), keep = (_, i) => i < s.c0 || i > s.c1, cols = t.cols.filter(keep);
    return cols.length ? mend(t, { ...t, cols, rows: t.rows.map((r) => ({ ...r, cells: r.cells.filter(keep) })) }) : null;
  });
  const dropTable = (doc, sel) => changeTable(doc, sel, () => null);
  const areaCells = (s, f) => { for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) f(r, c); };
  /** Several cells as one. All that was written in them is in it. */
  function joinCells(doc, sel) {
    const s = span(doc, sel);
    if (!s.table || (s.r0 === s.r1 && s.c0 === s.c1)) return { doc, sel };
    const t = s.table, of = [t.rows[s.r0].id, t.cols[s.c0].id], text = [];
    areaCells(s, (r, c) => { for (const p of t.rows[r].cells[c]) if (p.runs.length) text.push(p); });
    const rows = t.rows.map((row, r) => (r < s.r0 || r > s.r1 ? row : { ...row, looks: { ...row.looks, ...Object.fromEntries(t.cols.slice(s.c0, s.c1 + 1).map((k, i) => [k.id, F.cell({ ...t.rows[s.r0].looks?.[of[1]], of: r === s.r0 && !i ? undefined : of })])) },
      cells: row.cells.map((l, c) => (c < s.c0 || c > s.c1 ? l : r === s.r0 && c === s.c0 ? (text.length ? text : l) : cell())) }));
    const out = setList(doc, { ...s.p, r: undefined }, swap(storyOf(doc, s.p), s.p.i, 1, { ...t, rows })), first = (text[0] || t.rows[s.r0].cells[s.c0][0]).id;
    return { doc: out, sel: caret(first) };
  }
  /** Large cells back into the ones they were made of. */
  const splitCells = (doc, sel) => changeTable(doc, sel, (t) => {
    const s = area(doc, sel), gone = new Set();
    areaCells(s, (r, c) => { if (regionsOf(t)?.at[r][c]) gone.add(t.rows[r].id + ' ' + t.cols[c].id); });
    return { ...t, rows: t.rows.map((r) => ({ ...r, looks: r.looks && Object.fromEntries(Object.entries(r.looks).map(([k, a]) => [k, a.of && gone.has(a.of.join(' ')) ? F.cell({ ...a, of: undefined }) : a])) })) };
  });
  const canSplit = (doc, sel) => { const t = tableAt(doc, sel.h.id), s = t && area(doc, sel); let yes = false; if (s) areaCells(s, (r, c) => { if (regionsOf(t.t)?.at[r][c]) yes = true; }); return yes; };
  const lookCells = (doc, sel, change) => changeTable(doc, sel, (t) => { const s = area(doc, sel); return { ...t, rows: t.rows.map((row, r) => (r < s.r0 || r > s.r1 ? row : { ...row, looks: { ...row.looks, ...Object.fromEntries(t.cols.slice(s.c0, s.c1 + 1).map((k) => [k.id, F.cell({ ...row.looks?.[k.id], ...change })])) } })) }; });
  const cellLook = (doc, sel) => { const t = tableAt(doc, sel.h.id); return (t && t.t.rows[t.r].looks?.[t.t.cols[t.c].id]) || F.BARE; };
  const setTable = (doc, sel, change) => changeTable(doc, sel, (t) => ({ ...t, a: F.table({ ...t.a, ...change }) }));
  /** What a cell says, as something to put in order: a number if it is one, also with a currency or in the way of the country. */
  function sortKey(l) {
    const s = l.map((p) => F.factsOf(p).text).join(' ').trim(), bare = s.replace(/^[^\d.,\-−(]+|[^\d)]+$/g, '').replace(/[\s\u00a0\u202f'’]/g, '').replace('−', '-');
    if (/^\(?-?[\d.,]+\)?$/.test(bare) && s.replace(/[\d.,\s\u00a0\u202f'’()−-]/g, '').length <= 4) {
      const last = Math.max(bare.lastIndexOf(','), bare.lastIndexOf('.')), tail = bare.length - last - 1, cut = last >= 0 && (tail !== 3 || (bare.match(/[.,]/g).length > 1 && new Set(bare.match(/[.,]/g)).size > 1) || /^-?0[.,]/.test(bare));
      const n = parseFloat((cut ? bare.slice(0, last).replace(/[.,]/g, '') + '.' + bare.slice(last + 1) : bare.replace(/[.,]/g, '')).replace(/[()]/g, ''));
      if (Number.isFinite(n)) return bare[0] === '(' ? -n : n;
    }
    return s.toLowerCase();
  }
  const canSort = (t) => t.rows.length > (t.a?.head ? 2 : 1) && !regionsOf(t)?.tied.some(Boolean);
  /** Rows in the order of what one column says. The header stays where it is, and so do empty cells at the end. */
  const sortRows = (doc, sel, d) => changeTable(doc, sel, (t, { c }) => {
    if (!canSort(t)) return t;
    const head = t.a?.head ? 1 : 0, keys = new Map(t.rows.map((r) => [r, sortKey(r.cells[c])]));
    const less = (a, b) => { const [p, q] = [keys.get(a), keys.get(b)]; if (p === '' || q === '') return p === q ? 0 : p === '' ? 1 : -1; if (typeof p !== typeof q) return typeof p === 'number' ? -1 : 1; return d * (typeof p === 'number' ? p - q : p.localeCompare(q)); };
    return { ...t, rows: [...t.rows.slice(0, head), ...t.rows.slice(head).sort(less)] };
  });
  const evenColumns = (doc, sel) => changeTable(doc, sel, (t) => ({ ...t, cols: t.cols.map((c) => ({ ...c, w: 100 })) }));
  /** Moves the column of the cursor to the left or right. */
  const shiftColumn = (doc, sel, d) => changeTable(doc, sel, (t, { c }) => {
    const to = c + d, move = (l) => { const out = [...l], [x] = out.splice(c, 1); out.splice(to, 0, x); return out; };
    return to < 0 || to >= t.cols.length ? t : { ...t, cols: move(t.cols), rows: t.rows.map((r) => ({ ...r, cells: move(r.cells) })) };
  });
  function widths(doc, id, w) {
    const i = doc.blocks.findIndex((b) => b.id === id), t = doc.blocks[i];
    return t ? { ...doc, blocks: swap(doc.blocks, i, 1, { ...t, cols: t.cols.map((c, k) => ({ ...c, w: Math.max(10, Math.round(w[k])) })) }) } : doc;
  }
  /** Tab in a table: the next cell, and a new row after the last. */
  function nextCell(doc, sel, d) {
    const at = tableAt(doc, sel.h.id), wide = at.t.cols.length;
    let n = at.r * wide + at.c + d;
    while (n >= 0 && n < at.t.rows.length * wide && covered(at.t, Math.floor(n / wide), n % wide)) n += d;
    if (n < 0) return { doc, sel };
    if (n >= at.t.rows.length * at.t.cols.length) { const last = at.t.rows.length, out = changeTable(doc, sel, (t) => insertRow(t, last, last - 1)); return { doc: out.doc, sel: caret(storyOf(out.doc, at.p)[at.p.i].rows[last].cells[0][0].id) }; }
    const list = at.t.rows[Math.floor(n / at.t.cols.length)].cells[n % at.t.cols.length], e = list[list.length - 1];
    return { doc, sel: { a: caret(list[0].id).a, h: { id: e.id, at: length(e.runs) } } };
  }

  // ---- comments and suggestions ------------------------------------------------------------------------------------------------------------------

  const textIn = (doc, sel) => pieces(doc, sel).map(({ b, from, to }) => F.plain(slice(b.runs, from, to)).replaceAll(OBJECT, '')).join('\n');
  function addComment(doc, sel, text, by = '', at = Date.now()) {
    const id = newId(), quote = textIn(doc, sel).slice(0, 300);
    const out = letters(doc, sel, (a) => ({ comments: [...(a.comments || []), id] }));
    return { doc: { ...out.doc, comments: new Map(doc.comments).set(id, { id, by, at, text: F.clean(text), quote, replies: [] }) }, sel, id };
  }
  function setComment(doc, id, change) {
    const comments = new Map(doc.comments);
    if (change) { const c = { ...comments.get(id), ...change }; if (!c.done) delete c.done; comments.set(id, c); return { ...doc, comments }; }
    comments.delete(id);
    for (const p of places(doc).all) {
      const b = blockAt(doc, p);
      if (F.factsOf(b).comments.includes(id)) doc = setPara(doc, p, para(b.id, b.a, join(b.runs.map((r) => (r.a.comments?.includes(id) ? run(r.t, look({ ...r.a, comments: r.a.comments.filter((c) => c !== id) }), r.o) : r)))));
    }
    return { ...doc, comments };
  }
  /**
   * Takes over suggested edits, or drops them. `which` says for the id of one whether it's meant. If the sign of a paragraph goes,
   * its text goes on in the one before it.
   */
  function settleAll(doc, which, yes) {
    const gone = (a) => !!a && which((yes ? a.removed : a.added)) && !!(yes ? a.removed : a.added);
    const calm = (a, make) => {
      if (!a || !((a.added && which(a.added)) || (a.removed && which(a.removed)) || (a.changed && which(a.changed)))) return a;
      const o = { ...a };
      if (o.added && which(o.added)) delete o.added;
      if (o.removed && which(o.removed)) delete o.removed;
      if (o.changed && which(o.changed)) { const { was } = o; delete o.changed; delete o.was; if (!yes) { for (const k of Object.keys(o)) if (!['added', 'removed', 'comments'].includes(k)) delete o[k]; Object.assign(o, was); } }
      return make(o);
    };
    const list = (l, seed) => {
      if (!l.some((b) => F.factsOf(b).edits.some(which))) return l;
      const out = [];
      for (const b of l) {
        if (!isPara(b)) {
          if (gone(b.a)) continue;
          if (b.kind !== 'table') { out.push(b.a ? { ...b, a: calm(b.a, F.kinds[b.kind]) } : b); continue; }
          // A larger cell that begins in a row that goes moves on with what is written in it, so that is settled in all rows.
          const all = b.rows.map((r) => ({ ...r, a: calm(r.a, F.row), cells: r.cells.map((c) => list(c, b.id + r.id)) })), rows = all.filter((_, i) => !gone(b.rows[i].a));
          if (rows.length) out.push(mend({ ...b, rows: all }, { ...b, a: calm(b.a, F.table), rows }));
          continue;
        }
        const runs = join(b.runs.flatMap((r) => (gone(r.a) ? [] : [run(r.t, calm(r.a, look), r.o)]))), last = out[out.length - 1];
        if (gone(b.a)) { if (last && isPara(last)) out[out.length - 1] = para(last.id, last.a, join(last.runs, runs)); else if (runs.length) out.push(para(b.id, calm(b.a, shape), runs)); continue; }
        out.push(para(b.id, calm(b.a, shape), runs));
      }
      return F.whole(out, seed);
    };
    const notes = new Map(doc.notes), blocks = list(doc.blocks, 'text');
    for (const [n, l] of notes) notes.set(n, list(l, n));
    const suggestions = new Map(doc.suggestions);
    for (const id of suggestions.keys()) if (which(id)) suggestions.delete(id);
    return { ...doc, blocks, notes, suggestions };
  }
  const settle = (doc, id, yes) => settleAll(doc, (x) => x === id, yes);
  /** All suggested edits in the order of the text, as [{ id, by, at, p: a place, added, removed, look }]. */
  function edits(doc) {
    const out = new Map(), add = (id, p, kind, text) => { if (!id) return; if (!out.has(id)) out.set(id, { id, by: '', at: 0, ...doc.suggestions.get(id), p, added: '', removed: '', look: false }); const e = out.get(id); if (kind === 'look') e.look = true; else if (e[kind].length < 200) e[kind] += text; };
    const some = (a, p, text) => { if (!a) return; add(a.added, p, 'added', text); add(a.removed, p, 'removed', text); add(a.changed, p, 'look', ''); };
    const walk = (list) => { for (const b of list) {
      if (!F.factsOf(b).edits.length) continue;
      if (b.kind === 'table') { const p = at(b.rows[0].cells[0][0].id); some(b.a, p, 'table'); for (const r of b.rows) { some(r.a, at(r.cells[0][0].id), 'row'); r.cells.forEach(walk); } continue; }
      if (b.kind !== 'p') { const i = list.indexOf(b), q = list.slice(i).find(isPara) || list.find(isPara); some(b.a, at(q.id), b.kind === 'break' ? 'page break' : 'line'); continue; }
      let n = 0;
      some(b.a, at(b.id), '¶');
      for (const r of b.runs) { some(r.a, at(b.id, n), r.o ? (r.o.pic ? 'picture' : r.o.eq !== undefined ? r.o.eq : 'footnote') : r.t); n += r.t.length; }
    } };
    for (const l of [doc.blocks, ...noteOrder(doc).map((n) => doc.notes.get(n) || [])]) walk(l);
    return [...out.values()];
  }

  // ---- finding ---------------------------------------------------------------------------------------------------------------------------------------

  /** Where some words are, as [{ id, from, to }]. Capital letters don't matter unless `exact` is set. */
  function search(doc, words, { exact = false, whole = false } = {}) {
    if (!words) return [];
    const bare = (s) => (exact ? s : s.toLowerCase()), want = bare(words), out = [];
    for (const p of places(doc).all) {
      const s = F.plain(blockAt(doc, p).runs);
      let low = bare(s);
      if (low.length !== s.length) low = [...s].map((c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; }).join('');
      const letter = (c) => c !== undefined && c !== '' && /[\p{L}\p{N}\p{M}_]/u.test(c);
      for (let i = low.indexOf(want); i >= 0; i = low.indexOf(want, i + want.length)) if (!whole || !((letter(s[i - 1]) && letter(s[i])) || (letter(s[i + want.length]) && letter(s[i + want.length - 1])))) out.push({ id: p.id, from: i, to: i + want.length });
    }
    return out;
  }
  function replace(doc, found, text) {
    for (const m of [...found].reverse()) {
      const p = placeOf(doc, m.id), b = blockAt(doc, p), a = slice(b.runs, m.from, m.from + 1)[0].a;
      doc = setPara(doc, p, para(b.id, b.a, join(slice(b.runs, 0, m.from), text ? [run(F.clean(text), a)] : [], slice(b.runs, m.to))));
    }
    return doc;
  }
  const words = (doc) => { let n = 0; for (const l of F.stories(doc)) for (const b of l) n += F.factsOf(b).words; return n; };
  const headings = (doc) => doc.blocks.filter((b) => b.kind === 'p' && /^(title|h\d)$/.test(b.a.style || '') && F.factsOf(b).text.trim()).map((b) => ({ id: b.id, level: b.a.style === 'title' ? 0 : +b.a.style[1], text: F.factsOf(b).text }));

  /** What a table of contents lists. */
  const tocOf = (doc, b) => headings(doc).filter((x) => x.level >= 1 && x.level <= (b.a?.levels || 3));

  D.edit = { regionsOf, covered, thingAt, addRule, addToc, addEquation, addCaption, sectionOf, moveSection, shift, changeCase, setStyles, joinCells, splitCells, canSplit, lookCells, cellLook, setTable, sortRows, canSort, evenColumns, shiftColumn, insertRow, insertColumn, changeTable, settleAll, edits, tocOf, setList, swap, area, places, placeOf, listOf, own, get, blockAt, setPara, noteOrder, caret, shut, start, inside, ordered, before, span, pieces, lookAt, remove, put, type, split, step, word, erase, copy, paste, letters, common, paras, setStyle, toggleList, indent,
    numbers, smart, inline, shorthand, object, addPic, setThing, addNote, addBreak, addTable, tableAt, addRow, addColumn, dropRow, dropColumn, dropTable, widths, nextCell, textIn, addComment, setComment, settle, search, replace, words, headings };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
