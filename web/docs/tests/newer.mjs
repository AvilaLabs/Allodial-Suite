// Everything that came with the second version of the format: tables with larger cells, colours, suggested edits, equations, lists of
// contents, styles, and what a version after this one may add. Several people do random things with all of it, merge what they get in
// any order, and must end with the same document, with every word and nothing damaged.
//   node web/docs/tests/newer.mjs [seed] [seconds]
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url), D = need('../review.js'), F = D.format, M = D.merging, E = D.edit, R = D.review;
let seed = Number(process.argv[2]) || 5, bad = 0, checks = 0;
const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; }, pick = (l) => l[rnd(l.length)];
const check = (n, ok, extra) => { checks++; if (!ok && bad++ < 8) console.log('BAD ', n, extra === undefined ? '' : JSON.stringify(typeof extra === 'function' ? extra() : extra).slice(0, 1800)); return ok; };
const P = (id, t, a) => F.para(id, F.shape(a), t ? (typeof t === 'string' ? [F.run(t)] : t) : []), doc = (...blocks) => F.make({ blocks });
const bytes = (lines) => new TextEncoder().encode(lines.map((l) => JSON.stringify(l)).join('\n') + '\n\n'), same = (a, b) => M.order(a, b) === 0, first = (b) => JSON.parse(new TextDecoder().decode(b).split('\n')[0]);
const said = (d) => F.textOf(d);

