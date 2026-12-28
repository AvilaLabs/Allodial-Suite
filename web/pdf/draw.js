// Paints what content.js finds onto a canvas. It works in a worker as well as in the page. Half seen things and masks are
// painted onto a canvas of their own first and then laid on the rest.
'use strict';

(() => {
const { mul, back, around, meet, put, css, Dict, Stream, Trouble, canvas, context, clamp } = Pdf;
const BLENDS = { Multiply: 'multiply', Screen: 'screen', Overlay: 'overlay', Darken: 'darken', Lighten: 'lighten', ColorDodge: 'color-dodge', ColorBurn: 'color-burn', HardLight: 'hard-light', SoftLight: 'soft-light', Difference: 'difference', Exclusion: 'exclusion', Hue: 'hue', Saturation: 'saturation', Color: 'color', Luminosity: 'luminosity', Compatible: 'source-over' };
Pdf.BLENDS = BLENDS;
const CAPS = ['butt', 'round', 'square'], JOINS = ['miter', 'round', 'bevel'];
const scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || Math.hypot(m[0], m[1]) || Math.hypot(m[2], m[3]) || 1e-6;

function trace(to, p) {
  for (let i = 0; i < p.length; ) switch (p[i]) {
    case 0: to.moveTo(p[i + 1], p[i + 2]); i += 3; break;
    case 1: to.lineTo(p[i + 1], p[i + 2]); i += 3; break;
    case 2: to.bezierCurveTo(p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5], p[i + 6]); i += 7; break;
    default: to.closePath(); i++;
  }
}
/** The box around a path, as it lies after `m`. */
function boxOf(p, m) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; ) { const n = p[i] === 2 ? 3 : p[i] === 3 ? 0 : 1; i++; for (let k = 0; k < n; k++, i += 2) { const x = m[0] * p[i] + m[2] * p[i + 1] + m[4], y = m[1] * p[i] + m[3] * p[i + 1] + m[5]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } }
  return a <= c ? [a, b, c, d] : null;
}

class Painter {
  /** `ctx` shows the part of the picture that begins at x and y. */
  constructor(ctx, x = 0, y = 0) { this.ctx = ctx; this.x = x; this.y = y; this.notes = new Set(); this.held = null; }
  get size() { return [this.x, this.y, this.x + this.ctx.canvas.width, this.y + this.ctx.canvas.height]; }
  at(m, ctx = this.ctx) { ctx.setTransform(m[0], m[1], m[2], m[3], m[4] - this.x, m[5] - this.y); }
  save() { this.ctx.save(); }
  restore() { this.ctx.restore(); }
  area(g) { return g.clip ? meet(g.clip, this.size) : this.size; }

  clip(path, rule, g) {
    const { ctx } = this, box = boxOf(path, g.ctm) || [0, 0, 0, 0];
    this.at(g.ctm);
    ctx.beginPath(); trace(ctx, path); ctx.clip(rule);
    g.clip = (g.clip ? meet(g.clip, box) : box) || [0, 0, 0, 0];
  }
  /** Runs `f` with the right way of mixing. With a mask it paints beside and lays that on. */
  mix(g, alpha, f) {
    const { ctx } = this;
    if (!g.mask) { ctx.globalAlpha = alpha; ctx.globalCompositeOperation = BLENDS[g.blend] || 'source-over'; f(ctx); return; }
    const a = this.area(g);
    if (!a) return;
    const x = Math.floor(a[0]), y = Math.floor(a[1]), c = canvas(Math.ceil(a[2]) - x, Math.ceil(a[3]) - y), t = context(c), keep = [this.x, this.y];
    [this.x, this.y] = [x, y];
    f(t);
    [this.x, this.y] = keep;
    masked(t, g.mask, x, y);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha; ctx.globalCompositeOperation = BLENDS[g.blend] || 'source-over';
    ctx.drawImage(c, x - this.x, y - this.y);
  }
  /** Sets the colour. For patterns the canvas has to stand in their own place when it fills. */
  ink(ctx, what, which) {
    const p = what.pattern;
    if (!p) { ctx[which] = css(what.rgb); return null; }
    ctx[which] = p.style || '#0000';
    return p;
  }

