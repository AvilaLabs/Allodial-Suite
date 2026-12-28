// Everything the program can do as one list that can be searched: on Ctrl+/, and on a / in an empty line. Also the things that fill an
// empty document.
'use strict';
(() => {
  const D = Docs, F = D.format, E = D.edit, { Around, ui: { p, pic, key, num, still, EASE, STYLES, DRAW }, tools: { prefs, prefer } } = D;

  // ---- what an empty document can start with ----------------------------------------------------------------------------------

  const T = (text, a = {}, l) => F.para(F.newId(), F.shape(a), text ? text.split('**').flatMap((t, i) => (t ? [F.run(t, F.look({ ...l, ...(i % 2 ? { b: 1 } : {}) }))] : [])) : []);
  const today = () => new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
  const grid = (rows, widths, a) => { const cols = widths.map((w) => ({ id: F.newId(), w, a: F.col({}) })); return { id: F.newId(), kind: 'table', a: F.table(a), cols, rows: rows.map((r) => ({ id: F.newId(), a: F.row({}), looks: {}, cells: r.map((c) => (Array.isArray(c) ? c : [T(c)])) })) }; };
  const STARTS = {
    Letter: ['A letter with your address, theirs and the date', () => ({ blocks: [T('Your name', { align: 'right' }, { b: 1 }), T('Street and number', { align: 'right' }), T('Postcode and town', { align: 'right' }), T(''), T('Name of the recipient'), T('Street and number'), T('Postcode and town'), T(''), T(today(), { align: 'right' }), T(''), T('**What the letter is about**'), T(''), T('Dear …,'), T(''), T('Say what you want in the first sentence. Then explain it, with one thought in each paragraph.'), T(''), T('Yours sincerely'), T(''), T(''), T('Your name')], styles: { normal: { below: 0, line: 1.4 } } })],
    Report: ['Title, contents, headings, a table and page numbers', () => ({ blocks: [T('Title of the report', { style: 'title' }), T(`Your name, ${today()}`, { style: 'subtitle' }), F.mark('toc', { levels: 2 }), T('Summary', { style: 'h1' }), T('What was looked at, what came out, and what should be done now. Someone who reads only this paragraph should know enough.'), T('Background', { style: 'h1' }), T('Why this was done, and what was known before.'), T('What was found', { style: 'h1' }), T('The first finding', { style: 'h2' }), T('Say it in one sentence, and then show what it rests on.'), grid([['What', 'Before', 'Now'], ['', '', ''], ['', '', '']], [200, 100, 100], { head: 1, lines: 'rows' }), T('Table 1. What the numbers are', { style: 'caption' }), T('What to do', { style: 'h1' }), T('The first step, who does it, and by when.', { list: 'number' }), T('The second step.', { list: 'number' })], footer: ['{title}', '', '{page}'], first: 1 })],
    Notes: ['Who was there, what was said, and what is to be done', () => ({ blocks: [T('Notes', { style: 'title' }), T(today(), { style: 'subtitle' }), T('**Who was there:** '), T('What it was about', { style: 'h2' }), T('', { list: 'bullet' }), T('What was decided', { style: 'h2' }), T('', { list: 'bullet' }), T('To do', { style: 'h2' }), T('What, who, by when', { list: 'check' }), T('', { list: 'check' })] })],
    CV: ['One page about your work and what you have learned', () => {
      const job = (when, what, where, did) => [[T(when, {}, { color: '#737373' })], [T(`**${what}**, ${where}`), ...did.map((t) => T(t, { list: 'bullet' }))]];
      return { blocks: [T('Your name', { style: 'title' }), T('Town, phone, name@example.org', { style: 'subtitle' }), T('Two sentences about what you do well, and what you are looking for.'), T('Work', { style: 'h2' }), grid([job('2022 to now', 'What you are', 'where', ['Something you did, and what came of it', 'With a number, if there is one']), job('2018 to 2022', 'What you were', 'where', ['The one thing to know about it'])], [110, 390], { lines: 'none' }), T('Learning', { style: 'h2' }), grid([job('2014 to 2018', 'What you learned', 'where', [])], [110, 390], { lines: 'none' }), T('Also', { style: 'h2' }), T('Languages, tools, and what you do when you aren’t working.')], styles: { h2: { color: '#11604f', above: 14 } }, page: { size: 'a4', margins: [20, 22, 18, 22] } };
    }],
  };

  /** An empty document with one of these in it. */
  function started(doc, name) {
    const t = STARTS[name][1]();
    return { ...doc, blocks: F.whole(t.blocks), ...(t.styles ? { styles: F.readStyles(t.styles) } : {}), ...(t.footer ? { footer: F.three(t.footer) } : {}), ...(t.first ? { first: 1 } : {}), ...(t.page ? { page: F.page({ ...t.page, size: doc.page.size }) } : {}) };
  }
  D.starts = Object.entries(STARTS).map(([name, [what]]) => ({ name, what, make: () => F.write(started(F.read(D.blank()), name)) }));

  // ---- finding a command ------------------------------------------------------------------------------------------------------------

  /** How well some letters fit a name: the beginning of a word is best, letters spread over the name are worst. 0 is not at all. */
  function fits(q, name, also = '') {
    q = q.toLowerCase(); name = name.toLowerCase();
    if (!q) return 1;
    if (name.startsWith(q)) return 100 - name.length / 100;
    const words = q.split(/\s+/).filter(Boolean), starts = (s, w) => s.startsWith(w) || s.includes(' ' + w);
    if (words.every((w) => starts(name, w))) return 80 - name.length / 100;
    if (words.every((w) => starts(name, w) || starts(also, w))) return 60 - name.length / 100;
    if (name.includes(q)) return 40 - name.length / 100;
    let i = -1, gaps = 0;
    for (const c of q.replace(/\s/g, '')) { const n = name.indexOf(c, i + 1); if (n < 0) return 0; if (n > i + 1) gaps++; i = n; }
    return q.length > 2 && gaps < q.length / 2 + 1 ? 10 - gaps : 0;
  }

  Object.assign(Around.prototype, {
    /** All there is, as { name, group, icon, keys, run, off, on, also: other words for it, put: whether it's something to put in }. */
    commands() {
      const { ed } = this, d = (n, ...a) => () => ed.do(n, ...a), here = E.placeOf(ed.doc, ed.sel.h.id), t = E.tableAt(ed.doc, ed.sel.h.id), flat = !!here.story || !!t, a = E.get(ed.doc, ed.sel.h.id).a, look = ed.now(), any = !E.shut(ed.sel), out = [], n = this.edits().size;
      const add = (group, list) => { for (const [name, run, o = {}] of list) if (name) out.push({ name, run, group, ...o }); };
      const read = [['Find', () => this.findOpen(), { keys: 'Ctrl+F', icon: 'search' }], ['Word count', () => this.count(), { also: 'letters pages time goal', icon: 'list' }], ['Headings at the side', () => this.outline(), { on: !!this.side, icon: 'outline', also: 'outline navigation' }], ['Print or save as PDF', () => this.print(), { keys: 'Ctrl+P', also: 'export' }], ...[['Word', 'docx'], ['Markdown', 'md'], ['web page', 'html'], ['plain text', 'txt']].map(([x, k]) => [`Download as ${x}`, () => this.download(k), { also: `export save ${k}` }]), ['Keyboard', () => this.keys(), { also: 'shortcuts help' }]];
      if (ed.readonly) { add('Document', read); return out; }
      add('Put in', [
        ...[['h1', 'Heading 1', '1', '#'], ['h2', 'Heading 2', '2', '##'], ['h3', 'Heading 3', '3', '###']].map(([s, x, k, sign]) => [x, d('setStyle', s), { icon: 'heading', keys: `Ctrl+Alt+${k}`, sign, put: 1, on: a.style === s }]),
        ['Bulleted list', d('toggleList', 'bullet'), { icon: 'bullet', keys: 'Ctrl+Shift+8', sign: '-', put: 1, on: a.list === 'bullet' }], ['Numbered list', d('toggleList', 'number'), { icon: 'number', keys: 'Ctrl+Shift+7', sign: '1.', put: 1, on: a.list === 'number' }], ['Checklist', d('toggleList', 'check'), { icon: 'check', keys: 'Ctrl+Shift+9', sign: '[]', put: 1, on: a.list === 'check', also: 'to do task tick' }],
        ['Table', () => this.sizesOf(ed.boxOf(ed.sel.h) || ed.root), { icon: 'table', put: 1, off: flat, also: 'grid' }], ['Picture', () => this.pickPic(), { icon: 'picture', put: 1, also: 'image photo' }], ['Equation', () => this.equation(), { icon: 'equation', keys: 'Ctrl+Alt+E', sign: Coin.on ? undefined : '$$', put: 1, also: 'maths formula' }],
        ['Quote', d('setStyle', 'quote'), { icon: 'quote', sign: '>', put: 1, on: a.style === 'quote' }], ['Code', d('setStyle', 'code'), { icon: 'code', sign: '```', put: 1, on: a.style === 'code' }], ['Line across', d('addRule'), { icon: 'rule', sign: '---', put: 1, off: flat, also: 'divider separator' }], ['Page break', d('addBreak'), { icon: 'breaks', keys: 'Ctrl+Enter', put: 1, off: flat }],
        ['Table of contents', d('addToc'), { icon: 'contents', put: 1, off: flat, also: 'headings list' }], ['Footnote', () => this.note(), { icon: 'note', keys: 'Ctrl+Alt+F', put: 1, off: !!here.story }], ['Link', () => this.link(), { icon: 'link', keys: 'Ctrl+K', put: 1 }], ['Today’s date', () => { ed.apply(E.type(ed.doc, ed.sel, today())); ed.focus(); }, { icon: 'date', put: 1 }],
        ['Header', () => this.margin(this.pageHere(), true), { off: ed.flowing, also: 'top every page' }], ['Footer', () => this.margin(this.pageHere(), false), { off: ed.flowing, also: 'bottom every page' }], ['Page numbers', () => { ed.apply({ doc: { ...ed.doc, footer: F.three([ed.doc.footer[0], '{page}', ed.doc.footer[2]]) }, sel: ed.sel }, 'edit', { follow: false }); for (const [k, s] of ed.sheets) ed.sheet(s, k); ed.focus(); }, {}]]);
      add('Text', [['Bold', () => ed.look('b'), { icon: 'bold', keys: 'Ctrl+B', on: look.b }], ['Italic', () => ed.look('i'), { icon: 'italic', keys: 'Ctrl+I', on: look.i }], ['Underline', () => ed.look('u'), { icon: 'underline', keys: 'Ctrl+U', on: look.u }], ['Strike through', () => ed.look('s'), { keys: 'Ctrl+Shift+X', on: look.s }], ['Code in a line', () => ed.look('code'), { keys: 'Ctrl+E', on: look.code }], ['Raised', () => ed.look('up', 'super'), { keys: 'Ctrl+.', on: look.up === 'super', also: 'superscript' }], ['Lowered', () => ed.look('up', 'sub'), { keys: 'Ctrl+,', on: look.up === 'sub', also: 'subscript' }],
        ['Letters with serifs', () => ed.look('font', look.font === 'serif' ? null : 'serif'), { on: look.font === 'serif', also: 'font' }], ['Letters of a typewriter', () => ed.look('font', look.font === 'mono' ? null : 'mono'), { on: look.font === 'mono', also: 'font monospace' }],
        ['Text colour', () => this.colours(this.b.colour, 'color', D.ui.COLOURS), { icon: 'colour' }], ['Highlight', () => this.colours(this.b.mark, 'mark', D.ui.MARKS), { icon: 'mark' }], ['Clear formatting', () => ed.plain(), { keys: 'Ctrl+\\', also: 'plain remove' }],
        ['All capitals', d('changeCase', 'upper'), { off: !any, also: 'uppercase' }], ['All small letters', d('changeCase', 'lower'), { off: !any, also: 'lowercase' }], ['Capital at each word', d('changeCase', 'title'), { off: !any }]]);
      add('Paragraph', [...STYLES.filter(([s]) => !/^(h[123]|quote|code)$/.test(s || '')).map(([s, x, k]) => [x, d('setStyle', s), { on: a.style === s, keys: k && `Ctrl+Alt+${k}` }]), ['Change how styles look', () => this.looks(), { also: 'font size design' }],
        ...[[undefined, 'On the left', 'L', 'left'], ['center', 'Centred', 'E', 'center'], ['right', 'On the right', 'R', 'right'], ['justify', 'Justified', 'J', 'justify']].map(([v, x, k, icon]) => [x, () => ed.paras(() => ({ align: v })), { icon, keys: `Ctrl+Shift+${k}`, on: a.align === v, also: 'align' }]), ...[[undefined, 'Usual line spacing'], [1.15, 'Tight lines'], [1.8, 'Wide lines'], [2.2, 'Double lines']].map(([v, x]) => [x, () => ed.paras(() => ({ line: v })), { on: a.line === v, also: 'spacing' }]),
        ['More indent', d('indent', 1), { keys: 'Ctrl+]' }], ['Less indent', d('indent', -1), { keys: 'Ctrl+[' }], ['Move up', d('shift', -1), { keys: 'Alt+Shift+↑' }], ['Move down', d('shift', 1), { keys: 'Alt+Shift+↓' }]]);
      if (t) add('Table', [['Row above', d('addRow', -1)], ['Row below', d('addRow', 1)], ['Column on the left', d('addColumn', -1)], ['Column on the right', d('addColumn', 1)], ['Sort, smallest first', d('sortRows', 1), { off: !E.canSort(t.t) }], ['Sort, largest first', d('sortRows', -1), { off: !E.canSort(t.t) }], ['First row is a header', d('setTable', { head: t.t.a?.head ? undefined : 1 }), { on: t.t.a?.head }], ['Make one cell of them', d('joinCells'), { off: !E.span(ed.doc, ed.sel).table, also: 'merge' }], ['Split into single cells', d('splitCells'), { off: !E.canSplit(ed.doc, ed.sel) }], ['Columns of the same width', d('evenColumns')], ['Delete row', d('dropRow')], ['Delete column', d('dropColumn')], ['Delete table', d('dropTable')]].map((x) => [x[0], x[1], { icon: 'table', ...x[2] }]));
      add('Review', [['Comment', () => this.comment(), { icon: 'comment', keys: 'Ctrl+Alt+M' }], ['Suggest instead of change', () => this.suggesting(), { icon: 'review', keys: 'Ctrl+Alt+S', on: ed.suggesting, also: 'track changes mode' }], ['Next suggestion', () => this.toEdit(1), { off: !n }], ['Accept all suggestions', () => this.settle(() => true, true), { off: !n }], ['Refuse all suggestions', () => this.settle(() => true, false), { off: !n, also: 'reject' }], ['Compare with when you opened it', () => this.compare(F.write(ed.had[0]), 'when you opened it'), { off: ed.had[0].blocks === ed.doc.blocks, also: 'versions difference' }], ['Compare with a file', () => this.compareFile(), { also: 'versions difference' }], ['Settled comments', () => this.settled(), {}]]);
      add('Document', [['Undo', () => { ed.undo(); ed.focus(); }, { icon: 'undo', keys: 'Ctrl+Z', off: !ed.undos.length }], ['Redo', () => { ed.redo(); ed.focus(); }, { icon: 'redo', keys: 'Ctrl+Y', off: !ed.redos.length }], ['Find and replace', () => this.findOpen(true), { keys: 'Ctrl+H' }], ['Page setup', () => this.setup(), { also: 'margins size columns paper sideways' }], [this.write && 'Writing mode', () => this.write(), { icon: 'write', keys: 'Ctrl+Shift+F', on: this.writes, also: 'full screen quiet focus distraction' }], [this.addCard && 'Note beside the text', () => this.addCard(), { icon: 'pin', keys: 'Ctrl+Alt+N', also: 'sticky floating card draw' }], [this.addCard && ed.doc.cards.size && 'Hide the notes', () => this.hideCards(), { keys: 'Ctrl+Alt+H', on: prefs.cards === false, also: 'show sticky' }], ['Keep the line in the middle', () => this.typewriter(), { on: ed.typewriter, also: 'typewriter scrolling' }], ['Smart quotes and dashes', () => prefer('smart', !prefs.smart), { on: prefs.smart }], ['Small bar at the selection', () => prefer('mini', !prefs.mini), { on: prefs.mini }], ...read]);
      add('Start with', Object.keys(STARTS).map((x) => [x, () => this.startWith(x), { off: !ed.root.hasAttribute('data-empty'), also: 'template' }]));
      return out;
    },
    /** The same commands under the names that people know from other programs, as [name, lines for a menu]. */
    menus() {
      const all = this.commands(), one = (name) => all.find((c) => c.name === name), line = (c) => c && [c.name, c.run, c.on, null, { keys: c.keys && key(c.keys), off: c.off }], of = (...names) => names.map((n) => (n === '-' ? n : line(one(n)))), group = (g, not) => all.filter((c) => c.group === g && !not?.test(c.name)).map(line);
      const kinds = /^(Heading \d|Bulleted list|Numbered list|Checklist|Quote|Code)$/, table = group('Table');
      return [
        ['File', [...of('Page setup', 'Print or save as PDF'), ...all.filter((c) => c.name.startsWith('Download as')).map(line)]],
        ['Edit', [...of('Undo', 'Redo', '-', 'Find and replace', '-', 'Smart quotes and dashes'), ['$$ becomes ₿', () => { Coin.on = !Coin.on; this.ed.focus(); }, Coin.on]]],
        ['View', of('Headings at the side', 'Word count', 'Hide the notes', '-', 'Writing mode', 'Keep the line in the middle', 'Small bar at the selection', '-', 'Keyboard')],
        ['Insert', [...group('Put in', kinds), line(one('Note beside the text'))]],
        ['Text', group('Text')], ['Paragraph', [...all.filter((c) => c.group === 'Put in' && kinds.test(c.name)).map(line), '-', ...group('Paragraph')]],
        ['Table', table.length ? table : [line(one('Table'))]], ['Review', group('Review')],
      ];
    },
    pageHere() { const { ed } = this; return Math.floor(ed.layout.find(E.placeOf(ed.doc, ed.sel.h.id), ed.sel.h.at) / ed.layout.g.cols) * ed.layout.g.cols; },
    async download(k) { try { if (k === 'docx' && this.ed.doc.blocks.some((b) => b.kind === 'toc')) this.ed.layout.run(); this.give(await D.exports[k](F.write(this.ed.doc), this.ed.file.name || 'Document', { page: (id) => this.ed.layout.sheetOf(id) }), `${this.ed.file.name || 'Document'}.${k}`); } catch (e) { this.say(e.message); } },

    /** One command as a line of a list. */
    item(c, act) { return h('button', { type: 'button', role: 'option', id: 'docs-c-' + F.newId(), tabindex: -1, 'aria-selected': 'false', onclick: () => act(c) }, h('span', { class: 'icon', html: DRAW[c.icon] || ICON[c.icon] || '' }), h('span', { class: 'name' }, c.name), c.on ? h('span', { class: 'dot', 'aria-label': 'on' }) : null, c.small && h('small', {}, c.small), !c.small && c.keys && h('small', {}, key(c.keys))); },
    mark(list, i, input) { const all = [...list.querySelectorAll('button')]; all.forEach((b, k) => b.setAttribute('aria-selected', String(k === i))); all[i]?.scrollIntoView({ block: 'nearest' }); if (all[i]) input?.setAttribute('aria-activedescendant', all[i].id); },
    palette() {
      const { ed } = this;
      if (this.command) { this.command.close(); return; }
      this.shut();
      const all = this.commands().filter((c) => !c.off), heads = E.headings(ed.doc).map((x) => ({ name: x.text, group: 'Go to', icon: 'heading', run: () => ed.go({ id: x.id, at: 0 }) })).concat(this.cardList?.() || []);
      const input = h('input', { placeholder: 'What do you want to do?', 'aria-label': 'What do you want to do?', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'docs-commands', spellcheck: 'false', autocapitalize: 'off' }), list = h('div', { class: 'list', role: 'listbox', id: 'docs-commands' });
      let shown = [], at = 0;
      const act = (c) => { box.close(); ed.focus(); this.recent = [c.name, ...(this.recent || []).filter((n) => n !== c.name)].slice(0, 4); c.run(); };
      const draw = () => {
        const q = input.value.trim(), by = new Map();
        if (q) {
          shown = [...all, ...heads].map((c) => [fits(q, c.name, `${c.also || ''} ${c.group.toLowerCase()}`), c]).filter(([n]) => n).sort((a, b) => b[0] - a[0]).slice(0, 12).map(([, c]) => c);
          shown.push({ name: `Find “${q}” in the text`, group: '', icon: 'search', run: () => { this.findOpen(); this.find.words.value = q; this.look(true); } });
          by.set('', shown);
        } else {
          const last = (this.recent || []).map((n) => all.find((c) => c.name === n)).filter(Boolean);
          if (last.length) by.set('Lately', last);
          for (const c of all) if (!last.includes(c)) (by.get(c.group) || by.set(c.group, []).get(c.group)).push(c);
          if (heads.length) by.set('Go to', heads.slice(0, 30));
          shown = [...by.values()].flat();
        }
        list.replaceChildren(...[...by].flatMap(([g, l]) => [g && h('h3', {}, g), ...l.map((c) => this.item(c, act))].filter(Boolean)));
        at = 0; this.mark(list, at, input); list.scrollTop = 0;
      };
      const box = h('dialog', { class: 'docs-palette', 'aria-label': 'All commands' }, h('div', { class: 'ask' }, pic('search'), input), list);
      input.addEventListener('input', draw);
      box.addEventListener('keydown', (e) => {
        e.stopPropagation();
        const n = shown.length, to = { ArrowDown: at + 1, ArrowUp: at - 1 + n, PageDown: Math.min(n - 1, at + 8), PageUp: Math.max(0, at - 8) }[e.key];
        if (to !== undefined) { e.preventDefault(); at = to % n; this.mark(list, at, input); }
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (shown[at]) act(shown[at]); }
        if (e.key === 'Escape' || (e.key === '/' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); box.close(); }
      });
      list.addEventListener('pointermove', (e) => { const b = e.target.closest('button'), i = b ? [...list.querySelectorAll('button')].indexOf(b) : -1; if (i >= 0 && i !== at) { at = i; for (const x of list.querySelectorAll('[aria-selected=true]')) x.setAttribute('aria-selected', 'false'); b.setAttribute('aria-selected', 'true'); input.setAttribute('aria-activedescendant', b.id); } });
      box.addEventListener('pointerdown', (e) => { if (e.target === box) { const r = box.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) box.close(); } });
      box.addEventListener('close', () => { box.remove(); this.command = null; if (!ed.shut && !this.find && !this.popped && !document.activeElement?.closest('.docs-note')) ed.focus(); });
      ed.root.append(box);
      this.command = box;
      draw();
      box.showModal();
      input.focus();
    },

    // ---- a / in an empty line -----------------------------------------------------------------------------------------------------------------

    slash(id) {
      const { ed } = this;
      this.unslash();
      const list = h('div', { class: 'docs-pop docs-slash', role: 'listbox', 'aria-label': 'Put in' });
      list.addEventListener('pointerdown', (e) => e.preventDefault());
      ed.root.append(list);
      this.slashed = { id, list, at: 0, all: this.commands().filter((c) => c.put && !c.off).map((c) => ({ ...c, small: c.sign, keys: undefined })), shown: [] };
      this.slashing();
      if (!still()) list.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
    },
    unslash() { this.slashed?.list.remove(); this.slashed = null; ed_(this).removeAttribute('aria-activedescendant'); },
    /** What was typed since the / decides what is left in the list. */
    slashing() {
      const s = this.slashed, { ed } = this;
      if (!s) return;
      const b = E.get(ed.doc, s.id), text = b ? F.plain(b.runs) : '';
      if (text[0] !== '/' || ed.sel.h.id !== s.id || !E.shut(ed.sel) || ed.sel.h.at !== text.length || text.length > 30) return this.unslash();
      const q = text.slice(1);
      if (s.q === q) return;
      s.q = q;
      s.shown = q ? s.all.map((c) => [fits(q, c.name, c.also), c]).filter(([n]) => n).sort((x, y) => y[0] - x[0]).map(([, c]) => c) : s.all;
      if (!s.shown.length) return q.length > 3 || /\s/.test(q) ? this.unslash() : void (s.list.hidden = true);
      s.list.hidden = false;
      s.at = 0;
      s.list.replaceChildren(...s.shown.map((c) => this.item(c, () => this.slashPick(c))));
      this.mark(s.list, 0, ed.edit);
      const r = ed.boxOf(ed.sel.h), t = s.list.offsetHeight;
      if (!s.up && r.bottom + t + 14 > innerHeight && r.top - t - 8 > 0) s.up = true;
      Object.assign(s.list.style, { left: `${Math.max(8, Math.min(r.left - 12, innerWidth - s.list.offsetWidth - 8))}px`, top: s.up ? `${r.top - t - 8}px` : `${r.bottom + 6}px` });
    },
    slashPick(c) {
      const { ed } = this, { id } = this.slashed, b = E.get(ed.doc, id);
      this.unslash();
      ed.apply(E.remove(ed.doc, { a: { id, at: 0 }, h: { id, at: F.length(b.runs) } }));
      ed.focus();
      c.run();
    },
    /** Keys that belong to a list that is open while the text keeps the cursor. */
    keyFirst(e, k) {
      const s = this.slashed;
      if (s && !s.list.hidden && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const n = s.shown.length;
        if (k === 'ArrowDown' || k === 'ArrowUp') { s.at = (s.at + (k === 'ArrowDown' ? 1 : n - 1)) % n; this.mark(s.list, s.at, this.ed.edit); return true; }
        if (k === 'Enter' || k === 'Tab') { this.slashPick(s.shown[s.at]); return true; }
      }
      if (k === 'Escape') { if (s) { this.unslash(); return true; } if (this.mini?.kind === 'text') { this.byHand = false; this.float(); return true; } if (this.writes && !this.ed.pic && !E.placeOf(this.ed.doc, this.ed.sel.h.id).story) { this.write(false); return true; } }
      return false;
    },

    // ---- an empty document ----------------------------------------------------------------------------------------------------------------------

    startWith(name) {
      const { ed } = this, doc = started(ed.doc, name);
      const first = E.places(doc).all[0], b = E.blockAt(doc, first);
      ed.apply({ doc, sel: { a: { id: b.id, at: 0 }, h: { id: b.id, at: F.length(b.runs) } } });
      for (const [k, s] of ed.sheets) ed.sheet(s, k);
      ed.resize(); ed.show(); ed.focus();
    },
    /** What an empty page offers. It goes with the first letter. */
    offerStarts() {
      const { ed } = this, bare = ed.root.hasAttribute('data-empty') && !ed.readonly;
      if (!bare) { if (this.starts) { this.starts.remove(); this.starts = null; } return; }
      if (!this.starts) {
        this.starts = h('div', { class: 'docs-starts' }, h('span', {}, 'or start with'), Object.entries(STARTS).map(([n, [says]]) => h('button', { type: 'button', title: says, onclick: () => this.startWith(n) }, n)));
        this.starts.addEventListener('pointerdown', (e) => e.preventDefault());
        ed.over.append(this.starts);
      }
      const e = ed.edit.querySelector('.para');
      if (!e) return;
      // While the window opens it is drawn a little smaller, and that is not the place to measure in.
      const r = e.getBoundingClientRect(), d = ed.desk.getBoundingClientRect(), k = ed.scale * (ed.root.getBoundingClientRect().width / ed.root.offsetWidth || 1), css = `left:${Math.round((r.left - d.left) / k)}px;top:${Math.round((r.top - d.top) / k) + 44}px`;
      if (this.starts.style.cssText !== css) this.starts.style.cssText = css;
    },

    typewriter() { const { ed } = this; if (this.writes) return this.writeLook({ middle: !this.writeAs.middle }); ed.typewriter = !ed.typewriter; ed.high = null; ed.show({ follow: true }); ed.focus(); },
  });
  const ed_ = (a) => a.ed.edit;

  Around.more.push(function (ed) {
    ed.on('slash', (id) => this.slash(id));
    ed.on('selection', () => this.slashing());
    ed.on('drawn', () => this.offerStarts());
    ed.listen(ed.edit, 'blur', () => { if (this.slashed) this.unslash(); });
    ed.listen(ed.root, 'keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === '/' && !e.target.closest('.docs-edit, dialog')) { e.preventDefault(); this.palette(); } });
  });
})();
