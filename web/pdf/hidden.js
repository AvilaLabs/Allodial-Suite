// What is in a file without being seen on its pages: finding it, and taking it out.
'use strict';

(() => {
const { Dict, Stream, Ref, Run, words } = Pdf;
const PLAIN = { Title: 'Title', Author: 'Author', Subject: 'Subject', Keywords: 'Keywords', Creator: 'Written with', Producer: 'Made into a PDF by', CreationDate: 'Made', ModDate: 'Changed' };

/** [{ kind, name, about, lines }], only for what there is. */
function* hidden(doc) {
  const out = [], info = doc.trailer.dict('Info'), meta = doc.root.get('Metadata'), lines = [];
  for (const [k, name] of Object.entries(PLAIN)) { const v = info?.get(k); if (typeof v !== 'string' || !words(v).trim()) continue; const d = /Date$/.test(k) && Pdf.dateOf(v); lines.push([name, d ? d.toLocaleString() : words(v)]); }
  for (const k of info?.keys() || []) if (!(k in PLAIN) && k !== 'Trapped' && typeof info.get(k) === 'string' && words(info.get(k)).trim()) lines.push([k, words(info.get(k))]);
  if (lines.length || meta instanceof Stream) out.push({ kind: 'details', name: 'Details about the file', about: 'Who wrote it, with which program, and when.', lines });
  const files = Pdf.attached(doc);
  if (files.length) out.push({ kind: 'files', name: 'Attached files', about: 'Whole files that travel inside of this one.', lines: files.map((f) => [f.name, '']) });
  const n = Pdf.scripts(doc), opens = doc.root.has('AA') || (doc.root.get('OpenAction') instanceof Dict && doc.root.dict('OpenAction').name('S') !== 'GoTo');
  if (n || opens) out.push({ kind: 'scripts', name: 'Scripts', about: `${n || 1} ${n === 1 || !n ? 'thing' : 'things'} that other programs would run. They don’t run here.`, lines: [] });
  let marks = 0; const by = new Set();
  doc.pages.forEach((_, i) => { for (const m of Pdf.marksOf(doc, i)) { marks += 1 + (m.replies?.length || 0); for (const x of [m, ...(m.replies || [])]) if (x.by) by.add(x.by); } });
  if (marks) out.push({ kind: 'marks', name: 'Comments and marks', about: `${marks} on the pages, with the names of those who made them.`, lines: [...by].map((b) => [b, '']) });
  const unseen = []; let letters = 0;
  for (let i = 0; i < doc.pages.length; i++) { const s = yield* ghost(doc, doc.pages[i]); if (s.replace(/\s/g, '').length) { unseen.push(i + 1); letters += s.length; } yield null; }
  if (letters) out.push({ kind: 'unseen', name: 'Text that isn’t seen', about: `On ${unseen.length === 1 ? `page ${unseen[0]}` : `${unseen.length} pages`}. On scanned pages this is what makes them searchable.`, lines: [] });
  if (doc.starts.length > 1 && earlier(doc)) out.push({ kind: 'earlier', name: 'Earlier states', about: 'The file still has parts from before it was changed.', lines: [] });
  let bits = 0; for (const p of doc.pages) if (p.dict.has('PieceInfo') || p.dict.has('Thumb')) bits++;
  if (bits || doc.root.has('PieceInfo')) out.push({ kind: 'bits', name: 'Notes of other programs', about: 'What a program left for itself, such as small pictures of the pages.', lines: [] });
  const cut = doc.pages.filter((p) => { const f = doc.frame(p); return f.media.some((v, i) => Math.abs(v - f.box[i]) > 3); }).length;
  if (cut) out.push({ kind: 'cropped', name: 'Cropped edges', about: `${cut} ${cut === 1 ? 'page is' : 'pages are'} larger than what is seen. This isn’t taken out here. To be sure, black out the edge before you crop.`, lines: [], only: true });
  const p = doc.root.dict('OCProperties')?.get('OCGs'); let off = 0; if (Array.isArray(p)) for (const r of p) if (r instanceof Ref && !Pdf.shown(doc, r)) off++;
  if (off) out.push({ kind: 'layers', name: 'Layers that are switched off', about: `${off} of them. They aren’t taken out here.`, lines: [], only: true });
  return out;
}
/** Files made for the web have two tables from the start. */
function earlier(doc) { return Pdf.find(doc.b, '%%EOF') >= 0 && Pdf.find(doc.b, 'startxref', Pdf.find(doc.b, 'startxref') + 9) >= 0 && !(doc.starts.length === 2 && Pdf.find(doc.b, '/Linearized', 0, Math.min(doc.b.length, 2048)) >= 0); }
function* ghost(doc, page) { let s = ''; const run = new Run(doc, { flat: true, glyphs(list, f, g) { if (g.mode === 3) for (const x of list) s += x.c.text; } }, { most: 5000 }); try { yield* run.page(page, Pdf.ONE); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; } return s; }

/** Takes these kinds out. Earlier states go by themselves, as the file is written anew. */
function* dropHidden(t, kinds) {
  const { doc } = t, k = new Set(kinds);
  if (k.has('details')) { t.editTrailer((d) => d.map.delete('Info')); t.root((d) => d.map.delete('Metadata')); for (const n of doc.numbers()) { const x = doc.get(new Ref(n)), d = x instanceof Stream ? x.dict : x; if (d instanceof Dict && d.has('Metadata')) { const c = d.copy(); c.map.delete('Metadata'); t.set(n, x instanceof Stream ? new Stream(c, x.body) : c); } } }
  if (k.has('files')) {
    t.root((d) => { d.map.delete('AF'); const n = d.dict('Names'); if (n?.has('EmbeddedFiles')) { const c = n.copy(); c.map.delete('EmbeddedFiles'); d.set('Names', c); } d.map.delete('Collection'); });
    for (const p of doc.pages) if (p.ref) { const l = (p.dict.get('Annots') || []); const gone = Array.isArray(l) ? l.filter((r) => r instanceof Ref && doc.get(r) instanceof Dict && doc.get(r).name('Subtype') === 'FileAttachment').map((r) => r.num) : []; if (gone.length) Pdf.dropMarks(t, p.ref, gone); }
  }
  if (k.has('scripts')) {
    t.root((d) => { d.map.delete('AA'); if (d.get('OpenAction') instanceof Dict && d.dict('OpenAction').name('S') !== 'GoTo') d.map.delete('OpenAction'); const n = d.dict('Names'); if (n?.has('JavaScript')) { const c = n.copy(); c.map.delete('JavaScript'); d.set('Names', c); } });
    const bad = (a) => a instanceof Dict && ['JavaScript', 'Launch', 'SubmitForm', 'ImportData', 'Rendition', 'GoToR', 'GoToE'].includes(a.name('S'));
    for (const n of doc.numbers()) { const d = doc.get(new Ref(n)); if (!(d instanceof Dict)) continue; if (d.has('AA') || bad(d.get('A')) || bad(d)) { if (bad(d)) t.set(n, null); else t.edit(new Ref(n), (c) => { c.map.delete('AA'); if (bad(c.get('A'))) c.map.delete('A'); }); } }
  }
  if (k.has('marks')) doc.pages.forEach((p, i) => { const l = Pdf.marksOf(doc, i).filter((m) => m.kind !== 'file').map((m) => m.num); if (l.length) { if (!p.ref) Pdf.flatPages(t); Pdf.dropMarks(t, doc.pages[i].ref, l); } });
  if (k.has('bits')) { t.root((d) => d.map.delete('PieceInfo')); for (const p of doc.pages) if (p.ref && (p.dict.has('PieceInfo') || p.dict.has('Thumb'))) t.edit(p.ref, (d) => { d.map.delete('PieceInfo'); d.map.delete('Thumb'); d.map.delete('LastModified'); }); }
  if (k.has('unseen')) yield* Pdf.dropUnseen(t);
}

// ---- making it smaller ------------------------------------------------------------------------------------------------------------------

/** Pictures with more dots than anybody sees get fewer, and what is in the file twice is kept once. */
function* shrink(t, { dpi = 150, quality = 75 } = {}) {
  const { doc } = t, seen = new Map();
  const sink = { all: true, flat: true, * image(s, run, inline) { if (inline) return; const m = run.g.ctm, w = Math.hypot(m[0], m[1]) / 72 * dpi, h = Math.hypot(m[2], m[3]) / 72 * dpi, had = seen.get(s); if (!had) seen.set(s, { w, h, res: run.res }); else { had.w = Math.max(had.w, w); had.h = Math.max(had.h, h); } } };
  for (const p of doc.pages) { try { yield* new Run(doc, sink, { most: 20000 }).page(p, Pdf.ONE); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; } for (const r of Array.isArray(p.dict.get('Annots')) ? p.dict.get('Annots') : []) { const d = doc.get(r); if (d instanceof Dict) try { yield* new Run(doc, sink, { most: 3000 }).mark(d, Pdf.ONE); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; } } }
  const nums = new Map(); for (const n of doc.numbers()) { const x = doc.get(new Ref(n)); if (x instanceof Stream) nums.set(x, n); }
  for (const [s, { w, h, res }] of seen) {
    const n = nums.get(s); if (n === undefined) continue;
    let x = null; try { x = yield* smaller(t, s, w, h, res, quality); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; }
    const m = s.dict.get('SMask'), mn = m instanceof Stream ? nums.get(m) : undefined;
    if (mn !== undefined) { let y = null; try { y = yield* smaller(t, m, w, h, res, quality); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; } if (y) t.set(mn, y); }
    if (x) t.set(n, x);
    yield null;
  }
  // The same font or picture twice, as in files that were put together.
  const same = new Map(), to = new Map();
  for (const n of doc.numbers()) { const x = doc.get(new Ref(n)); if (!(x instanceof Stream) || x.body.length < 500) continue; const d = x.dict.copy(); d.map.delete('Length'); const k = `${Pdf.write(d, true)} ${x.body.length} ${Pdf.fileMark(x.body)}`, had = same.get(k); if (had === undefined) same.set(k, n); else { const o = doc.get(new Ref(had)).body; if (o.every((v, i) => v === x.body[i])) to.set(n, had); } }
  if (to.size) { const go = (x) => { if (x instanceof Ref) return to.has(x.num) ? new Ref(to.get(x.num)) : x; if (Array.isArray(x)) { const l = x.map(go); return l.some((v, i) => v !== x[i]) ? l : x; } if (x instanceof Dict) { let c = null; for (const [k, v] of x.map) { const w = go(v); if (w !== v) (c ||= x.copy()).map.set(k, w); } return c || x; } if (x instanceof Stream) { const d = go(x.dict); return d === x.dict ? x : new Stream(d, x.body); } return x; }; for (const n of doc.numbers()) { const x = doc.get(new Ref(n)), y = go(x); if (y !== x) t.set(n, y); } }
  // Old ways of packing, and none at all.
  for (const n of doc.numbers()) { const x = doc.get(new Ref(n)); if (!(x instanceof Stream)) continue; const f = [].concat(x.dict.get('Filter') ?? []).map((q) => Pdf.nameOf(doc.get(q))); if (!f.length || f.some((q) => /^(LZWDecode|ASCII85Decode|ASCIIHexDecode|RunLengthDecode|LZW|A85|AHx|RL)$/.test(q))) { const u = Pdf.unpack(x), d = x.dict.copy(); for (const k of ['Filter', 'DecodeParms', 'Length']) d.map.delete(k); if (u.left) { if (u.left !== 'DCTDecode') continue; d.set('Filter', Pdf.N('DCTDecode')); if (u.bytes.length < x.body.length) t.set(n, new Stream(d.set('Length', u.bytes.length), u.bytes)); continue; } const y = Pdf.stream(doc, [...d.map], u.bytes); if (y.body.length < x.body.length) t.set(n, y); } }
}
function* smaller(t, s, dw, dh, res, quality) {
  const d = s.dict; if (d.get('ImageMask') === true || Array.isArray(d.get('Mask')) || s.body.length < 4000) return null;
  let o = Pdf.openPicture(s, { doc: t.doc, res }, false);
  const jpeg = !!o.blob || !!o.jpeg; if (o.blob) { yield null; const j = Pdf.jpeg(o.blob); o = { ...o, b: j.data, w: j.w, h: j.h, n: j.n, bits: 8 }; }
  if (o.bits !== 8 || o.space.indexed || ![1, 3].includes(o.n) || o.decode) return null;
  const { w, h, n, b } = o, k = Math.min(1, Math.max(dw / w, dh / h)), W = k > 0.8 ? w : Math.max(1, Math.round(w * k)), H = k > 0.8 ? h : Math.max(1, Math.round(h * k));
  let px = b;
  if (W !== w || H !== h) {
    px = new Uint8Array(W * H * n);
    for (let y = 0; y < H; y++) { const y0 = Math.floor(y * h / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / H)); for (let x = 0; x < W; x++) { const x0 = Math.floor(x * w / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / W)); for (let c = 0; c < n; c++) { let v = 0; for (let q = y0; q < y1; q++) for (let p = x0; p < x1; p++) v += b[(q * w + p) * n + c]; px[(y * W + x) * n + c] = v / ((y1 - y0) * (x1 - x0)) + 0.5; } } if (!(y & 63)) yield null; }
  } else if (jpeg && quality > 85) return null;
  const e = d.copy(); for (const q of ['Filter', 'DecodeParms', 'Length', 'Metadata']) e.map.delete(q); e.set('Width', W).set('Height', H).set('BitsPerComponent', 8);
  // Drawings with few colours stay sharp and are small as they are.
  const plain = Pdf.stream(t.doc, [...e.map], px), j = yield* Pdf.jpegWrite(px, W, H, n, quality);
  const best = plain.body.length < j.length * 1.2 ? plain : new Stream(e.set('Filter', Pdf.N('DCTDecode')).set('Length', j.length), j);
  return best.body.length < s.body.length * 0.95 ? best : null;
}

