// The board with everything around it: finding, places, menus, undo, saving and what other computers write.
'use strict';
(() => {
  const N = Notes, F = N.format, E = N.edit, M = N.merging, S = N.find, C = N.convert, D = N.draw, { EASE } = N, { knob, pic } = D, { key, MAC } = N.tools;
  const FULL = 16e6, BOARDS = 20, SMALL = 150e3, NARROW = 720; // bytes a board can have, how many come out of one takeout at the most, bytes that are saved at once, and the width where the places get out of the way
  const NAMES = { rose: 'Rose', clay: 'Clay', sand: 'Sand', moss: 'Moss', sea: 'Sea', sky: 'Sky', iris: 'Iris', stone: 'Stone' };
  const KINDS = [['check', 'Checklists', 'check'], ['pic', 'Pictures', 'picture'], ['draw', 'Drawings', 'draw'], ['link', 'Links', 'link'], ['remind', 'Reminders', 'remind']];
  const VIEWS = [['notes', 'Notes', 'note'], ['remind', 'Reminders', 'remind'], ['away', 'Archive', 'away'], ['gone', 'Trash', 'gone']];
  const quiet = matchMedia('(prefers-reduced-motion: reduce)'), many = (n, one, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
  /** If two boards say the same. Saving only changes the count of the edits. */
  const same = (a, b) => a.notes === b.notes && a.labels === b.labels;
  const FIELD = 'input, textarea, select, [contenteditable=true]';
  N.time = () => Date.now();

  class App {
    constructor(element, file, options) {
      Object.assign(this, { file, options, readonly: !!file.readonly, end: new AbortController(), board: F.make(), look: S.start(), picked: new Set(), undos: [], redos: [], urls: new Map(), minute: 0, labelTurn: 0, had: [], count: 0, me: Math.floor(Date.now() / 864e5).toString(36) + F.newId(8) });
      this.url = this.url.bind(this);
      this.prefs = {};
      try { this.prefs = JSON.parse(localStorage.getItem('notes')) || {}; } catch {}
      this.root = h('div', { class: 'nt', tabindex: -1 });
      element.append(this.root);
    }
    listen(t, names, f, o = {}) { for (const n of names.split(' ')) t.addEventListener(n, f, { signal: this.end.signal, ...o }); }
    prefer(k, v) { this.prefs[k] = v; try { localStorage.setItem('notes', JSON.stringify(this.prefs)); } catch {} }
    now() { return N.time(); }
    still() { return quiet.matches; }
    get composing() { return !!this.writer && (this.writer.composing || !!this.writer.titling); }

    // ---- opening and closing ----------------------------------------------------------------------------------------------

    start(board) {
      this.board = board;
      this.had = [board];
      this.build();
      const old = this.readonly ? [] : E.stale(board, this.now());
      if (old.length) { this.board = E.drop(board, old); this.typed = true; this.unsaved(); }
      this.show({ top: 0 });
      this.clock();
      this.listen(window, 'pagehide', () => { this.writer?.settle(); this.save(); });
      this.listen(document, 'visibilitychange', () => { if (document.hidden) { this.writer?.settle(); this.save(); } else { this.clock(); this.view?.soon(); } });
      this.listen(document, 'keydown', (e) => { this.typed = performance.now(); this.onKey(e); });
      this.listen(document, 'paste', (e) => { if (this.mine(e) && !this.writer && !this.box && !this.readonly && !e.target.closest?.(FIELD)) { e.preventDefault(); this.write_()?.paste(e.clipboardData); } });
      this.listen(document, 'pointerdown', (e) => { if (e.pointerType === 'touch' && ((this.popped && !this.popped.contains(e.target)) || (this.root.classList.contains('places') && !e.target.closest('.nt-side, [data-do=menu]')))) this.eat(); if (this.popped && !this.popped.contains(e.target)) { this.skip = this.popped.from?.contains?.(e.target) ? this.popped.from : null; this.closeMenus(); } else this.skip = null; if (this.root.classList.contains('places') && !e.target.closest('.nt-side, [data-do=menu]')) this.root.classList.remove('places'); }, { capture: true });
      // Buttons that show up under the mouse make no sense for a finger. Many computers have both, so what was used last counts.
      this.root.classList.toggle('touch', matchMedia('(hover: none)').matches);
      this.listen(this.root, 'pointerdown pointermove', (e) => this.root.classList.toggle('touch', e.pointerType === 'touch'), { capture: true, passive: true });
      const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
      this.listen(this.root, 'dragover', (e) => { if (!files(e)) return; e.preventDefault(); e.stopPropagation(); if (!this.readonly) this.root.classList.add('dropping'); });
      this.listen(this.root, 'dragleave', (e) => { if (!this.root.contains(e.relatedTarget)) this.root.classList.remove('dropping'); });
      this.listen(this.root, 'drop', (e) => { this.root.classList.remove('dropping'); if (!files(e) || this.readonly) return; e.preventDefault(); e.stopPropagation(); this.take([...e.dataTransfer.files]); });
      this.sizes = new ResizeObserver(() => { const narrow = this.root.clientWidth < NARROW; if (this.root.clientWidth) { this.root.classList.toggle('narrow', narrow); this.root.classList.toggle('nt-full', narrow || (D.touch() && this.root.clientHeight < 520)); if (!narrow) this.root.classList.remove('places'); } });
      this.sizes.observe(this.root);
    }
    /** A finger beside a menu only closes it. What lies there isn't pressed as well. */
    eat() {
      const no = (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, end = () => removeEventListener('click', no, true);
      addEventListener('click', no, { capture: true, once: true }); addEventListener('pointerup', () => setTimeout(end, 60), { once: true }); addEventListener('pointercancel', end, { once: true });
    }
    /** For the back button of a phone. Says if there was something to go back from. */
    goBack() {
      const { writer: w } = this;
      if (this.box) this.box.shut();
      else if (this.popped) { const { back } = this.popped; this.closeMenus(); back(); }
      else if (w?.pen) w.pen.close();
      else if (w?.seek) w.seek.close();
      else if (w) w.close();
      else if (this.root.classList.contains('places')) this.root.classList.remove('places');
      else if (this.picked.size) this.unpick();
      else if (S.narrowed(this.look) || this.finding) this.unfind();
      else if (this.look.view !== 'notes') this.see(S.start());
      else return false;
      return true;
    }
    async close() {
      this.writer?.settle();
      this.writer?.pen?.close();
      while (this.saving || (this.dirty && !this.readonly)) { await this.save(); if (this.failed) throw new Error('It couldn’t be saved. It is tried again in a moment.'); }
      this.shut = true;
      this.writer?.end.abort(); C.rest();
      this.end.abort(); this.sizes?.disconnect(); this.view?.end();
      clearTimeout(this.alarm); clearTimeout(this.timer);
      this.root.remove();
      for (const u of this.urls.values()) URL.revokeObjectURL(u);
    }
    url(id) {
      if (!this.urls.has(id)) { const p = this.board.pics.get(id); if (!p) return ''; this.urls.set(id, URL.createObjectURL(new Blob([p.bytes], { type: p.type }))); }
      return this.urls.get(id);
    }

    // ---- saving, and what others write ----------------------------------------------------------------------------------------

    unsaved() { this.dirty = true; this.timer ||= setTimeout(() => this.save(), Math.max(800, this.file.pause || 0)); }
    /** What was changed since the last time gets a number, so that everybody can tell whether they have it. */
    number() {
      if (!this.typed) return;
      this.typed = false;
      const seen = { ...this.board.seen, [this.me]: ++this.count }, names = Object.keys(seen).sort();
      for (const n of names.slice(0, Math.max(0, names.length - M.NAMES))) if (n !== this.me) delete seen[n];
      this.board = { ...this.board, seen };
      this.keep(this.board);
    }
    keep(board) {
      const name = (d) => JSON.stringify(Object.entries(d.seen).sort()), n = name(board), i = this.had.findLastIndex((d) => name(d) === n);
      if (i >= 0) this.had[i] = board; else this.had.push(board);
      if (this.had.length > 400) this.had = this.had.filter((_, i) => i === 0 || i > 200 || i % 8 === 0);
    }
    /** One after the other. What is saved is only made when it is its turn, as something from elsewhere can come in until then. */
    save() {
      clearTimeout(this.timer); this.timer = 0;
      if (!this.dirty || this.readonly) return this.saving;
      if (this.saving) return this.next ??= this.saving.then(() => { this.next = null; return this.save(); });
      this.dirty = false;
      this.number();
      const bytes = F.write(this.board);
      this.last = bytes;
      return this.saving = (async () => {
        try { await this.file.save(bytes); this.failed = false; } catch (e) {
          if (!this.failed) this.say(`It couldn’t be saved. ${e?.message || ''}`);
          this.failed = this.dirty = true;
          if (!this.shut) this.timer ||= setTimeout(() => this.save(), 4000);
        }
        this.saving = null;
      })();
    }
    /** After a word that an input method put together, what came in meanwhile can be taken over. */
    settled() { if (this.waiting && !this.composing) { const b = this.waiting; this.waiting = null; this.changed(b); } }
    changed(bytes) {
      if (this.shut) return;
      if (this.composing || this.view.drag) { this.waiting = bytes; if (this.view.drag) this.view.after = () => this.settled(); return; }
      bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (this.last && !M.order(this.last, bytes)) return;
      let other;
      try { other = this.alike(F.read(bytes)); } catch (e) { this.say(`What another computer saved can’t be read. ${e.message}`); return; }
      this.number();
      const mine = this.board, board = this.readonly ? other : M.meet(this.had, mine, other), was = this.writer?.note;
      if (board === mine) { if (M.order(F.write(mine), bytes)) this.unsaved(); return; }
      this.keep(other);
      this.board = this.alike(board);
      if (board !== other) { this.keep(this.board); this.unsaved(); }
      this.labelTurn++;
      for (const id of this.picked) if (!E.find(this.board, id)) this.picked.delete(id);
      if (this.look.label && !this.board.labels.has(this.look.label)) this.look = S.start();
      this.show({ moves: true });
      this.writer?.merged(was);
    }
    /** Notes and lines that say the same as the ones here become the ones here, so nothing has to be measured or drawn again. */
    alike(other) {
      const by = new Map(this.board.notes.map((n) => [n.id, n]));
      return { ...other, notes: other.notes.map((n) => {
        const m = by.get(n.id);
        if (!m || m === n) return n;
        if (F.lineOf(m) === F.lineOf(n)) return m;
        const lines = new Map(m.body.map((l) => [l.id, l])), body = n.body.map((l) => { const k = lines.get(l.id); return k && F.rowOf(k) === F.rowOf(l) ? k : l; });
        return { ...n, body, media: F.equal(m.media, n.media) ? m.media : n.media };
      }) };
    }

    // ---- changing -----------------------------------------------------------------------------------------------------------------

    /** Takes over a new board. `how` groups the letters of a word for undo, and `say` offers to take it back. */
    apply(board, { how = 'edit', session, sel, to, quiet, moves, say } = {}) {
      if (this.readonly || board === this.board) return;
      const t = performance.now(), last = this.undos[this.undos.length - 1];
      if (how !== 'edit' && last && last.how === how && last.session === session && last.open && same(last.after, this.board) && t - last.t < 1500 && t - last.began < 8000) Object.assign(last, { after: board, to, t });
      else this.undos.push({ before: this.board, after: board, from: sel, to, how, session, t, began: t, open: true });
      if (this.undos.length > 500) this.undos.shift();
      this.redos = [];
      this.board = board;
      this.typed = true;
      this.unsaved();
      if (!quiet) { this.labelTurn++; this.show({ moves }); this.writer?.show(); }
      if (say) { const mine = this.undos[this.undos.length - 1]; this.say(say, ['Undo', () => { if (this.undos[this.undos.length - 1] === mine) this.undo(); }]); }
      this.clock();
    }
    closeGroup() { const l = this.undos[this.undos.length - 1]; if (l) l.open = false; }
    /** Only your own edits are taken back. What came from elsewhere since then stays, as taking back an edit is a merge too. */
    back_(from, to) {
      if (this.readonly) return;
      const { writer: w } = this;
      w?.settle();
      const e = from[from.length - 1];
      if (!e || (w && e.session !== w.session)) return this.speak('There is nothing to undo');
      from.pop();
      const now = this.board, was = w?.note, plain = same(now, e.after);
      const board = plain ? { ...e.before, seen: now.seen, pics: new Map([...e.before.pics, ...now.pics]) } : this.alike(M.boards(e.after, now, e.before));
      this.board = { ...board, seen: now.seen };
      to.push({ before: now, after: this.board, from: w?.sel, to: e.from, how: 'edit', session: e.session, t: 0, began: 0 });
      this.typed = true;
      this.unsaved();
      this.labelTurn++;
      for (const id of this.picked) if (!E.find(this.board, id)) this.picked.delete(id);
      if (this.look.label && !this.board.labels.has(this.look.label)) this.look = S.start();
      if (w) { const { body } = w; w.sel = plain && e.from ? e.from : { a: M.follows(was.body.length ? was.body : body, body, w.sel.a), h: M.follows(was.body.length ? was.body : body, body, w.sel.h) }; w.pending = null; w.show({ moves: true }); w.pen?.show(); if (!w.pen) w.follow(); } else { this.show({ moves: true }); this.quietly(); }
      this.speak('Done');
      this.clock();
    }
    undo() { this.back_(this.undos, this.redos); }
    redo() { this.back_(this.redos, this.undos); }
    noteOf(id) { return this.writer?.id === id ? this.writer.note : E.find(this.board, id); }
    /** Changes some notes, also the open one, which may not be on the board yet. */
    change(ids, o, how = {}) {
      const { writer: w } = this;
      if (w && ids.includes(w.id)) { this.closeGroup(); w.set(typeof o === 'function' ? o(w.note) : o); this.closeGroup(); w.show(); } else this.apply(E.patch(this.board, ids, o), { moves: true, ...how });
    }
    tick(id, line) { const n = E.find(this.board, id); this.apply(E.patch(this.board, [id], { body: E.tick(n.body, line) }, this.now()), { moves: true }); this.speak(E.get(E.find(this.board, id).body, line).a.done ? 'Ticked' : 'Not ticked'); }
    pin(ids) { const on = !ids.every((id) => this.noteOf(id).pin); this.change(ids, { pin: on ? 1 : undefined, ...(on ? { away: undefined } : {}) }); this.speak(on ? 'Pinned' : 'Not pinned'); this.unpick(); }
    /** To the archive or out of it, or to the trash. An open note closes first. */
    away(ids, how) {
      const { writer: w } = this;
      if (w && ids.includes(w.id)) { const there = !!E.find(this.board, w.id); w.close(); if (!there) return; }
      const all = ids.map((id) => E.find(this.board, id)).filter(Boolean), out = how === 'away' && all.every((n) => n.away), n = all.length;
      if (!n) return;
      this.unpick(true);
      this.apply(E.patch(this.board, ids, how === 'away' ? { away: out ? undefined : 1, ...(out ? {} : { pin: undefined }) } : { gone: this.now(), pin: undefined }), { moves: true, say: how === 'gone' ? (n === 1 ? 'The note is in the trash' : `${n} notes are in the trash`) : out ? 'Taken out of the archive' : n === 1 ? 'The note is in the archive' : `${n} notes are in the archive` });
      this.quietly();
    }
    back(ids) { this.unpick(true); this.apply(E.patch(this.board, ids, { gone: undefined }), { moves: true, say: ids.length === 1 ? 'The note is back' : `${ids.length} notes are back` }); this.quietly(); }
    forGood(ids) { if (this.writer) this.writer.close(); this.unpick(true); this.apply(E.drop(this.board, ids), { moves: true, say: ids.length === 1 ? 'The note is deleted' : `${many(ids.length, 'note')} are deleted` }); this.quietly(); }
    /** An open note with nothing in it isn't kept. */
    drop(w) {
      this.apply(E.drop(this.board, [w.id]), { session: w.session, quiet: true });
      if (!w.isNew) { const mine = this.undos[this.undos.length - 1]; this.say('The empty note is gone', ['Undo', () => { if (this.undos[this.undos.length - 1] === mine) this.undo(); }]); }
    }
    twin(id) { this.writer?.close(); const r = E.twin(this.board, id, this.now()); this.apply(r.board, { moves: true, say: 'There is a copy beside it' }); this.view.go(r.id); }
    remindDone(ids) { const now = new Date(this.now()); this.change(ids, (n) => ({ remind: S.done(n.remind, now) }), { say: ids.length === 1 ? 'The reminder is done' : undefined }); }
    /** When a note is closed, everything that was done in it becomes one step to undo. */
    closed() {
      const { undos } = this, { session } = undos[undos.length - 1] || {};
      if (session) { while (undos.length > 1) { const a = undos[undos.length - 2], z = undos[undos.length - 1]; if (a.session !== session || !same(a.after, z.before)) break; undos.splice(-2, 2, { ...z, before: a.before, from: a.from }); } const z = undos[undos.length - 1]; if (z.before.notes === z.after.notes) undos.pop(); for (const u of undos) if (u.session === session) u.session = undefined; }
      this.redos = [];
      this.around();
      if (this.dirty && (this.last?.length || 0) < SMALL && this.board.pics.size < 3) this.save();
    }

    // ---- writing ----------------------------------------------------------------------------------------------------------------------

    openNote(id) {
      if (this.writer || !E.find(this.board, id)) return;
      this.unpick(true);
      const from = this.view.rect(id);
      this.closeMenus();
      this.writer = new N.Writer(this, { id, from, seek: this.look.q.trim() });
      this.view.cards.get(id)?.el.classList.add('out');
      const w = this.writer, n = w.note;
      if (!w.readonly && !this.view.touched) { const all = E.lines(w.body, w.folded), last = all.findLast((l) => !l.a.done) || all[0]; w.sel = E.caret(last.id, F.length(last.runs)); w.focus(); if (n.body.length) w.scroll.scrollTop = 0; } else { w.root.tabIndex = -1; w.root.focus({ preventScroll: true }); }
      w.seek?.land(!this.view.touched);
      return w;
    }
    /** A new note, open and with the cursor in it before the key that asked for it writes its letter. */
    write_({ is, from = this.write?.getBoundingClientRect() } = {}) {
      if (this.readonly || this.writer) return this.writer;
      this.closeMenus(); this.unpick(true);
      if (!['notes', 'label'].includes(this.look.view) || S.narrowed(this.look)) this.see({ ...S.start(), ...(this.look.view === 'label' ? { view: 'label', label: this.look.label } : {}) });
      const now = this.now(), fresh = F.note({ made: now, at: now, labels: this.look.view === 'label' ? [this.look.label] : F.note().labels, body: is ? [F.say('', { is })] : [] });
      this.writer = new N.Writer(this, { fresh, from });
      this.writer.focus();
      return this.writer;
    }
    home() { this.root.focus({ preventScroll: true }); }

    // ---- what stands around the notes ------------------------------------------------------------------------------------------------------

    build() {
      const b = (name, label, act, keys, more = {}) => knob(name, label, act, { keys: keys && key(keys), more: { 'data-do': name, ...more } }), menu = { 'aria-haspopup': 'true' };
      this.side = h('nav', { class: 'nt-side', 'aria-label': 'Places' });
      this.search = h('input', { type: 'search', placeholder: 'Find a note', 'aria-label': 'Find a note', spellcheck: 'false', autocomplete: 'off', enterkeyhint: 'search' });
      this.clear = knob('close', 'Clear', () => { this.see({ ...this.look, q: '', color: null, kind: null, tag: null }); if (!D.touch()) this.search.focus(); });
      this.field = h('label', { class: 'nt-find' }, pic('search'), this.search, this.clear);
      this.listen(this.search, 'input', () => this.see({ ...this.look, q: this.search.value }));
      this.listen(this.search, 'focus', () => { this.finding = true; this.filters(); });
      this.listen(this.search, 'keydown', (e) => { if (e.isComposing) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.unfind(); } else if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); this.view.go(this.view.order[0]); } });
      this.few = h('div', { class: 'nt-few', role: 'group', 'aria-label': 'Only show', hidden: true });
      this.listen(this.few, 'pointerdown', (e) => { if (e.target.closest('button') && document.activeElement === this.search) e.preventDefault(); });
      this.bar = h('div', { class: 'nt-bar', role: 'toolbar', 'aria-label': 'Board' }, b('menu', 'Places', () => { this.root.classList.toggle('places'); this.side.querySelector('button').focus(); }), this.field, h('span', { class: 'gap' }), this.readonly ? null : b('undo', 'Undo', () => this.undo(), 'Ctrl+Z'), this.readonly ? null : b('redo', 'Redo', () => this.redo(), 'Ctrl+Y'), b('list', 'As a list', () => { this.prefer('list', !this.prefs.list); this.around(); this.view.show({ moves: true }); }), b('more', 'More', (e) => this.boardMenu(e.currentTarget), '', menu));
      this.picks = h('div', { class: 'nt-picks', role: 'toolbar', 'aria-label': 'Picked notes', hidden: true });
      this.view = new N.Board(this);
      this.dues = h('div', { class: 'nt-dues' });
      this.write = this.readonly ? null : h('div', { class: 'nt-write' }, h('button', { type: 'button', class: 'nt-new', onclick: () => this.write_() }, 'Write a note'), b('check', 'New checklist', () => this.write_({ is: 'check' })), b('picture', 'New note with a picture', () => this.choosePics((f) => this.write_()?.addPics(f))), b('draw', 'New drawing', () => this.write_()?.draw()));
      this.empty = h('p', { class: 'nt-empty', hidden: true });
      this.view.scroller.prepend(...[this.write, this.dues, this.empty].filter(Boolean));
      this.toasts = h('div', { class: 'nt-says' });
      this.spoken = h('div', { class: 'nt-spoken', 'aria-live': 'polite' });
      this.root.append(this.side, h('div', { class: 'nt-main' }, this.bar, this.picks, this.few, this.view.scroller), this.toasts, this.spoken);
      this.root.classList.toggle('narrow', this.root.clientWidth < NARROW); this.root.classList.toggle('nt-full', this.root.clientWidth < NARROW || (D.touch() && this.root.clientHeight < 520));
    }
    show(o = {}) { if (this.shut) return; this.around(); this.view.show(o); }
    /** Everything but the cards. */
    around() {
      const { look, board } = this, now = this.now(), due = board.notes.filter((n) => S.isDue(n, now)), narrowed = S.narrowed(look);
      const go = (o) => () => { this.root.classList.remove('places'); this.unpick(true); this.see({ ...S.start(), ...o }); };
      const item = (on, name, label, act, n) => h('button', { type: 'button', 'aria-current': on ? 'page' : null, onclick: act }, pic(name), h('span', {}, label), n ? h('b', { 'aria-label': `${n} due` }, String(n)) : null);
      const place = ([v, label, icon]) => item(look.view === v, icon, label, go({ view: v }), v === 'remind' ? due.length : 0), at = this.side.contains(document.activeElement) ? [...this.side.querySelectorAll('button')].indexOf(document.activeElement) : -1;
      this.side.replaceChildren(...VIEWS.slice(0, 2).map(place), ...E.labels(board).map(([id, name]) => item(look.label === id, 'label', name, go({ view: 'label', label: id }))), ...(this.readonly || !board.labels.size ? [] : [item(false, 'edit', 'Edit labels', () => this.editLabels())]), ...VIEWS.slice(2).map(place));
      if (at >= 0) this.side.querySelectorAll('button')[at]?.focus();
      const list = this.bar.querySelector('[data-do=list], [data-do=columns]'), name = this.prefs.list ? 'columns' : 'list';
      if (list.dataset.do !== name) { list.dataset.do = name; list.replaceChildren(pic(name)); list.title = this.prefs.list ? 'In columns' : 'As a list'; list.setAttribute('aria-label', list.title); }
      if (!this.readonly) { this.bar.querySelector('[data-do=undo]').disabled = !this.undos.length; this.bar.querySelector('[data-do=redo]').disabled = !this.redos.length; }
      this.root.classList.toggle('listed', !!this.prefs.list);
      this.clear.hidden = !narrowed;
      if (this.write) this.write.hidden = !['notes', 'label'].includes(look.view) || narrowed;
      // What is due stands on top, wherever you are.
      const some = this.readonly || look.view === 'remind' ? [] : due.sort((a, b) => (a.remind.at < b.remind.at ? -1 : 1)).slice(0, 3);
      this.dues.replaceChildren(...some.map((n) => h('div', { class: 'nt-due' }, pic('remind'), h('button', { type: 'button', class: 'name', onclick: () => this.openNote(n.id) }, F.nameOfNote(n, 90) || 'Empty note'), h('span', {}, D.timeSays(S.fromClock(n.remind.at), new Date(now))), h('button', { type: 'button', class: 'quiet', onclick: (e) => this.remindMenu([n.id], e.currentTarget) }, 'Later'), h('button', { type: 'button', class: 'quiet edge', onclick: () => this.remindDone([n.id]) }, 'Done'))), ...(due.length > 3 && some.length ? [h('button', { type: 'button', class: 'quiet', onclick: go({ view: 'remind' }) }, `${many(due.length - 3, 'more note')} due`)] : []));
      const n = S.groups(board, look, now).length, q = look.q.trim();
      this.empty.hidden = !!n && look.view !== 'gone';
      this.empty.textContent = narrowed ? (n ? '' : q ? `There is no note with “${q.slice(0, 60)}”.` : 'There is no such note.') : { notes: this.readonly ? 'This board is empty.' : D.touch() ? 'Tap “Write a note” to begin. Everything is kept as you write it.' : 'Start typing to write a note. Press Escape and it is kept.', remind: 'A note with a reminder is listed here.', away: 'What you archive is kept here, out of the way.', gone: n ? `Notes in the trash are deleted after ${E.DAYS} days.` : 'The trash is empty.', label: 'No note has this label yet.' }[look.view];
      this.empty.classList.toggle('few', !!n);
      this.filters();
    }
    filters() {
      const { look, board } = this, on = !!this.finding || !!(look.color || look.kind || look.tag);
      this.few.hidden = !on;
      if (!on) return;
      const put = (k, v) => () => { this.see({ ...this.look, [k]: this.look[k] === v ? null : v }); }, colours = new Set(board.notes.map((n) => n.color)), at = [...this.few.children].indexOf(document.activeElement);
      this.few.replaceChildren(...KINDS.map(([k, label, icon]) => h('button', { type: 'button', class: 'nt-chip', 'aria-pressed': String(look.kind === k), onclick: put('kind', k) }, pic(icon), h('span', {}, label))),
        ...F.COLOURS.filter((c) => colours.has(c) || look.color === c).map((c) => h('button', { type: 'button', class: 'nt-dot', 'data-color': c, 'aria-label': NAMES[c], title: NAMES[c], 'aria-pressed': String(look.color === c), onclick: put('color', c) })),
        ...E.labels(board).map(([id, name]) => h('button', { type: 'button', class: 'nt-chip', 'aria-pressed': String(look.tag === id), onclick: put('tag', id) }, pic('label'), h('span', {}, name))));
      if (at >= 0) this.few.children[at]?.focus();
    }
    see(look) {
      this.look = look;
      if (this.search.value !== look.q) this.search.value = look.q;
      this.show({ top: 0 });
      if (S.narrowed(look)) { clearTimeout(this.tells); this.tells = setTimeout(() => this.speak(many(this.view.order.length, 'note')), 500); }
    }
    unfind() { this.finding = false; this.see({ ...this.look, q: '', color: null, kind: null, tag: null }); this.home(); }
    /** Looks again when the next reminder is due, and at midnight, as "Tomorrow" is "Today" then. */
    clock() {
      const now = this.now(), day = new Date(now).setHours(24, 0, 0, 0), next = Math.min(S.soonest(this.board, now), day), due = this.board.notes.filter((n) => S.isDue(n, now)).length, turn = `${new Date(now).toDateString()} ${due}`;
      clearTimeout(this.alarm);
      if (this.shut) return;
      this.alarm = setTimeout(() => this.clock(), Math.max(50, Math.min(next - now + 50, 36e5)));
      if (turn === this.turn) return;
      const more = this.turn !== undefined && due > (this.dueCount || 0);
      this.turn = turn; this.dueCount = due; this.minute++;
      if (this.view.scroller.clientWidth) { this.show(); this.writer?.show(); }
      if (more) { const n = this.board.notes.filter((x) => S.isDue(x, now)).sort((a, b) => (a.remind.at < b.remind.at ? 1 : -1))[0]; this.say(`Due now. ${F.nameOfNote(n, 60) || 'A note'}`, ['Open', () => { if (this.writer) this.writer.close(); this.openNote(n.id); }], 12000); }
    }

    // ---- picking several --------------------------------------------------------------------------------------------------------------------

    pick(ids, add) {
      if (this.readonly) return;
      for (const id of ids) if (!add && this.picked.has(id)) this.picked.delete(id); else this.picked.add(id);
      this.quietly();
      this.speak(this.picked.size ? `${this.picked.size} picked` : 'Nothing picked');
    }
    unpick(soon) { if (!this.picked.size) return; this.picked.clear(); this.picks.hidden = true; this.bar.hidden = false; if (!soon) this.quietly(); }
    /** The marks of what is picked, and the bar for it, without moving anything. */
    quietly() {
      this.view.draw(null);
      const n = this.picked.size, was = this.picks.hidden;
      this.picks.hidden = !n; this.bar.hidden = !!n;
      if (!this.readonly) { this.bar.querySelector('[data-do=undo]').disabled = !this.undos.length; this.bar.querySelector('[data-do=redo]').disabled = !this.redos.length; }
      if (!n) return;
      const ids = () => [...this.picked], menu = { 'aria-haspopup': 'true' }, gone = this.look.view === 'gone', b = (name, label, act, more) => knob(name, label, act, { more: { 'data-do': name, ...more } });
      this.picks.replaceChildren(b('close', 'Pick nothing', () => this.unpick()), h('strong', { 'aria-label': `${n} picked` }, D.touch() && this.root.clientWidth < 400 ? String(n) : `${n} picked`), h('span', { class: 'gap' }), ...(gone ? [h('button', { type: 'button', class: 'quiet edge', onclick: () => this.back(ids()) }, 'Put back'), h('button', { type: 'button', class: 'quiet', onclick: () => this.forGood(ids()) }, 'Delete for good')] : [
        b('pin', 'Pin', () => this.pin(ids())), b('remind', 'Remind me', (e) => this.remindMenu(ids(), e.currentTarget), menu), b('colour', 'Color', (e) => this.colourMenu(ids(), e.currentTarget), menu), b('label', 'Labels', (e) => this.labelMenu(ids(), e.currentTarget), menu), ...(D.touch() ? [b('more', 'More', (e) => { const all = ids(); this.menu(e.currentTarget, [all.length === 1 && ['Make a copy', () => this.twin(all[0]), 'copy'], ['Pick all', () => this.pick(this.view.order, true), 'check'], null, [this.look.view === 'away' ? 'Take out of the archive' : 'Archive', () => this.away(all, 'away'), 'away'], ['Move to the trash', () => this.away(all, 'gone'), 'gone']]); }, menu)] : [b('away', this.look.view === 'away' ? 'Take out of the archive' : 'Archive', () => this.away(ids(), 'away')), b('gone', 'Move to the trash', () => this.away(ids(), 'gone'))])]));
      if (was && !this.still()) this.picks.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 140, easing: EASE });
    }

    // ---- keys ------------------------------------------------------------------------------------------------------------------------------------

    /** If something that happened on the page is meant for this board, and not for something else on it. */
    mine(e) { const t = e.target; return !this.shut && (this.root.contains(t) || t === document.body || (t?.contains?.(this.root) ?? false)); }
    onKey(e) {
      if ((e.defaultPrevented && e.key !== 'Escape') || !this.mine(e)) return; // Drive already keeps Escape from closing the file
      // The button that had the focus may be gone, and then the keys still belong to the open note.
      if (this.writer && !this.box && !this.popped && !this.writer.root.contains(e.target)) return this.writer.pen ? this.writer.pen.onKey(e) : this.writer.onKeys(e);
      if (this.writer || this.box || this.popped || this.view.drag) return;
      const mod = MAC ? e.metaKey : e.ctrlKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, field = e.target.closest?.(FIELD), stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (k === 'Escape') { stop(); if (this.root.classList.contains('places')) this.root.classList.remove('places'); else if (this.picked.size) this.unpick(); else if (S.narrowed(this.look) || this.finding) this.unfind(); return; }
      if (mod && !e.altKey) {
        if (k === 'f' && !e.shiftKey) { stop(); this.search.focus(); this.search.select(); } else if (field) return;
        else if (k === 'z') { stop(); if (e.shiftKey) this.redo(); else this.undo(); } else if (k === 'y') { stop(); this.redo(); } else if (k === 'a') { stop(); this.pick(this.view.order, true); } else if (k === 's') { stop(); this.dirty = true; this.save(); this.say('Saved'); }
        return;
      }
      if (field || e.altKey || mod || e.ctrlKey || e.metaKey) return;
      if (k === '/') { stop(); this.search.focus(); this.search.select(); return; }
      if (/^Arrow(Down|Up)$/.test(k) && !e.target.closest('.nt-card, [role=toolbar], .nt-side, button')) { stop(); this.view.go(this.view.focus || this.view.order[0]); return; }
      // Any letter begins a new note. The key isn't stopped, so the letter goes where the cursor is by then.
      if (!this.readonly && ((e.key.length === 1 && k !== ' ') || e.keyCode === 229) && !e.repeat) this.write_();
    }

    // ---- menus -----------------------------------------------------------------------------------------------------------------------------------------

    /** Something small that stands beside what it belongs to. `at` is an element or a place on the screen. */
    pop(at, el, { back } = {}) {
      if (this.skip && this.skip === at) { this.skip = null; return null; } // the same button closes it
      this.closeMenus();
      const e = h('div', { class: 'nt-pop' }, el), r = this.root.getBoundingClientRect(), from = document.activeElement;
      this.popped = e; e.from = at.nodeType ? at : null; e.back = back || (() => { if (from?.isConnected && from !== document.body) from.focus({ preventScroll: true }); else if (this.writer) this.writer.focus(); else this.home(); });
      this.root.append(e);
      const b = at.nodeType ? at.getBoundingClientRect() : at, w = e.offsetWidth, tall = e.offsetHeight, below = r.bottom - b.bottom - 12, above = b.top - r.top - 12, up = tall > below && above > below;
      e.style.maxHeight = `${Math.max(140, up ? above : below)}px`;
      e.style.left = `${Math.max(8, Math.min(r.width - w - 8, (b.left - r.left + w > r.width - 8 ? b.right - r.left - w : b.left - r.left)))}px`;
      e.style.top = `${up ? b.top - r.top - Math.min(tall, above) - 5 : b.bottom - r.top + 5}px`;
      if (!this.still()) e.animate([{ opacity: 0, transform: `translateY(${up ? 6 : -6}px)` }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
      e.addEventListener('keydown', (k) => {
        const all = [...e.querySelectorAll('button:not(:disabled), input, select')].filter((x) => x.offsetParent), i = all.indexOf(document.activeElement), text = k.target.matches('input, select');
        const stop = () => { k.preventDefault(); k.stopPropagation(); }, step = (d) => { stop(); all[(i + d + all.length) % all.length]?.focus(); };
        if (k.key === 'Escape') { stop(); this.closeMenus(); e.back(); } else if (k.key === 'Tab') step(k.shiftKey ? -1 : 1); else if (k.key === 'ArrowDown' && !k.target.matches('select, [type=date], [type=time]')) step(1); else if (k.key === 'ArrowUp' && !k.target.matches('select, [type=date], [type=time]')) step(-1);
        else if (!text && k.key === 'ArrowRight') step(1); else if (!text && k.key === 'ArrowLeft') step(-1); else k.stopPropagation();
      });
      (e.querySelector(D.touch() ? '[autofocus]:not(input)' : '[autofocus], input') || e.querySelector('button'))?.focus({ preventScroll: true });
      return e;
    }
    closeMenus() { const e = this.popped; if (!e) return; this.popped = null; e.remove(); }
    /** A list of things to do. An entry is [name, what it does, icon], and a line between two is null. */
    menu(at, items, o) {
      const l = h('div', { class: 'nt-menu', role: 'menu' }, items.filter((x) => x !== false).map((x) => (x === null ? h('hr') : x.nodeType ? x : h('button', { type: 'button', role: 'menuitem', onclick: () => { const { back } = this.popped; this.closeMenus(); back(); x[1](); } }, x[2] ? pic(x[2]) : null, h('span', {}, x[0])))));
      return this.pop(at, l, o);
    }
    noteMenu(ids, at, w) {
      if (this.readonly) return;
      if (!w && this.picked.size && !this.picked.has(ids[0])) this.unpick();
      if (!w && this.picked.has(ids[0])) ids = [...this.picked];
      const all = ids.map((id) => this.noteOf(id)), one = all.length === 1 ? all[0] : null, more = (f) => () => f(at.nodeType && at.isConnected ? at : w ? w.foot : this.view.cards.get(ids[0])?.el || at);
      if (all.every((n) => n.gone)) return this.menu(at, [['Put back', () => this.back(ids), 'back'], ['Delete for good', () => this.forGood(ids), 'gone']]);
      const f = one && F.factsOf(one), here = one && !F.bare(one);
      this.menu(at, [
        [all.every((n) => n.pin) ? 'Unpin' : 'Pin', () => this.pin(ids), 'pin'],
        ...(w ? [] : [['Remind me', more((e) => this.remindMenu(ids, e)), 'remind'], ['Color', more((e) => this.colourMenu(ids, e)), 'colour'], ['Labels', more((e) => this.labelMenu(ids, e)), 'label']]), null,
        !!w && ['Find in this note', () => w.find(), 'search'],
        !!f?.done && ['Untick all', () => this.change(ids, (n) => ({ body: n.body.map((l) => (l.a.done ? F.row(l.id, F.shape({ ...l.a, done: undefined }), l.runs) : l)) })), 'check'],
        !!f?.done && ['Delete ticked items', () => this.change(ids, (n) => ({ body: n.body.filter((l) => !l.a.done) })), 'close'],
        !!here && ['Make a copy', () => this.twin(one.id), 'copy'],
        !!here && !!globalThis.Docs?.read?.markdown && ['Copy into a new document', () => this.toDoc(this.noteOf(one.id)), 'doc'], null,
        [all.every((n) => n.away) ? 'Take out of the archive' : 'Archive', () => this.away(ids, 'away'), 'away'], ['Move to the trash', () => this.away(ids, 'gone'), 'gone']]);
    }
    boardMenu(at) {
      const has = this.board.notes.some((n) => !n.gone);
      const small = D.touch() && this.root.matches('.narrow'), do_ = (l) => small && !this.readonly && l.length > 0;
      this.menu(at, [do_(this.undos) && ['Undo', () => this.undo(), 'undo'], do_(this.redos) && ['Redo', () => this.redo(), 'redo'], small && null, !this.readonly && ['Bring notes in', () => this.askFiles(), 'below'], has && ['Save as Markdown', () => this.give('md'), 'doc'], has && ['Save as a zip with pictures', () => this.give('zip'), 'files'], !this.readonly && null, !this.readonly && this.look.view === 'gone' && this.board.notes.some((n) => n.gone) && ['Empty the trash', () => this.forGood(this.board.notes.filter((n) => n.gone).map((n) => n.id)), 'gone'], !this.readonly && ['Edit labels', () => this.editLabels(), 'label'], typeof Servers !== 'undefined' && Servers.entry('Have it on my other computers', 'others') || false, !D.touch() && ['Keys', () => this.keys(), 'text']]);
    }
    colourMenu(ids, at) {
      const now = new Set(ids.map((id) => this.noteOf(id).color)), one = now.size === 1 ? [...now][0] : null, dot = (c) => h('button', { type: 'button', class: 'nt-dot', 'data-color': c || 'none', 'aria-label': NAMES[c] || 'No color', title: NAMES[c] || 'No color', role: 'menuitemradio', 'aria-checked': String(one === c), autofocus: one === c, onclick: () => { const { back } = this.popped; this.closeMenus(); back(); this.change(ids, { color: c }); } });
      this.pop(at, h('div', { class: 'nt-colours', role: 'menu', 'aria-label': 'Color' }, [undefined, ...F.COLOURS].map(dot)));
    }
    labelMenu(ids, at) {
      const list = h('div', { class: 'nt-ticks' }), input = h('input', { type: 'text', placeholder: 'Label', 'aria-label': 'Find or make a label', maxlength: 100 });
      const toggle = (id, on) => { this.change(ids, (n) => ({ labels: F.some(on ? [...n.labels, id] : n.labels.filter((l) => l !== id)) })); };
      const make = () => { const r = E.label(this.board, input.value); if (!r) return; const has = r.board !== this.board; if (has) this.apply(r.board, { quiet: true, session: this.writer?.session }); toggle(r.id, true); if (has) this.around(); input.value = ''; fill(); if (!D.touch()) input.focus(); };
      const fill = () => {
        const q = F.fold(input.value.trim()), all = E.labels(this.board).filter(([, n]) => F.fold(n).includes(q)), exact = all.some(([, n]) => F.fold(n) === q), notes = ids.map((id) => this.noteOf(id));
        list.replaceChildren(...all.map(([id, name]) => { const n = notes.filter((x) => x.labels.includes(id)).length, on = n === notes.length; return h('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': on ? 'true' : n ? 'mixed' : 'false', 'data-id': id, onclick: () => { toggle(id, !on); fill(); list.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus(); } }, h('span', { class: 'nt-box' }), h('span', {}, name)); }), q && !exact ? h('button', { type: 'button', onclick: make }, pic('add'), h('span', {}, `Make “${input.value.trim()}”`)) : '', !all.length && !q ? h('p', { class: 'nt-hint' }, 'Type a name to make your first label.') : '');
      };
      input.addEventListener('input', fill);
      input.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); const q = F.fold(input.value.trim()); if (!q) { const { back } = this.popped; this.closeMenus(); back(); } else make(); });
      fill();
      this.pop(at, h('div', { class: 'nt-labels', role: 'menu', 'aria-label': 'Labels' }, input, list));
    }
    remindMenu(ids, at) {
      const now = new Date(this.now()), all = ids.map((id) => this.noteOf(id)), had = all.length === 1 ? all[0].remind : null, ahead = had && !had.done && S.fromClock(had.at) > now ? had.at : S.toClock(S.usual(now)[1]?.[1] || now);
      const shut = () => { const { back } = this.popped; this.closeMenus(); back(); }, set = (d, every) => { shut(); this.change(ids, { remind: F.remind({ at: S.toClock(d), every: every || undefined }) }); this.speak(`Reminder ${D.timeSays(d, now)}`); };
      const day = h('input', { type: 'date', value: ahead.slice(0, 10), 'aria-label': 'Day', required: true }), time = h('input', { type: 'time', value: ahead.slice(11), 'aria-label': 'Time', required: true });
      const every = h('select', { 'aria-label': 'Again' }, [['', 'Once'], ['day', 'Every day'], ['week', 'Every week'], ['month', 'Every month'], ['year', 'Every year']].map(([v, n]) => h('option', { value: v, selected: (had?.every || '') === v }, n)));
      this.pop(at, h('div', { class: 'nt-remind' }, S.usual(now).map(([name, d], i) => h('button', { type: 'button', class: 'nt-line', autofocus: i === 0, onclick: () => set(d) }, h('span', {}, name), h('i', {}, `${d.toLocaleDateString([], { weekday: 'short' })} ${D.hour(d)}`))),
        h('form', { onsubmit: (e) => { e.preventDefault(); if (F.clock(`${day.value}T${time.value.slice(0, 5)}`)) set(S.fromClock(`${day.value}T${time.value.slice(0, 5)}`), every.value); } }, h('div', { class: 'row' }, day, time), h('div', { class: 'row' }, every, h('button', { class: 'quiet edge' }, 'Set'))),
        had ? h('button', { type: 'button', class: 'nt-line', onclick: () => { shut(); this.change(ids, { remind: undefined }); } }, h('span', {}, 'Remove the reminder')) : null,
        h('p', { class: 'nt-hint' }, 'You only see it while this board is open. When it is closed, nothing can remind you.')));
    }

    // ---- questions ---------------------------------------------------------------------------------------------------------------------------------------

    dialog(name, ...kids) {
      this.closeMenus();
      const from = document.activeElement, box = h('dialog', { class: 'box nt-ask', 'aria-label': name }, kids);
      const shut = () => { if (this.box !== box) return; this.box = null; box.close(); box.remove(); if (from?.isConnected && from !== document.body) from.focus({ preventScroll: true }); else this.home(); };
      box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); shut(); } e.stopPropagation(); });
      box.addEventListener('cancel', (e) => { e.preventDefault(); e.stopPropagation(); shut(); });
      box.addEventListener('pointerdown', (e) => { if (e.target === box) { const r = box.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) shut(); } });
      this.box = box; box.shut = shut;
      this.root.append(box);
      box.showModal();
      return box;
    }
    editLabels() {
      this.root.classList.remove('places');
      const list = h('div', { class: 'nt-edits' }), input = h('input', { type: 'text', placeholder: 'New label', 'aria-label': 'New label', maxlength: 100 });
      const fill = () => list.replaceChildren(...E.labels(this.board).map(([id, name]) => {
        const f = h('input', { type: 'text', value: name, 'aria-label': `Name of ${name}`, maxlength: 100 }), n = this.board.notes.filter((x) => x.labels.includes(id)).length;
        const set = () => { const t = F.labelName(f.value); if (!t) f.value = name; else if (t !== name) { this.apply(E.renameLabel(this.board, id, t)); fill(); } };
        f.addEventListener('change', set);
        f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); set(); input.focus(); } });
        return h('div', { class: 'row' }, pic('label'), f, h('span', { class: 'nt-hint' }, n ? many(n, 'note') : ''), knob('gone', `Delete ${name}`, () => { if (this.look.label === id) this.look = S.start(); this.apply(E.dropLabel(this.board, id), { say: 'The label is deleted. The notes stay' }); fill(); if (!D.touch()) input.focus(); }));
      }));
      const add = () => { const r = E.label(this.board, input.value); if (r && r.board !== this.board) this.apply(r.board); input.value = ''; fill(); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } });
      fill();
      const quick = D.touch() && this.board.labels.size > 0;
      const box = this.dialog('Labels', h('h2', {}, 'Labels'), h('div', { class: 'row new' }, pic('add'), input), list, h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'solid', onclick: () => { add(); box.shut(); } }, 'Done')));
      if (!quick) input.focus(); else document.activeElement?.blur();
    }
    keys() {
      const row = (k, what) => h('div', {}, h('kbd', {}, key(k)), h('span', {}, what)), part = (name, ...l) => h('section', {}, h('h3', {}, name), l.map(([k, w]) => row(k, w)));
      const box = this.dialog('Keys', h('h2', {}, 'Keys'), h('div', { class: 'nt-keys' }, part('On the board', ['Any letter', 'Begin a new note'], ['Arrows', 'Go from note to note'], ['Enter', 'Open the note'], ['Space', 'Pick the note'], ['Alt+Shift+Arrows', 'Move the note'], ['Delete', 'Move it to the trash'], ['Shift+F10', 'Menu of the note'], ['/', 'Find a note'], ['Ctrl+A', 'Pick all'], ['Ctrl+Z', 'Undo']),
        part('In a note', ['Escape', 'Keep it and close'], ['Ctrl+Enter', 'Tick the item'], ['Tab', 'Indent the item'], ['Alt+Shift+Arrows', 'Move the item'], ['Ctrl+Shift+9', 'Checklist'], ['Ctrl+Shift+8', 'Bulleted list'], ['Ctrl+Shift+7', 'Numbered list'], ['Ctrl+Alt+1', 'Heading'], ['Ctrl+B', 'Bold'], ['Ctrl+I', 'Italic'], ['Ctrl+K', 'Link'], ['Ctrl+F', 'Find in the note'], ['F3', 'The next place'], ['F6', 'From the text to the buttons'])),
        h('p', { class: 'nt-hint' }, 'At the start of a line, [] and a space make a checklist, - a list, 1. a numbered one and # a heading. **Bold** and *italic* work while you type.'), h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'solid', onclick: () => box.shut() }, 'Done')));
    }
    seePic(w, m) {
      const alt = w.readonly ? null : h('input', { type: 'text', value: m.alt || '', placeholder: 'What is in the picture', 'aria-label': 'What is in the picture', maxlength: 500 });
      const keep = () => { if (alt && alt.value.trim() !== (m.alt || '')) w.set({ media: w.note.media.map((x) => (x.pic === m.pic ? F.thing({ ...x, alt: alt.value.trim() }) : x)) }); };
      const box = this.dialog('Picture', h('img', { src: this.url(m.pic), alt: m.alt || 'A picture' }), h('div', { class: 'row' }, alt || h('p', {}, m.alt || ''), h('button', { type: 'button', class: 'solid', onclick: () => { keep(); box.shut(); } }, 'Done')));
      box.classList.add('nt-look');
      alt?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); keep(); box.shut(); } });
      alt?.addEventListener('blur', keep);
    }

    // ---- telling ------------------------------------------------------------------------------------------------------------------------------------------------

    say(text, act, stay = act ? 7000 : 4500) {
      clearTimeout(this.saying);
      const t = h('div', { class: 'toast', role: 'status' }, h('span', {}, text), act ? h('button', { type: 'button', onclick: () => { end(); act[1](); } }, act[0]) : null), end = () => { clearTimeout(this.saying); if (this.still()) t.remove(); else t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130 }).onfinish = () => t.remove(); };
      this.toasts.replaceChildren(t);
      if (!this.still()) t.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 170, easing: EASE });
      this.saying = setTimeout(end, stay);
      return t;
    }
    speak(text) { this.spoken.textContent = ''; setTimeout(() => { this.spoken.textContent = text; }, 40); }

    // ---- in and out -----------------------------------------------------------------------------------------------------------------------------------------------------

    choose(accept, then) { const i = h('input', { type: 'file', multiple: true, accept, hidden: true, onchange: () => { i.remove(); if (i.files.length) then([...i.files]); }, oncancel: () => i.remove() }); this.root.append(i); i.click(); }
    choosePics(then) { this.choose('image/*', then); }
    askFiles() {
      const box = this.dialog('Bring notes in', h('h2', {}, 'Bring notes in'), h('p', {}, 'From Google Keep, choose the zip file of your takeout. If it came in several parts, choose all of them. Notes can also come from Markdown, text and HTML files.' + (D.touch() ? '' : ' You can drop them on the board as well.')), h('p', {}, 'What is on this board stays. Notes that are here already aren’t added twice.'), h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'quiet', onclick: () => box.shut() }, 'Cancel'), h('button', { type: 'button', class: 'solid', onclick: () => { box.shut(); this.choose('.zip,.json,.html,.htm,.md,.markdown,.txt,image/*', (f) => this.take(f)); } }, 'Choose files')));
    }
    /** Files that were chosen or dropped. Only pictures make one note, and everything else is read as notes. */
    async take(files) {
      if (files.every((f) => /^image\//.test(f.type))) return (this.writer || this.write_())?.addPics(files);
      if (this.reading) return this.say('It is still reading the files from before');
      if (this.writer) this.writer.close();
      let r, stop = false, says = null;
      // A takeout with many pictures takes minutes, so it says how far it is. Something else that is said in between isn't covered.
      const tell = (part) => { const s = part > 0.01 ? `Reading the notes, ${Math.floor(part * 100)} %` : 'Reading the notes'; if (says?.isConnected) says.firstChild.textContent = s; else if (!this.toasts.firstChild || !says) says = this.say(s, ['Stop', () => { stop = true; }], 36e5); };
      tell(0);
      this.reading = true;
      try { r = await C.bring(files.map((f) => ({ name: f.webkitRelativePath || f.name, blob: f, get: async () => new Uint8Array(await f.arrayBuffer()) })), tell, { most: FULL * BOARDS, stop: () => stop || this.shut }); } catch (e) { if (!this.shut) this.say(`It can’t be read. ${e.message}`, null, 12e3); return; } finally { this.reading = false; }
      if (this.shut || !r) return;
      says?.remove();
      const all = C.spread(this.board, r.board, FULL);
      if (!all.rest.length) return this.placed(all, r);
      // More than one board can have. How much it is and what can be done is said, and nothing is left out without asking.
      const fresh = { ...r.board, notes: r.board.notes.filter((n) => !E.find(this.board, n.id)) }, { part, left } = C.pictureless(fresh), few = left ? C.spread(this.board, part, FULL) : null, size = (n) => `${Math.max(1, Math.round(n / 1e6)).toLocaleString('en')} MB`, where = (x) => (x.ids.length ? (x.rest.length ? `on this board and ${many(x.rest.length, 'more', 'more')}` : 'on this board alone') : `on ${many(x.rest.length, 'other board')}`);
      const go = (from, left) => () => { box.shut(); this.placed({ ...C.spread(this.board, from, FULL), had: all.had }, { ...r, over: r.over + left }); };
      const box = this.dialog('More than one board', h('h2', {}, 'More than one board can have'),
        h('p', {}, `These notes have ${size(C.weight(fresh))}${left ? ' with their pictures' : ''}. A board can have ${size(FULL)}, because each time you write something the whole board is stored again.`),
        h('p', {}, `They can go ${where(all)}, the newest first. ${this.options.add ? 'The other boards will be beside this one.' : 'The other boards are saved as files.'}${few ? ` Without their ${many(left, 'picture')} they go ${where(few)}.` : ''}`),
        r.over ? h('p', {}, `${many(r.over, 'picture')} of the oldest notes ${r.over === 1 ? 'doesn’t' : 'don’t'} come in either way, as ${size(FULL * BOARDS)} is the most at once. ${r.over === 1 ? 'It stays' : 'They stay'} in your takeout.`) : null,
        h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'quiet', onclick: () => box.shut() }, 'Cancel'), few ? h('button', { type: 'button', class: 'quiet edge', onclick: go(part, left) }, 'Without pictures') : null, h('button', { type: 'button', class: 'solid', autofocus: true, onclick: go(fresh, 0) }, `Use ${many(all.rest.length + (all.ids.length ? 1 : 0), 'board')}`)));
    }
    /** Puts on this board what `spread` gave for it, and makes the others. */
    async placed({ board, ids, had, rest, cut }, { missed, odd, over }) {
      const n = ids.length + rest.reduce((k, b) => k + b.notes.length, 0), out = over + cut;
      const words = [n ? `${many(n, 'note')} added` : had ? 'All of these notes are here already' : 'There are no notes in it', rest.length ? (this.options.add ? `${many(rest.length, 'new board is', 'new boards are')} beside this one` : `${many(rest.length, 'board')} saved as ${rest.length === 1 ? 'a file' : 'files'}`) : '', n && had ? `${had.toLocaleString('en')} were here already` : '', out ? `${many(out, 'picture')} left out` : '', missed ? `${many(missed, 'picture')} couldn’t be found or read` : '', n && odd ? `${many(odd, 'file')} left out` : ''].filter(Boolean).join('. ');
      if (ids.length) { this.see(S.start()); this.apply(board, { moves: true, say: words }); } else this.say(words, null, 9000);
      try {
        for (const [i, b] of rest.entries()) { const name = `${this.file.name || 'Notes'} ${i + 2}.${N.ending}`, bytes = F.write(b); if (this.options.add) await this.options.add(bytes, name); else this.download(new Blob([bytes]), name); }
      } catch (e) { this.say(`Not all of the other boards could be made. ${e.message || ''} Bring the same files in again. What is on this board isn’t added twice`, null, 15e3); }
      if (rest.length) this.save(); // so the side bar of Drive goes on opening this one, which was changed last
    }
    weight(board) { return C.weight(board); }
    /** Pictures as they go into the board. What can't be read or doesn't fit is said. */
    async shrinkAll(files) {
      const out = [];
      let odd = 0, room = FULL - this.weight(this.board), full = false, large = false;
      for (const f of files.slice(0, 40)) {
        let p = null;
        if (f.size < 80e6) try { p = await C.shrink(new Uint8Array(await f.arrayBuffer()), f); } catch {}
        if (!p) { odd++; continue; }
        if (p.bytes.length > room) { full = true; break; }
        room -= p.bytes.length;
        large ||= p.bytes.length < f.size * 0.9;
        out.push({ ...p, id: F.nameOf(p.bytes) });
      }
      C.rest();
      if (full) this.say(`This board is full, as it can have ${FULL / 1e6} MB. Put more pictures on another board`);
      else if (odd) this.say(odd === 1 ? 'A file isn’t a picture that can be read' : `${odd} files aren’t pictures that can be read`);
      else if (large && !this.prefs.smaller) { this.prefer('smaller', true); this.say('Pictures are made smaller here, so the board stays quick. Keep the original in Drive if you need it', null, 9000); }
      return out;
    }
    takePics(all) { const pics = new Map(this.board.pics); for (const p of all) if (!pics.has(p.id)) pics.set(p.id, { type: p.type, bytes: p.bytes }); this.board = { ...this.board, pics }; }
    download(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    async give(kind) { try { this.download(await N.exports[kind](F.write(this.board)), `${this.file.name || 'Notes'}.${kind}`); } catch (e) { this.say(`It couldn’t be made. ${e.message}`); } }
    /** A note as a document of Docs, with its pictures. Drive puts it beside the board, and without Drive it is downloaded. */
    async toDoc(n) {
      try {
        const T = Docs.format, name = F.nameOfNote(n, 80) || 'Note', pics = new Map(), blocks = [];
        let doc = Docs.read.markdown(C.noteMarkdown({ ...n, media: [] }));
        for (const m of n.media) if (m.pic && this.board.pics.has(m.pic)) { pics.set(m.pic, this.board.pics.get(m.pic)); const w = Math.min(600, m.w); blocks.push(T.para(T.newId(), T.shape(), [T.run(T.OBJECT, T.PLAIN, T.thing({ pic: m.pic, w, h: Math.round(m.h * w / m.w), alt: m.alt }))])); }
        doc = { ...doc, blocks: [...doc.blocks, ...blocks], pics: new Map([...doc.pics, ...pics]) };
        const bytes = T.write(doc);
        if (this.options.add) { await this.options.add(bytes, `${name}.${Docs.ending}`); this.say(`“${name}” is beside this board now`); } else this.download(new Blob([bytes]), `${name}.${Docs.ending}`);
      } catch (e) { this.say(`The document couldn’t be made. ${e.message}`); }
    }
  }

  /** Shows a board. docs/PROGRAMS.md says what it gets and gives. */
  N.open = function (element, file, options = {}) {
    const app = new App(element, file, options), early = [];
    let ready = false;
    (async () => {
      let board;
      try { const [bytes] = await Promise.all([file.read(), Promise.race([Promise.all(['400', '500'].map((w) => document.fonts.load(`${w} 14px Inter`))), new Promise((r) => setTimeout(r, 1500))]).catch(() => {})]); if (app.shut) return; board = F.read(bytes); } catch (e) {
        app.root.replaceChildren(h('div', { class: 'nt-broken', role: 'alert' }, h('h2', {}, 'It can’t be opened'), h('p', {}, e.message || 'Something is wrong with this file.')));
        options.ready?.(e);
        return;
      }
      app.start(board);
      ready = true;
      for (const b of early) app.changed(b);
      if (options.focus !== false) app.home();
      options.ready?.();
    })();
    return {
      changed: (bytes) => { if (ready) app.changed(bytes); else early.push(bytes); },
      close: () => (ready ? app.close() : (app.shut = true, app.root.remove(), Promise.resolve())),
      save: () => { if (!ready) return undefined; app.writer?.settle(); return app.save(); },
      get unsaved() { return ready && !app.readonly && !!app.dirty; },
      /** The file as it is on the screen, for the draft. It isn't saved with that. */
      bytes: () => { if (!ready || app.readonly) return null; app.number(); return F.write(app.board); },
      back: () => ready && !app.shut && app.goBack(),
      editor: app,
    };
  };
  N.App = App;
})();
