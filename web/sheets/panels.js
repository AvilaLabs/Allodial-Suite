// What opens beside the cells: rules for colours, rules for what may be typed, tables, pivot tables, charts, comments, guards and views.
// Everything changes at once while you choose, and undo takes it back.
'use strict';

(() => {
const { Sheets } = globalThis;
const { Sheet, colName, cellName, styleOf, areaName, isErr, ui, countOf, wholeRows, wholeCols, ROWS, COLS } = Sheets;
const { mark, popup, menu, dialog, toast, closePopup } = ui;
const clean = (o) => { const x = { ...o }; for (const k in x) if (x[k] === undefined || x[k] === null || x[k] === '') delete x[k]; return x; };
const LOOKS = [['Green', { fill: '#d5ede6', color: '#11604f' }], ['Red', { fill: '#fbdcd8', color: '#b3261e' }], ['Yellow', { fill: '#fdf3c4', color: '#8a6d00' }], ['Blue', { fill: '#dbe7fa', color: '#2456a6' }], ['Purple', { fill: '#e6dffa', color: '#5b3fa0' }], ['Bold', { bold: true }], ['Red text', { color: '#b3261e' }], ['Faded', { color: '#a6a6a6' }]];
const PASTEL = ['#dbe7fa', '#fde8cf', '#d5ede6', '#fbdcd8', '#e6dffa', '#fdf3c4', '#d6edf4', '#f8dcec'];
const today = () => new Date().toISOString();

// ---- small parts of a form. `k` is a name that keeps the focus where it is when the panel is drawn anew --------------------------------

const row = (label, ...kids) => h('label', { class: 'als-line-of' }, h('span', {}, label), ...kids.flat(3));
const part = (title, ...kids) => h('section', { class: 'als-part' }, title && h('h3', {}, title), ...kids.flat(3));
const input = (k, value, act, more = {}) => { const i = h('input', { 'data-k': k, value: value ?? '', spellcheck: 'false', autocomplete: 'off', ...more }); i.addEventListener('change', () => act(i.value.trim(), i)); return i; };
const select = (k, list, now, act, more = {}) => { const s = h('select', { 'data-k': k, ...more }, list.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(now ?? '') }, t))); s.addEventListener('change', () => act(s.value)); return s; };
const tick = (k, text, on, act) => { const i = h('input', { type: 'checkbox', 'data-k': k, checked: !!on }); i.addEventListener('change', () => act(i.checked)); return h('label', { class: 'als-check' }, i, text); };
const chips = (k, list, now, act) => h('div', { class: 'als-chips', role: 'radiogroup' }, list.map(([v, t, icon]) => h('button', { type: 'button', role: 'radio', 'data-k': `${k}:${v}`, class: 'als-chip', 'aria-checked': String(String(v) === String(now)), title: icon ? t : null, 'aria-label': icon ? t : null, onclick: () => act(v) }, icon ? mark(icon) : t)));
const swatch = (k, colour, title, act, on) => { const b = h('button', { type: 'button', class: 'als-colour', 'data-k': k, title, 'aria-label': title, 'aria-pressed': String(!!on), onclick: () => act(b) }); b.style.background = document.documentElement.classList.contains('als-dark') && colour[0] === '#' ? ui.dark(colour) : colour; return b; };
const small = (k, icon, title, act, off) => h('button', { type: 'button', class: 'als-tool als-small', 'data-k': k, title, 'aria-label': title, disabled: off, onclick: act }, mark(icon));
const hint = (t) => h('p', { class: 'als-hint' }, t);
/** What a rule makes of a cell, as a small sample. */
function sample(look, text = '12') { const s = h('span', { class: 'als-look' }, text), dark = document.documentElement.classList.contains('als-dark'), c = (x) => (dark ? ui.dark(x) : x); if (look.fill) s.style.background = c(look.fill); if (look.color) s.style.color = c(look.color); if (look.bold) s.style.fontWeight = '600'; if (look.italic) s.style.fontStyle = 'italic'; if (look.strike) s.style.textDecoration = 'line-through'; return s; }