  path(p, fill, stroke, g) {
    const m = g.ctm;
    if (fill && !g.fill.space.none && !g.fill.pattern?.none) this.mix(g, g.alpha, (ctx) => {
      const pat = this.ink(ctx, g.fill, 'fillStyle');
      if (p.length === 13 && p[3] === 1 && p[12] === 3 && ((m[1] === 0 && m[2] === 0) || (m[0] === 0 && m[3] === 0))) { // thin lines are often painted as boxes. They must not fade away
        const b = boxOf(p, m), w = b[2] - b[0], h = b[3] - b[1];
        if ((w < 1 || h < 1) && w + h > 0) { ctx.setTransform(1, 0, 0, 1, -this.x, -this.y); ctx.beginPath(); ctx.rect(w < 1 ? Math.floor(b[0]) : b[0], h < 1 ? Math.floor(b[1]) : b[1], Math.max(1, w), Math.max(1, h)); this.fillNow(ctx, pat, fill); return; }
      }
      this.at(m, ctx);
      ctx.beginPath(); trace(ctx, p);
      this.fillNow(ctx, pat, fill);
    });
    if (stroke && !g.stroke.space.none && !g.stroke.pattern?.none) this.mix(g, g.alphaStroke, (ctx) => { this.at(m, ctx); ctx.beginPath(); trace(ctx, p); this.strokeNow(ctx, g, m); });
  }
  fillNow(ctx, pat, rule) {
    if (pat?.behind !== undefined) { const s = ctx.fillStyle; ctx.fillStyle = css(pat.behind); ctx.fill(rule); ctx.fillStyle = s; }
    if (pat?.m) this.at(pat.m, ctx); else if (pat) ctx.setTransform(1, 0, 0, 1, pat.x - this.x, pat.y - this.y);
    ctx.fill(rule);
  }
  strokeNow(ctx, g, m) {
    const pat = this.ink(ctx, g.stroke, 'strokeStyle'), s = scaleOf(m);
    let k = 1;
    if (pat) { if (pat.m) this.at(pat.m, ctx); else ctx.setTransform(1, 0, 0, 1, pat.x - this.x, pat.y - this.y); k = s / (pat.m ? scaleOf(pat.m) : 1); }
    ctx.lineWidth = Math.max(g.width, 1 / s) * k; ctx.lineCap = CAPS[g.cap] || 'butt'; ctx.lineJoin = JOINS[g.join] || 'miter'; ctx.miterLimit = g.miter;
    ctx.setLineDash(g.dash ? g.dash.map((d) => d * k) : []); ctx.lineDashOffset = g.dashAt * k;
    ctx.stroke();
  }

  // ---- letters --------------------------------------------------------------------------------------------------------------------

