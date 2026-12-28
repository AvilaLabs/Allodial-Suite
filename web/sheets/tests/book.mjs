// Random edits in an open book. After each few it has to be what the file it writes says, and undoing gives back the same bytes.
// node web/sheets/tests/book.mjs [how many] [first seed]
import { S, random, step } from './random.mjs';

const N = +process.argv[2] || 400, FIRST = +process.argv[3] || 1;
let bad = 0;
const fail = (seed, why) => { if (bad++ < 8) console.log(`BAD  seed ${seed}: ${why}`); };
const show = (v) => (S.isErr(v) ? v.code : typeof v === 'number' ? +v.toPrecision(12) : v);
/** In a circle that goes through cells a formula fills itself, which error is seen depends on where it was entered. */
const circular = (b) => b.sheets.some((s) => s.rows.some((l) => l?.cells.some((x) => x?.val === S.E.CIRC)));
function differs(a, b) {
  if (circular(a) || circular(b)) { circles++; return null; }
  for (const s of a.sheets) { const o = b.sheet(s.id); if (!o) return `sheet ${s.id} is missing`; for (let r = 0; r < Math.max(s.rows.length, o.rows.length); r++) for (let c = 0; c < Math.max(s.wide, o.wide); c++) { const x = show(a.read(s, r, c)), y = show(b.read(o, r, c)); if (x !== y) return `${s.name}!${S.cellName(r, c)} ${s.cell(r, c)?.f ? '=' + a.formulaText(s.cell(r, c)) : ''} is ${x} here and ${y} when it is opened anew, ${o.cell(r, c)?.f ? '=' + b.formulaText(o.cell(r, c)) : ''}`; } }
  return null;
}
const t0 = performance.now();
let done = 0, circles = 0;
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), b = S.Book.open(S.blank()); let i = 0;
  const word = () => `w${i++}`, undo = [], saved = [b.save()];
  try {
    for (let k = 0; k < 25; k++) {
      undo.push(b.apply(step(R, b, word))); b.run(); done++;
      const t = b.save(); saved.push(t);
      const n = S.Book.open(new TextEncoder().encode(t)); n.run();
      if (n.save() !== t) { fail(seed, `step ${k}: written differently once it was open`); break; }
      const d = differs(b, n);
      if (d) { fail(seed, `step ${k}: ${d}`); break; }
    }
    const redo = [];
    while (undo.length) { redo.push(b.apply(undo.pop())); b.run(); if (b.save() !== saved[undo.length]) { fail(seed, `undoing step ${undo.length} doesn’t give back the file`); break; } }
    if (!undo.length) for (let k = 1; redo.length; k++) { b.apply(redo.pop()); b.run(); if (b.save() !== saved[k]) { fail(seed, `redoing step ${k - 1} gives something else`); break; } }
  } catch (e) { fail(seed, e.stack); }
}
console.log(`${bad ? 'BAD ' : 'ok  '} ${done} edits in ${N} books, ${circles} with circles left out, ${bad} wrong, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
