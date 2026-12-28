// Random edits for the tests. The same seed always makes the same ones.
import { createRequire } from 'node:module';
export const S = createRequire(import.meta.url)('../csv.js');
export function random(seed) { let a = seed >>> 0; const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.int = (n) => Math.floor(f() * n); f.of = (l) => l[f.int(l.length)]; return f; }

const H = 14, W = 7;
/** A formula or value that fits somewhere. */
export function entry(R, book, sheet, r, c, word) {
  const at = () => S.cellName(R.int(H), R.int(W)), k = R.int(12);
  if (k < 4) return word();
  if (k < 7) return R.int(1000) / 4;
  if (k === 7) return R.of([true, "'=x", S.E.NA]);
  const other = R.of(book.sheets), head = other === sheet || R() < 0.7 ? '' : S.quoted(other.name) + '!';
  const t = R.of([`${head}${at()}+1`, `SUM(${head}${at()}:${at()})`, `$A$${1 + R.int(H)}*2`, `SUM(${head}B:B)`, `IF(${at()}>5,"a",${at()})`, `COUNT(${head}3:4)`, 'SEQUENCE(2,2)', `B$2&${at()}`, 'Rate*2', '1+', `ROW(${at()})`, `${at()}:${at()}*2`]);
  return { f: book.parse(t, sheet, r, c) };
}
export function step(R, book, word) {
  const s = R.of(book.sheets), id = s.id, r = R.int(H), c = R.int(W), k = R.int(40), rid = s.R.id(r), cid = s.C.id(c);
  const cell = (r, c) => { let v = entry(R, book, s, r, c, word); const x = { t: 'cell', s: id, r: s.R.id(r), c: s.C.id(c) }; if (v && v.f) { x.f = v.f; v = S.encode(v.f, id, r, c, book.places); } else if (S.isErr(v)) v = '=' + v.code; else if (typeof v === 'string' && /^[=']/.test(v)) v = "'" + v; const st = R() < 0.3 ? S.styleId(R.of([{ bold: true }, { fill: '#ffeeaa' }, { format: '0.00' }, { italic: true, align: 'right' }])) : '', n = R() < 0.1 ? word() : ''; x.e = S.pack(v, st, n, null); return x; };
  if (k < 20) return [cell(r, c)];
  if (k < 22) return [cell(r, c), cell(R.int(H), R.int(W)), cell(R.int(H), R.int(W))];
  if (k < 24) return [{ t: 'cell', s: id, r: rid, c: cid, e: null }];
  if (k < 27 || k === 27) { const rows = k < 27, A = rows ? s.R : s.C, p = rows ? r : c, n = 1 + R.int(3), before = p ? A.slot(p - 1) : null; return [{ t: 'insert', s: id, axis: rows ? 'rows' : 'cols', ids: S.between(before, A.slot(p), n) }]; }
  if (k < 31 || k === 31) { const rows = k < 31, A = rows ? s.R : s.C, p = rows ? r : c, n = 1 + R.int(rows ? 3 : 1); return [{ t: 'remove', s: id, axis: rows ? 'rows' : 'cols', ids: Array.from({ length: n }, (_, i) => A.id(p + i)) }]; }
  if (k === 32) { const n = 3 + R.int(5), ids = Array.from({ length: n }, (_, i) => s.R.id(r + i)), places = ids.map((x) => s.R.place(x)); for (let i = n - 1; i; i--) { const j = R.int(i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; } return [{ t: 'order', s: id, at: ids.map((x, i) => [x, places[i]]) }]; }
  if (k === 33) return [{ t: 'prop', s: id, what: 'size', id: rid, v: 20 + R.int(50) }, { t: 'prop', s: id, what: 'csize', id: cid, v: 40 + R.int(50) }];
  if (k === 34) return [{ t: 'prop', s: id, what: R.of(['hidden', 'chidden']), id: R() < 0.5 ? rid : cid, v: true }];
  if (k === 35) { const m = [...s.merged, { r1: r, c1: c, r2: r + 1, c2: c + 1 }]; if (s.merged.some((a) => a.r1 <= r + 1 && a.r2 >= r && a.c1 <= c + 1 && a.c2 >= c)) return []; return [...[[0, 1], [1, 0], [1, 1]].map(([i, j]) => ({ t: 'cell', s: id, r: s.R.id(r + i), c: s.C.id(c + j), e: null })), { t: 'prop', s: id, what: 'merged', v: m.map((a) => book.rangeOut(s, a)) }]; }
  if (k === 36) { const n = Math.max(...book.sheets.map((x) => +x.id || 0)) + 1 + R.int(100); if (book.sheets.length > 3) return [{ t: 'sheet', id, doc: null }]; return [{ t: 'sheet', id: String(n), doc: { ...S.emptySheet(), name: `T ${n}`, order: 'W' + n } }]; }
  if (k === 37) return [{ t: 'prop', s: id, what: 'name', v: R.of(['It’s', "O'x", 'A b', 'Sum']) + R.int(1000) }];
  if (k === 38) return [{ t: 'prop', s: id, what: 'chart', id: 'c' + R.int(5), v: { type: 'line', range: book.rangeOut(s, { sheet: R.of(book.sheets), r1: r, c1: c, r2: r + 4, c2: c + 1 }), title: word(), at: { x: 1, y: 2, w: 300, h: 200 } } }];
  return [{ t: 'name', id: 'rate', v: ['Rate', S.encode(book.parse(`$${S.colName(c)}$${r + 1}`, s, 0, 0), book.sheets[0].id, 0, 0, book.places)] }, { t: 'prop', s: id, what: 'style', id: rid, v: S.styleId({ bold: true }) }];
}
export const text = (b) => new TextDecoder().decode(b);