  textStart() { this.held = this.heldSystem = null; }
  /** Text can be the hole through which the rest is seen. */
  textEnd(g) {
    if (this.heldSystem) { // the shapes of these aren't known, so a mask does it
      const [x0, y0, x1, y1] = this.size, c = canvas(x1 - x0, y1 - y0), t = context(c), plain = { ...g, fill: { space: Pdf.GRAY, rgb: 0 }, stroke: { space: Pdf.GRAY, rgb: 0 } };
      for (const [list, font] of this.heldSystem) this.system(t, list, font, plain, true, false);
      if (this.held) { t.fillStyle = '#000'; for (const { c: o, m } of this.held) if (o.shape?.length) { this.at(m, t); t.beginPath(); trace(t, o.shape); t.fill(); } }
      if (g.mask) masked(t, g.mask, x0, y0);
      g.mask = { canvas: c, x: x0, y: y0 };
      this.held = this.heldSystem = null;
    }
    if (!this.held) return;
    const { ctx } = this;
    ctx.beginPath();
    let box = null;
    for (const { c, m } of this.held) if (c.shape?.length) { this.at(m); trace(ctx, c.shape); const b = boxOf(c.shape, m); if (b) box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b; }
    ctx.clip('nonzero');
    g.clip = (box && (g.clip ? meet(g.clip, box) : box)) || [0, 0, 0, 0];
    this.held = null;
  }
  glyphs(list, font, g) {
    if (font.procs) return;
    const how = g.mode & 3, fill = (how === 0 || how === 2) && !g.fill.space.none && !g.fill.pattern?.none, stroke = (how === 1 || how === 2) && !g.stroke.space.none;
    if (g.mode >= 4) { if (!font.system) (this.held ||= []).push(...list); else (this.heldSystem ||= []).push([list, font]); }
    if (font.system) { if (fill || stroke) this.mix(g, g.alpha, (ctx) => this.system(ctx, list, font, g, fill, stroke)); return; }
    if (fill) this.mix(g, g.alpha, (ctx) => {
      const pat = this.ink(ctx, g.fill, 'fillStyle');
      if (pat) { ctx.beginPath(); for (const { c, m } of list) if (c.shape?.length) { this.at(m, ctx); trace(ctx, c.shape); } this.fillNow(ctx, pat, 'nonzero'); return; }
      for (const { c, m } of list) {
        const s = c.shape;
        if (!s?.length) continue;
        if (!s.path) { s.path = new Path2D(); trace(s.path, s); }
        this.at(m, ctx);
        ctx.fill(s.path);
      }
    });
    if (stroke) this.mix(g, g.alphaStroke, (ctx) => { ctx.beginPath(); for (const { c, m } of list) if (c.shape?.length) { this.at(m, ctx); trace(ctx, c.shape); } this.at(g.ctm, ctx); this.strokeNow(ctx, g, g.ctm); });
  }
  /** Letters of a font that isn't in the file, from this computer, as wide as the file says. */
  system(ctx, list, font, g, fill, stroke) {
    const S = 100, pat = fill && g.fill.pattern;
    if (pat) { this.through(ctx, this.area(g), pat, (t) => this.system(t, list, font, { ...g, fill: { space: g.fill.space, rgb: 0 } }, true, false)); if (!stroke) return; fill = false; }
    if (fill) this.ink(ctx, g.fill, 'fillStyle');
    if (stroke) this.ink(ctx, g.stroke, 'strokeStyle');
    ctx.font = font.system.css(S); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    if ('fontKerning' in ctx) ctx.fontKerning = 'none';
    for (const { c, m } of list) {
      if (!c.show || c.blank) continue;
      if (c.fit === undefined) { const w = ctx.measureText(c.show).width / S; c.fit = !font.cjk && w > 0 && c.wide > 0 && Math.abs(w - c.wide) > 0.004 ? clamp(c.wide / w, 0.5, 1.6) : 1; }
      this.at(mul(m, [c.fit / S, 0, 0, -1 / S, 0, 0]), ctx);
      if (fill) ctx.fillText(c.show, 0, 0);
      if (stroke) { ctx.lineWidth = Math.max(g.width, 1 / scaleOf(g.ctm)) * scaleOf(g.ctm) / (scaleOf(m) / S); ctx.setLineDash([]); ctx.strokeText(c.show, 0, 0); }
    }
  }

  // ---- pictures --------------------------------------------------------------------------------------------------------------------

