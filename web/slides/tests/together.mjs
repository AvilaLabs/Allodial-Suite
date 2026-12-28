// Merging: the rules of docs/PROGRAMS.md with decks and edits made up at random, then two to four people who work on one deck at
// once and hear of each other late.
//   node web/slides/tests/together.mjs [seed] [seconds]
import { S, F, X, M, deck, edit, chance, same, tests } from './made.mjs';
const seed = Number(process.argv[2]) || 11, rnd = chance(seed), { check, say, end } = tests('together');
let count = 0;
const word = () => Array.from({ length: 1 + rnd(4) }, () => String.fromCharCode(0x4e00 + count++ % 20000)).join('');
let ways = 0, only = 0, lost = 0, twice = 0, cases = 0, shown = 0, unread = 0, alone = 0;
const until = Date.now() + (Number(process.argv[3]) || 30) * 500;
while (Date.now() < until || cases < 3000) {
  count = 0;
  const base = deck(rnd, 1 + rnd(3)), sides = [0, 1].map(() => { let d = base; const typed = []; for (let i = 0, n = 1 + rnd(6); i < n; i++) d = edit(rnd, d, () => { const w = word(); typed.push(w); return w; }); return { d, typed }; });
  const [b, x, y] = [base, sides[0].d, sides[1].d].map(F.write), one = S.merge(b, x, y), two = S.merge(b, y, x);
  cases++;
  if (!same(one, two)) { ways++; if (shown++ < 2) console.log('ways', new TextDecoder().decode(one).slice(0, 1500), '\n', new TextDecoder().decode(two).slice(0, 1500)); }
  if (!same(S.merge(b, x, b), x) || !same(S.merge(b, b, x), x) || !same(S.merge(b, x, x), x)) only++;
  let m; try { m = F.read(one); if (!same(F.write(m), one)) throw 0; } catch { unread++; continue; }
  const text = S.text(one) + '\n' + (m.footer || '');
  // Every letter that is still there in what somebody saved has to be in the result, once.
  for (const { d } of sides) for (const c of new Set([...(S.text(F.write(d)) + (d.footer || ''))].filter((k) => k >= '\u4e00' && k <= '\u9fff'))) { const k = text.split(c).length - 1; if (!k) { lost++; if (shown++ < 3) console.log('lost', c, JSON.stringify(text)); } else if (k > 1) twice++; }
  // Slides and objects that only one side touched are as that side left them.
  for (const s of base.slides) { const [p, q] = sides.map((e) => X.slideAt(e.d, s.id)); if (p && q && F.sameSlide(q, s) && sides[0].d.theme === sides[1].d.theme && !F.sameSlide(X.slideAt(m, s.id) || {}, p)) alone++; }
}
check('it doesn’t matter which is the first', !ways, ways);
check('what only one did is the result', !only, only);
check('the result can be read', !unread, unread);
check('nothing that somebody wrote is lost', !lost, lost);
check('a slide that one side changed is as they left it', !alone, alone);
say(`${cases} merges, ${twice} letters twice`);
// ---- together ----
let rounds = 0, merges = 0, apart = 0, restless = 0, gone = 0, letters = 0, double = 0;
const bare = (d) => F.write({ ...d, seen: {} }), stop = Date.now() + (Number(process.argv[3]) || 30) * 500;
while (Date.now() < stop) {
  count = 0; rounds++;
  const from = deck(rnd, 1 + rnd(2)), n = 2 + rnd(3), name = M.name, dropped = new Set(), there = new Set();
  const all = Array.from({ length: n }, (_, i) => ({ me: 'w' + i, doc: from, had: [from], dirty: false, typed: false, count: 0, post: [] }));
  const keep = (w, d) => { const i = w.had.findLastIndex((x) => name(x) === name(d)); if (i >= 0) w.had[i] = d; else w.had.push(d); };
  const number = (w) => { if (!w.typed) return; w.typed = false; w.doc = { ...w.doc, seen: { ...w.doc.seen, [w.me]: ++w.count } }; keep(w, w.doc); };
  const save = (w) => { if (!w.dirty) return; w.dirty = false; number(w); const b = F.write(w.doc); for (const o of all) if (o !== w) o.post.push(b); };
  const take = (w) => { const b = w.post.shift(); if (!b) return; number(w); const other = F.read(b), mine = w.doc, doc = M.meet(w.had, mine, other); merges++; if (doc === mine) { if (M.order(F.write(mine), b)) w.dirty = true; return; } keep(w, other); w.doc = doc; if (doc !== other) { keep(w, doc); w.dirty = true; } };
  const chars = (d) => new Set([...(S.text(F.write(d)) + (d.footer || ''))].filter((k) => k >= '\u4e00' && k <= '\u9fff'));
  for (let i = 0; i < 40; i++) { const w = all[rnd(n)], k = rnd(10); if (k < 5) { const was = chars(w.doc), next = edit(rnd, w.doc, word); if (next !== w.doc) { const is = chars(next); for (const c of was) if (!is.has(c)) dropped.add(c); for (const c of is) there.add(c); w.doc = next; w.dirty = w.typed = true; } } else if (k < 7) save(w); else take(w); }
  let i = 0;
  for (; i < 400 && all.some((w) => w.dirty || w.post.length); i++) for (const w of all) { save(w); take(w); }
  if (i >= 400) restless++;
  if (all.some((w) => !same(bare(w.doc), bare(all[0].doc)))) apart++;
  const t = S.text(F.write(all[0].doc)) + (all[0].doc.footer || '');
  for (let k = 0; k < count; k++) { const c = String.fromCharCode(0x4e00 + k), m = t.split(c).length - 1; letters++; if (m > 1) double++; if (!m && there.has(c) && !dropped.has(c)) gone++; }
}
check('all of them end with the same deck', !apart, apart);
check('and come to rest', !restless, restless);
check('no letter is lost', !gone, gone);
say(`${rounds} decks, ${merges} merges, ${letters} letters, ${double} of them twice`);
end();
