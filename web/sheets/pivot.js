// Totals by group: PIVOT, which the panel for pivot tables writes, and Excel's GROUPBY and PIVOTBY. A pivot table is one formula, so it is
// always up to date, is merged like any other cell, and can be undone. Nothing here touches the page.
//
//   =PIVOT(A1:E200, "[Region]; [Date] month", "[Product]", "sum [Amount]; count [Name] ""People""", "[Year] = 2026, 2027", "no totals")
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./regex.js') : globalThis.Sheets;
const { E, Err, Arr, Ref, Fn, isErr, def, toNum, toText, toBool, toArr, deref, each, lower, need, fromSerial, sorter, plain, FUNCTIONS } = Sheets;

const PARTS = { year: 'Year', quarter: 'Quarter', month: 'Month', week: 'Week', day: 'Day', weekday: 'Weekday', 'month name': 'Month name' };
const TOTALS = { sum: 'Sum', count: 'Count', average: 'Average', min: 'Smallest', max: 'Largest', median: 'Median', product: 'Product', unique: 'Different values', numbers: 'Count of numbers', stdev: 'Spread' };
const SHOWN = { '% of all': 'Share of everything', '% of row': 'Share of its row', '% of column': 'Share of its column', running: 'Running total' };

/** Cuts a text at `mark`, but not inside of [ ] or " ". */
function cut(text, mark) { const out = ['']; let q = null; for (const c of text) { if (q) { if (c === q) q = null; } else if (c === '[') q = ']'; else if (c === '"') q = '"'; else if (c === mark) { out.push(''); continue; } out[out.length - 1] += c; } return out.map((s) => s.trim()).filter(Boolean); }
const quoted = (t) => `[${t.replace(/[\]~]/g, '~$&').replace(/~\]/g, '~)')}]`, plainOf = (t) => t.replace(/~([~)])/g, (_, c) => (c === ')' ? ']' : '~'));
/** The words of the formula as objects, and back. A field is { name, by, down, order }, and a value { name, as, title, shown }. */
function readField(t) { const m = /^\[([^\]]*)\]\s*(.*)$/.exec(t); if (!m) throw E.VALUE; const w = m[2].toLowerCase(), by = Object.keys(PARTS).sort((a, b) => b.length - a.length).find((p) => new RegExp(`\\b${p}\\b`).test(w)), step = /\bsteps of (\d+(?:\.\d+)?)/.exec(w); return { name: plainOf(m[1]), ...(by && { by }), ...(step && +step[1] > 0 && { step: +step[1] }), ...(/\bdown\b/.test(w) && { down: true }), ...(/\blargest first\b/.test(w) && { large: true }) }; }
const writeField = (f) => [quoted(f.name), f.by, f.step && `steps of ${f.step}`, f.down && 'down', f.large && 'largest first'].filter(Boolean).join(' ');
function readValue(t) { const m = /^(\w+)\s*\[([^\]]*)\]\s*(?:"([^"]*)")?\s*(.*)$/.exec(t); if (!m || !Object.hasOwn(TOTALS, m[1].toLowerCase())) throw E.VALUE; const shown = m[4].toLowerCase().trim(); return { as: m[1].toLowerCase(), name: plainOf(m[2]), ...(m[3] && { title: m[3] }), ...(Object.hasOwn(SHOWN, shown) && { shown }) }; }
const writeValue = (v) => [v.as, quoted(v.name), v.title && `"${v.title.replace(/"/g, '’')}"`, v.shown].filter(Boolean).join(' ');
function readFilter(t) { const m = /^\[([^\]]*)\]\s*(=|<>|when)\s*(.*)$/.exec(t); if (!m) throw E.VALUE; return m[2] === 'when' ? { name: plainOf(m[1]), when: cut(m[3], ',').map((x) => x.replace(/^"|"$/g, '')) } : { name: plainOf(m[1]), [m[2] === '=' ? 'keep' : 'hide']: cut(m[3], ',').map((x) => x.replace(/^"|"$/g, '')) }; }
const writeFilter = (f) => `${quoted(f.name)} ${f.when ? 'when' : f.keep ? '=' : '<>'} ${(f.when || f.keep || f.hide).map((x) => `"${String(x).replace(/"/g, '’')}"`).join(', ')}`;
/** What a PIVOT formula is made of. */
function pivotRead(texts) { const l = (i, f) => cut(texts[i] || '', ';').map(f), o = (texts[4] || '').toLowerCase(); return { rows: l(0, readField), cols: l(1, readField), values: l(2, readValue), filters: l(3, readFilter), totals: !/no totals/.test(o), sub: !/no subtotals/.test(o), repeat: /repeat/.test(o) }; }
function pivotWrite(p) { return [p.rows.map(writeField).join('; '), p.cols.map(writeField).join('; '), p.values.map(writeValue).join('; '), p.filters.map(writeFilter).join('; '), [!p.totals && 'no totals', !p.sub && 'no subtotals', p.repeat && 'repeat'].filter(Boolean).join(', ')]; }