// ---- done in the worker, as it takes a while ---------------------------------------------------------------------------------------------

/** The file written anew. If pages would get lost on the way, it says no. */
function anew(k) { k.fresh(); const n = k.doc.pages.length, b = Pdf.clean(k.doc); if (!n || new Pdf.Doc(b).pages.length !== n) throw new Pdf.Trouble('This file is too damaged to be written anew.'); return b; }
const LEVELS = [[220, 85], [150, 75], [110, 65], [85, 50], [60, 38]];
const WORK = {
  /** The boxes, and then the new file is searched for the words that were there. */
  * blackout(bytes, { map }) {
    const k = new Pdf.Book(bytes), step = new Pdf.Step(k), out = yield* Pdf.blackout(step, new Map(map)); const b = anew(k), d = new Pdf.Doc(b), left = []; for (const [n, l] of map) { const s = Pdf.lettersUnder(d, n, l); if (s) left.push([n, s]); }
    return { bytes: b, words: out.words, notes: out.notes, left, found: yield* Pdf.findWords(d, out.words) };
  },
  /** The words that were blacked out, also where they aren't seen. */
  * hush(bytes, { words: l }) { const k = new Pdf.Book(bytes); Pdf.hushWords(new Pdf.Step(k), l); const b = anew(k); return { bytes: b, found: yield* Pdf.findWords(new Pdf.Doc(b), l) }; },
  * hidden(bytes) { return yield* hidden(new Pdf.Doc(bytes)); },
  * dropHidden(bytes, { kinds }) { const k = new Pdf.Book(bytes); yield* dropHidden(new Pdf.Step(k), kinds); const b = anew(k); return { bytes: b, left: (yield* hidden(new Pdf.Doc(b))).filter((h) => kinds.includes(h.kind)).map((h) => h.name) }; },
  /** Either as good as asked for, or as good as it can be under a size. */
  * shrink(bytes, { level = 1, under = 0 }) { let best = null; for (let i = under ? 0 : level; i < LEVELS.length; i++) { const k = new Pdf.Book(bytes); yield* shrink(new Pdf.Step(k), { dpi: LEVELS[i][0], quality: LEVELS[i][1] }); const b = anew(k); if (!best || b.length < best.length) best = b; if (!under || best.length <= under) break; } return { bytes: best.length < bytes.length ? best : bytes }; },
  * find(bytes, { words: l }) { return yield* Pdf.findWords(new Pdf.Doc(bytes), l); },
};
Object.assign(Pdf, { hidden, dropHidden, shrink, WORK });
})();