Object.assign(Sheet.prototype, {
  // ---- the space beside the cells -------------------------------------------------------------------------------------------------------

  /** Opens something beside the cells, or draws it anew. `draw` gets the box and fills it. */
  panel(key, title, draw, back) {
    const { side } = this, first = side.hidden;
    if (this.panelKey !== key || first) {
      this.panelKey = key; this.panelBox = h('div', { class: 'als-side-body' }); this.panelHead = h('h2', {}, title);
      side.replaceChildren(h('header', {}, this.panelBack = h('button', { class: 'als-tool als-small', 'aria-label': 'Back', title: 'Back', onclick: () => this.goBack?.() }, mark('back')), this.panelHead, h('button', { class: 'als-tool als-small', 'data-k': 'close', 'aria-label': 'Close', title: 'Close', onclick: () => this.closePanel() }, mark('close'))), this.panelBox);
      side.setAttribute('aria-label', title);
      side.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); this.closePanel(); } };
      side.hidden = false;
      if (first && !ui.still()) side.animate([{ transform: innerWidth > 760 ? 'translateX(24px)' : 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: ui.EASE });
    }
    this.panelHead.textContent = title; this.goBack = back || null; this.panelBack.hidden = !back;
    this.panelDraw = draw; this.repanel();
  },
  /** Draws the open panel anew. What you are typing in keeps the focus. */
  repanel() {
    const box = this.panelBox, on = document.activeElement;
    if (this.side.hidden || !this.panelDraw) return;
    const k = box.contains(on) ? on.dataset.k : null, text = k && on.matches('input:not([type=checkbox]), textarea') ? [on.value, on.selectionStart, on.selectionEnd, on.defaultValue] : null, top = box.scrollTop;
    const l = this.panelDraw(); if (!l) return;
    box.replaceChildren(...[l].flat(4).filter(Boolean)); box.scrollTop = top;
    if (k) { const n = [...box.querySelectorAll('[data-k]')].find((x) => x.dataset.k === k); if (n) { n.focus({ preventScroll: true }); if (text && text[0] !== text[3] && n.value !== text[0]) n.value = text[0]; if (text && text[1] !== null) try { n.setSelectionRange(text[1], text[2]); } catch { /* numbers have no place in the text */ } } }
  },
  closePanel() { if (this.side.hidden) return; const had = this.side.contains(document.activeElement); this.side.hidden = true; this.panelKey = this.panelDraw = null; this.side.replaceChildren(); if (had) this.view.cell.focus(); },

  /** Areas as text, and back. */
  areasSay(on) { return on.map(areaName).join(', '); },
  areasRead(text) {
    const v = this.view, out = [];
    for (const t of text.split(/[,;]\s*/).filter(Boolean)) { const f = Sheets.parse(t, 0, 0, v.book.sheetId), p = !f.wrong && f.parts.length === 1 && f.parts[0].k && f.parts[0].k !== 'gone' && !f.parts[0].s ? Sheets.resolve(f.parts[0], 0, 0) : null; if (!p) { toast('Type areas such as B2:B20'); return null; } out.push({ r1: p.r1, c1: p.c1, r2: p.r2, c2: p.c2 }); }
    return out.length ? out : null;
  },
  /** The line that says which cells something is for. */
  areaRow(k, on, set) { const v = this.view; return row('Cells', input(k, this.areasSay(on), (t) => { const l = this.areasRead(t); if (l) set(l); else this.repanel(); }), small(k + 'now', 'pick', 'Take the selected cells', () => { const l = this.chosen(); if (l) set(l); })); },
  /** A value in a rule: a number, a date, a text, or a formula seen from the first cell. */
  partSay(x, k, type) { const f = x.f[k], a = x.on[0]; if (f) return '=' + Sheets.textOf(f, a?.r1 ?? 0, a?.c1 ?? 0, this.view.book.sheetName); const y = x[k]; return y === undefined || y === null ? '' : typeof y === 'number' ? (type === 'date' ? Sheets.show(y, 'yyyy-mm-dd').text : type === 'time' ? Sheets.show(y, 'h:mm AM/PM').text : Sheets.plain(y)) : String(y); },
  partRead(text, x) {
    const v = this.view, a = x.on[0] || { r1: 0, c1: 0 };
    if (text === '') return null;
    if (text[0] !== '=') { const t = Sheets.readTyped(text).v; return isErr(t) ? text : t; }
    const f = v.book.parse(text.slice(1), v.sheet, a.r1, a.c1);
    if (f.wrong) { toast(f.wrong); return undefined; }
    return Sheets.encode(f, v.sheet.id, a.r1, a.c1, v.book.places);
  },
  partInput(k, kind, id, x, type, more) { return input(k, this.partSay(x, k, type), (t) => { const p = this.partRead(t, x); if (p === undefined) return; this.view.setThing(kind, id, { [k]: p }); this.repanel(); }, { placeholder: 'Value', 'aria-label': 'Value, or a formula that begins with =', ...more }); },
  setOn(kind, id, x, on) { const v = this.view; v.run([v.thingOn(v.sheet, kind, id, x, on)]); this.repanel(); },
  /** The selected areas without the rows that a filter hides, for a rule or a check. */
  chosen() { const v = this.view, l = v.ranges.flatMap((a) => v.pieces({ r1: a.r1, c1: a.c1, r2: a.r2, c2: a.c2 })); if (l.length > 1000) { toast('A filter cuts these cells into too many pieces for a rule'); return null; } return l.length ? l : null; },
  /** Things of one kind, those of the selected cells first. */
  listOf(kind) { const v = this.view, at = v.range, hit = (x) => x.on.some((a) => a.r1 <= at.r2 && a.r2 >= at.r1 && a.c1 <= at.c2 && a.c2 >= at.c1); return [...v.sheet.things[kind]].map(([id, x]) => [id, x, hit(x)]); },

  // ---- rules for colours, bars and icons --------------------------------------------------------------------------------------------------------

  rules(id) {
    const v = this.view;
    this.ruleAt = id && v.sheet.things.rules.has(id) ? id : null;
    this.panel('rules', this.ruleAt ? 'Rule' : 'Colours by rule', () => (this.ruleAt && v.sheet.things.rules.has(this.ruleAt) ? this.ruleForm(this.ruleAt) : this.ruleList()), this.ruleAt ? () => this.rules() : null);
  },
  ruleList() {
    const v = this.view, s = v.sheet, all = Sheets.ruleList(s), at = v.range, ro = this.readonly;
    const make = (o) => () => { const id = Sheets.tag(), order = Math.min(0, ...all.map(([, x]) => x.order ?? 0)) - 1, on = this.chosen(); if (on && v.setThing('rules', id, { ...o, order, on: on.map((a) => v.book.rangeOut(s, a)) })) this.rules(id); };
    const move = (i, d) => { const l = all.map(([id]) => id), [x] = l.splice(i, 1); l.splice(i + d, 0, x); v.run(l.map((id, k) => v.thingStep(s, 'rules', id, { ...v.book.writeThing(s, s.things.rules.get(id)), order: k }))); this.repanel(); };
    const pic = (x) => { if (x.type === 'scale' || x.type === 'bar') { const b = h('span', { class: 'als-look' }); b.style.background = x.type === 'scale' ? `linear-gradient(90deg, ${(x.colours || Sheets.SCALES[0]).join(', ')})` : `linear-gradient(90deg, ${x.colour || '#63b39d'} 65%, transparent 65%)`; return b; } return x.type === 'icons' ? h('span', { class: 'als-look' }, mark('icons')) : sample(x.look || {}); };
    return [
      !ro && part(`New for ${this.areasSay(v.ranges.slice(0, 2))}${v.ranges.length > 2 ? '…' : ''}`, h('div', { class: 'als-tiles' }, [['Value', 'percent', { type: 'cell', op: '>', a: 0, look: LOOKS[0][1] }], ['Text', 'ink', { type: 'text', op: 'has', a: '', look: LOOKS[2][1] }], ['Date', 'date', { type: 'date', op: 'past', look: LOOKS[1][1] }], ['Twice', 'twin', { type: 'twice', look: LOOKS[1][1] }], ['Top 10', 'up', { type: 'top', n: 10, look: LOOKS[0][1] }], ['Scale', 'scale', { type: 'scale', colours: Sheets.SCALES[0] }], ['Bars', 'bar', { type: 'bar', colour: '#63b39d' }], ['Icons', 'icons', { type: 'icons', icons: 'arrows' }], ['Formula', 'sum', { type: 'formula', look: LOOKS[2][1] }]].map(([t, icon, o]) => h('button', { type: 'button', class: 'als-tile', 'data-k': `new:${t}`, onclick: make(o) }, mark(icon), t)))),
      all.length > 0 && part('On this sheet', h('div', { class: 'als-list' }, all.map(([id, x], i) => h('div', { class: x.on.some((a) => a.r1 <= at.r2 && a.r2 >= at.r1 && a.c1 <= at.c2 && a.c2 >= at.c1) ? 'here' : null }, h('button', { type: 'button', class: 'als-item', 'data-k': `rule:${id}`, onclick: () => { if (x.on[0] && !ro) this.rules(id); } }, pic(x), h('span', {}, h('strong', {}, Sheets.ruleSay(v.book, s, x)), h('small', {}, x.on.length ? this.areasSay(x.on.slice(0, 3)) : 'These cells are gone'))), !ro && small(`up:${id}`, 'up', 'Count before the others', () => move(i, -1), !i), !ro && small(`drop:${id}`, 'drop', 'Delete', () => { v.run([v.thingStep(s, 'rules', id, null)]); this.repanel(); })))), all.length > 1 && hint('If two rules want to colour the same cell, the upper one wins.')),
    ];
  },
  ruleForm(id) {
    const v = this.view, s = v.sheet, x = s.things.rules.get(id), set = (o) => { v.setThing('rules', id, o); this.repanel(); }, ops = (l) => select('op', Object.entries(l), x.op || Object.keys(l)[0], (op) => set({ op })), two = x.op === 'between' || x.op === 'outside', put = (k, type, more) => this.partInput(k, 'rules', id, x, type, more), look = x.look || {};
    const first = { cell: { op: '>', a: 0, look }, text: { op: 'has', a: '', look }, date: { op: 'today', look }, formula: { look }, top: { n: 10, look }, average: { op: 'above', look }, twice: { look }, blank: { look }, error: { look }, scale: { colours: Sheets.SCALES[0] }, bar: { colour: '#63b39d' }, icons: { icons: 'arrows' } };
    const turn = (type) => { const was = v.book.writeThing(s, x), keep = { on: was.on, order: was.order, type, ...first[type] }; if (keep.look && !Object.keys(keep.look).length) keep.look = LOOKS[0][1]; v.run([v.thingStep(s, 'rules', id, clean(keep))]); this.repanel(); };
    const kinds = [['', 'Lowest or highest'], ['number', 'Number'], ['percent', 'Percent'], ['percentile', 'Share of the cells']], end = (k, name) => row(name, select(`${k}t`, kinds, x[k]?.type || '', (t) => set({ [k]: t ? { type: t, v: x[k]?.v ?? (k === 'to' ? 100 : 0) } : null })), x[k]?.type && input(`${k}v`, x[k].v, (t) => { const n = Number(t); if (isFinite(n)) set({ [k]: { ...x[k], v: n } }); }, { inputmode: 'decimal', 'aria-label': name }));
    const own = { cell: () => [row('Value', ops(Sheets.RULE_OPS)), row(two ? 'From' : '', put('a')), two && row('To', put('b'))], text: () => [row('Text', ops(Sheets.RULE_TEXTS)), row('', put('a', null, { placeholder: 'Text' }))], date: () => row('Date is', ops(Sheets.RULE_DATES)), formula: () => [row('Formula', put('f', null, { placeholder: `=$${colName(x.on[0]?.c1 ?? 0)}${(x.on[0]?.r1 ?? 0) + 1}>10` })), hint(`Write it for ${cellName(x.on[0]?.r1 ?? 0, x.on[0]?.c1 ?? 0)}, the first cell. It moves along for the others. A cell gets the look where it comes to TRUE.`)], top: () => [row('Which', ops({ top: 'The largest', bottom: 'The smallest' })), row('How many', input('n', x.n || 10, (t) => { const n = Math.round(+t); if (n > 0) set({ n }); }, { inputmode: 'numeric' }), select('per', [['', 'cells'], ['1', 'percent']], x.percent ? '1' : '', (t) => set({ percent: t ? true : null })))], average: () => row('Which', ops({ above: 'Above average', below: 'Below average' })), twice: () => row('Which', ops({ '': 'There more than once', once: 'There only once' })), blank: () => row('Which', ops({ '': 'Empty', not: 'Not empty' })), error: () => row('Which', ops({ '': 'Errors', not: 'No errors' })),
      scale: () => [h('div', { class: 'als-scales' }, Sheets.SCALES.map((l, i) => { const b = h('button', { type: 'button', 'data-k': `scale${i}`, 'aria-label': `Colours ${i + 1}`, 'aria-pressed': String(String(l) === String(x.colours || Sheets.SCALES[0])), onclick: () => set({ colours: l }) }); b.style.background = `linear-gradient(90deg, ${l.join(', ')})`; return b; })), row('Colours', (x.colours || Sheets.SCALES[0]).map((c, i) => { const q = h('input', { type: 'color', value: c, 'data-k': `sc${i}`, 'aria-label': `Colour ${i + 1}` }); q.addEventListener('change', () => { const l = (x.colours || Sheets.SCALES[0]).slice(); l[i] = q.value.toLowerCase(); set({ colours: l }); }); return q; }))],
      bar: () => [row('Colour', h('div', { class: 'als-dots' }, ['#63b39d', '#7ba3e0', '#eba45c', '#a48be0', '#d97fb2', '#a6a6a6'].map((c) => swatch(`bar${c}`, c, c, () => set({ colour: c }), c === (x.colour || '#63b39d'))))), end('from', 'Starts at'), end('to', 'Full at'), tick('only', 'Only the bar, without the number', x.only, (on) => set({ only: on || null }))],
      icons: () => [row('Icons', select('icons', [['arrows', 'Arrows'], ['triangles', 'Triangles'], ['lights', 'Circles'], ['signs', 'Signs'], ['flags', 'Flags'], ['arrows4', 'Four arrows'], ['arrows5', 'Five arrows'], ['bars', 'Five steps'], ['quarters', 'Quarters']], x.icons || 'arrows', (icons) => set({ icons, limits: null }))), row('Steps are', select('kind', [['', 'percent of the way'], ['number', 'numbers'], ['percentile', 'shares of the cells']], x.kind || '', (kind) => set({ kind: kind || null }))), ...(() => { const n = Sheets.ICONS[x.icons || 'arrows'] || 3, l = x.limits?.length === n - 1 ? x.limits : Array.from({ length: n - 1 }, (_, i) => Math.round(((i + 1) * 100) / n)); return l.map((p, i) => row(i === l.length - 1 ? 'Best from' : `Step ${i + 2} from`, input(`lim${i}`, p, (t) => { const q = l.slice(); q[i] = Number(t); if (isFinite(q[i])) set({ limits: q }); }, { inputmode: 'decimal' }))).reverse(); })(), tick('rev', 'The other way around', x.reverse, (on) => set({ reverse: on || null })), tick('only', 'Only the icon, without the number', x.only, (on) => set({ only: on || null }))] };
    const styled = !['scale', 'bar', 'icons'].includes(x.type), flip = (k) => set({ look: clean({ ...look, [k]: look[k] ? null : true }) }), ink = (k, name, none) => h('button', { type: 'button', class: 'als-tool', 'data-k': `look:${k}`, title: name, 'aria-label': name, onclick: (e) => popup(e.currentTarget, ui.colours(look[k], none, (c) => set({ look: clean({ ...look, [k]: c }) })), { right: true }) }, mark(k === 'color' ? 'ink' : 'fill'));
    return [this.areaRow('on', x.on, (on) => this.setOn('rules', id, x, on)), row('Kind', select('type', Object.entries(Sheets.RULES), x.type, turn)), own[x.type]?.(),
      styled && part('Look', h('div', { class: 'als-looks' }, LOOKS.map(([t, l]) => h('button', { type: 'button', 'data-k': `l:${t}`, title: t, 'aria-label': t, 'aria-pressed': String(JSON.stringify(clean(l)) === JSON.stringify(clean(look))), onclick: () => set({ look: l }) }, sample(l)))), h('div', { class: 'als-group' }, ['bold', 'italic', 'strike'].map((k) => h('button', { type: 'button', class: 'als-tool', 'data-k': `look:${k}`, 'aria-pressed': String(!!look[k]), 'aria-label': { bold: 'Bold', italic: 'Italic', strike: 'Strike through' }[k], onclick: () => flip(k) }, mark(k))), ink('color', 'Text colour', 'Automatic'), ink('fill', 'Fill colour', 'No fill')), tick('stop', 'Skip the rules below it', x.stop, (on) => set({ stop: on || null }))),
      h('button', { type: 'button', class: 'quiet als-away', 'data-k': 'delete', onclick: () => { v.run([v.thingStep(s, 'rules', id, null)]); this.rules(); } }, 'Delete this rule')];
  },

  // ---- rules for what may be typed ---------------------------------------------------------------------------------------------------------------------

  checks(id) {
    const v = this.view;
    this.checkNow = id && v.sheet.things.checks.has(id) ? id : null;
    this.panel('checks', this.checkNow ? 'What may be typed' : 'What may be typed', () => (this.checkNow && v.sheet.things.checks.has(this.checkNow) ? this.checkForm(this.checkNow) : this.checkList()), this.checkNow ? () => this.checks() : null);
  },
  /** Puts a rule on the selected cells. What was there before gives way. */
  newCheck(o) {
    const v = this.view, s = v.sheet, on = this.chosen(), id = Sheets.tag(), steps = [];
    if (!on) return null;
    let order = 0;
    for (const [k, x] of s.things.checks) { order = Math.max(order, (x.order ?? 0) + 1); const left = x.on.flatMap((a) => Sheets.without(a, on)); if (left.length === x.on.length && left.every((a, i) => a.r1 === x.on[i].r1 && a.r2 === x.on[i].r2 && a.c1 === x.on[i].c1 && a.c2 === x.on[i].c2)) continue; steps.push(left.length ? v.thingOn(s, 'checks', k, x, left) : v.thingStep(s, 'checks', k, null)); }
    if (o) steps.push(v.thingStep(s, 'checks', id, { ...o, order, on: on.map((a) => v.book.rangeOut(s, a)) }));
    return v.run(steps) ? id : null;
  },
  checkSay(x) { return x.type === 'list' ? (x.f.from ? `List from ${this.partSay(x, 'from').slice(1)}` : `${(x.items || []).slice(0, 4).join(', ')}${(x.items || []).length > 4 ? '…' : ''}` || 'List') : `${Sheets.CHECKS[x.type] || 'Rule'}${x.op && Sheets.RULE_OPS[x.op] ? ` that ${Sheets.RULE_OPS[x.op]} ${this.partSay(x, 'a', x.type)}${x.op === 'between' || x.op === 'outside' ? ` and ${this.partSay(x, 'b', x.type)}` : ''}` : ''}`; },
  checkList() {
    const v = this.view, s = v.sheet, l = this.listOf('checks'), ro = this.readonly, wrong = l.length ? Sheets.checkAll(v.book, s, 1000) : [];
    const make = (o) => () => { const id = this.newCheck(o); if (id && o.type !== 'box') this.checks(id); else this.repanel(); };
    const values = () => { const seen = new Set(); for (const a of v.ranges) { const b = v.trimmed(a); for (let r = b.r1; r <= b.r2 && seen.size < 13; r++) for (let c = b.c1; c <= b.c2; c++) { const t = Sheets.shownText(s, r, c); if (t) seen.add(t); } } return seen.size && seen.size < 13 ? [...seen] : ['Open', 'In progress', 'Done']; };
    return [!ro && part(`New for ${this.areasSay(v.ranges.slice(0, 2))}`, h('div', { class: 'als-tiles' }, [['List', 'list', () => make({ type: 'list', items: values() })()], ['Tick box', 'box', make({ type: 'box' })], ['Number', 'percent', make({ type: 'number', op: '>=', a: 0 })], ['Date', 'date', make({ type: 'date' })], ['Text', 'ink', make({ type: 'length', op: '<=', a: 40 })], ['Formula', 'sum', make({ type: 'formula' })]].map(([t, icon, go]) => h('button', { type: 'button', class: 'als-tile', 'data-k': `new:${t}`, onclick: go }, mark(icon), t)))),
      wrong.length > 0 && part('', h('button', { type: 'button', class: 'als-item als-bad', 'data-k': 'bad', onclick: () => { const i = wrong.findIndex(([r, c]) => r > v.at.r || (r === v.at.r && c > v.at.c)), [r, c, why] = wrong[Math.max(0, i)]; v.pick(r, c); toast(`${cellName(r, c)}: ${why}`); } }, h('span', {}, h('strong', {}, `${wrong.length > 999 ? 'More than 999 values don’t' : wrong.length === 1 ? '1 value doesn’t' : `${wrong.length} values don’t`} fit`), h('small', {}, 'Go to the next one')))),
      l.length > 0 && part('On this sheet', h('div', { class: 'als-list' }, l.map(([id, x, here]) => h('div', { class: here ? 'here' : null }, h('button', { type: 'button', class: 'als-item', 'data-k': `check:${id}`, onclick: () => { if (!ro) this.checks(id); } }, h('span', {}, h('strong', {}, this.checkSay(x)), h('small', {}, x.on.length ? this.areasSay(x.on.slice(0, 3)) : 'These cells are gone'))), !ro && small(`drop:${id}`, 'drop', 'Delete', () => { v.run([v.thingStep(s, 'checks', id, null)]); this.repanel(); })))))];
  },
  checkForm(id) {
    const v = this.view, s = v.sheet, x = s.things.checks.get(id), set = (o) => { v.setThing('checks', id, o); this.repanel(); }, { type } = x, two = x.op === 'between' || x.op === 'outside', put = (k, t) => this.partInput(k, 'checks', id, x, t);
    const turn = (t) => { const was = v.book.writeThing(s, x); v.run([v.thingStep(s, 'checks', id, clean({ on: was.on, order: was.order, type: t, say: was.say, strict: was.strict, need: was.need, ...(t === 'list' ? { items: ['Open', 'In progress', 'Done'] } : t === 'length' ? { op: '<=', a: 40 } : {}) }))]); this.repanel(); };
    const size = () => [row(type === 'length' ? 'Length' : 'Allowed', select('op', [...(type === 'length' ? [] : [['', 'any']]), ...Object.entries(Sheets.RULE_OPS)], x.op || '', (op) => set({ op: op || null, ...(!op && { a: null, b: null }) }))), x.op && row(two ? 'From' : '', put('a', type)), two && row('To', put('b', type))];
    const items = Array.isArray(x.items) ? x.items : [], area = h('textarea', { rows: String(Math.min(10, Math.max(4, items.length + 1))), 'data-k': 'items', 'aria-label': 'One in each line', spellcheck: 'false' }); area.value = items.join('\n'); area.defaultValue = area.value; area.value = items.join('\n');
    area.addEventListener('change', () => set({ items: [...new Set(area.value.split('\n').map((t) => t.trim()).filter(Boolean))].slice(0, 2000) }));
    const tint = (t, on) => { const c = { ...x.colours }; if (on) c[t] = on; else delete c[t]; set({ colours: Object.keys(c).length ? c : null }); };
    const own = { list: () => [chips('src', [['', 'Typed here'], ['cells', 'Cells']], x.from !== undefined || x.f.from ? 'cells' : '', (k) => { if (k === '') set({ from: null, items: Sheets.choices(v.book, s, x, x.on[0].r1, x.on[0].c1).map((q) => q[0]).slice(0, 200) }); else { const c = Math.min(COLS - 1, x.on[0].c2 + 1), f = this.partRead(`=$${colName(c)}$1:$${colName(c)}$10`, x); set({ items: null, from: f }); } }), x.f.from ? row('Cells', this.partInput('from', 'checks', id, x)) : area, !x.f.from && items.length > 0 && items.length < 25 && part('Colours', tick('tint', 'Show them as coloured labels', !!x.colours, (on) => set({ colours: on ? Object.fromEntries(items.map((t, i) => [t, PASTEL[i % PASTEL.length]])) : null })), x.colours && h('div', { class: 'als-labels' }, items.map((t, i) => h('button', { type: 'button', 'data-k': `tint${i}`, onclick: (e) => popup(e.currentTarget, ui.colours(x.colours[t], 'No colour', (c) => tint(t, c))) }, sample(x.colours[t] ? { fill: x.colours[t] } : {}, t)))))],
      box: () => hint('Click a box or press the space bar to tick it. In formulas it is TRUE or FALSE.'), number: size, whole: size, date: size, time: size, length: size, text: () => [row('Text', select('op', [['has', 'contains'], ['not', 'doesn’t contain'], ['begins', 'begins with'], ['ends', 'ends with'], ['is', 'is exactly'], ['mail', 'is an email address'], ['link', 'is a link'], ['pattern', 'has this pattern']], x.op || 'has', (op) => set({ op }))), !['mail', 'link'].includes(x.op) && row('', put('a'))], formula: () => [row('Formula', this.partInput('f', 'checks', id, x)), hint(`Write it for ${cellName(x.on[0]?.r1 ?? 0, x.on[0]?.c1 ?? 0)}, the first cell. A value fits where it comes to TRUE.`)] };
    return [this.areaRow('on', x.on, (on) => this.setOn('checks', id, x, on)), row('Kind', select('type', Object.entries(Sheets.CHECKS), type, turn)), own[type]?.(),
      type !== 'box' && part('If something else is typed', chips('strict', [['', 'Don’t take it'], ['0', 'Take it and mark it']], x.strict === false ? '0' : '', (k) => set({ strict: k === '0' ? false : null })), input('say', x.say, (say) => set({ say: say || null }), { placeholder: 'What to say then (automatic)', 'aria-label': 'What to say then', maxlength: '300' }), tick('need', 'An empty cell counts as wrong', x.need, (on) => set({ need: on || null }))),
      h('button', { type: 'button', class: 'quiet als-away', 'data-k': 'delete', onclick: () => { v.run([v.thingStep(s, 'checks', id, null)]); this.checks(); } }, 'Delete this rule')];
  },
  /** The list of a cell, or a small calendar if a date belongs there. */
  on_list() {
    const v = this.view, s = v.sheet, m = v.whole(v.at.r, v.at.c), { r1: r, c1: c } = m, x = Sheets.checkAt(s, r, c);
    if (this.readonly) return;
    if (x?.type === 'date') { this.calendar(r, c); return; }
    const put = (text) => { closePopup(); v.cell.focus(); const e = v.entry(s, r, c, text); v.run([{ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: e.e }]); };
    const l = x?.type === 'list' ? Sheets.choices(v.book, s, x, r, c) : (() => { const seen = new Map(), a = v.region(r, c); for (let i = a.r1; i <= a.r2 && seen.size < 200; i++) { const y = s.cell(i, c); if (i !== r && typeof y?.val === 'string' && !y.f && y.val) seen.set(y.val.toLowerCase(), [y.val, y.val]); } return [...seen.values()].sort((p, q) => Sheets.textOrder(p[0], q[0])); })();
    if (!l.length) { toast(x ? 'This list is empty' : 'There is nothing to choose from in this column'); return; }
    const now = Sheets.shownText(s, r, c), have = x?.many ? now.split(/,\s*/).filter(Boolean) : [], find = h('input', { type: 'search', placeholder: 'Find', 'aria-label': 'Find in the list', autofocus: true }), box = h('div', { class: 'als-choices', role: 'listbox' });
    const take = (t) => { if (!x?.many) { put(t); return; } const i = have.indexOf(t); if (i < 0) have.push(t); else have.splice(i, 1); draw(); v.run([{ t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: v.entry(s, r, c, have.join(', ')).e }]); };
    let at = Math.max(0, l.findIndex(([t]) => t === now)), seen = l;
    const draw = () => { const q = find.value.trim().toLowerCase(); seen = q ? l.filter(([t]) => t.toLowerCase().includes(q)) : l; at = Math.min(at, Math.max(0, seen.length - 1)); box.replaceChildren(...seen.slice(0, 300).map(([t], i) => h('button', { type: 'button', role: 'option', tabindex: '-1', 'aria-selected': String(i === at), class: t === now || have.includes(t) ? 'on' : null, onclick: () => take(t) }, x?.colours?.[t] ? sample({ fill: x.colours[t] }, t) : t))); if (!seen.length) box.append(hint('Nothing like that is in the list')); box.children[at]?.scrollIntoView({ block: 'nearest' }); };
    find.addEventListener('input', () => { at = 0; draw(); }); draw();
    const pop = popup(this.under(r, c), h('div', { class: 'als-choose' }, find, box, x && now && !x.need && h('button', { type: 'button', class: 'quiet', onclick: () => put('') }, 'Leave it empty')), { back: v.cell.box });
    if (l.length < 9) find.classList.add('als-unseen');
    pop.addEventListener('keydown', (e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d && seen.length) { e.preventDefault(); at = (at + d + seen.length) % seen.length; draw(); } if (e.key === 'Enter' && seen[at]) { e.preventDefault(); take(seen[at][0]); } });
    draw();
  },
  calendar(r, c) {
    const v = this.view, s = v.sheet, now = s.cell(r, c)?.val, t = Math.floor(Sheets.nowSerial()), first = typeof now === 'number' && now >= 1 ? Math.floor(now) : t; let at = first, d = Sheets.fromSerial(first), view = [d.y, d.m];
    const box = h('div', { class: 'als-calendar', tabindex: '0', role: 'application', 'aria-label': 'Choose a day with the arrows and Enter' }), put = (n) => { closePopup(); v.cell.focus(); const f = styleOf(s.styleId(r, c)).format; v.run([v.value(s, r, c, n, Sheets.isDate(f) ? undefined : 'yyyy-mm-dd')]); };
    const draw = () => {
      const [y, m] = view, start = Sheets.toSerial(y, m, 1), days = Math.round(Sheets.toSerial(y, m + 1, 1) - start), lead = (((start - 2) % 7) + 7) % 7; // Monday first
      const go = (n) => { const k = y * 12 + m + n; view = [Math.floor(k / 12), ((k % 12) + 12) % 12]; draw(); };
      box.replaceChildren(h('header', {}, small('prev', 'left2', 'The month before', () => go(-1)), h('strong', {}, `${Sheets.MONTHS[m]} ${y}`), small('next', 'right2', 'The next month', () => go(1))), h('div', { class: 'als-days' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((k) => h('span', {}, k)), Array.from({ length: lead }, () => h('i')), Array.from({ length: days }, (_, i) => h('button', { type: 'button', tabindex: '-1', class: start + i === t ? 'today' : null, 'aria-pressed': String(start + i === at), onclick: () => put(start + i) }, String(i + 1)))), h('button', { type: 'button', class: 'quiet', tabindex: '-1', onclick: () => put(t) }, 'Today'));
    };
    draw();
    popup(this.under(r, c), box, { back: v.cell.box, focus: false }); box.focus({ preventScroll: true });
    box.addEventListener('keydown', (e) => { const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, PageUp: -30, PageDown: 30 }[e.key]; if (n) { e.preventDefault(); at = Math.max(1, at + n); d = Sheets.fromSerial(at); view = [d.y, d.m]; draw(); } if (e.key === 'Enter') { e.preventDefault(); put(at); } });
  },

  // ---- tables ------------------------------------------------------------------------------------------------------------------------------------------------------

  /** Makes a table out of what is selected, or shows the one that is there. */
  on_table() {
    const v = this.view, s = v.sheet, { book } = v, t = Sheets.tableAt(s, v.at.r, v.at.c);
    if (t || this.readonly) { this.tablePanel(); return; }
    let a = v.trimmed(v.range); if (a.r1 === a.r2 && a.c1 === a.c2) a = v.region(a.r1, a.c1);
    if ([...s.things.tables.values()].some((x) => x.on.some((b) => b.r1 <= a.r2 && b.r2 >= a.r1 && b.c1 <= a.c2 && b.c2 >= a.c1))) { toast('There is a table here already'); return; }
    if (s.merged.some((m) => m.r1 <= a.r2 && m.r2 >= a.r1 && m.c1 <= a.c2 && m.c2 >= a.c1)) { toast('Take the merged cells apart first'); return; }
    let n = 1; while (Sheets.tableNamed(book, `Table${n}`) || book.names.has(`table${n}`)) n++;
    const id = Sheets.tag(), head = v.heading(a) || a.r1 === a.r2 || Array.from({ length: a.c2 - a.c1 + 1 }, (_, i) => s.cell(a.r1, a.c1 + i)?.val).every((x) => typeof x === 'string'), u = v.undos.length;
    if (!head) { if (!v.insertAt(s, 'rows', a.r1, 1)) return; a = { ...a, r2: a.r2 + 1 }; }
    const steps = [], used = new Set();
    for (let c = a.c1; c <= a.c2; c++) { const was = Sheets.shownText(s, a.r1, c).trim(); let name = was || `Column ${c - a.c1 + 1}`; const base = name; for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`; used.add(name.toLowerCase()); if (name !== was) steps.push(v.value(s, a.r1, c, name)); }
    if (s.filter && s.filter.range.r1 <= a.r2 && s.filter.range.r2 >= a.r1 && s.filter.range.c1 <= a.c2 && s.filter.range.c2 >= a.c1) steps.push({ t: 'prop', s: s.id, what: 'filter', v: null });
    if (a.r1 === a.r2) a = { ...a, r2: a.r2 + 1 };
    v.run([...steps, v.thingStep(s, 'tables', id, { name: `Table${n}`, on: [book.rangeOut(s, a)], look: 'green' })], { after: () => v.choose({ r1: a.r1, c1: a.c1, r2: a.r1, c2: a.c1 }) }); v.together(u);
    this.tablePanel();
  },
  tablePanel() {
    const v = this.view;
    this.panel('table', 'Table', () => {
      const s = v.sheet, { book } = v, t = Sheets.tableAt(s, v.at.r, v.at.c), ro = this.readonly;
      if (!t) { const l = book.sheets.flatMap((o) => [...o.things.tables].filter(([, x]) => x.on[0]).map(([id, x]) => [o, id, x])); return [!ro && h('button', { type: 'button', class: 'quiet edge', 'data-k': 'make', onclick: () => this.on_table() }, 'Make a table of these cells'), hint('A table has a heading for each column. It grows when you type below it, and formulas can use its columns by name.'), l.length > 0 && part('In this file', h('div', { class: 'als-list' }, l.map(([o, id, x]) => h('div', {}, h('button', { type: 'button', class: 'als-item', 'data-k': id, onclick: () => { v.go(o); v.pick(x.on[0].r1, x.on[0].c1); } }, h('span', {}, h('strong', {}, x.name || 'Table'), h('small', {}, `${o.name}, ${areaName(x.on[0])}`)))))))]; }
      const [id, x] = t, a = x.on[0], set = (o) => { v.setThing('tables', id, o); this.repanel(); }, heads = Sheets.tableHeads(book, s, x), body = Sheets.tableBody(x);
      const name = input('name', x.name, (n) => { if (n === x.name) return; const low = n.toLowerCase(); if (!/^[A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]{0,200}$/.test(n) || /^[A-Za-z]{1,3}\d+$/.test(n)) toast('A name begins with a letter, has no spaces, and doesn’t look like a cell'); else if (Sheets.tableNamed(book, n) || book.names.has(low)) toast('There is a name like that already'); else { set({ name: n }); return; } this.repanel(); }, { 'aria-label': 'Name of the table', disabled: ro });
      if (ro) return row('Name', name);
      const TOTAL = [['', 'Nothing'], ['109', 'Sum'], ['101', 'Average'], ['103', 'Count'], ['104', 'Largest'], ['105', 'Smallest']];
      const kindOf = (c) => { const y = s.cell(a.r2, c); return y?.f ? /^=SUBTOTAL\((\d+)/i.exec(book.formulaText(y))?.[1] || '' : ''; }, put = (c, k) => (k ? this.formulaStep(s, a.r2, c, `SUBTOTAL(${k},${colName(c)}${body.r1 + 1}:${colName(c)}${body.r2 + 1})`) : v.value(s, a.r2, c, null));
      const total = (on) => {
        const u = v.undos.length;
        if (!on) { const cells = []; for (let c = a.c1; c <= a.c2; c++) cells.push({ t: 'cell', s: s.id, r: s.R.id(a.r2), c: s.C.id(c), e: null }); v.run([...cells, v.thingStep(s, 'tables', id, clean({ ...book.writeThing(s, x), total: null, on: [book.rangeOut(s, { ...a, r2: a.r2 - 1 })] }))]); this.repanel(); return; }
        const r = a.r2 + 1; let free = true; for (let c = a.c1; c <= a.c2; c++) if (s.cell(r, c) && !s.cell(r, c).empty) free = false;
        if (!free && !v.insertAt(s, 'rows', r, 1)) return;
        const y = s.things.tables.get(id), steps = [v.thingStep(s, 'tables', id, { ...book.writeThing(s, y), total: true, on: [book.rangeOut(s, { ...a, r2: r })] })], num = (c) => typeof s.cell(a.r2, c)?.val === 'number' && !Sheets.isDate(styleOf(s.styleId(a.r2, c)).format); let last = -1; for (let c = a.c2; c > a.c1 && last < 0; c--) if (num(c)) last = c;
        if (!num(a.c1)) steps.push(v.value(s, r, a.c1, 'Total'));
        if (last >= 0) steps.push(this.formulaStep(s, r, last, `SUBTOTAL(109,${colName(last)}${body.r1 + 1}:${colName(last)}${body.r2 + 1})`, s.styleId(a.r2, last)));
        v.run(steps); v.together(u); this.repanel();
      };
      return [row('Name', name), row('Look', h('div', { class: 'als-dots' }, Object.entries(Sheets.TABLES).map(([k, [c]]) => swatch(`look:${k}`, c || 'var(--main)', { green: 'Green', grey: 'Grey', blue: 'Blue', purple: 'Purple', orange: 'Orange', plain: 'Plain' }[k], () => set({ look: k }), (x.look || 'green') === k)))),
        tick('band', 'Every other row is shaded', x.band !== false, (on) => set({ band: on ? null : false })), tick('total', 'A row with totals', !!x.total, total),
        x.total && part('Totals', heads.map((t2, i) => row(t2, select(`total${i}`, TOTAL, kindOf(a.c1 + i), (k) => { v.run([put(a.c1 + i, k)]); this.repanel(); }, { 'aria-label': `Total of ${t2}` })))),
        part('Use it', h('button', { type: 'button', class: 'quiet edge', 'data-k': 'row', onclick: () => v.addRow(id) }, 'Add a row'), h('button', { type: 'button', class: 'quiet edge', 'data-k': 'pivot', onclick: () => this.newPivot() }, 'Pivot table'), h('button', { type: 'button', class: 'quiet edge', 'data-k': 'chart', onclick: () => { v.choose({ ...a, r2: body.r2 }); this.addChart(); } }, 'Chart')),
        hint(`In formulas, ${x.name}[${heads.find((q) => q) || 'Name'}] is that whole column, and [@${heads.find((q) => q) || 'Name'}] is the cell in the same row.`),
        h('button', { type: 'button', class: 'quiet als-away', 'data-k': 'plain', onclick: () => { v.run([v.thingStep(s, 'tables', id, null)]); this.repanel(); toast('These are plain cells again', 'Undo', () => v.undo()); } }, 'Turn it back into plain cells')];
    });
  },
  /** One step that puts a formula into a cell. */
  formulaStep(s, r, c, text, look) { const v = this.view, f = v.book.parse(text, s, r, c); return { t: 'cell', s: s.id, r: s.R.id(r), c: s.C.id(c), e: Sheets.pack(Sheets.encode(f, s.id, r, c, v.book.places), look ?? s.styleId(r, c)), f }; },

  // ---- filters that only you see -------------------------------------------------------------------------------------------------------------------------------

  filterMenu(near) {
    const v = this.view, s = v.sheet, l = [...s.things.views].filter(([, x]) => x.on[0]), back = v.cell.box, ro = this.readonly;
    menu(near, [s.viewing ? false : [s.filter ? 'Take the filter away' : 'Filter these cells', () => this.toggleFilter(), { icon: 'filter', keys: Sheets.keyName('Ctrl+Shift+L'), off: ro }], s.filter && [...s.filter.columns.keys()].length ? ['Show all rows again', () => v.run([{ t: 'prop', s: s.id, what: 'filter', v: { ...v.book.writeFilter(s, s.filter), columns: {} } }])] : false, null, 'Views only change what you see', ...l.map(([id, x]) => [x.name || 'View', () => this.see(id), { on: s.viewing === id }]), s.viewing ? ['Leave this view', () => this.see(null)] : false, ro ? false : ['New view', () => this.newView()]], { back });
  },
  newView() {
    const v = this.view, s = v.sheet, { book } = v; let a = s.filter ? s.filter.range : v.trimmed(v.range); if (a.r1 === a.r2 && a.c1 === a.c2) a = v.region(a.r1, a.c1);
    if (a.r1 === a.r2) { toast('Select a table with a row of headings first'); return; }
    const l = new Set([...s.things.views.values()].map((x) => x.name)); let n = 1; while (l.has(`View ${n}`)) n++;
    const id = Sheets.tag(); if (v.setThing('views', id, { name: `View ${n}`, on: [book.rangeOut(s, a)], columns: s.filter ? book.writeFilter(s, s.filter).columns : {} })) this.see(id);
  },
  see(id) { const v = this.view, s = v.sheet; s.viewing = id || undefined; v.book.refilter(s); v.fresh(); this.viewBar(); v.cell.focus(); },
  /** The strip that says which view is open. */
  viewBar() {
    const v = this.view, s = v.sheet, x = s?.viewing && s.things.views.get(s.viewing); this.strip?.remove(); this.strip = null;
    if (s?.viewing && !x) { s.viewing = undefined; v.book.refilter(s); }
    if (!x) return;
    const id = s.viewing, name = input('viewname', x.name, (t) => { if (t) v.setThing('views', id, { name: t }); }, { 'aria-label': 'Name of the view', disabled: this.readonly });
    this.strip = h('div', { class: 'als-strip' }, mark('eye'), name, h('span', { class: 'als-hint' }, 'What you filter here changes nothing for others'), !this.readonly && h('button', { class: 'quiet', onclick: () => { s.viewing = undefined; v.run([v.thingStep(s, 'views', id, null)]); this.viewBar(); } }, 'Delete'), h('button', { class: 'quiet edge', onclick: () => this.see(null) }, 'Leave'));
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') v.cell.focus(); });
    this.formula.after(this.strip);
  },

  // ---- guards against accidents ----------------------------------------------------------------------------------------------------------------------------------

  guards() {
    const v = this.view;
    this.panel('guards', 'Guarded cells', () => { const s = v.sheet, l = this.listOf('guards'), ro = this.readonly; return [!ro && h('button', { type: 'button', class: 'quiet edge', 'data-k': 'new', onclick: () => { v.setThing('guards', Sheets.tag(), { on: v.ranges.map((a) => v.book.rangeOut(s, a)) }); this.repanel(); } }, `Guard ${this.areasSay(v.ranges.slice(0, 2))}`), hint('Before a guarded cell is changed, you are asked. It keeps accidents away, not people.'),
      l.length > 0 && part('On this sheet', h('div', { class: 'als-list' }, l.map(([id, x, here]) => h('div', { class: here ? 'here' : null }, h('div', { class: 'als-item' }, input(`say:${id}`, x.say, (say) => v.setThing('guards', id, { say: say || null }), { placeholder: 'Why it is guarded', 'aria-label': `Why ${this.areasSay(x.on)} is guarded`, maxlength: '200', disabled: ro }), h('small', {}, x.on.length ? this.areasSay(x.on.slice(0, 3)) : 'These cells are gone')), !ro && small(`drop:${id}`, 'drop', 'Take the guard away', () => { v.run([v.thingStep(s, 'guards', id, null)]); this.repanel(); })))))]; });
  },
  on_guard({ g, again }) {
    const v = this.view, say = String(g.say || '').trim(), box = dialog('These cells are guarded', h('p', {}, say || `Somebody has put a guard on ${this.areasSay(g.on.slice(0, 3))}, so that nothing is changed by accident.`), [h('button', { class: 'quiet', autofocus: true, onclick: () => box.close() }, 'Leave them'), h('button', { class: 'solid', onclick: () => { box.close(); again(); } }, 'Change them')], v.cell.box);
  },

  // ---- comments ---------------------------------------------------------------------------------------------------------------------------------------------------------

  who() { return String(this.view.options.name || '').trim().slice(0, 100) || 'Someone'; },
  ago(t) { const d = new Date(t), m = (Date.now() - d) / 60000; return isNaN(d) ? '' : m < 1 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }); },
  /** One comment with its replies. */
  talk(id, x, r, c) {
    const v = this.view, s = v.sheet, ro = this.readonly, one = (by, when, text) => h('div', { class: 'als-said' }, h('p', {}, h('strong', {}, by || 'Someone'), h('small', {}, this.ago(when))), h('p', { class: 'als-pre' }, text)), more = h('textarea', { rows: '1', 'data-k': `reply:${id}`, placeholder: 'Reply', 'aria-label': 'Reply', maxlength: '5000', autofocus: true });
    const send = () => { const t = more.value.trim(); if (!t) return; more.value = ''; v.setThing('talks', id, { [`+${Sheets.tag()}`]: [this.who(), today(), t], done: null }, s); this.talked(r, c); };
    more.addEventListener('input', () => { more.style.height = ''; more.style.height = Math.min(160, more.scrollHeight) + 'px'; go.hidden = !more.value.trim(); }); more.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    const go = h('button', { type: 'button', class: 'solid', hidden: true, onclick: send }, 'Reply');
    return h('div', { class: `als-talk${x.done ? ' done' : ''}` }, h('header', {}, h('button', { type: 'button', class: 'quiet', 'data-k': `at:${id}`, onclick: () => { closePopup(); v.pick(r, c); } }, cellName(r, c)), x.done && h('small', {}, 'Settled'), !ro && small(`done:${id}`, 'check', x.done ? 'Open it again' : 'Settled', () => { v.setThing('talks', id, { done: x.done ? null : true }, s); this.talked(r, c); }), !ro && small(`more:${id}`, 'drop', 'Delete the whole comment', () => { closePopup(); v.run([v.thingStep(s, 'talks', id, null)]); this.repanel(); toast('The comment is deleted', 'Undo', () => v.undo()); })),
      one(x.by, x.when, x.text), Sheets.replies(x).map(([, by, when, text]) => one(by, when, text)), !ro && !x.done && h('div', { class: 'als-reply' }, more, go));
  },
  talked(r, c) { if (ui.isOpen()) this.on_talk(r, c); this.repanel(); },
  on_talk(r = this.view.at.r, c = this.view.at.c) {
    const v = this.view, s = v.sheet, m = v.whole(r, c), l = Sheets.talks(s).filter(([, x, p, q]) => p === m.r1 && q === m.c1), open = l.filter(([, x]) => !x.done), area = h('textarea', { rows: '3', placeholder: 'Say something about this cell', 'aria-label': 'Comment', autofocus: true, maxlength: '5000' });
    if (this.readonly && !l.length) return;
    const send = () => { const text = area.value.trim(); closePopup(); if (text) { v.setThing('talks', Sheets.tag(), { cell: v.cellId(s, m.r1, m.c1), by: this.who(), when: today(), text }, s); this.repanel(); } };
    area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
    v.grid.see(m.r1, m.c1); this.hint(null);
    popup(this.under(m.r1, m.c1), h('div', { class: 'als-talks' }, (open.length ? open : l).map((t) => this.talk(...t)), !this.readonly && !open.length && h('div', { class: 'als-reply first' }, area, h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'quiet', onclick: () => closePopup() }, 'Cancel'), h('button', { type: 'button', class: 'solid', onclick: send }, 'Comment')))), { back: v.cell.box });
  },
  talkPanel() {
    const v = this.view;
    this.panel('talks', 'Comments', () => { const l = Sheets.talks(v.sheet), open = l.filter(([, x]) => !x.done), done = l.filter(([, x]) => x.done); return [!this.readonly && h('button', { type: 'button', class: 'quiet edge', 'data-k': 'new', onclick: () => this.on_talk() }, `Comment on ${cellName(v.at.r, v.at.c)}`), !l.length && hint('There are no comments on this sheet.'), open.map((t) => this.talk(...t)), done.length > 0 && h('details', {}, h('summary', {}, `${done.length} settled`), done.map((t) => this.talk(...t)))]; });
  },

  // ---- pivot tables ---------------------------------------------------------------------------------------------------------------------------------------------------------------

  /** The pivot table that a cell belongs to: its first cell, where its data are, and what it is made of. */
  pivotAt(r = this.view.at.r, c = this.view.at.c, s = this.view.sheet) {
    const x = s?.cell(r, c), src = x?.from || x, f = src?.f, t = f && !f.wrong ? f.tree : null;
    if (t?.t !== 'call' || t.f !== 'PIVOT' || t.args[0]?.t !== 'ref' || t.args.slice(1).some((q) => q.t !== 'text' && q.t !== 'none')) return null;
    const p = f.parts.filter((q) => typeof q !== 'string')[t.args[0].i] || f.parts[t.args[0].i], q = p && p.k ? Sheets.resolve(p, src.r, src.c) : null; if (!q) return null;
    try { return { x: src, s, from: { sheet: p.s ? this.view.book.sheet(p.s) : s, ...q }, p: Sheets.pivotRead([1, 2, 3, 4, 5].map((i) => t.args[i]?.v ?? '')) }; } catch { return null; }
  },
  pivotText(from, p) { return `PIVOT(${Sheets.quoted(from.sheet.name)}!${areaName({ r1: from.r1, c1: from.c1, r2: from.r2, c2: from.c2 }).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')},${Sheets.pivotWrite(p).map((t) => (t ? `"${t.replace(/"/g, '""')}"` : '')).join(',')})`.replace(/,+\)$/, ')'); },
  setPivot(at, p) { const v = this.view, { s, x } = at; v.run([this.formulaStep(s, x.r, x.c, this.pivotText(at.from, p))]); this.repanel(); },
  newPivot() {
    const v = this.view, s = v.sheet, t = Sheets.tableAt(s, v.at.r, v.at.c); let a = t ? { ...t[1].on[0], r2: Sheets.tableBody(t[1]).r2 } : v.trimmed(v.range);
    if (!t && a.r1 === a.r2 && a.c1 === a.c2) a = v.region(a.r1, a.c1);
    if (a.r1 === a.r2 || a.c1 === a.c2) { toast('Select a table with a row of headings first'); return; }
    const heads = []; for (let c = a.c1; c <= a.c2; c++) heads.push(Sheets.shownText(s, a.r1, c).trim());
    if (heads.some((x) => !x) || new Set(heads.map((x) => x.toLowerCase())).size < heads.length) { toast('Each column needs its own heading in the first row'); return; }
    const kind = (c) => { let n = 0, d = 0, w = 0; for (let r = a.r1 + 1; r <= Math.min(a.r2, a.r1 + 200); r++) { const x = s.cell(r, c)?.val; if (typeof x === 'number') { if (Sheets.isDate(styleOf(s.styleId(r, c)).format)) d++; else n++; } else if (typeof x === 'string') w++; } return w > n + d ? 'text' : d > n ? 'date' : n ? 'number' : 'text'; }, k = heads.map((_, i) => kind(a.c1 + i)), few = (i) => { const l = new Set(); for (let r = a.r1 + 1; r <= Math.min(a.r2, a.r1 + 2000); r++) l.add(Sheets.shownText(s, r, a.c1 + i)); return l.size; };
    const words = k.map((x, i) => [x, i]).filter(([x]) => x === 'text').map(([, i]) => [i, few(i)]).sort((p, q) => p[1] - q[1]), r0 = words[0]?.[0] ?? k.indexOf('date'), v0 = k.lastIndexOf('number'), f = (i, more) => ({ name: heads[i], ...more });
    const p = { rows: r0 >= 0 ? [f(r0, k[r0] === 'date' ? { by: 'month' } : {})] : [], cols: [], values: [v0 >= 0 ? { as: 'sum', name: heads[v0] } : { as: 'count', name: heads[0] }], filters: [], totals: true, sub: true, repeat: false };
    const u = v.undos.length, from = { sheet: s, r1: a.r1, c1: a.c1, r2: a.r2, c2: a.c2 };
    this.on_new(null, this.free(`${s.name.slice(0, 80)} pivot`)); const n = v.sheet;
    v.run([this.formulaStep(n, 0, 0, this.pivotText(from, p)), { t: 'prop', s: n.id, what: 'csize', id: n.C.id(0), v: 150 }]); v.together(u); v.pick(0, 0); this.on_sheets();
    this.pivotPanel();
  },
  pivotPanel() {
    const v = this.view;
    this.panel('pivot', 'Pivot table', () => {
      const at = this.pivotAt() || (this.pivotLast && v.book.byId.has(this.pivotLast.s) ? this.pivotAt(this.pivotLast.r, this.pivotLast.c, v.book.sheet(this.pivotLast.s)) : null);
      if (!at || at.s !== v.sheet) return [h('button', { type: 'button', class: 'quiet edge', 'data-k': 'new', disabled: this.readonly, onclick: () => this.newPivot() }, 'Make one of these cells'), hint('Select a table with headings, or a cell in a pivot table that is already there.')];
      this.pivotLast = { s: at.s.id, r: at.x.r, c: at.x.c };
      const { p, from } = at, heads = []; if (from.sheet) for (let c = from.c1; c <= Math.min(from.c2, from.c1 + 199); c++) heads.push(Sheets.shownText(from.sheet, from.r1, c).trim());
      const dateish = (name) => { const i = heads.findIndex((t) => t.toLowerCase() === name.toLowerCase()); if (i < 0) return ''; for (let r = from.r1 + 1; r <= Math.min(from.r2, from.r1 + 50); r++) { const x = from.sheet.cell(r, from.c1 + i)?.val; if (typeof x === 'number') return Sheets.isDate(styleOf(from.sheet.styleId(r, from.c1 + i)).format) ? 'date' : 'number'; if (typeof x === 'string') return 'text'; } return ''; };
      const go = (change) => { const q = structuredClone(p); change(q); this.setPivot(at, q); }, ZONES = { filters: 'Only', cols: 'Columns', rows: 'Rows', values: 'Values' }, make = (zone, name) => (zone === 'values' ? { as: dateish(name) === 'number' ? 'sum' : 'count', name } : zone === 'filters' ? { name, hide: [] } : { name, ...(dateish(name) === 'date' && { by: 'month' }) });
      const put = (zone, name, i, was) => go((q) => { let one = null; if (was) [one] = q[was.zone].splice(was.i, 1); if (!zone) return; if (was?.zone === zone && was.i < i) i--; else if ((zone === 'rows' || zone === 'cols') && !was) for (const k of ['rows', 'cols']) { const j = q[k].findIndex((y) => y.name === name && !y.by); if (j >= 0) { q[k].splice(j, 1); if (k === zone && j < i) i--; } } const keep = one && (was.zone === zone || (was.zone !== 'values' && was.zone !== 'filters' && zone !== 'values' && zone !== 'filters')) ? one : make(zone, name); q[zone].splice(i, 0, keep); });
      const say = (zone, y) => (zone === 'values' ? `${Sheets.PIVOT_TOTALS[y.as]} of ${y.name}` : y.by && y.name.toLowerCase() !== y.by ? `${y.name}, ${Sheets.PIVOT_PARTS[y.by].toLowerCase()}` : y.step ? `${y.name}, steps of ${y.step}` : y.name);
      const options = (near, zone, i) => {
        const y = p[zone][i], edit = (o) => go((q) => { q[zone][i] = clean({ ...q[zone][i], ...o }); }), kind = dateish(y.name), others = Object.entries(ZONES).filter(([k]) => k !== zone);
        if (zone === 'filters') { this.pivotOnly(near, at, i, go); return; }
        const l = zone === 'values' ? ['Show', ...Object.entries(Sheets.PIVOT_TOTALS).map(([k, t]) => [t, () => edit({ as: k }), { on: y.as === k }]), null, 'As', ['The number', () => edit({ shown: null }), { on: !y.shown }], ...Object.entries(Sheets.PIVOT_SHOWN).map(([k, t]) => [t, () => edit({ shown: k }), { on: y.shown === k }])] : [...(kind === 'date' ? ['Put together by', ['Each day', () => edit({ by: null }), { on: !y.by }], ...Object.entries(Sheets.PIVOT_PARTS).map(([k, t]) => [t, () => edit({ by: k }), { on: y.by === k }]), null] : kind === 'number' ? ['Put together in steps of', ...[null, 10, 100, 1000].map((n) => [n ? String(n) : 'Each value', () => edit({ step: n }), { on: (y.step ?? null) === n }]), null] : []), 'Order', ['A to Z', () => edit({ down: null, large: null }), { on: !y.down && !y.large }], ['Z to A', () => edit({ down: true, large: null }), { on: !!y.down && !y.large }], ['Largest first', () => edit({ large: true, down: null }), { on: !!y.large }]];
        menu(near, [...l, null, ...others.map(([k, t]) => [`Move to ${t.toLowerCase()}`, () => put(k, y.name, p[k].length, { zone, i })]), i ? ['Move up', () => go((q) => { const [z] = q[zone].splice(i, 1); q[zone].splice(i - 1, 0, z); })] : false, null, ['Take it out', () => put(null, y.name, 0, { zone, i })]], { right: true });
      };
      const chip = (text, name, was) => { const el = h('div', { class: 'als-field-chip', 'data-name': name }, h('button', { type: 'button', 'data-k': was ? `${was.zone}:${was.i}` : `field:${name}`, 'aria-haspopup': was ? 'true' : null }, h('span', {}, text), was ? mark('down') : mark('add'))); if (!this.readonly) this.dragField(el, name, was, put, () => (was ? options(el, was.zone, was.i) : menu(el, Object.entries(ZONES).map(([k, t]) => [`Add to ${t.toLowerCase()}`, () => put(k, name, p[k].length)]), { right: true }))); return el; };
      const used = new Set(['rows', 'cols', 'values', 'filters'].flatMap((k) => p[k].map((y) => y.name.toLowerCase())));
      return [part('Fields', h('div', { class: 'als-fields' }, heads.map((t) => { const el = chip(t, t, null); if (used.has(t.toLowerCase())) el.classList.add('used'); return el; }))),
        Object.entries(ZONES).map(([k, t]) => h('section', { class: 'als-part' }, h('h3', {}, t), h('div', { class: 'als-zone', 'data-zone': k }, p[k].map((y, i) => chip(k === 'filters' ? `${y.name}${y.keep ? `: ${y.keep.length} chosen` : y.hide?.length ? `: without ${y.hide.length}` : y.when?.length ? ': by rule' : ''}` : say(k, y), y.name, { zone: k, i })), !p[k].length && h('p', { class: 'als-hint' }, 'Drag a field here')))),
        part('', tick('totals', 'Totals', p.totals, (on) => go((q) => { q.totals = on; })), p.rows.length + p.cols.length > 1 && tick('sub', 'Subtotals', p.sub, (on) => go((q) => { q.sub = on; })), p.rows.length > 1 && tick('repeat', 'Repeat the names in every row', p.repeat, (on) => go((q) => { q.repeat = on; }))),
        row('Data', input('from', `${Sheets.quoted(from.sheet.name)}!${areaName(from)}`, (t) => { const f = Sheets.parse(t, 0, 0, v.book.sheetId), q = !f.wrong && f.parts.length === 1 && f.parts[0].k && Sheets.resolve(f.parts[0], 0, 0); if (!q) { toast('Type an area such as Sales!A1:E50'); this.repanel(); return; } this.setPivot({ ...at, from: { sheet: f.parts[0].s ? v.book.sheet(f.parts[0].s) : from.sheet, ...q } }, p); }, { 'aria-label': 'Where the data are' })), hint('It works itself out again whenever the data change.')];
    });
  },
  /** Which values of a field a pivot table takes in. */
  pivotOnly(near, at, i, go) {
    const { from, p } = at, y = p.filters[i], heads = []; for (let c = from.c1; c <= from.c2; c++) heads.push(Sheets.shownText(from.sheet, from.r1, c).trim().toLowerCase());
    const c = from.c1 + heads.indexOf(y.name.toLowerCase()), seen = new Map(); for (let r = from.r1 + 1; r <= Math.min(from.r2, from.sheet.rows.length - 1); r++) { const t = Sheets.shownText(from.sheet, r, c); seen.set(t, (seen.get(t) || 0) + 1); }
    const l = [...seen].sort((a, b) => Sheets.textOrder(a[0], b[0])).slice(0, 1000), off = new Set(y.keep ? l.map(([t]) => t).filter((t) => !y.keep.includes(t)) : y.hide || []), box = h('div', { class: 'als-values' });
    const draw = () => { const all = h('input', { type: 'checkbox', checked: !off.size }); all.indeterminate = off.size > 0 && off.size < l.length; all.addEventListener('change', () => { off.clear(); if (!all.checked) for (const [t] of l) off.add(t); draw(); }); box.replaceChildren(h('label', {}, all, 'All'), ...l.map(([t, n]) => { const k = h('input', { type: 'checkbox', checked: !off.has(t) }); k.addEventListener('change', () => { if (k.checked) off.delete(t); else off.add(t); draw(); }); return h('label', {}, k, h('span', {}, t || '(empty)'), h('small', {}, String(n))); })); };
    draw();
    popup(near, h('div', { class: 'als-filter' }, box, h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'quiet', onclick: () => { closePopup(); go((q) => { q.filters.splice(i, 1); }); } }, 'Take it out'), h('button', { type: 'button', class: 'solid', onclick: () => { closePopup(); go((q) => { q.filters[i] = off.size * 2 > l.length ? { name: y.name, keep: l.map(([t]) => t).filter((t) => !off.has(t)) } : { name: y.name, hide: [...off] }; }); } }, 'Use it'))), { right: true, focus: false });
  },
  /** Lets a field be dragged between the parts of a pivot table. A click that doesn't move opens its menu. */
  dragField(el, name, was, put, click) {
    const b = el.querySelector('button'); let from = null, ghost = null, spot = null, gap = null;
    b.addEventListener('click', (e) => { if (el.dropped) { el.dropped = false; e.stopImmediatePropagation(); return; } click(); });
    el.addEventListener('pointerdown', (e) => { if (e.button) return; from = [e.clientX, e.clientY]; addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', lost); });
    const move = (e) => { // the window listens, so a quick hand that has left the field already is followed too
      if (!from) return;
      if (!ghost) { if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 5) return; const r = el.getBoundingClientRect(); ghost = el.cloneNode(true); ghost.classList.add('als-carried'); Object.assign(ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px' }); (el.closest('dialog') || document.body).append(ghost); el.classList.add('gone'); gap = h('i', { class: 'als-gap' }); }
      ghost.style.transform = `translate(${e.clientX - from[0]}px, ${e.clientY - from[1]}px)`;
      const zone = [...this.side.querySelectorAll('.als-zone')].find((z) => { const r = z.getBoundingClientRect(); return e.clientX >= r.left - 12 && e.clientX <= r.right + 12 && e.clientY >= r.top - 14 && e.clientY <= r.bottom + 6; });
      for (const z of this.side.querySelectorAll('.als-zone')) z.classList.toggle('over', z === zone);
      if (!zone) { gap.remove(); spot = null; return; }
      const l = [...zone.querySelectorAll('.als-field-chip')], i = l.findIndex((q) => { const r = q.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }), k = i < 0 ? l.length : i;
      spot = { zone: zone.dataset.zone, i: k }; if (l[k]) { if (gap.nextSibling !== l[k]) zone.insertBefore(gap, l[k]); } else if (l.at(-1)) l.at(-1).after(gap); else zone.prepend(gap);
    };
    const end = (e, drop) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', lost);
      if (!ghost) { from = null; return; }
      const g = ghost, to = spot, target = gap.isConnected ? gap.getBoundingClientRect() : el.getBoundingClientRect(), r = g.getBoundingClientRect(); from = ghost = spot = null; el.dropped = true; setTimeout(() => { el.dropped = false; }, 50);
      const over = () => { g.remove(); gap.remove(); el.classList.remove('gone'); for (const z of this.side.querySelectorAll('.als-zone')) z.classList.remove('over'); if (drop && (to || was)) put(to?.zone || null, name, to?.i ?? 0, was); };
      if (ui.still() || (!to && was)) over(); else g.animate([{ transform: g.style.transform }, { transform: `${g.style.transform} translate(${target.left - r.left}px, ${target.top - r.top}px)` }], { duration: 140, easing: ui.EASE }).onfinish = over;
    };
    const up = (e) => end(e, true), lost = (e) => end(e, false);
  },

  // ---- charts -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------

  editChart(id) {
    const v = this.view, x = v.sheet.charts.get(id);
    this.chartNow = id;
    if (x) requestAnimationFrame(() => { // the panel takes some room: the chart stays in sight if it fits
      const g = v.grid, s = v.sheet, a = this.panelKey === 'chart' && s.charts.has(id) && Sheets.chartSpot(s.charts.get(id)); if (!a) return;
      const w = g.w - g.headW, out = a.x + a.w + 16 - g.x - w; if (out > 0 && a.w + 16 < w) g.scrollBy(out, 0);
    });
    this.panel('chart', 'Chart', () => {
      const s = v.sheet, c = s.charts.get(this.chartNow); if (!c) { queueMicrotask(() => { if (this.panelKey === 'chart') this.closePanel(); }); return []; }
      const key = this.chartNow, now = v.book.writeChart(s, c), change = (o) => { v.run([{ t: 'prop', s: s.id, what: 'chart', id: key, v: clean({ ...now, ...o }) }]); this.charts(true); this.repanel(); }, d = c.range ? Sheets.chartData(v.book, c) : { all: [], series: [] }, type = Object.hasOwn(Sheets.CHARTS, c.type) ? c.type : 'column', part1 = type === 'pie' || type === 'ring', axes = !part1, spread = type === 'histogram', points = type === 'scatter';
      const own = (k) => (c.series && typeof c.series === 'object' && c.series[k]) || {}, series = (k, o) => { const all = { ...c.series }, x = clean({ ...own(k), ...o }); if (Object.keys(x).length) all[k] = x; else delete all[k]; change({ series: Object.keys(all).length ? all : null }); };
      const where = c.range ? (c.range.sheet !== s ? Sheets.quoted(c.range.sheet.name) + '!' : '') + areaName(c.range) : '', num = (k, name) => input(k, c[k], (t) => { if (t === '') { change({ [k]: null }); return; } const n = Sheets.readNumber(t); if (n) change({ [k]: n.v }); else this.repanel(); }, { inputmode: 'decimal', placeholder: 'Automatic', 'aria-label': name }), words = (k, name) => input(k, c[k], (t) => change({ [k]: t || null }), { placeholder: name, 'aria-label': name, maxlength: '200' });
      const opts = (near, x) => menu(near, [type === 'combo' ? 'Drawn as' : false, ...(type === 'combo' ? [['column', 'Columns'], ['line', 'Line'], ['area', 'Area']].map(([k, t]) => [t, () => series(x.key, { as: k }), { on: (own(x.key).as || (x.n ? 'line' : 'column')) === k }]) : []), type === 'combo' || type === 'line' || type === 'area' || type === 'column' ? null : false, type === 'combo' || type === 'line' || type === 'area' || type === 'column' ? ['On the axis at the right', () => series(x.key, { right: own(x.key).right ? null : true }), { on: !!own(x.key).right }] : false, null, 'Trend', ['None', () => series(x.key, { trend: null }), { on: !own(x.key).trend }], ...Object.entries(Sheets.TRENDS).map(([k, t]) => [t, () => series(x.key, { trend: k }), { on: own(x.key).trend === k }])], { right: true });
      const skip = new Set(Array.isArray(c.skip) ? c.skip.map(String) : []), flip = (k) => { if (skip.has(k)) skip.delete(k); else { if (skip.size + 1 >= d.all.length) { toast('A chart needs something to show'); return; } skip.add(k); } change({ skip: skip.size ? [...skip] : null }); };
      const r = c.range, across = c.across ?? (r ? r.c2 - r.c1 > r.r2 - r.r1 : false), save = async (kind) => { const svg = this.shapes.get(key)?.el.querySelector('.als-chart-svg'); if (!svg) return; try { const blob = await Sheets.chartPicture(svg, kind), a = h('a', { href: URL.createObjectURL(blob), download: `${(c.title || 'Chart').replace(/[\\/:*?"<>|]/g, ' ')}.${kind}` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } catch { toast('The picture couldn’t be made'); } };
      return [h('div', { class: 'als-tiles' }, Object.entries(Sheets.CHARTS).map(([k, t]) => h('button', { type: 'button', class: 'als-tile', 'data-k': `type:${k}`, 'aria-pressed': String(k === type), onclick: () => change({ type: k }) }, mark(k), t))),
        row('Title', words('title', 'None')), row('Cells', input('range', where, (t) => { const f = Sheets.parse(t, 0, 0, v.book.sheetId), p = !f.wrong && f.parts.length === 1 && f.parts[0].k && f.parts[0].k !== 'gone' ? f.parts[0] : null, q = p && Sheets.resolve(p, 0, 0); if (!q) { toast('Type an area such as A1:C9'); this.repanel(); return; } change({ range: v.book.rangeOut(s, { ...q, sheet: p.s ? v.book.sheet(p.s) : s }), skip: null }); }), small('rangenow', 'pick', 'Take the selected cells', () => { const a = v.trimmed(v.range); if (a.r1 !== a.r2 || a.c1 !== a.c2) change({ range: v.book.rangeOut(s, { sheet: s, ...a }), skip: null }); })),
        d.all.length > 0 && !spread && part(part1 ? 'What it shows' : 'Series', part1 ? hint(d.series[0] ? `${d.series[0].name}. A ${type === 'pie' ? 'pie' : 'ring'} shows one series.` : '') : null, h('div', { class: 'als-list' }, d.all.map((x) => { const tint = own(x.key).colour; return h('div', { class: skip.has(x.key) ? 'off' : null }, swatch(`tint:${x.key}`, tint || `var(--als-c${x.n % 8})`, `Colour of ${x.name}`, (b) => popup(b, ui.colours(tint, 'Automatic', (col) => series(x.key, { colour: col })))), h('button', { type: 'button', class: 'als-item', 'data-k': `s:${x.key}`, onclick: (e) => (part1 || points ? null : opts(e.currentTarget, x)) }, h('span', {}, h('strong', {}, x.name), (own(x.key).right || own(x.key).trend) && h('small', {}, [own(x.key).right && 'right axis', own(x.key).trend && 'trend'].filter(Boolean).join(', ')))), small(`eye:${x.key}`, skip.has(x.key) ? 'eyeoff' : 'eye', skip.has(x.key) ? `Show ${x.name}` : `Leave ${x.name} out`, () => flip(x.key))); }))),
        ['column', 'bar', 'area'].includes(type) && d.series.length > 1 && chips('stack', [['', type === 'area' ? 'On their own' : 'Side by side'], ['stack', 'Stacked'], ['share', 'Shares']], c.stack || '', (k) => change({ stack: k || null })),
        part('Show', tick('labels', 'Values on the marks', c.labels, (on) => change({ labels: on || null })), d.series.length > 1 && !part1 && row('Names', select('legend', [['', 'Beside the lines, or above'], ['top', 'Above'], ['none', 'Not at all']], c.legend || '', (k) => change({ legend: k || null }))), spread && row('Steps', num('bins', 'How many steps'))),
        axes && h('details', { open: this.axesOpen || null, ontoggle: (e) => { this.axesOpen = e.currentTarget.open; } }, h('summary', { 'data-k': 'axes' }, 'Axes'), words('xTitle', type === 'bar' ? 'Title at the side' : 'Title below'), words('yTitle', 'Title of the values'), d.series.some((x) => own(x.key).right) && words('rTitle', 'Title at the right'), !spread && row('From', num('min', 'From')), !spread && row('To', num('max', 'To')), !spread && tick('log', 'Each step ten times the last', c.log, (on) => change({ log: on || null }))),
        h('details', {}, h('summary', { 'data-k': 'data' }, 'How the cells are read'), tick('across', 'Each row is a series', across, (on) => change({ across: on })), tick('heads', across ? 'The first column has names' : 'The first row has names', c.heads ?? d.all.some((x) => x.head), (on) => change({ heads: on })), tick('first', across ? 'The first row has the steps below' : 'The first column has the steps below', c.first ?? !!d.labelsAt, (on) => change({ first: on }))),
        part('', h('button', { type: 'button', class: 'quiet edge', 'data-k': 'png', onclick: () => save('png') }, 'Save as a picture'), h('button', { type: 'button', class: 'quiet', 'data-k': 'svg', onclick: () => save('svg') }, 'As SVG')),
        h('button', { type: 'button', class: 'quiet als-away', 'data-k': 'delete', onclick: () => { v.run([{ t: 'prop', s: s.id, what: 'chart', id: key, v: null }]); this.charts(true); this.closePanel(); toast('The chart is deleted', 'Undo', () => v.undo()); } }, 'Delete the chart')];
    });
  },
});
Object.assign(Sheets, { panelParts: { row, part, input, select, tick, chips, swatch, small, hint, sample, clean, LOOKS, PASTEL } });
})();
