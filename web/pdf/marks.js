// Marks on a page: highlights, lines, notes, text, shapes, drawings and pictures. They are what the standard calls annotations, so other
// programs show them and can change them.
'use strict';

(() => {
const { Dict, Stream, Ref, N, words, string, upright } = Pdf;
const KINDS = { Highlight: 'highlight', Underline: 'underline', StrikeOut: 'strike', Squiggly: 'underline', Text: 'note', FreeText: 'text', Square: 'box', Circle: 'oval', Line: 'line', PolyLine: 'line', Polygon: 'box', Ink: 'draw', Stamp: 'picture', Caret: 'note', FileAttachment: 'file' };
const TITLES = { highlight: 'Highlight', underline: 'Underline', strike: 'Strikethrough', note: 'Note', text: 'Text', box: 'Rectangle', oval: 'Oval', line: 'Line', arrow: 'Arrow', draw: 'Drawing', picture: 'Picture', tick: 'Tick', cross: 'Cross', dot: 'Dot', file: 'Attached file' };

const annots = (doc, page) => { const l = page.dict.get('Annots'); return Array.isArray(l) ? l : []; };
/** The marks of a page, in the order in which they lie on each other. */
function marksOf(doc, n) {
  const page = doc.pages[n], out = [], replies = [];
  if (!page) return out;
  for (const r of annots(doc, page).slice(0, 20000)) {
    const d = doc.get(r), sub = d instanceof Dict ? d.name('Subtype') : null, rect = sub && d.numbers('Rect', 4);
    if (!KINDS[sub] || !rect || !(r instanceof Ref)) continue;
    let kind = KINDS[sub];
    if (sub === 'Line' && (d.list('LE') || []).some((e) => /Arrow/.test(Pdf.nameOf(e) || ''))) kind = 'arrow';
    const own = /^AL(tick|cross|dot)$/.exec(d.name('Name') || ''); if (sub === 'Stamp' && own) kind = own[1];
    const m = { ref: r, num: r.num, page: n, kind, sub, d, rect: upright(rect), text: words(d.get('Contents')), by: words(d.get('T')), when: Pdf.dateOf(d.get('M') ?? d.get('CreationDate')), color: d.list('C'), fixed: !!(d.num('F') & (64 | 128)), hidden: !!(d.num('F') & 2), state: words(d.get('State')) };
    const to = d.raw('IRT');
    if (to instanceof Ref && d.name('RT') !== 'Group') replies.push([to.num, m]); else out.push(m);
  }
  const by = new Map(out.map((m) => [m.num, m])), all = new Map(replies.map(([, m]) => [m.num, m]));
  const up = new Map(replies.map(([to, m]) => [m.num, to]));
  for (const [to, m] of replies) { let k = to; for (let i = 0; i < 50 && all.has(k); i++) k = up.get(k); const o = by.get(k); if (!o) continue; if (m.state) o.done = m.state === 'Completed' || m.state === 'Accepted'; else (o.replies ||= []).push(m); }
  return out;
}
/** Puts an annotation on a page. */
function place(t, pageRef, d) {
  d.set('P', pageRef);
  const r = t.add(d), p = t.get(pageRef), raw = p.raw('Annots'), l = t.get(raw);
  if (raw instanceof Ref && Array.isArray(l)) t.set(raw, [...l, r]); else t.edit(pageRef, (q) => q.set('Annots', [...(Array.isArray(l) ? l : []), r]));
  return r;
}
function look(t, r) { const d = t.get(r), ap = Pdf.markLook(d, t.doc, (x) => t.add(x)); if (ap) t.edit(r, (q) => q.set('AP', t.dict([['N', t.add(ap)]]))); }
const around = (pts, more = 0) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i + 1 < pts.length; i += 2) { a = Math.min(a, pts[i]); c = Math.max(c, pts[i]); b = Math.min(b, pts[i + 1]); d = Math.max(d, pts[i + 1]); } return [a - more, b - more, c + more, d + more].map((v) => +v.toFixed(3)); };
const three = (l) => l.map((v) => +v.toFixed(3));
const da = (size, color) => `/Helv ${Pdf.F(size)} Tf ${Pdf.P(...color)} ${color.length === 1 ? 'g' : 'rg'}`;