  * image(s, run) {
    const { g } = run, m = g.ctm, stencil = s.dict.get('ImageMask') === true, box = around(m, [0, 0, 1, 1]);
    const a = this.area(g);
    if (!a || !(a[2] > a[0]) || !meet(a, [box[0] - 1, box[1] - 1, box[2] + 1, box[3] + 1]) || (stencil && (g.fill.pattern?.none || g.fill.space.none))) return;
    const dw = Math.hypot(m[0], m[1]), dh = Math.hypot(m[2], m[3]), pat = stencil && g.fill.pattern;
    let pic;
    try { pic = yield* this.once(s, run, dw, dh, stencil ? (pat ? 0 : g.fill.rgb) : null); } catch (e) { if (!(e instanceof Trouble)) throw e; this.notes.add(e.message); this.lack(g, m); return; }
    this.mix(g, g.alpha, (ctx) => {
      if (pat) this.through(ctx, meet(a, box), pat, (t) => this.lay(t, pic, m, box, dw, dh)); else this.lay(ctx, pic, m, box, dw, dh);
    });
    if (!pic.kept) pic.source.close?.();
  }
  /** What `f` paints is the hole through which a pattern is seen. */
  through(ctx, box, pat, f) {
    if (!box || !pat.style) return;
    const x = Math.floor(box[0]), y = Math.floor(box[1]), c = canvas(Math.ceil(box[2]) - x, Math.ceil(box[3]) - y), t = context(c), keep = [this.x, this.y];
    [this.x, this.y] = [x, y];
    f(t);
    t.globalCompositeOperation = 'source-in'; t.globalAlpha = 1; t.fillStyle = pat.style;
    const m = pat.m || [1, 0, 0, 1, pat.x, pat.y], inv = back(m);
    this.at(m, t);
    if (inv) { const q = around(inv, box); t.fillRect(q[0] - 1, q[1] - 1, q[2] - q[0] + 2, q[3] - q[1] + 2); }
    [this.x, this.y] = keep;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(c, x - this.x, y - this.y);
  }
  lay(ctx, { source, w, h, full }, m, box, dw, dh) {
    ctx.imageSmoothingEnabled = !(dw / full[0] >= 4 && dh / full[1] >= 4);
    ctx.imageSmoothingQuality = 'high';
    if (m[1] === 0 && m[2] === 0) { // upright, so its edges can lie on whole dots. Pictures cut into strips have no gaps then
      const x0 = Math.floor(box[0] + 0.01), y0 = Math.floor(box[1] + 0.01), x1 = Math.max(x0 + 1, Math.ceil(box[2] - 0.01)), y1 = Math.max(y0 + 1, Math.ceil(box[3] - 0.01)), fx = m[0] < 0, fy = m[3] > 0;
      ctx.setTransform(fx ? -1 : 1, 0, 0, fy ? -1 : 1, (fx ? x1 : x0) - this.x, (fy ? y1 : y0) - this.y);
      ctx.drawImage(source, 0, 0, x1 - x0, y1 - y0);
      return;
    }
    this.at(mul(m, [1 / w, 0, 0, -1 / h, 0, 1]), ctx);
    ctx.drawImage(source, 0, 0);
  }
  /** Pictures that come up again are read once. */
  * once(s, run, dw, dh, ink) {
    const kept = (run.doc.pictures ||= { all: new Map(), size: 0 }), key = `${Math.ceil(Math.log2(dw + 1) * 4)} ${Math.ceil(Math.log2(dh + 1) * 4)} ${ink}`;
    let own = kept.all.get(s);
    if (own?.has(key)) return own.get(key);
    const pic = yield* Pdf.picture(s, run, dw, dh, ink);
    if (pic.w * pic.h > 6e6 || !s.dict.has('Type') && !s.dict.has('Subtype')) return pic;
    if ((kept.size += pic.w * pic.h) > 24e6) { for (const o of kept.all.values()) for (const p of o.values()) p.source.close?.(); kept.all.clear(); kept.size = pic.w * pic.h; own = null; }
    if (!own) kept.all.set(s, (own = new Map()));
    pic.kept = true; own.set(key, pic);
    return pic;
  }
  /** Where a picture should be that can't be shown. */
  lack(g, m) { this.mix(g, 1, (ctx) => { this.at(m, ctx); ctx.beginPath(); ctx.rect(0, 0, 1, 1); ctx.fillStyle = '#e8e8e8'; ctx.fill(); }); }

  // ---- parts that are laid on as a whole --------------------------------------------------------------------------------------------------

