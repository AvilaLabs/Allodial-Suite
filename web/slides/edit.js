// Every change that can be made to a deck, apart from typing. Each takes a deck and gives a new one. Nothing here touches the page.
'use strict';
(() => {
  const S = typeof module !== 'undefined' ? require('./format.js') : Slides;
  if (typeof module !== 'undefined') { require('./themes.js'); require('./merge.js'); }
  const F = S.format, T = S.themes, { round, newId } = F, { gather } = S.merging, E = F.edit;
  const TEXTS = ['body', 'body2', 'body3', 'body4'], HOLDERS = ['title', 'subtitle', ...TEXTS, 'caption', 'picture', 'picture2'];

  // ---- where things are ---------------------------------------------------------------------------------------------

  const spin = ([x, y], [cx, cy], turn) => { const r = turn * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]; };
  const middle = ([x, y, w, h]) => [x + w / 2, y + h / 2];
  /** The four corners of a box that is turned, from the top left one on. */
  const corners = (b, turn = 0) => { const [x, y, w, h] = b, l = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; return turn ? l.map((p) => spin(p, middle(b), turn)) : l; };
  const around = (points) => { const x = points.map((p) => p[0]), y = points.map((p) => p[1]), a = Math.min(...x), b = Math.min(...y); return [a, b, Math.max(...x) - a, Math.max(...y) - b]; };
  const boundsOf = (deck, slide, objects) => around(objects.flatMap((o) => corners(T.boxOf(deck, slide, o), o.a.turn)));
  /** Where a line begins and ends. */
  const endsOf = ({ box: [x, y, w, h], a: { flip = '' } }) => { const l = flip.includes('h'), u = flip.includes('v'); return [[l ? x + w : x, u ? y + h : y], [l ? x : x + w, u ? y : y + h]]; };
  function lineOf(o, [x0, y0], [x1, y1]) {
    const a = { ...o.a }, flip = (x1 < x0 ? 'h' : '') + (y1 < y0 ? 'v' : '');
    if (flip) a.flip = flip; else delete a.flip;
    return { ...o, box: [Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)].map(round), a: tidy(a) };
  }
  /** The places on the edge of an object that a line can hold on to: top, left, bottom, right. */
  const sides = (b, turn) => { const [x, y, w, h] = b; return [[x + w / 2, y], [x, y + h / 2], [x + w / 2, y + h], [x + w, y + h / 2]].map((p) => spin(p, middle(b), turn || 0)); };
  const tidy = (a) => F.take(a, F.OBJECT, F.OWN);
  const sided = (a, change) => { const out = { ...a, ...change }; for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k]; return tidy(out); };

  // ---- one slide, some objects ------------------------------------------------------------------------------------------

  const slideAt = (deck, id) => deck.slides.find((s) => s.id === id);
  const swapSlide = (deck, slide) => ({ ...deck, slides: deck.slides.map((s) => (s.id === slide.id ? slide : s)) });
  const set = (deck, sid, change) => { const s = slideAt(deck, sid), t = s && change(s); return !t || t === s ? deck : swapSlide(deck, t); };
  /** Changes some objects of a slide, and brings the lines along that hold on to them. */
  const change = (deck, sid, ids, f) => set(deck, sid, (s) => { let some = false; const want = new Set(ids), objects = s.objects.map((o) => { if (!want.has(o.id)) return o; const p = f(o, s); if (p !== o) some = true; return p; }); return some ? follow(deck, { ...s, objects }) : s; });
  const props = (deck, sid, ids, c) => change(deck, sid, ids, (o) => ({ ...o, a: sided(o.a, typeof c === 'function' ? c(o) : c) }));
  const placed = (deck, s, o) => (o.box ? o : { ...o, box: T.boxOf(deck, s, o) });
  function follow(deck, s) {
    if (!s.objects.some((o) => o.a.tie0 || o.a.tie1)) return s;
    const by = new Map(s.objects.map((o) => [o.id, o])), at = (t) => { const o = t && by.get(t[0]); return o && o.kind !== 'line' ? sides(T.boxOf(deck, s, o), o.a.turn)[t[1]] : null; };
    return { ...s, objects: s.objects.map((o) => {
      if (o.kind !== 'line' || !(o.a.tie0 || o.a.tie1)) return o;
      const ends = endsOf(o), p = at(o.a.tie0), q = at(o.a.tie1), a = { ...o.a };
      if (!p) delete a.tie0; if (!q) delete a.tie1;
      const n = lineOf({ ...o, a }, p || ends[0], q || ends[1]);
      return F.same(n, o) ? o : n;
    }) };
  }
  const moveBy = (deck, sid, ids, dx, dy) => change(deck, sid, ids, (o, s) => { const [x, y, w, h] = T.boxOf(deck, s, o); return { ...o, box: [x + dx, y + dy, w, h].map(round) }; });
  /** Everything that was inside of the box `from` is stretched into the box `to`. */
  function stretch(deck, sid, ids, from, to) {
    const kx = from[2] ? to[2] / from[2] : 1, ky = from[3] ? to[3] / from[3] : 1, at = ([x, y]) => [to[0] + (x - from[0]) * kx, to[1] + (y - from[1]) * ky];
    return change(deck, sid, ids, (o, s) => {
      const b = T.boxOf(deck, s, o);
      if (o.kind === 'line') return lineOf(o, ...endsOf(o).map(at));
      const [cx, cy] = at(middle(b)), side = Math.abs(((o.a.turn || 0) % 180) - 90) < 45, w = b[2] * (side ? ky : kx), h = b[3] * (side ? kx : ky);
      return { ...o, box: [cx - w / 2, cy - h / 2, w, h].map(round) };
    });
  }
  /** Turns objects around a point, by default the middle of them all. */
  function turnBy(deck, sid, ids, d, c) {
    const s = slideAt(deck, sid), all = s.objects.filter((o) => ids.includes(o.id));
    if (!all.length) return deck;
    const mid = c || middle(all.length === 1 ? T.boxOf(deck, s, all[0]) : boundsOf(deck, s, all));
    return change(deck, sid, ids, (o) => {
      if (o.kind === 'line') return lineOf(o, ...endsOf(o).map((p) => spin(p, mid, d)));
      const b = T.boxOf(deck, s, o), [x, y] = spin(middle(b), mid, d), turn = round((((o.a.turn || 0) + d) % 360 + 360) % 360);
      return { ...o, box: [x - b[2] / 2, y - b[3] / 2, b[2], b[3]].map(round), a: sided(o.a, { turn: turn || undefined }) };
    });
  }
  /** Turns objects over, left to right (`h`) or top to bottom (`v`). */
  function flip(deck, sid, ids, way) {
    const s = slideAt(deck, sid), all = s.objects.filter((o) => ids.includes(o.id)), b = boundsOf(deck, s, all), h = way === 'h', at = ([x, y]) => (h ? [2 * b[0] + b[2] - x, y] : [x, 2 * b[1] + b[3] - y]);
    return change(deck, sid, ids, (o) => {
      if (o.kind === 'line') return lineOf(o, ...endsOf(o).map(at));
      const q = T.boxOf(deck, s, o), [x, y] = at(middle(q)), now = o.a.flip || '', f = (['h', 'v'].map((c) => (now.includes(c) !== (c === way) ? c : '')).join('')) || undefined;
      return { ...o, box: [x - q[2] / 2, y - q[3] / 2, q[2], q[3]].map(round), a: sided(o.a, { flip: o.kind === 'table' || o.kind === 'text' ? undefined : f, turn: o.a.turn ? round((360 - o.a.turn) % 360) || undefined : undefined }) };
    });
  }

  /** Selected objects as the pieces they move in: a whole group counts as one. */
  function pieces(slide, ids) {
    const out = new Map();
    for (const o of slide.objects) if (ids.includes(o.id)) { const g = o.a.group?.[0], all = g && slide.objects.filter((p) => p.a.group?.[0] === g).every((p) => ids.includes(p.id)), k = all ? 'g ' + g : o.id; if (!out.has(k)) out.set(k, []); out.get(k).push(o); }
    return [...out.values()];
  }
  /** Lines things up. A single one lines up with the slide. */
  function align(deck, sid, ids, how) {
    const s = slideAt(deck, sid), all = pieces(s, ids);
    if (!all.length) return deck;
    const [x, y, w, h] = all.length === 1 ? [0, 0, ...deck.size] : boundsOf(deck, s, all.flat());
    for (const p of all) {
      const b = boundsOf(deck, s, p), dx = { left: x - b[0], center: x + w / 2 - b[0] - b[2] / 2, right: x + w - b[0] - b[2] }[how] || 0, dy = { top: y - b[1], middle: y + h / 2 - b[1] - b[3] / 2, bottom: y + h - b[1] - b[3] }[how] || 0;
      if (dx || dy) deck = moveBy(deck, sid, p.map((o) => o.id), dx, dy);
    }
    return deck;
  }
  /** Gives three or more pieces the same space between them, `x` across or `y` down. */
  function distribute(deck, sid, ids, axis) {
    const s = slideAt(deck, sid), i = axis === 'y' ? 1 : 0, all = pieces(s, ids).map((p) => ({ p, b: boundsOf(deck, s, p) })).sort((a, b) => a.b[i] + a.b[i + 2] / 2 - b.b[i] - b.b[i + 2] / 2);
    if (all.length < 3) return deck;
    const last = all[all.length - 1].b, gap = (last[i] + last[i + 2] - all[0].b[i] - all.reduce((n, q) => n + q.b[i + 2], 0)) / (all.length - 1);
    let at = all[0].b[i];
    for (const { p, b } of all) { const d = at - b[i]; if (Math.abs(d) > 0.004) deck = moveBy(deck, sid, p.map((o) => o.id), i ? 0 : d, i ? d : 0); at += b[i + 2] + gap; }
    return deck;
  }
  const group = (deck, sid, ids) => { const g = newId(); return ids.length < 2 ? deck : set(deck, sid, (s) => { const last = s.objects.findLastIndex((o) => ids.includes(o.id)), one = (o) => ({ ...o, a: sided(o.a, { group: [g, ...(o.a.group || [])].slice(0, 12) }) }); return { ...s, objects: [...s.objects.slice(0, last + 1).filter((o) => !ids.includes(o.id)), ...s.objects.filter((o) => ids.includes(o.id)).map(one), ...s.objects.slice(last + 1)] }; }); };
  const ungroup = (deck, sid, ids) => props(deck, sid, ids, (o) => ({ group: o.a.group?.slice(1).length ? o.a.group.slice(1) : undefined }));
  /** Everything that is in the same group as one of these. */
  const withGroup = (slide, ids) => { const g = new Set(slide.objects.filter((o) => ids.includes(o.id) && o.a.group).map((o) => o.a.group[0])); return slide.objects.filter((o) => ids.includes(o.id) || g.has(o.a.group?.[0])).map((o) => o.id); };
  /** What lies in front of what: `front`, `back`, `up` or `down` by one. */
  function stack(deck, sid, ids, how) {
    return set(deck, sid, (s) => {
      const all = withGroup(s, ids), mine = s.objects.filter((o) => all.includes(o.id)), rest = s.objects.filter((o) => !all.includes(o.id));
      if (how === 'front') return { ...s, objects: [...rest, ...mine] };
      if (how === 'back') return { ...s, objects: [...mine, ...rest] };
      const units = [], seen = new Map(); // a group is stepped over as a whole
      for (const o of rest) { const g = o.a.group?.[0]; if (g && seen.has(g)) seen.get(g).push(o); else { const u = [o]; if (g) seen.set(g, u); units.push(u); } }
      const edge = how === 'up' ? s.objects.findLastIndex((o) => all.includes(o.id)) : s.objects.findIndex((o) => all.includes(o.id));
      let k = units.filter((u) => s.objects.indexOf(u[0]) < edge).length;
      k = Math.max(0, Math.min(units.length, how === 'up' ? k + 1 : k - 1));
      return { ...s, objects: [...units.slice(0, k), mine, ...units.slice(k)].flat() };
    });
  }
  function remove(deck, sid, ids) {
    return set(deck, sid, (s) => follow(deck, { ...s, objects: s.objects.filter((o) => !ids.includes(o.id)), steps: s.steps.filter((t) => !ids.includes(t.a.on)) }));
  }
  const add = (deck, sid, ...objects) => set(deck, sid, (s) => ({ ...s, objects: [...s.objects, ...objects] }));

  // ---- text as a whole ---------------------------------------------------------------------------------------------------------

  const everywhere = (blocks) => { const last = blocks[blocks.length - 1]; return { a: { id: blocks[0].id, at: 0 }, h: { id: last.id, at: F.docs.length(last.runs) } }; };
  const asDoc = (blocks) => F.docs.make({ blocks }), END = F.para('end', F.docs.NORMAL, []);
  /** Changes every paragraph of an object, also in the cells of a table. */
  function paras(o, f) {
    if (o.text) return { ...o, text: o.text.map(f) };
    if (o.table) return { ...o, table: { ...o.table, rows: o.table.rows.map((r) => ({ ...r, cells: r.cells.map((c) => c.map(f)) })) } };
    return o;
  }
  const lookAll = (o, c) => paras(o, (p) => F.para(p.id, p.a, F.docs.join(p.runs.map((r) => F.run(r.t, F.look({ ...r.a, ...(typeof c === 'function' ? c(r.a) : c) }))))));
  const shapeAll = (o, c) => paras(o, (p) => F.para(p.id, F.shape({ ...p.a, ...(typeof c === 'function' ? c(p.a) : c) }), p.runs));
  /** An object that had its place and look from a layout gets them for itself, so it can go anywhere. */
  function loosen(deck, slide, o) {
    if (!o.a.role) return o;
    const s = T.styleOf(deck, slide, o), a = sided(o.a, { role: undefined, ...(o.text ? { across: s.across === 'top' ? undefined : s.across, pad: s.pad.some(Boolean) ? s.pad : undefined } : {}) }), out = { ...o, a, box: T.boxOf(deck, slide, o) };
    if (!o.text) return out;
    return { ...out, text: o.text.map((p) => F.para(p.id, F.shape({ ...p.a, align: p.a.align || (s.align === 'left' ? undefined : s.align), line: p.a.line || s.line, below: p.a.below ?? (s.below || undefined) }), p.runs.map((r) => F.run(r.t, F.look({ ...r.a, pt: r.a.pt || T.sizeAt(s, p.a.level), ink: r.a.ink || (s.ink === 'ink' ? undefined : s.ink), bold: r.a.bold ?? (s.weight >= 600 ? 1 : undefined), face: r.a.face || (s.face === (deck.theme.body || T.themeOf(deck).body) ? undefined : s.face) }))))) };
  }

  // ---- slides ----------------------------------------------------------------------------------------------------------------------

  /** The empty objects of a layout. They are named by their role, so two computers that add the same one agree. */
  function holders(deck, layout, taken = new Set()) {
    const { roles } = T.layoutOf(deck, layout);
    return HOLDERS.filter((r) => roles[r]).map((r) => {
      const id = taken.has(r) ? newId() : r;
      return F.object({ id, kind: r.startsWith('picture') ? 'pic' : 'text', a: { role: r }, text: [F.para('p', F.shape(roles[r].list ? { list: roles[r].list } : {}), [])] });
    });
  }
  const isEmpty = (o) => !!o.a.role && (o.kind === 'pic' ? !o.a.pic : o.kind === 'text' && !F.wordsOf(o).trim());
  const newSlide = (deck, layout = 'content') => ({ id: newId(), layout, a: {}, objects: holders(deck, layout), notes: F.readText([], undefined, 'notes'), steps: [] });
  const insert = (deck, at, ...slides) => ({ ...deck, slides: [...deck.slides.slice(0, at), ...slides, ...deck.slides.slice(at)] });
  /** Another layout for some slides. What is written stays: the text of one column goes into the next one that there is. */
  function setLayout(deck, sids, layout) {
    const { roles } = T.layoutOf(deck, layout);
    return { ...deck, slides: deck.slides.map((s) => {
      if (!sids.includes(s.id) || s.layout === layout) return s;
      const had = new Map(s.objects.filter((o) => o.a.role && !isEmpty(o)).map((o) => [o.a.role, o])), to = new Map(), free = new Set(HOLDERS.filter((r) => roles[r]));
      for (const r of had.keys()) if (free.has(r)) { to.set(had.get(r).id, r); free.delete(r); }
      for (const [r, o] of had) if (!to.has(o.id)) { const kin = r.startsWith('picture') ? ['picture', 'picture2'] : r === 'title' ? [] : [...TEXTS, 'subtitle', 'caption'], next = kin.find((k) => free.has(k)); if (next) { to.set(o.id, next); free.delete(next); } }
      const stay = s.objects.filter((o) => !isEmpty(o)).map((o) => (!o.a.role ? o : to.has(o.id) ? { ...o, box: null, a: sided(o.a, { role: to.get(o.id) }) } : loosen(deck, s, o)));
      const more = holders(deck, layout, new Set(stay.map((o) => o.id))).filter((o) => free.has(o.a.role)), last = stay.findLastIndex((o) => o.a.role) + 1, next = { ...s, layout, objects: [...stay.slice(0, last), ...more, ...stay.slice(last)] };
      return follow(deck, { ...next, steps: s.steps.filter((t) => next.objects.some((o) => o.id === t.a.on)) });
    }) };
  }
  /** Another theme for the whole deck. Layouts that came with a file from elsewhere are replaced by the ones of the theme. */
  function setTheme(deck, theme) {
    const next = { ...deck, theme: F.readTheme(theme), layouts: new Map() }, there = T.themeOf(next).layouts;
    return { ...next, slides: deck.slides.map((s) => {
      const l = deck.layouts.get(s.layout), kind = l ? l.a.kind : s.layout in there ? s.layout : 'blank';
      if (!l) return follow(next, kind === s.layout ? s : { ...s, layout: kind });
      const { roles } = there[kind];
      return follow(next, { ...s, layout: kind, a: F.take({ ...s.a, bare: undefined }, F.SLIDE, { ...F.OWN, layout: 1 }), objects: s.objects.map((o) => (!o.a.role ? o : roles[o.a.role] ? { ...o, box: null, a: sided(o.a, { pad: undefined, across: undefined }) } : loosen(deck, s, o))) });
    }) };
  }
  const rename = (deck, s) => { let id = s.id; const has = new Set(deck.slides.map((x) => x.id)); if (has.has(id)) id = newId(); return { ...s, id }; };
  /** Copies right after the last one. The objects keep their names, so that they glide from one slide to the other. */
  function duplicate(deck, sids) {
    const at = deck.slides.findLastIndex((s) => sids.includes(s.id)) + 1, copies = deck.slides.filter((s) => sids.includes(s.id)).map((s) => ({ ...s, id: newId() }));
    return { deck: insert(deck, at, ...copies), ids: copies.map((s) => s.id) };
  }
  function removeSlides(deck, sids) {
    const slides = deck.slides.filter((s) => !sids.includes(s.id));
    return { ...deck, slides: slides.length ? slides : [newSlide(deck, 'title')] };
  }
  /** Moves slides in front of the one that is number `to` now. */
  function moveSlides(deck, sids, to) {
    const mine = deck.slides.filter((s) => sids.includes(s.id)), at = deck.slides.slice(0, to).filter((s) => !sids.includes(s.id)).length, rest = deck.slides.filter((s) => !sids.includes(s.id));
    return { ...deck, slides: [...rest.slice(0, at), ...mine, ...rest.slice(at)] };
  }
  const slideProps = (deck, sids, c) => ({ ...deck, slides: deck.slides.map((s) => (sids.includes(s.id) ? { ...s, a: F.take({ ...s.a, ...c }, F.SLIDE, { ...F.OWN, layout: 1 }) } : s)) });

  // ---- copying ------------------------------------------------------------------------------------------------------------------------

  /** Objects or slides as a small deck of their own, for the clipboard. */
  function copy(deck, sid, ids) {
    const s = slideAt(deck, sid), all = s.objects.filter((o) => ids.includes(o.id) && !isEmpty(o)).map((o) => placed(deck, s, o));
    return F.write({ ...deck, seen: {}, odd: new Map(), more: { clip: 'objects' }, slides: [{ ...s, objects: all, notes: F.readText([], undefined, 'notes'), steps: [] }] });
  }
  const copySlides = (deck, sids) => F.write({ ...deck, seen: {}, odd: new Map(), more: { clip: 'slides' }, slides: deck.slides.filter((s) => sids.includes(s.id)) });
  const sameTheme = (a, b) => JSON.stringify(a.theme) === JSON.stringify(b.theme);
  /** Puts copied objects on a slide. If something lies in the same place already, they come a little beside it. */
  function pasteObjects(deck, sid, from) {
    const s = slideAt(deck, sid), t = from.slides[0], names = new Map(), groups = new Map(), has = new Set(s.objects.map((o) => o.id));
    const free = (o) => { const mine = o.a.role && T.layoutOf(deck, s).roles[o.a.role] && s.objects.find((p) => p.a.role === o.a.role); return !!mine && isEmpty(mine) && s.id !== t.id; };
    const gone = new Set();
    let list = t.objects.map((o) => {
      const id = has.has(o.id) ? newId() : o.id;
      names.set(o.id, id); has.add(id);
      const g = o.a.group?.map((x) => { if (!groups.has(x)) groups.set(x, newId()); return groups.get(x); });
      let p = { ...o, id, a: sided(o.a, { group: g }) };
      if (free(o)) { gone.add(o.a.role); const home = T.boxOf(from, t, { ...o, box: null }); if (F.round(home[0]) === o.box[0] && F.round(home[1]) === o.box[1]) p = { ...p, box: null }; } else p = loosen(from, t, p);
      return p;
    }).map((o) => { const re = (k) => (o.a[k] && names.has(o.a[k][0]) ? [names.get(o.a[k][0]), o.a[k][1]] : undefined); return o.kind === 'line' ? { ...o, a: sided(o.a, { tie0: re('tie0'), tie1: re('tie1') }) } : o; });
    const at = (o) => JSON.stringify(o.box), there = new Set(s.objects.map((o) => at(placed(deck, s, o))));
    let d = 0;
    while (list.some((o) => o.box && there.has(at({ box: [o.box[0] + d, o.box[1] + d, o.box[2], o.box[3]].map(round) })))) d += 12;
    if (d) list = list.map((o) => (o.box ? { ...o, box: [o.box[0] + d, o.box[1] + d, o.box[2], o.box[3]].map(round) } : o));
    const pics = new Map(deck.pics);
    for (const [k, v] of from.pics) if (!pics.has(k)) pics.set(k, v);
    const next = set({ ...deck, pics }, sid, (x) => ({ ...x, objects: [...x.objects.filter((o) => !(gone.has(o.a.role) && isEmpty(o))), ...list] }));
    return { deck: next, ids: list.map((o) => o.id) };
  }
  /** Puts copied slides after number `at`. They take on the theme of this deck. */
  function pasteSlides(deck, at, from) {
    const here = sameTheme(deck, from) || !from.layouts.size ? from : setTheme(from, deck.theme), pics = new Map(deck.pics), layouts = new Map(deck.layouts), ids = [];
    for (const [k, v] of from.pics) if (!pics.has(k)) pics.set(k, v);
    for (const [k, v] of here.layouts) if (!layouts.has(k)) layouts.set(k, v);
    const out = insert({ ...deck, pics, layouts }, at, ...here.slides.map((s) => { const t = rename(deck, s); ids.push(t.id); return t; }));
    return { deck: out, ids };
  }

  // ---- building up -----------------------------------------------------------------------------------------------------------------------

  const setSteps = (deck, sid, f) => set(deck, sid, (s) => ({ ...s, steps: f(s.steps).map((t) => ({ id: t.id, a: { how: 'appear', ...F.take(t.a, F.STEP, { id: 1 }) } })) }));
  /** The steps of a slide, as lists of what happens at each click: [[{ step, para }], …]. Text by paragraph is one click for each. */
  function clicks(slide) {
    const out = [[]];
    let first = true;
    for (const st of slide.steps) {
      const o = slide.objects.find((x) => x.id === st.a.on);
      if (!o) continue;
      const parts = st.a.by === 'para' && o.text ? topParas(o.text) : [null];
      parts.forEach((para, i) => {
        if (!st.a.start || i > 0) out.push([]);
        out[out.length - 1].push({ step: st, para, after: i === 0 && st.a.start === 'after' });
        first = false;
      });
    }
    return first ? [[]] : out;
  }
  /** Paragraphs in the parts in which they appear: one with everything that lies deeper below it. */
  function topParas(text) {
    const out = [];
    for (const p of text) { if (!p.runs.length && !out.length) continue; if (out.length && ((p.a.level || 0) > 0 || !p.runs.length)) out[out.length - 1].push(p.id); else out.push([p.id]); }
    return out.length ? out : [text.map((p) => p.id)];
  }

  // ---- finding -----------------------------------------------------------------------------------------------------------------------------

  /** Where some words are: [{ slide, on: an object or null for the notes, id, from, to }]. */
  function find(deck, words, o) {
    const out = [];
    for (const s of deck.slides) {
      for (const x of s.objects) for (const m of E.search(asDoc(x.text || (x.table ? [x.table, END] : [END])), words, o)) out.push({ slide: s.id, on: x.id, ...m });
      for (const m of E.search(asDoc(s.notes), words, o)) out.push({ slide: s.id, on: null, ...m });
    }
    return out;
  }
  function replace(deck, found, text) {
    return { ...deck, slides: deck.slides.map((s) => {
      const mine = found.filter((m) => m.slide === s.id);
      if (!mine.length) return s;
      const swap = (blocks, on) => { const l = mine.filter((m) => m.on === on); return l.length ? E.replace(asDoc(blocks), l, text).blocks : blocks; };
      return { ...s, notes: swap(s.notes, null), objects: s.objects.map((o) => (o.text ? { ...o, text: swap(o.text, o.id) } : o.table ? { ...o, table: swap([o.table, END], o.id)[0] } : o)) };
    }) };
  }

  /** A table with as many rows and columns. */
  function newTable(rows, cols) {
    const cell = () => [F.para(newId(), F.docs.NORMAL, [])];
    return { id: 'table', kind: 'table', a: F.table({ head: 1, lines: 'rows' }), cols: Array.from({ length: cols }, () => ({ id: newId(), w: 100, a: F.docs.col({}) })), rows: Array.from({ length: rows }, () => ({ id: newId(), a: F.row({}), looks: {}, cells: Array.from({ length: cols }, cell) })) };
  }

  S.edit = { HOLDERS, TEXTS, END, spin, middle, corners, around, boundsOf, endsOf, lineOf, sides, sided, slideAt, swapSlide, set, change, props, placed, follow, moveBy, stretch, turnBy, flip, pieces, align, distribute, group, ungroup, withGroup, stack, remove, add, everywhere, asDoc, paras, lookAll, shapeAll, loosen,
    holders, isEmpty, newSlide, insert, setLayout, setTheme, duplicate, removeSlides, moveSlides, slideProps, copy, copySlides, pasteObjects, pasteSlides, setSteps, clicks, topParas, find, replace, newTable };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
