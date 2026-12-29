// The cards in their columns. Every card goes to the shortest column, and only those near the window are in the page. How high a
// card is comes from the browser, a few at a time from the top, so a board of thousands opens at once.
'use strict';
(() => {
  const N = Notes, F = N.format, E = N.edit, S = N.find, D = N.draw;
  const GAP = 12, WIDE = 240, AHEAD = 1400, EASE = 'cubic-bezier(.2,.8,.2,1)';

  class Board {
    constructor(app) {
      Object.assign(this, { app, cards: new Map(), at: new Map(), heads: new Map(), high: new WeakMap(), groups: [], order: [], total: 0, words: [], focus: null });
      this.el = h('div', { class: 'nt-board', role: 'feed', 'aria-label': 'Notes' });
      this.probe = h('div', { class: 'nt-probe', 'aria-hidden': 'true' });
      this.scroller = h('div', { class: 'nt-scroll' }, this.el, this.probe);
      const { scroller } = this, on = (t, names, f, o) => app.listen(t, names, f, o);
      on(scroller, 'scroll', () => { this.waits ||= requestAnimationFrame(() => { this.waits = 0; if (!app.shut) this.scrolled(); }); }, { passive: true });
      on(scroller, 'click', (e) => this.onClick(e));
      on(scroller, 'keydown', (e) => this.onKey(e));
      on(scroller, 'focusin', (e) => { const c = e.target.closest?.('.nt-card'); if (c) this.setFocus(c.dataset.id); });
      on(scroller, 'contextmenu', (e) => { const c = e.target.closest('.nt-card'); if (c && !this.touched) { e.preventDefault(); app.noteMenu([c.dataset.id], { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }); } else if (c) e.preventDefault(); });
      on(scroller, 'pointerdown', (e) => this.onPress(e));
      // While a finger carries a card, the board doesn't scroll under it.
      on(scroller, 'touchmove', (e) => { if (this.drag || this.lifted) e.preventDefault(); }, { passive: false });
      on(scroller, 'dragstart', (e) => e.preventDefault());
      this.watch = new ResizeObserver(() => { if (scroller.clientWidth && scroller.clientWidth !== this.wide) this.show(); else if (scroller.clientHeight !== this.tall) this.scrolled(); });
      this.watch.observe(scroller);
    }
    end() { this.watch.disconnect(); cancelAnimationFrame(this.waits); clearTimeout(this.rest); clearTimeout(this.later); clearTimeout(this.calm); }

    // ---- where everything goes ----------------------------------------------------------------------------------------

    /** The columns there is room for. On a phone there are two, as wide as fits. */
    size() {
      const room = this.scroller.clientWidth, pad = room < 600 ? 10 : 24, gap = room < 600 ? 8 : GAP, w = room - 2 * pad;
      this.wide = room; this.tall = this.scroller.clientHeight; this.gap = gap;
      if (this.app.prefs.list) { this.cols = 1; this.w = Math.min(640, w); } else if (w < 2 * WIDE + gap) { this.cols = 2; this.w = Math.floor((w - gap) / 2); } else { this.w = WIDE; this.cols = Math.max(1, Math.floor((w + gap) / (WIDE + gap))); }
      const most = this.groups.reduce((n, g) => Math.max(n, g.notes.length), 1), across = Math.min(this.cols, Math.max(most, 3));
      this.left = Math.max(pad, Math.floor((room - across * (this.w + gap) + gap) / 2));
      this.el.style.setProperty('--w', `${this.w}px`); this.probe.style.setProperty('--w', `${this.w}px`);
    }
    heightOf(n) { const k = this.high.get(n); return k && k.w === this.w && k.from === (this.words.length ? D.startOf(n, this.words) : 0) ? k.h : 0; }
    /** What a card is likely to need, as long as nobody measured it. */
    guess(n) { const f = F.factsOf(n), lines = Math.min(14, n.body.length + f.text.length / (this.w / 7.4)); return 30 + (n.title ? 24 : 0) + lines * 20 + (n.media.length ? this.w * Math.min(1.25, n.media[0].h / n.media[0].w || 1) : 0) + (n.labels.length || n.remind ? 30 : 0); }
    /** Lays some cards out where nobody sees them, all in one go, and remembers how high they are. */
    measure(notes) {
      const els = notes.map((n) => { const e = D.card(n, this.app, this.words); e.removeAttribute('data-id'); return e; });
      this.probe.replaceChildren(...els);
      const all = els.map((e) => { const t = e.querySelector('.nt-text'); return [e.offsetHeight, !!t && t.scrollHeight > t.clientHeight + 2]; });
      notes.forEach((n, i) => this.high.set(n, { w: this.w, from: this.words.length ? D.startOf(n, this.words) : 0, h: all[i][0], cut: all[i][1] }));
      this.probe.replaceChildren();
    }
    /**
     * Places everything. Down to `limit` the heights are real, and below that they are guessed, which is enough for the length of
     * the scroll bar. What is above never moves when more is measured.
     */
    place(limit) {
      const at = new Map(), heads = new Map(), order = [], { w, gap, left, cols } = this;
      let y = 8, sure = true;
      for (const g of this.shownGroups()) {
        if (g.name) { heads.set(g.key, { y, name: g.name }); y += 32; }
        const ends = new Array(cols).fill(y);
        for (let i = 0; i < g.notes.length; i++) {
          const n = g.notes[i];
          let c = 0;
          for (let k = 1; k < cols; k++) if (ends[k] < ends[c] - 0.5) c = k;
          let high = this.heightOf(n);
          if (!high && ends[c] < limit) {
            const some = [];
            // Those that come after it, and not others further down when only this one was changed.
            for (let k = i; k < g.notes.length && some.length < 40 && !this.heightOf(g.notes[k]); k++) some.push(g.notes[k]);
            this.measure(some);
            high = this.heightOf(n);
          }
          if (!high) sure = false;
          at.set(n.id, { i: order.push(n.id), x: left + c * (w + gap), y: ends[c], h: high || this.guess(n), n, c, key: g.key });
          ends[c] += (high || this.guess(n)) + gap;
        }
        y = Math.max(...ends) + 14;
      }
      this.at = at; this.heads2 = heads; this.order = order; this.total = y + 30; this.sure = sure; this.limit = limit;
    }
    /** The groups as they are while something is carried. */
    shownGroups() {
      const d = this.drag;
      if (!d?.key) return this.groups;
      const ids = new Set(d.ids);
      return this.groups.map((g) => { const l = g.notes.filter((n) => !ids.has(n.id)); if (g.key === d.key) l.splice(Math.min(d.i, l.length), 0, ...d.notes); return { ...g, notes: l }; });
    }

    // ---- showing ---------------------------------------------------------------------------------------------------------------

    /** Brings the page in line with the board. With `moves`, cards go from where they were to where they are now. */
    show({ moves = false, top } = {}) {
      const { app, scroller } = this;
      if (!scroller.clientWidth) return;
      const was = this.at;
      this.words = S.terms(app.look.q);
      this.groups = S.groups(app.board, app.look, app.now());
      this.size();
      if (top !== undefined) scroller.scrollTop = top;
      this.off = this.el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      this.place(scroller.scrollTop + scroller.clientHeight + AHEAD);
      this.el.style.height = `${this.total}px`;
      if (this.focus && !this.at.has(this.focus)) { const i = Math.min(this.focusAt || 0, this.order.length - 1); this.focus = this.order[i] || null; }
      this.draw(moves && !app.still() ? was : null);
      this.soon();
    }
    scrolled() {
      if (!this.heads2) return; // nothing was shown yet, as there was no room
      const { scroller } = this, end = scroller.scrollTop + scroller.clientHeight;
      this.tall = scroller.clientHeight; this.rolled = performance.now();
      if (!this.sure && end + AHEAD / 2 > this.limit) { this.place(end + AHEAD); this.el.style.height = `${this.total}px`; }
      this.draw(null);
      this.soon();
    }
    /** The rest is measured bit by bit while nothing else is going on, and never while nobody sees it. */
    soon() {
      if (this.sure || this.rest || document.hidden) return;
      this.rest = setTimeout(() => {
        this.rest = 0;
        if (this.app.shut || this.sure) return;
        const t = performance.now();
        if (t - this.app.typed < 300) return this.soon(); // a letter comes first
        const todo = this.order.map((id) => this.at.get(id).n).filter((n) => !this.heightOf(n)), { scroller } = this;
        // While it scrolls only what comes next is measured, a few at a time, so that it is ready when it is needed.
        if (todo.length && t - this.rolled < 200 && this.at.get(todo[0].id).y > scroller.scrollTop + 4 * scroller.clientHeight) return this.soon();
        for (let i = 0; i < todo.length && performance.now() - t < 6; i += 12) this.measure(todo.slice(i, i + 12));
        if (todo.every((n) => this.heightOf(n))) { this.place(Infinity); this.el.style.height = `${this.total}px`; this.draw(null); } else this.soon();
      }, 30);
    }
    /** The cards near the window are in the page, the others aren't. `was` has the places they come from. */
    draw(was) {
      const { scroller, app } = this, from = scroller.scrollTop - this.off - 500, to = scroller.scrollTop - this.off + scroller.clientHeight + 700, want = new Set(), fresh = [];
      const near = (p) => p.y + p.h > from && p.y < to;
      for (const [id, p] of this.at) if (near(p) || (was?.has(id) && near(was.get(id))) || this.drag?.ids.includes(id) || id === this.focus) want.add(id);
      for (const [id, c] of this.cards) {
        if (want.has(id)) continue;
        this.cards.delete(id);
        if (was && !this.at.has(id) && c.near && id !== app.writer?.id) { c.el.classList.add('leaves'); setTimeout(() => c.el.remove(), 170); } else c.el.remove();
      }
      const sig = `${this.words.join(' ')}|${app.minute}|${app.labelTurn}`;
      for (const id of want) {
        const p = this.at.get(id);
        let c = this.cards.get(id);
        if (!c || c.n !== p.n || c.sig !== sig) {
          const el = D.card(p.n, app, this.words);
          if (this.high.get(p.n)?.cut) el.classList.add('cut');
          if (c) { el.style.transform = c.el.style.transform; el.style.height = `${p.h}px`; const had = c.el.contains(document.activeElement); c.el.replaceWith(el); if (had) this.regain = id; } else {
            const old = was?.get(id);
            if (old) el.style.transform = `translate(${old.x}px,${old.y}px)`;
            else if (was) el.classList.add('comes');
            fresh.push(el);
          }
          this.cards.set(id, c = { el, n: p.n, sig });
        }
        c.near = near(p);
      }
      if (fresh.length) this.el.append(...fresh);
      if (was) { this.el.classList.add('moves'); void this.el.offsetHeight; clearTimeout(this.calm); this.calm = setTimeout(() => { this.el.classList.remove('moves'); for (const c of this.cards.values()) c.el.classList.remove('comes'); }, 260); } else if (!this.drag) this.el.classList.remove('moves');
      for (const id of want) {
        const c = this.cards.get(id), p = this.at.get(id), { el } = c, t = `translate(${p.x}px,${p.y}px)`;
        if (el.style.transform !== t) el.style.transform = t;
        el.style.height = this.heightOf(p.n) ? '' : `${p.h}px`;
        el.classList.toggle('picked', app.picked.has(id));
        el.classList.toggle('held', !!this.drag?.ids.includes(id));
        el.classList.toggle('out', app.writer?.id === id);
        el.setAttribute('aria-posinset', p.i); el.setAttribute('aria-setsize', this.order.length);
        el.tabIndex = id === (this.focus || this.order[0]) ? 0 : -1;
        el.querySelector('.nt-pick')?.setAttribute('aria-pressed', String(app.picked.has(id)));
      }
      this.el.classList.toggle('picking', app.picked.size > 0);
      for (const [key, e] of this.heads) if (!this.heads2.has(key)) { e.remove(); this.heads.delete(key); }
      for (const [key, p] of this.heads2) {
        let e = this.heads.get(key);
        if (!e) { e = h('h2', {}); this.heads.set(key, e); this.el.append(e); }
        if (e.textContent !== p.name) e.textContent = p.name;
        e.style.transform = `translate(${this.left + 4}px,${p.y + 6}px)`;
      }
      clearTimeout(this.later);
      this.later = setTimeout(() => this.tidy(), 300);
      if (this.regain) { this.cards.get(this.regain)?.el.focus({ preventScroll: true }); this.regain = null; }
    }
    /** Once nothing moves, the cards stand in the page in the order they are read in. The one with the focus isn't touched. */
    tidy() {
      if (this.drag || this.app.shut) return;
      const all = this.order.map((id) => this.cards.get(id)?.el).filter(Boolean), at = document.activeElement?.closest?.('.nt-card'), i = all.indexOf(at);
      if (all.every((e, k) => !k || all[k - 1].compareDocumentPosition(e) & 4)) return;
      if (i < 0) this.el.append(...all); else { for (const e of all.slice(0, i)) at.before(e); this.el.append(...all.slice(i + 1)); }
    }
    rect(id) {
      const p = this.at.get(id), c = this.cards.get(id);
      if (!p || !c?.near) return null;
      const b = this.el.getBoundingClientRect(), s = this.scroller.getBoundingClientRect(), r = { left: b.left + p.x, top: b.top + p.y, width: this.w, height: p.h };
      return r.top > s.bottom - 10 || r.top + r.height < s.top + 10 ? null : r;
    }
    /** Scrolls only if a card isn't on the screen already. */
    reveal(id) {
      if (!this.at.has(id)) return;
      if (!this.heightOf(this.at.get(id).n)) this.place(this.at.get(id).y + this.scroller.clientHeight + AHEAD);
      const p0 = this.at.get(id), p = { y: p0.y + this.off, h: p0.h }, { scrollTop: t, clientHeight: tall } = this.scroller;
      if (p.y < t + 8) this.scroller.scrollTop = p.y - 40; else if (p.y + Math.min(p.h, tall - 60) > t + tall) this.scroller.scrollTop = p.y + Math.min(p.h, tall - 60) - tall + 16;
      this.scrolled();
    }

    // ---- the keyboard ---------------------------------------------------------------------------------------------------------------

    setFocus(id) { this.focus = id; this.focusAt = this.order.indexOf(id); for (const [k, c] of this.cards) c.el.tabIndex = k === id ? 0 : -1; }
    go(id) { if (!id || !this.at.has(id)) return; this.setFocus(id); this.reveal(id); this.draw(null); this.cards.get(id)?.el.focus({ preventScroll: true }); }
    /** The card that is next in a direction, by where the cards are and not by their order. */
    next(id, key) {
      const p = this.at.get(id), all = [...this.at.entries()].filter(([k]) => k !== id), mid = (q) => q.y + Math.min(q.h, 120) / 2;
      if (!p) return this.order[0];
      let best = null, far = Infinity;
      for (const [k, q] of all) {
        const dx = q.c - p.c, dy = q.y - p.y;
        const d = key === 'ArrowDown' ? (dy > 0 ? dy + Math.abs(dx) * 1e5 : null) : key === 'ArrowUp' ? (dy < 0 ? -dy + Math.abs(dx) * 1e5 : null) : key === 'ArrowRight' ? (dx > 0 ? dx * 1e6 + Math.abs(mid(q) - mid(p)) : null) : dx < 0 ? -dx * 1e6 + Math.abs(mid(q) - mid(p)) : null;
        if (d !== null && d < far) { far = d; best = k; }
      }
      return best;
    }
    onKey(e) {
      this.touched = false;
      const { app } = this, c = e.target.closest?.('.nt-card'), id = c?.dataset.id;
      if (!id || e.target !== c || e.ctrlKey || e.metaKey) return;
      const stop = () => { e.preventDefault(); e.stopPropagation(); }, k = e.key;
      if (/^Arrow/.test(k)) {
        stop();
        if (e.altKey && e.shiftKey) { this.step(id, k === 'ArrowRight' || k === 'ArrowDown' ? 1 : -1); return; }
        if (e.altKey) return;
        const to = this.next(id, k);
        if (to) { if (e.shiftKey) app.pick([id, to], true); this.go(to); } else if (k === 'ArrowUp') this.scroller.scrollTop = 0;
      } else if (k === 'Home' || k === 'End') { stop(); this.go(this.order[k === 'Home' ? 0 : this.order.length - 1]); }
      else if (k === 'Enter') { stop(); app.openNote(id); } else if (k === ' ') { stop(); app.pick([id]); }
      else if (k === 'Delete' || (k === 'Backspace' && !e.repeat)) { stop(); const all = app.picked.has(id) ? [...app.picked] : [id]; if (E.find(app.board, id)?.gone) app.forGood(all); else app.away(all, 'gone'); }
      else if (k === 'ContextMenu' || (k === 'F10' && e.shiftKey)) { stop(); app.noteMenu([id], c); }
    }
    canMove() { return !this.app.readonly && ['notes', 'label', 'away'].includes(this.app.look.view) && !S.narrowed(this.app.look); }
    /** One place on or back, within the pinned ones or the others. */
    step(id, d) {
      if (!this.canMove()) return this.app.speak('Notes can’t be moved here');
      const g = this.groups.find((x) => x.notes.some((n) => n.id === id)), i = g.notes.findIndex((n) => n.id === id), to = g.notes[i + d];
      if (!to) return;
      this.app.apply(E.arrange(this.app.board, [id], d > 0 ? { after: to.id } : { before: to.id }), { moves: true });
      this.go(id);
      this.app.speak(`${i + d + 1} of ${g.notes.length}`);
    }

    // ---- mouse and finger ---------------------------------------------------------------------------------------------------------------

    onClick(e) {
      const { app } = this, c = e.target.closest('.nt-card');
      if (this.quiet) { this.quiet = false; e.preventDefault(); return; } // the end of moving a card isn't a click on it
      if (!c) { if (!e.target.closest('button') && app.picked.size) app.unpick(); return; }
      const id = c.dataset.id, act = e.target.closest('[data-act]')?.dataset.act, tick = e.target.closest('[data-tick]')?.dataset.tick;
      if (act === 'pick' || (app.picked.size && !act) || e.ctrlKey || e.metaKey || e.shiftKey) {
        e.preventDefault();
        if (e.shiftKey && app.picked.size && this.lastPick && this.at.has(this.lastPick)) { const [a, z] = [this.order.indexOf(this.lastPick), this.order.indexOf(id)].sort((a, b) => a - b); app.pick(this.order.slice(a, z + 1), true); } else app.pick([id]);
        this.lastPick = id;
        return;
      }
      if (act) { if (act === 'more') app.noteMenu([id], e.target.closest('button')); else if (act === 'pin') app.pin([id]); else app.away([id], 'away'); return; }
      if (e.target.closest('a')) return; // a link opens
      if (tick && !app.readonly && !E.find(app.board, id)?.gone) { app.tick(id, tick); return; }
      if (getSelection()?.toString() && this.scroller.contains(getSelection().anchorNode)) return;
      app.openNote(id);
    }
    onPress(e) {
      this.quiet = false;
      const c = e.target.closest('.nt-card');
      this.touched = e.pointerType !== 'mouse';
      if (!c || e.button || this.drag || e.target.closest('.nt-acts, .nt-pick')) return;
      const id = c.dataset.id, at = [e.clientX, e.clientY], end = new AbortController(), o = { signal: end.signal }, touch = this.touched;
      if (e.target.closest('button') && !touch) return;
      const over = () => { end.abort(); clearTimeout(hold); this.lifted = false; };
      let aside = 0; // how far the finger has pulled the card to the side, to the archive or out of it
      const settle = (gone) => { const x = aside; aside = 0; if (!x) return; this.quiet = true; c.style.translate = c.style.opacity = ''; if (gone) this.app.away([id], 'away'); else if (!this.app.still()) c.animate([{ translate: `${x}px 0` }, { translate: '0 0' }], { duration: 180, easing: EASE }); };
      const hold = touch ? setTimeout(() => { this.lifted = true; c.classList.add('lifted'); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); }, 380) : 0;
      addEventListener('pointermove', (m) => {
        if (m.pointerId !== e.pointerId) return;
        const far = Math.hypot(m.clientX - at[0], m.clientY - at[1]);
        if (this.drag) return this.carry(m);
        if (aside) { aside = m.clientX - at[0] || 1; c.style.translate = `${aside}px 0`; c.style.opacity = String(Math.max(0.3, 1 - Math.abs(aside) / (this.w * 1.2))); return; }
        if (touch && !this.lifted) { if (far > 9) { const across = Math.abs(m.clientX - at[0]) > 1.6 * Math.abs(m.clientY - at[1]); if (across && !this.app.readonly && !this.app.picked.size && this.app.look.view !== 'gone') { clearTimeout(hold); aside = m.clientX - at[0]; } else over(); } return; }
        if (far > (touch ? 8 : 5)) { if (!this.canMove()) { if (!touch) over(); return; } c.classList.remove('lifted'); this.take(id, m, at); }
      }, o);
      addEventListener('pointerup', (m) => {
        if (m.pointerId !== e.pointerId) return;
        const { lifted } = this;
        c.classList.remove('lifted');
        over();
        if (aside) { settle(Math.abs(aside) > Math.min(110, this.w * 0.45)); return; }
        if (this.drag) { this.quiet = true; this.drop(true); } else if (lifted) { this.quiet = true; this.app.pick([id]); }
      }, o);
      addEventListener('pointercancel', () => { c.classList.remove('lifted'); over(); settle(false); if (this.drag) this.drop(false); }, o);
      addEventListener('keydown', (k) => { if (k.key === 'Escape' && this.drag) { k.preventDefault(); k.stopPropagation(); this.quiet = true; over(); this.drop(false); } }, { ...o, capture: true });
    }
    take(id, e, at) {
      const { app } = this, ids = app.picked.has(id) ? this.order.filter((k) => app.picked.has(k)) : [id], p = this.at.get(id), b = this.el.getBoundingClientRect();
      const g = this.groups.find((x) => x.key === p.key);
      this.drag = { ids, id, notes: ids.map((k) => this.at.get(k).n), dx: at[0] - b.left - p.x, dy: at[1] - b.top - p.y, key: g.key, i: g.notes.filter((n) => !ids.includes(n.id) || n.id === id).findIndex((n) => n.id === id), skip: null };
      this.first = `${this.drag.key} ${this.drag.i}`;
      this.lifting = this.cards.get(id).el.cloneNode(true);
      this.lifting.className += ' lifting'; this.lifting.style.width = `${this.w}px`;
      if (ids.length > 1) this.lifting.append(h('b', { class: 'nt-many' }, String(ids.length)));
      app.root.append(this.lifting);
      document.documentElement.classList.add('dragging');
      this.el.classList.add('moves');
      if (ids.length > 1) this.reflow();
      this.draw(null);
      this.el.classList.add('moves');
      this.carry(e);
      const roll = () => {
        if (!this.drag) return;
        const s = this.scroller.getBoundingClientRect(), y = this.drag.y, v = y < s.top + 50 ? y - s.top - 50 : y > s.bottom - 50 ? y - s.bottom + 50 : 0;
        if (v) { this.scroller.scrollTop += Math.max(-18, Math.min(18, v / 3)); this.aim(); }
        requestAnimationFrame(roll);
      };
      requestAnimationFrame(roll);
    }
    carry(e) {
      const d = this.drag, r = this.app.root.getBoundingClientRect();
      d.x = e.clientX; d.y = e.clientY;
      this.lifting.style.transform = `translate(${e.clientX - r.left - d.dx}px,${e.clientY - r.top - d.dy}px)`;
      this.aim();
    }
    /** Finds the card under the one that is carried, which then makes room. */
    aim() {
      const d = this.drag, b = this.el.getBoundingClientRect(), x = d.x - d.dx - b.left + this.w / 2, y = d.y - d.dy - b.top + Math.min(40, this.at.get(d.id).h / 2);
      let hit = null;
      for (const [id, p] of this.at) if (!d.ids.includes(id) && x > p.x - 6 && x < p.x + this.w + 6 && y > p.y - 6 && y < p.y + p.h + 6) { hit = id; break; }
      if (!hit) { d.skip = null; return; }
      if (hit === d.skip) return; // it just made room, and the pointer hasn't left it
      const p = this.at.get(hit), g = this.shownGroups().find((q) => q.key === p.key);
      if (this.app.look.view !== 'away' && p.key === 'away') return;
      const list = g.notes.filter((n) => !d.ids.includes(n.id)), i = list.findIndex((n) => n.id === hit), mine = g.notes.findIndex((n) => n.id === d.ids[0]);
      d.key = p.key; d.i = mine >= 0 && mine <= i ? i + 1 : i; d.skip = hit;
      this.reflow();
    }
    reflow() {
      const was = this.at;
      this.place(Math.max(this.limit, this.scroller.scrollTop + this.scroller.clientHeight + AHEAD));
      this.draw(this.app.still() ? null : was);
      // The pointer may be on another card now only because that one moved there.
      const d = this.drag, b = this.el.getBoundingClientRect(), x = d.x - d.dx - b.left + this.w / 2, y = d.y - d.dy - b.top + 40;
      for (const [id, p] of this.at) if (!d.ids.includes(id) && x > p.x && x < p.x + this.w && y > p.y && y < p.y + p.h) d.skip = id;
    }
    drop(keep) {
      const d = this.drag, { app, lifting } = this, from = lifting.getBoundingClientRect();
      document.documentElement.classList.remove('dragging');
      const g = this.shownGroups().find((x) => x.key === d.key), ids = new Set(d.ids), last = g.notes.findLastIndex((n) => ids.has(n.id)), after = g.notes[last + 1], before = g.notes[last - d.ids.length];
      this.drag = null;
      let board = app.board;
      if (keep && `${d.key} ${d.i}` !== this.first) {
        if (after || before) board = E.arrange(board, d.ids, after ? { before: after.id } : { after: before.id });
        if (app.look.view !== 'away' && d.key !== 'away') board = E.patch(board, d.ids, { pin: d.key === 'pin' ? 1 : undefined, away: undefined });
      }
      if (board !== app.board) { app.apply(board, { moves: true }); app.speak('Moved'); } else this.show({ moves: true });
      this.setFocus(d.id);
      const { after: then } = this;
      if (then) { this.after = null; setTimeout(then, 200); }
      const to = this.rect(d.id), el = this.cards.get(d.id)?.el, end = () => { lifting.remove(); el?.classList.remove('landing'); };
      if (!to || app.still()) return end();
      el?.classList.add('landing');
      lifting.animate([{ translate: '0 0' }, { translate: `${to.left - from.left}px ${to.top - from.top}px`, rotate: '0deg' }], { duration: 180, easing: EASE, fill: 'forwards' }).onfinish = end;
    }
  }
  N.Board = Board;
  N.EASE = EASE;
})();
