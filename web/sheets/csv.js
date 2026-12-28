// Tables as plain text, in and out. Nothing here touches the page.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./xlsx.js') : globalThis.Sheets;
const { ROWS, COLS, Book, styleOf, styleId, isErr, plain, show } = Sheets;

/** Cuts a text into rows. The mark between the cells is found by looking which one comes the same number of times in each line. */
function cells(text, mark) {
  if (!mark) {
    const lines = strip(text.slice(0, 20000)).split(/\r\n?|\n/).slice(0, 30).filter(Boolean);
    let best = -1;
    for (const m of ['\t', ',', ';', '|']) { const n = lines.map((l) => l.split(m).length - 1), least = Math.min(...n); const score = least > 0 ? 1000 + least - (Math.max(...n) - least) : n[0] ? n.filter((x) => x === n[0]).length : 0; if (score > best) { best = score; mark = m; } }
  }
  const rows = [[]];
  let i = 0, row = rows[0];
  const n = text.length;
  while (i < n) {
    if (text[i] === '"') {
      let s = '', j = i + 1;
      for (;;) { const k = text.indexOf('"', j); if (k < 0) { s += text.slice(j); i = n; break; } if (text[k + 1] === '"') { s += text.slice(j, k + 1); j = k + 2; continue; } s += text.slice(j, k); i = k + 1; break; }
      while (i < n && text[i] !== mark && text[i] !== '\n' && text[i] !== '\r') s += text[i++];
      row.push(s);
    } else { let j = i; while (j < n && text[j] !== mark && text[j] !== '\n' && text[j] !== '\r') j++; row.push(text.slice(i, j)); i = j; }
    if (i >= n) break;
    if (text[i] === mark) { i++; if (i >= n) row.push(''); continue; }
    i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
    if (i < n) { rows.push((row = [])); if (rows.length > ROWS) throw new Error('This table has more rows than a sheet can have.'); }
  }
  return rows;
}
const strip = (s) => s.replace(/"(?:[^"]|"")*"/g, '');
function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
/** What a cell from outside means. 007 and +49 stay as they are, since a number would lose something, and nothing becomes a formula. */
function meaning(s) {
  if (s === '') return { v: null };
  if (/^\s*(?:0\d|\+)/.test(s) || /^[='@]/.test(s)) return { v: s };
  const t = Sheets.readTyped(s);
  return isErr(t.v) ? { v: s } : t;
}
async function readCsv(bytes, name) {
  const rows = cells(decode(bytes)), book = Book.open(Sheets.blank()), sheet = book.sheets[0];
  if (name) sheet.name = String(name).replace(/\.\w{1,4}$/, '').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || sheet.name;
  const made = new Map(), widths = [];
  rows.forEach((row, r) => {
    if (row.length > COLS) throw new Error('This table has more columns than a sheet can have.');
    row.forEach((s, c) => {
      if (s.length > Sheets.LONG) s = s.slice(0, Sheets.LONG);
      const { v, nf } = meaning(s);
      if (v === null) return;
      const x = sheet.make(r, c);
      x.v = x.val = v;
      if (nf) { if (!made.has(nf)) made.set(nf, styleId({ format: nf })); x.s = made.get(nf); }
      if (r < 200) widths[c] = Math.max(widths[c] || 0, Math.min(s.length, 60));
    });
  });
  widths.forEach((n, c) => { if (n > 12) sheet.C.size.set(c, Math.min(360, n * 7 + 16)); });
  return book.bytes();
}

/** One sheet as text. Numbers are written in full and dates as 2026-12-28. A text that another program would take for a formula gets a '
 *  in front, and `guarded` counts them. */
function sheetCsv(book, sheet, mark = ',') {
  book.run();
  const [h, w] = sheet.used(true), out = [];
  let guarded = 0;
  for (let r = 0; r < h; r++) {
    const l = [];
    for (let c = 0; c < w; c++) {
      const v = book.read(sheet, r, c);
      let s = '';
      if (typeof v === 'number') { const f = styleOf(sheet.styleId(r, c)).format; s = Sheets.isDate(f) && v >= 0 ? show(v, v < 1 || /^\[/.test(f) ? '[h]:mm:ss' : v % 1 ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd').text : plain(v); } else if (typeof v === 'boolean') s = v ? 'TRUE' : 'FALSE'; else if (isErr(v)) s = v.code; else if (v) { s = v; if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d.,]+$/.test(s)) { s = "'" + s; guarded++; } }
      l.push(s.includes(mark) || /["\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    }
    out.push(l.join(mark));
  }
  return { text: out.join('\r\n') + (out.length ? '\r\n' : ''), guarded };
}
async function writeCsv(bytes) { const b = Book.open(bytes); return new Blob(['\ufeff', sheetCsv(b, b.sheets[0]).text], { type: 'text/csv;charset=utf-8' }); }

// ---- for Drive --------------------------------------------------------------------------------------------------------------------

/** The first rows as they look, for the small picture. */
function preview(bytes) {
  const b = Book.open(bytes), s = b.sheets.find((x) => x.used(true)[0]) || b.sheets[0], [h, w] = s.used(true), rows = [];
  for (let r = 0; rows.length < 12 && r < h; r++) { if (s.hidden(r)) continue; const l = []; for (let c = 0; l.length < 6 && c < w; c++) if (s.C.sizeAt(c)) l.push(Sheets.shownText(s, r, c).slice(0, 40)); rows.push(l); }
  return { rows };
}
/** Everything that can be read in the file, for searching. */
function text(bytes) {
  const b = Book.open(bytes), out = [];
  b.run(performance.now() + 3000);
  for (const s of b.sheets) { out.push(s.name); s.each((x) => { if (typeof x.val === 'string') out.push(x.val); else if (x.val !== null && !isErr(x.val) && !x.dirty) out.push(Sheets.shownText(s, x.r, x.c)); if (x.n) out.push(x.n); }); for (const c of s.charts.values()) if (c.title) out.push(c.title); }
  return out.join('\n');
}

Object.assign(Sheets, { readCsv, writeCsv, sheetCsv, csvCells: cells, meaning, preview, text, imports: { xlsx: Sheets.readXlsx, csv: readCsv, tsv: readCsv }, exports: { xlsx: (b, n) => Sheets.writeXlsx(b, n), csv: writeCsv } });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
