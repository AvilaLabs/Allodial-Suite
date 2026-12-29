// The editor. The document in memory is what counts, and the page shows a few leaves of it. What is typed goes into the document
// first and from there to the page. Only while an input method puts a word together does the browser write by itself, and then the
// document takes over what it wrote.
'use strict';
(() => {
  const D = Docs, F = D.format, E = D.edit, M = D.merging, { OBJECT, slice, length } = F;
  const quiet = matchMedia('(prefers-reduced-motion: reduce)'), MAC = /Mac|iP(hone|ad)/.test(navigator.platform);
  const GAP = 20, NARROW = 700, OURS = 'application/x-allodial-docs';
  /** What somebody chose once for all documents. Nothing of a document is in it. */
  const prefs = { smart: true, spelling: false, mini: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('docs') || '{}')); } catch {}
  const prefer = (k, v) => { prefs[k] = v; try { localStorage.setItem('docs', JSON.stringify(prefs)); } catch {} };
  const el = (tag, name, ...kids) => { const e = document.createElement(tag); if (name) e.className = name; e.append(...kids); return e; };
  const sameText = (a, b) => ['blocks', 'notes', 'comments', 'suggestions', 'cards', 'page', 'header', 'footer', 'first', 'styles', 'goal'].every((k) => a[k] === b[k]);

  class Editor {
    constructor(element, file, options = {}) {
      Object.assign(this, { file, options, readonly: !!file.readonly, undos: [], redos: [], urls: new Map(), leaves: new Map(), sheets: new Map(), hears: {}, zoom: 1, me: Math.floor(Date.now() / 864e5).toString(36) + F.newId().slice(0, 6), count: 0 });
      this.root = el('div', 'docs');
      this.scroller = el('div', 'docs-scroll'); this.desk = el('div', 'docs-desk'); this.paper = el('div', 'docs-papers');
      this.edit = el('div', 'docs-edit docs-text'); this.over = el('div', 'docs-over'); this.talk = el('div', 'docs-talk');
      this.measure = el('div', 'docs-measure docs-text');
      this.measure.setAttribute('aria-hidden', 'true');
      const aside = el('div', 'docs-aside', this.measure);
      this.paper.setAttribute('aria-hidden', 'true');
      Object.assign(this.edit, { contentEditable: this.readonly ? 'false' : 'true', spellcheck: this.marks && prefs.spelling, tabIndex: 0 });
      for (const [k, v] of Object.entries({ role: 'textbox', 'aria-multiline': 'true', 'aria-label': file.name || 'Document', ...(this.readonly ? { 'aria-readonly': 'true' } : {}), autocapitalize: 'sentences' })) this.edit.setAttribute(k, v);
      this.desk.append(this.paper, this.edit, this.over, this.talk);
      this.scroller.append(this.desk);
      this.root.append(this.scroller, aside);
      element.append(this.root);
      this.draws = { pic: (id) => this.url(id), note: (id) => (this.noteNumbers ??= new Map(E.noteOrder(this.doc).map((n, i) => [n, i + 1]))).get(id) || '?', number: (id) => (this.listNumbers ??= this.allNumbers()).get(id) || '', page: (id) => (this.flowing ? '' : this.layout.sheetOf(id) || '') };
      // The styles that were changed for this document are rules of their own, and only count inside of it.
      this.own = 'own-' + F.newId(); this.rules = document.createElement('style'); this.root.append(this.rules);
      for (const e of [this.edit, this.measure]) e.classList.add(this.own);
      this.layout = new D.Layout(this.measure, this.draws);
      this.end = new AbortController();
    }
    /** The one place that says whether anything may be marked in what you write. Spelling asks it, and so has everything like it. */
    get marks() { return !this.writing; }
    spell() { this.edit.spellcheck = this.marks && prefs.spelling; }
    on(name, f) { (this.hears[name] ??= []).push(f); }
    tell(name, ...a) { for (const f of this.hears[name] || []) f(...a); }
    listen(target, names, f, o = {}) { for (const n of names.split(' ')) target.addEventListener(n, f, { signal: this.end.signal, ...o }); }
    allNumbers() { const out = E.numbers(this.doc.blocks); for (const l of this.doc.notes.values()) E.numbers(l, out); return out; }

    // ---- opening and closing ------------------------------------------------------------------------------------------

    start(doc) {
      this.doc = doc;
      this.had = [doc]; // every version that was read or saved here, the oldest first
      this.sel = E.start(doc);
      this.changedDoc();
      this.resize();
      this.wire();
      this.show();
    }
    changedDoc() { this.dress(); this.noteNumbers = this.listNumbers = null; this.found = null; }
    /** What the document says about its styles, as rules for the page. */
    dress() {
      if (this.worn === this.doc.styles) return;
      this.worn = this.doc.styles;
      const FONT = { sans: 'Inter, system-ui, sans-serif', serif: 'var(--serif)', mono: 'var(--mono)' }, w = (v, on, off) => (v === undefined ? '' : v ? on : off);
      this.rules.textContent = Object.entries(this.doc.styles).map(([n, a]) => {
        const text = (a.font ? `font-family:${FONT[a.font]};` : '') + (a.size ? `font-size:${a.size}pt;` : '') + (a.color ? `color:${D.draw.ink(a.color)};` : '') + w(a.b, 'font-weight:650;', 'font-weight:400;') + w(a.i, 'font-style:italic;', 'font-style:normal;') + w(a.u, 'text-decoration:underline;', '');
        const lines = (a.line ? `--line:${a.line};` : '') + (a.align ? `text-align:${a.align};` : '') + (a.above !== undefined ? `padding-top:${a.above}pt;` : '') + (a.below !== undefined ? `padding-bottom:${a.below}pt;` : ''), at = `.docs-text.${this.own}`;
        if (n !== 'normal') return `${at} .para.${n}{${text}${lines}}`;
        return `${at}{${text}}` + (lines ? `${at} .para:not(.title,.subtitle,.h1,.h2,.h3,.h4,.quote,.code,.caption,.item){${lines}}` : '');
      }).join('\n') + (Object.keys(this.doc.styles).length ? `\n.docs-text.${this.own} .para.first{padding-top:0}\n.docs-text.${this.own} .para.cut{padding-bottom:0}\n.docs-text.${this.own} td .para:last-child{padding-bottom:0}` : '');
    }
    url(id) {
      if (!this.urls.has(id)) { const p = this.doc.pics.get(id); if (!p) return ''; this.urls.set(id, URL.createObjectURL(new Blob([p.bytes], { type: p.type }))); }
      return this.urls.get(id);
    }
    /** If it can't be saved it stays open, as nothing else has what was typed. */
    async close() {
      this.settle();
      while (this.saving || (this.dirty && !this.readonly)) {
        await this.save();
        if (this.failed) throw new Error('It couldn’t be saved. It is tried again in a moment.');
      }
      this.shut = true;
      this.end.abort();
      this.watch?.disconnect();
      globalThis.cancelIdleCallback?.(this.idle);
      this.hidePrint?.();
      this.root.remove();
      for (const u of this.urls.values()) URL.revokeObjectURL(u);
    }

    // ---- saving, and what others write -----------------------------------------------------------------------------------

    unsaved() {
      this.dirty = true;
      this.timer ||= setTimeout(() => this.save(), Math.max(800, this.file.pause || 0));
    }
    /** What was typed since the last time gets a number, so that everybody can tell whether they have it. */
    number() {
      if (!this.typed) return;
      this.typed = false;
      const seen = { ...this.doc.seen, [this.me]: ++this.count }, names = Object.keys(seen).sort();
      for (const n of names.slice(0, Math.max(0, names.length - M.NAMES))) if (n !== this.me) delete seen[n]; // the oldest go first, as a name starts with its day
      this.doc = { ...this.doc, seen };
      this.keep(this.doc);
    }
    /** One after the other. What is saved is only made when it is its turn, as something from elsewhere can be merged until then. */
    save() {
      clearTimeout(this.timer); this.timer = 0;
      if (!this.dirty || this.readonly) return this.saving;
      if (this.saving) return this.next ??= this.saving.then(() => { this.next = null; return this.save(); });
      this.dirty = false;
      this.number();
      const bytes = F.write(this.doc);
      this.last = bytes;
      return this.saving = (async () => {
        try { await this.file.save(bytes); this.failed = false; } catch (e) {
          if (!this.failed) this.tell('says', `It couldn’t be saved. ${e?.message || ''}`);
          this.failed = this.dirty = true;
          if (!this.shut) this.timer ||= setTimeout(() => this.save(), 4000);
        }
        this.saving = null;
        if (!this.failed) this.tell('saved');
      })();
    }
    /** Old versions are kept because one of them is what the next one from elsewhere was made from. */
    keep(doc) {
      const name = (d) => JSON.stringify(Object.entries(d.seen).sort()), n = name(doc), i = this.had.findLastIndex((d) => name(d) === n);
      if (i >= 0) this.had[i] = doc; else this.had.push(doc);
      if (this.had.length > 600) this.had = this.had.filter((_, i) => i === 0 || i > 300 || i % 8 === 0);
    }
    /** Another computer saved the file. What it says is merged with what is on the screen. */
    changed(bytes) {
      if (this.shut) return;
      if (this.composing) { this.waiting = bytes; return; }
      bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (this.last && !M.order(this.last, bytes)) return;
      let other;
      try { other = this.alike(F.read(bytes)); } catch (e) { this.tell('says', `What another computer saved can’t be read. ${e.message}`); return; }
      this.number();
      const mine = this.doc, doc = this.readonly ? other : M.meet(this.had, mine, other);
      if (doc === mine) { if (M.order(F.write(mine), bytes)) this.unsaved(); return; }
      this.keep(other);
      const top = this.anchor(), sel = { a: M.follows(mine, doc, this.sel.a), h: M.follows(mine, doc, this.sel.h) };
      this.doc = doc;
      this.sel = E.inside(doc, sel);
      this.changedDoc();
      this.show({ top });
      if (doc !== other) { this.keep(doc); this.unsaved(); }
      this.tell('merged');
    }
    /** Paragraphs that are the same as the ones here become the ones here, so nothing has to be measured or drawn again. */
    alike(other) {
      const mine = this.doc, by = new Map(mine.blocks.map((b) => [b.id, b])), one = (b) => { const m = by.get(b.id); return m && F.lineOf(m) === F.lineOf(b) ? m : b; };
      const notes = new Map([...other.notes].map(([id, l]) => { const m = mine.notes.get(id); return [id, m && m.length === l.length && m.every((b, i) => F.lineOf(b) === F.lineOf(l[i])) ? m : l]; }));
      return { ...other, blocks: other.blocks.map(one), notes };
    }
    /** The paragraph that has to stay where it is on the screen, and where that is. */
    anchor() {
      const box = this.scroller.getBoundingClientRect(), c = this.caretBox();
      if (c && c.bottom > box.top && c.top < box.bottom) return { id: this.sel.h.id, at: this.sel.h.at, y: c.top };
      for (const [, leaf] of [...this.leaves].sort((a, b) => a[0] - b[0])) for (const e of leaf.querySelectorAll('.para')) { const r = e.getBoundingClientRect(); if (r.bottom > box.top) return { id: e.b.id, at: e.from || 0, y: r.top, block: true, doc: this.doc }; }
      return null;
    }

    // ---- changing ----------------------------------------------------------------------------------------------------------

    /** Takes over what a function of edit.js gave. `how` groups the letters of a word for undo. */
    apply(out, how = 'edit', o = {}) {
      if (!out || this.readonly) return;
      if (this.suggesting && !o.direct && out.doc !== this.doc) out = D.review.suggest(this.doc, out, { by: this.options.name || '', at: Date.now(), sel: this.sel });
      if (out.doc !== this.doc) {
        if (out.doc.cards.size && (out.doc.blocks !== this.doc.blocks || out.doc.notes !== this.doc.notes) && E.places(out.doc) !== E.places(this.doc)) out = { ...out, doc: M.rehome(out.doc, this.doc) };
        const t = performance.now(), last = this.undos[this.undos.length - 1];
        if (how !== 'edit' && last && last.how === how && last.open && sameText(last.after, this.doc) && t - last.t < 1500 && t - last.began < 8000) Object.assign(last, { after: out.doc, to: out.sel, t });
        else this.undos.push({ before: this.doc, after: out.doc, from: this.sel, to: out.sel, how, t, began: t, open: true });
        if (this.undos.length > 1000) this.undos.shift();
        this.redos = [];
        this.doc = out.doc;
        this.changedDoc();
        this.typed = true;
        this.unsaved();
      }
      this.sel = out.sel || this.sel;
      this.pending = null;
      this.show({ follow: true, ...o });
    }
    closeGroup() { const l = this.undos[this.undos.length - 1]; if (l) l.open = false; }
    /** Only your own edits. What came from elsewhere since then stays, as taking back an edit is a merge too. */
    back(from, to) {
      this.settle();
      const e = from.pop();
      if (!e) return;
      const now = this.doc, sel = this.sel, plain = sameText(now, e.after);
      const doc = plain ? { ...e.before, seen: now.seen, pics: now.pics } : { ...M.docs(e.after, now, e.before), pics: now.pics };
      this.doc = doc;
      this.sel = E.inside(doc, plain ? e.from : { a: M.follows(now, doc, sel.a), h: M.follows(now, doc, sel.h) });
      to.push({ before: now, after: doc, from: sel, to: this.sel, how: 'edit', t: 0, began: 0 });
      this.changedDoc();
      this.pending = null;
      this.typed = true;
      this.unsaved();
      this.show({ follow: doc.blocks !== now.blocks || doc.notes !== now.notes }); // a note or a comment that comes back doesn't move the text
    }
    undo() { this.back(this.undos, this.redos); }
    redo() { this.back(this.redos, this.undos); }

    // ---- showing ---------------------------------------------------------------------------------------------------------------

    /**
     * The text as one column to write in, with `look` = { size, column, face }, or as before without one. The column has measurements of its own,
     * so what is known about the pages is still there afterwards.
     */
    asColumn(look) {
      const was = this.writing;
      if (!this.paged) { this.paged = this.layout; this.column = el('div', `docs-measure docs-text writes ${this.own}`); this.column.setAttribute('aria-hidden', 'true'); this.measure.after(this.column); }
      this.writing = look;
      if (!look) this.layout = this.paged; else if (!was || was.face !== look.face) this.layout = new D.Layout(this.column, this.draws);
      if (!look) this.column.replaceChildren();
      for (const l of [this.leaves, this.sheets]) { for (const e of l.values()) e.remove(); l.clear(); }
      this.high = this.total = null;
      this.spell();
    }
    /** How wide the text is where there are no pages. */
    flowWidth() { return this.writing ? Math.min(this.writing.column, (this.wide - 40) / this.writing.size) : this.wide - 40; }
    /** The room above the first line where there are no pages. */
    get head() { return this.writing ? 88 : 24; }
    /** The room there is. A narrow window shows the text without pages, as wide as the window. */
    resize() {
      const wide = this.scroller.clientWidth || 800, talk = this.wantsTalk() && wide > 1000 ? 292 : 0;
      this.wide = wide;
      this.flowing = !!this.writing || wide < NARROW || Hand.on;
      this.root.toggleAttribute('data-flow', this.flowing);
      this.layout.set(this.doc, { flow: this.flowing ? this.flowWidth() : 0 });
      const { W } = this.layout.g, room = wide - talk - 40;
      this.scale = this.writing ? this.writing.size : this.flowing ? 1 : Math.min(this.zoom, Math.max(room / W, 0.4));
      this.talkRoom = talk;
      const x = this.writing ? (wide - W * this.scale) / 2 : this.flowing ? 20 : Math.max(20, (wide - talk - W * this.scale) / 2);
      Object.assign(this.desk.style, { width: `${W}px`, marginLeft: `${x}px`, transform: this.scale === 1 ? '' : `scale(${this.scale})` });
      Object.assign(this.talk.style, { left: `${W + 24 / this.scale}px`, transform: this.scale === 1 ? '' : `scale(${1 / this.scale})`, transformOrigin: '0 0' });
    }
    /** Whether there is something for the margin: open comments, or suggested edits. */
    wantsTalk() { return !!this.showTalk && !this.writing && (!!this.drafting || [...this.doc.comments.values()].some((c) => !c.done) || (this.doc.suggestions.size > 0 && E.edits(this.doc).length > 0)); }
    topOf(n) {
      if (!this.flowing) return GAP + Math.floor(n / this.layout.g.cols) * (this.layout.g.H + GAP);
      let y = this.head;
      for (let i = 0; i < n; i++) y += this.layout.pages[i]?.h ?? 1800;
      return y;
    }
    /** Which pages are on the screen. */
    seen() {
      const from = this.scroller.scrollTop / this.scale, to = from + this.scroller.clientHeight / this.scale;
      if (!this.flowing) { const each = this.layout.g.H + GAP, k = this.layout.g.cols; return [Math.max(0, Math.floor((from - GAP) / each)) * k, Math.max(0, Math.floor((to - GAP) / each)) * k + k - 1]; }
      let y = this.head, a = -1, n = 0;
      for (; n < this.layout.pages.length; n++) { const h = this.layout.pages[n].h; if (a < 0 && y + h > from) a = n; y += h; if (y > to) break; }
      return [Math.max(0, a < 0 ? n - 1 : a), n];
    }
    /**
     * Brings the page in line with the document. `follow` scrolls to the cursor, `top` keeps a paragraph where it was.
     */
    show({ follow, top, still } = {}) {
      if (this.shut) return;
      const { layout } = this;
      if (this.composing) { this.later = true; this.tell('changed'); return; }
      layout.set(this.doc, { flow: this.flowing ? this.flowWidth() : 0 });
      const places = E.places(this.doc), spot = (p) => places.by.get(p.id);
      let a = layout.find(spot(this.sel.a), this.sel.a.at), h = this.sel.h.id === this.sel.a.id && this.sel.h.at === this.sel.a.at ? a : layout.find(spot(this.sel.h), this.sel.h.at);
      if (top) {
        const q = top.block ? M.follows(top.doc, this.doc, top) : top, n = layout.find(spot(q) || spot(this.sel.h), q.at);
        this.draw([n], a, h);
        const r = top.block ? this.elementOf(q)?.getBoundingClientRect() : this.boxOf(q);
        if (r) this.scroller.scrollTop += r.top - top.y;
      }
      const [from, to] = this.seen();
      layout.run(to + 1);
      // If the cursor is on a page that is there anyway, all of them are drawn at once. Drawing only its own would throw the others away, to be made again right after.
      let did = null;
      if (follow) { const near = this.range(); this.draw(did = near.includes(h) ? near : [h], a, h); this.reveal(); }
      const list = this.range();
      if (!did || did.join() !== list.join()) this.draw(list, a, h);
      const { header, footer, first } = this.doc, lines = [...header, ...footer].join('\n'), said = `${first ? 1 : 0}${lines}\n${lines.includes('{title}') ? this.titleOf() : ''}`;
      if (this.said !== said) { this.said = said; for (const [n, s] of this.sheets) this.slots(s, n); }
      if (!still) this.showSel();
      this.countOn();
      this.tell('changed');
    }
    range() {
      const [from, to] = this.seen(), out = [];
      this.layout.run(to + 1);
      const k = this.layout.g.cols;
      for (let n = Math.max(0, from - k); n <= to + k; n++) out.push(n);
      return out;
    }
    /** Counts the rest of the pages when there is time for it. */
    countOn() {
      this.height();
      if (this.layout.done || this.idle) return;
      const go = () => {
        this.idle = 0;
        if (this.shut || this.composing) return;
        this.layout.run(Infinity, performance.now() + 9);
        this.height();
        if (this.layout.done) { this.draw(this.range()); this.tell('counted'); } else this.idle = next(go);
      };
      const next = (f) => { const c = new MessageChannel(); c.port1.onmessage = () => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 60 }) : setTimeout(f, 4)); c.port2.postMessage(0); return 1; };
      this.idle = next(go);
    }
    height() {
      const { layout } = this, h = this.flowing ? this.topOf(layout.count) + 120 : this.topOf(layout.count);
      if (this.high !== h || this.highAt !== this.scale) { this.high = h; this.highAt = this.scale; this.desk.style.height = `${h}px`; this.desk.style.marginBottom = `${h * (this.scale - 1) + (this.typewriter ? this.scroller.clientHeight * 0.55 : this.writing ? this.scroller.clientHeight * 0.3 : 0)}px`; }
      if (this.total !== layout.count) { this.total = layout.count; for (const [n, s] of this.sheets) this.slots(s, n); }
    }
    /** Puts these pages, and the ones with the ends of the selection, into the page. The others leave it. */
    draw(list, a = this.layout.find(E.placeOf(this.doc, this.sel.a.id), this.sel.a.at), h = this.layout.find(E.placeOf(this.doc, this.sel.h.id), this.sel.h.at)) {
      const { layout } = this, { g } = layout, want = new Set([...list, a, h].flatMap((n) => (g.cols > 1 ? Array.from({ length: g.cols }, (_, i) => Math.floor(n / g.cols) * g.cols + i) : [n])).filter((n) => layout.pages[n]));
      for (const [n, e] of this.leaves) if (!want.has(n)) { e.remove(); this.leaves.delete(n); }
      for (const [n, e] of this.sheets) if (!want.has(n)) { e.remove(); this.sheets.delete(n); }
      let before = this.edit.firstChild;
      for (const n of [...want].sort((x, y) => x - y)) {
        let leaf = this.leaves.get(n);
        if (!leaf) {
          leaf = el('div', 'docs-leaf', el('div', 'flow'));
          this.leaves.set(n, leaf);
          this.edit.insertBefore(leaf, before);
          if (!this.flowing && !(n % g.cols)) { const s = el('div', 'docs-sheet'); this.sheets.set(n, s); this.paper.append(s); this.sheet(s, n); }
        } else before = leaf.nextSibling;
        const css = this.flowing ? `top:${this.topOf(n)}px;width:${g.W}px;` : this.leafCss(n);
        if (leaf.css !== css) { leaf.style.cssText = css; leaf.css = css; if (this.sheets.has(n)) this.sheet(this.sheets.get(n), n); }
        this.fill(leaf, layout.pages[n]);
      }
      const bare = this.doc.blocks.length === 1 && !F.length(this.doc.blocks[0].runs || []) && !Object.keys(this.doc.blocks[0].a || {}).length;
      if (this.root.hasAttribute('data-empty') !== bare) this.root.toggleAttribute('data-empty', bare);
      this.tell('drawn');
    }
    leafCss(n, top = this.topOf(n)) {
      const { g } = this.layout;
      return g.cols > 1 ? `top:${top}px;left:${g.left + n % g.cols * (g.w + g.gap)}px;width:${g.w}px;height:${g.H}px;padding:${g.top}px 0 ${g.bottom}px;` : `top:${top}px;width:${g.W}px;height:${g.H}px;padding:${g.top}px ${g.right}px ${g.bottom}px ${g.left}px;`;
    }
    /** How many sheets there are, and which one a page is on. */
    get sheetCount() { return Math.ceil(this.layout.count / this.layout.g.cols); }
    fill(leaf, page) {
      const c = this.draws;
      D.draw.kids(leaf.firstChild, page.items, c);
      let feet = leaf.children[1];
      if (!page.notes.length) { feet?.remove(); return; }
      if (!feet) leaf.append(feet = el('div', 'feet'));
      const have = new Map([...feet.children].map((e) => [e.dataset.note, e]));
      let at = feet.firstChild;
      for (const n of page.notes) {
        let e = have.get(n.id);
        if (e) have.delete(n.id); else { e = el('div', 'note'); e.dataset.note = n.id; }
        e.classList.toggle('goes-on', !!n.on);
        e.dataset.n = c.note(n.id);
        e.setAttribute('role', 'note');
        D.draw.kids(e, n.parts, c);
        if (e === at) at = at.nextSibling; else feet.insertBefore(e, at);
      }
      for (const e of have.values()) e.remove();
    }
    titleOf() { const b = this.doc.blocks.find((x) => x.a?.style === 'title') || this.doc.blocks.find((x) => x.a?.style === 'h1'); return b ? F.plain(b.runs).replaceAll(OBJECT, '').trim() : this.file.name || ''; }
    sheet(s, n) {
      const { g } = this.layout;
      s.style.cssText = `top:${this.topOf(n)}px;width:${g.W}px;height:${g.H}px;`;
      this.slots(s, n);
    }
    /** The lines at the top and the bottom of every page. */
    slots(s, n) {
      const { g } = this.layout, { header, footer, first } = this.doc, out = [];
      // The title and the date take a while, so they are only looked up where they are used.
      const what = { pages: () => this.sheetCount, page: () => n / g.cols + 1, title: () => this.titleOf(), date: () => new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' }) }, say = (t) => t.replace(/\{(pages|page|title|date)\}/g, (_, k) => what[k]());
      if (!(first && n === 0)) for (const [l, top] of [[header, true], [footer, false]]) if (l.some(Boolean)) {
        const e = el('div', 'docs-slots', ...l.map((t) => el('span', '', say(t))));
        e.style.cssText = `left:${g.left}px;right:${g.right}px;` + (top ? `top:${Math.max(8, g.top / 2 - 8)}px` : `bottom:${Math.max(8, g.bottom / 2 - 8)}px`);
        out.push(e);
      }
      s.replaceChildren(...out);
    }

    // ---- the cursor -------------------------------------------------------------------------------------------------------------------

    partsOf(id) { return [...this.edit.querySelectorAll(`.para[data-id="${id}"]`)]; }
    elementOf(p) { const all = this.partsOf(p.id); return all.find((e) => p.at >= e.from && p.at < e.to) || all[all.length - 1]; }
    /** A place in the document as one in the page: [node, offset]. */
    dom(p) {
      const e = this.elementOf(p);
      if (!e) return null;
      let n = Math.max(0, Math.min(p.at, e.to) - e.from), k = 0;
      for (const c of e.childNodes) {
        if (c.dataset?.fill !== undefined) break;
        const o = c.dataset?.o, t = o ? null : c.nodeType === 3 ? c : c.firstChild, long = o ? 1 : t?.data.length || 0;
        if (o ? n === 0 : n <= long) return o ? [e, k] : [t, n];
        n -= long; k++;
      }
      return [e, k];
    }
    /** And back again. */
    place(node, offset) {
      if (!this.edit.contains(node)) return null;
      const e = (node.nodeType === 1 ? node : node.parentElement).closest('.para');
      if (!e || !e.b) {
        const all = [...this.edit.querySelectorAll('.para')];
        if (!all.length) return null;
        const child = node.nodeType === 1 ? node.childNodes[offset] : null, after = all.find((x) => (child ? child === x || child.contains(x) || child.compareDocumentPosition(x) & 4 : node.compareDocumentPosition(x) & 4 && !node.contains(x)));
        const last = all[all.length - 1];
        return after ? { id: after.b.id, at: after.from } : { id: last.b.id, at: last.to };
      }
      let n = 0;
      const top = node === e ? null : (() => { let x = node; while (x.parentNode !== e) x = x.parentNode; return x; })();
      let k = 0;
      for (const c of e.childNodes) {
        if (top ? c === top : k === offset) break;
        n += c.dataset?.fill !== undefined ? 0 : c.dataset?.o ? 1 : c.textContent.length;
        k++;
      }
      if (top) n += top.dataset?.o ? (offset ? 1 : 0) : node.nodeType === 3 ? offset : offset ? top.textContent.length : 0;
      return { id: e.b.id, at: Math.min(e.from + n, length(e.b.runs) + 1e6) };
    }
    showSel() {
      const s = getSelection(), focus = document.activeElement === this.edit;
      if (!focus && !this.readonly) { this.tell('selection'); return; }
      const a = this.dom(this.sel.a), h = E.shut(this.sel) ? a : this.dom(this.sel.h);
      if (a && h) {
        const now = s.anchorNode && this.edit.contains(s.anchorNode) && this.edit.contains(s.focusNode) ? [this.place(s.anchorNode, s.anchorOffset), this.place(s.focusNode, s.focusOffset)] : null;
        const right = now && now[0]?.id === this.sel.a.id && now[0].at === this.sel.a.at && now[1]?.id === this.sel.h.id && now[1].at === this.sel.h.at;
        if (!right) s.setBaseAndExtent(...a, ...h);
      }
      this.tell('selection');
    }
    /** Takes over where the browser has the cursor. With a finger the click comes before the browser says that it moved, so both end here. */
    moved() { if (!this.readSel()) return; if (!this.composing) { this.pending = null; this.closeGroup(); } this.tell('selection'); }
    readSel() {
      const s = getSelection();
      if (!s.anchorNode || !this.edit.contains(s.anchorNode) || !this.edit.contains(s.focusNode)) return false;
      const a = this.place(s.anchorNode, s.anchorOffset), h = s.isCollapsed ? a : this.place(s.focusNode, s.focusOffset);
      if (!a || !h) return false;
      const was = this.sel;
      if (a.id === was.a.id && a.at === was.a.at && h.id === was.h.id && h.at === was.h.at) return false;
      this.sel = { a, h };
      if (!this.composing) this.sel = E.inside(this.doc, this.sel);
      return true;
    }
    /** On a phone the keyboard only comes back if it was there, since it takes half of the screen. A finger on the text always brings it. */
    keyed() { if (!Hand.on || !this.around || this.around.wrote || this.around.format) this.edit.focus({ preventScroll: true }); }
    focus() { this.keyed(); this.showSel(); }
    /** Where a place is on the screen. */
    boxOf(p) {
      const d = this.dom(p);
      if (!d) return null;
      const r = document.createRange();
      r.setStart(...d);
      let b = r.getClientRects()[0];
      if (!b) { const e = this.elementOf(p), k = d[0] === e ? e.childNodes[d[1]] || e.lastChild : null; b = k?.getBoundingClientRect?.() || e.getBoundingClientRect(); if (!b.height) b = e.getBoundingClientRect(); }
      return b;
    }
    caretBox() { return this.boxOf(this.sel.h); }
    /** Scrolls as little as it takes to have the cursor on the screen. */
    reveal(p = this.sel.h, middle) {
      const n = this.layout.find(E.placeOf(this.doc, p.id), p.at);
      if (!this.leaves.has(n)) this.draw([n]);
      const left = this.typewriter && this.lifting?.playState === 'running' ? parseFloat(getComputedStyle(this.desk).translate.split(' ')[1]) || 0 : 0; // still on its way from the line before
      if (left) this.lifting.cancel();
      const b = this.boxOf(p), box = this.scroller.getBoundingClientRect();
      if (!b) return;
      if (this.typewriter && !middle && p === this.sel.h) { this.level(b.top + b.height / 2 - box.top - box.height * 0.45, left); return; }
      const near = Math.min(56, box.height / 5), up = b.top - box.top - near, down = b.bottom - box.bottom + (this.writing ? box.height * 0.22 : near); // what you write never sticks to the lower edge
      if (middle && (up < 0 || down > 0)) this.scroller.scrollTop += b.top - box.top - box.height / 3;
      else if (up < 0) this.scroller.scrollTop += up; else if (down > 0) this.scroller.scrollTop += down;
      if (this.flowing || this.scroller.scrollWidth <= this.scroller.clientWidth) return;
      if (b.left < box.left + 8) this.scroller.scrollLeft += b.left - box.left - 40; else if (b.right > box.right - 8) this.scroller.scrollLeft += b.right - box.right + 40;
    }
    /** The line that is written stays at the same height, and the paper moves. */
    level(d, left = 0) {
      if (Math.abs(d) < 2 && !left) return;
      const was = this.scroller.scrollTop;
      this.scroller.scrollTop += d;
      const moved = quiet.matches || Math.abs(d) > 200 ? 0 : this.scroller.scrollTop - was + left;
      if (moved) this.lifting = this.desk.animate([{ translate: `0 ${moved}px` }, { translate: '0 0' }], { duration: 160, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    /** Goes to a place and shows it a third from the top. */
    go(p, h = p) {
      this.settle();
      this.sel = E.inside(this.doc, { a: p, h });
      this.pending = null;
      this.closeGroup();
      this.keyed();
      this.reveal(this.sel.a, true);
      this.show();
    }

    // ---- keys and typing ----------------------------------------------------------------------------------------------------------------

    wire() {
      const { edit } = this;
      this.listen(this.scroller, 'scroll', () => { if (!this.drawing) this.drawing = requestAnimationFrame(() => { this.drawing = 0; if (this.shut || this.composing) return; this.draw(this.range()); this.showKept(); }); }, { passive: true });
      this.watch = new ResizeObserver(() => { const low = this.scroller.clientHeight, less = low < this.low; this.low = low; if (less && Hand.on && !this.composing && document.activeElement === edit) this.reveal(); if (this.scroller.clientWidth !== this.wide && this.scroller.clientWidth) { const top = this.anchor(); this.resize(); this.show({ top }); } });
      this.watch.observe(this.scroller);
      this.listen(document, 'selectionchange', () => { if (!this.shut) this.moved(); });
      this.listen(edit, 'copy cut', (e) => this.onCopy(e));
      this.listen(edit, 'keydown', (e) => this.onKey(e));
      this.listen(edit, 'pointerdown', (e) => this.onPointer(e));
      this.listen(edit, 'click', (e) => { if (e.target.closest?.('a')) e.preventDefault(); else this.below(e); });
      // Where a finger touched, the browser sets the cursor by itself, and the old place would keep it from doing that.
      let touched = 0;
      this.listen(edit, 'pointerdown', (e) => { touched = e.pointerType === 'touch' ? e.timeStamp : 0; }, { capture: true });
      this.listen(edit, 'focus', (e) => { if (!touched || e.timeStamp - touched > 1000) this.showSel(); });
      this.listen(edit, 'dragstart', (e) => { if (e.target.closest?.('a, img')) e.preventDefault(); else if (e.dataTransfer) this.toClipboard(e.dataTransfer); });
      this.listen(window, 'pagehide', () => this.save());
      this.listen(document, 'visibilitychange', () => { if (document.hidden) this.save(); });
      if (this.readonly) return;
      this.listen(edit, 'beforeinput', (e) => this.onBefore(e));
      this.listen(edit, 'input', (e) => this.onInput(e));
      this.listen(edit, 'compositionstart', () => { this.readSel(); this.took = null; this.composing = true; this.later = false; });
      this.listen(edit, 'compositionend', () => { this.absorb(); this.composing = false; this.settle(true); });
      this.listen(edit, 'blur', () => this.settle());
      this.listen(edit, 'paste', (e) => { e.preventDefault(); this.paste(e.clipboardData); });
      this.listen(edit, 'dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
      this.listen(edit, 'drop', (e) => this.onDrop(e));
    }
    /** After an input method is done, the page is brought in line again. */
    settle(force) {
      if (!this.composing && !force) return;
      if (this.composing) { this.absorb(); this.composing = false; }
      this.show({ follow: true });
      if (this.waiting) { const b = this.waiting; this.waiting = null; this.changed(b); }
    }
    /** Reads back what the browser itself wrote into a paragraph. */
    absorb() {
      const s = getSelection(), node = s.focusNode;
      const e = node && this.edit.contains(node) ? (node.nodeType === 1 ? node : node.parentElement).closest('.para') : null;
      if (!e?.b) return;
      const b = E.get(this.doc, e.b.id);
      if (!b) return;
      let text = '';
      const walk = (n) => { for (const c of n.childNodes) { if (c.dataset?.o) text += OBJECT; else if (c.nodeType === 3) text += c.data; else if (c.localName === 'br') { if (c.dataset.fill === undefined && c !== n.lastChild) text += '\n'; } else walk(c); } };
      walk(e);
      const last = this.took?.e === e ? this.took.to : e.to, was = F.plain(slice(b.runs, e.from, last));
      if (text === was) return;
      let i = 0, n = was.length, m = text.length;
      while (i < n && i < m && was[i] === text[i]) i++;
      while (n > i && m > i && was[n - 1] === text[m - 1]) { n--; m--; }
      const put = text.slice(i, m).replaceAll(OBJECT, ''), sel = { a: { id: b.id, at: e.from + i }, h: { id: b.id, at: e.from + n } };
      const a = this.pending || (n > i ? undefined : E.lookAt(this.doc, sel.a));
      this.took = { e, to: last + put.length - (n - i) };
      const keep = this.pending;
      this.apply(E.type(this.doc, sel, put, a), 'type');
      this.pending = keep;
    }
    onInput(e) {
      if (this.composing && !this.instead) { this.absorb(); return; }
      // Some phone keyboards write without asking. The document takes the letters, and the page is drawn again.
      if (!this.instead) { this.absorb(); this.show(); return; }
      const f = this.instead;
      this.instead = null;
      for (const l of this.leaves.values()) l.remove();
      this.leaves.clear();
      f();
    }
    onBefore(e) {
      const t = e.inputType;
      // The browser says that the cursor moved only a little later, and a key may come before that.
      if (!this.composing && this.readSel()) { this.pending = null; this.closeGroup(); }
      if (this.composing || t === 'insertCompositionText' || !e.cancelable) {
        if (!this.composing) this.took = null;
        // Joining two paragraphs can't be read back from the page, so it's done here afterwards and the page is made again.
        if (/^delete/.test(t) && E.shut(this.sel)) {
          const d = t.endsWith('Forward') ? 1 : -1, b = E.get(this.doc, this.sel.h.id), { sel } = this;
          if (sel.h.at === (d > 0 ? length(b.runs) : 0)) this.instead = () => { this.composing = false; this.apply(E.erase(this.doc, sel, d)); };
        } else if (/^delete|^insertParagraph/.test(t) && !this.composing) { const { sel } = this; this.instead = () => this.apply(t === 'insertParagraph' ? E.split(this.doc, sel) : E.remove(this.doc, sel)); }
        return;
      }
      e.preventDefault();
      this.took = null;
      const ranges = e.getTargetRanges?.() || [], target = () => {
        const r = ranges[0], a = r && this.place(r.startContainer, r.startOffset), h = r && this.place(r.endContainer, r.endOffset);
        return a && h ? E.inside(this.doc, { a, h }) : this.sel;
      };
      const { doc, sel } = this, text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
      switch (t) {
        case 'insertText': this.type(text); break;
        case 'insertReplacementText': this.apply(E.type(doc, target(), text)); break;
        case 'insertLineBreak': this.type('\n'); break;
        case 'insertParagraph': this.enter(); break;
        case 'deleteContentBackward': case 'deleteContentForward': case 'deleteWordBackward': case 'deleteWordForward':
          if (t === 'deleteContentBackward' && this.coined === doc && E.shut(sel)) { this.coined = null; this.undo(); break; } // the two dollar signs come back
          this.apply(E.erase(doc, this.suggesting && E.shut(sel) ? E.caret(sel.h.id, D.review.hop(doc, sel.h, t.endsWith('Forward') ? 1 : -1).at) : sel, t.endsWith('Forward') ? 1 : -1, t.includes('Word')), E.shut(sel) ? 'erase' : 'edit'); break;
        case 'deleteSoftLineBackward': case 'deleteSoftLineForward': case 'deleteHardLineBackward': case 'deleteHardLineForward': {
          const r = E.shut(sel) ? target() : sel;
          this.apply(E.shut(r) ? E.erase(doc, sel, t.endsWith('Forward') ? 1 : -1) : E.remove(doc, r)); break;
        }
        case 'deleteByCut': case 'deleteContent': case 'deleteByDrag': this.apply(E.remove(doc, sel)); break;
        case 'historyUndo': this.undo(); break;
        case 'historyRedo': this.redo(); break;
        case 'formatBold': this.look('b'); break;
        case 'formatItalic': this.look('i'); break;
        case 'formatUnderline': this.look('u'); break;
        case 'formatStrikeThrough': this.look('s'); break;
        default: if (t.startsWith('insert') && text) this.apply(E.type(doc, sel, text));
      }
    }
    type(text) {
      const { sel } = this, here = E.shut(sel), space = text === ' ';
      if (space && here && this.linkify()) return;
      this.apply(E.type(this.doc, sel, text, this.pending || undefined), here && text !== '\n' ? 'type' : 'edit');
      if (/\s/.test(text)) this.closeGroup();
      if (here && text.length <= 2 && this.better(text)) return;
      if (!space) return;
      // "# " and the like, at the start of a line. It is a step of its own, so taking it back leaves what was typed.
      const p = this.sel.h, b = E.get(this.doc, p.id), head = p.at < 7 && F.plain(slice(b.runs, 0, p.at)), a = head && !head.includes(OBJECT) && E.shorthand(head, b.a);
      if (!a) return;
      const place = E.placeOf(this.doc, p.id);
      this.apply({ doc: E.setPara(this.doc, place, F.para(b.id, F.shape(a), slice(b.runs, p.at))), sel: E.caret(b.id) });
      this.closeGroup();
    }
    /** Quotes that point the right way, dashes, **bold** and the like. Always a step of its own, so taking it back leaves what was typed. */
    better(text) {
      const p = this.sel.h, b = E.get(this.doc, p.id);
      if (b.a.style === 'code' || E.lookAt(this.doc, p).code) return false;
      if (text === '/' && p.at === 1 && length(b.runs) === 1) { this.closeGroup(); this.tell('slash', p.id); return true; }
      const before = F.plain(slice(b.runs, Math.max(0, p.at - text.length - 60), p.at - text.length));
      const m = prefs.smart && E.smart(before, text, navigator.language), done = !m && /[*_`~$]$/.test(text) && E.inline(this.doc, p);
      if (!m && !done && Coin.makes(before, text)) { // inline came first, since these two may be the end of an equation
        this.closeGroup();
        this.apply(E.type(this.doc, { a: { id: p.id, at: p.at - 2 }, h: p }, Coin.SIGN));
        this.closeGroup();
        this.coined = this.doc;
        return true;
      }
      if (!m && !done) return false;
      this.closeGroup();
      if (done) { const now = done.look && F.look({ ...E.lookAt(done.doc, done.sel.h), [done.look]: undefined }); this.apply(done); if (now) { this.pending = now; this.tell('selection'); } } else this.apply(E.type(this.doc, { a: { id: p.id, at: p.at - m.cut }, h: p }, m.put));
      this.closeGroup();
      return true;
    }
    enter() {
      this.linkify('');
      const p = this.sel.h, b = E.get(this.doc, p.id), text = E.shut(this.sel) && length(b.runs) < 12 && !b.a.list && b.a.style !== 'code' ? F.plain(b.runs) : '', place = E.placeOf(this.doc, p.id);
      const bare = (a) => ({ doc: E.setPara(this.doc, place, F.para(b.id, F.shape(a), [])), sel: E.caret(b.id) });
      if (text === '```') { this.apply(bare({ style: 'code' })); this.closeGroup(); return; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(text) && !place.story && place.r === undefined) { const o = bare({}); this.apply(E.addRule(o.doc, o.sel)); this.closeGroup(); return; }
      this.apply(E.split(this.doc, this.sel));
      this.closeGroup();
    }
    /** An address that was typed becomes a link once a space follows it. */
    linkify(then = ' ') {
      const p = this.sel.h, b = E.get(this.doc, p.id);
      if (b.a.style === 'code' || !E.shut(this.sel)) return false;
      const m = /(^|[\s(])((?:https?:\/\/|www\.)[^\s<>"]{3,}[^\s<>"'.,;:!?)\]])$/i.exec(F.plain(slice(b.runs, Math.max(0, p.at - 2000), p.at)));
      if (!m) return false;
      const url = F.link(/^www/i.test(m[2]) ? 'https://' + m[2] : m[2]), sel = { a: { id: p.id, at: p.at - m[2].length }, h: p };
      if (!url || E.common(this.doc, sel).link) return false;
      if (then) this.apply(E.type(this.doc, this.sel, then, this.pending || undefined), 'type');
      this.apply({ doc: E.letters(this.doc, sel, () => ({ link: url })).doc, sel: this.sel });
      return true;
    }
    onKey(e) {
      if (e.isComposing || e.keyCode === 229) { // an input method is about to write
        if (!this.composing && !this.readonly && !E.shut(this.sel) && this.sel.a.id !== this.sel.h.id) this.apply(E.remove(this.doc, this.sel));
        return;
      }
      if (!this.composing && this.readSel()) { this.pending = null; this.closeGroup(); }
      const mod = MAC ? e.metaKey : e.ctrlKey && !e.getModifierState?.('AltGraph'), k = e.key.length === 1 ? e.key.toLowerCase() : e.key, code = /^(Digit|Key)(.)$/.exec(e.code)?.[2]?.toLowerCase();
      if (this.around?.keyFirst?.(e, k)) { e.preventDefault(); e.stopPropagation(); return; }
      const act = this.keyFor({ mod, alt: e.altKey, shift: e.shiftKey, k, code, ctrl: e.ctrlKey });
      if (act) { e.preventDefault(); e.stopPropagation(); act(); return; }
      if (mod && !e.altKey && ['a', 'Home', 'End'].includes(k)) {
        e.preventDefault();
        const story = E.placeOf(this.doc, this.sel.h.id).story, all = E.places(this.doc).all.filter((p) => p.story === story), end = all[all.length - 1], z = { id: end.id, at: length(E.blockAt(this.doc, end).runs) }, a = { id: all[0].id, at: 0 };
        this.sel = k === 'a' ? { a, h: z } : { h: k === 'End' ? z : a, a: e.shiftKey ? this.sel.a : k === 'End' ? z : a };
        this.pending = null; this.closeGroup();
        this.show({ follow: k !== 'a' });
        return;
      }
      if (k === 'PageDown' || k === 'PageUp') { if (!e.shiftKey && !mod && !e.altKey) { e.preventDefault(); this.turn(k === 'PageDown' ? 1 : -1); } return; }
      if (this.readonly) return;
      if (k === 'Tab' && !mod && !e.altKey) {
        // Escape first lets Tab leave the text, for those who move around with the keyboard.
        if (this.free) { this.free = false; return; }
        e.preventDefault();
        const d = e.shiftKey ? -1 : 1;
        if (E.tableAt(this.doc, this.sel.h.id)) this.apply(E.nextCell(this.doc, this.sel, d));
        else if (d < 0 || !E.shut(this.sel) || E.get(this.doc, this.sel.h.id).a.list) this.apply(E.indent(this.doc, this.sel, d));
        else this.type('\t');
        return;
      }
      this.free = k === 'Escape';
      if (k === 'Escape') { if (this.pic) { this.sel = { a: this.sel.h, h: this.sel.h }; this.show(); } else { const p = E.placeOf(this.doc, this.sel.h.id); if (p.story) { e.preventDefault(); e.stopPropagation(); this.toRef(p.story); } } }
      if ((k === 'ArrowUp' || k === 'ArrowDown') && !mod && !e.altKey && !e.shiftKey) this.overEdge(e, k === 'ArrowDown' ? 1 : -1);
    }
    /** From the last line of a page to the first of the next, at the same distance from the left. The browser may not find it alone. */
    overEdge(e, d) {
      const p = E.placeOf(this.doc, this.sel.h.id), n = this.layout.find(p, this.sel.h.at), leaf = this.leaves.get(n), box = this.caretBox();
      if (!leaf || !box || p.story || p.r !== undefined) return;
      const all = [...leaf.firstChild.children].filter((x) => x.b), edge = d > 0 ? all[all.length - 1] : all[0];
      if (!edge?.classList.contains('para') || edge.b.id !== p.id) return;
      const r = edge.getBoundingClientRect(), s = getComputedStyle(edge), pad = parseFloat(d > 0 ? s.paddingBottom : s.paddingTop) * this.scale;
      if (d > 0 ? box.bottom < r.bottom - pad - box.height * 0.7 : box.top > r.top + pad + box.height * 0.7) return;
      const next = this.layout.pages[n + d] && (this.leaves.get(n + d) || (this.draw([n, n + d]), this.leaves.get(n + d)));
      const to = next && [...next.firstChild.children].filter((x) => x.classList.contains('para')), t = to && (d > 0 ? to[0] : to[to.length - 1]);
      if (!t) return;
      e.preventDefault();
      const q = t.getBoundingClientRect(), z = getComputedStyle(t), y = d > 0 ? q.top + (parseFloat(z.paddingTop) + 6) * this.scale : q.bottom - (parseFloat(z.paddingBottom) + 6) * this.scale;
      this.sel = E.caret(t.b.id, d > 0 ? t.from : t.to);
      this.closeGroup();
      this.show({ follow: true });
      // The line is on the screen now, so the letter under the old place can be looked up.
      const y2 = y + (t.getBoundingClientRect().top - q.top), c = document.caretPositionFromPoint?.(box.left, y2), old = !c && document.caretRangeFromPoint?.(box.left, y2);
      const at = c ? this.place(c.offsetNode, c.offset) : old ? this.place(old.startContainer, old.startOffset) : null;
      if (at?.id === t.b.id) { this.sel = E.caret(at.id, at.at); this.showSel(); }
    }
    turn(d) {
      const box = this.scroller.getBoundingClientRect(), c = this.caretBox(), x = c?.left ?? box.left + 100, y = Math.min(Math.max(c?.top ?? box.top, box.top + 40), box.bottom - 40);
      this.scroller.scrollTop += d * (this.scroller.clientHeight - 60);
      this.draw(this.range());
      const q = document.caretPositionFromPoint?.(x, y), r = !q && document.caretRangeFromPoint?.(x, y), p = q ? this.place(q.offsetNode, q.offset) : r ? this.place(r.startContainer, r.startOffset) : null;
      if (p) { this.sel = E.inside(this.doc, { a: p, h: p }); this.pending = null; this.closeGroup(); this.showSel(); }
    }
    onPointer(e) {
      const t = e.target, para = t.closest?.('.para');
      if (e.button) return;
      this.free = false;
      if (para?.b?.a.list === 'check' && !this.readonly && !para.from) {
        const r = para.getBoundingClientRect(), pad = parseFloat(getComputedStyle(para).paddingLeft) * this.scale;
        if (e.clientX < r.left + pad && e.clientX > r.left + pad - (e.pointerType === 'touch' ? 48 : 32) * this.scale && e.clientY < r.top + (e.pointerType === 'touch' ? 36 : 26) * this.scale) { e.preventDefault(); this.check(para.b.id); return; }
      }
      const to = t.closest?.('.toc a');
      if (to) { e.preventDefault(); this.go({ id: to.dataset.to, at: 0 }); return; }
      const thing = para && t.closest('[data-o]');
      if (thing) {
        e.preventDefault();
        const at = this.place(para, [...para.childNodes].indexOf(thing));
        this.focus();
        if (thing.dataset.o === 'note') { const l = this.doc.notes.get(thing.dataset.note); if (l) this.go({ id: l[0].id, at: 0 }); return; }
        this.sel = { a: at, h: { id: at.id, at: at.at + 1 } };
        this.closeGroup();
        this.show();
        return;
      }
      const note = t.classList?.contains('note') && t;
      if (note && e.clientX < note.getBoundingClientRect().left + 20 * this.scale) { e.preventDefault(); this.toRef(note.dataset.note); return; }
      if (e.detail >= 3 && para) { // a whole paragraph, without the start of the next one that the browser would add
        e.preventDefault();
        this.edit.focus({ preventScroll: true });
        this.sel = { a: { id: para.b.id, at: 0 }, h: { id: para.b.id, at: length(para.b.runs) } };
        this.closeGroup();
        this.show();
      }
    }
    /** The empty rest of a page belongs to the end of what stands over it. A phone would put the cursor at the start. */
    below(e) {
      if (e.detail > 1 || e.target.closest?.('.para, table, figure, .note, .toc') || this.sel.a.id !== this.sel.h.id || this.sel.a.at !== this.sel.h.at) return;
      const leaf = e.target.closest?.('.docs-leaf') ?? this.edit, over = [...leaf.querySelectorAll('.flow .para')].filter((p) => p.b && !p.closest('table') && p.getBoundingClientRect().bottom <= e.clientY), p = over.at(-1);
      if (!p || p.nextElementSibling && p.nextElementSibling.getBoundingClientRect().top <= e.clientY) return;
      this.sel = E.caret(p.b.id, Math.min(p.to ?? Infinity, length(p.b.runs)));
      this.closeGroup();
      this.keyed();
      this.show();
    }
    toRef(note) {
      for (const p of E.places(this.doc).all) {
        const b = E.blockAt(this.doc, p);
        if (!F.factsOf(b).notes.includes(note)) continue;
        let at = 0;
        for (const r of b.runs) { at += r.t.length; if (r.o?.note === note) return this.go({ id: p.id, at }); }
      }
    }
    check(id) {
      const p = E.placeOf(this.doc, id), b = E.blockAt(this.doc, p);
      this.apply({ doc: E.setPara(this.doc, p, F.para(id, F.shape({ ...b.a, done: b.a.done ? undefined : 1 }), b.runs)), sel: this.sel }, 'edit', { follow: false });
      this.tell('spoken', b.a.done ? 'Not done' : 'Done');
    }

    // ---- looks ---------------------------------------------------------------------------------------------------------------------------------

    now() { return this.pending || E.common(this.doc, this.sel); }
    /** Turns a look on or off, or sets it to a value. Without a selection it's for what is typed next. */
    look(key, value = 1) {
      const now = this.now(), v = value === 1 && now[key] ? undefined : value || undefined, more = key === 'up' && now.up === value ? undefined : v;
      if (E.shut(this.sel)) { this.pending = F.look({ ...now, [key]: more }); this.focus(); this.tell('selection'); return; }
      this.apply(E.letters(this.doc, this.sel, () => ({ [key]: more })));
      this.focus();
    }
    plain() {
      if (E.shut(this.sel)) { this.pending = F.PLAIN; this.focus(); this.tell('selection'); return; }
      this.apply(E.letters(this.doc, this.sel, () => ({ b: undefined, i: undefined, u: undefined, s: undefined, code: undefined, up: undefined, size: undefined, color: undefined, mark: undefined })));
    }
    paras(change) { this.apply(E.paras(this.doc, this.sel, change)); this.focus(); }
    do(name, ...a) { this.apply(E[name](this.doc, this.sel, ...a)); this.focus(); }

    // ---- copying and pasting -----------------------------------------------------------------------------------------------------------------------

    toClipboard(to) {
      if (E.shut(this.sel)) return false;
      const blocks = E.copy(this.doc, this.sel), part = { ...this.doc, blocks, seen: {}, comments: new Map(), suggestions: new Map(), cards: new Map(), header: ['', '', ''], footer: ['', '', ''] };
      to.setData('text/plain', D.write.text(part).replace(/\n$/, ''));
      to.setData('text/html', D.write.html(part, '', true));
      const bytes = F.write(part);
      if (bytes.length < 24 << 20) to.setData(OURS, base64(bytes));
      return true;
    }
    onCopy(e) {
      e.preventDefault();
      if (!this.toClipboard(e.clipboardData)) return;
      if (e.type === 'cut' && !this.readonly) this.apply(E.remove(this.doc, this.sel));
    }
    async onDrop(e) {
      e.preventDefault();
      const c = document.caretPositionFromPoint?.(e.clientX, e.clientY), r = !c && document.caretRangeFromPoint?.(e.clientX, e.clientY), p = c ? this.place(c.offsetNode, c.offset) : r ? this.place(r.startContainer, r.startOffset) : null;
      if (!p) return;
      const data = e.dataTransfer, mine = data.getData(OURS), from = this.sel;
      this.edit.focus({ preventScroll: true });
      if (mine && !E.shut(from) && !e.ctrlKey && !e.altKey) { // moved inside of the document
        const s = E.pieces(this.doc, from).find((x) => x.b.id === p.id && p.at >= x.from && p.at <= x.to);
        if (s) return;
        const out = E.remove(this.doc, from), to = M.follows(this.doc, out.doc, p);
        const part = F.read(unbase64(mine));
        this.apply(E.paste(out.doc, { a: to, h: to }, part.blocks, part));
        return;
      }
      this.sel = E.inside(this.doc, { a: p, h: p });
      await this.paste(data);
    }
    async paste(data, plain) {
      const mine = data.getData(OURS), html = data.getData('text/html'), text = data.getData('text/plain'), files = [...data.files];
      this.closeGroup();
      const put = (part) => { this.apply(E.paste(this.doc, this.sel, part.blocks, part)); this.closeGroup(); if (html || mine) this.tell('pasted', text); };
      const { style } = E.get(this.doc, this.sel.h.id).a;
      if (plain || (style === 'code' && text)) return text && this.apply(E.type(this.doc, this.sel, text.replace(/\r\n?/g, '\n')));
      if (mine) try { const part = F.read(unbase64(mine)); return put(part); } catch {}
      const pics = files.filter((f) => /^image\//.test(f.type));
      const part = html ? D.read.html(html) : null;
      if (pics.length && !(part && part.blocks.some((b) => F.factsOf(b).text.trim()))) return this.addPics(pics);
      if (part?.blocks.length) { put(part); if (part.missed) this.tell('says', part.missed === 1 ? 'A picture is only on the web, so it was left out' : `${part.missed} pictures are only on the web, so they were left out`); return; }
      if (!text) return;
      // One address on a selection makes a link of it.
      const url = !/\s/.test(text.trim()) && F.link(text.trim());
      if (url && !E.shut(this.sel)) return this.apply({ doc: E.letters(this.doc, this.sel, () => ({ link: url })).doc, sel: this.sel });
      if (url) { this.apply({ ...E.put(this.doc, this.sel, [F.run(text.trim(), F.look({ link: url }))]) }); return; }
      put({ blocks: D.read.text(text).blocks });
    }
    async addPics(files) {
      for (const f of files) {
        let pic;
        try { pic = await picture(f); } catch (e) { this.tell('says', e.message); continue; }
        const most = this.layout.g.w, tall = this.flowing ? 1e9 : this.layout.g.h - 30, k = Math.min(1, most / pic.w, tall / pic.h);
        if (this.shut) return;
        this.apply(E.addPic(this.doc, this.sel, { ...pic, w: pic.w * k, h: pic.h * k, alt: '' }));
      }
    }

    /** Ranges of the page for some letters, as far as they are on it. */
    ranges(id, from, to) {
      const out = [];
      for (const e of this.partsOf(id)) {
        const a = Math.max(from, e.from), b = Math.min(to, e.to);
        if (a >= b) continue;
        const within = (at) => { let n = at - e.from; for (const [k, c] of [...e.childNodes].entries()) { const o = c.dataset?.o, t = o ? null : c.nodeType === 3 ? c : c.firstChild, l = o ? 1 : t?.data?.length || 0; if (n <= l) return o ? [e, k + n] : [t, n]; n -= l; } return [e, e.childNodes.length]; };
        const r = new Range();
        r.setStart(...within(a)); r.setEnd(...within(b));
        out.push(r);
      }
      return out;
    }
    /** While something else has the keyboard, the selection is still shown. */
    showKept() {
      if (!window.Highlight) return;
      const lost = this.keepSel && !this.pic && document.activeElement !== this.edit && !E.shut(this.sel);
      const all = lost ? E.pieces(this.doc, this.sel).flatMap((p) => this.ranges(p.b.id, p.from, p.to)) : [];
      if (!CSS.highlights) return;
      if (all.length) CSS.highlights.set('docs-kept', new Highlight(...all)); else CSS.highlights.delete('docs-kept');
    }
  }

  const base64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const unbase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  /** A picture from a file. Very large ones are made smaller, as they would make the document slow to save. */
  async function picture(file) {
    const bytes = new Uint8Array(await file.arrayBuffer()), p = F.picture(bytes), no = () => new Error('This kind of picture can’t be shown in a document.');
    if (p && p.w && p.h && Math.max(p.w, p.h) <= 2600) return { bytes, ...p };
    let map;
    try { map = await createImageBitmap(file); } catch { throw no(); }
    const k = Math.min(1, 2200 / Math.max(map.width, map.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(map.width * k)); c.height = Math.max(1, Math.round(map.height * k));
    c.getContext('2d').drawImage(map, 0, 0, c.width, c.height);
    const type = p?.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', blob = await new Promise((r) => c.toBlob(r, type, 0.88));
    if (!blob) throw no();
    const out = new Uint8Array(await blob.arrayBuffer());
    return { bytes: out, ...F.picture(out) };
  }

  D.Editor = Editor;
  D.tools = { prefs, prefer, el, quiet, MAC, sameText, base64, unbase64, picture };
})();
