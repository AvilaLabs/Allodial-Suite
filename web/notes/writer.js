// The open note. It comes out of its card and goes back into it. The note in memory is what counts: what is typed goes there
// first and from there to the page. Only while an input method puts a word together does the browser write by itself, and then
// the note takes over what it wrote.
'use strict';
(() => {
  const N = Notes, F = N.format, E = N.edit, M = N.merging, C = N.convert, D = N.draw, { EASE } = N;
  const { length, plain, slice, NORMAL } = F, OURS = 'application/x-allodial-notes', MAC = /Mac|iP(hone|ad)/.test(navigator.platform);
  const FULL = 200000; // letters in one note that can be typed or pasted

  // ---- finding in the note --------------------------------------------------------------------------------------------------------

  const FOUND = ['notes-found', 'notes-here'], small = new WeakMap(), folded = (l) => { let s = small.get(l); if (s === undefined) small.set(l, s = F.fold(plain(l.runs))); return s; };
  /**
   * The bar in an open note, and the marks on what it found. The marks are painted by the browser over the text and are never in
   * the text itself, so they can't get into the note. A place is { id, from, to }, and the title has no id.
   */
  class Seek {
    constructor(w, q) {
      Object.assign(this, { w, hits: [], hit: null });
      const act = (name, label, f, keys) => D.knob(name, label, f, { keys: key(keys) });
      this.input = h('input', { type: 'text', value: q, placeholder: 'Find in this note', 'aria-label': 'Find in this note', spellcheck: 'false', autocomplete: 'off', enterkeyhint: 'search', maxlength: 200, oninput: () => { this.hit = null; this.look(); this.nearest(); } });
      this.says = h('span', { 'aria-live': 'polite' });
      this.bar = h('div', { class: 'nt-seek', role: 'search' }, D.pic('search'), this.input, this.says, this.up = act('up', 'Previous', () => this.step(-1), 'Shift+Enter'), this.down = act('down', 'Next', () => this.step(1), 'Enter'), act('close', 'Close', () => this.close(true), 'Escape'));
      this.bar.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // the cursor stays where it is
      this.over = h('div', { class: 'nt-title nt-over', 'aria-hidden': 'true', dir: 'auto', hidden: true });
      w.title.after(this.over);
      w.root.firstChild.prepend(this.bar);
      w.end.signal.addEventListener('abort', () => this.clear());
      this.look();
    }
    clear() { this.gone = true; if (CSS.highlights) for (const k of FOUND) CSS.highlights.delete(k); }
    /** Every place, in the order it is read in. If the words aren't there one after the other, each of them is looked for. */
    find() {
      const { w } = this, q = F.fold(this.input.value), texts = [[null, F.fold(w.title.value)], ...E.lines(w.body, false).map((l) => [l.id, folded(l)])];
      if (!q.trim()) return [];
      const all = (words) => texts.flatMap(([id, s]) => { const out = []; for (const x of words) for (let i = s.indexOf(x); i >= 0; i = s.indexOf(x, i + x.length)) out.push({ id, from: i, to: i + x.length }); return words.length > 1 ? out.sort((a, b) => a.from - b.from || b.to - a.to).filter((x, i, l) => !i || x.from >= l[i - 1].to) : out; });
      const whole = all([q]);
      return whole.length ? whole : all(N.find.terms(q));
    }
    /** Looks again, as the text or the words are different now. */
    look() {
      if (this.gone) return;
      this.hits = this.find();
      const { hit: h } = this;
      if (h) this.hit = this.hits.find((x) => x.id === h.id && x.from <= h.from && x.to > h.from) || this.hits.find((x) => x.id === h.id && x.from >= h.from) || null;
      this.paint();
    }
    paint() {
      const { w, hits, hit } = this, n = hits.length;
      this.says.textContent = !this.input.value.trim() ? '' : !n ? 'Nothing found' : hit ? `${(hits.indexOf(hit) + 1).toLocaleString('en')} of ${n.toLocaleString('en')}` : n.toLocaleString('en');
      this.up.disabled = this.down.disabled = !n;
      // The title is a field, where nothing can be marked. The same words lie over it, and only the marked ones are seen.
      const top = hits.filter((x) => x.id === null), t = w.title.value, kids = [];
      this.over.hidden = !top.length;
      if (top.length) { let at = 0; for (const x of top) { kids.push(t.slice(at, x.from), h('mark', { class: x === hit ? 'here' : null }, t.slice(x.from, x.to))); at = x.to; } this.over.replaceChildren(...kids, t.slice(at)); this.over.style.top = `${w.title.offsetTop}px`; }
      if (!CSS.highlights) return; // an older browser still goes from one to the next
      const all = [], here = [];
      for (let i = 0; i < n;) {
        const { id } = hits[i], e = id !== null && w.lines.get(id), nodes = [];
        let long = 0;
        if (e) { const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); for (let x; (x = walk.nextNode());) { nodes.push([x, long]); long += x.data.length; } }
        const spot = (at) => { let k = 0; while (k + 1 < nodes.length && nodes[k + 1][1] <= at) k++; return [nodes[k][0], Math.min(at - nodes[k][1], nodes[k][0].data.length)]; };
        for (; i < n && hits[i].id === id; i++) if (nodes.length) { const r = new Range(); r.setStart(...spot(hits[i].from)); const [x, at] = spot(hits[i].to - 1); r.setEnd(x, Math.min(at + 1, x.data.length)); (hits[i] === hit ? here : all).push(r); }
      }
      CSS.highlights.set(FOUND[0], new Highlight(...all)); CSS.highlights.set(FOUND[1], new Highlight(...here));
    }
    /** Where the search goes on from. While you write in the text that is the cursor. */
    after(p) {
      const seq = new Map([[null, -1], ...E.lines(this.w.body, false).map((l, i) => [l.id, i])]), at = seq.get(p.id) ?? -1;
      const i = this.hits.findIndex((x) => { const k = seq.get(x.id); return k > at || (k === at && x.from >= p.at); });
      return i < 0 ? 0 : i;
    }
    nearest() { if (!this.hit && this.hits.length) this.go(this.hits[this.after(E.shut(this.w.sel) ? this.w.sel.h : { id: this.w.sel.a.id, at: Math.min(this.w.sel.a.at, this.w.sel.h.at) })]); }
    step(d) {
      const { w, hits } = this, n = hits.length;
      if (!n) return;
      let i = this.hit ? hits.indexOf(this.hit) + d : 0;
      if (document.activeElement === w.edit) { w.readSel(); const k = this.after(w.sel.h), last = k === 0 && !(hits[0].id === w.sel.h.id && hits[0].from >= w.sel.h.at); i = d > 0 ? k : (last ? n : k) - 1; if (d < 0) { const x = hits[(i + n) % n]; if (x.id === w.sel.h.id && x.to === w.sel.h.at) i--; } } else if (!this.hit) i = d > 0 ? this.after(w.sel.h) : this.after(w.sel.h) - 1;
      this.go(hits[(i + n) % n]);
      if (document.activeElement === w.edit) this.put();
    }
    /** Shows one place. If it is among ticked items that are folded away, they open. */
    go(hit) {
      const { w } = this;
      this.hit = hit;
      if (hit.id !== null && !w.lines.has(hit.id)) { w.folded = false; w.show(); } else this.paint();
      let b = null;
      if (hit.id === null) b = w.title.getBoundingClientRect();
      else { const a = w.spot({ id: hit.id, at: hit.from }), r = new Range(); if (!a) return; r.setStart(...a); r.setEnd(...w.spot({ id: hit.id, at: hit.to })); b = r.getBoundingClientRect(); if (!b.height) b = w.lines.get(hit.id).getBoundingClientRect(); }
      const box = w.scroll.getBoundingClientRect();
      if (b.top < box.top + 8 || b.bottom > box.bottom - 12) w.scroll.scrollTop += b.top - box.top - Math.max(8, (box.height - b.height) / 3);
    }
    /** The cursor goes behind the place that is shown. */
    put(focus) {
      const { w, hit } = this;
      if (!hit) return;
      if (hit.id === null) { if (focus && !w.readonly) { w.title.focus({ preventScroll: true }); w.title.setSelectionRange(hit.to, hit.to); } return; }
      w.sel = E.caret(hit.id, hit.to); w.pending = null;
      if (document.activeElement === w.edit) w.showSel();
    }
    /** After the note was opened out of a search. */
    land(focus) { this.nearest(); if (this.hits.length && this.hit !== this.hits[0]) this.go(this.hits[0]); if (this.hit?.id !== null) this.put(focus); }
    /** What another computer wrote moved the text. */
    moved(from, to) { if (this.hit?.id) { const p = M.follows(from, to, { id: this.hit.id, at: this.hit.from }); this.hit = { ...this.hit, id: p.id, from: p.at }; } }
    close(back) {
      const { w } = this;
      w.sought = this.input.value;
      w.seek = null;
      const title = back && this.hit?.id === null;
      if (back) this.put(true);
      this.clear(); this.bar.remove(); this.over.remove();
      if (back && !title) { if (w.readonly) w.edit.focus({ preventScroll: true }); else w.focus(); }
      if (back) w.follow();
      w.place();
    }
  }

  const UNDO = (w, l) => !l.length || l[l.length - 1].session !== w.session;
  class Writer {
    /** `id` is a note on the board, or `fresh` is one that isn't there until something is in it. */
    constructor(app, { id, fresh, from, seek }) {
      Object.assign(this, { app, id: id || fresh.id, fresh: fresh || null, isNew: !!fresh, session: {}, folded: !!app.prefs.folded, lines: new Map(), marks: new Map(), pending: null, composing: false, free: false, end: new AbortController(), began: app.undos.length });
      const n = this.note, ro = this.readonly = app.readonly || !!n.gone;
      const b = (name, label, act, keys, more = {}) => D.knob(name, label, act, { keys: keys && key(keys), more: { 'data-do': name, ...more } }), menu = { 'aria-haspopup': 'true' };
      this.pics = h('div', { class: 'nt-pics' });
      this.title = h('textarea', { class: 'nt-title', rows: 1, placeholder: ro ? '' : 'Title', 'aria-label': 'Title', maxlength: 1000, readonly: ro, spellcheck: 'false', dir: 'auto', enterkeyhint: 'next' });
      this.edit = h('div', { class: 'nt-edit', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note', contenteditable: ro ? 'false' : 'true', tabindex: 0, spellcheck: 'false', autocapitalize: 'sentences', 'aria-readonly': ro ? 'true' : null });
      this.gutter = h('div', { class: 'nt-gutter' });
      this.text = h('div', { class: 'nt-text' }, this.edit, this.gutter);
      this.chips = h('div', { class: 'nt-chips' });
      this.scroll = h('div', { class: 'nt-in' }, this.pics, this.title, this.text, this.chips);
      const look = (k, name, label, keys) => b(name, label, () => this.look(k), keys, { 'aria-pressed': 'false' }), kind = (is, name, label, keys) => b(name, label, () => this.kind(is), keys, { 'aria-pressed': 'false' });
      this.format = ro ? null : h('div', { class: 'nt-format', role: 'toolbar', 'aria-label': 'Text', hidden: !app.prefs.format }, look('b', 'bold', 'Bold', 'Ctrl+B'), look('i', 'italic', 'Italic', 'Ctrl+I'), look('u', 'underline', 'Underline', 'Ctrl+U'), look('s', 'strike', 'Strike through', 'Ctrl+Shift+X'), h('i'), kind('h1', 'h1', 'Heading', 'Ctrl+Alt+1'), kind('h2', 'h2', 'Small heading', 'Ctrl+Alt+2'), h('i'), kind('bullet', 'bullet', 'Bulleted list', 'Ctrl+Shift+8'), kind('number', 'number', 'Numbered list', 'Ctrl+Shift+7'), h('i'), b('link', 'Link', () => this.askLink(), 'Ctrl+K'));
      this.when = h('span', { class: 'nt-when' });
      const one = () => [this.id], shut = h('button', { type: 'button', class: 'quiet nt-shut', onclick: () => this.close() }, 'Close');
      this.foot = h('div', { class: 'nt-foot', role: 'toolbar', 'aria-label': 'Note' }, ro ? (n.gone && !app.readonly ? [h('button', { type: 'button', class: 'quiet edge', onclick: () => { app.back([this.id]); this.close(); } }, 'Put back'), h('button', { type: 'button', class: 'quiet', onclick: () => app.forGood([this.id]) }, 'Delete for good')] : []).concat(b('search', 'Find in this note', () => this.find(), 'Ctrl+F')) : [
        kind('check', 'check', 'Checklist', 'Ctrl+Shift+9'), b('text', 'Text', () => this.toggleFormat(), '', { 'aria-pressed': String(!!app.prefs.format) }), b('picture', 'Add a picture', () => app.choosePics((files) => this.addPics(files))), b('draw', 'Draw', () => this.draw()), h('i'),
        D.touch() ? null : b('remind', 'Remind me', (e) => app.remindMenu(one(), e.currentTarget), '', menu), b('colour', 'Color', (e) => app.colourMenu(one(), e.currentTarget), '', menu), b('label', 'Labels', (e) => app.labelMenu(one(), e.currentTarget), '', menu), b('more', 'More', (e) => app.noteMenu(one(), e.currentTarget, this), '', menu)], this.when, D.touch() ? null : shut);
      // With fingers the way back and what is done to the whole note stand on top, and what is done to the text stands at the bottom.
      this.head = !D.touch() ? null : h('div', { class: 'nt-head', role: 'toolbar', 'aria-label': 'The whole note' }, b('leave', 'Close', () => this.close()), h('span', { class: 'gap' }), ro ? null : [b('undo', 'Undo', () => app.undo()), b('redo', 'Redo', () => app.redo()), b('pin', 'Pin', () => app.pin(one()), '', { 'aria-pressed': 'false' }), b('remind', 'Remind me', (e) => app.remindMenu(one(), e.currentTarget), '', menu), b('away', 'Archive', () => app.away(one(), 'away'))]);
      this.root = h('div', { class: 'nt-note', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Note' }, h('div', { class: 'nt-hold' }, this.head, this.scroll, this.format, this.foot));
      this.scrim = h('div', { class: 'nt-scrim' });
      app.root.append(this.scrim, this.root);
      this.wire();
      this.show();
      if (seek) { this.seek = new Seek(this, seek); if (!this.seek.hits.length) this.seek.close(); }
      this.appear(from);
    }
    get note() { return E.find(this.app.board, this.id) || this.fresh || this.last; }
    listen(t, names, f, o = {}) { for (const n of names.split(' ')) t.addEventListener(n, f, { signal: this.end.signal, ...o }); }

    // ---- coming and going ----------------------------------------------------------------------------------------------------

    /** Grows out of `from`, a place on the screen, with what the card showed fading into the note. */
    appear(from) {
      const { app, root } = this, quick = app.still() || !from;
      this.scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: app.still() ? 0 : 160 });
      if (quick) return;
      const to = root.getBoundingClientRect(), ghost = this.ghost(from);
      this.grow(from, to, 210, false);
      ghost?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-out', fill: 'forwards' }).finished.then(() => ghost.remove(), () => ghost.remove());
    }
    /** What the card looks like, laid over the note while it changes its size. */
    ghost(at) {
      const n = this.note;
      if (!n || (this.fresh && !E.find(this.app.board, this.id))) return null;
      const g = D.card(n, this.app, []);
      if (this.app.view.high.get(n)?.cut) g.classList.add('cut');
      g.classList.add('nt-ghost'); g.style.width = `${at.width}px`; g.inert = true;
      this.root.append(g);
      return g;
    }
    grow(from, to, duration, back) {
      const r = this.app.root.getBoundingClientRect(), hold = this.root.firstChild, box = (b) => ({ left: `${b.left - r.left}px`, top: `${b.top - r.top}px`, width: `${b.width}px`, height: `${b.height}px` });
      const wide = (back ? from : to).width, tall = (back ? from : to).height;
      Object.assign(hold.style, { width: `${wide}px`, height: `${tall}px` });
      this.root.classList.add('moving');
      const a = this.root.animate([{ ...box(from), translate: '0 0' }, { ...box(to), translate: '0 0' }], { duration, easing: EASE });
      hold.animate(back ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], { duration: back ? duration * 0.6 : duration * 0.7, easing: 'ease-out', fill: back ? 'forwards' : 'none' });
      a.finished.then(() => { if (!back) { this.root.classList.remove('moving'); hold.style.width = hold.style.height = ''; this.place(); } }, () => {});
      return a;
    }
    /** Closes the note. What is in it is kept, and one with nothing in it isn't. */
    close({ focus = true } = {}) {
      if (this.shut) return;
      this.settle();
      this.linkify('');
      const { app, root } = this, from = root.getBoundingClientRect(), here = E.find(app.board, this.id), n = here || this.fresh;
      const empty = n && F.bare(n);
      this.shut = true;
      app.closeMenus();
      app.writer = null;
      if (empty && here && !this.readonly) app.drop(this);
      const kept = E.find(app.board, this.id);
      app.view.show({ moves: true });
      if (kept && !empty) app.view.setFocus(this.id);
      this.end.abort();
      this.scrim.inert = root.inert = true;
      this.scrim.style.pointerEvents = 'none';
      app.closed();
      const back = kept && app.view.rect(this.id) || (this.isNew && empty ? app.write.getBoundingClientRect() : null), card = app.view.cards.get(this.id)?.el;
      const done = () => { root.remove(); this.scrim.remove(); card?.classList.remove('landing'); };
      if (focus) { if (kept && card) card.focus({ preventScroll: true }); else app.home(); }
      if (app.still()) return done();
      this.scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: 'forwards' });
      if (back) {
        card?.classList.add('landing');
        if (kept) { const g = this.ghost(back); g?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 130, delay: 50, fill: 'both' }); }
        this.grow(from, back, 200, true).finished.then(done, done);
      } else root.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(12px) scale(.98)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' }).finished.then(done, done);
    }

    // ---- changing -----------------------------------------------------------------------------------------------------------------

    /** Takes over something new about the note. `how` groups the letters of a word for undo. */
    set(o, { how = 'edit', sel, moves } = {}) {
      if (this.readonly) return;
      const { app } = this, now = app.now(), had = E.find(app.board, this.id);
      let board;
      if (had) board = E.patch(app.board, [this.id], o, now);
      else {
        const n = { ...this.fresh, ...o, at: now };
        if (F.bare(n)) { this.fresh = n; if (sel) this.sel = sel; return this.show({ moves }); }
        board = E.add(app.board, n);
      }
      const from = this.sel;
      if (sel) this.sel = sel;
      app.apply(board, { how, session: this.session, sel: from, to: this.sel, quiet: true });
      this.show({ moves });
    }
    /** What a function of edit.js gave for the lines. */
    apply(out, how, o = {}) {
      if (!out) return;
      this.pending = null;
      const { body } = this.note, grown = out.body !== body && length(out.body.flatMap((l) => l.runs)) > FULL && length(out.body.flatMap((l) => l.runs)) > length(body.flatMap((l) => l.runs));
      if (grown) { this.app.say('This note is full. Begin another one'); return this.show(); }
      if (out.body === body) { this.sel = out.sel; this.show(o); this.follow(); return; }
      this.set({ body: out.body }, { how, sel: out.sel, ...o });
      this.follow();
    }
    /** The lines to work with. An empty note has one that isn't in the file yet. */
    get body() { const { body } = this.note; if (body.length) return body; return this.blank ??= [F.row(F.lineId())]; }
    /** The same functions on the lines as they are now, with the selection. */
    act(name, ...a) { return E[name](this.body, this.sel, ...a, this.folded); }

    // ---- showing --------------------------------------------------------------------------------------------------------------------

    show({ moves } = {}) {
      if (this.shut) return;
      const n = this.note;
      if (!n) return;
      this.last = n;
      const { root } = this;
      if (F.COLOURS.includes(n.color)) root.dataset.color = n.color; else delete root.dataset.color;
      if (this.title.value !== n.title && !this.titling) { const at = [this.title.selectionStart, this.title.selectionEnd]; this.title.value = n.title; if (document.activeElement === this.title) this.title.setSelectionRange(...at); }
      this.tall();
      root.setAttribute('aria-label', F.nameOfNote(n) || 'New note');
      this.showPics(n);
      if (this.composing) { this.later = true; return; }
      this.sel = this.sel ? E.inside(this.body, this.sel) : E.caret(this.body[0].id);
      this.showLines(moves);
      this.showChips(n);
      this.fit();
      if (document.activeElement === this.edit) this.showSel();
      this.seek?.look();
      this.refresh();
    }
    tall() { const t = this.title; t.style.height = '0'; t.style.height = `${t.scrollHeight}px`; }
    showPics(n) {
      const all = n.media.filter(D.seen);
      if (this.shownPics === n.media) return;
      this.shownPics = n.media;
      this.pics.replaceChildren(...all.map((m) => h('div', { class: 'nt-one' }, h('button', { type: 'button', class: 'nt-see', 'aria-label': m.draw ? 'Open the drawing' : `Open the picture${m.alt ? `, ${m.alt}` : ''}`, onclick: () => (m.draw ? this.draw(m.draw) : this.app.seePic(this, m)) }, D.media(m, this.app.url)), this.readonly ? null : D.knob('close', m.draw ? 'Remove the drawing' : 'Remove the picture', () => { this.set({ media: this.note.media.filter((x) => F.thingId(x) !== F.thingId(m)) }); this.goOn(); }))));
      this.pics.hidden = !all.length;
      this.pics.dataset.n = Math.min(all.length, 3);
    }
    showChips(n) {
      const { app } = this, now = new Date(app.now()), l = [];
      if (n.remind) { const due = N.find.isDue(n, now); l.push(h('button', { type: 'button', class: `nt-chip${due ? ' due' : n.remind.done ? ' past' : ''}`, disabled: this.readonly, onclick: (e) => app.remindMenu([this.id], e.currentTarget) }, D.pic('remind'), h('span', {}, D.remindSays(n.remind, now)))); if (due && !this.readonly) l.push(h('button', { type: 'button', class: 'nt-chip', onclick: () => app.remindDone([this.id]) }, h('span', {}, 'Done'))); }
      for (const id of n.labels) l.push(h('button', { type: 'button', class: 'nt-chip', disabled: this.readonly, onclick: (e) => app.labelMenu([this.id], e.currentTarget) }, h('span', {}, app.board.labels.get(id) || '')));
      const sig = l.map((e) => e.outerHTML).join('');
      if (sig !== this.chipSig) { this.chipSig = sig; this.chips.replaceChildren(...l); }
      this.chips.hidden = !l.length;
      this.when.textContent = n.at && !F.bare(n) ? `Edited ${D.timeSays(new Date(n.at), now).replace(/^(Today|Yesterday)/, (s) => s.toLowerCase())}` : '';
    }
    /** One line of the text. `from` is the line in memory that it shows. */
    line(l, n) {
      const kind = D.kindOf(l), e = h('div', { class: `ln ${kind}${l.a.done ? ' done' : ''}`, style: l.a.in ? `--in:${l.a.in}` : null, dir: 'auto', 'data-n': n ? `${n}.` : null }, D.letters(l.runs));
      if (!l.runs.length || plain(l.runs).endsWith('\n')) e.append(h('br', { 'data-fill': true }));
      e.l = l; e.n = n;
      return e;
    }
    showLines(moves) {
      const { edit, body } = this, seq = E.shown(body, this.folded), nums = E.numbers(body), was = moves && !this.app.still() ? this.tops() : null, want = [];
      let fold = 0;
      const old = this.lines;
      this.lines = new Map();
      for (const l of seq) {
        if (l.fold) {
          const k = `fold ${fold++}`;
          let e = old.get(k);
          if (!e || e.count !== l.fold || e.open !== l.open) { e = h('div', { class: 'ln fold', contenteditable: 'false' }, h('button', { type: 'button', tabindex: -1, 'aria-expanded': String(l.open), onclick: () => { this.folded = !this.folded; this.app.prefer('folded', this.folded); this.show({ moves: true }); } }, D.pic('down'), h('span', {}, `${l.fold} ticked`))); e.count = l.fold; e.open = l.open; }
          this.lines.set(k, e); want.push(e);
          continue;
        }
        let e = old.get(l.id);
        const n = nums.get(l.id);
        if (!e || e.l !== l || e.n !== n || e.dirty) e = this.line(l, n);
        this.lines.set(l.id, e); want.push(e);
      }
      let at = edit.firstChild;
      for (const e of want) { if (e === at) at = at.nextSibling; else edit.insertBefore(e, at); }
      while (at) { const next = at.nextSibling; at.remove(); at = next; }
      edit.toggleAttribute('data-empty', body.length === 1 && !body[0].runs.length && !body[0].a.is);
      this.place();
      if (was) for (const [k, e] of this.lines) {
        const from = was.get(k), to = e.offsetTop;
        if (from !== undefined && Math.abs(from - to) > 1) for (const x of [e, this.marks.get(k)]) x?.animate([{ translate: `0 ${from - to}px` }, { translate: '0 0' }], { duration: 210, easing: EASE });
        else if (from === undefined) for (const x of [e, this.marks.get(k)]) x?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
      }
    }
    tops() { return new Map([...this.lines].map(([k, e]) => [k, e.offsetTop])); }
    /** There is only a scroll bar if the note is longer than the window. A picture gets lower beside one, and then the browser can't make up its mind. */
    fit() { const { scroll: s } = this, top = s.scrollTop; s.style.overflowY = 'hidden'; if (s.scrollHeight > s.clientHeight + 1) s.style.overflowY = 'auto'; if (s.scrollTop !== top) s.scrollTop = top; }
    /** The boxes and handles stand beside the text, as buttons of their own, so they can't get in the way of the cursor. */
    place() {
      this.fit();
      const want = [];
      for (const [k, e] of this.lines) if (e.l?.a.is === 'check') want.push([k, e, e.offsetTop, e.offsetHeight]);
      const keep = new Set(want.map(([k]) => k));
      for (const [k, m] of this.marks) if (!keep.has(k)) { m.remove(); this.marks.delete(k); }
      for (const [k, e, top, high] of want) {
        let m = this.marks.get(k);
        if (!m) {
          m = h('div', { class: 'nt-mark' }, this.readonly ? null : h('span', { class: 'nt-grip', 'aria-hidden': 'true', onpointerdown: (x) => this.lift(x, k) }, D.pic('grip')), h('button', { type: 'button', class: 'nt-box', role: 'checkbox', tabindex: -1, disabled: this.readonly, onclick: () => this.tick(k) }));
          this.marks.set(k, m); this.gutter.append(m);
        }
        const box = m.lastChild, { l } = e;
        m.style.top = `${top}px`; m.style.height = `${high}px`; m.style.setProperty('--in', l.a.in || 0);
        if (box.getAttribute('aria-checked') !== String(!!l.a.done)) box.setAttribute('aria-checked', String(!!l.a.done));
        const name = plain(l.runs).slice(0, 80) || 'Empty item';
        if (box.getAttribute('aria-label') !== name) box.setAttribute('aria-label', name);
      }
    }
    refresh() {
      if (this.readonly) return;
      const l = E.get(this.body, this.sel.h.id), a = { ...E.common(this.body, this.sel, this.folded), ...(this.pending || {}) }, set = (name, on) => { const b = this.root.querySelector(`[data-do=${name}]`); if (b && b.getAttribute('aria-pressed') !== String(!!on)) b.setAttribute('aria-pressed', String(!!on)); };
      set('bold', a.b); set('italic', a.i); set('underline', a.u); set('strike', a.s); set('link', a.link);
      for (const k of F.KINDS) set(k, l?.a.is === k);
      if (this.head) { const n = this.note, put = (name, label) => { const x = this.head.querySelector(`[data-do=${name}]`); x.title = label; x.setAttribute('aria-label', label); return x; }; set('pin', n.pin); put('pin', n.pin ? 'Unpin' : 'Pin'); put('away', n.away ? 'Take out of the archive' : 'Archive'); put('undo', 'Undo').disabled = UNDO(this, this.app.undos); put('redo', 'Redo').disabled = UNDO(this, this.app.redos); }
    }
    toggleFormat() { const on = this.format.hidden; this.format.hidden = !on; this.app.prefer('format', on); this.root.querySelector('[data-do=text]').setAttribute('aria-pressed', String(on)); this.goOn(); }
    /** Goes on writing. With fingers that is only so if somebody was writing, as the keyboard would come over what they look at. */
    goOn() { if (!D.touch() || this.root.contains(document.activeElement) && document.activeElement.matches('textarea, [contenteditable=true]')) this.focus(); else { this.root.tabIndex = -1; this.root.focus({ preventScroll: true }); } }

    // ---- the cursor -----------------------------------------------------------------------------------------------------------------

    focus() { if (!this.readonly) { this.edit.focus({ preventScroll: true }); this.showSel(); } }
    /** A place on the page as a place in the note. */
    where(node, offset) {
      if (!node || !this.edit.contains(node)) return null;
      if (node === this.edit) {
        const e = node.childNodes[offset], prev = node.childNodes[offset - 1];
        if (e?.l) return { id: e.l.id, at: 0 };
        for (let x = prev; x; x = x.previousSibling) if (x.l) return E.end(x.l);
        for (let x = e; x; x = x.nextSibling) if (x.l) return { id: x.l.id, at: 0 };
        return null;
      }
      const e = (node.nodeType === 1 ? node : node.parentElement).closest('.ln');
      if (!e?.l) { for (let x = e; x; x = x.previousSibling) if (x.l) return E.end(x.l); return null; }
      let at = 0, done = false;
      const walk = (n) => {
        if (n === node) { if (n.nodeType === 3) at += offset; else for (const c of [...n.childNodes].slice(0, offset)) at += c.textContent.length; done = true; return; }
        if (n.nodeType === 3) { at += n.data.length; return; }
        for (const c of n.childNodes) { walk(c); if (done) return; }
      };
      walk(e);
      return { id: e.l.id, at: Math.min(at, length(e.l.runs)) };
    }
    /** The other way round: a text node and a place in it. */
    spot({ id, at }) {
      const e = this.lines.get(id);
      if (!e) return null;
      let left = at, last = null;
      const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { last = [c, c.data.length]; if (left <= c.data.length) return [c, left]; left -= c.data.length; } else { const hit = walk(c); if (hit) return hit; } } return null; };
      return walk(e) || last || [e, 0];
    }
    readSel() {
      const s = getSelection();
      if (!s.anchorNode || !this.edit.contains(s.anchorNode)) return false;
      const a = this.where(s.anchorNode, s.anchorOffset), z = s.isCollapsed ? a : this.where(s.focusNode, s.focusOffset);
      if (!a || !z || (a.id === this.sel.a.id && a.at === this.sel.a.at && z.id === this.sel.h.id && z.at === this.sel.h.at)) return false;
      this.sel = E.inside(this.body, { a, h: z });
      return true;
    }
    showSel() {
      const a = this.spot(this.sel.a), z = this.spot(this.sel.h), s = getSelection();
      if (!a || !z || (s.anchorNode === a[0] && s.anchorOffset === a[1] && s.focusNode === z[0] && s.focusOffset === z[1])) return;
      s.setBaseAndExtent(...a, ...z);
    }
    /** Keeps the cursor on the screen. */
    follow() {
      const e = this.lines.get(this.sel.h.id), at = e && this.spot(this.sel.h);
      if (!at || document.activeElement !== this.edit) return;
      const r = new Range(); r.setStart(...at);
      let b = r.getBoundingClientRect();
      if (!b.height) b = e.getBoundingClientRect();
      const box = this.scroll.getBoundingClientRect();
      if (b.bottom > box.bottom - 12) this.scroll.scrollTop += b.bottom - box.bottom + 24; else if (b.top < box.top + 8) this.scroll.scrollTop -= box.top - b.top + 24;
    }
    /** What another computer saved is on the board now. The cursor stays behind the letter it was behind. */
    merged(before) {
      if (this.fresh && !E.find(this.app.board, this.id)) return;
      const n = E.find(this.app.board, this.id);
      if (!n || (n.gone && !this.readonly)) { this.app.say(n ? 'This note was put in the trash on another computer' : 'This note was deleted on another computer'); return this.close(); }
      if (before && before.body !== n.body && before.body.length && n.body.length) { this.sel = { a: M.follows(before.body, n.body, this.sel.a), h: M.follows(before.body, n.body, this.sel.h) }; this.seek?.moved(before.body, n.body); }
      if (this.titling) this.titling = false;
      this.show();
    }

    // ---- typing -------------------------------------------------------------------------------------------------------------------------

    wire() {
      const { edit, title, root, app } = this;
      this.listen(this.scrim, 'pointerdown', (e) => { e.preventDefault(); this.close(); });
      this.listen(root, 'keydown', (e) => this.onKeys(e));
      if (this.head) this.listen(this.head, 'pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
      this.listen(this.foot, 'pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // the text keeps the cursor
      if (this.format) this.listen(this.format, 'pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
      this.listen(edit, 'click', (e) => { const a = e.target.closest?.('a'); if (!a) return; e.preventDefault(); const p = this.where(a.firstChild, 0); if (e.ctrlKey || e.metaKey || this.readonly) this.follows(a.href); else if (p) this.linkBox(E.linkAt(this.body, { id: p.id, at: p.at + 1 }), p.id, a); });
      this.listen(document, 'selectionchange', () => { if (!this.composing && document.activeElement === edit && this.readSel()) { this.pending = null; app.closeGroup(); this.refresh(); } });
      this.watch = new ResizeObserver(() => { if (this.shut) return; if (edit.clientWidth !== this.wide) { this.wide = edit.clientWidth; this.tall(); this.place(); } else this.fit(); });
      this.watch.observe(edit); this.watch.observe(root);
      this.end.signal.addEventListener('abort', () => this.watch.disconnect());
      this.listen(edit, 'copy cut', (e) => this.onCopy(e));
      this.listen(edit, 'dragstart', (e) => { if (e.target.closest?.('a')) e.preventDefault(); else if (e.dataTransfer) this.give(e.dataTransfer); });
      if (this.readonly) return;
      this.listen(title, 'compositionstart', () => { this.titling = true; });
      this.listen(title, 'compositionend', () => { this.titling = false; this.setTitle(); });
      this.listen(title, 'input', () => { if (!this.titling) this.setTitle(); this.tall(); });
      this.listen(title, 'beforeinput', (e) => { if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); app[e.inputType === 'historyUndo' ? 'undo' : 'redo'](); } });
      this.listen(title, 'keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter' || (e.key === 'ArrowDown' && title.selectionStart === title.value.length)) { e.preventDefault(); this.sel = E.caret(E.lines(this.body, this.folded)[0].id); this.focus(); } });
      this.listen(edit, 'beforeinput', (e) => this.onBefore(e));
      this.listen(edit, 'input', () => this.onInput());
      this.listen(edit, 'compositionstart', () => { this.readSel(); if (!E.shut(this.sel) && this.sel.a.id !== this.sel.h.id) { this.apply(this.act('remove')); this.showSel(); } this.composing = true; this.later = false; });
      this.listen(edit, 'compositionend', () => { this.absorb(); this.composing = false; this.settle(true); });
      this.listen(edit, 'blur', () => this.settle());
      this.listen(root, 'paste', (e) => { if (this.seek?.bar.contains(e.target) || (e.target === title && ![...e.clipboardData.files].length)) return; e.preventDefault(); this.paste(e.clipboardData); });
      this.listen(root, 'dragover', (e) => { if (this.seek?.bar.contains(e.target)) return e.stopPropagation(); e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = [...e.dataTransfer.types].includes('Files') ? 'copy' : 'move'; });
      this.listen(root, 'drop', (e) => this.onDrop(e));
    }
    setTitle() { const t = F.oneLine(this.title.value, 1000); if (t !== this.note.title) this.set({ title: t }, { how: 'title' }); }
    settle(force) {
      if (this.titling && !force) { this.titling = false; if (!this.readonly) this.setTitle(); }
      if (!this.composing && !force) return;
      if (this.composing) { this.absorb(); this.composing = false; }
      this.show();
      this.app.settled();
    }
    /** Reads back what the browser itself wrote into a line. */
    absorb() {
      const s = getSelection(), node = s.focusNode;
      const e = node && this.edit.contains(node) ? (node.nodeType === 1 ? node : node.parentElement).closest('.ln') : null, l = e?.l && E.get(this.body, e.l.id);
      if (!l) return;
      let text = '';
      const walk = (n) => { for (const c of n.childNodes) if (c.nodeType === 3) text += c.data; else if (c.localName === 'br') { if (!('fill' in c.dataset)) text += '\n'; } else walk(c); };
      walk(e);
      const was = plain(l.runs);
      if (text === was) return;
      let i = 0, n = was.length, m = text.length;
      while (i < n && i < m && was[i] === text[i]) i++;
      while (n > i && m > i && was[n - 1] === text[m - 1]) { n--; m--; }
      e.dirty = true; // the page has something in it that wasn't put there by show()
      const keep = this.pending, a = keep || (n > i ? undefined : E.lookAt(this.body, { id: l.id, at: i }));
      this.apply(E.type(this.body, { a: { id: l.id, at: i }, h: { id: l.id, at: n } }, text.slice(i, m), a), 'type');
      this.pending = keep;
    }
    onInput() {
      if (this.composing && !this.instead) { this.absorb(); return; }
      if (this.instead) { const f = this.instead; this.instead = null; for (const e of this.lines.values()) e.remove(); this.lines = new Map(); f(); return; }
      this.absorb(); // some phone keyboards write without asking
      this.show();
    }
    onBefore(e) {
      const t = e.inputType;
      if (!this.composing && this.readSel()) { this.pending = null; this.app.closeGroup(); }
      if (this.composing || t === 'insertCompositionText' || !e.cancelable) {
        if (/^delete/.test(t) && E.shut(this.sel)) {
          const d = t.endsWith('Forward') ? 1 : -1, { sel, body } = this;
          if (sel.h.at === (d > 0 ? length(E.get(body, sel.h.id).runs) : 0)) this.instead = () => { this.composing = false; this.apply(E.erase(this.body, sel, d, false, this.folded)); };
        } else if (/^delete|^insertParagraph/.test(t) && !this.composing) { const { sel } = this; this.instead = () => { this.sel = sel; this.apply(this.act(t === 'insertParagraph' ? 'split' : 'remove')); }; }
        return;
      }
      e.preventDefault();
      const r = e.getTargetRanges?.()[0], target = () => { const a = r && this.where(r.startContainer, r.startOffset), z = r && this.where(r.endContainer, r.endOffset); return a && z ? E.inside(this.body, { a, h: z }) : this.sel; };
      const text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '', d = t.endsWith('Forward') ? 1 : -1;
      if (t === 'insertText') this.type(text);
      else if (t === 'insertReplacementText') this.apply(E.type(this.body, target(), text, undefined, this.folded));
      else if (t === 'insertLineBreak') this.apply(E.type(this.body, this.sel, '\n', undefined, this.folded));
      else if (t === 'insertParagraph') this.enter();
      else if (t === 'deleteContentBackward' && this.coined === this.body && E.shut(this.sel)) { // the two dollar signs come back
        const { h } = this.sel;
        this.coined = null;
        this.apply(E.type(this.body, { a: { id: h.id, at: h.at - 1 }, h }, '$$', undefined, this.folded));
      } else if (/^delete(Content|Word)(Back|For)ward$/.test(t)) this.apply(E.erase(this.body, this.sel, d, t.includes('Word'), this.folded), E.shut(this.sel) ? 'erase' : 'edit');
      else if (/^delete(Soft|Hard)Line/.test(t)) { const s = E.shut(this.sel) ? target() : this.sel; this.apply(E.shut(s) ? E.erase(this.body, this.sel, d, false, this.folded) : E.remove(this.body, s, this.folded)); }
      else if (/^delete/.test(t)) this.apply(this.act('remove'));
      else if (t === 'historyUndo') this.app.undo(); else if (t === 'historyRedo') this.app.redo();
      else if (/^format(Bold|Italic|Underline|StrikeThrough)$/.test(t)) this.look({ B: 'b', I: 'i', U: 'u', S: 's' }[t[6]]);
      else if (t.startsWith('insert') && text) this.apply(E.type(this.body, this.sel, text, undefined, this.folded));
    }
    type(text) {
      const { sel, app } = this, here = E.shut(sel), space = text === ' ';
      if (space && here && this.linkify(' ')) return;
      const keep = this.pending;
      this.apply(E.type(this.body, sel, text, this.pending ? F.look(this.pending) : undefined, this.folded), here && text !== '\n' ? 'type' : 'edit');
      if (/\s/.test(text)) app.closeGroup();
      if (!here || text.length > 1) return;
      const at = this.sel.h, l = E.get(this.body, at.id);
      if (Coin.makes(plain(slice(l.runs, 0, at.at - 1)), text)) {
        app.closeGroup();
        this.apply(E.type(this.body, { a: { id: at.id, at: at.at - 2 }, h: at }, Coin.SIGN, undefined, this.folded));
        app.closeGroup();
        this.coined = this.body;
      } else if (/[*_~]/.test(text) && !keep) {
        const out = E.inline(this.body, at);
        if (out) { app.closeGroup(); this.apply(out); app.closeGroup(); this.pending = { [out.look]: undefined }; }
      } else if (space && at.at < 8) {
        // "- " and the like. It is a step of its own, so taking it back leaves what was typed.
        const a = E.shorthand(plain(slice(l.runs, 0, at.at)), l.a);
        if (!a) return;
        app.closeGroup();
        this.apply({ body: E.setKind(this.body, E.caret(l.id), undefined).body.map((x) => (x.id === l.id ? F.row(l.id, F.shape(a), slice(l.runs, at.at)) : E.get(this.body, x.id))), sel: E.caret(l.id) }, 'edit', { moves: !!a.done });
        app.closeGroup();
      }
    }
    enter() {
      this.linkify('');
      this.apply(this.act('split'));
      this.app.closeGroup();
    }
    /** An address that was typed becomes a link once a space follows it. */
    linkify(then) {
      if (this.readonly || !E.shut(this.sel) || !E.get(this.body, this.sel.h.id)) return false;
      const { id } = this.sel.h, m = E.address(this.body, this.sel.h);
      if (!m || E.lookAt(this.body, { id, at: m.to - 1 }).link) return false;
      if (then) this.apply(E.type(this.body, this.sel, then, undefined, this.folded), 'type');
      this.apply({ body: E.letters(this.body, { a: { id, at: m.from }, h: { id, at: m.to } }, 'link', m.link, this.folded).body, sel: this.sel });
      return true;
    }
    look(k) {
      if (this.readonly) return;
      this.readSel();
      const a = { ...E.common(this.body, this.sel, this.folded), ...(this.pending || {}) };
      if (E.shut(this.sel)) { this.pending = { ...E.lookAt(this.body, this.sel.h), ...(this.pending || {}), [k]: a[k] ? undefined : 1 }; this.focus(); this.refresh(); return; }
      this.apply(E.letters(this.body, this.sel, k, a[k] ? undefined : 1, this.folded));
      this.focus();
    }
    kind(is) { this.readSel(); this.focus(); this.apply(this.act('setKind', is), 'edit', { moves: true }); }
    tick(id) {
      const l = E.get(this.body, id), on = !l.a.done;
      this.app.closeGroup();
      this.set({ body: E.tick(this.body, id) }, { moves: true });
      if (!this.root.contains(document.activeElement)) this.focus();
      this.app.speak(on ? 'Ticked' : 'Not ticked');
    }

    onKeys(e) {
      if (e.isComposing || e.keyCode === 229) return;
      const { app } = this, mod = MAC ? e.metaKey : e.ctrlKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, code = /^(Digit|Key)(.)$/.exec(e.code)?.[2]?.toLowerCase(), inText = e.target === this.edit, stop = () => { e.preventDefault(); e.stopPropagation(); };
      if ((mod && !e.altKey && !e.shiftKey && k === 'f') || (k === 'F3' && !this.seek)) { stop(); return this.find(); }
      if (this.seek) {
        if (k === 'Escape') { stop(); return this.seek.close(true); }
        if (k === 'F3' || (mod && !e.altKey && k === 'g')) { stop(); return this.seek.step(e.shiftKey ? -1 : 1); }
        if (e.target === this.seek.input && !['Tab', 'F6'].includes(k) && !(mod && k === 's')) { if (k === 'Enter') { stop(); this.seek.step(e.shiftKey ? -1 : 1); } return; }
      }
      if (k === 'Escape') { stop(); return this.close(); }
      if (k === 'Tab') {
        if (inText && !mod && !e.altKey && !this.readonly) {
          this.readSel();
          if (E.isList(E.get(this.body, this.sel.h.id)) && !(e.shiftKey && !E.get(this.body, this.sel.h.id).a.in)) { stop(); return this.apply(this.act('indent', e.shiftKey ? -1 : 1)); }
        }
        const all = [...this.root.querySelectorAll('button:not(:disabled), input, textarea, .nt-edit')].filter((x) => x.offsetParent && x.tabIndex >= 0), i = all.indexOf(document.activeElement);
        stop();
        return all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
      }
      if (k === 'F6') { stop(); return (inText || e.target === this.title ? this.foot.querySelector('button') : this.edit).focus(); }
      if (/^Arrow(Left|Right)$/.test(k) && e.target.closest('[role=toolbar]')) { stop(); const all = [...e.target.closest('[role=toolbar]').querySelectorAll('button:not(:disabled)')], i = all.indexOf(e.target); return all[(i + (k === 'ArrowRight' ? 1 : -1) + all.length) % all.length].focus(); }
      if (this.readonly) return;
      if (!mod && !e.altKey && !e.ctrlKey && !inText && e.target !== this.title && !this.seek?.bar.contains(e.target) && k.length === 1 && k !== ' ') return this.focus(); // the letter goes there
      const at = E.get(this.body, this.sel.h.id), lists = { 7: 'number', 8: 'bullet', 9: 'check' };
      let act = null;
      if (mod && !e.altKey && !e.shiftKey) act = { z: () => app.undo(), y: () => app.redo(), ...(inText ? { b: () => this.look('b'), i: () => this.look('i'), u: () => this.look('u'), k: () => this.askLink(), ']': () => this.apply(this.act('indent', 1)), '[': () => this.apply(this.act('indent', -1)), Enter: () => at.a.is === 'check' && this.tick(at.id) } : {}), Enter: inText && at.a.is === 'check' ? () => this.tick(at.id) : () => this.close(), s: () => { app.dirty = true; app.save(); app.say('Saved'); } }[k];
      else if (mod && e.shiftKey && !e.altKey) act = k === 'z' ? () => app.redo() : inText && (lists[code] ? () => this.kind(lists[code]) : { x: () => this.look('s') }[k]);
      else if (mod && e.altKey && !e.shiftKey && inText) act = { 0: () => this.kind(undefined), 1: () => this.kind('h1'), 2: () => this.kind('h2') }[code];
      else if (e.altKey && e.shiftKey && inText && /^Arrow(Up|Down)$/.test(k)) act = () => { this.readSel(); this.apply(this.act('shift', k === 'ArrowUp' ? -1 : 1), 'edit', { moves: true }); };
      else if (inText && k === 'ArrowUp' && !e.shiftKey && !mod && !e.altKey) { this.readSel(); const first = E.lines(this.body, this.folded)[0], r = getSelection().rangeCount && getSelection().getRangeAt(0).getBoundingClientRect(), top = this.lines.get(first.id)?.getBoundingClientRect().top; if (E.shut(this.sel) && this.sel.h.id === first.id && (!r?.height || r.top < top + 12)) act = () => { this.title.focus(); this.title.setSelectionRange(1e6, 1e6); }; }
      if (act) { stop(); this.readSel(); act(); }
    }

    /** Opens the bar to find something in this note, or goes to it. */
    find() {
      if (this.shut || this.pen) return;
      this.settle();
      this.readSel();
      const { a, h: z } = this.sel, some = document.activeElement === this.title ? this.title.value.slice(this.title.selectionStart, this.title.selectionEnd) : a.id === z.id && a.at !== z.at ? plain(slice(E.get(this.body, a.id).runs, Math.min(a.at, z.at), Math.max(a.at, z.at))) : '', q = some.trim() && some.length < 200 ? some : '';
      if (!this.seek) { this.seek = new Seek(this, q || this.sought || ''); if (!this.app.still()) this.seek.bar.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 140, easing: EASE }); } else if (q) { this.seek.input.value = q; this.seek.hit = null; this.seek.look(); }
      this.seek.input.focus({ preventScroll: true }); this.seek.input.select();
      this.seek.nearest();
    }

    // ---- links --------------------------------------------------------------------------------------------------------------------------------

    /** Opens an address outside of this page, which learns nothing about where it was. */
    follows(url) { url = F.link(url); if (url) h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }).click(); }
    askLink() {
      this.readSel();
      const { id, at } = this.sel.h, had = E.linkAt(this.body, { id, at });
      this.linkBox(had && E.shut(this.sel) ? had : null, id, null);
    }
    linkBox(had, id, near) {
      const { app } = this, sel = had ? { a: { id, at: had.from }, h: { id, at: had.to } } : this.sel, at = near || (() => { const s = this.spot(sel.h), r = new Range(); r.setStart(...s); const b = r.getBoundingClientRect(); return b.height ? b : this.lines.get(sel.h.id).getBoundingClientRect(); })();
      if (this.readonly) return;
      const input = h('input', { type: 'text', inputmode: 'url', placeholder: 'https://', value: had?.link || '', 'aria-label': 'Address', spellcheck: 'false' }), no = h('p', { class: 'nt-hint', hidden: true, role: 'alert' }, 'That isn’t an address of a page or an e-mail address.');
      const done = () => {
        const v = input.value.trim(), url = F.link(v) || F.link(/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(v) ? `mailto:${v}` : /^[^\s/:]+\.[^\s]+$/.test(v) ? `https://${v}` : '');
        if (v && !url) { no.hidden = false; return; }
        app.closeMenus();
        this.focus();
        if (E.shut(sel)) { if (url) { const out = E.type(this.body, sel, v, F.look({ link: url }), this.folded); this.apply(out); } } else this.apply({ body: E.letters(this.body, sel, 'link', url || undefined, this.folded).body, sel: { a: sel.h, h: sel.h } });
      };
      app.pop(at, h('form', { class: 'nt-link', onsubmit: (e) => { e.preventDefault(); done(); } }, input, h('div', { class: 'row' }, h('button', { class: 'quiet edge' }, 'Done'), had && h('button', { type: 'button', class: 'quiet', onclick: () => { app.closeMenus(); this.follows(had.link); } }, 'Open'), had && h('button', { type: 'button', class: 'quiet', onclick: () => { input.value = ''; done(); } }, 'Remove')), no), { back: () => this.focus() });
    }

    // ---- the clipboard, and files ----------------------------------------------------------------------------------------------------------------

    give(data) {
      const all = this.act('copy');
      data.setData('text/plain', all.length === 1 ? plain(all[0].runs) : C.toText(all));
      data.setData('text/html', C.toHtml(all));
      data.setData(OURS, JSON.stringify(all.map((l) => JSON.parse(F.rowOf(l)))));
    }
    onCopy(e) { this.readSel(); if (E.shut(this.sel)) return; e.preventDefault(); this.give(e.clipboardData); if (e.type === 'cut' && !this.readonly) this.apply(this.act('remove')); }
    async paste(data) {
      const mine = data.getData(OURS), html = data.getData('text/html'), text = data.getData('text/plain'), files = [...data.files].filter((f) => /^image\//.test(f.type));
      this.app.closeGroup();
      if (document.activeElement === this.title) this.focus();
      this.readSel();
      let list = null;
      if (mine) try { list = F.read(new TextEncoder().encode(`{"alnotes":1}\n${JSON.stringify({ id: 'a', body: JSON.parse(mine) })}\n\n`)).notes[0].body; } catch {}
      const page = !list && html ? C.fromHtml(html) : null;
      if (files.length && !page?.body.length) return this.addPics(files);
      if (!list && page?.body.length) list = page.body;
      if (!list && text) list = C.fromText(text).map((l) => (l.a === NORMAL ? F.row(l.id, l.a, C.linked(plain(l.runs))) : l));
      if (!list?.length) return;
      const url = list.length === 1 && !/\s/.test(text.trim()) && F.link(text.trim());
      if (url && !E.shut(this.sel)) this.apply(this.act('letters', 'link', url)); else this.apply(this.act('paste', list));
      this.app.closeGroup();
      const inside = (page?.pics || []).map((p) => C.fromData(p.src)).filter(Boolean).slice(0, 20), web = (page?.pics.length || 0) - inside.length;
      if (inside.length) await this.addPics(inside.map((b) => new Blob([b])));
      if (web) this.app.say(web === 1 ? 'A picture is only on the web, so it was left out' : `${web} pictures are only on the web, so they were left out`);
    }
    onDrop(e) {
      if (this.seek?.bar.contains(e.target)) return e.stopPropagation();
      e.preventDefault(); e.stopPropagation();
      const files = [...e.dataTransfer.files], c = document.caretPositionFromPoint?.(e.clientX, e.clientY), r = !c && document.caretRangeFromPoint?.(e.clientX, e.clientY), p = c ? this.where(c.offsetNode, c.offset) : r ? this.where(r.startContainer, r.startOffset) : null;
      if (files.length) return this.addPics(files);
      if (!p) return;
      const { sel } = this, data = e.dataTransfer;
      if (data.getData(OURS) && !E.shut(sel) && !e.ctrlKey && !e.altKey) { // moved within the note
        const s = E.pieces(this.body, sel, this.folded).find((x) => x.l.id === p.id && p.at >= x.from && p.at <= x.to);
        if (s) return;
        const list = this.act('copy'), out = this.act('remove'), to = M.follows(this.body, out.body, p);
        this.apply(E.paste(out.body, { a: to, h: to }, list, this.folded));
        return this.focus();
      }
      this.sel = E.caret(p.id, p.at);
      this.focus();
      this.paste(data);
    }
    async addPics(files) {
      const { app } = this, all = await app.shrinkAll(files);
      if (!all.length || this.shut || this.readonly) return;
      app.takePics(all);
      const had = new Set(this.note.media.map(F.thingId)), news = all.filter((p) => !had.has(p.id)).map((p) => F.thing({ pic: p.id, w: p.w, h: p.h, alt: '' }));
      if (news.length) this.set({ media: [...this.note.media, ...news] });
      if (!this.app.popped) this.goOn();
    }
    draw(id) {
      if (this.readonly) return;
      const pen = new N.Pen(this, id);
      this.pen = pen;
      return pen;
    }

    // ---- moving items by their handle ----------------------------------------------------------------------------------------------------------------

    lift(e, id) {
      if (e.button || this.readonly) return;
      e.preventDefault();
      this.settle();
      const { body } = this, l = E.get(body, id), mine = E.family(body, id).filter((x) => !!x.a.done === !!l.a.done && this.lines.get(x.id)), ids = new Set(mine.map((x) => x.id));
      // The items it can go between: those of the same list that are on the same side of the fold.
      const seq = E.shown(body, this.folded), at = seq.findIndex((x) => x.id === id), fits = (x) => x?.id && E.isBox(x) && !!x.a.done === !!l.a.done;
      let a = at, z = at;
      while (fits(seq[a - 1])) a--;
      while (fits(seq[z + 1])) z++;
      const rows = seq.slice(a, z + 1).map((x) => { const el = this.lines.get(x.id); return { id: x.id, l: x, el, mark: this.marks.get(x.id), top: el.offsetTop, h: el.offsetHeight }; });
      const own = rows.filter((r) => ids.has(r.id)), rest = rows.filter((r) => !ids.has(r.id)), high = own.reduce((n, r) => n + r.h, 0), first = own[0], start = rest.filter((r) => r.top < first.top).length;
      const end = new AbortController(), o = { signal: end.signal }, y0 = e.clientY + this.scroll.scrollTop, x0 = e.clientX, rtl = getComputedStyle(first.el).direction === 'rtl' ? -1 : 1;
      let i = start, deep = E.deep(l), moved = false, last = e;
      this.text.classList.add('lifting');
      for (const r of own) for (const x of [r.el, r.mark]) x.classList.add('up');
      const put = (r, y, x = 0) => { for (const e of [r.el, r.mark]) e.style.transform = y || x ? `translate(${x}px,${y}px)` : ''; };
      const move = () => {
        const dy = last.clientY + this.scroll.scrollTop - y0;
        // The place whose upper edge is nearest.
        i = 0;
        for (let k = 0, y = rows[0].top, near = Infinity; k <= rest.length; y += rest[k++]?.h || 0) { const far = Math.abs(y - first.top - dy); if (far < near) { near = far; i = k; } }
        const prev = rest[i - 1], steps = Math.round((last.clientX - x0) * rtl / 26);
        deep = Math.max(0, Math.min(E.deep(l) + steps, prev ? E.deep(prev.l) + 1 : 0, F.DEEP));
        for (const r of own) put(r, dy, (deep - E.deep(l)) * 26 * rtl);
        rest.forEach((r, k) => put(r, k < start && k >= i ? high : k >= start && k < i ? -high : 0));
      };
      const roll = () => { if (end.signal.aborted) return; const b = this.scroll.getBoundingClientRect(), v = last.clientY < b.top + 30 ? last.clientY - b.top - 30 : last.clientY > b.bottom - 30 ? last.clientY - b.bottom + 30 : 0; if (v && moved) { this.scroll.scrollTop += Math.max(-12, Math.min(12, v / 3)); move(); } requestAnimationFrame(roll); };
      requestAnimationFrame(roll);
      const over = (keep) => {
        end.abort();
        this.text.classList.remove('lifting');
        const was = new Map(rows.map((r) => [r.id, r.el.getBoundingClientRect().top]));
        for (const r of rows) for (const x of [r.el, r.mark]) { x.style.transform = ''; x.classList.remove('up'); }
        const next = rest[i], before = rest[i - 1];
        if (keep && moved && (i !== start || deep !== E.deep(l))) {
          const tail = before && E.family(body, before.id).filter((x) => !ids.has(x.id));
          this.app.closeGroup();
          this.set({ body: i === start ? E.move(body, id, { before: id }, deep) : E.move(body, id, next ? { before: next.id } : { after: tail[tail.length - 1].id }, deep) });
          this.app.speak(`${i + 1} of ${rest.length + 1}`);
        }
        if (this.app.still()) return;
        for (const [k, top] of was) { const el = this.lines.get(k), d = el ? top - el.getBoundingClientRect().top : 0; if (Math.abs(d) > 1) for (const x of [el, this.marks.get(k)]) x?.animate([{ translate: `0 ${d}px` }, { translate: '0 0' }], { duration: 150, easing: EASE }); }
      };
      addEventListener('pointermove', (m) => { if (m.pointerId !== e.pointerId) return; last = m; if (!moved && Math.hypot(m.clientX - x0, m.clientY + this.scroll.scrollTop - y0) < 4) return; moved = true; move(); }, o);
      addEventListener('pointerup', () => over(true), o);
      addEventListener('pointercancel', () => over(false), o);
      addEventListener('keydown', (k) => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); over(false); } }, { ...o, capture: true });
    }
  }
  const key = (s) => (MAC ? s.replace('Ctrl+', '⌘').replace('Alt+', '⌥').replace('Shift+', '⇧') : s);
  N.Writer = Writer;
  N.tools = { key, MAC };
})();
