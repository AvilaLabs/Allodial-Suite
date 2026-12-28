// What is different between two versions, as edits that can be taken over or dropped one by one. Two things need this: comparing
// a document with an older one, and writing in a way that only suggests. Nothing here touches the page.
//
// It works with the same row of letters and marks as the merge. A letter that is only in the older version stays where it was and
// is marked as removed, and one that is only in the newer one is marked as added. The same goes for the mark in front of a paragraph,
// so a paragraph that was split or joined is one small edit and not a paragraph taken out and another one put in.
'use strict';
(() => {
  const D = typeof module !== 'undefined' ? require('./merge.js') : Docs, F = D.format, M = D.merging;
  if (typeof module !== 'undefined' && !D.edit) require('./edit.js');
  const { para, isPara, look, shape, join, run, lineOf, factsOf, newId, derive } = F;
  const same = (p, q) => p === q || lineOf(p) === lineOf(q), alike = (p, q) => p === q || (p.length === q.length && p.every((b, i) => same(b, q[i])));

  /** How something looked, without what is only about suggestions. */
  const bare = (a, drop = []) => { const o = { ...a }; for (const k of ['added', 'removed', 'changed', 'was', 'comments', ...drop]) delete o[k]; return o; };
  /** The look `now`, with a note of what it was before. */
  function changed(was, now, id, make, drop) {
    if (was === now) return now;
    const old = was.changed ? was.was || {} : bare(was, drop), mine = bare(now, drop);
    if (F.equal(make(old), make(mine))) return make({ ...now, changed: undefined, was: undefined });
    if (F.equal(make(bare(was, drop)), make(mine))) return now;
    return make({ ...now, changed: was.changed || id(), was: old });
  }

  /** Making a line plain, for example, must not make one that is only suggested into a real one. */
  const still = (was, now, make) => ((was?.added && !now.added) || (was?.removed && !now.removed) ? make({ ...now, added: now.added || was.added, removed: now.removed || was.removed }) : now);
  /**
   * One list of blocks with the edits marked that lead from `old` to `now`. `ctx.id` gives the name for the next edit, `ctx.own` says
   * which suggestions are by the same person, as what those put in simply goes when they take it out again. `ctx.spot` is a place in
   * `now` that is followed.
   */
  function marked(old, now, ctx) {
    if (alike(old, now)) return now;
    let p = 0, s = 0;
    const n = Math.min(old.length, now.length);
    while (p < n && same(old[p], now[p])) p++;
    while (s < n - p && same(old[old.length - 1 - s], now[now.length - 1 - s])) s++;
    const O = old.slice(p, old.length - s), N = now.slice(p, now.length - s), b = M.row(O), a = M.row(N), to = laid(O, N, b, a, ctx), out = [];
    // The letters of a paragraph whose mark stayed outside, for a join at the edge of what changed.
    const put = (x) => out.push(x), drop = (q) => {
      if (q.b) {
        if (q.b.kind === 'other' || ctx.own(q.b.a?.added)) return;
        const id = q.b.a?.removed || ctx.id(), twin = now.some((x) => x.id === q.b.id) ? derive(q.b.id, 'before') : q.b.id;
        put(isPara(q.b) ? { b: para(twin, shape({ ...q.b.a, removed: id }), []) } : { b: { ...q.b, id: twin, a: (q.b.kind === 'table' ? F.table : F.kinds[q.b.kind])({ ...q.b.a, removed: id }) } });
      } else if (!ctx.own(q.a.added)) put({ ...q, a: q.a.removed ? q.a : look({ ...q.a, removed: ctx.id() }) });
    };
    const add = (q) => {
      if (q.b) put({ of: q, b: isPara(q.b) ? para(q.b.id, shape({ ...q.b.a, added: ctx.id(), removed: undefined }), []) : q.b.kind === 'other' ? q.b : { ...q.b, a: (q.b.kind === 'table' ? F.table : F.kinds[q.b.kind])({ ...q.b.a, added: ctx.id(), removed: undefined }) } });
      else put({ ...q, of: q, a: look({ ...q.a, added: ctx.id(), removed: undefined, changed: undefined, was: undefined }) });
    };
    let i = 0;
    const next = new Int32Array(a.length + 1); // which old piece is the next one that stayed
    next[a.length] = b.length;
    for (let j = a.length - 1; j >= 0; j--) next[j] = to[j] >= 0 ? to[j] : next[j + 1];
    for (let j = 0; j <= a.length; j++) {
      while (i < next[j]) drop(b[i++]);
      if (j === a.length) break;
      const q = a[j], w = to[j] >= 0 ? b[to[j]] : null;
      if (!w) { add(q); continue; }
      i++;
      ctx.calm();
      if (!q.b) { put({ ...q, of: q, a: ctx.own(q.a.added) ? q.a : changed(w.a, q.a, ctx.look, look) }); continue; }
      if (isPara(q.b)) { const a = still(w.b.a, q.b.a, shape); put({ of: q, b: para(q.b.id, ctx.own(a.added) ? a : changed(w.b.a, a, ctx.look, shape, ['done', 'start']), []) }); }
      else put({ of: q, b: q.b.kind === 'table' && !same(q.b, w.b) ? table(w.b, q.b, ctx) : q.b });
    }
    // Pieces back into paragraphs, and where the place went that is followed.
    const list = [], want = ctx.spot && N.some((x) => x.id === ctx.spot.id) ? ctx.spot : null;
    let open = null, left = -1;
    for (const q of out) {
      if (q.b) {
        list.push(isPara(q.b) ? open = { b: q.b, runs: [], long: 0 } : { b: q.b });
        if (!isPara(q.b)) open = null;
        if (want && q.of?.b?.id === want.id) { left = want.at; ctx.found = { id: q.b.id, at: 0 }; }
        else if (left > 0 && q.of) left = -1;
        continue;
      }
      if (!open) list.push(open = { b: para(newId(), q.home.a, []), runs: [], long: 0 });
      open.runs.push(run(q.t, q.a, q.o)); open.long += q.t.length;
      if (left > 0 && q.of) { left -= q.t.length; if (left <= 0) ctx.found = { id: open.b.id, at: open.long }; }
    }
    // An empty line that has to be there after a table or the like belongs to the edit as well.
    const all = [...now.slice(0, p), ...list.map((x) => (x.runs ? para(x.b.id, x.b.a, join(x.runs)) : x.b)), ...now.slice(now.length - s)], had = new Set(all.map((x) => x.id));
    return F.whole(all, 'text').map((x) => (had.has(x.id) || !isPara(x) ? x : para(x.id, shape({ ...x.a, added: ctx.id() }), x.runs)));
  }
  const LETTER = /[\p{L}\p{N}\p{M}]/u;
  /** Two versions are compared in whole words. A word that only shares some letters with another one is another word. */
  function whole(b, a, to) {
    const ends = (row) => { const from = new Int32Array(row.length); row.forEach((q, i) => { from[i] = i && q.t && row[i - 1].t && !q.o && !row[i - 1].o && LETTER.test(q.t) && LETTER.test(row[i - 1].t) ? from[i - 1] : i; }); return from; };
    const back = new Int32Array(b.length).fill(-1), wa = ends(a), wb = ends(b);
    to.forEach((i, j) => { if (i >= 0) back[i] = j; });
    const cut = (j) => { back[to[j]] = -1; to[j] = -1; };
    for (let again = true; again;) {
      again = false;
      for (const [row, start, now, other] of [[a, wa, to, wb], [b, wb, back, wa]]) for (let i = 0, z; i < row.length; i = z) {
        for (z = i + 1; z < row.length && start[z] === i;) z++;
        if (row[i].b || now[i] < 0 && z === i + 1) continue;
        const good = now[i] >= 0 && other[now[i]] === now[i] && Array.from({ length: z - i }, (_, k) => now[i + k] === now[i] + k).every(Boolean) && !(other[now[z - 1] + 1] === now[i] && other.length > now[z - 1] + 1);
        if (good) continue;
        for (let k = i; k < z; k++) if (now[k] >= 0) { again = true; if (now === to) cut(k); else cut(now[k]); }
      }
    }
    // A space or a comma that stayed between two words that didn't goes with them.
    for (let j = 0, z; j < a.length; j = z) {
      for (z = j + 1; z < a.length && to[j] >= 0 && to[z] === to[z - 1] + 1;) z++;
      if (to[j] < 0 || z - j > 2 || a.slice(j, z).some((q) => q.b || q.o || LETTER.test(q.t))) continue;
      const before = j > 0 && !a[j - 1].b && (to[j - 1] < 0 || back[to[j] - 1] < 0) && !b[to[j] - 1]?.b, after = z < a.length && !a[z].b && (to[z] < 0 || back[to[z - 1] + 1] < 0) && b[to[z - 1] + 1] && !b[to[z - 1] + 1].b;
      if (before && after) for (let k = j; k < z; k++) cut(k);
    }
    return to;
  }
  /** Which old piece each new one is. If only one paragraph changed, the place where somebody writes says which of two equal letters is new. */
  function laid(O, N, b, a, ctx) {
    if (ctx.words) return whole(b, a, M.align(b, a));
    if (O.length !== 1 || N.length !== 1 || O[0].id !== N[0].id || !isPara(O[0]) || !isPara(N[0])) return M.align(b, a);
    const to = new Int32Array(a.length).fill(-1), key = (i, j) => b[i].k === a[j].k;
    let i0 = 0, j0 = 0, i1 = b.length, j1 = a.length;
    // What is typed over some selected words replaces all of them, also if a letter happens to be the same.
    if (ctx.over?.id === O[0].id) {
      const past = (row, n) => { let j = 1; while (j < row.length && n > 0) n -= row[j++].t.length; return j; }, from = past(b, ctx.over.from), end = past(b, ctx.over.to), end2 = a.length - (b.length - end);
      if (end2 > from && b.slice(0, from).every((_, i) => key(i, i)) && b.slice(end).every((_, i) => key(end + i, end2 + i))) { for (let i = 0; i < from; i++) to[i] = i; for (let i = end; i < b.length; i++) to[end2 + i - end] = i; return to; }
    }
    if (ctx.spot?.id === N[0].id) {
      let n = ctx.spot.at, j = 1;
      while (j < a.length && n > 0) n -= a[j++].t.length;
      let k = 0;
      while (j1 - k > j && i1 - k > 1 && key(i1 - k - 1, j1 - k - 1)) k++;
      if (j1 - k === j) for (; j1 > j;) to[--j1] = --i1;
    }
    while (i0 < i1 && j0 < j1 && key(i0, j0)) to[j0++] = i0++;
    while (i1 > i0 && j1 > j0 && key(i1 - 1, j1 - 1)) to[--j1] = --i1;
    if (i0 < i1 && j0 < j1) M.align(b.slice(i0, i1), a.slice(j0, j1)).forEach((i, j) => { if (i >= 0) to[j0 + j] = i0 + i; });
    return to;
  }
  /** Rows that are gone or new are marked as a whole, and in the others the cells. Columns come and go at once. */
  function table(b, a, ctx) {
    const parts = (t) => JSON.stringify(t.rows.map((r) => t.cols.map((c) => r.looks?.[c.id]?.of || 0)));
    if (b.rows.length === a.rows.length && parts(b) !== parts(a)) return a; // cells made into one, or apart again
    const was = new Map(b.rows.map((r) => [r.id, r])), has = new Set(a.rows.map((r) => r.id)), at = (r, id) => { const i = b.cols.findIndex((c) => c.id === id); return i < 0 ? null : r.cells[i]; };
    const rows = a.rows.map((r) => {
      const w = was.get(r.id);
      if (!w) return { ...r, a: F.row({ ...r.a, added: ctx.id() }) };
      return { ...r, cells: r.cells.map((c, i) => { const q = at(w, a.cols[i].id); return q ? marked(q, c, ctx) : c; }) };
    });
    b.rows.forEach((r, i) => {
      if (has.has(r.id) || ctx.own(r.a?.added)) return;
      const back = i ? rows.findIndex((q) => q.id === b.rows[i - 1].id) + 1 : 0;
      rows.splice(back, 0, { ...r, a: F.row({ ...r.a, removed: r.a?.removed || ctx.id() }), cells: a.cols.map((c) => at(r, c.id) || [F.empty()]) });
    });
    return { ...a, rows };
  }

  /** Both the text and the footnotes. */
  function both(old, now, ctx) {
    const blocks = marked(old.blocks, now.blocks, ctx), notes = new Map(now.notes), ids = new Set();
    for (const b of blocks) for (const n of factsOf(b).notes) ids.add(n);
    for (const n of ids) { const p = old.notes.get(n), q = now.notes.get(n); if (p && q && p !== q) notes.set(n, marked(p, q, ctx)); else if (!q && p) notes.set(n, p); }
    const lists = M.unique([blocks, ...notes.values()]); // what was moved into a cell is there and, as removed, where it was
    return { ...now, blocks: lists[0], notes: new Map([...notes.keys()].map((n, i) => [n, lists[i + 1]])), pics: new Map([...old.pics, ...now.pics]) };
  }

  /**
   * The edit `out` = { doc, sel } that was just made to `old`, as a suggestion of `by`. What somebody adds to a suggestion of their own a
   * little later belongs to the same one. `sel` is where the cursor was before.
   */
  function suggest(old, out, { by = '', at = Date.now(), sel = null } = {}) {
    if (out.doc.blocks === old.blocks && out.doc.notes === old.notes) return out;
    const own = (id) => !!id && old.suggestions.get(id)?.by === by, mine = own; let made = null, looked = null;
    const near = () => {
      if (made) return made;
      const fresh = (id) => (mine(id) && at - old.suggestions.get(id).at < 6e5 ? id : null);
      for (const p of sel ? [sel.h, sel.a] : []) {
        const b = D.edit.get(old, p.id);
        if (!b || !isPara(b)) continue;
        for (const r of [F.slice(b.runs, Math.max(0, p.at - 1), p.at)[0], F.slice(b.runs, p.at, p.at + 1)[0], !p.at && b]) { const id = r && r.a && (fresh(r.a.added) || fresh(r.a.removed)); if (id) return made = id; }
      }
      return made = newId();
    };
    const ctx = { id: near, look: () => (looked ??= newId()), own, calm: () => {}, spot: out.sel?.h, over: sel && sel.a.id === sel.h.id && sel.a.at !== sel.h.at ? { id: sel.h.id, from: Math.min(sel.a.at, sel.h.at), to: Math.max(sel.a.at, sel.h.at) } : null }, doc = both(old, out.doc, ctx), suggestions = new Map(out.doc.suggestions);
    for (const id of [made, looked]) if (id) suggestions.set(id, { by, at: suggestions.get(id)?.at || at });
    const next = { ...doc, suggestions }, h = ctx.found || out.sel?.h;
    return { doc: next, sel: D.edit.inside(next, D.edit.shut(out.sel) ? { a: h, h } : out.sel) };
  }
  /** Past letters that are only still there because their removal is a suggestion, so that Backspace goes on with the next one. */
  function hop(doc, p, d) {
    const b = D.edit.get(doc, p.id);
    let { at } = p;
    for (;;) { const r = d < 0 ? at > 0 && F.slice(b.runs, at - 1, at)[0] : F.slice(b.runs, at, at + 1)[0]; if (!r || !r.a.removed) return { id: p.id, at }; at += d; }
  }

  // ---- two documents that may have nothing to do with each other ----------------------------------------------------------------

  const key = (b) => (b.kind === 'p' ? factsOf(b).text.replace(/\s+/g, ' ').trim() : `${b.kind} ${factsOf(b).text}`);
  const words = (s) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  function close(p, q) {
    if (p.kind !== q.kind) return false;
    if (p.kind !== 'p') return true;
    const [x, y] = [p, q].map((b) => words(key(b)));
    let n = 0;
    for (const w of x) if (y.has(w)) n++;
    return n * 2 > Math.max(x.size, y.size);
  }
  /** Pairs of two lists that say the same or nearly the same, in order. */
  function pairs(x, y) {
    const names = new Map(), name = (b) => { const k = key(b); if (!names.has(k)) names.set(k, names.size); return names.get(k); }, out = [];
    const sure = M.common(x.map(name), y.map(name), 3000) || [];
    let i0 = 0, j0 = 0;
    for (const [i, j] of [...sure, [x.length, y.length]]) {
      for (let q = j0, from = i0; q < j; q++) for (let o = from; o < i; o++) if (close(x[o], y[q])) { out.push([x[o], y[q]]); from = o + 1; break; }
      if (i < x.length) out.push([x[i], y[j]]);
      i0 = i + 1; j0 = j + 1;
    }
    return out;
  }
  /** `now` with the names that the same paragraphs have in `old`. A Word file that is taken in twice has new ones each time. */
  function named(old, now) {
    const has = new Set(old.map((b) => b.id)), mine = new Set(now.map((b) => b.id)), to = new Map();
    for (const [o, q] of pairs(old.filter((b) => !mine.has(b.id)), now.filter((b) => !has.has(b.id)))) to.set(q, o);
    return now.map((b) => {
      const o = to.get(b);
      if (!o) return b;
      if (b.kind !== 'table') return { ...b, id: o.id };
      const line = (r) => ({ kind: 'p', id: r.id, a: F.NORMAL, runs: [run(r.cells.map((c) => c.map((p) => factsOf(p).text).join(' ')).join(' ') || '-')], r }), rows = new Map(pairs(o.rows.map(line), b.rows.map(line)).map(([p, q]) => [q.r, p.r]));
      const cols = b.cols.map((c, i) => (o.cols.length === b.cols.length ? { ...c, id: o.cols[i].id } : c));
      return { ...b, id: o.id, cols, rows: b.rows.map((r) => { const w = rows.get(r); return { ...r, id: w ? w.id : r.id, looks: r.looks && Object.fromEntries(Object.entries(r.looks).map(([k, a]) => [cols[b.cols.findIndex((c) => c.id === k)]?.id || k, a])), cells: r.cells.map((l, i) => (w && w.cells[i] && cols.length === o.cols.length ? named(w.cells[i], l) : l)) }; }) };
    });
  }
  /** `now` with everything marked that is different from `old`. Edits next to each other are one, and the others can be settled by themselves. */
  function compare(old, now, { by = '', at = 0 } = {}) {
    // What was suggested in either of them counts as done, as it is shown there too.
    const [b, a] = [old, now].map((d) => (d.suggestions.size ? D.edit.settleAll(d, () => true, true) : d)), suggestions = new Map();
    let id = null, looked = null;
    const make = () => { const n = newId(); suggestions.set(n, { by, at }); return n; };
    const ctx = { words: true, id: () => (id ??= make()), look: () => (looked ??= make()), own: () => false, calm: () => { id = looked = null; } }, names = named(b.blocks, a.blocks);
    return { ...both(b, { ...a, blocks: names }, ctx), suggestions };
  }

  D.review = { compare, suggest, hop, marked };
  /** Two files as one that shows what is different. Gives bytes, so that Drive can show it for two versions of a file. */
  D.compare = (old, now, who) => F.write(compare(F.read(old), F.read(now), who));
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
