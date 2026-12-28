// Files of Excel, in and out. A file is never trusted: it is read by a small reader of its own that knows no entities or outside
// references, and only so much of it is unpacked. Nothing here touches the page.
'use strict';

(() => {
const node = typeof module !== 'undefined';
const Sheets = node ? require('./excel.js') : globalThis.Sheets;
const zipper = () => (node ? require('../zip.js') : Zip);
const { ROWS, COLS, E, isErr, colName, colIndex, cellName, styleOf, styleId, Book } = Sheets;

const MOST = 200 << 20, ALL = 400 << 20; // bytes in one part, and in all that are read

// ---- XML ------------------------------------------------------------------------------------------------------------------------

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plainText = (s) => (s.includes('&') ? s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, x, d, n) => { if (n) return NAMED[n] ?? all; const c = x ? parseInt(x, 16) : +d; return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; }) : s);
const TAG = /<(?:!--[^]*?-->|!\[CDATA\[([^]*?)\]\]>|[?!][^>]*>|(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>)/g;
/** Goes through a text and calls open(name, attributes), text(string) and close(name). The part of a name before the colon is left out. */
function walk(xml, open, text, close) {
  TAG.lastIndex = 0;
  let at = 0, m;
  const re = new RegExp(TAG.source, 'g');
  while ((m = re.exec(xml))) {
    if (text && m.index > at) text(plainText(xml.slice(at, m.index)));
    at = re.lastIndex;
    if (m[1] !== undefined) { text?.(m[1]); continue; }
    if (m[3] === undefined) continue;
    const i = m[3].indexOf(':'), name = i < 0 ? m[3] : m[3].slice(i + 1);
    if (m[2]) { close?.(name); continue; }
    open(name, m[4]);
    if (m[5]) close?.(name);
  }
}
const att = (s, name) => { const m = new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(s); return m ? plainText(m[1] ?? m[2]) : undefined; };
const on = (v) => v !== undefined && v !== '0' && v !== 'false';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`);
/** Characters XML can't have are written as _x0007_. */
const escText = (s) => esc(s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|\r/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`));
const unescText = (s) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

// ---- names of functions -------------------------------------------------------------------------------------------------------------

// Excel writes functions that came after 2007 with a mark in front.
const NEW = new Set('ACOT ACOTH AGGREGATE ARABIC ARRAYTOTEXT BASE BETA.DIST BETA.INV BINOM.DIST BINOM.DIST.RANGE BINOM.INV BITAND BITLSHIFT BITOR BITRSHIFT BITXOR BYCOL BYROW CEILING.MATH CEILING.PRECISE CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST CHOOSECOLS CHOOSEROWS COMBINA CONCAT CONFIDENCE.NORM CONFIDENCE.T COT COTH COVARIANCE.P COVARIANCE.S CSC CSCH DAYS DECIMAL DROP ERF.PRECISE ERFC.PRECISE EXPAND EXPON.DIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FLOOR.MATH FLOOR.PRECISE FORECAST.LINEAR FORMULATEXT GAMMA GAMMA.DIST GAMMA.INV GAMMALN.PRECISE GAUSS HSTACK HYPGEOM.DIST IFNA IFS IMCOSH IMCOT IMCSC IMCSCH IMSEC IMSECH IMSINH IMTAN ISFORMULA ISOMITTED GROUPBY PERCENTOF PIVOTBY REGEXEXTRACT REGEXREPLACE REGEXTEST ISOWEEKNUM LAMBDA LET LOGNORM.DIST LOGNORM.INV MAKEARRAY MAP MAXIFS MINIFS MODE.MULT MODE.SNGL MUNIT NEGBINOM.DIST NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NUMBERVALUE PDURATION PERCENTILE.EXC PERCENTILE.INC PERCENTRANK.EXC PERCENTRANK.INC PERMUTATIONA PHI POISSON.DIST QUARTILE.EXC QUARTILE.INC RANDARRAY RANK.AVG RANK.EQ REDUCE RRI SCAN SEC SECH SEQUENCE SHEET SHEETS SKEW.P SORTBY STDEV.P STDEV.S SWITCH T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TAKE TEXTAFTER TEXTBEFORE TEXTJOIN TEXTSPLIT TOCOL TOROW TRIMRANGE UNICHAR UNICODE UNIQUE VALUETOTEXT VAR.P VAR.S VSTACK WEIBULL.DIST WRAPCOLS WRAPROWS XLOOKUP XMATCH XOR Z.TEST FILTER SORT'.split(' '));
const WS = new Set(['FILTER', 'SORT']);
/** A formula the way it is written in the file. */
function formulaOut(f, r, c, names, plain) {
  if (f.wrong) return f.raw;
  const own = new Set(), go = (t) => { if (!t || typeof t !== 'object') return; if (t.t === 'call' && (t.f === 'LET' || t.f === 'LAMBDA')) t.args.forEach((a, i) => { if (a.t === 'name' && (t.f === 'LAMBDA' ? i < t.args.length - 1 : i % 2 === 0 && i < t.args.length - 1)) own.add(a.v.toLowerCase()); }); for (const k of ['a', 'b', 'f']) if (typeof t[k] === 'object') go(t[k]); (t.args || t.all || []).forEach(go); };
  if (/\b(LET|LAMBDA)\(/.test(f.key)) go(f.tree);
  let s = '';
  const p = f.parts;
  for (let i = 0; i < p.length; i++) {
    if (typeof p[i] === 'string') { // the marks # and @ are functions in the file
      let t = p[i];
      if (i && typeof p[i - 1] !== 'string' && /^#(?![A-Za-z])/.test(t)) t = t.slice(1);
      if (typeof p[i + 1] === 'object' && /@$/.test(t)) t = t.slice(0, -1);
      s += t.replace(/"(?:[^"]|"")*"?|([A-Za-z_\\\u0080-\uffff][\w.?\\\u0080-\uffff]*)(\s*\()?/g, (all, w, call) => (w === undefined ? all : own.has(w.toLowerCase()) ? `_xlpm.${all}` : call && NEW.has(w) ? `_xlfn.${WS.has(w) ? '_xlws.' : ''}${all}` : all));
      continue;
    }
    const t = Sheets.refText(p[i], r, c, names), next = p[i + 1], before = p[i - 1];
    s += typeof next === 'string' && /^#(?![A-Za-z])/.test(next) ? `_xlfn.ANCHORARRAY(${t})` : typeof before === 'string' && /@$/.test(before) && !plain ? `_xlfn.SINGLE(${t})` : t;
  }
  return s;
}
const formulaIn = (s) => s.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|~|_xlfn\.ANCHORARRAY\(([^()]*)\)|_xlfn\.SINGLE\(([^()]*)\)|_xl(?:fn|ws|pm|udf)\./gi, (all, a, b) => (all[0] === '"' || all[0] === "'" ? all : all === '~' ? ',' : a !== undefined ? a + '#' : b !== undefined ? '@' + b : ''));

/** Before 2019 a range where one value belongs meant the one in the same row or column. Excel puts an @ there now, and so does this. */
function oldStyle(f, known) {
  if (f.wrong || !f.refs.some((x) => x.k !== 'cell')) return f;
  const at = new Set();
  const go = (t, one) => {
    if (!t || typeof t !== 'object') return;
    switch (t.t) {
      case 'ref': if (one && f.parts[t.i].k !== 'cell') at.add(t.i); return;
      case 'bin': go(t.a, one !== null); go(t.b, one !== null); return;
      case 'un': case 'pct': go(t.a, one !== null); return;
      case 'group': go(t.a, one); return;
      case 'call': {
        const d = Sheets.FUNCTIONS.get(t.f);
        t.args.forEach((a, i) => { const k = t.f === 'IF' ? (i ? 'x' : 'v') : d ? d.kind(i) : 'a'; go(a, one === null || k === 'm' ? null : 'nitbve'.includes(k) ? true : k === 'x' ? one : false); });
      }
    }
  };
  go(f.tree, true);
  if (!at.size) return f;
  const parts = [];
  f.parts.forEach((p, i) => { if (!at.has(i)) return parts.push(p); if (typeof parts.at(-1) === 'string') parts.push(parts.pop() + '@'); else parts.push('@'); parts.push(p); });
  return Sheets.makeFormula(parts, known);
}

// ---- reading --------------------------------------------------------------------------------------------------------------------------

