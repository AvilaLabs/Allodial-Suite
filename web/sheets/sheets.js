// The spreadsheet as a program: the buttons, menus, tabs and small windows around the cells, and open(), which is all that Drive needs.
'use strict';

(() => {
const { Sheets } = globalThis;
const { View, isErr, colName, cellName, styleOf, areaName, ui, countOf, wholeRows, wholeCols } = Sheets;
const { mark, popup, menu, dialog, toast, closePopup } = ui;
const MAC = /Mac|iPhone|iPad/.test(navigator.platform), K = (s) => (MAC ? s.replace('Ctrl+', '⌘').replace('Shift+', '⇧').replace('Alt+', '⌥') : s);

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** A key that sorts between two others. */
function middle(a, b) {
  let out = '';
  for (let i = 0; ; i++) {
    const x = i < a.length ? Math.max(0, DIGITS.indexOf(a[i])) : 0, y = b !== null && i < b.length ? DIGITS.indexOf(b[i]) : DIGITS.length;
    if (y - x > 1) return out + DIGITS[(x + y) >> 1];
    out += DIGITS[x];
    if (x < y) b = null;
  }
}
/** Shorter names for the bar. */
const WORDS = { line: 'Small chart', pivot: 'Pivot', list: 'List', scale: 'Colors' };
const FORMATS = [
  ['Automatic', null, ''], ['Text', '@', ''], null,
  ['Number', '#,##0.00', '1,234.50'], ['Whole number', '#,##0', '1,235'], ['Percent', '0.00%', '12.34%'], ['Scientific', '0.00E+00', '1.23E+03'], null,
  ['Dollars', '$#,##0.00', '$1,234.50'], ['Euros', '#,##0.00 [$€-1]', '1,234.50 €'], ['Pounds', '[$£-809]#,##0.00', '£1,234.50'], ['Accounting', '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)', '(1,234.50)'], null,
  ['Date', 'yyyy-mm-dd', '2026-12-28'], ['Long date', 'd mmmm yyyy', '28 December 2026'], ['Short date', 'm/d/yyyy', '12/28/2026'], ['Time', 'h:mm AM/PM', '3:45 PM'], ['Date and time', 'yyyy-mm-dd h:mm', '2026-12-28 15:45'], ['Duration', '[h]:mm:ss', '27:15:00'],
];
const LINES = [['thin', 'Thin'], ['medium', 'Medium'], ['thick', 'Thick'], ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['double', 'Double']];

class Sheet {
  constructor(el, file, options) {
    this.host = el;
    const v = this.view = new View(file, options);
    v.told = (what, x) => this[`on_${what}`]?.(x);
    v.placed = () => this.place(); v.redraw = () => this.charts();
    v.helpKey = (e) => this.helpKey(e);
    this.readonly = !!file.readonly; this.line = 'thin'; this.lineColour = '#000000'; this.shapes = new Map();
    v.live = h('div', { class: 'als-live', role: 'status', 'aria-live': 'polite' });
    this.help = h('div', { class: 'als-help', hidden: true }); this.tip = h('div', { class: 'als-tip', hidden: true });
    this.frame = h('div', { class: 'als-charts' }); v.grid.layer.prepend(this.frame);
    this.name = h('input', { class: 'als-name', 'aria-label': 'Where you are. Type a cell or a name to go there', spellcheck: 'false', autocomplete: 'off' });
    this.name.addEventListener('focus', () => this.name.select());
    this.name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); this.jump(this.name.value.trim()); } if (e.key === 'Escape') { this.on_selection(); v.cell.focus(); } });
    this.name.addEventListener('blur', () => this.on_selection());
    const names = h('button', { class: 'als-tool als-small', 'aria-label': 'Names', title: 'Names', onclick: () => this.names(names) }, mark('down'));
    this.fx = h('button', { class: 'als-fx', title: 'Functions', 'aria-label': 'Functions', onclick: () => this.functions(this.fx) }, 'fx');
    this.yes = h('button', { class: 'als-tool als-small', title: 'Keep', 'aria-label': 'Keep what was typed', hidden: true, onpointerdown: (e) => e.preventDefault(), onclick: () => v.commit() }, mark('check'));
    this.no = h('button', { class: 'als-tool als-small', title: 'Cancel', 'aria-label': 'Leave it as it was', hidden: true, onpointerdown: (e) => e.preventDefault(), onclick: () => v.cancel() }, mark('close'));
    v.bar.el.classList.add('als-bar-field');
    this.formula = h('div', { class: 'als-line' }, h('div', { class: 'als-where' }, this.name, names), this.fx, this.no, this.yes, v.bar.el);
    this.tools = this.readonly ? null : this.toolbar();
    this.tabs = h('div', { class: 'als-tabs', role: 'tablist', 'aria-label': 'Sheets' }); this.sums = h('button', { class: 'als-sums', title: 'What the selected cells come to', onclick: () => this.totals() }); this.zoomer = h('button', { class: 'als-zoom', title: 'Size on the screen', 'aria-label': 'Size on the screen', onclick: () => this.zooming() }, '100%'); this.state = h('button', { class: 'als-state', role: 'status', tabindex: '-1', onclick: () => { if (this.view.book?.circular.size) this.circles(this.state); else if (this.view.adding) { this.view.adding = false; this.on_adding(); } } });
    this.foot = h('div', { class: 'als-foot' }, !this.readonly && h('button', { class: 'als-tool', title: K('New sheet (Shift+F11)'), 'aria-label': 'New sheet', onclick: () => this.on_new() }, mark('add')), h('button', { class: 'als-tool', title: 'All sheets', 'aria-label': 'All sheets', onclick: (e) => menu(e.currentTarget, v.book.sheets.map((s) => [s.name, () => v.go(s), { on: s === v.sheet }]), { up: true, back: v.cell.box }) }, mark('left')), this.tabs, this.state, this.sums, this.zoomer);
    this.side = h('div', { class: 'als-side', role: 'complementary', hidden: true });
    this.el = h('div', { class: `als${this.readonly ? ' als-readonly' : ''}` }, this.tools, this.formula, h('div', { class: 'als-body' }, v.grid.el, this.side), this.foot, this.help, this.tip, v.live);
    if (this.readonly) v.bar.box.readOnly = true;
    v.bar.box.addEventListener('input', () => this.tall()); v.bar.box.addEventListener('focus', () => this.tall()); v.bar.box.addEventListener('blur', () => { this.formula.classList.remove('open'); v.bar.el.style.height = ''; });
    this.el.addEventListener('keydown', (e) => { if (e.target === v.cell.box || e.target === v.bar.box || e.target === this.name || e.target.closest('input, textarea, select')) return; const c = MAC ? e.metaKey : e.ctrlKey; if (c && 'zyfhp/'.includes(e.key.toLowerCase())) { if (v.command(e, c, e.shiftKey, e.altKey, e.key)) { e.preventDefault(); e.stopPropagation(); } } });
    if (Hand.on) this.handy();
    el.replaceChildren(this.el);
  }
  async start() {
    const v = this.view;
    this.state.textContent = 'Opening…';
    let bytes;
    try { bytes = await v.file.read(); v.load(bytes); } catch (e) { this.el.replaceChildren(h('div', { class: 'als-broken' }, h('h2', {}, 'This can’t be opened'), h('p', {}, String(e.message || e)))); this.dead = true; return; }
    this.state.textContent = '';
    v.grid.resize(); this.on_sheets(); this.on_selection(); this.on_unsaved(); this.on_zoom(); this.welcome();
    if (!this.view.options.quiet) v.cell.focus();
  }

  // ---- buttons ----------------------------------------------------------------------------------------------------------------------

  toolbar() {
    const v = this.view, back = v.cell.box, b = this.buttons = {};
    const button = (id, title, act, kids, more = {}) => (b[id] = h('button', { class: 'als-tool', title, 'aria-label': title, ...more, onpointerdown: (e) => { if (v.editing) e.preventDefault(); }, onclick: (e) => { if (v.editing && !v.commit()) return; act(e.currentTarget); } }, kids || mark(id)));
    const quick = (id, title, act, kids) => button(id, title, () => { act(); v.cell.focus(); }, kids), drop = (id, title, act, kids) => button(id, title, act, kids, { 'aria-haspopup': 'true' });
    const group = (...l) => h('div', { class: 'als-group' }, l), colour = (id, title, key, none) => drop(id, title, (el) => popup(el, ui.colours(v.now()[key], none, (c) => { v.style({ [key]: c }); v.cell.focus(); }), { back }));
    const bar = h('div', { class: 'als-tools', role: 'toolbar', 'aria-label': 'Format' },
      group(quick('undo', K('Undo (Ctrl+Z)'), () => v.undo()), quick('redo', K('Redo (Ctrl+Y)'), () => v.redo())),
      group(drop('format', 'Number format', (el) => this.formats(el), [h('span', {}, 'Automatic'), mark('down')]), quick('less', 'Fewer decimals', () => v.decimals(-1)), quick('extra', 'More decimals', () => v.decimals(1))),
      group(drop('size', 'Size and font', (el) => this.fonts(el), [h('span', {}, '10'), mark('down')]), quick('bold', K('Bold (Ctrl+B)'), () => v.toggle('bold')), quick('italic', K('Italic (Ctrl+I)'), () => v.toggle('italic')), quick('strike', K('Strike through (Ctrl+5)'), () => v.toggle('strike')), colour('ink', 'Text color', 'color', 'Automatic'), colour('fill', 'Fill color', 'fill', 'No fill')),
      group(drop('edges', 'Borders', (el) => this.edges(el)), quick('join', 'Merge cells, or take them apart', () => v.join()), drop('left', 'Alignment', (el) => this.alignment(el)), quick('wrap', 'Wrap text', () => v.toggle('wrap'))),
      group(drop('filter', 'Filter and views', (el) => this.filterMenu(el)), button('column', 'Chart', () => this.addChart()), drop('sum', K('Sum and other totals (Alt+=)'), (el) => menu(el, [['Sum', () => v.sum('SUM'), { keys: K('Alt+=') }], ['Average', () => v.sum('AVERAGE')], ['Count', () => v.sum('COUNT')], ['Largest', () => v.sum('MAX')], ['Smallest', () => v.sum('MIN')], null, ['More functions', () => this.functions(el)]], { back })), drop('add', 'Put something in', (el) => this.adds(el)), ...(this.extra = this.adding().filter((x) => x && x[2].icon !== 'column').map(([name, act, o]) => button(`put-${o.icon}`, o.keys ? `${name} (${o.keys})` : name, act, mark(o.icon), { 'data-word': WORDS[o.icon] || name }))), drop('more', 'More', (el) => this.more(el))), this.context = h('div', { class: 'als-group als-context' }));
    b.format.classList.add('als-wide'); b.size.classList.add('als-wide');
    // One button can be reached with Tab, and the arrows go on from there.
    bar.addEventListener('keydown', (e) => { const l = [...bar.querySelectorAll('button:not([hidden])')], i = l.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: l.length - 1 }[e.key]; if (i < 0) return; if (e.key === 'Escape') { v.cell.focus(); return; } if (to !== undefined) { e.preventDefault(); l[(to + l.length) % l.length].focus(); } });
    bar.addEventListener('focusin', (e) => { for (const x of bar.querySelectorAll('button')) x.tabIndex = x === e.target ? 0 : -1; });
    [...bar.querySelectorAll('button')].forEach((x, i) => { x.tabIndex = i ? -1 : 0; }); this.bar = bar;
    if (Hand.on) { this.handBar(bar, b); return bar; }
    this.fit = fitBar(bar, this.extra, b.add);
    return bar;
  }
  formats(el) {
    const v = this.view, now = v.now().format || null;
    menu(el, [...FORMATS.map((f) => f && [f[0], () => v.style({ format: f[1] }), { on: f[1] === now, keys: f[2] }]), null, ['Another one…', () => this.format()]], { back: v.cell.box });
  }
  fonts(el) {
    const v = this.view, now = v.now();
    menu(el, [h('div', { class: 'als-styles' }, Sheets.STYLES.map(([n, o]) => h('button', { type: 'button', onclick: () => { closePopup(); this.dress(o); v.cell.focus(); } }, Sheets.panelParts.sample(o, n)))), null, 'Font', ['Plain', () => v.style({ font: null }), { on: !now.font }], ['With serifs', () => v.style({ font: 'serif' }), { on: now.font === 'serif' }], ['Typewriter', () => v.style({ font: 'mono' }), { on: now.font === 'mono' }], ['Underlined', () => v.toggle('underline'), { on: !!now.underline, keys: K('Ctrl+U') }], 'Size', h('div', { class: 'als-sizes' }, [8, 9, 10, 11, 12, 14, 18, 24, 36].map((n) => h('button', { class: 'quiet', 'aria-pressed': String((now.size || 10) === n), onclick: () => { closePopup(); v.style({ size: n === 10 ? null : n }); } }, String(n))))], { back: v.cell.box });
  }
  alignment(el) {
    const v = this.view, n = v.now();
    menu(el, [['Left', () => v.style({ align: 'left' }), { on: n.align === 'left', icon: 'left' }], ['Center', () => v.style({ align: 'center' }), { on: n.align === 'center', icon: 'center' }], ['Right', () => v.style({ align: 'right' }), { on: n.align === 'right', icon: 'right' }], ['Automatic', () => v.style({ align: null }), { on: !n.align }], null, ['Top', () => v.style({ valign: 'top' }), { on: n.valign === 'top', icon: 'top' }], ['Middle', () => v.style({ valign: 'middle' }), { on: n.valign === 'middle', icon: 'middle' }], ['Bottom', () => v.style({ valign: null }), { on: !n.valign, icon: 'bottom' }], null, ['Indent more', () => v.style({ indent: Math.min(15, (n.indent || 0) + 1) })], ['Indent less', () => v.style({ indent: n.indent > 1 ? n.indent - 1 : null }), { off: !n.indent }], null, 'Turned', ['Straight', () => v.style({ rotate: null }), { on: !n.rotate }], ['Slanted up', () => v.style({ rotate: 45 }), { on: n.rotate === 45 }], ['Slanted down', () => v.style({ rotate: -45 }), { on: n.rotate === -45 }], ['Straight up', () => v.style({ rotate: 90 }), { on: n.rotate === 90 }], ['Straight down', () => v.style({ rotate: -90 }), { on: n.rotate === -90 }]], { back: v.cell.box });
  }
  edges(el) {
    const v = this.view, go = (which) => () => { closePopup(); v.borders(which, `${this.line} ${this.lineColour}`); v.cell.focus(); };
    const pic = (d) => { const s = h('span', { class: 'icon' }); s.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3.5 3.5h13v13h-13zM10 3.5v13M3.5 10h13" fill="none" stroke="currentColor" stroke-dasharray="1 2" opacity=".5"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`; return s; }; // only ever our own drawings
    const l = [['all', 'All', 'M3.5 3.5h13v13h-13zM10 3.5v13M3.5 10h13'], ['outer', 'Around', 'M3.5 3.5h13v13h-13z'], ['inner', 'Inside', 'M10 3.5v13M3.5 10h13'], ['rows', 'Between rows', 'M3.5 10h13'], ['cols', 'Between columns', 'M10 3.5v13'], ['top', 'Top', 'M3.5 3.5h13'], ['bottom', 'Bottom', 'M3.5 16.5h13'], ['left', 'Left', 'M3.5 3.5v13'], ['right', 'Right', 'M16.5 3.5v13'], ['none', 'None', '']];
    const kind = h('select', { 'aria-label': 'Kind of line' }, LINES.map(([k, t]) => h('option', { value: k, selected: k === this.line }, t))), ink = h('input', { type: 'color', value: this.lineColour, 'aria-label': 'Color of the line' });
    kind.addEventListener('change', () => { this.line = kind.value; }); ink.addEventListener('change', () => { this.lineColour = ink.value.toLowerCase(); });
    popup(el, h('div', { class: 'als-edges' }, h('div', { class: 'als-edge-grid' }, l.map(([k, t, d]) => h('button', { class: 'als-tool', title: t, 'aria-label': t, onclick: go(k) }, pic(d)))), h('div', { class: 'als-edge-line' }, kind, ink)), { back: v.cell.box });
  }
  /** What can be put in. The bar shows as much of it as there is room for, and the plus has all. */
  adding() {
    const one = (type, more) => () => { const id = this.newCheck({ type, ...more }); if (id && type !== 'box') this.checks(id); };
    return [['Chart', () => this.addChart(), { icon: 'column' }], ['Small chart in a cell', () => this.sparkline(), { icon: 'line' }], ['Pivot table', () => this.newPivot(), { icon: 'pivot' }], ['Table', () => this.on_table(), { icon: 'table', keys: K('Ctrl+T') }], null, ['Tick boxes', one('box'), { icon: 'box' }], ['List to choose from', one('list', { items: ['Open', 'In progress', 'Done'] }), { icon: 'list' }], ['Colors by rule', () => this.rules(), { icon: 'scale' }], null, ['Comment', () => this.on_talk(), { icon: 'talk', keys: K('Ctrl+Alt+M') }], ['Note', () => this.on_note(), { icon: 'note', keys: K('Shift+F2') }]];
  }
  adds(el) { menu(el, this.adding(), { back: this.view.cell.box, right: true }); }
  more(el) {
    const v = this.view, s = v.sheet, { r, c } = v.at, kept = v.book.kept.length, talks = s.things.talks.size;
    menu(el, [['Everything you can do', () => this.on_palette(), { keys: K('Ctrl+/'), icon: 'search' }], ['Find and replace', () => this.on_find(), { keys: K('Ctrl+F') }], ['Names', () => this.nameList()], Hand.on && ['Filter', () => this.on_filters(), { icon: 'filter' }], [talks ? `Comments (${talks})` : 'Comments', () => this.talkPanel()], kept ? [`Left over from merging (${kept})`, () => this.kept()] : false, null,
      'Data', ['Sort by columns…', () => this.sorting()], ['Split text into columns…', () => this.splitting()], ['Take out duplicates…', () => this.duplicates()], ['What may be typed', () => this.checks()], ['Guarded cells', () => this.guards()], ['Bring in a text file…', () => this.bringIn()], null,
      'Sheet', s.frozen[0] || s.frozen[1] ? ['Don’t freeze anything', () => v.freeze(0, 0), { icon: 'freeze' }] : false, ['Freeze the first row', () => v.freeze(1, s.frozen[1]), { on: s.frozen[0] === 1 && !s.frozen[1] }], ['Freeze the first column', () => v.freeze(s.frozen[0], 1), { on: s.frozen[1] === 1 && !s.frozen[0] }], r || c ? [`Freeze up to ${cellName(Math.max(0, r - 1), Math.max(0, c - 1))}`, () => v.freeze(r, c)] : false,
      [s.more.plain ? 'Show the grid' : 'Hide the grid', () => v.run([{ t: 'prop', s: s.id, what: 'plain', v: s.more.plain ? null : true }])], [v.grid.breaksOn ? 'Hide the page breaks' : 'Show the page breaks', () => this.showBreaks(!v.grid.breaksOn)], null, ['Print or save as PDF…', () => this.on_print(), { keys: K('Ctrl+P'), icon: 'print' }], ['Start from a template…', () => this.templates()], Hand.on ? ['Size on the screen', () => this.zooming()] : ['Keys', () => this.keys()]], { back: v.cell.box, right: true });
  }
  /** Buttons that only matter for the cells that are selected. */
  contextual() {
    const v = this.view, s = v.sheet, { r, c } = v.at, l = [], x = s.cell(r, c), src = x?.from || x, t = Sheets.tableAt(s, r, c), k = Sheets.checkAt(s, r, c), w = this.context; if (!w) return;
    if (x && (isErr(x.val) || src.f?.wrong || src.f?.mistake)) l.push(['wrong', 'What is wrong?', () => this.explain()]);
    const texts = src?.f && !isErr(src.val) ? v.passed(src) : [];
    if (texts.length) l.push(['texts', texts.length === 1 ? '1 text is left out' : `${texts.length.toLocaleString('en-US')} texts are left out`, () => this.numbersMenu(w.querySelector('.als-texts'), texts)]); else if (Sheets.numberLike(x) && v.sumsOver(x).length) l.push(['texts', 'A text, so sums leave it out', () => this.numbersMenu(w.querySelector('.als-texts'), [[s, r, c]])]);
    if (this.pivotAt(r, c)) l.push(['pivot', 'Pivot table', () => this.pivotPanel()]); else if (t) l.push(['table', t[1].name || 'Table', () => this.tablePanel()]);
    if (k?.type === 'list') l.push(['list', 'List', () => { const id = [...s.things.checks].find(([, y]) => y === k)?.[0]; this.checks(id); }]);
    if (s.things.talks.size && Sheets.talks(s).some(([, , p, q]) => p === r && q === c)) l.push(['talk', 'Comment', () => this.on_talk()]);
    if (Hand.on && x?.n) l.push(['note', 'Note', () => this.on_note()]);
    const key = l.map((y) => y[0] + y[1]).join(); if (w.key === key) { w.acts = l; return; } w.key = key; w.acts = l;
    w.replaceChildren(...l.map(([id, text], i) => h('button', { class: `als-tool als-pill${id === 'wrong' ? ' als-wrong' : id === 'texts' ? ' als-texts' : ''}`, tabindex: '-1', onclick: () => { if (v.editing && !v.commit()) return; w.acts[i][2](); } }, id === 'wrong' || id === 'texts' ? null : mark(id), h('span', {}, text))));
    this.fit();
    if (l.length && !ui.still()) w.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
  }
  /** What can be done about texts such as 007 that a sum leaves out. */
  numbersMenu(near, l) {
    const v = this.view, [s, r, c] = l[0];
    menu(near, [[l.length === 1 ? 'Make it a number' : 'Make them numbers', () => this.numbers(l)], l.length > 1 || s !== v.sheet || r !== v.at.r || c !== v.at.c ? ['Go to the first one', () => { v.go(s); v.pick(r, c); }] : false], { back: v.cell.box });
  }
  keys() {
    const l = [['Everything you can do', 'Ctrl+/'], ['Edit a cell', 'F2'], ['A new line in a cell', 'Alt+Enter'], ['Fill all selected cells', 'Ctrl+Enter'], ['Dollar signs in a reference', 'F4'], ['To the edge of the data', 'Ctrl+arrow'], ['Select more', 'Shift+arrow'], ['Go to a cell', 'Ctrl+G'], ['Add to the selection', 'Shift+F8'], ['Select a column', 'Ctrl+Space'], ['Select a row', 'Shift+Space'], ['Select all', 'Ctrl+A'], ['Fill down', 'Ctrl+D'], ['Fill to the right', 'Ctrl+R'], ['Fill like the examples', 'Ctrl+E'], ['Same as above', "Ctrl+'"], ['Paste values only', 'Ctrl+Shift+V'], ['Open a list or filter', 'Alt+↓'], ['Today', 'Ctrl+;'], ['Now', 'Ctrl+Shift+;'], ['Sum', 'Alt+='], ['Insert cells', 'Ctrl++'], ['Delete cells', 'Ctrl+-'], ['Hide rows', 'Ctrl+9'], ['Group rows', 'Alt+Shift+→'], ['Next sheet', 'Ctrl+PageDown'], ['Find', 'Ctrl+F'], ['Replace', 'Ctrl+H'], ['Number format', 'Ctrl+1'], ['Percent', 'Ctrl+Shift+5'], ['Dollars', 'Ctrl+Shift+4'], ['Date', 'Ctrl+Shift+3'], ['Border around', 'Ctrl+Shift+7'], ['Table', 'Ctrl+T'], ['Filter', 'Ctrl+Shift+L'], ['Chart', 'Alt+F1'], ['Comment', 'Ctrl+Alt+M'], ['Note', 'Shift+F2'], ['Where this comes from', 'Ctrl+['], ['What uses this', 'Ctrl+]'], ['Work it out again', 'F9'], ['Print', 'Ctrl+P']];
    const box = dialog('Keys', h('dl', { class: 'als-keys' }, l.map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, h('kbd', {}, K(b)))))), [h('button', { class: 'quiet edge', onclick: () => box.close() }, 'Close')], this.view.cell.box);
  }
  on_busy() { this.on_unsaved(); }
  on_adding() { this.on_unsaved(); }
  on_filling() { /* the grid shows what it will be */ }
  on_unsaved() { const v = this.view; const round = !v.busy && !v.failed && v.book?.circular.size; this.state.textContent = v.busy ? 'Working it out…' : v.failed ? 'Not saved' : round ? 'Going in circles' : v.adding === 'more' ? 'Clicks add to the selection' : v.adding ? 'Clicks stretch the selection' : ''; this.state.classList.toggle('als-wrong', !!v.failed || !!round); this.state.classList.toggle('press', !!round || !!v.adding); if (this.buttons) { this.buttons.undo.disabled = !v.undos.length; this.buttons.redo.disabled = !v.redos.length; } }
  on_saved() { this.on_unsaved(); }
  on_failed(e) { this.on_unsaved(); const why = String(e?.message || '').replace(/[.\s]+$/, ''); toast(`This couldn’t be saved${why && `. ${why[0].toUpperCase()}${why.slice(1)}`}. It is tried again soon.`); }
  on_cells() { this.on_selection(); this.charts(); this.on_unsaved(); if (this.finding) this.look(false); this.view.grid.breaksAt = null; this.welcome(); if (this.filled && this.filled.at.u !== this.view.undos.length) { this.filled.remove(); this.filled = null; } if (this.view.sheet?.viewing && !this.strip) this.viewBar(); this.panelSoon(); }
  /** The open panel follows what is selected and what changes, as soon as there is time for it. */
  panelSoon() { if (this.side.hidden) return; clearTimeout(this.paneling); this.paneling = setTimeout(() => this.repanel(), 60); }

  // ---- what is selected ---------------------------------------------------------------------------------------------------------------------

  on_selection() {
    const v = this.view;
    if (!v.book) return;
    if (document.activeElement !== this.name) { const a = v.range, m = v.whole(v.at.r, v.at.c), n = areaName(a), id = [...v.book.names.values()].find((x) => { const p = x.f?.parts.length === 1 && x.f.parts[0].k ? x.f.parts[0] : null, q = p && Sheets.resolve(p, 0, 0); return q && (p.s || v.book.sheets[0].id) === v.sheet.id && q.r1 === a.r1 && q.r2 === a.r2 && q.c1 === a.c1 && q.c2 === a.c2; }); this.name.value = id ? id.name : v.drag && (a.r1 !== a.r2 || a.c1 !== a.c2) && !wholeRows(a) && !wholeCols(a) ? `${a.r2 - a.r1 + 1} × ${a.c2 - a.c1 + 1}` : areaName(m) === n ? cellName(m.r1, m.c1) : n; }
    if (!v.editing) { const x = v.sheet.cell(v.at.r, v.at.c), src = x?.from; v.bar.set(src ? v.book.formulaText(src) : v.editable(v.at.r, v.at.c), null); v.bar.el.classList.toggle('als-ghost', !!src); }
    if (this.buttons) {
      const n = v.now(), b = this.buttons, f = FORMATS.find((x) => x && x[1] === (n.format || null));
      b.format.firstChild.textContent = f ? f[0] : Sheets.isDate(n.format) ? 'Date' : /%/.test(n.format) ? 'Percent' : /[$€£¥]/.test(n.format) ? 'Money' : 'Number'; b.size.firstChild.textContent = String(n.size || 10);
      for (const k of ['bold', 'italic', 'strike', 'wrap']) b[k].setAttribute('aria-pressed', String(!!n[k]));
      b.join.setAttribute('aria-pressed', String(!!v.sheet.mergedAt(v.at.r, v.at.c))); b.filter.setAttribute('aria-pressed', String(!!v.sheet.filter));
      const i = n.align === 'center' ? 'center' : n.align === 'right' ? 'right' : 'left';
      if (b.left.now !== i) { b.left.now = i; b.left.replaceChildren(mark(i)); }
      for (const [k, key] of [['ink', 'color'], ['fill', 'fill']]) { const t = b[k].querySelector('.als-tint'); t.style.color = n[key] ? v.grid.paint(n[key]) : ''; t.style.stroke = k === 'ink' ? (n[key] ? v.grid.paint(n[key]) : 'currentColor') : ''; }
      b.undo.disabled = !v.undos.length; b.redo.disabled = !v.redos.length;
    }
    if (!this.readonly) this.contextual();
    const k = !this.readonly && !v.editing && Sheets.checkAt(v.sheet, v.at.r, v.at.c); v.opens = k && (k.type === 'list' || k.type === 'date') ? true : null;
    if (this.panelKey && this.panelKey !== 'chart') this.panelSoon();
    clearTimeout(this.summing); this.summing = setTimeout(() => this.total(), 60);
  }
  total() {
    const v = this.view, s = v.sheet;
    let n = 0, all = 0, texts = 0, sum = 0, lo = Infinity, hi = -Infinity, form = null, err = false;
    const seen = v.ranges.length > 1 ? new Set() : null;
    for (const a of v.ranges) for (let r = s.next(a.r1); r <= a.r2; r = s.next(r + 1)) {
      const l = s.rows[r]?.cells;
      if (!l || (s.R.filtered.size && s.hidden(r) === 2)) continue;
      for (let c = a.c1; c <= Math.min(a.c2, l.length - 1); c++) { const x = l[c]; if (!x || x.val === null) continue; if (seen) { if (seen.has(x)) continue; seen.add(x); } all++; if (typeof x.val === 'number') { n++; sum += x.val; if (x.val < lo) lo = x.val; if (x.val > hi) hi = x.val; form ??= styleOf(x.s).format || ''; } else if (isErr(x.val)) err = true; else if (texts < 10000 && Sheets.numberLike(x)) texts++; }
    }
    this.sumsAre = { n, all, sum, lo, hi, form, err };
    const show = (x) => this.shownSum(x), out = [];
    if (n > 1) { out.push(['Average', show(sum / n)], ['Count', all.toLocaleString('en-US')], ['Sum', show(sum)]); } else if (all > 1) out.push(['Count', all.toLocaleString('en-US')]);
    if (texts && n) out.push(['Texts left out', texts.toLocaleString('en-US')]);
    this.sums.replaceChildren(...out.map(([k, x]) => h('span', {}, k + ' ', h('strong', {}, x))));
    this.sums.hidden = !out.length;
  }
  shownSum(x) { const f = this.sumsAre.form; x = Sheets.fifteen(x); return (f && f !== '@' && !(Sheets.isDate(f) && !/^\[/.test(f)) ? Sheets.show(x, f).text.trim() : Sheets.show(x, Math.abs(x) >= 1e15 || (x && Math.abs(x) < 1e-4) ? 'General' : '#,##0.######').text.replace(/\.$/, '')); }
  totals() {
    const t = this.sumsAre, v = this.view, l = [['Sum', t.sum], ['Average', t.sum / t.n], ['Smallest', t.lo], ['Largest', t.hi]].filter(() => t.n);
    popup(this.sums, h('div', { class: 'als-totals' }, l.map(([k, x]) => h('div', {}, h('span', {}, k), h('strong', {}, this.shownSum(x)))), h('div', {}, h('span', {}, 'Filled cells'), h('strong', {}, t.all.toLocaleString('en-US'))), h('div', {}, h('span', {}, 'Numbers'), h('strong', {}, t.n.toLocaleString('en-US')))), { up: true, right: true, back: v.cell.box, focus: false });
  }
  /** Goes to what is in the box at the left, or gives the selected cells that name. */
  jump(text) {
    const v = this.view;
    if (!text) { v.cell.focus(); return; }
    const f = Sheets.parse(text, 0, 0, v.book.sheetId), p = !f.wrong && f.parts.length === 1 && f.parts[0].k && f.parts[0].k !== 'gone' ? f.parts[0] : null, named = v.book.names.get(text.toLowerCase());
    const go = (x, own) => { const q = Sheets.resolve(x, 0, 0), s = v.book.sheet(x.s || own); if (!q || !s) return; v.go(s); v.choose(q); v.grid.see(q.r1, q.c1); };
    if (p) go(p, v.sheet.id); else if (named?.f?.parts.length === 1 && named.f.parts[0].k) go(named.f.parts[0], v.book.sheets[0].id); else if (named) this.nameList(); else if (this.readonly) toast('There is nothing with that name'); else this.define(text, areaName(v.range));
    v.cell.focus();
  }
  define(name, where, old) {
    const v = this.view, { book } = v, low = name.toLowerCase();
    if (!/^[A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]{0,254}$/.test(name) || /^[A-Za-z]{1,3}\d+$/.test(name) || /^r\d*c?\d*$|^c\d*$|^true$|^false$/i.test(name)) { toast('A name begins with a letter, has no spaces, and doesn’t look like a cell'); return false; }
    if (low !== old && book.names.has(low)) { toast('There is a name like that already'); return false; }
    const f = book.parse(where.replace(/^=/, ''), v.sheet, 0, 0);
    if (f.wrong) { toast(f.wrong); return false; }
    // A name means the same cells everywhere, so its references are fixed and say which sheet they are on.
    const g = Sheets.mapRefs(f, (x) => { const q = Sheets.resolve(x, 0, 0); return q ? { ...x, s: x.s || v.sheet.id, r1: q.r1, R1: true, c1: q.c1, C1: true, ...(x.k !== 'cell' && { r2: q.r2, R2: true, c2: q.c2, C2: true }) } : x; }, book.formulas);
    return v.run([...(old && old !== low ? [{ t: 'name', id: old, v: null }] : []), { t: 'name', id: low, v: [name, Sheets.encode(g, book.sheets[0].id, 0, 0, book.places)] }]);
  }
  names(near) {
    const v = this.view, l = [...v.book.names.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
    menu(near, [...l.slice(0, 40).map((n) => [n.name, () => this.jump(n.name)]), null, this.readonly ? false : ['Name these cells', () => { this.name.value = ''; this.name.focus(); }], ['All names', () => this.nameList()]], { back: v.cell.box });
  }
  nameList() {
    const v = this.view, { book } = v, list = h('div', { class: 'als-names' }), say = (n) => Sheets.textOf(n.f, 0, 0, book.sheetName);
    const draw = () => {
      list.replaceChildren(...[...book.names].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([id, n]) => { const a = h('input', { value: n.name, 'aria-label': 'Name', disabled: this.readonly }), b = h('input', { value: say(n), 'aria-label': `What ${n.name} means`, disabled: this.readonly, spellcheck: 'false' }), keep = () => { if (a.value.trim() === n.name && b.value === say(n)) return; if (!this.define(a.value.trim(), b.value, id)) { a.value = n.name; b.value = say(n); } draw(); }; a.addEventListener('change', keep); b.addEventListener('change', keep); return h('div', {}, a, b, !this.readonly && h('button', { class: 'als-tool', 'aria-label': `Delete ${n.name}`, title: 'Delete', onclick: () => { v.run([{ t: 'name', id, v: null }]); draw(); } }, mark('drop'))); }));
      if (!book.names.size) list.append(h('p', { class: 'als-hint' }, 'There are no names yet. Select some cells and type a name into the box at the top left, and then you can use it in formulas.'));
    };
    draw();
    const box = dialog('Names', list, [h('button', { class: 'quiet edge', onclick: () => box.close() }, 'Close')], v.cell.box);
  }
  /** Values that both sides had changed and that have no cell to stay with. */
  kept() {
    const v = this.view, list = h('div', { class: 'als-kept' }), draw = () => { list.replaceChildren(h('p', { class: 'als-hint' }, 'Two people changed these at the same time. One of the two is in use, and this is the other.'), ...v.book.kept.map((k) => h('div', {}, h('span', {}, k[0]), h('strong', {}, k[1]), !this.readonly && h('button', { class: 'quiet', onclick: () => { v.run([{ t: 'kept', v: v.book.kept.filter((x) => x !== k) }]); if (v.book.kept.length) draw(); else box.close(); } }, 'Done with it')))); };
    draw();
    const box = dialog('Left over from merging', list, [h('button', { class: 'quiet edge', onclick: () => box.close() }, 'Close')], v.cell.box);
  }

  // ---- while a formula is typed ------------------------------------------------------------------------------------------------------------------

  on_editing() {
    const v = this.view, on = !!v.editing;
    this.el.classList.toggle('als-editing', on); this.yes.hidden = this.no.hidden = !on;
    if (!on) { this.help.hidden = true; this.list = null; }
    this.hint(null);
  }
  tall() { const b = this.view.bar, open = document.activeElement === b.box; this.formula.classList.toggle('open', open); b.el.style.height = ''; if (open) b.el.style.height = Math.min(140, Math.max(Hand.on ? 44 : 32, b.box.scrollHeight + 2)) + 'px'; }
  on_help() {
    const v = this.view, e = v.editing, box = this.help;
    this.el.classList.toggle('als-ref', e?.text[0] === '=');
    if (!e) { box.hidden = true; this.list = null; return; }
    if (e.warned && e.warned === e.text) { this.list = null; box.replaceChildren(h('p', { class: 'als-wrong' }, e.wrong), h('p', { class: 'als-hint' }, e.fixed ? Hand.on ? 'Type something else, or touch the cross to leave the cell as it was.' : 'Type something else, or press Escape to leave the cell as it was.' : e.text[0] === '=' && e.wrong !== undefined ? 'Press Enter again to keep it as it is.' : 'Make it shorter.')); this.float(); return; }
    const a = e.point && !e.point.typed ? { ...Sheets.around(e.text, e.point.from), word: '' } : Sheets.around(e.text, e.field.box.selectionStart);
    if (!a) { box.hidden = true; this.list = null; return; }
    const found = Sheets.complete(a.word, [...v.book.names.values()].map((n) => n.name));
    if (found.length && !(found.length === 1 && !found[0][2] && found[0][0].toLowerCase() === a.word.toLowerCase())) {
      const same = this.list?.word === a.word; this.list = { word: a.word, found, at: same ? this.list.at : 0 };
      box.replaceChildren(h('div', { class: 'als-found', role: 'listbox' }, found.map(([n, what], i) => h('button', { role: 'option', tabindex: '-1', 'aria-selected': String(i === this.list.at), onpointerdown: (x) => { x.preventDefault(); this.take(i); } }, h('strong', {}, n), h('span', {}, what)))));
      this.float(); return;
    }
    this.list = null;
    const top = a.stack.filter((x) => x.name && x.name !== '{').at(-1), f = top && Sheets.wordsHelp(top.name);
    if (!f) { box.hidden = true; return; }
    const on = Sheets.whichWord(f.words, top.arg);
    box.replaceChildren(h('p', { class: 'als-words' }, `${top.name}(`, f.words.flatMap((w, i) => [i ? ', ' : '', h('span', { class: i === on ? 'on' : null }, w)]), ')'), h('p', { class: 'als-hint' }, f.what));
    this.float();
  }
  /** Puts the help below the box that is being typed in. */
  float() {
    const v = this.view, box = this.help, r = (v.editing?.field === v.bar ? v.bar.el : v.cell.el).getBoundingClientRect(), o = this.el.getBoundingClientRect();
    box.hidden = false;
    const w = box.offsetWidth, t = box.offsetHeight, over = r.bottom + 4 + t > o.bottom - 8 && r.top - t - 4 > o.top;
    box.style.left = Math.max(8, Math.min(r.left - o.left, o.width - w - 8)) + 'px'; box.style.top = (over ? r.top - o.top - t - 4 : r.bottom - o.top + 4) + 'px';
  }
  take(i) {
    const v = this.view, e = v.editing, [name, , fun] = this.list.found[i], k = e.field.box.selectionStart, from = k - this.list.word.length, none = fun && Sheets.wordsHelp(name).words.length === 0;
    this.list = null;
    v.splice(from, k, fun ? name + (none ? '()' : '(') : name);
  }
  helpKey(e) {
    if (!this.list || e.ctrlKey || e.metaKey || e.altKey) return false;
    const n = this.list.found.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { this.list.at = (this.list.at + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; this.on_help(); return true; }
    if (e.key === 'Tab' || (e.key === 'Enter' && !this.view.book.names.has(this.list.word.toLowerCase()))) { this.take(this.list.at); return true; }
    if (e.key === 'Escape') { this.list = null; this.help.hidden = true; return true; }
    return false;
  }
  /** Every function, to look through. */
  functions(near) {
    const v = this.view, all = [...Sheets.FUNCTIONS].filter(([, f]) => !f.alias).map(([k, f]) => [k, f.what]).concat(Object.entries(Sheets.SPECIAL_WORDS).map(([k, l]) => [k, l[1]])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const list = h('div', { class: 'als-found als-long' }), find = h('input', { type: 'search', placeholder: `Look through ${all.length} functions`, 'aria-label': 'Look for a function', autofocus: true });
    const draw = () => { const q = find.value.trim().toLowerCase(), l = q ? all.filter(([k, w]) => k.toLowerCase().includes(q) || w.toLowerCase().includes(q)).sort((a, b) => b[0].toLowerCase().startsWith(q) - a[0].toLowerCase().startsWith(q)) : all; list.replaceChildren(...l.map(([k, w]) => h('button', { onclick: () => { closePopup(true); if (this.readonly) return; if (v.editing) { const b = v.editing.field.box; v.splice(b.selectionStart, b.selectionEnd, `${k}(`); } else { v.begin({ mode: 'type', text: `=${k}(` }); } } }, h('strong', {}, k), h('span', {}, w)))); if (!l.length) list.append(h('p', { class: 'als-hint' }, 'There is no such function here')); };
    find.addEventListener('input', draw); find.addEventListener('keydown', (e) => { if (e.key === 'Enter') list.querySelector('button')?.click(); if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('button')?.focus(); } });
    draw();
    popup(near, h('div', { class: 'als-functions' }, find, list), { back: v.cell.box });
  }

  // ---- boxes over the cells ---------------------------------------------------------------------------------------------------------------------------

  /** Called with every drawing: the open cell and the charts are where the cells are. */
  place() {
    const v = this.view, g = v.grid, e = v.editing, el = v.cell.el;
    const here = !e || e.sheet === v.sheet, a = v.whole(e ? e.r : v.at.r, e ? e.c : v.at.c), b = here ? g.box(a) : { x: -999, y: -999, w: 10, h: 10 };
    el.classList.toggle('open', !!e && here);
    if (e && here) {
      const l = g.look(e.sheet.styleId(e.r, e.c)), text = e.text, most = Math.max(120, g.w - Math.max(b.x, g.headW) - 12), font = l.font, tw = Math.max(...text.split('\n').slice(0, 50).map((t) => g.width(t.slice(0, 2000), font))) + 16;
      const w = Math.min(Math.max(b.w + 1, tw + 6), Math.max(most, b.w + 1)), style = el.style, key = [font, l.line].join();
      if (el.key !== key) { el.key = key; style.font = font; style.lineHeight = l.line + 'px'; }
      style.left = b.x - 2 + 'px'; style.top = b.y - 2 + 'px'; style.width = w + 3 + 'px'; style.minHeight = b.h + 3 + 'px';
      style.background = l.fill || ''; style.color = l.color || ''; style.textAlign = l.s.align || 'left';
      v.cell.box.style.height = '0'; const high = Math.min(Math.max(b.h + 1, v.cell.box.scrollHeight), Math.max(60, g.h - Math.max(b.y, g.headH) - 10)); v.cell.box.style.height = high + 'px';
      if (!this.help.hidden) this.float();
    } else { const x = Math.max(g.headW, Math.min(g.w - 4, b.x)), y = Math.max(g.headH, Math.min(g.h - 20, b.y)); el.key = null; Object.assign(el.style, { left: x + 'px', top: y + 'px', width: '2px', minHeight: '16px', font: '', lineHeight: '', background: '', color: '' }); v.cell.box.style.height = '16px'; }
    const [hw, s] = [g.headW, v.sheet];
    Object.assign(this.frame.style, { left: hw + 'px', top: g.headH + 'px', width: g.w - hw + 'px', height: g.h - g.headH + 'px' });
    for (const [id, x] of this.shapes) { const c = s.charts.get(id); if (!c) continue; const at = x.drag || spot(c); x.el.style.transform = `translate(${at.x - g.x}px, ${at.y - g.y}px)`; }
    const f = this.filled; if (f) { const show = f.at.s === s, q = show && g.box({ r1: f.at.r, c1: f.at.c, r2: f.at.r, c2: f.at.c }); f.hidden = !show; if (q) f.style.transform = `translate(${Math.min(g.w - 34, q.x + q.w + 5)}px, ${Math.min(g.h - 34, q.y + q.h + 5)}px)`; }
  }
  on_sheets() {
    const v = this.view;
    if (v.editing && v.editing.sheet !== v.sheet && v.editing.field !== v.bar) { const k = v.cell.box.selectionStart; v.editing.field = v.bar; v.bar.focus(); v.bar.caret(k); }
    if (v.editing) v.fields(v.editing.text);
    this.tabs.replaceChildren(...v.book.sheets.map((s) => this.tab(s)));
    this.tabs.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.charts(true); this.viewBar(); this.panelSoon();
    if (this.finding) this.look(false);
  }
  tab(s) {
    const v = this.view, t = h('button', { class: 'als-tab', role: 'tab', 'aria-selected': String(s === v.sheet), tabindex: s === v.sheet ? '0' : '-1' }, h('span', {}, s.name));
    if (s.more.tab) t.style.setProperty('--tab', v.grid.paint(s.more.tab));
    const open = () => { if (this.readonly) return; const i = h('input', { value: s.name, 'aria-label': 'Name of the sheet', maxlength: '100', spellcheck: 'false' }); let over = false; const end = (keep) => { if (over) return; over = true; if (keep) this.rename(s, i.value.trim()); this.on_sheets(); v.cell.focus(); }; i.style.width = Math.max(60, t.offsetWidth - 16) + 'px'; i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }); i.addEventListener('blur', () => end(true)); t.replaceChildren(i); i.focus(); i.select(); };
    let x0 = null, moved = false;
    t.addEventListener('pointerdown', (e) => { if (e.target.tagName === 'INPUT' || e.button) return; if (v.editing && v.editing.text[0] === '=') { e.preventDefault(); } if (e.pointerType === 'mouse' && !this.readonly) { x0 = e.clientX; moved = false; } });
    t.addEventListener('pointermove', (e) => { if (x0 === null || (!moved && Math.abs(e.clientX - x0) < 6)) return; if (!moved) { moved = true; t.setPointerCapture(e.pointerId); t.classList.add('carried'); } t.style.transform = `translateX(${e.clientX - x0}px)`; });
    const drop = (e) => { if (x0 === null) return; const d = moved; x0 = null; t.classList.remove('carried'); t.style.transform = ''; if (!d) return; const l = [...this.tabs.children].filter((q) => q !== t), i = l.findIndex((q) => { const r = q.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; }); this.moveTab(s, i < 0 ? l.length : i); };
    t.addEventListener('pointerup', drop); t.addEventListener('pointercancel', () => { x0 = null; t.style.transform = ''; });
    t.addEventListener('click', (e) => { if (moved) { moved = false; return; } if (e.target.tagName === 'INPUT') return; if (v.editing && !(v.points() && v.editing.text[0] === '=') && !v.commit()) return; if (Hand.on && s === v.sheet && !v.editing) { t.asks(e); return; } v.go(s); if (!v.editing) v.cell.focus(); });
    t.addEventListener('dblclick', (e) => { if (e.target.tagName !== 'INPUT') open(); });
    t.addEventListener('keydown', (e) => { if (e.target.tagName === 'INPUT') return; const l = [...this.tabs.children], i = l.indexOf(t); if (e.key === 'ArrowRight') l[i + 1]?.focus(); if (e.key === 'ArrowLeft') l[i - 1]?.focus(); if (e.key === 'F2') { e.preventDefault(); open(); } });
    t.addEventListener('contextmenu', (e) => { e.preventDefault(); t.asks(e); });
    t.asks = (e) => {
      if (this.readonly) return;
      const l = v.book.sheets, i = l.indexOf(s);
      menu({ x: e.clientX, y: e.clientY }, [['Rename', open], ['Duplicate', () => this.twin(s)], ['Color', () => popup(t, ui.colours(s.more.tab, 'No color', (c) => { v.run([{ t: 'prop', s: s.id, what: 'tab', v: c }]); this.on_sheets(); }), { up: true, back: v.cell.box })], null, ['Move to the left', () => this.moveTab(s, i - 1), { off: !i }], ['Move to the right', () => this.moveTab(s, i + 1), { off: i === l.length - 1 }], null, ['Delete', () => this.dropTab(s), { off: l.length === 1 }]], { up: true, back: v.cell.box });
    };
    return t;
  }
  free(name) { const { book } = this.view; let n = name; for (let i = 2; book.sheetNamed(n); i++) n = `${name.slice(0, 90)} ${i}`; return n; }
  rename(s, name) { const v = this.view; if (!name || name === s.name) return; const o = v.book.sheetNamed(name); if (o && o !== s) { toast('There is a sheet with that name already'); return; } v.run([{ t: 'prop', s: s.id, what: 'name', v: name }]); }
  on_new(doc, name) {
    const v = this.view, l = v.book.sheets, i = l.indexOf(v.sheet);
    if (this.readonly) return;
    let n = l.length + 1; while (!name && v.book.sheetNamed(`Sheet ${n}`)) n++;
    const id = Sheets.tag(), key = middle(l[i].order, l[i + 1] && l[i + 1].order > l[i].order ? l[i + 1].order : null);
    v.run([{ t: 'sheet', id, doc: { ...(doc || Sheets.emptySheet()), name: name || `Sheet ${n}`, order: key } }], { after: () => v.go(v.book.sheet(id)) });
    this.on_sheets(); v.cell.focus();
  }
  twin(s) { const v = this.view; v.go(s); this.on_new(Sheets.readFile(v.book.save()).sheets.get(s.id), this.free(`${s.name} copy`)); }
  moveTab(s, to) {
    const v = this.view, l = v.book.sheets.filter((x) => x !== s);
    to = Math.max(0, Math.min(l.length, to));
    if (v.book.sheets.indexOf(s) === to) return;
    const a = l[to - 1]?.order ?? '', b = l[to]?.order ?? null;
    if (b !== null && !(a < b)) { const steps = [...l.slice(0, to), s, ...l.slice(to)].map((x, i) => ({ t: 'prop', s: x.id, what: 'order', v: 'V' + String(i + 1).padStart(4, '0') + 'V' })); v.run(steps); } else v.run([{ t: 'prop', s: s.id, what: 'order', v: middle(a, b) }]);
    this.on_sheets();
  }
  dropTab(s) { const v = this.view, i = v.book.sheets.indexOf(s); if (v.sheet === s) v.go(v.book.sheets[i + 1] || v.book.sheets[i - 1]); v.run([{ t: 'sheet', id: s.id, doc: null }]); this.on_sheets(); toast(`${s.name} is deleted`, 'Undo', () => v.undo()); }

  // ---- the menu on cells, notes and what lies under the mouse ------------------------------------------------------------------------------------------------

  on_menu({ x, y, what }) {
    const v = this.view, a = v.range, back = v.cell.box, ro = this.readonly, cut = (k) => () => { v.cell.focus(); if (!document.execCommand(k)) toast(Hand.on ? 'That didn’t work here' : `Press ${K(k === 'copy' ? 'Ctrl+C' : 'Ctrl+X')} for this`); };
    const seen = v.lines('rows'), rows = seen.length, cols = v.lines('cols').length, many = (n, one) => (n === 1 ? one : `${n.toLocaleString('en-US')} ${one}s`), l = [];
    if (!ro) l.push(['Cut', cut('cut'), { keys: K('Ctrl+X') }]);
    l.push(['Copy', cut('copy'), { keys: K('Ctrl+C') }]);
    if (!ro) {
      l.push(['Paste', () => v.pasteMenu(), { keys: K('Ctrl+V') }], ['Paste values only', () => v.pasteMenu({ values: true }), { keys: K('Ctrl+Shift+V') }], v.clip?.live && !v.clip.cut ? ['Paste looks only', () => v.pasteMenu({ looks: true })] : false, null);
      const bad = v.sheet.cell(v.at.r, v.at.c), src = bad?.from || bad; if (bad && (isErr(bad.val) || src.f?.wrong || src.f?.mistake)) l.push(['What is wrong here?', () => this.explain()], null);
      if (what === 'cols' || what === 'rows') {
        const col = what === 'cols', n = col ? cols : rows, w = col ? 'column' : 'row', s = v.sheet;
        l.push([`Insert ${many(n, w)} ${col ? 'to the left' : 'above'}`, () => v.insert(what)], [`Insert ${many(n, w)} ${col ? 'to the right' : 'below'}`, () => v.insert(what, true)], [`Delete ${col ? (n === 1 ? `column ${colName(a.c1)}` : `${n} columns`) : n === 1 ? `row ${seen[0] + 1}` : `${n.toLocaleString('en-US')} rows`}`, () => v.remove(what)], ['Clear', () => v.clear()], null, [`Hide ${n === 1 ? 'it' : 'them'}`, () => v.hide(what, true)], (col ? s.C.hidden : s.R.hidden).size ? ['Show what is hidden here', () => v.hide(what, false)] : false, [col ? 'As wide as needed' : 'As high as needed', () => v.fit(what, col ? a.c1 : a.r1)], [col ? 'Width…' : 'Height…', () => this.measure(what)], null, [n === 1 ? 'Group' : 'Group them', () => v.group(what, 1)], v.lines(what).some((p) => (col ? s.C : s.R).level.get((col ? s.C : s.R).id(p))) ? ['Take out of the group', () => v.group(what, -1)] : false, null);
        if (col) l.push(['Sort A to Z', () => v.sort(v.sortable(a.c1), [{ c: a.c1 }])], ['Sort Z to A', () => v.sort(v.sortable(a.c1), [{ c: a.c1, down: true }])]);
        l.push([`Freeze up to ${col ? `column ${colName(a.c2)}` : `row ${a.r2 + 1}`}`, () => (col ? v.freeze(s.frozen[0], a.c2 + 1) : v.freeze(a.r2 + 1, s.frozen[1])), { off: col ? a.c2 >= 30 : a.r2 >= 100 }]);
      } else {
        l.push([`Insert ${many(rows, 'row')} above`, () => v.insert('rows')], [`Insert ${many(cols, 'column')} to the left`, () => v.insert('cols')], [`Delete ${many(rows, 'row')}`, () => v.remove('rows')], [`Delete ${many(cols, 'column')}`, () => v.remove('cols')], ['Insert cells…', () => this.on_shift(true), { keys: K('Ctrl++') }], ['Delete cells…', () => this.on_shift(false), { keys: K('Ctrl+-') }], null, ['Sort A to Z', () => v.sort(v.sortable(v.at.c), [{ c: v.at.c }])], ['Sort Z to A', () => v.sort(v.sortable(v.at.c), [{ c: v.at.c, down: true }])], a.r1 !== a.r2 || a.c1 !== a.c2 ? ['Sort by more columns…', () => this.sorting()] : false, null, ['Comment', () => this.on_talk(), { keys: K('Ctrl+Alt+M') }], [v.sheet.cell(v.at.r, v.at.c)?.n ? 'Change the note' : 'Add a note', () => this.on_note()], ['Colors by rule', () => this.rules()], ['What may be typed', () => this.checks()], v.sheet.cell(v.at.r, v.at.c)?.x ? ['See what else was typed here', () => this.clash(v.at.r, v.at.c)] : false, Sheets.numberLike(v.sheet.cell(v.at.r, v.at.c)) ? ['Turn into a number', () => this.numbering()] : false, ['Clear', () => v.clear()], ['Clear all looks', () => v.plain()]);
      }
    }
    menu({ x, y }, l, { back });
  }
  measure(what) {
    const v = this.view, cols = what === 'cols', A = cols ? v.sheet.C : v.sheet.R, p = cols ? v.range.c1 : v.range.r1, input = h('input', { type: 'number', min: '8', max: '1500', value: String(A.sizeAt(p) || A.usual), autofocus: true, 'aria-label': 'Pixels' });
    const keep = () => { const n = Math.round(+input.value); box.close(); if (n >= 8 && n <= 1500) v.resize(what, p, n); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); keep(); } });
    const box = dialog(cols ? 'Width in pixels' : 'Height in pixels', h('div', { class: 'als-form' }, input), [h('button', { class: 'quiet', onclick: () => box.close() }, 'Cancel'), h('button', { class: 'solid', onclick: keep }, 'Set')], v.cell.box);
    input.select();
  }
  sorting() {
    const v = this.view, a = v.sortable(v.at.c), whole = a.asked ? { ...a, r1: a.r1 - (a.head ? 1 : 0) } : v.trimmed(v.range), head = a.asked ? !!a.head : v.heading(whole);
    const title = h('input', { type: 'checkbox', checked: head }), rows = h('div', { class: 'als-sorts' });
    const cols = () => Array.from({ length: Math.min(200, a.c2 - a.c1 + 1) }, (_, i) => [a.c1 + i, (title.checked && Sheets.shownText(v.sheet, whole.r1, a.c1 + i)) || `Column ${colName(a.c1 + i)}`]);
    const add = () => rows.append(h('div', {}, h('select', { 'aria-label': 'Sort by' }, cols().map(([c, t]) => h('option', { value: String(c) }, t))), h('select', { 'aria-label': 'Order' }, h('option', { value: '' }, 'A to Z'), h('option', { value: '1' }, 'Z to A')), h('button', { class: 'als-tool', 'aria-label': 'Leave this out', onclick: (e) => { if (rows.children.length > 1) e.currentTarget.parentElement.remove(); } }, mark('close'))));
    add();
    title.addEventListener('change', () => { for (const s of rows.querySelectorAll('select:first-child')) { const was = s.value; s.replaceChildren(...cols().map(([c, t]) => h('option', { value: String(c) }, t))); s.value = was; } });
    const box = dialog('Sort', h('div', { class: 'als-form' }, h('label', { class: 'als-check' }, title, 'The first row has headings'), rows, h('button', { class: 'quiet', onclick: add }, 'Then by another column')), [h('button', { class: 'quiet', onclick: () => box.close() }, 'Cancel'), h('button', { class: 'solid', onclick: () => { const keys = [...rows.children].map((d) => { const [x, y] = d.querySelectorAll('select'); return { c: +x.value, down: !!y.value }; }); box.close(); v.sort(title.checked ? { ...whole, r1: whole.r1 + 1 } : whole, keys); } }, 'Sort')], v.cell.box);
  }
  under(r, c) { const g = this.view.grid, b = g.box(this.view.whole(r, c)), o = g.el.getBoundingClientRect(); const z = g.zoom; return { x: o.left + b.x * z, y: o.top + b.y * z, w: b.w * z, h: b.h * z }; }
  on_note() {
    const v = this.view, s = v.sheet, { r, c } = v.at, x = s.cell(r, c), area2 = h('textarea', { rows: '4', 'aria-label': 'Note', placeholder: 'A note for this cell', autofocus: true, readonly: this.readonly });
    area2.value = x?.n || '';
    const rid = s.R.id(r), cid = s.C.id(c), keep = () => { const n = area2.value.trim(), i = s.R.pos(rid), k = s.C.pos(cid); if (this.readonly || i < 0 || k < 0 || !v.book.byId.has(s.id)) return; const y = s.cell(i, k); if (n === (y?.n || '')) return; const e = y && !y.empty ? v.book.pack(y) : null, l = Sheets.openCell(e); v.run([{ t: 'cell', s: s.id, r: rid, c: cid, e: Sheets.pack(l[0], l[1] || '', n, l[3]), ...(y?.f && { f: y.f }) }]); };
    v.grid.see(r, c);
    popup(this.under(r, c), h('div', { class: 'als-note' }, area2), { back: v.cell.box, shut: keep });
    area2.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closePopup(); } });
  }
  on_clash({ r1, c1 }) { this.clash(r1, c1); }
  /** The other values of a cell that two people changed at the same time. */
  clash(r, c) {
    const v = this.view, s = v.sheet, x = s.cell(r, c), set = (e, f) => { closePopup(); v.run([{ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e, ...(f && { f }) }]); };
    const say = (o) => { if (typeof o === 'string' && o[0] === '=' && o[1] !== '#') return Sheets.textOf(Sheets.decode(o, s.id, r, c, v.book.places).f, r, c, v.book.sheetName); return typeof o === 'string' ? o.replace(/^'/, '') : typeof o === 'number' ? Sheets.show(o, styleOf(x.s).format).text : String(o).toUpperCase(); };
    const now = v.book.value(x), rest = (o) => { const l = [now, ...x.x].filter((q) => q !== o && q !== null); return l.length ? l : null; };
    popup(this.under(r, c), h('div', { class: 'als-clash' }, h('p', {}, 'Two people typed into this cell at the same time. This was typed too.'), x.x.map((o) => h('div', {}, h('strong', {}, say(o)), !this.readonly && h('button', { class: 'quiet edge', onclick: () => set(Sheets.pack(o, x.s, x.n, rest(o))) }, 'Use it'))), !this.readonly && h('button', { class: 'quiet', onclick: () => set(Sheets.pack(now, x.s, x.n), x.f) }, 'Keep it as it is')), { back: v.cell.box, focus: false });
  }
  on_hover(p) {
    const v = this.view; clearTimeout(this.waiting);
    if (!p || v.drag || ui.isOpen()) { this.hint(null); return; }
    const t = v.grid.hit(...p), m = t.what === 'cell' ? v.whole(t.r, t.c) : null, s = v.sheet, x = m && s.cell(m.r1, m.c1), src = x?.from || x, talks = m && s.things.talks.size ? Sheets.talks(s).filter(([, y, r, c]) => r === m.r1 && c === m.c1 && !y.done) : [];
    const check = x && x.val !== null && s.things.checks.size ? Sheets.checkAt(s, m.r1, m.c1) : null, why = check && Sheets.checked(v.book, s, check, m.r1, m.c1, x.val), key = m && (talks.length || why || (x && (x.n || x.x || isErr(x.val) || src.f?.wrong || src.f?.mistake))) ? `${m.r1},${m.c1}` : null;
    if (key === this.hinted) return;
    this.hint(null);
    if (key) this.waiting = setTimeout(() => {
      const say = src?.f?.wrong || src?.f?.mistake || (isErr(x?.val) ? x.val.say : ''), help = say && !this.readonly ? this.mends(m.r1, m.c1)[0]?.[0] : null;
      this.hint(key, this.under(m.r1, m.c1), [say && h('p', {}, isErr(x.val) && h('strong', {}, `${x.val.code} `), say), help && h('p', { class: 'als-hint' }, `${help}? Right click for this.`), why && h('p', {}, check.say || why), ...talks.slice(0, 3).map(([, y]) => h('div', { class: 'als-said' }, h('p', {}, h('strong', {}, y.by || 'Someone'), h('small', {}, this.ago(y.when))), h('p', { class: 'als-pre' }, y.text), Sheets.replies(y).length > 0 && h('p', { class: 'als-hint' }, countOf(Sheets.replies(y).length, 'reply', 'replies')))), x?.n && h('p', { class: 'als-pre' }, x.n), x?.x && h('p', {}, `Somebody else typed ${x.x.length === 1 ? 'something' : 'other things'} here at the same time. Click the red corner to see it.`)]);
    }, 350);
  }
  hint(key, at, what) {
    this.hinted = key || null; this.tip.hidden = !key;
    if (!key) { this.tip.replaceChildren(); return; }
    this.tip.replaceChildren(...what.filter(Boolean));
    const o = this.el.getBoundingClientRect(), w = this.tip.offsetWidth, t = this.tip.offsetHeight, right = at.x + at.w + 6 - o.left;
    this.tip.style.left = (right + w > o.width - 6 ? Math.max(6, at.x - o.left - w - 6) : right) + 'px'; this.tip.style.top = Math.max(6, Math.min(at.y - o.top, o.height - t - 6)) + 'px';
  }

  // ---- filters ----------------------------------------------------------------------------------------------------------------------------------------------------------

  toggleFilter() {
    const v = this.view, s = v.sheet;
    if (s.filter) { v.run([{ t: 'prop', s: s.id, what: 'filter', v: null }]); return; }
    let a = v.trimmed(v.range);
    if (a.r1 === a.r2 && a.c1 === a.c2) a = v.region(a.r1, a.c1);
    if (a.r1 === a.r2) { toast('Select a table with a row of headings first'); return; }
    if (s.merged.some((m) => m.r1 !== m.r2 && m.r1 <= a.r2 && m.r2 >= a.r1 && m.c1 <= a.c2 && m.c2 >= a.c1)) { toast('Take the merged cells apart first'); return; }
    v.run([{ t: 'prop', s: s.id, what: 'filter', v: { range: v.book.rangeOut(s, { sheet: s, ...a }), columns: {} } }]);
  }
  on_filter({ x, y, c, f }) {
    const v = this.view, s = v.sheet; f ||= s.filter && { kind: 'filter', ...s.filter }; if (!f) return;
    const id = String(s.C.id(c)), now = f.columns.get(s.C.id(c)), { range } = f, seen = new Map(), o = v.grid.el.getBoundingClientRect();
    const others = [...f.columns].filter(([k]) => String(k) !== id).map(([k, q]) => [s.C.pos(k), Sheets.filterTest(q)]).filter(([p]) => p >= 0);
    for (let i = s.next(range.r1 + 1); i <= range.r2; i = s.next(i + 1)) { if (!others.every(([p, ok]) => ok(v.book.read(s, i, p), s, i, p))) continue; const t = Sheets.shownText(s, i, c), k = t.toLowerCase(), z = seen.get(k); if (z) z.n++; else seen.set(k, { t, n: 1, v: v.book.read(s, i, c) }); }
    const kind = (q) => (q === null ? 3 : typeof q === 'number' ? 0 : 1), list = [...seen].sort(([, p], [, q]) => kind(p.v) - kind(q.v) || (typeof p.v === 'number' ? p.v - q.v : p.t.localeCompare(q.t))), hidden = new Set((now?.hide || []).map((t) => t.toLowerCase()));
    const set = (x2) => { const cols = Object.fromEntries([...f.columns].map(([k, q]) => [String(k), q])); if (x2) cols[id] = x2; else delete cols[id]; closePopup(); if (f.kind === 'filter') v.run([{ t: 'prop', s: s.id, what: 'filter', v: { range: v.book.rangeOut(s, range), columns: cols } }]); else v.setThing(f.kind, f.id, { columns: Object.keys(cols).length ? cols : null }); v.cell.focus(); };
    const box = h('div', { class: 'als-values' }), find = h('input', { type: 'search', placeholder: 'Look for a value', 'aria-label': 'Look for a value' });
    const draw = () => { const q = find.value.trim().toLowerCase(), l = q ? list.filter(([k]) => k.includes(q)) : list, all = h('input', { type: 'checkbox', checked: l.every(([k]) => !hidden.has(k)) }); all.indeterminate = !all.checked && l.some(([k]) => !hidden.has(k)); all.addEventListener('change', () => { for (const [k] of l) if (all.checked) hidden.delete(k); else hidden.add(k); draw(); }); box.replaceChildren(h('label', {}, all, q ? 'All of these' : 'All'), ...l.slice(0, 400).map(([k, z]) => { const i = h('input', { type: 'checkbox', checked: !hidden.has(k) }); i.addEventListener('change', () => { if (i.checked) hidden.delete(k); else hidden.add(k); all.checked = l.every(([w]) => !hidden.has(w)); all.indeterminate = !all.checked && l.some(([w]) => !hidden.has(w)); }); return h('label', {}, i, h('span', {}, z.t || '(empty)'), h('small', {}, z.n > 1 ? String(z.n) : '')); }), l.length > 400 && h('p', { class: 'als-hint' }, `and ${(l.length - 400).toLocaleString('en-US')} more. Type to find them.`) || ''); };
    find.addEventListener('input', draw); draw();
    const W = { '': 'No rule', '=': 'is', '<>': 'isn’t', '>': 'is more than', '>=': 'is at least', '<': 'is less than', '<=': 'is at most', '*': 'contains', '!*': 'doesn’t contain', '^': 'begins with' }, first = now?.when?.[0] || '', m = /^(<>|>=|<=|=|>|<)?([^]*)$/.exec(first), starry = /^(<>)?\*([^]*)\*$/.exec(first), begins = /^([^*]+)\*$/.exec(first);
    const op = h('select', { 'aria-label': 'Rule' }, Object.entries(W).map(([k, t]) => h('option', { value: k, selected: k === (starry ? (starry[1] ? '!*' : '*') : begins && !m[1] ? '^' : first ? m[1] || '=' : '') }, t))), val = h('input', { value: starry ? starry[2] : begins && !m[1] ? begins[1] : m[2] || '', 'aria-label': 'Value of the rule', placeholder: 'Value' });
    const plainStar = (t) => t.replace(/[~*?]/g, '~$&'), keep = () => { const k = op.value, t = val.value.trim(); if (k && (t || k === '=' || k === '<>')) { set({ when: [k === '*' ? `*${plainStar(t)}*` : k === '!*' ? `<>*${plainStar(t)}*` : k === '^' ? `${plainStar(t)}*` : k + t] }); return; } const hide = list.filter(([q]) => hidden.has(q)).map(([, z]) => z.t); set(hide.length ? { hide } : null); };
    val.addEventListener('keydown', (e) => { if (e.key === 'Enter') keep(); }); find.addEventListener('keydown', (e) => { if (e.key === 'Enter') keep(); });
    const sort = (down) => () => { closePopup(); v.sort({ r1: range.r1 + 1, r2: range.r2, c1: range.c1, c2: range.c2 }, [{ c, down }]); }, ro = this.readonly;
    const z = v.grid.zoom; popup({ x: o.left + x * z, y: o.top + y * z, w: 18 * z, h: 18 * z }, h('div', { class: 'als-filter' }, !ro && h('div', { class: 'als-pair' }, h('button', { class: 'quiet edge', onclick: sort(false) }, 'A to Z'), h('button', { class: 'quiet edge', onclick: sort(true) }, 'Z to A')), h('div', { class: 'als-rule' }, op, val), find, box, !ro && h('div', { class: 'actions end' }, now && h('button', { class: 'quiet', onclick: () => set(null) }, 'Show all'), h('button', { class: 'solid', onclick: keep }, 'Filter'))), { back: v.cell.box, focus: false });
  }

  // ---- find and replace -----------------------------------------------------------------------------------------------------------------------------------------------------

  on_replace() { this.on_find(true); }
  on_find(replace = false) {
    const v = this.view;
    if (this.finding) { if (replace) this.finding.more.hidden = false; this.finding.what.select(); this.finding.what.focus(); return; }
    const what = h('input', { type: 'search', placeholder: 'Find', 'aria-label': 'Find' }), by = h('input', { placeholder: 'Replace with', 'aria-label': 'Replace with' }), n = h('span', { class: 'als-count', role: 'status' });
    const box2 = (t) => { const i = h('input', { type: 'checkbox' }); i.addEventListener('change', () => this.look(true)); return [i, h('label', { class: 'als-check' }, i, t)]; }, [cased, l1] = box2('Same capitals'), [entire, l2] = box2('Whole cell'), [inside, l3] = box2('In formulas'), [every, l4] = box2('All sheets'), [pattern, l5] = box2('Pattern'); l5.title = 'Regular expression: . is any letter, \\d a digit, * as many as there are, ( ) a part that is $1 in the replacement';
    const more = h('div', { class: 'als-replace', hidden: !replace }, h('div', { class: 'als-row' }, by, h('button', { class: 'quiet edge', onclick: () => this.replace(false) }, 'Replace'), h('button', { class: 'quiet edge', onclick: () => this.replace(true) }, 'All')));
    const box = h('div', { class: 'als-find', role: 'search' }, h('div', { class: 'als-row' }, what, n, h('button', { class: 'als-tool', 'aria-label': 'The one before', title: 'The one before', onclick: () => this.next(-1) }, mark('up')), h('button', { class: 'als-tool', 'aria-label': 'Next', title: 'Next', onclick: () => this.next(1) }, mark('down')), h('button', { class: 'als-tool', 'aria-label': 'Close', title: 'Close', onclick: () => this.unfind() }, mark('close'))), more, h('div', { class: 'als-row als-options' }, l1, l2, l3, l4, l5, !this.readonly && h('button', { class: 'quiet', hidden: replace, onclick: (e) => { more.hidden = false; e.currentTarget.hidden = true; by.focus(); } }, 'Replace')));
    this.finding = { box, what, by, n, more, cased, entire, inside, every, pattern, hits: [], at: -1 };
    box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') this.unfind(); if (e.key === 'Enter' && e.target === what) this.next(e.shiftKey ? -1 : 1); if (e.key === 'Enter' && e.target === by) this.replace(false); });
    what.addEventListener('input', () => { clearTimeout(this.typing); this.typing = setTimeout(() => this.look(true), 120); });
    if (Hand.on) this.el.prepend(box); else v.grid.el.append(box);
    if (!ui.still()) box.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: ui.EASE });
    what.focus();
  }
  unfind() { const v = this.view; this.finding?.box.remove(); this.finding = null; v.hits = null; v.grid.ask(); v.cell.focus(); }
  look(go) {
    const v = this.view, f = this.finding, q = f.what.value;
    f.hits = []; f.bad = null;
    let re = null; if (q && f.pattern.checked) try { re = Sheets.regex(f.entire.checked ? `^(?:${q})$` : q, !f.cased.checked); } catch (e) { f.bad = String(e.message || 'This isn’t a pattern'); }
    if (q && !f.bad) {
      const fix = (t) => (f.cased.checked ? t : t.toLowerCase()), w = fix(q), fits = re ? (t) => re.test(t) : (t) => { t = fix(t); return f.entire.checked ? t === w : t.includes(w); };
      for (const s of f.every.checked ? v.book.sheets : [v.sheet]) s.each((x) => { if (f.hits.length >= 100000 || (x.val === null && !x.f)) return; const t = f.inside.checked ? (x.f ? v.book.formulaText(x) : typeof x.v === 'number' ? Sheets.plain(x.v) : Sheets.shownText(s, x.r, x.c)) : Sheets.shownText(s, x.r, x.c); if (fits(t)) f.hits.push({ s, r1: x.r, c1: x.c, r2: x.r, c2: x.c }); });
    }
    const rows = new Map(); for (const x of f.hits) if (x.s === v.sheet) { if (rows.has(x.r1)) rows.get(x.r1).push(x); else rows.set(x.r1, [x]); }
    v.hits = { near: (l) => l.flatMap((r) => rows.get(r.p) || []) };
    f.at = -1;
    if (go && f.hits.length) { const i = f.hits.findIndex((x) => x.s === v.sheet && (x.r1 > v.at.r || (x.r1 === v.at.r && x.c1 >= v.at.c))); f.at = (i < 0 ? 0 : i) - 1; this.next(1); return; }
    this.counted(); v.grid.ask();
  }
  counted() { const f = this.finding, n = f.hits.length; f.n.textContent = !f.what.value ? '' : f.bad ? f.bad : n ? `${f.at >= 0 ? f.at + 1 : '–'} of ${n.toLocaleString('en-US')}` : 'Nothing'; }
  next(d) {
    const v = this.view, f = this.finding, n = f.hits.length;
    if (!n) { this.counted(); return; }
    f.at = f.at < 0 ? (d > 0 ? 0 : n - 1) : (f.at + d + n) % n;
    const x = f.hits[f.at], { at } = f;
    if (x.s !== v.sheet) { v.go(x.s); this.finding.at = f.hits.indexOf(x) >= 0 ? f.hits.indexOf(x) : at; }
    v.pick(x.r1, x.c1); this.counted();
  }
  replace(all) {
    const v = this.view, f = this.finding, q = f.what.value;
    if (!q || !f.hits.length) return;
    if (!all && f.at < 0) { this.next(1); return; }
    let own = null; if (f.pattern.checked) try { own = Sheets.regex(f.entire.checked ? `^(?:${q})$` : q, !f.cased.checked); own.replace('', f.by.value); } catch (e) { toast(String(e.message)); return; }
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), f.cased.checked ? 'g' : 'gi'), steps = [], by = f.by.value, veiled = new Set(); let left = 0;
    for (const x of all ? f.hits : [f.hits[f.at]]) {
      const c = x.s.cell(x.r1, x.c1);
      if (x.s.hidden(x.r1) === 2) { veiled.add(`${x.s.id}!${x.r1}`); continue; }
      if (!c || c.from || (c.f && !f.inside.checked)) { left++; continue; }
      const was = c.f ? v.book.formulaText(c) : typeof c.v === 'string' ? c.v : Sheets.editable(c.v, styleOf(c.s).format), now = own ? own.replace(was, by) : was.replace(re, () => by), t = now === was ? null : typeof c.v === 'string' && !c.f && typeof Sheets.readTyped(now).v !== 'string' && /^['=]|^$/.test(now) ? { e: Sheets.pack(now === '' ? null : Sheets.packedValue(now), c.s, c.n) } : v.entry(x.s, x.r1, x.c1, now);
      if (!t || t.wrong) { left++; continue; }
      steps.push({ t: 'cell', s: x.s.id, r: x.s.R.id(x.r1), c: x.s.C.id(x.c1), e: t.e, ...(t.f && { f: t.f }) });
    }
    v.run(steps);
    if (all || !steps.length) toast(steps.length ? `${countOf(steps.length, 'cell')} changed${left ? `, and ${left} left alone` : ''}${v.leftOut(veiled.size)}` : veiled.size ? 'Nothing was changed, because a filter hides it' : f.inside.checked ? 'Nothing could be changed' : 'This comes from a formula. Tick In formulas to change those.');
    if (!all && steps.length) { const k = f.at; this.look(false); f.at = k - 1; this.next(1); }
  }

  // ---- charts ------------------------------------------------------------------------------------------------------------------------------------------------------------------------

  addChart() {
    const v = this.view, s = v.sheet;
    let a = v.trimmed(v.range);
    if (a.r1 === a.r2 && a.c1 === a.c2) a = v.region(a.r1, a.c1);
    if ((a.r1 === a.r2 && a.c1 === a.c2) || !Sheets.chartData(v.book, { range: { sheet: s, ...a } }).series.length) { toast('Select some cells with numbers first'); return; }
    const g = v.grid, [fy, fx] = g.frozen(), right = s.C.start(a.c2) + s.C.sizeAt(a.c2) + 24, room = g.w - g.headW, w = Math.min(480, Math.max(240, room - 24)), hh = Hand.on ? 240 : 300, x = Hand.on ? g.x + 12 : right + w <= g.x + room ? right : Math.max(g.x + fx + 12, g.x + room - w - 24), y = Hand.on ? s.R.start(a.r2) + s.R.sizeAt(a.r2) + 16 : Math.max(g.y + fy + 12, Math.min(s.R.start(a.r1), g.y + Math.max(0, g.h - g.headH - hh - 24))); // on a phone there is only room below the numbers
    const d = Sheets.chartData(v.book, { range: { sheet: s, ...a } }), dates = d.labelsAt && Sheets.isDate(styleOf(s.styleId(d.labelsAt.r1, d.labelsAt.c1)).format), id = Sheets.tag();
    v.run([{ t: 'prop', s: s.id, what: 'chart', id, v: { type: dates || d.labels.length > 30 ? 'line' : 'column', range: v.book.rangeOut(s, { sheet: s, ...a }), title: d.series.length === 1 && d.series[0].head ? d.series[0].name.slice(0, 200) : '', at: { x: Math.round(x), y: Math.round(y), w, h: hh } } }]);
    this.charts(true); this.shapes.get(id)?.el.focus({ preventScroll: true });
    if (Hand.on && y + hh + 12 > g.y + g.h - g.headH) g.scrollTo(g.x, y + hh + 12 - g.h + g.headH);
  }
  /** Draws the charts of this sheet anew, soon. */
  charts(now) {
    clearTimeout(this.drawing);
    if (!now) { this.drawing = setTimeout(() => this.charts(true), 40); return; }
    const v = this.view, s = v.sheet;
    if (!s) return;
    for (const [id, x] of this.shapes) if (x.sheet !== s.id || !s.charts.has(id)) { x.el.remove(); this.shapes.delete(id); }
    for (const [id, c] of s.charts) { let x = this.shapes.get(id); if (!x) { x = { sheet: s.id, el: this.shape(id) }; this.shapes.set(id, x); this.frame.append(x.el); } if (x.drag) continue; const at = spot(c); x.el.style.width = at.w + 'px'; x.el.style.height = at.h + 'px'; x.el.querySelector('.als-chart-svg')?.remove(); x.el.prepend(Sheets.chart(v.book, c, at.w, at.h, (e, title, rows) => this.point(e, title, rows))); }
    if (this.panelKey === 'chart') this.panelSoon();
    this.place();
  }
  point(e, title, rows) {
    if (!e) { this.hint(null); return; }
    const o = this.el.getBoundingClientRect();
    this.tip.replaceChildren(h('p', {}, h('strong', {}, title)), ...rows.map(([colour, name, x]) => { const dot = h('i'); dot.style.background = colour; return h('p', { class: 'als-key' }, dot, rows.length > 1 || name ? `${name} ` : '', h('span', {}, x || 'nothing')); }));
    this.tip.hidden = false; this.hinted = 'chart';
    const w = this.tip.offsetWidth, x = e.clientX - o.left + 14; this.tip.style.left = (x + w > o.width - 6 ? e.clientX - o.left - w - 10 : x) + 'px'; this.tip.style.top = Math.min(o.height - this.tip.offsetHeight - 6, e.clientY - o.top + 14) + 'px';
  }
  shape(id) {
    const v = this.view, ro = this.readonly, change = (o) => { const s = v.sheet, c = s.charts.get(id); if (c) v.run([{ t: 'prop', s: s.id, what: 'chart', id, v: { ...v.book.writeChart(s, c), ...o } }]); this.charts(true); };
    const el = h('div', { class: 'als-chart', tabindex: '0', role: 'group', 'aria-label': 'Chart' });
    if (ro) return el;
    const edit = () => this.editChart(id), more = h('button', { class: 'als-tool als-chart-more', 'aria-label': 'Change this chart', title: 'Change this chart', onclick: edit }, mark('more'));
    if (Hand.on) { el.append(more, ...['nw', 'ne', 'sw', 'se'].map((k) => h('i', { class: `als-grip ${k}`, 'data-k': k }))); this.handChart(el, id, change); return el; }
    el.append(more, ...['nw', 'ne', 'sw', 'se'].map((k) => h('i', { class: `als-grip ${k}`, 'data-k': k })));
    el.addEventListener('dblclick', edit);
    el.addEventListener('keydown', (e) => {
      const D = { ArrowUp: [0, -8], ArrowDown: [0, 8], ArrowLeft: [-8, 0], ArrowRight: [8, 0] }[e.key];
      if (e.target !== el) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); v.run([{ t: 'prop', s: v.sheet.id, what: 'chart', id, v: null }]); this.charts(true); v.cell.focus(); } else if (e.key === 'Escape') v.cell.focus(); else if (e.key === 'Enter') { e.preventDefault(); edit(); } else if (D) { e.preventDefault(); const a = spot(v.sheet.charts.get(id)); change({ at: { ...a, x: Math.max(0, a.x + D[0]), y: Math.max(0, a.y + D[1]) } }); }
    });
    let from = null;
    el.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('button')) return; if (v.editing && !v.commit()) return; el.focus({ preventScroll: true }); if (this.panelKey === 'chart' && this.chartNow !== id) this.editChart(id); e.preventDefault(); from = { x: e.clientX, y: e.clientY, k: e.target.dataset?.k, at: spot(v.sheet.charts.get(id)) }; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => {
      if (!from) return;
      this.hint(null);
      const z = v.grid.zoom, dx = (e.clientX - from.x) / z, dy = (e.clientY - from.y) / z, a = { ...from.at }, x = this.shapes.get(id), { k } = from;
      if (!k) { a.x = Math.max(0, a.x + dx); a.y = Math.max(0, a.y + dy); } else { if (k.includes('e')) a.w = Math.max(160, a.w + dx); if (k.includes('s')) a.h = Math.max(120, a.h + dy); if (k.includes('w')) { a.w = Math.max(160, a.w - dx); a.x = from.at.x + from.at.w - a.w; } if (k.includes('n')) { a.h = Math.max(120, a.h - dy); a.y = from.at.y + from.at.h - a.h; } }
      x.drag = { x: Math.round(a.x), y: Math.round(a.y), w: Math.round(a.w), h: Math.round(a.h) };
      if (k) { el.style.width = x.drag.w + 'px'; el.style.height = x.drag.h + 'px'; el.querySelector('.als-chart-svg')?.remove(); el.prepend(Sheets.chart(v.book, v.sheet.charts.get(id), x.drag.w, x.drag.h, () => {})); }
      this.place();
    });
    const drop = () => { const x = this.shapes.get(id), d = x?.drag; from = null; if (x) x.drag = null; if (d) change({ at: d }); };
    el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', drop);
    return el;
  }
  end() { this.gone = true; closePopup(true); for (const t of ['drawing', 'summing', 'typing', 'waiting', 'paneling']) clearTimeout(this[t]); clearTimeout(this.view.turn); this.view.grid.end(); this.el.remove(); }
}
/** Where a chart is. A file may say anything. */
function spot(c) { const a = c.at || {}, n = (v, lo, hi, or) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or); return { x: n(a.x, 0, 1.6e8, 40), y: n(a.y, 0, 1.6e9, 40), w: n(a.w, 160, 3000, 480), h: n(a.h, 120, 2000, 300) }; }

