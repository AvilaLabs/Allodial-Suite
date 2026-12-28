// What lies over the cells, in the words of Excel's files: rules for looks, rules for what may be typed, tables, comments with replies,
// groups, small charts in cells, charts and printing. xlsx.js calls this and hands over its reader and writer as `X`.
'use strict';

(() => {
const Sheets = typeof module !== 'undefined' ? require('./things.js') : globalThis.Sheets;
const { ROWS, COLS, isErr, colName, cellName, styleOf, styleId } = Sheets;
const M14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main', XM = 'http://schemas.microsoft.com/office/excel/2006/main';
const flip = (o) => Object.fromEntries(Object.entries(o).map(([a, b]) => [b, a]));
const HEX = /^#[0-9a-f]{6}$/, rgb = (c) => `rgb="FF${c.slice(1).toUpperCase()}"`;
/** Names that look like Excel's, always the same for the same thing. */
const guid = (kind, n) => `{${kind.toString(16).padStart(8, '0').toUpperCase()}-0000-4000-8000-${n.toString(16).padStart(12, '0').toUpperCase()}}`;

const OPS = { '>': 'greaterThan', '>=': 'greaterThanOrEqual', '<': 'lessThan', '<=': 'lessThanOrEqual', '=': 'equal', '<>': 'notEqual', between: 'between', outside: 'notBetween' }, OPS_IN = flip(OPS);
const DAYS = { today: 'today', yesterday: 'yesterday', tomorrow: 'tomorrow', last7: 'last7Days', week: 'thisWeek', lastweek: 'lastWeek', nextweek: 'nextWeek', month: 'thisMonth', lastmonth: 'lastMonth', nextmonth: 'nextMonth' }, DAYS_IN = flip(DAYS);
const ICONS = { arrows: '3Arrows', triangles: '3Arrows', lights: '3TrafficLights1', signs: '3Symbols', flags: '3Flags', arrows4: '4Arrows', arrows5: '5Arrows', bars: '5Rating', quarters: '5Quarters' }, ICONS_IN = { ...flip(ICONS), '3Arrows': 'arrows', '3ArrowsGray': 'arrows', '3TrafficLights2': 'lights', '3Signs': 'signs', '3Symbols2': 'signs', '4ArrowsGray': 'arrows4', '5ArrowsGray': 'arrows5', '4Rating': 'arrows4', '4RedToBlack': 'arrows4', '4TrafficLights': 'arrows4', '3Triangles': 'triangles', '3Stars': 'signs', '5Boxes': 'quarters' };

/** A look as the difference that a rule makes. */
function dxf(s, X) {
  const font = `${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}${s.strike ? '<strike/>' : ''}${s.underline ? '<u/>' : ''}${s.color ? `<color ${rgb(s.color)}/>` : ''}`, sides = ['left', 'right', 'top', 'bottom'].filter((k) => s[k]);
  return `<dxf>${font && `<font>${font}</font>`}${s.format ? `<numFmt numFmtId="${X.formatId(s.format)}" formatCode="${X.esc(s.format)}"/>` : ''}${s.fill ? `<fill><patternFill patternType="solid"><fgColor ${rgb(s.fill)}/><bgColor ${rgb(s.fill)}/></patternFill></fill>` : ''}${sides.length ? `<border>${sides.map((k) => { const [a, c] = s[k].split(' '); return `<${k} style="${a}"><color ${rgb(c)}/></${k}>`; }).join('')}</border>` : ''}</dxf>`;
}

// ---- writing ------------------------------------------------------------------------------------------------------------------------

/** A typed value or formula of a rule, as Excel has it. `move` is how far the area is from the first one. */
function partOut(book, x, k, X, a) {
  const f = x.f[k]; if (f) return X.esc(X.formulaOut(a ? Sheets.fit(f, a.r1, a.c1, book.formulas) : f, a?.r1 ?? 0, a?.c1 ?? 0, X.nameOf));
  const v = x[k]; return typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v).toUpperCase() : X.esc(`"${String(v ?? '').replace(/"/g, '""')}"`);
}
/** Conditional formats of a sheet: what stands in the sheet, and what goes to its end because it is newer. */
function rulesOut(book, s, X, extra) {
  let out = '', n = 0; const late = [];
  for (const [id, x] of Sheets.ruleList(s)) {
    if (!x.on.length || x.off) continue;
    const with_f = Object.keys(x.f).length || /^(text|blank|error|date)$/.test(x.type), places = with_f ? x.on.map((a) => [a]) : [x.on];
    for (const on of places) {
      const a = on[0], at = cellName(a.r1, a.c1), p = `priority="${++n}"${x.stop ? ' stopIfTrue="1"' : ''}`, look = x.look && styleId(x.look) ? ` dxfId="${X.dxf(dxf(styleOf(styleId(x.look)), X))}"` : '', part = (k) => `<formula>${partOut(book, x, k, X, a)}</formula>`, rule = (type, more, inner) => `<cfRule type="${type}"${look} ${p}${more || ''}>${inner || ''}</cfRule>`;
      const cfvo = (q, or) => { const t = q?.type || or; return `<cfvo type="${{ number: 'num' }[t] || t}"${t === 'min' || t === 'max' ? '' : ` val="${+q?.v || (q ? 0 : 50)}"`}/>`; };
      let t = '';
      switch (x.type) {
        case 'cell': t = rule('cellIs', ` operator="${OPS[x.op] || 'equal'}"`, part('a') + (x.op === 'between' || x.op === 'outside' ? part('b') : '')); break;
        case 'text': { const q = partOut(book, x, 'a', X, a), lit = !x.f.a, [type, op, f] = { has: ['containsText', 'containsText', `NOT(ISERROR(SEARCH(${q},${at})))`], not: ['notContainsText', 'notContains', `ISERROR(SEARCH(${q},${at}))`], begins: ['beginsWith', 'beginsWith', `LEFT(${at},LEN(${q}))=${q}`], ends: ['endsWith', 'endsWith', `RIGHT(${at},LEN(${q}))=${q}`] }[x.op] || []; t = x.op === 'is' ? rule('cellIs', ' operator="equal"', part('a')) : type && lit ? rule(type, ` operator="${op}" text="${X.esc(String(x.a ?? ''))}"`, `<formula>${f}</formula>`) : rule('expression', '', `<formula>${f || `NOT(ISERROR(SEARCH(${q},${at})))`}</formula>`); break; }
        case 'date': t = DAYS[x.op] ? rule('timePeriod', ` timePeriod="${DAYS[x.op]}"`, `<formula>${{ today: `FLOOR(${at},1)=TODAY()`, yesterday: `FLOOR(${at},1)=TODAY()-1`, tomorrow: `FLOOR(${at},1)=TODAY()+1`, last7: `AND(TODAY()-FLOOR(${at},1)&lt;=6,FLOOR(${at},1)&lt;=TODAY())`, week: `AND(TODAY()-ROUNDDOWN(${at},0)&lt;=WEEKDAY(TODAY())-1,ROUNDDOWN(${at},0)-TODAY()&lt;=7-WEEKDAY(TODAY()))`, lastweek: `AND(TODAY()-ROUNDDOWN(${at},0)&gt;=(WEEKDAY(TODAY())),TODAY()-ROUNDDOWN(${at},0)&lt;(WEEKDAY(TODAY())+7))`, nextweek: `AND(ROUNDDOWN(${at},0)-TODAY()&gt;(7-WEEKDAY(TODAY())),ROUNDDOWN(${at},0)-TODAY()&lt;(15-WEEKDAY(TODAY())))`, month: `AND(MONTH(${at})=MONTH(TODAY()),YEAR(${at})=YEAR(TODAY()))`, lastmonth: `AND(MONTH(${at})=MONTH(EDATE(TODAY(),0-1)),YEAR(${at})=YEAR(EDATE(TODAY(),0-1)))`, nextmonth: `AND(MONTH(${at})=MONTH(EDATE(TODAY(),0+1)),YEAR(${at})=YEAR(EDATE(TODAY(),0+1)))` }[x.op]}</formula>`) : rule('expression', '', `<formula>AND(ISNUMBER(${at}),${at}${x.op === 'past' ? '&lt;TODAY()' : '&gt;=TODAY()+1'})</formula>`); break;
        case 'formula': t = rule('expression', '', part('f')); break;
        case 'top': t = rule('top10', `${x.percent ? ' percent="1"' : ''}${x.op === 'bottom' ? ' bottom="1"' : ''} rank="${Math.max(1, Math.min(1000, Math.round(x.n || 10)))}"`); break;
        case 'average': t = rule('aboveAverage', `${x.op === 'below' ? ' aboveAverage="0"' : ''}${x.dev ? ` stdDev="${Math.round(x.dev)}"` : ''}`); break;
        case 'twice': t = rule(x.op === 'once' ? 'uniqueValues' : 'duplicateValues'); break;
        case 'blank': t = rule(x.op === 'not' ? 'notContainsBlanks' : 'containsBlanks', '', `<formula>LEN(TRIM(${at}))${x.op === 'not' ? '&gt;' : '='}0</formula>`); break;
        case 'error': t = rule(x.op === 'not' ? 'notContainsErrors' : 'containsErrors', '', `<formula>${x.op === 'not' ? `NOT(ISERROR(${at}))` : `ISERROR(${at})`}</formula>`); break;
        case 'scale': { const cs = (Array.isArray(x.colours) ? x.colours : Sheets.SCALES[0]).filter((c) => HEX.test(c)).slice(0, 3); if (cs.length < 2) continue; t = `<cfRule type="colorScale" ${p}><colorScale>${cs.map((_, i) => cfvo(x.points?.[i], i === 0 ? 'min' : i === cs.length - 1 ? 'max' : 'percentile')).join('')}${cs.map((c) => `<color ${rgb(c)}/>`).join('')}</colorScale></cfRule>`; break; }
        case 'bar': {
          const g = guid(0xb0000 + X.sheet, n), col = HEX.test(x.colour) ? x.colour : '#63b39d', neg = HEX.test(x.below) ? x.below : '#e5746a', late1 = (q, auto) => (q?.type ? `<x14:cfvo type="${{ number: 'num' }[q.type] || q.type}">${q.type === 'min' || q.type === 'max' ? '' : `<xm:f>${+q.v || 0}</xm:f>`}</x14:cfvo>` : `<x14:cfvo type="${auto}"/>`);
          t = `<cfRule type="dataBar" ${p}><dataBar${x.only ? ' showValue="0"' : ''}>${cfvo(x.from, 'min')}${cfvo(x.to, 'max')}<color ${rgb(col)}/></dataBar><extLst><ext xmlns:x14="${M14}" uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>${g}</x14:id></ext></extLst></cfRule>`;
          late.push(`<x14:conditionalFormatting xmlns:xm="${XM}"><x14:cfRule type="dataBar" id="${g}"><x14:dataBar minLength="0" maxLength="100" gradient="0"${x.only ? ' showValue="0"' : ''}>${late1(x.from, 'autoMin')}${late1(x.to, 'autoMax')}<x14:negativeFillColor ${rgb(neg)}/><x14:axisColor rgb="FF737373"/></x14:dataBar></x14:cfRule><xm:sqref>${on.map((b) => X.rangeName(b)).join(' ')}</xm:sqref></x14:conditionalFormatting>`);
          break;
        }
        case 'icons': { const set = Object.hasOwn(ICONS, x.icons) ? x.icons : 'arrows', m = Sheets.ICONS[set], lim = Array.isArray(x.limits) && x.limits.length === m - 1 ? x.limits : Array.from({ length: m - 1 }, (_, i) => Math.round(((i + 1) * 100) / m)); t = `<cfRule type="iconSet" ${p}><iconSet iconSet="${ICONS[set]}"${x.only ? ' showValue="0"' : ''}${x.reverse ? ' reverse="1"' : ''}><cfvo type="percent" val="0"/>${lim.map((v) => `<cfvo type="${{ number: 'num', percentile: 'percentile' }[x.kind] || 'percent'}" val="${+v || 0}"/>`).join('')}</iconSet></cfRule>`; break; }
        default: continue;
      }
      out += `<conditionalFormatting sqref="${on.map((b) => X.rangeName(b)).join(' ')}">${t}</conditionalFormatting>`;
    }
  }
  if (late.length) extra.push(`<ext xmlns:x14="${M14}" uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"><x14:conditionalFormattings>${late.join('')}</x14:conditionalFormattings></ext>`);
  return out;
}
function checksOut(book, s, X) {
  const l = [];
  const order = [...s.things.checks].sort(([p, a], [q, b]) => (a.order ?? 0) - (b.order ?? 0) || (p < q ? -1 : 1)), taken = [];
  for (const [, x] of order.reverse()) {
    // A cell has one rule only, and the last one counts.
    const on = x.on.flatMap((a) => without(a, taken)); if (!on.length) continue; taken.push(...on);
    const f = Object.keys(x.f).length || x.type === 'text';
    for (const areas of f && x.type !== 'list' ? on.map((a) => [a]) : [on]) {
      const a = areas[0], at = cellName(a.r1, a.c1), part = (k) => partOut(book, x, k, X, a), two = x.op === 'between' || x.op === 'outside'; let type = null, one = '', b = '', op = '';
      if (x.type === 'list') { type = 'list'; const items = (Array.isArray(x.items) ? x.items : []).filter((t) => typeof t === 'string'); if (x.f.from) one = X.esc(X.formulaOut(Sheets.fit(x.f.from, a.r1, a.c1, book.formulas), a.r1, a.c1, X.nameOf)); else { const t = items.join(','); if (items.some((q) => /,/.test(q)) || t.length > 255 || !items.length) continue; one = X.esc(`"${t.replace(/"/g, '""')}"`); } } else if (x.type === 'box') { type = 'list'; one = '"TRUE,FALSE"'; } else if (x.type === 'formula') { type = 'custom'; one = part('f'); } else if (x.type === 'text') { type = 'custom'; const q = part('a'); one = x.op === 'mail' ? `ISNUMBER(FIND("@",${at}))` : x.op === 'link' ? `LEFT(${at},4)="http"` : x.op === 'not' ? `ISERROR(SEARCH(${q},${at}))` : x.op === 'is' ? `${at}=${q}` : x.op === 'begins' ? `LEFT(${at},LEN(${q}))=${q}` : x.op === 'ends' ? `RIGHT(${at},LEN(${q}))=${q}` : x.op === 'pattern' ? `_xlfn.REGEXTEST(${at},${q})` : `ISNUMBER(SEARCH(${q},${at}))`; } else {
        type = { number: 'decimal', whole: 'whole', date: 'date', time: 'time', length: 'textLength' }[x.type]; if (!type) continue;
        if (x.op) { op = OPS[x.op]; one = part('a'); if (two) b = part('b'); } else { op = 'between'; [one, b] = type === 'date' ? ['0', '2958465'] : type === 'time' ? ['0', '0.999988425925926'] : ['-1E+300', '1E+300']; }
      }
      const say = typeof x.say === 'string' ? x.say.slice(0, 225) : '', help = typeof x.help === 'string' ? x.help.slice(0, 255) : '';
      l.push(`<dataValidation type="${type}"${x.strict === false ? ' errorStyle="warning"' : ''}${op ? ` operator="${op}"` : ''}${x.need ? '' : ' allowBlank="1"'}${help ? ' showInputMessage="1"' : ''} showErrorMessage="1"${say ? ` error="${X.esc(say)}"` : ''}${help ? ` prompt="${X.esc(help)}"` : ''} sqref="${areas.map((q) => X.rangeName(q)).join(' ')}"><formula1>${one}</formula1>${b ? `<formula2>${b}</formula2>` : ''}</dataValidation>`);
    }
  }
  return l.length ? `<dataValidations count="${l.length}">${l.join('')}</dataValidations>` : '';
}
const { without } = Sheets;
/** What a filter lets through, in Excel's words. */
function columnsOut(s, range, columns, X) {
  let out = '';
  for (const [id, x] of [...columns].map(([k, v]) => [s.C.pos(k), v]).sort((a, b) => a[0] - b[0])) {
    if (id < range.c1 || id > range.c2) continue;
    if (Array.isArray(x.when) && x.when.length <= 2) out += `<filterColumn colId="${id - range.c1}"><customFilters${x.any ? '' : ' and="1"'}>${x.when.map((w) => { const m = /^(<>|>=|<=|=|>|<)?([^]*)$/.exec(String(w)); return `<customFilter${OPS[m[1]] && m[1] !== '=' ? ` operator="${OPS[m[1]]}"` : ''} val="${X.esc(m[2])}"/>`; }).join('')}</customFilters></filterColumn>`;
    else if (Array.isArray(x.hide)) { const ok = Sheets.filterTest(x), seen = new Set(); let empty = false; for (let r = range.r1 + 1; r <= range.r2; r++) { const v = s.book.read(s, r, id); if (!ok(v, s, r, id)) continue; const t = Sheets.shownText(s, r, id); if (t) seen.add(t); else empty = true; if (seen.size > 10000) break; } out += `<filterColumn colId="${id - range.c1}"><filters${empty ? ' blank="1"' : ''}>${[...seen].map((t) => `<filter val="${X.esc(t)}"/>`).join('')}</filters></filterColumn>`; }
  }
  return out;
}
/** A table that Excel would take as it is. It wants names above all columns, no two of them alike, and nothing merged. */
function tablesOut(book, s, X, used) {
  const l = [];
  for (const [, x] of s.things.tables) {
    const a = x.on[0]; if (!a || a.r2 - a.r1 < (x.bare ? 0 : 1) + (x.total ? 1 : 0) || l.some((o) => o.r1 <= a.r2 && o.r2 >= a.r1 && o.c1 <= a.c2 && o.c2 >= a.c1)) continue;
    if (s.merged.some((m) => m.r1 <= a.r2 && m.r2 >= a.r1 && m.c1 <= a.c2 && m.c2 >= a.c1)) continue;
    const names = Array.from({ length: a.c2 - a.c1 + 1 }, (_, i) => { if (x.bare) return `Column${i + 1}`; const c = s.cell(a.r1, a.c1 + i); return c && !c.f && typeof c.v === 'string' ? c.v : ''; });
    if (names.some((n) => !n) || new Set(names.map((n) => n.toLowerCase())).size !== names.length) continue;
    let name = String(x.name || 'Table').replace(/[^\w.\u0080-\uffff]/g, '_'); if (!/^[A-Za-z_\u0080-\uffff]/.test(name) || /^([A-Za-z]{1,3}\d+|[rc]|r\d*c\d*)$/i.test(name)) name = '_' + name; const base = name; for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}_${i}`; used.add(name.toLowerCase());
    const n = X.count('table'), cols = Sheets.TABLES[x.look] ? x.look : 'green', data = { ...a, r2: a.r2 - (x.total ? 1 : 0) }, filter = book.filters(s).find((f) => f.kind === 'tables' && s.things.tables.get(f.id) === x);
    l.push({ ...a, n, xml: `<table xmlns="${X.MAIN}" id="${n}" name="${X.esc(name)}" displayName="${X.esc(name)}" ref="${X.rangeName(a)}"${x.bare ? ' headerRowCount="0"' : ''} totalsRow${x.total ? 'Count="1"' : 'Shown="0"'}>${x.bare ? '' : `<autoFilter ref="${X.rangeName(data)}">${filter ? columnsOut(s, filter.range, filter.columns, X) : ''}</autoFilter>`}<tableColumns count="${names.length}">${names.map((t, i) => { const y = x.total && s.cell(a.r2, a.c1 + i); return `<tableColumn id="${i + 1}" name="${X.escText(t).replace(/\n/g, '_x000a_')}"${y?.f && !y.f.wrong ? ' totalsRowFunction="custom"' : y && typeof y.v === 'string' && y.v ? ` totalsRowLabel="${X.esc(y.v)}"` : ''}>${y?.f && !y.f.wrong ? `<totalsRowFormula>${X.esc(X.formulaOut(y.f, a.r2, a.c1 + i, X.nameOf))}</totalsRowFormula>` : ''}</tableColumn>`; }).join('')}</tableColumns><tableStyleInfo name="${X.tableStyle(cols)}" showFirstColumn="0" showLastColumn="0" showRowStripes="${x.band === false ? 0 : 1}" showColumnStripes="0"/></table>` });
  }
  return l;
}
/** The styles of tables, so that they look the same there. */
function tableStyle(name, dxfId, X) {
  const [main, soft] = Sheets.TABLES[name], q = (s) => dxfId(dxf(s, X)), id = `Sheets ${name}`;
  return `<tableStyle name="${id}" pivot="0" count="3"><tableStyleElement type="headerRow" dxfId="${q(main ? { bold: true, fill: main, color: '#ffffff' } : { bold: true, bottom: 'medium #434343' })}"/><tableStyleElement type="totalRow" dxfId="${q({ bold: true, top: `thin ${main || '#434343'}` })}"/><tableStyleElement type="secondRowStripe" dxfId="${q({ fill: soft || '#f7f7f7' })}"/></tableStyle>`;
}
const SPARK_OUT = { line: 'line', area: 'line', column: 'column', win: 'stacked' };
/** Small charts in cells. Only those of one range can be told to Excel. */
function sparksOut(l, X, extra) {
  const g = [];
  for (const { r, c, f, v, sheet } of l) { const p = f.refs[0], a = p && p.k !== 'gone' && Sheets.resolve(p, r, c); if (!a || !SPARK_OUT[v.kind]) continue; const col = v.colour || '#11604f'; g.push(`<x14:sparklineGroup type="${SPARK_OUT[v.kind]}" displayEmptyCellsAs="gap"${v.lo !== null ? ` manualMin="${v.lo}" minAxisType="custom"` : ''}${v.hi !== null ? ` manualMax="${v.hi}" maxAxisType="custom"` : ''}${v.kind === 'line' ? ' last="1"' : ' negative="1"'}><x14:colorSeries ${rgb(col)}/><x14:colorNegative rgb="FFB3261E"/><x14:colorLast ${rgb(col)}/><x14:sparklines><x14:sparkline><xm:f>${X.esc(Sheets.quoted(X.nameOf(p.s || sheet)))}!${X.rangeName(a)}</xm:f><xm:sqref>${cellName(r, c)}</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>`); }
  if (g.length) extra.push(`<ext xmlns:x14="${M14}" uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}"><x14:sparklineGroups xmlns:xm="${XM}">${g.join('')}</x14:sparklineGroups></ext>`);
}
/** Paper, margins and what is on every page. */
function pageOut(s) {
  const p = s.things.page.get('p') || {}, m = { narrow: 0.35, wide: 1 }[p.margin] ?? 0.6, breaks = (Array.isArray(p.breaks) ? p.breaks : []).map((k) => s.R.pos(Sheets.readName(String(k), ROWS))).filter((r) => r > 0).sort((a, b) => a - b);
  const fit = p.fit === 'page' ? ' fitToWidth="1" fitToHeight="1"' : p.fit === undefined || p.fit === 'width' ? ' fitToWidth="1" fitToHeight="0"' : ` scale="${Math.max(10, Math.min(400, Math.round(+p.fit || 100)))}"`;
  return { fits: typeof p.fit !== 'number', xml: `${p.lines ? '<printOptions gridLines="1"/>' : ''}<pageMargins left="${m}" right="${m}" top="${m}" bottom="${m}" header="0.3" footer="0.3"/><pageSetup paperSize="${{ letter: 1, legal: 5, a3: 8, a5: 11 }[p.paper] || 9}" orientation="${p.turned ? 'landscape' : 'portrait'}"${fit}/>${p.numbers === false ? '' : '<headerFooter><oddFooter>&amp;C&amp;P / &amp;N</oddFooter></headerFooter>'}${breaks.length ? `<rowBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${breaks.map((r) => `<brk id="${r}" max="16383" man="1"/>`).join('')}</rowBreaks>` : ''}`, area: s.things.page.get('p')?.on?.[0] || null, heads: Number.isInteger(p.heads) ? p.heads : s.frozen[0] };
}
/** Comments with replies. */
function talksOut(s, X) {
  const cells = new Map(), people = X.people, who = (n) => { const k = String(n || 'Somebody'); if (!people.has(k)) people.set(k, guid(0xa0000, people.size + 1)); return people.get(k); }, when = (t) => (/^\d{4}-\d\d-\d\dT[\d:.]+/.exec(t)?.[0] || '2026-01-01T00:00:00').replace(/(\.\d\d)\d*$/, '$1');
  for (const [, x, r, c] of Sheets.talks(s)) { const k = cellName(r, c); if (!cells.has(k)) cells.set(k, { r, c, l: [] }); const y = cells.get(k); y.l.push([x.by, x.when, x.text, x.done]); for (const [, by, w, text] of Sheets.replies(x)) y.l.push([by, w, text]); }
  for (const y of cells.values()) { const n = s.cell(y.r, y.c)?.n; if (n) y.l.push(['Note', '', n]); } // a cell has either a note or comments there
  let out = ''; const old = [];
  for (const [ref, y] of cells) { const root = guid(0xc0000 + X.sheet, X.count('talk')); y.l.forEach(([by, w, text, done], i) => { out += `<threadedComment ref="${ref}" dT="${when(w)}" personId="${who(by)}" id="${i ? guid(0xc0000 + X.sheet, X.count('talk')) : root}"${i ? ` parentId="${root}"` : done ? ' done="1"' : ''}><text>${X.escText(text)}</text></threadedComment>`; }); old.push({ r: y.r, c: y.c, root, text: y.l.map(([by, , t]) => `${by || 'Somebody'}: ${t}`).join('\n') }); }
  return { xml: out && `<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments">${out}</ThreadedComments>`, old };
}

