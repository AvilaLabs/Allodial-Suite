// Everything that can be done, to look up by name, and the small windows for it: splitting texts, taking out duplicates, number formats,
// looks, what an error means and how to mend it, tables from a text file, and files to start from.
'use strict';

(() => {
const { Sheets } = globalThis;
const { Sheet, colName, cellName, styleOf, styleId, areaName, isErr, ui, countOf, ROWS, COLS } = Sheets;
const { mark, popup, menu, dialog, toast, closePopup } = ui, { row, part, input, select, tick, chips, hint, sample, clean } = Sheets.panelParts, K = Sheets.keyName;
const button = (text, act, kind = 'quiet', more = {}) => h('button', { type: 'button', class: kind, onclick: act, ...more }, text);
const cancel = (box) => button('Cancel', () => box().close());

/** Looks with a name. What a look doesn't mention is taken away. */
const STYLES = [['Plain', {}], ['Title', { size: 18 }], ['Heading', { bold: true, size: 12, bottom: 'medium #11604f' }], ['Column heading', { bold: true, bottom: 'thin #a6a6a6' }], ['Total', { bold: true, top: 'thin #434343' }], ['To fill in', { fill: '#fdf3c4', color: '#2456a6' }], ['Worked out', { fill: '#f3f3f3', bold: true }], ['Good', { fill: '#d5ede6', color: '#11604f' }], ['Bad', { fill: '#fbdcd8', color: '#b3261e' }], ['Unsure', { fill: '#fde8cf', color: '#b06000' }], ['Remark', { italic: true, color: '#737373' }], ['Dark', { fill: '#11604f', color: '#ffffff', bold: true }]];
const STYLED = ['bold', 'italic', 'underline', 'strike', 'size', 'font', 'color', 'fill', 'top', 'bottom', 'left', 'right'];

/** How many letters have to change to get from one word to the other. */
function apart(a, b) { let l = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const n = [i]; for (let j = 1; j <= b.length; j++) n.push(Math.min(n[j - 1] + 1, l[j] + 1, l[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))); l = n; } return l[b.length]; }
/** The function that was most likely meant. */
function meant(word) { const w = word.toUpperCase(); let best = null, least = Math.min(3, Math.ceil(w.length / 3) + 0.5); for (const [k] of Sheets.FUNCTIONS) { if (Math.abs(k.length - w.length) > 2) continue; const d = apart(w, k) - (k[0] === w[0] ? 0.4 : 0); if (d < least) { least = d; best = k; } } return best; }

Object.assign(Sheet.prototype, {
  // ---- everything by name ---------------------------------------------------------------------------------------------------------------------

  /** All that can be done, as [name, act, keys, other words for it]. */
  commands() {
    const v = this.view, s = v.sheet;
    const l = [
      ['Undo', () => v.undo(), 'Ctrl+Z'], ['Redo', () => v.redo(), 'Ctrl+Y'], ['Find', () => this.on_find(), 'Ctrl+F', 'search'], ['Find and replace', () => this.on_find(true), 'Ctrl+H'], ['Go to a cell or name', () => this.on_goto(), 'Ctrl+G'],
      ['Bold', () => v.toggle('bold'), 'Ctrl+B'], ['Italic', () => v.toggle('italic'), 'Ctrl+I'], ['Underline', () => v.toggle('underline'), 'Ctrl+U'], ['Strike through', () => v.toggle('strike'), 'Ctrl+5'], ['Wrap text', () => v.toggle('wrap'), '', 'line break'], ['Merge cells', () => v.join(), '', 'join unmerge'], ['Clear all looks', () => v.plain(), 'Ctrl+\\', 'format remove'], ['Clear cells', () => v.clear(), 'Delete', 'empty'],
      ...STYLES.map(([n, o]) => [`Look: ${n}`, () => this.dress(o), '', 'cell style']), ['Number format', () => this.on_format(), 'Ctrl+1', 'cells custom'], ...Sheets.FORMAT_LIST.filter(Boolean).map((f) => [`Format: ${f[0]}`, () => v.style({ format: f[1] }), '', 'number money currency']), ['More decimals', () => v.decimals(1)], ['Fewer decimals', () => v.decimals(-1)],
      ['Turn text up', () => v.style({ rotate: 90 }), '', 'rotate vertical'], ['Turn text slanted', () => v.style({ rotate: 45 }), '', 'rotate angle'], ['Text straight again', () => v.style({ rotate: null }), '', 'rotate'],
      ['Sum', () => v.sum('SUM'), 'Alt+=', 'total add'], ['Average', () => v.sum('AVERAGE'), '', 'mean'], ['All functions', () => this.functions(this.fx), 'Shift+F3', 'formula list'],
      ['Chart', () => this.addChart(), 'Alt+F1', 'graph plot diagram'], ['Pivot table', () => (this.pivotAt() ? this.pivotPanel() : this.newPivot()), '', 'group summary crosstab'], ['Small chart in this cell', () => this.sparkline(), '', 'sparkline'], ['Table', () => this.on_table(), 'Ctrl+T', 'banding rows'],
      ['Filter', () => this.on_filters(), 'Ctrl+Shift+L'], ['New view of the filter', () => this.newView(), '', 'filter view personal'], ['Sort A to Z', () => v.sort(v.sortable(v.at.c), [{ c: v.at.c }]), '', 'ascending order'], ['Sort Z to A', () => v.sort(v.sortable(v.at.c), [{ c: v.at.c, down: true }]), '', 'descending order'], ['Sort by several columns', () => this.sorting(), '', 'order'],
      ['Colors by rule', () => this.rules(), '', 'conditional formatting scale bars icons highlight'], ['What may be typed', () => this.checks(), '', 'data validation list drop down'], ['Tick boxes', () => this.newCheck({ type: 'box' }), '', 'checkbox'], ['List to choose from', () => { const id = this.newCheck({ type: 'list', items: ['Open', 'In progress', 'Done'] }); if (id) this.checks(id); }, '', 'drop down select'], ['Guard these cells', () => this.guards(), '', 'protect lock'],
      ['Split text into columns', () => this.splitting(), '', 'separate comma'], ['Take out duplicates', () => this.duplicates(), '', 'remove unique'], ['Take out extra spaces', () => this.trimming(), '', 'trim clean'], ['Turn texts into numbers', () => this.numbering(), '', 'convert'], ['Fill like the examples', () => v.example(), 'Ctrl+E', 'flash fill'], ['Fill down', () => v.fillWith('down'), 'Ctrl+D'], ['Fill to the right', () => v.fillWith('right'), 'Ctrl+R'],
      ['Comment', () => this.on_talk(), 'Ctrl+Alt+M', 'reply discuss'], ['All comments', () => this.talkPanel()], ['Note', () => this.on_note(), 'Shift+F2'], ['Names', () => this.nameList(), 'Ctrl+F3', 'named range'], ['Name these cells', () => { this.name.value = ''; this.name.focus(); }, '', 'define named range'],
      ['Insert rows above', () => v.insert('rows')], ['Insert columns to the left', () => v.insert('cols')], ['Delete rows', () => v.remove('rows')], ['Delete columns', () => v.remove('cols')], ['Insert cells', () => this.on_shift(true), 'Ctrl++', 'shift'], ['Delete cells', () => this.on_shift(false), 'Ctrl+-', 'shift'], ['Hide rows', () => v.hide('rows', true), 'Ctrl+9'], ['Hide columns', () => v.hide('cols', true), 'Ctrl+0'], ['Show hidden rows', () => v.hide('rows', false), 'Ctrl+Shift+9'], ['Show hidden columns', () => v.hide('cols', false), 'Ctrl+Shift+0'],
      ['Group rows', () => v.group('rows', 1), 'Alt+Shift+→', 'outline fold'], ['Group columns', () => v.group('cols', 1), '', 'outline fold'], ['Take rows out of the group', () => v.group('rows', -1), '', 'ungroup'], ['Take columns out of the group', () => v.group('cols', -1), '', 'ungroup'], ['Shut all groups', () => v.foldAll(true), '', 'collapse'], ['Open all groups', () => v.foldAll(false), '', 'expand'],
      ['Freeze up to here', () => v.freeze(v.at.r, v.at.c), '', 'panes sticky'], ['Freeze the first row', () => v.freeze(1, 0)], ['Don’t freeze anything', () => v.freeze(0, 0), '', 'unfreeze'], [s.more.plain ? 'Show the grid' : 'Hide the grid', () => v.run([{ t: 'prop', s: s.id, what: 'plain', v: s.more.plain ? null : true }]), '', 'gridlines'], ['As wide as needed', () => { for (const c of v.lines('cols').slice(0, 300)) v.fit('cols', c); }, '', 'auto fit column width'],
      ['Where this comes from', () => v.trace(true), 'Ctrl+[', 'precedents trace'], ['What uses this', () => v.trace(false), 'Ctrl+]', 'dependents trace'], ['Work everything out again', () => v.again(), 'F9', 'recalculate'], ['Go in circles', () => this.circling(), '', 'iterative calculation circular'], ['Formulas in circles', () => this.circles(), '', 'circular reference'],
      ...[['formulas', 'Select all formulas'], ['errors', 'Select all errors'], ['blanks', 'Select empty cells'], ['typed', 'Select typed values'], ['last', 'Go to the last cell']].map(([k, n]) => [n, () => this.special(k), '', 'go to special']),
      ['Print or save as PDF', () => this.on_print(), 'Ctrl+P', 'page setup'], [this.view.grid.breaksOn ? 'Hide the page breaks' : 'Show the page breaks', () => this.showBreaks(!this.view.grid.breaksOn), '', 'print'], ['Bring in a text file', () => this.bringIn(), '', 'csv import tsv'], ['Start from a template', () => this.templates(), '', 'budget invoice project loan'], ['New sheet', () => this.on_new(), 'Shift+F11', 'tab'], ['Keys', () => this.keys(), '', 'shortcuts help'],
      ...[50, 75, 100, 125, 150, 200].map((z) => [`Size on the screen: ${z}%`, () => v.grid.setZoom(z / 100), '', 'zoom']),
    ];
    const out = l.filter(Boolean), READ = /^(Find$|Go to|All comments|Names|Where this|What uses|Print|Show the page|Hide the page|Select|Size on|Keys|All functions|Formulas in)/;
    return this.readonly ? out.filter(([n]) => READ.test(n)) : out;
  },
  /** The same under the names that people know from other programs, as [name, lines for a menu]. */
  menus() {
    const all = new Map(this.commands().map((c) => [c[0], c])), of = (...names) => names.map((n) => (n === '-' ? n : all.has(n) && [n, all.get(n)[1], false, null, { keys: all.get(n)[2] && K(all.get(n)[2]) }]));
    return [
      ['File', of('Bring in a text file', 'Start from a template', 'Print or save as PDF')],
      ['Edit', of('Undo', 'Redo', '-', 'Find', 'Find and replace', 'Go to a cell or name', '-', 'Fill down', 'Fill to the right', 'Fill like the examples', '-', 'Delete rows', 'Delete columns', 'Delete cells', '-', 'Clear cells', 'Clear all looks')],
      ['View', of('Freeze up to here', 'Freeze the first row', 'Don’t freeze anything', '-', 'Hide rows', 'Hide columns', 'Show hidden rows', 'Show hidden columns', '-', 'Hide the grid', 'Show the grid', 'Hide the page breaks', 'Show the page breaks', '-', 'Size on the screen: 75%', 'Size on the screen: 100%', 'Size on the screen: 125%', 'Size on the screen: 150%', '-', 'Keys')],
      ['Insert', of('Insert rows above', 'Insert columns to the left', 'Insert cells', 'New sheet', '-', 'Chart', 'Small chart in this cell', 'Pivot table', 'Table', '-', 'Tick boxes', 'List to choose from', '-', 'Comment', 'Note')],
      ['Format', [...of('Number format', 'More decimals', 'Fewer decimals', '-', 'Bold', 'Italic', 'Underline', 'Strike through', '-', 'Wrap text', 'Merge cells', 'Turn text up', 'Turn text slanted', 'Text straight again', '-', 'Colors by rule', 'As wide as needed'), '-', ['$$ becomes ₿', () => { Coin.on = !Coin.on; }, Coin.on]]],
      ['Data', of('Sort A to Z', 'Sort Z to A', 'Sort by several columns', 'Filter', 'New view of the filter', '-', 'What may be typed', 'Guard these cells', 'Names', '-', 'Split text into columns', 'Take out duplicates', 'Take out extra spaces', 'Turn texts into numbers', '-', 'Group rows', 'Group columns', 'Take rows out of the group', 'Take columns out of the group')],
      ['Formulas', of('Sum', 'Average', 'All functions', '-', 'Where this comes from', 'What uses this', '-', 'Work everything out again', 'Go in circles', 'Select all formulas', 'Select all errors')],
    ].map(([n, l]) => [n, l.map((x) => (Array.isArray(x) ? [x[0], () => { if (this.view.editing && !this.view.commit()) return; x[1](); if (document.activeElement === document.body) this.view.cell.focus(); }, ...x.slice(2)] : x))]);
  },
  on_palette() {
    const v = this.view, all = this.commands(), find = h('input', { type: 'search', placeholder: 'What do you want to do?', 'aria-label': 'What do you want to do?', autofocus: true, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'als-found-list' }), list = h('div', { class: 'als-long', role: 'listbox', id: 'als-found-list' });
    let at = 0, l = [];
    const last = Sheet.lately ??= [], box = h('dialog', { class: 'box als-box als-palette', 'aria-label': 'Everything you can do' }, h('div', { class: 'als-search' }, mark('search'), find), list);
    const score = ([n, , , more], q) => { const t = n.toLowerCase(), i = t.indexOf(q); if (i === 0) return 0; if (i > 0 && /[^a-z]/.test(t[i - 1])) return 1; const w = (more || '').toLowerCase(), j = w.indexOf(q); if (j === 0 || (j > 0 && w[j - 1] === ' ')) return 2; if (i > 0) return 3; let k = 0; for (const ch of t) if (ch === q[k]) k++; return k === q.length && q.length > 2 ? 5 : 9; };
    const draw = () => {
      const q = find.value.trim().toLowerCase(), sheets = v.book.sheets.filter((s) => s !== v.sheet).map((s) => [`Go to ${s.name}`, () => v.go(s), '', 'sheet']), names = [...v.book.names.values()].map((n) => [`Go to ${n.name}`, () => this.jump(n.name), '', 'name']);
      l = q ? [...all, ...sheets, ...names].map((c) => [score(c, q), c]).filter(([p]) => p < 9).sort((a, b) => a[0] - b[0] || a[1][0].length - b[1][0].length).map(([, c]) => c) : [...last.map((n) => all.find((c) => c[0] === n)).filter(Boolean), ...all.filter((c) => !last.includes(c[0]))];
      if (q && /^\$?[a-z]{1,3}\$?\d{1,7}(:\$?[a-z]{1,3}\$?\d{1,7})?$/.test(q)) l.unshift([`Go to ${q.toUpperCase()}`, () => this.jump(q), '', '']);
      at = Math.min(at, Math.max(0, l.length - 1));
      list.replaceChildren(...l.slice(0, 120).map(([n, , keys], i) => h('button', { type: 'button', role: 'option', id: `als-f${i}`, tabindex: '-1', 'aria-selected': String(i === at), onclick: () => take(i), onpointermove: () => { if (at !== i) { at = i; mark2(); } } }, h('strong', {}, n), keys && h('kbd', {}, K(keys)))));
      if (!l.length) list.append(hint('Nothing here has a name like that')); mark2();
    }, mark2 = () => { [...list.children].forEach((b, i) => b.setAttribute?.('aria-selected', String(i === at))); find.setAttribute('aria-activedescendant', `als-f${at}`); list.children[at]?.scrollIntoView({ block: 'nearest' }); };
    const take = (i) => { const c = l[i]; if (!c) return; box.close(); v.cell.focus(); const k = last.indexOf(c[0]); if (k >= 0) last.splice(k, 1); if (all.includes(c)) last.unshift(c[0]); last.length = Math.min(last.length, 5); c[1](); };
    find.addEventListener('input', () => { at = 0; draw(); });
    box.addEventListener('keydown', (e) => { e.stopPropagation(); const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key]; if (d && l.length) { e.preventDefault(); at = Math.max(0, Math.min(Math.min(l.length, 120) - 1, at + d)); mark2(); } if (e.key === 'Enter') { e.preventDefault(); take(at); } });
    box.addEventListener('pointerdown', (e) => { if (e.target === box) { const r = box.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) box.close(); } });
    box.addEventListener('close', () => { box.remove(); if (document.activeElement === document.body) v.cell.focus(); });
    document.body.append(box); draw(); box.showModal(); find.focus();
  },
  on_goto() { this.name.focus(); },
  /** Selects cells of one kind. */
  special(kind) {
    const v = this.view, s = v.sheet, [uh, uw] = v.used();
    if (kind === 'last') { v.pick(Math.max(0, uh - 1), Math.max(0, uw - 1)); return; }
    const a = v.range.r1 === v.range.r2 && v.range.c1 === v.range.c2 ? { r1: 0, c1: 0, r2: uh - 1, c2: uw - 1 } : v.trimmed(v.range), out = [];
    // Cells below each other become one area, so that a column of formulas is one piece.
    for (let c = a.c1; c <= a.c2 && out.length < 3000; c++) for (let r = a.r1; r <= a.r2; r++) { const x = s.cell(r, c), val = x ? x.val : null, ok = kind === 'formulas' ? !!x?.f : kind === 'errors' ? isErr(val) : kind === 'blanks' ? val === null : val !== null && !x.f && !x.from; if (!ok) continue; const last = out.at(-1); if (last && last.c1 === c && last.r2 === r - 1) last.r2 = r; else out.push({ r1: r, r2: r, c1: c, c2: c }); }
    if (!out.length) { toast({ formulas: 'There are no formulas here', errors: 'There are no errors here', blanks: 'There are no empty cells here', typed: 'Nothing is typed here' }[kind]); return; }
    v.ranges = out; v.at = { r: out[0].r1, c: out[0].c1 }; v.end = { r: out[0].r2, c: out[0].c2 }; v.ranges.push(v.ranges.shift()); v.chosen([v.at.r, v.at.c]);
    toast(countOf(out.reduce((n, b) => n + b.r2 - b.r1 + 1, 0), 'cell') + ' selected');
  },

  // ---- making room ------------------------------------------------------------------------------------------------------------------------------------------

  on_shift(make) {
    const v = this.view, m = v.range;
    menu(this.under(m.r1, m.c1), [make ? 'Insert' : 'Delete', [make ? 'Move cells down' : 'Move cells up', () => v.shiftCells(make, false)], [make ? 'Move cells to the right' : 'Move cells to the left', () => v.shiftCells(make, true)], null, [make ? 'Whole rows' : 'Whole rows', () => (make ? v.insert('rows') : v.remove('rows'))], ['Whole columns', () => (make ? v.insert('cols') : v.remove('cols'))]], { back: v.cell.box });
  },
  on_filters() { const v = this.view; if (Sheets.tableAt(v.sheet, v.at.r, v.at.c) && !v.sheet.filter) { toast('A table has its filters in its headings'); return; } this.toggleFilter(); },

  // ---- looks and formats --------------------------------------------------------------------------------------------------------------------------------------------

  dress(o) { const v = this.view; v.style(Object.fromEntries(STYLED.map((k) => [k, o[k] ?? null]))); },
  styles(near) { const v = this.view; popup(near, h('div', { class: 'als-styles' }, STYLES.map(([n, o]) => h('button', { type: 'button', onclick: () => { closePopup(); this.dress(o); v.cell.focus(); } }, sample(o, n)))), { back: v.cell.box }); },
  on_format() { if (!this.readonly) this.format(); },
  /** The number format in full, with a sample of the selected cell. */
  format() {
    const v = this.view, x0 = v.sheet.cell(v.at.r, v.at.c)?.val, x = typeof x0 === 'number' ? x0 : null, now = v.now().format || '';
    const code = h('input', { value: now || 'General', spellcheck: 'false', 'aria-label': 'Format in letters', autocomplete: 'off' }), out = h('p', { class: 'als-sample', role: 'status' }), side = h('div', { class: 'als-kinds-list', role: 'tablist' }), body = h('div', { class: 'als-form' });
    const CUR = [['$', '$#,##0.00', '$'], ['€', '#,##0.00 [$€-1]', '€'], ['£', '[$£-809]#,##0.00', '£'], ['¥', '[$¥-411]#,##0', '¥'], ['CHF', '[$CHF] #,##0.00', 'CHF'], ['kr', '#,##0.00 [$kr]', 'kr'], ['₹', '[$₹] #,##0.00', '₹']];
    let kind = !now ? 'auto' : now === '@' ? 'text' : /^\[h/.test(now) || Sheets.isDate(now) ? 'date' : /%/.test(now) ? 'percent' : /E\+/.test(now) ? 'science' : /\?\//.test(now) ? 'part' : /_\(/.test(now) ? 'books' : /[$€£¥₹]|\[\$/.test(now) ? 'money' : /^[#0,.\s]+(;.*)?$/.test(now) ? 'number' : 'own', dec = (/\.(0+)/.exec(now)?.[1] || '').length || (now && !/\./.test(now) ? 0 : 2), thou = !now || /#,##0/.test(now), red = /\[Red\]/i.test(now), cur = CUR.find((c) => now.includes(c[2]))?.[0] || '$';
    const zeros = () => (dec ? '.' + '0'.repeat(dec) : ''), low = (f) => (red ? `${f};[Red]-${f}` : f), build = () => { const n = (thou ? '#,##0' : '0') + zeros(); return { auto: 'General', text: '@', number: low(n), money: low(CUR.find((c) => c[0] === cur)[1].replace(/#,##0(\.0+)?/, '#,##0' + zeros())), books: `_(${cur}* #,##0${zeros()}_);_(${cur}* (#,##0${zeros()});_(${cur}* "-"??_);_(@_)`, percent: '0' + zeros() + '%', science: '0' + (zeros() || '') + 'E+00', part: '# ?/?' }[kind]; };
    const show = () => { const ok = Sheets.validFormat(code.value), one = (y) => Sheets.show(y, code.value === 'General' ? undefined : code.value).text || '(nothing)'; out.replaceChildren(ok ? one(kind === 'date' && x === null ? Sheets.nowSerial() : x ?? 1234.5) : 'This isn’t a format'); if (ok && x === null && ['number', 'money', 'books', 'own'].includes(kind)) out.append(h('small', {}, one(-1234.5)), h('small', {}, one(0))); out.classList.toggle('als-wrong', !ok); };
    const set = () => { const b = build(); if (b) code.value = b; show(); }, num = () => { const i = h('input', { type: 'number', min: '0', max: '15', value: String(dec), 'aria-label': 'Decimals' }); i.addEventListener('input', () => { dec = Math.max(0, Math.min(15, Math.round(+i.value) || 0)); set(); }); return row('Decimals', i); };
    const DATES = ['yyyy-mm-dd', 'd mmmm yyyy', 'd mmm yy', 'dddd, d mmmm yyyy', 'dd.mm.yyyy', 'dd/mm/yyyy', 'm/d/yyyy', 'mmmm yyyy', 'mmm', 'ddd', 'h:mm', 'h:mm:ss', 'h:mm AM/PM', 'yyyy-mm-dd h:mm', '[h]:mm', '[h]:mm:ss', '[mm]:ss'];
    const draw = () => {
      side.replaceChildren(...[['auto', 'Automatic'], ['number', 'Number'], ['money', 'Money'], ['books', 'Accounting'], ['percent', 'Percent'], ['date', 'Date and time'], ['part', 'Fraction'], ['science', 'Scientific'], ['text', 'Text'], ['own', 'Your own']].map(([k, t]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === kind), onclick: () => { kind = k; if (k === 'date') code.value = Sheets.isDate(now) ? now : 'yyyy-mm-dd'; else set(); draw(); show(); } }, t)));
      const RED = () => tick('red', 'Red below zero', red, (on) => { red = on; set(); }), S = Sheets.nowSerial();
      body.replaceChildren(...[out, ...({ number: () => [num(), tick('thou', 'A comma between thousands', thou, (on) => { thou = on; set(); }), RED()], money: () => [row('Currency', select('cur', CUR.map((c) => [c[0], c[0]]), cur, (c) => { cur = c; set(); })), num(), RED()], books: () => [num(), hint('The currency stands at the left edge, and minus is written in brackets.')], percent: () => [num()], science: () => [num()], date: () => [h('div', { class: 'als-choices' }, DATES.map((f) => h('button', { type: 'button', class: f === code.value ? 'on' : null, onclick: () => { code.value = f; draw(); show(); } }, Sheets.show(x ?? S, f).text)))], part: () => [row('As', select('part', [['# ?/?', 'one digit, 1/3'], ['# ??/??', 'two digits, 12/25'], ['# ?/4', 'quarters'], ['# ?/8', 'eighths'], ['# ??/100', 'hundredths']], code.value, (f) => { code.value = f; show(); }))], text: () => [hint('What you type stays as you typed it, so 007 keeps its zeros.')], auto: () => [hint('Numbers are shown as short as they can be, and dates as dates.')] }[kind]?.() || [hint('0 is a digit that is always there and # one that may be missing. d, m, y and h are parts of a date. Text goes in "quotes". After ; comes the format for numbers below zero, then the one for zero, then the one for text.')]), row('Written', code)]);
    };
    code.addEventListener('input', () => { kind = 'own'; for (const b of side.children) b.setAttribute('aria-selected', String(b.textContent === 'Your own')); show(); });
    const keep = () => { if (!Sheets.validFormat(code.value)) return; box.close(); v.style({ format: code.value === 'General' || !code.value ? null : code.value }); };
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); keep(); } });
    draw(); show();
    const box = dialog('Number format', h('div', { class: 'als-two' }, side, body), [cancel(() => box), button('Use it', keep, 'solid')], v.cell.box);
    side.querySelector('[aria-selected=true]')?.focus();
    side.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); keep(); return; } const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...side.children], i = l.findIndex((b) => b.getAttribute('aria-selected') === 'true'); l[(i + d + l.length) % l.length].click(); side.querySelector('[aria-selected=true]').focus(); });
  },

  // ---- putting data in order --------------------------------------------------------------------------------------------------------------------------------------------------

  splitting() {
    const v = this.view, s = v.sheet, a0 = v.trimmed(v.range), a = { ...a0, c2: a0.c1 }, rows = v.rowsOf(a.r1, a.r2), texts = rows.map((r) => Sheets.shownText(s, r, a.c1)), more0 = v.leftOut();
    if (!texts.some(Boolean)) { toast('Select a column with texts first'); return; }
    if (a.r2 - a.r1 > 200000) { toast('That is too much at once'); return; }
    const MARKS = [['', 'Find it out'], [',', 'Comma'], [';', 'Semicolon'], [' ', 'Space'], ['\t', 'Tab'], ['|', 'Upright line'], ['-', 'Dash'], ['/', 'Slash'], ['other', 'Something else']], best = [',', ';', '\t', '|', ' ', '/', '-'].map((m) => [m, texts.filter((t) => t.includes(m)).length]).sort((x, y) => y[1] - x[1])[0];
    let by = '', own = '', one = true, asText = false; const out = h('div', { class: 'als-preview' }), other = input('own', '', (t) => { own = t; draw(); }, { 'aria-label': 'What stands between', placeholder: 'What stands between' }); other.addEventListener('input', () => { own = other.value; draw(); });
    const cut = (t) => { const m = by === 'other' ? own : by || (best[1] ? best[0] : ','); if (!m) return [t]; let l = m.length === 1 ? Sheets.csvCells(t, m)[0] : t.split(m); l = l.map((x) => x.trim()); return one && /^[ \t]$/.test(m) ? l.filter(Boolean) : l; };
    const draw = () => { other.hidden = by !== 'other'; const l = texts.filter(Boolean).slice(0, 6).map(cut), w = Math.min(12, Math.max(...l.map((x) => x.length))); out.replaceChildren(h('table', {}, l.map((x) => h('tr', {}, Array.from({ length: w }, (_, i) => h('td', {}, x[i] ?? '')))))); };
    const go = () => {
      const l = texts.map(cut), w = Math.max(1, ...l.map((x) => x.length)); box.close();
      if (a.c1 + w > COLS) { toast('There is no room for it here'); return; }
      let free = true; for (const r of rows) for (let c = a.c1 + 1; free && c < a.c1 + w; c++) if ((s.cell(r, c)?.val ?? null) !== null) { free = false; break; }
      const u = v.undos.length; if (!free && w > 1 && !v.insertAt(s, 'cols', a.c1 + 1, w - 1)) return;
      const steps = []; l.forEach((x, i) => { if (!texts[i]) return; for (let k = 0; k < w; k++) { const t = x[k] ?? '', was = s.styleId(rows[i], a.c1 + k), m = asText ? { v: t || null } : Sheets.meaning(t); steps.push({ t: 'cell', s: s.id, r: s.R.id(rows[i]), c: s.C.id(a.c1 + k), e: Sheets.pack(Sheets.packedValue(m.v), m.nf && !styleOf(was).format ? Sheets.restyle(was, { format: m.nf }) : was) }); } });
      v.run(steps, { after: () => v.choose({ ...a, c2: a.c1 + w - 1 }) }); v.together(u);
      toast(`Split into ${countOf(w, 'column')}${free || w === 1 ? '' : ', and new columns were put in for them'}${more0}`, 'Undo', () => v.undo());
    };
    draw();
    const box = dialog('Split text into columns', h('div', { class: 'als-form' }, row('Cut at', select('by', MARKS, by, (k) => { by = k; draw(); }, { autofocus: true })), other, tick('one', 'Several spaces count as one', one, (on) => { one = on; draw(); }), tick('text', 'Leave everything as text', asText, (on) => { asText = on; }), out), [cancel(() => box), button('Split', go, 'solid')], v.cell.box);
  },
  duplicates() {
    const v = this.view, s = v.sheet; let a = v.trimmed(v.range); const t = Sheets.tableAt(s, v.at.r, v.at.c);
    if (a.r1 === a.r2 && a.c1 === a.c2) a = t ? { ...t[1].on[0], r2: Sheets.tableBody(t[1]).r2 } : v.region(a.r1, a.c1);
    if (a.r1 === a.r2) { toast('Select the rows to look at first'); return; }
    if (s.merged.some((m) => m.r1 <= a.r2 && m.r2 >= a.r1 && m.c1 <= a.c2 && m.c2 >= a.c1)) { toast('Take the merged cells apart first'); return; }
    const vis = v.rowsOf(a.r1, a.r2), veiled = a.r2 - a.r1 + 1 - vis.length; if (vis.length < 2) { toast('Select the rows to look at first'); return; }
    let head = v.heading(a); const off = new Set(), say = h('p', { class: 'als-hint', role: 'status' }), cols = h('div', { class: 'als-values' });
    const find = () => { const seen = new Set(), keep = [], drop = [], l = Array.from({ length: a.c2 - a.c1 + 1 }, (_, i) => a.c1 + i).filter((c) => !off.has(c)); for (const r of vis) { if (head && r === a.r1) continue; const k = JSON.stringify(l.map((c) => { const x = v.book.read(s, r, c); return isErr(x) ? x.code : typeof x === 'string' ? x.toLowerCase() : x; })); if (l.length && seen.has(k) && !/^\[(null,?)*\]$/.test(k)) drop.push(r); else { seen.add(k); keep.push(r); } } return { keep, drop }; };
    const draw = () => { cols.replaceChildren(...Array.from({ length: Math.min(200, a.c2 - a.c1 + 1) }, (_, i) => { const c = a.c1 + i, k = h('input', { type: 'checkbox', checked: !off.has(c) }); k.addEventListener('change', () => { if (k.checked) off.delete(c); else off.add(c); count(); }); return h('label', {}, k, h('span', {}, (head && Sheets.shownText(s, a.r1, c)) || `Column ${colName(c)}`)); })); count(); }, count = () => { const n = find().drop.length; say.textContent = n ? `${countOf(n, 'row')} ${n === 1 ? 'is' : 'are'} there already and will go. The first of each stays.` : 'Every row is different.'; go.disabled = !n; };
    const go = button('Take them out', () => {
      const { keep, drop } = find(); box.close(); const [, uw] = v.used(), rows = head ? vis.filter((r) => r !== a.r1) : vis;
      if (a.c1 === 0 && a.c2 >= uw - 1) v.run([{ t: 'remove', s: s.id, axis: 'rows', ids: drop.map((r) => s.R.id(r)) }]); else {
        const steps = []; for (const [i, to] of rows.entries()) for (let c = a.c1; c <= a.c2; c++) { const r = keep[i]; if (r === to) continue; steps.push(r === undefined ? { t: 'cell', s: s.id, r: s.R.id(to), c: s.C.id(c), e: null } : v.copied(s.cell(r, c), s, to, c)); }
        if (t && !veiled && t[1].on[0].c1 === a.c1 && t[1].on[0].c2 === a.c2 && !t[1].total) steps.push(v.thingStep(s, 'tables', t[0], { ...v.book.writeThing(s, t[1]), on: [v.book.rangeOut(s, { ...t[1].on[0], r2: a.r2 - drop.length })] }));
        v.run(steps);
      }
      toast(`${countOf(drop.length, 'row')} taken out, ${keep.length.toLocaleString('en-US')} left${v.leftOut(veiled)}`, 'Undo', () => v.undo());
    }, 'solid');
    draw();
    const box = dialog('Take out duplicates', h('div', { class: 'als-form' }, tick('head', 'The first row has headings', head, (on) => { head = on; draw(); }), h('p', { class: 'als-hint' }, 'Rows are the same if these columns are:'), cols, say), [cancel(() => box), go], v.cell.box);
  },
  /** Changes the texts among the selected cells. */
  texts(change, say) {
    const v = this.view, s = v.sheet, steps = [], out = v.leftOut();
    for (const a of v.ranges.map((x) => v.trimmed(x))) for (let r = s.next(a.r1); r <= a.r2; r = s.next(r + 1)) if (s.hidden(r) !== 2) for (let c = a.c1; c <= a.c2; c++) { const x = s.cell(r, c); if (!x || x.f || x.from || typeof x.v !== 'string') continue; const o = change(x.v, x); if (o === undefined) continue; steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(Sheets.packedValue(o.v), o.style ?? x.s, x.n) }); }
    if (!steps.length) { toast('There is nothing to change here'); return; }
    if (v.run(steps)) toast(`${countOf(steps.length, 'cell')} ${say}${out}`, 'Undo', () => v.undo());
  },
  trimming() { this.texts((t) => { const n = t.replace(/[\s\u00a0]+/g, ' ').trim(); return n === t ? undefined : { v: n || null }; }, 'tidied'); },
  numbering() { this.texts((t, x) => { const m = Sheets.csvPlanned(t, /^\s*[+-]?\d+,\d+\s*$/.test(t) && !/,\d{3}$/.test(t.trim()) ? { type: 'number', comma: true } : { type: 'auto' }); const f = styleOf(x.s).format, y = typeof m.v === 'number' ? m : Sheets.asNumber(t); return typeof y?.v !== 'number' ? undefined : { v: y.v, style: y.nf || f === '@' ? Sheets.restyle(x.s, { format: y.nf || null }) : x.s }; }, 'turned into numbers'); },
  /** Turns texts such as 007 into the numbers they look like. */
  numbers(cells) {
    const v = this.view, seen = cells.filter(([s, r]) => s.hidden(r) !== 2), steps = [];
    for (const [s, r, c] of seen) { const x = s.cell(r, c), y = Sheets.numberLike(x); if (y) steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(y.v, y.nf || styleOf(x.s).format === '@' ? Sheets.restyle(x.s, { format: y.nf || null }) : x.s, x.n) }); }
    if (!steps.length) toast('There is nothing to change here'); else if (v.run(steps)) toast(`${countOf(steps.length, 'cell')} turned into numbers${v.leftOut(cells.length - seen.length)}`, 'Undo', () => v.undo());
  },
  /** Says once, right after typing, that a sum leaves out a text such as 007. */
  on_typed({ s, r, c }) {
    const v = this.view, x = s.cell(r, c); if (!x) return;
    const l = x.f ? v.passed(x) : Sheets.numberLike(x) && v.sumsOver(x), at = (y) => `${y.sheet === s ? '' : Sheets.quoted(y.sheet.name) + '!'}${cellName(y.r, y.c)}`;
    if (!l?.length) return;
    if (x.f) toast(`${l.length === 1 ? `${at({ sheet: l[0][0], r: l[0][1], c: l[0][2] })} is a text and is` : `${l.length.toLocaleString('en-US')} cells here are texts and are`} left out`, l.length === 1 ? 'Make it a number' : 'Make them numbers', () => this.numbers(l));
    else toast(`${x.v.trim()} stays a text, so ${at(l[0])} leaves it out`, 'Make it a number', () => this.numbers([[s, r, c]]));
  },
  /** A small chart of the numbers to the left of a cell, or of what is selected. */
  sparkline() {
    const v = this.view, s = v.sheet, a = v.trimmed(v.range), many = a.r1 !== a.r2 || a.c1 !== a.c2; let from = a, to = [];
    if (many) { if (a.c2 + 1 >= COLS) return; for (const r of v.rowsOf(a.r1, a.r2)) to.push([r, a.c2 + 1]); if (!to.length) return; if (to.some(([r, c]) => (s.cell(r, c)?.val ?? null) !== null)) { toast(`Column ${colName(a.c2 + 1)} has to be empty for this`); return; } } else { let c1 = a.c1; while (c1 > 0 && typeof s.cell(a.r1, c1 - 1)?.val === 'number') c1--; if (c1 === a.c1) { toast('Select rows of numbers first'); return; } from = { ...a, c1, c2: a.c1 - 1 }; to = [[a.r1, a.c1]]; }
    if (to.length > 5000) { toast('That is too much at once'); return; }
    v.run(to.map(([r, c]) => this.formulaStep(s, r, c, `SPARKLINE(${colName(from.c1)}${r + 1}:${colName(from.c2)}${r + 1})`)), { after: () => v.choose({ r1: to[0][0], c1: to[0][1], r2: to.at(-1)[0], c2: to[0][1] }) });
  },

  // ---- after filling ----------------------------------------------------------------------------------------------------------------------------------------------------------------

  on_filled({ from, to, ctrl }) {
    const v = this.view, s = v.sheet, u = v.undos.length; if (this.readonly) return;
    this.filled?.remove();
    const again = (go) => () => { if (v.undos.length !== u || v.sheet !== s) return; v.undo(); go(); v.cell.focus(); }, gone = () => { this.filled?.remove(); this.filled = null; };
    const each = (f) => { const { down, src, put, across } = v.filling(from, to), n = src.length, steps = []; for (const [p, j] of put) for (const k of across) { const [r, c] = down ? [p, k] : [k, p], x = f(r, c, () => (down ? s.styleId(src[((j % n) + n) % n], k) : s.styleId(k, src[((j % n) + n) % n]))); if (x) steps.push({ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), ...x }); } return steps; };
    const looks = () => v.run(each((r, c, st) => { const x = s.cell(r, c), e = Sheets.openCell(x && !x.empty ? v.book.pack(x) : null); return { e: Sheets.pack(e[0], st(), e[2], e[3]), ...(x?.f && { f: x.f }) }; }), { after: () => v.choose(to) });
    const plain = () => { const was = new Map(); each((r, c) => { was.set(`${r},${c}`, s.styleId(r, c)); }); const n = v.undos.length; v.fill(from, to, ctrl); v.run(each((r, c) => { const x = s.cell(r, c); if (!x || x.empty || x.from) return null; const e = Sheets.openCell(v.book.pack(x)); return { e: Sheets.pack(e[0], was.get(`${r},${c}`), e[2], e[3]), ...(x.f && { f: x.f }) }; })); v.together(n); };
    const el = h('button', { type: 'button', class: 'als-tool als-small als-filled', title: 'How to fill', 'aria-label': 'How to fill', onclick: () => menu(el, [['Go on with the series', again(() => v.fill(from, to, ctrl)), { on: true }], ['The other way: copy, or count on', again(() => v.fill(from, to, !ctrl))], ['Only the looks', again(looks)], ['Without the looks', again(plain)]], { back: v.cell.box, right: true }) }, mark('more'));
    el.at = { s, r: to.r2, c: to.c2, u }; this.filled = el; v.grid.layer.append(el); this.place(); setTimeout(() => { if (this.filled === el && !ui.isOpen()) gone(); }, 12000);
  },

  // ---- what an error means -----------------------------------------------------------------------------------------------------------------------------------------------------------------

  /** Ways to mend what is wrong with a cell, as [text, act]. */
  mends(r, c) {
    const v = this.view, s = v.sheet, x = s.cell(r, c); if (!x) return [];
    const src = x.from || x, val = x.val, out = [], go = (o, i, k) => () => { v.go(o); v.pick(i, k); }, name = (o, i, k) => `${o === s ? '' : Sheets.quoted(o.name) + '!'}${cellName(i, k)}`, text = src.f && !src.f.wrong ? v.book.formulaText(src).slice(1) : '';
    const put = (t) => () => { const e = v.entry(s, src.r, src.c, '=' + t); if (e.wrong) toast(e.wrong); else v.run([{ t: 'cell', s: s.id, r: s.R.id(src.r), c: s.C.id(src.c), e: e.e, ...(e.f && { f: e.f }) }]); };
    const ro = this.readonly, words = src.f?.wrong ? src.f.raw : text;
    if (isErr(val) && src.f && !src.f.wrong) { // where it comes from
      let found = null, odd = null; v.book.precedents(src, (o, q) => { if (found) return; for (let i = o.next(q.r1); i <= q.r2 && !found; i = o.next(i + 1)) { const l = o.rows[i]?.cells; if (!l) continue; for (let k = q.c1; k <= Math.min(q.c2, l.length - 1); k++) { const y = l[k]; if (!y || y === src || y.from === src) continue; if (isErr(y.val) && y.val.code === val.code) { found = [o, i, k]; break; } if (typeof y.val === 'string' && y.val.trim() && !odd) odd = [o, i, k, y]; } } });
      if (found) out.push([`It comes from ${name(...found)}`, go(...found)]);
      else if (val.code === '#VALUE!' && odd) { out.push([`Go to ${name(odd[0], odd[1], odd[2])}, which has a text`, go(odd[0], odd[1], odd[2])]); const n = Sheets.asNumber(odd[3].val.replace(/[\u00a0\s]/g, '')); if (!ro && !odd[3].f && !odd[3].from && n) out.push([`Make ${name(odd[0], odd[1], odd[2])} a number`, () => v.run([v.value(odd[0], odd[1], odd[2], n.v, styleOf(odd[3].s).format === '@' ? n.nf || null : n.nf)])]); }
    }
    if (isErr(val) && val.code === '#SPILL!') { for (let k = 1, hit = null; k < 2000 && !hit; k++) for (const [i, j] of [[src.r + k, src.c], [src.r, src.c + k]]) { const y = s.cell(i, j); if (y && !y.from && (y.v !== null || y.f)) { hit = [s, i, j]; out.push([`Go to ${name(s, i, j)}, which is in the way`, go(s, i, j)]); break; } } }
    if (ro) return out;
    if ((isErr(val) && val.code === '#NAME?') || src.f?.wrong) for (const m of String(words).matchAll(/([A-Za-z_][\w.]*)\s*\(/g)) if (!Sheets.FUNCTIONS.has(m[1].toUpperCase())) { const w = meant(m[1]); if (w) { out.push([`Use ${w} instead of ${m[1]}`, put(String(words).replace(/^=/, '').replace(m[1], w))]); break; } }
    if (isErr(val) && src === x && text) { if (val.code === '#DIV/0!') out.push(['Show nothing instead', put(`IFERROR(${text},"")`)], ['Show 0 instead', put(`IFERROR(${text},0)`)]); if (val.code === '#N/A') out.push(['Show nothing instead', put(`IFNA(${text},"")`)]); if (val.code === '#CIRC!' || v.book.circular.has(src)) out.push(['Let it go in circles', () => this.circling(true)]); }
    return out;
  },
  /** A small window with what is wrong and what helps. */
  explain(r = this.view.at.r, c = this.view.at.c) {
    const v = this.view, s = v.sheet, m = v.whole(r, c), x = s.cell(m.r1, m.c1), src = x?.from || x, l = this.mends(m.r1, m.c1); if (!x) return;
    const say = src.f?.wrong || src.f?.mistake || (isErr(x.val) ? x.val.say : ''); if (!say) return;
    this.hint(null);
    popup(this.under(m.r1, m.c1), h('div', { class: 'als-explain' }, h('p', {}, isErr(x.val) && h('strong', {}, `${x.val.code} `), say), l.length > 0 && h('div', {}, l.map(([t, act]) => button(t, () => { closePopup(); act(); v.cell.focus(); }, 'quiet edge')))), { back: v.cell.box });
  },

  // ---- circles ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

  /** Lets formulas that need each other go around, or stops them. */
  circling(on) {
    const v = this.view, now = v.book.loops, set = (n) => { const s = v.book.sheets.find((o) => o.things.page.get('p')?.loops) || v.sheet; v.setThing('page', 'p', { loops: n || null }, s); v.book.all(); v.work(); this.on_unsaved(); };
    if (on === true) { set(100); toast('Formulas that need each other go around up to 100 times now', 'Undo', () => { v.undo(); v.book.all(); v.work(); }); return; }
    const n = h('input', { type: 'number', min: '1', max: '1000', value: String(now || 100), 'aria-label': 'How many times' }), yes = tick('go', 'Let formulas that need each other go around', now > 0, () => {}), keep = () => { box.close(); set(yes.firstChild.checked ? Math.max(1, Math.min(1000, Math.round(+n.value) || 100)) : 0); };
    const box = dialog('Going in circles', h('div', { class: 'als-form' }, h('p', { class: 'als-hint' }, 'Normally a formula that needs its own result is a mistake, and it is shown as one. Some models need it, and then it is worked out again and again until it settles.'), yes, row('At most', n, h('span', {}, 'times'))), [cancel(() => box), button('Use it', keep, 'solid')], v.cell.box);
  },
  /** The cells that are caught in a circle. */
  circles(near) {
    const v = this.view, l = [...v.book.circular].filter((x) => x.f && x.sheet).slice(0, 12), n = v.book.circular.size;
    if (!l.length) { toast(v.book.loops ? 'Circles are allowed in this file' : 'No formula needs its own result'); return; }
    menu(near || this.under(v.at.r, v.at.c), [`${countOf(n, 'cell')} ${n === 1 ? 'needs its' : 'need their'} own result`, ...l.map((x) => [`${x.sheet === v.sheet ? '' : x.sheet.name + ', '}${cellName(x.r, x.c)}   ${v.book.formulaText(x).slice(0, 34)}`, () => { v.go(x.sheet); v.pick(x.r, x.c); }]), null, this.readonly ? false : ['Let them go in circles', () => this.circling(true)]], { back: v.cell.box, up: true, right: true });
  },

  // ---- size on the screen ----------------------------------------------------------------------------------------------------------------------------------------------------------------------

  on_zoom() { const z = this.view.grid.zoom; this.zoomer.textContent = `${Math.round(z * 100)}%`; this.zoomer.hidden = innerWidth <= 760 && z === 1; this.place(); },
  zooming() { const v = this.view, g = v.grid, fit = () => { const a = v.trimmed(v.range), b = g.box(a); g.setZoom(Math.min((g.scroller.clientWidth - 24) / (b.w + g.headW), (g.scroller.clientHeight - 24) / (b.h + g.headH))); g.see(a.r1, a.c1); }; menu(this.zoomer, [...[50, 75, 90, 100, 125, 150, 200].map((n) => [`${n}%`, () => g.setZoom(n / 100), { on: Math.round(g.zoom * 100) === n }]), null, ['Fit what is selected', fit]], { up: true, right: true, back: v.cell.box }); },

  // ---- a table from a text file -----------------------------------------------------------------------------------------------------------------------------------------------------------------------

  bringIn() {
    const v = this.view, pick = h('input', { type: 'file', accept: '.csv,.tsv,.txt,.tab', hidden: true }); document.body.append(pick);
    pick.addEventListener('change', async () => {
      const f = pick.files[0]; pick.remove(); if (!f) return;
      if (f.size > 100e6) { toast('This file is too large to be opened here'); return; }
      const bytes = new Uint8Array(await f.arrayBuffer()), got = await Sheets.askCsv(bytes, f.name, true); if (!got) { v.cell.focus(); return; }
      try {
        const { rows, columns } = Sheets.csvRows(bytes, got);
        if (got.here) { v.pasteCells(rows.map((l) => columns.map((p, c) => [p, c]).filter(([p]) => p.type !== 'skip').map(([p, c]) => { const m = Sheets.csvPlanned(l[c] ?? '', p); return { value: m.v, style: m.nf ? { format: m.nf } : {} }; }))); } else {
          const own = Sheets.readFile(await Sheets.readCsv(bytes, f.name, got)); this.on_new([...own.sheets.values()][0], this.free(f.name.replace(/\.\w+$/, '').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 60) || 'Table'));
        }
        toast(`${countOf(rows.length, 'row')} from ${f.name}`, 'Undo', () => v.undo());
      } catch (e) { toast(`${f.name} can’t be read. ${e.message}`); }
    });
    pick.click(); setTimeout(() => { if (!pick.files.length) addEventListener('focus', () => setTimeout(() => { if (!pick.files.length) pick.remove(); }, 1000), { once: true }); }, 0);
  },

  // ---- on a phone in somebody's hand ------------------------------------------------------------------------------------------------------------------------------------------

  // The cells are at the top and everything to touch is below them: the sheets, the line you type in, and a few buttons.
  handy() {
    this.el.classList.add('als-hand');
    if (this.context) this.sums.before(this.context);
  },
  handBar(bar, b) {
    this.fit = () => {};
    const look = b.look = h('button', { class: 'als-tool', 'aria-label': 'How the cells look', title: 'How the cells look', onclick: () => { if (this.view.editing && !this.view.commit()) return; if (this.panelKey === 'look') this.closePanel(); else this.lookPanel(); } }, mark('look'));
    for (const k of ['italic', 'ink', 'left', 'wrap', 'filter', 'column']) b[k].classList.add('als-roomy'); // where there is room for them
    bar.replaceChildren(b.undo, b.redo, b.bold, b.italic, b.ink, b.fill, b.left, b.wrap, b.sum, b.filter, b.column, look, b.add, b.more); b.add.hidden = false;
  },
  /** How the selected cells look. It stays open while you select others. */
  lookPanel() {
    const v = this.view, set = (o) => { v.style(o); this.repanel(); };
    this.panel('look', 'How the cells look', () => {
      const n = v.now(), f = Sheets.FORMAT_LIST.find((x) => x && x[1] === (n.format || null)), back = v.cell.box;
      const press = (id, name, on, act) => h('button', { type: 'button', class: 'als-press', 'data-k': id, 'aria-label': name, title: name, 'aria-pressed': String(!!on), onclick: () => { act(); this.repanel(); } }, mark(id)), row2 = (...l) => h('div', { class: 'als-presses' }, l);
      const line = (id, name, now, act) => h('button', { type: 'button', class: 'als-goes', 'data-k': id, onclick: (e) => act(e.currentTarget) }, h('span', {}, name), now, mark('right2')), dot = (c, none) => (c ? (() => { const s = h('i', { class: 'als-now' }); s.style.background = v.grid.paint(c); return s; })() : h('small', {}, none));
      const steps = (name, less, now, more) => h('div', { class: 'als-goes' }, h('span', {}, name), h('div', { class: 'als-presses' }, h('button', { type: 'button', class: 'als-press', 'data-k': name + '-', 'aria-label': `${name}: less`, onclick: () => { less(); this.repanel(); } }, '−'), now && h('b', {}, now), h('button', { type: 'button', class: 'als-press', 'data-k': name + '+', 'aria-label': `${name}: more`, onclick: () => { more(); this.repanel(); } }, '+')));
      const size = n.size || 10, colour = (key, none) => (el) => ui.popup(el, ui.colours(n[key], none, (c) => set({ [key]: c })), { back });
      return [row2(...[['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline'], ['strike', 'Strike through']].map(([k, t]) => press(k, t, n[k], () => v.toggle(k)))),
        row2(...[['left', 'Left'], ['center', 'Center'], ['right', 'Right']].map(([k, t]) => press(k, t, n.align === k, () => v.style({ align: n.align === k ? null : k })))),
        row2(...[['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']].map(([k, t]) => press(k, t, n.valign === k, () => v.style({ valign: n.valign === k ? null : k }))), press('wrap', 'Wrap text', n.wrap, () => v.toggle('wrap')), press('join', 'Merge cells, or take them apart', v.sheet.mergedAt(v.at.r, v.at.c), () => v.join())),
        steps('Size', () => v.style({ size: Math.max(6, size - 1) }), String(size), () => v.style({ size: Math.min(72, size + 1) })),
        line('ink', 'Text color', dot(n.color, 'Automatic'), colour('color', 'Automatic')), line('fill', 'Fill color', dot(n.fill, 'None'), colour('fill', 'No fill')),
        line('edges', 'Borders', null, (el) => this.edges(el)), line('format', 'Number format', h('small', {}, f ? f[0] : 'Another one'), (el) => this.formats(el)), steps('Decimals', () => v.decimals(-1), null, () => v.decimals(1)),
        line('styles', 'Font and ready looks', h('small', {}, n.font === 'serif' ? 'With serifs' : n.font === 'mono' ? 'Typewriter' : 'Plain'), (el) => this.fonts(el))];
    });
  },
  /** What the Back of a phone closes. True if there was something. Drive has closed small windows by then. */
  back() {
    const v = this.view;
    if (ui.isOpen()) closePopup(); else if (v.editing) { if (!v.commit()) v.cancel(); } else if (this.finding) this.unfind(); else if (!this.side.hidden) this.closePanel(); else return false;
    return true;
  },
  /** A finger on a chart scrolls the cells like everywhere else. A tap selects it, then its corners can be pulled, and holding it picks it up. */
  handChart(el, id, change) {
    const v = this.view, g = v.grid; let from = null, hold = 0, run = 0;
    const redraw = (d) => { const x = this.shapes.get(id); x.drag = d; if (from.k) { el.style.width = d.w + 'px'; el.style.height = d.h + 'px'; el.querySelector('.als-chart-svg')?.remove(); el.prepend(Sheets.chart(v.book, v.sheet.charts.get(id), d.w, d.h, () => {})); } this.place(); };
    el.addEventListener('pointerdown', (e) => {
      cancelAnimationFrame(run); if (e.button || e.target.closest('button') || !e.isPrimary) return; if (v.editing && !v.commit()) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      from = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, t: e.timeStamp, vx: 0, vy: 0, k: document.activeElement === el ? e.target.dataset?.k : null, at: Sheets.chartSpot(v.sheet.charts.get(id)) };
      if (!from.k) hold = setTimeout(() => { from.lift = true; el.focus({ preventScroll: true }); el.classList.add('als-lifted'); }, 420);
    });
    el.addEventListener('pointermove', (e) => {
      if (!from) return;
      const z = g.zoom, dx = (e.clientX - from.x) / z, dy = (e.clientY - from.y) / z, a = { ...from.at }, { k } = from;
      if (!k && !from.lift) {
        if (!from.far && Math.hypot(dx, dy) * z < 8) return;
        clearTimeout(hold); from.far = true; const t = Math.max(1, e.timeStamp - from.t), mx = e.clientX - from.px, my = e.clientY - from.py; from.vx = mx / t; from.vy = my / t; from.px = e.clientX; from.py = e.clientY; from.t = e.timeStamp;
        g.scrollBy(-mx / z, -my / z); return;
      }
      if (from.lift) { a.x = Math.max(0, a.x + dx); a.y = Math.max(0, a.y + dy); } else { if (k.includes('e')) a.w = Math.max(160, a.w + dx); if (k.includes('s')) a.h = Math.max(120, a.h + dy); if (k.includes('w')) { a.w = Math.max(160, a.w - dx); a.x = from.at.x + from.at.w - a.w; } if (k.includes('n')) { a.h = Math.max(120, a.h - dy); a.y = from.at.y + from.at.h - a.h; } }
      redraw({ x: Math.round(a.x), y: Math.round(a.y), w: Math.round(a.w), h: Math.round(a.h) });
    });
    const drop = (e, no) => {
      clearTimeout(hold); el.classList.remove('als-lifted'); if (!from) return;
      const x = this.shapes.get(id), d = x?.drag, { far, vx, vy, k, lift: up, t } = from; from = null; if (x) x.drag = null;
      if (d) { if (no) this.charts(true); else change({ at: d }); return; }
      if (!far) { if (!no && !k && !up) { el.focus({ preventScroll: true }); if (this.panelKey === 'chart' && this.chartNow !== id) this.editChart(id); } return; }
      if (no || ui.still() || e.timeStamp - t > 80) return; // the finger had stopped
      let px = vx * 16, py = vy * 16; const roll = () => { px *= 0.95; py *= 0.95; if (Math.abs(px) + Math.abs(py) < 0.4) return; g.scrollBy(-px / g.zoom, -py / g.zoom); run = requestAnimationFrame(roll); }; roll();
    };
    el.addEventListener('pointerup', (e) => drop(e)); el.addEventListener('pointercancel', (e) => drop(e, true));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  },

  // ---- files to start from -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

  templates() {
    const v = this.view, box = dialog('Start from a template', h('div', { class: 'als-templates' }, Sheets.TEMPLATES.map((t) => h('button', { type: 'button', onclick: () => { box.close(); this.fromTemplate(t); } }, thumb(t), h('strong', {}, t.name), h('span', {}, t.what)))), [button('Close', () => box.close(), 'quiet edge')], v.cell.box);
    box.classList.add('wide');
  },
  /** Puts the sheets of a template into this file. If it is still empty, they take the place of its sheet. */
  fromTemplate(t) {
    const v = this.view, { book } = v, own = Sheets.readFile(t.make()), blank = book.sheets.length === 1 && !v.used()[0] && !v.sheet.charts.size, u = v.undos.length, old = book.sheets[0];
    if (blank) { const steps = [...own.sheets].map(([id, doc]) => ({ t: 'sheet', id, doc })), names = [...(own.names || [])].map(([id, x]) => ({ t: 'name', id, v: x })); v.run([...steps, ...names]); v.go(book.sheet([...own.sheets.keys()][0])); v.run([{ t: 'sheet', id: old.id, doc: null }]); v.together(u); } else for (const s of own.sheets.values()) { if (own.names?.size) { toast('Start this one in an empty file'); return; } this.on_new(s, this.free(s.name)); }
    v.book.all(); v.pick(0, 0); this.on_sheets(); v.work();
  },
  /** What an empty file offers. */
  welcome() {
    const v = this.view, blank = !this.readonly && v.book.sheets.length === 1 && !v.used()[0] && !v.sheet.charts.size && !v.undos.length && !v.editing;
    if (!blank) { if (this.hello) { this.hello.remove(); this.hello = null; } return; }
    if (this.hello) return;
    if (Hand.on) { this.hello = h('div', { class: 'als-hello' }, button('Start from a template', () => this.templates(), 'quiet edge'), button('A text file', () => this.bringIn(), 'quiet edge')); this.foot.before(this.hello); return; } // under the cells, not over them
    this.hello = h('div', { class: 'als-hello' }, h('span', {}, 'Type anywhere, or start with'), Sheets.TEMPLATES.map((t) => button(t.name, () => this.fromTemplate(t), 'quiet edge')), button('A text file', () => this.bringIn(), 'quiet edge'));
    v.grid.el.append(this.hello);
  },
});