Sheets.Sheet = Sheet; Object.assign(Sheets, { FORMAT_LIST: FORMATS, keyName: K, chartSpot: spot });

/** Shows a file in `element`. `file` is what docs/PROGRAMS.md describes. */
Sheets.open = function open(element, file, options) {
  const s = new Sheet(element, file, options), ready = s.start();
  return {
    ready, menus: () => (s.dead || s.gone || s.readonly || !s.view?.book ? [] : s.menus()),
    async changed(bytes) { await ready; if (!s.dead && !s.gone) await s.view.changed(bytes); },
    async close() { await ready; if (s.gone) return; if (!s.dead) { if (s.view.editing) { if (!s.view.commit()) s.view.commit(); } await s.view.flush(); if (s.view.unsaved && !s.readonly) throw new Error('This couldn’t be saved, so it is still open.'); } s.end(); },
    save: () => (s.dead || s.gone ? undefined : s.view.flush()),
    get unsaved() { return !s.dead && !s.gone && !s.readonly && !!s.view.unsaved; },
    /** The file as it is on the screen, for the draft. It isn't saved with that. */
    bytes: () => (s.dead || s.gone || s.readonly || !s.view ? null : s.view.book.bytes()),
    sheet: s, // for the tests
    /** The Back of a phone. True if there was something to close. */
    back: () => !s.dead && !s.gone && !!s.view?.book && s.back(),
  };
};
})();
