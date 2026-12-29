// What is around the text: the bar, menus, finding, comments, headings, printing. `h`, `svg`, `line` and ICON are from ../art.js.
'use strict';
(() => {
  const D = Docs, F = D.format, E = D.edit, M = D.merging, { Editor, tools: { el, quiet, MAC, prefs, prefer } } = D;
  const EASE = 'cubic-bezier(.2,.8,.2,1)';
  const p = (d, more = '') => svg(20, `<path ${line} d="${d}"/>${more}`);
  const thick = line.replace('1.6', '2');
  const DRAW = {
    picture: p('M3.5 4.5h13v11h-13zM3.8 13l3.6-3.8 3 3 2-2 3.8 3.6', '<circle cx="12.8" cy="7.6" r="1.1" fill="currentColor"/>'),
    margins: p('M4.5 3h11v14h-11zM7 5.8h6M9.4 14.2h1.2'),
    undo: p('M4 8h8a4 4 0 0 1 0 8H8M4 8l3.5-3.5M4 8l3.5 3.5'), redo: p('M16 8H8a4 4 0 0 0 0 8h4M16 8l-3.5-3.5M16 8l-3.5 3.5'),
    bold: svg(20, `<path ${thick} d="M6.3 4.3h4.2a2.7 2.7 0 0 1 0 5.4H6.3zM6.3 9.7h4.9a3 3 0 0 1 0 6H6.3z"/>`), italic: p('M8.6 4.4h5M6.4 15.6h5M11.6 4.4l-3.2 11.2'), underline: p('M6 3.8v5.4a4 4 0 0 0 8 0V3.8M5 16.6h10'),
    colour: p('M6.4 12.4 10 3.6l3.6 8.8M7.6 9.6h4.8', `<path fill="none" stroke-width="2.4" stroke-linecap="round" d="M5 16.6h10"/>`), mark: p('m7 10.8 5.6-6.4 3.2 2.8-5.6 6.4zM7 10.8l-1.6 3.4 1 .9 3.8-1.5', `<path fill="none" stroke-width="2.4" stroke-linecap="round" d="M4 17h12"/>`),
    link: p('M8.6 11.4a3 3 0 0 0 4.3 0l2.6-2.6a3 3 0 0 0-4.3-4.3l-1 1M11.4 8.6a3 3 0 0 0-4.3 0l-2.6 2.6a3 3 0 0 0 4.3 4.3l1-1'), comment: p('M3.6 4.4h12.8v9H9.2L6 16.4v-3H3.6z'),
    left: p('M3.5 5h13M3.5 8.4h8M3.5 11.8h13M3.5 15.2h8'), center: p('M3.5 5h13M6 8.4h8M3.5 11.8h13M6 15.2h8'), right: p('M3.5 5h13M8.5 8.4h8M3.5 11.8h13M8.5 15.2h8'), justify: p('M3.5 5h13M3.5 8.4h13M3.5 11.8h13M3.5 15.2h13'),
    bullet: p('M8 5h9M8 10h9M8 15h9', '<g fill="currentColor"><circle cx="4" cy="5" r="1.2"/><circle cx="4" cy="10" r="1.2"/><circle cx="4" cy="15" r="1.2"/></g>'), number: p('M9 5h8M9 10h8M9 15h8M3.4 4.4 4.6 3.6v3.6M3.2 12.4c.4-.9 2-.8 2 .3 0 1-2 1.6-2 2.7h2.2'), check: p('M10.5 5.6h6.5M10.5 14.4h6.5M3 5.6l1.7 1.7 3-3.4M3 14.4l1.7 1.7 3-3.4'),
    outline: p('M3.5 5h13M7 10h9.5M7 15h9.5'), down: p('m5.5 7.8 4.5 4.6 4.5-4.6'), table: p('M3 4h14v12H3zM3 8h14M8 4v12M12.6 4v12'), up: p('M10 16V4.5M5.5 9 10 4.5 14.5 9'), below: p('M10 4v11.5M5.5 11l4.5 4.5 4.5-4.5'), close: p('m5 5 10 10M15 5 5 15'), review: p('M4 16l.8-3.6L13 4.2a1.6 1.6 0 0 1 2.3 0l.5.5a1.6 1.6 0 0 1 0 2.3L7.6 15.2zM11.5 5.7l2.8 2.8'),
  };
  const pic = (name) => h('span', { class: 'icon', html: DRAW[name] || ICON[name] });
  const key = (s) => (MAC ? s.replace('Ctrl+', '⌘').replace('Alt+', '⌥').replace('Shift+', '⇧') : s);
  const STYLES = [[undefined, 'Normal text', '0'], ['title', 'Title'], ['subtitle', 'Subtitle'], ['h1', 'Heading 1', '1'], ['h2', 'Heading 2', '2'], ['h3', 'Heading 3', '3'], ['h4', 'Heading 4', '4'], ['quote', 'Quote'], ['code', 'Code'], ['caption', 'Caption']];
  const COLOURS = [['Black', '#0d0d0d'], ['Gray', '#737373'], ['Red', '#b3261e'], ['Orange', '#a8560b'], ['Yellow', '#8a6d00'], ['Green', '#11604f'], ['Olive', '#5a6b1f'], ['Teal', '#0b6b7a'], ['Blue', '#1f4fa8'], ['Indigo', '#4338a0'], ['Purple', '#74308f'], ['Pink', '#a92c66'], ['Brown', '#6f4a33'], ['Slate', '#44546a']];
  const MARKS = [['Yellow', '#fff3a3'], ['Green', '#cdeed6'], ['Teal', '#c5ecec'], ['Blue', '#d3e4ff'], ['Purple', '#e8dbfb'], ['Pink', '#fcd9e6'], ['Gray', '#e6e6e6']];
  const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 24, 30, 36, 48, 60];
  const num = (n) => n.toLocaleString('en'), many = (n, one) => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
  const still = () => quiet.matches;
  function when(t) {
    const m = (Date.now() - t) / 6e4, d = new Date(t);
    if (m < 1) return 'Just now'; if (m < 60) return `${Math.floor(m)} min ago`;
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })}, ${time}`;
  }

  /** What stands around the text. tools.js and palette.js add to it, and what they need at the start is in `more`. */
  class Around {
    static more = [];
    constructor(ed) {
      this.ed = ed;
      ed.showTalk = true;
      this.bar = h('div', { class: 'docs-bar', role: 'toolbar', 'aria-label': 'Text' });
      this.state = h('button', { class: 'docs-state', onclick: () => this.count() });
      this.spoken = h('div', { class: 'docs-aside', 'aria-live': 'polite' });
      ed.root.prepend(this.bar);
      ed.root.append(this.state, this.spoken);
      this.build();
      this.bar.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // the text keeps the cursor
      this.bar.addEventListener('keydown', (e) => {
        const all = [...this.bar.querySelectorAll('button:not(:disabled, [hidden])')], i = all.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key];
        if (to !== undefined && i >= 0) { e.preventDefault(); this.roam(all[(to + all.length) % all.length], true); }
        if (e.key === 'Escape') { e.stopPropagation(); ed.focus(); }
      });
      ed.on('selection', () => this.soon());
      ed.on('changed', () => { this.stale = true; this.soon(); });
      ed.on('drawn', () => { this.frame(); this.cards(); this.lit(); ed.showKept(); });
      ed.on('counted', () => this.soon());
      ed.on('says', (t) => this.say(t));
      ed.on('spoken', (t) => { this.spoken.textContent = t; });
      ed.listen(ed.root, 'focusin', () => ed.showKept());
      ed.listen(ed.edit, 'pointermove', (e) => this.edgeOf(e));
      ed.listen(ed.edit, 'pointerdown', (e) => this.dragEdge(e), { capture: true });
      ed.listen(ed.edit, 'click', (e) => this.onClick(e));
      ed.listen(ed.edit, 'dblclick', () => { if (ed.pic && !ed.readonly && E.thingAt(ed.doc, ed.pic)?.pic) this.describe(); });
      ed.listen(window, 'beforeprint', () => { if (!this.printing) this.sheets(); });
      ed.listen(window, 'afterprint', () => this.unprint());
      ed.hidePrint = () => this.unprint();
      for (const f of Around.more) f.call(this, ed);
      ed.listen(document, 'pointerdown', (e) => { if (this.popped && !this.popped.contains(e.target) && !this.popped.from?.contains?.(e.target)) this.shut(); }, { capture: true });
      ed.listen(ed.scroller, 'scroll', () => { if (this.popped?.floats && !Hand.on) this.shut(); if (this.side) this.headSoon ||= requestAnimationFrame(() => { this.headSoon = 0; if (!ed.shut) this.nowHeading(); }); }, { passive: true });
      ed.listen(ed.root, 'keydown', (e) => {
        if (e.key === 'Escape' && (this.popped || this.find)) { e.preventDefault(); e.stopPropagation(); if (this.popped) { this.shut(); ed.focus(); } else this.findShut(); return; }
        if (e.target.closest('.docs-edit, dialog')) return;
        const mod = MAC ? e.metaKey : e.ctrlKey; // looking for something works from everywhere
        if (mod && !e.altKey && 'fhp'.includes(e.key.toLowerCase())) { e.preventDefault(); e.stopPropagation(); if (e.key.toLowerCase() === 'p') this.print(); else this.findOpen(e.key.toLowerCase() === 'h'); }
      });
    }

    // ---- the bar -------------------------------------------------------------------------------------------------------------

    build() {
      const { ed } = this, b = (name, label, act, k, o = {}) => h('button', { type: 'button', 'aria-label': label, title: k ? `${label}  ${key(k)}` : label, 'data-do': name, tabindex: -1, onclick: (e) => act(e.currentTarget), ...o }, pic(o.draw || name));
      const list = (name, label, act, k) => { const e = b(name, label, act, k, { 'aria-haspopup': 'true', 'aria-expanded': 'false' }); e.append(h('span', { class: 'icon down', html: DRAW.down })); return e; };
      const gap = () => h('i');
      const drop = (cls, label, act) => h('button', { type: 'button', class: cls, 'aria-label': label, title: label, 'aria-haspopup': 'true', 'aria-expanded': 'false', tabindex: -1, onclick: (e) => act(e.currentTarget) }, h('span', {}, ''), h('span', { class: 'icon down', html: DRAW.down }));
      this.b = {};
      const end = [h('span', { class: 'gap' }), ed.readonly ? null : b('review', 'Review', (e) => this.reviews(e), '', { 'aria-haspopup': 'true', 'aria-expanded': 'false' }), b('search', 'Find', () => this.findOpen(), 'Ctrl+F'), b('outline', 'Headings', () => this.outline(), '', { 'aria-pressed': 'false' }), b('more', 'More', (e) => this.more(e), '', { 'aria-haspopup': 'true' })];
      if (ed.readonly) this.bar.append(...end.filter(Boolean));
      else {
        this.style = drop('wide', 'Paragraph style', (e) => this.styles(e));
        this.size = drop('small', 'Text size', (e) => this.sizes(e));
        this.table = list('table', 'Table', (e) => this.tables(e));
        this.bar.append(b('undo', 'Undo', () => { ed.undo(); ed.focus(); }, 'Ctrl+Z'), b('redo', 'Redo', () => { ed.redo(); ed.focus(); }, 'Ctrl+Y'), gap(), this.style, this.size, gap(),
          b('bold', 'Bold', () => ed.look('b'), 'Ctrl+B', { 'aria-pressed': 'false' }), b('italic', 'Italic', () => ed.look('i'), 'Ctrl+I', { 'aria-pressed': 'false' }), b('underline', 'Underline', () => ed.look('u'), 'Ctrl+U', { 'aria-pressed': 'false' }),
          b('colour', 'Text color', (e) => this.colours(e, 'color', COLOURS), '', { class: 'ink', 'aria-haspopup': 'true' }), b('mark', 'Highlight', (e) => this.colours(e, 'mark', MARKS), '', { class: 'ink', 'aria-haspopup': 'true' }), gap(),
          b('link', 'Link', () => this.link(), 'Ctrl+K'), b('comment', 'Comment', () => this.comment(), 'Ctrl+Alt+M'), gap(),
          list('left', 'Alignment', (e) => this.aligns(e)), b('bullet', 'Bulleted list', () => ed.do('toggleList', 'bullet'), 'Ctrl+Shift+8', { 'aria-pressed': 'false' }), b('number', 'Numbered list', () => ed.do('toggleList', 'number'), 'Ctrl+Shift+7', { 'aria-pressed': 'false' }), b('check', 'Checklist', () => ed.do('toggleList', 'check'), 'Ctrl+Shift+9', { 'aria-pressed': 'false' }), gap(),
          list('add', 'Insert', (e) => this.insert(e)), ...(this.extra = [b('putpic', 'Picture', () => this.pickPic(), '', { 'data-word': 'Picture', draw: 'picture' }), b('puttable', 'Put in a table', (e) => this.sizesOf(e), '', { 'data-word': 'Table', draw: 'table', 'aria-haspopup': 'true' }), b('putnote', 'Footnote', () => this.note(), 'Ctrl+Alt+F', { 'data-word': 'Footnote', draw: 'note' }), this.addCard && b('putcard', 'Note beside the text', () => this.addCard(), 'Ctrl+Alt+N', { 'data-word': 'Note', draw: 'pin' }),
            b('puteq', 'Equation', () => this.equation(), 'Ctrl+Alt+E', { 'data-word': 'Equation', draw: 'equation' }), b('putbreak', 'Page break', () => ed.do('addBreak'), 'Ctrl+Enter', { 'data-word': 'Page break', draw: 'breaks' }), b('putrule', 'Line across', () => ed.do('addRule'), '', { 'data-word': 'Line', draw: 'rule' }), b('puttoc', 'Table of contents', () => ed.do('addToc'), '', { 'data-word': 'Contents', draw: 'contents' }), b('putheads', 'Header, footer and page numbers', () => this.setup(), '', { 'data-word': 'Header and footer', draw: 'margins' })].filter(Boolean)), this.table, ...end);
      }
      for (const e of this.bar.querySelectorAll('[data-do]')) this.b[e.dataset.do] = e;
      if (this.extra) this.fit = fitBar(this.bar, this.extra, this.b.add);
      if (Hand.on) this.handy();
      this.roam(this.bar.querySelector('button'));
    }
    /** Tab enters the bar once, and the arrows move inside of it. */
    roam(e, focus) { for (const o of this.bar.querySelectorAll('[tabindex="0"]')) o.tabIndex = -1; e.tabIndex = 0; if (focus) { e.focus(); e.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } }
    usual() { const s = E.get(this.ed.doc, this.ed.sel.h.id)?.a.style, { styles } = this.ed.doc; return styles[s || 'normal']?.size || { title: 26, subtitle: 14, h1: 20, h2: 15, h3: 12, code: 10, caption: 9 }[s] || styles.normal?.size || 11; }
    /** A list of sizes, with a field for any other. */
    sizes(e) {
      const { ed } = this, now = this.sizeNow(), set = (n) => { this.shut(); if (n >= 4 && n <= 400) ed.look('size', n === this.usual() ? null : n); ed.focus(); };
      const input = h('input', { type: 'text', inputmode: 'decimal', value: String(now), 'aria-label': 'Text size', onkeydown: (k) => { if (k.key === 'Enter') { k.preventDefault(); set(Math.round(parseFloat(input.value.replace(',', '.')) * 2) / 2); } } });
      this.menu(e, SIZES.map((n) => [String(n), () => set(n), { on: n === now }]));
      if (this.popped) { this.popped.firstChild.prepend(h('div', { class: 'docs-size' }, input)); this.popped.firstChild.classList.add('narrow'); input.focus({ preventScroll: true }); input.select(); }
    }
    sizeNow() { return this.ed.now().size || this.usual(); }
    soon() { this.waits ||= requestAnimationFrame(() => { this.waits = 0; if (!this.ed.shut) this.refresh(); }); }
    refresh() {
      const { ed, b } = this, { doc, sel } = ed, para = E.get(doc, sel.h.id);
      if (!para) return;
      if (!ed.readonly) {
        const a = ed.now(), set = (n, v) => { if (b[n].getAttribute('aria-pressed') !== String(!!v)) b[n].setAttribute('aria-pressed', String(!!v)); };
        set('bold', a.b); set('italic', a.i); set('underline', a.u); set('bullet', para.a.list === 'bullet'); set('number', para.a.list === 'number'); set('check', para.a.list === 'check');
        b.undo.disabled = !ed.undos.length; b.redo.disabled = !ed.redos.length;
        const name = STYLES.find(([s]) => s === para.a.style)[1], size = String(this.sizeNow());
        if (this.style.firstChild.textContent !== name) this.style.firstChild.textContent = name;
        if (this.size.firstChild.textContent !== size) this.size.firstChild.textContent = size;
        b.colour.style.setProperty('--with', a.color ? D.draw.ink(a.color) : 'currentColor'); b.mark.style.setProperty('--with', a.mark ? D.draw.wash(a.mark) : 'currentColor');
        const al = para.a.align || 'left'; if (this.al !== al) { this.al = al; b.left.firstChild.innerHTML = DRAW[al]; }
        const grid = !!E.tableAt(doc, sel.h.id), story = !!E.placeOf(doc, sel.h.id).story;
        for (const n of ['puttable', 'putbreak', 'putrule', 'puttoc']) b[n].disabled = grid || story;
        b.putnote.disabled = story;
        if (this.table.hidden === grid) { this.table.hidden = !grid; this.fit(); }
        b.review.setAttribute('aria-pressed', String(!!ed.suggesting));
      }
      const here = new Set(ed.now().comments || []);
      if (!E.shut(sel) && !here.size) for (const x of E.pieces(doc, sel).slice(0, 20)) for (const r of F.slice(x.b.runs, x.from, x.to)) r.a.comments?.forEach((c) => here.add(c));
      const now = [...here].find((c) => doc.comments.get(c) && !doc.comments.get(c).done) || this.editHere() || null;
      if (now !== this.talking && !this.typing()) { this.talking = now; this.cards(); }
      if (this.stale) {
        this.stale = false;
        const room = ed.wantsTalk();
        if (room !== this.room) { this.room = room; const top = ed.anchor(); ed.resize(); ed.show({ top }); }
        clearTimeout(this.slow);
        this.slow = setTimeout(() => { if (!ed.shut) { this.words = E.words(ed.doc); this.stateText(true); this.headings(); if (this.find) this.look(false); } }, this.words === undefined ? 0 : 250);
      }
      this.stateText();
      this.nowHeading();
      this.frame();
      this.float();
    }
    stateText(met) {
      const { ed } = this, n = E.shut(ed.sel) ? 0 : F.countWords(E.textIn(ed.doc, ed.sel)), page = Math.floor(ed.layout.find(E.placeOf(ed.doc, ed.sel.h.id), ed.sel.h.at) / ed.layout.g.cols) + 1;
      const s = `${ed.flowing ? '' : `Page ${num(page)} of ${num(ed.sheetCount)}, `}${n ? `${num(n)} of ` : ''}${many(this.words || 0, 'word')}`, { goal } = ed.doc;
      if (this.state.textContent !== s) this.state.textContent = s;
      const far = goal ? Math.min(1, (this.words || 0) / goal) : 0;
      this.state.classList.toggle('goal', !!goal); this.state.style.setProperty('--far', far.toFixed(3));
      if (goal) this.state.title = `${num(this.words || 0)} of ${num(goal)} words`; else this.state.removeAttribute('title');
      if (met) { if (goal && far === 1 && this.far < 1 && !ed.writing) this.say(`You have written ${many(goal, 'word')}`); this.far = far; }
    }
    say(text) {
      this.says?.remove();
      const t = h('div', { class: 'docs-says', role: 'status' }, h('div', { class: 'toast' }, h('span', {}, text)));
      this.says = t;
      this.ed.root.append(t);
      if (!still()) t.firstChild.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: EASE });
      setTimeout(() => { if (still()) t.remove(); else t.firstChild.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140 }).onfinish = () => t.remove(); }, 4200);
    }

    // ---- menus --------------------------------------------------------------------------------------------------------------------

    shut() { const l = this.popped; if (!l) return; this.popped = null; l.from?.setAttribute?.('aria-expanded', 'false'); l.remove(); this.ed.keepSel = !!this.find || !!this.draft; this.ed.showKept(); this.soon(); }
    pop(near, content, { floats, focus = true, end } = {}) {
      this.shut();
      const r = near.getBoundingClientRect ? near.getBoundingClientRect() : near, e = h('div', { class: 'docs-pop' }, content);
      e.from = near.getBoundingClientRect ? near : null; e.floats = floats;
      e.from?.setAttribute?.('aria-expanded', 'true');
      this.popped = e;
      this.ed.keepSel = true;
      this.ed.root.append(e);
      if (Hand.on) { this.panel(e, focus); return e; }
      const w = e.offsetWidth, t = e.offsetHeight, up = r.bottom + 6 + t > innerHeight - 8 && r.top - t - 6 > 8;
      Object.assign(e.style, { left: `${Math.max(8, Math.min(end ? r.right - w : r.left, innerWidth - w - 8))}px`, top: `${Math.max(8, up ? r.top - t - 6 : Math.min(r.bottom + 6, innerHeight - t - 8))}px`, transformOrigin: `${end ? w - 16 : 16}px ${up ? '100%' : '0'}` });
      if (!still()) e.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
      if (focus) (e.querySelector('input, [aria-pressed=true], button.on') || e.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
      this.ed.showKept();
      return e;
    }
    /** Lines as [text, what to do, { on, keys, off, class }], or null for a line between. */
    menu(near, lines, o) {
      if (this.popped?.from === near && near.isConnected) { this.shut(); this.ed.focus(); return; }
      if (Hand.on) lines = lines.filter((l) => !l?.[2]?.off).filter((l, i, all) => l || (i && all[i - 1] && i < all.length - 1)); // what can't be done now only takes room there
      const box = h('div', { class: 'docs-menu', role: 'menu' }, lines.map((l) => (l ? h('button', { type: 'button', role: 'menuitem', disabled: l[2]?.off, class: [l[2]?.class, l[2]?.on && 'on'].filter(Boolean).join(' ') || null, onclick: () => { this.shut(); if (!l[2]?.stays) this.ed.focus(); l[1](near); } }, l[2]?.icon && pic(l[2].icon), l[2]?.on ? h('span', {}, l[0]) : l[0], l[2]?.keys && h('small', {}, key(l[2].keys))) : h('hr'))));
      box.addEventListener('keydown', (e) => {
        const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), n = all.length;
        const to = { ArrowDown: i + 1, ArrowUp: i - 1 + n, Home: 0, End: n - 1 }[e.key] ?? (e.key.length === 1 && !e.ctrlKey && !e.metaKey ? all.findIndex((_, k) => all[(i + 1 + k) % n].textContent.toLowerCase().startsWith(e.key.toLowerCase())) + i + 1 : undefined);
        if (e.key === 'Tab') { e.preventDefault(); this.shut(); this.ed.focus(); } else if (to !== undefined && to > -1) { e.preventDefault(); all[to % n]?.focus(); }
      });
      this.pop(near, box, o);
    }
    styles(e) { const now = E.get(this.ed.doc, this.ed.sel.h.id).a.style; this.menu(e, STYLES.map(([s, name, k]) => [name, () => this.ed.do('setStyle', s), { on: s === now, class: 'is-' + s, keys: k && `Ctrl+Alt+${k}` }]).concat([null, ['Change how styles look', () => this.looks(), { stays: true }]])); }
    aligns(e) { const { a } = E.get(this.ed.doc, this.ed.sel.h.id), set = (align) => () => this.ed.paras(() => ({ align })), gap = (v) => () => this.ed.paras(() => ({ line: v })); this.menu(e, [['Left', set(undefined), { on: !a.align, keys: 'Ctrl+Shift+L' }], ['Center', set('center'), { on: a.align === 'center', keys: 'Ctrl+Shift+E' }], ['Right', set('right'), { on: a.align === 'right', keys: 'Ctrl+Shift+R' }], ['Justified', set('justify'), { on: a.align === 'justify', keys: 'Ctrl+Shift+J' }], null, ['Usual line spacing', gap(undefined), { on: !a.line }], ['Tight', gap(1.15), { on: a.line === 1.15 }], ['Wide', gap(1.8), { on: a.line === 1.8 }], ['Double', gap(2.2), { on: a.line === 2.2 }], null, ['More indent', () => this.ed.do('indent', 1), { keys: 'Ctrl+]' }], ['Less indent', () => this.ed.do('indent', -1), { keys: 'Ctrl+[' }]]); }
    colours(e, name, all) {
      const { ed } = this, now = ed.now()[name], set = (v) => { this.shut(); if (v !== now) ed.look(name, v ?? null); ed.focus(); };
      const b = all.map(([n, c]) => h('button', { type: 'button', 'aria-label': n, title: n, 'aria-pressed': String(c === now), style: `background:${name === 'mark' ? D.draw.wash(c) : D.draw.ink(c)}`, onclick: () => set(c) }));
      const box = h('div', { class: 'docs-colours' }, b, h('button', { type: 'button', class: 'none', onclick: () => set(null) }, name === 'mark' ? 'No highlight' : 'Usual color'));
      box.addEventListener('keydown', (k) => { const l = [...box.children], i = l.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + 7, ArrowUp: i - 7 }[k.key]; if (to !== undefined) { k.preventDefault(); l[Math.max(0, Math.min(l.length - 1, to))].focus(); } });
      if (this.popped?.from === e) { this.shut(); return; }
      this.pop(e, box);
    }
    insert(e) {
      const { ed } = this, flat = !!E.placeOf(ed.doc, ed.sel.h.id).story || !!E.tableAt(ed.doc, ed.sel.h.id);
      this.menu(e, [['Picture', () => this.pickPic(), { stays: true }], ['Table', () => this.sizesOf(e), { off: flat, stays: true }], ['Footnote', () => this.note(), { off: !!E.placeOf(ed.doc, ed.sel.h.id).story, keys: 'Ctrl+Alt+F' }], this.addCard && ['Note beside the text', () => this.addCard(), { stays: true, keys: 'Ctrl+Alt+N' }], ['Link', () => this.link(), { stays: true, keys: 'Ctrl+K' }], ['Equation', () => this.equation(), { stays: true, keys: 'Ctrl+Alt+E' }], ['Page break', () => ed.do('addBreak'), { off: flat, keys: 'Ctrl+Enter' }], ['Line across', () => ed.do('addRule'), { off: flat }], ['Table of contents', () => ed.do('addToc'), { off: flat }], null, ['Header, footer and page numbers', () => this.setup(), { stays: true }]].filter((l) => l !== undefined));
    }
    note() { this.ed.do('addNote'); this.ed.reveal(); }
    pickPic() {
      const i = h('input', { type: 'file', accept: 'image/*', multiple: true, onchange: () => { this.ed.focus(); this.ed.addPics([...i.files]); } });
      i.click();
    }
    /** How many rows and columns, by moving over a small grid. The arrow keys do it too. */
    sizesOf(near) {
      let r = 3, c = 3;
      const cells = Array.from({ length: 48 }, () => h('b')), says = h('p', { 'aria-live': 'polite' }), show = () => { cells.forEach((b, i) => { b.className = i % 8 < c && Math.floor(i / 8) < r ? 'on' : ''; }); says.textContent = `${c} by ${r}`; };
      const put = () => { this.shut(); this.ed.focus(); this.ed.do('addTable', r, c); };
      const grid = h('div', { tabindex: 0, role: 'application', 'aria-label': 'Columns and rows' }, cells), box = h('div', { class: 'docs-sizes', 'data-drags': '' }, grid, says);
      grid.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; const i = cells.indexOf(e.target); if (i >= 0) { c = i % 8 + 1; r = Math.floor(i / 8) + 1; show(); } });
      grid.addEventListener('click', () => { if (!byFinger) put(); });
      // A finger has nothing under it before it presses, so it picks while it is down.
      let byFinger = false;
      const at = (e) => { const i = cells.indexOf(document.elementFromPoint(e.clientX, e.clientY)); if (i >= 0) { c = i % 8 + 1; r = Math.floor(i / 8) + 1; show(); } return i >= 0; };
      grid.addEventListener('pointerdown', (e) => { byFinger = e.pointerType === 'touch'; if (byFinger) { at(e); grid.addEventListener('pointermove', at); } });
      grid.addEventListener('pointerup', (e) => { grid.removeEventListener('pointermove', at); if (byFinger && at(e)) put(); });
      grid.addEventListener('keydown', (e) => { const d = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key]; if (d) { e.preventDefault(); r = Math.max(1, Math.min(6, r + d[0])); c = Math.max(1, Math.min(8, c + d[1])); show(); } else if (e.key === 'Enter') { e.preventDefault(); put(); } });
      show();
      this.pop(near, box);
      grid.focus();
    }
    more(e) {
      if (Hand.on) return this.handMore(e);
      const { ed } = this, settled = [...ed.doc.comments.values()].filter((c) => c.done).length;
      this.menu(e, [ed.readonly ? false : ['Page setup', () => this.setup(), { stays: true }], ['Find and replace', () => this.findOpen(true), { keys: 'Ctrl+H', stays: true, off: ed.readonly }], ['Word count', () => this.count(), { stays: true }], settled && ed.readonly ? ['Settled comments', () => this.settled(), { stays: true }] : false, this.write ? ['Writing mode', () => this.write(), { on: this.writes, keys: 'Ctrl+Shift+F', off: ed.readonly }] : false, ['Keep the line in the middle', () => this.typewriter(), { on: ed.typewriter, off: ed.readonly }], ['Zoom', () => this.zooms(e), { stays: true, off: ed.flowing }], null, ed.pic && !ed.readonly ? ['Describe the picture', () => this.describe(), { stays: true }] : false,
        ['Print or save as PDF', () => this.print(), { keys: 'Ctrl+P', stays: true }], ['Download as', () => this.downloads(e), { stays: true }], null,
        ed.readonly ? false : ['Clear formatting', () => ed.plain(), { keys: 'Ctrl+\\' }], ed.readonly ? false : ['Smart quotes and dashes', () => prefer('smart', !prefs.smart), { on: prefs.smart }], ed.readonly ? false : ['$$ becomes ₿', () => { Coin.on = !Coin.on; }, { on: Coin.on }], ed.readonly ? false : ['Mark spelling', () => { prefer('spelling', !prefs.spelling); ed.spell(); if (prefs.spelling) this.say('Your browser marks it. Some browsers can be set to send the text to a company for that'); }, { on: prefs.spelling }], ['All commands', () => this.palette(), { stays: true, keys: 'Ctrl+/' }], ['Keyboard', () => this.keys(), { stays: true }]].filter((l) => l !== false), { end: true });
    }
    zooms(near) { const { ed } = this; this.menu(near, [0.5, 0.75, 1, 1.25, 1.5, 2].map((z) => [`${z * 100}%`, () => { const top = ed.anchor(); ed.zoom = z; ed.resize(); ed.show({ top }); }, { on: ed.zoom === z }]), { end: true }); }
    downloads(near) {
      this.menu(near, [['Word', 'docx'], ['Markdown', 'md'], ['Web page', 'html'], ['Plain text', 'txt']].map(([n, k]) => [n, () => this.download(k)]).concat(this.ed.doc.cards.size && this.cardText ? [null, ['Only the notes beside the text', () => this.give(new Blob([this.cardText()], { type: 'text/plain' }), `${this.ed.file.name || 'Document'}, notes.txt`)]] : []), { end: true });
    }
    give(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

    // ---- small windows ------------------------------------------------------------------------------------------------------------------

    dialog(title, ...kids) {
      const box = h('dialog', { class: 'box', 'aria-label': title }, h('h2', {}, title), kids);
      this.ed.root.append(box);
      box.addEventListener('close', () => { box.remove(); if (!this.ed.shut) this.ed.focus(); });
      box.addEventListener('cancel', (e) => e.stopPropagation());
      box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); box.close(); } });
      box.addEventListener('pointerdown', (e) => { const r = box.getBoundingClientRect(); if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close(); });
      box.autofocus = Hand.on; // on a phone the first field would bring the keyboard
      box.showModal();
      return box;
    }
    count() {
      const { ed } = this, tell = (doc) => { const t = F.textOf(doc); return [F.countWords(t), [...t.replace(/\n/g, '')].length, [...t.replace(/\s/g, '')].length]; };
      ed.layout.run();
      const all = tell(ed.doc), part = !E.shut(ed.sel) && (() => { const t = E.textIn(ed.doc, ed.sel); return [F.countWords(t), [...t.replace(/\n/g, '')].length, [...t.replace(/\s/g, '')].length]; })();
      const box = this.dialog('Word count', h('div', { class: 'docs-count' }, [['Words', 0], ['Letters', 1], ['Letters without spaces', 2]].flatMap(([n, i]) => [h('span', {}, n), h('b', {}, part ? `${num(part[i])} of ${num(all[i])}` : num(all[i]))]), ed.flowing ? [] : [h('span', {}, 'Pages'), h('b', {}, num(ed.sheetCount))], h('span', {}, 'Time to read'), h('b', {}, this.minutes(all[0])), h('span', {}, 'Time to say'), h('b', {}, this.minutes(all[0], 130))),
        ed.readonly ? null : this.goal(),
        h('div', { class: 'actions end' }, h('button', { class: 'solid', type: 'button', onclick: () => box.close() }, 'Close')));
    }
    minutes(n, each = 230) { const m = n / each; return !n ? 'None' : m < 1 ? 'Under a minute' : m < 90 ? many(Math.round(m), 'minute') : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`; }
    /** How many words it should have. It's part of the document, so everybody who writes in it sees the same. */
    goal() {
      const { ed } = this, input = h('input', { type: 'text', inputmode: 'numeric', value: ed.doc.goal || '', placeholder: 'None', 'aria-label': 'Goal in words', onchange: () => {
        const n = parseInt(input.value.replace(/\D/g, '')) || undefined, goal = n && Math.min(n, 1e7);
        input.value = goal || ''; ed.apply({ doc: { ...ed.doc, goal }, sel: ed.sel }, 'edit', { follow: false }); this.far = 1; this.stateText();
      } });
      return h('label', { class: 'docs-goal' }, h('span', {}, 'Goal in words'), input);
    }
    keys() {
      const l = [['Bold, italic, underline', 'Ctrl+B  I  U'], ['Strike through', 'Ctrl+Shift+X'], ['Link', 'Ctrl+K'], ['Heading 1 to 4', 'Ctrl+Alt+1 to 4'], ['Normal text', 'Ctrl+Alt+0'], ['Lists', 'Ctrl+Shift+7  8  9'], ['Tick an item', 'Ctrl+Alt+Enter'], ['More or less indent', 'Ctrl+]  ['], ['Comment', 'Ctrl+Alt+M'], ['Footnote', 'Ctrl+Alt+F'], ['Page break', 'Ctrl+Enter'], ['Paste without formatting', 'Ctrl+Shift+V'], ['Find, replace', 'Ctrl+F  H'], ['All commands', 'Ctrl+/'], ['Equation', 'Ctrl+Alt+E'], ['Move a paragraph or row', 'Alt+Shift+↑  ↓'], ['Suggest instead of change', 'Ctrl+Alt+S'], ['Writing mode', 'Ctrl+Shift+F'], ['Note beside the text', 'Ctrl+Alt+N'], ['Hide or show the notes', 'Ctrl+Alt+H'], ['Leave the text with Tab', 'Esc, then Tab']];
      const box = this.dialog('Keyboard', h('p', {}, 'At the start of a line, #, -, 1., [], > and ``` followed by a space make a heading, a list, a checklist, a quote and code. Three dashes and Enter draw a line. A / on an empty line lists everything that can be put there. **bold**, *italic*, `code` and $$x^2$$ work while you type.'), h('div', { class: 'docs-count' }, l.flatMap(([a, b]) => [h('span', {}, a), h('b', {}, key(b))])), h('div', { class: 'actions end' }, h('button', { class: 'solid', type: 'button', onclick: () => box.close() }, 'Close')));
    }
    setup() {
      const { ed } = this, { page, header, footer, first } = ed.doc;
      let size = page.size, wide = !!page.wide, columns = page.columns || 1;
      const pick = (all, now, act) => { const box = h('div', { class: 'docs-pick' }, all.map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(v === now), onclick: (e) => { for (const b of box.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); act(v); } }, n))); return box; };
      const m = ['Top', 'Right', 'Bottom', 'Left'].map((n, i) => h('input', { type: 'number', min: 0, max: 120, step: 1, value: page.margins[i], 'aria-label': `${n} margin in millimeters` }));
      const slots = (l, n) => l.map((t, i) => h('input', { value: t, maxlength: 500, 'aria-label': `${n}, ${['left', 'middle', 'right'][i]}`, placeholder: ['Left', 'Middle', 'Right'][i] })), top = slots(header, 'Header'), low = slots(footer, 'Footer'), skip = h('input', { type: 'checkbox', checked: !!first });
      const save = () => {
        const next = { ...page, size, wide: wide ? 1 : undefined, columns: columns > 1 ? columns : undefined, margins: m.map((e, i) => (e.value !== '' && +e.value >= 0 && +e.value <= 120 ? Math.round(e.value * 10) / 10 : page.margins[i])) };
        box.close();
        ed.apply({ doc: { ...ed.doc, page: JSON.stringify(F.page(next)) === JSON.stringify(page) ? page : F.page(next), header: F.three(top.map((e) => e.value)), footer: F.three(low.map((e) => e.value)), first: skip.checked ? 1 : undefined }, sel: ed.sel });
        for (const [n, s] of ed.sheets) ed.sheet(s, n);
        ed.resize(); ed.show();
      };
      const box = this.dialog('Page setup', h('form', { class: 'docs-setup', method: 'dialog', onsubmit: (e) => { e.preventDefault(); save(); } },
        h('div', { class: 'actions' }, pick([['a4', 'A4'], ['letter', 'Letter']], size, (v) => { size = v; }), pick([[false, 'Upright'], [true, 'Sideways']], wide, (v) => { wide = v; }), pick([[1, 'One column'], [2, 'Two'], [3, 'Three']], columns, (v) => { columns = v; })),
        h('fieldset', {}, h('legend', {}, 'Margins in millimeters'), h('div', { class: 'four' }, m.map((e, i) => h('label', {}, ['Top', 'Right', 'Bottom', 'Left'][i], e)))),
        h('fieldset', {}, h('legend', {}, 'Header'), h('div', { class: 'slots' }, top)),
        h('fieldset', {}, h('legend', {}, 'Footer'), h('div', { class: 'slots' }, low), h('p', {}, '{page} stands for the number of the page, {pages} for how many there are, {title} for the title and {date} for today.'), h('button', { type: 'button', class: 'quiet edge', style: 'justify-self:start', onclick: () => { low[1].value = 'Page {page} of {pages}'; } }, 'Number the pages')),
        h('label', { class: 'tick' }, skip, 'Leave them out on the first page'),
        h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'quiet', onclick: () => box.close() }, 'Cancel'), h('button', { class: 'solid' }, 'Save'))));
    }

    // ---- links -----------------------------------------------------------------------------------------------------------------------------

    onClick(e) {
      this.ed.moved();
      const eq = e.target.closest?.('[data-o=eq]');
      if (eq && !this.ed.readonly && this.ed.pic) { this.equation(this.ed.pic); return; }
      const edit = e.target.closest?.('[data-s]');
      if (edit && !this.ed.readonly && E.shut(this.ed.sel) && !this.ed.talkRoom && !this.ed.writing) { this.suggestion(edit); return; }
      const a = e.target.closest?.('a');
      if (!a) return;
      if (e.ctrlKey || e.metaKey || this.ed.readonly) { this.visit(a.getAttribute('href')); return; }
      if (E.shut(this.ed.sel)) this.showLink(a);
    }
    /** An edit that somebody only suggested, from a Word file for example. */
    suggestion(near) {
      const { ed } = this, id = near.dataset.s, s = ed.doc.suggestions.get(id);
      const act = (yes) => () => { this.shut(); const doc = E.settle(ed.doc, id, yes); ed.apply({ doc, sel: E.inside(doc, { a: M.follows(ed.doc, doc, ed.sel.h), h: M.follows(ed.doc, doc, ed.sel.h) }) }, 'edit', { direct: true }); ed.focus(); };
      this.pop(near, h('div', { class: 'docs-ask' }, h('span', {}, `${s?.by ? s.by + ' suggested ' : 'Suggested '}${near.classList.contains('added') ? 'this' : near.classList.contains('removed') ? 'taking this out' : 'another look'}`), h('button', { type: 'button', class: 'quiet', onclick: act(true) }, 'Accept'), h('button', { type: 'button', class: 'quiet', onclick: act(false) }, 'Refuse')), { floats: true, focus: false });
    }
    /** What a picture shows, for those who can't see it. */
    describe() {
      const { ed } = this, spot = ed.pic;
      if (!spot) return;
      const now = F.slice(E.get(ed.doc, spot.id).runs, spot.at, spot.at + 1)[0].o.alt || '', input = h('input', { type: 'text', value: now, maxlength: 1000, placeholder: 'What does the picture show?', 'aria-label': 'What the picture shows' });
      this.pop(this.box || ed.root, h('form', { class: 'docs-ask', onsubmit: (e) => { e.preventDefault(); this.shut(); ed.apply({ doc: E.setThing(ed.doc, spot, { alt: input.value.trim() }).doc, sel: ed.sel }, 'edit', { follow: false }); ed.focus(); } }, input, h('button', { class: 'solid' }, 'Save')), { floats: true });
    }
    visit(url) { if (url?.[0] === '#') { const id = url.slice(1); if (E.placeOf(this.ed.doc, id)) this.ed.go({ id, at: 0 }); else this.say('The place it leads to is gone'); return; } const l = F.link(url); if (l) window.open(l, '_blank', 'noopener,noreferrer'); }
    /** The whole link around the cursor. */
    around() {
      const { ed } = this, { id, at } = ed.sel.h, { runs } = E.get(ed.doc, id), u = ed.now().link || F.slice(runs, at, at + 1)[0]?.a.link;
      if (!u) return null;
      let n = 0, from = -1, to = -1;
      for (const r of runs) { const e = n + r.t.length; if (r.a.link === u) { if (from < 0) from = n; to = e; } else if (n >= at) break; else from = -1; n = e; }
      return from < 0 ? null : { url: u, sel: { a: { id, at: from }, h: { id, at: to } } };
    }
    showLink(a) {
      const { ed } = this, l = this.around(), url = a.getAttribute('href');
      if (!l) return;
      this.pop(a, h('div', { class: 'docs-ask' }, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title: url, onclick: (e) => { e.preventDefault(); this.shut(); this.visit(url); } }, url[0] === '#' ? this.named(url) || 'A place that is gone' : url.replace(/^https?:\/\/(www\.)?|^mailto:/, '')), h('button', { type: 'button', class: 'quiet', onclick: () => { ed.sel = l.sel; this.link(); } }, 'Edit'), h('button', { type: 'button', class: 'quiet', onclick: () => { this.shut(); ed.apply({ doc: E.letters(ed.doc, l.sel, () => ({ link: undefined })).doc, sel: ed.sel }); ed.focus(); } }, 'Remove')), { floats: true, focus: false });
    }
    /** The first words of the paragraph that a link leads to. */
    named(url) { const b = E.get(this.ed.doc, url.slice(1)); return b ? F.plain(b.runs).slice(0, 80) : ''; }
    link() {
      const { ed } = this;
      if (ed.readonly) return;
      let { sel } = ed;
      if (E.shut(sel)) { const l = this.around(); if (l) sel = ed.sel = l.sel; }
      const now = ed.now().link || '', input = h('input', { type: 'text', inputmode: 'url', value: now[0] === '#' ? this.named(now) : now, placeholder: 'Address, or a heading', 'aria-label': 'Address', spellcheck: 'false', autocapitalize: 'off' });
      const list = h('div', { class: 'docs-menu inner' }), heads = () => {
        const v = input.value.trim().toLowerCase(), all = v === now.toLowerCase() || F.link(v) ? [] : E.headings(ed.doc).filter((x) => x.text.toLowerCase().includes(v)).slice(0, 6);
        list.replaceChildren(...all.map((x) => h('button', { type: 'button', onclick: () => save('#' + x.id) }, x.text)));
        list.hidden = !all.length;
      };
      const save = (to) => {
        const v = input.value.trim(), url = to || (now[0] === '#' && v === this.named(now)) ? to || now : !v ? undefined : F.link(v) || F.link(/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(v) ? 'mailto:' + v : /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(v) ? 'https://' + v : '');
        if (v && !url) { this.say('Only addresses of web pages and mail can be linked'); return; }
        this.shut();
        if (E.shut(sel)) { if (url) ed.apply(E.put(ed.doc, sel, [F.run(to ? this.named(to) : v, F.look({ ...ed.now(), link: url }))])); } else ed.apply({ doc: E.letters(ed.doc, sel, () => ({ link: url })).doc, sel: { a: sel.h, h: sel.h } });
        ed.focus();
      };
      const box = ed.boxOf(E.ordered(ed.doc, sel)[0]) || ed.root;
      input.addEventListener('input', heads); input.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && !list.hidden) { e.preventDefault(); list.firstChild.focus(); } });
      list.addEventListener('keydown', (e) => { const i = [...list.children].indexOf(document.activeElement) + { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (Number.isNaN(i)) return; e.preventDefault(); (list.children[i] || input).focus(); });
      heads();
      this.pop(box, h('div', {}, h('form', { class: 'docs-ask', onsubmit: (e) => { e.preventDefault(); save(); } }, input, h('button', { class: 'solid' }, now ? 'Change' : 'Link')), list), { floats: true });
      input.select();
    }

    // ---- finding ----------------------------------------------------------------------------------------------------------------------------------

    findOpen(more) {
      const { ed } = this;
      if (ed.readonly) more = false;
      const picked = !E.shut(ed.sel) && ed.sel.a.id === ed.sel.h.id ? E.textIn(ed.doc, ed.sel) : '';
      if (!this.find) {
        const act = (name, label, f) => h('button', { type: 'button', class: 'round', 'aria-label': label, title: label, onclick: f }, pic(name));
        const words = h('input', { placeholder: 'Find', 'aria-label': 'Find', spellcheck: 'false', oninput: () => { this.hit = null; this.look(true); }, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); } } }), says = h('span', { 'aria-live': 'polite' });
        const other = h('input', { placeholder: 'Replace with', 'aria-label': 'Replace with', spellcheck: 'false', onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.swap(); } } });
        const exact = h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': 'Match capital letters', title: 'Match capital letters', class: 'round', onclick: () => { const on = exact.getAttribute('aria-pressed') !== 'true'; exact.setAttribute('aria-pressed', String(on)); exact.style.color = on ? 'var(--accent)' : ''; this.look(true); } }, 'Aa');
        exact.style.textAlign = 'center';
        const whole = h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': 'Whole words only', title: 'Whole words only', class: 'round', html: svg(20, `<path ${line} d="M3 7v6M17 7v6M6.5 10h7"/>`), onclick: () => { const on = whole.getAttribute('aria-pressed') !== 'true'; whole.setAttribute('aria-pressed', String(on)); whole.style.color = on ? 'var(--accent)' : ''; this.look(true); } });
        const row = h('div', {}, other, h('button', { type: 'button', onclick: () => this.swap() }, 'Replace'), h('button', { type: 'button', onclick: () => this.swap(true) }, 'All'));
        this.find = Object.assign(h('div', { class: 'docs-find', role: 'search' }, h('div', {}, words, says, exact, whole, act('up', 'Previous', () => this.step(-1)), act('below', 'Next', () => this.step(1)), act('close', 'Close', () => this.findShut())), row), { words, says, other, exact, whole, row });
        ed.root.append(this.find);
        if (!still()) this.find.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: EASE });
      }
      this.find.row.hidden = !more;
      ed.keepSel = true;
      if (picked && picked.length < 200) this.find.words.value = picked;
      this.find.words.focus(); this.find.words.select();
      this.hit = null;
      this.look(!!this.find.words.value);
    }
    findShut() {
      const { ed, hit } = this;
      this.find?.remove(); this.find = null;
      ed.keepSel = false;
      this.hits = null; this.lit();
      if (hit) ed.sel = E.inside(ed.doc, { a: { id: hit.id, at: hit.from }, h: { id: hit.id, at: hit.to } });
      ed.focus();
    }
    /** Looks again. `go` moves to the first one after the cursor. */
    look(go) {
      const { ed, find } = this;
      this.hits = E.search(ed.doc, find.words.value, { exact: find.exact.getAttribute('aria-pressed') === 'true', whole: find.whole.getAttribute('aria-pressed') === 'true' });
      this.byId = Map.groupBy ? Map.groupBy(this.hits, (m) => m.id) : this.hits.reduce((m, x) => { (m.get(x.id) || m.set(x.id, []).get(x.id)).push(x); return m; }, new Map());
      if (this.hit) this.hit = this.hits.find((m) => m.id === this.hit.id && m.from === this.hit.from) || null;
      if (go && this.hits.length && !this.hit) { const [from] = E.ordered(ed.doc, ed.sel); this.show(this.hits.find((m) => !E.before(ed.doc, { id: m.id, at: m.from }, from) || (m.id === from.id && m.from === from.at)) || this.hits[0]); } else this.lit();
      this.tell();
    }
    tell() { const { find, hits, hit } = this; find.says.textContent = !find.words.value ? '' : !hits.length ? 'Nothing found' : hit ? `${num(hits.indexOf(hit) + 1)} of ${num(hits.length)}` : num(hits.length); }
    show(m) { this.hit = m; this.ed.reveal({ id: m.id, at: m.from }, true); this.ed.draw(this.ed.range()); this.lit(); this.tell(); }
    step(d) { const { hits, hit } = this; if (!hits?.length) return; this.show(hits[((hit ? hits.indexOf(hit) : d > 0 ? -1 : 0) + d + hits.length) % hits.length]); }
    swap(all) {
      const { ed, hits, hit, find } = this;
      if (!hits?.length) return;
      if (all) { ed.apply({ doc: E.replace(ed.doc, hits, find.other.value), sel: ed.sel }, 'edit', { follow: false }); this.say(`${many(hits.length, 'place')} changed`); this.hit = null; this.look(false); return; }
      if (!hit) return this.step(1);
      const i = hits.indexOf(hit);
      ed.apply({ doc: E.replace(ed.doc, [hit], find.other.value), sel: E.caret(hit.id, hit.from + find.other.value.length) }, 'edit', { follow: false });
      this.hit = null; this.look(false);
      if (this.hits.length) this.show(this.hits[Math.min(i + (this.hits[i]?.from < hit.from + find.other.value.length && this.hits[i]?.id === hit.id ? 1 : 0), this.hits.length - 1)]);
    }
    /** The browser paints these over the text, so the text itself stays as it is. */
    lit() {
      if (!window.Highlight) return;
      const { ed } = this;
      if (!CSS.highlights) return; // an older browser still goes from one to the next
      if (!this.hits?.length) { CSS.highlights.delete('docs-found'); CSS.highlights.delete('docs-here'); return; }
      const all = [], here = [];
      for (const id of new Set([...ed.edit.querySelectorAll('.para')].map((e) => e.dataset.id))) for (const m of this.byId.get(id) || []) (m === this.hit ? here : all).push(...ed.ranges(id, m.from, m.to));
      CSS.highlights.set('docs-found', new Highlight(...all)); CSS.highlights.set('docs-here', new Highlight(...here));
    }

    // ---- headings ---------------------------------------------------------------------------------------------------------------------------------------

    outline() {
      const { ed } = this;
      if (this.side) { this.side.remove(); this.side = null; } else {
        this.side = h('nav', { class: 'docs-side', 'aria-label': 'Headings' });
        ed.root.insertBefore(this.side, ed.scroller);
        this.headings();
        if (!still()) this.side.animate([{ opacity: 0, transform: 'translateX(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: EASE });
      }
      this.b.outline.setAttribute('aria-pressed', String(!!this.side));
    }
    headings() {
      if (!this.side) return;
      const { ed } = this, all = E.headings(ed.doc), sig = JSON.stringify(all);
      if (sig === this.heads) { if (this.side.children.length) return; }
      this.heads = sig;
      const low = Math.min(...all.map((x) => x.level));
      this.side.replaceChildren(h('h2', {}, 'Headings'), ...(all.length ? all.map((x) => h('button', { type: 'button', style: `--deep:${Math.min(4, x.level - low)}`, 'data-to': x.id, onclick: () => { if (this.dragged) return; ed.go({ id: x.id, at: 0 }); if (ed.flowing && this.side) this.outline(); }, onpointerdown: (e) => this.dragHead(e, x), onkeydown: (e) => { if (e.altKey && e.shiftKey && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); this.moveHead(x, e.key === 'ArrowUp' ? -1 : 1); } } }, x.text)) : [h('p', {}, 'Headings of the document are listed here.')]));
      this.nowHeading();
    }
    nowHeading() {
      if (!this.side) return;
      const { ed } = this, by = E.places(ed.doc).by, view = ed.scroller.getBoundingClientRect(), c = document.activeElement === ed.edit && ed.caretBox();
      // Where the cursor is, or what is at the top if the cursor isn't on the screen.
      let me = by.get(ed.sel.h.id), now = null;
      if (!c || c.bottom < view.top || c.top > view.bottom) for (const [, leaf] of [...ed.leaves].sort((a, b) => a[0] - b[0])) { const e = [...leaf.firstChild.querySelectorAll('.para')].find((x) => x.getBoundingClientRect().bottom > view.top + 60); if (e) { me = by.get(e.b.id) || me; break; } }
      for (const b of this.side.querySelectorAll('button')) { const q = by.get(b.dataset.to); if (q && !me.story && q.n <= me.n) now = b; }
      for (const b of this.side.querySelectorAll('[aria-current]')) if (b !== now) b.removeAttribute('aria-current');
      if (now && !now.hasAttribute('aria-current')) { now.setAttribute('aria-current', 'true'); now.scrollIntoView({ block: 'nearest' }); }
    }
    /** Puts a heading with all that belongs to it in front of the one before it, or behind the one after it. */
    moveHead(x, d) {
      const { ed } = this, all = E.headings(ed.doc), i = all.findIndex((y) => y.id === x.id), [, end] = E.sectionOf(ed.doc, x.id), at = (y) => E.placeOf(ed.doc, y.id).i;
      let to;
      if (d < 0) { let k = i - 1; while (k >= 0 && all[k].level > x.level) k--; if (k < 0 || !all[k].level) return; to = at(all[k]); } else { const next = all.find((y) => at(y) >= end); if (!next || next.level < x.level) return; [, to] = E.sectionOf(ed.doc, next.id); }
      ed.apply(E.moveSection(ed.doc, ed.sel, x.id, to), 'edit', { follow: false });
      this.headings();
      this.side.querySelector(`[data-to="${x.id}"]`)?.focus();
    }
    dragHead(e, x) {
      const { ed } = this, b = e.currentTarget;
      this.dragged = false;
      if (ed.readonly || e.button || e.pointerType === 'touch' || !x.level) return;
      const all = [...this.side.querySelectorAll('button')], [from, end] = E.sectionOf(ed.doc, x.id), at = (y) => E.placeOf(ed.doc, y.dataset.to).i, own = all.filter((y) => at(y) >= from && at(y) < end), mark = h('div', { class: 'docs-drop' }), box = this.side.getBoundingClientRect();
      let to = null;
      b.setPointerCapture(e.pointerId);
      const move = (m) => {
        if (!this.dragged) { if (Math.abs(m.clientY - e.clientY) < 5) return; this.dragged = true; this.side.append(mark); for (const y of own) y.classList.add('lifted'); }
        for (const y of own) y.style.translate = `0 ${m.clientY - e.clientY}px`;
        const rest = all.filter((y) => !own.includes(y)), next = rest.find((y) => { const r = y.getBoundingClientRect(); return m.clientY < r.top + r.height / 2; }), last = rest[rest.length - 1], r = (next || last || b).getBoundingClientRect();
        to = next ? at(next) : ed.doc.blocks.length;
        mark.style.cssText = `left:14px;right:14px;height:2px;top:${(next ? r.top : r.bottom) - box.top + this.side.scrollTop - 1}px`;
      };
      const stop = (m) => {
        for (const [n, f] of [['pointermove', move], ['pointerup', stop], ['pointercancel', stop]]) b.removeEventListener(n, f);
        mark.remove(); for (const y of own) { y.classList.remove('lifted'); y.style.translate = ''; }
        if (this.dragged && m.type === 'pointerup' && to !== null && (to < from || to > end)) { ed.apply(E.moveSection(ed.doc, ed.sel, x.id, to), 'edit', { follow: false }); this.headings(); }
        setTimeout(() => { this.dragged = false; }, 0);
      };
      for (const [n, f] of [['pointermove', move], ['pointerup', stop], ['pointercancel', stop]]) b.addEventListener(n, f);
    }

    // ---- comments ---------------------------------------------------------------------------------------------------------------------------------------------

    typing() { return !!document.activeElement?.closest?.('.docs-card'); }
    comment() {
      const { ed } = this;
      if (ed.readonly) return;
      if (E.shut(ed.sel)) { // the word that the cursor is in
        const b = E.get(ed.doc, ed.sel.h.id), n = ed.sel.h.at, s = F.plain(b.runs), l = /[\p{L}\p{N}]*$/u.exec(s.slice(0, n))[0].length, r = /^[\p{L}\p{N}]*/u.exec(s.slice(n))[0].length;
        if (!l && !r) return this.say('Select the words that the comment is about');
        ed.sel = { a: { id: b.id, at: n - l }, h: { id: b.id, at: n + r } };
      }
      this.draft = { sel: ed.sel };
      ed.drafting = true;
      ed.keepSel = true;
      ed.showTalk = true;
      this.stale = true;
      this.refresh();
      this.cards();
      this.draftCard?.querySelector('textarea').focus({ preventScroll: true });
    }
    cards() {
      const { ed } = this, { doc } = ed;
      if (this.typing() && this.kept === doc.comments) { this.stack(); return; }
      this.kept = doc.comments;
      const edits = this.edits();
      const have = this.have ??= new Map(), want = [], shown = ed.showTalk && !ed.writing;
      if (shown) for (const e of ed.edit.querySelectorAll('.said')) for (const c of e.dataset.c.split(' ')) if (doc.comments.has(c) && !doc.comments.get(c).done && !want.includes(c)) want.push(c);
      for (const e of ed.edit.querySelectorAll('.said')) { const ids = e.dataset.c.split(' '); e.classList.toggle('now', !!this.talking && ids.includes(this.talking)); e.classList.toggle('done', !shown || ids.every((c) => !doc.comments.has(c) || doc.comments.get(c).done)); }
      const small = !ed.talkRoom, list = small ? want.filter((c) => c === this.talking) : want;
      if (shown && !small) for (const e of ed.edit.querySelectorAll('[data-s]')) { const s = 's:' + e.dataset.s; if (edits.has(e.dataset.s) && !list.includes(s)) list.push(s); }
      for (const [id, e] of have) if (!list.includes(id)) { e.remove(); have.delete(id); }
      let box = small && (list.length || this.draft) ? this.sheetlet ??= h('div', { class: 'docs-sheetlet' }) : null;
      if (box) { if (!box.isConnected) ed.root.append(box); } else if (this.sheetlet) { this.sheetlet.remove(); this.sheetlet = null; }
      box ??= ed.talk;
      for (const id of list) {
        const s = id.startsWith('s:') && edits.get(id.slice(2)), c = s || doc.comments.get(id), old = have.get(id), sig = JSON.stringify(c), now = id === this.talking;
        let e = old;
        if (!e || e.sig !== sig) { e = s ? this.edit(s) : this.card(id, c); e.sig = sig; if (old) old.replaceWith(e); have.set(id, e); }
        if (e.parentNode !== box) box.append(e);
        e.classList.toggle('now', now);
      }
      if (this.draft && !this.draftCard) this.draftCard = this.newCard();
      if (this.draftCard) { if (!this.draft) { this.draftCard.remove(); this.draftCard = null; } else if (this.draftCard.parentNode !== box) box.append(this.draftCard); }
      this.stack();
    }
    /** Each card stands next to its text, and the one that is open pushes the others away. */
    stack() {
      const { ed } = this;
      if (!ed.talkRoom) return;
      const desk = ed.desk.getBoundingClientRect(), all = [];
      const y = (e) => e && e.getBoundingClientRect().top - desk.top;
      for (const [id, e] of this.have || []) { const t = ed.edit.querySelector(id.startsWith('s:') ? `[data-s="${id.slice(2)}"]` : `.said[data-c~="${id}"]`); if (t) all.push({ e, y: y(t), now: id === this.talking }); }
      if (this.draftCard) { const b = ed.boxOf(E.ordered(ed.doc, this.draft.sel)[0]); all.push({ e: this.draftCard, y: b ? b.top - desk.top : 0, now: true }); }
      all.sort((a, b) => a.y - b.y);
      const pin = Math.max(0, all.findIndex((c) => c.now)), high = all.map((c) => c.e.offsetHeight), top = all.map((c) => c.y);
      for (let i = pin - 1; i >= 0; i--) top[i] = Math.min(top[i], top[i + 1] - high[i] - 8);
      for (let i = pin + 1; i < all.length; i++) top[i] = Math.max(top[i], top[i - 1] + high[i - 1] + 8);
      all.forEach((c, i) => { const v = `${Math.round(top[i])}px`; if (c.e.style.top !== v) { if (!c.e.placed) { c.e.style.transition = 'none'; c.e.style.top = v; c.e.offsetHeight; c.e.style.transition = ''; c.e.placed = true; } else c.e.style.top = v; } });
    }
    card(id, c) {
      const { ed } = this, one = (x) => [h('div', { class: 'by' }, x.by && h('strong', {}, x.by), h('span', {}, x.at ? when(x.at) : '')), h('p', {}, x.text)];
      const change = (f) => { ed.apply({ doc: f(ed.doc), sel: ed.sel }, 'edit', { follow: false }); this.stale = true; this.soon(); };
      const area = h('textarea', { rows: 1, placeholder: 'Answer', 'aria-label': 'Answer', onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ed.focus(); } } });
      const send = () => { const text = area.value.trim(); if (!text) return; area.blur(); change((d) => E.setComment(d, id, { replies: [...d.comments.get(id).replies, { id: F.newId(), by: ed.options.name || '', at: Date.now(), text }] })); this.cards(); this.have.get(id)?.focus({ preventScroll: true }); };
      const e = h('div', { class: 'docs-card', role: 'article', 'aria-label': 'Comment', tabindex: 0 }, one(c), c.replies.map((r) => h('div', { class: 'answer' }, one(r))),
        ed.readonly ? null : [area, h('div', { class: 'row' }, h('button', { type: 'button', onclick: send }, 'Answer'), h('button', { type: 'button', onclick: () => { this.talking = null; change((d) => E.setComment(d, id, { done: 1 })); this.say('Settled. It stays in the file'); ed.focus(); } }, 'Settle'), h('button', { type: 'button', onclick: () => { this.talking = null; change((d) => E.setComment(d, id, null)); ed.focus(); } }, 'Delete'))]);
      const open = () => { if (this.talking !== id) { this.talking = id; this.cards(); } };
      e.addEventListener('pointerdown', open);
      e.addEventListener('focus', open);
      return e;
    }
    newCard() {
      const { ed } = this;
      const area = h('textarea', { rows: 2, placeholder: 'What do you want to say about it?', 'aria-label': 'Comment', onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); drop(); } } });
      const over = () => { this.draft = null; ed.drafting = false; ed.keepSel = !!this.find; area.blur(); this.stale = true; };
      const drop = () => { over(); this.cards(); this.soon(); ed.focus(); };
      const send = () => { const text = area.value.trim(), { sel } = this.draft; if (!text) return drop(); over(); const out = E.addComment(ed.doc, sel, text, ed.options.name || ''); this.talking = out.id; ed.apply({ doc: out.doc, sel: { a: sel.h, h: sel.h } }, 'edit', { follow: false }); ed.focus(); this.cards(); };
      return h('div', { class: 'docs-card now', role: 'article' }, area, h('div', { class: 'row' }, h('button', { type: 'button', onclick: send }, 'Comment'), h('button', { type: 'button', onclick: drop }, 'Cancel')));
    }

    // ---- pictures and columns by hand ---------------------------------------------------------------------------------------------------------------------------------

    /** The frame around a selected picture. Its corners change the size. */
    frame() {
      const { ed } = this, { a, h: to } = ed.sel, one = a.id === to.id && Math.abs(a.at - to.at) === 1 && E.get(ed.doc, a.id), at = Math.min(a.at, to.at), r = one && F.slice(one.runs, at, at + 1)[0];
      ed.pic = r?.o?.pic || r?.o?.eq !== undefined ? { id: a.id, at } : null;
      ed.root.toggleAttribute('data-thing', !!ed.pic);
      if (this.pulling) return;
      if (!ed.pic) { this.box?.remove(); this.box = null; return; }
      const e = ed.dom({ id: a.id, at }), img = e && (e[0].nodeType === 1 ? e[0].childNodes[e[1]] : e[0].nextSibling || e[0].parentNode.nextSibling);
      if (!img?.dataset?.o) { this.box?.remove(); this.box = null; return; }
      if (!this.box) {
        this.box = h('div', { class: 'docs-frame' }, ed.readonly ? [] : [0, 1, 2, 3].map(() => h('b')));
        this.box.addEventListener('pointerdown', (ev) => this.pull(ev));
        ed.over.append(this.box);
      }
      this.img = img;
      this.box.classList.toggle('plain', img.dataset.o !== 'pic');
      this.around_(img);
    }
    around_(img) {
      const { ed } = this, d = ed.desk.getBoundingClientRect(), q = img.getBoundingClientRect(), k = ed.scale;
      this.box.style.cssText = `left:${(q.left - d.left) / k}px;top:${(q.top - d.top) / k}px;width:${q.width / k}px;height:${q.height / k}px`;
    }
    pull(e) {
      const { ed, img } = this, n = [...this.box.children].indexOf(e.target);
      if (n < 0) return;
      e.preventDefault();
      const spot = ed.pic, q = img.getBoundingClientRect(), side = n % 2 ? 1 : -1, w0 = q.width / ed.scale, rate = q.height / q.width, most = Math.max(24, img.parentElement.clientWidth - parseFloat(getComputedStyle(img.closest('.para')).paddingLeft));
      let w = w0;
      this.pulling = true;
      e.target.setPointerCapture(e.pointerId);
      const move = (m) => { w = Math.max(24, Math.min(most, w0 + side * (m.clientX - e.clientX) / ed.scale)); img.style.width = `${w}px`; this.around_(img); };
      const end = () => {
        for (const [k, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) e.target.removeEventListener(k, f);
        this.pulling = false;
        ed.apply({ doc: E.setThing(ed.doc, spot, { w, h: w * rate }).doc, sel: ed.sel }, 'edit', { follow: false });
        const id = ed.elementOf(spot); if (id) { id.runs = null; ed.draw(ed.range()); }
        ed.focus();
      };
      for (const [k, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) e.target.addEventListener(k, f);
    }
    edgeOf(e) {
      if (this.pulling || e.pointerType === 'touch' || this.ed.readonly) return;
      const td = e.target.closest?.('td');
      let on = null;
      if (td) { const r = td.getBoundingClientRect(), i = td.c, last = i + td.across - 1; if (e.clientX > r.right - 5 && last + 1 < td.closest('table').b.cols.length) on = last; else if (e.clientX < r.left + 5 && i > 0) on = i - 1; }
      this.edge = on === null ? null : { grid: td.closest('table'), i: on };
      this.ed.edit.classList.toggle('docs-edge', !!this.edge);
    }
    dragEdge(e) {
      if (!this.edge || e.button || e.pointerType === 'touch') return;
      e.preventDefault(); e.stopPropagation();
      const { ed } = this, { grid, i } = this.edge, cols = [...grid.querySelectorAll('col')], full = grid.getBoundingClientRect().width / ed.scale, sum = grid.b.cols.reduce((n, c) => n + c.w, 0), w = grid.b.cols.map((c) => c.w / sum * full), all = full, start = [...w];
      this.pulling = true;
      const move = (m) => { const d = Math.max(28 - start[i], Math.min(start[i + 1] - 28, (m.clientX - e.clientX) / ed.scale)); w[i] = start[i] + d; w[i + 1] = start[i + 1] - d; cols.forEach((c, k) => { c.style.width = `${w[k] / all * 100}%`; }); };
      const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); this.pulling = false; grid.shape = null; ed.apply({ doc: E.widths(ed.doc, grid.dataset.id, w), sel: ed.sel }, 'edit', { follow: false }); };
      addEventListener('pointermove', move); addEventListener('pointerup', end);
    }

    // ---- printing --------------------------------------------------------------------------------------------------------------------------------------------------------------

    /** Every page as one sheet, from the same pieces that the screen shows. */
    sheets() {
      const { ed } = this;
      this.unprint();
      let { layout } = ed;
      const box = h('div', { class: `docs-measure docs-text paper ${ed.own}` });
      if (ed.flowing) { ed.measure.after(box); layout = new D.Layout(box, ed.draws); layout.set(ed.doc); }
      layout.run();
      const { g } = layout, out = h('div', { class: 'docs-print' });
      const was = ed.layout, flow = ed.flowing;
      ed.layout = layout; ed.flowing = false;
      for (let n = 0; n < layout.pages.length; n += g.cols) {
        const sheet = h('div', { class: 'docs-sheet' }), leaves = layout.pages.slice(n, n + g.cols).map((page, i) => { const leaf = h('div', { class: 'docs-leaf' }, h('div', { class: 'flow' })); leaf.style.cssText = ed.leafCss(n + i, 0); ed.fill(leaf, page); return leaf; });
        ed.sheet(sheet, n);
        sheet.style.top = '0';
        out.append(h('div', { class: `docs-page docs-text ${ed.own}`, style: `width:${g.W}px;height:${(g.H - 0.6).toFixed(2)}px` }, sheet, leaves));
      }
      ed.layout = was; ed.flowing = flow;
      box.remove();
      const rule = document.createElement('style');
      rule.textContent = `@page { size: ${g.mm[0]}mm ${g.mm[1]}mm; margin: 0; }`;
      out.append(rule);
      document.body.append(out);
      this.paper = out;
      return out;
    }
    unprint() { this.paper?.remove(); this.paper = null; this.printing = false; }
    async print() {
      const out = this.sheets();
      this.printing = true;
      await Promise.all([...out.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
      const name = document.title;
      if (this.ed.file.name) document.title = this.ed.file.name; // the browser offers it as the name of a PDF
      try { window.print(); } finally { document.title = name; }
      if (typeof Phone === 'undefined' || !Phone) setTimeout(() => this.unprint(), 1000); // there it says when it is over
    }
  }

  D.Around = Around;
  D.ui = { p, pic, key, num, many, still, when, EASE, STYLES, COLOURS, MARKS, DRAW };

  /** What a key does, or nothing. */
  Editor.prototype.keyFor = function ({ mod, alt, shift, k, code }) {
    const u = this.around, look = (n) => () => this.look(n), style = (s) => () => this.do('setStyle', s), list = (n) => () => this.do('toggleList', n), align = (a) => () => this.paras(() => ({ align: a }));
    if (!mod) return alt && shift ? { 5: look('s') }[code] || { ArrowUp: () => this.do('shift', -1), ArrowDown: () => this.do('shift', 1) }[k] || null : null;
    if (!alt && !shift && k === 'f') return () => u.findOpen();
    if (!alt && !shift && k === 'p') return () => u.print();
    if (k === '/' && !alt) return () => u.palette();
    if (this.readonly) return null;
    if (!alt && !shift) {
      const plain = { b: look('b'), i: look('i'), u: look('u'), k: () => u.link(), h: () => u.findOpen(true), z: () => this.undo(), y: () => this.redo(), s: () => { this.dirty = true; this.save(); u.say('Saved'); }, ']': () => this.do('indent', 1), '[': () => this.do('indent', -1), '\\': () => this.plain(), Enter: () => this.do('addBreak'), '.': () => this.look('up', 'super'), ',': () => this.look('up', 'sub'), e: look('code') };
      return plain[k] || null;
    }
    if (shift && !alt) {
      const byCode = { 7: list('number'), 8: list('bullet'), 9: list('check') }, byKey = { f: () => u.write?.(), z: () => this.redo(), x: look('s'), l: align(undefined), e: align('center'), r: align('right'), j: align('justify') };
      return byCode[code] || byKey[k] || null;
    }
    if (alt && !shift) return { 0: style(undefined), 1: style('h1'), 2: style('h2'), 3: style('h3'), 4: style('h4'), m: () => u.comment(), f: () => u.note(), e: () => u.equation(), s: () => u.suggesting(), n: () => u.addCard?.(), h: () => u.hideCards?.() }[code] || (k === 'Enter' ? () => { const { a, id } = E.get(this.doc, this.sel.h.id); if (a.list === 'check') this.check(id); } : null);
    return null;
  };

  /** Shows a file in an element. See docs/PROGRAMS.md. `options` can have a `name` for comments, `focus: false`, and `ready`. */
  D.open = function (element, file, options = {}) {
    const ed = new Editor(element, file, options), early = [];
    let ready = false, told;
    const opened = new Promise((r) => { told = r; });
    const load = async () => {
      let doc;
      try {
        const [bytes] = await Promise.all([file.read(), font()]);
        if (ed.shut) return;
        doc = F.read(bytes);
      } catch (e) {
        ed.root.replaceChildren(h('div', { class: 'docs-broken', role: 'alert' }, h('h2', {}, 'It can’t be opened'), h('p', {}, e.message || 'Something is wrong with this file.')));
        options.ready?.(e);
        return;
      }
      ed.around = new Around(ed);
      ed.start(doc);
      ready = true;
      for (const b of early) ed.changed(b);
      if (options.focus !== false && !ed.readonly && !matchMedia('(pointer: coarse)').matches) ed.focus();
      options.ready?.();
      told();
    };
    // The lines end where they do because of the letters, so the font has to be there first. It's in the same folder.
    const font = () => Promise.race([Promise.all(['300', '400', '500', '650'].map((w) => document.fonts.load(`${w} 16px Inter`))), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
    load();
    return {
      changed: (bytes) => { if (ready) ed.changed(bytes); else early.push(bytes); },
      close: () => (ready ? ed.close() : (ed.shut = true, ed.root.remove(), Promise.resolve())),
      save: () => (ready ? ed.save() : undefined),
      get unsaved() { return ready && !ed.readonly && ed.dirty; },
      /** The file as it is on the screen, for the draft. It isn't saved with that. */
      bytes: () => { if (!ready || ed.readonly) return null; ed.number(); return Docs.format.write(ed.doc); },
      menus: () => (ready && !ed.readonly ? ed.around.menus() : []),
      back: () => ready && ed.around.back(),
      ready: opened,
      editor: ed,
    };
  };
})();
