// Equations. They are typed the way one would type them in a mail, a/b, x^2, sqrt(x), sum_(i=1)^n, or as LaTeX, and the document
// keeps just that text. Here it becomes a tree, and from the tree a drawing, words for a screen reader, and what Word, web pages
// and Markdown want. The drawing is made of the letters of the computer's own serif font, measured one by one, with fraction bars,
// roots and tall brackets drawn as shapes.
'use strict';
(() => {
  const D = typeof module !== 'undefined' ? require('./format.js') : Docs;

  // ---- what can be written ------------------------------------------------------------------------------------------------------

  const words = (s) => Object.fromEntries(s.trim().split(/\s+/).map((x) => x.split(':')));
  const GREEK = words('alpha:α beta:β gamma:γ delta:δ epsilon:ε varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ pi:π rho:ρ sigma:σ varsigma:ς tau:τ upsilon:υ phi:φ varphi:φ chi:χ psi:ψ omega:ω ell:ℓ hbar:ħ Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω');
  const SIGNS = words('infty:∞ infinity:∞ oo:∞ partial:∂ nabla:∇ forall:∀ exists:∃ emptyset:∅ varnothing:∅ angle:∠ degree:° deg:° prime:′ Re:ℜ Im:ℑ aleph:ℵ ldots:… dots:… cdots:⋯ vdots:⋮ ddots:⋱ RR:ℝ NN:ℕ ZZ:ℤ QQ:ℚ CC:ℂ top:⊤ bot:⊥ triangle:△');
  const BINARY = words('times:× xx:× cdot:· div:÷ pm:± mp:∓ ast:∗ star:⋆ circ:∘ bullet:∙ cup:∪ union:∪ cap:∩ intersect:∩ setminus:∖ wedge:∧ land:∧ vee:∨ lor:∨ oplus:⊕ otimes:⊗ neg:¬ lnot:¬');
  const RELATION = words('le:≤ leq:≤ ge:≥ geq:≥ ne:≠ neq:≠ approx:≈ equiv:≡ sim:∼ simeq:≃ cong:≅ propto:∝ ll:≪ gg:≫ in:∈ notin:∉ ni:∋ subset:⊂ subseteq:⊆ supset:⊃ supseteq:⊇ to:→ rightarrow:→ leftarrow:← leftrightarrow:↔ Rightarrow:⇒ implies:⇒ Leftarrow:⇐ Leftrightarrow:⇔ iff:⇔ mapsto:↦ perp:⟂ parallel:∥ mid:∣ colon:: uparrow:↑ downarrow:↓');
  const BIG = words('sum:∑ prod:∏ coprod:∐ int:∫ iint:∬ iiint:∭ oint:∮ bigcup:⋃ bigcap:⋂ bigvee:⋁ bigwedge:⋀ bigoplus:⨁ bigotimes:⨂');
  const FUNCTIONS = new Set('sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan log ln lg exp det dim ker gcd lcm deg arg hom mod'.split(' ')), LIMITS = new Set('lim max min sup inf argmax argmin limsup liminf'.split(' '));
  const ACCENT = words('hat:^ widehat:^ bar:- overline:- vec:> dot:. ddot:: tilde:~ widetilde:~ underline:_');
  const AROUND = { abs: '||', norm: '‖‖', floor: '⌊⌋', ceil: '⌈⌉' };
  const OPS = [['<=>', '⇔'], ['<->', '↔'], ['|->', '↦'], ['...', '…'], ['<=', '≤'], ['>=', '≥'], ['!=', '≠'], ['=>', '⇒'], ['->', '→'], ['<-', '←'], ['+-', '±'], ['-+', '∓'], ['~~', '≈'], ['~=', '≅'], ['==', '≡'], [':=', '≔'], ['**', '∗'], ['*', '·'], ['-', '−'], ['~', '∼']];
  const REL = new Set('=<>≤≥≠≈≡∼≃≅∝≪≫∈∉∋⊂⊆⊃⊇→←↔⇒⇐⇔↦⟂∥∣:≔'), BIN = new Set('+−±∓·×÷∗⋆∘∙∪∩∖∧∨⊕⊗'), CLOSE = { '(': ')', '[': ']', '{': '}', '⟨': '⟩', '⌊': '⌋', '⌈': '⌉' };

  function scan(s) {
    const out = [], tex = s.includes('\\');
    let i = 0, gap = false;
    const put = (k, v) => { out.push({ k, v, gap }); gap = false; };
    while (i < s.length) {
      const c = s[i], rest = s.slice(i);
      let m;
      if (/\s/.test(c)) { gap = true; i++; continue; }
      if (c === '"') { const e = s.indexOf('"', i + 1), to = e < 0 ? s.length : e; put('text', s.slice(i + 1, to)); i = to + 1; continue; }
      if (c === '\\') {
        if (s[i + 1] === '\\') { put('row', '\\'); i += 2; continue; }
        if ((m = /^\\(text|mathrm|operatorname|textbf|mathbf|mathit|textit)\s*\{([^{}]*)\}/.exec(rest))) { put('text', m[2]); i += m[0].length; continue; }
        if ((m = /^\\(begin|end)\s*\{([a-z]+)\*?\}/i.exec(rest))) { put(m[1], m[2]); i += m[0].length; continue; }
        if ((m = /^\\([a-z]+)/i.exec(rest))) { put('name', m[1]); out[out.length - 1].tex = true; i += m[0].length; continue; }
        if (/[{}|]/.test(s[i + 1] || '')) { put(s[i + 1] === '|' ? 'bar2' : s[i + 1] === '{' ? 'open' : 'close', s[i + 1]); i += 2; continue; }
        i += 2; gap = true; continue; // \, \; and the like are only space
      }
      if ((m = /^\d+(?:[.,]\d+)*/.exec(rest))) { put('num', m[0]); i += m[0].length; continue; }
      if ((m = /^[a-z]+/i.exec(rest))) {
        const w = m[0], known = w in GREEK || w in SIGNS || w in BINARY || w in RELATION || w in BIG || w in ACCENT || w in AROUND || FUNCTIONS.has(w) || LIMITS.has(w) || /^(sqrt|root|frac|binom|matrix|cases|text)$/.test(w);
        if (known && (!tex || w.length > 2)) put('name', w); else if (!tex && (w.length > 3 || /^(if|else|and|or|for|then|with|when|of)$/.test(w))) put('text', w); else for (const l of w) put('id', l);
        i += w.length; continue;
      }
      if (c === '|') { if (s[i + 1] === '|') { put('bar2', '‖'); i += 2; } else if (rest.startsWith('|->')) { put('op', '↦'); i += 3; } else { put('bar', '|'); i++; } continue; }
      if ('([⟨⌊⌈'.includes(c)) { put('open', c); i++; continue; }
      if (')]⟩⌋⌉'.includes(c)) { put('close', c); i++; continue; }
      if (c === '{') { put('group', c); i++; continue; }
      if (c === '}') { put('end}', c); i++; continue; }
      if ('^_/,;&!\''.includes(c) && !rest.startsWith('!=')) { put(c, c); i++; continue; }
      const op = OPS.find(([a]) => rest.startsWith(a));
      if (op) { put('op', op[1]); i += op[0].length; continue; }
      const l = String.fromCodePoint(s.codePointAt(i));
      put(REL.has(l) || BIN.has(l) ? 'op' : /\p{L}/u.test(l) ? 'id' : Object.values(BIG).includes(l) ? 'big' : 'sign', l); i += l.length;
    }
    return { all: out, tex };
  }

  const row = (k) => ({ t: 'row', k }), opOf = (s) => ({ t: 'op', s, kind: REL.has(s) ? 'rel' : 'bin' });
  /** The text as a tree. Whatever is wrong or not finished is drawn as far as it goes, so it can be watched while typing. */
  function parse(source) {
    const { all, tex } = scan(String(source).slice(0, 4000));
    let i = 0, deep = 0;
    const peek = () => all[i], is = (k) => all[i]?.k === k, bare = (x) => (x.t === 'fence' && x.open === '(' && x.close === ')' && !x.keep ? x.a : x);
    const flat = (x) => (x.t === 'row' && x.k.length === 1 ? x.k[0] : x);
    /** Everything up to something that ends it. */
    function some(stop) {
      const k = [];
      if (++deep > 60) { i = all.length; deep--; return row(k); }
      while (i < all.length && !stop(all[i])) {
        const x = all[i];
        if (x.k === '/') {
          i++;
          // What touches the stroke without a space belongs to it: 2x/3y is one fraction, 1/2 x is a half times x.
          const up = [];
          let near = !x.gap;
          while (k.length && holds(k[k.length - 1]) && (near || !up.length)) { const l = k.pop(); up.unshift(l); near = !l.gap; if (tex) break; }
          if (up.length && up[0].t !== 'fence' && isFn(k[k.length - 1])) up.unshift(k.pop());
          const down = [];
          while (i < all.length && !stop(all[i]) && starts(all[i]) && (!down.length || (!all[i].gap && !tex))) down.push(scripts(atom()));
          if (!down.length && is('op') && /[−±]/.test(all[i].v)) { down.push({ t: 'op', s: all[i++].v, kind: 'ord' }); if (i < all.length && !stop(all[i])) down.push(scripts(atom())); }
          k.push({ t: 'frac', a: bare(flat(row(up))), b: bare(flat(row(down))), gap: up[0]?.gap });
          continue;
        }
        const { gap } = x, a = scripts(atom());
        if (a) { a.gap = gap; k.push(a); }
      }
      deep--;
      return row(k);
    }
    const isFn = (x) => x && (x.t === 'fn' || (x.t === 'script' && x.a.t === 'fn'));
    const holds = (x) => x.t !== 'op' && x.t !== 'big' && !(x.t === 'script' && x.a.t === 'big') && !(x.t === 'sign' && /[,;]/.test(x.s));
    const starts = (x) => /^(id|num|name|open|group|text|sign|bar|bar2|begin)$/.test(x.k) && !(x.k === 'name' && (x.v in BINARY || x.v in RELATION));
    /** One thing after ^ or _, or as what a command wants. */
    function arg() {
      if (i >= all.length) return row([]);
      if (is('group')) { i++; const a = some((x) => x.k === 'end}'); i++; return a; }
      if (is('op')) { const s = { t: 'op', s: all[i++].v, kind: 'ord' }; return i < all.length && starts(all[i]) && !all[i].gap ? row([s, bare(atom())]) : s; }
      if (/^(close|end}|[,;&/])$/.test(all[i].k)) return row([]);
      return bare(atom());
    }
    function scripts(a) {
      let sub, sup;
      for (;;) {
        if (is('^') && sup === undefined) { i++; sup = arg(); } else if (is('_') && sub === undefined) { i++; sub = arg(); } else if (is("'")) { let n = 0; while (is("'")) { i++; n++; } const p = { t: 'sign', s: '′'.repeat(n) }; sup = sup ? row([p, sup]) : p; } else if (is('!') && !is('op')) { i++; const b = sub || sup ? { t: 'script', a, sub, sup } : a; return row([b, { t: 'sign', s: '!' }]); } else break;
      }
      return sub || sup ? { t: 'script', a: a || row([]), sub, sup } : a;
    }
    /** Cells with , and rows with ; between brackets, or & and \\ in LaTeX. */
    function cells(stop) {
      const rows = [[]], cut = (x) => /^([,;&]|row)$/.test(x.k) || stop(x);
      while (i < all.length) {
        rows[rows.length - 1].push(some(cut));
        if (i >= all.length || stop(all[i])) break;
        if (/^(;|row)$/.test(all[i++].k)) { if (i < all.length && stop(all[i])) break; rows.push([]); }
      }
      return rows;
    }
    /** If a ; stands between this bracket and its end, it is a matrix. */
    function rows() { let d = 0; for (let j = i; j < all.length; j++) { const { k } = all[j]; if (k === 'open') d++; else if (k === 'close') { if (!d--) return false; } else if (k === ';' && !d) return true; } return false; }
    function atom() {
      const x = all[i++], close = (y) => y.k === 'close';
      switch (x.k) {
        case 'num': return { t: 'num', s: x.v };
        case 'id': return { t: 'id', s: x.v };
        case 'text': return { t: 'text', s: x.v };
        case 'sign': return { t: 'sign', s: x.v };
        case 'big': return { t: 'big', s: x.v };
        case 'op': return opOf(x.v);
        case '^': case '_': i--; return scripts(row([])) || row([]);
        case ',': case ';': return { t: 'sign', s: x.v };
        case '!': return { t: 'sign', s: '!' };
        case "'": return { t: 'sign', s: '′' };
        case '/': case '&': case 'row': case 'end}': case 'end': return row([]);
        case 'close': return { t: 'sign', s: x.v };
        case 'group': { const a = some((y) => y.k === 'end}'); i++; return tex || all[i - 2]?.k === 'group' ? a : { t: 'fence', open: '{', close: '}', a }; }
        case 'open': {
          if (/[([]/.test(x.v) && rows()) { const r = cells(close), e = all[i++]?.v || CLOSE[x.v]; return { t: 'fence', open: x.v, close: e, a: { t: 'table', rows: r } }; }
          const a = some((y) => close(y) || (x.v === '{' && y.k === 'end}')), e = all[i] ? all[i++].v : '';
          return { t: 'fence', open: x.v, close: e, a, ...(tex ? { keep: true } : {}) };
        }
        case 'bar': case 'bar2': {
          const at = i, a = some((y) => y.k === x.k || y.k === 'close' || y.k === 'end}');
          if (is(x.k) && a.k.length) { i++; const s = x.k === 'bar' ? '|' : '‖'; return { t: 'fence', open: s, close: s, a }; }
          i = at;
          return { t: 'op', s: x.k === 'bar' ? '∣' : '∥', kind: 'rel' };
        }
        case 'begin': {
          const kind = x.v, r = cells((y) => y.k === 'end'), f = { pmatrix: '()', bmatrix: '[]', vmatrix: '||', Vmatrix: '‖‖', Bmatrix: '{}', cases: '{' }[kind];
          i++;
          const a = { t: 'table', rows: r, ...(/cases|align|split/.test(kind) ? { left: /cases/.test(kind) ? 'l' : 'rl' } : {}) };
          return f ? { t: 'fence', open: f[0], close: f[1] || '', a } : a;
        }
        default: return named(x);
      }
    }
    function named(x) {
      const n = x.v;
      if (n in GREEK) return { t: 'id', s: GREEK[n], up: /^[A-Z]/.test(n) || undefined };
      if (n in SIGNS && !(n === 'deg' && !x.tex)) return { t: 'sign', s: SIGNS[n] };
      if (n in BINARY) return { t: 'op', s: BINARY[n], kind: 'bin' };
      if (n in RELATION) return { t: 'op', s: RELATION[n], kind: 'rel' };
      if (n in BIG) return { t: 'big', s: BIG[n] };
      if (LIMITS.has(n)) return { t: 'big', s: n, word: true };
      if (FUNCTIONS.has(n)) return { t: 'fn', s: n };
      if (n in ACCENT) return { t: 'accent', s: ACCENT[n], a: arg() };
      if (n in AROUND) return { t: 'fence', open: AROUND[n][0], close: AROUND[n][1], a: arg() };
      if (n === 'sqrt' || n === 'root') {
        let deg;
        if (n === 'sqrt' && is('open') && all[i].v === '[') { i++; deg = some((y) => y.k === 'close'); i++; } else if (n === 'root') deg = arg();
        return { t: 'root', a: arg(), n: deg };
      }
      if (/^[dt]?frac$/.test(n) || n === 'binom') {
        let a, b;
        if (!tex && is('open')) { i++; a = some((y) => y.k === 'close' || y.k === ','); if (is(',')) { i++; b = some((y) => y.k === 'close'); i++; } else { i++; b = arg(); } } else { a = arg(); b = arg(); }
        const f = { t: 'frac', a, b };
        return n === 'binom' ? { t: 'fence', open: '(', close: ')', a: { ...f, bare: true } } : f;
      }
      if (n === 'matrix' || n === 'cases') { if (is('open')) i++; const r = cells((y) => y.k === 'close'); i++; const a = { t: 'table', rows: r, ...(n === 'cases' ? { left: 'l' } : {}) }; return n === 'cases' ? { t: 'fence', open: '{', close: '', a } : a; }
      if (n === 'left' || n === 'right') {
        const d = all[i], sign = !d ? '' : d.k === 'bar' ? '|' : d.k === 'bar2' ? '‖' : d.k === 'num' && /^\./.test(d.v) ? '' : d.v;
        if (n === 'right') return row([]);
        i++;
        const a = some((y) => y.k === 'name' && y.v === 'right');
        i++;
        const e = all[i++], end = !e ? '' : e.k === 'bar' ? '|' : e.k === 'bar2' ? '‖' : e.v;
        return { t: 'fence', open: sign === '.' ? '' : sign, close: end === '.' ? '' : end, a, keep: true };
      }
      if (n === 'langle') return some2('⟨', 'rangle');
      if (n === 'lfloor') return some2('⌊', 'rfloor'); if (n === 'lceil') return some2('⌈', 'rceil');
      if (/^(quad|qquad|displaystyle|textstyle|limits|nolimits|big|Big|bigg|Bigg)$/.test(n)) return row([]);
      return { t: 'text', s: x.tex ? '\\' + n : n };
    }
    function some2(open, end) { const a = some((y) => y.k === 'name' && y.v === end); i++; return { t: 'fence', open, close: CLOSE[open], a, keep: true }; }
    const top = [];
    while (i < all.length) { const n = i; top.push(...some(() => false).k); if (i === n) i++; }
    return tidy(row(top));
  }
  /** Rows in rows are one, and a minus with nothing in front of it is a sign. */
  function tidy(x) {
    if (!x || typeof x !== 'object') return x;
    if (x.t === 'row') {
      const k = [];
      for (const c of x.k) { const y = tidy(c); if (y.t === 'row') k.push(...y.k); else k.push(y); }
      k.forEach((c, i) => { const p = k[i - 1]; if (c.t === 'op' && c.kind === 'bin' && (!p || (p.t === 'op' && p.kind !== 'ord') || (p.t === 'sign' && /[,;]/.test(p.s)) || p.t === 'big')) k[i] = { ...c, kind: 'ord' }; });
      return k.length === 1 ? k[0] : { ...x, k };
    }
    const y = { ...x };
    for (const n of ['a', 'b', 'n', 'sub', 'sup']) if (y[n]) y[n] = tidy(y[n]);
    if (y.rows) y.rows = y.rows.map((r) => r.map(tidy));
    return y;
  }
  const kidsOf = (x) => (x.t === 'row' ? x.k : [x]);
  /** Whether limits go above and below, which is so for all but integrals. */
  const stacked = (x) => x.t === 'big' && !/[∫∬∭∮]/.test(x.s);

  // ---- the drawing ----------------------------------------------------------------------------------------------------------------

  // Everything is in parts of the size of the letters around it, so one drawing fits any size.
  const FONT = '"STIX Two Text","Cambria Math",Cambria,"Times New Roman","Liberation Serif",serif', AT = 200, RULE = 0.045, sizes = new Map();
  let brush = null, axis = 0;
  function glyph(s, slant) {
    const key = (slant ? 'i' : 'n') + s;
    if (sizes.has(key)) return sizes.get(key);
    brush ??= document.createElement('canvas').getContext('2d');
    brush.font = `${slant ? 'italic ' : ''}${AT}px ${FONT}`;
    const m = brush.measureText(s), g = { w: m.width / AT, a: m.actualBoundingBoxAscent / AT, d: m.actualBoundingBoxDescent / AT, l: m.actualBoundingBoxLeft / AT, r: m.actualBoundingBoxRight / AT };
    sizes.set(key, g);
    return g;
  }
  const r4 = (n) => Math.round(n * 1000) / 1000, esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const shift = (b, x, y) => (at, base) => b.put(at + x, base + y);
  const pen = (d, x, y, fill) => `<path transform="translate(${r4(x)} ${r4(y)})" d="${d}"${fill ? '' : ` fill="none" stroke="currentColor" stroke-width="${RULE}" stroke-linejoin="round"`}/>`;
  const bar = (x, y, w, h = RULE) => `<rect x="${r4(x)}" y="${r4(y)}" width="${r4(w)}" height="${r4(h)}"/>`;
  function letters(s, z, slant) {
    const g = glyph(s, slant), over = slant ? Math.max(0, g.r - g.w) : 0;
    return { w: (g.w + over * 0.8) * z, a: Math.max(g.a, 0.45) * z, d: Math.max(g.d, 0) * z, top: g.a * z, put: (x, y) => `<text x="${r4(x)}" y="${r4(y)}" font-size="${r4(z)}"${slant ? ' font-style="italic"' : ''}>${esc(s)}</text>` };
  }
  function beside(list) {
    let w = 0, a = 0, d = 0; const at = [];
    for (const [b, gap] of list) { w += gap; at.push(w); w += b.w; a = Math.max(a, b.a); d = Math.max(d, b.d); }
    return { w, a, d, put: (x, y) => list.map(([b], i) => b.put(x + at[i], y)).join('') };
  }
  /** A bracket that is as tall as what it stands around. */
  function fence(s, z, a, d) {
    if (!s) return { w: 0, a, d, put: () => '' };
    const mid = axis * z, half = Math.max(a - mid, d + mid) + 0.04 * z, g = glyph(s);
    if (half * 2 <= 1.15 * z && !/[|‖]/.test(s)) { const c = (g.a - g.d) / 2 * z, y0 = mid - c; return { ...letters(s, z), a: g.a * z + y0, d: g.d * z - y0, put: (x, y) => letters(s, z).put(x, y - y0) }; }
    const h = Math.max(half, 0.52 * z), t = -h, w = /[|‖]/.test(s) ? 0.2 * z : Math.min(0.62, 0.3 + h * 0.07) * z, e = 0.07 * z, right = /[)\]}⌋⌉⟩]/.test(s), k = 0.12 * z;
    const flip = (p) => (right ? `<g transform="translate(${r4(w)} 0) scale(-1 1)">${p}</g>` : p), n = r4, l = e, r = w - e;
    let p;
    if (/[()]/.test(s)) { const q = h * 0.45; p = pen(`M${n(r)} ${n(t)}C${n(l)} ${n(t + q)} ${n(l)} ${n(h - q)} ${n(r)} ${n(h)}C${n(l + k * 0.9)} ${n(h - q)} ${n(l + k * 0.9)} ${n(t + q)} ${n(r)} ${n(t)}Z`, 0, 0, true); }
    else if (/[|‖]/.test(s)) p = (s === '|' ? [w / 2] : [w * 0.25, w * 0.75]).map((x) => bar(x - RULE / 2, t, RULE, h * 2)).join('');
    else if (/[⟨⟩]/.test(s)) p = pen(`M${n(r)} ${n(t)}L${n(l)} 0L${n(r)} ${n(h)}`, 0, 0);
    else if (/[{}]/.test(s)) { const m = (l + r) / 2, c = Math.min(h * 0.3, 0.28 * z); p = pen(`M${n(r)} ${n(t)}Q${n(m)} ${n(t)} ${n(m)} ${n(t + c)}L${n(m)} ${n(-c)}Q${n(m)} 0 ${n(l)} 0Q${n(m)} 0 ${n(m)} ${n(c)}L${n(m)} ${n(h - c)}Q${n(m)} ${n(h)} ${n(r)} ${n(h)}`, 0, 0); }
    else p = pen(`M${n(r)} ${n(t)}${/[⌊⌋]/.test(s) ? 'M' : 'L'}${n(l + e / 2)} ${n(t)}L${n(l + e / 2)} ${n(h)}${/[⌈⌉]/.test(s) ? '' : `L${n(r)} ${n(h)}`}`, 0, 0);
    return { w, a: h + mid, d: h - mid, put: (x, y) => `<g transform="translate(${r4(x)} ${r4(y - mid)})">${flip(p)}</g>` };
  }
  /** `z` is the size and `big` says whether there is room: limits go above and below and fractions keep their size. */
  function box(x, z, big, small) {
    const sub = (y, k = 0.7) => box(y, Math.max(0.5, z * k), false, true);
    switch (x.t) {
      case 'row': return line(x.k, z, big, small);
      case 'id': return letters(x.s, z, !x.up && /\p{L}/u.test(x.s) && !/[ℓħ]/.test(x.s));
      case 'num': case 'text': case 'fn': case 'sign': return x.s === '…' ? { ...letters('…', z), a: 0.45 * z } : letters(x.s, z);
      case 'op': return x.s === '∣' ? { ...letters('|', z), a: 0.68 * z, d: 0.2 * z } : letters(x.s, z);
      case 'big': {
        if (x.word) return letters(x.s, z);
        const k = /[∫∬∭∮]/.test(x.s) ? (big ? 1.7 : 1.15) : big ? 1.45 : 1.05, g = glyph(x.s), c = (g.a - g.d) / 2 * z * k - axis * z, b = letters(x.s, z * k);
        return { w: b.w, a: g.a * z * k - c, d: g.d * z * k + c, put: (at, y) => b.put(at, y + c) };
      }
      case 'frac': {
        const k = big ? 1 : 0.76, a = box(x.a, z * k, false, small || !big), b = box(x.b, z * k, false, small || !big), pad = 0.1 * z, w = Math.max(a.w, b.w, 0.3 * z) + pad * 2, mid = axis * z, gap = (big ? 0.16 : 0.09) * z, up = mid + gap + a.d + RULE * z / 2, down = -mid + gap + b.a + RULE * z / 2;
        return { w: w + 0.08 * z, a: up + a.a, d: down + b.d, put: (at, y) => a.put(at + 0.04 * z + (w - a.w) / 2, y - up) + b.put(at + 0.04 * z + (w - b.w) / 2, y + down) + (x.bare ? '' : bar(at + 0.04 * z, y - mid - RULE * z / 2, w, RULE * z)) };
      }
      case 'root': {
        const a = box(x.a, z, big, small), n = x.n && box(x.n, Math.max(0.42, z * 0.55), false, true), top = Math.max(a.a, 0.6 * z) + 0.12 * z, low = Math.max(a.d, 0.02 * z) + 0.06 * z, h = top + low, w = 0.52 * z, in0 = n ? Math.max(0, n.w - 0.24 * z) : 0, q = r4;
        const tick = `M${q(0.03 * z)} ${q(-h * 0.42 + low)}L${q(0.14 * z)} ${q(-h * 0.48 + low)}L${q(0.3 * z)} ${q(low - 0.04 * z)}L${q(w - 0.04 * z)} ${q(-top)}L${q(w + a.w + 0.08 * z)} ${q(-top)}`;
        return { w: in0 + w + a.w + 0.12 * z, a: Math.max(top + 0.06 * z, n ? h * 0.5 - low + 0.1 * z + n.a + n.d : 0), d: low, put: (at, y) => pen(tick, at + in0, y) + (n ? n.put(at + in0 + 0.24 * z - n.w + 0.02 * z, y + low - h * 0.5 - 0.08 * z - n.d) : '') + a.put(at + in0 + w, y) };
      }
      case 'fence': { const a = box(x.a, z, big, small), l = fence(x.open, z, a.a, a.d), r = fence(x.close, z, a.a, a.d); return beside([[l, 0], [a, 0.02 * z], [r, 0.02 * z]]); }
      case 'accent': {
        const a = box(x.a, z, big, small), y0 = (a.top ?? a.a) + 0.1 * z, w = Math.max(a.w, 0.3 * z), m = a.w / 2 + 0.03 * z, q = r4, e = 0.13 * z;
        const mark = { '-': [`M${q(0.03 * z)} 0H${q(w)}`], _: [`M0 ${q(y0 + a.d + 0.08 * z)}H${q(w)}`], '^': [`M${q(m - e)} 0L${q(m)} ${q(-0.13 * z)}L${q(m + e)} 0`], '~': [`M${q(m - e * 1.2)} 0C${q(m - e * 0.5)} ${q(-0.16 * z)} ${q(m + e * 0.5)} ${q(0.08 * z)} ${q(m + e * 1.2)} ${q(-0.08 * z)}`], '>': [`M${q(0.02 * z)} ${q(-0.06 * z)}H${q(w + 0.04 * z)}M${q(w - 0.07 * z)} ${q(-0.15 * z)}L${q(w + 0.04 * z)} ${q(-0.06 * z)}L${q(w - 0.07 * z)} ${q(0.03 * z)}`] }[x.s];
        const dots = x.s === '.' ? [m] : x.s === ':' ? [m - 0.1 * z, m + 0.1 * z] : [];
        return { w: Math.max(a.w, x.s === '>' ? w + 0.05 * z : 0), a: x.s === '_' ? a.a : y0 + 0.18 * z, d: x.s === '_' ? a.d + 0.14 * z : a.d, put: (at, y) => a.put(at, y) + (mark ? pen(mark[0], at, y - y0) : dots.map((c) => `<circle cx="${q(at + c)}" cy="${q(y - y0 - 0.05 * z)}" r="${q(0.045 * z)}"/>`).join('')) };
      }
      case 'script': {
        const a = box(x.a, z, big, small), prime = x.sup?.t === 'sign' && x.sup.s[0] === '′', p = x.sup && (prime ? box(x.sup, z * 0.9, false, true) : sub(x.sup)), s = x.sub && sub(x.sub);
        if (stacked(x.a) && big) {
          const w = Math.max(a.w, p?.w || 0, s?.w || 0), g = 0.1 * z, mid = (b) => (w - b.w) / 2;
          return { w, a: a.a + (p ? g + p.a + p.d : 0), d: a.d + (s ? g + s.a + s.d : 0), put: (at, y) => a.put(at + mid(a), y) + (p ? p.put(at + mid(p), y - a.a - g - p.d) : '') + (s ? s.put(at + mid(s), y + a.d + g + s.a) : '') };
        }
        const tall = x.a.t === 'big' && !x.a.word, up = prime ? 0.04 * z : Math.max(0.36 * z, (a.top ?? a.a) - (tall ? 0.25 : 0.32) * z, p ? p.d + 0.2 * z : 0); let down = Math.max(0.16 * z, a.d + (tall ? 0.02 : 0.08) * z, s ? s.a - 0.42 * z : 0);
        if (p && s) down = Math.max(down, s.a + 0.12 * z - (up - p.d));
        const gap = 0.04 * z, back = tall && /∫/.test(x.a.s) ? 0.22 * z : 0;
        return { w: a.w + gap + Math.max(p?.w || 0, (s?.w || 0) - back) + 0.03 * z, a: Math.max(a.a, p ? up + p.a : 0), d: Math.max(a.d, s ? down + s.d : 0), put: (at, y) => a.put(at, y) + (p ? p.put(at + a.w + gap, y - up) : '') + (s ? s.put(at + a.w + gap - back, y + down) : '') };
      }
      case 'table': {
        const rows = x.rows.map((r) => r.map((c) => box(c, z, false, small))), n = Math.max(1, ...rows.map((r) => r.length)), w = Array.from({ length: n }, (_, c) => Math.max(0, ...rows.map((r) => r[c]?.w || 0))), gap = 0.3 * z, gx = (x.left === 'rl' ? 0.25 : 0.85) * z;
        const hs = rows.map((r) => [Math.max(0.6 * z, ...r.map((c) => c.a)), Math.max(0.12 * z, ...r.map((c) => c.d))]), h = hs.reduce((s, [a, d]) => s + a + d, 0) + gap * (rows.length - 1), top = h / 2 + axis * z;
        return { w: w.reduce((s, v) => s + v, 0) + gx * (n - 1), a: top, d: h - top, put: (at, y) => { let out = '', yy = y - top; rows.forEach((r, i) => { let xx = at; yy += hs[i][0]; r.forEach((c, k) => { const how = x.left ? x.left[Math.min(k, x.left.length - 1)] : 'c'; out += c.put(xx + (how === 'l' ? 0 : how === 'r' ? w[k] - c.w : (w[k] - c.w) / 2), yy); xx += w[k] + gx; }); yy += hs[i][1] + gap; }); return out; } };
      }
    }
    return letters('', z);
  }
  function line(k, z, big, small) {
    let before = null;
    return beside(k.map((x) => {
      const p = before, o = (y) => (y?.t === 'op' ? y.kind : y?.t === 'script' && y.a.t === 'op' ? y.a.kind : ''), big2 = (y) => y?.t === 'big' || (y?.t === 'script' && y.a.t === 'big'), fn = (y) => y?.t === 'fn' || (y?.t === 'script' && y.a.t === 'fn');
      before = x;
      let g = 0;
      if (p) {
        if (o(x) === 'rel' || o(p) === 'rel') g = small ? 0.13 : 0.27; else if (o(x) === 'bin' || o(p) === 'bin') g = small ? 0.09 : 0.2;
        else if (p.t === 'sign' && /[,;]/.test(p.s)) g = 0.2; else if (big2(p)) g = 0.17; else if (big2(x) || fn(x)) g = 0.14; else if (fn(p) && x.t !== 'fence') g = 0.14; else if (p.t === 'text' || x.t === 'text') g = x.gap ? 0.25 : 0.05; else if (x.t === 'text' || x.gap && p.t === 'num' && x.t === 'num') g = 0.2;
      }
      return [box(x, z, big, small), g * z];
    }));
  }
  const drawn = new Map();
  /** An equation as SVG, with its width, what is above the line and what is below it, in parts of the size of the text. */
  function draw(eq, big = false) {
    const key = (big ? '1' : '0') + eq;
    if (drawn.has(key)) return drawn.get(key);
    if (!axis) { const g = glyph('−'); axis = (g.a - g.d) / 2; }
    const tree = parse(eq), b = box(tree, 1.06, big, false), e = 0.06, w = b.w + e * 2, a = b.a + e, d = b.d + e, say = esc(speak(tree));
    const out = { w, a, d, svg: `<svg role="img" aria-label="${say}" viewBox="0 0 ${r4(w)} ${r4(a + d)}" style="width:${r4(w)}em;height:${r4(a + d)}em;vertical-align:${r4(-d)}em" fill="currentColor" font-family='${FONT}'>${b.put(e, a)}</svg>` };
    if (drawn.size > 2000) drawn.clear();
    drawn.set(key, out);
    return out;
  }

  // ---- as words, LaTeX, MathML and for Word ----------------------------------------------------------------------------------------

  const back = (...lists) => { const m = new Map(); for (const l of lists) for (const [n, s] of Object.entries(l)) if (!m.has(s)) m.set(s, n); return m; };
  const NAME = back(GREEK, SIGNS, BINARY, RELATION, BIG);
  const SAY = { '−': 'minus', '+': 'plus', '=': 'equals', '·': 'times', '×': 'times', '÷': 'divided by', '±': 'plus or minus', '<': 'is less than', '>': 'is greater than', '≤': 'is at most', '≥': 'is at least', '≠': 'is not', '≈': 'is about', '→': 'to', '∈': 'in', '∞': 'infinity', '∑': 'the sum', '∏': 'the product', '∫': 'the integral', '!': 'factorial', '′': 'prime', '°': 'degrees', '⇒': 'implies', '∂': 'partial' };
  function speak(x) {
    if (!x) return '';
    const s = (y) => speak(y), one = (y) => (/^(id|num|sign|text|fn)$/.test(y.t) ? s(y) : `(${s(y)})`);
    switch (x.t) {
      case 'row': return x.k.map(s).filter(Boolean).join(' ');
      case 'op': case 'big': case 'sign': case 'id': return SAY[x.s] || (NAME.get(x.s) && x.s.charCodeAt(0) > 127 ? NAME.get(x.s) : x.s);
      case 'frac': return x.bare ? `${one(x.a)} choose ${one(x.b)}` : `${one(x.a)} over ${one(x.b)}`;
      case 'root': return x.n ? `root ${s(x.n)} of ${one(x.a)}` : `the square root of ${one(x.a)}`;
      case 'script': if (x.a.t === 'big') return `${s(x.a)}${x.sub ? ` from ${s(x.sub)}` : ''}${x.sup ? ` to ${s(x.sup)}` : ''} of`; return `${one(x.a)}${x.sub ? ` sub ${s(x.sub)}` : ''}${x.sup ? (x.sup.s === '2' ? ' squared' : x.sup.s === '3' ? ' cubed' : /′/.test(x.sup.s || '') ? ' prime' : ` to the power of ${s(x.sup)}`) : ''}`;
      case 'fence': return x.open === '|' ? `the absolute value of ${s(x.a)}` : `(${s(x.a)})`;
      case 'accent': return `${s(x.a)} ${{ '^': 'hat', '-': 'bar', '>': 'vector', '.': 'dot', ':': 'double dot', '~': 'tilde', _: 'underlined' }[x.s]}`;
      case 'table': return `a table, ${x.rows.map((r) => r.map(s).join(', ')).join('; ')}`;
      default: return x.s || '';
    }
  }
  const MARK = { '^': 'hat', '-': 'bar', '>': 'vec', '.': 'dot', ':': 'ddot', '~': 'tilde', _: 'underline' };
  function latex(x) {
    if (typeof x === 'string') x = parse(x);
    const l = (y) => (y ? latex(y) : ''), g = (y) => `{${l(y)}}`, sign = (s) => { const n = NAME.get(s); return s === '−' ? '-' : s === '…' ? '\\ldots ' : n && s.charCodeAt(0) > 127 && n !== 'oo' ? `\\${n} ` : s; };
    switch (x.t) {
      case 'row': return x.k.map(l).join('');
      case 'text': return x.s[0] === '\\' ? x.s + ' ' : `\\text{${x.s.replace(/[{}\\$]/g, '')}}`;
      case 'fn': return `\\${/^(lcm|mod)$/.test(x.s) ? `operatorname{${x.s}}` : x.s + ' '}`;
      case 'big': return x.word ? (/^arg/.test(x.s) ? `\\operatorname{${x.s}}` : `\\${x.s} `) : sign(x.s);
      case 'frac': return `\\${x.bare ? 'binom' : 'frac'}${g(x.a)}${g(x.b)}`;
      case 'root': return `\\sqrt${x.n ? `[${l(x.n)}]` : ''}${g(x.a)}`;
      case 'script': return (/^(id|num|big|fn|sign|fence)$/.test(x.a.t) ? l(x.a) : g(x.a)) + (x.sub ? `_${g(x.sub)}` : '') + (x.sup ? `^${g(x.sup)}` : '');
      case 'accent': return `\\${MARK[x.s]}${g(x.a)}`;
      case 'table': return `\\begin{${x.left === 'l' ? 'cases' : x.left ? 'aligned' : 'matrix'}}${x.rows.map((r) => r.map(l).join(' & ')).join(' \\\\ ')}\\end{${x.left === 'l' ? 'cases' : x.left ? 'aligned' : 'matrix'}}`;
      case 'fence': {
        if (x.a.t === 'frac' && x.a.bare) return l(x.a);
        if (x.a.left === 'l' && x.open === '{') return l(x.a);
        const e = (s) => ({ '{': '\\{', '}': '\\}', '‖': '\\|', '⟨': '\\langle ', '⟩': '\\rangle ', '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ', '': '.' })[s] ?? s;
        return `\\left${e(x.open)}${l(x.a)}\\right${e(x.close)}`;
      }
      default: return x.t === 'num' ? x.s : sign(x.s);
    }
  }
  function mathml(eq, big = false) {
    const m = (x) => {
      if (!x) return '<mrow></mrow>';
      switch (x.t) {
        case 'row': return `<mrow>${x.k.map(m).join('')}</mrow>`;
        case 'id': return `<mi${x.up ? ' mathvariant="normal"' : ''}>${esc(x.s)}</mi>`; case 'num': return `<mn>${esc(x.s)}</mn>`; case 'text': return `<mtext>${esc(x.s)}</mtext>`; case 'fn': return `<mi>${x.s}</mi>`; case 'sign': return /[∞ℝℕℤℚℂ∅]/.test(x.s) ? `<mi>${x.s}</mi>` : `<mo>${esc(x.s)}</mo>`;
        case 'op': case 'big': return x.word ? `<mi>${x.s}</mi>` : `<mo>${esc(x.s)}</mo>`;
        case 'frac': return `<mfrac${x.bare ? ' linethickness="0"' : ''}>${m(x.a)}${m(x.b)}</mfrac>`;
        case 'root': return x.n ? `<mroot>${m(x.a)}${m(x.n)}</mroot>` : `<msqrt>${m(x.a)}</msqrt>`;
        case 'fence': return `<mrow><mo stretchy="true">${x.open}</mo>${m(x.a)}<mo stretchy="true">${x.close}</mo></mrow>`;
        case 'accent': return x.s === '_' ? `<munder>${m(x.a)}<mo>_</mo></munder>` : `<mover accent="true">${m(x.a)}<mo>${{ '^': '^', '-': '¯', '>': '→', '.': '˙', ':': '¨', '~': '~' }[x.s]}</mo></mover>`;
        case 'script': { const [u, o] = stacked(x.a) && big ? ['under', 'over'] : ['sub', 'sup'], n = x.sub && x.sup ? u + o : x.sub ? u : o; return `<m${n}>${m(x.a)}${x.sub ? m(x.sub) : ''}${x.sup ? m(x.sup) : ''}</m${n}>`; }
        case 'table': return `<mtable>${x.rows.map((r) => `<mtr>${r.map((c) => `<mtd>${m(c)}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
      }
      return '';
    };
    return `<math xmlns="http://www.w3.org/1998/Math/MathML"${big ? ' display="block"' : ''}>${m(parse(eq))}</math>`;
  }
  /** What Word has for an equation. */
  function omml(eq, runProps = '') {
    const t = (s, plain) => `<m:r>${plain ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ''}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>${runProps}</w:rPr><m:t xml:space="preserve">${esc(s)}</m:t></m:r>`, e = (x, n = 'e') => `<m:${n}>${x ? o(x) : ''}</m:${n}>`;
    const many = (k) => { let out = ''; for (let i = 0; i < k.length; i++) { const x = k[i], b = x.t === 'script' ? x.a : x; if (b.t === 'big' && !b.word) { let j = i + 1; while (j < k.length && !(k[j].t === 'op' && k[j].kind === 'rel')) j++; out += nary(b, x, row(k.slice(i + 1, j))); i = j - 1; } else out += o(x); } return out; };
    const nary = (b, x, a) => `<m:nary><m:naryPr><m:chr m:val="${b.s}"/><m:limLoc m:val="${stacked(b) ? 'undOvr' : 'subSup'}"/>${x.sub ? '' : '<m:subHide m:val="1"/>'}${x.sup ? '' : '<m:supHide m:val="1"/>'}</m:naryPr>${e(x.sub, 'sub')}${e(x.sup, 'sup')}${e(a)}</m:nary>`;
    const o = (x) => {
      switch (x.t) {
        case 'row': return many(x.k);
        case 'id': return t(x.s, x.up); case 'text': return `<m:r><m:rPr><m:nor/></m:rPr><m:t xml:space="preserve">${esc(x.s)}</m:t></m:r>`;
        case 'big': return x.word ? t(x.s, true) : nary(x, x, null);
        case 'frac': return `<m:f>${x.bare ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}${e(x.a, 'num')}${e(x.b, 'den')}</m:f>`;
        case 'root': return `<m:rad>${x.n ? '' : '<m:radPr><m:degHide m:val="1"/></m:radPr>'}${e(x.n, 'deg')}${e(x.a)}</m:rad>`;
        case 'fence': return `<m:d><m:dPr><m:begChr m:val="${x.open}"/><m:endChr m:val="${x.close}"/></m:dPr>${e(x.a)}</m:d>`;
        case 'accent': return x.s === '-' || x.s === '_' ? `<m:bar><m:barPr><m:pos m:val="${x.s === '-' ? 'top' : 'bot'}"/></m:barPr>${e(x.a)}</m:bar>` : `<m:acc><m:accPr><m:chr m:val="${{ '^': '\u0302', '>': '\u20d7', '.': '\u0307', ':': '\u0308', '~': '\u0303' }[x.s]}"/></m:accPr>${e(x.a)}</m:acc>`;
        case 'table': return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${Math.max(1, ...x.rows.map((r) => r.length))}"/><m:mcJc m:val="${x.left ? 'left' : 'center'}"/></m:mcPr></m:mc></m:mcs></m:mPr>${x.rows.map((r) => `<m:mr>${r.map((c) => e(c)).join('')}</m:mr>`).join('')}</m:m>`;
        case 'script': {
          if (x.a.t === 'big' && !x.a.word) return nary(x.a, x, null);
          if (x.a.word) { const low = x.sub ? `<m:limLow>${e(x.a)}${e(x.sub, 'lim')}</m:limLow>` : o(x.a); return x.sup ? `<m:sSup><m:e>${low}</m:e>${e(x.sup, 'sup')}</m:sSup>` : low; }
          return x.sub && x.sup ? `<m:sSubSup>${e(x.a)}${e(x.sub, 'sub')}${e(x.sup, 'sup')}</m:sSubSup>` : x.sub ? `<m:sSub>${e(x.a)}${e(x.sub, 'sub')}</m:sSub>` : `<m:sSup>${e(x.a)}${e(x.sup, 'sup')}</m:sSup>`;
        }
        default: return t(x.s, x.t !== 'op' && x.t !== 'num');
      }
    };
    return `<m:oMath>${o(parse(eq))}</m:oMath>`;
  }
  const ACCENTS = { '\u0302': 'hat', '^': 'hat', '\u0305': 'bar', '¯': 'bar', '\u0304': 'bar', '\u20d7': 'vec', '→': 'vec', '\u0307': 'dot', '˙': 'dot', '\u0308': 'ddot', '¨': 'ddot', '\u0303': 'tilde', '~': 'tilde' };
  const signs = (s) => [...s].map((c) => { if (c === '\u2061' || c === '\u2062' || c === '\u200b') return ''; if ('{}'.includes(c)) return '\\' + c; const p = c.codePointAt(0), k = p >= 0x1d434 && p <= 0x1d467 ? p - 0x1d434 : -1; if (k >= 0) return String.fromCharCode(k < 26 ? 65 + k : 97 + k - 26); return c; }).join('');
  const word = (s) => (FUNCTIONS.has(s) || LIMITS.has(s) ? `\\${s} ` : `\\text{${s.replace(/[{}\\]/g, '')}}`), side = (s) => ({ '{': '\\{', '}': '\\}', '‖': '\\|', '': '.' })[s] ?? s;
  /** An equation of Word, as { n, a, k } from docx.js, in the form that is typed here. */
  function fromOmml(x) {
    const kid = (y, n) => y?.k.find((c) => c.n === n), val = (y, p, n) => kid(kid(y, p), n)?.a.val, all = (y) => (y ? y.k.map((c) => (typeof c === 'string' ? '' : go(c))).join('') : ''), e = (y, n = 'e') => `{${all(kid(y, n)).trim()}}`;
    const said = (y) => (typeof y === 'string' ? y : y.k.map(said).join(''));
    function go(c) {
      switch (c.n) {
        case 'r': { const s = c.k.filter((t) => t.n === 't').map(said).join(''), p = kid(c, 'rPr'); if (/^[^\p{L}\p{N}\s]{1,2}$/u.test(s)) return signs(s); return kid(p, 'nor') || (kid(p, 'sty')?.a.val === 'p' && /^[a-z]{2,}$/i.test(s)) || FUNCTIONS.has(s) ? word(s) : /^[a-z]{4,}$/i.test(s) ? `\\text{${s}}` : signs(s); }
        case 'f': return kid(kid(c, 'fPr'), 'type')?.a.val === 'noBar' ? `{\\binom${e(c, 'num')}${e(c, 'den')}}` : `\\frac${e(c, 'num')}${e(c, 'den')}`;
        case 'rad': { const n = all(kid(c, 'deg')); return `\\sqrt${n.trim() ? `[${n}]` : ''}${e(c)}`; }
        case 'sSup': return `${e(c)}^${e(c, 'sup')}`; case 'sSub': return `${e(c)}_${e(c, 'sub')}`; case 'sSubSup': return `${e(c)}_${e(c, 'sub')}^${e(c, 'sup')}`; case 'sPre': return `{}_${e(c, 'sub')}^${e(c, 'sup')}${e(c)}`;
        case 'limLow': return `${all(kid(c, 'e'))}_${e(c, 'lim')}`; case 'limUpp': return `${all(kid(c, 'e'))}^${e(c, 'lim')}`;
        case 'nary': { const s = val(c, 'naryPr', 'chr') ?? '∫', lo = all(kid(c, 'sub')), hi = all(kid(c, 'sup')); return `${s}${lo.trim() ? `_{${lo}}` : ''}${hi.trim() ? `^{${hi}}` : ''} ${all(kid(c, 'e'))}`; }
        case 'd': {
          const p = kid(c, 'dPr'), l = kid(p, 'begChr')?.a.val ?? '(', r = kid(p, 'endChr')?.a.val ?? ')', a = kids2(c, 'e').map(all).join(kid(p, 'sepChr')?.a.val ?? '|');
          return /^\s*\{\\binom\{[^]*\}\s*$/.test(a) && l === '(' ? a : l === '{' && !r && /^\s*\\begin\{matrix\}/.test(a) ? a.replaceAll('{matrix}', '{cases}') : `\\left${side(l)}${a}\\right${side(r)}`;
        }
        case 'func': return `${all(kid(c, 'fName'))} ${all(kid(c, 'e'))}`;
        case 'acc': return `\\${ACCENTS[val(c, 'accPr', 'chr') ?? '\u0302'] || 'hat'}${e(c)}`;
        case 'bar': return `\\${val(c, 'barPr', 'pos') === 'top' ? 'bar' : 'underline'}${e(c)}`;
        case 'm': return `\\begin{matrix}${kids2(c, 'mr').map((r) => kids2(r, 'e').map(all).join(' & ')).join(' \\\\ ')}\\end{matrix}`;
        case 'eqArr': return `\\begin{matrix}${kids2(c, 'e').map(all).join(' \\\\ ')}\\end{matrix}`;
        case 'rPr': case 'ctrlPr': return '';
        default: return /Pr$/.test(c.n) ? '' : all(c);
      }
    }
    const kids2 = (y, n) => y.k.filter((c) => c.n === n);
    return neat(all(x));
  }
  /** The braces that only one letter is in aren't needed, and nothing else changes. */
  const neat = (s) => s.replace(/(^|[^\\a-z}\]])\{([A-Za-z0-9]|\\[a-z]+ ?)\}(?=[_^])/gi, '$1$2').replace(/[ \t]+/g, ' ').trim();
  /** MathML of a web page, as an element, in the form that is typed here. If the page has the LaTeX beside it, that is taken. */
  function fromMathml(e) {
    const tex = [...e.querySelectorAll('annotation')].find((a) => /tex/i.test(a.getAttribute('encoding') || ''));
    if (tex) return tex.textContent.trim();
    const all = (x) => [...x.children].map(go).join(''), k = (x, i) => `{${x.children[i] ? go(x.children[i]) : ''}}`;
    function go(x) {
      const s = x.textContent.trim();
      switch (x.localName) {
        case 'mi': return s.length > 1 && /^[a-z]+$/i.test(s) ? word(s) : signs(s) + (/^\\/.test(s) ? ' ' : ''); case 'mn': return s; case 'mo': return signs(s); case 'mtext': return s ? `\\text{${s.replace(/[{}\\]/g, '')}}` : '';
        case 'mfrac': return `\\frac${k(x, 0)}${k(x, 1)}`; case 'msqrt': return `\\sqrt{${all(x)}}`; case 'mroot': return `\\sqrt[${go(x.children[1])}]${k(x, 0)}`;
        case 'msup': return `${k(x, 0)}^${k(x, 1)}`; case 'msub': return `${k(x, 0)}_${k(x, 1)}`; case 'msubsup': return `${k(x, 0)}_${k(x, 1)}^${k(x, 2)}`;
        case 'mover': { const m = ACCENTS[x.children[1]?.textContent.trim()]; return m ? `\\${m}${k(x, 0)}` : `${go(x.children[0])}^${k(x, 1)}`; }
        case 'munder': return `${go(x.children[0])}_${k(x, 1)}`; case 'munderover': return `${go(x.children[0])}_${k(x, 1)}^${k(x, 2)}`;
        case 'mtable': return `\\begin{matrix}${[...x.children].map((r) => [...r.children].map(all).join(' & ')).join(' \\\\ ')}\\end{matrix}`;
        case 'annotation': case 'annotation-xml': case 'mspace': return ''; default: return all(x);
      }
    }
    return neat(all(e));
  }

  D.math = { parse, draw, speak: (eq) => speak(parse(eq)), latex, mathml, omml, fromOmml, fromMathml };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