  group(d, g, res) {
    const mixes = () => { for (const e of res.dict('ExtGState')?.map.values() || []) { const x = res.doc?.get(e), b = x instanceof Dict && x.get('BM'); if (b && !Pdf.isName(b, 'Normal')) return true; } return false; };
    if (g.alpha === 1 && g.blend === 'Normal' && !g.mask && !(d.get('I') === true && mixes())) return null;
    const a = this.area(g), x = a ? Math.floor(a[0]) : 0, y = a ? Math.floor(a[1]) : 0, c = a ? canvas(Math.ceil(a[2]) - x, Math.ceil(a[3]) - y) : canvas(1, 1);
    const layer = { ctx: this.ctx, x: this.x, y: this.y, alpha: g.alpha, blend: g.blend, mask: g.mask };
    this.ctx = context(c); this.x = x; this.y = y;
    return layer;
  }
  ungroup(l) {
    const { ctx: t, x, y } = this;
    if (l.mask) masked(t, l.mask, x, y);
    this.ctx = l.ctx; this.x = l.x; this.y = l.y;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.globalAlpha = l.alpha; this.ctx.globalCompositeOperation = BLENDS[l.blend] || 'source-over';
    this.ctx.drawImage(t.canvas, x - this.x, y - this.y);
  }
  * mask(d, run) {
    const s = d.get('G');
    if (!(s instanceof Stream)) return null;
    const bright = Pdf.isName(d.get('S'), 'Luminosity'), keep = [this.ctx, this.x, this.y], g = run.g, [x0, y0, x1, y1] = this.size, c = canvas(x1 - x0, y1 - y0), t = context(c, { willReadFrequently: true });
    if (bright) { let rgb = 0; const bc = d.list('BC'), cs = s.dict.dict('Group')?.raw('CS'); if (bc && cs != null) rgb = Pdf.space(cs, run.doc, run.res).rgb(bc); t.fillStyle = css(rgb); t.fillRect(0, 0, c.width, c.height); }
    this.ctx = t;
    run.g = { ...g, fill: { space: Pdf.GRAY, c: [0], rgb: 0 }, stroke: { space: Pdf.GRAY, c: [0], rgb: 0 }, alpha: 1, alphaStroke: 1, blend: 'Normal', mask: null, clip: null };
    t.save();
    try { yield* run.form(s, run.res); } finally { [this.ctx, this.x, this.y] = keep; run.g = g; }
    t.restore();
    let f = null;
    const tr = d.get('TR');
    if (tr != null && !Pdf.isName(tr, 'Identity')) try { const q = Pdf.func(tr, run.doc); f = Uint8ClampedArray.from({ length: 256 }, (_, i) => q.at([i / 255])[0] * 255); } catch {}
    if (bright || f) {
      const px = t.getImageData(0, 0, c.width, c.height), b = px.data;
      for (let i = 0; i < b.length; i += 4) { const v = bright ? (b[i] * 77 + b[i + 1] * 151 + b[i + 2] * 28) >> 8 : b[i + 3]; b[i + 3] = f ? f[v] : v; }
      t.putImageData(px, 0, 0);
    }
    return { canvas: c, x: x0, y: y0 };
  }

  // ---- patterns and colours that run into each other -------------------------------------------------------------------------------------------

