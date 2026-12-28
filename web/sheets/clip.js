// Copy and paste. What goes out is a table that Excel, Google Sheets and text editors can read. What comes in is never trusted: it is
// parsed into a document of its own that runs nothing and loads nothing, and only values, formulas and looks are taken from it.
'use strict';

(() => {
const { Sheets } = globalThis;
const { View, ROWS, COLS, styleOf, styleId, restyle, ui } = Sheets;
const MOST = 400000;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A style as CSS, for other programs. */
function css(s) {
  const out = [], face = { serif: 'Georgia,serif', mono: 'Courier New,monospace' }[s.font];
  if (s.bold) out.push('font-weight:bold');
  if (s.italic) out.push('font-style:italic');
  if (s.underline || s.strike) out.push(`text-decoration:${[s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ')}`);
  if (s.size) out.push(`font-size:${s.size}pt`);
  if (face) out.push(`font-family:${face}`);
  if (s.color) out.push(`color:${s.color}`);
  if (s.fill) out.push(`background-color:${s.fill}`);
  if (s.align) out.push(`text-align:${s.align}`);
  if (s.valign) out.push(`vertical-align:${s.valign}`);
  if (s.wrap) out.push('white-space:pre-wrap');
  for (const k of ['top', 'right', 'bottom', 'left']) if (s[k]) { const [kind, c] = s[k].split(' '); out.push(`border-${k}:${{ thin: '1px solid', medium: '2px solid', thick: '3px solid', dashed: '1px dashed', dotted: '1px dotted', double: '3px double' }[kind]} ${c}`); }
  if (s.format) out.push(`mso-number-format:'${s.format.replace(/[\\'"<>;{}]/g, (c) => '\\' + c.charCodeAt(0).toString(16) + ' ')}'`);
  return out.join(';');
}
const NAMES = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080' };
function colour(v) {
  v = (v || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return '#' + [...v.slice(1)].map((c) => c + c).join('');
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?/.exec(v);
  if (m) return m[4] === '0' ? null : '#' + [m[1], m[2], m[3]].map((n) => Math.min(255, +n).toString(16).padStart(2, '0')).join('');
  return Object.hasOwn(NAMES, v) ? NAMES[v] : null;
}
/** Declarations of a style, as text, to one of ours. */
function look(text) {
  const s = {}, d = new Map();
  for (const m of text.matchAll(/([\w-]+)\s*:\s*((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.|[^;"'\\])*)/g)) d.set(m[1].toLowerCase(), m[2].trim());
  const get = (k) => d.get(k) || '';
  if (/^(bold|[6-9]00)/.test(get('font-weight'))) s.bold = true;
  if (/italic/.test(get('font-style'))) s.italic = true;
  const line = get('text-decoration') + get('text-decoration-line');
  if (/underline/.test(line)) s.underline = true;
  if (/line-through/.test(line)) s.strike = true;
  const size = /^([\d.]+)(pt|px)/.exec(get('font-size')), pt = size && Math.round(size[1] * (size[2] === 'px' ? 0.75 : 1));
  if (pt && pt !== 10 && pt !== 11) s.size = pt;
  const ink = colour(get('color')), fill = colour(get('background-color')) || colour(get('background').split(/\s+(?![^(]*\))/)[0]);
  if (ink && ink !== '#000000') s.color = ink;
  if (fill && fill !== '#ffffff') s.fill = fill;
  if (/^(left|center|right)$/.test(get('text-align'))) s.align = get('text-align');
  if (/^(top|middle)$/.test(get('vertical-align'))) s.valign = get('vertical-align');
  if (/^(pre-wrap|normal)$/.test(get('white-space')) && /wrap/.test(get('white-space') + get('overflow-wrap') + get('word-wrap'))) s.wrap = true;
  for (const k of ['top', 'right', 'bottom', 'left']) {
    const m = /^([\d.]+)(px|pt)?\s+(solid|dashed|dotted|double)\s*(.*)$/.exec(get(`border-${k}`) || get('border'));
    if (m && +m[1]) { const w = m[1] * (m[2] === 'pt' ? 4 / 3 : 1); s[k] = `${m[3] !== 'solid' ? m[3] : w >= 2.5 ? 'thick' : w >= 1.6 ? 'medium' : 'thin'} ${colour(m[4]) || '#000000'}`; }
  }
  const nf = get('mso-number-format').replace(/^["']|["']$/g, '').replace(/\\([0-9a-f]{1,4}) ?/gi, (_, x) => String.fromCharCode(parseInt(x, 16))).replace(/\\(.)/g, '$1');
  const known = { General: '', '@': '@', 'Short Date': 'm/d/yyyy', 'Medium Date': 'd-mmm-yy', 'Long Date': 'dddd, mmmm d, yyyy', 'Short Time': 'h:mm', 'Medium Time': 'h:mm AM/PM', 'Long Time': 'h:mm:ss AM/PM', Percent: '0.00%', Fixed: '0.00', Standard: '#,##0.00', Scientific: '0.00E+00' };
  const f = Object.hasOwn(known, nf) ? known[nf] : nf;
  if (f && Sheets.validFormat(f)) s.format = f;
  return s;
}
/** The words in an element, with its line breaks. */
function words(el) {
  let s = '', n = 0;
  const go = (e) => { for (const k of e.childNodes) { if (++n > 20000) return; if (k.nodeType === 3) s += k.data.replace(/[\t\n\r ]+/g, ' '); else if (k.nodeType === 1 && !/^(STYLE|SCRIPT)$/.test(k.tagName)) { if (k.tagName === 'BR') s += '\n'; else { if (/^(P|DIV|LI)$/.test(k.tagName) && s && !s.endsWith('\n')) s += '\n'; go(k); } } } };
  go(el);
  return s.replace(/ *\n */g, '\n').replace(/\u00a0/g, ' ').trim();
}

/** A table from another program, as { rows: [[{ text, value, r1c1, style }]], merged }. */
function table(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html'), t = doc.querySelector('table');
  if (!t) return null;
  const classes = new Map(); // Excel puts the looks into a list of classes
  for (const e of doc.querySelectorAll('style')) for (const m of e.textContent.slice(0, 500000).matchAll(/([^{}]*)\{([^{}]*)\}/g)) for (const n of m[1].matchAll(/(?:^|[\s,>])(?:td)?\.([\w-]+)/g)) classes.set(n[1], (classes.get(n[1]) || '') + ';' + m[2]);
  const rows = [], merged = [], taken = new Set();
  let total = 0;
  const looks = new Map();
  for (const tr of t.rows) {
    const r = rows.length, row = [];
    rows.push(row);
    let c = 0;
    for (const td of tr.cells) {
      while (taken.has(`${r},${c}`)) c++;
      if (++total > MOST || c >= COLS) return { rows, merged };
      const text = [...td.classList].map((k) => classes.get(k) || '').join(';') + ';' + (td.getAttribute('style') || '');
      if (!looks.has(text)) looks.set(text, look(text));
      const style = { ...looks.get(text) }, inner = td.firstElementChild;
      if (td.tagName === 'TH' || (inner && /^(B|STRONG)$/.test(inner.tagName) && td.childNodes.length === 1)) style.bold = true;
      if (td.getAttribute('align') && !style.align && /^(left|center|right)$/.test(td.getAttribute('align'))) style.align = td.getAttribute('align');
      const cell = { text: words(td), style, r1c1: td.getAttribute('data-sheets-formula') };
      const own = td.getAttribute('data-sheets-value');
      if (own) try { const v = JSON.parse(own); if (v && v[1] === 3 && typeof v[3] === 'number') cell.value = v[3]; else if (v && v[1] === 4) cell.value = !!v[4]; else if (v && v[1] === 2 && typeof v[2] === 'string') cell.value = v[2]; } catch { /* the text will do */ }
      const form = td.getAttribute('data-sheets-numberformat');
      if (form) try { const f = JSON.parse(form); if (typeof f[2] === 'string' && Sheets.validFormat(f[2])) style.format = f[2]; else if (f[1] === 5 || f[1] === 7) style.format = 'm/d/yyyy'; else if (f[1] === 3) style.format = '0.00%'; } catch { /* without a format */ }
      row[c] = cell;
      const w = Math.min(td.colSpan || 1, 200), hh = Math.min(td.rowSpan || 1, 1000);
      if (w > 1 || hh > 1) { if (cell.text || w * hh < 2000) merged.push({ r1: r, c1: c, r2: r + hh - 1, c2: c + w - 1 }); for (let i = 0; i < hh; i++) for (let k = 0; k < w; k++) if (i || k) taken.add(`${r + i},${c + k}`); }
      c += w;
    }
  }
  return { rows, merged };
}

Object.assign(View.prototype, {
  copy(e, cut = false) {
    if (this.editing) return; // the browser copies the text
    e.preventDefault();
    if (this.ranges.length > 1) { ui.toast('Only one area can be copied at a time'); return; }
    if (cut && this.file.readonly) cut = false;
    const s = this.sheet, a = this.grown(this.trimmed(this.range));
    if ((a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1) > MOST) { ui.toast('That is too much to copy at once'); return; }
    this.book.run();
    const rows = [];
    for (let r = a.r1; r <= a.r2; r++) if (s.hidden(r) !== 2) rows.push(r); // what a filter hides isn't copied or cut
    const text = [], cells = [], lines = [], light = rows.length * (a.c2 - a.c1 + 1) <= 40000;
    for (const r of rows) {
      const t = [], j = []; let tr = '';
      for (let c = a.c1; c <= a.c2; c++) {
        const x = s.cell(r, c), shown = Sheets.shownText(s, r, c), st = styleOf(s.styleId(r, c)), m = s.merged.length ? s.mergedAt(r, c) : null;
        t.push(/[\t\n"]/.test(shown) ? `"${shown.replace(/"/g, '""')}"` : shown);
        if (!light) continue;
        j.push(!x || (x.empty && !x.from) ? 0 : [x.f ? null : Sheets.packedValue(x.from ? x.val : x.v), x.s ? st : 0, x.n || 0, x.f ? (x.f.wrong ? '=' + x.f.raw : this.book.formulaText(x)) : 0]);
        if (m && (m.r1 !== r || m.c1 !== c)) continue;
        const look2 = css(st), v = x ? x.val : null, more = typeof v === 'number' ? ` data-sheets-value="${esc(JSON.stringify({ 1: 3, 3: v }))}"` : '';
        tr += `<td${m ? ` colspan="${m.c2 - m.c1 + 1}" rowspan="${m.r2 - m.r1 + 1}"` : ''}${look2 ? ` style="${esc(look2)}"` : ''}${more}>${esc(shown).replace(/\n/g, '<br>')}</td>`;
      }
      text.push(t.join('\t')); cells.push(j); lines.push(`<tr>${tr}</tr>`);
    }
    const id = Sheets.tag(), plain = text.join('\n');
    this.clip = { id, sheet: s.id, area: a, rows: rows.length === a.r2 - a.r1 + 1 ? null : rows, cut, live: true, text: plain };
    e.clipboardData.setData('text/plain', plain);
    if (light) e.clipboardData.setData('text/html', `<meta charset="utf-8"><table data-allodial="${id}" data-cells="${esc(JSON.stringify({ at: [a.r1, a.c1], cells }))}">${lines.join('')}</table>`);
    this.grid.ask();
  },

  paste(e) {
    if (this.editing) return; // the browser puts the text into the open cell
    e.preventDefault();
    if (this.file.readonly) return;
    const html = e.clipboardData.getData('text/html'), text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    this.pasted(html, text);
  },
  /** Puts in what comes from the clipboard. Without `html` only the values. */
  pasted(html, text) {
    const { clip } = this, { r, c } = { r: this.range.r1, c: this.range.c1 };
    const mark = html && /data-allodial="([\w+-]+)"/.exec(html.slice(0, 2000));
    if (clip && ((mark && mark[1] === clip.id) || (!html && text === clip.text))) return this.pasteOwn(clip, r, c, { values: !html });
    if (html && html.length < 60e6 && /<table/i.test(html)) {
      let t = null, own = null;
      if (mark) { const doc = new DOMParser().parseFromString(html, 'text/html'); try { own = JSON.parse(doc.querySelector('table').getAttribute('data-cells')); } catch { own = null; } }
      if (own && Array.isArray(own.cells) && Array.isArray(own.at)) return this.pasteCells(own.cells.map((l) => (Array.isArray(l) ? l.map((x) => this.mine(x, own.at)) : [])));
      t = table(html);
      if (t && t.rows.length) return this.pasteCells(t.rows.map((l) => Array.from(l, (x) => x || null)), t.merged);
    }
    if (!text) return false;
    const rows = Sheets.csvCells(text.replace(/\n$/, ''), '\t');
    return this.pasteCells(rows.map((l) => l.map((t) => ({ text: t }))));
  },
  /** A cell that was copied in another window of this program. It may be made up, so everything in it is checked. */
  mine(x, at) {
    if (!Array.isArray(x)) return { value: null, style: {} };
    const [v, s, n, f] = x, ok = v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && isFinite(v));
    return { packed: ok ? v : null, style: s && typeof s === 'object' ? s : {}, note: typeof n === 'string' ? n : '', formula: typeof f === 'string' ? f : null, at: at.map((i) => (Number.isInteger(i) && i >= 0 ? i : 0)) };
  },

  /** Merged areas that some rows of a paste would touch, and whether one of them goes beyond it. */
  mergesAt(s, rows, c1, c2) { const set = new Set(s.merged.length ? rows : []), all = (m) => Array.from({ length: m.r2 - m.r1 + 1 }, (_, i) => set.has(m.r1 + i)), cut = s.merged.filter((m) => m.c1 <= c2 && m.c2 >= c1 && all(m).includes(true)); return [cut, cut.some((m) => m.c1 < c1 || m.c2 > c2 || all(m).includes(false))]; },
  /** Cells from somewhere else. A selection that is a multiple of their size is filled with them. Rows that a filter hides are passed over. */
  pasteCells(rows, merged = []) {
    const s = this.sheet, { book } = this, a = this.trimmed(this.range), h0 = rows.length, w0 = rows.reduce((m, l) => Math.max(m, l.length), 1), [th, tw] = this.times(a, h0, w0);
    if (h0 * th * w0 * tw > MOST) { ui.toast('That is too much to paste at once'); return false; }
    const into = this.rowsFrom(a.r1, h0 * th); if (into.length < h0 * th || a.c1 + w0 * tw > COLS) { ui.toast('There is no room for it here'); return false; }
    const to = { r1: into[0], c1: a.c1, r2: into[into.length - 1], c2: a.c1 + w0 * tw - 1 }, [cut, over] = this.mergesAt(s, into, to.c1, to.c2);
    if (h0 * w0 > 1 && over) { ui.toast('Merged cells are in the way'); return false; }
    const steps = [], wrap = [];
    for (const [n, r] of into.entries()) for (let c = to.c1; c <= to.c2; c++) {
      const i = n % h0, k = (c - to.c1) % w0, x = rows[i][k];
      if (x === undefined) continue;
      const was = s.styleId(r, c), base = { t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c) };
      if (!x) { steps.push({ ...base, e: Sheets.pack(null, x === null ? '' : was) }); continue; }
      let st = x.style ? styleId(x.style) : was, f = null, v = null;
      if (x.formula || x.r1c1) {
        try { f = x.formula ? Sheets.parse(x.formula.slice(1), x.at[0] + i, x.at[1] + k, book.sheetId, book.formulas) : Sheets.fromR1C1(x.r1c1.replace(/^=/, ''), r, c, book.sheetId, book.formulas); } catch { f = null; }
        if (f && !f.wrong) f = Sheets.fit(f, r, c, book.formulas);
      }
      if (f && !f.wrong) v = Sheets.encode(f, s.id, r, c, book.places);
      else {
        f = null;
        if (x.packed !== undefined) v = x.packed;
        else if (x.value !== undefined) v = Sheets.packedValue(x.value);
        else if (x.text && x.text[0] === '=' && x.text.length > 1 && !x.style) { const g = book.parse(x.text.slice(1), s, r, c); if (g.wrong) v = Sheets.packedValue(x.text); else { f = g; v = Sheets.encode(g, s.id, r, c, book.places); } } else {
          const own = styleOf(st).format, t = own === '@' ? { v: x.text || null } : Sheets.meaning(x.text || '');
          v = Sheets.packedValue(typeof t.v === 'string' && t.v.length > Sheets.LONG ? t.v.slice(0, Sheets.LONG) : t.v);
          if (t.nf && !own) st = restyle(st, { format: t.nf });
        }
      }
      if (typeof v === 'string' && v.includes('\n')) wrap.push(r);
      steps.push({ ...base, e: Sheets.pack(v, st, x.note || ''), ...(f && { f }) });
    }
    const list = merged.filter((m) => m.r2 < h0 && m.c2 < w0);
    if (cut.length || list.length) { const all = s.merged.filter((m) => !cut.includes(m)); if (th * tw < 200) for (let i = 0; i < th; i++) for (let k = 0; k < tw; k++) for (const m of list) this.lay(all, into[i * h0 + m.r1], into[i * h0 + m.r2], m, to.c1 + k * w0); if (cut.length) steps.unshift(this.mergeStep(s, [])); steps.push(this.mergeStep(s, all)); }
    return this.run(steps, { after: () => { this.choose(to); return this.taller(s, wrap); } });
  },
  /** Adds a merged area that came along, unless there are filtered rows in between now. */
  lay(all, r1, r2, m, c) { if (r2 - r1 === m.r2 - m.r1) all.push({ r1, r2, c1: c + m.c1, c2: c + m.c2 }); },
  /** How many times something fits into what is selected. */
  times(a, h0, w0) { const H = this.rowsOf(a.r1, a.r2).length || 1, W = a.c2 - a.c1 + 1; return H % h0 === 0 && W % w0 === 0 ? [H / h0, W / w0] : H % h0 === 0 && W === 1 ? [H / h0, 1] : W % w0 === 0 && H === 1 ? [1, W / w0] : [1, 1]; },

  /** Cells of this file that were copied or cut. `values` leaves formulas and looks behind, and `looks` takes only the looks. */
  pasteOwn(clip, r, c, { values, looks } = {}) {
    const from = this.book.sheet(clip.sheet), a = clip.area, s = this.sheet;
    if (!from) return false;
    const rows = clip.rows || Array.from({ length: a.r2 - a.r1 + 1 }, (_, i) => a.r1 + i);
    if (clip.cut) {
      const into = this.rowsFrom(r, rows.length), to = { r1: into[0], c1: c, r2: into[into.length - 1], c2: c + a.c2 - a.c1 };
      if (!this.move(from, a, s, r, c, rows, into)) return false;
      this.clip = null; this.choose(to);
      return true;
    }
    const h0 = rows.length, w0 = a.c2 - a.c1 + 1, sel = this.trimmed(this.range), [th, tw] = r === sel.r1 && c === sel.c1 ? this.times(sel, h0, w0) : [1, 1];
    if (h0 * th * w0 * tw > MOST) { ui.toast('That is too much to paste at once'); return false; }
    const into = this.rowsFrom(r, h0 * th), to = { r1: into[0], c1: c, r2: into[into.length - 1], c2: c + w0 * tw - 1 };
    if (into.length < h0 * th || to.c2 >= COLS) { ui.toast('There is no room for it here'); return false; }
    const [cut, over] = this.mergesAt(s, into, to.c1, to.c2);
    if (h0 * w0 > 1 && over) { ui.toast('Merged cells are in the way'); return false; }
    const steps = [];
    for (const [n, i] of into.entries()) for (let k = to.c1; k <= to.c2; k++) {
      const sr = rows[n % h0], sc = a.c1 + ((k - to.c1) % w0), x = from.cell(sr, sc);
      if (values) { const v = x ? x.val : null; steps.push(this.value(s, i, k, v, styleOf(from.styleId(sr, sc)).format)); continue; }
      if (looks) { const was = s.cell(i, k), e = was && !was.empty ? this.book.pack(was) : null, st = from.styleId(sr, sc); steps.push({ t: 'cell', s: s.id, r: s.R.id(i), c: s.C.id(k), e: Array.isArray(e) ? Sheets.pack(e[0], st, e[2], e[3]) : Sheets.pack(e, st), ...(was?.f && { f: was.f }) }); continue; }
      const step = x?.from ? this.value(s, i, k, x.val) : this.copied(x, s, i, k);
      if ((!x || !x.s) && from.styleId(sr, sc)) { const e = step.e; step.e = Array.isArray(e) ? Sheets.pack(e[0], from.styleId(sr, sc), e[2], e[3]) : Sheets.pack(e, from.styleId(sr, sc)); }
      steps.push(step);
    }
    if (!values && !clip.rows) {
      const parts = [], wide = tw > 1 ? w0 * tw : 0; if (to.r2 - to.r1 + 1 === into.length) parts.push({ ...a, r: to.r1 }); else for (const [n, i] of into.entries()) { const l = parts[parts.length - 1]; if (n % h0 && i === into[n - 1] + 1) l.r2++; else parts.push({ ...a, r1: rows[n % h0], r2: rows[n % h0], r: i }); }
      steps.push(...this.along(from, parts, s, c, { high: parts.length === 1 && th > 1 ? h0 * th : 0, wide }));
    }
    const list = values || clip.rows ? [] : from.merged.filter((m) => m.r1 >= a.r1 && m.r2 <= a.r2 && m.c1 >= a.c1 && m.c2 <= a.c2);
    if (!values && !looks && (cut.length || list.length)) { const all = s.merged.filter((m) => !cut.includes(m)); for (let i = 0; i < th; i++) for (let k = 0; k < tw; k++) for (const m of list) this.lay(all, into[i * h0 + m.r1 - a.r1], into[i * h0 + m.r2 - a.r1], m, c + k * w0 - a.c1); if (cut.length) steps.unshift(this.mergeStep(s, [])); steps.push(this.mergeStep(s, all)); }
    return this.run(steps, { after: () => this.choose(to) });
  },
  /** From a menu, where the browser may not let a page see the clipboard. */
  async pasteMenu(how) {
    if (this.clip?.live) { this.pasteOwn(this.clip, this.range.r1, this.range.c1, how || {}); return; }
    try {
      const l = await navigator.clipboard.read(); let html = '', text = '';
      for (const x of l) { if (x.types.includes('text/html') && !how) html = await (await x.getType('text/html')).text(); if (x.types.includes('text/plain')) text = await (await x.getType('text/plain')).text(); }
      this.pasted(html, text.replace(/\r\n?/g, '\n'));
    } catch { ui.toast(`Your browser wants you to press ${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+'}V for this`); }
  },
});
Object.assign(Sheets, { pastedTable: table, cssLook: look });
})();
