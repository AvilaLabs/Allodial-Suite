// Files of Excel, in and out. A file is never trusted: it is read by a small reader of its own that knows no entities or outside
// references, and only so much of it is unpacked. Nothing here touches the page.
'use strict';

(() => {
const node = typeof module !== 'undefined';
const Sheets = node ? require('./book.js') : globalThis.Sheets;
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
const NEW = new Set('ACOT ACOTH AGGREGATE ARABIC ARRAYTOTEXT BASE BETA.DIST BETA.INV BINOM.DIST BINOM.DIST.RANGE BINOM.INV BITAND BITLSHIFT BITOR BITRSHIFT BITXOR BYCOL BYROW CEILING.MATH CEILING.PRECISE CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST CHOOSECOLS CHOOSEROWS COMBINA CONCAT CONFIDENCE.NORM CONFIDENCE.T COT COTH COVARIANCE.P COVARIANCE.S CSC CSCH DAYS DECIMAL DROP ERF.PRECISE ERFC.PRECISE EXPAND EXPON.DIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FLOOR.MATH FLOOR.PRECISE FORECAST.LINEAR FORMULATEXT GAMMA GAMMA.DIST GAMMA.INV GAMMALN.PRECISE GAUSS HSTACK HYPGEOM.DIST IFNA IFS IMCOSH IMCOT IMCSC IMCSCH IMSEC IMSECH IMSINH IMTAN ISFORMULA ISOMITTED ISOWEEKNUM LAMBDA LET LOGNORM.DIST LOGNORM.INV MAKEARRAY MAP MAXIFS MINIFS MODE.MULT MODE.SNGL MUNIT NEGBINOM.DIST NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NUMBERVALUE PDURATION PERCENTILE.EXC PERCENTILE.INC PERCENTRANK.EXC PERCENTRANK.INC PERMUTATIONA PHI POISSON.DIST QUARTILE.EXC QUARTILE.INC RANDARRAY RANK.AVG RANK.EQ REDUCE RRI SCAN SEC SECH SEQUENCE SHEET SHEETS SKEW.P SORTBY STDEV.P STDEV.S SWITCH T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TAKE TEXTAFTER TEXTBEFORE TEXTJOIN TEXTSPLIT TOCOL TOROW TRIMRANGE UNICHAR UNICODE UNIQUE VALUETOTEXT VAR.P VAR.S VSTACK WEIBULL.DIST WRAPCOLS WRAPROWS XLOOKUP XMATCH XOR Z.TEST FILTER SORT'.split(' '));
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
const formulaIn = (s) => s.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|~|_xlfn\.ANCHORARRAY\(([^()]*)\)|_xlfn\.SINGLE\(([^()]*)\)|_xl(?:fn|ws|pm|udf)\./g, (all, a, b) => (all[0] === '"' || all[0] === "'" ? all : all === '~' ? ',' : a !== undefined ? a + '#' : b !== undefined ? '@' + b : ''));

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
async function readXlsx(bytes, name) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an old .xls file or one with a password. Save it as .xlsx without a password first.');
  let parts;
  try { parts = await zipper().unzip(bytes, { most: MOST }); } catch { throw damaged(); }
  let sum = 0;
  const get = async (path) => { const f = parts.get(path) || parts.get([...parts.keys()].find((k) => k.toLowerCase() === path.toLowerCase())); if (!f) return null; const b = await f().catch(() => { throw damaged(); }); if ((sum += b.length) > ALL) throw new Error('This file is too large to open.'); return new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(b); };
  const links = async (path) => { const i = path.lastIndexOf('/'), x = await get(`${path.slice(0, i)}/_rels${path.slice(i)}.rels`), out = new Map(); if (x) walk(x, (n, a) => { if (n === 'Relationship' && att(a, 'TargetMode') !== 'External') { const t = att(a, 'Target') || ''; out.set(att(a, 'Id'), { type: (att(a, 'Type') || '').split('/').pop(), path: t[0] === '/' ? t.slice(1) : resolvePath(path.slice(0, i), t) }); } }); return out; };
  let main = 'xl/workbook.xml';
  const top = await get('_rels/.rels');
  if (top) walk(top, (n, a) => { if (n === 'Relationship' && /officeDocument$/.test(att(a, 'Type') || '')) main = (att(a, 'Target') || main).replace(/^\//, ''); });
  const wb = await get(main);
  if (!wb) throw parts.has('content.xml') ? new Error('This is an OpenDocument file. Save it as .xlsx first.') : damaged();
  const rel = await links(main), list = [], names = [];
  let days = 0, inName = null;
  walk(wb, (n, a) => { if (n === 'sheet') list.push({ name: att(a, 'name') || 'Sheet', rid: att(a, 'id'), hidden: att(a, 'state') }); else if (n === 'workbookPr') days = on(att(a, 'date1904')) ? 1462 : 0; else if (n === 'definedName') { inName = { name: att(a, 'name'), sheet: att(a, 'localSheetId'), text: '' }; names.push(inName); } }, (t) => { if (inName) inName.text += t; }, (n) => { if (n === 'definedName') inName = null; });
  const other = (type) => [...rel.values()].find((r) => r.type === type)?.path;
  const theme = readTheme(await get(other('theme') || 'xl/theme/theme1.xml')), look = readStyles((await get(other('styles') || 'xl/styles.xml')) || '', theme);
  const strings = readStrings((await get(other('sharedStrings') || 'xl/sharedStrings.xml')) || '');

  const book = new Book(), used = new Set(), pages = list.filter((s) => rel.get(s.rid)?.type === 'worksheet');
  if (!pages.length) throw damaged();
  pages.forEach((s, i) => { // names that are free, and there before any formula is read
    let n = s.name.slice(0, 100);
    for (let k = 2; used.has(n.toLowerCase()); k++) n = `${s.name} ${k}`;
    used.add(n.toLowerCase());
    s.sheet = book.addSheet(String(i + 1), { ...Sheets.emptySheet(), name: n, order: 'V' + orderKey(i) });
  });
  const lost = { charts: 0, links: 0 };
  // Tables first, because formulas on any sheet may name their columns.
  const tables = new Map();
  for (const s of pages) { s.path = rel.get(s.rid).path; s.links = await links(s.path); for (const r of s.links.values()) if (r.type === 'table') { const t = readTable(await get(r.path) || ''); if (t) { t.sheet = s.sheet; tables.set(t.name.toLowerCase(), t); } } }
  for (const s of pages) {
    const x = await get(s.path);
    if (!x) throw damaged();
    const notes = [...s.links.values()].find((r) => r.type === 'comments');
    readSheet(book, s.sheet, x, { strings, look, days, tables, lost });
    if (notes) readNotes(s.sheet, (await get(notes.path)) || '');
    for (const r of s.links.values()) if (r.type === 'drawing') { const d = await links(r.path); for (const c of d.values()) if (c.type === 'chart') { const v = readChart(book, s.sheet, (await get(c.path)) || ''); if (v) { v.at = place(((await get(r.path)) || ''), [...d].find(([, q]) => q === c)[0], s.sheet); s.sheet.charts.set(`c${s.sheet.charts.size + 1}`, v); } else lost.charts++; } }
  }
  for (const n of names) {
    if (!n.name || /^_xlnm\./i.test(n.name) || book.names.has(n.name.toLowerCase()) || !/^[A-Za-z_\\\u0080-\uffff][\w.\\\u0080-\uffff]{0,254}$/.test(n.name) || /\[\d+\]/.test(n.text)) continue;
    const f = Sheets.parse(formulaIn(n.text), 0, 0, book.sheetId, book.formulas);
    if (f.wrong || f.parts.some((p) => p.k === 'gone')) continue;
    book.names.set(n.name.toLowerCase(), { name: n.name, src: Sheets.encode(f, book.sheets[0].id, 0, 0, book.places), f });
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
  const numFmts = { ...FORMATS }, fonts = [], fills = [], borders = [], xfs = [], stack = [];
  let cur = null, side = null, xf = null;
  walk(x, (n, a) => {
    const up = stack[stack.length - 1]; stack.push(n);
    if (n === 'numFmt' && up === 'numFmts') numFmts[att(a, 'numFmtId')] = att(a, 'formatCode');
    else if (n === 'font' && up === 'fonts') fonts.push(cur = {});
    else if (n === 'fill' && up === 'fills') fills.push(cur = {});
    else if (n === 'border' && up === 'borders') borders.push(cur = {});
    else if (up === 'font' && cur && stack[0] === 'styleSheet' && stack[1] === 'fonts') { if (n === 'b' && att(a, 'val') !== '0') cur.bold = true; else if (n === 'i' && att(a, 'val') !== '0') cur.italic = true; else if (n === 'u' && att(a, 'val') !== 'none') cur.underline = true; else if (n === 'strike' && att(a, 'val') !== '0') cur.strike = true; else if (n === 'sz') cur.size = Math.round(+att(a, 'val')); else if (n === 'color') { if (att(a, 'theme') !== '1' || att(a, 'tint')) cur.color = colour(a, theme); } else if (n === 'name') { const f = att(a, 'val') || ''; if (/courier|consol|mono|menlo/i.test(f)) cur.font = 'mono'; else if (/times|georgia|garamond|cambria|serif|palatino|book antiqua/i.test(f) && !/sans/i.test(f)) cur.font = 'serif'; } }
    else if (stack[1] === 'fills' && cur) { if (n === 'patternFill') cur.kind = att(a, 'patternType'); else if (n === 'fgColor') cur.fill = colour(a, theme); }
    else if (stack[1] === 'borders' && cur) { if (up === 'border') { side = { start: 'left', end: 'right' }[n] || n; const k = EDGES[att(a, 'style')]; if (k && /^(left|right|top|bottom)$/.test(side)) cur[side] = `${k} #000000`; else side = null; } else if (n === 'color' && side) { const c = colour(a, theme); if (c) cur[side] = cur[side].split(' ')[0] + ' ' + c; } }
    else if (n === 'xf' && up === 'cellXfs') { xf = { nf: att(a, 'numFmtId'), font: +(att(a, 'fontId') || 0), fill: +(att(a, 'fillId') || 0), border: +(att(a, 'borderId') || 0) }; xfs.push(xf); }
    else if (n === 'alignment' && up === 'xf' && stack[1] === 'cellXfs') Object.assign(xf, { h: att(a, 'horizontal'), v: att(a, 'vertical'), wrap: on(att(a, 'wrapText')), indent: +(att(a, 'indent') || 0) });
  }, null, () => stack.pop());
  const base = fonts[0] || {};
  return xfs.map((x) => {
    const s = { ...fonts[x.font], ...borders[x.border] }, f = fills[x.fill], nf = numFmts[x.nf];
    if (s.size === base.size) delete s.size;
    if (f && f.kind && f.kind !== 'none' && f.fill && f.fill !== '#ffffff') s.fill = f.fill;
    if (nf && nf !== 'General') s.format = nf.replace(/^\[\$-[^\]]*\]/, '').slice(0, 255);
    if (x.h) s.align = { left: 'left', center: 'center', right: 'right', centerContinuous: 'center' }[x.h];
    if (x.v && x.v !== 'bottom') s.valign = { top: 'top', center: 'middle' }[x.v];
    if (x.wrap) s.wrap = true;
    if (x.indent) s.indent = x.indent;
    return { id: styleId(s), date: Sheets.isDate(s.format) };
  });
}
function readStrings(x) {
  const out = []; let s = null, take = false, sound = false;
  walk(x, (n) => { if (n === 'si') s = ''; else if (n === 't') take = !sound; else if (n === 'rPh') sound = true; }, (t) => { if (take && s !== null) s += t; }, (n) => { if (n === 'si') { out.push(unescText(s)); s = null; } else if (n === 't') take = false; else if (n === 'rPh') sound = false; });
  return out;
}
function readTable(x) {
  let t = null; const cols = [];
  walk(x, (n, a) => { if (n === 'table') { const m = area(att(a, 'ref')); if (m) t = { name: att(a, 'displayName') || att(a, 'name') || '', ...m, head: +(att(a, 'headerRowCount') ?? 1), foot: +(att(a, 'totalsRowCount') || 0) }; } else if (n === 'tableColumn') cols.push((att(a, 'name') || '').toLowerCase()); });
  return t && t.name ? { ...t, cols } : null;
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

function readSheet(book, sheet, x, { strings, look, days, tables, lost }) {
  const shared = new Map(), arrays = [], ghosts = [];
  let r = -1, c = -1, cell = null, take = null, buf = '', fa = null, n = 0;
  const parse = (s) => { const t = untable(formulaIn(s), tables, sheet, r); if (/\[\d+\]/.test(t.replace(/"[^"]*"/g, ''))) return null; return Sheets.parse(t, r, c, book.sheetId, book.formulas); };
  walk(x, (tag, a) => {
    switch (tag) {
      case 'row': {
        const at = att(a, 'r'); r = at ? at - 1 : r + 1; c = -1;
        if (!(r >= 0 && r < ROWS)) throw damaged();
        if (a.includes('ht=')) { const h = Math.round(att(a, 'ht') * 4 / 3); if (h >= 2 && (on(att(a, 'customHeight')) || Math.abs(h - 20) > 1)) sheet.R.size.set(r, Math.min(546, h)); }
        if (on(att(a, 'hidden'))) sheet.R.hidden.add(r);
        if (on(att(a, 'customFormat'))) { const s = look[att(a, 's')]; if (s?.id) sheet.R.style.set(r, s.id); }
        break;
      }
      case 'c': {
        const m = / r="([A-Z]{1,3})(\d+)"/.exec(a); c = m ? colIndex(m[1]) : c + 1;
        if (m && +m[2] - 1 !== r) r = m[2] - 1;
        if (!(c >= 0 && c < COLS && r >= 0 && r < ROWS)) throw damaged();
        const s = / s="(\d+)"/.exec(a), t = / t="(\w+)"/.exec(a);
        cell = { t: t ? t[1] : 'n', s: s ? look[s[1]] : null, v: null, f: null, is: null }; fa = null;
        break;
      }
      case 'f': fa = a; take = 'f'; buf = ''; break;
      case 'v': take = 'v'; buf = ''; break;
      case 't': if (cell) { take = 't'; buf = ''; } break;
      case 'mergeCell': { const m = area(att(a, 'ref')); if (m && (m.r1 !== m.r2 || m.c1 !== m.c2) && sheet.merged.length < 20000) sheet.merged.push(m); break; }
      case 'col': {
        const p = att(a, 'min') - 1, q = Math.min(COLS, +att(a, 'max')), w = +att(a, 'width'), s = look[att(a, 'style')];
        if (!(p >= 0 && q > p)) break;
        if (q - p > 1000 && q === COLS) break; // one width for all that are left
        for (let i = p; i < q; i++) { if (w > 0 && on(att(a, 'customWidth') ?? '1')) sheet.C.size.set(i, pixels(w)); if (on(att(a, 'hidden'))) sheet.C.hidden.add(i); if (s?.id) sheet.C.style.set(i, s.id); }
        break;
      }
      case 'pane': if (/^frozen/.test(att(a, 'state') || '')) sheet.frozen = [Math.min(100, Math.trunc(att(a, 'ySplit') || 0)), Math.min(100, Math.trunc(att(a, 'xSplit') || 0))]; break;
      case 'sheetView': if (att(a, 'showGridLines') === '0') sheet.more.plain = true; break;
      case 'tabColor': { const k = att(a, 'rgb'); if (k && /^[0-9a-f]{8}$/i.test(k)) sheet.more.tab = '#' + k.slice(2).toLowerCase(); break; }
      case 'autoFilter': { const m = area(att(a, 'ref')); if (m) sheet.filter = { range: { ...m, sheet }, columns: new Map() }; break; }
    }
  }, (t) => { if (take) buf += t; }, (tag) => {
    if (tag === 'v') { cell.v = buf; take = null; } else if (tag === 't' && take === 't') { cell.is = (cell.is || '') + buf; take = null; } else if (tag === 'f' && cell) {
      take = null;
      const kind = att(fa, 't'), si = att(fa, 'si'), ref = att(fa, 'ref');
      if (kind === 'shared') { if (buf) { const f = parse(buf); if (f) shared.set(si, f); cell.f = f && oldStyle(f, book.formulas); if (!f) lost.links++; } else { const f = shared.get(si); if (f && !f.wrong) cell.f = oldStyle(Sheets.fit(f, r, c, book.formulas), book.formulas); } } else if (kind === 'array') { const f = parse(buf), m = area(ref); cell.f = f; if (f && m) { m.first = true; arrays.push(m); } } else if (kind !== 'dataTable' && buf) { const f = parse(buf); if (!f) lost.links++; cell.f = f && oldStyle(f, book.formulas); }
    } else if (tag === 'c' && cell) {
      const { t, s, v } = cell;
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
  // What an array formula had put into other cells is not theirs.
  for (const a of arrays) if ((a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1) < 4e6) for (let i = sheet.next(a.r1); i <= a.r2; i = sheet.next(i + 1)) for (let k = a.c1; k <= a.c2; k++) { const y = sheet.cell(i, k); if (y && (i !== a.r1 || k !== a.c1) && !y.f) { y.v = null; y.val = null; } }
  // Merged cells only show their first one. Excel empties the others, but files from elsewhere may still have something there.
  const all = new Sheets.Apart();
  sheet.merged = sheet.merged.filter((m) => m.r2 - m.r1 <= 5000 && all.add(m));
  if (sheet.merged.length) for (let r = sheet.next(0); r < Infinity && all.left > 0; r = sheet.next(r + 1)) { const at = sheet.rows[r] && all.row(r); if (at) for (const y of sheet.rows[r].cells) { const m = y && at(y.c); if (m && !(r === m.r1 && y.c === m.c1)) { y.v = null; y.f = null; y.src = null; y.val = null; } } }
}
function readNotes(sheet, x) {
  let ref = null, s = '', take = false, n = 0;
  walk(x, (t, a) => { if (t === 'comment') { ref = area(att(a, 'ref')); s = ''; } else if (t === 't') take = true; }, (t) => { if (take && ref) s += t; }, (t) => { if (t === 't') take = false; else if (t === 'comment' && ref && s.trim() && n++ < 50000) { sheet.make(ref.r1, ref.c1).n = unescText(s).trim().slice(0, Sheets.LONG); ref = null; } });
}
/** Column, bar, line and pie charts that take their numbers from one block of cells. */
function readChart(book, sheet, x) {
  let kind = null, dir = '', take = false, buf = '', title = '', inTitle = 0, axis = 0; const refs = [];
  walk(x, (n, a) => { if (/^(bar|line|pie|area|doughnut|scatter)(3D)?Chart$/.test(n)) kind ??= n.replace(/(3D)?Chart/, ''); else if (n === 'barDir') dir = att(a, 'val'); else if (n === 'f') { take = true; buf = ''; } else if (n === 'title') inTitle++; else if (/Ax$/.test(n)) axis++; else if (n === 't' && inTitle && !axis) { take = 'title'; } }, (t) => { if (take === 'title') title += t; else if (take) buf += t; }, (n) => { if (n === 'f') { take = false; refs.push(buf); } else if (n === 't') take = false; else if (n === 'title') inTitle--; else if (/Ax$/.test(n)) axis--; });
  const type = { bar: dir === 'bar' ? 'bar' : 'column', line: 'line', area: 'line', pie: 'pie', doughnut: 'pie' }[kind];
  if (!type) return null;
  let on = null, all = null;
  for (const s of refs) { const f = Sheets.parse(s, 0, 0, book.sheetId), p = f.parts.length === 1 && f.parts[0].k ? f.parts[0] : null, q = p && Sheets.resolve(p, 0, 0); if (!q) continue; const o = p.s ? book.sheet(p.s) : sheet; on ??= o; if (o !== on) return null; all = all ? { r1: Math.min(all.r1, q.r1), c1: Math.min(all.c1, q.c1), r2: Math.max(all.r2, q.r2), c2: Math.max(all.c2, q.c2) } : { ...q }; }
  return all ? { type, range: { ...all, sheet: on }, ...(title && { title: title.slice(0, 200) }) } : null;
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
  const string = (s) => { count++; let i = strings.get(s); if (i === undefined) strings.set(s, (i = strings.size)); return i; };
  let charts = 0;
  book.sheets.forEach((s, i) => {
    const out = [], notes = [], xf = (id) => look.id(id);
    for (const r of lines(s)) {
      const id = s.R.id(r), row = s.rows[r], h = s.R.size.get(id), st = s.R.style.get(id), hid = s.hidden(r); let t = '';
      if (row) for (const y of row.cells) {
        if (!y) continue;
        if (y.n) notes.push(y);
        const v = y.val, k = y.s ? xf(y.s) : 0, a = `r="${cellName(r, y.c)}"${k ? ` s="${k}"` : ''}`;
        if (y.f && !y.f.wrong) {
          const many = !!y.arr || mayFill(y.f), f = esc(formulaOut(y.f, r, y.c, nameOf, !many)), x = values ? v : null, kind = typeof x === 'string' ? ' t="str"' : typeof x === 'boolean' ? ' t="b"' : isErr(x) ? ' t="e"' : '';
          if (many) dynamic = true;
          t += `<c ${a}${kind}${many ? ' cm="1"' : ''}><f${many ? ` t="array" ref="${cellName(r, y.c)}${y.arr ? ':' + cellName(r + y.arr.h - 1, y.c + y.arr.w - 1) : ''}"` : ''}>${f}</f>${x === null ? '' : `<v>${typeof x === 'string' ? escText(x) : typeof x === 'boolean' ? +x : isErr(x) ? (x === E.CIRC ? '#REF!' : x.code) : x}</v>`}</c>`;
        } else if (y.f) t += `<c ${a} t="s"><v>${string('=' + y.f.raw)}</v></c>`;
        else if (y.from && !values) continue;
        else if (v === null) { if (k) t += `<c ${a}/>`; } else if (typeof v === 'number') t += `<c ${a}><v>${v}</v></c>`; else if (typeof v === 'string') t += `<c ${a} t="s"><v>${string(v)}</v></c>`; else t += `<c ${a} t="${isErr(v) ? 'e' : 'b'}"><v>${isErr(v) ? v.code : +v}</v></c>`;
      }
      if (t || h || st || hid) out.push(`<row r="${r + 1}"${st ? ` s="${xf(st)}" customFormat="1"` : ''}${h ? ` ht="${h * 0.75}" customHeight="1"` : ''}${hid ? ' hidden="1"' : ''}>${t}</row>`);
    }
    const cols = []; for (const id of new Set([...s.C.size.keys(), ...s.C.hidden, ...s.C.style.keys()])) { const c = s.C.pos(id); if (c >= 0) cols.push([c, s.C.size.get(id) ?? 100, s.C.hidden.has(id), s.C.style.get(id)]); }
    cols.sort((a, b) => a[0] - b[0]);
    const [fr, fc] = s.frozen, rel = [];
    let x = `<worksheet xmlns="${MAIN}" xmlns:r="${REL}">${s.more.tab ? `<sheetPr><tabColor rgb="FF${s.more.tab.slice(1).toUpperCase()}"/></sheetPr>` : ''}<sheetViews><sheetView${s.more.plain ? ' showGridLines="0"' : ''}${i === 0 ? ' tabSelected="1"' : ''} workbookViewId="0">${fr || fc ? `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${cellName(fr, fc)}" activePane="${fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"/>`;
    x += `<cols>${spread(cols).map(([a, b, w, hid, st]) => `<col min="${a + 1}" max="${b + 1}" width="${((w - 5) / 7 + 5 / 7).toFixed(4)}" customWidth="1"${hid ? ' hidden="1"' : ''}${st ? ` style="${xf(st)}"` : ''}/>`).join('')}</cols>`;
    x += `<sheetData>${out.join('')}</sheetData>`;
    if (s.filter) x += `<autoFilter ref="${rangeName(s.filter.range)}"/>`;
    if (s.merged.length) x += `<mergeCells count="${s.merged.length}">${s.merged.map((m) => `<mergeCell ref="${rangeName(m)}"/>`).join('')}</mergeCells>`;
    const draw = [...s.charts.values()].filter((c) => c.range);
    if (draw.length) {
      rel.push(['drawing', `../drawings/drawing${i + 1}.xml`]); x += `<drawing r:id="rId${rel.length}"/>`;
      const own = draw.map((c) => { const n = ++charts; put(`xl/charts/chart${n}.xml`, chartOut(book, c, nameOf)); types.push([`/xl/charts/chart${n}.xml`, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml']); return n; });
      const emu = (px) => Math.round(px * 9525), spot = (A, px) => { const p = A.under(Math.max(0, px)); return [p, emu(px - A.start(p))]; };
      put(`xl/drawings/drawing${i + 1}.xml`, `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${draw.map((c, k) => { const [c1, x1] = spot(s.C, c.at.x), [r1, y1] = spot(s.R, c.at.y), [c2, x2] = spot(s.C, c.at.x + c.at.w), [r2, y2] = spot(s.R, c.at.y + c.at.h), q = (n, a, b, d, e) => `<xdr:${n}><xdr:col>${a}</xdr:col><xdr:colOff>${b}</xdr:colOff><xdr:row>${d}</xdr:row><xdr:rowOff>${e}</xdr:rowOff></xdr:${n}>`; return `<xdr:twoCellAnchor>${q('from', c1, x1, r1, y1)}${q('to', c2, x2, r2, y2)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${k + 2}" name="Chart ${k + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${REL}" r:id="rId${k + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`; }).join('')}</xdr:wsDr>`);
      put(`xl/drawings/_rels/drawing${i + 1}.xml.rels`, relations(own.map((n) => ['chart', `../charts/chart${n}.xml`])));
      types.push([`/xl/drawings/drawing${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.drawing+xml']);
    }
    if (notes.length) {
      rel.push(['comments', `../comments${i + 1}.xml`], ['vmlDrawing', `../drawings/vmlDrawing${i + 1}.vml`]); x += `<legacyDrawing r:id="rId${rel.length}"/>`;
      put(`xl/comments${i + 1}.xml`, `<comments xmlns="${MAIN}"><authors><author></author></authors><commentList>${notes.map((y) => `<comment ref="${cellName(y.r, y.c)}" authorId="0"><text><r><t xml:space="preserve">${escText(y.n)}</t></r></text></comment>`).join('')}</commentList></comments>`);
      files.push({ name: `xl/drawings/vmlDrawing${i + 1}.vml`, modified: new Date(1980, 0, 1), data: `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>${notes.map((y, k) => `<v:shape id="_x0000_s${1025 + i * 1024 + k}" type="#_x0000_t202" style="position:absolute;visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox/><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${y.c + 1}, 15, ${y.r}, 2, ${y.c + 3}, 15, ${y.r + 4}, 4</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${y.r}</x:Row><x:Column>${y.c}</x:Column></x:ClientData></v:shape>`).join('')}</xml>` });
      types.push([`/xl/comments${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml']);
    }
    put(`xl/worksheets/sheet${i + 1}.xml`, x.replace('<cols></cols>', '') + '</worksheet>');
    if (rel.length) put(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, relations(rel));
    types.push([`/xl/worksheets/sheet${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']); links.push(['worksheet', `worksheets/sheet${i + 1}.xml`]);
  });
  links.push(['styles', 'styles.xml'], ['sharedStrings', 'sharedStrings.xml']);
  if (dynamic) { links.push(['sheetMetadata', 'metadata.xml']); types.push(['/xl/metadata.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml']); put('xl/metadata.xml', `<metadata xmlns="${MAIN}" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`); }
  const defined = [...book.names.values()].filter((n) => n.f && !n.f.wrong).map((n) => `<definedName name="${esc(n.name)}">${esc(formulaOut(n.f, 0, 0, nameOf))}</definedName>`);
  book.sheets.forEach((s, i) => { if (s.filter) defined.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(Sheets.quoted(nameOf(s.id)))}!${rangeName(s.filter.range, '$')}</definedName>`); });
  put('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(nameOf(s.id))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${defined.length ? `<definedNames>${defined.join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`);
  put('xl/styles.xml', look.text());
  put('xl/sharedStrings.xml', `<sst xmlns="${MAIN}" count="${count}" uniqueCount="${strings.size}">${[...strings.keys()].map((s) => `<si><t xml:space="preserve">${escText(s)}</t></si>`).join('')}</sst>`);
  put('xl/_rels/workbook.xml.rels', relations(links));
  put('_rels/.rels', relations([['officeDocument', 'xl/workbook.xml']]));
  put('[Content_Types].xml', `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>${types.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('')}</Types>`);
  files.reverse(); // what is in the file comes first
  return zipper().zip(files, { pack: true, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const relations = (l) => `<Relationships xmlns="${PKG}/relationships">${l.map(([t, p], i) => `<Relationship Id="rId${i + 1}" Type="${t === 'sheetMetadata' ? REL : REL}/${t}" Target="${p}"/>`).join('')}</Relationships>`;
const rangeName = (a, d = '') => `${d}${colName(a.c1)}${d}${a.r1 + 1}:${d}${colName(a.c2)}${d}${a.r2 + 1}`;
/** The rows there is something to say about. */
const lines = (s) => { const A = s.R, l = new Set([...A.size.keys(), ...A.hidden, ...A.style.keys()].map((id) => A.pos(id)).filter((r) => r >= 0)); for (let r = s.next(0); r < Infinity; r = s.next(r + 1)) l.add(r); return [...l].sort((a, b) => a - b); };
/** Columns next to each other that look the same, as [first, last, …]. */
function spread(cols) { const out = []; for (const [c, w, h, s] of cols) { const l = out.at(-1); if (l && l[1] === c - 1 && l[2] === w && l[3] === h && l[4] === s) l[1] = c; else out.push([c, c, w, h, s]); } return out; }
/** Whether a formula would give one value less in an older Excel, which has to be told that this one works with arrays. */
function mayFill(f) { return f.refs.some((x) => x.k !== 'cell') && oldStyle(f) !== f ? true : /\b(FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|LET|LAMBDA|MAP|REDUCE|SCAN|BYROW|BYCOL|MAKEARRAY|XLOOKUP|TRANSPOSE|TEXTSPLIT|VSTACK|HSTACK|TAKE|DROP|CHOOSEROWS|CHOOSECOLS|TOCOL|TOROW|WRAPROWS|WRAPCOLS|EXPAND)\(/.test(f.key) || /[{#]/.test(f.key.replace(/"[^"]*"/g, '')); }

class Look {
  constructor() { this.fonts = ['<font><sz val="10"/><name val="Arial"/><family val="2"/></font>']; this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']; this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>']; this.formats = new Map(); this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']; this.ids = new Map([['', 0]]); }
  one(list, x) { let i = list.indexOf(x); if (i < 0) { i = list.length; list.push(x); } return i; }
  id(k) {
    if (this.ids.has(k)) return this.ids.get(k);
    const s = styleOf(k), rgb = (c) => `rgb="FF${c.slice(1).toUpperCase()}"`;
    const font = this.one(this.fonts, `<font>${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}${s.strike ? '<strike/>' : ''}${s.underline ? '<u/>' : ''}<sz val="${s.size || 10}"/>${s.color ? `<color ${rgb(s.color)}/>` : ''}<name val="${s.font === 'serif' ? 'Times New Roman' : s.font === 'mono' ? 'Courier New' : 'Arial'}"/><family val="${s.font === 'serif' ? 1 : s.font === 'mono' ? 3 : 2}"/></font>`);
    const fill = s.fill ? this.one(this.fills, `<fill><patternFill patternType="solid"><fgColor ${rgb(s.fill)}/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (n) => { if (!s[n]) return `<${n}/>`; const [k2, c] = s[n].split(' '); return `<${n} style="${k2}"><color ${rgb(c)}/></${n}>`; };
    const border = this.one(this.borders, `<border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border>`);
    let nf = 0;
    if (s.format) { const known = Object.entries(FORMATS).find(([, v]) => v === s.format); if (known && ![5, 6, 7, 8, 14, 22, 37, 38, 39, 40, 41, 42, 43, 44].includes(+known[0])) nf = +known[0]; else { nf = this.formats.get(s.format); if (nf === undefined) this.formats.set(s.format, (nf = 164 + this.formats.size)); } }
    const align = `<alignment${s.align ? ` horizontal="${s.align}"` : ''}${s.valign ? ` vertical="${s.valign === 'top' ? 'top' : 'center'}"` : ''}${s.wrap ? ' wrapText="1"' : ''}${s.indent ? ` indent="${s.indent}"` : ''}/>`;
    const xf = `<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${nf ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''} applyAlignment="1">${align}</xf>`;
    const i = this.one(this.xfs, xf);
    this.ids.set(k, i);
    return i;
  }
  text() { return `<styleSheet xmlns="${MAIN}">${this.formats.size ? `<numFmts count="${this.formats.size}">${[...this.formats].map(([f, i]) => `<numFmt numFmtId="${i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : ''}<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills><borders count="${this.borders.length}">${this.borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`; }
}
function chartOut(book, c, nameOf) {
  const d = Sheets.chartData(book, c), s = c.range.sheet, q = esc(Sheets.quoted(nameOf(s.id))), ref = (a) => `${q}!$${colName(a.c1)}$${a.r1 + 1}:$${colName(a.c2)}$${a.r2 + 1}`;
  const nums = (a, l) => `<c:numRef><c:f>${ref(a)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${l.length}"/>${l.map((v, i) => (typeof v === 'number' ? `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>` : '')).join('')}</c:numCache></c:numRef>`;
  const texts = (a, l) => `<c:strRef><c:f>${ref(a)}</c:f><c:strCache><c:ptCount val="${l.length}"/>${l.map((v, i) => `<c:pt idx="${i}"><c:v>${escText(String(v))}</c:v></c:pt>`).join('')}</c:strCache></c:strRef>`;
  const ser = (c.type === 'pie' ? d.series.slice(0, 1) : d.series).map((x, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${x.head ? `<c:tx>${texts(x.head, [x.name])}</c:tx>` : ''}${d.labelsAt ? `<c:cat>${texts(d.labelsAt, d.labels)}</c:cat>` : ''}<c:val>${nums(x.at, x.values)}</c:val>${c.type === 'line' ? '<c:smooth val="0"/>' : ''}</c:ser>`).join('');
  const ax = '<c:axId val="1"/><c:axId val="2"/>', axes = `<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="${c.type === 'bar' ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${c.type === 'bar' ? 'l' : 'b'}"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${c.type === 'bar' ? 't' : 'l'}"/><c:majorGridlines/><c:crossAx val="1"/></c:valAx>`;
  const body = c.type === 'pie' ? `<c:pieChart><c:varyColors val="1"/>${ser}</c:pieChart>` : c.type === 'line' ? `<c:lineChart><c:grouping val="standard"/>${ser}<c:marker val="1"/>${ax}</c:lineChart>${axes}` : `<c:barChart><c:barDir val="${c.type === 'bar' ? 'bar' : 'col'}"/><c:grouping val="clustered"/>${ser}${ax}</c:barChart>${axes}`;
  return `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}"><c:chart>${c.title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:rPr lang="en-US"/><a:t>${escText(c.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` : ''}<c:autoTitleDeleted val="${c.title ? 0 : 1}"/><c:plotArea><c:layout/>${body}</c:plotArea>${d.series.length > 1 || c.type === 'pie' ? '<c:legend><c:legendPos val="r"/></c:legend>' : ''}<c:plotVisOnly val="1"/></c:chart></c:chartSpace>`;
}

/** What a chart shows. Text in the first column names the rows and text in the first row names the columns. A block that is wider than
 *  it is high has its rows as series. */
function chartData(book, c) {
  const { sheet, r1, c1 } = c.range; let { r2, c2 } = c.range;
  const [h, w] = sheet.used(true); r2 = Math.min(r2, Math.max(h - 1, r1)); c2 = Math.min(c2, Math.max(w - 1, c1));
  const across = c.across ?? (c2 - c1 > r2 - r1), at = (i, k) => (across ? book.read(sheet, r1 + k, c1 + i) : book.read(sheet, r1 + i, c1 + k)), n = (across ? c2 - c1 : r2 - r1) + 1, m = Math.min((across ? r2 - r1 : c2 - c1) + 1, 64);
  const text = (i, k) => (across ? Sheets.shownText(sheet, r1 + k, c1 + i) : Sheets.shownText(sheet, r1 + i, c1 + k));
  const box = (i1, k1, i2, k2) => (across ? { r1: r1 + k1, c1: c1 + i1, r2: r1 + k2, c2: c1 + i2 } : { r1: r1 + i1, c1: c1 + k1, r2: r1 + i2, c2: c1 + k2 });
  let head = n > 1; // a first row of names, unless it is numbers like the rest
  if (head) { let words = 0, nums = 0; for (let k = 0; k < m; k++) { const v = at(0, k); if (typeof v === 'string') words++; else if (typeof v === 'number' && k > 0) nums++; } head = words > 0 && nums === 0; }
  const start = head ? 1 : 0;
  let named = m > 1; // a first column of names or dates
  if (named) { let words = 0, all = 0; for (let i = start; i < Math.min(n, 200); i++) { const v = at(i, 0); if (v === null) continue; all++; if (typeof v !== 'number' || Sheets.isDate(styleOf(across ? sheet.styleId(r1, c1 + i) : sheet.styleId(r1 + i, c1)).format)) words++; } named = all > 0 && words * 2 > all || (head && typeof at(0, 0) !== 'string' && at(0, 0) === null); }
  const labels = [], series = [], most = Math.min(n, 20000);
  for (let i = start; i < most; i++) labels.push(named ? text(i, 0) : String(i - start + 1));
  for (let k = named ? 1 : 0; k < m; k++) { const values = []; for (let i = start; i < most; i++) { const v = at(i, k); values.push(typeof v === 'number' ? v : null); } if (values.some((v) => v !== null)) series.push({ name: head ? text(0, k) || `Series ${series.length + 1}` : `Series ${series.length + 1}`, values, at: box(start, k, most - 1, k), head: head ? box(0, k, 0, k) : null, format: styleOf(across ? sheet.styleId(r1 + k, c1 + start) : sheet.styleId(r1 + start, c1 + k)).format }); }
  return { labels, series, labelsAt: named ? box(start, 0, most - 1, 0) : null };
}

Object.assign(Sheets, { readXlsx, writeXlsx, chartData, oldStyle, formulaOut, formulaIn });
if (node) module.exports = Sheets;
})();
