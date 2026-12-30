// Edits of a range leave the rows alone that a filter hides. First one of each kind, then thousands at random, undone, done again and
// merged with what somebody else typed into the hidden rows. node web/sheets/tests/filter.mjs [how many] [first seed]
import { createRequire } from 'node:module';
import { random, text } from './random.mjs';

const N = +process.argv[2] || 3000, FIRST = +process.argv[3] || 1, need = createRequire(import.meta.url);
need('../csv.js');
const S = globalThis.Sheets, said = [];
S.ui = { toast: (t) => said.push(t) };
need('../field.js'); need('../view.js'); need('../clip.js');
const { ROWS, COLS } = S;

let bad = 0;
const check = (n, ok, extra) => { if (!ok && bad++ < 20) console.log(`BAD  ${n} ${extra === undefined ? '' : JSON.stringify(extra).slice(0, 900)}`); }, same = (n, got, want) => check(n, JSON.stringify(got) === JSON.stringify(want), { got, want });

/** An open sheet without a page. */
function open(bytes) {
  const v = Object.create(S.View.prototype), none = () => {};
  Object.assign(v, { file: {}, at: { r: 0, c: 0 }, end: { r: 0, c: 0 }, ranges: [{ r1: 0, c1: 0, r2: 0, c2: 0 }], undos: [], redos: [], spots: new Map(), editing: null, clip: null, open: new Set(), told: none, say: none, save: none, chosen: none, clamp: none, cell: { focus: none }, grid: { ask: none, extent: none, resize: none, see: none, draw: none, fits: () => 30, fitsCol: () => 80 }, pick(r, c) { this.choose({ r1: r, c1: c, r2: r, c2: c }); }, work() { this.size = null; this.book.run(); } });
  v.load(bytes);
  return v;
}
const area = (n) => { const [a, b = a] = n.split(':'), p = (t) => { const m = /^([A-Z]*)(\d*)$/.exec(t); return [m[2] ? m[2] - 1 : null, m[1] ? S.colIndex(m[1]) : null]; }, [r1, c1] = p(a), [r2, c2] = p(b); return { r1: r1 ?? 0, c1: c1 ?? 0, r2: r2 ?? ROWS - 1, c2: c2 ?? COLS - 1 }; };
const pick = (v, n) => { const l = n.split(' ').map(area); v.choose(l[0]); v.ranges = l; return v; };
const col = (v, c, r1, r2) => { v.book.run(); return Array.from({ length: r2 - r1 + 1 }, (_, i) => { const x = v.book.read(v.sheet, r1 - 1 + i, S.colIndex(c)); return S.isErr(x) ? x.code : x; }); };
const write = (v, n, rows) => { const a = area(n); v.run(rows.flatMap((l, i) => l.map((t, k) => { const e = v.entry(v.sheet, a.r1 + i, a.c1 + k, String(t ?? '')); return { t: 'cell', s: v.sheet.id, r: v.sheet.R.id(a.r1 + i), c: v.sheet.C.id(a.c1 + k), e: e.e, ...(e.f && { f: e.f }) }; }))); };
const filter = (v, n, c, hide) => v.run([{ t: 'prop', s: v.sheet.id, what: 'filter', v: { range: v.book.rangeOut(v.sheet, area(n)), columns: { [String(v.sheet.C.id(S.colIndex(c)))]: { hide } } } }]);
/** Rows 2 to 8 are X and Y by turns, and a filter hides the Ys, which are rows 3, 5 and 7. */
function sample() { const v = open(S.blank()); write(v, 'A1', [['No', 'Kind', 'Cost', 'More'], ...[1, 2, 3, 4, 5, 6, 7].map((i) => [i, i % 2 ? 'X' : 'Y', i, i * 10])]); filter(v, 'A1:D8', 'B', ['Y']); return v; }
const copy = (v, cut) => { const d = new Map(), e = { preventDefault() {}, clipboardData: { setData: (k, t) => d.set(k, t) } }; v.copy(e, cut); return d; };
const bold = (v, c, r1, r2) => Array.from({ length: r2 - r1 + 1 }, (_, i) => +!!S.styleOf(v.sheet.styleId(r1 - 1 + i, S.colIndex(c))).bold).join('');

