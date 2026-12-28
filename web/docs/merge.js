// Puts the edits of two versions into one, given the version both were made from. Nothing here touches the page.
//
// The two versions are first put in an order that only depends on their bytes, so it can't matter which one is called the
// first. A document is then a row of letters with a mark before every paragraph. Both versions are laid against the old one,
// which tells for each letter whether it was kept, and what was typed between two of them. A split paragraph is a mark that
// was typed, and two joined ones are a mark that was deleted, so those need nothing special.
'use strict';
(() => {
  const D = typeof module !== 'undefined' ? require('./format.js') : Docs, F = D.format;
  const { lineOf, factsOf, derive, para, isPara, join, run, NORMAL, PLAIN } = F;

  // ---- letters ---------------------------------------------------------------------------------------------------------

  // Letters that belong together are never separated: both halves of an emoji, accents, joined emoji. The ranges are written
  // out, because the lists a browser brings along differ from one version to the next.
  const JOINS = (c) => (c >= 0x300 && c <= 0x36f) || (c >= 0x1ab0 && c <= 0x1aff) || (c >= 0x20d0 && c <= 0x20ff) || (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0x1f3fb && c <= 0x1f3ff)
    || c === 0x200d || (c >= 0x0591 && c <= 0x05bd) || (c >= 0x064b && c <= 0x065f) || (c >= 0x093a && c <= 0x094f && c !== 0x093d) || (c >= 0x0e31 && c <= 0x0e4e && !(c > 0x0e31 && c < 0x0e34) && !(c > 0x0e3a && c < 0x0e47))
    || (c >= 0x3099 && c <= 0x309a) || (c >= 0xe0020 && c <= 0xe007f);
  const flag = (c) => c >= 0x1f1e6 && c <= 0x1f1ff;
  function letters(s) {
    const out = [];
    let last = 0, flags = 0;
    for (const ch of s) {
      const c = ch.codePointAt(0), pair = flag(c) && flags % 2 === 1;
      if (out.length && (JOINS(c) || last === 0x200d || pair)) out[out.length - 1] += ch; else out.push(ch);
      flags = flag(c) ? flags + 1 : 0;
      last = c;
    }
    return out;
  }
  const WORD = /[A-Za-z0-9_\u00aa-\u00ff\u0100-\u1fff]/; // letters that make up words with spaces between them

  /** Blocks as a row of pieces: { k: what it is, b: the mark or whole block, or t, a, o: a letter, home: its paragraph }. */
  function row(blocks) {
    const out = [];
    for (const b of blocks) {
      out.push({ k: (isPara(b) ? '\u0001' : '\u0002') + b.id, b });
      if (!isPara(b)) continue;
      for (const r of b.runs) {
        if (r.o) out.push({ k: r.o.pic ? '\u0003' + r.o.pic : r.o.note ? '\u0004' + r.o.note : '\u0005' + JSON.stringify(r.o), t: r.t, a: r.a, o: r.o, home: b });
        else for (const t of letters(r.t)) out.push({ k: t, t, a: r.a, home: b });
      }
    }
    return out;
  }

  // ---- laying one version against the old one ---------------------------------------------------------------------------------

  /** The longest way through two rows of numbers, as pairs (Myers). Gives up, with null, if they have too little in common. */
  function common(a, b, most) {
    const n = a.length, m = b.length, max = Math.min(n + m, most), off = max + 1, v = new Int32Array(2 * max + 3), steps = [];
    const down = (d, k, at) => k === -d || (k !== d && at(k - 1) < at(k + 1));
    for (let d = 0; d <= max; d++) {
      steps.push(v.slice(off - d - 1, off + d + 2));
      for (let k = -d; k <= d; k += 2) {
        let x = down(d, k, (q) => v[off + q]) ? v[off + k + 1] : v[off + k - 1] + 1;
        while (x < n && x - k < m && a[x] === b[x - k]) x++;
        v[off + k] = x;
        if (x < n || x - k < m) continue;
        const pairs = [];
        for (let i = n, j = m, e = d; e >= 0; e--) {
          const at = (q) => steps[e][q + e + 1], q = i - j, from = down(e, q, at) ? q + 1 : q - 1, pi = at(from), pj = pi - from;
          while (i > pi && j > pj) pairs.push([--i, --j]);
          i = pi; j = pj;
        }
        return closer(a, b, pairs.reverse());
      }
    }
    return null;
  }

  const runsOf = (pairs) => { const out = []; for (const [i, j] of pairs) { const l = out[out.length - 1]; if (l && l[0] + l[2] === i && l[1] + l[2] === j) l[2]++; else out.push([i, j, 1]); } return out; };
  /** There are often several ways that are equally long. This moves pieces next to their neighbours where it can, so that what was
      typed in one go is seen as one. */
  function closer(a, b, pairs) {
    const runs = runsOf(pairs), equal = (i, j, n) => { for (let k = 0; k < n; k++) if (a[i + k] !== b[j + k]) return false; return true; };
    for (let r = 0; r < runs.length; r++) {
      const [i, j, n] = runs[r], next = runs[r + 1], last = runs[r - 1];
      if (next && next[0] === i + n && next[1] - n >= j && equal(i, next[1] - n, n)) { next[0] = i; next[1] -= n; next[2] += n; runs.splice(r--, 1); }
      else if (last && last[0] + last[2] === i && equal(i, last[1] + last[2], n)) { last[2] += n; runs.splice(r--, 1); }
    }
    return runs.flatMap(([i, j, n]) => Array.from({ length: n }, (_, k) => [i + k, j + k]));
  }

  /** Which piece of `a` each piece of `b` is, or -1. Never goes backwards. */
  function align(a, b) {
    const to = new Int32Array(b.length).fill(-1), where = new Map();
    a.forEach((p, i) => { if (p.b) where.set(p.k, i); });
    let i0 = 0, j0 = 0;
    for (let j = 0; j < b.length; j++) {
      if (!b[j].b) continue;
      const i = where.get(b[j].k);
      if (i === undefined || i < i0) continue;
      between(a, b, i0, i, j0, j, to);
      to[j] = i;
      i0 = i + 1; j0 = j + 1;
    }
    between(a, b, i0, a.length, j0, b.length, to);
    return to;
  }
  function between(a, b, i0, i1, j0, j1, to) {
    if (i0 === i1 || j0 === j1) return;
    // Whole words first. Comparing letters only would find the same few letters in words that have nothing to do with each other.
    const names = new Map(), name = (s) => { if (!names.has(s)) names.set(s, names.size); return names.get(s); };
    const words = (p, from, end) => {
      const out = [];
      for (let i = from; i < end;) {
        let e = i + 1, s = p[i].k;
        if (!p[i].b && !p[i].o && WORD.test(s[0])) while (e < end && !p[e].b && !p[e].o && WORD.test(p[e].k[0])) s += p[e++].k;
        out.push({ from: i, to: e, n: name(s), solid: e - i > 3 || p[i].b || /[^\s.,;:!?'"()-]/.test(s) && !/^[a-z]{1,3}$/i.test(s) });
        i = e;
      }
      return out;
    };
    const x = words(a, i0, i1), y = words(b, j0, j1);
    let pairs = common(x.map((w) => w.n), y.map((w) => w.n), 700) || [];
    // A space or a small word that stayed between words that all changed isn't worth keeping. It would tear the new words apart.
    const kept = [];
    for (let p = 0; p < pairs.length;) {
      let q = p + 1;
      while (q < pairs.length && pairs[q][0] === pairs[q - 1][0] + 1 && pairs[q][1] === pairs[q - 1][1] + 1) q++;
      const [xa, ya] = pairs[p], [xb, yb] = pairs[q - 1], [px, py] = kept[kept.length - 1] || [-1, -1], [nx, ny] = pairs[q] || [x.length, y.length];
      const torn = xa > px + 1 && ya > py + 1 && nx > xb + 1 && ny > yb + 1;
      if (!torn || pairs.slice(p, q).some(([i]) => x[i].solid)) kept.push(...pairs.slice(p, q));
      p = q;
    }
    pairs = kept;
    let px = 0, py = 0;
    for (const [i, j] of [...pairs, [x.length, y.length]]) {
      if (i > px && j > py) inside(a, b, x[px].from, x[i - 1].to, y[py].from, y[j - 1].to, to);
      if (i < x.length) for (let k = 0; k < x[i].to - x[i].from; k++) to[y[j].from + k] = x[i].from + k;
      px = i + 1; py = j + 1;
    }
  }
  /** Letters of a few words that changed. Kept only if at least half of the old ones are still there, and not for a few letters
      in the middle, as a new word has those by chance. */
  function inside(a, b, i0, i1, j0, j1, to) {
    const pairs = [];
    while (i0 < i1 && j0 < j1 && a[i0].k === b[j0].k) pairs.push([i0++, j0++]);
    const tail = [];
    while (i0 < i1 && j0 < j1 && a[i1 - 1].k === b[j1 - 1].k) tail.push([--i1, --j1]);
    const old = pairs.length + tail.length + i1 - i0;
    if (i0 < i1 && j0 < j1) {
      const names = new Map(), name = (p) => { if (!names.has(p.k)) names.set(p.k, names.size); return names.get(p.k); };
      const mid = common(a.slice(i0, i1).map(name), b.slice(j0, j1).map(name), 400) || [];
      for (const [i, j, n] of runsOf(mid)) for (let k = 0; k < n; k++) if (n > 3 || !WORD.test(a[i0 + i + k].k[0])) pairs.push([i0 + i + k, j0 + j + k]);
    }
    pairs.push(...tail);
    if (pairs.length * 2 >= old) for (const [i, j] of pairs) to[j] = i;
  }

  // ---- small things that both may have changed ------------------------------------------------------------------------------------

  const one = (b, o, x) => (F.equal(o, b) ? x : o); // of two changes to the same thing, the first
  const fields = (b, o, x) => { const out = {}; for (const k of new Set([...Object.keys(o), ...Object.keys(x)])) { const v = k === 'comments' ? both(b[k], o[k], x[k]) : one(b[k], o[k], x[k]); if (v !== undefined) out[k] = v; } return out; };
  const both = (b = [], o = [], x = []) => [...new Set([...o, ...x])].filter((c) => (o.includes(c) && x.includes(c)) || !b.includes(c));
  function memo(make) {
    const all = new Map();
    return (b, o, x) => {
      if (o === x || x === b) return o;
      if (o === b) return x;
      if (!all.has(b)) all.set(b, new Map());
      const m = all.get(b), key = JSON.stringify([o, x]);
      if (!m.has(key)) m.set(key, make(fields(b, o, x)));
      return m.get(key);
    };
  }
  const looks = memo(F.look), shapes = memo(F.shape), things = memo(F.thing), tables = memo(F.table), rowsOf = memo(F.row), colsOf = memo(F.col), cellsOf = memo(F.cell), styles = memo(F.styled);
  const kinds = Object.fromEntries(Object.entries(F.kinds).map(([k, make]) => [k, memo(make)]));
  /** What two things have in common, so that it counts as old. */
  const alikeIn = (o = {}, x = {}) => { const out = {}; for (const k of Object.keys(o)) if (F.equal(o[k], x[k])) out[k] = o[k]; return out; };

  /** One order for everything in the three lists. What a side moved is moved, and what is new goes after what was before it. */
  function weave(b, o, x) {
    const inB = new Set(b), moved = (side) => {
      const at = new Map(b.map((id, i) => [id, i])), mine = side.filter((id) => inB.has(id)), n = mine.map((id) => at.get(id));
      let sorted = true;
      for (let i = 1; i < n.length; i++) if (n[i] < n[i - 1]) { sorted = false; break; }
      if (sorted) return new Set();
      const tails = [], prev = []; // the longest part that kept its order
      n.forEach((v, i) => { let lo = 0, hi = tails.length; while (lo < hi) { const m = lo + hi >> 1; if (n[tails[m]] < v) lo = m + 1; else hi = m; } prev[i] = lo ? tails[lo - 1] : -1; tails[lo] = i; });
      const stay = new Set();
      for (let i = tails[tails.length - 1]; i >= 0; i = prev[i]) stay.add(mine[i]);
      return new Set(mine.filter((id) => !stay.has(id)));
    };
    const mo = moved(o), mx = moved(x), START = '';
    // A list where putting something after something else is one step.
    const next = new Map(), stay = b.filter((id) => !mo.has(id) && !mx.has(id)), placed = new Set(stay);
    let last = START;
    for (const id of stay) { next.set(last, id); last = id; }
    const put = (id, prev) => { next.set(id, next.get(prev)); next.set(prev, id); placed.add(id); };
    const place = (side, want) => {
      let prev = START;
      for (const id of side) {
        if (!placed.has(id) && want(id)) put(id, prev);
        if (placed.has(id)) prev = id;
      }
    };
    place(o, (id) => mo.has(id));
    place(x, (id) => mx.has(id));
    place(o, (id) => !inB.has(id));
    // What both put in the same place stays together, first all of one side and then all of the other.
    const news = new Set(o.filter((id) => !inB.has(id)));
    let prev = START;
    for (const id of x) {
      if (!placed.has(id)) { let p = prev; while (news.has(next.get(p))) p = next.get(p); put(id, p); }
      prev = id;
    }
    const order = [];
    for (let id = next.get(START); id !== undefined; id = next.get(id)) order.push(id);
    return order;
  }

  // ---- lists of blocks ---------------------------------------------------------------------------------------------------------------

  const same = (p, q) => p === q || lineOf(p) === lineOf(q);
  const alike = (p, q) => p.length === q.length && p.every((b, i) => same(b, q[i]));
  const idsOf = (l) => l.map((b) => b.id);

  /** Something both have and the old version doesn't, as both got it from a third. What they share counts as old. */
  function shared(o, x) {
    if (same(o, x)) return o;
    if (o.kind !== x.kind) return null;
    if (isPara(o)) {
      const p = row([o]), q = row([x]), runs = [...align(p, q)].filter((i) => i > 0).map((i) => run(p[i].t, p[i].a, p[i].o));
      return para(o.id, F.shape(alikeIn(o.a, x.a)), join(runs));
    }
    if (o.kind === 'table') {
      const cols = o.cols.filter((c) => x.cols.some((d) => d.id === c.id)), at = (r) => x.rows.find((s) => s.id === r.id);
      const rows = o.rows.filter(at);
      return { ...o, a: F.table(alikeIn(o.a, x.a)), cols, rows: rows.map((r) => ({ id: r.id, a: F.row(alikeIn(r.a, at(r).a)), looks: Object.fromEntries(cols.map((c) => [c.id, F.cell(alikeIn(r.looks?.[c.id], at(r).looks?.[c.id]))])), cells: cols.map((c) => { const p = cell(o, r.id, c.id), q = cell(x, r.id, c.id); return alike(p, q) ? p : []; }) })) };
    }
    return o;
  }

  function blocks(b, o, x, ctx) {
    const calm = (list, was, n) => alike(list, was) && !(ctx.changed?.[n].size && list.some((p) => factsOf(p).notes.some((k) => ctx.changed[n].has(k))));
    if (alike(o, x) || calm(x, b, 1)) return o;
    if (calm(o, b, 0)) return x;
    const inX = new Map(x.map((p) => [p.id, p])), inB = new Set(idsOf(b));
    if (o.some((p) => inX.has(p.id) && !inB.has(p.id))) {
      const parts = new Map([['', []]]);
      for (const p of b) parts.set(p.id, []);
      let prev = '';
      for (const p of o) {
        if (inB.has(p.id)) { prev = p.id; continue; }
        const s = inX.has(p.id) && shared(p, inX.get(p.id));
        if (s) parts.get(prev).push(s);
      }
      b = [...parts.get(''), ...b.flatMap((p) => [p, ...parts.get(p.id)])];
    }
    // Everything the old version has comes into one order in all three. New paragraphs travel with the one before them.
    const old = new Set(idsOf(b)), order = weave(idsOf(b), idsOf(o).filter((id) => old.has(id)), idsOf(x).filter((id) => old.has(id)));
    const arrange = (list) => {
      const groups = new Map([['', []]]), known = [];
      let g = groups.get('');
      for (const p of list) { if (old.has(p.id)) { groups.set(p.id, g = []); known.push(p.id); } g.push(p); }
      const want = order.filter((id) => groups.has(id));
      return want.every((id, i) => id === known[i]) ? list : [...groups.get(''), ...want.flatMap((id) => groups.get(id))];
    };
    b = arrange(b); o = arrange(o); x = arrange(x);
    // Between two paragraphs that all three have, nothing depends on the rest.
    const out = [], io = new Map(o.map((p, i) => [p.id, i])), ix = new Map(x.map((p, i) => [p.id, i]));
    let pb = 0, po = 0, px = 0;
    const part = (eb, eo, ex) => {
      const B = b.slice(pb, eb), O = o.slice(po, eo), X = x.slice(px, ex);
      out.push(...(alike(O, X) || calm(X, B, 1) ? O : calm(O, B, 0) ? X : pieces(B, O, X, ctx)));
      pb = eb; po = eo; px = ex;
    };
    for (let i = 0; i < b.length; i++) {
      const jo = io.get(b[i].id), jx = ix.get(b[i].id);
      if (jo !== undefined && jx !== undefined) part(i, jo, jx);
    }
    part(b.length, o.length, x.length);
    return out;
  }

  const letter = (p) => !p.b && !p.o && WORD.test(p.k[0]);
  function pieces(B, O, X, ctx) {
    const b = row(B), sides = [row(O), row(X)].map((s) => {
      const to = align(b, s), kept = new Int32Array(b.length).fill(-1), typed = Array.from({ length: b.length + 1 }, () => []);
      let g = 0;
      s.forEach((p, j) => { if (to[j] >= 0) { kept[to[j]] = j; g = to[j] + 1; } else typed[g].push(p); });
      return { s, kept, typed };
    });
    const [o, x] = sides, stays = new Uint8Array(b.length), head = (l) => { const m = l.findIndex((p) => p.b); return m < 0 ? l : l.slice(0, m); };
    // What one side deleted comes back if the other wrote in it. That goes for a whole paragraph, a table and a footnote.
    for (const [gone, other, n] of [[o, x, 1], [x, o, 0]]) {
      for (let i = 0; i < b.length; i++) {
        if (gone.kept[i] >= 0 || other.kept[i] < 0) continue;
        const p = b[i], q = other.s[other.kept[i]];
        if (p.o && ((p.o.note && ctx.changed?.[n].has(p.o.note)) || p.o.alt !== q.o.alt)) stays[i] = 1;
        if (!p.b) continue;
        if (!isPara(p.b)) { if (!same(p.b, q.b) || factsOf(p.b).notes.some((k) => ctx.changed?.[n].has(k))) stays[i] = 1; continue; }
        let e = i + 1, empty = true, wrote = false;
        for (; e < b.length && !b[e].b; e++) { if (gone.kept[e] >= 0) empty = false; if (other.typed[e].length) wrote = true; }
        if (head(other.typed[e]).length) wrote = true;
        if (!empty || !wrote) continue;
        for (let k = i; k < e; k++) stays[k] = 1;
        // The rest of a later paragraph would otherwise run on right after it.
        if (e < b.length && isPara(b[e].b) && gone.kept[e] < 0) stays[e] = 1;
      }
    }
    // The same for a word that one side deleted and the other wrote in.
    for (const [gone, other] of [[o, x], [x, o]]) for (let i = 0; i < b.length; i++) {
      if (!letter(b[i])) continue;
      let e = i, left = 0, wrote = (other.typed[i].length && letter(other.typed[i][other.typed[i].length - 1]));
      for (; e < b.length && letter(b[e]); e++) { if (gone.kept[e] >= 0) left++; if (e > i && other.typed[e].length) wrote = true; }
      if (!left && (wrote || (other.typed[e].length && letter(other.typed[e][0])))) for (let k = i; k < e; k++) stays[k] = 1;
      i = e;
    }
    // If a word was replaced by one that ends the same, nobody can tell whether the last letters were typed again. So if the
    // other side deleted across it, they stay.
    for (const [gone, other] of [[o, x], [x, o]]) for (let g = 0; g < b.length; g++) {
      if (!other.typed[g].length || other.kept[g] >= 0) continue;
      let e = g;
      while (e < b.length && other.kept[e] < 0) e++;
      const odd = (k) => k >= 0 && k < b.length && letter(b[k]) && gone.kept[k] < 0 && other.kept[k] >= 0;
      if (gone.kept[e - 1] < 0) for (let k = e; k < e + 3 && odd(k); k++) stays[k] = 1;
      if (gone.kept[g] < 0) for (let k = g - 1; k > g - 4 && odd(k); k--) stays[k] = 1;
    }
    const out = [], put = (p) => out.push(p);
    for (let g = 0; g <= b.length; g++) {
      const p = follow(o.typed[g], b, g, x), q = follow(x.typed[g], b, g, o), hp = head(p), hq = head(q);
      hp.forEach(put);
      if (!(hp.length === hq.length && hp.every((c, i) => c.k === hq[i].k))) {
        // Both wrote in the same place. A space keeps their words apart.
        const l = hp[hp.length - 1];
        if (l && hq.length && !l.o && !hq[0].o && WORD.test(l.k[0]) && WORD.test(hq[0].k[0])) put({ k: ' ', t: ' ', a: l.a, home: l.home });
        hq.forEach(put);
      }
      p.slice(hp.length).forEach(put);
      q.slice(hq.length).forEach(put);
      if (g === b.length) break;
      const io = o.kept[g], ix = x.kept[g];
      if ((io < 0 || ix < 0) && !stays[g]) continue;
      if (io < 0 && ix < 0) continue;
      const base = b[g], a = io < 0 ? x.s[ix] : o.s[io], c = ix < 0 ? a : x.s[ix];
      if (base.b) put({ k: base.k, b: isPara(base.b) ? para(base.b.id, shapes(base.b.a, a.b.a, c.b.a), []) : base.b.kind === 'table' ? table(base.b, a.b, c.b, ctx) : base.b.kind === 'other' ? { ...base.b, raw: fields(base.b.raw, a.b.raw, c.b.raw) } : { ...base.b, a: kinds[base.b.kind](base.b.a, a.b.a, c.b.a) } });
      else put({ k: base.k, t: base.t, a: looks(base.a, a.a, c.a), home: a.home, o: base.o && things(base.o, a.o, c.o) });
    }
    return build(out);
  }
  /** A word typed into a sentence that the other side made bold becomes bold too. */
  function follow(typed, b, g, other) {
    if (!typed.length || !g || g >= b.length || b[g - 1].b || b[g].b) return typed;
    const l = other.kept[g - 1], r = other.kept[g];
    if (l < 0 || r < 0) return typed;
    const was = b[g - 1].a, was2 = b[g].a, now = other.s[l].a, now2 = other.s[r].a;
    if (was === now || was2 === now2) return typed;
    const change = Object.keys({ ...was, ...now }).filter((k) => k !== 'comments' && was[k] !== now[k] && was2[k] === was[k] && now2[k] === now[k]);
    if (!change.length || typed.some((p) => p.b)) return typed;
    return typed.map((p) => ({ ...p, a: F.look({ ...p.a, ...Object.fromEntries(change.filter((k) => p.a[k] === was[k]).map((k) => [k, now[k]])) }) }));
  }
  /** Pieces back into blocks. Letters that lost their paragraph get one that every computer names the same. */
  function build(pieces) {
    const out = [];
    let now = null;
    for (const p of pieces) {
      if (p.b) { now = isPara(p.b) ? { b: p.b, runs: [] } : null; out.push(now || { b: p.b }); continue; }
      if (!now) out.push(now = { b: para(derive(p.home.id, 'rest'), p.home.a, []), runs: [] });
      const l = now.runs[now.runs.length - 1];
      if (l && l.a === p.a && !l.o && !p.o) l.t.push(p.t); else now.runs.push({ t: [p.t], a: p.a, o: p.o });
    }
    return out.map((e) => (e.runs ? para(e.b.id, e.b.a, join(e.runs.map((r) => run(r.t.join(''), r.a, r.o)))) : e.b));
  }

  // ---- tables --------------------------------------------------------------------------------------------------------------------------

  function cell(t, r, c) {
    const i = t.cols.findIndex((k) => k.id === c), at = t.rows.find((k) => k.id === r);
    return i < 0 || !at ? null : at.cells[i];
  }
  function table(b, o, x, ctx) {
    const calm = (t, n) => same(t, b) && !factsOf(t).notes.some((k) => ctx.changed?.[n].has(k));
    if (same(o, x) || calm(x, 1)) return o;
    if (calm(o, 0)) return x;
    const grid = (t) => new Map(t.rows.map((r) => [r.id, new Map(t.cols.map((c, i) => [c.id, r.cells[i]]))]));
    const [gb, go, gx] = [b, o, x].map(grid), at = (g, r, c) => g.get(r)?.get(c) || null;
    const wrote = (g, r, c) => { const was = at(gb, r, c), now = at(g, r, c); return !!now && (was ? !alike(was, now) : now.some((p) => p.runs?.length)); };
    const ids = (l) => l.map((c) => c.id), has = (l, id) => l.some((c) => c.id === id);
    const pick = (name, near, touched) => weave(ids(b[name]), ids(o[name]), ids(x[name])).filter((id) => {
      if (!has(b[name], id)) return true;
      const [po, px] = [has(o[name], id), has(x[name], id)];
      return (po && px) || ((po || px) && ids((po ? o : x)[near]).some((n) => touched(po ? go : gx, id, n)));
    });
    const cols = pick('cols', 'rows', (g, c, r) => wrote(g, r, c)), rows = pick('rows', 'cols', (g, r, c) => wrote(g, r, c));
    /** What a row, a column or a cell has, from three tables. One that is only on one side is as it is there. */
    const of = (all, make) => { const [p, q, s] = all; return !q ? s : !s ? q : make(p, q, s); };
    const wide = (id) => { const l = [b, o, x].map((t) => t.cols.find((c) => c.id === id)); return { id, w: of(l, (p, q, s) => ({ ...q, w: one(p?.w, q.w, s.w) })).w, a: of(l.map((c) => c && (c.a || F.col({}))), (p, q, s) => colsOf(p || F.col({}), q, s)) }; };
    const line = (id) => { const l = [b, o, x].map((t) => t.rows.find((r) => r.id === id)); return { id, a: of(l.map((r) => r && (r.a || F.row({}))), (p, q, s) => rowsOf(p || F.row({}), q, s)), looks: Object.fromEntries(cols.map((c) => [c, of(l.map((r, n) => r && has([b, o, x][n].cols, c) && (r.looks?.[c] || F.BARE)), (p, q, s) => cellsOf(p || F.BARE, q, s))]).filter(([, a]) => a && a !== F.BARE)) }; };
    if (!cols.length || !rows.length) return o;
    return { id: b.id, kind: 'table', a: tables(b.a || F.table({}), o.a || F.table({}), x.a || F.table({})), cols: cols.map(wide), rows: rows.map((r) => ({ ...line(r), cells: cols.map((c) => {
      const p = at(go, r, c), q = at(gx, r, c);
      return F.whole(p && q ? blocks(at(gb, r, c) || [], p, q, ctx) : p || q || [], b.id + r + c);
    }) })) };
  }

  const EMPTY = F.styled({});
  // ---- whole documents --------------------------------------------------------------------------------------------------------------------

  function text(b, o, x) {
    const list = (s) => [para('t', NORMAL, s ? [run(s)] : [])];
    return F.plain(blocks(list(b), list(o), list(x), {})[0].runs);
  }
  /** `o` goes first where the two say different things, so callers put them in an order that everybody agrees on. */
  function docs(b, o, x) {
    const page = F.page({ ...fields(b.page, o.page, x.page), margins: o.page.margins.map((m, i) => one(b.page.margins[i], m, x.page.margins[i])) });
    const ctx = { changed: [o, x].map((d) => new Set([...d.notes].filter(([n, l]) => b.notes.has(n) && !alike(l, b.notes.get(n))).map(([n]) => n))) }, body = F.whole(blocks(b.blocks, o.blocks, x.blocks, ctx));
    const notes = new Map(), ids = new Set();
    for (const p of body) factsOf(p).notes.forEach((n) => ids.add(n));
    for (const n of [...ids].sort()) {
      const p = o.notes.get(n), q = x.notes.get(n);
      notes.set(n, F.whole(p && q ? blocks(b.notes.get(n) || [], p, q, {}) : p || q || [], n));
    }
    const ones = unique([body, ...notes.values()]);
    [...notes.keys()].forEach((n, i) => notes.set(n, ones[i + 1]));
    const comments = new Map();
    for (const id of [...new Set([...o.comments.keys(), ...x.comments.keys()])].sort()) {
      const [p, q, r] = [b, o, x].map((d) => d.comments.get(id)), plain = JSON.stringify;
      if (!q || !r) { if (!p || plain(p) !== plain(q || r)) comments.set(id, q || r); continue; }
      const old = p || { ...q, replies: [] }, all = new Map([...r.replies, ...q.replies].map((e) => [e.id, e])), odd = (p, q, r) => { const [i, j, k] = [p || {}, q, r].map((c) => F.rest(c, F.SAID)); return fields(i, j, k); };
      const replies = weave(...[old, q, r].map((c) => c.replies.map((e) => e.id))).filter((e) => {
        const [i, j, k] = [old, q, r].map((c) => c.replies.find((z) => z.id === e));
        return !i || (j && k) || plain(i) !== plain(j || k);
      }).map((e) => { const [i, j, k] = [old, q, r].map((c) => c.replies.find((z) => z.id === e)); return j && k ? { id: j.id, by: j.by, at: j.at, text: text(i?.text ?? '', j.text, k.text), ...odd(i, j, k) } : all.get(e); });
      const c = { id, by: q.by, at: q.at, text: q.text === r.text ? q.text : text(p ? p.text : '', q.text, r.text), quote: one(old.quote, q.quote, r.quote), replies, ...odd(p, q, r) }, done = one(old.done, q.done, r.done);
      if (done) c.done = 1;
      comments.set(id, c);
    }
    const all = (name, pick) => { const m = new Map(x[name]); for (const [k, v] of o[name]) m.set(k, m.has(k) ? pick(v, m.get(k)) : v); return m; };
    const seen = { ...x.seen };
    for (const [k, n] of Object.entries(o.seen)) seen[k] = Math.max(n, seen[k] || 0);
    const sheets = {}, odd = new Map();
    for (const n of new Set([...Object.keys(o.styles), ...Object.keys(x.styles)])) sheets[n] = styles(b.styles[n] || EMPTY, o.styles[n] || EMPTY, x.styles[n] || EMPTY);
    for (const k of new Set([...o.odd.keys(), ...x.odd.keys()])) { const [p, q, r] = [b, o, x].map((d) => d.odd.get(k)), v = q && r ? fields(p || {}, q, r) : one(p, q, r); if (v) odd.set(k, v); }
    return rehome({ page, styles: F.readStyles(sheets), goal: one(b.goal, o.goal, x.goal), more: F.rest(fields(b.more, o.more, x.more), F.HEAD), odd, header: o.header.map((s, i) => text(b.header[i], s, x.header[i])), footer: o.footer.map((s, i) => text(b.footer[i], s, x.footer[i])), first: one(b.first, o.first, x.first), seen,
      blocks: ones[0], notes, comments, suggestions: all('suggestions', (p) => p), cards: b.cards === o.cards ? x.cards : pinned(b.cards, o.cards, x.cards), pics: all('pics', (p, q) => (order(p.bytes, q.bytes) <= 0 ? p : q)) }, o, x, b);
  }
  const PLACE = ['at', 'x', 'y', 'edge'], placeOf = (c) => PLACE.map((k) => c[k] ?? null);
  /** Two sides of the notes that are pinned to the text. Where a note is pinned is one thing, and lines that were drawn add up. */
  function pinned(b, o, x) {
    const cards = new Map(), said = (c) => JSON.stringify({ ...c, at: 0, x: 0, y: 0, edge: 0 });
    for (const id of [...new Set([...o.keys(), ...x.keys()])].sort()) {
      const [p, q, r] = [b, o, x].map((l) => l.get(id));
      if (!q || !r) { if (!p || said(p) !== said(q || r)) cards.set(id, q || r); continue; } // one that was deleted here and written in there stays
      if (q === r || F.equal(q, r)) { cards.set(id, q); continue; }
      const old = p || {}, c = { ...fields({ ...old, strokes: 0, text: 0 }, { ...q, strokes: 0, text: 0 }, { ...r, strokes: 0, text: 0 }) }, from = !p || JSON.stringify(placeOf(q)) !== JSON.stringify(placeOf(p)) ? q : r;
      for (const k of PLACE) c[k] = from[k];
      cards.set(id, F.card({ ...c, id, text: q.text === r.text ? q.text : text(old.text || '', q.text, r.text), strokes: both(old.strokes, q.strokes, r.strokes) }));
    }
    return cards;
  }
  const idsIn = new WeakMap();
  /** The ids of all paragraphs, one after the other. */
  function idsUnder(list) {
    let l = idsIn.get(list);
    if (!l) { l = []; const add = (b) => { if (isPara(b)) l.push(b.id); else if (b.kind === 'table') for (const r of b.rows) for (const c of r.cells) c.forEach(add); }; list.forEach(add); idsIn.set(list, l); }
    return l;
  }
  /** A note whose paragraph is gone goes to the one before it. `had` are versions that may know where it was. */
  function rehome(doc, ...had) {
    if (!doc.cards.size) return doc;
    const all = (d) => F.stories(d).flatMap(idsUnder), here = new Set(all(doc));
    let cards = null;
    for (const [id, c] of doc.cards) {
      if (here.has(c.at)) continue;
      for (const d of had) {
        const l = all(d), i = l.indexOf(c.at);
        if (i < 0) continue;
        let k = i - 1;
        while (k >= 0 && !here.has(l[k])) k--;
        if (k < 0) for (k = i + 1; k < l.length && !here.has(l[k]);) k++;
        (cards ??= new Map(doc.cards)).set(id, F.card({ ...c, at: l[k] ?? doc.blocks.find(isPara).id }));
        break;
      }
    }
    return cards ? { ...doc, cards } : doc;
  }
  /** No id twice, even if a paragraph went into a table on one side and stayed where it was on the other. */
  function unique(lists) {
    const ids = new Set();
    let odd = false;
    const see = (b) => { if (ids.has(b.id)) odd = true; ids.add(b.id); if (b.kind === 'table') for (const r of b.rows) for (const c of r.cells) c.forEach(see); };
    lists.forEach((l) => l.forEach(see));
    if (!odd) return lists;
    ids.clear();
    const fix = (b) => {
      let id = b.id;
      for (let n = 2; ids.has(id); n++) id = derive(b.id, n);
      ids.add(id);
      return b.kind === 'table' ? { ...b, id, rows: b.rows.map((r) => ({ ...r, cells: r.cells.map((c) => c.map(fix)) })) } : id === b.id ? b : { ...b, id };
    };
    return lists.map((l) => l.map(fix));
  }

  function order(a, b) {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  }
  const bytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
  merge.docs = docs;
  /**
   * Two versions as one. `base` is what both were made from, as far as Drive knows. But two people who have the document open have
   * often taken in what the other one wrote, and what both have by now isn't new twice, and what one has not seen yet isn't deleted.
   * So what counts is which edits a version says it has. `older` are more versions to look for what they have in common.
   */
  function merge(base, first, other, older = []) {
    base = bytes(base); first = bytes(first); other = bytes(other);
    if (!order(first, other) || !order(other, base)) return first;
    if (!order(first, base)) return other;
    if (order(first, other) > 0) [first, other] = [other, first];
    const [b, x, y] = [base, first, other].map(F.read);
    if (plain(b, x, y)) return F.write(docs(b, x, y));
    return F.write(meet([...older.map((o) => F.read(bytes(o))), b], x, y));
  }
  const sameSeen = (a, b) => under(a.seen, b.seen) && under(b.seen, a.seen);
  /** Changed without an editor that counts, so the versions don't say anything about it. */
  const plain = (b, x, y) => sameSeen(b, x) || sameSeen(b, y);
  /** If more versions than `base` are needed to put these two together. */
  merge.wants = (base, first, other) => {
    const [b, x, y] = [base, first, other].map((d) => F.read(bytes(d)));
    if (plain(b, x, y) || under(x.seen, y.seen) || under(y.seen, x.seen)) return false;
    const both = {};
    for (const [k, n] of Object.entries(x.seen)) if (y.seen[k]) both[k] = Math.min(n, y.seen[k]);
    return !sameSeen(b, { seen: both });
  };

  /** Where in `d` a block is: the list it is in and its number there. */
  function find(d, id) {
    const within = (list) => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].id === id) return { list, i, b: list[i] };
        if (list[i].kind === 'table') for (const r of list[i].rows) for (const c of r.cells) { const hit = within(c); if (hit) return hit; }
      }
      return null;
    };
    for (const list of F.stories(d)) { const hit = within(list); if (hit) return hit; }
    return null;
  }
  /** Where a place in one version is in another one. `at` counts letters. The place stays behind the letter that was before it. */
  function follows(from, to, { id, at }) {
    const a = find(from, id), top = () => ({ id: to.blocks.find(isPara).id, at: 0 });
    if (!a || !isPara(a.b)) return top();
    let start = find(to, id), back = a.i;
    if (start && same(a.b, start.b)) return { id, at };
    // The paragraph with whatever is new after it, as it may have been split. If it's gone, the one before it, as they may be one now.
    while (!start && back > 0) start = find(to, a.list[--back].id);
    if (!start) return top();
    const had = new Set(idsOf(a.list)), news = [start.b];
    for (let i = start.i + 1; i < start.list.length && !had.has(start.list[i].id); i++) news.push(start.list[i]);
    const p = row(a.list.slice(back, a.i + 1)), q = row(news), now = new Int32Array(p.length).fill(-1);
    align(p, q).forEach((i, j) => { if (i >= 0) now[i] = j; });
    let n = p.length - 1, left = 0;
    while (p[n].b?.id !== id) n--;
    for (n++; n < p.length && left < at; n++) left += p[n].t.length;
    for (let i = n - 1; i >= 0; i--) {
      let j = now[i], long = 0;
      if (j < 0) continue;
      while (!q[j].b) long += q[j--].t.length;
      if (isPara(q[j].b)) return { id: q[j].b.id, at: long };
    }
    return isPara(start.b) ? { id: start.b.id, at: 0 } : top();
  }

  // `seen` says which edits a version has in it: for each opening of the file, how many times it had something new to save.
  const NAMES = 200;
  /** If a version has all that another one has. Only the newest names are kept in a file, so one that is older than all of them is known. */
  function under(a, b) {
    let first;
    return Object.keys(a).every((k) => {
      if ((b[k] || 0) >= a[k]) return true;
      if (k in b) return false;
      if (first === undefined) { const all = Object.keys(b).sort(); first = all.length < NAMES ? '' : all[0]; }
      return k < first;
    });
  }
  /**
   * What somebody has open and what somebody else saved, as one. Who has everything already doesn't merge again, and of two
   * that are made from the same edits the same one is taken everywhere. Without this, people who merge at the same time would
   * go on merging each other's results. `had` are the versions from before.
   */
  function meet(had, mine, other) {
    const old = under(other.seen, mine.seen), ahead = under(mine.seen, other.seen);
    if (old && ahead) { const bare = (d) => F.write({ ...d, seen: {} }); return order(bare(mine), bare(other)) <= 0 ? mine : other; }
    if (old || ahead) return old ? mine : other;
    const top = newest(had, mine.seen, other.seen), from = base(had, top), out = docs(from, mine, other);
    if (top.length < 2 || !lacks(out, from, mine, other)) return out;
    // What they were made from was put together here, and can have a word twice that has moved. If each side then has one of the
    // two, both seem to be deleted. A version that somebody really had doesn't do that.
    return top.map((t) => docs(t, mine, other)).find((d) => !lacks(d, from, mine, other)) || out;
  }
  /** If a word that both sides have is gone, though there was one more of it before. */
  function lacks(out, from, ...sides) {
    const count = (d) => { const n = new Map(); for (const l of F.stories(d)) for (const b of l) for (const [c] of factsOf(b).text.matchAll(/[\u3040-\u30ff\u3400-\u9fff]|[^\s\u3040-\u30ff\u3400-\u9fff]+/g)) n.set(c, (n.get(c) || 0) + 1); return n; };
    const [o, f, a, b] = [out, from, ...sides].map(count);
    for (const [c, n] of a) { const m = b.get(c) || 0; if ((o.get(c) || 0) < Math.min(n, m) && (f.get(c) || 0) > Math.max(n, m)) return true; }
    return false;
  }
  /**
   * The newest versions that two others both know everything of, among all that were kept. `one` and `other` are the `seen` of the
   * two. If two people wrote at once and merged at once, there can be several with nothing in between.
   */
  function newest(had, one, other) {
    const sum = (d) => Object.values(d.seen).reduce((n, v) => n + v, 0), name = (d) => JSON.stringify(Object.entries(d.seen).sort()), top = [];
    const fits = had.filter((d) => under(d.seen, one) && under(d.seen, other)).map((d) => [sum(d), d]).sort((a, b) => b[0] - a[0]);
    for (const [, d] of fits) if (!top.some((t) => under(d.seen, t.seen))) top.push(d);
    return top.length ? top.sort((a, b) => (name(a) < name(b) ? -1 : 1)) : [had[0]];
  }
  /** Several versions as one, each two of them merged from what they have in common. */
  function base(had, top) {
    return top.reduce((a, b) => {
      const seen = { ...a.seen };
      for (const [k, n] of Object.entries(b.seen)) seen[k] = Math.max(seen[k] || 0, n);
      return { ...docs(base(had, newest(had, a.seen, b.seen)), a, b), seen };
    });
  }

  D.merge = merge;
  D.merging = { docs, meet, NAMES, find, follows, letters, weave, unique, align, row, common, order, rehome };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
