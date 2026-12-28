// Puts the edits of two versions of a board into one, given the version both were made from. Nothing here touches the page.
//
// Notes are merged one by one, and a note that only one side changed is taken as it is. Within a note the lines are a row of
// letters with a mark before every line. Both versions are laid against the old one, which tells for each letter whether it was
// kept, and what was typed between two of them. This is how Docs does it with paragraphs.
'use strict';
(() => {
  const N = typeof module !== 'undefined' ? require('./format.js') : Notes, F = N.format;
  const { rowOf, lineOf, derive, row, join, run, plain, equal, PLAIN, NORMAL } = F;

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

  /** Lines as a row of pieces: { k: what it is, b: the line }, or { k, t, a: a letter and its look, home: its line }. */
  function pieced(lines) {
    const out = [];
    for (const b of lines) {
      out.push({ k: '\u0001' + b.id, b });
      for (const r of b.runs) for (const t of letters(r.t)) out.push({ k: t, t, a: r.a, home: b });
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
        if (!p[i].b && WORD.test(s[0])) while (e < end && !p[e].b && WORD.test(p[e].k[0])) s += p[e++].k;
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

  const one = (b, o, x) => (equal(o, b) ? x : o); // of two changes to the same thing, the first
  const fields = (b, o, x) => { const out = {}; for (const k of new Set([...Object.keys(o), ...Object.keys(x)])) { const v = one(b[k], o[k], x[k]); if (v !== undefined) out[k] = v; } return out; };
  /** Of two sets, what is in both or is new in one of them. */
  const both = (b, o, x) => [...new Set([...o, ...x])].filter((c) => (o.includes(c) && x.includes(c)) || !b.includes(c));
  const looks = (b, o, x) => (o === x || x === b ? o : o === b ? x : F.look(fields(b, o, x)));
  const shapes = (b, o, x) => (o === x || x === b ? o : o === b ? x : F.shape(fields(b, o, x)));
  /** What two things have in common, so that it counts as old. */
  const alikeIn = (o, x) => { const out = {}; for (const k of Object.keys(o)) if (equal(o[k], x[k])) out[k] = o[k]; return out; };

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


  // ---- the lines of a note ---------------------------------------------------------------------------------------------------------------

  const same = (p, q) => p === q || rowOf(p) === rowOf(q);
  const alike = (p, q) => p === q || (p.length === q.length && p.every((b, i) => same(b, q[i])));
  const idsOf = (l) => l.map((b) => b.id);

  /** The letters both have, in one line. */
  function sharedRuns(o, x) { const p = pieced([o]), q = pieced([x]); return join([...align(p, q)].filter((i) => i > 0).map((i) => run(p[i].t, p[i].a))); }
  /** A line both have and the old version doesn't, as both got it from a third. What they share counts as old. */
  const shared = (o, x) => (same(o, x) ? o : row(o.id, F.shape(alikeIn(o.a, x.a)), sharedRuns(o, x)));

  function linesOf(b, o, x) {
    if (alike(o, x) || alike(x, b)) return o;
    if (alike(o, b)) return x;
    const inX = new Map(x.map((p) => [p.id, p])), inB = new Set(idsOf(b));
    if (o.some((p) => inX.has(p.id) && !inB.has(p.id))) {
      const parts = new Map([['', []]]);
      for (const p of b) parts.set(p.id, []);
      let prev = '';
      for (const p of o) {
        if (inB.has(p.id)) { prev = p.id; continue; }
        if (inX.has(p.id)) parts.get(prev).push(shared(p, inX.get(p.id)));
      }
      b = [...parts.get(''), ...b.flatMap((p) => [p, ...parts.get(p.id)])];
    }
    // Everything the old version has comes into one order in all three. New lines travel with the one before them.
    const old = new Set(idsOf(b)), order = weave(idsOf(b), idsOf(o).filter((id) => old.has(id)), idsOf(x).filter((id) => old.has(id)));
    const arrange = (list) => {
      const groups = new Map([['', []]]), known = [];
      let g = groups.get('');
      for (const p of list) { if (old.has(p.id)) { groups.set(p.id, g = []); known.push(p.id); } g.push(p); }
      const want = order.filter((id) => groups.has(id));
      return want.every((id, i) => id === known[i]) ? list : [...groups.get(''), ...want.flatMap((id) => groups.get(id))];
    };
    b = arrange(b); o = arrange(o); x = arrange(x);
    // Between two lines that all three have, nothing depends on the rest.
    const out = [], io = new Map(o.map((p, i) => [p.id, i])), ix = new Map(x.map((p, i) => [p.id, i]));
    let pb = 0, po = 0, px = 0;
    const part = (eb, eo, ex) => {
      const B = b.slice(pb, eb), O = o.slice(po, eo), X = x.slice(px, ex);
      out.push(...(alike(O, X) || alike(X, B) ? O : alike(O, B) ? X : pieces(B, O, X)));
      pb = eb; po = eo; px = ex;
    };
    for (let i = 0; i < b.length; i++) {
      const jo = io.get(b[i].id), jx = ix.get(b[i].id);
      if (jo !== undefined && jx !== undefined) part(i, jo, jx);
    }
    part(b.length, o.length, x.length);
    return unique(out);
  }
  /** No id twice, as a line that was split can come back whole. */
  function unique(list) {
    const ids = new Set();
    return list.map((b) => {
      let { id } = b;
      for (let n = 2; ids.has(id); n++) id = derive(b.id, n);
      ids.add(id);
      return id === b.id ? b : row(id, b.a, b.runs);
    });
  }

  const letter = (p) => !p.b && WORD.test(p.k[0]);
  function pieces(B, O, X) {
    const b = pieced(B), sides = [pieced(O), pieced(X)].map((s) => {
      const to = align(b, s), kept = new Int32Array(b.length).fill(-1), typed = Array.from({ length: b.length + 1 }, () => []);
      let g = 0;
      s.forEach((p, j) => { if (to[j] >= 0) { kept[to[j]] = j; g = to[j] + 1; } else typed[g].push(p); });
      return { s, kept, typed };
    });
    const [o, x] = sides, stays = new Uint8Array(b.length), head = (l) => { const m = l.findIndex((p) => p.b); return m < 0 ? l : l.slice(0, m); };
    // A line that one side deleted comes back if the other wrote in it.
    for (const [gone, other] of [[o, x], [x, o]]) {
      for (let i = 0; i < b.length; i++) {
        if (!b[i].b || gone.kept[i] >= 0 || other.kept[i] < 0) continue;
        let e = i + 1, empty = true, wrote = false;
        for (; e < b.length && !b[e].b; e++) { if (gone.kept[e] >= 0) empty = false; if (other.typed[e].length) wrote = true; }
        if (head(other.typed[e]).length) wrote = true;
        if (!empty || !wrote) continue;
        for (let k = i; k < e; k++) stays[k] = 1;
        // The rest of a later line would otherwise run on right after it.
        if (e < b.length && gone.kept[e] < 0) stays[e] = 1;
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
        if (l && hq.length && WORD.test(l.k[0]) && WORD.test(hq[0].k[0])) put({ k: ' ', t: ' ', a: l.a, home: l.home });
        hq.forEach(put);
      }
      p.slice(hp.length).forEach(put);
      q.slice(hq.length).forEach(put);
      if (g === b.length) break;
      const io = o.kept[g], ix = x.kept[g];
      if ((io < 0 || ix < 0) && !stays[g]) continue;
      if (io < 0 && ix < 0) continue;
      const was = b[g], a = io < 0 ? x.s[ix] : o.s[io], c = ix < 0 ? a : x.s[ix];
      if (was.b) put({ k: was.k, b: row(was.b.id, shapes(was.b.a, a.b.a, c.b.a)) });
      else put({ k: was.k, t: was.t, a: looks(was.a, a.a, c.a), home: a.home });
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
    const change = Object.keys({ ...was, ...now }).filter((k) => was[k] !== now[k] && was2[k] === was[k] && now2[k] === now[k]);
    if (!change.length || typed.some((p) => p.b)) return typed;
    return typed.map((p) => ({ ...p, a: F.look({ ...p.a, ...Object.fromEntries(change.filter((k) => p.a[k] === was[k]).map((k) => [k, now[k]])) }) }));
  }
  /** Pieces back into lines. Letters that lost their line get one that every computer names the same. */
  function build(all) {
    const out = [];
    let now = null;
    for (const p of all) {
      if (p.b) { out.push(now = { b: p.b, runs: [] }); continue; }
      if (!now) out.push(now = { b: row(derive(p.home.id, 'rest'), p.home.a), runs: [] });
      const l = now.runs[now.runs.length - 1];
      if (l && l.a === p.a) l.t.push(p.t); else now.runs.push({ t: [p.t], a: p.a });
    }
    return out.map((e) => row(e.b.id, e.b.a, join(e.runs.map((r) => run(r.t.join(''), r.a)))));
  }

  // ---- notes --------------------------------------------------------------------------------------------------------------------------------

  const words = (s) => row('t', NORMAL, s ? [run(s)] : []);
  function text(b, o, x) { return o === x || x === b ? o : o === b ? x : plain(linesOf([words(b)], [words(o)], [words(x)])[0].runs); }

  /** Pictures and drawings. The strokes of a drawing are merged one by one. */
  function mediaOf(b, o, x) {
    if (equal(o, x) || equal(x, b)) return o;
    if (equal(o, b)) return x;
    const [mb, mo, mx] = [b, o, x].map((l) => new Map(l.map((m) => [F.thingId(m), m])));
    return weave([...mb.keys()], [...mo.keys()], [...mx.keys()]).map((id) => {
      const [p, q, r] = [mb.get(id), mo.get(id), mx.get(id)];
      if (!q && !r) return null;
      if (!q || !r) return !p || !equal(p, q || r) ? q || r : null; // one that was drawn in stays
      if (q.draw && r.draw) { const was = p?.strokes || q.strokes.filter((s) => r.strokes.includes(s)), out = both(was, q.strokes, r.strokes); return { ...fields(p || alikeIn(q, r), q, r), strokes: weave(was, q.strokes, r.strokes).filter((s) => out.includes(s)) }; }
      return fields(p || alikeIn(q, r), q, r);
    }).filter(Boolean);
  }
  /** What a note says, without when it was written. */
  const gist = new WeakMap(), gistOf = (n) => { let g = gist.get(n); if (g === undefined) gist.set(n, g = lineOf({ ...n, at: 0, labels: [] })); return g; };
  /** If somebody went on with a note. That a label is gone doesn't count, as deleting a label does that to many notes. */
  const wentOn = (was, now) => gistOf(was) !== gistOf(now) || now.labels.some((l) => !was.labels.includes(l));
  const FLAT = ['color', 'pin', 'away', 'gone', 'remind'];
  function noteOf(b, o, x) {
    if (o === x || lineOf(o) === lineOf(x)) return o;
    if (!b) b = { ...o, ...Object.fromEntries(FLAT.map((k) => [k, equal(o[k], x[k]) ? o[k] : undefined])), title: plain(sharedRuns(words(o.title), words(x.title))), body: [], media: o.media.filter((m) => x.media.some((q) => equal(m, q))), labels: o.labels.filter((l) => x.labels.includes(l)), more: alikeIn(o.more, x.more), made: 0, at: 0 };
    else if (lineOf(x) === lineOf(b)) return o;
    else if (lineOf(o) === lineOf(b)) return x;
    const out = { ...o, title: text(b.title, o.title, x.title), body: linesOf(b.body, o.body, x.body), media: mediaOf(b.media, o.media, x.media), labels: F.some(both(b.labels, o.labels, x.labels)), more: fields(b.more, o.more, x.more), made: Math.min(o.made || x.made, x.made || o.made), at: Math.max(o.at, x.at) };
    for (const k of FLAT) out[k] = one(b[k], o[k], x[k]);
    // One side threw it away and the other one went on with it, so it stays.
    if (out.gone && !b.gone && !(o.gone && x.gone) && wentOn(b, o.gone ? x : o)) out.gone = undefined;
    return out;
  }

  // ---- whole boards --------------------------------------------------------------------------------------------------------------------

  /** `o` goes first where the two say different things, so callers put them in an order that everybody agrees on. */
  function boards(b, o, x) {
    const [mb, mo, mx] = [b, o, x].map((d) => new Map(d.notes.map((n) => [n.id, n])));
    let notes;
    if (o.notes === x.notes || x.notes === b.notes) notes = o.notes;
    else if (o.notes === b.notes) notes = x.notes;
    else {
      const order = weave(idsOf(b.notes), idsOf(o.notes), idsOf(x.notes));
      notes = order.map((id) => {
        const [p, q, r] = [mb.get(id), mo.get(id), mx.get(id)];
        if (q && r) return noteOf(p, q, r);
        if (!q && !r) return null;
        // Deleted for good on one side. It stays if the other one changed it.
        return !p || (wentOn(p, q || r) && !(p.gone && (q || r).gone)) ? q || r : null;
      }).filter(Boolean);
    }
    const labels = new Map(), on = new Set(notes.flatMap((n) => n.labels));
    for (const id of F.sorted(new Set([...o.labels.keys(), ...x.labels.keys()]))) {
      const [p, q, r] = [b, o, x].map((d) => d.labels.get(id));
      if (q !== undefined && r !== undefined) labels.set(id, one(p, q, r));
      else if (p === undefined || p !== (q ?? r) || on.has(id)) labels.set(id, q ?? r);
    }
    const seen = { ...x.seen }, odd = new Map();
    for (const [k, n] of Object.entries(o.seen)) seen[k] = Math.max(n, seen[k] || 0);
    for (const k of new Set([...o.odd.keys(), ...x.odd.keys()])) { const [p, q, r] = [b, o, x].map((d) => d.odd.get(k)), v = q && r ? fields(p || {}, q, r) : one(p, q, r); if (v) odd.set(k, v); }
    if (notes.some((n) => n.labels.some((l) => !labels.has(l)))) notes = notes.map((n) => (n.labels.some((l) => !labels.has(l)) ? { ...n, labels: F.some(n.labels, labels) } : n));
    const pics = new Map(x.pics);
    for (const [k, v] of o.pics) pics.set(k, pics.has(k) && order(pics.get(k).bytes, v.bytes) < 0 ? pics.get(k) : v);
    return { labels, notes, pics, seen, odd, more: F.rest(fields(b.more, o.more, x.more), F.HEAD) };
  }

  function order(a, b) {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  }
  const bytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
  /**
   * Two versions as one. `base` is what both were made from, as far as Drive knows. But two windows that have the board open have
   * often taken in what the other one wrote, and what both have by now isn't new twice, and what one has not seen yet isn't
   * deleted. So what counts is which edits a version says it has. `older` are more versions to look for what they have in common.
   */
  function merge(base, first, other, older = []) {
    base = bytes(base); first = bytes(first); other = bytes(other);
    if (!order(first, other) || !order(other, base)) return first;
    if (!order(first, base)) return other;
    if (order(first, other) > 0) [first, other] = [other, first];
    const [b, x, y] = [base, first, other].map(F.read);
    if (uncounted(b, x, y)) return F.write(boards(b, x, y));
    return F.write(meet([...older.map((o) => F.read(bytes(o))), b], x, y));
  }
  const sameSeen = (a, b) => under(a.seen, b.seen) && under(b.seen, a.seen);
  /** Changed without an editor that counts, so the versions don't say anything about it. */
  const uncounted = (b, x, y) => sameSeen(b, x) || sameSeen(b, y);
  /** If more versions than `base` are needed to put these two together. */
  merge.wants = (base, first, other) => {
    const [b, x, y] = [base, first, other].map((d) => F.read(bytes(d)));
    if (uncounted(b, x, y) || under(x.seen, y.seen) || under(y.seen, x.seen)) return false;
    const met = {};
    for (const [k, n] of Object.entries(x.seen)) if (y.seen[k]) met[k] = Math.min(n, y.seen[k]);
    return !sameSeen(b, { seen: met });
  };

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
   * What is open here and what somebody else saved, as one. Who has everything already doesn't merge again, and of two that are
   * made from the same edits the same one is taken everywhere. Without this, windows that merge at the same time would go on
   * merging each other's results. `had` are the versions from before.
   */
  function meet(had, mine, other) {
    const old = under(other.seen, mine.seen), ahead = under(mine.seen, other.seen);
    if (old && ahead) { const bare = (d) => F.write({ ...d, seen: {} }); return order(bare(mine), bare(other)) <= 0 ? mine : other; }
    if (old || ahead) return old ? mine : other;
    const [p, q] = order(F.write(mine), F.write(other)) <= 0 ? [mine, other] : [other, mine];
    return boards(common2(had, newest(had, p.seen, q.seen)), p, q);
  }
  /**
   * The newest versions that two others both know everything of, among all that were kept. If two windows wrote at once and merged
   * at once, there can be several with nothing in between.
   */
  function newest(had, one, other) {
    const sum = (d) => Object.values(d.seen).reduce((n, v) => n + v, 0), name = (d) => JSON.stringify(Object.entries(d.seen).sort()), top = [];
    const fits = had.filter((d) => under(d.seen, one) && under(d.seen, other)).map((d) => [sum(d), d]).sort((a, b) => b[0] - a[0]);
    for (const [, d] of fits) if (!top.some((t) => under(d.seen, t.seen))) top.push(d);
    return top.length ? top.sort((a, b) => (name(a) < name(b) ? -1 : 1)) : [had[0]];
  }
  /** Several versions as one, each two of them merged from what they have in common. */
  function common2(had, top) {
    return top.reduce((a, b) => {
      const seen = { ...a.seen };
      for (const [k, n] of Object.entries(b.seen)) seen[k] = Math.max(seen[k] || 0, n);
      return { ...boards(common2(had, newest(had, a.seen, b.seen)), a, b), seen };
    });
  }

  /** Where a place in the lines of one version is in another one. It stays behind the letter that was before it. */
  function follows(from, to, { id, at }) {
    const i0 = from.findIndex((l) => l.id === id), top = { id: to[0]?.id, at: 0 };
    if (i0 < 0 || !to.length) return top;
    let i = i0, start = to.findIndex((l) => l.id === id);
    if (start >= 0 && same(from[i], to[start])) return { id, at };
    // The line with whatever is new after it, as it may have been split. If it's gone, the one before it, as they may be one now.
    while (start < 0 && i > 0) { const { id: up } = from[--i]; start = to.findIndex((l) => l.id === up); }
    if (start < 0) return top;
    const had = new Set(idsOf(from)), news = [to[start]];
    for (let k = start + 1; k < to.length && !had.has(to[k].id); k++) news.push(to[k]);
    const p = pieced(from.slice(i, i0 + 1)), q = pieced(news), now = new Int32Array(p.length).fill(-1);
    align(p, q).forEach((a, j) => { if (a >= 0) now[a] = j; });
    let n = p.length - 1, left = 0;
    while (p[n].b?.id !== id) n--;
    for (n++; n < p.length && left < at; n++) left += p[n].t.length;
    for (let k = n - 1; k >= 0; k--) {
      let j = now[k], long = 0;
      if (j < 0) continue;
      while (!q[j].b) long += q[j--].t.length;
      return { id: q[j].b.id, at: long };
    }
    return { id: to[start].id, at: 0 };
  }

  N.merge = merge;
  N.merging = { boards, noteOf, linesOf, text, meet, NAMES, follows, letters, weave, common, order, under };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
