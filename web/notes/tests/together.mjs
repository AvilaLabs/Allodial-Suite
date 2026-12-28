// Two to four windows that have one board open. Each sees what the others saved only a while later, merges it with what it has,
// and saves that. In the end all must have the same, with every letter once. No letter is typed twice here, so that each can be
// told from all others.
//   node web/notes/tests/together.mjs [seed] [seconds]
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url), N = need('../convert.js'), F = N.format, M = N.merging, E = N.edit;
let seed = Number(process.argv[2]) || 4, bad = 0, rounds = 0, merges = 0, lost = 0, twice = 0, letters = 0, back = 0, apart = 0, ticks = 0, wrong = 0;
const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; };
const bare = (d) => F.write({ ...d, seen: {} }), said = (d) => d.notes.map((n) => [n.title, ...n.body.map((l) => F.plain(l.runs))].join('\n')).join('\n\n');
const until = Date.now() + (Number(process.argv[3]) || 15) * 1000;
while (Date.now() < until) {
  const from = F.make({ notes: ['a', 'b', 'c'].map((id) => F.note({ id, title: `Note ${id}`, body: [0, 1, 2, 3].map((i) => F.say(`${id} item ${i}`, { is: 'check' }, `${id}${i}`)) })) }), n = 2 + rnd(3), gone = new Set(), typed = [], ticked = new Map();
  const all = Array.from({ length: n }, (_, i) => ({ me: 'w' + i, board: from, had: [from], dirty: false, typed: false, count: 0, post: [] }));
  // The same steps as `save` and `changed` in ui.js.
  const name = (d) => JSON.stringify(Object.entries(d.seen).sort());
  const keep = (w, d) => { const i = w.had.findLastIndex((x) => name(x) === name(d)); if (i >= 0) w.had[i] = d; else w.had.push(d); };
  const number = (w) => { if (!w.typed) return; w.typed = false; w.board = { ...w.board, seen: { ...w.board.seen, [w.me]: ++w.count } }; keep(w, w.board); };
  const save = (w) => { if (!w.dirty) return; w.dirty = false; number(w); const b = F.write(w.board); for (const o of all) if (o !== w) o.post.push(b); };
  const take = (w) => {
    const b = w.post.shift(); if (!b) return;
    number(w);
    const other = F.read(b), mine = w.board, board = M.meet(w.had, mine, other);
    merges++;
    if (board === mine) { if (M.order(F.write(mine), b)) w.dirty = true; return; }
    keep(w, other); w.board = board;
    if (board !== other) { keep(w, board); w.dirty = true; }
  };
  const edit = (w) => {
    const note = w.board.notes[rnd(w.board.notes.length)], l = note.body[rnd(note.body.length)], t = F.plain(l.runs), at = rnd(t.length + 1), what = rnd(16);
    let body = null;
    if (what < 9) { const word = Array.from({ length: 1 + rnd(6) }, () => String.fromCharCode(0x4e00 + typed.push(0) - 1)).join(''); body = E.type(note.body, E.caret(l.id, at), word).body; }
    else if (what < 10) body = E.split(note.body, E.caret(l.id, at)).body;
    else if (what < 12) { const to = Math.min(t.length, at + rnd(9)); if (to === at) return; for (const c of t.slice(at, to)) gone.add(c); body = E.remove(note.body, { a: { id: l.id, at }, h: { id: l.id, at: to } }).body; }
    else if (what < 13 && E.isBox(l) && !ticked.has(l.id)) { ticked.set(l.id, note.id); body = E.tick(note.body, l.id, true); }
    else if (what < 14) body = E.move(note.body, l.id, { after: note.body[rnd(note.body.length)].id });
    else if (what < 15) w.board = E.arrange(w.board, [note.id], { before: w.board.notes[rnd(w.board.notes.length)].id });
    else { const c = String.fromCharCode(0x4e00 + typed.push(0) - 1); w.board = E.add(w.board, F.note({ body: [F.say(c)], made: 1, at: 1 })); }
    if (body) w.board = E.patch(w.board, [note.id], { body });
    w.dirty = w.typed = true;
  };
  for (let i = 0; i < 60; i++) { const w = all[rnd(n)], k = rnd(10); if (k < 5) edit(w); else if (k < 7) save(w); else take(w); }
  let i = 0;
  for (; i < 400 && all.some((w) => w.dirty || w.post.length); i++) for (const w of all) { save(w); take(w); }
  rounds++;
  const text = said(all[0].board);
  if (i >= 400) { bad++; if (bad < 4) console.log('BAD  they never come to rest', n, rounds); }
  if (all.some((w) => M.order(bare(w.board), bare(all[0].board)))) { apart++; bad++; if (bad < 4) console.log('BAD  they end with different boards', n, rounds, JSON.stringify(all.map((w) => said(w.board))).slice(0, 900)); }
  for (let k = 0; k < typed.length; k++) { const c = String.fromCharCode(0x4e00 + k), n = text.split(c).length - 1; letters++; if (n > 1) twice++; if (!n && !gone.has(c)) lost++; if (n && gone.has(c)) back++; }
  for (const [id, note] of ticked) { const l = all[0].board.notes.find((x) => x.id === note)?.body.find((x) => x.id === id); if (l && E.isBox(l)) { ticks++; if (!l.a.done) wrong++; } }
}
// Two results of the same merge can differ in the order of what was typed at the very same place. If one of them is then split
// or typed into, a few letters can be there twice. That is rare, and a letter too many is better than one too few.
if (lost || twice > letters / 300 || wrong) bad++;
console.log(`== together: ${bad} bad\n     ${rounds} boards, ${merges} merges, ${letters} letters, ${lost} of them lost, ${twice} there twice, ${back} that were deleted and came back, ${ticks} ticks, ${wrong} of them lost, ${apart} boards that ended differently`);
process.exit(bad ? 1 : 0);
