// The changes that can be made to a document: some by hand, and many at random that must always leave a whole document behind.
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url), D = need('../merge.js'), F = D.format, E = need('../edit.js').edit;
let bad = 0, checks = 0;
const check = (n, ok, extra) => { checks++; if (!ok && bad++ < 6) console.log('BAD ', n, extra === undefined ? '' : JSON.stringify(extra).slice(0, 700)); };
let seed = Number(process.argv[2]) || 5;
const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; };
const pick = (l) => l[rnd(l.length)];
const P = (id, t, a) => F.para(id, F.shape(a), t ? [F.run(t)] : []);
const doc = (...b) => F.make({ blocks: b });
const show = (d) => d.blocks.map((b) => (b.kind === 'p' ? `${b.id.length > 4 ? '*' : b.id}:${F.plain(b.runs)}` : b.kind)).join('|');
const sel = (a, i, h = a, j = i) => ({ a: { id: a, at: i }, h: { id: h, at: j } });
const is = (n, d, want) => check(n, show(d) === want, [show(d), want]);

const d = doc(P('a', 'one two'), P('b', 'three'), P('c', 'four'));
is('typing', E.type(d, sel('a', 3), ' and').doc, 'a:one and two|b:three|c:four');
is('typing over a selection', E.type(d, sel('a', 4, 'c', 2), 'X').doc, 'a:one Xur');
is('from the start of one into another', E.remove(d, sel('a', 0, 'b', 2)).doc, 'b:ree|c:four');
is('Enter', E.split(d, sel('a', 3)).doc, 'a:one|*: two|b:three|c:four');
is('Enter at the start', E.split(d, sel('b', 0)).doc, 'a:one two|*:|b:three|c:four');
is('Backspace at the start', E.erase(d, sel('b', 0), -1).doc, 'a:one twothree|c:four');
is('Delete at the end', E.erase(d, sel('a', 7), 1).doc, 'a:one twothree|c:four');
is('a word back', E.erase(d, sel('a', 7), -1, true).doc, 'a:one |b:three|c:four');
is('a word ahead', E.erase(d, sel('a', 0), 1, true).doc, 'a: two|b:three|c:four');
is('an emoji goes at once', E.erase(doc(P('a', 'x👩‍👩‍👧')), sel('a', 9), -1).doc, 'a:x');
{
  const l = doc(P('a', 'one', { list: 'number' }), P('b', 'two', { list: 'number', level: 1 }), P('c', '', { list: 'number', level: 1 }), P('d', 'x', { list: 'number' }));
  const n = E.numbers(l.blocks);
  check('numbers of a list', [...n.values()].join() === '1.,a.,b.,2.', [...n.values()]);
  const e = E.split(l, sel('c', 0)); check('Enter in an empty item goes one out', E.get(e.doc, 'c').a.level === undefined && E.get(e.doc, 'c').a.list === 'number');
  check('and then out of the list', !E.get(E.split(e.doc, e.sel).doc, 'c').a.list);
  check('Backspace takes the bullet first', !E.get(E.erase(l, sel('a', 0), -1).doc, 'a').a.list);
}
for (const [t, want] of [['# ', 'h1'], ['### ', 'h3'], ['> ', 'quote'], ['``` ', 'code']]) check('shorthand ' + t, E.shorthand(t, {})?.style === want);
check('shorthand for lists', E.shorthand('- ', {}).list === 'bullet' && E.shorthand('4. ', {}).start === 4 && E.shorthand('[x] ', {}).done === 1 && E.shorthand('a ', {}) === null);
{
  const l = F.look({ link: 'https://example.org/' }), x = F.make({ blocks: [F.para('a', F.NORMAL, [F.run('see '), F.run('this', l)])] });
  check('typing behind a link isn’t in it', !E.lookAt(x, { id: 'a', at: 8 }).link && E.lookAt(x, { id: 'a', at: 6 }).link);
  check('only safe links', [' javascript:alert(1)', 'JaVaScRiPt:x', 'data:text/html,x', 'file:///etc/passwd', 'http://a b', '//x.org', 'java\nscript:x'].every((v) => F.link(v) === undefined) && F.link('mailto:a@b.org') && F.link('https://a.org/?q=1'));
}
{
  let r = E.addTable(d, sel('a', 7), 2, 2), t = r.doc.blocks[1];
  check('a table', t.kind === 'table' && r.sel.h.id === t.rows[0].cells[0][0].id && r.doc.blocks[2].id === 'b', show(r.doc));
  r = E.type(r.doc, r.sel, 'hi'); r = E.nextCell(r.doc, r.sel, 1); r = E.type(r.doc, r.sel, 'there');
  r = E.addColumn(r.doc, r.sel, 1); r = E.addRow(r.doc, r.sel, -1);
  t = r.doc.blocks[1];
  check('rows and columns', t.cols.length === 3 && t.rows.length === 3 && F.factsOf(t).text === '\t\t\nhi\tthere\t\n\t\t', F.factsOf(t).text);
  const all = E.remove(r.doc, sel('a', 3, 'b', 2)); is('a selection across a table takes it', all.doc, 'a:oneree|c:four');
  const cells = E.remove(r.doc, sel(t.rows[1].cells[0][0].id, 1, t.rows[2].cells[1][0].id, 0)); check('cells are emptied', F.factsOf(cells.doc.blocks[1]).text === '\t\t\n\t\t\n\t\t');
  r = E.dropRow(r.doc, r.sel); r = E.dropColumn(r.doc, r.sel); check('and away again', r.doc.blocks[1].rows.length === 2 && r.doc.blocks[1].cols.length === 2);
  is('the table goes', E.dropTable(r.doc, r.sel).doc, 'a:one two|b:three|c:four');
}
{
  const n = E.addNote(d, sel('a', 3)), t = E.type(n.doc, n.sel, 'a note');
  check('a footnote', F.plain([...t.doc.notes.values()][0][0].runs) === 'a note' && E.placeOf(t.doc, t.sel.h.id).story);
  const c = E.copy(t.doc, sel('a', 0, 'a', 8)), p = E.paste(t.doc, sel('c', 4), c, t.doc);
  check('copied with its text', E.noteOrder(p.doc).length === 2 && F.textOf(F.read(F.write(p.doc))).split('a note').length === 3, F.textOf(p.doc));
  const away = E.remove(t.doc, sel('a', 3, 'a', 4)); check('and gone with its letter', F.read(F.write(away.doc)).notes.size === 0);
}
{
  const cut = E.copy(d, sel('b', 0, 'b', 5)), rest = E.remove(d, sel('b', 0, 'c', 0)), back = E.paste(rest.doc, sel('a', 7), [...cut, F.empty()]);
  is('what was cut keeps its name', back.doc, 'a:one twothree|*:|c:four');
  const k = E.addComment(d, sel('a', 0, 'a', 3), 'why?'); check('a comment', k.doc.comments.get(k.id).quote === 'one' && E.get(k.doc, 'a').runs[0].a.comments[0] === k.id);
  check('and gone', !E.get(E.setComment(k.doc, k.id, null), 'a').runs[0].a.comments);
  is('found and replaced', E.replace(d, E.search(d, 'O'), '0'), 'a:0ne tw0|b:three|c:f0ur');
}

