// Files with damage: nothing may hang, and nothing but a plain message may come out. CASES says how many, SEED which ones,
// and ONLY repeats a single one of them.
import { Pdf, check, done, seed } from './lib.mjs';
import { files } from './corpus.mjs';

const N = +(process.env.CASES || 2000), r = seed(+(process.env.SEED || 7)), list = [...files].filter(([, b]) => b.length < 400000), W = ['/Kids', '/Length 99999999', '1 0 R', '2 0 R', '<<', '>>', '[', ']', 'endstream', 'endobj', 'stream', '/Filter/FlateDecode', '-1', '99999999999', '/W[1 9 9]', 'xref', '0 0 0 0 0 0 cm', 'BT', 'Q Q Q', '/Predictor 15'];
let worst = 0, opened = 0, messages = new Map();
class Deaf { glyphs() {} path() {} clip() {} * image(s, run) { if (s.dict.num('Width') * s.dict.num('Height') < 4e6) { const u = Pdf.unpack(s); void u.bytes.length; } } }
for (let i = 0; i < N; i++) {
  const [name, b0] = list[Math.floor(r() * list.length)];
  let b = b0.slice();
  const how = Math.floor(r() * 6), n = 1 + Math.floor(r() * 12);
  if (how === 0) b = b.subarray(0, Math.floor(r() * b.length));
  else if (how === 1) for (let k = 0; k < n; k++) b[Math.floor(r() * b.length)] = Math.floor(r() * 256);
  else if (how === 2) { const a = Math.floor(r() * b.length), z = Math.min(b.length, a + Math.floor(r() * 2000)); b.copyWithin(a, z); b = b.subarray(0, b.length - (z - a)); }
  else if (how === 3) for (let k = 0; k < n; k++) { const w = W[Math.floor(r() * W.length)], a = Math.floor(r() * (b.length - w.length)); for (let q = 0; q < w.length; q++) b[a + q] = w.charCodeAt(q); }
  else if (how === 4) { const a = Math.floor(r() * b.length), z = Math.floor(r() * b.length), l = Math.floor(r() * 3000); b.set(b.slice(a, a + l).subarray(0, b.length - z), z); }
  else for (let k = 0; k < n * 4; k++) { const a = Math.floor(r() * b.length); if (b[a] >= 48 && b[a] < 58) b[a] = 48 + Math.floor(r() * 10); }
  if (process.env.ONLY && i !== +process.env.ONLY) continue;
  const t = performance.now();
  try {
    const d = new Pdf.Doc(b); opened++;
    for (const p of d.pages.slice(0, 2)) { d.frame(p); try { Pdf.finish(new Pdf.Run(d, new Deaf(), { most: 1500 }).page(p, Pdf.ONE)); } catch (e) { if (!(e instanceof Pdf.Trouble)) throw e; } Pdf.textOf(d, p); }
    if (d.pages.length) Pdf.reading(d, 0, Pdf.textOf(d, d.pages[0]));
    if (i % 5 === 0) { const w = Pdf.whole(d); new Pdf.Doc(w); }
  } catch (e) { if (!(e instanceof Pdf.Trouble)) { const k = e.stack.split('\n').slice(0, 3).join(' | '); messages.set(k, [(messages.get(k)?.[0] || 0) + 1, name, i, how]); } }
  const ms = performance.now() - t;
  if (ms > worst) worst = ms;
  if (ms > 6000) check('no case takes long', false, `${name} ${i} ${how}: ${ms.toFixed(0)} ms`);
}
for (const [k, v] of messages) check('only plain messages', false, v.join(' ') + ' ' + k);
if (!process.env.ONLY) check('most can be opened', opened > N / 2, opened);
console.log(`${N} cases, ${opened} opened, the slowest took ${worst.toFixed(0)} ms`);
done();
