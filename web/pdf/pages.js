// Pages: moving, turning, deleting, cropping, numbering, and taking them from one file into another.
'use strict';

(() => {
const { Dict, Stream, Ref, N, string, words } = Pdf;
const DOWN = ['Resources', 'MediaBox', 'CropBox', 'Rotate'];

/** Makes the tree of pages one plain list, so that pages can be moved in it. Gives back the references. */
function flat(t) {
  const { doc } = t, top = t.part(t.rootRef, 'Pages'), list = doc.pages, root = doc.get(top), kids = root.get('Kids');
  const good = Array.isArray(kids) && kids.length === list.length && list.every((p, i) => p.ref && kids[i] instanceof Ref && kids[i].num === p.ref.num && p.dict.raw('Parent') instanceof Ref && p.dict.raw('Parent').num === top.num && DOWN.every((k) => p.dict.has(k) || !root.has(k)));
  if (good) return kids.slice();
  const refs = list.map((p) => { const d = p.dict.copy(); for (const k of DOWN) if (!d.has(k)) for (let i = p.up.length - 1; i >= 0; i--) if (p.up[i].has(k)) { d.set(k, p.up[i].raw(k)); break; } d.set('Parent', top); return p.ref ? t.set(p.ref, d) : t.add(d); });
  order(t, refs);
  return refs;
}
function order(t, refs) {
  const top = t.part(t.rootRef, 'Pages');
  t.edit(top, (d) => { d.map.set('Kids', refs); d.set('Count', refs.length); for (const k of DOWN) d.map.delete(k); d.set('Type', N('Pages')); });
}
/** The names of the pages, if they have some, such as iv. */
function labels(doc) {
  const root = doc.root.dict('PageLabels');
  if (!root) return null;
  const at = [], seen = new Set();
  const walk = (d, deep) => { if (!(d instanceof Dict) || seen.has(d) || deep > 20) return; seen.add(d); const l = d.get('Nums'); if (Array.isArray(l)) for (let i = 0; i + 1 < l.length; i += 2) { const k = doc.get(l[i]), v = doc.get(l[i + 1]); if (typeof k === 'number' && v instanceof Dict) at.push([k, v]); } for (const k of d.list('Kids') || []) walk(k, deep + 1); };
  walk(root, 0);
  if (!at.length) return null;
  at.sort((a, b) => a[0] - b[0]);
  const rome = (n) => { let s = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v && s.length < 50) { s += r; n -= v; } return s; }, abc = (n) => String.fromCharCode(97 + (n - 1) % 26).repeat(Math.min(20, 1 + Math.floor((n - 1) / 26)));
  const out = [];
  let k = -1;
  for (let i = 0; i < doc.pages.length; i++) { while (k + 1 < at.length && at[k + 1][0] <= i) k++; if (k < 0) { out.push(String(i + 1)); continue; } const [from, d] = at[k], n = d.num('St', 1) + i - from, s = d.name('S'); out.push(words(d.get('P')) + (s === 'D' ? n : s === 'r' ? rome(n) : s === 'R' ? rome(n).toUpperCase() : s === 'a' ? abc(n) : s === 'A' ? abc(n).toUpperCase() : '')); }
  return out;
}
/** Another order. `to` has the old places of the pages, and null where a new one comes, whose references are in `fresh`. */
function arrange(t, to, fresh = []) {
  for (const r of fresh || []) t.edit(r, (d) => d.set('ALDL_Id', Pdf.newId())); // so that merging knows a new page again
  const { doc } = t, was = flat(t), names = labels(doc); let k = 0;
  const refs = to.map((i) => (i === null ? fresh[k++] : was[i]));
  if (!refs.length) throw new Pdf.Trouble('A PDF needs at least one page.');
  if (names) t.root((d) => d.set('PageLabels', t.dict([['Nums', to.flatMap((i, n) => [n, t.dict([['P', string(i === null ? '' : names[i])]])])]])));
  order(t, refs);
  const keep = new Set(refs.map((r) => r.num)), gone = was.filter((r) => !keep.has(r.num));
  if (gone.length) loseFields(t, gone);
  return refs;
}
/** Fields that only were on pages that are gone don't stay behind. */
function loseFields(t, pages) {
  const { doc } = t, form = doc.root.raw('AcroForm'); if (!form || !doc.root.dict('AcroForm')) return;
  const dead = new Set(); for (const p of pages) for (const r of doc.get(p).get('Annots') || []) if (r instanceof Ref && doc.get(r) instanceof Dict && doc.get(r).name('Subtype') === 'Widget') dead.add(r.num);
  if (!dead.size) return;
  const alive = (r, deep) => { if (!(r instanceof Ref) || deep > 30) return true; if (dead.has(r.num)) return false; const d = doc.get(r), k = d instanceof Dict && d.get('Kids'); if (!Array.isArray(k) || !k.length) return true; const left = k.filter((q) => alive(q, deep + 1)); if (left.length === k.length) return true; if (!left.length) return false; t.edit(r, (q) => q.set('Kids', left)); return true; };
  const ref = t.part(t.rootRef, 'AcroForm'), l = doc.get(ref).get('Fields');
  if (Array.isArray(l)) t.edit(ref, (d) => d.map.set('Fields', l.filter((r) => alive(r, 0))));
}
function turnPages(t, list, by) { for (const i of list) { const p = t.doc.pages[i]; if (!p.ref) flat(t); const f = t.doc.frame(t.doc.pages[i]); t.edit(t.doc.pages[i].ref, (d) => d.set('Rotate', ((f.turn + by) % 360 + 360) % 360)); } }
/** What is seen of a page, in its own measure. Nothing cuts it back to the whole page. The rest stays in the file. */
function cropPages(t, list, box) { for (const i of list) { if (!t.doc.pages[i].ref) flat(t); const p = t.doc.pages[i], { media } = t.doc.frame(p), b = box && Pdf.meet(Pdf.upright(box), media); t.edit(p.ref, (d) => d.set('CropBox', b && b[2] - b[0] > 5 && b[3] - b[1] > 5 ? b.map((v) => +v.toFixed(2)) : media)); } }
function blankPage(t, like) { const f = like != null && t.doc.pages[like] ? t.doc.frame(t.doc.pages[like]) : { box: [0, 0, 595.28, 841.89], turn: 0 }, w = +(f.box[2] - f.box[0]).toFixed(2), h = +(f.box[3] - f.box[1]).toFixed(2); return t.add(t.dict([['Type', N('Page')], ['Parent', t.part(t.rootRef, 'Pages')], ['MediaBox', f.turn % 180 ? [0, 0, h, w] : [0, 0, w, h]], ['Resources', t.dict()]])); }

// ---- drawing on a page ------------------------------------------------------------------------------------------------------------

/** Lets something be added to one part of what a page can use, without touching what other pages use. */
function ownResources(t, page, part, f) {
  const p = t.doc.pages.find((q) => q.ref?.num === page.num), r = t.doc.get(p ? t.doc.inherited(p, 'Resources') : t.get(page).raw('Resources')), own = r instanceof Dict ? r.copy() : t.dict(), x = (own.dict(part) || t.dict()).copy();
  f(x); own.set(part, x); t.edit(page, (d) => d.set('Resources', own));
}
/** Draws on top. What was there is put between q and Q, so it can't leave anything behind. */
function drawOver(t, page, s) {
  const d = t.get(page), raw = d.raw('Contents'), v = t.get(raw), list = Array.isArray(v) ? v : raw === undefined ? [] : [raw];
  t.edit(page, (q) => q.set('Contents', [...(list.length ? [t.add(Pdf.stream(t.doc, [], 'q\n', false))] : []), ...list, t.add(Pdf.stream(t.doc, [], `${list.length ? '\nQ\n' : ''}${s}`))]));
}
/** Numbers on the pages. `place` is one of bottom or top, and left, center or right. */
function numberPages(t, list, { start = 1, place = 'bottom center', size = 10, of = false, before = '' } = {}) {
  const font = t.add(Pdf.plainFont(t.doc).dict), total = start + list.length - 1;
  list.forEach((i, k) => {
    if (!t.doc.pages[i].ref) flat(t);
    const p = t.doc.pages[i], f = t.doc.frame(p), { w, h, m } = Pdf.place(f, 1, 0), inv = Pdf.back(m), text = `${before}${start + k}${of ? ` of ${total}` : ''}`, said = Pdf.sayIn(Pdf.plainFont(t.doc), text) ?? String(start + k), [v, a] = place.split(' ');
    let wide = 0; for (let q = 0; q < said.length; q++) wide += Pdf.plainFont(t.doc).width(said.charCodeAt(q)) * size;
    const x = a === 'left' ? 36 : a === 'right' ? w - 36 - wide : (w - wide) / 2, y = v === 'top' ? 28 : h - 24;
    // It stands upright as the page is seen, also if that is turned.
    const o = Pdf.put(inv, x, y), e = Pdf.put(inv, x + 1, y), u = Pdf.put(inv, x, y - 1);
    let name = 'ALn';
    ownResources(t, p.ref, 'Font', (r) => { while (r.has(name)) name += 'a'; r.set(name, font); });
    drawOver(t, p.ref, `/Artifact <</Type/Pagination/Subtype/${v === 'top' ? 'Header' : 'Footer'}>> BDC\nq BT 0 g /${name} ${Pdf.F(size)} Tf ${Pdf.P(e[0] - o[0], e[1] - o[1], u[0] - o[0], u[1] - o[1], o[0], o[1])} Tm ${Pdf.write(said)} Tj ET Q\nEMC\n`);
  });
}

// ---- from one file into another ------------------------------------------------------------------------------------------------------

/** Copies pages and all they need. Gives back their new references. */
function bring(t, from, list) {
  const map = new Map(), todo = [], pages = new Set(from.pages.map((p) => p.ref?.num)), here = t.part(t.rootRef, 'Pages'), wanted = new Set(list.map((i) => from.pages[i]?.ref?.num));
  const go = (x, deep = 0) => {
    if (x instanceof Ref) {
      if (map.has(x.num)) return map.get(x.num);
      if (pages.has(x.num) && !wanted.has(x.num)) return null;
      const v = from.get(x);
      if (v === null || (v instanceof Dict && ['Page', 'Pages', 'Catalog'].includes(v.name('Type')) && !wanted.has(x.num))) return null;
      const r = t.add(null); map.set(x.num, r); todo.push([r, v]);
      return r;
    }
    if (deep > 100) return null;
    if (Array.isArray(x)) return x.map((v) => go(v, deep + 1));
    if (x instanceof Dict) { const d = t.dict(); for (const [k, v] of x.map) { if (k === 'StructParent' || k === 'StructParents') continue; d.set(k, k === 'NM' ? Pdf.newId() : go(v, deep + 1)); } return d; }
    if (x instanceof Stream) return new Stream(go(x.dict, deep + 1), x.body);
    return x;
  };
  const drain = () => { while (todo.length) { const [r, v] = todo.pop(); t.set(r, go(v)); } };
  const out = [], roots = [];
  for (const n of wanted) if (n !== undefined) map.set(n, t.add(null));
  for (const i of list) {
    const p = from.pages[i];
    if (!p) continue;
    const d = p.dict.copy();
    for (const k of DOWN) if (!d.has(k)) { const v = from.inherited(p, k); if (v != null) d.set(k, v); }
    for (const k of ['Parent', 'B', 'StructParents', 'PieceInfo', 'Tabs']) d.map.delete(k);
    const l = [];
    for (const r of Array.isArray(p.dict.get('Annots')) ? p.dict.get('Annots') : []) {
      let a = from.get(r);
      if (!(a instanceof Dict)) continue;
      if (a.name('Subtype') === 'Link') { const to = Pdf.target(from, a.raw('Dest') ?? a.raw('A')); if (to?.page !== undefined) { const q = from.pages[to.page].ref; if (!q || !wanted.has(q.num)) continue; a = a.copy().set('Dest', [q, N('XYZ'), to.x, to.y, null]); a.map.delete('A'); } }
      if (a.name('Subtype') === 'Widget') { let top = r, q = a; for (let n = 0; n < 40 && q.raw('Parent') instanceof Ref && q.dict('Parent'); n++) { top = q.raw('Parent'); q = q.dict('Parent'); } roots.push(top); }
      if (r instanceof Ref) { if (!map.has(r.num)) { const n = t.add(null); map.set(r.num, n); todo.push([n, a]); } l.push(map.get(r.num)); } else l.push(go(a));
    }
    d.map.delete('Annots');
    let ref = p.ref && map.get(p.ref.num); if (!ref || out.some((o) => o.num === ref.num)) ref = t.add(null); // the same page twice
    const c = go(d); c.set('Parent', here); if (l.length) c.set('Annots', l);
    t.set(ref, c); out.push(ref);
    drain();
  }
  for (const r of out) for (const a of t.get(r).get('Annots') || []) if (a instanceof Ref && t.get(a) instanceof Dict && !t.get(a).raw('P')) t.edit(a, (x) => x.set('P', r));
  fieldsOver(t, from, roots, map, go, drain);
  layersOver(t, from, map);
  return out;
}
function fieldsOver(t, from, roots, map, go, drain) {
  const seen = new Set(), add = [];
  for (const r of roots) if (r instanceof Ref && !seen.has(r.num)) { seen.add(r.num); const n = go(r); if (n) add.push(n); }
  drain();
  if (!add.length) return;
  const { doc } = t, form = t.part(t.rootRef, 'AcroForm'), was = from.root.dict('AcroForm'), mine = doc.get(form), names = new Set((mine.list('Fields') || []).map((d) => (d instanceof Dict ? words(d.get('T')) : '')));
  // Places of the field on pages that stayed where they were.
  const prune = (r, deep) => { const d = doc.get(r), k = d instanceof Dict && d.get('Kids'); if (deep > 30 || !Array.isArray(k)) return; const left = k.filter((q) => { const w = doc.get(q); return w instanceof Dict && !(w.name('Subtype') === 'Widget' && !w.raw('P')); }); t.edit(r, (x) => x.set('Kids', left)); for (const q of left) prune(q, deep + 1); };
  for (const r of add) { prune(r, 0); const d = doc.get(r); let n = words(d.get('T')); if (names.has(n)) { let k = 2; while (names.has(`${n}_${k}`)) k++; n = `${n}_${k}`; t.edit(r, (x) => x.set('T', string(n))); } names.add(n); }
  const fonts = was?.dict('DR')?.dict('Font'), copied = fonts && go(fonts); drain();
  t.edit(form, (d) => { d.set('Fields', [...(d.get('Fields') || []), ...add]); if (!d.has('DA') && typeof was?.get('DA') === 'string') d.set('DA', was.get('DA')); if (copied) { const dr = (d.dict('DR') || t.dict()).copy(), f = (dr.dict('Font') || t.dict()).copy(); for (const [k, v] of copied.map) if (!f.has(k)) f.set(k, v); dr.set('Font', f); d.set('DR', dr); } });
}
/** Layers that are switched off there stay switched off here. */
function layersOver(t, from, map) {
  const p = from.root.dict('OCProperties'); if (!p) return;
  const all = (p.get('OCGs') || []).filter((r) => r instanceof Ref && map.has(r.num)), hid = new Set(); if (!all.length) return;
  for (const r of all) if (!Pdf.shown(from, r)) hid.add(r.num);
  const ref = t.part(t.rootRef, 'OCProperties', () => t.dict([['OCGs', []], ['D', t.dict()]]));
  t.edit(ref, (d) => { d.map.set('OCGs', [...(d.get('OCGs') || []), ...all.map((r) => map.get(r.num))]); const o = (d.dict('D') || t.dict()).copy(); o.set('OFF', [...(o.get('OFF') || []), ...all.filter((r) => hid.has(r.num)).map((r) => map.get(r.num))]); d.set('D', o); });
}
/** A new file with only these pages. */
function pick(from, list) {
  const b = new Pdf.Book(Pdf.blank());
  b.do('', (t) => { const refs = bring(t, from, list); arrange(t, refs.map(() => null), refs); });
  return Pdf.clean(b.doc);
}
/** One page as large as the picture on it, or on paper if that is given. */
function picturePage(t, p, paper) {
  const px = Math.max(p.w, p.h), k = px > 3000 ? 72 / 300 : px > 1400 ? 72 / 200 : 72 / 110; // about what it was scanned or photographed for
  let w = p.w * k, h = p.h * k, W = w, H = h, x = 0, y = 0;
  if (paper) { [W, H] = p.w > p.h ? [paper[1], paper[0]] : paper; const m = 28, s = Math.min((W - 2 * m) / p.w, (H - 2 * m) / p.h); w = p.w * s; h = p.h * s; x = (W - w) / 2; y = (H - h) / 2; }
  const im = Pdf.putPicture(t, p);
  return t.add(t.dict([['Type', N('Page')], ['Parent', t.part(t.rootRef, 'Pages')], ['MediaBox', [0, 0, +W.toFixed(2), +H.toFixed(2)]], ['Resources', t.dict([['XObject', t.dict([['P', im]])]])], ['Contents', t.add(Pdf.stream(t.doc, [], `q ${Pdf.P(w, 0, 0, h, x, y)} cm /P Do Q`, false))]]));
}
Object.assign(Pdf, { orderPages: order, flatPages: flat, arrange, labels, turnPages, cropPages, blankPage, ownResources, drawOver, numberPages, bring, pickPages: pick, picturePage });
})();