// ---- by hand -------------------------------------------------------------------------------------------------------
{
  const old = doc(P('a', 'one'), F.mark('break', {}, 'k'), P('b', 'two', { style: 'h1', align: 'center' }));
  check('a plain document says 1', first(F.write(old)).aldoc === 1);
  const more = { rule: doc(P('a', 'x'), F.mark('rule', {}, 'r'), P('b', '')), style: F.make({ styles: F.readStyles({ h1: { size: 30 } }) }), caption: doc(P('a', 'x', { style: 'caption' })), place: doc(P('a', [F.run('x', F.look({ link: '#a' }))])), equation: doc(P('a', [F.run(F.OBJECT, F.PLAIN, F.thing({ eq: 'a/b' }))])), columns: F.make({ page: F.page({ size: 'a4', margins: [25, 25, 25, 25], columns: 2 }) }), goal: F.make({ goal: 500 }) };
  for (const [n, d] of Object.entries(more)) { const b = F.write(d); check('a document with this says 2: ' + n, first(b).aldoc === 2 && same(F.write(F.read(b)), b), () => new TextDecoder().decode(b)); }
  let no = ''; try { F.read(bytes([{ aldoc: 3, page: {}, seen: {}, pics: [] }, { id: 'a' }])); } catch (e) { no = e.message; }
  check('a newer one isn’t opened', /newer version/.test(no), no);
}
// What a later version may add, in every place where something can be.
const LATER = [{ aldoc: 2, page: { size: 'a4', margins: [25, 25, 25, 25], bleed: 3 }, theme: { a: 1 }, seen: {}, pics: [] },
  { id: 'a', glow: { r: 1 }, text: ['some words ', ['here', { b: 1, sparkle: 2 }], { shape: 'star', look: { b: 1 } }, { eq: 'a/b', wide: 1 }, ' and more'] },
  { id: 't', kind: 'table', head: 1, skin: 'x', cols: [['c1', 100, { q: 1 }], ['c2', 100]], rows: [{ id: 'r', tall: 9, looks: { c1: { fill: '#ffffff', zz: 1 } }, cells: [[{ id: 'e', text: ['cell'] }], [{ id: 'f' }]] }, { id: 's', cells: [[{ id: 'g' }], [{ id: 'h' }]] }] },
  { id: 'v', kind: 'video', src: 'q' }, { id: 'm', kind: 'toc', levels: 2, neat: 1 }, { id: 'z', text: ['the end'] }, { people: 'p1', names: ['x'] }];
{
  const b = F.write(F.read(bytes(LATER)));
  for (const w of ['bleed', 'theme', 'glow', 'sparkle', 'star', '"wide":1', 'skin', '{"q":1}', 'tall', '"zz":1', 'video', '"neat":1', 'people']) check('kept: ' + w, new TextDecoder().decode(b).includes(w));
  check('and the same again', same(F.write(F.read(b)), b));
}
const T = (rows, cols) => { const l = Array.from({ length: cols }, (_, i) => ({ id: 'c' + i, w: 100 })); return { id: 't', kind: 'table', cols: l, rows: Array.from({ length: rows }, (_, r) => ({ id: 'r' + r, cells: l.map((_, c) => [P(`x${r}${c}`, `${r}${c}`)]) })) }; };
const cells = (r0, c0, r1, c1) => ({ a: { id: `x${r0}${c0}`, at: 0 }, h: { id: `x${r1}${c1}`, at: 0 } }), table = (d) => d.blocks.find((b) => b.kind === 'table');
const grid = (t) => (E.regionsOf(t)?.at || t.rows.map((r) => r.cells.map(() => null))).map((r) => r.map((s) => (s === 0 ? '.' : s ? `${s.down}x${s.across}` : 'o')).join(' ')).join('|');
{
  const d = doc(T(4, 4), P('e', '')), j = E.joinCells(d, cells(1, 1, 2, 2));
  check('cells as one', grid(table(j.doc)) === 'o o o o|o 2x2 . o|o . . o|o o o o' && table(j.doc).rows[1].cells[1].map((p) => F.plain(p.runs)).join() === '11,12,21,22', grid(table(j.doc)));
  const at = { a: j.sel.h, h: j.sel.h }, row = (r) => E.caret(table(j.doc).rows[r].cells[0][0].id);
  check('a row in the middle makes it larger', grid(table(E.addRow(j.doc, row(1), 1).doc)) === 'o o o o|o 3x2 . o|o . . o|o . . o|o o o o', grid(table(E.addRow(j.doc, row(1), 1).doc)));
  check('a row below it doesn’t', grid(table(E.addRow(j.doc, row(2), 1).doc)) === 'o o o o|o 2x2 . o|o . . o|o o o o|o o o o');
  check('its first row goes', grid(table(E.dropRow(j.doc, row(1)).doc)) === 'o o o o|o 1x2 . o|o o o o' && F.factsOf(table(E.dropRow(j.doc, row(1)).doc)).text.includes('21'), grid(table(E.dropRow(j.doc, row(1)).doc)));
  check('a new row after it goes below all of it', table(E.addRow(j.doc, at, 1).doc).rows.length === 5 && grid(table(E.addRow(j.doc, at, 1).doc)) === 'o o o o|o 2x2 . o|o . . o|o o o o|o o o o', grid(table(E.addRow(j.doc, at, 1).doc)));
  check('and apart again', grid(table(E.splitCells(j.doc, at).doc)) === 'o o o o|o o o o|o o o o|o o o o');
  check('Tab passes what is covered', E.nextCell(j.doc, at, 1).sel.h.id === 'x13');
  const wrote = E.type(d, { a: { id: 'x22', at: 2 }, h: { id: 'x22', at: 2 } }, ' new'), m = F.read(D.merge(F.write(d), F.write(j.doc), F.write(wrote.doc)));
  check('somebody wrote in a cell that is covered now', said(m).includes('new'), () => [grid(table(m)), said(m)]);
  const col = F.read(D.merge(F.write(d), F.write(j.doc), F.write(E.addColumn(d, cells(0, 1, 0, 1), 1).doc)));
  check('a column that somebody else put in the middle', said(col).split('\n').length === said(j.doc).split('\n').length && E.places(col).all.length > 0, grid(table(col)));
  const num = doc({ ...T(4, 1), rows: ['10', '9,5', '', '1.200,00 €'].map((t, i) => ({ id: 'r' + i, cells: [[P('x' + i, t)]] })) }, P('e', ''));
  check('in order by number', F.factsOf(table(E.sortRows(num, E.caret('x0'), 1).doc)).text.replace(/\t/g, '') === '9,5\n10\n1.200,00 €\n', F.factsOf(table(E.sortRows(num, E.caret('x0'), 1).doc)).text);
}
// Suggested edits.
const me = { by: 'me' }, seeEdits = (d) => d.blocks.filter(F.isPara).map((b) => (b.a.added ? '+' : '') + (b.a.removed ? '-' : '') + b.runs.map((r) => (r.a.added ? `{+${r.t}}` : r.a.removed ? `{-${r.t}}` : r.t)).join('')).join('|');
{
  const d = doc(P('a', 'one two'), P('b', 'three')), step = (s, f) => R.suggest(s.doc, f(s.doc, s.sel), { ...me, sel: s.sel });
  let s = step({ doc: d, sel: E.caret('a', 3) }, (d, x) => E.type(d, x, 'x'));
  for (const c of 'yz') s = step(s, (d, x) => E.type(d, x, c));
  check('what is typed is one suggestion', seeEdits(s.doc) === 'one{+xyz} two|three' && E.edits(s.doc).length === 1 && s.sel.h.at === 6, [seeEdits(s.doc), s.sel]);
  s = step(s, (d, x) => E.erase(d, x, -1)); check('one’s own goes at once', seeEdits(s.doc) === 'one{+xy} two|three');
  s = step({ doc: d, sel: { a: { id: 'a', at: 0 }, h: { id: 'a', at: 3 } } }, (d, x) => E.type(d, x, '1')); check('replaced', seeEdits(s.doc) === '{-one}{+1} two|three' || seeEdits(s.doc) === '{+1}{-one} two|three', seeEdits(s.doc));
  check('taken over', said(E.settleAll(s.doc, () => true, true)).trim() === '1 two\nthree'); check('dropped', said(E.settleAll(s.doc, () => true, false)).trim() === 'one two\nthree');
  s = step({ doc: d, sel: { a: { id: 'a', at: 0 }, h: { id: 'a', at: 3 } } }, (d, x) => E.type(d, x, 'no')); check('all of the word goes', /^(\{-one\}\{\+no\}|\{\+no\}\{-one\}) two/.test(seeEdits(s.doc)), seeEdits(s.doc));
  s = step({ doc: d, sel: E.caret('b', 0) }, (d, x) => E.erase(d, x, -1)); check('two lines as one', seeEdits(s.doc) === 'one two|-three' && said(E.settleAll(s.doc, () => true, true)).trim() === 'one twothree', seeEdits(s.doc));
}

