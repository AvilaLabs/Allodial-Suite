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
    for (const m of ['\t', ';', ',', '|']) { const n = lines.map((l) => l.split(m).length - 1), least = Math.min(...n); const score = least > 0 ? 1000 + least - (Math.max(...n) - least) : n[0] ? n.filter((x) => x === n[0]).length : 0; if (score > best) { best = score; mark = m; } }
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
/** What the letters are written in, by the first bytes and by trying. */
const CODES = { 'utf-8': 'Unicode', 'windows-1252': 'Western', 'utf-16le': 'Unicode, two bytes', 'windows-1250': 'Central European', 'windows-1251': 'Cyrillic', 'shift_jis': 'Japanese', gbk: 'Chinese' };
function decode(bytes, code) {
  if (code) return new TextDecoder(code).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
/** What a cell from outside means. 007 and +49 stay as they are, since a number would lose something, and nothing becomes a formula.
 *  01/02/2026 stays too, since nobody can tell which is the day. 08:30 is a time like 10:30. */
function meaning(s) {
  if (s === '') return { v: null };
  if (/^\s*(?:0\d(?!:\d\d)|\+)/.test(s) || /^[='@]/.test(s)) return { v: s };
  const t = Sheets.readTyped(s);
  return isErr(t.v) ? { v: s } : t;
}
const DATE = /^(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4})(?:[ T]+(\d{1,2}):(\d\d)(?::(\d\d)(?:\.\d+)?)?Z?)?$/, COMMA = /^[+-]?(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+,\d+)$/, POINT = /^[+-]?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/, WHOLE = /^[+-]?\d+$/;
/** What a column holds, found by looking at all of it: { type: 'text' | 'number' | 'date' | 'auto', comma, order, unsure }. One value
 *  alone could mislead, such as 3/4 or 007. */
function plan(rows, c) {
  let n = 0, dates = 0, zeros = 0, comma = 0, point = 0, whole = 0, day = false, month = false, year = 0, dot = false, others = 0, head = '';
  for (let r = 0; r < rows.length; r++) {
    const s = rows[r][c]?.trim(); if (!s) continue;
    const m = DATE.exec(s);
    if (r === 0 && !m && !/^[+-]?[\d.,]+$/.test(s)) { head = s; continue; } // most likely a heading
    n++;
    if (m) { dates++; if (m[1].length > 2) year++; else { if (+m[1] > 12) day = true; if (+m[3] > 12) month = true; } if (m[2] === '.') dot = true; continue; }
    if (/^[+-]?0\d+$/.test(s)) zeros++; else if (WHOLE.test(s)) whole++; else if (COMMA.test(s) && !/^[+-]?\d{1,3}(?:\.\d{3})+$/.test(s)) { if (POINT.test(s)) whole++; else comma++; } else if (POINT.test(s)) point++; else if (COMMA.test(s)) whole++; else others++;
  }
  if (!n) return { type: 'auto' };
  if (dates && dates === n) { if (year === n) return { type: 'date', order: 'ymd' }; if (year || (day && month)) return { type: 'text' }; return { type: 'date', order: day || (dot && !month) ? 'dmy' : 'mdy', unsure: !day && !month && !dot }; }
  if (zeros && zeros + whole === n) return { type: 'text', zeros: true };
  if (comma && !point && !others && !dates && !zeros) return { type: 'number', comma: true };
  return { type: 'auto', exact: point > 0 && !others };
}
/** A value of a column, by what is planned for it. */
function planned(s, p) {
  if (s === '') return { v: null };
  if (p.type === 'text') return { v: s };
  if (p.type === 'date') {
    const m = DATE.exec(s.trim()); if (!m) return { v: s };
    const [y, mo, d] = p.order === 'ymd' ? [m[1], m[3], m[4]] : p.order === 'dmy' ? [m[4], m[3], m[1]] : [m[4], m[1], m[3]], Y = y.length < 3 ? +y + (+y < 50 ? 2000 : 1900) : +y, day = Sheets.toSerial(Y, mo - 1, +d), back = Sheets.fromSerial(day);
    if (y.length === 3 || Y < 1900 || back.y !== Y || back.m !== mo - 1 || back.d !== +d || +m[5] > 23 || +m[6] > 59 || +m[7] > 59) return { v: s };
    const k = m[2], two = p.order === 'dmy' ? `dd${k}mm${k}yyyy` : p.order === 'mdy' ? `mm${k}dd${k}yyyy` : `yyyy${k}mm${k}dd`;
    return { v: day + (m[5] ? (+m[5] * 3600 + +m[6] * 60 + +(m[7] || 0)) / 86400 : 0), nf: two + (m[5] ? (m[7] ? ' hh:mm:ss' : ' hh:mm') : '') };
  }
  if (p.type === 'number' || p.comma) { const t = s.trim(), q = p.comma ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, ''); if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(q) && (p.type === 'number' ? !p.comma || COMMA.test(t) || WHOLE.test(t) : true) && Sheets.wholeDigits(q) <= 15) return { v: +q, ...(COMMA.test(t) && /\./.test(t) && { nf: '#,##0.00' }) }; return { v: s }; }
  // 3/4 may be a part, 1-2 a score and 2E10 a name, so without a year or a point they stay as they are.
  if (/^\s*\d{1,4}[-/.]\d{1,4}\s*$/.test(s) && !/^\s*\d+\.\d+\s*$/.test(s)) return { v: s };
  if ((!p.exact && /^\s*\d+[eE]\d+\s*$/.test(s)) || /^\s*[A-Za-z]{3,9}[- ]?\d{1,2}\s*$/.test(s) || /^\s*\d{1,2}[- ]?[A-Za-z]{3,9}\s*$/.test(s)) return { v: s };
  return meaning(s);
}
/** A text as rows, with what each column holds. `o` may say more: { code, mark, columns }. */
function csvRows(bytes, o = {}) {
  const text = decode(bytes, o.code), rows = cells(text, o.mark), wide = rows.reduce((m, l) => Math.max(m, l.length), 0);
  if (wide > COLS) throw new Error('This table has more columns than a sheet can have.');
  const found = Array.from({ length: wide }, (_, c) => plan(rows, c));
  if (found.some((p) => p.comma)) for (const p of found) if (p.unsure) p.order = 'dmy'; // who writes 3,5 writes the day first
  return { rows, wide, columns: found.map((p, c) => ({ ...p, ...o.columns?.[c] })) };
}
/** Puts rows of text into a sheet. */
function csvInto(sheet, { rows, columns }, r0 = 0, c0 = 0) {
  const made = new Map(), widths = [], first = new Map();
  let at = 0; columns.forEach((p, c) => { first.set(c, p.type === 'skip' ? -1 : c0 + at++); });
  rows.forEach((row, r) => {
    row.forEach((s, k) => {
      const c = first.get(k); if (c < 0) return;
      if (s.length > Sheets.LONG) s = s.slice(0, Sheets.LONG);
      const { v, nf } = planned(s, columns[k]);
      if (v === null) return;
      const x = sheet.make(r0 + r, c);
      x.v = x.val = v;
      if (nf) { if (!made.has(nf)) made.set(nf, styleId({ format: nf })); x.s = made.get(nf); }
      if (r < 200) widths[c] = Math.max(widths[c] || 0, Math.min(s.length, 60));
    });
  });
  widths.forEach((n, c) => { if (n > 12) sheet.C.size.set(c, Math.min(360, n * 7 + 16)); });
}
async function readCsv(bytes, name, o) {
  const got = csvRows(bytes, o), book = Book.open(Sheets.blank()), sheet = book.sheets[0];
  if (name) sheet.name = String(name).replace(/\.\w{1,4}$/, '').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || sheet.name;
  csvInto(sheet, got);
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

Object.assign(Sheets, { readCsv, writeCsv, sheetCsv, csvCells: cells, csvRows, csvInto, csvPlanned: planned, CSV_CODES: CODES, meaning, preview, text, imports: { xlsx: Sheets.readXlsx, csv: readCsv, tsv: readCsv }, exports: { xlsx: (b, n) => Sheets.writeXlsx(b, n), csv: writeCsv } });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
