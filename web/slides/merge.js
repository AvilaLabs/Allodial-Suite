// Puts the edits of two versions of a deck into one, given the version both were made from. Nothing here touches the page.
//
// It goes slide by slide, object by object, and there setting by setting. Text and tables are merged by the letters, with the
// same functions as in Docs. The two versions are first put in an order that only depends on their bytes, so it can't matter
// which one is called the first.
'use strict';
(() => {
  const S = typeof module !== 'undefined' ? require('./format.js') : Slides, F = S.format, D = typeof module !== 'undefined' ? require('../docs/merge.js') : Docs;
  const M = D.merging, { order, weave } = M, { objectLine, slideLine, layoutLine, same, sameSlide, plain } = F, { equal } = F.docs;

  const one = (b, o, x) => (equal2(o, b) ? x : o); // of two changes to the same thing, the first
  const equal2 = (p, q) => p === q || (p != null && q != null && equal(p, q));
  const fields = (b, o, x) => { const out = {}; for (const k of new Set([...Object.keys(o), ...Object.keys(x)])) { const v = one(b[k], o[k], x[k]); if (v !== undefined) out[k] = v; } return out; };

  const asDoc = (blocks) => F.docs.make({ blocks });
  const alike = (p, q) => p === q || (p.length === q.length && p.every((b, i) => b === q[i] || F.docs.lineOf(b) === F.docs.lineOf(q[i])));
  /** Two texts as one. What both typed stays, also in the same place. */
  function text(b, o, x) {
    if (alike(o, x) || alike(x, b)) return o;
    if (alike(o, b)) return x;
    return M.docs(asDoc(b), asDoc(o), asDoc(x)).blocks;
  }
  const END = F.para('end', F.docs.NORMAL, []);
  function table(b, o, x) {
    const out = M.docs(...[b, o, x].map((t) => asDoc(t ? [t, END] : [END]))).blocks.find((t) => t.kind === 'table') || o;
    return out;
  }
  const NOTHING = Object.freeze({});
  const box = (b, o, x) => (b && o && x ? o.map((v, i) => one(b[i], v, x[i])) : one(b, o, x) || null);
  function object(b, o, x) {
    if (same(o, x) || (b && same(x, b))) return o;
    if (b && same(o, b)) return x;
    if (o.kind === 'other') return { ...o, raw: fields(b?.raw || NOTHING, o.raw, x.raw), box: box(b?.box, o.box, x.box) };
    // The rules put the settings back in their one order.
    const out = { id: o.id, kind: o.kind, box: box(b?.box, o.box, x.box), a: F.take(fields(b?.a || NOTHING, o.a, x.a), F.OBJECT, F.OWN) };
    if (!out.box && !out.a.role) out.box = o.box || x.box || [0, 0, 100, 60];
    if (o.text) out.text = text(b?.text || [], o.text, x.text);
    if (o.table) out.table = table(b?.table, o.table, x.table);
    return out;
  }

  /** Lists of things with an id. What one side took away stays if the other side changed it. */
  function list(b, o, x, alikes, join) {
    const [mb, mo, mx] = [b, o, x].map((l) => new Map(l.map((e) => [e.id, e])));
    const out = [];
    for (const id of weave(b.map((e) => e.id), o.map((e) => e.id), x.map((e) => e.id))) {
      const [p, q, r] = [mb.get(id), mo.get(id), mx.get(id)];
      if (q && r) out.push(...[join(p, q, r)].flat());
      else if ((q || r) && (!p || !alikes(p, q || r))) out.push(q || r);
    }
    return out;
  }
  /** What belongs together lies next to each other. */
  function gather(objects, deep = 0) {
    if (!objects.some((o) => o.a.group?.[deep])) return objects;
    const out = [], groups = new Map();
    for (const o of objects) {
      const g = o.a.group?.[deep];
      if (!g) { out.push(o); continue; }
      if (!groups.has(g)) { groups.set(g, []); out.push(groups.get(g)); }
      groups.get(g).push(o);
    }
    return out.flatMap((e) => (Array.isArray(e) ? gather(e, deep + 1) : [e]));
  }
  /** Two objects with one name that are of different kinds. Both stay. */
  const apart = (o, x) => [o, { ...x, id: F.derive(x.id, objectLine(x)) }];
  const objects = (b, o, x) => gather(list(b, o, x, same, (p, q, r) => (q.kind === r.kind ? object(p?.kind === q.kind ? p : undefined, q, r) : apart(q, r))));
  const stepLine = (s) => JSON.stringify(s);
  function slide(b, o, x) {
    if (sameSlide(o, x) || (b && sameSlide(x, b))) return o;
    if (b && sameSlide(o, b)) return x;
    const base = b || { a: NOTHING, objects: [], notes: [], steps: [] }, all = objects(base.objects, o.objects, x.objects), ids = new Set(all.map((e) => e.id));
    const steps = list(base.steps, o.steps, x.steps, (p, q) => stepLine(p) === stepLine(q), (p, q, r) => ({ id: q.id, a: { how: 'appear', ...F.take(fields(p?.a || NOTHING, q.a, r.a), F.STEP, { id: 1 }) } })).filter((s) => ids.has(s.a.on));
    return { id: o.id, layout: one(base.layout, o.layout, x.layout), a: F.take(fields(base.a, o.a, x.a), F.SLIDE, { ...F.OWN, layout: 1 }), objects: all, notes: text(base.notes, o.notes, x.notes), steps };
  }
  const theme = (b, o, x) => (o.name === x.name && o.name === b.name ? F.readTheme({ ...fields(b, o, x), colours: fields(b.colours || NOTHING, o.colours || NOTHING, x.colours || NOTHING) }) : one(b, o, x));

  /** `o` goes first where the two say different things, so callers put them in an order that everybody agrees on. */
  function decks(b, o, x) {
    const slides = list(b.slides, o.slides, x.slides, sameSlide, slide), layouts = new Map(x.layouts), odd = new Map(), pics = new Map(x.pics), seen = { ...x.seen };
    for (const [k, l] of o.layouts) { const m = layouts.get(k), p = b.layouts.get(k); layouts.set(k, m && p && layoutLine(l) === layoutLine(p) ? m : l); }
    for (const [k, v] of o.pics) if (!pics.has(k) || order(v.bytes, pics.get(k).bytes) < 0) pics.set(k, v);
    for (const [k, n] of Object.entries(o.seen)) seen[k] = Math.max(n, seen[k] || 0);
    for (const k of new Set([...o.odd.keys(), ...x.odd.keys()])) { const [p, q, r] = [b, o, x].map((d) => d.odd.get(k)), v = q && r ? fields(p || NOTHING, q, r) : one(p, q, r); if (v) odd.set(k, v); }
    const line = (s) => [F.para('t', F.docs.NORMAL, s ? [F.run(s)] : [])];
    return { size: one(b.size, o.size, x.size), theme: theme(b.theme, o.theme, x.theme), numbers: one(b.numbers, o.numbers, x.numbers), footer: plain(text(line(b.footer), line(o.footer), line(x.footer))).slice(0, 500) || undefined,
      missed: o.missed && x.missed ? o.missed : undefined, more: F.rest(fields(b.more, o.more, x.more), F.HEAD), seen, slides: slides.length ? slides : o.slides, layouts, odd, pics };
  }

  // ---- who has seen what ------------------------------------------------------------------------------------------------------
  //
  // Two people who have a deck open have often taken in what the other one wrote. `seen` says which edits a version has in it: for
  // each opening of the file, how many times it had something new to save. It is the same as in Docs.

  const NAMES = 200;
  function under(a, b) {
    let first;
    return Object.keys(a).every((k) => {
      if ((b[k] || 0) >= a[k]) return true;
      if (k in b) return false;
      if (first === undefined) { const all = Object.keys(b).sort(); first = all.length < NAMES ? '' : all[0]; }
      return k < first;
    });
  }
  const sameSeen = (a, b) => under(a.seen, b.seen) && under(b.seen, a.seen), name = (d) => JSON.stringify(Object.entries(d.seen).sort());
  /** The newest versions that two others both know everything of, among those that were kept. */
  function newest(had, one, other) {
    const sum = (d) => Object.values(d.seen).reduce((n, v) => n + v, 0), top = [];
    const fits = had.filter((d) => under(d.seen, one) && under(d.seen, other)).map((d) => [sum(d), d]).sort((a, b) => b[0] - a[0]);
    for (const [, d] of fits) if (!top.some((t) => under(d.seen, t.seen))) top.push(d);
    return top.length ? top.sort((a, b) => (name(a) < name(b) ? -1 : 1)) : [had[0]];
  }
  /** Several versions as one, each two of them merged from what they have in common. */
  const base = (had, top) => top.reduce((a, b) => decks(base(had, newest(had, a.seen, b.seen)), a, b));
  const bare = (d) => F.write({ ...d, seen: {} });
  /** What somebody has open and what somebody else saved, as one. Who has everything already doesn't merge again. */
  function meet(had, mine, other) {
    const old = under(other.seen, mine.seen), ahead = under(mine.seen, other.seen);
    if (old && ahead) return order(bare(mine), bare(other)) <= 0 ? mine : other;
    if (old || ahead) return old ? mine : other;
    const [a, b] = order(bare(mine), bare(other)) <= 0 ? [mine, other] : [other, mine];
    return decks(base(had, newest(had, a.seen, b.seen)), a, b);
  }

  const bytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
  /** Changed without an editor that counts, so the versions don't say anything about it. */
  const uncounted = (b, x, y) => sameSeen(b, x) || sameSeen(b, y);
  function merge(from, first, other, older = []) {
    from = bytes(from); first = bytes(first); other = bytes(other);
    if (!order(first, other) || !order(other, from)) return first;
    if (!order(first, from)) return other;
    if (order(first, other) > 0) [first, other] = [other, first];
    const [b, x, y] = [from, first, other].map(F.read);
    return F.write(uncounted(b, x, y) ? decks(b, x, y) : meet([...older.map((o) => F.read(bytes(o))), b], x, y));
  }
  merge.wants = (from, first, other) => {
    const [b, x, y] = [from, first, other].map((d) => F.read(bytes(d)));
    if (uncounted(b, x, y) || under(x.seen, y.seen) || under(y.seen, x.seen)) return false;
    const both = {};
    for (const [k, n] of Object.entries(x.seen)) if (y.seen[k]) both[k] = Math.min(n, y.seen[k]);
    return !sameSeen(b, { seen: both });
  };

  S.merge = merge;
  S.merging = { decks, meet, text, gather, order, name, NAMES };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