// ---- random things on one computer, where taking all over or dropping all must be exact ----------------------------------------
const word = () => { let w = 'W'; for (let i = 0; i < 8; i++) w += String.fromCharCode(97 + rnd(26)); return w + 'Q'; }; // no letter of it is in the documents, so where it was put is never a guess
const PIC = { bytes: new Uint8Array([1, 2, 3]), type: 'image/png', w: 20, h: 20 };
function act(d, typed, notes = true) {
  const all = E.places(d).all, spot = () => { const p = pick(all), t = F.plain(E.blockAt(d, p).runs); return { id: p.id, at: rnd(t.length + 1) }; }, one = spot(), s = rnd(2) ? { a: one, h: one } : { a: spot(), h: spot() }, t = E.tableAt(d, s.h.id);
  const near = { a: one, h: { id: one.id, at: Math.min(F.length(E.get(d, one.id).runs), one.at + rnd(6)) } }, inTable = (f) => (t ? f() : { doc: d, sel: s }), say = () => { const w = word(typed.length); typed.push(w); return w; };
  const ops = {
    type: () => E.type(d, { a: one, h: one }, say()), type2: () => E.type(d, { a: one, h: one }, say()), split: () => E.split(d, { a: one, h: one }), back: () => E.erase(d, { a: one, h: one }, -1), remove: () => E.remove(d, near),
    bold: () => E.letters(d, s, () => ({ b: 1 })), font: () => E.letters(d, near, () => ({ font: pick(['serif', undefined]) })), list: () => E.toggleList(d, s, 'number'), style: () => E.setStyle(d, s, pick(['h1', 'caption', undefined])),
    table: () => (all.length > 40 ? { doc: d, sel: s } : E.addTable(d, { a: one, h: one }, 3, 3)), row: () => inTable(() => E.addRow(d, s, pick([-1, 1]))), column: () => inTable(() => E.addColumn(d, s, pick([-1, 1]))), dropRow: () => inTable(() => E.dropRow(d, { a: one, h: one })), dropColumn: () => inTable(() => E.dropColumn(d, { a: one, h: one })),
    join: () => inTable(() => { const n = t.t.rows.length, m = t.t.cols.length, x = t.t.rows[rnd(n)].cells[rnd(m)][0], y = t.t.rows[rnd(n)].cells[rnd(m)][0]; return E.placeOf(d, x.id) && E.placeOf(d, y.id) ? E.joinCells(d, { a: { id: x.id, at: 0 }, h: { id: y.id, at: 0 } }) : { doc: d, sel: s }; }),
    apart: () => inTable(() => E.splitCells(d, s)), fill: () => inTable(() => E.lookCells(d, s, { fill: pick(['#ffeecc', undefined]) })), head: () => inTable(() => E.setTable(d, s, { head: pick([1, undefined]) })), sort: () => inTable(() => E.sortRows(d, s, 1)),
    rule: () => E.addRule(d, { a: one, h: one }), toc: () => E.addToc(d, { a: one, h: one }), equation: () => E.addEquation(d, { a: one, h: one }, say()), pic: () => E.addPic(d, { a: one, h: one }, PIC),
    ...(notes ? { note: () => E.addNote(d, { a: one, h: one }), shift: () => E.shift(d, { a: one, h: one }, pick([-1, 1])), section: () => { const h = E.headings(d); return h.length ? E.moveSection(d, s, pick(h).id, rnd(d.blocks.length + 1)) : { doc: d, sel: s }; }, styles: () => ({ doc: E.setStyles(d, pick(['h1', 'normal']), { size: 10 + rnd(20) }), sel: s }), column2: () => inTable(() => E.shiftColumn(d, s, pick([-1, 1]))) } : {}),
  };
  const name = pick(Object.keys(ops));
  try { return { name, ...ops[name]() }; } catch (e) { check('no error in ' + name + ' ' + e.stack.split('\n').slice(0, 5).join(' '), false); return { name, doc: d, sel: s }; }
}
const until = (n) => { const t = performance.now(), long = (Number(process.argv[3]) || 24) * 1000 * n; return () => performance.now() - t < long; };
// Suggestions are about the text and not about the names of the paragraphs, or how a table is divided.
const bare = (d) => { const one = (b) => (b.kind === 'p' ? [b.a, ...b.runs.map((r) => [r.t, r.a, r.o])] : b.kind === 'table' ? [b.a || {}, b.rows.map((r) => r.cells.map((c) => c.map(one)))] : [b.kind, b.a]); return JSON.stringify(d.blocks.map(one)); };
let steps = 0, exact = 0;
for (const go = until(0.4); go();) {
  const from = F.read(F.write(rnd(3) ? doc(P('a', 'The first line of it.'), P('b', 'A second one, with words.'), T(3, 3), P('c', 'And the third.')) : doc(P('a', 'Short'), P('b', 'x')))), typed = []; let whole = true;
  let s = { doc: from, sel: E.start(from) }, plain = from;
  const calm = rnd(3) > 0;
  for (let n = 0, long = 1 + rnd(12); n < long; n++) {
    let out = act(s.doc, typed, false);
    while (calm && /olumn|join|apart|fill|head|sort|font|Row/.test(out.name)) out = act(s.doc, typed, false);
    const next = R.suggest(s.doc, out, { ...me, sel: s.sel });
    steps++;
    if (/olumn|join|apart|fill|head|sort|font|Row/.test(out.name)) whole = false; // these are done and not suggested
    const b = F.write(next.doc);
    check('a suggestion reads back the same after ' + out.name, same(F.write(F.read(b)), b), () => [new TextDecoder().decode(b), new TextDecoder().decode(F.write(F.read(b)))].map((t, i, l) => { let k = 0; while (l[0][k] === l[1][k]) k++; return t.slice(Math.max(0, k - 80), k + 120); }));
    const p = E.placeOf(next.doc, next.sel.h.id);
    check('the cursor is in the document after ' + out.name, p && next.sel.h.at <= F.length(E.blockAt(next.doc, p).runs), () => [next.sel, seeEdits(next.doc)]);
    if (!/row|column|Row|Column|join|apart|fill|head|sort|table|toc|rule|pic/.test(out.name)) {
      // Taking over all of it must give the same as writing it straight away.
      const [x, y] = [next.doc, out.doc].map((d) => said(E.settleAll(d, () => true, true)).replace(/\s+/g, ' ').trim());
      if (!check('taken over is what was meant, ' + out.name, x === y, () => [x, y, seeEdits(s.doc), seeEdits(next.doc)])) break;
    }
    s = next;
  }
  const none = E.settleAll(s.doc, () => true, false);
  if (typed.length) check('dropped, none of the new words is there', typed.every((w) => !JSON.stringify(none.blocks).includes(w)), () => [typed, seeEdits(s.doc)]);
  if (!whole) continue;
  if (said(none).replace(/\s+/g, '') === said(plain).replace(/\s+/g, '')) exact++; check('dropped, all is as it was', bare(none) === bare(plain), () => [said(plain), said(none), seeEdits(s.doc)]);
}
// Two versions beside each other: from what is shown, both can be had again.
let pairs = 0;
for (const go = until(0.2); go();) {
  const old = doc(P('a', 'The garden behind the house is large.'), P('b', 'Nobody has been there for years, they say.'), T(3, 2), P('c', 'And the third.')); let now = old; const typed = []; let whole = true;
  for (let n = 0; n < 1 + rnd(6); n++) { const out = act(now, typed, false); now = out.doc; if (/olumn|join|apart|sort/.test(out.name)) whole = false; }
  if (rnd(2)) now = { ...now, blocks: now.blocks.map((b) => (b.kind === 'p' ? { ...b, id: F.newId() } : b)) };
  const c = R.compare(old, now), squash = (d) => said(d).replace(/\s+/g, ' ').trim();
  pairs++;
  const y = E.settleAll(c, () => true, true), n = E.settleAll(c, () => true, false);
  check('compared, the newer one is in it', squash(y) === squash(now), () => [squash(now), squash(y), seeEdits(c)]);
  if (whole) check('compared, the older one is in it', squash(n).replace(/ /g, '') === squash(old).replace(/ /g, ''), () => [squash(old), squash(n), seeEdits(c)]);
  const b = F.write(c); check('compared, it reads back the same', same(F.write(F.read(b)), b));
}

