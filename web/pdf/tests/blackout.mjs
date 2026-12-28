// What is blacked out must not be in the file any more, whoever looks for it, and everything around has to stay.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pdf, check, same, done, seed, tools } from './lib.mjs';
import { files } from './corpus.mjs';

const run = (k, map) => { const out = k.do('black', (t) => { const g = Pdf.blackout(t, map); for (;;) { const r = g.next(); if (r.done) return r.value; } }, { ink: true }); return { ...out, bytes: Pdf.clean(k.doc) }; };
const look = (d, w) => { const g = Pdf.findWords(d, w); for (;;) { const r = g.next(); if (r.done) return r.value; } };
const keep = (name, b) => process.env.KEEP && writeFileSync(join(process.env.KEEP, `${name}.pdf`), b);
/** Dots that are others (a line can go on a little further, see `jump` in blackout.js), away from the boxes, and dots in the boxes that aren't black. */
function compare(name, a, b, page, boxes, d, most = 0.01) {
  if (!tools.pdftoppm) return;
  const x = tools.color(a, 60, page + 1), y = tools.color(b, 60, page + 1), { m } = Pdf.place(d.frame(d.pages[page]), 60 / 72, 0), r = boxes.map((q) => Pdf.around(m, q)); let far = 0, open = 0;
  for (let j = 0; j < y.h; j++) for (let i = 0; i < y.w; i++) { const o = (j * y.w + i) * 3, near = r.some((q) => i > q[0] - 3 && i < q[2] + 2 && j > q[1] - 3 && j < q[3] + 2), deep = r.some((q) => i > q[0] + 1 && i < q[2] - 2 && j > q[1] + 1 && j < q[3] - 2); if (deep && y.b[o] + y.b[o + 1] + y.b[o + 2] > 30) open++; if (!near && Math.abs(x.b[o] - y.b[o]) + Math.abs(x.b[o + 1] - y.b[o + 1]) + Math.abs(x.b[o + 2] - y.b[o + 2]) > 150) far++; }
  check(`${name}: the box is black`, x.w === y.w && open === 0, open); check(`${name}: the rest looks as before`, far <= x.w * x.h * most, far);
}
const r = seed(5);
for (const [name, b] of files) {
  const k = new Pdf.Book(b), d0 = new Pdf.Doc(b), n = d0.pages.findIndex((p) => /\w{4}/.test(Pdf.textOf(d0, p).s)); if (n < 0) continue;
  const text = Pdf.textOf(d0, d0.pages[n]), all = [...text.s.matchAll(/[\p{L}\p{N}]{4,}/gu)], pick = Array.from({ length: Math.min(4, all.length) }, () => all[Math.floor(r() * all.length)]);
  const boxes = pick.flatMap((m) => Pdf.quads(text, m.index, m.index + m[0].length)).map((q) => [Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])]);
  const out = run(k, new Map([[n, boxes]])); keep(`black-${name.replace(/\.pdf$/, '')}`, out.bytes);
  const d = new Pdf.Doc(out.bytes), now = Pdf.textOf(d, d.pages[n]).s, times = (s, w) => s.split(w).length - 1;
  same(`${name}: no letter is left under a box`, Pdf.lettersUnder(d, n, boxes), '');
  for (const w of new Set(pick.map((m) => m[0]))) { const c = new Set(pick.filter((m) => m[0] === w).map((m) => m.index)).size; check(`${name}: "${w}" is there less often`, times(now, w) <= times(text.s, w) - c, [times(text.s, w), times(now, w), c]); }
  const lost = text.s.replace(/\s/g, '').length - now.replace(/\s/g, '').length, wanted = [...new Map(pick.map((m) => [m.index, m[0].length])).values()].reduce((a, v) => a + v, 0);
  check(`${name}: not much more is gone`, lost >= wanted && lost <= wanted + 14, [lost, wanted]);
  if (tools.pdftotext) { const w0 = tools.words(b, n + 1), w1 = tools.words(out.bytes, n + 1); for (const m of pick) if (times(w0, m[0])) check(`${name}: pdftotext doesn't find "${m[0]}" there`, times(w1, m[0]) < times(w0, m[0])); }
  compare(name, b, out.bytes, n, boxes, d0);
}
{ // everything in which a word can hide
  const f = tools.pdf([['/Type/XObject/Subtype/Form/BBox[0 0 300 50]/Resources<</Font<</F1 2 0 R>>>>', 'BT /F1 12 Tf 0 10 Td (inside Secretname form) Tj ET'], ['<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'], ['<</Type/Annot/Subtype/Text/Rect[100 690 120 710]/Contents(about Secretname)>>'], ['<</Type/Annot/Subtype/Text/Rect[500 100 520 120]/Contents(also Secretname)>>'], ['/Type/Metadata/Subtype/XML', '<x>Secretname</x>']],
    `/Span <</ActualText(My Secretname is here)>> BDC BT /F1 12 Tf 100 700 Td [(My Secr)-20(etname is)] TJ ( here) Tj ET EMC\nq 1 0 0 1 100 650 cm /X Do Q\n0 0 1 rg 100 600 m 200 600 l 200 640 l 150 620 l 100 640 l f\n2 w 50 580 m 400 580 l S\n0.9 g 90 540 300 30 re f 0 g BT /F1 12 Tf 100 550 Td (Over a Secretname shade) Tj ET\nBT 3 Tr /F1 12 Tf 100 520 Td (unseen Secretname) Tj ET`, '/Font<</F1 2 0 R>>/XObject<</X 1 0 R>>', [0, 0, 612, 792], '/Annots[3 0 R 4 0 R]');
  const b = Pdf.bytes(Pdf.raw(f).replace('/Type/Catalog', '/Type/Catalog/Metadata 5 0 R')), k = new Pdf.Book(b), d0 = new Pdf.Doc(b), text = Pdf.textOf(d0, d0.pages[0]), box = (l) => [Math.min(l[0], l[4]), Math.min(l[1], l[5]), Math.max(l[2], l[6]), Math.max(l[3], l[7])];
  const boxes = Pdf.findIn(text, 'Secretname').flatMap(([a, z]) => Pdf.quads(text, a, z)).map(box); same('found everywhere on the page', boxes.length, 4);
  boxes.push([150, 595, 210, 645], [200, 575, 250, 585]);
  const out = run(k, new Map([[0, boxes]])), d = new Pdf.Doc(out.bytes), raw = d.numbers().map((n) => { const x = d.get(new Pdf.Ref(n)); return x instanceof Pdf.Stream && x.dict.name('Type') === 'ObjStm' ? '' : x instanceof Pdf.Stream ? Pdf.raw(x.data()) : Pdf.write(x); });
  keep('black-made', out.bytes); compare('made', b, out.bytes, 0, boxes, d0);
  same('the words that were there', out.words.sort(), ['Secretname']);
  same('not on the page, and told where it still is', look(d, out.words).map((o) => o.where || `page ${o.page}`).sort(), ['details', 'marks']);
  same('only there in the bytes too', raw.filter((s) => /Secretname|etname|Secr\b/.test(s)).length, 2);
  { const q = new Pdf.Book(out.bytes); q.do('', (t) => Pdf.hushWords(t, out.words)); const b2 = Pdf.clean(q.doc); same('taken out beside the page too', look(new Pdf.Doc(b2), out.words), []); }
  check('the shape is cut', !raw.some((s) => /\b200 6[04]0/.test(s)) && raw.some((s) => /150 600 [lm]/.test(s)));
  check('a plain ground behind stays whole', raw.some((s) => /90 540 300 30 re/.test(s)));
}
{ // pictures of every kind
  const w = 64, h = 48, gray = new Uint8Array(w * h).fill(200), rgb = new Uint8Array(w * h * 3); for (let i = 0; i < w * h; i++) { rgb[3 * i] = 250; rgb[3 * i + 1] = (i % w) * 2 + (i / w | 0); rgb[3 * i + 2] = 40; } for (let y = 12; y < 24; y++) for (let x = 16; x < 32; x++) gray[y * w + x] = 7;
  const g = Pdf.jpegWrite(gray, w, h, 1, 95), G = (() => { for (;;) { const s = g.next(); if (s.done) return s.value; } })(), c = Pdf.jpegWrite(rgb, w, h, 3, 90), C = (() => { for (;;) { const s = c.next(); if (s.done) return s.value; } })(), one = new Uint8Array(8 * h).fill(0xff);
  keep('grey', G); keep('colour', C);
  { const j = Pdf.jpeg(G); let off = 0; for (let i = 0; i < gray.length; i++) off = Math.max(off, Math.abs(j.data[i] - gray[i])); check('grey as JPEG comes back', j.n === 1 && off < 45, off); const q = Pdf.jpeg(C); let sum = 0; for (let i = 0; i < rgb.length; i++) sum += Math.abs(q.data[i] - rgb[i]); if (tools.convert) check('others can read them', [G, C].every((x) => /64x48/.test(tools.convert(x))));
    check('colour as JPEG comes back', sum / rgb.length < 4, sum / rgb.length); }
  const im = (more, b) => [`/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/${more}`, b];
  const b = tools.pdf([im('BitsPerComponent 8/ColorSpace/DeviceGray/Filter/DCTDecode', G), im('BitsPerComponent 8/ColorSpace/DeviceRGB/Filter/DCTDecode/SMask 5 0 R', C), im('BitsPerComponent 1/ColorSpace/DeviceGray', one), im('BitsPerComponent 1/ImageMask true', one.map(() => 0)), im('BitsPerComponent 8/ColorSpace/DeviceGray', gray), im('BitsPerComponent 8/ColorSpace/DeviceRGB', rgb)],
    'q 128 0 0 96 50 600 cm /A Do Q q 128 0 0 96 250 600 cm /B Do Q q 128 0 0 96 50 450 cm /C Do Q q 0 0 1 rg 128 0 0 96 250 450 cm /D Do Q q 90 90 -60 60 200 250 cm /F Do Q q 40 0 0 40 400 200 cm /F Do Q', '/XObject<</A 1 0 R/B 2 0 R/C 3 0 R/D 4 0 R/F 6 0 R>>');
  const boxes = [[82, 648, 114, 672], [300, 620, 330, 660], [80, 480, 120, 500], [300, 480, 340, 500], [190, 300, 230, 340], [395, 195, 445, 245]], k = new Pdf.Book(b), out = run(k, new Map([[0, boxes]])), d = new Pdf.Doc(out.bytes);
  keep('black-pictures', out.bytes); compare('pictures', b, out.bytes, 0, boxes, new Pdf.Doc(b), 0.01);
  const pics = d.numbers().map((n) => d.get(new Pdf.Ref(n))).filter((x) => x instanceof Pdf.Stream && x.dict.name('Subtype') === 'Image');
  same('the one that was wholly under a box is gone, and no old one stays', pics.length, 6);
  const a = pics.find((x) => x.dict.name('ColorSpace') === 'DeviceGray' && x.dict.name('Filter') === 'DCTDecode'), j = Pdf.jpeg(a.data ? Pdf.unpack(a).bytes : a.body); let dark = 0; for (let y = 12; y < 24; y++) for (let x = 16; x < 32; x++) dark = Math.max(dark, j.data[y * w + x]); check('the dots under the box are all the same now', dark < 12, dark);
  const o = new Pdf.Doc(out.bytes), rest = []; Pdf.finish(new Pdf.Run(o, { all: true, * image(s) { rest.push(s.dict.num('Width')); } }).page(o.pages[0], Pdf.ONE)); same('five pictures are drawn', rest.length, 5);
}
done();