  * pattern(run, x, d, rgb) {
    const m = mul(run.g.base, d.numbers('Matrix', 6) || Pdf.ONE);
    try {
      if (d.num('PatternType') === 2) { const s = d.get('Shading'); return s ? this.shading(s, run, m, true) : null; }
      if (!(x instanceof Stream)) return null;
      return yield* this.tile(run, x, d, m, rgb);
    } catch (e) { if (e instanceof Trouble && e.kind !== 'heavy') return null; throw e; }
  }
  * tile(run, x, d, m, rgb) {
    const box = d.numbers('BBox', 4), sx = Math.abs(d.num('XStep')) || (box && box[2] - box[0]), sy = Math.abs(d.num('YStep')) || (box && box[3] - box[1]);
    if (!box || !(sx > 0) || !(sy > 0)) return null;
    const [a, b, c, e] = Pdf.upright(box), kx = Math.hypot(m[0], m[1]), ky = Math.hypot(m[2], m[3]), w = clamp(Math.round(sx * kx), 1, 3000), h = clamp(Math.round(sy * ky), 1, 3000), t = canvas(w, h);
    const p = new Painter(context(t)), sub = new Pdf.Run(run.doc, p, { slice: run.slice });
    sub.end = run.end; sub.deep = run.deep; sub.open = run.open;
    const to = [w / sx, 0, 0, h / sy, -a * w / sx, -b * h / sy], res = d.dict('Resources') || run.res, over = [Math.min(4, Math.ceil((c - a) / sx - 1e-3)), Math.min(4, Math.ceil((e - b) / sy - 1e-3))];
    for (let j = 1 - over[1]; j <= 0; j++) for (let i = 1 - over[0]; i <= 0; i++) {
      sub.g = { ...sub.g, ctm: mul(to, [1, 0, 0, 1, i * sx, j * sy]), clip: null };
      sub.g.base = sub.g.ctm;
      if (d.num('PaintType', 1) === 2) { sub.g.fill = sub.g.stroke = { space: Pdf.GRAY, c: [0], rgb }; sub.plain = true; }
      p.save();
      p.clip([0, a, b, 1, c, b, 1, c, e, 1, a, e, 3], 'nonzero', sub.g);
      yield* sub.stream(x.data(), res);
      p.restore();
    }
    for (const n of p.notes) this.notes.add(n);
    const style = context(t).createPattern(t, 'repeat');
    return { style, m: mul(m, [sx / w, 0, 0, sy / h, a, b]) };
  }
  * shade(x, run) {
    const { g } = run, a = this.area(g);
    if (!a) return;
    let p; try { p = this.shading(x, run, g.ctm, false); } catch (e) { if (e instanceof Trouble) return; throw e; }
    if (!p) return;
    const own = (x instanceof Stream ? x.dict : x).numbers('BBox', 4);
    this.mix(g, g.alpha, (ctx) => {
      ctx.fillStyle = p.style; ctx.beginPath();
      if (own) { this.at(g.ctm, ctx); const q = Pdf.upright(own); ctx.rect(q[0], q[1], q[2] - q[0], q[3] - q[1]); } else { ctx.setTransform(1, 0, 0, 1, -this.x, -this.y); ctx.rect(a[0], a[1], a[2] - a[0], a[3] - a[1]); }
      this.fillNow(ctx, { ...p, behind: undefined }, 'nonzero');
    });
  }
  shading(x, run, m, pattern) {
    const d = x instanceof Stream ? x.dict : x;
    if (!(d instanceof Dict)) return null;
    const kind = d.num('ShadingType'), space = Pdf.space(d.raw('ColorSpace') ?? null, run.doc, run.res), f = d.has('Function') ? Pdf.func(d.raw('Function'), run.doc) : null, bg = pattern && d.list('Background');
    const more = bg ? { behind: space.rgb(bg) } : {};
    const color = f ? (t) => space.rgb(f.at(t)) : (c) => space.rgb(c);
    if (kind === 2 || kind === 3) {
      const c = d.numbers('Coords', kind === 2 ? 4 : 6), dom = d.numbers('Domain', 2) || [0, 1], ext = d.list('Extend') || [false, false];
      if (!c || !f) return null;
      if (kind === 2 && c[0] === c[2] && c[1] === c[3]) return ext[1] ? { style: css(color([dom[1]])), m, ...more } : null;
      const s = kind === 2 ? this.ctx.createLinearGradient(...c) : this.ctx.createRadialGradient(c[0], c[1], Math.max(0, c[2]), c[3], c[4], Math.max(0, c[5])), N = 256;
      if (ext[0] !== true) s.addColorStop(0, '#0000');
      let before = null, held = null;
      for (let i = 0; i <= N; i++) { const q = css(color([dom[0] + i / N * (dom[1] - dom[0])])); if (q !== before || i === N) { if (held) s.addColorStop(held[0], held[1]); s.addColorStop(i / N, q); held = null; } else held = [i / N, q]; before = q; }
      if (ext[1] !== true) s.addColorStop(1, '#0000');
      return { style: s, m, ...more };
    }
    // The others are worked out dot by dot, for the part that can be seen.
    const a = this.area(run.g);
    if (!a) return { none: true };
    const x0 = Math.floor(a[0]), y0 = Math.floor(a[1]), w = Math.ceil(a[2]) - x0, h = Math.ceil(a[3]) - y0, px = new Uint8ClampedArray(w * h * 4);
    if (kind === 1) {
      const dom = d.numbers('Domain', 4) || [0, 1, 0, 1], inv = back(mul(m, d.numbers('Matrix', 6) || Pdf.ONE));
      if (!inv || !f) return null;
      const step = w * h > 4e5 ? 2 : 1;
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const [u, v] = put(inv, x + x0 + 0.5, y + y0 + 0.5); if (u < dom[0] || u > dom[1] || v < dom[2] || v > dom[3]) continue; const c = color([u, v]); for (let j = y; j < Math.min(h, y + step); j++) for (let i = x; i < Math.min(w, x + step); i++) dot(px, (j * w + i) * 4, c); }
    } else if (kind >= 4 && kind <= 7 && x instanceof Stream) mesh(x, d, kind, m, f, space, color, px, x0, y0, w, h, run); else return null;
    const t = canvas(w, h), q = context(t);
    q.putImageData(new ImageData(px, w, h), 0, 0);
    return { style: this.ctx.createPattern(t, 'no-repeat'), x: x0, y: y0, ...more };
  }
}
const dot = (px, o, c) => { px[o] = c >> 16; px[o + 1] = c >> 8 & 255; px[o + 2] = c & 255; px[o + 3] = 255; };
function masked(t, k, x, y) { t.setTransform(1, 0, 0, 1, 0, 0); t.globalAlpha = 1; t.globalCompositeOperation = 'destination-in'; t.drawImage(k.canvas, k.x - x, k.y - y); }