/** Does something to the sample, looks at it, and wants everything back when it is undone. */
function one(n, go, look, want) { const v = sample(), was = text(v.book.bytes()), u = v.undos.length; said.length = 0; go(v); same(n, look(v), want); const is = text(v.book.bytes()); let k = 0; while (v.undos.length > u) { v.undo(); k++; } same(`${n}, undone`, text(v.book.bytes()), was); while (k--) v.redo(); same(`${n}, done again`, text(v.book.bytes()), is); }
const C = (v) => col(v, 'C', 2, 10);
{ const v = sample(); same('what the filter hides', [0, 1, 2, 3, 4, 5, 6, 7].map((r) => v.sheet.hidden(r)), [0, 0, 2, 0, 2, 0, 2, 0]); }
one('Delete', (v) => pick(v, 'C2:C8').clear(), C, [null, 2, null, 4, null, 6, null, null, null]);
one('Delete in a whole column', (v) => pick(v, 'C:C').clear(), (v) => col(v, 'C', 1, 8), [null, null, 2, null, 4, null, 6, null]);
one('Ctrl+Enter', (v) => { pick(v, 'C2:C8'); v.editing = { sheet: v.sheet, r: 1, c: 2, text: '9', was: '' }; v.stop = () => { v.editing = null; }; v.commit({ all: true }); }, C, [9, 2, 9, 4, 9, 6, 9, null, null]);
one('Ctrl+D', (v) => pick(v, 'C2:C8').fillWith('down'), C, [1, 2, 1, 4, 1, 6, 1, null, null]);
one('Ctrl+D in one cell takes the row that is seen above', (v) => pick(v, 'C4').fillWith('down'), C, [1, 2, 1, 4, 5, 6, 7, null, null]);
one('Ctrl+R', (v) => pick(v, 'C2:D8').fillWith('right'), (v) => col(v, 'D', 2, 8), [1, 20, 3, 40, 5, 60, 7]);
one('the handle, downwards', (v) => v.fill(area('C2:C4'), area('C2:C10')), C, [1, 2, 3, 4, 5, 6, 7, 9, 11]);
one('the handle copies', (v) => v.fill(area('C2'), area('C2:C8'), false), C, [1, 2, 1, 4, 1, 6, 1, null, null]);
one('the handle, upwards', (v) => v.fill(area('C8'), area('C2:C8'), false), C, [7, 2, 7, 4, 7, 6, 7, null, null]);
one('the handle, to the side', (v) => v.fill(area('D2:D8'), area('D2:E8'), false), (v) => col(v, 'E', 2, 8), [10, null, 30, null, 50, null, 70]);
{ const v = sample(), g = v.ghost(area('C2:C4'), area('C2:C10')); same('the handle shows what it will do', [4, 5, 7, 8, 9].map((r) => g(r, 2)?.[0] ?? null), [null, '5', '7', '9', '11']); }
one('text from outside', (v) => pick(v, 'C2').pasted('', 'p\nq\nr\ns'), C, ['p', 2, 'q', 4, 'r', 6, 's', null, null]);
one('one text into many cells', (v) => pick(v, 'C2:C8').pasted('', 'p'), C, ['p', 2, 'p', 4, 'p', 6, 'p', null, null]);
one('two rows, twice', (v) => pick(v, 'C2:C8').pasted('', 'p\nq'), C, ['p', 2, 'q', 4, 'p', 6, 'q', null, null]);
one('more rows than the filter shows', (v) => pick(v, 'C6').pasted('', 'p\nq\nr'), C, [1, 2, 3, 4, 'p', 6, 'q', 'r', null]);
one('own cells', (v) => { pick(v, 'D2:D4'); const d = copy(v); pick(v, 'C4').pasted('', d.get('text/plain')); }, C, [1, 2, 10, 4, 30, 6, 7, null, null]);
one('formatting only', (v) => { v.style({ bold: true }, [area('A1')]); pick(v, 'A1'); copy(v); pick(v, 'C2:C8').pasteOwn(v.clip, 1, 2, { looks: true }); }, (v) => [bold(v, 'C', 2, 8), ...C(v).slice(0, 3)], ['1010101', 1, 2, 3]);
one('cut and paste below', (v) => { pick(v, 'C2:C8'); copy(v, true); pick(v, 'F2').pasteOwn(v.clip, 1, 5); }, (v) => [C(v).slice(0, 7), col(v, 'F', 2, 8)], [[null, 2, null, 4, null, 6, null], [1, null, 3, null, 5, null, 7]]);
one('formulas follow what was cut, one by one', (v) => { write(v, 'H1', [['=C4', '=C5', '=SUM(C2:C8)', '=SUM(C4:C4)']]); pick(v, 'C2:C8'); copy(v, true); pick(v, 'F10').pasteOwn(v.clip, 9, 5); }, (v) => [7, 8, 9, 10].map((c) => v.book.formulaText(v.sheet.cell(0, c))), ['=F11', '=C5', '=SUM(C2:C8)', '=SUM(F11:F11)']);
one('and cover it where rows are in between now', (v) => { write(v, 'F20', [[1], [2], [3]]); write(v, 'H1', [['=SUM(F20:F22)']]); pick(v, 'F20:F22'); copy(v, true); pick(v, 'C2').pasteOwn(v.clip, 1, 2); }, (v) => [v.book.formulaText(v.sheet.cell(0, 7)), C(v).slice(0, 6)], ['=SUM(C2:C6)', [1, 2, 2, 4, 3, 6]]);
const talk = (v, n) => { const { r1, c1 } = area(n); return v.thingStep(v.sheet, 'talks', n, { cell: v.cellId(v.sheet, r1, c1), by: 'Ana', when: '2026-12-28T10:00', text: n }); };
one('comments go along with what is cut, and those in hidden rows stay', (v) => { v.run([talk(v, 'C4'), talk(v, 'C5'), v.thingStep(v.sheet, 'guards', 'g', { on: [v.book.rangeOut(v.sheet, area('C6'))] })]); v.open.add('g'); pick(v, 'C2:C8'); copy(v, true); pick(v, 'F10').pasteOwn(v.clip, 9, 5); }, (v) => [['C4', 'C5'].map((k) => v.sheet.things.talks.get(k).cell === v.cellId(v.sheet, ...(k === 'C4' ? [10, 5] : [4, 2]))), v.sheet.things.guards.get('g').on.map(S.areaName)], [[true, true], ['F12']]);
one('Bold', (v) => pick(v, 'C2:C8').toggle('bold'), (v) => bold(v, 'C', 1, 9), '010101010');
one('Bold for a column', (v) => pick(v, 'C:C').toggle('bold'), (v) => bold(v, 'C', 1, 9), '110101011');
one('Bold for a column with gaps', (v) => { v.run([{ t: 'cell', s: v.sheet.id, r: v.sheet.R.id(2), c: v.sheet.C.id(2), e: null }]); pick(v, 'C:C').toggle('bold'); }, (v) => bold(v, 'C', 1, 8), '11010101');
one('Bold for rows', (v) => pick(v, '2:8').toggle('bold'), (v) => bold(v, 'H', 1, 9), '010101010');
one('Bold for everything', (v) => pick(v, 'A1:' + S.cellName(ROWS - 1, COLS - 1)).toggle('bold'), (v) => bold(v, 'C', 1, 8) + bold(v, 'H', 1, 8), '1101010111010101');
one('lines around', (v) => pick(v, 'C3:C7').borders('outer', 'thin #000000'), (v) => [3, 5].map((r) => { const x = S.styleOf(v.sheet.styleId(r, 2)); return [!!x.top, !!x.bottom]; }).concat([[2, 6].map((r) => v.sheet.styleId(r, 2))]), [[true, false], [false, true], ['', '']]);
one('clear all looks', (v) => { v.style({ bold: true }, [area('C2')]); pick(v, 'C2:C8').plain(); }, (v) => bold(v, 'C', 2, 8), '0000000');
one('delete rows', (v) => pick(v, 'C2:C8').remove('rows'), (v) => [col(v, 'A', 1, 5)], [['No', 2, 4, 6, null]]);
one('delete whole rows', (v) => pick(v, '4:6').remove('rows'), (v) => col(v, 'A', 1, 7), ['No', 1, 2, 4, 6, 7, null]);
one('as many new rows as are seen', (v) => pick(v, '4:6').insert('rows'), (v) => col(v, 'A', 1, 7), ['No', 1, 2, null, null, 3, 4]);
one('hide rows', (v) => pick(v, '2:5').hide('rows', true), (v) => [...v.sheet.R.hidden].map((id) => v.sheet.R.pos(id) + 1), [2, 4]);
one('high rows', (v) => pick(v, '2:5').resize('rows', 1, 50), (v) => [1, 2, 3, 4].map((r) => v.sheet.R.size.get(v.sheet.R.id(r)) ?? 0), [50, 0, 50, 0]);
one('a group', (v) => pick(v, '2:5').group('rows', 1), (v) => [1, 2, 3, 4].map((r) => v.sheet.R.level.get(v.sheet.R.id(r)) ?? 0), [1, 0, 1, 0]);
one('rows carried away', (v) => pick(v, '2:4').carry('rows', area('2:4'), 8), (v) => col(v, 'A', 1, 9), ['No', 2, 4, 5, 6, 7, 1, 3, null]);
one('cells to the right', (v) => pick(v, 'C2:C8').shiftCells(true, true), (v) => [C(v).slice(0, 7), col(v, 'D', 2, 8)], [[null, 2, null, 4, null, 6, null], [1, 20, 3, 40, 5, 60, 7]]);
one('cells to the left', (v) => pick(v, 'C2:C8').shiftCells(false, true), (v) => [C(v).slice(0, 7), col(v, 'D', 2, 8)], [[10, 2, 30, 4, 50, 6, 70], [null, 20, null, 40, null, 60, null]]);
one('not downwards past them', (v) => pick(v, 'C2').shiftCells(true, false), (v) => [C(v), said.length], [[1, 2, 3, 4, 5, 6, 7, null, null], 1]);
one('not merged over them', (v) => pick(v, 'F2:F8').join(), (v) => [v.sheet.merged.length, said.length], [0, 1]);
one('a sum goes where it is seen', (v) => pick(v, 'D2:D4').sum(), (v) => [v.book.formulaText(v.sheet.cell(5, 3)), col(v, 'D', 5, 5)], ['=SUM(D2:D4)', [40]]);
one('like the examples', (v) => { v.run(['X-1', 'X-3'].map((t, i) => v.value(v.sheet, 1 + 2 * i, 4, t))); pick(v, 'E2').example(); }, (v) => [col(v, 'E', 2, 8), said], [['X-1', null, 'X-3', null, 'X-5', null, 'X-7'], ['3 cells filled like the examples, but not in the 3 rows that the filter hides']]);
one('sorted', (v) => v.sort(area('A2:D8'), [{ c: 2, down: true }]), C, [7, 2, 5, 4, 3, 6, 1, null, null]);
one('a rule goes along where rows are seen', (v) => { v.run([v.thingStep(v.sheet, 'checks', 'k', { type: 'box', on: [v.book.rangeOut(v.sheet, area('C2'))] })]); v.fill(area('C2'), area('C2:C6')); }, (v) => v.sheet.things.checks.get('k').on.map(S.areaName), ['C2', 'C4', 'C6']);
one('a formula in a table', (v) => { filter(v, 'H1:H2', 'H', []); v.run([v.thingStep(v.sheet, 'tables', 't', { name: 'T', on: [v.book.rangeOut(v.sheet, area('A1:E8'))], columns: { [String(v.sheet.C.id(1))]: { hide: ['Y'] } } })]); pick(v, 'E2'); v.editing = { sheet: v.sheet, r: 1, c: 4, text: '=C2*2', was: '' }; v.stop = () => { v.editing = null; }; v.commit(); }, (v) => [col(v, 'E', 2, 8), said], [[2, null, 6, null, 10, null, 14], ['The whole column has this formula now, but not in the 3 rows that the filter hides']]);
// Rows that somebody hid by hand are changed with the others, but not if a filter hides them too.
{
  const hand = (go) => { const v = open(S.blank()); write(v, 'A1', [[1], [2], [3], [4]]); pick(v, '2:3').hide('rows', true); go(v); return col(v, 'A', 1, 4); };
  same('hidden by hand: Delete', hand((v) => pick(v, 'A1:A4').clear()), [null, null, null, null]);
  same('hidden by hand: paste', hand((v) => pick(v, 'A1').pasted('', 'a\nb\nc\nd')), ['a', 'b', 'c', 'd']);
  same('hidden by hand: rows', hand((v) => pick(v, '1:4').remove('rows')), [null, null, null, null]);
  one('hidden by both', (v) => { v.run([{ t: 'prop', s: v.sheet.id, what: 'hidden', id: v.sheet.R.id(2), v: true }]); pick(v, 'C2:C8').clear(); }, C, [null, 2, null, 4, null, 6, null, null, null]);
}

