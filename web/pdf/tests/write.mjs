// A file that is changed or written anew has to read the same, in this program and in others.
import { Pdf, check, same, done, tools } from './lib.mjs';
import { files } from './corpus.mjs';

const say = (d, i) => { try { return Pdf.textOf(d, d.pages[i]).s; } catch (e) { return String(e); } };
for (const [name, b] of files) {
  const d = new Pdf.Doc(b), n = d.pages.length, p = d.pages[0];
  if (!p.ref) continue;
  d.changed.set(p.ref.num, p.dict.copy().set('Rotate', 90)); d.list = null;
  if (!d.repaired && !d.shift) {
    const a = Pdf.append(d, d.changed), e = new Pdf.Doc(a);
    check(`${name}: what was there stays, byte for byte`, Buffer.compare(Buffer.from(a.subarray(0, b.length)), Buffer.from(b)) === 0);
    same(`${name}: added, read without repair`, [e.repaired, e.pages.length, e.frame(e.pages[0]).turn], [false, n, 90]);
    same(`${name}: added, the same words`, say(e, 0), say(d, 0));
    if (tools.pdftotext) { const f = tools.words(b, 1).replace(/\s+/g, ''); if (n < 60) check(`${name}: pdftotext reads the added one`, [...tools.words(a, 1).replace(/\s+/g, '')].sort().join('') === [...f].sort().join('')); }
    const again = new Pdf.Doc(a), q = again.pages[0]; again.changed.set(q.ref.num, q.dict.copy().set('Rotate', 180)); again.changed.set(again.top + 1, new Pdf.Dict(again, [['A', 1]]));
    const z = new Pdf.Doc(Pdf.append(again, again.changed)); same(`${name}: added twice`, [z.repaired, z.frame(z.pages[0]).turn], [false, 180]);
  }
  for (const pack of [true, false]) {
    const w = Pdf.whole(d, { pack }), e = new Pdf.Doc(w);
    same(`${name}: anew, ${pack ? 'packed' : 'plain'}`, [e.repaired, e.pages.length, e.frame(e.pages[0]).turn], [false, n, 90]);
    let ok = true; for (let i = 0; i < Math.min(n, 5); i++) ok &&= say(e, i) === say(d, i);
    check(`${name}: anew, the same words`, ok);
    if (tools.pdftoppm) { const u = new Pdf.Doc(b), v = Pdf.whole(u, { pack }), x = tools.gray(v, 50), y = tools.gray(b, 50); let off = 0; for (let k = 0; k < y.b.length; k++) if (x.b[k] !== y.b[k]) off++; check(`${name}: anew, pdftoppm draws the same to the dot`, x.w === y.w && off === 0, off); }
    if (pack) same(`${name}: the same bytes every time`, Pdf.fileMark(Pdf.whole(d)) === Pdf.fileMark(w), true);
  }
}
done();
