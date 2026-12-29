// What stands next to what is selected: a small bar at words, a picture or cells, the handles of a table, cutting a picture, equations,
// what somebody suggested, and how the styles look.
'use strict';
(() => {
  const D = Docs, F = D.format, E = D.edit, M = D.merging, { Around, ui: { p, pic, key, num, many, still, when, EASE, STYLES, COLOURS, MARKS, DRAW }, tools: { quiet, prefs, prefer } } = D;
  const box = (d) => `<rect x="3" y="6" width="7" height="7" rx="1.2" ${line}/><path ${line} d="${d}"/>`;
  Object.assign(DRAW, {
    aside: svg(20, `<rect x="3" y="5.6" width="6.4" height="6.4" rx="1.2" ${line}/><path ${line} d="M12.5 6.2h4.5M12.5 9h4.5M12.5 11.8h4.5M3 15.2h14"/>`), beside: svg(20, `<rect x="10.6" y="5.6" width="6.4" height="6.4" rx="1.2" ${line}/><path ${line} d="M3 6.2h4.5M3 9h4.5M3 11.8h4.5M3 15.2h14"/>`), inline: svg(20, `<rect x="6.6" y="7" width="6.8" height="6" rx="1.2" ${line}/><path ${line} d="M3 3.8h14M3 13h.8M16.2 13h.8M3 16.4h14"/>`),
    crop: p('M6 2.8V14h11.2M2.8 6H14v11.2'), caption: p('M3.5 3.5h13v8.6h-13zM5.5 16h9'), describe: p('M2.6 10S5.4 5.2 10 5.2 17.4 10 17.4 10 14.6 14.8 10 14.8 2.6 10 2.6 10Z', `<circle cx="10" cy="10" r="2.1" ${line}/>`), bin: p('M3.5 5.5h13M8 5.3V3.5h4v1.8M5.2 5.8l.7 10.7h8.2l.7-10.7'),
    join: p('M3 4h14v12H3zM6 10h2.6M14 10h-2.6M7.4 8.6 8.8 10l-1.4 1.4M12.6 8.6 11.2 10l1.4 1.4'), fill: p('m8.6 3.4 6 6-5 5a1.5 1.5 0 0 1-2.1 0L3.6 10.500a1.5 1.5 0 0 1 0-2.100zM4 9.600h10.400M16.4 12.600s1.3 1.7 1.3 2.600a1.3 1.3 0 0 1-2.6 0c0-.9 1.3-2.6 1.3-2.600Z'), dots: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><g fill="currentColor"><circle cx="5" cy="10" r="1.3"/><circle cx="10" cy="10" r="1.3"/><circle cx="15" cy="10" r="1.3"/></g></svg>`,
    yes: p('m4.5 10.5 3.6 3.6 7.4-8.2'), equation: p('M14.5 4.500h-8l4.2 5.5-4.2 5.500h8M14.5 4.500v1.600M14.5 15.500v-1.6'), rule: p('M3 10h14'), breaks: p('M5 3v4h10V3M5 17v-4h10v4M3 10h2M7.5 10h1.700M11 10h1.700M15 10h2'), contents: p('M3.5 5h8M14.5 5h2M3.5 10h8M14.5 10h2M3.5 15h8M14.5 15h2'), note: p('M3.5 5h9M3.5 9h13M3.5 13h7M15.5 3.200v3.6'), heading: p('M5 4v12M14 4v12M5 10h9'), quote: p('M4 4.500v11M8 6h8.500M8 10h8.500M8 14h5'), code: p('m7 6-4 4 4 4M13 6l4 4-4 4'), date: p('M3.5 5h13v11.500h-13zM3.5 8.500h13M7 3.200V6M13 3.200V6'),
  });

  Object.assign(DRAW, {
    format: p('M2.500 14.500 6.500 5l4 9.500M3.900 11.300h5.200M13.200 6h4.300M13.200 10h4.300M13.200 14h4.300'), strike: p('M3.500 10h13M13.600 6.400C13 5 11.700 4.300 10 4.300c-2 0-3.500 1-3.500 2.700 0 .9.400 1.600 1.200 2.100M6.200 13.400c.500 1.500 1.900 2.300 3.800 2.300 2.200 0 3.700-1 3.700-2.800 0-.5-.1-.9-.3-1.300'),
    raise: p('m3.500 7 6 8.500M9.500 7l-6 8.500M13 5.200c.3-1.600 3-1.500 3 .1 0 1.200-3 2-3 3.400h3.200'), lower: p('m3.500 4.500 6 8.500M9.500 4.500l-6 8.500M13 12.700c.3-1.600 3-1.500 3 .1 0 1.200-3 2-3 3.400h3.200'), minus: p('M4.500 10h11'),
    indent: p('M3.500 4.500h13M9.500 8.200h7M9.500 11.800h7M3.500 15.500h13M3.500 7.800l2.500 2.200-2.500 2.200'), outdent: p('M3.500 4.500h13M9.500 8.200h7M9.500 11.800h7M3.500 15.500h13M6 7.800 3.500 10 6 12.200'),
    download: p('M10 3.500v9M6.200 9l3.800 3.800L13.800 9M4 16.500h12'), print: p('M6 7V3.500h8V7M6 14H3.500V7h13v7H14M6 11.500h8v5H6z'), clear: p('M5 4.500h10M10 4.500l-1.500 7M4 16.500h6M12.500 11.500l4 4M16.500 11.500l-4 4'), coin: p('M7 5h4.200a2.400 2.400 0 0 1 0 4.800H7zM7 9.800h4.900a2.600 2.600 0 0 1 0 5.200H7zM8.600 5V3M11 5V3M8.600 17v-2M11 17v-2'), spelling: p('m3 11.500 3-7.500 3 7.500M4 9h4M11.500 11.500l2 2 4-4.500M3.500 16c1-1 2-1 3 0s2 1 3 0 2-1 3 0'),
  });

  const thin = (n) => parseFloat(n.toFixed(2));
  const more = {
    // ---- the small bar ------------------------------------------------------------------------------------------------------------

    /** What the small bar would be for: 'text', 'pic', 'cells' or nothing. */
    kindOf() {
      const { ed } = this;
      if (ed.readonly || this.pulling || this.cutting || this.popped || this.draft || this.find || ed.composing) return '';
      if (ed.pic) return E.thingAt(ed.doc, ed.pic)?.pic ? 'pic' : '';
      if (E.shut(ed.sel)) return '';
      const s = ed.sel.a.id !== ed.sel.h.id && E.span(ed.doc, ed.sel);
      if (s?.table) return 'cells';
      return this.byHand && prefs.mini && !Hand.on && !ed.writing && document.activeElement === ed.edit ? 'text' : '';
    },
    float() {
      const kind = this.kindOf(), { ed } = this;
      if (!kind) { if (this.mini) { this.mini.remove(); this.mini = null; } return; }
      if (this.mini?.kind !== kind) {
        const was = this.mini;
        was?.remove();
        this.mini = h('div', { class: 'docs-mini', 'data-kind': kind, role: 'toolbar', 'aria-label': { text: 'Selected text', pic: 'Picture', cells: 'Cells' }[kind] }, this[`${kind}Bar`]());
        this.mini.kind = kind;
        this.mini.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
        ed.root.append(this.mini);
        if (!still()) this.mini.animate([{ opacity: 0, transform: 'translateY(4px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: EASE });
      }
      this.placeMini();
      const set = (n, v) => { const b = this.mini.querySelector(`[data-do="${n}"]`); if (b) b.setAttribute('aria-pressed', String(!!v)); };
      if (kind === 'text') { const a = ed.now(); set('bold', a.b); set('italic', a.i); set('underline', a.u); set('link', a.link); set('mark', a.mark); this.mini.firstChild.firstChild.textContent = STYLES.find(([s]) => s === E.get(ed.doc, ed.sel.h.id).a.style)[1]; }
      if (kind === 'pic') { const o = E.thingAt(ed.doc, ed.pic), al = E.get(ed.doc, ed.pic.id).a.align || 'left'; for (const n of ['left', 'center', 'right']) set(n, !o.side && al === n); set('aside', o.side === 'left'); set('beside', o.side === 'right'); set('crop', o.crop); set('describe', o.alt); }
    },
    placeMini() {
      if (Hand.on) return; // there it lies above the bar
      const { ed, mini } = this, root = ed.root.getBoundingClientRect(), view = ed.scroller.getBoundingClientRect();
      let r;
      if (mini.kind === 'pic') r = this.box?.getBoundingClientRect(); else if (mini.kind === 'cells') { const all = [...ed.edit.querySelectorAll('td.in')].map((e) => e.getBoundingClientRect()); if (all.length) r = { left: Math.min(...all.map((q) => q.left)), right: Math.max(...all.map((q) => q.right)), top: Math.min(...all.map((q) => q.top)), bottom: Math.max(...all.map((q) => q.bottom)) }; } else {
        const s = getSelection(), all = s.rangeCount ? [...s.getRangeAt(0).getClientRects()].filter((q) => q.width > 0 && q.bottom > view.top && q.top < view.bottom) : [];
        if (all.length) { const top = Math.min(...all.map((q) => q.top)), row = all.filter((q) => q.top < top + 8); r = { left: Math.min(...row.map((q) => q.left)), right: Math.max(...row.map((q) => q.right)), top, bottom: Math.max(...all.map((q) => q.bottom)) }; }
      }
      if (!r || r.bottom < view.top + 4 || r.top > view.bottom - 4) { mini.style.visibility = 'hidden'; return; }
      const w = mini.offsetWidth, t = mini.offsetHeight, { touch } = this, above = r.top - t - 10, y = above > view.top + 4 && !touch ? above : r.bottom + 10 + t < view.bottom ? r.bottom + (touch ? 24 : 10) : Math.max(view.top + 8, above);
      mini.style.cssText = `left:${Math.round(Math.max(view.left + 8, Math.min((r.left + r.right - w) / 2, view.right - w - 16)) - root.left)}px;top:${Math.round(y - root.top)}px`;
    },
    mb(name, label, act, k, o = {}) { return h('button', { type: 'button', 'aria-label': label, title: k ? `${label}  ${key(k)}` : label, 'data-do': name, onclick: (e) => act(e.currentTarget), ...o }, o.html ? null : pic(o.draw || name)); },
    textBar() {
      const { ed } = this, b = this.mb.bind(this);
      return [h('button', { type: 'button', class: 'wide', title: 'Paragraph style', 'aria-haspopup': 'true', onclick: (e) => this.styles(e.currentTarget) }, h('span'), h('span', { class: 'icon down', html: DRAW.down })), h('i'),
        b('bold', 'Bold', () => ed.look('b'), 'Ctrl+B'), b('italic', 'Italic', () => ed.look('i'), 'Ctrl+I'), b('underline', 'Underline', () => ed.look('u'), 'Ctrl+U'), b('mark', 'Highlight', (e) => this.colours(e, 'mark', MARKS)), h('i'),
        b('link', 'Link', () => this.link(), 'Ctrl+K'), b('comment', 'Comment', () => this.comment(), 'Ctrl+Alt+M')];
    },
    picBar() {
      const { ed } = this, b = this.mb.bind(this), thing = (o) => { const { pic: spot } = ed; ed.apply({ doc: E.setThing(ed.doc, spot, o).doc, sel: ed.sel }, 'edit', { follow: false }); ed.focus(); };
      if (Hand.on) return this.handPic(thing);
      const align = (a) => () => { const { pic: spot } = ed; let { doc } = ed; doc = E.setThing(doc, spot, { side: undefined }).doc; ed.apply({ ...E.paras(doc, ed.sel, () => ({ align: a })), sel: ed.sel }, 'edit', { follow: false }); ed.focus(); };
      return [b('left', 'On the left', align(undefined)), b('center', 'In the middle', align('center')), b('right', 'On the right', align('right')), h('i'), b('aside', 'Text to the right of it', () => thing({ side: 'left' })), b('beside', 'Text to the left of it', () => thing({ side: 'right' })), h('i'),
        b('crop', 'Cut off the edges', () => this.cut()), b('caption', 'Caption', () => { ed.apply(E.addCaption(ed.doc, ed.pic)); ed.focus(); }), b('describe', 'Describe it for people who can’t see it', () => this.describe()), h('i'), b('bin', 'Delete', () => { ed.apply(E.remove(ed.doc, ed.sel)); ed.focus(); })];
    },
    cellsBar() {
      const { ed } = this, b = this.mb.bind(this);
      return [E.canSplit(ed.doc, ed.sel) ? b('join', 'Split into single cells', () => ed.do('splitCells')) : b('join', 'Make one cell of them', () => ed.do('joinCells')), b('fill', 'Color of the cells', (e) => this.cellColours(e)), h('i'), b('bold', 'Bold', () => ed.look('b'), 'Ctrl+B'), b('left', 'Alignment', (e) => this.aligns(e)), h('i'), b('dots', 'More', (e) => this.tables(e))];
    },
    cellColours(near) {
      const { ed } = this, now = E.cellLook(ed.doc, ed.sel).fill, set = (fill) => { this.shut(); ed.do('lookCells', { fill }); };
      const all = h('div', { class: 'docs-colours' }, MARKS.map(([n, c]) => h('button', { type: 'button', 'aria-label': n, title: n, 'aria-pressed': String(c === now), style: `background:${D.draw.wash(c)}`, onclick: () => set(c) })), h('button', { type: 'button', class: 'none', onclick: () => set(undefined) }, 'No color'));
      all.addEventListener('keydown', (k) => { const l = [...all.children], to = l.indexOf(document.activeElement) + ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[k.key] ?? NaN); if (to === to) { k.preventDefault(); l[Math.max(0, Math.min(l.length - 1, to))].focus(); } });
      this.pop(near, all);
    },
    /** Shows which cells are selected as cells and not as the words in them. */
    pick() {
      const { ed } = this, s = !E.shut(ed.sel) && ed.sel.a.id !== ed.sel.h.id && E.span(ed.doc, ed.sel), on = new Set();
      if (s?.table) { const t = s.table; for (const g of ed.edit.querySelectorAll(`table[data-id="${t.id}"]`)) for (const c of g.querySelectorAll('tbody:not(.again) td')) if (c.r + c.down > s.r0 && c.r <= s.r1 && c.c + c.across > s.c0 && c.c <= s.c1) on.add(c); }
      for (const c of ed.edit.querySelectorAll('td.in')) if (!on.has(c)) c.classList.remove('in');
      for (const c of on) c.classList.add('in');
      ed.root.toggleAttribute('data-cells', on.size > 0);
    },

    // ---- tables ------------------------------------------------------------------------------------------------------------------------

    /** Everything about a table. `part` is 'row' or 'col' if the menu was opened at one of them. */
    tables(near, part) {
      const { ed } = this, t = E.tableAt(ed.doc, ed.sel.h.id), d = (n, ...a) => () => ed.do(n, ...a);
      if (!t) return;
      const { a = {}, rows, cols } = t.t, sort = E.canSort(t.t), s = E.span(ed.doc, ed.sel), several = s?.table && (s.r1 > s.r0 || s.c1 > s.c0), split = E.canSplit(ed.doc, ed.sel);
      const row = [['Row above', d('addRow', -1)], ['Row below', d('addRow', 1)], part === 'row' ? ['Move up', d('shift', -1), { off: !t.r, keys: 'Alt+Shift+↑' }] : 0, part === 'row' ? ['Move down', d('shift', 1), { off: t.r === rows.length - 1, keys: 'Alt+Shift+↓' }] : 0];
      const col = [['Column on the left', d('addColumn', -1)], ['Column on the right', d('addColumn', 1)], part === 'col' ? ['Move to the left', d('shiftColumn', -1), { off: !t.c }] : 0, part === 'col' ? ['Move to the right', d('shiftColumn', 1), { off: t.c === cols.length - 1 }] : 0];
      const order = [['Sort, smallest first', d('sortRows', 1), { off: !sort }], ['Sort, largest first', d('sortRows', -1), { off: !sort }]];
      const cell = [several && !split ? ['Make one cell of them', d('joinCells')] : 0, split ? ['Split into single cells', d('splitCells')] : 0, ['Color', () => this.cellColours(near), { stays: true }]];
      const look = [['First row is a header', d('setTable', { head: a.head ? undefined : 1 }), { on: !!a.head }], ['Lines everywhere', d('setTable', { lines: undefined }), { on: !a.lines }], ['Lines between rows', d('setTable', { lines: 'rows' }), { on: a.lines === 'rows' }], ['Every other row gray', d('setTable', { lines: 'bands' }), { on: a.lines === 'bands' }], ['No lines', d('setTable', { lines: 'none' }), { on: a.lines === 'none' }]];
      const across = E.cellLook(ed.doc, ed.sel).across, high = [['Text at the top', d('lookCells', { across: undefined }), { on: !across }], ['Text in the middle', d('lookCells', { across: 'middle' }), { on: across === 'middle' }], ['Text at the bottom', d('lookCells', { across: 'bottom' }), { on: across === 'bottom' }]];
      const lines = part === 'row' ? [...row, null, ...cell, !t.r ? look[0] : 0, null, ['Delete row', d('dropRow')]] : part === 'col' ? [...col, null, ...order, null, ...cell, ['Columns of the same width', d('evenColumns')], null, ['Delete column', d('dropColumn')]]
        : [...row, ...col, null, ...cell, ...order, ['Columns of the same width', d('evenColumns')], null, ...look, null, ...high, null, ['Delete row', d('dropRow')], ['Delete column', d('dropColumn')], ['Delete table', d('dropTable')]];
      this.menu(near, lines.filter((l) => l !== 0));
    },
    /** The handles beside the row and above the column that the pointer is in, and a plus at the end of both. */
    grips(e) {
      const { ed } = this;
      if (ed.readonly || this.pulling || e.buttons) return;
      if (e.target.closest?.('.docs-grip')) return;
      const td = e.target.closest?.('.docs-edit td'), grid = td?.closest('table');
      if (!td || td.none) {
        const g = this.grip; if (!g) return;
        const r = g.grid.isConnected && g.grid.getBoundingClientRect();
        if (r && e.clientX > r.left - 30 && e.clientX < r.right + 30 && e.clientY > r.top - 30 && e.clientY < r.bottom + 30) return;
        this.dropGrips(); return;
      }
      if (this.grip?.td === td && this.grip.grid === grid) return;
      this.showGrips(grid, td);
    },
    dropGrips() { const g = this.grip; if (!g) return; this.grip = null; for (const b of Object.values(g.b)) { b.tabIndex = -1; b.remove(); } },
    showGrips(grid, td) {
      const { ed } = this;
      if (!this.grip) {
        const make = (cls, label, act) => { const b = h('button', { type: 'button', class: 'docs-grip ' + cls, 'aria-label': label, title: label, tabindex: -1 }, cls.startsWith('plus') ? pic('add') : null); b.addEventListener('pointerdown', (e) => act(e, b)); ed.over.append(b); if (!still()) b.animate([{ opacity: 0 }, { opacity: 1 }], 120); return b; };
        this.grip = { b: { row: make('row', 'Row', (e, b) => this.dragLine(e, b, 'row')), col: make('col', 'Column', (e, b) => this.dragLine(e, b, 'col')), down: make('plus down', 'Add a row', (e) => this.addAt(e, 'row')), right: make('plus right', 'Add a column', (e) => this.addAt(e, 'col')) } };
      }
      Object.assign(this.grip, { grid, td });
      const d = ed.desk.getBoundingClientRect(), k = ed.scale, g = grid.getBoundingClientRect(), c = td.getBoundingClientRect(), put = (b, l, t, w, q) => { b.style.cssText = `left:${thin((l - d.left) / k)}px;top:${thin((t - d.top) / k)}px;width:${thin(w / k)}px;height:${thin(q / k)}px`; }, { row, col, down, right } = this.grip.b;
      put(row, g.left - 14 * k, c.top, 10 * k, c.height); put(col, c.left, g.top - 14 * k, c.width, 10 * k);
      const last = grid.r1 === grid.b.rows.length;
      put(down, g.left, g.bottom + 3 * k, g.width, 14 * k); put(right, g.right + 3 * k, g.top, 14 * k, g.height);
      down.hidden = !last;
    },
    /** The cursor goes into a cell of the table, as everything that is done to rows and columns starts there. */
    into(t, r, c) { const at = E.regionsOf(t)?.at; if (at) while (at[r][c] === 0) { if (c && at[r][c - 1] !== null) c--; else if (r) r--; else break; } this.ed.sel = E.caret(t.rows[r].cells[c][0].id); this.ed.closeGroup(); },
    addAt(e, what) {
      e.preventDefault();
      const { ed } = this, t = this.grip.grid.b;
      this.into(t, t.rows.length - 1, t.cols.length - 1);
      this.dropGrips();
      ed.do(what === 'row' ? 'addRow' : 'addColumn', 1);
    },
    /** A click opens the menu, and pulling moves the row or the column. */
    dragLine(e, b, what) {
      if (e.button) return;
      e.preventDefault();
      const { ed } = this, { grid, td } = this.grip, t = grid.b, row = what === 'row', from = row ? td.r : td.c, pos = row ? 'clientY' : 'clientX', free = !E.regionsOf(t);
      this.into(t, td.r, td.c);
      const n = row ? t.rows.length : t.cols.length, first = row && t.a?.head ? 1 : 0, cells = [...grid.querySelectorAll('tbody:not(.again) td')], lines = [];
      for (const c of cells) { const i = row ? c.r : c.c, q = c.getBoundingClientRect(); lines[i] ??= row ? [q.top, q.bottom] : [q.left, q.right]; }
      let to = from, moving = false;
      const mark = h('div', { class: 'docs-drop' }), d = ed.desk.getBoundingClientRect(), g = grid.getBoundingClientRect(), k = ed.scale;
      b.setPointerCapture(e.pointerId);
      const move = (m) => {
        if (!moving) { if (Math.abs(m[pos] - e[pos]) < 5 || !free || from < first) return; moving = this.pulling = true; ed.over.append(mark); for (const c of cells) if ((row ? c.r : c.c) === from) c.classList.add('lifted'); }
        const off = m[pos] - e[pos], mid = (lines[from][0] + lines[from][1]) / 2 + off;
        b.style.translate = row ? `0 ${off / k}px` : `${off / k}px 0`;
        to = first;
        lines.forEach((l, i) => { if (i >= first && mid > (l[0] + l[1]) / 2) to = i + (i < from ? 1 : 0); });
        to = Math.min(n - 1, Math.max(first, to));
        const l = lines[to]; if (!l) return;
        const at = to > from ? l[1] : l[0];
        mark.style.cssText = row ? `left:${(g.left - d.left) / k}px;top:${(at - d.top) / k - 1}px;width:${g.width / k}px;height:2px` : `top:${(g.top - d.top) / k}px;left:${(at - d.left) / k - 1}px;height:${g.height / k}px;width:2px`;
      };
      const end = (m) => {
        for (const [n2, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) b.removeEventListener(n2, f);
        mark.remove(); b.style.translate = ''; this.pulling = false;
        for (const c of cells) c.classList.remove('lifted');
        if (!moving) { ed.focus(); this.tables(b, what); return; }
        if (m.type === 'pointercancel' || to === from) return;
        let o = { doc: ed.doc, sel: ed.sel };
        for (let i = 0; i < Math.abs(to - from); i++) o = row ? E.shift(o.doc, o.sel, Math.sign(to - from)) : E.shiftColumn(o.doc, o.sel, Math.sign(to - from));
        this.dropGrips(); ed.apply(o); ed.focus();
      };
      for (const [n2, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) b.addEventListener(n2, f);
    },

    // ---- cutting a picture -----------------------------------------------------------------------------------------------------------------

    cut() {
      const { ed } = this, spot = ed.pic, o = spot && E.thingAt(ed.doc, spot);
      if (!o?.pic) return;
      const c = [...(o.crop || [0, 0, 0, 0])], W = o.w / (1 - c[1] - c[3]), H = o.h / (1 - c[0] - c[2]), r = this.box.getBoundingClientRect(), d = ed.desk.getBoundingClientRect(), k = ed.scale;
      this.cutting = true; this.box.hidden = true; this.float();
      const left = (r.left - d.left) / k - c[3] * W, top = (r.top - d.top) / k - c[0] * H;
      const window_ = h('div', { class: 'window' }, ['t', 'r', 'b', 'l', 'tl', 'tr', 'bl', 'br'].map((n) => h('b', { class: n, 'data-n': n }))), full = h('div', { class: 'docs-cut', tabindex: 0, role: 'application', 'aria-label': 'Cut off the edges. Pull them, then press Enter.' }, h('img', { src: ed.url(o.pic), alt: '' }), window_);
      full.style.cssText = `left:${left}px;top:${top}px;width:${W}px;height:${H}px`;
      const show = () => { window_.style.cssText = `top:${c[0] * 100}%;right:${c[1] * 100}%;bottom:${c[2] * 100}%;left:${c[3] * 100}%`; };
      const stop = new AbortController(), done = (yes) => {
        stop.abort(); full.remove(); bar.remove(); this.cutting = false; if (this.box) this.box.hidden = false;
        if (yes) { const q = c.map((x) => Math.round(x * 1e4) / 1e4), none = q.every((x) => x < 0.003); ed.apply({ doc: E.setThing(ed.doc, spot, { crop: none ? undefined : q, w: W * (1 - c[1] - c[3]), h: H * (1 - c[0] - c[2]) }).doc, sel: ed.sel }, 'edit', { follow: false }); }
        ed.focus(); this.float();
      };
      const bar = h('div', { class: 'docs-mini' }, h('button', { type: 'button', class: 'word', onclick: () => { c.fill(0); show(); } }, 'Show all of it'), h('button', { type: 'button', class: 'word', onclick: () => done(false) }, 'Cancel'), h('button', { type: 'button', class: 'word on', onclick: () => done(true) }, 'Done'));
      window_.addEventListener('pointerdown', (e) => {
        const n = e.target.dataset.n || 'move', was = [...c];
        e.preventDefault(); full.focus({ preventScroll: true });
        const min = 0.05, lim = (v, a, b) => Math.max(a, Math.min(b, v));
        const move = (m) => {
          const x = (m.clientX - e.clientX) / k / W, y = (m.clientY - e.clientY) / k / H;
          if (n === 'move') { const mx = lim(x, -was[3], was[1]), my = lim(y, -was[0], was[2]); c[3] = was[3] + mx; c[1] = was[1] - mx; c[0] = was[0] + my; c[2] = was[2] - my; }
          if (n.includes('t')) c[0] = lim(was[0] + y, 0, 1 - was[2] - min); if (n.includes('b')) c[2] = lim(was[2] - y, 0, 1 - was[0] - min);
          if (n.includes('l')) c[3] = lim(was[3] + x, 0, 1 - was[1] - min); if (/r/.test(n)) c[1] = lim(was[1] - x, 0, 1 - was[3] - min);
          show();
        }, end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); };
        addEventListener('pointermove', move); addEventListener('pointerup', end);
      });
      full.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
        const step = { ArrowUp: [2, 0.02], ArrowDown: [0, 0.02], ArrowLeft: [1, 0.02], ArrowRight: [3, 0.02] }[e.key];
        if (step) { e.preventDefault(); c[step[0]] = Math.max(0, Math.min(0.9 - c[(step[0] + 2) % 4], c[step[0]] + (e.shiftKey ? -1 : 1) * step[1])); show(); }
      });
      document.addEventListener('pointerdown', (e) => { if (!full.contains(e.target) && !bar.contains(e.target)) done(true); }, { capture: true, signal: stop.signal });
      show();
      ed.over.append(full); ed.root.append(bar);
      const root = ed.root.getBoundingClientRect(), f = full.getBoundingClientRect(), view = ed.scroller.getBoundingClientRect();
      bar.style.cssText = `left:${Math.max(8, (f.left + f.right - bar.offsetWidth) / 2 - root.left)}px;top:${Math.min(view.bottom - root.top - 50, f.bottom - root.top + 10)}px`;
      full.focus({ preventScroll: true });
    },

    // ---- equations ----------------------------------------------------------------------------------------------------------------------------

    /** Writes an equation in a simple line of text, and shows what becomes of it. */
    equation(spot) {
      const { ed } = this;
      if (ed.readonly) return;
      const old = spot ? E.thingAt(ed.doc, spot).eq : E.shut(ed.sel) || ed.sel.a.id !== ed.sel.h.id ? '' : E.textIn(ed.doc, ed.sel), { sel } = ed;
      const see = h('div', { class: 'see', 'aria-live': 'polite' }), area = h('textarea', { rows: 1, spellcheck: 'false', autocapitalize: 'off', 'data-plain': '', 'aria-label': 'Equation', placeholder: 'For example a^2 + b^2 = c^2' });
      area.value = old;
      const draw = () => { if (area.value.trim()) see.innerHTML = D.math.draw(area.value, true).svg; else see.replaceChildren(h('span', {}, 'It is shown here while you write')); };
      const parts = [['a/b', '(|)/()'], ['x^2', '^(|)'], ['x_1', '_(|)'], ['sqrt(x)', 'sqrt(|)'], ['sum_(i=1)^n', 'sum_(|)^()'], ['int_a^b', 'int_(|)^()'], ['lim_x', 'lim_(|)'], ['[a, b; c, d]', '[|, ; , ]'], ['pi', 'pi '], ['alpha', 'alpha '], ['theta', 'theta '], ['Delta', 'Delta '], ['oo', 'oo '], ['+-', ' +- '], ['<=', ' <= '], ['!=', ' != '], ['~~', ' ~~ '], ['->', ' -> ']];
      const keys = h('div', { class: 'keys' }, parts.map(([show, put]) => h('button', { type: 'button', title: show, 'aria-label': show, html: D.math.draw(show).svg, onclick: () => {
        const a = area.selectionStart, z = area.selectionEnd, inner = area.value.slice(a, z), text = put.replace('|', inner), i = put.indexOf('|');
        area.setRangeText(text, a, z, 'end');
        if (i >= 0) { const at = inner ? a + text.length : a + i; area.setSelectionRange(at, at); }
        area.focus(); draw();
      } })));
      const save = () => {
        const eq = area.value.trim();
        this.shut();
        if (spot) ed.apply(eq ? { doc: E.setThing(ed.doc, spot, { eq }).doc, sel: E.caret(spot.id, spot.at + 1) } : E.remove(ed.doc, { a: spot, h: { id: spot.id, at: spot.at + 1 } }));
        else if (eq) ed.apply(E.addEquation(ed.doc, sel, eq));
        ed.focus();
      };
      area.addEventListener('input', draw);
      area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); } });
      draw();
      const at = spot ? this.box : ed.boxOf(E.ordered(ed.doc, sel)[0]);
      this.pop(at || ed.root, h('div', { class: 'docs-eq' }, see, keys, h('div', { class: 'line' }, area, h('button', { type: 'button', class: 'solid', onclick: save }, spot ? 'Change' : 'Insert'))), { floats: true, focus: false });
      if (this.popped) this.popped.from = null;
      area.focus({ preventScroll: true });
      area.setSelectionRange(area.value.length, area.value.length);
    },

    // ---- what was suggested ---------------------------------------------------------------------------------------------------------------------

    /** Every suggested edit by its name. Only looked for again when the document is another one. */
    edits() { const { doc } = this.ed; if (this.editsOf !== doc) { this.editsOf = doc; this.allEdits = new Map(doc.suggestions.size ? E.edits(doc).map((e) => [e.id, e]) : []); } return this.allEdits; },
    editHere() { const { ed } = this, { a } = ed.sel; if (!ed.doc.suggestions.size) return null; const { runs } = E.get(ed.doc, a.id), r = F.slice(runs, Math.max(0, a.at - 1), a.at)[0] || F.slice(runs, a.at, a.at + 1)[0], id = r && (r.a.added || r.a.removed || r.a.changed); return id ? 's:' + id : null; },
    settle(which, yes) {
      const { ed } = this, doc = E.settleAll(ed.doc, which, yes);
      this.talking = null;
      ed.apply({ doc, sel: E.inside(doc, { a: M.follows(ed.doc, doc, ed.sel.a), h: M.follows(ed.doc, doc, ed.sel.h) }) }, 'edit', { follow: false, direct: true });
      this.stale = true; this.soon();
    },
    edit(s) {
      const { ed } = this, id = 's:' + s.id, short = (t) => { const x = t.replace(/¶/g, ' ').trim(); return x.length > 90 ? x.slice(0, 88) + '…' : x; }, a = short(s.added), r = short(s.removed);
      const what = a && r ? [h('del', {}, r), ' ', h('ins', {}, a)] : a ? ['Add ', h('ins', {}, a)] : r ? ['Take out ', h('del', {}, r)] : s.added ? ['A new paragraph'] : s.removed ? ['Join two paragraphs'] : ['Look different'];
      const e = h('div', { class: 'docs-card edit', role: 'article', 'aria-label': 'Suggestion', tabindex: 0 }, h('div', { class: 'by' }, s.by && h('strong', {}, s.by), h('span', {}, s.at ? when(s.at) : '')), h('p', {}, what),
        ed.readonly ? null : h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { this.settle((x) => x === s.id, true); ed.focus(); } }, 'Accept'), h('button', { type: 'button', onclick: () => { this.settle((x) => x === s.id, false); ed.focus(); } }, 'Refuse')));
      const open = () => { if (this.talking !== id) { this.talking = id; this.cards(); } };
      e.addEventListener('pointerdown', open); e.addEventListener('focus', open);
      return e;
    },
    suggesting() { const { ed } = this; ed.suggesting = !ed.suggesting; ed.closeGroup(); ed.root.toggleAttribute('data-suggesting', ed.suggesting); this.say(ed.suggesting ? 'From now on you only suggest changes' : 'From now on you change the text itself'); this.soon(); ed.focus(); },
    toEdit(d) {
      const { ed } = this, all = [...this.edits().values()], n = all.length;
      if (!n) return this.say('Nothing is suggested');
      const i = all.findIndex((e) => 's:' + e.id === this.talking), e = all[i < 0 ? (d > 0 ? all.findIndex((x) => !E.before(ed.doc, x.p, ed.sel.h)) + n * 2 : n - 1) % n : (i + d + n) % n] || all[0];
      this.talking = 's:' + e.id;
      ed.go({ id: e.p.id, at: e.p.at + (e.added || e.removed ? 1 : 0) });
      this.talking = 's:' + e.id; this.cards();
    },
    reviews(near) {
      const { ed } = this, n = this.edits().size, done = [...ed.doc.comments.values()].filter((c) => c.done).length, any = ed.doc.comments.size + n > 0;
      this.menu(near, [['Suggest instead of change', () => this.suggesting(), { on: ed.suggesting, keys: 'Ctrl+Alt+S' }], null,
        ['Next suggestion', () => this.toEdit(1), { off: !n, stays: true }], ['Previous suggestion', () => this.toEdit(-1), { off: !n, stays: true }], [n ? `Accept all ${num(n)}` : 'Accept all', () => this.settle(() => true, true), { off: !n }], [n ? `Refuse all ${num(n)}` : 'Refuse all', () => this.settle(() => true, false), { off: !n }], null,
        ['Comment', () => this.comment(), { stays: true, keys: 'Ctrl+Alt+M' }], any ? [ed.showTalk ? 'Hide the margin' : 'Show the margin', () => { ed.showTalk = !ed.showTalk; const top = ed.anchor(); ed.resize(); ed.show({ top }); this.cards(); }] : 0, ['Settled comments', () => this.settled(), { off: !done, stays: true }], null,
        ['Compare with when you opened it', () => this.compare(F.write(ed.had[0]), 'when you opened it'), { stays: true, off: ed.had[0].blocks === ed.doc.blocks }], ['Compare with a file', () => this.compareFile(), { stays: true }]].filter((l) => l !== 0), { end: true });
    },
    settled() {
      const { ed } = this, all = [...ed.doc.comments].filter(([, c]) => c.done);
      const list = h('div', { class: 'docs-settled' }, all.map(([id, c]) => h('div', {}, h('div', { class: 'by' }, c.by && h('strong', {}, c.by), h('span', {}, c.at ? when(c.at) : '')), h('p', {}, c.text), c.replies.map((r) => h('p', { class: 'answer' }, r.text)), ed.readonly ? null : h('button', { type: 'button', class: 'quiet edge', onclick: () => { d.close(); ed.apply({ doc: E.setComment(ed.doc, id, { done: undefined }), sel: ed.sel }, 'edit', { follow: false }); } }, 'Open again'))));
      const d = this.dialog('Settled comments', all.length ? list : h('p', {}, 'There are none.'), h('div', { class: 'actions end' }, h('button', { class: 'solid', type: 'button', onclick: () => d.close() }, 'Close')));
    },
    compareFile() {
      const i = h('input', { type: 'file', accept: '.aldoc,.docx,.md,.markdown,.txt', onchange: async () => {
        const f = i.files[0], [, n, end = ''] = /^(.*?)(?:\.([a-z0-9]+))?$/i.exec(f.name), kind = end.toLowerCase(), b = new Uint8Array(await f.arrayBuffer());
        try { if (kind !== 'aldoc' && !D.imports[kind]) throw new Error('Docs can compare with .aldoc, .docx, .md and .txt files.'); this.compare(kind === 'aldoc' ? b : await D.imports[kind](b, n), n); } catch (e) { this.say(e.message); }
      } });
      i.click();
    },
    /** What was added and taken out since `old`. It lies over the document until it is closed, and changes nothing. */
    compare(old, name) {
      const { ed } = this;
      let doc;
      try { doc = D.review.compare(F.read(old), ed.doc, {}); } catch (e) { this.say(e.message); return; }
      const all = E.edits(doc);
      if (!all.length) { this.say('There is no difference'); return; }
      const stage = h('div', { class: 'pane' }), says = h('span', { 'aria-live': 'polite' }), top = document.activeElement;
      const over = h('section', { class: 'docs-compare', 'aria-label': 'Comparison' }, h('header', {}, h('h2', {}, `Compared with ${name}`), says, h('button', { type: 'button', class: 'quiet', onclick: () => go(-1) }, 'Previous'), h('button', { type: 'button', class: 'quiet', onclick: () => go(1) }, 'Next'), h('button', { type: 'button', class: 'solid', onclick: () => shut() }, 'Close')), stage);
      let at = -1;
      const adds = all.filter((e) => e.added).length, gone = all.filter((e) => e.removed).length;
      const say = () => { says.textContent = at < 0 ? [adds && `${num(adds)} added`, gone && `${num(gone)} taken out`, !adds && !gone && `${num(all.length)} look different`].filter(Boolean).join(', ') : `${num(at + 1)} of ${num(all.length)}`; };
      const go = (d) => { at = at < 0 ? (d > 0 ? 0 : all.length - 1) : (at + d + all.length) % all.length; const { p: q, id } = all[at], { editor } = view; editor.around.talking = 's:' + id; editor.reveal(q, true); editor.draw(editor.range()); editor.around.cards(); say(); };
      const shut = () => { over.removeEventListener('keydown', keys, true); view.close(); over.remove(); this.over = null; (top?.isConnected ? top : ed.edit).focus({ preventScroll: true }); };
      const keys = (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); shut(); } };
      over.addEventListener('keydown', keys);
      ed.root.append(over);
      this.over = over;
      const view = D.open(stage, { name: ed.file.name, readonly: true, read: async () => F.write(doc) }, { focus: false, ready: () => { say(); go(1); } });
      if (!still()) over.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
      over.querySelector('.solid').focus();
    },

    // ---- how styles look --------------------------------------------------------------------------------------------------------------------------

    looks(which) {
      const { ed } = this;
      let name = which || E.get(ed.doc, ed.sel.h.id).a.style || 'normal';
      const USUAL = { normal: { size: 11 }, title: { size: 26, above: 0 }, subtitle: { size: 14 }, h1: { size: 20 }, h2: { size: 15 }, h3: { size: 12 }, h4: { size: 11 }, quote: { size: 11 }, code: { size: 10 }, caption: { size: 9 } };
      const now = () => ed.doc.styles[name] || {}, change = (c) => { const top = ed.anchor(); ed.apply({ doc: E.setStyles(ed.doc, name, c), sel: ed.sel }, 'style', { top, follow: false }); draw(); };
      const list = h('div', { class: 'names', role: 'listbox', 'aria-label': 'Styles' }, STYLES.map(([s, n]) => h('button', { type: 'button', role: 'option', 'data-s': s || 'normal', class: 'is-' + (s || 'normal'), onclick: () => { name = s || 'normal'; draw(); } }, n))), side = h('div', { class: 'form' });
      const pick = (label, all, v, f) => h('div', { class: 'docs-pick', role: 'group', 'aria-label': label }, all.map(([x, n, ic]) => h('button', { type: 'button', 'aria-pressed': String(v === x), title: ic ? n : null, 'aria-label': ic ? n : null, onclick: () => f(x) }, ic ? pic(ic) : n)));
      const number = (label, k, usual, min, max) => h('label', {}, label, h('input', { type: 'number', min, max, step: k === 'size' ? 0.5 : 1, value: now()[k] ?? '', placeholder: usual ?? '', onchange: (e) => change({ [k]: e.target.value === '' ? undefined : +e.target.value }) }));
      // What a style is without any change, asked of the browser.
      const plain = () => { const b = F.para('x', F.shape(name === 'normal' ? {} : { style: name }), []), e = D.draw.paragraph(b, {}, ed.draws), box = h('div', { class: 'docs-measure docs-text' }, e); ed.root.append(box); const s = getComputedStyle(e), size = parseFloat(s.fontSize), pt = (v) => String(Math.round(parseFloat(v) * 0.75)), out = { line: String(Math.round(parseFloat(s.lineHeight) / size * 100) / 100), above: name === 'title' ? '0' : pt(s.paddingTop), below: pt(s.paddingBottom) }; box.remove(); return out; };
      const draw = () => {
        const usual = plain(), a = now(), focus = side.contains(document.activeElement) ? [...side.querySelectorAll('button, input')].indexOf(document.activeElement) : -1;
        for (const b of list.children) b.setAttribute('aria-selected', String(b.dataset.s === name));
        const flag = (k, n, ic) => h('button', { type: 'button', 'aria-pressed': String(!!a[k]), title: n, 'aria-label': n, onclick: () => change({ [k]: a[k] ? undefined : 1 }) }, pic(ic));
        side.replaceChildren(pick('Letters', [['sans', 'Plain'], ['serif', 'With serifs'], ['mono', 'Typewriter']], a.font || (name === 'code' ? 'mono' : 'sans'), (v) => change({ font: v === (name === 'code' ? 'mono' : 'sans') && name === 'normal' ? undefined : v })),
          h('div', { class: 'both' }, h('div', { class: 'docs-pick' }, flag('b', 'Bold', 'bold'), flag('i', 'Italic', 'italic'), flag('u', 'Underline', 'underline')), pick('Alignment', [['left', 'Left', 'left'], ['center', 'Center', 'center'], ['right', 'Right', 'right'], ['justify', 'Justified', 'justify']], a.align || 'left', (v) => change({ align: v === 'left' ? undefined : v }))),
          h('div', { class: 'four' }, number('Size', 'size', USUAL[name].size, 4, 400), number('Lines', 'line', usual.line, 1, 4), number('Space above', 'above', usual.above, 0, 120), number('Space below', 'below', usual.below, 0, 120)),
          h('div', { class: 'docs-colours' }, COLOURS.map(([n, c]) => h('button', { type: 'button', 'aria-label': n, title: n, 'aria-pressed': String(a.color === c || (!a.color && c === '#0d0d0d')), style: `background:${D.draw.ink(c)}`, onclick: () => change({ color: c === '#0d0d0d' ? undefined : c }) }))),
          h('div', { class: 'both' }, h('button', { type: 'button', class: 'quiet edge', disabled: E.shut(ed.sel), title: 'What is selected in the text shows how it should look', onclick: () => { const l = ed.now(); change({ font: l.font, size: l.size, color: l.color, b: l.b, i: l.i, u: l.u }); } }, 'Take it from the selection'), h('button', { type: 'button', class: 'quiet edge', disabled: !ed.doc.styles[name], onclick: () => change(null) }, 'As it was')));
        for (const i of side.querySelectorAll('input[type=number]')) if (i.parentNode.textContent === 'Lines') i.step = 0.05;
        if (focus >= 0) side.querySelectorAll('button, input')[focus]?.focus();
      };
      draw();
      const d = this.dialog('Styles', h('p', {}, 'A change counts for the whole document.'), h('div', { class: 'docs-looks' }, list, side), h('div', { class: 'actions end' }, h('button', { class: 'solid', type: 'button', onclick: () => d.close() }, 'Done')));
      const mine = list.querySelector('[aria-selected=true]');
      if (mine) { list.scrollLeft = mine.offsetLeft - list.offsetLeft - 40; mine.focus({ preventScroll: true }); }
    },

    // ---- the lines at the top and bottom of a page ----------------------------------------------------------------------------------------------------

    /** Writes the header or the footer right where it is, after two clicks on it. */
    margin(n, top) {
      const { ed } = this, { g } = ed.layout, name = top ? 'header' : 'footer', was = ed.doc[name];
      this.shut();
      const all = was.map((t, i) => h('input', { value: t, maxlength: 500, 'aria-label': `${top ? 'Header' : 'Footer'}, ${['left', 'middle', 'right'][i]}`, placeholder: ['Left', 'Middle', 'Right'][i], spellcheck: 'false' }));
      let last = all[1];
      const e = h('form', { class: `docs-margin ${top ? 'top' : 'low'}`, onsubmit: (x) => { x.preventDefault(); done(true); } }, h('div', { class: 'three' }, all), h('div', { class: 'docs-mini' }, [['Page number', '{page}'], ['Page of pages', 'Page {page} of {pages}'], ['Title', '{title}'], ['Date', '{date}']].map(([t, v]) => h('button', { type: 'button', class: 'word', onclick: () => { last.setRangeText(v, last.selectionStart, last.selectionEnd, 'end'); last.focus(); } }, t)), h('i'), h('button', { class: 'word on' }, 'Done')));
      for (const i of all) i.addEventListener('focus', () => { last = i; });
      const stop = new AbortController(), done = (yes) => {
        if (stop.signal.aborted) return;
        stop.abort(); e.remove();
        const now = F.three(all.map((i) => i.value));
        if (yes && now.some((t, i) => t !== was[i])) { ed.apply({ doc: { ...ed.doc, [name]: now }, sel: ed.sel }, 'edit', { follow: false }); }
        for (const [k, s] of ed.sheets) ed.sheet(s, k);
        ed.focus();
      };
      e.addEventListener('keydown', (x) => { if (x.key === 'Escape') { x.preventDefault(); x.stopPropagation(); done(false); } });
      document.addEventListener('pointerdown', (x) => { if (!e.contains(x.target)) done(true); }, { capture: true, signal: stop.signal });
      const y = ed.topOf(n) + (top ? Math.max(8, g.top / 2 - 8) : g.H - Math.max(8, g.bottom / 2 - 8) - 17);
      e.style.cssText = `left:${g.left}px;width:${g.inner}px;top:${y}px`;
      ed.sheets.get(Math.floor(n / g.cols) * g.cols)?.replaceChildren();
      ed.over.append(e);
      all[was[0] ? 0 : was[2] && !was[1] ? 2 : 1].focus({ preventScroll: true });
    },
    onDouble(e) {
      const { ed } = this;
      if (ed.readonly || ed.flowing || e.target.closest('.para, table, .note')) return;
      const { g } = ed.layout, d = ed.desk.getBoundingClientRect(), y = (e.clientY - d.top) / ed.scale, n = Math.max(0, Math.floor((y - ed.topOf(0)) / (g.H + 20))) * g.cols, at = y - ed.topOf(n);
      if (at > 0 && at < g.top - 4) this.margin(n, true); else if (at > g.H - g.bottom + 4 && at < g.H) this.margin(n, false);
    },

    // ---- on a phone ----------------------------------------------------------------------------------------------------------------------------------------

    /** The bar lies right above the keyboard and has what people use most. How the text looks is behind one button, what can be put in behind another, and
     *  the rest behind the third. */
    handy() {
      const { ed, b } = this, one = (name, label, act, o = {}) => h('button', { type: 'button', 'aria-label': label, 'data-do': name, tabindex: -1, onclick: (e) => act(e.currentTarget), ...o }, pic(o.draw || name));
      const looks = one('format', 'How the text looks', () => this.tray(), { 'aria-expanded': 'false' }), puts = one('put', 'Insert', (e) => this.handInsert(e), { draw: 'add', 'aria-haspopup': 'menu' });
      ed.root.classList.add('docs-hand');
      this.wrote = false;
      if (!ed.readonly) {
        for (const x of [b.left, b.colour, b.mark, b.number, b.check, b.link, b.comment]) x.classList.add('roomy');
        b.underline.classList.add('less'); b.bullet.classList.add('less');
        this.rest = [...this.bar.children]; // they are still kept up to date, wherever they are
        this.bar.replaceChildren(b.undo, b.redo, b.bold, b.italic, b.underline, b.colour, b.mark, b.left, b.bullet, b.number, b.check, b.link, b.comment, b.table, looks, puts, b.more);
        this.b.format = looks;
      }
      // Whether somebody writes. It's asked before a button or a panel takes the cursor away.
      ed.listen(ed.root, 'pointerdown', (e) => { if (!this.popped && !this.find && !e.target.closest('dialog, .docs-card')) this.wrote = document.activeElement === ed.edit && ed.edit.inputMode !== 'none'; }, { capture: true });
      ed.listen(ed.edit, 'click', () => { if (this.format) this.trayShut(true); });
      ed.listen(ed.scroller, 'click', () => { if (this.side) this.outline(); });
      ed.on('selection', () => this.format?.draw());
    },
    /** Whatever opens on a computer beside its button comes up from the lower edge here. */
    panel(e, focus) {
      Hand.sheet(e, () => { this.shut(); this.ed.focus(); });
      const input = e.querySelector('input:not([type=checkbox]), textarea');
      if (focus && !e.querySelector('.docs-size')) (input || e.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
      e.querySelector('button.on, [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
      this.ed.showKept();
    },
    /** What the button for Back closes. */
    back() {
      const { ed } = this, { wrote } = this;
      this.wrote = false; // the keyboard doesn't come up because something was closed
      const did = () => {
        if (this.popped) { this.shut(); this.wrote = wrote; ed.focus(); return true; } // unless it was there before
        if (this.find) { this.findShut(); return true; }
        if (this.format) { this.trayShut(); return true; }
        if (this.side && ed.flowing) { this.outline(); return true; }
        if (this.draft) { this.draftCard?.querySelector('.row button:last-child').click(); return true; }
        if (this.sheetlet) { ed.edit.blur(); document.activeElement?.closest?.('.docs-card') && document.activeElement.blur(); this.talking = null; ed.sel = E.caret(ed.sel.h.id, ed.sel.h.at); this.sheetlet.remove(); this.sheetlet = null; this.have?.clear(); return true; }
        if (this.mini && !this.cutting && !E.shut(ed.sel)) { ed.sel = E.caret(ed.sel.h.id, ed.sel.h.at); ed.show(); this.refresh(); return true; }
        if (this.writes) { this.write(false); return true; }
        return false;
      };
      if (did()) return true;
      this.wrote = wrote;
      return false;
    },
    handInsert(e) {
      const { ed } = this, story = !!E.placeOf(ed.doc, ed.sel.h.id).story, flat = story || !!E.tableAt(ed.doc, ed.sel.h.id), stays = true;
      this.menu(e, [['Picture', () => this.pickPic(), { icon: 'picture', stays }], ['Table', () => this.sizesOf(e), { icon: 'table', off: flat, stays }], ['Link', () => this.link(), { icon: 'link', stays }], ['Comment', () => this.comment(), { icon: 'comment', stays }], ['Checklist', () => ed.do('toggleList', 'check'), { icon: 'check' }], null,
        ['Line across', () => ed.do('addRule'), { icon: 'rule', off: flat }], ['Page break', () => ed.do('addBreak'), { icon: 'breaks', off: flat }], ['Table of contents', () => ed.do('addToc'), { icon: 'contents', off: flat }], ['Footnote', () => this.note(), { icon: 'note', off: story }], ['Equation', () => this.equation(), { icon: 'equation', stays }],
        this.addCard && ['Note beside the text', () => this.addCard(), { icon: 'pin', stays }], ['Header, footer and page numbers', () => this.setup(), { icon: 'margins', stays }]].filter((l) => l !== undefined));
    },
    handMore(e) {
      const { ed } = this, stays = true, w = !ed.readonly, turn = (k) => () => prefer(k, !prefs[k]);
      this.menu(e, [w ? ['Find and replace', () => this.findOpen(true), { icon: 'search', stays }] : ['Find', () => this.findOpen(), { icon: 'search', stays }], ['Headings', () => { if (!this.side) this.outline(); }, { icon: 'outline', stays }], ['Word count', () => this.count(), { icon: 'list', stays }], w && ['Suggestions and comments', () => this.reviews(e), { icon: 'review', stays }], null,
        w && ['Page setup', () => this.setup(), { icon: 'margins', stays }], ['Print or save as PDF', () => this.print(), { icon: 'print', stays }], ['Download as', () => this.downloads(e), { icon: 'download', stays }], w && null,
        w && this.write && ['Writing mode', () => this.write(), { icon: 'write' }], w && ['Clear formatting', () => ed.plain(), { icon: 'clear' }], w && ['Smart quotes and dashes', turn('smart'), { icon: 'quote', on: prefs.smart, stays }], w && ['$$ becomes ₿', () => { Coin.on = !Coin.on; }, { icon: 'coin', on: Coin.on, stays }], w && ['Mark spelling', () => { turn('spelling')(); ed.spell(); }, { icon: 'spelling', on: prefs.spelling, stays }]].filter((l) => l !== false && l !== undefined));
    },
    /** A picture has five things that can be done with it. */
    handPic(thing) {
      const { ed } = this, b = this.mb.bind(this);
      const place = (near) => {
        const o = E.thingAt(ed.doc, ed.pic), al = E.get(ed.doc, ed.pic.id).a.align || 'left', set = (a) => () => { const doc = E.setThing(ed.doc, ed.pic, { side: undefined }).doc; ed.apply({ ...E.paras(doc, ed.sel, () => ({ align: a })), sel: ed.sel }, 'edit', { follow: false }); };
        this.menu(near, [['On the left', set(undefined), { icon: 'left', on: !o.side && al === 'left' }], ['In the middle', set('center'), { icon: 'center', on: !o.side && al === 'center' }], ['On the right', set('right'), { icon: 'right', on: !o.side && al === 'right' }], null, ['Text to the right of it', () => thing({ side: 'left' }), { icon: 'aside', on: o.side === 'left' }], ['Text to the left of it', () => thing({ side: 'right' }), { icon: 'beside', on: o.side === 'right' }]]);
      };
      return [b('left', 'Where it is', place, '', { 'aria-haspopup': 'menu' }), b('crop', 'Cut off the edges', () => this.cut()), b('caption', 'Caption', () => { ed.apply(E.addCaption(ed.doc, ed.pic)); ed.focus(); }), b('describe', 'Describe it for people who can’t see it', () => this.describe()), b('bin', 'Delete', () => { ed.apply(E.remove(ed.doc, ed.sel)); ed.focus(); })];
    },
    /** How the text and the paragraph look, where the keyboard was. What is selected stays in sight above it. */
    tray() {
      if (this.format) return this.trayShut(true);
      const { ed } = this, wrote = document.activeElement === ed.edit;
      let part = this.trayAt || 'text';
      this.shut();
      ed.edit.inputMode = 'none'; // the cursor stays and the keyboard goes
      if (wrote) { ed.edit.blur(); ed.edit.focus({ preventScroll: true }); ed.showSel(); }
      const b = (name, label, is, act, draw) => { const e = h('button', { type: 'button', 'aria-label': label, 'aria-pressed': 'false', onclick: () => { act(); f.draw(); } }, pic(draw || name)); e.is = is; return e; };
      const row = (label, ...kids) => h('div', { class: 'line' }, label && h('span', {}, label), kids), goes = (label, says, act) => { const v = h('span', { class: 'v' }), e = h('button', { type: 'button', class: 'line goes', onclick: (x) => act(x.currentTarget) }, h('span', {}, label), v, pic('below')); e.lastChild.innerHTML = DRAW.down; e.says = () => says(v); return e; };
      const look = (k, v = 1) => () => ed.look(k, v), now = () => ed.now(), para = () => E.get(ed.doc, ed.sel.h.id).a, lay = (o) => () => ed.paras(() => o), swatch = (k, none) => (v) => { const c = now()[k]; v.textContent = c ? '' : none; v.classList.toggle('ink', !!c); v.style.setProperty('--with', c ? D.draw[k === 'mark' ? 'wash' : 'ink'](c) : ''); };
      const size = h('b', {}), step = (d) => () => { const i = this.sizeNow(), n = Math.max(4, Math.min(400, Math.round(i) + d)); ed.look('size', n === this.usual() ? null : n); };
      const parts = {
        text: [goes('Style', (v) => { v.textContent = STYLES.find(([s]) => s === para().style)[1]; }, (e) => this.styles(e)),
          row('', h('div', { class: 'keys' }, b('bold', 'Bold', () => now().b, look('b')), b('italic', 'Italic', () => now().i, look('i')), b('underline', 'Underline', () => now().u, look('u')), b('strike', 'Strike through', () => now().s, look('s')), b('raise', 'Raised', () => now().up === 'super', look('up', 'super')), b('lower', 'Lowered', () => now().up === 'sub', look('up', 'sub')))),
          row('Size', h('div', { class: 'step' }, b('minus', 'Smaller', null, step(-1)), h('button', { type: 'button', class: 'size', 'aria-label': 'Text size', onclick: (e) => this.sizes(e.currentTarget) }, size), b('add', 'Larger', null, step(1)))),
          goes('Text color', swatch('color', 'Usual'), (e) => this.colours(e, 'color', COLOURS)), goes('Highlight', swatch('mark', 'None'), (e) => this.colours(e, 'mark', MARKS)),
          goes('Letters', (v) => { v.textContent = { serif: 'With serifs', mono: 'Typewriter' }[now().font] || 'Plain'; }, (e) => this.menu(e, [['Plain', null], ['With serifs', 'serif'], ['Typewriter', 'mono']].map(([n, v]) => [n, () => ed.look('font', v), { on: (now().font || null) === v }]))),
          h('button', { type: 'button', class: 'line', onclick: () => ed.plain() }, 'Clear formatting')],
        para: [row('', h('div', { class: 'keys' }, [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justified']].map(([v, n]) => b(v, n, () => (para().align || 'left') === v, lay({ align: v === 'left' ? undefined : v }))))),
          row('', h('div', { class: 'keys' }, [['bullet', 'Bulleted list'], ['number', 'Numbered list'], ['check', 'Checklist']].map(([v, n]) => b(v, n, () => para().list === v, () => ed.do('toggleList', v))), b('outdent', 'Less indent', null, () => ed.do('indent', -1)), b('indent', 'More indent', null, () => ed.do('indent', 1)))),
          goes('Space between lines', (v) => { v.textContent = { 1.15: 'Tight', 1.8: 'Wide', 2.2: 'Double' }[para().line] || (para().line ? String(para().line) : 'Usual'); }, (e) => this.menu(e, [['Usual', undefined], ['Tight', 1.15], ['Wide', 1.8], ['Double', 2.2]].map(([n, v]) => [n, lay({ line: v }), { on: para().line === v }]))),
          row('Move the paragraph', h('div', { class: 'keys' }, b('up', 'Up', null, () => ed.do('shift', -1)), b('below', 'Down', null, () => ed.do('shift', 1)))), goes('Change how styles look', () => {}, () => { this.trayShut(); this.looks(); })],
      };
      const body = h('div', { class: 'body' }), tabs = [['text', 'Text'], ['para', 'Paragraph']].map(([k, n]) => h('button', { type: 'button', role: 'tab', 'data-part': k, onclick: () => { part = this.trayAt = k; body.replaceChildren(...parts[k]); body.scrollTop = 0; f.draw(); } }, n));
      const f = this.format = h('div', { class: 'docs-format', role: 'group', 'aria-label': 'How the text looks' }, h('header', { role: 'tablist' }, tabs, h('button', { type: 'button', class: 'shut', 'aria-label': 'Close', onclick: () => this.trayShut(true) }, pic('close'))), body);
      f.draw = () => {
        for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.part === part));
        size.textContent = String(this.sizeNow());
        for (const e of body.querySelectorAll('button')) { if (e.is) e.setAttribute('aria-pressed', String(!!e.is())); else e.removeAttribute('aria-pressed'); e.says?.(); }
      };
      f.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // the text keeps the cursor
      body.replaceChildren(...parts[part]);
      this.b.format.setAttribute('aria-expanded', 'true');
      ed.root.append(f);
      f.draw();
      if (!still()) f.animate([{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 160, easing: EASE });
      requestAnimationFrame(() => { if (!ed.shut && this.format === f) ed.reveal(); });
    },
    /** With `write` the keyboard comes back. */
    trayShut(write) {
      const { ed } = this;
      if (!this.format) return;
      this.format.remove(); this.format = null;
      this.b.format.setAttribute('aria-expanded', 'false');
      ed.edit.inputMode = '';
      ed.edit.blur(); // a field that has the cursor already doesn't ask for the keyboard
      if (write) { ed.edit.focus({ preventScroll: true }); ed.showSel(); }
    },

    // ---- after pasting ----------------------------------------------------------------------------------------------------------------------------------

    pasted(text) {
      const { ed } = this, step = ed.undos[ed.undos.length - 1];
      this.offer?.remove();
      if (!step || !text) return;
      const b = h('button', { type: 'button', class: 'docs-offer', onclick: () => { b.remove(); if (ed.undos[ed.undos.length - 1] !== step) return; ed.undo(); ed.apply(E.type(ed.doc, ed.sel, text.replace(/\r\n?/g, '\n'))); ed.focus(); } }, 'Without formatting');
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      ed.root.append(b);
      const c = ed.caretBox(), root = ed.root.getBoundingClientRect(), v = ed.scroller.getBoundingClientRect();
      b.style.cssText = `left:${Math.max(8, Math.min((c?.right ?? v.left) - root.left + 8, v.right - root.left - b.offsetWidth - 24))}px;top:${Math.min((c?.bottom ?? v.top) - root.top + 8, v.bottom - root.top - 48)}px`;
      if (!still()) b.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: EASE });
      this.offer = b; this.offerFor = ed.doc;
      setTimeout(() => { if (this.offer === b) { b.remove(); this.offer = null; } }, 9000);
    },
  };
  Object.assign(Around.prototype, more);

  Around.more.push(function (ed) {
    ed.listen(ed.edit, 'pointerup', () => setTimeout(() => { this.byHand = !E.shut(ed.sel); if (!ed.shut) { this.pick(); this.float(); } }, 0));
    ed.listen(ed.edit, 'pointerdown', (e) => { this.touch = e.pointerType === 'touch'; }, { capture: true });
    ed.listen(ed.edit, 'pointerdown keydown', () => { this.byHand = false; if (this.mini?.kind === 'text') this.float(); });
    ed.listen(document, 'selectionchange', () => { if (this.touch && !ed.shut) { clearTimeout(this.waitSel); this.waitSel = setTimeout(() => { this.byHand = !E.shut(ed.sel); this.float(); }, 250); } });
    ed.listen(ed.scroller, 'pointermove', (e) => { if (e.pointerType !== 'touch') this.grips(e); });
    ed.listen(ed.scroller, 'pointerleave', () => { if (!this.pulling) this.dropGrips(); });
    ed.listen(ed.scroller, 'scroll', () => { if (this.mini) this.placeMini(); this.offer?.remove(); }, { passive: true });
    ed.listen(ed.edit, 'dblclick', (e) => this.onDouble(e));
    ed.on('selection', () => { if (this.byHand && E.shut(ed.sel)) this.byHand = false; });
    ed.on('drawn', () => { this.pick(); if (this.grip) { if (this.grip.td.isConnected) this.showGrips(this.grip.grid, this.grip.td); else this.dropGrips(); } });
    ed.on('changed', () => { if (this.offer && this.offerFor !== ed.doc) { this.offer.remove(); this.offer = null; } });
    ed.on('pasted', (t) => this.pasted(t));
  });
})();
