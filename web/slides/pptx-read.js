// PowerPoint files come in here. They are only read: the parser knows elements, attributes and text, and nothing that points outside
// of the file is ever fetched. What a deck here can't hold is counted by its name, and the person is told when the deck is opened.
'use strict';
(() => {
  const S = typeof module !== 'undefined' ? require('./format.js') : Slides;
  if (typeof module !== 'undefined') { require('./edit.js'); require('./forms.js'); }
  const F = S.format, X = S.edit, T = S.themes, G = S.forms, D = F.docs;
  const zipper = () => (typeof Zip !== 'undefined' ? Zip : require('../zip.js'));
  const bad = () => new Error('This PowerPoint file is damaged, and can’t be read.');

  // ---- XML ---------------------------------------------------------------------------------------------------------------

  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const plainOf = (s) => (s.includes('&') ? s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, x, n) => { if (n) return NAMED[n] ?? ''; const c = d ? +d : parseInt(x, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }) : s);
  /** An element is { n: name without its prefix, a: attributes, k: what is inside }. Only `r:` stays with an attribute, as `id` and `r:id` stand side by side. */
  function parse(s) {
    const top = { n: '', a: {}, k: [] }, open = [top];
    let at = 0;
    while (at < s.length) {
      const lt = s.indexOf('<', at), here = open[open.length - 1];
      if (lt < 0) break;
      if (lt > at) here.k.push(plainOf(s.slice(at, lt)));
      if (s.startsWith('<!--', lt)) { at = s.indexOf('-->', lt) + 3; if (at < 3) throw bad(); continue; }
      if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); if (e < 0) throw bad(); here.k.push(s.slice(lt + 9, e)); at = e + 3; continue; }
      if (s[lt + 1] === '?') { at = s.indexOf('?>', lt) + 2; if (at < 2) throw bad(); continue; }
      if (s[lt + 1] === '!') throw bad(); // no such file has one of these, and they are how a small file becomes a huge one
      if (s[lt + 1] === '/') { const e = s.indexOf('>', lt); if (e < 0 || open.length < 2) throw bad(); open.pop(); at = e + 1; continue; }
      const a = {}, name = /[^\s/>]+/y;
      name.lastIndex = lt + 1;
      const m = name.exec(s);
      if (!m) throw bad();
      let e = name.lastIndex;
      const one = /\s*([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
      for (;;) { one.lastIndex = e; const q = one.exec(s); if (!q) break; e = one.lastIndex; const k = q[1]; a[k.startsWith('r:') ? k : k.slice(k.indexOf(':') + 1)] = plainOf(q[2] ?? q[3]); }
      const end = s.indexOf('>', e);
      if (end < 0) throw bad();
      const x = { n: m[0].slice(m[0].indexOf(':') + 1), a, k: [] };
      here.k.push(x);
      if (s[end - 1] !== '/') { open.push(x); if (open.length > 400) throw bad(); }
      at = end + 1;
    }
    return top;
  }
  const kid = (x, ...path) => { for (const n of path) x = x?.k.find((c) => c.n === n); return x; }, kids = (x, n) => (x ? x.k.filter((c) => c.n && (!n || c.n === n)) : []);
  function* all(x, n) { for (const c of x?.k || []) if (c.n) { if (c.n === n) yield c; yield* all(c, n); } }
  const wordsIn = (x) => (x ? x.k.map((c) => (typeof c === 'string' ? c : wordsIn(c))).join('') : ''), yes = (v) => v === '1' || v === 'true', no = (v) => v === '0' || v === 'false';
  const EMU = 12700, pt = (v) => (Number.isFinite(+v) ? +v / EMU : 0), part = (v) => (Number.isFinite(+v) ? +v / 1e5 : 0);

  // ---- colours ---------------------------------------------------------------------------------------------------------------

  const SLOT = { bg1: 'bg', tx1: 'ink', bg2: 'soft', tx2: 'dim', accent1: 'a1', accent2: 'a2', accent3: 'a3', accent4: 'a4', accent5: 'a5', accent6: 'a6' };
  const PRESET = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', gray: '#808080', grey: '#808080', purple: '#800080', cyan: '#00ffff', magenta: '#ff00ff', navy: '#000080', teal: '#008080', lime: '#00ff00', maroon: '#800000', olive: '#808000', silver: '#c0c0c0', pink: '#ffc0cb', brown: '#a52a2a', darkBlue: '#00008b', darkGreen: '#006400', darkRed: '#8b0000', lightGray: '#d3d3d3', darkGray: '#a9a9a9' };
  const toHsl = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), x = Math.max(r, g, b), n = Math.min(r, g, b), l = (x + n) / 2, d = x - n; if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)), h = x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s, l]; };
  const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
  const fromHsl = ([h, s, l]) => { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2, [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return toHex([r + m, g + m, b + m]); };
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), unlin = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

  // ---- what gets lost ----------------------------------------------------------------------------------------------------

  const many = (one, more) => (n) => (n === 1 ? one : `${n} ${more}`);
  /** What a deck can't hold or shows in another way, in words, the most important first. */
  const LOST = {
    film: many('a film, now a picture', 'films, now pictures'), sound: many('a sound', 'sounds'),
    chartGone: many('a chart', 'charts'), chartCut: many('a large chart, now a table with a part of its numbers', 'large charts, now tables with a part of their numbers'), chart: many('a chart, now a table', 'charts, now tables'), chartPic: many('a chart, now a picture', 'charts, now pictures'),
    diagramGone: many('a diagram', 'diagrams'), picture: many('a picture that can’t be shown', 'pictures that can’t be shown'), web: many('a picture that is only on the web', 'pictures that are only on the web'),
    objectGone: many('an object of another program', 'objects of other programs'), mathGone: many('an equation', 'equations'), modelGone: many('a 3D model', '3D models'), inkGone: many('a drawing by hand', 'drawings by hand'), zoomGone: many('a zoom to other slides', 'zooms to other slides'),
    face: null, // the typefaces go here
    math: many('an equation, now plain text', 'equations, now plain text'), diagram: many('a diagram, now single shapes', 'diagrams, now single shapes'), object: many('an object of another program, now a picture', 'objects of other programs, now pictures'),
    mathPic: many('an equation, now a picture', 'equations, now pictures'), modelPic: many('a 3D model, now a picture', '3D models, now pictures'), inkPic: many('a drawing by hand, now a picture', 'drawings by hand, now pictures'), zoomPic: many('a zoom to other slides, now a picture', 'zooms to other slides, now pictures'),
    comment: many('a comment', 'comments'), hidden: many('a hidden object', 'hidden objects'), link: many('a link that leads nowhere here', 'links that lead nowhere here'), move: many('an effect that moves or changes something', 'effects that move or change something'),
    drawn: many('a drawn shape, now a rectangle', 'drawn shapes, now rectangles'), upright: many('a text that runs upwards or downwards, now level', 'texts that run upwards or downwards, now level'), columns: many('a text in columns, now in one', 'texts in columns, now in one'), warp: many('a text that is bent into a shape, now straight', 'texts that are bent into a shape, now straight'),
    shape: many('a shape, now a similar one', 'shapes, now similar ones'), bend: many('a line with many corners, now with two', 'lines with many corners, now with two'), tint: many('the colour effect of a picture', 'colour effects of pictures'), letters: () => 'gradients, outlines and shadows of letters', depth: many('glow, reflection or depth of an object', 'objects without their glow, reflection or depth'),
    pattern: many('a pattern, now one colour', 'patterns, now one colour'), round: many('a round gradient, now straight', 'round gradients, now straight'), fade: many('an effect, now a fade', 'effects, now fades'), change: many('the transition of a slide, now a fade', 'transitions between slides, now fades'),
    foot: () => 'the bottom lines of some slides, which differ from the others', show: many('a custom show', 'custom shows'), section: many('a section', 'sections'), macro: () => 'macros',
  };
  /** The typefaces of the deck that aren't on this computer, each with the one that stands in for it, the most used first. */
  function strangers(deck) {
    const used = new Map(), count = (face, l) => { for (const q of l || []) for (const x of q.runs) { const n = (x.t || '').trim().length; if (n) used.set(x.a.face || face, (used.get(x.a.face || face) || 0) + n); } };
    for (const s of deck.slides) for (const o of [...T.layoutOf(deck, s).objects || [], ...s.objects]) { const { face } = T.styleOf(deck, s, o); if (o.text) count(face, o.text); for (const row of o.table?.rows || []) for (const c of row.cells) count(face, c); }
    const l = [...new Map([...used].sort((a, b) => b[1] - a[1]).map(([k]) => [k, T.standIn(k)]).filter(([, v]) => v !== null).map(([k, v]) => [T.family(k), v]))], say = l.slice(0, l.length > 3 ? 2 : 3).map(([k, v]) => `the typeface ${k}, shown as ${v || 'another one'}`);
    return l.length > 3 ? [...say, `${l.length - 2} more typefaces, shown as others`] : say;
  }
  /** All of it as a list that can be read. */
  function lost(r, deck) {
    const all = Object.keys(LOST).flatMap((k) => (k === 'face' ? strangers(deck) : r.missed.has(k) ? [LOST[k](r.missed.get(k).size) + (k === 'picture' && r.ends.size ? ` (${[...r.ends].sort().join(', ')})` : '')] : []));
    return all.length > 12 ? [...all.slice(0, 11), `${all.length - 11} smaller differences`] : all;
  }

  /** One look at a file: what belongs to all its parts. */
  class Reader {
    constructor(files) { Object.assign(this, { files, parsed: new Map(), pics: new Map(), picOf: new Map(), missed: new Map(), ends: new Set(), layouts: new Map(), made: new Map(), budget: 60000 }); }
    /** `it` is what can't be kept, such as its element. A layout can be read twice, and still it is one thing. */
    miss(what, it = {}) { if (!this.missed.has(what)) this.missed.set(what, new Set()); this.missed.get(what).add(it); }
    async xml(path) {
      if (!this.parsed.has(path)) this.parsed.set(path, (async () => { const f = this.files.get(path); if (!f) return null; const b = await f(); return parse(new TextDecoder(b[0] === 0xff ? 'utf-16le' : b[0] === 0xfe ? 'utf-16be' : 'utf-8').decode(b)); })());
      return this.parsed.get(path);
    }
    /** What a part points to: id → { type, path } or, for an address, { type, url }. */
    async rels(path) {
      const i = path.lastIndexOf('/'), x = await this.xml(`${path.slice(0, i + 1)}_rels/${path.slice(i + 1)}.rels`), out = new Map();
      for (const r of kids(kid(x || { k: [] }, 'Relationships'), 'Relationship')) {
        const type = (r.a.Type || '').split('/').pop(), to = r.a.Target || '';
        const l = to[0] === '/' ? [] : path.slice(0, i).split('/').filter(Boolean);
        for (const p of to.split('/')) if (p === '..') l.pop(); else if (p && p !== '.') l.push(p);
        // LibreOffice writes a link to a slide as if it led out of the file.
        out.set(r.a.Id, r.a.TargetMode === 'External' && !(/^[./\w]+$/.test(to) && this.slideId?.has(l.join('/'))) ? { type, url: to } : { type, path: l.join('/') });
      }
      return out;
    }
    /** A picture of the file, as the name it has in the deck. */
    async picture(rel, quiet) {
      if (!rel) return null;
      if (rel.url) { if (!quiet) this.miss('web', rel.url); return null; }
      if (!this.picOf.has(rel.path)) this.picOf.set(rel.path, (async () => {
        const f = this.files.get(rel.path), b = f && await f(), p = b && D.picture(b);
        if (!p) return null;
        const id = 'p' + (this.pics.size + 1);
        this.pics.set(id, { type: p.type, bytes: b, w: p.w, h: p.h });
        return id;
      })());
      const id = await this.picOf.get(rel.path);
      if (!id && !quiet) { const end = rel.path.split('.').pop().toUpperCase(); if (/^[A-Z0-9]{2,5}$/.test(end)) this.ends.add(end); this.miss('picture', rel.path); }
      return id;
    }
  }

  /** What holds for a part that shapes are in: its relations, the names of its colours, and what its text gets from above. */
  class Scene {
    constructor(r, o) { Object.assign(this, { r }, o); }
    /** “To the next slide” and the like, as a link to the slide that this is now. */
    jump(x) {
      const { order } = this.r, a = x.a.action || '', to = /hlinkshowjump\?jump=(\w+)/.exec(a)?.[1], i = { firstslide: 0, lastslide: order.length - 1, nextslide: this.at + 1, previousslide: this.at - 1 }[to];
      if (order[i] && (this.at !== undefined || !/^(next|prev)/.test(to))) return '#' + order[i];
      if (i !== -1 && i !== order.length && a && !/noaction|media|hlinksldjump/.test(a)) this.r.miss('link', x);
      return undefined;
    }
    slot(name) { const m = this.map[name] || name; return this.scheme[m] || null; }
    /** A colour as one of the theme if it is one, or as a number. `clear` is how much one sees through it. */
    colour(x, ph) {
      const c = x && kids(x)[0];
      if (!c) return null;
      let hex, slot = null;
      if (c.n === 'srgbClr') hex = F.hex('#' + (c.a.val || '')); else if (c.n === 'sysClr') hex = F.hex('#' + (c.a.lastClr || '')) || (c.a.val === 'window' ? '#ffffff' : '#000000'); else if (c.n === 'prstClr') hex = PRESET[c.a.val] || '#808080';
      else if (c.n === 'scrgbClr') hex = toHex([c.a.r, c.a.g, c.a.b].map((v) => unlin(part(v)))); else if (c.n === 'hslClr') hex = fromHsl([+c.a.hue / 60000 || 0, part(c.a.sat), part(c.a.lum)]);
      else if (c.n === 'schemeClr') { if (c.a.val === 'phClr') { if (!ph) return null; hex = ph.hex; slot = ph.slot; } else { hex = this.slot(c.a.val); const base = Object.entries(this.r.map).find(([, v]) => v === (this.map[c.a.val] || c.a.val))?.[0] || c.a.val; slot = this.scheme === this.r.scheme ? SLOT[base] || null : null; } }
      if (!hex) return null;
      let clear = 0, changed = false;
      for (const m of kids(c)) {
        const v = part(m.a.val);
        if (m.n === 'alpha') { clear = Math.round(100 - v * 100); continue; }
        changed = true;
        if (m.n === 'lumMod' || m.n === 'lumOff' || m.n === 'satMod' || m.n === 'satOff' || m.n === 'hueOff') { const l = toHsl(hex); if (m.n === 'lumMod') l[2] = Math.min(1, l[2] * v); else if (m.n === 'lumOff') l[2] = Math.max(0, Math.min(1, l[2] + v)); else if (m.n === 'satMod') l[1] = Math.min(1, l[1] * v); else if (m.n === 'satOff') l[1] = Math.max(0, Math.min(1, l[1] + v)); else l[0] = (l[0] + +m.a.val / 60000 + 360) % 360; hex = fromHsl(l); } else if (m.n === 'shade') hex = toHex(rgbOf(hex).map((q) => unlin(lin(q) * v))); else if (m.n === 'tint') hex = toHex(rgbOf(hex).map((q) => unlin(lin(q) * v + 1 - v)));
        else if (m.n === 'inv') hex = toHex(rgbOf(hex).map((q) => 1 - q)); else if (m.n === 'gray') { const g = rgbOf(hex).reduce((n, q, i) => n + q * [0.2126, 0.7152, 0.0722][i], 0); hex = toHex([g, g, g]); }
      }
      return { hex, slot: changed ? null : slot, clear, v: (!changed && slot) || hex };
    }
    /** A fill of a shape or a slide: { fill, clear, pic }. Nothing at all gives undefined, so that what lies above counts. */
    async fill(x, ph) {
      for (const c of kids(x)) {
        if (c.n === 'noFill') return { fill: 'none' };
        if (c.n === 'solidFill') { const q = this.colour(c, ph); return q ? { fill: q.v, clear: q.clear || undefined } : { fill: 'none' }; }
        if (c.n === 'gradFill') {
          const l = kids(kid(c, 'gsLst'), 'gs').map((g) => ({ at: +g.a.pos || 0, c: this.colour(g, ph) })).filter((g) => g.c).sort((a, b) => a.at - b.at);
          if (l.length < 2) return l[0] ? { fill: l[0].c.v } : undefined;
          if (kid(c, 'path')) this.r.miss('round', c);
          const mid = l.length > 2 ? [l.reduce((a, b) => (Math.abs(b.at - 5e4) < Math.abs(a.at - 5e4) && b !== l[0] && b !== l[l.length - 1] ? b : a), l[1]).c.v] : [];
          return { fill: [((+(kid(c, 'lin')?.a.ang || 0) / 60000 + 90) % 360 + 360) % 360, l[0].c.v, ...mid, l[l.length - 1].c.v], clear: Math.max(...l.map((g) => g.c.clear)) === Math.min(...l.map((g) => g.c.clear)) ? l[0].c.clear || undefined : undefined };
        }
        if (c.n === 'pattFill') { this.r.miss('pattern', c); const q = this.colour(kid(c, 'fgClr'), ph); return q ? { fill: q.v } : undefined; }
        if (c.n === 'blipFill') { const id = await this.r.picture(this.rels.get(kid(c, 'blip')?.a['r:embed'])); return id ? { fill: 'none', pic: id, src: kid(c, 'srcRect') } : undefined; }
        if (c.n === 'grpFill') return this.group || undefined;
      }
      return undefined;
    }
    /** What is behind a slide: its own fill, or one of those that the theme has ready. */
    async back(x) {
      const own = kid(x, 'cSld', 'bg', 'bgPr'), ref = kid(x, 'cSld', 'bg', 'bgRef');
      if (own) { const f = await this.fill(own); if (f) return f; }
      if (!ref) return undefined;
      const ph = this.colour(ref), { list, rels } = this.backs || {}, one = list?.[+ref.a.idx - 1001];
      if (one && one.n !== 'solidFill') { const had = this.rels; this.rels = rels; const f = await this.fill({ k: [one] }, ph).catch(() => null); this.rels = had; if (f && (f.pic || f.fill !== 'none')) return f; }
      return { fill: ph?.v };
    }
    line(x, ref) {
      const out = {}, w = x?.a.w ?? ref?.w, f = x && kids(x).find((c) => /Fill$/.test(c.n));
      if (f?.n === 'noFill') return {};
      const c = f ? this.colour(f.n === 'gradFill' ? kid(f, 'gsLst', 'gs') : f, ref?.ph) : ref?.c;
      if (!c) return {};
      Object.assign(out, { stroke: c.v, thick: Math.round(pt(w ?? 9525) * 100) / 100 || 0.75 });
      const dash = kid(x || { k: [] }, 'prstDash')?.a.val;
      if (dash && dash !== 'solid') out.dash = /dot$/i.test(dash) && !/dash/i.test(dash) ? 'dot' : 'dash'; else if (kid(x || { k: [] }, 'custDash')) out.dash = 'dash';
      const end = (e) => { const t = e?.a.type; return !t || t === 'none' ? undefined : t === 'oval' || t === 'diamond' ? 'dot' : 'arrow'; };
      out.start = end(kid(x || { k: [] }, 'headEnd')); out.end = end(kid(x || { k: [] }, 'tailEnd'));
      return out;
    }
  }

  // ---- text ---------------------------------------------------------------------------------------------------------------------

  /** What the properties of a paragraph and its letters say, in one level. Those above are given in `up` and count where nothing is said. */
  function paraProps(sc, x, up = {}) {
    if (!x) return up;
    const out = { ...up }, a = x.a;
    if (a.algn) out.align = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[a.algn];
    if (a.lvl) out.lvl = +a.lvl;
    if (a.marL !== undefined) out.mar = pt(a.marL);
    const gap = (e) => { const p = kid(e, 'spcPct'), q = kid(e, 'spcPts'); return p ? { part: part(p.a.val.replace?.('%', '000') ?? p.a.val) } : q ? { pts: +q.a.val / 100 } : undefined; };
    for (const [n, k] of [['lnSpc', 'line'], ['spcBef', 'above'], ['spcAft', 'below']]) { const e = kid(x, n); if (e) out[k] = gap(e); }
    for (const c of kids(x)) { if (c.n === 'buNone') out.bullet = null; else if (c.n === 'buChar') out.bullet = { sign: c.a.char || '•' }; else if (c.n === 'buAutoNum') out.bullet = { number: true, start: +c.a.startAt || 1 }; else if (c.n === 'buBlip') out.bullet = { sign: '•' }; else if (c.n === 'buClr') out.dot = sc.colour(c)?.v; else if (c.n === 'defRPr') out.run = runProps(sc, c, up.run); }
    return out;
  }
  function runProps(sc, x, up = {}) {
    if (!x) return up;
    const out = { ...up }, a = x.a;
    if (a.sz) out.pt = +a.sz / 100;
    if (a.b !== undefined) out.bold = yes(a.b) ? 1 : 0;
    if (a.i !== undefined) out.slant = yes(a.i) ? 1 : 0;
    if (a.u !== undefined) out.u = a.u === 'none' ? 0 : 1;
    if (a.strike !== undefined) out.s = a.strike === 'noStrike' ? 0 : 1;
    if (a.baseline !== undefined) out.up = +a.baseline > 0 ? 'super' : +a.baseline < 0 ? 'sub' : null;
    if (a.cap !== undefined) out.caps = a.cap === 'all' || a.cap === 'small';
    if (a.spc !== undefined) out.track = +a.spc / 100;
    for (const c of kids(x)) {
      if (c.n === 'solidFill') { const q = sc.colour(c); if (q) out.ink = q.v; } else if (c.n === 'gradFill') { const q = sc.colour(kid(c, 'gsLst', 'gs')); if (q) out.ink = q.v; } else if (c.n === 'highlight') out.mark = sc.colour(c)?.hex; else if (c.n === 'latin') out.face = c.a.typeface;
      else if (c.n === 'hlinkClick') { const r = sc.rels.get(c.a['r:id']); if (r?.url) { out.link = r.url; if (!D.link(r.url)) out.dead = c; } else if (sc.r.slideId.has(r?.path)) out.link = { slide: r.path }; else out.link = sc.jump(c) || out.link; }
    }
    return out;
  }
  /** The levels of a list style, as nine places. */
  const levels = (sc, x, up = []) => Array.from({ length: 9 }, (_, i) => paraProps(sc, kid(x || { k: [] }, `lvl${i + 1}pPr`), paraProps(sc, kid(x || { k: [] }, 'defPPr'), up[i])));
  const faceOf = (sc, f) => { if (!f) return undefined; if (f.startsWith('+mj')) return sc.r.head; if (f.startsWith('+mn')) return sc.r.body; return (f === 'Inter' && 'sans') || (sc.r.ours && { Georgia: 'serif', 'Courier New': 'mono' }[f]) || F.face(f); };
  const lineOf = (l) => (l ? Math.round((l.part ? l.part * 1.2 : 1.2) * 100) / 100 : undefined);

  /** The paragraphs of a text body. `up` is what they get from above, and `role` is what the layout already says, so only what differs is kept. */
  function text(sc, body, up, role) {
    const own = levels(sc, kid(body, 'lstStyle'), up), out = [];
    for (const p of kids(body, 'p').slice(0, 5000)) {
      const lvl = Math.min(8, +kid(p, 'pPr')?.a.lvl || 0), q = paraProps(sc, kid(p, 'pPr'), own[lvl]), base = role ? { size: T.sizeAt(role, lvl), bold: role.weight >= 600 ? 1 : 0, slant: role.i ? 1 : 0, ink: role.ink || null, face: role.face || (role === sc.roles.title ? sc.r.head : sc.r.body) } : { size: 18, bold: 0, slant: 0, ink: null, face: sc.r.body };
      const runs = [], say = (t, x) => {
        const a = runProps(sc, x, q.run), size = a.pt || 18, face = faceOf(sc, a.face), link = a.link?.slide ? (sc.r.slideId.get(a.link.slide) ? '#' + sc.r.slideId.get(a.link.slide) : undefined) : a.link;
        t = F.clean(t.replace(/\u000b/g, '\n'));
        if (t && a.dead) sc.r.miss('link', a.dead);
        if (t.trim() && x && (kid(x, 'gradFill') || kids(kid(x, 'effectLst')).length || kids(kid(x, 'ln')).some((c) => /Fill$/.test(c.n) && c.n !== 'noFill'))) sc.r.miss('letters');
        if (t) runs.push(F.run(a.caps && !role?.upper ? t.toUpperCase() : t, F.look({ pt: Math.abs(size - base.size) > 0.05 ? size : undefined, bold: (a.bold || 0) !== base.bold ? a.bold || 0 : undefined, slant: (a.slant || 0) !== base.slant ? a.slant || 0 : undefined, u: a.u && !link ? 1 : undefined, s: a.s ? 1 : undefined, up: a.up || undefined, mark: a.mark, ink: a.ink && a.ink !== base.ink && !(base.ink === null && a.ink === 'ink' && !sc.dark) ? a.ink : undefined, face: face && face !== base.face ? face : undefined, link })));
      };
      for (const c of kids(p)) { if (c.n === 'r') say(wordsIn(kid(c, 't')), kid(c, 'rPr')); else if (c.n === 'br') say('\n', kid(c, 'rPr')); else if (c.n === 'fld') say(/^slidenum/.test(c.a.type || '') && sc.number === null ? '' : wordsIn(kid(c, 't')), kid(c, 'rPr')); else if (c.n === 'm' || c.n === 'oMathPara' || c.n === 'oMath') { sc.r.miss('math', c); say(wordsIn(c), null); } }
      const size = q.run?.pt || base.size, space = (g) => (!g ? 0 : g.pts ?? Math.round(g.part * size * 1.2 * 10) / 10), a = {};
      if (q.bullet && runs.length) { a.list = q.bullet.number ? 'number' : 'bullet'; if (q.bullet.start > 1) a.start = q.bullet.start; if (q.bullet.sign && !/^[•·●§\uf0a7\uf0b7\u2022–-]$/u.test(q.bullet.sign)) a.sign = /[\ue000-\uf8ff]/.test(q.bullet.sign) ? undefined : q.bullet.sign; }
      if (lvl) a.level = lvl;
      if (q.align && q.align !== (role?.align || (sc.centred ? 'center' : 'left'))) a.align = q.align;
      const line = lineOf(q.line) || 1.2, above = space(q.above), below = space(q.below);
      if (Math.abs(line - (role?.line || 1.3)) > 0.011) a.line = Math.max(0.8, Math.min(4, line));
      if (Math.abs(above - (role?.above || 0)) > 0.05) a.above = above;
      if (Math.abs(below - (role?.below || 0)) > 0.05) a.below = below;
      out.push(F.para(`t${out.length + 1}`, F.shape(a), D.join(runs)));
    }
    if (out[0]?.a.above && !role?.above) out[0] = F.para(out[0].id, F.shape({ ...out[0].a, above: undefined }), out[0].runs); // PowerPoint leaves no space above the first line of a box
    return out.length ? out : [F.para('t1', D.NORMAL, [])];
  }
  const INSET = [7.2, 3.6, 7.2, 3.6];
  /** How the text sits in its box, with what is said above in `up`. */
  function bodyProps(x, up = {}) {
    if (!x) return up;
    const a = x.a, out = { ...up }, pad = [...(up.pad || INSET)];
    ['lIns', 'tIns', 'rIns', 'bIns'].forEach((k, i) => { if (a[k] !== undefined) pad[i] = Math.round(pt(a[k]) * 100) / 100; });
    out.pad = pad;
    if (a.anchor) out.across = { t: 'top', ctr: 'middle', b: 'bottom' }[a.anchor] || 'top';
    if (a.wrap) out.wrap = a.wrap;
    if (a.vert && a.vert !== 'horz') out.vert = a.vert;
    if (+a.numCol > 1) out.columns = +a.numCol;
    if (kid(x, 'normAutofit')) out.fit = 'shrink'; else if (kid(x, 'spAutoFit')) out.fit = 'grow'; else if (kid(x, 'noAutofit')) out.fit = 'none';
    return out;
  }

  // ---- shapes -----------------------------------------------------------------------------------------------------------------------

  const ANGLES = { pie: [0, 1], chord: [0, 1], arc: [0, 1], blockArc: [0, 1] };
  const LIKE = { flowChartProcess: 'rect', flowChartDecision: 'diamond', flowChartTerminator: ['roundRect', [0.5]], flowChartConnector: 'ellipse', flowChartAlternateProcess: 'roundRect', flowChartInputOutput: 'parallelogram', flowChartPreparation: 'hexagon', flowChartMagneticDisk: 'can', flowChartExtract: 'triangle', flowChartOffpageConnector: 'homePlate', snipRoundRect: 'snip1Rect', snip2DiagRect: 'snip2SameRect', heptagon: 'octagon', decagon: 'octagon', dodecagon: 'octagon', star7: 'star6', star10: 'star12', star16: 'star12', star24: 'star12', star32: 'star12', notchedRightArrow: 'rightArrow', stripedRightArrow: 'rightArrow', bevel: 'rect', plaque: 'roundRect', halfFrame: 'frame', cloudCallout: 'cloud', wedgeRRectCallout: 'wedgeRoundRectCallout', mathPlus: 'plus', borderCallout1: 'wedgeRectCallout', borderCallout2: 'wedgeRectCallout', wave: 'rect', doubleWave: 'rect', smileyFace: 'ellipse', textBox: 'rect' };
  const SAME = new Set(['flowChartProcess', 'flowChartDecision', 'flowChartTerminator', 'flowChartConnector', 'flowChartAlternateProcess', 'flowChartInputOutput', 'flowChartPreparation', 'flowChartMagneticDisk', 'flowChartExtract', 'textBox', 'mathPlus']);
  /** The outline of a shape: a form with its numbers, or a path. */
  function geometry(sc, pr) {
    const p = kid(pr, 'prstGeom'), c = kid(pr, 'custGeom');
    if (p) {
      const name = p.a.prst || 'rect', adj = [];
      kids(kid(p, 'avLst'), 'gd').forEach((g) => { const m = /^val\s+(-?\d+)/.exec(g.a.fmla || ''), i = Math.max(1, +(/\d+$/.exec(g.a.name || '')?.[0] || 1)) - 1; if (m && i < 8) adj[i] = +m[1]; });
      const like = LIKE[name], form = G.FORMS[name] ? name : like ? (Array.isArray(like) ? like[0] : like) : 'rect';
      if (!G.FORMS[name] && !SAME.has(name) && name !== 'line') sc.r.miss('shape', p);
      const usual = G.FORMS[form].adj, turn = ANGLES[form] || [], own = G.FORMS[name] ? Array.from({ length: usual.length }, (_, i) => (adj[i] === undefined ? usual[i] : turn.includes(i) ? adj[i] / 60000 : adj[i] / 1e5)) : Array.isArray(like) ? like[1] : [];
      return { form, adj: own.length && own.some((v, i) => Math.abs(v - usual[i]) > 1e-5) ? own.map((v) => Math.round(v * 1e5) / 1e5) : undefined };
    }
    if (!c) return { form: 'rect' };
    let d = '', ok = true;
    const ext = kid(pr, 'xfrm', 'ext')?.a || {};
    for (const q of kids(kid(c, 'pathLst'), 'path')) {
      const w = +q.a.w || +ext.cx || 1, h = +q.a.h || +ext.cy || 1, known = { l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2 }, val = (v) => { const n = known[v] ?? +v; if (!Number.isFinite(n)) ok = false; return n; }, at = (p) => [val(p?.a.x) / w * 1000, val(p?.a.y) / h * 1000], put = (k, l) => { d += k + l.flat().map((v) => Math.round(v * 10) / 10).join(' '); };
      let here = [0, 0];
      for (const s of kids(q)) {
        const l = kids(s, 'pt').map(at);
        if (s.n === 'close') d += 'Z'; else if (s.n === 'moveTo' && l.length) put('M', l); else if (s.n === 'lnTo' && l.length) put('L', l); else if (s.n === 'cubicBezTo' && l.length === 3) put('C', l); else if (s.n === 'quadBezTo' && l.length === 2) put('Q', l);
        else if (s.n === 'arcTo') { // an arc as short curves, as a path here has no arcs
          const rx = val(s.a.wR) / w * 1000, ry = val(s.a.hR) / h * 1000, a0 = val(s.a.stAng) / 60000 * Math.PI / 180, sw = val(s.a.swAng) / 60000 * Math.PI / 180, n = Math.min(8, Math.max(1, Math.ceil(Math.abs(sw) / (Math.PI / 2 + 0.01)))), step = sw / n, k = 4 / 3 * Math.tan(step / 4), cx = here[0] - rx * Math.cos(a0), cy = here[1] - ry * Math.sin(a0);
          for (let i = 0; i < n; i++) { const p0 = a0 + i * step, p1 = p0 + step, o = (t) => [cx + rx * Math.cos(t), cy + ry * Math.sin(t)], z = (t) => [-rx * Math.sin(t), ry * Math.cos(t)], [s0, s1, t0, t1] = [o(p0), o(p1), z(p0), z(p1)]; l.push([s0[0] + k * t0[0], s0[1] + k * t0[1]], [s1[0] - k * t1[0], s1[1] - k * t1[1]], s1); put('C', l.slice(-3)); }
        }
        if (l.length) here = l[l.length - 1];
        if (!ok || d.length > 50000) break;
      }
    }
    if (!ok || !F.path(d)) { sc.r.miss('drawn', c); return { form: 'rect' }; }
    return { form: 'path', path: d };
  }
  const frameOf = (x) => { if (!x) return null; const o = kid(x, 'off')?.a, e = kid(x, 'ext')?.a; return o && e ? { box: [pt(o.x), pt(o.y), pt(e.cx), pt(e.cy)], turn: ((+x.a.rot || 0) / 60000 % 360 + 360) % 360, flip: (yes(x.a.flipH) ? 'h' : '') + (yes(x.a.flipV) ? 'v' : '') } : null; };
  const nameIn = (x) => { const c = kids(x).find((k) => /^nv/.test(k.n)), p = c && kid(c, 'cNvPr'); return { id: p?.a.id, alt: p?.a.descr || undefined, hidden: yes(p?.a.hidden), link: kid(p || { k: [] }, 'hlinkClick'), ph: kid(c || { k: [] }, 'nvPr', 'ph') }; };
  const linkOf = (sc, x) => { if (!x) return undefined; const r = sc.rels.get(x.a['r:id']); if (r?.url) { if (!D.link(r.url)) sc.r.miss('link', x); return r.url; } if (sc.r.slideId.has(r?.path)) return '#' + sc.r.slideId.get(r.path); return sc.jump(x); };
  const cropOf = (x) => { if (!x) return undefined; const l = ['t', 'r', 'b', 'l'].map((k) => Math.max(0, Math.min(0.98, part(x.a[k])))); return l.some((v) => v > 0.0005) && l[0] + l[2] < 0.99 && l[1] + l[3] < 0.99 ? l : undefined; };

  /** What only newer versions of PowerPoint know. Beside it stands something for the others, mostly a picture, and that is what comes along. */
  const newer = (x) => { const has = (n) => !all(x || { k: [] }, n).next().done; return [...all(x || { k: [] }, 'graphicData')].some((g) => /chartex/.test(g.a.uri || '')) ? 'chart' : has('contentPart') ? 'ink' : has('oMath') ? 'math' : has('model3d') ? 'model' : has('sldZm') || has('sectionZm') || has('summaryZm') ? 'zoom' : ''; };
  /** Glow, reflections, soft edges, and what makes a shape look solid. */
  const deep = (pr) => { const b = kid(pr, 'sp3d'), c = kid(pr, 'scene3d', 'camera')?.a.prst; return kids(kid(pr, 'effectLst')).some((e) => e.n !== 'outerShdw') || !!b && (+b.a.extrusionH > 0 || kids(b).some((e) => /^bevel/.test(e.n))) || !!c && !/orthographicFront/.test(c); };

  async function shapes(sc, tree, out, path = []) {
    for (let x of kids(tree)) {
      if (x.n === 'AlternateContent') { const f = kid(x, 'Fallback'), c = kid(x, 'Choice'), what = f && kids(f).length && newer(c); if (what) sc.r.miss(what + ([...all(f, 'blip')].length ? 'Pic' : 'Gone'), x); await shapes(sc, f && kids(f).length ? f : c || { k: [] }, out, path); continue; }
      if (!['sp', 'cxnSp', 'pic', 'grpSp', 'graphicFrame'].includes(x.n)) { if (x.n === 'contentPart') sc.r.miss('inkGone', x); continue; }
      if (--sc.r.budget < 0) throw new Error('This PowerPoint file has too much in it to be opened here.');
      const id = nameIn(x);
      if (id.hidden) { if (sc.number) sc.r.miss('hidden', x); continue; }
      if (x.n === 'grpSp') { await group(sc, x, out, path); continue; }
      const o = x.n === 'sp' ? await shape(sc, x, id) : x.n === 'cxnSp' ? line(sc, x) : x.n === 'pic' ? await picture(sc, x, id) : await frame(sc, x, id, out, path);
      for (const p of [o].flat()) if (p) { p.a = F.take({ ...p.a, alt: p.a.alt ?? id.alt, link: p.kind === 'line' ? undefined : linkOf(sc, id.link) ?? p.a.link, group: path.length ? path : undefined, shade: p.a.shade ?? (kid(x, 'spPr', 'effectLst', 'outerShdw') ? 1 : undefined) }, F.OBJECT); p.from = id.id; out.push(p); }
      if ([o].flat().some(Boolean) && deep(kid(x, 'spPr'))) sc.r.miss('depth', x);
    }
  }
  /** What is in a group is measured in the group's own lengths. */
  async function group(sc, x, out, path) {
    const pr = kid(x, 'grpSpPr'), fr = frameOf(kid(pr, 'xfrm')), co = kid(pr, 'xfrm', 'chOff')?.a, ce = kid(pr, 'xfrm', 'chExt')?.a, mine = [], had = sc.group;
    if (path.length > 10) return;
    sc.group = await sc.fill(pr) || had;
    await shapes(sc, x, mine, [...path, `g${nameIn(x).id || 0}n${out.length}`]);
    sc.group = had;
    if (fr && co && ce) {
      const [gx, gy, gw, gh] = fr.box, kx = +ce.cx ? gw / pt(ce.cx) : 1, ky = +ce.cy ? gh / pt(ce.cy) : 1, mid = [gx + gw / 2, gy + gh / 2];
      const at = ([a, b]) => { let p = [gx + (a - pt(co.x)) * kx, gy + (b - pt(co.y)) * ky]; if (fr.flip.includes('h')) p[0] = 2 * mid[0] - p[0]; if (fr.flip.includes('v')) p[1] = 2 * mid[1] - p[1]; return fr.turn ? X.spin(p, mid, fr.turn) : p; };
      for (let i = 0; i < mine.length; i++) {
        const o = mine[i];
        if (o.kind === 'line') { mine[i] = { ...X.lineOf(o, ...X.endsOf(o).map(at)), from: o.from, within: o.within, holds: o.holds }; continue; }
        const t = o.a.turn || 0, side = Math.abs((t % 180) - 90) < 45, w = o.box[2] * (side ? ky : kx), h = o.box[3] * (side ? kx : ky), [cx, cy] = at(X.middle(o.box)), mirror = fr.flip.length === 1, turn = (((mirror ? -t : t) + fr.turn) % 360 + 360) % 360, flip = ['h', 'v'].filter((c) => (o.a.flip || '').includes(c) !== fr.flip.includes(c)).join('');
        o.box = [cx - w / 2, cy - h / 2, w, h].map(F.round);
        o.a = X.sided(o.a, { turn: F.round(turn) || undefined, flip: (o.kind === 'shape' || o.kind === 'pic') && flip ? flip : undefined });
      }
    }
    for (const o of mine) o.within = [...(o.within || []), nameIn(x).id];
    out.push(...mine);
  }
  const REF = (sc, x, name) => { const r = kid(x, 'style', name); return r && { idx: +r.a.idx || 0, ph: sc.colour(r), font: r.a.idx }; };
  async function shape(sc, x, id) {
    const pr = kid(x, 'spPr'), body = kid(x, 'txBody'), inh = id.ph ? sc.above(id.ph) : null, fr = frameOf(kid(pr, 'xfrm')) || (inh?.box && { box: inh.box, turn: 0, flip: '' }), box = yes(kid(x, 'nvSpPr', 'cNvSpPr')?.a.txBox);
    if (id.ph && sc.small(id.ph, x)) return null; // the number, the date and the line at the bottom
    if (!fr) return null;
    const geo = kid(pr, 'prstGeom') || kid(pr, 'custGeom') ? geometry(sc, pr) : { form: 'rect' };
    if (kid(pr, 'prstGeom')?.a.prst === 'line') return line(sc, x);
    const fillRef = REF(sc, x, 'fillRef'), lnRef = REF(sc, x, 'lnRef'), fontRef = REF(sc, x, 'fontRef');
    let fill = await sc.fill(pr, fillRef?.ph);
    if (fill === undefined && fillRef?.idx > 0 && fillRef.ph) fill = { fill: fillRef.ph.v, clear: fillRef.ph.clear || undefined };
    if (fill === undefined && inh?.fill) fill = inh.fill;
    const stroke = sc.line(kid(pr, 'ln'), lnRef?.idx > 0 ? { w: sc.r.lines[lnRef.idx - 1], c: lnRef.ph, ph: lnRef.ph } : undefined), words = body && wordsIn({ k: kids(body, 'p') }).trim() !== '';
    delete stroke.start; delete stroke.end;
    const role = inh?.role && !sc.taken.has(inh.role) ? inh.role : null, own = bodyProps(kid(body, 'bodyPr'), inh?.body), plainBox = geo.form === 'rect' && !fr.flip.includes('v'), textual = plainBox && (box || !!id.ph || (!fill?.fill || fill.fill === 'none') && !stroke.stroke && words);
    if (own.vert && words) sc.r.miss('upright', x);
    if (own.columns && words) sc.r.miss('columns', x);
    if (words && !/^(textNoShape|textPlain)?$/.test(kid(body, 'bodyPr', 'prstTxWarp')?.a.prst || '')) sc.r.miss('warp', x);
    const kind = textual ? 'text' : 'shape', style = role ? sc.roles[role] : null, base = kind === 'shape' ? [8, 6, 8, 6] : [0, 0, 0, 0];
    if (role) sc.taken.add(role);
    sc.centred = kind === 'shape' && !style;
    const up = inh?.levels || sc.other.map((l) => (fontRef?.ph ? { ...l, run: { ...l.run, ink: fontRef.ph.v } } : l)), moved = !!kid(pr, 'xfrm'), pad = own.pad || INSET, across = own.across || 'top';
    const t = body ? text(sc, body, up, style) : [F.para('t1', D.NORMAL, [])];
    if (id.ph && !words && role && !fill?.pic) return F.object({ id: 'x', kind: role.startsWith('picture') ? 'pic' : 'text', box: moved ? fr.box.map(F.round) : null, a: { role }, text: t });
    let place = fr.box;
    if (own.wrap === 'none' && kind === 'text' && !role) { const more = place[2] * 0.06 + 6, al = t[0].a.align; place = [place[0] - (al === 'center' ? more / 2 : al === 'right' ? more : 0), place[1], place[2] + more, place[3]]; } // letters are never quite as wide as elsewhere
    const a = { ...(kind === 'shape' ? geo : {}), fill: fill?.pic ? undefined : fill?.fill === 'none' ? undefined : fill?.fill, clear: fill?.clear, ...stroke, turn: fr.turn || undefined, flip: kind === 'shape' ? fr.flip || undefined : undefined, role: role || undefined, fit: own.fit === (role ? style.fit || 'shrink' : kind === 'shape' ? 'shrink' : 'grow') ? undefined : own.fit || (role ? undefined : 'none') };
    const usual = style?.pad || base, usualAcross = style?.across || (kind === 'shape' ? 'middle' : 'top');
    if (words && pad.some((v, i) => Math.abs(v - usual[i]) > 0.05)) a.pad = pad.map((v) => Math.max(0, v));
    if (across !== usualAcross) a.across = across;
    const o = F.object({ id: 'x', kind, box: role && !moved ? null : place.map(F.round), a, text: t });
    if (!fill?.pic) return o;
    const p = F.object({ id: 'x', kind: 'pic', box: fr.box.map(F.round), a: { pic: fill.pic, crop: cropOf(fill.src), ...(geo.form !== 'rect' ? geo : {}), ...(words ? {} : stroke), turn: a.turn, flip: a.flip } });
    return words ? [p, o] : p;
  }
  function line(sc, x) {
    const pr = kid(x, 'spPr'), fr = frameOf(kid(pr, 'xfrm'));
    if (!fr) return null;
    const lnRef = REF(sc, x, 'lnRef'), look = sc.line(kid(pr, 'ln'), lnRef?.idx > 0 ? { w: sc.r.lines[lnRef.idx - 1], c: lnRef.ph, ph: lnRef.ph } : undefined), prst = kid(pr, 'prstGeom')?.a.prst || 'line', bend = /^bent/.test(prst) ? 'elbow' : /^curved/.test(prst) ? 'curve' : undefined;
    const mid = X.middle(fr.box), [p, q] = X.endsOf({ box: fr.box, a: { flip: fr.flip } }).map((e) => X.spin(e, mid, fr.turn)), side = Math.abs((fr.turn % 180) - 90) < 45, m = /^val\s+(-?\d+)/.exec(kid(pr, 'prstGeom', 'avLst', 'gd')?.a.fmla || ''), n = +(/\d$/.exec(prst)?.[0] || 0);
    if (bend && n > 3) sc.r.miss('bend', x);
    const o = X.lineOf(F.object({ id: 'x', kind: 'line', box: [0, 0, 1, 1], a: { ...look, stroke: look.stroke || 'ink', bend, form: bend && side ? 'v' : undefined, adj: bend && n === 2 ? [1] : bend && m && +m[1] !== 5e4 ? [Math.round(part(m[1]) * 1e4) / 1e4] : undefined } }), p, q);
    if (!look.stroke) return null;
    const c = kid(x, 'nvCxnSpPr', 'cNvCxnSpPr');
    o.holds = [kid(c, 'stCxn')?.a.id, kid(c, 'endCxn')?.a.id];
    return o;
  }
  async function picture(sc, x, id, quiet) {
    const pr = kid(x, 'spPr'), inh = id.ph ? sc.above(id.ph) : null, moved = frameOf(kid(pr, 'xfrm')), fr = moved || (inh?.box && { box: inh.box, turn: 0, flip: '' }), f = kid(x, 'blipFill'), geo = kid(pr, 'prstGeom') || kid(pr, 'custGeom') ? geometry(sc, pr) : { form: 'rect' };
    if (!fr) return null;
    const nv = kid(x, 'nvPicPr', 'nvPr');
    for (const k of kids(nv)) if (/^(video|quickTime)/.test(k.n)) sc.r.miss('film', x); else if (/^(audio|wav)/.test(k.n)) sc.r.miss('sound', x);
    if (kids(kid(f, 'blip')).some((k) => ['duotone', 'grayscl', 'biLevel', 'clrChange'].includes(k.n) || (k.n === 'lum' && (+k.a.bright || +k.a.contrast)))) sc.r.miss('tint', x);
    const pic = await sc.r.picture(sc.rels.get(kid(f, 'blip')?.a['r:embed'] || kid(f, 'blip')?.a['r:link']), quiet), role = inh?.role?.startsWith('picture') && !sc.taken.has(inh.role) ? inh.role : undefined;
    if (role) sc.taken.add(role);
    const alpha = kid(f, 'blip', 'alphaModFix')?.a.amt;
    return F.object({ id: 'x', kind: 'pic', box: role && !moved ? null : fr.box.map(F.round), a: { role, pic: pic || undefined, crop: cropOf(kid(f, 'srcRect')), ...(geo.form !== 'rect' ? geo : {}), ...sc.line(kid(pr, 'ln')), start: undefined, end: undefined, turn: fr.turn || undefined, flip: fr.flip || undefined, see: alpha ? Math.min(99, Math.round(part(alpha) * 100)) : undefined, alt: id.alt || (pic ? undefined : 'A picture that couldn’t be brought along') } });
  }

  // ---- tables, charts, diagrams --------------------------------------------------------------------------------------------------------

  async function frame(sc, x, id, out, path) {
    const inh = id.ph ? sc.above(id.ph) : null, fr = frameOf(kid(x, 'xfrm')) || (inh?.box && { box: inh.box }), data = kid(x, 'graphic', 'graphicData');
    if (!fr || !data) return null;
    if (inh?.role && !sc.taken.has(inh.role)) sc.taken.add(inh.role);
    const tbl = kid(data, 'tbl');
    if (tbl) return table(sc, tbl, fr.box);
    const chart = kid(data, 'chart'), dgm = kid(data, 'relIds');
    if (chart) {
      const rel = sc.rels.get(chart.a['r:id']), c = rel?.path && await sc.r.xml(rel.path), t = c && numbersOf(sc, c);
      sc.r.miss(!t ? 'chartGone' : t.cut ? 'chartCut' : 'chart', x);
      return t ? F.object({ id: 'x', kind: 'table', box: fr.box.map(F.round), a: { alt: id.alt }, table: t.table }) : null;
    }
    if (dgm) { // PowerPoint keeps a drawing of the diagram as shapes beside it
      const d = await sc.r.xml(sc.rels.get(dgm.a['r:dm'])?.path || ''), want = [...all(d || { k: [] }, 'dataModelExt')][0]?.a.relId, rel = sc.rels.get(want) || [...sc.rels.values()].find((r) => r.type === 'diagramDrawing'), pic = rel?.path && await sc.r.xml(rel.path), tree = pic && kid(pic, 'drawing', 'spTree');
      sc.r.miss(tree ? 'diagram' : 'diagramGone', x);
      if (tree) { const mine = [], had = sc.rels; sc.rels = await sc.r.rels(rel.path); await shapes(sc, tree, mine, [...path, `g${id.id}d${out.length}`]); sc.rels = had; for (const o of mine) { o.box = o.box && [o.box[0] + fr.box[0], o.box[1] + fr.box[1], o.box[2], o.box[3]].map(F.round); o.from = null; } out.push(...mine); }
      return null;
    }
    const p = [...all(data, 'pic')][0];
    if (p) return picture(sc, p, { ...id, ph: null }, true).then((o) => { sc.r.miss(o?.a.pic ? 'object' : 'objectGone', x); return o && { ...o, box: fr.box.map(F.round) }; });
    sc.r.miss('objectGone', x);
    return null;
  }
  /** The numbers behind a chart. */
  function numbersOf(sc, c) {
    const every = [...all(c, 'ser')], list = every.slice(0, 12), points = (x) => { const m = new Map(); for (const p of all(x || { k: [] }, 'pt')) m.set(+p.a.idx, wordsIn(kid(p, 'v'))); return m; }, neat = (v) => (v !== undefined && Number.isFinite(+v) && v !== '' ? String(Math.round(+v * 1e4) / 1e4) : v || '');
    if (!list.length) return null;
    const cat = points(kid(list[0], 'cat') || kid(list[0], 'xVal')), vals = list.map((s) => points(kid(s, 'val') || kid(s, 'yVal'))), long = Math.max(cat.size && Math.max(...cat.keys()) + 1, ...vals.map((v) => (v.size ? Math.max(...v.keys()) + 1 : 0))), n = Math.min(60, long);
    if (!n) return null;
    const rows = [['', ...list.map((s, i) => wordsIn(kid(s, 'tx')?.k.length ? [...all(kid(s, 'tx'), 'v')][0] : null) || `${i + 1}`)], ...Array.from({ length: n }, (_, i) => [cat.get(i) || '', ...vals.map((v) => neat(v.get(i)))])];
    return { cut: long > n || every.length > list.length, table: F.readTable({ head: 1, lines: 'rows', cols: rows[0].map((_, i) => ['c' + i, 100]), rows: rows.map((r, i) => ({ id: 'r' + i, cells: r.map((s, j) => [{ id: `n${i}n${j}`, text: s ? [s] : [] }]) })) }) };
  }
  function table(sc, x, box) {
    const pr = kid(x, 'tblPr'), style = sc.r.tableStyle(wordsIn(kid(pr, 'tableStyleId')), sc), first = yes(pr?.a.firstRow), band = yes(pr?.a.bandRow), grid = kids(kid(x, 'tblGrid'), 'gridCol').slice(0, 200), rows = kids(x, 'tr').slice(0, 2000);
    if (!grid.length || !rows.length) return null;
    let sided = 0, under = 0;
    const cols = grid.map((g, i) => ['c' + i, Math.max(10, Math.min(10000, Math.round(pt(g.a.w))))]), had = sc.centred;
    sc.centred = false;
    const out = rows.map((r, i) => {
      const looks = {}, cells = [], tcs = kids(r, 'tc');
      for (let j = 0; j < cols.length; j++) {
        const c = tcs[j], tp = kid(c || { k: [] }, 'tcPr'), part = i === 0 && first ? style.first : (i - (first ? 1 : 0)) % 2 === 0 && band ? style.band : {}, look = {}, f = tp && kids(tp).find((k) => /Fill$/.test(k.n)), own = f && (f.n === 'noFill' ? null : sc.colour(f.n === 'gradFill' ? kid(f, 'gsLst', 'gs') : f)?.v), paint = own === undefined || (f && own === undefined) ? part.fill || style.whole.fill : own;
        if (f ? own : paint) look.paint = f ? own : paint;
        if (tp?.a.anchor === 'ctr') look.across = 'middle'; else if (tp?.a.anchor === 'b') look.across = 'bottom';
        for (const [k, n] of [['lnL', 0], ['lnR', 0], ['lnT', 1], ['lnB', 1]]) { const l = kid(tp || { k: [] }, k); const q = l && kid(l, 'solidFill') && l.a.w !== '0' && sc.colour(kid(l, 'solidFill')); if (q && q.clear < 95 && q.slot !== 'bg') { if (n) under++; else sided++; } }
        const ink = part.ink || style.whole.ink, up = sc.other.map((l) => ({ ...l, run: { ...l.run, ...(ink ? { ink } : {}), ...(part.bold ? { bold: 1 } : {}) } })), t = c ? text(sc, kid(c, 'txBody') || { k: [] }, up, { size: 16, weight: i === 0 && first ? 600 : 400, line: 1.25, ink: look.paint ? null : undefined, face: sc.r.body }) : [F.para('t1', D.NORMAL, [])];
        cells.push(t.map((p, k) => F.para(`n${i}n${j}n${k}`, p.a, p.runs)));
        if (Object.keys(look).length) looks['c' + j] = look;
      }
      return { id: 'r' + i, tall: Math.max(1, Math.round(pt(r.a.h) * 100) / 100) || undefined, looks, cells };
    });
    sc.centred = had;
    // Cells that are joined: the one it begins at says how far it goes.
    rows.forEach((r, i) => kids(r, 'tc').slice(0, cols.length).forEach((c, j) => { const w = Math.min(cols.length - j, +c.a.gridSpan || 1), h = Math.min(rows.length - i, +c.a.rowSpan || 1); if (w > 1 || h > 1) for (let y = i; y < i + h; y++) for (let z = j; z < j + w; z++) if (y !== i || z !== j) { out[y].looks['c' + z] = { of: ['r' + i, 'c' + j] }; out[y].cells[z] = [F.para(`n${y}n${z}n0`, D.NORMAL, [])]; } }));
    const lines = sided > rows.length ? undefined : under || style.lines === 'rows' ? 'rows' : style.lines === 'grid' ? undefined : 'none';
    const t = { id: 'table', kind: 'table', a: F.table({ head: first ? 1 : undefined, lines }), cols: cols.map(([id, w]) => ({ id, w, a: D.col({}) })), rows: out.map((r) => ({ id: r.id, a: F.row({ tall: r.tall }), looks: Object.fromEntries(Object.entries(r.looks).map(([k, v]) => [k, F.cell(v)])), cells: r.cells })) };
    return F.object({ id: 'x', kind: 'table', box: [box[0], box[1], cols.reduce((n, c) => n + c[1], 0) || box[2], box[3]].map(F.round), a: {}, table: t });
  }

  // ---- layouts ----------------------------------------------------------------------------------------------------------------------------

  const KIND = { title: 'title', secHead: 'section', twoObj: 'two', twoTxTwoObj: 'two', twoColTx: 'two', txAndObj: 'two', objAndTx: 'two', picTx: 'picture', blank: 'blank' }, FOOT = { dt: 'date', ftr: 'footer', sldNum: 'number' };
  const typeOf = (ph) => ph?.a.type || 'body', TITLE = ['title', 'ctrTitle'];
  const phs = (tree) => { const out = []; for (const x of kids(tree)) if (['sp', 'pic', 'graphicFrame'].includes(x.n)) { const { ph } = nameIn(x); if (ph) out.push({ ph, x }); } return out; };
  async function master(r, path) {
    if (r.made.has(path)) return r.made.get(path);
    const x = kid(await r.xml(path) || { k: [] }, 'sldMaster');
    if (!x) throw bad();
    const rels = await r.rels(path), th = [...rels.values()].find((q) => q.type === 'theme'), theme = kid(await r.xml(th?.path || '') || { k: [] }, 'theme'), map = kid(x, 'clrMap')?.a || {}, scheme = {};
    for (const c of kids(kid(theme, 'themeElements', 'clrScheme'))) { const v = kids(c)[0]; scheme[c.n] = F.hex('#' + (v?.a.lastClr || v?.a.val || '')) || (v?.a.val === 'window' ? '#ffffff' : '#000000'); }
    const fonts = kid(theme, 'themeElements', 'fontScheme');
    if (!r.scheme) {
      Object.assign(r, { scheme, map, head: faceOf({ r }, kid(fonts, 'majorFont', 'latin')?.a.typeface) || 'sans', body: faceOf({ r }, kid(fonts, 'minorFont', 'latin')?.a.typeface) || 'sans', lines: kids(kid(theme, 'themeElements', 'fmtScheme', 'lnStyleLst'), 'ln').map((l) => +l.a.w || 9525) });
    }
    const m = { path, x, rels, map, scheme, objects: [], tree: kid(x, 'cSld', 'spTree') }, sc = m.scene = new Scene(r, { rels, map, scheme, number: null, taken: new Set(), roles: {}, small: () => false, above: () => null, other: [] }), st = kid(x, 'txStyles');
    sc.other = levels(sc, kid(st, 'otherStyle'), r.usual?.(sc) || []);
    m.styles = { title: levels(sc, kid(st, 'titleStyle')), body: levels(sc, kid(st, 'bodyStyle')), other: sc.other };
    m.phs = phs(m.tree).map(({ ph, x: s }) => ({ type: typeOf(ph), x: s, box: frameOf(kid(s, 'spPr', 'xfrm'))?.box, body: bodyProps(kid(s, 'txBody', 'bodyPr')), lst: kid(s, 'txBody', 'lstStyle') }));
    sc.backs = m.backs = { list: kids(kid(theme, 'themeElements', 'fmtScheme', 'bgFillStyleLst')), rels: th?.path ? await r.rels(th.path) : new Map() };
    m.back = await sc.back(x);
    sc.dark = false;
    const art = { k: kids(m.tree).filter((s) => !nameIn(s).ph) };
    await shapes(sc, art, m.objects);
    r.made.set(path, m);
    return m;
  }
  /** A layout of the file with what it gets from its master. Its places for text become roles. */
  async function layout(r, path, bare) {
    const key = path + (bare ? ' bare' : '');
    if (r.made.has(key)) return r.made.get(key);
    const x = kid(await r.xml(path) || { k: [] }, 'sldLayout'), rels = await r.rels(path), up = [...rels.values()].find((q) => q.type === 'slideMaster');
    if (!x || !up?.path) throw bad();
    const m = await master(r, up.path), over = kid(x, 'clrMapOvr', 'overrideClrMapping')?.a, sc = new Scene(r, { rels, map: over || m.map, scheme: m.scheme, backs: m.backs, number: null, taken: new Set(), roles: {}, small: () => false, above: () => null, other: m.scene.other }), roles = {}, holds = [];
    let bodies = 0, pics = 0;
    for (const { ph, x: s } of phs(kid(x, 'cSld', 'spTree'))) {
      const type = typeOf(ph), title = TITLE.includes(type), foot = FOOT[type], from = m.phs.find((q) => (title ? TITLE.includes(q.type) : foot ? q.type === type : q.type === 'body')) || {}, box = frameOf(kid(s, 'spPr', 'xfrm'))?.box || from.box, body = bodyProps(kid(s, 'txBody', 'bodyPr'), from.body);
      const lv = levels(sc, kid(s, 'txBody', 'lstStyle'), levels(m.scene, from.lst, title ? m.styles.title : foot ? m.styles.other : m.styles.body)), role = title ? 'title' : foot || (type === 'subTitle' ? 'subtitle' : type === 'pic' ? ['picture', 'picture2'][pics++] : ['body', 'body2', 'body3', 'body4', 'caption'][bodies++]), one = lv[0], run = one.run || {}, size = run.pt || 18;
      const fill = await sc.fill(kid(s, 'spPr'));
      const h = { type, idx: ph.a.idx, role: role && !roles[role] ? role : null, box, body, levels: lv, fill };
      holds.push(h);
      if (!h.role || !box) continue;
      const space = (g, n) => (!g ? undefined : g.pts ?? Math.round(g.part * n * 1.2 * 10) / 10), sizes = lv.map((l) => l.run?.pt || size), face = faceOf(sc, run.face);
      roles[role] = F.take({ size, sizes: sizes.some((n) => n !== size) ? sizes : undefined, weight: run.bold ? 700 : 400, i: run.slant ? 1 : undefined, ink: run.ink || 'ink', dot: one.dot, align: one.align && one.align !== 'left' ? one.align : undefined, across: body.across && body.across !== 'top' ? body.across : undefined, line: Math.max(0.8, Math.min(4, lineOf(one.line) || 1.2)), track: run.track ? Math.round(run.track / size * 1000) / 1000 : undefined, pad: body.pad || INSET, list: one.bullet ? (one.bullet.number ? 'number' : 'bullet') : undefined, above: space(one.above, size) || undefined, below: space(one.below, size) || undefined, upper: run.caps ? 1 : undefined, face: face && face !== (title ? r.head : r.body) ? face : undefined }, F.ROLE);
      roles[role] = { box: box.map(F.round), ...roles[role] };
    }
    const mine = [], art = { k: kids(kid(x, 'cSld', 'spTree')).filter((s) => !nameIn(s).ph) };
    await shapes(sc, art, mine);
    const back = await sc.back(x) || m.back || {}, objects = bare ? [] : [...(no(x.a.showMasterSp) ? [] : m.objects), ...mine].map((o) => ({ ...o }));
    if (back.pic) objects.unshift(F.object({ id: 'x', kind: 'pic', box: [0, 0, ...r.size], a: { pic: back.pic, crop: cover(r, back.pic) } }));
    const n = r.layouts.size + 1, l = { id: 'l' + n, a: F.take({ kind: KIND[x.a.type] || 'content', name: kid(x, 'cSld')?.a.name || `Layout ${n}`, fill: back.pic ? undefined : back.fill === 'bg' ? undefined : back.fill }, F.LAYOUT), roles, objects: named(objects) };
    r.layouts.set(l.id, l);
    const out = { l, m, sc, holds, back };
    r.made.set(key, out);
    return out;
  }
  const cover = (r, id) => { const p = r.pics.get(id), [W, H] = r.size, a = p.w / p.h, b = W / H; if (!p.w || Math.abs(a / b - 1) < 0.01) return undefined; const c = a > b ? (1 - b / a) / 2 : (1 - a / b) / 2; return a > b ? [0, c, 0, c] : [c, 0, c, 0]; };
  /** Gives objects names, and lets lines hold on to what they touch. */
  function named(list) {
    const taken = new Set(), by = new Map();
    for (const o of list) { let id = o.a.role && !taken.has(o.a.role) ? o.a.role : 'o' + (/^\d{1,9}$/.test(o.from || '') ? o.from : taken.size + 1); for (let i = 2; taken.has(id); i++) id = `${id.replace(/x\d+$/, '')}x${i}`; taken.add(id); o.id = id; if (o.from && !by.has(o.from)) by.set(o.from, o); }
    return list.map((o) => {
      const { from, holds, within, ...n } = o;
      if (o.kind === 'line' && holds) holds.forEach((h, i) => { const t = h && by.get(h); if (!t || t.kind === 'line' || !t.box) return; const p = X.endsOf(o)[i], d = X.sides(t.box, t.a.turn).map((s) => Math.hypot(s[0] - p[0], s[1] - p[1])), k = d.indexOf(Math.min(...d)); if (d[k] < 2) n.a = X.sided(n.a, { ['tie' + i]: [t.id, k] }); });
      return n;
    });
  }

  // ---- slides --------------------------------------------------------------------------------------------------------------------------------

  async function slide(r, path, id) {
    const x = kid(await r.xml(path) || { k: [] }, 'sld');
    if (!x) throw bad();
    const rels = await r.rels(path), up = [...rels.values()].find((q) => q.type === 'slideLayout');
    if (!up?.path) throw bad();
    const L = await layout(r, up.path, no(x.a.showMasterSp)), foot = { number: false, footer: '' };
    const sc = new Scene(r, { rels, map: kid(x, 'clrMapOvr', 'overrideClrMapping')?.a || L.sc.map, scheme: L.m.scheme, backs: L.m.backs, number: 1, at: r.order.indexOf(id), taken: new Set(), roles: L.l.roles, other: L.m.scene.other,
      above: (ph) => { const type = typeOf(ph), title = TITLE.includes(type); return L.holds.find((h) => ph.a.idx !== undefined && h.idx === ph.a.idx && TITLE.includes(h.type) === title) || L.holds.find((h) => (title ? TITLE.includes(h.type) : h.type === type)) || (title || FOOT[type] ? null : L.holds.find((h) => h.type === 'body')) || { box: L.m.phs.find((q) => q.type === type)?.box, body: {}, levels: L.m.styles[title ? 'title' : FOOT[type] ? 'other' : 'body'] }; },
      small: (ph, s) => { const type = typeOf(ph), t = wordsIn(kid(s, 'txBody')).trim(); if (type === 'sldNum') { if (t) foot.number = true; return true; } if (type === 'ftr') { foot.footer = t; return true; } if (type === 'dt') { if (t) foot.date = t; return !t; } return ['hdr'].includes(type); } });
    const own = await sc.back(x), back = own || L.back, list = [];
    r.current = sc;
    await shapes(sc, kid(x, 'cSld', 'spTree'), list);
    const objects = named(list), trans = transition(r, x), by = new Map();
    list.forEach((o, i) => { for (const f of [o.from, ...(o.within || [])]) if (f) by.set(f, [...(by.get(f) || []), objects[i]]); });
    const notesAt = [...rels.values()].find((q) => q.type === 'notesSlide'), nx = notesAt?.path && kid(await r.xml(notesAt.path) || { k: [] }, 'notes');
    let notes = F.readText([], undefined, 'notes');
    if (nx) { const s = phs(kid(nx, 'cSld', 'spTree')).find((q) => typeOf(q.ph) === 'body'), ns = new Scene(r, { ...sc, rels: await r.rels(notesAt.path) }); if (s) { const t = text(ns, kid(s.x, 'txBody') || { k: [] }, [], { size: 12, weight: 400, line: 1.2, ink: null }).map((p) => F.para(p.id, F.shape({ list: p.a.list, level: p.a.list ? p.a.level : undefined }), p.runs.map((q) => F.run(q.t, F.look({ bold: q.a.bold, slant: q.a.slant, u: q.a.u, link: q.a.link }))))); if (t.some((p) => p.runs.length)) notes = t; } }
    for (const q of rels.values()) if (q.type === 'comments' && q.path) { const c = await r.xml(q.path) || { k: [] }; for (const n of ['cm', 'reply']) for (const e of all(c, n)) r.miss('comment', e); }
    return { foot, s: { id, layout: L.l.id, a: F.take({ fill: own && !own.pic && JSON.stringify(own.fill) !== JSON.stringify(L.back?.fill) ? own.fill : undefined, back: own?.pic || undefined, skip: no(x.a.show) ? 1 : undefined, ...trans }, F.SLIDE), objects, notes, steps: timing(r, kid(x, 'timing'), by) } };
  }
  function transition(r, x) {
    const plain = kid(x, 'transition'), alt = kids(x, 'AlternateContent').find((a) => [...all(a, 'transition')].length), nice = alt && kid(alt, 'Choice', 'transition'), t = nice || plain || (alt && kid(alt, 'Fallback', 'transition'));
    if (!t) return {};
    const kinds = kids(t).map((c) => c.n).filter((n) => n !== 'sndAc' && n !== 'extLst'), k = kinds[0], out = {};
    if ([...all(t, 'stSnd')].length) r.miss('sound', t);
    if (t.a.advTm && +t.a.advTm > 0) out.wait = Math.round(+t.a.advTm / 100) / 10;
    if (!k || k === 'cut') return out;
    out.trans = k === 'morph' ? 'move' : k === 'push' ? 'push' : 'fade';
    if (!['morph', 'push', 'fade'].includes(k)) r.miss('change', x);
    return out;
  }
  const FROM = { 1: 'top', 2: 'right', 4: 'bottom', 8: 'left' };
  /** The steps of a slide: what comes and goes, in order. Other effects are counted and left out. */
  function timing(r, x, by) {
    const main = [...all(x || { k: [] }, 'cTn')].find((c) => c.a.nodeType === 'mainSeq'), out = [], paras = new Set();
    for (const m of all(x || { k: [] }, 'cTn')) if (m.a.nodeType === 'interactiveSeq') for (const c of all(m, 'cTn')) if (c.a.presetClass && c.a.presetClass !== 'mediacall') r.miss('move', c);
    for (const c of main ? all(main, 'cTn') : []) {
      if (!c.a.presetClass || c.a.presetClass === 'mediacall') continue; // a film that plays is told with the films
      if (c.a.presetClass !== 'entr' && c.a.presetClass !== 'exit') { r.miss('move', c); continue; }
      const t = [...all(c, 'spTgt')][0], on = t && by.get(t.a.spid), o = on?.[0], rg = t && [...all(t, 'pRg')][0], how = { 1: 'appear', 10: 'fade', 2: 'move' }[c.a.presetID] || 'fade', off = c.a.presetClass === 'exit';
      if (!o) continue;
      if (rg) { const k = `${o.id} ${off}`; if (paras.has(k)) continue; paras.add(k); }
      if (!['1', '2', '10'].includes(c.a.presetID)) r.miss('fade', c);
      on.forEach((q, i) => out.push({ id: 's' + (out.length + 1), a: F.take({ on: q.id, how, from: how === 'move' ? FROM[c.a.presetSubtype] || 'bottom' : undefined, out: off ? 1 : undefined, by: rg ? 'para' : undefined, start: i || c.a.nodeType === 'withEffect' ? 'with' : c.a.nodeType === 'afterEffect' ? 'after' : undefined }, F.STEP) }));
    }
    return out;
  }

  // ---- the whole file ----------------------------------------------------------------------------------------------------------------------

  const BUILTIN = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';
  async function open(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This file is locked with a password, or from an old PowerPoint. Save it as .pptx without a password first.');
    let files;
    try { files = await zipper().unzip(bytes); } catch { throw bad(); }
    for (const [name, f] of files) files.set(name, () => f().catch(() => { throw bad(); }));
    const r = new Reader(files), top = [...(await r.rels('')).values()].find((q) => q.type === 'officeDocument')?.path || 'ppt/presentation.xml', x = kid(await r.xml(top) || { k: [] }, 'presentation');
    if (!x) throw bad();
    const rels = await r.rels(top), z = kid(x, 'sldSz')?.a, W = pt(z?.cx) || 960, H = pt(z?.cy) || 540, styles = kid(await r.xml([...rels.values()].find((q) => q.type === 'tableStyles')?.path || '') || { k: [] }, 'tblStyleLst');
    if (Math.min(W, H) < 100 || Math.max(W, H) > 5000) throw new Error('The slides of this file have a size that can’t be shown here.');
    r.size = [W, H].map(F.round);
    r.ours = wordsIn(kid(await r.xml('docProps/app.xml') || { k: [] }, 'Properties', 'Application')) === 'Allodial Slides'; // our own names of typefaces were written as others
    r.usual = (sc) => levels(sc, kid(x, 'defaultTextStyle'));
    r.tableStyle = (id, sc) => {
      const s = kids(styles, 'tblStyle').find((q) => q.a.styleId === id), look = (p) => { const f = kid(p, 'tcStyle', 'fill'), t = kid(p, 'tcTxStyle'); return { fill: f && kid(f, 'solidFill') ? sc.colour(kid(f, 'solidFill'))?.v : undefined, ink: t && kids(t).some((k) => /Clr$/.test(k.n)) ? sc.colour({ k: kids(t).filter((k) => /Clr$/.test(k.n)) })?.v : undefined, bold: t?.a.b === 'on' }; };
      if (s) { const w = kid(s, 'wholeTbl'), b = kid(w, 'tcStyle', 'tcBdr'), has = (k) => !!kid(b || { k: [] }, k, 'ln', 'solidFill'); return { whole: look(w), band: look(kid(s, 'band1H')), first: look(kid(s, 'firstRow')), lines: has('insideV') && !look(w).fill ? 'grid' : has('insideH') && !look(w).fill ? 'rows' : 'none' }; }
      if (id === BUILTIN) return { whole: { fill: 'a1~90' }, band: { fill: 'a1~80' }, first: { fill: 'a1', ink: 'bg', bold: true }, lines: 'none' };
      return { whole: {}, band: {}, first: {}, lines: 'none' };
    };
    const list = kids(kid(x, 'sldIdLst'), 'sldId').map((s) => ({ id: 's' + (s.a.id || ''), path: rels.get(s.a['r:id'])?.path })).filter((s) => s.path);
    if (list.length > F.MOST.slides) throw new Error('This presentation has too many slides to be opened here.');
    r.order = list.map((s) => s.id);
    r.slideId = new Map(list.map((s) => [s.path, s.id]));
    const slides = [], feet = [];
    for (const s of list) { const { s: one, foot } = await slide(r, s.path, s.id); slides.push(one); feet.push(foot); }
    if (!r.scheme) { const m = [...rels.values()].find((q) => q.type === 'slideMaster'); if (m) await master(r, m.path); }
    const col = (n) => r.scheme?.[r.map?.[n] || n], colours = Object.fromEntries(Object.entries(SLOT).map(([k, v]) => [v, col(k)]).filter(([, v]) => v)), numbers = feet.some((f) => f.number), footer = feet.map((f) => f.footer).filter(Boolean).sort((a, b, l = feet) => l.filter((f) => f.footer === b).length - l.filter((f) => f.footer === a).length)[0];
    slides.forEach((s, i) => { if ((numbers && !feet[i].number) || (footer && feet[i].footer !== footer)) { if (!feet[i].number && !feet[i].footer) s.a = { ...s.a, bare: 1 }; else if (feet[i].footer && feet[i].footer !== footer) r.miss('foot'); } });
    if ([...rels.values()].some((q) => q.type === 'vbaProject')) r.miss('macro');
    for (const e of kids(kid(x, 'custShowLst'))) r.miss('show', e);
    const parts = [...all(x, 'section')]; // one alone is only the name of the whole
    if (parts.length > 1) for (const e of parts) r.miss('section', e);
    const deck = F.make({ size: r.size, theme: F.readTheme({ name: 'plain', colours, head: r.head, body: r.body }), numbers: numbers ? 1 : undefined, footer, slides, layouts: r.layouts, pics: new Map([...r.pics].map(([k, v]) => [k, { type: v.type, bytes: v.bytes }])) });
    if (!slides.length) return { ...deck, slides: [X.newSlide(deck, 'title')] };
    const l = lost(r, deck);
    if (l.length) deck.missed = l;
    return deck;
  }

  S.pptx = { parse, open };
  /** Whoever gives a list as `left` gets what was lost in it and shows it. Otherwise it is in the deck, and the editor says it. */
  S.imports = { ...S.imports, pptx: async (bytes, name, { left } = {}) => {
    const deck = await open(bytes).catch((e) => { throw /^(This|The slides)/.test(e.message) ? e : bad(); });
    if (left) { left.push(...deck.missed || []); deck.missed = undefined; }
    return F.write(deck);
  } };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
