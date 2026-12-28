// Changing files: marks, fields and pages, taking it back, and whether other programs read the result.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pdf, check, same, done, tools } from './lib.mjs';
import { files } from './corpus.mjs';

/** With KEEP the made files stay in that folder, to look at them. */
const keep = (name, b) => process.env.KEEP && writeFileSync(join(process.env.KEEP, `${name}.pdf`), b);
const open = (b) => new Pdf.Book(b), again = (k) => new Pdf.Doc(k.bytes()), say = (d, i = 0) => Pdf.textOf(d, d.pages[i]).s;
const ink = (b, page = 1, dpi = 50) => { const p = tools.gray(b, dpi, page); let n = 0; for (const v of p.b) if (v < 200) n++; return n; };

{ // marks
  const k = open(files.get('letter')), page = k.doc.pages[0].ref, t0 = Pdf.textOf(k.doc, k.doc.pages[0]), [f, z] = Pdf.findIn(t0, 'some words')[0], q = Pdf.quads(t0, f, z);
  const R = [1, 0, 0], all = [
    { kind: 'highlight', quads: q, color: [1, 0.9, 0.2] }, { kind: 'underline', quads: q, color: R }, { kind: 'strike', quads: q, color: R }, { kind: 'note', rect: [500, 700, 520, 720], text: 'Is this right? Прив\u0435т', color: [1, 0.8, 0.2] },
    { kind: 'text', rect: [300, 60, 500, 100], text: 'Written by hand (really) \\ ok\nsecond line', size: 14, color: [0, 0, 1] }, { kind: 'box', rect: [50, 50, 90, 90], color: R }, { kind: 'oval', rect: [100, 50, 140, 90], color: R, fill: [0.9, 0.9, 1] }, { kind: 'line', points: [150, 50, 200, 90], color: R }, { kind: 'arrow', points: [210, 50, 260, 90], color: R, width: 3 },
    { kind: 'draw', lines: [[400, 200, 420, 220, 440, 200, 460, 220]], color: R }, { kind: 'tick', rect: [20, 20, 34, 34], color: [0] }, { kind: 'cross', rect: [40, 20, 54, 34], color: [0] }, { kind: 'dot', rect: [60, 20, 74, 34], color: [0] },
    { kind: 'picture', rect: [500, 20, 560, 60], picture: { w: 2, h: 1, rgb: new Uint8Array([255, 0, 0, 0, 0, 255]), alpha: new Uint8Array([255, 128]) } }];
  const refs = all.map((m) => k.do('add', (t) => Pdf.addMark(t, page, { by: 'Ann', ...m })));
  let d = again(k), l = Pdf.marksOf(d, 0);
  same('every kind of mark comes back', l.map((m) => m.kind), all.map((m) => m.kind));
  same('its words and who wrote it', [l[3].text, l[4].text, l[3].by], [all[3].text, all[4].text, 'Ann']);
  check('it has a drawing for others', l.every((m) => Pdf.appearance(m.d)));
  check('the date is now', Math.abs(l[0].when - Date.now()) < 90000, String(l[0].when));
  if (tools.pdftoppm) check('pdftoppm draws them', ink(k.bytes()) > ink(files.get('letter')) + 200);
  k.do('move', (t) => Pdf.moveMark(t, refs[9], [100, 300, 160, 340])); d = again(k);
  const g = d.get(refs[9]).list('InkList')[0]; check('a drawing is moved with its points', g[0] > 100 && g[6] < 160 && g[1] > 299 && g[3] < 341, g);
  k.do('colour', (t) => Pdf.changeMark(t, refs[5], { color: [0, 0.5, 0], width: 4 })); d = again(k); same('another colour and width', [d.get(refs[5]).list('C'), d.get(refs[5]).dict('BS').num('W')], [[0, 0.5, 0], 4]);
  k.do('answer', (t) => Pdf.reply(t, page, refs[3], { text: 'Yes', by: 'Bo' })); k.do('done', (t) => Pdf.reply(t, page, refs[3], { by: 'Bo', done: true }));
  l = Pdf.marksOf(again(k), 0); same('answers hang on their mark', [l.length, l[3].replies.map((r) => r.text), l[3].done], [all.length, ['Yes'], true]);
  k.do('drop', (t) => Pdf.dropMarks(t, page, [refs[3].num])); l = Pdf.marksOf(again(k), 0); same('answers go with it', [l.length, again(k).pages[0].dict.list('Annots').length], [all.length - 1, all.length - 1]);
  keep('marks', k.bytes());
  while (k.undo()); same('all of it can be taken back', Buffer.compare(Buffer.from(k.bytes()), Buffer.from(files.get('letter'))), 0);
  while (k.redo()); same('and done again', Pdf.marksOf(again(k), 0).length, all.length - 1);
}
{ // a form, made here
  const F = (n, more, r) => `<</Type/Annot/Subtype/Widget/T(${n})/Rect[${r}]/F 4/DA(/Helv 0 Tf 0 g)${more}>>`;
  const form = tools.pdf([[F('name', '/FT/Tx/MK<</BC[0]/BG[1 1 .9]>>', '100 700 300 720')], [F('long', '/FT/Tx/Ff 4096', '100 600 300 680')], [F('code', '/FT/Tx/Ff 16777216/MaxLen 8', '100 570 260 590')], [F('yes', '/FT/Btn/MK<</BC[0]/CA(4)>>', '100 540 114 554')],
    ['<</FT/Btn/Ff 32768/T(way)/Kids[6 0 R 7 0 R]>>'], ['<</Type/Annot/Subtype/Widget/Parent 5 0 R/Rect[100 500 114 514]/AS/Off/MK<</BC[0]>>/AP<</N<</a 9 0 R/Off 10 0 R>>>>>>'], ['<</Type/Annot/Subtype/Widget/Parent 5 0 R/Rect[140 500 154 514]/AS/Off/MK<</BC[0]>>/AP<</N<</b 9 0 R/Off 10 0 R>>>>>>'],
    [F('pick', '/FT/Ch/Ff 131072/Opt[(red)[(g)(green)](blue)]', '100 460 200 478')], ['/Type/XObject/Subtype/Form/BBox[0 0 14 14]', '3 3 8 8 re f'], ['/Type/XObject/Subtype/Form/BBox[0 0 14 14]', ''], [F('sum', '/FT/Tx/AA<</C<</S/JavaScript/JS(x)>>>>', '100 430 200 448')], [F('here', '/FT/Sig', '100 380 300 420')], [F('list', '/FT/Ch/Ff 2097152/Opt[(one)(two)(three)(four)]', '320 600 400 680')]], '', '', [0, 0, 612, 792], '/Annots[1 0 R 2 0 R 3 0 R 4 0 R 6 0 R 7 0 R 8 0 R 11 0 R 12 0 R 13 0 R]');
  const b = Pdf.bytes(Pdf.raw(form).replace('/Type/Catalog', '/Type/Catalog/AcroForm<</Fields[1 0 R 2 0 R 3 0 R 4 0 R 5 0 R 8 0 R 11 0 R 12 0 R 13 0 R]/XFA(old)>>')), k = open(b), field = (n, d = k.doc) => Pdf.fields(d).find((f) => f.name === n), put = (n, v) => k.do(n, (t) => Pdf.setField(t, field(n), v));
  same('the kinds of fields', Pdf.fields(k.doc).map((f) => `${f.name}:${f.kind}`), ['name:text', 'long:text', 'code:text', 'yes:tick', 'way:radio', 'pick:choice', 'sum:text', 'here:sign', 'list:list']);
  check('which one a script would fill in', field('sum').auto && !field('name').auto);
  put('name', 'Zoë (Ann) Smith'); put('long', 'one two three four five six seven eight nine ten eleven twelve\nnext'); put('code', '1234567890'); put('yes', 'Yes'); put('way', 'b'); put('pick', 'g'); put('list', ['one', 'three']);
  const d = again(k), v = (n) => field(n, d).value;
  same('values come back', [v('name'), v('code'), v('yes'), v('way'), v('pick'), v('list')], ['Zoë (Ann) Smith', '12345678', 'Yes', 'b', ['g'], ['one', 'three']]);
  same('ring buttons agree with their value', field('way', d).spots.map((s) => s.d.name('AS')), ['Off', 'b']);
  check('every button keeps a drawing for each state', [...field('way', d).spots, ...field('yes', d).spots].every((s) => s.d.dict('AP').get('N').keys?.().includes('Off') && s.d.dict('AP').get('N').keys().length === 2));
  check('the old copy of the form is gone', !d.root.dict('AcroForm').has('XFA'));
  if (tools.pdftotext) { const w = tools.words(k.bytes()); check('pdftotext reads what was filled in', /Zoë \(Ann\) Smith/.test(w) && /green/.test(w) && /next/.test(w), w); }
  if (tools.pdftoppm) check('pdftoppm draws it', ink(k.bytes()) > ink(b) + 100, [ink(k.bytes()), ink(b)]);
  keep('form', k.bytes());
  k.do('fix', (t) => Pdf.fixFields(t), { ink: true }); const e = again(k); same('made fast: no fields left', [Pdf.fields(e).filter((f) => f.kind !== 'sign').length, /Zoë \(Ann\) Smith/.test(say(e))], [0, true]);
}
for (const [name, b] of files) { // pages
  const k = open(b), n = k.doc.pages.length, first = say(k.doc), last = say(k.doc, n - 1);
  k.do('turn', (t) => Pdf.turnPages(t, [0], 90)); same(`${name}: turned`, again(k).frame(again(k).pages[0]).turn, (new Pdf.Doc(b).frame(new Pdf.Doc(b).pages[0]).turn + 90) % 360);
  k.do('blank', (t) => { const r = Pdf.blankPage(t, 0); Pdf.arrange(t, [...Array.from({ length: n }, (_, i) => n - 1 - i), null], [r]); });
  let d = again(k); same(`${name}: turned round, with an empty one at the end`, [d.pages.length, say(d) === last, say(d, n - 1) === first, say(d, n)], [n + 1, true, true, '']);
  const o = new Pdf.Doc(b); k.do('in', (t) => { const r = Pdf.bring(t, o, [0]); Pdf.arrange(t, [null, ...Array.from({ length: n + 1 }, (_, i) => i)], r); });
  d = again(k); same(`${name}: a page out of another file`, [d.pages.length, say(d) === first, Pdf.marksOf(d, 0).length], [n + 2, true, Pdf.marksOf(o, 0).length]);
  k.do('numbers', (t) => Pdf.numberPages(t, [0, 1], { of: true, start: 7 }), { ink: true }); check(`${name}: numbered`, say(again(k)).includes('7 of 8'));
  if (tools.pdftotext) check(`${name}: pdftotext agrees`, tools.words(k.bytes(), 1).includes('7 of 8'));
  const p = Pdf.pickPages(k.doc, [1]), e = new Pdf.Doc(p); same(`${name}: one page alone`, [e.pages.length, e.repaired, say(e) === say(d, 1) || say(e).startsWith(say(d, 1))], [1, false, true]);
  const l = Pdf.clean(k.doc); check(`${name}: and all written anew`, new Pdf.Doc(l).pages.length === n + 2);
  while (k.undo()); check(`${name}: back to the start`, k.bytes() === b);
}
{ const d = new Pdf.Doc(Pdf.blank()); same('an empty file', [d.pages.length, d.repaired], [1, false]); }
{ // what the worker is told about a change is what the page itself has
  const k = new Pdf.Book(Pdf.sample()), e = new Pdf.Engine(k.doc.whole ?? k.doc.b); k.heard = (x) => e.update(x.list, x.trailer, x.ink); const rgb = new Uint8Array(300).fill(9);
  k.do('', (t) => Pdf.addMark(t, k.doc.pages[0].ref, { kind: 'picture', rect: [10, 10, 60, 60], picture: { rgb, alpha: new Uint8Array(100).fill(200), w: 10, h: 10, n: 3 } })); k.do('', (t) => Pdf.addMark(t, k.doc.pages[0].ref, { kind: 'text', rect: [10, 10, 60, 60], text: 'Hello', color: [0] })); k.do('', (t) => Pdf.turnPages(t, [1], 90));
  for (const n of k.doc.changed.keys()) { const r = new Pdf.Ref(n), a = k.doc.get(r), b = e.doc.get(r); check(`object ${n} is the same in the worker`, a?.constructor === b?.constructor && (a instanceof Pdf.Stream ? Pdf.raw(a.data()) === Pdf.raw(b.data()) : Pdf.write(a) === Pdf.write(b))); }
}
done();