/** A new mark. `m` is { kind, color, by, text } and what its kind needs: quads, rect, points, lines, width, size, fill, picture. */
function addMark(t, pageRef, m) {
  const e = [['Type', N('Annot')], ['F', 4], ['NM', Pdf.newId()], ['CreationDate', Pdf.date()], ['M', Pdf.date()]], color = m.color && three(m.color), w = m.width ?? 1.5;
  if (m.by) e.push(['T', string(m.by)]);
  if (m.text) e.push(['Contents', string(m.text)]);
  const more = (sub, rect, ...l) => { e.unshift(['Subtype', N(sub)], ['Rect', rect]); e.push(...l); if (color && sub !== 'FreeText') e.push(['C', color]); }, line = ['BS', t.dict([['W', w], ...(m.dash ? [['S', N('D')], ['D', [3 * w, 2 * w]]] : [])])];
  if (m.opacity < 1) e.push(['CA', m.opacity]);
  if (m.kind === 'highlight' || m.kind === 'underline' || m.kind === 'strike') { const q = m.quads.flat(); more({ highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut' }[m.kind], around(q, 1), ['QuadPoints', three(q)]); } else if (m.kind === 'box' || m.kind === 'oval') more(m.kind === 'box' ? 'Square' : 'Circle', three(upright(m.rect)), line, ...(m.fill ? [['IC', three(m.fill)]] : []));
  else if (m.kind === 'line' || m.kind === 'arrow') more('Line', around(m.points, Math.max(8, 5 * w)), ['L', three(m.points)], line, ...(m.kind === 'arrow' ? [['LE', [N('None'), N('ClosedArrow')]]] : []));
  else if (m.kind === 'draw') more('Ink', around(m.lines.flat(), w), ['InkList', m.lines.map(three)], line);
  else if (m.kind === 'text') { more('FreeText', three(upright(m.rect)), ['DA', da(m.size || 12, color || [0])], ['Q', m.align || 0]); if (m.fill) e.push(['C', three(m.fill)]); } else if (m.kind === 'note') more('Text', three(upright(m.rect)), ['Name', N('Comment')]);
  else if (['tick', 'cross', 'dot'].includes(m.kind)) more('Stamp', three(upright(m.rect)), ['Name', N(`AL${m.kind}`)]);
  else if (m.kind === 'picture') more('Stamp', three(upright(m.rect)), ['Name', N('ALpicture')]);
  const r = place(t, pageRef, t.dict(e));
  if (m.kind === 'picture') { const im = Pdf.putPicture(t, m.picture), [x0, y0, x1, y1] = upright(m.rect), wd = x1 - x0, h = y1 - y0; t.edit(r, (d) => d.set('AP', t.dict([['N', t.add(Pdf.stream(t.doc, [['Type', N('XObject')], ['Subtype', N('Form')], ['BBox', [0, 0, wd, h]], ['Resources', t.dict([['XObject', t.dict([['P', im]])]])]], `q ${Pdf.P(wd, 0, 0, h, 0, 0)} cm /P Do Q`))]]))); } else look(t, r);
  return r;
}
/** A picture as an object of the file: { jpeg, w, h, n } or { rgb, alpha, w, h }. */
function putPicture(t, p) {
  const base = [['Type', N('XObject')], ['Subtype', N('Image')], ['Width', p.w], ['Height', p.h], ['BitsPerComponent', 8]];
  if (p.jpeg) return t.add(Pdf.stream(t.doc, [...base, ['ColorSpace', N(p.n === 1 ? 'DeviceGray' : p.n === 4 ? 'DeviceCMYK' : 'DeviceRGB')], ['Filter', N('DCTDecode')], ...(p.n === 4 ? [['Decode', [1, 0, 1, 0, 1, 0, 1, 0]]] : [])], p.jpeg, false));
  const e = [...base, ['ColorSpace', N(p.n === 1 ? 'DeviceGray' : 'DeviceRGB')]];
  if (p.alpha) e.push(['SMask', t.add(Pdf.stream(t.doc, [...base, ['ColorSpace', N('DeviceGray')]], p.alpha))]);
  return t.add(Pdf.stream(t.doc, e, p.rgb));
}
/** Other colour, width, text or size. */
function changeMark(t, r, c) {
  t.edit(r, (d) => {
    d.set('M', Pdf.date());
    const free = d.name('Subtype') === 'FreeText';
    if (c.text !== undefined) { d.set('Contents', string(c.text)); d.map.delete('RC'); d.map.delete('DS'); }
    if (c.color && !free) d.set('C', three(c.color));
    if (free && (c.color || c.size)) { const s = Pdf.textStyle(d.get('DA')); d.set('DA', da(c.size || s.size || 12, c.color ? three(c.color) : s.color)); d.map.delete('RC'); d.map.delete('DS'); }
    if (c.width) d.set('BS', (d.dict('BS') || t.dict()).copy().set('W', c.width));
    if (c.fill !== undefined) d.set(free ? 'C' : 'IC', c.fill && three(c.fill));
    if (c.opacity !== undefined) d.set('CA', c.opacity);
    if (c.rect) d.set('Rect', three(upright(c.rect)));
  });
  const d = t.get(r), sub = d.name('Subtype');
  if (c.width || c.rect) { const w = d.dict('BS')?.num('W', 1) || 1, l = sub === 'Ink' ? (d.list('InkList') || []).flat() : sub === 'Line' ? d.list('L') : null; if (l?.every((v) => typeof v === 'number')) t.edit(r, (q) => q.set('Rect', around(l, sub === 'Ink' ? w : Math.max(8, 5 * w)))); }
  // A picture keeps its drawing, which is fitted into the new box by itself.
  if (!(sub === 'Stamp' && !/^AL(tick|cross|dot)$/.test(d.name('Name') || '')) && !(c.text !== undefined && Object.keys(c).length === 1 && !free(d))) look(t, r);
}
const free = (d) => d.name('Subtype') === 'FreeText';
/** Into another box. Everything that has points goes along. */
function moveMark(t, r, to) {
  const d = t.get(r), a = upright(d.numbers('Rect', 4)), b = upright(to), sx = (b[2] - b[0]) / (a[2] - a[0] || 1), sy = (b[3] - b[1]) / (a[3] - a[1] || 1), go = (l) => l.map((v, i) => +(i % 2 ? b[1] + (v - a[1]) * sy : b[0] + (v - a[0]) * sx).toFixed(3));
  t.edit(r, (q) => {
    q.set('Rect', three(b)).set('M', Pdf.date());
    for (const k of ['QuadPoints', 'L', 'Vertices', 'CL']) { const l = q.list(k); if (l?.every((v) => typeof v === 'number')) q.set(k, go(l)); }
    const ink = q.list('InkList'); if (ink) q.set('InkList', ink.map((l) => go((Array.isArray(l) ? l : []).map((v) => t.get(v)).filter((v) => typeof v === 'number'))));
  });
  const still = Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6;
  if (!still || !d.dict('AP')) if (d.name('Subtype') !== 'Stamp' || /^AL(tick|cross|dot)$/.test(d.name('Name') || '')) look(t, r);
}
/** Takes marks away, with the answers to them. */
function dropMarks(t, pageRef, nums) {
  const gone = new Set(nums), p = t.get(pageRef), raw = p.raw('Annots'), l = t.get(raw);
  if (!Array.isArray(l)) return;
  for (let more = true; more; ) { more = false; for (const r of l) { if (!(r instanceof Ref) || gone.has(r.num)) continue; const d = t.get(r), to = d instanceof Dict && (d.raw('IRT') || (d.name('Subtype') === 'Popup' && d.raw('Parent'))); if (to instanceof Ref && gone.has(to.num)) { gone.add(r.num); more = true; } } }
  const keep = l.filter((r) => !(r instanceof Ref && gone.has(r.num)));
  if (raw instanceof Ref) t.set(raw, keep); else t.edit(pageRef, (q) => q.set('Annots', keep));
  for (const n of gone) t.set(n, null);
}
/** An answer to a mark, or a note that it is done. */
function reply(t, pageRef, to, { text, by, done }) {
  const d = t.get(to), e = [['Type', N('Annot')], ['Subtype', N('Text')], ['Rect', upright(d.numbers('Rect', 4))], ['F', done === undefined ? 28 : 30], ['NM', Pdf.newId()], ['CreationDate', Pdf.date()], ['M', Pdf.date()], ['IRT', to]];
  if (by) e.push(['T', string(by)]);
  if (done === undefined) e.push(['Contents', string(text)]); else e.push(['StateModel', string('Review')], ['State', string(done ? 'Completed' : 'None')], ['Contents', string(done ? 'Done' : 'Open again')]);
  const r = place(t, pageRef, t.dict(e));
  if (done === undefined) t.edit(r, (q) => q.set('AP', t.dict([['N', t.add(Pdf.stream(t.doc, [['Type', N('XObject')], ['Subtype', N('Form')], ['BBox', [0, 0, 1, 1]]], ''))]])));
  return r;
}

// ---- links ------------------------------------------------------------------------------------------------------------------------------

/** Where something leads: { page, x, y, zoom } or { url } or null. */
function target(doc, x, deep = 0) {
  x = doc.get(x);
  if (deep > 5 || x == null) return null;
  if (typeof x === 'string' || x instanceof Pdf.Name) return target(doc, named(doc, typeof x === 'string' ? x : x.name), deep + 1);
  if (x instanceof Dict) {
    if (x.has('D') && !x.has('S')) return target(doc, x.raw('D'), deep + 1);
    const s = x.name('S');
    if (s === 'GoTo') return target(doc, x.raw('D'), deep + 1);
    if (s === 'URI') { const u = words(x.get('URI')).trim(); return /^(https?|mailto):/i.test(u) ? { url: u } : /^www\.[\w-]+\./i.test(u) ? { url: `https://${u}` } : { refused: true }; }
    if (s === 'Named') { const n = doc.pages.length; return { NextPage: { step: 1 }, PrevPage: { step: -1 }, FirstPage: { page: 0 }, LastPage: { page: n - 1 } }[x.name('N')] || null; }
    return s ? { refused: true, script: s === 'JavaScript' } : null;
  }
  if (!Array.isArray(x)) return null;
  const p = x[0], i = p instanceof Ref ? doc.pages.findIndex((q) => q.ref?.num === p.num) : typeof p === 'number' ? p : -1;
  if (i < 0 || i >= doc.pages.length) return null;
  const how = Pdf.nameOf(x[1]), n = (k) => (typeof x[k] === 'number' ? x[k] : null);
  return { page: i, x: how === 'XYZ' ? n(2) : how === 'FitR' ? n(2) : null, y: how === 'XYZ' ? n(3) : how === 'FitH' || how === 'FitBH' ? n(2) : how === 'FitR' ? n(5) : null };
}
function named(doc, s) {
  const old = doc.root.dict('Dests')?.raw(s); if (old !== undefined) return old;
  let found = null, left = 20000; const seen = new Set();
  const walk = (d) => { if (!(d instanceof Dict) || found || seen.has(d) || left-- < 0) return; seen.add(d); const l = d.list('Limits'); if (l && typeof l[0] === 'string' && typeof l[1] === 'string' && l[0] <= l[1] && (s < l[0] || s > l[1])) return; const n = d.get('Names'); if (Array.isArray(n)) for (let i = 0; i + 1 < n.length; i += 2) if (doc.get(n[i]) === s) { found = n[i + 1]; return; } for (const k of d.list('Kids') || []) walk(k); };
  walk(doc.root.dict('Names')?.dict('Dests'));
  return found;
}
const linksOf = (doc, n) => { const p = doc.pages[n], out = []; for (const r of p ? annots(doc, p) : []) { const d = doc.get(r); if (!(d instanceof Dict) || d.name('Subtype') !== 'Link' || !d.numbers('Rect', 4)) continue; const to = target(doc, d.raw('Dest') ?? d.raw('A')); if (to) out.push({ rect: upright(d.numbers('Rect', 4)), to, text: words(d.get('Contents')) }); } return out; };
/** The table of contents: [{ title, to, bold, open, kids }]. */
function outline(doc) {
  const seen = new Set(); let left = 20000;
  const row = (d, deep) => { const out = []; for (; d && !seen.has(d) && left-- > 0; d = d.dict('Next')) { seen.add(d); out.push({ title: words(d.get('Title')).replace(/\s+/g, ' ').trim() || 'No title', to: target(doc, d.raw('Dest') ?? d.raw('A')), open: d.num('Count') > 0, kids: deep < 30 ? row(d.dict('First'), deep + 1) : [] }); } return out; };
  return row(doc.root.dict('Outlines')?.dict('First'), 0);
}
/** Files that hang on this one. */
function attached(doc) {
  const out = [], seen = new Set();
  const one = (d, name) => { if (!(d instanceof Dict)) return; const s = d.dict('EF') && doc.get(d.dict('EF').raw('F') ?? d.dict('EF').raw('UF')); if (s instanceof Stream && !seen.has(s)) { seen.add(s); out.push({ name: words(d.get('UF', 'F')) || name || 'file', stream: s }); } };
  const walk = (d, deep) => { if (!(d instanceof Dict) || deep > 20 || seen.has(d)) return; seen.add(d); const n = d.get('Names'); if (Array.isArray(n)) for (let i = 0; i + 1 < n.length; i += 2) one(doc.get(n[i + 1]), words(doc.get(n[i]))); for (const k of d.list('Kids') || []) walk(k, deep + 1); };
  walk(doc.root.dict('Names')?.dict('EmbeddedFiles'), 0);
  for (const f of doc.root.list('AF') || []) one(f);
  for (const p of doc.pages) for (const r of annots(doc, p)) { const d = doc.get(r); if (d instanceof Dict && d.name('Subtype') === 'FileAttachment') one(d.dict('FS')); }
  return out;
}
Object.assign(Pdf, { marksOf, addMark, changeMark, moveMark, dropMarks, reply, putPicture, placeMark: place, target, linksOf, outline, attached, MARK_TITLES: TITLES });
})();