// ---- adding up ----------------------------------------------------------------------------------------------------------------------

class Sum { // everything about some numbers that can be asked for
  constructor(list) { this.n = 0; this.k = 0; this.s = 0; this.q = 0; this.lo = Infinity; this.hi = -Infinity; this.p = 1; this.err = null; this.l = list === 'median' ? [] : null; this.u = list === 'unique' ? new Set() : null; }
  add(v) {
    if (v === null || v === '') return;
    if (isErr(v)) { this.err ??= v; return; }
    this.k++; if (this.u) this.u.add(typeof v === 'string' ? lower(v) : v);
    if (typeof v !== 'number') return;
    this.n++; this.s += v; this.q += v * v; this.p *= v; if (v < this.lo) this.lo = v; if (v > this.hi) this.hi = v; if (this.l) this.l.push(v);
  }
  get(as) {
    if (as === 'count') return this.k;
    if (this.err) return this.err;
    if (as === 'sum') return Sheets.fifteen(this.s); if (as === 'numbers') return this.n; if (as === 'unique') return this.u.size;
    if (!this.n) return null;
    if (as === 'average') return this.s / this.n; if (as === 'min') return this.lo; if (as === 'max') return this.hi; if (as === 'product') return this.p;
    if (as === 'median') { const l = this.l.sort((a, b) => a - b), m = l.length >> 1; return l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2; }
    return this.n < 2 ? E.DIV : Math.sqrt(Math.max(0, (this.q - (this.s * this.s) / this.n) / (this.n - 1)));
  }
}
const kind = (v) => (v === null || v === '' ? 9 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
const compare = (x, y) => { const p = kind(x), q = kind(y); return p - q || (p === 9 ? 0 : p === 1 ? Sheets.textOrder(x, y) : p === 3 ? 0 : x - y); };
/** The group a value belongs to, as [what it is sorted by, what is written, its format]. */
function group(f, v, format) {
  if (v === null || v === '') return [null, '(empty)', null];
  if (f.by && typeof v === 'number' && v >= 0 && v <= Sheets.LAST_DAY) {
    const d = fromSerial(v), day = Math.floor(v), M = Sheets.MONTHS;
    if (f.by === 'year') return [d.y, d.y, '0'];
    if (f.by === 'quarter') return [d.y * 4 + Math.floor(d.m / 3), `${d.y} Q${Math.floor(d.m / 3) + 1}`, null];
    if (f.by === 'month') return [d.y * 12 + d.m, Sheets.toSerial(d.y, d.m, 1), 'mmm yyyy'];
    if (f.by === 'month name') return [d.m, M[d.m], null];
    if (f.by === 'week') { const a = day - ((d.w + 6) % 7); return [a, a, 'yyyy-mm-dd']; }
    if (f.by === 'weekday') return [(d.w + 6) % 7, Sheets.WEEK[d.w], null];
    return [day, day, 'yyyy-mm-dd'];
  }
  if (f.step && typeof v === 'number') { const a = Math.floor(v / f.step + 1e-9) * f.step; return [a, `${plain(Sheets.fifteen(a))} to ${plain(Sheets.fifteen(a + f.step))}`, null]; }
  return [v, v, typeof v === 'number' ? format : null];
}
const keyOf = (v) => (typeof v === 'string' ? 's' + lower(v) : isErr(v) ? 'e' + v.code : v === null ? 'z' : typeof v + v);

/** Works a pivot table out. `src` reads the cells: { h, w, at(r, c), format(c), shown(r, c) }, and its first row has the names. */
function pivot(src, p) {
  const heads = new Map(); for (let c = src.w - 1; c >= 0; c--) heads.set(lower(toText(src.at(0, c) ?? '') + ''), c);
  const col = (f) => { const c = heads.get(lower(f.name)); if (c === undefined) throw E.REF; return c; };
  const R = p.rows.map((f) => [f, col(f), src.format(col(f))]), C = p.cols.map((f) => [f, col(f), src.format(col(f))]), V = p.values.map((v) => [v, col(v), v.as === 'count' || v.as === 'numbers' || v.as === 'unique' ? '#,##0' : src.format(col(v))]);
  if (!R.length && !C.length && !V.length) return null;
  const tests = p.filters.map((f) => { const c = col(f); if (f.when) { const l = f.when.map((w) => Sheets.condition(w)); return (r) => l.every((t) => t(src.at(r, c))); } const set = new Set((f.keep || f.hide).map(lower)), want = !!f.keep; return (r) => set.has(lower(src.shown(r, c))) === want; });
  const tree = () => ({ v: null, kids: new Map(), id: 0 }), rows = tree(), cols = tree(); let ids = 0;
  const walk = (root, F, r) => { const path = [root]; let n = root; for (const [f, c, fmt] of F) { const g = group(f, src.at(r, c), fmt), k = keyOf(g[0]); let m = n.kids.get(k); if (!m) n.kids.set(k, (m = { v: g, kids: new Map(), id: ++ids })); n = m; path.push(n); } return path; };
  const sums = new Map(), S = 2 ** 26, at = (a, b) => { const k = a.id * S + b.id; let s = sums.get(k); if (!s) sums.set(k, (s = V.map(([v]) => new Sum(v.as)))); return s; };
  for (let r = 1; r < src.h; r++) {
    if (src.empty(r) || !tests.every((t) => t(r))) continue;
    const a = walk(rows, R, r), b = walk(cols, C, r), vals = V.map(([, c]) => src.at(r, c));
    for (const x of a) for (const y of b) { const s = at(x, y); for (let i = 0; i < V.length; i++) s[i].add(vals[i]); }
  }
  const got = (x, y, i) => { const s = sums.get(x.id * S + y.id); return s ? s[i].get(V[i][0].as) : null; };
  const sort = (n, F, d, other) => { if (d >= F.length) return; const [f] = F[d], l = [...n.kids]; l.sort(([, a], [, b]) => { if (f.large && V.length) { const p2 = (x) => { const v = other === 'row' ? got(x, cols, 0) : got(rows, x, 0); return typeof v === 'number' ? v : -Infinity; }; const k = p2(b) - p2(a); if (k) return k; } const k = compare(a.v[0], b.v[0]); return a.v[0] === null || b.v[0] === null ? k : f.down ? -k : k; }); n.kids = new Map(l); for (const m of n.kids.values()) sort(m, F, d + 1, other); };
  sort(rows, R, 0, 'row'); sort(cols, C, 0, 'col');
  // Every line of the table as { path, kind }, with subtotals after their group.
  const lines = (n, F, d, path, out) => { if (d === F.length) { out.push({ path, n, kind: '' }); return out; } for (const m of n.kids.values()) { lines(m, F, d + 1, [...path, m], out); if (p.sub && d < F.length - 1 && m.kids.size) out.push({ path: [...path, m], n: m, kind: 'sub' }); } return out; };
  const down = R.length ? lines(rows, R, 0, [], []) : [{ path: [], n: rows, kind: '' }], side = C.length ? lines(cols, C, 0, [], []) : [{ path: [], n: cols, kind: '' }];
  if (p.totals && R.length) down.push({ path: [], n: rows, kind: 'all' });
  if (p.totals && C.length) side.push({ path: [], n: cols, kind: 'all' });
  const many = Math.max(1, V.length), name = (v) => v.title || `${TOTALS[v.as]} of ${v.name}${v.shown ? `, ${v.shown}` : ''}`;
  const wide = Math.max(1, R.length), top = C.length + (V.length > 1 || !C.length ? 1 : 0), w = wide + side.length * many, h = top + down.length;
  if (w > 16384 || h * w > Sheets.MOST) throw E.NUM;
  const d = new Array(h * w).fill(''), marks = new Array(h * w).fill(null), put = (r, c, v, m) => { d[r * w + c] = v; marks[r * w + c] = m; };
  for (let r = 0; r < top; r++) for (let c = 0; c < w; c++) put(r, c, '', { head: true, last: r === top - 1 });
  R.forEach(([f], i) => put(top - 1, i, f.by && f.by !== 'day' && f.name.toLowerCase() !== f.by ? `${f.name}, ${PARTS[f.by].toLowerCase()}` : f.name, { head: true, last: true }));
  if (!R.length) put(top - 1, 0, V.length === 1 && C.length ? name(V[0][0]) : '', { head: true, last: true });
  side.forEach((x, k) => {
    const c0 = wide + k * many;
    for (let i = 0; i < C.length; i++) { const same = k && side[k - 1].path[i] === x.path[i] && x.path[i]; const v = x.path[i] ? (same && !p.repeat ? '' : x.path[i].v[1]) : i === x.path.length ? (x.kind === 'all' ? 'Total' : 'Subtotal') : ''; put(i, c0, x.kind === 'sub' && i === x.path.length - 1 && same ? '' : v, { head: true, last: i === top - 1, format: x.path[i]?.v[2], sum: !!x.kind }); }
    if (top > C.length) V.forEach(([v], i) => put(top - 1, c0 + i, name(v), { head: true, last: true, right: true, sum: !!x.kind }));
  });
  if (C.length && V.length === 1 && top > 1 && R.length) put(0, 0, name(V[0][0]), { head: true });
  const running = V.map(() => new Map());
  down.forEach((y, j) => {
    const r = top + j, before = j ? down[j - 1].path : [], m = { sum: y.kind };
    if (y.kind === 'all') put(r, 0, 'Total', m); else y.path.forEach((n, i) => { if (y.kind === 'sub' && i < y.path.length - 1 && !p.repeat) { put(r, i, '', m); return; } const same = before[i] === n && !p.repeat && y.kind !== 'sub'; put(r, i, y.kind === 'sub' && i === y.path.length - 1 ? `${show(n.v)} total` : same ? '' : n.v[1], { ...m, format: y.kind === 'sub' ? null : n.v[2] }); });
    for (let i = 0; i < wide; i++) marks[r * w + i] = { ...(marks[r * w + i] || m), left: true };
    side.forEach((x, k) => V.forEach(([v, , fmt], i) => {
      let q = got(y.n, x.n, i), form = fmt;
      if (v.shown && typeof q === 'number') {
        const all = v.shown === '% of all' ? got(rows, cols, i) : v.shown === '% of row' ? got(y.n, cols, i) : v.shown === '% of column' ? got(rows, x.n, i) : null;
        if (v.shown === 'running') { if (y.kind) q = null; else { const s = (running[i].get(k) || 0) + q; running[i].set(k, s); q = Sheets.fifteen(s); } } else { q = all ? q / all : null; form = '0.0%'; }
      }
      put(r, wide + k * many + i, q ?? '', { sum: y.kind || (x.kind ? 'col' : ''), format: form });
    }));
  });
  const out = new Arr(h, w, d); out.marks = marks; out.top = top; out.wide = wide; return out;
}
const show = (g) => (typeof g[1] === 'number' ? Sheets.show(g[1], g[2] || undefined).text : String(isErr(g[1]) ? g[1].code : g[1]));

/** Reads cells of a sheet for a pivot table. */
function source(X, v) {
  if (v instanceof Ref) {
    const { sheet, r1, c1, w } = v, h = Math.min(v.h, Math.max(1, sheet.rows.length - r1)), { book } = X, forms = [];
    book.spend((h * w >> 4) + 1);
    const format = (c) => { if (forms[c] === undefined) { let f = null; for (let r = 1; r < Math.min(h, 200) && !f; r++) f = Sheets.styleOf(sheet.styleId(r1 + r, c1 + c)).format || null; forms[c] = f; } return forms[c]; };
    return { h, w, at: (r, c) => book.read(sheet, r1 + r, c1 + c), empty: (r) => { const l = sheet.rows[r1 + r]?.cells; if (!l) return true; for (let c = c1; c < c1 + w; c++) if (l[c] && book.read(sheet, r1 + r, c) !== null) return false; return true; }, format, shown: (r, c) => Sheets.shownText(sheet, r1 + r, c1 + c) };
  }
  const m = toArr(X, v);
  return { h: m.h, w: m.w, at: (r, c) => m.at(r, c), empty: () => false, format: () => null, shown: (r, c) => { const x = m.at(r, c); return x === null ? '' : isErr(x) ? x.code : toText(x); } };
}
def('PIVOT', '!at/tttt', 'range, rows, [columns], [values], [filters], [options]', 'A pivot table. The panel writes this for you.', (X, v, ...t) => { if (isErr(v)) return v; const out = pivot(source(X, v), pivotRead(t.map((x) => x ?? ''))); return out || E.CALC; });

/** A small chart in a cell. It is a value like any other, which grid.js draws. */
class Spark { constructor(data, kind, colour, lo, hi) { Object.assign(this, { data, kind, colour, lo, hi }); } }
const DRAWN = { line: 'line', area: 'area', column: 'column', columns: 'column', bar: 'bar', win: 'win', winloss: 'win' }, WORDS = { green: '#11604f', red: '#b3261e', blue: '#2456a6', orange: '#b06000', purple: '#5b3fa0', grey: '#737373', gray: '#737373', black: '#000000' };
def('SPARKLINE', '!a/aeee', 'range, [line, area, column, bar or win], [colour], [lowest], [highest]', 'A small chart in one cell.', (X, v, kind, colour, lo, hi) => {
  if (isErr(v)) return v;
  if (kind instanceof Arr || kind instanceof Ref) { const m = toArr(X, kind), o = new Map(); for (let r = 0; r < m.h && m.w > 1; r++) o.set(lower(toText(m.at(r, 0)) + ''), m.at(r, 1)); if (m.w > 1) { kind = o.get('charttype'); colour ??= o.get('color') ?? o.get('color1'); lo ??= o.get('ymin') ?? o.get('min'); hi ??= o.get('ymax') ?? o.get('max'); } else kind = m.d[0]; }
  const m = toArr(X, v), k = kind === undefined || kind === null ? 'line' : DRAWN[lower(String(kind))], c = colour ? WORDS[lower(String(colour))] || (/^#[0-9a-f]{6}$/i.test(colour) ? lower(colour) : null) : null, n = (x) => (typeof x === 'number' ? x : null);
  need(k && m.d.length <= 20000 && (!colour || c), E.VALUE);
  return new Spark(m.d.map((x) => (typeof x === 'number' ? x : null)), k, c, n(lo), n(hi));
});

// ---- Excel's own two ------------------------------------------------------------------------------------------------------------------------

def('PERCENTOF', '!mm', 'part, everything', 'How large a part is of everything.', (X, a, b) => { const s = (m) => m.d.reduce((n, x) => (isErr(x) ? (() => { throw x; })() : typeof x === 'number' ? n + x : n), 0), all = s(b); return all ? s(a) / all : E.DIV; });
function grouped(X, by, m, keep) { // rows with the same values, as { key, rows }
  const got = new Map(); for (const r of keep) { const l = by.d.slice(r * by.w, (r + 1) * by.w), k = l.map(keyOf).join('\u0000'); let g = got.get(k); if (!g) got.set(k, (g = { l, rows: [] })); g.rows.push(r); } return [...got.values()];
}
/** The numbers a function gets, and what it makes of them. PERCENTOF also gets everything. */
function asked(X, f, vals, c, rows, all) { const part = (l) => new Arr(l.length, 1, l.map((r) => vals.d[r * vals.w + c])); const a = part(rows), v = deref(X, f.n === 2 || f.two ? f.call(X, [a, part(all)]) : f.call(X, [a])); return v instanceof Arr ? v.d[0] ?? null : v; }
const isHead = (m) => m.h > 1 && typeof m.d[0] === 'string' && typeof m.d[m.w] === 'number';
const pick = (X, v, or) => { if (v === undefined || v === null) return or; const n = toArr(X, v).d.map((x) => { x = toNum(x); if (isErr(x)) throw x; return Math.trunc(x); }); return n; };
const order = (l, by, width, extra) => { const k = by.map((n) => { need(n && Math.abs(n) <= width + (extra ? extra.w : 0), E.VALUE); return Math.abs(n) - 1; }); return l.map((g, i) => ({ g, i, k: k.map((c) => (c < width ? g.l[c] : extra.of(g, c - width))) })).sort(sorter(by.map((n) => Math.sign(n)))).map((x) => x.g); };
const allOf = (n) => Array.from({ length: n }, (_, i) => i + 1);
function fieldsOf(X, by, vals, head, which) {
  need(by.h === vals.h, E.VALUE);
  const h = head === undefined ? (isHead(vals) ? 1 : 0) : head; need(h >= 0 && h <= 3, E.VALUE);
  const first = h === 1 || h === 3 ? 1 : 0, keep = [];
  for (let r = first; r < by.h; r++) { if (which) { need(which.h === by.h || which.h === by.h - first, E.VALUE); const b = toBool(which.d[which.h === by.h ? r : r - first]); if (isErr(b)) throw b; if (!b) continue; } keep.push(r); }
  if (!keep.length) throw E.CALC;
  return { keep, first, shown: h === 2 || h === 3 };
}
def('GROUPBY', '!mmf/iiam', 'by, values, function, [headings], [totals], [sort by], [which rows]', 'Totals for each group.', (X, by, vals, f, head, depth = 1, sort, which) => {
  const { keep, first, shown } = fieldsOf(X, by, vals, head, which);
  const memo = new Map(), value = (g, c) => { const k = g; let l = memo.get(k); if (!l) memo.set(k, (l = [])); return (l[c] ??= asked(X, f, vals, c, g.rows, keep)); };
  let l = order(grouped(X, by, vals, keep), pick(X, sort, allOf(by.w)), by.w, { w: vals.w, of: value });
  need(Math.abs(depth) <= by.w, E.VALUE);
  const line = (label, rows) => [...label, ...Array.from({ length: vals.w }, (_, c) => value({ rows }, c))], out = [], up = depth < 0, D = Math.abs(depth);
  if (D > 1) l = order(l, [...allOf(by.w - 1), ...pick(X, sort, [])].filter((n, i, a) => a.indexOf(n) === i), by.w, { w: vals.w, of: value });
  const walk = (list, d) => { // subtotals for the first fields
    if (d >= D - 1) { for (const g of list) out.push([...g.l, ...Array.from({ length: vals.w }, (_, c) => value(g, c))]); return; }
    for (let i = 0; i < list.length;) { let j = i; const k = keyOf(list[i].l[d]); while (j < list.length && keyOf(list[j].l[d]) === k) j++; const some = list.slice(i, j), t = line([...list[i].l.slice(0, d + 1), ...Array(by.w - d - 1).fill('')], some.flatMap((g) => g.rows)); if (up) out.push(t); walk(some, d + 1); if (!up) out.push(t); i = j; }
  };
  walk(l, 0);
  if (D) { const t = line(['Total', ...Array(by.w - 1).fill('')], keep); if (up) out.unshift(t); else out.push(t); }
  if (shown) out.unshift(first ? [...by.d.slice(0, by.w), ...vals.d.slice(0, vals.w)] : [...Array.from({ length: by.w }, (_, i) => `Row Field ${i + 1}`), ...Array.from({ length: vals.w }, (_, i) => `Value ${i + 1}`)]);
  return Arr.of(out);
});
def('PIVOTBY', '!mmmf/iiaiami', 'rows, columns, values, function, [headings], [row totals], [sort rows by], [column totals], [sort columns by], [which rows], [compared with]', 'Totals for each group, with groups across the top.', (X, by, over, vals, f, head, rd = 1, rs, cd = 1, cs, which, rel = 0) => {
  need(by.h === over.h, E.VALUE);
  const { keep, first, shown } = fieldsOf(X, by, vals, head, which);
  const value = (rows, c, r2, c2) => (rows.length ? asked(X, f, vals, c, rows, rel === 1 ? r2 : rel === 2 ? keep : c2) : '');
  const R = order(grouped(X, by, vals, keep), pick(X, rs, allOf(by.w)), by.w, { w: vals.w, of: (g, c) => asked(X, f, vals, c, g.rows, keep) }), C = order(grouped(X, over, vals, keep), pick(X, cs, allOf(over.w)), over.w, { w: vals.w, of: (g, c) => asked(X, f, vals, c, g.rows, keep) });
  need(Math.abs(rd) <= 1 && Math.abs(cd) <= 1, E.VALUE);
  X.book.spend(R.length * C.length * vals.w);
  const cols = C.map((g) => ({ l: g.l, set: new Set(g.rows), rows: g.rows })), all = { l: ['Total', ...Array(over.w - 1).fill('')], set: new Set(keep), rows: keep }, rows = R.map((g) => ({ l: g.l, rows: g.rows })), total = { l: ['Total', ...Array(by.w - 1).fill('')], rows: keep };
  if (cd > 0) cols.push(all); else if (cd < 0) cols.unshift(all);
  if (rd > 0) rows.push(total); else if (rd < 0) rows.unshift(total);
  const out = [];
  for (let i = 0; i < over.w; i++) out.push([...Array(by.w).fill(''), ...cols.flatMap((c) => Array(vals.w).fill(c.l[i]))]);
  if (shown || vals.w > 1) out.push([...(first ? by.d.slice(0, by.w) : Array(by.w).fill('')), ...cols.flatMap(() => (first ? vals.d.slice(0, vals.w) : Array.from({ length: vals.w }, (_, i) => `Value ${i + 1}`)))]);
  for (const r of rows) out.push([...r.l, ...cols.flatMap((c) => { const both = r.rows.filter((x) => c.set.has(x)); return Array.from({ length: vals.w }, (_, i) => value(both, i, c.rows, r.rows)); })]);
  return Arr.of(out);
});

Object.assign(Sheets, { Spark, pivotRead, pivotWrite, pivotTable: pivot, pivotSource: source, PIVOT_PARTS: PARTS, PIVOT_TOTALS: TOTALS, PIVOT_SHOWN: SHOWN });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