// ---- several people at once -----------------------------------------------------------------------------------------------------
// All letters in the order they are in, however they look, as a word can be half bold.
const plainly = (d) => F.stories(d).flatMap((l) => l.flatMap((b) => { const out = [], one = (x) => { if (x.kind === 'p') out.push(x.runs.map((r) => (r.o?.eq !== undefined ? r.o.eq : r.o ? '' : r.t)).join('')); else if (x.rows) for (const r of x.rows) for (const c of r.cells) c.forEach(one); }; one(b); return out; })).join('\n');
let rounds = 0, merges = 0, words = 0, lost = 0, twice = 0;
for (const go = until(0.4); go();) {
  const from = F.read(rnd(2) ? bytes(LATER) : F.write(doc(P('a', 'The first line of it.'), P('b', 'A second one.', { style: 'h1' }), T(3, 3), P('c', 'And the third.')))), later = /glow/.test(JSON.stringify(from.blocks)), n = 2 + rnd(3), all = Array.from({ length: n }, () => ({ doc: from, typed: [] }));
  // Each works alone, some by suggesting. Then all versions are merged, in two different orders, one after the other.
  for (const w of all) { const quiet = rnd(3) === 0; for (let i = 0; i < 1 + rnd(5); i++) { const out = act(w.doc, w.typed); w.doc = quiet ? R.suggest(w.doc, out, { by: 'w' + rnd(2) }).doc : out.doc; } }
  const B = F.write(from), files = all.map((w) => F.write(w.doc)), row = (l) => l.reduce((a, b) => { merges++; const m = D.merge(B, a, b); check('the same either way', same(m, D.merge(B, b, a))); check('and written plainly', same(F.write(F.read(m)), m)); return m; });
  const end = [row(files), row([...files].reverse())].map(F.read);
  rounds++;
  for (const m of end) {
    const text = plainly(m);
    for (const w of all) { const mine = plainly(F.read(F.write(w.doc))); for (const t of w.typed) if (mine.includes(t)) { words++; const k = text.split(t).length - 1; if (!k) { lost++; check('nothing is lost', false, () => [t, said(from), ...all.map((x) => said(x.doc)), said(m)]); } else if (k > 1 && mine.split(t).length === 2) twice++; } }
    const flat = E.places(m).all; check('every place is there once', new Set(flat.map((p) => p.id)).size === flat.length);
    const seen = new Map(flat.map((p) => [p.id, 1])); // nothing that is written may be under another cell
    for (const b of m.blocks) if (b.kind === 'table') for (const r of b.rows) for (const c of r.cells) for (const p of c) if (F.isPara(p) && p.runs.length) check('no text under a cell', seen.has(p.id), () => [grid(b), F.factsOf(b).text]);
    if (later) check('what a newer version has is still there', JSON.stringify(m.more).includes('theme') && m.odd.size === 1 && m.page.bleed === 3);
  }
  check('all words in any order', (() => { const w = (d) => [...new Set(plainly(d).match(/W[a-z]{8}Q/g) || [])].sort().join(); return w(end[0]) === w(end[1]); })(), () => end.map(said));
}
console.log(`== newer: ${bad} bad of ${checks} checks\n     ${steps} suggested edits, ${exact} times dropped, ${pairs} pairs compared, ${rounds} documents, ${merges} merges, ${words} words, ${lost} lost, ${twice} twice`);
process.exit(bad ? 1 : 0);