const damaged = () => new Error('This Excel file is damaged and can’t be opened.');
/** An Excel file as a sheet. `left` is a list that gets, in a few words each, what the file has that isn't in the sheet. */
async function readXlsx(bytes, name, { left } = {}) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an old .xls file or one with a password. Save it as .xlsx without a password first.');
  let parts;
  try { parts = await zipper().unzip(bytes, { most: MOST }); } catch { throw damaged(); }
  let sum = 0;
  const get = async (path) => { const f = parts.get(path) || parts.get([...parts.keys()].find((k) => k.toLowerCase() === path.toLowerCase())); if (!f) return null; const b = await f().catch(() => { throw damaged(); }); if ((sum += b.length) > ALL) throw new Error('This file is too large to open.'); return new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(b); };
  const links = async (path, far) => { const i = path.lastIndexOf('/'), x = await get(`${path.slice(0, i)}/_rels${path.slice(i)}.rels`), out = new Map(); if (x) walk(x, (n, a) => { if (n === 'Relationship' && att(a, 'TargetMode') === 'External') far?.set(att(a, 'Id'), att(a, 'Target') || ''); else if (n === 'Relationship') { const t = att(a, 'Target') || ''; out.set(att(a, 'Id'), { type: (att(a, 'Type') || '').split('/').pop(), path: t[0] === '/' ? t.slice(1) : resolvePath(path.slice(0, i), t) }); } }); return out; };
  let main = 'xl/workbook.xml';
  const top = await get('_rels/.rels');
  if (top) walk(top, (n, a) => { if (n === 'Relationship' && /officeDocument$/.test(att(a, 'Type') || '')) main = (att(a, 'Target') || main).replace(/^\//, ''); });
  const wb = await get(main);
  if (!wb) throw parts.has('content.xml') ? new Error('This is an OpenDocument file. Save it as .xlsx first.') : damaged();
  const rel = await links(main), list = [], names = [];
  let days = 0, inName = null, loops = 0, shown = false;
  walk(wb, (n, a) => { if (n === 'sheet') list.push({ name: att(a, 'name') || 'Sheet', rid: att(a, 'id'), hidden: att(a, 'state') }); else if (n === 'workbookPr') days = on(att(a, 'date1904')) ? 1462 : 0; else if (n === 'calcPr') { shown = att(a, 'fullPrecision') === '0'; if (on(att(a, 'iterate'))) loops = +(att(a, 'iterateCount') || 100); } else if (n === 'definedName') { inName = { name: att(a, 'name'), sheet: att(a, 'localSheetId'), hidden: on(att(a, 'hidden')), text: '' }; names.push(inName); } }, (t) => { if (inName) inName.text += t; }, (n) => { if (n === 'definedName') inName = null; });
  const other = (type) => [...rel.values()].find((r) => r.type === type)?.path;
  const theme = readTheme(await get(other('theme') || 'xl/theme/theme1.xml')), look = readStyles((await get(other('styles') || 'xl/styles.xml')) || '', theme);
  const strings = readStrings((await get(other('sharedStrings') || 'xl/sharedStrings.xml')) || '');

  const book = new Book(), used = new Set(), kind = (s) => rel.get(s.rid)?.type, pages = list.filter((s) => /^(worksheet|chartsheet)$/.test(kind(s)));
  if (!pages.length) throw damaged();
  pages.forEach((s, i) => { // names that are free, and there before any formula is read
    let n = s.name.slice(0, 100);
    for (let k = 2; used.has(n.toLowerCase()); k++) n = `${s.name} ${k}`;
    used.add(n.toLowerCase());
    s.sheet = book.addSheet(String(i + 1), { ...Sheets.emptySheet(), name: n, order: 'V' + orderKey(i) });
  });
  const lost = new Sheets.excel.Left(WORDS), known = new Map();
  for (const n of names) if (n.name && !/^_xlnm\./i.test(n.name)) { const k = n.name.toLowerCase(), text = n.text.trim(), was = known.get(k); if (!was) known.set(k, { text, far: /\[\d+\]/.test(text), on: new Set() }); else if (was.text !== text && n.sheet !== undefined) was.on.add(list[+n.sheet]); }
  const people = new Map(), who = other('person'); if (who) walk((await get(who)) || '', (n, a) => { if (n === 'person') people.set(att(a, 'id'), (att(a, 'displayName') || '').slice(0, 100)); });
  // Tables first, because formulas on any sheet may name their columns.
  const tables = new Map();
  for (const s of pages) { s.path = rel.get(s.rid).path; s.links = await links(s.path, (s.far = new Map())); for (const r of s.links.values()) if (r.type === 'table') { const t = readTable(await get(r.path) || ''); if (t) { t.sheet = s.sheet; tables.set(t.name.toLowerCase(), t); (s.tables ??= []).push(t); } } }
  for (const s of pages) {
    const x = await get(s.path);
    if (!x) throw damaged();
    const notes = [...s.links.values()].find((r) => r.type === 'comments');
    s.over = new Sheets.excel.Over(book, s.sheet, WORDS, look.dxfs, theme, lost);
    readSheet(book, s.sheet, x, { strings, look, days, tables, lost, over: s.over, known, page: s });
    let told = new Set(); for (const r of s.links.values()) if (r.type === 'threadedComment') told = Sheets.excel.talksIn(s.sheet, (await get(r.path)) || '', people, WORDS);
    lost.add('pivots', [...s.links.values()].filter((r) => r.type === 'pivotTable').length); if (/hidden$/i.test(s.hidden || '')) lost.add('hidden');
    if (left && !lost.controls) for (const r of s.links.values()) if (r.type === 'vmlDrawing') lost.old((await get(r.path).catch(() => '')) || '');
    lost.sheet(s.sheet, s.far);
    if (notes) readNotes(s.sheet, (await get(notes.path)) || '', told);
    for (const r of s.links.values()) if (r.type === 'drawing') { const d = await links(r.path); if (left) lost.drawing((await get(r.path)) || ''); for (const c of d.values()) if (c.type === 'chartEx') lost.add('charts'); else if (c.type === 'chart') { const v = Sheets.excel.chartIn(book, s.sheet, (await get(c.path)) || '', WORDS); if (v) { v.at = place(((await get(r.path)) || ''), [...d].find(([, q]) => q === c)[0], s.sheet); if (kind(s) === 'chartsheet') v.at = { x: 20, y: 20, w: 900, h: 540 }; s.sheet.charts.set(`c${s.sheet.charts.size + 1}`, v); } else lost.add('charts'); } }
  }
  for (const n of names) if (n.name && n.sheet !== undefined && /^_xlnm\.Print_/i.test(n.name)) {
    const s = pages.find((p) => p === list[+n.sheet]); if (!s) continue;
    const t = n.text.split(/,(?=(?:[^']*'[^']*')*[^']*$)/).map((q) => q.slice(q.lastIndexOf('!') + 1));
    if (/Area$/i.test(n.name)) s.over.area = area(t[0]); else for (const q of t) { const m = /^\$?(\d+):\$?(\d+)$/.exec(q); if (m && m[1] === '1') s.over.heads = Math.min(100, +m[2]); }
  }
  let ran = false;
  for (const s of pages) {
    for (const t of s.tables || []) {
      const of = { range: { r1: t.r1, c1: t.c1, r2: t.r2 - t.foot, c2: t.c2 }, ...t.filter }, id = `t${s.sheet.things.tables.size + 1}`, x = { name: t.name, look: t.look, ...(!t.head && { bare: true }), ...(t.foot && { total: true }), ...(!t.band && { band: false }) };
      if (t.columns?.length) { if (!ran) { ran = true; book.relink(); book.all(); book.run(); } s.over.columns = t.columns; const c = s.over.filterFor(of.range); if (Object.keys(c).length) { x.columns = c; for (let r = t.r1 + 1; r <= t.r2; r++) s.sheet.R.hidden.delete(r); } }
      s.sheet.things.tables.set(id, book.readThing(s.sheet, { ...x, on: [book.rangeOut(s.sheet, t)] }));
      if (s.sheet.filter && s.sheet.filter.range.r1 === t.r1 && s.sheet.filter.range.c1 === t.c1) s.sheet.filter = null;
    }
    if (s.sheet.filter && s.over.columns) { if (!ran) { ran = true; book.relink(); book.all(); book.run(); } const { range } = s.sheet.filter, c = s.over.filterFor(range); if (Object.keys(c).length) { s.sheet.filter = book.readFilter(s.sheet, { range: book.rangeOut(s.sheet, range), columns: c }); for (let r = range.r1 + 1; r <= range.r2; r++) s.sheet.R.hidden.delete(r); } }
    s.over.end();
    for (const v of s.sheet.charts.values()) v.lateSkip?.();
  }
  if (loops) { const s = pages[0].sheet; s.things.page.set('p', { ...s.things.page.get('p'), loops }); }
  for (const n of names) {
    if (!n.name || /^_xlnm\./i.test(n.name) || book.names.has(n.name.toLowerCase()) || !/^[A-Za-z_\\\u0080-\uffff][\w.\\\u0080-\uffff]{0,254}$/.test(n.name) || /\[\d+\]/.test(n.text)) continue;
    const f = Sheets.parse(formulaIn(n.text), 0, 0, book.sheetId, book.formulas);
    if (f.wrong || f.parts.some((p) => p.k === 'gone')) continue;
    book.names.set(n.name.toLowerCase(), { name: n.name, src: Sheets.encode(f, book.sheets[0].id, 0, 0, book.places), f });
  }
  if (Array.isArray(left)) {
    if ([...parts.keys()].some((k) => /(^|\/)vbaProject\.bin$/i.test(k)) || list.some((s) => /macrosheet$/i.test(kind(s) || ''))) lost.add('macros');
    lost.add('dialogs', list.filter((s) => /^dialogsheet$/i.test(kind(s) || '')).length); if (shown) lost.add('shown'); if ([...parts.keys()].some((k) => /^_xmlsignatures\/.*\.xml$/i.test(k))) lost.add('signed');
    lost.add([...parts.keys()].some((k) => /richData\/richValueRel\.xml$/i.test(k)) ? 'pictures' : 'kinds', lost.n.live || 0); lost.add('same', new Set(pages.flatMap((s) => [...(s.same || [])])).size);
    const far = other('connections'); if (far) walk((await get(far)) || '', (n) => { if (n === 'connection') lost.add('data'); });
    left.push(...lost.words());
  }
  return new TextEncoder().encode(book.save());
}
const orderKey = (i) => String(i + 1).padStart(4, '0').replace(/0$/, '0V');
function resolvePath(dir, t) { const out = dir.split('/'); for (const p of t.split('/')) if (p === '..') out.pop(); else if (p !== '.') out.push(p); return out.join('/'); }

function readTheme(x) {
  const c = {}; let key = null;
  if (x) walk(x, (n, a) => { if (/^(dk1|lt1|dk2|lt2|accent[1-6])$/.test(n)) key = n; else if (key && !c[key] && (n === 'srgbClr' || n === 'sysClr')) c[key] = '#' + (att(a, n === 'sysClr' ? 'lastClr' : 'val') || '000000').toLowerCase(); });
  const d = { lt1: '#ffffff', dk1: '#000000', lt2: '#e7e6e6', dk2: '#44546a', accent1: '#4472c4', accent2: '#ed7d31', accent3: '#a5a5a5', accent4: '#ffc000', accent5: '#5b9bd5', accent6: '#70ad47' };
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((k) => (/^#[0-9a-f]{6}$/.test(c[k]) ? c[k] : d[k]));
}
const INDEXED = ['000000', 'ffffff', 'ff0000', '00ff00', '0000ff', 'ffff00', 'ff00ff', '00ffff', '000000', 'ffffff', 'ff0000', '00ff00', '0000ff', 'ffff00', 'ff00ff', '00ffff', '800000', '008000', '000080', '808000', '800080', '008080', 'c0c0c0', '808080', '9999ff', '993366', 'ffffcc', 'ccffff', '660066', 'ff8080', '0066cc', 'ccccff', '000080', 'ff00ff', 'ffff00', '00ffff', '800080', '800000', '008080', '0000ff', '00ccff', 'ccffff', 'ccffcc', 'ffff99', '99ccff', 'ff99cc', 'cc99ff', 'ffcc99', '3366ff', '33cccc', '99cc00', 'ffcc00', 'ff9900', 'ff6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
function colour(a, theme) {
  const rgb = att(a, 'rgb'), t = att(a, 'theme'), i = att(a, 'indexed'), tint = +(att(a, 'tint') || 0);
  let c = rgb && /^[0-9a-f]{6,8}$/i.test(rgb) ? '#' + rgb.slice(-6).toLowerCase() : t !== undefined ? theme[+t] : i !== undefined && INDEXED[+i] ? '#' + INDEXED[+i] : null;
  if (c && tint) { // lighter or darker by a part
    let [r, g, b] = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16) / 255);
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, m = Math.max(0, Math.min(1, tint < 0 ? l * (1 + tint) : l + (1 - l) * tint)), s = hi === lo ? 0 : (hi - lo) / (1 - Math.abs(2 * l - 1)), k = s * (1 - Math.abs(2 * m - 1));
    const h = (v) => (hi === lo ? m : m + ((v - lo) / (hi - lo) - 0.5) * k);
    c = '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, h(v))) * 255).toString(16).padStart(2, '0')).join('');
  }
  return c;
}
const FORMATS = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '$#,##0;-$#,##0', 6: '$#,##0;[Red]-$#,##0', 7: '$#,##0.00;-$#,##0.00', 8: '$#,##0.00;[Red]-$#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm', 37: '#,##0;(#,##0)', 38: '#,##0;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_($* #,##0_);_($* (#,##0);_($* "-"_);_(@_)', 43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@' };
const EDGES = { thin: 'thin', hair: 'dotted', dotted: 'dotted', dashed: 'dashed', dashDot: 'dashed', dashDotDot: 'dashed', medium: 'medium', mediumDashed: 'dashed', mediumDashDot: 'dashed', mediumDashDotDot: 'dashed', slantDashDot: 'dashed', thick: 'thick', double: 'double' };
function readStyles(x, theme) {
  const numFmts = { ...FORMATS }, dxfs = [], fonts = [], fills = [], borders = [], xfs = [], stack = [];
  let cur = null, side = null, xf = null;
  walk(x, (n, a) => {
    const up = stack[stack.length - 1]; stack.push(n);
    if (n === 'dxf' && up === 'dxfs') dxfs.push(cur = {});
    else if (stack[1] === 'dxfs' && cur) { if (up === 'font') { const y = att(a, 'val') !== '0'; if (n === 'b') cur.bold = y; else if (n === 'i') cur.italic = y; else if (n === 'u') cur.underline = att(a, 'val') !== 'none'; else if (n === 'strike') cur.strike = y; else if (n === 'color') cur.color = colour(a, theme); } else if (n === 'numFmt') cur.format = att(a, 'formatCode'); else if (n === 'bgColor' || (n === 'fgColor' && !cur.fill)) cur.fill = colour(a, theme) || cur.fill; else if (up === 'border') { side = { start: 'left', end: 'right' }[n] || n; const k = EDGES[att(a, 'style')]; if (k && /^(left|right|top|bottom)$/.test(side)) cur[side] = `${k} #000000`; else side = null; } else if (n === 'color' && side && cur[side]) { const c = colour(a, theme); if (c) cur[side] = cur[side].split(' ')[0] + ' ' + c; } }
    else if (n === 'numFmt' && up === 'numFmts') numFmts[att(a, 'numFmtId')] = att(a, 'formatCode');
    else if (n === 'font' && up === 'fonts') fonts.push(cur = {});
    else if (n === 'fill' && up === 'fills') fills.push(cur = {});
    else if (n === 'border' && up === 'borders') borders.push(cur = on(att(a, 'diagonalUp')) || on(att(a, 'diagonalDown')) ? { way: true } : {});
    else if (up === 'font' && cur && stack[0] === 'styleSheet' && stack[1] === 'fonts') { if (n === 'b' && att(a, 'val') !== '0') cur.bold = true; else if (n === 'i' && att(a, 'val') !== '0') cur.italic = true; else if (n === 'u' && att(a, 'val') !== 'none') cur.underline = true; else if (n === 'strike' && att(a, 'val') !== '0') cur.strike = true; else if (n === 'sz') cur.size = Math.round(+att(a, 'val')); else if (n === 'color') { if (att(a, 'theme') !== '1' || att(a, 'tint')) cur.color = colour(a, theme); } else if (n === 'name') { const f = att(a, 'val') || ''; if (/^(symbol|webdings|marlett|wingdings.*)$/i.test(f)) cur.symbol = true; if (/courier|consol|mono|menlo/i.test(f)) cur.font = 'mono'; else if (/times|georgia|garamond|cambria|serif|palatino|book antiqua/i.test(f) && !/sans/i.test(f)) cur.font = 'serif'; } }
    else if (stack[1] === 'fills' && cur) { if (n === 'patternFill') cur.kind = att(a, 'patternType'); else if (n === 'gradientFill') cur.kind = 'solid'; else if (n === 'color' && up === 'stop') cur.fill ??= colour(a, theme); else if (n === 'fgColor') cur.fill = colour(a, theme); }
    else if (stack[1] === 'borders' && cur) { if (n === 'diagonal' && cur.way && EDGES[att(a, 'style')]) cur.slant = true; if (up === 'border') { side = { start: 'left', end: 'right' }[n] || n; const k = EDGES[att(a, 'style')]; if (k && /^(left|right|top|bottom)$/.test(side)) cur[side] = `${k} #000000`; else side = null; } else if (n === 'color' && side) { const c = colour(a, theme); if (c) cur[side] = cur[side].split(' ')[0] + ' ' + c; } }
    else if (n === 'xf' && up === 'cellXfs') { xf = { nf: att(a, 'numFmtId'), font: +(att(a, 'fontId') || 0), fill: +(att(a, 'fillId') || 0), border: +(att(a, 'borderId') || 0) }; xfs.push(xf); }
    else if (stack[1] === 'cellXfs' && xf && n === 'protection') xf.open = att(a, 'locked') === '0' || att(a, 'locked') === 'false'; else if (stack[1] === 'cellXfs' && xf && n === 'xfComplement') xf.box = true;
    else if (n === 'alignment' && up === 'xf' && stack[1] === 'cellXfs') Object.assign(xf, { h: att(a, 'horizontal'), v: att(a, 'vertical'), wrap: on(att(a, 'wrapText')), indent: +(att(a, 'indent') || 0), turn: +(att(a, 'textRotation') || 0) });
  }, null, () => stack.pop());
  const base = fonts[0] || {};
  for (const s of dxfs) for (const k in s) if (!s[k] || (k === 'format' && (s[k] === 'General' || !Sheets.validFormat(s[k]))) || ((k === 'color' || k === 'fill') && !/^#[0-9a-f]{6}$/.test(s[k]))) delete s[k];
  return Object.assign(xfs.map((x) => {
    const s = { ...fonts[x.font], ...borders[x.border] }, f = fills[x.fill], nf = numFmts[x.nf];
    const { symbol, slant } = s; delete s.symbol; delete s.slant; delete s.way;
    if (s.size === base.size) delete s.size;
    if (f && f.kind && f.kind !== 'none' && f.fill && f.fill !== '#ffffff') s.fill = f.fill;
    if (nf && nf !== 'General') s.format = nf.replace(/^\[\$-[^\]]*\]/, '').slice(0, 255);
    if (x.h) s.align = { left: 'left', center: 'center', right: 'right', centerContinuous: 'center' }[x.h];
    if (x.v && x.v !== 'bottom') s.valign = { top: 'top', center: 'middle' }[x.v];
    if (x.wrap) s.wrap = true;
    if (x.indent) s.indent = x.indent;
    if (x.turn > 0 && x.turn <= 180) s.rotate = x.turn <= 90 ? x.turn : 90 - x.turn;
    return { id: styleId(s), date: Sheets.isDate(s.format), symbol, slant, open: x.open, box: x.box };
  }), { dxfs });
}
/** The shared texts. `rich` has the ones whose letters don't all look the same. */
function readStrings(x) {
  const out = [], rich = out.rich = new Set(), looks = new Set(); let s = null, take = false, sound = false, look = null, run = '';
  walk(x, (n, a) => { if (n === 'si') { s = ''; looks.clear(); } else if (n === 'r') { look = []; run = ''; } else if (look && /^(b|i|u|strike|vertAlign|color)$/.test(n)) { const v = att(a, 'val'), k = n === 'color' ? att(a, 'rgb')?.slice(-6) || att(a, 'theme') || '' : v ?? '1'; if (!(n === 'color' && /^(000000|1|)$/.test(k)) && !/^(0|false|none|baseline)$/.test(n === 'color' ? '' : k)) look.push(n + k); }
    if (n === 'si') return; else if (n === 't') take = !sound; else if (n === 'rPh') sound = true; }, (t) => { if (take && s !== null) { s += t; if (look) run += t; } }, (n) => { if (n === 'r') { if (look && run.trim()) looks.add(look.sort().join()); look = null; } else if (n === 'si') { if (looks.size > 1) rich.add(out.length); out.push(unescText(s)); s = null; } else if (n === 't') take = false; else if (n === 'rPh') sound = false; });
  return out;
}
function readTable(x) {
  let t = null; const cols = [], over = new Sheets.excel.Over(null, null, WORDS, [], null);
  walk(x, (n, a) => { if (n === 'table') { const m = area(att(a, 'ref')); if (m) t = { name: att(a, 'displayName') || att(a, 'name') || '', ...m, head: +(att(a, 'headerRowCount') ?? 1), foot: +(att(a, 'totalsRowCount') || 0) }; } else if (n === 'tableColumn') cols.push(unescText(att(a, 'name') || '').toLowerCase()); else if (n === 'tableStyleInfo') { const k = att(a, 'name') || ''; t && Object.assign(t, { look: /^Sheets (\w+)$/.exec(k)?.[1] || { 0: 'green', 1: 'grey', 2: 'blue', 3: 'orange', 4: 'grey', 5: 'orange', 6: 'blue' }[+/(\d+)$/.exec(k)?.[1] % 7] || 'plain', band: on(att(a, 'showRowStripes')) }); } else over.open(n, a); }, null, (n) => over.close(n));
  return t && t.name ? { look: 'plain', band: true, ...t, cols, columns: over.columns } : null;
}
function area(s) { const m = /^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i.exec(s || ''); if (!m) return null; const a = { r1: m[2] - 1, c1: colIndex(m[1]) }; a.r2 = m[4] ? m[4] - 1 : a.r1; a.c2 = m[3] ? colIndex(m[3]) : a.c1; return a.r2 < ROWS && a.c2 < COLS && a.r1 >= 0 && a.r1 <= a.r2 && a.c1 <= a.c2 ? a : null; }
/** Turns Table1[Amount] into the cells it means, as they are when the file is opened. */
function untable(s, tables, sheet, r) {
  if (!tables.size || !s.includes('[')) return s;
  return s.replace(/"(?:[^"]|"")*"|([A-Za-z_\\\u0080-\uffff][\w.\\\u0080-\uffff]*)?\[((?:[^[\]]|\[(?:[^[\]']|'.)*\])*)\]/g, (all, name, inner) => {
    if (all[0] === '"') return all;
    const t = name ? tables.get(name.toLowerCase()) : [...tables.values()].find((x) => x.sheet === sheet && r >= x.r1 && r <= x.r2);
    if (!t) return all;
    const bits = inner.includes('[') ? [...inner.matchAll(/\[((?:[^[\]']|'.)*)\]/g)].map((m) => m[1]) : [inner], cols = [];
    let what = null, me = /^\s*@/.test(inner);
    for (let b of bits) { b = b.replace(/'(.)/g, '$1').trim(); if (/^#/.test(b)) { if (/^#this row$/i.test(b)) me = true; else what = what ? 'both' : b.toLowerCase(); continue; } if (b[0] === '@') { me = true; b = b.slice(1); } if (b) { const i = t.cols.indexOf(b.toLowerCase()); if (i < 0) return '#REF!'; cols.push(t.c1 + i); } }
    if (me && !inner.includes('[')) { const b = inner.replace(/^\s*@/, '').trim(); if (b && !cols.length) { const i = t.cols.indexOf(b.toLowerCase()); if (i < 0) return '#REF!'; cols.push(t.c1 + i); } }
    let c1 = cols.length ? Math.min(...cols) : t.c1, c2 = cols.length ? Math.max(...cols) : t.c2, r1 = t.r1 + t.head, r2 = t.r2 - t.foot;
    if (me) r1 = r2 = r; else if (what === '#all') { r1 = t.r1; r2 = t.r2; } else if (what === '#headers') r1 = r2 = t.r1; else if (what === '#totals') r1 = r2 = t.r2; else if (what === 'both') r1 = t.r1;
    const head = t.sheet === sheet ? '' : Sheets.quoted(t.sheet.name) + '!', d = me ? '' : '$';
    return `${head}$${colName(c1)}${d}${r1 + 1}` + (r1 === r2 && c1 === c2 ? '' : `:$${colName(c2)}${d}${r2 + 1}`);
  });
}
const pixels = (w) => Math.max(8, Math.min(1000, Math.trunc((256 * w + 18) / 256 * 7)));

function readSheet(book, sheet, x, { strings, look, days, tables, lost, over, known, page }) {
  const shared = new Map(), arrays = [], boxes = [], free = [], { unknown } = Sheets.excel; let loose = false;
  let r = -1, c = -1, cell = null, take = null, buf = '', fa = null, n = 0, cells = false;
  const parse = (s) => { const t = untable(formulaIn(s), tables, sheet, r); if (/\[\d+\]/.test(t.replace(/"[^"]*"/g, ''))) return null; return Sheets.parse(t, r, c, book.sheetId, book.formulas); };
  walk(x, (tag, a) => {
    if (tag === 'sheetData') { cells = true; return; }
    if (!cells) { over.open(tag, a); lost.open(tag, a); } else if (tag === 'f' && !cell) return;
    switch (tag) {
      case 'f': if (!cells) return; fa = a; take = 'f'; buf = ''; break;
      case 'row': {
        const at = att(a, 'r'); r = at ? at - 1 : r + 1; c = -1;
        if (!(r >= 0 && r < ROWS)) throw damaged();
        if (a.includes('ht=')) { const h = Math.round(att(a, 'ht') * 4 / 3); if (h >= 2 && (on(att(a, 'customHeight')) || Math.abs(h - 20) > 1)) sheet.R.size.set(r, Math.min(546, h)); }
        if (on(att(a, 'hidden'))) sheet.R.hidden.add(r);
        if (a.includes('outlineLevel')) { const l = +att(a, 'outlineLevel'); if (l >= 1 && l <= 7) sheet.R.level.set(r, l); }
        if (on(att(a, 'customFormat'))) { const s = look[att(a, 's')]; if (s?.open) loose = true; if (s?.id) sheet.R.style.set(r, s.id); }
        break;
      }
      case 'c': {
        const m = / r="([A-Z]{1,3})(\d+)"/.exec(a); c = m ? colIndex(m[1]) : c + 1;
        if (m && +m[2] - 1 !== r) r = m[2] - 1;
        if (!(c >= 0 && c < COLS && r >= 0 && r < ROWS)) throw damaged();
        const s = / s="(\d+)"/.exec(a), t = / t="(\w+)"/.exec(a);
        cell = { t: t ? t[1] : 'n', s: s ? look[s[1]] : null, v: null, f: null, is: null, why: null, live: / vm="\d/.test(a) }; fa = null;
        if (cell.s?.open && free.length < 100000) free.push([r, c]);
        break;
      }
      case 'v': take = 'v'; buf = ''; break;
      case 't': if (cell) { take = 't'; buf = ''; } break;
      case 'mergeCell': { const m = area(att(a, 'ref')); if (m && (m.r1 !== m.r2 || m.c1 !== m.c2) && sheet.merged.length < 20000) sheet.merged.push(m); break; }
      case 'col': {
        const p = att(a, 'min') - 1, q = Math.min(COLS, +att(a, 'max')), w = +att(a, 'width'), s = look[att(a, 'style')];
        if (!(p >= 0 && q > p)) break;
        if (s?.open) loose = true;
        const l = +(att(a, 'outlineLevel') || 0); if (l >= 1 && l <= 7 && q - p < 5000) for (let i = p; i < q; i++) sheet.C.level.set(i, l);
        if (q - p > 1000 && q === COLS) break; // one width for all that are left
        for (let i = p; i < q; i++) { if (w > 0 && on(att(a, 'customWidth') ?? '1')) sheet.C.size.set(i, pixels(w)); if (on(att(a, 'hidden'))) sheet.C.hidden.add(i); if (s?.id) sheet.C.style.set(i, s.id); }
        break;
      }
      case 'pane': if (/^frozen/.test(att(a, 'state') || '')) sheet.frozen = [Math.min(100, Math.trunc(att(a, 'ySplit') || 0)), Math.min(100, Math.trunc(att(a, 'xSplit') || 0))]; break;
      case 'sheetView': if (att(a, 'showGridLines') === '0') sheet.more.plain = true; break;
      case 'tabColor': { const k = att(a, 'rgb'); if (k && /^[0-9a-f]{8}$/i.test(k)) sheet.more.tab = '#' + k.slice(2).toLowerCase(); break; }
      case 'autoFilter': { const m = area(att(a, 'ref')); if (m) sheet.filter = { range: { ...m, sheet }, columns: new Map() }; break; }
    }
  }, (t) => { if (take) buf += t; else if (!cells) { over.text(t); lost.text(t); } }, (tag) => {
    if (tag === 'sheetData') { cells = false; return; }
    if (!cells) { over.close(tag); lost.close(tag); return; }
    if (tag === 'v') { cell.v = buf; take = null; } else if (tag === 't' && take === 't') { cell.is = (cell.is || '') + buf; take = null; } else if (tag === 'f' && cell) {
      take = null;
      const kind = att(fa, 't'), si = att(fa, 'si'), ref = att(fa, 'ref');
      if (kind === 'shared') { if (buf) { const f = parse(buf); shared.set(si, f); cell.f = f && oldStyle(f, book.formulas); if (!f) cell.why = 'far'; } else { const f = shared.get(si); if (f === null) cell.why = 'far'; else if (f?.wrong) cell.why = 'formulas'; if (f && !f.wrong) cell.f = oldStyle(Sheets.fit(f, r, c, book.formulas), book.formulas); } } else if (kind === 'array') { const f = parse(buf), m = area(ref); cell.f = f; if (!f) cell.why = 'far'; if (f && m) { m.first = true; arrays.push(m); cell.many = true; } } else if (kind === 'dataTable') { const m = area(ref); lost.add('tries', m ? (m.r2 - m.r1 + 1) * (m.c2 - m.c1 + 1) : 1); } else if (buf) { const f = parse(buf); if (!f) cell.why = 'far'; cell.f = f && oldStyle(f, book.formulas); }
    } else if (tag === 'c' && cell) {
      const { t, s, v } = cell;
      if (cell.f) { // what can't be worked out here keeps what it came to last, if it did
        const f = cell.f, odd = f.wrong ? null : unknown(f), had = v !== null && t !== 'e', calls = odd?.calls.filter((k) => !known.has(k.toLowerCase())) || [], words = odd?.words.filter((k) => !known.has(k) && !Sheets.FUNCTIONS.has(k.toUpperCase())) || [], far = !!odd && [...odd.words, ...odd.calls].some((k) => known.get(k.toLowerCase())?.far);
        if (odd) for (const k of [...odd.words, ...odd.calls]) { const q = known.get(k.toLowerCase()); if (q?.on.has(page)) (page.same ??= new Set()).add(k.toLowerCase()); }
        if (had && (f.wrong || calls.length || words.length || far)) { cell.f = null; if (cell.many) arrays.pop(); if (calls.length) for (const k of calls) lost.calls.set(k, (lost.calls.get(k) || 0) + 1); else lost.add(far ? 'far' : 'formulas'); } else if (v === null) for (const k of calls) lost.gone.add(k);
      } else if (cell.why && v !== null) lost.add(cell.why);
      if (cell.live && !cell.f && t === 'e') lost.add('live'); if (s && (v !== null || cell.is)) { if (s.symbol) lost.add('symbols'); if (s.slant) lost.add('slants'); if (s.box && t === 'b' && boxes.length < 100000) boxes.push([r, c]); } if (t === 's' && strings.rich.has(+v)) lost.add('rich');
      if (cell.f || v !== null || cell.is !== null || s?.id || (sheet.R.style.size && sheet.R.style.has(r)) || sheet.C.style.has(c)) {
        if (++n > 5e6) throw new Error('This file is too large to open.');
        const y = sheet.make(r, c);
        if (book.room < 0) throw new Error(Sheets.SPREAD);
        y.s = s?.id || '';
        if (cell.f) { y.f = cell.f; if (y.f.wrong) y.src = '=!' + y.f.raw; } else if (t === 's') y.v = strings[v] ?? ''; else if (t === 'inlineStr') y.v = unescText(cell.is || ''); else if (t === 'str') y.v = unescText(v || ''); else if (t === 'b') y.v = v === '1'; else if (t === 'e') y.v = Sheets.ERRORS.get(v) || E.VALUE; else if (t === 'd' && v) y.v = Sheets.readNumber(v.replace('T', ' ').replace(/Z$/, ''))?.v ?? v; else if (v !== null) { const k = +v; if (v.trim() !== '' && isFinite(k)) y.v = days && s?.date ? k + days : k === 0 ? 0 : k; }
        if (typeof y.v === 'string' && y.v.length > Sheets.LONG) y.v = y.v.slice(0, Sheets.LONG);
        if (y.v === '') y.v = null;
        y.val = y.v;
      }
      cell = null;
    }
  });
  if (boxes.length) over.checks.push({ type: 'list', op: 'between', on: Sheets.excel.gathered(boxes).slice(0, 2000), need: false, strict: true, f: ['"TRUE,FALSE"'] });
  if (lost.locked) { // it can be changed here, but it asks first
    const l = loose || free.length >= 100000 ? null : Sheets.excel.gathered(free), on = l && l.length <= 200 ? Sheets.without({ r1: 0, c1: 0, r2: ROWS - 1, c2: COLS - 1 }, l) : null;
    if (on && on.length <= 1000) sheet.things.guards.set('g1', book.readThing(sheet, { on: on.map((a) => book.rangeOut(sheet, a)), say: 'This sheet was locked.' }));
    lost.add(sheet.things.guards.size ? 'locked' : 'open');
  }
  // What an array formula had put into other cells is not theirs.
  for (const a of arrays) if ((a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1) < 4e6) for (let i = sheet.next(a.r1); i <= a.r2; i = sheet.next(i + 1)) for (let k = a.c1; k <= a.c2; k++) { const y = sheet.cell(i, k); if (y && (i !== a.r1 || k !== a.c1) && !y.f) { y.v = null; y.val = null; } }
  // Merged cells only show their first one. Excel empties the others, but files from elsewhere may still have something there.
  const all = new Sheets.Apart();
  sheet.merged = sheet.merged.filter((m) => m.r2 - m.r1 <= 5000 && all.add(m));
  if (sheet.merged.length) for (let r = sheet.next(0); r < Infinity && all.left > 0; r = sheet.next(r + 1)) { const at = sheet.rows[r] && all.row(r); if (at) for (const y of sheet.rows[r].cells) { const m = y && at(y.c); if (m && !(r === m.r1 && y.c === m.c1)) { y.v = null; y.f = null; y.src = null; y.val = null; } } }
}
function readNotes(sheet, x, told) {
  let ref = null, s = '', take = false, n = 0;
  walk(x, (t, a) => { if (t === 'comment') { ref = area(att(a, 'ref')); s = ''; } else if (t === 't') take = true; }, (t) => { if (take && ref) s += t; }, (t) => { if (t === 't') take = false; else if (t === 'comment' && ref && told.has(`${sheet.C.id(ref.c1)},${sheet.R.id(ref.r1)}`)) ref = null; else if (t === 'comment' && ref && s.trim() && n++ < 50000) { sheet.make(ref.r1, ref.c1).n = unescText(s).trim().slice(0, Sheets.LONG); ref = null; } });
}
function place(x, id, sheet) {
  let from = null, to = null, cur = null, key = null, best = null;
  walk(x, (n, a) => { if (n === 'from') cur = from = {}; else if (n === 'to') cur = to = {}; else if (cur && /^(col|row|colOff|rowOff)$/.test(n)) key = n; else if (n === 'chart' && att(a, 'id') === id) best = [from, to]; }, (t) => { if (key && cur) cur[key] = +t; }, (n) => { if (n === key) key = null; if (n === 'from' || n === 'to') cur = null; });
  if (!best || !best[0]) return { x: 40, y: 40, w: 480, h: 300 };
  const at = (p) => [sheet.C.start(Math.min(COLS - 1, p.col || 0)) + (p.colOff || 0) / 9525, sheet.R.start(Math.min(ROWS - 1, p.row || 0)) + (p.rowOff || 0) / 9525], [l, t] = at(best[0]), [r, b] = best[1] ? at(best[1]) : [l + 480, t + 300];
  return { x: Math.round(l), y: Math.round(t), w: Math.max(160, Math.round(r - l)), h: Math.max(120, Math.round(b - t)) };
}

// ---- writing ---------------------------------------------------------------------------------------------------------------------------------

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
/** `values: false` leaves out what formulas come to, so whoever opens the file has to work it out. */
async function writeXlsx(bytes, name, { values = true } = {}) {
  const book = bytes instanceof Book ? bytes : Book.open(bytes);
  book.run();
  const files = [], put = (n, data) => files.push({ name: n, data: HEAD + data, modified: new Date(1980, 0, 1) }), types = [], links = [];
  const names = new Map(), used = new Set();
  for (const s of book.sheets) { let n = s.name.replace(/[[\]:*?/\\]/g, ' ').replace(/^'|'$/g, ' ').slice(0, 31) || 'Sheet'; for (let i = 2; used.has(n.toLowerCase()); i++) n = `${n.slice(0, 28)} ${i}`; used.add(n.toLowerCase()); names.set(s.id, n); }
  const nameOf = (id) => names.get(id);
  const look = new Look(), strings = new Map(); let count = 0, dynamic = false;
  const prints = [], string = (s) => { count++; let i = strings.get(s); if (i === undefined) strings.set(s, (i = strings.size)); return i; };
  let charts = 0; const counts = {}, people = new Map(), tableNames = new Set([...book.names.keys()]);
  const X = { ...WORDS, nameOf, people, sheet: 0, dxf: (t) => look.one(look.dxfs, t), formatId: (f) => look.formatId(f), tableStyle: (k) => { look.tables.add(k); return `Sheets ${k}`; }, count: (k) => (counts[k] = (counts[k] || 0) + 1) };
  book.sheets.forEach((s, i) => {
    const out = [], notes = [], sparks = [], extra = [], xf = (id) => look.id(id);
    for (const r of lines(s)) {
      const id = s.R.id(r), row = s.rows[r], h = s.R.size.get(id), st = s.R.style.get(id), level = s.R.level.get(id), hid = s.hidden(r); let t = '';
      if (row) for (const y of row.cells) {
        if (!y) continue;
        if (y.n) notes.push(y);
        const v = y.val, own = y.s || ((y.arr || y.from?.arr)?.marks ? s.styleId(r, y.c) : ''), k = own ? xf(own) : 0, a = `r="${cellName(r, y.c)}"${k ? ` s="${k}"` : ''}`;
        if (v instanceof Sheets.Spark) { sparks.push({ r, c: y.c, f: y.f, v, sheet: s.id }); if (k) t += `<c ${a}/>`; continue; }
        if (y.f && !y.f.wrong && !/\b(PIVOT|SPARKLINE)\(/.test(y.f.key)) {
          const many = !!y.arr || mayFill(y.f), f = esc(formulaOut(y.f, r, y.c, nameOf, !many)), x = values ? v : null, kind = typeof x === 'string' ? ' t="str"' : typeof x === 'boolean' ? ' t="b"' : isErr(x) ? ' t="e"' : '';
          if (many) dynamic = true;
          t += `<c ${a}${kind}${many ? ' cm="1"' : ''}><f${many ? ` t="array" ref="${cellName(r, y.c)}${y.arr ? ':' + cellName(r + y.arr.h - 1, y.c + y.arr.w - 1) : ''}"` : ''}>${f}</f>${x === null ? '' : `<v>${typeof x === 'string' ? escText(x) : typeof x === 'boolean' ? +x : isErr(x) ? (x === E.CIRC ? '#REF!' : x.code) : x}</v>`}</c>`;
        } else if (y.f?.wrong) t += `<c ${a} t="s"><v>${string('=' + y.f.raw)}</v></c>`;
        else if (y.from && !values && !/\bPIVOT\(/.test(y.from.f?.key || '')) continue;
        else if (v === null) { if (k) t += `<c ${a}/>`; } else if (typeof v === 'number') t += `<c ${a}><v>${v}</v></c>`; else if (typeof v === 'string') t += `<c ${a} t="s"><v>${string(v)}</v></c>`; else t += `<c ${a} t="${isErr(v) ? 'e' : 'b'}"><v>${isErr(v) ? v.code : +v}</v></c>`;
      }
      if (t || h || st || hid || level) out.push(`<row r="${r + 1}"${level ? ` outlineLevel="${level}"` : ''}${st ? ` s="${xf(st)}" customFormat="1"` : ''}${h ? ` ht="${h * 0.75}" customHeight="1"` : ''}${hid ? ' hidden="1"' : ''}>${t}</row>`);
    }
    const cols = []; for (const id of new Set([...s.C.size.keys(), ...s.C.hidden, ...s.C.style.keys(), ...s.C.level.keys()])) { const c = s.C.pos(id); if (c >= 0) cols.push([c, s.C.size.get(id) ?? 100, s.C.hidden.has(id), s.C.style.get(id), s.C.level.get(id)]); }
    cols.sort((a, b) => a[0] - b[0]);
    const [fr, fc] = s.frozen, rel = [], page = Sheets.excel.pageOut(s); X.sheet = i + 1; prints.push(page);
    let x = `<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetPr>${s.more.tab ? `<tabColor rgb="FF${s.more.tab.slice(1).toUpperCase()}"/>` : ''}${page.fits ? '<pageSetUpPr fitToPage="1"/>' : ''}</sheetPr><sheetViews><sheetView${s.more.plain ? ' showGridLines="0"' : ''}${i === 0 ? ' tabSelected="1"' : ''} workbookViewId="0">${fr || fc ? `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${cellName(fr, fc)}" activePane="${fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"${s.R.level.size ? ` outlineLevelRow="${Math.max(...s.R.level.values())}"` : ''}${s.C.level.size ? ` outlineLevelCol="${Math.max(...s.C.level.values())}"` : ''}/>`;
    x += `<cols>${spread(cols).map(([a, b, w, hid, st, level]) => `<col min="${a + 1}" max="${b + 1}" width="${((w - 5) / 7 + 5 / 7).toFixed(4)}" customWidth="1"${hid ? ' hidden="1"' : ''}${st ? ` style="${xf(st)}"` : ''}${level ? ` outlineLevel="${level}"` : ''}/>`).join('')}</cols>`;
    x += `<sheetData>${out.join('')}</sheetData>`;
    if (s.filter) x += `<autoFilter ref="${rangeName(s.filter.range)}">${Sheets.excel.columnsOut(s, s.filter.range, s.filter.columns, X)}</autoFilter>`;
    if (s.merged.length) x += `<mergeCells count="${s.merged.length}">${s.merged.map((m) => `<mergeCell ref="${rangeName(m)}"/>`).join('')}</mergeCells>`;
    x += Sheets.excel.rulesOut(book, s, X, extra) + Sheets.excel.checksOut(book, s, X) + page.xml;
    Sheets.excel.sparksOut(sparks, X, extra);
    const draw = [...s.charts.values()].filter((c) => c.range);
    if (draw.length) {
      rel.push(['drawing', `../drawings/drawing${i + 1}.xml`]); x += `<drawing r:id="rId${rel.length}"/>`;
      const own = draw.map((c) => { const n = ++charts; put(`xl/charts/chart${n}.xml`, Sheets.excel.chartOut(book, c, X)); types.push([`/xl/charts/chart${n}.xml`, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml']); return n; });
      const emu = (px) => Math.round(px * 9525), spot = (A, px) => { const p = A.under(Math.max(0, px)); return [p, emu(px - A.start(p))]; };
      put(`xl/drawings/drawing${i + 1}.xml`, `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${draw.map((c, k) => { const [c1, x1] = spot(s.C, c.at.x), [r1, y1] = spot(s.R, c.at.y), [c2, x2] = spot(s.C, c.at.x + c.at.w), [r2, y2] = spot(s.R, c.at.y + c.at.h), q = (n, a, b, d, e) => `<xdr:${n}><xdr:col>${a}</xdr:col><xdr:colOff>${b}</xdr:colOff><xdr:row>${d}</xdr:row><xdr:rowOff>${e}</xdr:rowOff></xdr:${n}>`; return `<xdr:twoCellAnchor>${q('from', c1, x1, r1, y1)}${q('to', c2, x2, r2, y2)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${k + 2}" name="Chart ${k + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${REL}" r:id="rId${k + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`; }).join('')}</xdr:wsDr>`);
      put(`xl/drawings/_rels/drawing${i + 1}.xml.rels`, relations(own.map((n) => ['chart', `../charts/chart${n}.xml`])));
      types.push([`/xl/drawings/drawing${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.drawing+xml']);
    }
    const talks = Sheets.excel.talksOut(s, X), taken = new Set(talks.old.map((y) => y.r * COLS + y.c)), said = [...notes.filter((y) => !taken.has(y.r * COLS + y.c)), ...talks.old.map((y) => ({ r: y.r, c: y.c, n: y.text, root: y.root }))].sort((a, b) => a.r - b.r || a.c - b.c);
    if (talks.xml) { rel.push(['http://schemas.microsoft.com/office/2017/10/relationships/threadedComment', `../threadedComments/threadedComment${i + 1}.xml`]); put(`xl/threadedComments/threadedComment${i + 1}.xml`, talks.xml); types.push([`/xl/threadedComments/threadedComment${i + 1}.xml`, 'application/vnd.ms-excel.threadedcomments+xml']); }
    if (said.length) {
      rel.push(['comments', `../comments${i + 1}.xml`], ['vmlDrawing', `../drawings/vmlDrawing${i + 1}.vml`]); x += `<legacyDrawing r:id="rId${rel.length}"/>`;
      put(`xl/comments${i + 1}.xml`, `<comments xmlns="${MAIN}"${talks.old.length ? ' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="xr" xmlns:xr="http://schemas.microsoft.com/office/spreadsheetml/2014/revision"' : ''}><authors><author></author>${talks.old.map((y) => `<author>tc=${y.root}</author>`).join('')}</authors><commentList>${said.map((y) => `<comment ref="${cellName(y.r, y.c)}" authorId="${y.root ? talks.old.findIndex((q) => q.root === y.root) + 1 : 0}"${y.root ? ` shapeId="0" xr:uid="${y.root}"` : ''}><text><r><t xml:space="preserve">${escText(y.n)}</t></r></text></comment>`).join('')}</commentList></comments>`);
      files.push({ name: `xl/drawings/vmlDrawing${i + 1}.vml`, modified: new Date(1980, 0, 1), data: `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>${said.map((y, k) => `<v:shape id="_x0000_s${1025 + i * 1024 + k}" type="#_x0000_t202" style="position:absolute;visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox/><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${y.c + 1}, 15, ${y.r}, 2, ${y.c + 3}, 15, ${y.r + 4}, 4</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${y.r}</x:Row><x:Column>${y.c}</x:Column></x:ClientData></v:shape>`).join('')}</xml>` });
      types.push([`/xl/comments${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml']);
    }
    const own = Sheets.excel.tablesOut(book, s, X, tableNames);
    if (own.length) { x += `<tableParts count="${own.length}">`; for (const t of own) { rel.push(['table', `../tables/table${t.n}.xml`]); x += `<tablePart r:id="rId${rel.length}"/>`; put(`xl/tables/table${t.n}.xml`, t.xml); types.push([`/xl/tables/table${t.n}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml']); } x += '</tableParts>'; }
    if (extra.length) x += `<extLst>${extra.join('')}</extLst>`;
    put(`xl/worksheets/sheet${i + 1}.xml`, x.replace('<cols></cols>', '') + '</worksheet>');
    if (rel.length) put(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, relations(rel));
    types.push([`/xl/worksheets/sheet${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']); links.push(['worksheet', `worksheets/sheet${i + 1}.xml`]);
  });
  links.push(['styles', 'styles.xml'], ['sharedStrings', 'sharedStrings.xml']);
  if (people.size) { links.push(['http://schemas.microsoft.com/office/2017/10/relationships/person', 'persons/person.xml']); types.push(['/xl/persons/person.xml', 'application/vnd.ms-excel.person+xml']); put('xl/persons/person.xml', `<personList xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments">${[...people].map(([n, id]) => `<person displayName="${esc(n)}" id="${id}" userId="${esc(n)}" providerId="None"/>`).join('')}</personList>`); }
  if (dynamic) { links.push(['sheetMetadata', 'metadata.xml']); types.push(['/xl/metadata.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml']); put('xl/metadata.xml', `<metadata xmlns="${MAIN}" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`); }
  const defined = [...book.names.values()].filter((n) => n.f && !n.f.wrong).map((n) => `<definedName name="${esc(n.name)}">${esc(formulaOut(n.f, 0, 0, nameOf))}</definedName>`);
  book.sheets.forEach((s, i) => { if (s.filter) defined.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(Sheets.quoted(nameOf(s.id)))}!${rangeName(s.filter.range, '$')}</definedName>`); const p = prints[i], at = esc(Sheets.quoted(nameOf(s.id))); if (p.area) defined.push(`<definedName name="_xlnm.Print_Area" localSheetId="${i}">${at}!${rangeName(p.area, '$')}</definedName>`); if (p.heads) defined.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${at}!$1:$${p.heads}</definedName>`); });
  put('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(nameOf(s.id))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${defined.length ? `<definedNames>${defined.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"${book.loops ? ` iterate="1" iterateCount="${book.loops}"` : ''}/></workbook>`);
  put('xl/styles.xml', look.text());
  put('xl/sharedStrings.xml', `<sst xmlns="${MAIN}" count="${count}" uniqueCount="${strings.size}">${[...strings.keys()].map((s) => `<si><t xml:space="preserve">${escText(s)}</t></si>`).join('')}</sst>`);
  put('xl/_rels/workbook.xml.rels', relations(links));
  put('_rels/.rels', relations([['officeDocument', 'xl/workbook.xml']]));
  put('[Content_Types].xml', `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>${types.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('')}</Types>`);
  files.reverse(); // what is in the file comes first
  return zipper().zip(files, { pack: true, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const relations = (l) => `<Relationships xmlns="${PKG}/relationships">${l.map(([t, p], i) => `<Relationship Id="rId${i + 1}" Type="${t.includes(':') ? t : `${REL}/${t}`}" Target="${p}"/>`).join('')}</Relationships>`;
const rangeName = (a, d = '') => `${d}${colName(a.c1)}${d}${a.r1 + 1}:${d}${colName(a.c2)}${d}${a.r2 + 1}`;
/** The rows there is something to say about. */
const lines = (s) => { const A = s.R, l = new Set([...A.size.keys(), ...A.hidden, ...A.style.keys(), ...A.level.keys()].map((id) => A.pos(id)).filter((r) => r >= 0)); for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) l.add(r); return [...l].sort((a, b) => a - b); };
/** Columns next to each other that look the same, as [first, last, …]. */
function spread(cols) { const out = []; for (const [c, w, h, s, v] of cols) { const l = out.at(-1); if (l && l[1] === c - 1 && l[2] === w && l[3] === h && l[4] === s && l[5] === v) l[1] = c; else out.push([c, c, w, h, s, v]); } return out; }
/** Whether a formula would give one value less in an older Excel, which has to be told that this one works with arrays. */
function mayFill(f) { return f.refs.some((x) => x.k !== 'cell') && oldStyle(f) !== f ? true : /\b(FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|LET|LAMBDA|MAP|REDUCE|SCAN|BYROW|BYCOL|MAKEARRAY|XLOOKUP|TRANSPOSE|TEXTSPLIT|VSTACK|HSTACK|TAKE|DROP|CHOOSEROWS|CHOOSECOLS|TOCOL|TOROW|WRAPROWS|WRAPCOLS|EXPAND)\(/.test(f.key) || /[{#]/.test(f.key.replace(/"[^"]*"/g, '')); }

class Look {
  constructor() { this.fonts = ['<font><sz val="10"/><name val="Arial"/><family val="2"/></font>']; this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']; this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>']; this.formats = new Map(); this.dxfs = []; this.tables = new Set(); this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']; this.ids = new Map([['', 0]]); }
  one(list, x) { let i = list.indexOf(x); if (i < 0) { i = list.length; list.push(x); } return i; }
  formatId(f) { let nf = this.formats.get(f); if (nf === undefined) this.formats.set(f, (nf = 164 + this.formats.size)); return nf; }
  id(k) {
    if (this.ids.has(k)) return this.ids.get(k);
    const s = styleOf(k), rgb = (c) => `rgb="FF${c.slice(1).toUpperCase()}"`;
    const font = this.one(this.fonts, `<font>${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}${s.strike ? '<strike/>' : ''}${s.underline ? '<u/>' : ''}<sz val="${s.size || 10}"/>${s.color ? `<color ${rgb(s.color)}/>` : ''}<name val="${s.font === 'serif' ? 'Times New Roman' : s.font === 'mono' ? 'Courier New' : 'Arial'}"/><family val="${s.font === 'serif' ? 1 : s.font === 'mono' ? 3 : 2}"/></font>`);
    const fill = s.fill ? this.one(this.fills, `<fill><patternFill patternType="solid"><fgColor ${rgb(s.fill)}/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (n) => { if (!s[n]) return `<${n}/>`; const [k2, c] = s[n].split(' '); return `<${n} style="${k2}"><color ${rgb(c)}/></${n}>`; };
    const border = this.one(this.borders, `<border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border>`);
    let nf = 0;
    if (s.format) { const known = Object.entries(FORMATS).find(([, v]) => v === s.format); if (known && ![5, 6, 7, 8, 14, 22, 37, 38, 39, 40, 41, 42, 43, 44].includes(+known[0])) nf = +known[0]; else nf = this.formatId(s.format); }
    const align = `<alignment${s.align ? ` horizontal="${s.align}"` : ''}${s.valign ? ` vertical="${s.valign === 'top' ? 'top' : 'center'}"` : ''}${s.wrap ? ' wrapText="1"' : ''}${s.indent ? ` indent="${s.indent}"` : ''}${s.rotate ? ` textRotation="${s.rotate > 0 ? s.rotate : 90 - s.rotate}"` : ''}/>`;
    const xf = `<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${nf ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''} applyAlignment="1">${align}</xf>`;
    const i = this.one(this.xfs, xf);
    this.ids.set(k, i);
    return i;
  }
  text() { const tables = [...this.tables].map((k) => Sheets.excel.tableStyle(k, (t) => this.one(this.dxfs, t), WORDS_OUT(this))); return `<styleSheet xmlns="${MAIN}">${this.formats.size ? `<numFmts count="${this.formats.size}">${[...this.formats].map(([f, i]) => `<numFmt numFmtId="${i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : ''}<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills><borders count="${this.borders.length}">${this.borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>${tables.length ? `<tableStyles count="${tables.length}" defaultTableStyle="TableStyleMedium2">${tables.join('')}</tableStyles>` : ''}</styleSheet>`; }
}
/** What excel.js needs from here. */
const WORDS = { walk, att, colour, area, esc, escText, unescText, rangeName, formulaOut, formulaIn, MAIN, REL }, WORDS_OUT = (l) => ({ esc, formatId: (f) => l.formatId(f) });

/** What a chart shows. Text in the first column names the rows and text in the first row names the columns. A block that is wider than
 *  it is high has its rows as series. */
function chartData(book, c) {
  const { sheet, r1, c1 } = c.range; let { r2, c2 } = c.range;
  const [h, w] = sheet.used(true); r2 = Math.min(r2, Math.max(h - 1, r1)); c2 = Math.min(c2, Math.max(w - 1, c1));
  const points = c.type === 'scatter', skip = new Set(Array.isArray(c.skip) ? c.skip.map(String) : []), across = c.across ?? (c2 - c1 > r2 - r1), at = (i, k) => (across ? book.read(sheet, r1 + k, c1 + i) : book.read(sheet, r1 + i, c1 + k)), n = (across ? c2 - c1 : r2 - r1) + 1, m = Math.min((across ? r2 - r1 : c2 - c1) + 1, 64);
  const text = (i, k) => (across ? Sheets.shownText(sheet, r1 + k, c1 + i) : Sheets.shownText(sheet, r1 + i, c1 + k));
  const box = (i1, k1, i2, k2) => (across ? { r1: r1 + k1, c1: c1 + i1, r2: r1 + k2, c2: c1 + i2 } : { r1: r1 + i1, c1: c1 + k1, r2: r1 + i2, c2: c1 + k2 });
  let head = n > 1; // a first row of names, unless it is numbers like the rest
  if (head) { let words = 0, nums = 0; for (let k = 0; k < m; k++) { const v = at(0, k); if (typeof v === 'string') words++; else if (typeof v === 'number' && k > 0) nums++; } head = words > 0 && nums === 0; }
  if (typeof c.heads === 'boolean') head = c.heads && n > 1;
  const start = head ? 1 : 0;
  let named = m > 1; // a first column of names or dates
  if (named) { let words = 0, all = 0; for (let i = start; i < Math.min(n, 200); i++) { const v = at(i, 0); if (v === null) continue; all++; if (typeof v !== 'number' || Sheets.isDate(styleOf(across ? sheet.styleId(r1, c1 + i) : sheet.styleId(r1 + i, c1)).format)) words++; } named = all > 0 && words * 2 > all || (head && typeof at(0, 0) !== 'string' && at(0, 0) === null); }
  if (typeof c.first === 'boolean') named = c.first && m > 1;
  if (points) named = m > 1;
  const labels = [], series = [], most = Math.min(n, 20000);
  for (let i = start; i < most; i++) labels.push(named ? text(i, 0) : String(i - start + 1));
  for (let k = named ? 1 : 0; k < m; k++) { const values = []; for (let i = start; i < most; i++) { const v = at(i, k); values.push(typeof v === 'number' ? v : null); } if (values.some((v) => v !== null)) series.push({ key: String(across ? sheet.R.id(r1 + k) : sheet.C.id(c1 + k)), n: series.length, name: head ? text(0, k) || `Series ${series.length + 1}` : `Series ${series.length + 1}`, values, at: box(start, k, most - 1, k), head: head ? box(0, k, 0, k) : null, format: styleOf(across ? sheet.styleId(r1 + k, c1 + start) : sheet.styleId(r1 + start, c1 + k)).format }); }
  const xs = []; if (points) for (let i = start; i < most; i++) { const v = named ? at(i, 0) : i - start + 1; xs.push(typeof v === 'number' ? v : null); }
  return { labels, all: series, series: series.filter((s) => !skip.has(s.key)), labelsAt: named ? box(start, 0, most - 1, 0) : null, ...(points && { xs, xName: named && head ? text(0, 0) : '', xFormat: named ? styleOf(across ? sheet.styleId(r1, c1 + start) : sheet.styleId(r1 + start, c1)).format : '' }) };
}

Object.assign(Sheets, { readXlsx, writeXlsx, chartData, oldStyle, formulaOut, formulaIn });
if (node) module.exports = Sheets;
})();