/** Nets of triangles and of curved patches. */
function mesh(s, d, kind, m, f, space, color, px, x0, y0, w, h, run) {
  const b = s.data(), bc = d.num('BitsPerCoordinate'), bk = d.num('BitsPerComponent'), bf = d.num('BitsPerFlag'), dec = d.list('Decode') || [], n = f ? 1 : space.n;
  if (!bc || !bk || dec.length < 4 + 2 * n) return;
  let at = 0;
  const all = b.length * 8, bits = (k) => { let v = 0; while (k > 0) { const free = 8 - (at & 7), take = Math.min(free, k); v = v * 2 ** take + ((b[at >> 3] || 0) >> free - take & (1 << take) - 1); at += take; k -= take; } return v; };
  const point = () => { const x = dec[0] + bits(bc) / (2 ** bc - 1) * (dec[1] - dec[0]), y = dec[2] + bits(bc) / (2 ** bc - 1) * (dec[3] - dec[2]); return put(m, x, y); };
  const shade = () => { const c = []; for (let i = 0; i < n; i++) c.push(dec[4 + 2 * i] + bits(bk) / (2 ** bk - 1) * (dec[5 + 2 * i] - dec[4 + 2 * i])); return c; };
  let left = 3e5;
  const rgb = f ? null : new Map();
  const tone = (c) => { if (f) return c; const k = c.join(); let v = rgb.get(k); if (!v) { const q = space.rgb(c); v = [q >> 16, q >> 8 & 255, q & 255]; if (rgb.size < 1e5) rgb.set(k, v); } return v; };
  const tri = (p, q, r, cp, cq, cr) => {
    if (--left < 0) return;
    if (!(left & 1023) && performance.now() > run.end) throw new Trouble('This page takes too long to draw, so only a part is shown.', 'heavy');
    const X = [p[0] - x0, q[0] - x0, r[0] - x0], Y = [p[1] - y0, q[1] - y0, r[1] - y0], det = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
    if (!det || !isFinite(det)) return;
    const a = Math.max(0, Math.floor(Math.min(...X) - 0.5)), z = Math.min(w - 1, Math.ceil(Math.max(...X))), t = Math.max(0, Math.floor(Math.min(...Y) - 0.5)), u = Math.min(h - 1, Math.ceil(Math.max(...Y)));
    const A = tone(cp), B = tone(cq), C = tone(cr);
    for (let y = t; y <= u; y++) for (let x = a; x <= z; x++) {
      const v = ((x + 0.5 - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (y + 0.5 - Y[0])) / det, k = ((X[1] - X[0]) * (y + 0.5 - Y[0]) - (x + 0.5 - X[0]) * (Y[1] - Y[0])) / det, o = 1 - v - k;
      if (v < -0.001 || k < -0.001 || o < -0.001) continue;
      const i = (y * w + x) * 4;
      if (f) dot(px, i, color([A[0] * o + B[0] * v + C[0] * k])); else { px[i] = A[0] * o + B[0] * v + C[0] * k; px[i + 1] = A[1] * o + B[1] * v + C[1] * k; px[i + 2] = A[2] * o + B[2] * v + C[2] * k; px[i + 3] = 255; }
    }
  };
  const align = () => { at = at + 7 & ~7; };
  if (kind === 4) {
    let v = [];
    while (at + bf + 2 * bc + n * bk <= all && left > 0) { const fl = bits(bf) & 3, p = point(), c = shade(); align(); if (fl === 0 || v.length < 3) { if (v.length >= 3) v = []; v.push([p, c]); if (v.length < 3) continue; } else v = fl === 1 ? [v[1], v[2], [p, c]] : [v[0], v[2], [p, c]]; tri(v[0][0], v[1][0], v[2][0], v[0][1], v[1][1], v[2][1]); }
    return;
  }
  if (kind === 5) {
    const row = Math.max(2, d.num('VerticesPerRow'));
    let above = null;
    while (at + 2 * bc + n * bk <= all && left > 0) { const cur = []; for (let i = 0; i < row && at + 2 * bc + n * bk <= all; i++) { cur.push([point(), shade()]); align(); } if (cur.length < row) break; if (above) for (let i = 0; i + 1 < row; i++) { const [a, b2, c, e] = [above[i], above[i + 1], cur[i], cur[i + 1]]; tri(a[0], b2[0], c[0], a[1], b2[1], c[1]); tri(b2[0], c[0], e[0], b2[1], c[1], e[1]); } above = cur; }
    return;
  }
  // Curved patches: twelve points around the edge, and four inside for the last kind.
  let P = null, C = null;
  while (at + bf + 8 * bc <= all && left > 0) {
    const fl = bits(bf) & 3, pts = [], cols = [], need = (kind === 6 ? 12 : 16) - (fl ? 4 : 0);
    if (fl && !P) break;
    for (let i = 0; i < need; i++) pts.push(point());
    for (let i = 0; i < (fl ? 2 : 4); i++) cols.push(shade());
    align();
    if (fl) { const e = [3 * fl, 3 * fl + 1, 3 * fl + 2, (3 * fl + 3) % 12].map((i) => P[i]); pts.unshift(...e); cols.unshift(C[fl], C[(fl + 1) % 4]); }
    P = pts; C = cols;
    const g = [[pts[0], pts[1], pts[2], pts[3]], [pts[11], null, null, pts[4]], [pts[10], null, null, pts[5]], [pts[9], pts[8], pts[7], pts[6]]];
    if (kind === 7) { g[1][1] = pts[12]; g[1][2] = pts[13]; g[2][2] = pts[14]; g[2][1] = pts[15]; } else {
      const mid = (a, b1, c, e, f1, g1, h1, i1) => [0, 1].map((k) => (-4 * a[k] + 6 * (b1[k] + c[k]) - 2 * (e[k] + f1[k]) + 3 * (g1[k] + h1[k]) - i1[k]) / 9);
      g[1][1] = mid(g[0][0], g[0][1], g[1][0], g[0][3], g[3][0], g[3][1], g[1][3], g[3][3]); g[1][2] = mid(g[0][3], g[0][2], g[1][3], g[0][0], g[3][3], g[3][2], g[1][0], g[3][0]);
      g[2][1] = mid(g[3][0], g[3][1], g[2][0], g[3][3], g[0][0], g[0][1], g[2][3], g[0][3]); g[2][2] = mid(g[3][3], g[3][2], g[2][3], g[3][0], g[0][3], g[0][2], g[2][0], g[0][0]);
    }
    const flat = g.flat(), size = Math.max(Math.max(...flat.map((q) => q[0])) - Math.min(...flat.map((q) => q[0])), Math.max(...flat.map((q) => q[1])) - Math.min(...flat.map((q) => q[1]))), N = clamp(Math.ceil(size / 8), 4, 24);
    const bez = (t) => [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3], net = [];
    for (let j = 0; j <= N; j++) { const v = bez(j / N), line = []; for (let i = 0; i <= N; i++) { const u = bez(i / N); let x = 0, y = 0; for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { const q = v[r] * u[c]; x += q * g[r][c][0]; y += q * g[r][c][1]; } const s1 = i / N, t1 = j / N; line.push([[x, y], cols[0].map((c, k) => (1 - t1) * ((1 - s1) * c + s1 * cols[1][k]) + t1 * ((1 - s1) * cols[3][k] + s1 * cols[2][k]))]); } net.push(line); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = net[j][i], q = net[j][i + 1], c = net[j + 1][i], e = net[j + 1][i + 1]; tri(a[0], q[0], c[0], a[1], q[1], c[1]); tri(q[0], c[0], e[0], q[1], c[1], e[1]); }
  }
}

/** From a page to dots: `k` dots for each point, turned as the page wants it. */
function place(frame, k, turn = 0) {
  const { box: [a, b, c, d] } = frame, t = (frame.turn + turn) % 360, s = k * frame.unit, w = (c - a) * s, h = (d - b) * s;
  if (t === 90) return { w: h, h: w, m: [0, s, s, 0, -b * s, -a * s] };
  if (t === 180) return { w, h, m: [-s, 0, 0, s, c * s, -b * s] };
  if (t === 270) return { w: h, h: w, m: [0, -s, -s, 0, d * s, c * s] };
  return { w, h, m: [s, 0, 0, -s, -a * s, d * s] };
}
Object.assign(Pdf, { Painter, trace, boxOf, place, scaleOf });
})();
