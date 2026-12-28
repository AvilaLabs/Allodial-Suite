// The fields of a form: finding them, and writing what somebody fills in so that other programs show it too.
'use strict';

(() => {
const { Dict, Stream, Ref, Name, N, words, string, above } = Pdf;

/** Every field as { ref, name, tip, kind, value, spots }. A spot is one place on a page. Kinds are text, choice, list, tick, radio,
 *  push and sign. */
function fields(doc) {
  if (doc.formList?.at === doc.list && doc.formList) return doc.formList.out;
  const pages = doc.pages, where = new Map(), byRef = new Map();
  pages.forEach((p, i) => { const l = p.dict.list('Annots'), raw = p.dict.get('Annots'); l?.forEach((d, k) => { if (d instanceof Dict && d.name('Subtype') === 'Widget' && raw[k] instanceof Ref) where.set(raw[k].num, i); }); if (p.ref) byRef.set(p.ref.num, i); });
  const groups = new Map();
  for (const [num, page] of where) {
    const d = doc.get(new Ref(num));
    // The field is the lowest one with a name. What has none is only a place where it is shown.
    let f = d, ref = new Ref(num), names = [];
    if (!d.has('T')) { const up = d.raw('Parent'); if (up instanceof Ref && doc.get(up) instanceof Dict) { ref = up; f = doc.get(up); } }
    for (let q = f, i = 0; q && i < 40; q = q.dict('Parent'), i++) if (q.has('T')) names.unshift(words(q.get('T')));
    if (!groups.has(ref.num)) groups.set(ref.num, { ref, d: f, name: names.join('.'), spots: [] });
    groups.get(ref.num).spots.push({ ref: new Ref(num), d, page });
  }
  const out = [];
  for (const g of groups.values()) {
    const { d } = g, ft = Pdf.nameOf(above(d, 'FT')), ff = above(d, 'Ff') | 0, v = above(d, 'V');
    const f = { ...g, flags: ff, fixed: !!(ff & 1), must: !!(ff & 2), tip: words(d.get('TU')) || words(g.spots[0].d.get('TU')), auto: hasScript(g) };
    if (ft === 'Tx') Object.assign(f, { kind: 'text', value: v instanceof Stream ? words(Pdf.raw(v.data())) : words(v), many: !!(ff & 1 << 12), secret: !!(ff & 1 << 13), most: above(d, 'MaxLen') > 0 ? above(d, 'MaxLen') : 0, comb: !!(ff & 1 << 24) });
    else if (ft === 'Ch') { const o = (above(d, 'Opt') || []), opts = (Array.isArray(o) ? o : []).map((x) => { x = doc.get(x); return Array.isArray(x) ? [words(doc.get(x[0])), words(doc.get(x[1]))] : [words(x), words(x)]; }); Object.assign(f, { kind: ff & 1 << 17 ? 'choice' : 'list', options: opts, free: !!(ff & 1 << 18), several: !!(ff & 1 << 21), value: (Array.isArray(v) ? v.map((x) => words(doc.get(x))) : v == null ? [] : [words(v)]) }); } else if (ft === 'Btn') {
      f.kind = ff & 1 << 16 ? 'push' : ff & 1 << 15 ? 'radio' : 'tick';
      for (const s of f.spots) { const n = s.d.dict('AP')?.get('N'); s.on = n instanceof Dict ? n.keys().find((k) => k !== 'Off') : null; s.on ||= 'Yes'; }
      f.value = Pdf.nameOf(v) || (typeof v === 'string' ? v : f.spots.map((s) => s.d.name('AS')).find((x) => x && x !== 'Off')) || 'Off';
      f.exported = (above(d, 'Opt') || []);
    } else if (ft === 'Sig') Object.assign(f, { kind: 'sign', signed: d.dict('V') !== null }); else continue;
    out.push(f);
  }
  doc.formList = { at: doc.list, out };
  return out;
}
const hasScript = (g) => { for (const d of [g.d, ...g.spots.map((s) => s.d)]) if (d.dict('AA')?.has('C')) return true; return false; };

/** Writes a value into a field and into everything that shows it. */
function setField(t, f, value) {
  const { doc } = t;
  const form = t.part(t.rootRef, 'AcroForm'); if (!(t.get(form) instanceof Dict)) throw new Pdf.Trouble('The form of this file is damaged.');
  // The same form can be in the file a second time as XFA, which would go on showing the old values.
  if (t.get(form).has('XFA')) t.edit(form, (d) => d.set('XFA', null));
  const same = (spot) => spot.ref.num === f.ref.num, add = (x) => t.add(x);
  const look = (spot, ap) => t.edit(spot.ref, (d) => { const a = (d.dict('AP') || t.dict()).copy(); a.map.delete('D'); a.map.delete('R'); a.set('N', t.add(ap)); d.set('AP', a); });
  if (f.kind === 'text') {
    value = String(value).replace(/\r\n?/g, '\n'); if (f.most) value = [...value].slice(0, f.most).join('');
    t.edit(f.ref, (d) => { d.map.set('V', string(value)); d.map.delete('RV'); });
    for (const s of f.spots) look(s, Pdf.fieldLook(t.get(s.ref), doc, add, { value }));
  } else if (f.kind === 'choice' || f.kind === 'list') {
    const l = [].concat(value), at = l.map((v) => f.options.findIndex((o) => o[0] === v)).filter((i) => i >= 0).sort((a, b) => a - b);
    t.edit(f.ref, (d) => { d.map.set('V', l.length > 1 ? l.map(string) : l.length ? string(l[0]) : ''); if (at.length && f.kind === 'list') d.set('I', at); else d.map.delete('I'); });
    for (const s of f.spots) { const d = t.get(s.ref); look(s, f.kind === 'choice' ? Pdf.fieldLook(d, doc, add, { value: at.length ? f.options[at[0]][1] : l[0] || '' }) : Pdf.fieldLook(d, doc, add, { opts: f.options.map((o) => o[1]), on: at, from: above(d, 'TI') | 0 })); }
  } else if (f.kind === 'tick' || f.kind === 'radio') {
    const v = value || 'Off';
    t.edit(f.ref, (d) => d.set('V', N(v)));
    for (const s of f.spots) t.edit(s.ref, (d) => {
      const n = d.dict('AP')?.get('N');
      // Some have only one drawing, or none, and then there is nothing to choose from.
      if (!(n instanceof Dict)) { const a = (d.dict('AP') || t.dict()).copy(); a.set('N', t.dict([[s.on, t.add(Pdf.buttonLook(d, doc, true, f.kind === 'radio'))], ['Off', t.add(Pdf.buttonLook(d, doc, false, f.kind === 'radio'))]])); a.map.delete('D'); d.set('AP', a); }
      d.set('AS', N(s.on === v ? v : 'Off'));
      if (same(s)) d.set('V', N(v));
    });
  }
  // Fields with the same name are one field, also if the file has them twice.
  if (!f.twin) for (const o of fields(doc)) if (o.name && o.name === f.name && o.kind === f.kind && o.ref.num !== f.ref.num) setField(t, { ...o, twin: true }, value);
}
/** What it would be if somebody pressed "start again". */
function emptyField(f) { const v = above(f.d, 'DV'); if (f.kind === 'text') return words(v); if (f.kind === 'choice' || f.kind === 'list') return Array.isArray(v) ? v.map(words) : v == null ? [] : [words(v)]; return Pdf.nameOf(v) || 'Off'; }
/** A form of which the page is only made by a program that knows XFA. */
function onlyXfa(doc) { const f = doc.root.dict('AcroForm'); return !!f?.has('XFA') && !(f.list('Fields')?.length) && doc.pages.length <= 1; }

/** Makes the fields a part of the page, so nobody can change them any more. */
function fix(t) {
  const { doc } = t, F = Pdf.F;
  doc.pages.forEach((p, i) => {
    if (!p.ref) return;
    const raw = p.dict.get('Annots'), keep = [], put = [];
    if (!Array.isArray(raw)) return;
    for (const r of raw) { const d = doc.get(r); if (!(d instanceof Dict) || d.name('Subtype') !== 'Widget' || Pdf.nameOf(above(d, 'FT')) === 'Sig') { keep.push(r); continue; } const s = Pdf.appearance(d) || Pdf.makeUp(d, doc, (x) => t.add(x)); if (s && !(d.num('F') & 2)) put.push([d, s]); }
    if (keep.length === raw.length) return;
    const names = [];
    Pdf.ownResources(t, p.ref, 'XObject', (x) => put.forEach(([, s], k) => { let n = `Fd${k}`; while (x.has(n)) n += 'a'; names.push(n); x.set(n, t.add(s.dict.has('Subtype') ? s : new Stream(s.dict.copy().set('Subtype', N('Form')).set('Type', N('XObject')), s.body))); }));
    const draw = put.map(([d, s], k) => { const r = Pdf.upright(d.numbers('Rect', 4)), box = s.dict.numbers('BBox', 4) || [0, 0, 1, 1], a = Pdf.around(s.dict.numbers('Matrix', 6) || Pdf.ONE, Pdf.upright(box)), sx = (r[2] - r[0]) / (a[2] - a[0] || 1), sy = (r[3] - r[1]) / (a[3] - a[1] || 1); return `q ${F(sx)} 0 0 ${F(sy)} ${F(r[0] - a[0] * sx)} ${F(r[1] - a[1] * sy)} cm /${names[k]} Do Q\n`; }).join('');
    Pdf.drawOver(t, p.ref, draw);
    t.edit(p.ref, (d) => d.map.set('Annots', keep));
  });
  t.root((d) => d.map.delete('AcroForm'));
}
Object.assign(Pdf, { fields, setField, emptyField, onlyXfa, fixFields: fix });
})();