// ---- charts --------------------------------------------------------------------------------------------------------------------------

const PAINT = ['#007c60', '#cf7420', '#3b6fc4', '#b8447f', '#7a9a2e', '#7a55c7', '#c0392b', '#1093ae'];
function chartOut(book, c, X) {
  const d = Sheets.chartData(book, c), s = c.range.sheet, q = X.esc(Sheets.quoted(X.nameOf(s.id))), ref = (a) => `${q}!${X.rangeName(a, '$')}`, own = (x) => (c.series && typeof c.series === 'object' && c.series[x.key]) || {};
  const nums = (a, l) => `<c:numRef><c:f>${ref(a)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${l.length}"/>${l.map((v, i) => (typeof v === 'number' ? `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>` : '')).join('')}</c:numCache></c:numRef>`;
  const pts = (l) => `<c:ptCount val="${l.length}"/>${l.map((v, i) => `<c:pt idx="${i}"><c:v>${X.escText(String(v))}</c:v></c:pt>`).join('')}`, texts = (a, l) => `<c:strRef><c:f>${ref(a)}</c:f><c:strCache>${pts(l)}</c:strCache></c:strRef>`;
  const type = Object.hasOwn({ column: 1, bar: 1, line: 1, area: 1, combo: 1, scatter: 1, pie: 1, ring: 1, histogram: 1 }, c.type) ? c.type : 'column', round = type === 'pie' || type === 'ring', points = type === 'scatter', stack = !round && !points && (c.stack === 'stack' || c.stack === 'share') && d.series.length > 1 ? c.stack : null;
  const colour = (x) => (HEX.test(own(x).colour) ? own(x).colour : PAINT[x.n % 8]).slice(1).toUpperCase(), solid = (k) => `<a:solidFill><a:srgbClr val="${k}"/></a:solidFill>`;
  const ser = (x, i, as) => {
    const k = colour(x), o = own(x), t = o.trend && !round && !stack ? `<c:trendline><c:spPr><a:ln w="15875">${solid(k)}<a:prstDash val="dash"/></a:ln></c:spPr><c:trendlineType val="${{ curve: 'exp', average: 'movingAvg' }[o.trend] || 'linear'}"/>${o.trend === 'average' ? `<c:period val="${Math.max(2, Math.min(255, o.over || 3))}"/>` : ''}<c:dispRSqr val="0"/><c:dispEq val="0"/></c:trendline>` : '';
    const paint = round ? '' : points ? '<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr>' : as === 'line' ? `<c:spPr><a:ln w="25400" cap="rnd">${solid(k)}<a:round/></a:ln></c:spPr>` : `<c:spPr>${solid(k)}</c:spPr>`, dots = as === 'line' ? '<c:marker><c:symbol val="none"/></c:marker>' : points ? `<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${solid(k)}</c:spPr></c:marker>` : '';
    const labels = c.labels ? `<c:dLbls><c:showLegendKey val="0"/><c:showVal val="${round ? 0 : 1}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${round ? 1 : 0}"/><c:showBubbleSize val="0"/></c:dLbls>` : '', parts = round ? d.labels.slice(0, 8).map((_, n) => `<c:dPt><c:idx val="${n}"/><c:bubble3D val="0"/><c:spPr>${solid(PAINT[n].slice(1).toUpperCase())}</c:spPr></c:dPt>`).join('') : '';
    return `<c:ser><c:idx val="${x.n}"/><c:order val="${i}"/>${x.head ? `<c:tx>${texts(x.head, [x.name])}</c:tx>` : ''}${paint}${as === 'column' ? '<c:invertIfNegative val="0"/>' : ''}${dots}${parts}${labels}${as === 'area' || round ? '' : t}${d.labelsAt ? (points ? `<c:xVal>${nums(d.labelsAt, d.xs)}</c:xVal>` : `<c:cat>${texts(d.labelsAt, d.labels)}</c:cat>`) : ''}${points ? `<c:yVal>${nums(x.at, x.values)}</c:yVal><c:smooth val="0"/>` : `<c:val>${nums(x.at, x.values)}</c:val>`}${as === 'line' ? '<c:smooth val="0"/>' : ''}</c:ser>`;
  };
  const said = (t, turned) => `<c:title><c:tx><c:rich><a:bodyPr${turned ? ' rot="-5400000" vert="horz"' : ''}/><a:p><a:r><a:rPr lang="en-US"/><a:t>${X.escText(String(t))}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`, flat = type === 'bar';
  const val = (id, cross, pos, name, more = '', lines = true) => `<c:valAx><c:axId val="${id}"/><c:scaling>${c.log && id !== 4 ? '<c:logBase val="10"/>' : ''}<c:orientation val="minMax"/>${typeof c.max === 'number' && id === 2 ? `<c:max val="${c.max}"/>` : ''}${typeof c.min === 'number' && id === 2 ? `<c:min val="${c.min}"/>` : ''}</c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${lines ? '<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E8E8E8"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>' : ''}${name ? said(name, pos === 'l' || pos === 'r') : ''}<c:crossAx val="${cross}"/>${more}</c:valAx>`;
  const cat = (id, cross, gone) => `<c:catAx><c:axId val="${id}"/><c:scaling><c:orientation val="${flat ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="${gone ? 1 : 0}"/><c:axPos val="${flat ? 'l' : 'b'}"/>${(flat ? c.xTitle : c.xTitle) && !gone ? said(c.xTitle, flat) : ''}<c:crossAx val="${cross}"/></c:catAx>`, ax = (a, b) => `<c:axId val="${a}"/><c:axId val="${b}"/>`;
  let body;
  if (type === 'histogram') { const x = d.series[0], b = x ? Sheets.histogram(x.values.filter((v) => v !== null), c.bins) : { a: 0, step: 1, out: [] }, l = b.out.map((_, i) => `${Sheets.plain(Sheets.fifteen(b.a + i * b.step))} to ${Sheets.plain(Sheets.fifteen(b.a + (i + 1) * b.step))}`); body = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/><c:spPr>${solid(PAINT[0].slice(1))}</c:spPr><c:invertIfNegative val="0"/><c:cat><c:strLit>${pts(l)}</c:strLit></c:cat><c:val><c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="${l.length}"/>${b.out.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numLit></c:val></c:ser><c:gapWidth val="4"/>${ax(1, 2)}</c:barChart>${cat(1, 2)}${val(2, 1, 'l', c.yTitle)}`; } else if (round) { const l = d.series.slice(0, 1).map((x) => ser(x, 0)).join(''); body = type === 'ring' ? `<c:doughnutChart><c:varyColors val="1"/>${l}<c:holeSize val="62"/></c:doughnutChart>` : `<c:pieChart><c:varyColors val="1"/>${l}</c:pieChart>`; } else if (points) body = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${d.series.map((x, i) => ser(x, i)).join('')}${ax(1, 2)}</c:scatterChart>${val(1, 2, 'b', c.xTitle).replace(/<c:logBase[^>]*>|<c:m(ax|in) [^>]*>/g, '')}${val(2, 1, 'l', c.yTitle)}`; else {
    const as = (x) => (type === 'combo' ? own(x).as || (x === d.series.at(-1) && d.series.length > 1 ? 'line' : 'column') : flat ? 'column' : type), groups = new Map(); d.series.forEach((x, i) => { const right = !flat && !!own(x).right && !d.series.every((y) => own(y).right), k = `${as(x)}|${right}`; if (!groups.has(k)) groups.set(k, { as: as(x), right, l: [] }); groups.get(k).l.push(ser(x, i, as(x))); });
    const two = [...groups.values()].some((g) => g.right), way = (g) => `<c:grouping val="${stack && !g.right && g.as !== 'line' ? (stack === 'share' ? 'percentStacked' : 'stacked') : g.as === 'column' ? 'clustered' : 'standard'}"/>`, order = { area: 0, column: 1, line: 2 };
    body = [...groups.values()].sort((a, b) => a.right - b.right || order[a.as] - order[b.as]).map((g) => { const axes = g.right ? ax(3, 4) : ax(1, 2); return g.as === 'line' ? `<c:lineChart>${way(g)}<c:varyColors val="0"/>${g.l.join('')}<c:marker val="1"/>${axes}</c:lineChart>` : g.as === 'area' ? `<c:areaChart>${way(g)}<c:varyColors val="0"/>${g.l.join('')}${axes}</c:areaChart>` : `<c:barChart><c:barDir val="${flat ? 'bar' : 'col'}"/>${way(g)}<c:varyColors val="0"/>${g.l.join('')}<c:gapWidth val="60"/>${stack && !g.right ? '<c:overlap val="100"/>' : ''}${axes}</c:barChart>`; }).join('') + cat(1, 2) + val(2, 1, flat ? 't' : 'l', c.yTitle) + (two ? cat(3, 4, true) + val(4, 3, 'r', c.rTitle, '<c:crosses val="max"/>', false) : '');
  }
  return `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${X.REL}"><c:chart>${c.title ? said(c.title) : ''}<c:autoTitleDeleted val="${c.title ? 0 : 1}"/><c:plotArea><c:layout/>${body}</c:plotArea>${(d.series.length > 1 && type !== 'histogram' && c.legend !== 'none') || round ? `<c:legend><c:legendPos val="${round ? 'r' : 't'}"/><c:overlay val="0"/></c:legend>` : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
}
/** Charts that take their numbers from one block of cells. */
function chartIn(book, sheet, x, X) {
  const { walk, att } = X, groups = [], stack = [], axes = [], titles = []; let g = null, s = null, buf = null, title = '', ax = null, inTitle = 0, spPr = 0;
  walk(x, (n, a) => {
    const up = stack.at(-1); stack.push(n);
    if (/^(bar|line|pie|area|doughnut|scatter)(3D)?Chart$/.test(n)) groups.push((g = { kind: n.replace(/(3D)?Chart$/, ''), ser: [], ax: [] }));
    else if (/^(radar|bubble|stock|surface|ofPie)(3D)?Chart$/.test(n)) groups.push((g = { kind: null, ser: [], ax: [] }));
    else if (n === 'ser' && g) g.ser.push((s = { refs: {}, trend: null }));
    else if (n === 'title') { inTitle++; if (ax) ax.title = ''; } else if (/^(cat|val|date|ser)Ax$/.test(n)) axes.push((ax = { kind: n }));
    else if (n === 'spPr') spPr++; else if (n === 'f' || n === 't') buf = '';
    else if (g && !ax && !s && n === 'barDir') g.dir = att(a, 'val'); else if (g && !ax && !s && n === 'grouping') g.way = att(a, 'val'); else if (n === 'axId') { if (ax) ax.id = att(a, 'val'); else if (g) g.ax.push(att(a, 'val')); } else if (s && n === 'trendlineType') s.trend = att(a, 'val'); else if (s && n === 'period') s.over = +att(a, 'val'); else if (n === 'showVal' || n === 'showPercent') { if (att(a, 'val') === '1' && g) g.labels = true; } else if (ax && (n === 'min' || n === 'max') && up === 'scaling') ax[n] = +att(a, 'val'); else if (ax && n === 'logBase') ax.log = true; else if (ax && n === 'axPos') ax.pos = att(a, 'val'); else if (s && !inTitle && n === 'srgbClr' && spPr && !s.colour && !stack.includes('trendline') && !stack.includes('dPt') && !stack.includes('dLbls')) { const c = att(a, 'val') || ''; if (/^[0-9a-f]{6}$/i.test(c)) s.colour = '#' + c.toLowerCase(); }
  }, (t) => { if (buf !== null) buf += t; }, (n) => {
    stack.pop();
    if (n === 'f' && s) { const k = stack.findLast((q) => /^(tx|cat|val|xVal|yVal)$/.test(q)); if (k) s.refs[{ xVal: 'cat', yVal: 'val' }[k] || k] = buf; buf = null; } else if (n === 'f') buf = null; else if (n === 't') { if (inTitle && ax) ax.title += buf; else if (inTitle) title += buf; buf = null; } else if (n === 'title') inTitle--; else if (n === 'spPr') spPr--; else if (n === 'ser') s = null; else if (/Ax$/.test(n)) ax = null; else if (/Chart$/.test(n) && n !== 'chart') g = null;
  });
  if (!groups.length || groups.some((q) => !q.kind)) return null;
  const all = groups.flatMap((q) => q.ser.map((y) => ({ ...y, g: q }))); let on = null, box = null;
  const read = (t) => { if (!t) return null; const f = Sheets.parse(X.formulaIn(t), 0, 0, book.sheetId), p = f.parts.length === 1 && f.parts[0].k && f.parts[0].k !== 'gone' ? f.parts[0] : null, q = p && Sheets.resolve(p, 0, 0); if (!q) return null; const o = p.s ? book.sheet(p.s) : sheet; on ??= o; if (o !== on) return undefined; return q; };
  for (const y of all) { y.at = {}; for (const k in y.refs) { const q = read(y.refs[k]); if (q === undefined) return null; if (!q) continue; y.at[k] = q; box = box ? { r1: Math.min(box.r1, q.r1), c1: Math.min(box.c1, q.c1), r2: Math.max(box.r2, q.r2), c2: Math.max(box.c2, q.c2) } : { r1: q.r1, c1: q.c1, r2: q.r2, c2: q.c2 }; } }
  if (!box || !all.some((y) => y.at.val)) return null;
  const v0 = all.find((y) => y.at.val).at.val, across = v0.r1 === v0.r2 && v0.c1 !== v0.c2 ? true : v0.c1 === v0.c2 && v0.r1 !== v0.r2 ? false : box.c2 - box.c1 > box.r2 - box.r1, k0 = groups[0].kind, kinds = new Set(groups.map((q) => q.kind)), first = groups[0];
  const out = { type: kinds.size > 1 && [...kinds].every((k) => /bar|line|area/.test(k)) ? 'combo' : { bar: first.dir === 'bar' ? 'bar' : 'column', line: 'line', area: 'area', pie: 'pie', doughnut: 'ring', scatter: 'scatter' }[k0], range: { ...box, sheet: on }, ...(title && { title: X.unescText(title).slice(0, 200) }), ...(across !== (box.c2 - box.c1 > box.r2 - box.r1) && { across }) };
  if (groups.some((q) => q.way === 'stacked')) out.stack = 'stack'; if (groups.some((q) => q.way === 'percentStacked')) out.stack = 'share'; if (groups.some((q) => q.labels)) out.labels = true;
  const main = new Set(first.ax), left = axes.filter((q) => q.kind === 'valAx' && main.has(q.id)), value = out.type === 'scatter' ? left.at(-1) : left[0], names = out.type === 'scatter' ? left[0] : axes.find((q) => q.kind !== 'valAx' && main.has(q.id)), other = axes.find((q) => q.kind === 'valAx' && !main.has(q.id));
  if (value) { for (const k of ['min', 'max']) if (Number.isFinite(value[k])) out[k] = value[k]; if (value.log) out.log = true; if (value.title) out.yTitle = X.unescText(value.title).slice(0, 200); } if (names?.title) out.xTitle = X.unescText(names.title).slice(0, 200); if (other?.title) out.rTitle = X.unescText(other.title).slice(0, 200);
  const A = across ? on.R : on.C, key = (q) => String(A.id(across ? q.r1 : q.c1)), used = new Set(), series = {};
  for (const y of all) { if (!y.at.val) continue; const k = key(y.at.val), o = {}; used.add(k); if (y.colour) o.colour = y.colour; if (y.trend) { o.trend = { exp: 'curve', movingAvg: 'average' }[y.trend] || 'line'; if (o.trend === 'average' && y.over) o.over = y.over; } if (out.type === 'combo') o.as = { bar: 'column', line: 'line', area: 'area' }[y.g.kind]; if (!y.g.ax.some((q) => main.has(q)) && y.g.ax.length) o.right = true; if (Object.keys(o).length) series[k] = o; }
  if (Object.keys(series).length) out.series = series;
  const heads = all.some((y) => y.at.tx), labelled = all.some((y) => y.at.cat); out.lateSkip = () => { const d = Sheets.chartData(book, { ...out, heads, first: labelled }), skip = d.all.filter((q) => !used.has(q.key)).map((q) => q.key), plain = Sheets.chartData(book, out); for (const q of d.all) { const o = series[q.key]; if (o?.colour === PAINT[q.n % 8]) { delete o.colour; if (!Object.keys(o).length) delete series[q.key]; } } if (!Object.keys(series).length) delete out.series; if (skip.length) out.skip = skip; // the usual colours needn't be said
    if (!!plain.labelsAt !== labelled) out.first = labelled; if (!!plain.series[0]?.head !== heads) out.heads = heads; delete out.lateSkip; };
  return out;
}

// ---- reading ------------------------------------------------------------------------------------------------------------------------

/** A reader for the parts of a sheet that lie over its cells. It is told about every tag, and gives them to the sheet at the end. */
class Over {
  constructor(book, sheet, X, dxfs, theme, lost = null) { Object.assign(this, { book, sheet, X, dxfs, theme, lost, rules: [], checks: [], late: new Map(), sparks: [], cf: null, rule: null, check: null, x14: null, group: null, page: {}, filter: null, buf: null }); }
  areas(t) { return (t || '').trim().split(/\s+/).slice(0, 2000).map(this.X.area).filter(Boolean); }
  open(n, a) {
    const { att, colour } = this.X, on = (v) => v !== undefined && v !== '0' && v !== 'false';
    switch (n) {
      case 'conditionalFormatting': this.cf = { on: this.areas(att(a, 'sqref')), rules: [] }; return;
      case 'cfRule': this.rule = { type: att(a, 'type'), id: att(a, 'id'), dxf: att(a, 'dxfId'), order: +(att(a, 'priority') || 0), op: att(a, 'operator'), text: att(a, 'text'), period: att(a, 'timePeriod'), rank: +(att(a, 'rank') || 10), percent: on(att(a, 'percent')), bottom: on(att(a, 'bottom')), above: att(a, 'aboveAverage') !== '0', dev: +(att(a, 'stdDev') || 0), stop: on(att(a, 'stopIfTrue')), f: [], cfvo: [], colours: [] }; this.cf?.rules.push(this.rule); return;
      case 'cfvo': if (this.rule) this.rule.cfvo.push({ type: att(a, 'type'), v: +(att(a, 'val') || 0) }); return;
      case 'color': if (this.rule) this.rule.colours.push(colour(a, this.theme) || '#ffffff'); return;
      case 'negativeFillColor': if (this.rule) this.rule.below = colour(a, this.theme); return;
      case 'dataBar': if (this.rule) this.rule.only = att(a, 'showValue') === '0'; return;
      case 'iconSet': if (this.rule) { this.rule.icons = att(a, 'iconSet') || '3TrafficLights1'; this.rule.only = att(a, 'showValue') === '0'; this.rule.reverse = on(att(a, 'reverse')); } return;
      case 'dataValidation': this.check = { type: att(a, 'type') || 'none', op: att(a, 'operator') || 'between', on: this.areas(att(a, 'sqref')), need: !on(att(a, 'allowBlank')), strict: (att(a, 'errorStyle') || 'stop') === 'stop' && on(att(a, 'showErrorMessage')), say: att(a, 'error'), help: att(a, 'prompt'), f: [] }; if (this.checks.length < 20000) this.checks.push(this.check); return;
      case 'sparklineGroup': this.group = { kind: { column: 'column', stacked: 'win' }[att(a, 'type')] || 'line', colour: null, l: [] }; return;
      case 'colorSeries': if (this.group) this.group.colour = colour(a, this.theme); return;
      case 'sparkline': if (this.group) this.group.l.push({}); return;
      case 'formula': case 'formula1': case 'formula2': case 'f': case 'sqref': case 'id': this.buf = ''; return;
      case 'filterColumn': this.filter = { col: +att(a, 'colId'), keep: null, when: [], any: true }; return;
      case 'filters': if (this.filter) this.filter.keep = on(att(a, 'blank')) ? [''] : []; return;
      case 'filter': if (this.filter?.keep && this.filter.keep.length < 20000) this.filter.keep.push(att(a, 'val') || ''); return;
      case 'customFilters': if (this.filter) this.filter.any = !on(att(a, 'and')); return;
      case 'customFilter': if (this.filter) this.filter.when.push(`${OPS_IN[att(a, 'operator') || 'equal'] ?? '='}${att(a, 'val') ?? ''}`.replace(/^=(?=.*[*?])/, '')); return;
      case 'dateGroupItem': case 'dynamicFilter': case 'top10': case 'colorFilter': case 'iconFilter': if (this.filter) this.filter.odd = true; return;
      case 'pageSetup': { const p = this.page; p.paper = { 1: 'letter', 5: 'legal', 8: 'a3', 11: 'a5' }[att(a, 'paperSize')]; if (att(a, 'orientation') === 'landscape') p.turned = true; p.scale = +(att(a, 'scale') || 100); p.tall = att(a, 'fitToHeight'); return; }
      case 'pageSetUpPr': this.page.fits = on(att(a, 'fitToPage')); return;
      case 'printOptions': if (on(att(a, 'gridLines'))) this.page.lines = true; return;
      case 'pageMargins': { const m = +att(a, 'left'); if (m <= 0.4) this.page.margin = 'narrow'; else if (m >= 0.95) this.page.margin = 'wide'; return; }
      case 'brk': if (+att(a, 'max') !== 1048575 && on(att(a, 'man'))) (this.page.breaks ??= []).push(+att(a, 'id')); return;
    }
  }
  text(t) { if (this.buf !== null) this.buf += t; }
  close(n) {
    const t = this.buf;
    switch (n) {
      case 'formula': this.rule?.f.push(t); this.buf = null; return;
      case 'formula1': case 'formula2': this.buf = null; if (this.check && t && t.trim()) this.check.f.push(t); return;
      case 'f': this.buf = null; if (t === null) return; if (this.group?.l.length) this.group.l.at(-1).f = t; else if (this.check) this.check.f.push(t); else if (this.rule) { const c = this.rule.cfvo.at(-1); if (c && this.rule.type === 'dataBar') c.v = +t || 0; else this.rule.f.push(t); } return;
      case 'id': this.buf = null; if (this.rule && t) this.rule.id = t.trim(); return;
      case 'sqref': this.buf = null; if (this.group?.l.length) this.group.l.at(-1).at = this.X.area(t.trim()); else if (this.cf) this.cf.on = this.areas(t); else if (this.check) this.check.on = this.areas(t); return;
      case 'cfRule': this.rule = null; return;
      case 'conditionalFormatting': for (const r of this.cf?.rules || []) if (this.rules.length < 5000) this.rules.push({ ...r, on: this.cf.on }); this.cf = null; return;
      case 'dataValidation': this.check = null; return;
      case 'sparklineGroup': if (this.sparks.length < 100000) this.sparks.push(this.group); this.group = null; return;
      case 'filterColumn': (this.columns ??= []).push(this.filter); this.filter = null;
    }
  }
  /** A formula or a value, the way a rule has it. */
  part(t, a) { const s = t.trim(); if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) return +s; if (/^(true|false)$/i.test(s)) return /^t/i.test(s); const m = /^"((?:[^"]|"")*)"$/.exec(s); if (m) return m[1].replace(/""/g, '"'); return this.formula(s, a); }
  formula(t, a) { const f = Sheets.parse(this.X.formulaIn(t), a.r1, a.c1, this.book.sheetId, this.book.formulas); return f.wrong || /\[\d+\]/.test(t) ? null : Sheets.encode(f, this.sheet.id, a.r1, a.c1, this.book.places); }
  put(kind, i, x) { const { on, ...v } = x, o = Object.fromEntries(Object.entries(v).filter(([, y]) => y !== undefined && y !== null && y !== false)); if (x.strict === false) o.strict = false; if (on) o.on = on.map((a) => this.book.rangeOut(this.sheet, a)); this.sheet.things[kind].set(kind[0] + String(i + 1), this.book.readThing(this.sheet, o)); }
  end() {
    const { sheet: s, book } = this, late = new Map(this.rules.filter((r) => r.id && !r.order).map((r) => [r.id, r])); let n = 0;
    for (const r of this.rules.filter((q) => q.order || !late.has(q.id)).sort((a, b) => a.order - b.order)) {
      if (!r.on.length) continue;
      const a = r.on[0], look = this.dxfs[r.dxf], base = { on: r.on, order: n + 1, stop: r.stop, look: look && Object.keys(look).length ? look : undefined }, f = r.f.map((t) => this.part(t, a)), p = (c) => ({ type: { num: 'number', percent: 'percent', percentile: 'percentile', min: 'min', max: 'max' }[c.type] || 'percentile', ...(c.type !== 'min' && c.type !== 'max' && { v: c.v }) }); let x = null;
      switch (r.type) {
        case 'cellIs': if (f[0] !== null && f[0] !== undefined) x = { type: 'cell', op: OPS_IN[r.op] || '=', a: f[0], b: f[1] }; break;
        case 'expression': x = typeof f[0] === 'string' && f[0][0] === '=' ? { type: 'formula', f: f[0] } : null; break;
        case 'containsText': case 'notContainsText': case 'beginsWith': case 'endsWith': x = { type: 'text', op: { containsText: 'has', notContainsText: 'not', beginsWith: 'begins', endsWith: 'ends' }[r.type], a: r.text }; if (r.text === undefined) x = typeof f[0] === 'string' && f[0][0] === '=' ? { type: 'formula', f: f[0] } : null; break;
        case 'timePeriod': x = { type: 'date', op: DAYS_IN[r.period] || 'today' }; break;
        case 'top10': x = { type: 'top', n: r.rank, percent: r.percent, op: r.bottom ? 'bottom' : undefined }; break;
        case 'aboveAverage': x = { type: 'average', op: r.above ? undefined : 'below', dev: r.dev || undefined }; break;
        case 'duplicateValues': x = { type: 'twice' }; break; case 'uniqueValues': x = { type: 'twice', op: 'once' }; break;
        case 'containsBlanks': x = { type: 'blank' }; break; case 'notContainsBlanks': x = { type: 'blank', op: 'not' }; break;
        case 'containsErrors': x = { type: 'error' }; break; case 'notContainsErrors': x = { type: 'error', op: 'not' }; break;
        case 'colorScale': if (r.colours.length >= 2) x = { type: 'scale', colours: r.colours.slice(0, 3), points: r.cfvo.slice(0, 3).map(p) }; break;
        case 'dataBar': { const l = late.get(r.id), auto = (c) => !c || /^auto/.test(c.type), q = l ? l.cfvo : r.cfvo; x = { type: 'bar', colour: r.colours[0] || '#63b39d', below: l?.below || undefined, only: r.only, from: auto(q[0]) || (q[0].type === 'min' && !l) ? undefined : p(q[0]), to: auto(q[1]) || (q[1].type === 'max' && !l) ? undefined : p(q[1]) }; delete base.look; break; }
        case 'iconSet': { const set = ICONS_IN[r.icons]; if (set) { const m = Sheets.ICONS[set], l = r.cfvo.slice(1).map((c) => c.v), kind = { num: 'number', percentile: 'percentile' }[r.cfvo[1]?.type]; x = { type: 'icons', icons: set, only: r.only, reverse: r.reverse, kind, limits: l.length === m - 1 && (kind || l.some((v, i) => Math.abs(v - ((i + 1) * 100) / m) > 1)) ? l : undefined }; } break; }
      }
      if (x) this.put('rules', n++, { ...base, ...x }); else if (r.type) this.lost?.add('rules');
    }
    n = 0;
    for (const c of this.checks) {
      if (!c.on.length) continue;
      const a = c.on[0], f = c.f.map((t) => this.part(t, a)), base = { on: c.on, order: n + 1, need: c.need && c.type !== 'none' ? true : undefined, strict: c.strict ? undefined : false, say: c.say, help: c.help }; let x = null;
      if (c.type === 'list') { if (typeof f[0] === 'string' && f[0][0] === '=' && !/^\s*"/.test(c.f[0])) x = { type: 'list', from: f[0] }; else if (typeof f[0] === 'string') { const l = f[0].split(',').map((t) => t.trim()).filter(Boolean); x = l.length === 2 && /^true$/i.test(l[0]) && /^false$/i.test(l[1]) ? { type: 'box' } : { type: 'list', items: l }; } } else if (c.type === 'custom') { if (typeof f[0] === 'string' && f[0][0] === '=') x = { type: 'formula', f: f[0] }; } else { const type = { whole: 'whole', decimal: 'number', date: 'date', time: 'time', textLength: 'length' }[c.type], wide = c.type === 'time' ? f[0] === 0 && f[1] > 0.99 : f[0] === (c.type === 'date' ? 0 : -1e300) && f[1] >= 2958465; if (type && f[0] !== null && f[0] !== undefined) x = wide ? { type } : { type, op: OPS_IN[c.op] || 'between', a: f[0], b: f[1] }; }
      if (x) this.put('checks', n++, { ...base, ...x }); else if (c.type !== 'none') this.lost?.add('checks'); else if (c.help) this.lost?.add('hints');
    }
    for (const g of this.sparks) for (const k of g.l) { if (!k.f || !k.at) continue; const { r1, c1 } = k.at, word = { '#11604f': '' }[g.colour] ?? g.colour, own = Sheets.quoted(s.name) + '!', from = this.X.formulaIn(k.f), f = Sheets.parse(`SPARKLINE(${from.startsWith(own) ? from.slice(own.length) : from}${g.kind !== 'line' || word ? `,"${g.kind}"` : ''}${word ? `,"${word}"` : ''})`, r1, c1, book.sheetId, book.formulas), y = s.make(r1, c1); if (!f.wrong && !y.f) { y.f = f; y.v = null; y.val = null; } else this.lost?.add('sparks'); }
    const p = this.page, o = { paper: p.paper, turned: p.turned, lines: p.lines, margin: p.margin, fit: p.fits ? (p.tall === '0' || p.tall === undefined ? undefined : 'page') : p.scale && p.scale !== 100 ? p.scale : undefined, breaks: p.breaks?.length ? p.breaks.filter((r) => r > 0 && r < ROWS).map((r) => String(s.R.id(r))) : undefined, heads: this.heads === undefined || this.heads === s.frozen[0] ? undefined : this.heads, on: this.area ? [this.area] : undefined };
    if (Object.values(o).some((v) => v !== undefined)) { const { on, ...v } = o, q = Object.fromEntries(Object.entries(v).filter(([, y]) => y !== undefined)); if (on) q.on = on.map((a) => book.rangeOut(s, a)); s.things.page.set('p', book.readThing(s, q)); }
  }
  /** What a filter column says, for a range. The texts it doesn't let through are the ones that are hidden. */
  filterFor(range) {
    const out = {}, { sheet: s } = this;
    for (const f of this.columns || []) { if (f.odd) this.lost?.add('filters'); const c = range.c1 + f.col; if (!(c >= range.c1 && c <= range.c2) || f.odd) continue; if (f.when.length) out[String(s.C.id(c))] = { when: f.when.slice(0, 2), ...(f.any && f.when.length > 1 && { any: true }) }; else if (f.keep) { const ok = new Set(f.keep.map((t) => t.toLowerCase())), hide = new Map(); for (let r = range.r1 + 1; r <= Math.min(range.r2, range.r1 + 200000); r++) { const y = s.cell(r, c), t = Sheets.shownText(s, r, c), k = t.toLowerCase(); if (!ok.has(k) && !(typeof y?.v === 'number' && ok.has(String(y.v)))) hide.set(k, t); } if (hide.size && hide.size < 20000) out[String(s.C.id(c))] = { hide: [...hide.values()] }; } }
    this.columns = null;
    return out;
  }
}
// ---- what a file has that isn't here ---------------------------------------------------------------------------------------------------

/** The functions in a formula that aren't here and the names in it: { calls, words }, or null. The names that LET and LAMBDA give are known. */
const ODD = new WeakMap(), knows = (k) => Sheets.FUNCTIONS.has(k) || Object.hasOwn(Sheets.SPECIAL_WORDS, k);
function unknown(f) {
  if (!f.tree) return null;
  if (ODD.has(f)) return ODD.get(f);
  const calls = new Set(), words = new Set(), own = new Set();
  const go = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(go); return; }
    if (n.t === 'call') { if (!knows(n.f)) calls.add(n.f); if (n.f === 'LET' || n.f === 'LAMBDA') n.args.slice(0, -1).forEach((a, i) => { if (a?.t === 'name' && (n.f === 'LAMBDA' || i % 2 === 0)) own.add(a.v.toLowerCase()); }); } else if (n.t === 'name') words.add(n.v.toLowerCase());
    for (const k in n) if (typeof n[k] === 'object') go(n[k]);
  };
  go(f.tree);
  for (const l of [calls, words]) for (const w of l) if (own.has(w.toLowerCase())) l.delete(w);
  const out = calls.size || words.size ? { calls: [...calls], words: [...words] } : null;
  ODD.set(f, out);
  return out;
}
/** Counts what a file of Excel has that a sheet can't have, and says it. It is told about every tag that isn't a cell. */
class Left {
  constructor(X) { this.X = X; this.n = {}; this.calls = new Map(); this.gone = new Set(); this.quiet = 0; this.buf = null; this.links = []; }
  add(what, n = 1) { if (n) this.n[what] = (this.n[what] || 0) + n; }
  open(n, a) {
    if (n === 'Fallback' || n === 'customSheetViews') this.quiet++;
    if (this.quiet) return;
    const { att } = this.X;
    switch (n) {
      case 'hyperlink': if (this.links.length < 200000) this.links.push({ at: att(a, 'ref'), id: att(a, 'id') }); return;
      case 'sheetProtection': { const v = att(a, 'sheet'); if (v === '1' || v === 'true') this.locked = true; return; }
      case 'scenario': this.add('scenarios'); return;
      case 'picture': case 'legacyDrawingHF': this.add('pictures'); return;
      case 'oleObject': this.add('files'); return;
      case 'control': this.add('controls'); this.controls = true; return;
      case 'sheetView': { const v = att(a, 'rightToLeft'); if (v === '1' || v === 'true') this.add('turned'); return; }
      case 'oddHeader': case 'oddFooter': case 'evenHeader': case 'evenFooter': case 'firstHeader': case 'firstFooter': this.buf = '';
    }
  }
  text(t) { if (this.buf !== null) this.buf += t; }
  close(n) {
    if (n === 'Fallback' || n === 'customSheetViews') { this.quiet--; return; }
    if (this.buf === null || !/^(odd|even|first)(Header|Footer)$/.test(n)) return;
    // Page numbers, the date and the names of the file and the sheet are what most files have there. A text of one's own is a loss.
    const t = this.X.unescText(this.buf).replace(/&"[^"]*"|&K[0-9A-Fa-f+-]{5,6}|&\d+|&[A-Za-z]/g, ' '); this.buf = null;
    if (/\p{L}/u.test(t.replace(/\b(page|of|seite|von|sur|p)\b/gi, ''))) this.heads = true;
  }
  /** At the end of a sheet. `far` has the addresses outside the file. */
  sheet(s, far) {
    const plain = (t) => String(t ?? '').trim().toLowerCase().replace(/^(mailto:|https?:\/\/)/, '').replace(/\/$/, '');
    for (const { at, id } of this.links) { const a = this.X.area(at), x = a && s.cell(a.r1, a.c1); if (id ? plain(far.get(id)) !== plain(x?.val) : true) this.add('links'); }
    if (this.heads) this.add('heads');
    this.links = []; this.heads = this.locked = this.controls = false; this.quiet = 0; this.buf = null;
  }
  /** What lies over the cells, besides charts. Buttons are told about elsewhere. */
  drawing(x) {
    const { walk, att } = this.X, stack = []; let quiet = 0, group = 0, sp = null, text = false;
    const done = () => { if (sp && !sp.off) { if (sp.text) this.add('texts'); else if (!group) this.add('shapes'); } sp = null; };
    walk(x, (n, a) => {
      stack.push(n);
      if (n === 'Fallback') quiet++; if (quiet) return;
      if (n === 'grpSp') { if (!group++) this.add('shapes'); } else if (n === 'sp' || n === 'cxnSp') sp = { text: false, off: false };
      else if (n === 'pic') this.add('pictures');
      else if (n === 'contentPart') this.add('shapes');
      else if (n === 'cNvPr' && sp && /^(1|true)$/.test(att(a, 'hidden') || '')) sp.off = true;
      else if (n === 'compatExt' && sp) sp.off = true;
      else if (n === 't') text = true;
      else if (n === 'graphicData') { const u = att(a, 'uri') || ''; if (/diagram/i.test(u)) this.add('shapes'); else if (/slicer/i.test(u)) this.add('slicers'); }
    }, (t) => { if (text && sp && t.trim()) sp.text = true; }, (n) => { stack.pop(); if (n === 't') text = false; if (n === 'Fallback') { quiet--; return; } if (quiet) return; if (n === 'sp' || n === 'cxnSp') done(); else if (n === 'grpSp') group--; });
  }
  /** Buttons of older files, which are only in the drawings that notes are in too. */
  old(x) { for (const m of x.matchAll(/ObjectType\s*=\s*["'](\w+)["']/g)) if (!/^(Note|Pict|Shape|Group|Rect|Line|Oval)$/.test(m[1])) this.add('controls'); }
  /** All of it in words, with what matters most first. */
  words() {
    const { n } = this, out = [], say = (k, one, many) => { if (n[k]) out.push(n[k] === 1 ? one : `${n[k].toLocaleString('en-US')} ${many}`); }, list = (l) => (l.length > 3 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]), short = (l) => l.map((t) => (t.length > 40 ? t.slice(0, 39) + '…' : t));
    if (n.macros) out.push('macros');
    const calls = short([...this.calls].sort((a, b) => b[1] - a[1]).map(([k]) => k)), gone = short([...this.gone].filter((k) => !this.calls.has(k)));
    if (calls.length) { const k = [...this.calls.values()].reduce((a, b) => a + b, 0) === 1; out.push(`the function${calls.length > 1 ? 's' : ''} ${list(calls)}, shown as ${k ? 'its last value' : calls.length > 1 ? 'their last values' : 'its last values'}`); }
    if (gone.length) out.push(`the function${gone.length > 1 ? 's' : ''} ${list(gone)}, which ${gone.length > 1 ? 'show' : 'shows'} an error`);
    say('far', 'a formula with a link to another file, shown as its last value', 'formulas with links to other files, shown as their last values');
    say('formulas', 'a formula that can’t be read, shown as its last value', 'formulas that can’t be read, shown as their last values');
    say('tries', 'a cell of a what-if table, shown as its last value', 'cells of what-if tables, shown as their last values');
    say('same', 'a name that means something else on another sheet', 'names that mean something else on another sheet');
    say('pivots', 'a pivot table, now plain cells', 'pivot tables, now plain cells'); say('slicers', 'a slicer', 'slicers'); say('charts', 'a chart', 'charts'); say('sparks', 'a small chart in a cell', 'small charts in cells');
    say('pictures', 'a picture', 'pictures'); say('texts', 'a text box', 'text boxes'); say('shapes', 'a drawing', 'drawings'); say('files', 'an embedded file', 'embedded files'); say('controls', 'a button or other control', 'buttons and other controls');
    say('hidden', 'a hidden sheet, which you can see now', 'hidden sheets, which you can see now'); say('locked', 'a locked sheet, which now only asks before you change it', 'locked sheets, which now only ask before you change them'); say('open', 'a locked sheet, which is open here', 'locked sheets, which are open here');
    say('data', 'a connection to other data', 'connections to other data'); say('kinds', 'a cell with live data such as a stock', 'cells with live data such as stocks'); if (n.shown) out.push('the setting that counts with rounded numbers');
    say('links', 'a link in a cell, now plain text', 'links in cells, now plain text'); say('rich', 'a cell with more than one look in its text', 'cells with more than one look in their text'); say('rules', 'a colour rule', 'colour rules'); say('checks', 'a rule for what may be typed', 'rules for what may be typed'); say('filters', 'a filter by date, colour or rank', 'filters by date, colour or rank');
    say('symbols', 'a cell in a symbol font, shown as letters', 'cells in a symbol font, shown as letters'); say('hints', 'a hint at a cell', 'hints at cells'); say('dialogs', 'a dialog sheet', 'dialog sheets'); say('scenarios', 'a scenario', 'scenarios'); say('heads', 'the text at the top or bottom of printed pages', 'sheets with a text at the top or bottom of printed pages'); say('turned', 'a sheet from right to left', 'sheets from right to left'); say('slants', 'a cell with a diagonal line', 'cells with diagonal lines');
    if (n.signed) out.push('the digital signature');
    return out.slice(0, 12);
  }
}
/** Areas out of single cells that lie together, given by rows. */
function gathered(cells) {
  const l = [], open = new Map();
  for (const [r, c] of cells) { const a = open.get(c); if (a && a.r2 === r - 1) a.r2 = r; else { const n = { r1: r, c1: c, r2: r, c2: c }; open.set(c, n); l.push(n); } }
  l.sort((a, b) => a.r1 - b.r1 || a.r2 - b.r2 || a.c1 - b.c1);
  return l.reduce((out, a) => { const p = out.at(-1); if (p && p.r1 === a.r1 && p.r2 === a.r2 && p.c2 === a.c1 - 1) p.c2 = a.c2; else out.push(a); return out; }, []);
}
/** Comments with replies, by cell. */
function talksIn(sheet, x, people, X) {
  const l = []; let c = null, buf = null;
  X.walk(x, (n, a) => { if (n === 'threadedComment') l.push((c = { at: X.area(X.att(a, 'ref')), when: (X.att(a, 'dT') || '').slice(0, 30), by: people.get(X.att(a, 'personId')) || 'Somebody', id: X.att(a, 'id'), up: X.att(a, 'parentId'), done: X.att(a, 'done') === '1', text: '' })); else if (n === 'text') buf = ''; }, (t) => { if (buf !== null) buf += t; }, (n) => { if (n === 'text' && c) { c.text = X.unescText(buf).slice(0, Sheets.LONG); buf = null; } });
  const roots = new Map(); let k = 0;
  for (const q of l.slice(0, 50000)) { if (!q.at) continue; if (q.up && roots.has(q.up)) { const t = roots.get(q.up); t['+' + String(Object.keys(t).length).padStart(3, '0')] = [q.by, q.when, q.text]; } else { const t = { cell: `${sheet.C.id(q.at.c1)},${sheet.R.id(q.at.r1)}`, by: q.by, when: q.when, text: q.text, ...(q.done && { done: true }) }; roots.set(q.id, t); sheet.things.talks.set(`t${++k}`, t); } }
  return new Set([...roots.values()].map((t) => t.cell));
}

Object.assign(Sheets, { excel: { rulesOut, checksOut, tablesOut, tableStyle, sparksOut, pageOut, talksOut, chartOut, chartIn, columnsOut, Over, Left, unknown, gathered, talksIn, guid, dxf } });
if (typeof module !== 'undefined') module.exports = Sheets;
})();
