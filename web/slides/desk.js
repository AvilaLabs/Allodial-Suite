// An open deck: what is shown and selected, undo, saving, and what arrives from other computers. What it looks like is in the files after it.
'use strict';
(() => {
  const F = Slides.format, X = Slides.edit, T = Slides.themes, M = Slides.merging, D = Slides.draw, { el } = D;
  const quiet = matchMedia('(prefers-reduced-motion: reduce)');
  const SAME = ['size', 'theme', 'numbers', 'footer', 'missed', 'slides', 'layouts'], sameDeck = (a, b) => SAME.every((k) => a[k] === b[k]);

  class Desk {
    constructor(element, file, options = {}) {
      Object.assign(this, { file, options, readonly: !!file.readonly, undos: [], redos: [], urls: new Map(), hears: {}, count: 0, end: new AbortController(), me: Math.floor(Date.now() / 864e5).toString(36) + F.newId().slice(0, 6) });
      this.root = el('div', 'slides');
      this.root.tabIndex = -1;
      this.aside = el('div', 'sl-aside');
      this.aside.setAttribute('aria-hidden', 'true');
      this.root.append(this.aside);
      element.append(this.root);
      this.url = (id) => this.urlOf(id);
    }
    on(name, f) { (this.hears[name] ??= []).push(f); }
    tell(name, ...a) { for (const f of this.hears[name] || []) f(...a); }
    listen(target, names, f, o = {}) { for (const n of names.split(' ')) target.addEventListener(n, f, { signal: this.end.signal, ...o }); }
    urlOf(id) {
      if (!this.urls.has(id)) { const p = this.deck.pics.get(id); if (!p) return ''; this.urls.set(id, URL.createObjectURL(new Blob([p.bytes], { type: p.type }))); }
      return this.urls.get(id);
    }
    start(deck) {
      this.deck = deck;
      this.had = [deck]; // every version that was read or saved here, the oldest first
      this.now = deck.slides[0].id; this.picked = [this.now]; this.sel = [];
      this.listen(window, 'pagehide', () => this.save());
      this.listen(document, 'visibilitychange', () => { if (document.hidden) this.save(); });
      document.fonts?.ready.then(() => { if (!this.shut) this.tell('fonts'); });
      this.tell('changed');
    }
    get slide() { return X.slideAt(this.deck, this.now) || this.deck.slides[0]; }
    get index() { return Math.max(0, this.deck.slides.findIndex((s) => s.id === this.now)); }
    get objects() { return this.slide.objects.filter((o) => this.sel.includes(o.id)); }
    get composing() { return !!this.writer?.composing; }

    // ---- changing ---------------------------------------------------------------------------------------------------------

    /** Takes over a new deck. `how` groups what belongs to one action for undo, `now`, `picked` and `sel` say what is shown and selected after it. */
    apply(deck, { how = 'edit', now, picked, sel } = {}) {
      if (this.readonly || !deck) return;
      const from = this.place(), before = this.deck;
      if (deck !== before) {
        deck = this.grown(before, deck);
        const t = performance.now(), last = this.undos[this.undos.length - 1];
        if (how !== 'edit' && last && last.how === how && last.open && sameDeck(last.after, before) && t - last.t < 1500 && t - last.began < 8000) Object.assign(last, { after: deck, t });
        else this.undos.push({ before, after: deck, from, how, t, began: t, open: true });
        if (this.undos.length > 1000) this.undos.shift();
        this.redos = [];
        this.deck = deck;
        this.typed = true;
        this.unsaved();
      }
      if (now) this.now = now;
      if (picked) this.picked = picked; else if (now) this.picked = [now];
      if (sel) this.sel = sel; else if (now) this.sel = [];
      this.steady();
      if (this.undos.length && deck !== before) this.undos[this.undos.length - 1].to = this.place();
      this.tell('changed');
    }
    /** An action that is still going on, such as dragging. It is shown and nothing else, until `apply` or `calm`. */
    try(deck) { this.trial = deck; this.tell('trial', deck); }
    /** What an import left out has been read, so it isn't said again. This isn't an edit to take back. */
    noticed() { if (this.deck.missed) { this.deck = { ...this.deck, missed: undefined }; if (!this.readonly) { this.typed = true; this.unsaved(); } this.tell('changed'); } }
    calm() { if (this.trial) { this.trial = null; this.tell('changed'); } }
    pause() { const l = this.undos[this.undos.length - 1]; if (l) l.open = false; }
    place() { return { now: this.now, picked: this.picked, sel: this.sel }; }
    /** What is shown and selected has to be there. */
    steady() {
      const { slides } = this.deck, has = (id) => slides.some((s) => s.id === id);
      if (!has(this.now)) { const old = this.at ?? 0; this.now = slides[Math.min(old, slides.length - 1)].id; this.sel = []; this.picked = [this.now]; }
      this.at = this.index;
      this.picked = this.picked.filter(has);
      if (!this.picked.includes(this.now)) this.picked = [this.now];
      const ids = new Set(this.slide.objects.map((o) => o.id));
      if (!this.sel.every((id) => ids.has(id))) this.sel = this.sel.filter((id) => ids.has(id));
    }
    select(ids, { write } = {}) {
      if (this.writer && !(write && ids.length === 1)) this.tell('unwrite');
      this.sel = ids;
      this.tell('selection');
    }
    go(id, { picked, sel = [] } = {}) {
      if (this.writer) this.tell('unwrite');
      this.now = id; this.picked = picked || [id]; this.sel = sel;
      this.steady(); this.pause();
      this.tell('changed');
    }
    /** Only your own edits. What came from elsewhere since then stays, as taking back an edit is a merge too. */
    back(from, to) {
      if (this.readonly || this.composing) return;
      this.tell('still');
      const e = from.pop();
      if (!e) return;
      const now = this.deck, place = this.place(), plain = sameDeck(now, e.after);
      this.deck = { ...(plain ? e.before : M.decks(e.after, now, e.before)), seen: now.seen, pics: new Map([...e.before.pics, ...now.pics]) };
      to.push({ before: now, after: this.deck, from: place, to: e.from, how: 'edit', t: 0, began: 0 });
      Object.assign(this, { now: e.from.now, picked: e.from.picked, sel: this.writer && e.from.now === this.now ? this.sel : e.from.sel });
      this.steady();
      this.typed = true;
      this.unsaved();
      this.tell('changed');
    }
    undo() { this.back(this.undos, this.redos); }
    redo() { this.back(this.redos, this.undos); }

    /** Boxes that are as high as their text, and tables, get the height they need. */
    grown(before, deck) {
      if (deck.slides === before.slides && deck.theme === before.theme) return deck;
      const old = new Map(before.slides.map((s) => [s.id, s])), all = deck.theme !== before.theme;
      let some = false;
      const slides = deck.slides.map((s) => {
        const was = old.get(s.id);
        if (was === s && !all) return s;
        const mine = new Map((was?.objects || []).map((o) => [o.id, o]));
        let mended = false;
        const objects = s.objects.map((o) => {
          const p = mine.get(o.id);
          if ((!o.text && !o.table) || !o.box || (!all && p && p.text === o.text && p.table === o.table && p.a === o.a && p.box?.[2] === o.box[2] && p.box?.[3] === o.box[3])) return o;
          const next = this.heighten(deck, s, o);
          if (next !== o) mended = true;
          return next;
        });
        if (!mended) return s;
        some = true;
        return X.follow(deck, { ...s, objects });
      });
      return some ? { ...deck, slides } : deck;
    }
    heighten(deck, s, o) {
      if (o.text && T.styleOf(deck, s, o).fit !== 'grow') return o;
      const e = el('div', 'sl-o'), ctx = D.context(deck, { url: this.url });
      this.aside.replaceChildren(e);
      D.drawObject(e, deck, s, o, ctx);
      const pad = T.styleOf(deck, s, o).pad, h = F.round(o.table ? Math.max(e.firstChild.offsetHeight, 0) : e.querySelector('.sl-w').offsetHeight + pad[1] + pad[3]);
      this.aside.replaceChildren();
      if (!h || Math.abs(h - o.box[3]) < 0.75) return o;
      if (o.table && !o.table.rows.some((r) => r.a.tall) && o.box[3] > h) return o;
      const [x, y, w, was] = o.box, mid = X.spin([x + w / 2, y + h / 2], [x + w / 2, y + was / 2], o.a.turn || 0);
      return { ...o, box: [mid[0] - w / 2, mid[1] - h / 2, w, h].map(F.round) };
    }

    // ---- saving, and what others write ---------------------------------------------------------------------------------------------

    unsaved() { this.dirty = true; this.timer ||= setTimeout(() => this.save(), Math.max(800, this.file.pause || 0)); }
    /** What was changed since the last time gets a number, so that everybody can tell whether they have it. */
    number() {
      if (!this.typed) return;
      this.typed = false;
      const seen = { ...this.deck.seen, [this.me]: ++this.count }, names = Object.keys(seen).sort();
      for (const n of names.slice(0, Math.max(0, names.length - M.NAMES))) if (n !== this.me) delete seen[n];
      this.deck = { ...this.deck, seen };
      this.keep(this.deck);
    }
    keep(deck) {
      const n = M.name(deck), i = this.had.findLastIndex((d) => M.name(d) === n);
      if (i >= 0) this.had[i] = deck; else this.had.push(deck);
      if (this.had.length > 600) this.had = this.had.filter((_, i) => i === 0 || i > 300 || i % 8 === 0);
    }
    /** One after the other. What is saved is only made when it is its turn, as something from elsewhere can be merged until then. */
    save() {
      clearTimeout(this.timer); this.timer = 0;
      if (!this.dirty || this.readonly) return this.saving;
      if (this.saving) return this.next ??= this.saving.then(() => { this.next = null; return this.save(); });
      this.dirty = false;
      this.number();
      const bytes = F.write(this.deck);
      this.last = bytes;
      return this.saving = (async () => {
        try { await this.file.save(bytes); this.failed = false; } catch (e) {
          if (!this.failed) this.tell('says', `It couldn’t be saved. ${e?.message || ''}`);
          this.failed = this.dirty = true;
          if (!this.shut) this.timer ||= setTimeout(() => this.save(), 4000);
        }
        this.saving = null;
      })();
    }
    /** Another computer saved the file. What it says is merged with what is on the screen. */
    changed(bytes) {
      if (this.shut) return;
      if (this.composing || this.trial) { this.waiting = bytes; return; }
      bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (this.last && !M.order(this.last, bytes)) return;
      let other;
      try { other = this.alike(F.read(bytes)); } catch (e) { this.tell('says', `What another computer saved can’t be read. ${e.message}`); return; }
      this.number();
      const mine = this.deck, deck = this.readonly ? other : M.meet(this.had, mine, other);
      if (deck === mine) { if (M.order(F.write(mine), bytes)) this.unsaved(); return; }
      this.keep(other);
      this.deck = this.alike(deck);
      this.steady();
      if (deck !== other) { this.keep(this.deck); this.unsaved(); }
      this.tell('changed');
      this.tell('merged');
    }
    /** What came while something was still going on. */
    late() { if (this.waiting && !this.composing && !this.trial) { const b = this.waiting; this.waiting = null; this.changed(b); } }
    /** Slides and objects that are the same as the ones here become the ones here, so nothing has to be drawn again. */
    alike(other) {
      const mine = new Map(this.deck.slides.map((s) => [s.id, s])), slides = other.slides.map((s) => {
        const m = mine.get(s.id);
        if (!m || m === s) return s;
        if (F.sameSlide(m, s)) return m;
        const had = new Map(m.objects.map((o) => [o.id, o]));
        return { ...s, objects: s.objects.map((o) => { const p = had.get(o.id); return p && F.same(p, o) ? p : o; }), notes: s.notes };
      });
      return { ...other, theme: JSON.stringify(other.theme) === JSON.stringify(this.deck.theme) ? this.deck.theme : other.theme, slides };
    }
    /** If it can't be saved it stays open, as nothing else has what was changed. */
    async close() {
      this.tell('settle');
      while (this.saving || (this.dirty && !this.readonly)) {
        await this.save();
        if (this.failed) throw new Error('It couldn’t be saved. It is tried again in a moment.');
      }
      if (this.shut) return;
      this.shut = true;
      this.tell('close');
      this.end.abort();
      this.root.remove();
      for (const u of this.urls.values()) URL.revokeObjectURL(u);
    }
  }
  const prefs = { smart: true, notes: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('slides') || '{}')); } catch {}
  const prefer = (k, v) => { prefs[k] = v; try { localStorage.setItem('slides', JSON.stringify(prefs)); } catch {} };

  Slides.Desk = Desk;
  Slides.tools = { quiet, sameDeck, prefs, prefer, EASE: 'cubic-bezier(.2,.8,.2,1)' };

  Slides.open = (element, file, options = {}) => {
    const desk = new Desk(element, file, options), wait = el('p', 'sl-wait', '');
    let slow = setTimeout(() => { wait.textContent = 'Opening'; }, 400);
    desk.root.append(wait);
    desk.ready = (async () => {
      try {
        const deck = F.read(new Uint8Array(await file.read()));
        clearTimeout(slow);
        if (desk.shut) return;
        wait.remove();
        new Slides.Around(desk);
        desk.start(deck);
        if (!desk.readonly && !matchMedia('(pointer: coarse)').matches) desk.around.stage.focus();
      } catch (e) { clearTimeout(slow); desk.broken = true; wait.className = 'sl-wait bad'; wait.textContent = e.message; }
    })();
    return { editor: desk, ready: desk.ready, back: () => !!desk.around?.hand && !!desk.deck && desk.around.handBack(), menus: () => (desk.shut || desk.broken || desk.readonly || !desk.around?.b ? [] : desk.around.menus()), changed: async (bytes) => { await desk.ready; if (!desk.broken) desk.changed(bytes); }, save: () => { if (desk.deck) return desk.save(); }, get unsaved() { return !!(desk.dirty || desk.saving); }, bytes: () => { if (!desk.deck || desk.readonly) return null; desk.number(); return F.write(desk.deck); }, close: async () => { await desk.ready; return desk.close(); } };
  };
})();
