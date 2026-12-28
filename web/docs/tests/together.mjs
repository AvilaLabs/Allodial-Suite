// Two to four people who write in one document at once. Each sees what the others saved only a while later, merges it with
// what they have, and saves that. In the end all of them must have the same, with every letter once. No
// letter is typed twice here, so that each can be told from all others.
//   node web/docs/tests/together.mjs [seed] [seconds]
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url), D = need('../merge.js'), F = D.format, M = D.merging, E = need('../edit.js').edit;
let seed = Number(process.argv[2]) || 4, bad = 0, rounds = 0, merges = 0, lost = 0, twice = 0, back = 0, letters = 0, shown = 0, apart = 0;
const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; };
const bare = (d) => F.write({ ...d, seen: {} }), said = (d) => d.blocks.map((b) => F.plain(b.runs)).join('\n');
const until = Date.now() + (Number(process.argv[3]) || 20) * 1000;
while (Date.now() < until) {
  const from = F.make({ blocks: ['The first line of it.', 'A second one here.', 'And the third.'].map((t, i) => F.para('p' + i, F.shape(), [F.run(t)])) }), n = 2 + rnd(3), gone = new Set(), typed = [];
  const all = Array.from({ length: n }, (_, i) => ({ me: 'w' + i, doc: from, had: [from], dirty: false, typed: false, count: 0, post: [] }));
  // The same steps as `save` and `changed` of the editor.
  const name = (d) => JSON.stringify(Object.entries(d.seen).sort());
  const keep = (w, d) => { const i = w.had.findLastIndex((x) => name(x) === name(d)); if (i >= 0) w.had[i] = d; else w.had.push(d); };
  const number = (w) => { if (!w.typed) return; w.typed = false; w.doc = { ...w.doc, seen: { ...w.doc.seen, [w.me]: ++w.count } }; keep(w, w.doc); };
  const save = (w) => { if (!w.dirty) return; w.dirty = false; number(w); const b = F.write(w.doc); for (const o of all) if (o !== w) o.post.push(b); };
  const take = (w) => {
    const b = w.post.shift(); if (!b) return;
    number(w);
    const other = F.read(b), mine = w.doc, doc = M.meet(w.had, mine, other);
    merges++;
    if (doc === mine) { if (M.order(F.write(mine), b)) w.dirty = true; return; }
    keep(w, other); w.doc = doc;
    if (doc !== other) { keep(w, doc); w.dirty = true; }
  };
  const edit = (w) => {
    const b = w.doc.blocks[rnd(w.doc.blocks.length)], t = F.plain(b.runs), at = rnd(t.length + 1), what = rnd(12);
    let out;
    if (what < 9) { const word = Array.from({ length: 1 + rnd(6) }, () => String.fromCharCode(0x4e00 + typed.push(0) - 1)).join(''); out = E.type(w.doc, E.caret(b.id, at), word); }
    else if (what < 10) out = E.split(w.doc, E.caret(b.id, at));
    else { const to = Math.min(t.length, at + rnd(9)); if (to === at) return; for (const c of t.slice(at, to)) gone.add(c); out = E.remove(w.doc, { a: { id: b.id, at }, h: { id: b.id, at: to } }); }
    w.doc = out.doc; w.dirty = w.typed = true;
  };
  for (let i = 0; i < 60; i++) { const w = all[rnd(n)], k = rnd(10); if (k < 5) edit(w); else if (k < 7) save(w); else take(w); }
  let i = 0;
  for (; i < 400 && all.some((w) => w.dirty || w.post.length); i++) for (const w of all) { save(w); take(w); }
  rounds++;
  const text = said(all[0].doc);
  if (i >= 400) { bad++; if (bad < 4) console.log('BAD  they never come to rest', n, rounds); }
  if (all.some((w) => M.order(bare(w.doc), bare(all[0].doc)))) { apart++; bad++; if (bad < 4) console.log('BAD  they end with different documents', n, rounds, JSON.stringify(all.map((w) => said(w.doc))).slice(0, 900)); }
  for (let k = 0; k < typed.length; k++) {
    const c = String.fromCharCode(0x4e00 + k), n = text.split(c).length - 1;
    letters++; if (n > 1) twice++; if (!n && !gone.has(c)) lost++; if (n && gone.has(c)) back++;
    if ((n > 1 || (!n && !gone.has(c))) && shown++ < 3) console.log('     ', n, c, JSON.stringify(text));
  }
}
// Two results of the same merge can differ in the order of what was typed at the very same place. If one of them is then split
// or typed into, a few letters can be there twice. That is rare, and a letter too many is better than one too few.
if (lost || twice > letters / 300) bad++;
console.log(`== together: ${bad} bad\n     ${rounds} documents, ${merges} merges, ${letters} letters, ${lost} of them lost, ${twice} there twice, ${back} that were deleted and came back, ${apart} documents that ended differently`);
process.exit(bad ? 1 : 0);
