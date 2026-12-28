// Writing in one text: in an object, in a table, or in the notes. The text in memory is what counts. What is typed goes there first
// and from there to the page. Only while an input method puts a word together does the browser write by itself, and then the text
// takes over what it wrote. The changes themselves are the ones of Docs.
'use strict';
(() => {
  const F = Slides.format, E = F.edit, X = Slides.edit, { slice, length } = F.docs;
  const MAC = /Mac|iP(hone|ad)/.test(navigator.platform), TEXT = 'application/x-allodial-slides-text';

  /** A table where every row and column has its settings, also the new ones. */
  const whole = (t) => (!t || (t.rows.every((r) => r.a) && t.cols.every((c) => c.a)) ? t : { ...t, rows: t.rows.map((r) => (r.a ? r : { ...r, a: F.row({}) })), cols: t.cols.map((c) => (c.a ? c : { ...c, a: F.docs.col({}) })) });

  class Writer {
    /** `host` has the paragraphs in it. `o.text` is what is written in, `o.changed(blocks, how)` draws it again, `o.table` says that it's a table. */
    constructor(host, o) {
      Object.assign(this, { host, o, table: !!o.table, end: new AbortController(), pending: null });
      this.doc = X.asDoc(o.table ? [o.table, X.END] : o.text);
      this.sel = E.start(this.doc);
      host.contentEditable = 'true'; host.spellcheck = false;
      host.classList.add('sl-writes');
      for (const [k, v] of Object.entries({ role: 'textbox', 'aria-multiline': 'true', 'aria-label': o.label || 'Text', autocapitalize: 'sentences' })) host.setAttribute(k, v);
      const on = (t, names, f) => { for (const n of names.split(' ')) t.addEventListener(n, f, { signal: this.end.signal }); };
      on(host.ownerDocument, 'selectionchange', () => this.moved());
      on(host, 'keydown', (e) => this.onKey(e));
      on(host, 'beforeinput', (e) => this.onBefore(e));
      on(host, 'input', () => { if (!this.composing) { this.absorb(); this.changed('type'); } });
      on(host, 'compositionstart', () => { this.readSel(); this.composing = true; });
      on(host, 'compositionend', () => { this.composing = false; this.absorb(); this.changed('type'); });
      on(host, 'copy cut', (e) => this.onCopy(e));
      on(host, 'paste', (e) => { e.preventDefault(); e.stopPropagation(); this.paste(e.clipboardData); });
      on(host, 'dragstart drop', (e) => e.preventDefault());
      on(host, 'click', (e) => { if (e.target.closest?.('a')) e.preventDefault(); });
    }
    get text() { return this.table ? whole(this.doc.blocks.find((b) => b.kind === 'table')) : this.doc.blocks; }
    /** Something else changed the text: undo, a button, another computer. The cursor stays where it was in the words. */
    take(text) {
      const next = X.asDoc(this.table ? [text, X.END] : text);
      if (this.text === text) return;
      const { follows } = Docs.merging;
      if (this.composing) return;
      const was = this.doc;
      this.doc = next;
      this.sel = this.inside(this.table ? this.sel : { a: follows(was, next, this.sel.a), h: follows(was, next, this.sel.h) });
      this.pending = null;
    }
    inside(sel) { const s = E.inside(this.doc, sel); if (this.table && (s.h.id === 'end' || s.a.id === 'end')) return E.start(this.doc); return s; }
    close() {
      if (this.composing) { this.composing = false; this.absorb(); this.changed('type'); }
      this.shut = true;
      this.end.abort();
      this.host.contentEditable = 'inherit'; this.host.removeAttribute('contenteditable'); this.host.classList.remove('sl-writes');
      for (const k of ['role', 'aria-multiline', 'aria-label', 'autocapitalize', 'spellcheck']) this.host.removeAttribute(k);
    }

    // ---- changing -------------------------------------------------------------------------------------------------------

    /** Takes over what a function of Docs gave. `how` groups the letters of a word for undo. */
    apply(out, how = 'edit') {
      if (!out) return;
      const other = out.doc !== this.doc;
      this.doc = out.doc;
      if (out.sel) this.sel = this.inside(out.sel);
      this.pending = null;
      if (other) this.changed(how); else this.showSel();
    }
    changed(how) { this.o.changed(this.text, how); this.showSel(); this.o.moved?.(); }
    now() { return this.pending || E.common(this.doc, this.sel); }
    para() { return E.get(this.doc, this.sel.h.id); }
    /** Sets a look for the selected letters, or for what is typed next. */
    look(change) {
      if (E.shut(this.sel)) {
        this.pending = F.look({ ...this.now(), ...change });
        if (!F.docs.plain(this.para().runs)) this.first = this.pending;
        this.focus(); this.o.moved?.();
        return;
      }
      this.apply(E.letters(this.doc, this.sel, () => change));
      this.focus();
    }
    paras(change) { this.apply(E.paras(this.doc, this.sel, typeof change === 'function' ? change : () => change)); this.focus(); }
    do(name, ...a) { this.apply(E[name](this.doc, this.sel, ...a)); this.focus(); }
    selectAll() {
      const all = E.places(this.doc).all, p = this.table && E.placeOf(this.doc, this.sel.h.id), mine = all.filter((q) => q.id !== 'end' && (!p || (q.r === p.r && q.c === p.c))), last = mine[mine.length - 1];
      if (!last) return;
      this.sel = { a: { id: mine[0].id, at: 0 }, h: { id: last.id, at: length(E.get(this.doc, last.id).runs) } };
      this.pending = null;
      this.showSel(); this.o.moved?.();
    }

    // ---- the cursor --------------------------------------------------------------------------------------------------------

    elementOf(id) { return this.host.querySelector(`.sl-p[data-id="${id}"]`); }
    /** A place in the text as one in the page: [node, offset]. */
    dom(p) {
      const e = this.elementOf(p.id);
      if (!e) return null;
      let n = p.at;
      for (const c of e.childNodes) { if (c.localName === 'br') break; const t = c.firstChild; if (!t) continue; if (n <= t.data.length) return [t, n]; n -= t.data.length; }
      return [e, 0];
    }
    place(node, offset) {
      if (!this.host.contains(node)) return null;
      const e = (node.nodeType === 1 ? node : node.parentElement).closest('.sl-p');
      if (!e?.b) {
        const all = [...this.host.querySelectorAll('.sl-p')], child = node.nodeType === 1 ? node.childNodes[offset] : null, next = child && all.find((x) => child === x || child.contains(x) || child.compareDocumentPosition(x) & 4), last = all[all.length - 1];
        return next ? { id: next.b.id, at: 0 } : last ? { id: last.b.id, at: length(last.b.runs) } : null;
      }
      const r = document.createRange();
      r.selectNodeContents(e); r.setEnd(node, offset);
      return { id: e.b.id, at: Math.min(r.toString().length, length(e.b.runs)) };
    }
    readSel() {
      const s = getSelection();
      if (!s.anchorNode || !this.host.contains(s.anchorNode) || !this.host.contains(s.focusNode)) return false;
      const a = this.place(s.anchorNode, s.anchorOffset), h = s.isCollapsed ? a : this.place(s.focusNode, s.focusOffset), was = this.sel;
      if (!a || !h || (a.id === was.a.id && a.at === was.a.at && h.id === was.h.id && h.at === was.h.at)) return false;
      this.sel = this.inside({ a, h });
      return true;
    }
    moved() { if (this.composing || this.shut || !this.readSel()) return; this.pending = null; this.o.pause?.(); this.o.moved?.(); }
    showSel() {
      if (this.composing || this.shut || this.host.getRootNode().activeElement !== this.host) return;
      const a = this.dom(this.sel.a), h = E.shut(this.sel) ? a : this.dom(this.sel.h), s = getSelection();
      if (!a || !h) return;
      if (s.anchorNode !== a[0] || s.anchorOffset !== a[1] || s.focusNode !== h[0] || s.focusOffset !== h[1]) s.setBaseAndExtent(...a, ...h);
    }
    focus() { if (this.shut) return; if (document.activeElement !== this.host) this.host.focus({ preventScroll: true }); this.showSel(); }
    /** Puts the cursor where the mouse is, or at the end. */
    at(x, y) {
      const c = x === undefined ? null : document.caretPositionFromPoint?.(x, y), r = !c && x !== undefined && document.caretRangeFromPoint?.(x, y), p = c ? this.place(c.offsetNode, c.offset) : r ? this.place(r.startContainer, r.startOffset) : null;
      if (p) this.sel = this.inside({ a: p, h: p }); else { const all = E.places(this.doc).all.filter((q) => q.id !== 'end'), q = all[this.table ? 0 : all.length - 1]; this.sel = E.caret(q.id, length(E.get(this.doc, q.id).runs)); }
      this.pending = null;
      this.focus(); this.o.moved?.();
    }

    // ---- typing --------------------------------------------------------------------------------------------------------------

    /** Reads back what the browser itself wrote into a paragraph. */
    absorb() {
      const s = getSelection(), e = s.focusNode && this.host.contains(s.focusNode) ? (s.focusNode.nodeType === 1 ? s.focusNode : s.focusNode.parentElement).closest('.sl-p') : null, b = e?.b && E.get(this.doc, e.b.id);
      if (!b) return;
      const text = [...e.childNodes].map((c) => (c.localName === 'br' ? '' : c.textContent)).join(''), was = F.docs.plain(b.runs);
      if (text !== was) {
        let i = 0, n = was.length, m = text.length;
        while (i < n && i < m && was[i] === text[i]) i++;
        while (n > i && m > i && was[n - 1] === text[m - 1]) { n--; m--; }
        const out = E.type(this.doc, { a: { id: b.id, at: i }, h: { id: b.id, at: n } }, text.slice(i, m), this.pending || undefined);
        this.doc = out.doc; this.sel = this.inside(out.sel); this.pending = null;
      }
      // What the browser made of the paragraph isn't known, so it is drawn anew.
      const now = E.get(this.doc, b.id), fresh = e.cloneNode(false);
      Object.assign(fresh, { b: null });
      e.replaceWith(fresh);
      if (now === b) this.o.redraw?.();
    }
    onBefore(e) {
      const t = e.inputType;
      e.stopPropagation();
      if (this.composing || t === 'insertCompositionText' || !e.cancelable) return;
      if (this.readSel()) this.pending = null;
      e.preventDefault();
      const { doc, sel } = this, text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '', d = t.endsWith('Forward') ? 1 : -1;
      switch (t) {
        case 'insertText': this.type(text); break;
        case 'insertLineBreak': this.type('\n'); break;
        case 'insertParagraph': this.enter(); break;
        case 'deleteContentBackward': case 'deleteContentForward': case 'deleteWordBackward': case 'deleteWordForward':
          if (t === 'deleteContentBackward' && this.coined === doc && E.shut(sel)) { this.coined = null; this.apply(E.type(doc, { a: { id: sel.h.id, at: sel.h.at - 1 }, h: sel.h }, '$$', E.lookAt(doc, sel.h))); break; } // the two dollar signs come back
          this.apply(E.erase(doc, sel, d, t.includes('Word')), E.shut(sel) ? 'erase' : 'edit'); break;
        case 'deleteSoftLineBackward': case 'deleteSoftLineForward': case 'deleteHardLineBackward': case 'deleteHardLineForward': {
          const r = e.getTargetRanges?.()[0], a = r && this.place(r.startContainer, r.startOffset), h = r && this.place(r.endContainer, r.endOffset), all = E.shut(sel) && a && h ? this.inside({ a, h }) : sel;
          this.apply(E.shut(all) ? E.erase(doc, sel, d) : E.remove(doc, all)); break;
        }
        case 'deleteByCut': case 'deleteContent': case 'deleteByDrag': this.apply(E.remove(doc, sel)); break;
        case 'historyUndo': this.o.undo?.(); break;
        case 'historyRedo': this.o.redo?.(); break;
        default: if (t.startsWith('insert') && text) { const r = e.getTargetRanges?.()[0], a = r && this.place(r.startContainer, r.startOffset), h = r && this.place(r.endContainer, r.endOffset); this.apply(E.type(doc, a && h ? this.inside({ a, h }) : sel, text)); }
      }
    }
    type(text) {
      const here = E.shut(this.sel);
      this.apply(E.type(this.doc, this.sel, text, this.pending || undefined), here && text !== '\n' ? 'type' : 'edit');
      if (/\s/.test(text)) this.o.pause?.();
      if (!here || text.length > 2) return;
      const p = this.sel.h, b = this.para(), before = F.docs.plain(slice(b.runs, 0, p.at - text.length));
      if (text === ' ' && !b.a.list && p.at < 5) { // "- " and "1. " begin a list. It's a step of its own, so taking it back leaves what was typed
        const a = E.shorthand(before + text, {});
        if (a && (a.list === 'bullet' || a.list === 'number') && !this.table) {
          this.o.pause?.();
          this.apply({ doc: E.setPara(this.doc, E.placeOf(this.doc, p.id), F.para(b.id, F.shape({ ...b.a, list: a.list, start: a.start }), slice(b.runs, p.at))), sel: E.caret(b.id) });
          this.o.pause?.();
          return;
        }
      }
      if (Coin.makes(before, text)) { this.o.pause?.(); this.apply(E.type(this.doc, { a: { id: p.id, at: p.at - 2 }, h: p }, Coin.SIGN, E.lookAt(this.doc, p))); this.o.pause?.(); this.coined = this.doc; return; }
      const m = E.smart(before.slice(-60), text, navigator.language);
      if (m) { this.o.pause?.(); const a = E.lookAt(this.doc, p); this.apply(E.type(this.doc, { a: { id: p.id, at: p.at - m.cut }, h: p }, m.put, a)); this.o.pause?.(); }
    }
    enter() { const a = this.now(); this.apply(E.split(this.doc, this.sel)); if (!F.docs.plain(this.para().runs) && a !== F.docs.PLAIN) this.pending = F.look({ ...a, link: undefined }); this.o.pause?.(); }
    onKey(e) {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = MAC ? e.metaKey : e.ctrlKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (this.readSel()) this.pending = null;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (this.o.key?.(e, k, mod)) { stop(); return; }
      if (mod && !e.altKey) {
        const on = { b: 'bold', i: 'slant', u: 'u' }[k];
        if (on && !e.shiftKey) { stop(); this.toggle(on); return; }
        if (k === 'a') { stop(); this.selectAll(); return; }
        if (e.shiftKey && (e.code === 'Digit7' || e.code === 'Digit8')) { stop(); this.do('toggleList', e.code === 'Digit8' ? 'bullet' : 'number'); return; }
        if (e.shiftKey && 'lerj'.includes(k)) { stop(); this.paras({ align: { l: 'left', e: 'center', r: 'right', j: 'justify' }[k] }); return; }
        if (k === '.' && !e.shiftKey) { stop(); this.look({ up: this.now().up === 'super' ? undefined : 'super' }); return; }
        if (k === ',' && !e.shiftKey) { stop(); this.look({ up: this.now().up === 'sub' ? undefined : 'sub' }); return; }
      }
      if (k === 'Tab' && !mod && !e.altKey) {
        stop();
        const d = e.shiftKey ? -1 : 1, b = this.para();
        if (this.table) { const out = E.nextCell(this.doc, this.sel, d); this.apply(out); } else if (d < 0 || b.a.list || !E.shut(this.sel) || !this.sel.h.at) this.apply(E.indent(this.doc, this.sel, d)); else this.type('\t');
        return;
      }
      if (this.table && (k === 'ArrowDown' || k === 'ArrowUp') && !mod && !e.shiftKey) this.overRow(e, k === 'ArrowDown' ? 1 : -1);
    }
    /** From one row of a table to the next, if the cursor is on the last line of its cell. */
    overRow(e, d) {
      const p = E.placeOf(this.doc, this.sel.h.id), t = this.text, cell = t.rows[p.r].cells[p.c], b = E.get(this.doc, this.sel.h.id);
      if (cell[d > 0 ? cell.length - 1 : 0].id !== b.id) return;
      const s = getSelection(), box = s.rangeCount && s.getRangeAt(0).getClientRects()[0], el = this.elementOf(b.id).getBoundingClientRect();
      if (box && (d > 0 ? el.bottom - box.bottom > box.height * 0.6 : box.top - el.top > box.height * 0.6)) return;
      let r = p.r + d;
      while (t.rows[r] && E.covered(t, r, p.c)) r += d;
      if (!t.rows[r]) return;
      e.preventDefault();
      const l = t.rows[r].cells[p.c], q = l[d > 0 ? 0 : l.length - 1];
      this.sel = E.caret(q.id, Math.min(this.sel.h.at, length(q.runs)));
      this.showSel(); this.o.moved?.();
    }
    /** Turns a look on or off. Bold is set to 0 where the style itself is bold. */
    toggle(name) {
      const now = this.now(), base = this.o.style?.(this.para()) || {}, is = now[name] ?? (name === 'bold' ? base.weight >= 600 : name === 'slant' ? base.i : false);
      this.look({ [name]: name === 'u' || name === 's' ? (is ? undefined : 1) : is ? ((name === 'bold' ? base.weight >= 600 : base.i) ? 0 : undefined) : ((name === 'bold' ? base.weight >= 600 : base.i) ? undefined : 1) });
    }

    // ---- copying ----------------------------------------------------------------------------------------------------------------

    onCopy(e) {
      e.preventDefault(); e.stopPropagation();
      if (E.shut(this.sel)) return;
      const blocks = E.copy(this.doc, this.sel), flat = blocks.flatMap((b) => (b.kind === 'table' ? b.rows.flatMap((r) => r.cells.flat()) : [b]));
      e.clipboardData.setData('text/plain', blocks.map((b) => (b.kind === 'table' ? b.rows.map((r) => r.cells.map(F.plain).join('\t')).join('\n') : F.docs.plain(b.runs))).join('\n'));
      e.clipboardData.setData('text/html', Slides.clip.html(blocks));
      e.clipboardData.setData(TEXT, `[${flat.map(F.docs.lineOf)}]`);
      if (e.type === 'cut') this.apply(E.remove(this.doc, this.sel));
    }
    paste(data) {
      const mine = data.getData(TEXT), html = data.getData('text/html'), text = data.getData('text/plain');
      let blocks = null;
      this.o.pause?.();
      if (mine) try { blocks = F.readText(JSON.parse(mine)); } catch {}
      if (!blocks && html) blocks = Slides.clip.blocks(html);
      if (!blocks?.length && text) blocks = F.text(...text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n'));
      if (!blocks?.length) return this.o.files?.(data);
      const url = !/\s/.test(text.trim()) && F.docs.link(text.trim());
      if (url && !E.shut(this.sel)) this.apply(E.letters(this.doc, this.sel, () => ({ link: url })));
      else this.apply(E.paste(this.doc, this.sel, blocks));
      this.o.pause?.();
    }
  }
  Writer.MAC = MAC; Writer.TEXT = TEXT;
  Slides.Writer = Writer;
})();
