// What is hidden in a file is found and taken out, and a file made smaller still looks the same.
import { Pdf, check, same, done, tools } from './lib.mjs';
import { files } from './corpus.mjs';

const go = (g) => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
const kinds = (b) => go(Pdf.hidden(new Pdf.Doc(b))).map((h) => h.kind).sort();
const raw = (b) => { const d = new Pdf.Doc(b); return d.numbers().map((n) => { const x = d.get(new Pdf.Ref(n)); return x instanceof Pdf.Stream ? `${Pdf.write(x.dict)} ${Pdf.raw(x.data())}` : Pdf.write(x); }).join('\n') + Pdf.write(d.trailer); };
{
  const b0 = tools.pdf([
    ['<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'], ['<</Type/Annot/Subtype/Text/Rect[500 100 520 120]/T(Markperson)/Contents(Marktext)>>'], ['<</Type/Filespec/F(secret.txt)/EF<</F 4 0 R>>>>'], ['/Type/EmbeddedFile', 'Filebody'],
    ['/Type/Metadata/Subtype/XML', '<x>Metaperson</x>'], ['<</S/JavaScript/JS(app.alert\\(1\\))>>'], ['<</Type/Annot/Subtype/Link/Rect[10 10 50 50]/A 6 0 R>>'], ['<</Type/Annot/Subtype/Link/Rect[60 10 90 50]/A<</S/URI/URI(https://example.org/)>>>>'], ['<</Author(Infoperson)/Producer(Some program)/CreationDate(D:20200102030405Z)>>'],
  ], 'BT /F1 12 Tf 100 700 Td (Seen words) Tj 3 Tr 0 -40 Td (Unseenword here) Tj 0 Tr 0 -40 Td (Last words) Tj ET', '/Font<</F1 1 0 R>>', [0, 0, 612, 792], '/Annots[2 0 R 7 0 R 8 0 R]/PieceInfo<</X<</LastModified(D:2020)/Private(Pieceword)>>>>');
  const b = Pdf.bytes(Pdf.raw(b0).replace('/Type/Catalog', '/Type/Catalog/Metadata 5 0 R/OpenAction 6 0 R/Names<</EmbeddedFiles<</Names[(a)3 0 R]>>>>').replace(/trailer\s*<</, 'trailer<</Info 9 0 R'));
  const k = new Pdf.Book(b); k.do('', (t) => Pdf.addMark(t, k.doc.pages[0].ref, { kind: 'note', rect: [5, 5, 25, 25], color: [1, 1, 0], text: 'Oldmark' })); const one = k.bytes();
  const k2 = new Pdf.Book(one); k2.do('', (t) => Pdf.dropMarks(t, k2.doc.pages[0].ref, [Pdf.marksOf(k2.doc, 0).find((m) => m.text === 'Oldmark').num])); const two = k2.bytes();
  check('the earlier state is still in there', two.length > one.length && one.every((v, i) => v === two[i]));
  same('everything is found', kinds(two), ['bits', 'details', 'earlier', 'files', 'marks', 'scripts', 'unseen']);
  const out = go(Pdf.WORK.dropHidden(two, { kinds: ['bits', 'details', 'earlier', 'files', 'marks', 'scripts', 'unseen'] }));
  same('everything is gone', [kinds(out.bytes), out.left], [[], []]);
  const s = raw(out.bytes) + Pdf.raw(out.bytes);
  for (const w of ['Oldmark', 'Unseenword', 'Infoperson', 'Metaperson', 'Marktext', 'Markperson', 'Filebody', 'secret.txt', 'app.alert', 'Pieceword']) check(`"${w}" is in no part of the file`, !s.includes(w));
  check('what is seen stays, and so do links to the web', /Seen words/.test(Pdf.textOf(new Pdf.Doc(out.bytes), new Pdf.Doc(out.bytes).pages[0]).s) && s.includes('https://example.org/'));
  const only = go(Pdf.WORK.dropHidden(two, { kinds: ['details'] })); check('only what was asked for', kinds(only.bytes).join() === 'bits,files,marks,scripts,unseen', kinds(only.bytes));
  if (tools.pdftoppm) { const p = tools.color(two, 60), q = tools.color(go(Pdf.WORK.dropHidden(two, { kinds: ['details', 'files', 'scripts', 'unseen', 'bits'] })).bytes, 60); check('it looks the same', p.b.every((v, i) => v === q.b[i])); }
}
let before = 0, after = 0;
for (const [name, b] of files) {
  const all = go(Pdf.WORK.dropHidden(b, { kinds: ['details', 'files', 'scripts', 'marks', 'bits', 'unseen', 'earlier'] })); same(`${name}: nothing hidden is left`, all.left, []);
  const small = go(Pdf.WORK.shrink(b, { level: 1 })).bytes, d0 = new Pdf.Doc(b), d1 = new Pdf.Doc(small); before += b.length; after += small.length;
  // A page that is one picture of 720 dots per inch differs by 2, as pdftoppm itself makes it small in another way.
  check(`${name}: never larger`, small.length <= b.length); same(`${name}: the same words`, d1.pages.map((p) => Pdf.textOf(d1, p).s), d0.pages.map((p) => Pdf.textOf(d0, p).s));
  if (tools.pdftoppm) { const p = tools.color(b, 50), q = tools.color(small, 50); let sum = 0; for (let i = 0; i < p.b.length; i++) sum += Math.abs(p.b[i] - q.b[i]); check(`${name}: looks alike`, p.w === q.w && sum / p.b.length < 2.2, sum / p.b.length); }
  if (process.env.SIZES) console.log(name, b.length, small.length);
}
{ // a photograph with far more dots than anybody sees
  const w = 1600, h = 1200, px = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 3; px[o] = 128 + 100 * Math.sin(x / 90) + ((x * 7 + y * 13) % 11); px[o + 1] = 128 + 90 * Math.cos(y / 70) + ((x * 3 + y * 5) % 13); px[o + 2] = (x + y) / 11; }
  const j = go(Pdf.jpegWrite(px, w, h, 3, 95)), b = tools.pdf([[`/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/BitsPerComponent 8/ColorSpace/DeviceRGB/Filter/DCTDecode`, j]], 'q 288 0 0 216 100 400 cm /A Do Q', '/XObject<</A 1 0 R>>');
  const sizes = [0, 1, 2, 3].map((level) => go(Pdf.WORK.shrink(b, { level })).bytes.length); check('a photograph gets smaller step by step', sizes.every((s, i) => s < (i ? sizes[i - 1] : b.length)), [b.length, ...sizes]);
  const u = go(Pdf.WORK.shrink(b, { under: 30000 })).bytes.length; check('under a size that was asked for', u <= 30000, u); if (process.env.SIZES) console.log('photograph', b.length, sizes, u);
  if (tools.pdftoppm) { const p = tools.color(b, 60), q = tools.color(go(Pdf.WORK.shrink(b, { level: 1 })).bytes, 60); let sum = 0; for (let i = 0; i < p.b.length; i++) sum += Math.abs(p.b[i] - q.b[i]); check('and still looks like it', sum / p.b.length < 2, sum / p.b.length); }
}
console.log(`all files: ${before} bytes before, ${after} after`);
done();