/** The first cells of a template, drawn small. */
function thumb(t) {
  const { rows } = Sheets.preview(t.bytes ??= t.make()), el = h('span', { class: 'als-thumb', 'aria-hidden': 'true' });
  el.append(...rows.slice(0, 9).map((l) => h('i', {}, l.slice(0, 5).map((x) => h('b', {}, x)))));
  return el;
}

/** Shows how a text file will be read before it is. Gives { code, mark, columns, here }, or null if nothing is wanted. */
Sheets.askCsv = (bytes, name, here) => new Promise((done) => {
  const o = { code: '', mark: '', columns: [] }, out = h('div', { class: 'als-preview big' }), say = h('p', { class: 'als-hint', role: 'status' }), top = h('div', { class: 'als-form als-inline' }); let ok = null;
  const KINDS = [['', 'Automatic'], ['text', 'Text'], ['number', 'Number, 1,234.5'], ['comma', 'Number, 1.234,5'], ['dmy', 'Day first'], ['mdy', 'Month first'], ['ymd', 'Year first'], ['skip', 'Leave out']], asks = () => ({ ...(o.code && { code: o.code }), ...(o.mark && { mark: o.mark }), columns: o.columns.map((k) => (!k ? undefined : k === 'comma' ? { type: 'number', comma: true } : k === 'number' ? { type: 'number', comma: false } : k.length === 3 ? { type: 'date', order: k, unsure: false } : { type: k })) });
  const small = bytes.length > 3e5 ? bytes.subarray(0, 3e5) : bytes;
  const draw = () => {
    let g; try { g = Sheets.csvRows(small, asks()); } catch (e) { out.replaceChildren(h('p', { class: 'als-wrong' }, e.message)); return; }
    const cols = g.columns.slice(0, 40), unsure = cols.findIndex((p) => p.unsure);
    say.textContent = unsure >= 0 ? `Column ${unsure + 1} has dates that could be read two ways. The ${cols[unsure].order === 'dmy' ? 'day' : 'month'} is taken to be first unless you say otherwise.` : `${small === bytes ? countOf(g.rows.length, 'row') : 'Many rows'} and ${countOf(g.wide, 'column')}. Zeros in front and long numbers stay as they are.`;
    say.classList.toggle('als-wrong', unsure >= 0);
    out.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, cols.map((p, i) => h('th', { class: p.unsure ? 'unsure' : null }, select(`c${i}`, KINDS, o.columns[i] || '', (k) => { o.columns[i] = k; draw(); }, { 'aria-label': `Column ${i + 1}` }))))), h('tbody', {}, g.rows.slice(0, 14).map((l) => h('tr', {}, cols.map((p, i) => { const m = Sheets.csvPlanned(l[i] ?? '', p); return h('td', { class: `${typeof m.v === 'number' ? 'num' : ''}${p.type === 'skip' ? ' off' : ''}` }, typeof m.v === 'number' ? Sheets.show(m.v, m.nf).text : String(m.v ?? '')); }))))));
  };
  top.append(row('Between the cells', select('mark', [['', 'Find it out'], [',', 'Comma'], [';', 'Semicolon'], ['\t', 'Tab'], ['|', 'Upright line'], [' ', 'Space']], '', (k) => { o.mark = k; o.columns = []; draw(); })), row('Letters', select('code', [['', 'Find it out'], ...Object.entries(Sheets.CSV_CODES)], '', (k) => { o.code = k; draw(); })));
  draw();
  const go = (h2) => { ok = { ...asks(), here: h2 }; box.close(); }, box = dialog(name, h('div', {}, top, say, out), [button('Cancel', () => box.close()), here && button('Put it here', () => go(true), 'quiet edge'), button(here ? 'New sheet' : 'Open', () => go(false), 'solid', { autofocus: true })]);
  box.classList.add('wide'); box.addEventListener('close', () => done(ok));
});
Object.assign(Sheets, { STYLES, meantFunction: meant });
})();
