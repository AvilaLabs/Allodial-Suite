// Two people edit one form at random and the results are merged. node web/forms/tests/merge.mjs [how many] [first seed]
import { F, step, random, from, words, tester } from './lib.mjs';
const N = +process.argv[2] || 3000, FIRST = +process.argv[3] || 1, t = tester('merge');
let seed; const fail = (why) => t.fail(`seed ${seed}: ${why}`);
const edit = (R, doc, n, who) => { let i = 0; const word = () => `${who}${i++}`; for (let k = 0; k < n; k++) doc = step(R, doc, word); return F.tidy(doc); };
/** Every text that somebody typed, with where it is. */
function typed(d, all = true) {
  const out = new Map(), put = (k, v) => typeof v === 'string' && out.set(k, v);
  for (const k of ['title', 'about', 'thanks', 'back']) put(`form ${k}`, d.form[k]);
  for (const [id, o] of Object.entries(d.items)) { if (o.gone && !all) continue; put(`${id} title`, o.title); put(`${id} about`, o.about); for (const w of ['options', 'rows', 'cols']) for (const [k, x] of Object.entries(o[w] || {})) if (all || !x.gone) put(`${id} ${w} ${k}`, x.text); }
  return out;
}
let clashes = 0, answers = 0, deleted = 0, counted = 0;
for (seed = FIRST; seed < FIRST + N; seed++) {
  from(seed);
  const R = random(seed), base = edit(R, F.make(), 3 + R.int(25), 'b'), one = edit(R, base, 1 + R.int(14), 'x'), two = edit(R, base, 1 + R.int(14), 'y'), [b, x, y] = [base, one, two].map(F.write);
  let m;
  try { m = F.merge(b, x, y); } catch (e) { fail(`merging threw ${e.stack}`); continue; }
  const text = words(m);
  if (text !== words(F.merge(b, y, x))) fail('the other way round gives something else');
  if (words(F.merge(b, x, b)) !== words(x) || words(F.merge(b, b, x)) !== words(x) || words(F.merge(b, x, x)) !== words(x)) fail('nothing changed on one side, but the result isn’t the other');
  if (words(F.write(F.read(m))) !== text) fail('it is written differently once it was read');
  const M = F.read(m), [B, X, Y] = [b, x, y].map(F.read);
  for (const [S, O] of [[X, Y], [Y, X]]) {
    for (const k of Object.keys(S.answers)) { answers++; if (O.gone[k]) { deleted++; if (M.answers[k] || !M.gone[k]) fail(`the deleted answer ${k} is back`); } else if (!M.answers[k] || F.pack(M.answers[k]) !== F.pack(S.answers[k])) fail(`the answer ${k} is lost`); }
    for (const k of Object.keys(S.gone)) if (!M.gone[k]) fail(`${k} was deleted, and nobody knows`);
    const was = typed(B), now = typed(M), theirs = typed(O), any = new Set([...now.values(), ...Object.values(M.kept).map((k) => k.text)]);
    for (const [k, v] of typed(S, false)) {
      if (was.get(k) === v) continue;
      if (!any.has(v)) { fail(`${v} at ${k} is lost`); continue; }
      if (now.get(k) !== v) { clashes++; if (!theirs.has(k) || theirs.get(k) === was.get(k)) fail(`${k} changed on one side only, and shows something else`); }
    }
    for (const [id, o] of Object.entries(B.items)) if (!S.items[id] && O.items[id] && F.same(O.items[id], o) && M.items[id] && !M.items[id].gone) fail(`the question ${id} was taken out, and is back`);
  }
  for (const [k, a] of Object.entries(M.answers)) for (const q in a.in) {
    const o = M.items[q]; if (!o) { fail(`the answer ${k} has no question ${q} any more`); continue; }
    if (Array.isArray(a.in[q])) for (const c of a.in[q]) if (typeof c === 'string' && !o.options?.[c]) fail(`the answer ${k} chose ${c}, which isn’t there`);
  }
  for (const [id, o] of Object.entries(M.items)) if (o.pic && !M.pictures[o.pic]) fail(`the picture of ${id} is lost`);
  // Undoing is a merge as well: it takes back one's own edit and leaves what came from somebody else.
  { const mine = step(R, one, () => 'mine'), both = F.join(one, mine, F.join(base, one, two)), back = F.join(mine, both, one, { undo: true }); counted++; for (const k of Object.keys(two.answers)) if (!both.gone[k] && !back.answers[k]) fail('undoing took an answer of somebody else away'); if (typed(back).size && [...typed(back).values()].includes('mine')) fail('an undone text is still there'); }
}
// Without a common start nothing is lost either.
for (seed = 1; seed < 200; seed++) { const R = random(seed), start = F.make(), a = F.write(edit(R, start, 12, 'x')), c = F.write(edit(R, start, 12, 'y')); for (const base of [null, new Uint8Array()]) { const m = F.merge(base, a, c); if (words(m) !== words(F.merge(base, c, a))) fail('without a start the sides matter'); const M = F.read(m); for (const s of [a, c].map(F.read)) for (const k in s.answers) if (!M.answers[k]) fail('without a start an answer is lost'); } }
t.check(`${N} merges, ${answers} answers and ${deleted} deleted ones looked at, ${clashes} texts changed on both sides, ${counted} undone`, clashes > 50 && deleted > 50);

// Two windows that save now and then, take in what the other one saved, and start from whatever they have.
let rounds = 0;
for (seed = 1; seed <= 400; seed++) {
  const R = random(seed + 9000), start = edit(R, F.make(), 8, 'b'), W = ['a1', 'b1'].map((me) => ({ me, n: 0, doc: start, had: [start] })), saved = [start];
  const word = (() => { let i = 0; return () => `w${i++}`; })(), save = (w) => { w.doc = F.tidy({ ...w.doc, seen: { ...w.doc.seen, [w.me]: ++w.n } }); w.had.push(w.doc); };
  const all = new Set(), gone = new Set();
  for (let i = 0; i < 12; i++) { const w = R.one(W), o = W[1 - W.indexOf(w)]; w.doc = step(R, w.doc, word); save(w); if (R.maybe(0.6)) { const other = F.read(F.write(w.doc)); o.had.push(other); o.doc = F.meet(o.had, o.doc, other); o.had.push(o.doc); } for (const v of W) { for (const k in v.doc.answers) all.add(k); for (const k in v.doc.gone) gone.add(k); } saved.push(w.doc); }
  const [p, q] = W.map((w) => F.write(w.doc)), base = F.write(start), older = saved.map(F.write), m = F.merge(base, p, q, older); rounds++;
  if (words(m) !== words(F.merge(base, q, p, older))) fail('two open windows: the sides matter');
  const M = F.read(m); for (const k of all) if (gone.has(k) ? M.answers[k] : !M.answers[k]) fail(`two open windows: the answer ${k} is ${gone.has(k) ? 'back' : 'lost'}`);
}
t.check(`${rounds} times two windows at once`, true);
t.end();