// ---- at random ---------------------------------------------------------------------------------------------------------------------

const H = 14, W = 6, t0 = performance.now(); let done = 0, merges = 0; const kinds = new Map();
/** What the hidden rows have: values, notes, looks, size, group, rules, and whether somebody hid them too. */
function kept(v, ids) { const s = v.sheet; return ids.map((id) => { const r = s.R.pos(id); return [id, r < 0, s.R.size.get(id), s.R.level.get(id), s.R.hidden.has(id), s.R.style.get(id), Array.from({ length: W + 8 }, (_, c) => { const x = s.cell(r, c); return [x?.f ? '=' : x?.v ?? null, x?.n || '', s.styleId(r, c)]; }), ['checks', 'rules'].map((k) => [...s.things[k].values()].flatMap((x) => x.on).filter((a) => r >= a.r1 && r <= a.r2 && a.c1 <= 3 && a.c2 >= 2).length > 0)]; }); }
const inOrder = (v, ids) => ids.map((id) => v.sheet.R.pos(id)).every((p, i, l) => !i || p > l[i - 1]);
for (let seed = FIRST; seed < FIRST + N; seed++) {
  const R = random(seed), v = open(S.blank()), log = []; said.length = 0;
  try {
    write(v, 'A1', Array.from({ length: H }, (_, r) => Array.from({ length: W }, (_, c) => (c === 1 ? R.of(['X', 'Y', 'Z']) : R() < 0.2 ? '' : R() < 0.15 ? `=${S.cellName(R.int(H), 2)}&""` : R() < 0.5 ? R.int(100) : `t${r}${c}`))));
    if (R() < 0.4) v.run([v.thingStep(v.sheet, R.of(['checks', 'rules']), 'k', { type: 'list', items: ['a'], on: [v.book.rangeOut(v.sheet, { r1: R.int(6), c1: 2, r2: 6 + R.int(6), c2: 3 })] })]);
    if (R() < 0.3) v.run([{ t: 'prop', s: v.sheet.id, what: 'hidden', id: v.sheet.R.id(1 + R.int(H - 1)), v: true }]);
    if (R() < 0.2) { const r = R.int(H); v.run([v.mergeStep(v.sheet, [{ r1: r, c1: 3, r2: r, c2: 4 }])]); }
    if (R() < 0.3) v.run([talk(v, 'C4'), talk(v, 'D7')]);
    filter(v, `A1:F${H}`, 'B', R() < 0.5 ? ['Y'] : ['X', 'Z']);
    const base = v.book.bytes(), first = text(base), u = v.undos.length, ids = [...v.sheet.R.filtered], was = kept(v, ids), A = () => { const r1 = R.int(H), c1 = R.int(W), k = R.int(10); return k === 0 ? { r1: 0, r2: ROWS - 1, c1, c2: Math.min(COLS - 1, c1 + R.int(2)) } : k === 1 ? { r1, r2: r1 + R.int(5), c1: 0, c2: COLS - 1 } : { r1, c1, r2: r1 + R.int(6), c2: c1 + R.int(3) }; };
    if (!ids.length) continue;
    ids.sort((a, b) => v.sheet.R.pos(a) - v.sheet.R.pos(b));
    const wide = () => v.range.c2 - v.range.c1 > 50, high = () => v.range.r2 - v.range.r1 > 50, cell = () => [R.int(H), R.int(W)];
    const does = {
      clear: () => v.clear(), bold: () => v.toggle('bold'), fill: () => v.style({ fill: R.of([null, '#ffeeaa']) }), lines: () => v.borders(R.of(['all', 'outer', 'inner', 'none', 'top']), 'thin #000000'), plain: () => v.plain(),
      down: () => v.fillWith('down'), right: () => v.fillWith('right'), double: () => { if (!high() && !wide()) v.fillDown(); }, example: () => v.example(), sort: () => { const a = v.sortable(v.at.c); v.sort(a, [{ c: v.at.c, down: R() < 0.5 }]); },
      pull: () => { const a = v.trimmed(v.range), k = R.int(3); if (!wide()) v.fill(a, { ...a, r1: k === 1 ? Math.max(0, a.r1 - 3) : a.r1, r2: k === 0 ? a.r2 + 1 + R.int(5) : a.r2, c2: k === 2 ? a.c2 + 1 : a.c2 }, R() < 0.3); },
      text: () => v.pasted('', Array.from({ length: 1 + R.int(5) }, () => R.of(['p', '7', 'p\tq'])).join('\n')),
      paste: () => { copy(v, R() < 0.5); if (!v.clip) return; const [r, c] = cell(), clip = v.clip; v.choose(R() < 0.5 ? { r1: r, c1: c, r2: r, c2: c } : A()); v.pasteOwn(clip, v.range.r1, v.range.c1, clip.cut ? {} : R.of([{}, { values: true }, { looks: true }])); },
      remove: () => { if (!high()) v.remove('rows'); }, insert: () => { if (!high()) v.insert('rows', R() < 0.5); }, hide: () => { if (!high()) v.hide('rows', R() < 0.6); }, size: () => { if (wide()) v.resize('rows', v.range.r1, 40); }, fit: () => { if (wide()) v.fit('rows', v.range.r1); }, group: () => { if (!high()) v.group('rows', R.of([1, -1])); },
      shift: () => { if (!high() && !wide()) v.shiftCells(R() < 0.5, R() < 0.7); }, carry: () => { if (wide() && !high()) v.carry('rows', v.range, R.int(H + 2)); }, join: () => { if (!high() && !wide()) v.join(); }, tick: () => v.tick(),
    }, names = Object.keys(does);
    for (let i = 0; i < 6; i++) {
      v.choose(A()); if (R() < 0.15) v.ranges = [A(), v.ranges[0]].filter((a) => a.r2 < 99 && a.c2 < 99); if (!v.ranges.length) v.choose({ r1: 0, c1: 0, r2: 0, c2: 0 });
      const n = R.of(names); log.push(`${n} ${v.ranges.map(S.areaName)}`); const k = v.undos.length; does[n](); done++; if (v.undos.length > k) kinds.set(n, (kinds.get(n) || 0) + 1);
      const is = kept(v, ids); if (JSON.stringify(is) !== JSON.stringify(was)) { const j = is.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(was[i])); check(`seed ${seed}: a hidden row was changed`, false, [log, was[j], is[j]]); break; }
      if (!inOrder(v, ids)) { check(`seed ${seed}: hidden rows are in another order`, false, log); break; }
    }
    // Somebody else typed into the hidden rows meanwhile. Both are there afterwards, whoever comes first.
    const o = S.Book.open(base), id = R.of(ids); o.apply([{ t: 'cell', s: o.sheets[0].id, r: id, c: o.sheets[0].C.id(5), e: 'theirs' }]); o.run();
    const mine = v.book.bytes(), a = S.merge(base, mine, o.bytes()), b = S.merge(base, o.bytes(), mine), m = S.Book.open(a), s = m.sheets[0]; merges++;
    check(`seed ${seed}: merged the same both ways`, text(a) === text(b), log); check(`seed ${seed}: what someone else typed is kept`, s.cell(s.R.pos(id), s.C.pos(o.sheets[0].C.id(5)))?.v === 'theirs', log);
    const end = text(v.book.bytes()); let k = 0; while (v.undos.length > u) { v.undo(); k++; } check(`seed ${seed}: undone`, text(v.book.bytes()) === first, log); while (k--) v.redo(); check(`seed ${seed}: done again`, text(v.book.bytes()) === end, log);
  } catch (e) { check(`seed ${seed}`, false, [log, e.stack.split('\n').slice(0, 4)]); }
}
console.log(`${bad ? 'BAD' : 'ok'}: ${bad} wrong. ${done} random edits of ${kinds.size} kinds in ${N} files and ${merges} merges, ${Math.round(performance.now() - t0)} ms`);
if (process.env.LOUD) console.log(kinds);
process.exit(bad ? 1 : 0);
