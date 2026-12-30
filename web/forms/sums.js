// What the answers come to, and the answers as a table. Nothing here touches the page.
'use strict';

(() => {
const { listed, FAMILY, asks, fits, nameOf, titleOf, scaleOf, inWords, isScored, isRight, score, read, plural } = Forms;

/** Answers with the oldest first. */
const inTime = (doc) => Object.entries(doc.answers).sort((a, b) => a[1].at - b[1].at || (a[0] < b[0] ? -1 : 1));
/** Every question that has a place in the results: first those of the form, then those that were taken out and still have answers. */
function questions(doc) {
  const uses = Forms.used(doc), all = listed(doc.items).filter(([, o]) => asks(o)), out = listed(doc.items, true).filter(([id, o]) => o.gone && asks(o) && uses.has(id));
  return [...all, ...out];
}

/** A step of 1, 2 or 5 times a power of ten, so that about `most` of them reach from the smallest number to the largest. */
function steps(low, high, most = 10) {
  const raw = (high - low) / most, ten = 10 ** Math.floor(Math.log10(raw || 1)), step = [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= raw * 0.999999) || 1;
  return step;
}
const tidyNumber = (n) => +n.toPrecision(12);
/** How often each number came, in equal steps without leaving out the empty ones. */
function spread(numbers) {
  const low = Math.min(...numbers), high = Math.max(...numbers), whole = numbers.every(Number.isInteger);
  if (whole && high - low <= 12) return Array.from({ length: high - low + 1 }, (_, i) => ({ name: String(low + i), n: numbers.filter((x) => x === low + i).length }));
  if (low === high) return [{ name: String(low), n: numbers.length }];
  let step = steps(low, high); if (whole) step = Math.max(1, step);
  const from = Math.floor(low / step), bars = Array.from({ length: Math.floor(high / step) - from + 1 }, (_, i) => ({ from: tidyNumber((from + i) * step), to: tidyNumber((from + i + 1) * step), n: 0 }));
  for (const x of numbers) bars[Math.max(0, Math.min(bars.length - 1, Math.floor(x / step + 1e-9) - from))].n++;
  return bars.map((b) => ({ name: whole ? (step === 1 ? String(b.from) : `${b.from} to ${b.to - 1}`) : `${b.from} to under ${b.to}`, n: b.n }));
}
const middle = (l) => { const s = [...l].sort((a, b) => a - b), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
const average = (l) => l.reduce((a, b) => a + b, 0) / l.length;
const short = (n) => String(Math.round(n * 100) / 100);

/** What one question comes to. `n` is how many answered it, and `odd` how many answers don't fit the kind it has now. */
function sum(doc, id, answers = inTime(doc)) {
  const o = doc.items[id], got = answers.map(([k, a]) => [k, a.in[id]]).filter(([, v]) => v !== undefined), good = got.filter(([, v]) => fits(o, v)), n = good.length, odd = got.length - n, family = FAMILY[o.kind];
  const out = { id, item: o, title: titleOf(o), n, of: answers.length, odd, family };
  if (family === 'choice') {
    const count = new Map(), other = new Map(); let others = 0;
    for (const [, v] of good) { let own = false; for (const x of v) if (typeof x === 'string') count.set(x, (count.get(x) || 0) + 1); else { own = true; other.set(x.other, (other.get(x.other) || 0) + 1); } if (own) others++; }
    out.bars = listed(o.options, true).filter(([k, x]) => !x.gone || count.has(k)).map(([k, x]) => ({ id: k, name: nameOf(o, 'options', k), n: count.get(k) || 0, gone: !!x.gone, right: !!o.right?.includes(k) }));
    if (o.other || others) out.bars.push({ name: 'Other', n: others, other: true });
    out.others = [...other].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    out.several = good.some(([, v]) => v.length > 1);
  } else if (family === 'scale' || family === 'number') {
    const l = good.map(([, v]) => v);
    if (family === 'scale') { const [from, to] = scaleOf(o), more = [...new Set(l)].filter((x) => x < from || x > to || !Number.isInteger(x)).sort((a, b) => a - b); out.bars = [...Array.from({ length: to - from + 1 }, (_, i) => from + i), ...more].sort((a, b) => a - b).map((x) => ({ name: String(x), n: l.filter((y) => y === x).length, out: more.includes(x) })); } else if (n) out.bars = spread(l);
    if (n) out.numbers = { average: short(average(l)), middle: short(middle(l)), least: short(Math.min(...l)), most: short(Math.max(...l)) };
  } else if (family === 'grid') {
    const rows = listed(o.rows, true), cols = listed(o.cols, true), count = (r, c) => good.filter(([, v]) => v[r]?.includes(c)).length;
    out.cols = cols.filter(([c, x]) => !x.gone || rows.some(([r]) => count(r, c))).map(([c]) => ({ id: c, name: nameOf(o, 'cols', c) }));
    out.rows = rows.filter(([r, x]) => !x.gone || cols.some(([c]) => count(r, c))).map(([r]) => ({ id: r, name: nameOf(o, 'rows', r), n: good.filter(([, v]) => v[r]?.length).length, cells: out.cols.map((c) => count(r, c.id)) }));
  } else {
    const same = new Map();
    for (const [k, v] of good) { const key = family === 'text' ? v.trim() : v; if (!same.has(key)) same.set(key, []); same.get(key).push(k); }
    out.texts = [...same].map(([v, l]) => ({ text: inWords(o, v), v, n: l.length, ids: l }));
    if (family !== 'text') out.texts.sort((a, b) => (a.v < b.v ? -1 : 1));
  }
  if (doc.form.quiz && isScored(o)) out.right = good.filter(([, v]) => isRight(o, v)).length;
  return out;
}
/** The points of everybody, for a quiz. */
function points(doc, answers = inTime(doc)) {
  if (!doc.form.quiz || !questions(doc).some(([, o]) => !o.gone && isScored(o)) || !answers.length) return null;
  const l = answers.map(([, a]) => score(doc, a.in)), got = l.map((s) => s.got), of = Math.max(...l.map((s) => s.of));
  return { average: short(average(got)), middle: short(middle(got)), least: short(Math.min(...got)), most: short(Math.max(...got)), of, same: l.every((s) => s.of === of), bars: spread(got) };
}

// ---- a table -----------------------------------------------------------------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');
const moment = (t) => { if (!t) return ''; const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
/** One row for each answer. A column is { title, kind, of }, where `of` is the question, and a cell is a text or a number. */
function table(doc) {
  const answers = inTime(doc), qs = questions(doc), cols = [{ title: 'Time', kind: 'moment' }], uses = Forms.used(doc);
  const quiz = doc.form.quiz && qs.some(([, o]) => !o.gone && isScored(o));
  if (quiz) cols.push({ title: 'Points', kind: 'number' });
  for (const [id, o] of qs) {
    const title = titleOf(o) + (o.gone ? ' (deleted from the form)' : '');
    if (o.kind === 'grid') { for (const [r, x] of listed(o.rows, true)) if (!x.gone || uses.get(id)?.has(r)) cols.push({ title: `${title} [${nameOf(o, 'rows', r)}]`, kind: 'text', of: id, row: r }); } else cols.push({ title, kind: { number: 'number', scale: 'number', date: 'date' }[FAMILY[o.kind]] || 'text', of: id });
  }
  const odd = answers.some(([, a]) => a.left); if (odd) cols.push({ title: 'What didn’t fit the form', kind: 'text' });
  const rows = answers.map(([k, a]) => ({ id: k, cells: cols.map((c) => {
    if (c.kind === 'moment') return moment(a.at);
    if (!c.of) return c.title === 'Points' && c.kind === 'number' ? score(doc, a.in).got : Object.values(a.left || {}).map(([q, t]) => `${q}: ${t}`).join('\n');
    const o = doc.items[c.of], v = a.in[c.of];
    if (v === undefined) return '';
    if (c.row) return typeof v === 'object' && !Array.isArray(v) && v[c.row] ? listed(o.cols, true).filter(([x]) => v[c.row].includes(x)).map(([x]) => nameOf(o, 'cols', x)).join('; ') : '';
    return typeof v === 'number' ? v : c.kind === 'date' && typeof v === 'string' ? v : inWords(o, v, '; ');
  }) }));
  return { cols, rows };
}
/** A text that a spreadsheet would run as a formula gets a ' in front. */
const guarded = (s) => (/^[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(s) || /^[\t\r\n]/.test(s) ? `'${s}` : s);
const cell = (v, guard) => { const s = typeof v === 'number' ? String(v) : guard ? guarded(v) : v; return /["\n\r,;]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function csv(doc, guard = true) { const { cols, rows } = table(doc); return [cols.map((c) => c.title), ...rows.map((r) => r.cells)].map((l) => l.map((v) => cell(v, guard)).join(',')).join('\r\n') + '\r\n'; }

const asCsv = async (bytes) => new Blob(['\ufeff', csv(read(bytes))], { type: 'text/csv;charset=utf-8' });
/** A spreadsheet, made by Sheets if it is loaded. It is told what each column has, so a text can't become a formula there. */
async function asSheet(bytes, name) {
  const S = globalThis.Sheets, doc = read(bytes);
  if (!S?.readCsv) return null;
  const columns = table(doc).cols.map((c) => (c.kind === 'moment' || c.kind === 'date' ? { type: 'date', order: 'ymd' } : { type: c.kind === 'number' ? 'number' : 'text' }));
  return new Blob([await S.readCsv(new TextEncoder().encode(csv(doc, false)), name || doc.form.title || 'Answers', { mark: ',', code: 'utf-8', columns })], { type: 'application/octet-stream' });
}
Object.assign(Forms.exports, { csv: asCsv, alsheet: asSheet });
Forms.sums = { inTime, questions, sum, points, table, csv, moment, guarded, spread, plural };
})();
