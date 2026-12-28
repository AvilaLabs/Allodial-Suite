// Damaged files again, this time through everything that writes: black boxes, hidden things, making smaller, marks, fields, pages
// and merging. A plain message is fine, a crash or endless work isn't, and what comes out has to open again.
import { Pdf, check, done, seed } from './lib.mjs';
import { files } from './corpus.mjs';

const why = new Map(), N = +(process.env.CASES || 600), r = seed(+(process.env.SEED || 3)), list = [...[...files.values()].filter((b) => b.length < 300000), Pdf.sample()], bad = new Map(); let worst = 0, slow = '', did = 0, refused = 0;
const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } };
const JOBS = {
  black: (b) => new Pdf.Doc(b).pages.length && run(Pdf.WORK.blackout(b, { map: [[0, [[100, 500, 400, 760]]]] })).bytes,
  hidden: (b) => { const l = run(Pdf.WORK.hidden(b)); return run(Pdf.WORK.dropHidden(b, { kinds: l.map((x) => x.kind) })).bytes; },
  smaller: (b) => run(Pdf.WORK.shrink(b, { level: 2 })).bytes,
  hush: (b) => run(Pdf.WORK.hush(b, { words: ['letter', 'lease'] })).bytes,
  change: (b) => { const k = new Pdf.Book(b); if (!k.doc.pages.length) return null; k.do('', (t) => Pdf.addMark(t, k.doc.pages[0].ref, { kind: 'text', rect: [10, 10, 90, 30], text: 'Here', color: [0] })); k.do('', (t) => Pdf.turnPages(t, [0], 90)); for (const f of Pdf.fields(k.doc)) if (f.kind === 'text') k.do('', (t) => Pdf.setField(t, f, 'x')); k.undo(); return k.bytes(); },
  merge: (b) => { const one = (s) => { const k = new Pdf.Book(b); if (!k.doc.pages.length) throw new Pdf.Trouble('no page'); k.do('', (t) => Pdf.addMark(t, k.doc.pages[0].ref, { kind: 'text', rect: [10, 10, 90, 30], text: s, color: [0] })); return k.bytes(); }; return Pdf.merge(b, one('a'), one('b')); },
};
for (let i = 0; i < N; i++) {
  const b = list[Math.floor(r() * list.length)].slice(), n = 1 + Math.floor(r() * 10); for (let k = 0; k < n; k++) { const a = Math.floor(r() * b.length); if (r() < 0.5) b[a] = Math.floor(r() * 256); else { const l = Math.floor(r() * 200); b.copyWithin(a, Math.floor(r() * b.length), Math.min(b.length, a + l)); } }
  if (process.env.ONLY && i !== +process.env.ONLY) continue;
  const names = Object.keys(JOBS), job = names[i % names.length], t = performance.now();
  try { const out = JOBS[job](b); if (out) { did++; const d = new Pdf.Doc(out); if (job !== 'change' && job !== 'merge' && d.repaired && Pdf.raw(out) !== Pdf.raw(b)) bad.set(`${job}: what came out needs repair`, i); if (job !== 'hush' && d.pages.length !== new Pdf.Doc(b).pages.length) bad.set(`${job}: pages are missing`, i); } } catch (e) { if (e instanceof Pdf.Trouble) { refused++; const k = `${job}: ${e.message}`; why.set(k, (why.get(k) || 0) + 1); } else bad.set(`${job}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`, i); }
  const ms = performance.now() - t; if (ms > worst) { worst = ms; slow = `${job} ${i}`; }
}
for (const [k, i] of bad) check(`case ${i}`, false, k);
check('most of it could be done', did > N * 0.4, [did, refused]); check('nothing takes long', worst < 8000, [worst, slow]);
if (process.env.WHY) for (const [k, n] of why) console.log(n, k);
console.log(`${N} cases, ${did} written, ${refused} refused with a message, the slowest took ${worst.toFixed(0)} ms`); done();