// ---- at random ------------------------------------------------------------------------------------------------------
const t0 = performance.now();
let steps = 0;
while (performance.now() - t0 < 8000) {
  let s = { doc: F.make(), sel: null };
  s.sel = E.start(s.doc);
  const log = [];
  for (let n = 0; n < 60; n++) {
    const all = E.places(s.doc).all, spot = () => { const p = pick(all), t = F.plain(E.blockAt(s.doc, p).runs); let at = rnd(t.length + 1); if (/[\udc00-\udfff]/.test(t[at] || '')) at--; return { id: p.id, at }; }, one = spot(), range = rnd(2) ? { a: one, h: one } : { a: spot(), h: spot() };
    const ops = {
      type: () => E.type(s.doc, range, pick(['hello ', 'x', '\n', 'Zürich', '👍🏽'])), split: () => E.split(s.doc, range), back: () => E.erase(s.doc, range, -1), ahead: () => E.erase(s.doc, range, 1), word: () => E.erase(s.doc, range, pick([-1, 1]), true),
      bold: () => E.letters(s.doc, range, () => ({ b: rnd(2) })), list: () => E.toggleList(s.doc, range, pick(['bullet', 'number', 'check'])), style: () => E.setStyle(s.doc, range, pick(['h1', 'code', undefined])), indent: () => E.indent(s.doc, range, pick([-1, 1])),
      table: () => E.addTable(s.doc, range, 2, 2), row: () => E.addRow(s.doc, range, 1), column: () => E.addColumn(s.doc, range, -1), dropRow: () => E.dropRow(s.doc, range), dropColumn: () => E.dropColumn(s.doc, range), next: () => (E.tableAt(s.doc, range.h.id) ? E.nextCell(s.doc, range, pick([-1, 1])) : s),
      note: () => E.addNote(s.doc, range), break: () => E.addBreak(s.doc, range), comment: () => E.addComment(s.doc, range, 'c'), paste: () => E.paste(s.doc, { a: one, h: one }, E.copy(s.doc, range), s.doc), move: () => { const c = E.copy(s.doc, range), r = E.remove(s.doc, range); return E.paste(r.doc, r.sel, c, s.doc); },
      pic: () => E.addPic(s.doc, range, { bytes: new Uint8Array([1, 2, 3]), type: 'image/png', w: 20, h: 20 }),
    };
    const name = pick(Object.keys(ops));
    log.push(name);
    let next;
    try { next = ops[name](); } catch (e) { check('no error in ' + name + ' ' + e.stack.split('\n').slice(0, 4).join(' '), false, [range, s.doc.blocks]); break; }
    steps++;
    const p = E.placeOf(next.doc, next.sel.h.id), q = E.placeOf(next.doc, next.sel.a.id);
    check('the cursor is in the document after ' + name, p && q && next.sel.h.at <= F.length(E.blockAt(next.doc, p).runs) && next.sel.h.at >= 0, [range, next.sel, s.doc.blocks, next.doc.blocks]);
    const bytes = F.write(next.doc), again = F.read(bytes);
    check('it reads back the same after ' + name, Buffer.compare(F.write(again), bytes) === 0);
    check('no name twice after ' + name, F.lineOf({ kind: 'table', id: 'x', cols: [], rows: [{ id: 'r', cells: [next.doc.blocks.filter((b) => b.kind === 'p')] }] }) === F.lineOf({ kind: 'table', id: 'x', cols: [], rows: [{ id: 'r', cells: [again.blocks.filter((b) => b.kind === 'p')] }] }), log);
    const fresh = E.places({ ...next.doc }).all; check('the map is right after ' + name, fresh.length === E.places(next.doc).all.length && fresh.every((x, i) => { const y = E.places(next.doc).all[i]; return x.id === y.id && x.i === y.i && x.r === y.r && x.c === y.c && x.j === y.j && x.story === y.story; }), log);
    s = E.places(next.doc).all.length > 60 ? { doc: F.make(), sel: null } : next;
    if (!s.sel) s.sel = E.start(s.doc);
  }
}
console.log(`== edit: ${bad} bad of ${checks} checks, ${steps} random steps`);
process.exit(bad ? 1 : 0);
