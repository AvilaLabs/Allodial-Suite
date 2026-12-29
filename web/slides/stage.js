// The slide that is worked on: selecting, moving, stretching, turning, writing in place. While something is dragged only the screen
// changes. What it comes to is one change of the deck, made at the end.
'use strict';
(() => {
  const F = Slides.format, X = Slides.edit, T = Slides.themes, D = Slides.draw, G = Slides.forms, { el, sv } = D, { Writer, clip } = Slides, E = F.edit;
  const HANDLES = [['nw', -1, -1], ['n', 0, -1], ['ne', 1, -1], ['e', 1, 0], ['se', 1, 1], ['s', 0, 1], ['sw', -1, 1], ['w', -1, 0]], NAMES = { text: 'Text', shape: 'Shape', line: 'Line', pic: 'Picture', table: 'Table', other: 'Object' };
  const ROLES = { title: 'Title', subtitle: 'Subtitle', body: 'Text', body2: 'Second text', body3: 'Third text', body4: 'Fourth text', caption: 'Caption', picture: 'Picture', picture2: 'Second picture' };
  const { quiet } = Slides.tools;
  const less = (v, a, b) => Math.max(a, Math.min(b, v));
  /** What an object is called, for people who listen and in lists. */
  const nameOf = (o) => { const words = F.wordsOf(o).trim().replace(/\s+/g, ' ').slice(0, 60); return o.a.name || o.a.alt || [ROLES[o.a.role] || (o.kind === 'shape' && G.FORMS[o.a.form]?.title) || NAMES[o.kind], words].filter(Boolean).join(', '); };

  const coarse = matchMedia('(pointer: coarse)');
  class Stage {
    constructor(desk) {
      Object.assign(this, { desk, zoom: 0, z: 1, tool: null, within: null, crop: null });
      this.area = el('div', 'sl-area'); this.page = el('div', 'sl-page'); this.face = el('div'); this.marks = el('div', 'sl-marks');
      this.area.tabIndex = 0;
      this.area.setAttribute('role', 'application'); this.area.setAttribute('aria-label', 'Slide');
      const clipped = el('div', 'sl-clip', this.face);
      this.page.append(clipped, this.marks);
      this.area.append(this.page);
      desk.stage = this;
      desk.on('changed', () => this.draw());
      desk.on('trial', () => this.draw());
      desk.on('selection', () => { if (this.crop && !desk.sel.includes(this.crop)) this.crop = null; this.mark(); });
      desk.on('fonts', () => { for (const e of this.face.querySelectorAll('.sl-o')) e.unfit = true; D.fitAll(this.face); });
      desk.on('unwrite', () => this.unwrite());
      desk.on('still', () => this.stop?.());
      desk.on('settle', () => { this.stop?.(); this.unwrite(); });
      desk.on('close', () => { this.unwrite(); this.seen?.disconnect(); });
      this.seen = new ResizeObserver(() => this.size());
      this.seen.observe(this.area);
      const on = (n, f, o) => desk.listen(this.area, n, f, o);
      on('pointerdown', (e) => this.down(e)); on('pointermove', (e) => this.hover(e)); on('dblclick', (e) => this.twice(e));
      on('contextmenu', (e) => this.context(e)); on('keydown', (e) => this.key(e));
      on('dragover', (e) => { if (!desk.readonly && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
      on('drop', (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); if (!desk.readonly) this.addPics([...e.dataTransfer.files], this.at(e)); });
      on('scroll', () => desk.tell('scrolled'), { passive: true });
      this.hand = Hand.on; this.adding = false;
      if (this.hand) this.fingers(on);
    }
    get deck() { return this.desk.trial || this.desk.deck; }
    get slide() { return X.slideAt(this.deck, this.desk.now); }

    // ---- drawing ------------------------------------------------------------------------------------------------------------

    size() {
      const { desk } = this, { deck } = desk;
      if (!deck || !this.area.clientWidth) return;
      const [W, H] = deck.size, edge = this.area.clientWidth < 620 ? 14 : 36, fit = Math.min((this.area.clientWidth - edge * 2) / W, (this.area.clientHeight - edge * 2) / H);
      this.fits = Math.max(0.1, fit);
      if (this.hand && this.writer && !this.pinned) this.zoom = this.nearer(); // the room changes when the keyboard comes
      this.z = this.zoom || this.fits;
      if (this.hand) this.area.classList.toggle('sl-whole', !this.zoom);
      this.page.style.width = `${W * this.z}px`; this.page.style.height = `${H * this.z}px`;
      this.face.style.transform = `scale(${this.z})`;
      this.mark();
      if (this.hand && this.writer && !this.pinch) this.reveal(true);
      desk.tell('sized');
    }

    // ---- fingers on a phone --------------------------------------------------------------------------------------------------

    /** Two fingers zoom to where they are, and one that wipes over a slide that is all in sight goes to the next one. */
    fingers(on) {
      const { desk, area } = this, mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2], far = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
      let from = null;
      on('touchstart', (e) => {
        const t = e.touches;
        from = null;
        if (t.length === 2 && !this.tool) {
          this.stop?.();
          if (e.cancelable) e.preventDefault();
          const [x, y] = mid(t);
          this.pinch = { d: far(t), z: this.z, at: this.at({ clientX: x, clientY: y }) };
        } else if (t.length === 1 && !this.zoom && !desk.writer && !this.crop && !this.tool && !e.target.closest('.held, .sl-hold, .sl-dot')) from = [t[0].clientX, t[0].clientY];
      }, { passive: false });
      on('touchmove', (e) => {
        const p = this.pinch, t = e.touches;
        if (!p || t.length < 2) return;
        if (e.cancelable) e.preventDefault();
        const [x, y] = mid(t), r = area.getBoundingClientRect();
        this.zoom = less(p.z * far(t) / p.d, this.fits, Math.max(4, this.fits * 6)); this.pinned = true;
        this.size();
        const q = this.page.getBoundingClientRect();
        area.scrollLeft += q.left + p.at[0] * this.z - Math.max(r.left, Math.min(r.right, x)); area.scrollTop += q.top + p.at[1] * this.z - Math.max(r.top, Math.min(r.bottom, y));
      }, { passive: false });
      const end = (e) => {
        if (this.pinch) { if (e.touches.length < 2) { this.pinch = null; if (this.z < this.fits * 1.06) { this.zoom = 0; this.pinned = false; this.size(); } } return; }
        const t = e.changedTouches[0], s = from;
        from = null;
        if (this.leaving) this.leave();
        if (!s || e.type === 'touchcancel' || this.busy) return;
        const dx = t.clientX - s[0], dy = t.clientY - s[1];
        if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
        const was = desk.now, d = dx < 0 ? 1 : -1;
        desk.tell('step', d);
        if (desk.now !== was && !quiet.matches) this.page.animate([{ transform: `translateX(${d * 48}px)`, opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
      };
      on('touchend', end); on('touchcancel', end);
    }
    /** How large the slide has to be, so that somebody who writes on it can read that. */
    nearer() {
      const o = this.desk.slide.objects.find((x) => x.id === this.writer.id), all = [...this.writer.host.querySelectorAll('.sl-p')].map((e) => parseFloat(getComputedStyle(e).fontSize)).filter(Boolean);
      if (!o) return this.zoom;
      const small = Math.min(...all, 40), room = (this.area.clientWidth - 24) / (this.boxOf(o)[2] + 10);
      return Math.max(this.fits, Math.min(4, Math.max(Math.min(room, 24 / small), 12.5 / small)));
    }
    /** Brings the cursor into sight, and with `whole` what is written in as far as it fits. */
    reveal(whole) {
      const w = this.writer, s = getSelection(), a = this.area.getBoundingClientRect();
      if (!w || !a.height) return;
      const put = (r, edge) => {
        const by = (lo, hi, from, to) => (hi - lo > to - from - 2 * edge ? lo - from - edge : hi > to - edge ? hi - to + edge : lo < from + edge ? lo - from - edge : 0);
        this.area.scrollLeft += by(r.left, r.right, a.left, a.right); this.area.scrollTop += by(r.top, r.bottom, a.top, a.bottom);
      };
      if (whole) {
        const r = w.host.closest('.sl-o').getBoundingClientRect(), mid = (lo, hi, from, to) => (hi - lo > to - from - 16 ? lo - from - 12 : (lo + hi - from - to) / 2);
        this.area.scrollLeft += mid(r.left, r.right, a.left, a.right); this.area.scrollTop += mid(r.top, r.bottom, a.top, a.bottom);
      }
      if (!s.rangeCount || !w.host.contains(s.focusNode)) return;
      const c = document.createRange(); c.setStart(s.focusNode, s.focusOffset);
      const r = c.getClientRects()[0] || (s.focusNode.nodeType === 1 ? s.focusNode : s.focusNode.parentElement).getBoundingClientRect();
      put({ left: r.left, right: Math.min(r.right, r.left + 2), top: r.top, bottom: r.bottom }, 14);
    }
    /** What was found has to be readable where the keyboard leaves little room. */
    toFound(e) {
      if (!e || this.pinned) return;
      const low = this.area.clientHeight < 200, z = low ? Math.max(this.fits, 0.7) : 0;
      if ((low || this.found) && this.zoom !== z) { this.found = low; this.zoom = z; this.size(); return; } // that comes back here
      const r = e.getBoundingClientRect(), a = this.area.getBoundingClientRect();
      if (r.left < a.left + 20 || r.right > a.right - 20 || r.top < a.top + 10 || r.bottom > a.bottom - 10) { this.area.scrollLeft += (r.left + r.right - a.left - a.right) / 2; this.area.scrollTop += (r.top + r.bottom - a.top - a.bottom) / 2; }
    }
    /** The whole slide is shown again after writing, but not under a finger that is still down. */
    leave() { this.leaving = false; if (this.writer || this.pinned) return; this.zoom = 0; this.glide(() => this.size()); }
    glide(f) {
      const a = this.page.getBoundingClientRect(); f();
      const b = this.page.getBoundingClientRect();
      if (quiet.matches || !a.width || Math.abs(a.width - b.width) < 2) return;
      this.page.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    draw() {
      const { desk } = this, { deck } = this, s = this.slide;
      if (!s) return;
      if (this.writer && (desk.now !== this.writer.slide || !s.objects.some((o) => o.id === this.writer.id))) this.unwrite();
      const key = String(deck.size);
      if (key !== this.wh) { this.wh = key; D.slide(this.face, deck, s, desk.index, { url: desk.url, edit: true }); this.size(); }
      const live = this.writer && s.objects.find((o) => o.id === this.writer.id);
      if (live) this.writer.take(live.text || live.table);
      D.slide(this.face, deck, s, desk.index, { url: desk.url, edit: !desk.readonly });
      D.fitAll(this.face);
      if (live) this.writer.showSel();
      if (this.now !== desk.now) { this.now = desk.now; this.within = null; this.crop = null; }
      this.mark();
    }
    element(id) { return this.face.querySelector(`.sl-over > .sl-o[data-id="${CSS.escape(id)}"]`); }
    boxOf(o) { return T.boxOf(this.deck, this.slide, o); }
    /** The frame around what is selected, with everything that can be held. */
    mark() {
      const { desk, z } = this, s = this.slide;
      if (!s) return;
      const list = s.objects.filter((o) => desk.sel.includes(o.id)), kids = [], place = (e, [x, y, w, h], turn) => { Object.assign(e.style, { left: `${x * z}px`, top: `${y * z}px`, width: `${w * z}px`, height: `${h * z}px`, transform: turn ? `rotate(${turn}deg)` : '' }); return e; };
      const one = list.length === 1 && list[0], busy = this.busy, writes = this.writer?.id;
      for (const e of this.face.querySelectorAll('.sl-over > .sl-o')) e.classList.toggle('held', !desk.readonly && e.dataset.id !== writes && desk.sel.includes(e.dataset.id)); // a finger moves these and scrolls on others
      if (this.crop && one) this.cropMarks(kids, one, place);
      else {
        for (const o of list) if (o.kind !== 'line') kids.push(place(el('div', `sl-frame${o.id === writes ? ' writes' : ''}${one ? '' : ' part'}`), this.boxOf(o), o.a.turn));
        if (list.length && !desk.readonly && busy !== 'move') {
          if (one?.kind === 'line') {
            if (one.a.bend) kids.push(this.dot('mid', this.bendAt(one), 'Bend'));
            X.endsOf(one).forEach((p, i) => kids.push(this.dot('end' + i, p, i ? 'End' : 'Start')));
          } else {
            const box = one ? this.boxOf(one) : X.boundsOf(this.deck, s, list), turn = one ? one.a.turn || 0 : 0, hold = place(el('div', 'sl-hold'), box, turn), room = coarse.matches ? 60 : 34, small = Math.min(box[2], box[3]) * z < room; hold.classList.toggle('tight', small);
            for (const side of ['t', 'r', 'b', 'l']) { const g = el('div', 'sl-grip ' + side); g.dataset.grip = 'move'; hold.append(g); }
            const lone = one && one.kind !== 'line' && !one.a.lock;
            for (const [name, x, y] of HANDLES) {
              if (small && x * y === 0 && ((x && box[3] * z < room) || (y && box[2] * z < room))) continue;
              const b = el('div', 'sl-dot'); b.dataset.grip = name; b.style.left = `${(x + 1) * 50}%`; b.style.top = `${(y + 1) * 50}%`; b.style.cursor = cursor(x, y, turn);
              hold.append(b);
            }
            if (lone || !one) { const r = el('div', 'sl-spin'); r.dataset.grip = 'turn'; hold.append(r); }
            if (one?.kind === 'shape' && busy !== 'size' && !(small && coarse.matches)) this.knobs(hold, one, box);
            kids.push(hold);
          }
        }
      }
      if (this.guides) kids.push(this.guides);
      if (this.rubber) kids.push(place(el('div', 'sl-rubber'), this.rubber));
      if (this.spots) for (const [x, y, on] of this.spots) { const d = el('div', 'sl-spot' + (on ? ' on' : '')); d.style.left = `${x * z}px`; d.style.top = `${y * z}px`; kids.push(d); }
      if (this.tip) { const t = el('div', 'sl-tip', this.tip.text); t.style.left = `${this.tip.at[0] * z}px`; t.style.top = `${this.tip.at[1] * z}px`; kids.push(t); }
      this.marks.replaceChildren(...kids);
    }
    dot(name, [x, y], label) { const b = el('div', 'sl-dot ' + (name === 'mid' ? 'mid' : 'end')); b.dataset.grip = name; b.style.left = `${x * this.z}px`; b.style.top = `${y * this.z}px`; b.title = label; return b; }
    bendAt(o) { const [p, q] = X.endsOf(o), k = o.a.adj?.[0] ?? 0.5, up = D.upright(o); return up ? [(p[0] + q[0]) / 2, p[1] + (q[1] - p[1]) * k] : [p[0] + (q[0] - p[0]) * k, (p[1] + q[1]) / 2]; }
    /** Small yellow dots for the numbers of a shape, such as how round its corners are. */
    knobs(hold, o, [, , w, h]) { for (const [i, k] of (KNOBS[o.a.form] || []).entries()) { const [x, y] = k.at(G.adjOf(G.FORMS[o.a.form], o.a.adj), w, h), b = el('div', 'sl-knob'); b.dataset.grip = 'knob' + i; b.style.left = `${less(o.a.flip?.includes('h') ? w - x : x, -4 * w, 5 * w) * this.z}px`; b.style.top = `${(o.a.flip?.includes('v') ? h - y : y) * this.z}px`; hold.append(b); } }
    /** Where the mouse is on the slide, in points. */
    at(e) { const r = this.page.getBoundingClientRect(); return [(e.clientX - r.left) / this.z, (e.clientY - r.top) / this.z]; }

    // ---- what is under the mouse ------------------------------------------------------------------------------------------------

    under(e) { const t = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.closest?.('.sl-over') && this.face.contains(x) && x.closest('.sl-o')); const id = t?.closest('.sl-o').dataset.id; return id ? this.desk.slide.objects.find((o) => o.id === id) : null; }
    /** What a click on an object takes: its whole group, or a part of the group that was opened with a double click. */
    unit(o) {
      const g = o.a.group || [], i = this.within ? g.indexOf(this.within) : -1;
      if (this.within && i < 0) this.within = null;
      const k = g[i + 1];
      return k ? this.desk.slide.objects.filter((p) => p.a.group?.includes(k)).map((p) => p.id) : [o.id];
    }

    // ---- the mouse -------------------------------------------------------------------------------------------------------------------

    down(e) {
      const { desk } = this;
      if (e.button || !desk.deck) return;
      const grip = e.target.closest?.('[data-grip]')?.dataset.grip, p = this.at(e), touch = e.pointerType === 'touch';
      if (this.tool) { e.preventDefault(); this.focus(); this.drawNew(e, p); return; }
      if (grip) {
        e.preventDefault();
        if (this.crop) return this.cropDrag(e, p, grip);
        if (grip === 'move') return this.move(e, p, desk.sel);
        this.unwrite();
        if (grip === 'turn') return this.turn(e, p);
        if (grip.startsWith('knob')) return this.knob(e, +grip.slice(4));
        if (grip.startsWith('end')) return this.end(e, +grip[3]);
        if (grip === 'mid') return this.middle(e);
        return this.resize(e, p, grip);
      }
      const o = this.under(e), border = o?.kind === 'table' && !desk.readonly && this.border(e, o);
      if (border) { e.preventDefault(); return this.lines(e, o, border); }
      if (this.writer && o?.id === this.writer.id) return; // the browser selects text here
      if (this.crop) { if (o?.id === this.crop) { e.preventDefault(); return this.cropDrag(e, p, 'pan'); } this.crop = null; }
      if (this.hand && touch && !(o && this.unit(o).every((id) => desk.sel.includes(id)))) { // it may become a swipe, so only letting go means it
        this.follow(e, { step: () => null, done: () => {}, tap: () => {
          this.unwrite(); this.focus();
          if (!o) { this.within = null; desk.select([]); return; }
          const ids = this.unit(o); desk.select(this.adding ? [...new Set([...desk.sel, ...ids])] : ids);
        } });
        return;
      }
      this.unwrite();
      if (!touch) e.preventDefault();
      this.focus();
      if (!o) { this.within = null; if (!this.hand && (e.target.closest?.('.sl-page') || !touch)) this.band(e, p); else desk.select([]); return; }
      const ids = this.unit(o), more = e.shiftKey || e.ctrlKey || e.metaKey || this.adding, had = ids.every((id) => desk.sel.includes(id));
      if (more) { desk.select(had ? desk.sel.filter((id) => !ids.includes(id)) : [...new Set([...desk.sel, ...ids])]); if (had) return; } else if (!had) desk.select(ids);
      const still = () => {
        if (more || desk.readonly) return;
        if (!had || desk.sel.length > ids.length) desk.select(ids);
        const text = o.kind === 'text' || o.kind === 'table';
        if (ids.length === 1 && text && (!touch || had)) this.write(o.id, { x: e.clientX, y: e.clientY });
        else if (ids.length === 1 && o.kind === 'pic' && !o.a.pic && !touch) desk.tell('picture', o.id);
        else if (touch && had && ids.length === 1) this.twice(e);
      };
      if (desk.readonly) return;
      if (touch && !had) { this.tapped = e; return; }
      this.move(e, p, desk.sel, still);
    }
    /** Follows the mouse until it is let go. `step` gives the deck as it would be, and `end` whether to keep it. */
    follow(e, { step, done, tap, busy = 'move' }) {
      const { desk } = this, start = [e.clientX, e.clientY], id = e.pointerId, far = e.pointerType === 'touch' ? 8 : 3;
      let going = false, last = e, frame = 0;
      const end = new AbortController(), on = (t, n, f) => t.addEventListener(n, f, { signal: end.signal });
      try { this.area.setPointerCapture(id); } catch {}
      const run = () => { frame = 0; const t = step(this.at(last), last); if (t) desk.try(t); else this.mark(); };
      const finish = (keep) => {
        cancelAnimationFrame(frame);
        if (keep && going && frame) run();
        end.abort();
        try { this.area.releasePointerCapture(id); } catch {}
        const deck = desk.trial;
        Object.assign(this, { stop: null, busy: null, guides: null, spots: null, tip: null, rubber: null });
        desk.trial = null;
        this.area.classList.remove('drags');
        if (keep && going) { desk.pause(); done(deck, last); desk.pause(); } else if (keep) { if (tap) tap(last); else if (e.pointerType === 'touch') this.twice(e); } else this.draw(); // a finger that hits a handle of something small means the thing
        if (keep && !going) this.mark();
        desk.late();
      };
      this.stop = () => finish(false);
      on(this.area, 'pointermove', (m) => {
        if (m.pointerId !== id) return;
        last = m;
        if (!going && Math.hypot(m.clientX - start[0], m.clientY - start[1]) < far) return;
        if (!going) { going = true; this.busy = busy; this.area.classList.add('drags'); }
        frame ||= requestAnimationFrame(run);
      });
      on(this.area, 'pointerup', (m) => { if (m.pointerId === id) { last = m; finish(true); } });
      on(this.area, 'pointercancel', (m) => { if (m.pointerId === id) finish(false); });
      on(window, 'keydown', (k) => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); finish(false); } else if (['Shift', 'Alt', 'Control', 'Meta'].includes(k.key) && going) { last = like(last, k, true); run(); } });
      on(window, 'keyup', (k) => { if (['Shift', 'Alt', 'Control', 'Meta'].includes(k.key) && going) { last = like(last, k, false); run(); } });
    }
    band(e, p) {
      const { desk } = this, add = e.shiftKey ? desk.sel : [];
      if (!add.length) desk.select([]);
      this.follow(e, { busy: 'band', step: (q) => {
        const b = X.around([p, q]);
        this.rubber = b;
        const ids = desk.slide.objects.filter((o) => { const [x, y, w, h] = X.around(X.corners(this.boxOf(o), o.a.turn)); return x < b[0] + b[2] && x + w > b[0] && y < b[1] + b[3] && y + h > b[1] && !o.a.lock; }).map((o) => o.id);
        desk.sel = [...new Set([...add, ...X.withGroup(desk.slide, ids)])];
      }, done: () => desk.select(desk.sel) });
    }
    move(e, p, ids, tap) {
      const { desk } = this, start = desk.deck, s = desk.slide, sid = s.id, all = ids.filter((id) => { const o = s.objects.find((x) => x.id === id); return o && !o.a.lock; });
      if (!all.length || desk.readonly) { if (tap) this.follow(e, { step: () => null, done: () => {}, tap }); return; }
      const list = s.objects.filter((o) => all.includes(o.id)), b = X.boundsOf(start, s, list), snaps = this.targets(all);
      this.follow(e, { tap, step: (q, m) => {
        let dx = q[0] - p[0], dy = q[1] - p[1];
        if (m.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        const free = m.ctrlKey || m.metaKey, sx = free || (m.shiftKey && !dx) ? null : snaps.move(b, dx, dy, 0), sy = free || (m.shiftKey && !dy) ? null : snaps.move(b, dx, dy, 1);
        if (sx) dx += sx.by; if (sy) dy += sy.by;
        this.show([sx, sy], [b[0] + dx, b[1] + dy, b[2], b[3]]);
        if (!m.altKey) return X.moveBy(start, sid, all, dx, dy);
        return this.copied(start, sid, all, dx, dy).deck;
      }, done: (deck, m) => { if (!deck) return; if (m.altKey) { const ids = X.slideAt(deck, sid).objects.map((o) => o.id).filter((id) => !s.objects.some((o) => o.id === id)); desk.apply(deck, { sel: ids }); } else desk.apply(deck); } });
    }
    /** Copies beside the ones that are there. The names are kept while dragging, so nothing flickers. */
    copied(deck, sid, ids, dx, dy) {
      const s = X.slideAt(deck, sid), key = ids.join(' ');
      if (this.copyKey !== key + deck.slides.length || this.copyOf !== deck) { this.copyKey = key + deck.slides.length; this.copyOf = deck; const out = X.pasteObjects({ ...deck, slides: [...deck.slides, { ...s, id: 'sl-copy', objects: [] }] }, 'sl-copy', { ...deck, slides: [{ ...s, objects: s.objects.filter((o) => ids.includes(o.id)).map((o) => { const p = X.placed(deck, s, o); return { ...p, id: F.newId() }; }) }] }); this.copies = X.slideAt(out.deck, 'sl-copy').objects; }
      const next = X.set(deck, sid, (x) => ({ ...x, objects: [...x.objects, ...this.copies] }));
      return { deck: X.moveBy(next, sid, this.copies.map((o) => o.id), dx, dy) };
    }
    resize(e, p, name) {
      const { desk } = this, start = desk.deck, s = desk.slide, sid = s.id, [, hx, hy] = HANDLES.find((h) => h[0] === name), list = desk.objects.filter((o) => !o.a.lock), one = list.length === 1 && list[0], ids = list.map((o) => o.id);
      if (!list.length) return;
      const b = one ? this.boxOf(one) : X.boundsOf(start, s, list), turn = one ? one.a.turn || 0 : 0, mid = X.middle(b), at0 = X.spin(p, mid, -turn), snaps = this.targets(ids);
      const grows = one && one.text && T.styleOf(start, s, one).fit === 'grow';
      this.follow(e, { busy: 'size', step: (q, m) => {
        const l = X.spin(q, mid, -turn), d = [l[0] - at0[0], l[1] - at0[1]], square = hx && hy && !grows && ((one?.kind === 'pic' || !one) !== m.shiftKey), center = m.altKey;
        const edges = [b[0] + (hx < 0 ? d[0] : 0), b[1] + (hy < 0 ? d[1] : 0), b[0] + b[2] + (hx > 0 ? d[0] : 0), b[1] + b[3] + (hy > 0 ? d[1] : 0)], found = [];
        if (!turn && !m.ctrlKey && !m.metaKey) for (const [i, h] of [[0, hx], [1, hy]]) if (h) { const k = h < 0 ? i : i + 2, t = snaps.edge(edges[k], i); if (t && !(square && i && found[0])) { edges[k] += t.by; found[i] = t; } }
        let w = edges[2] - edges[0], h = edges[3] - edges[1];
        if (center) { w = b[2] + (hx ? (w - b[2]) * 2 : 0); h = b[3] + (hy ? (h - b[3]) * 2 : 0); }
        w = Math.max(4, w); h = Math.max(4, h);
        if (square && b[2] && b[3]) { const k = found[1] && !found[0] ? h / b[3] : found[0] || Math.abs(w / b[2] - 1) > Math.abs(h / b[3] - 1) ? w / b[2] : h / b[3]; w = b[2] * k; h = b[3] * k; }
        // The side across from the one that is held stays where it is, also if the object is turned.
        const c = X.spin(center ? mid : [hx < 0 ? b[0] + b[2] - w / 2 : hx > 0 ? b[0] + w / 2 : mid[0], hy < 0 ? b[1] + b[3] - h / 2 : hy > 0 ? b[1] + h / 2 : mid[1]], mid, turn), box = [c[0] - w / 2, c[1] - h / 2, w, h];
        this.show(found, box);
        this.tip = { text: `${Math.round(w)} × ${Math.round(h)}`, at: X.spin([box[0] + w / 2, box[1] + h], c, turn).map((v, i) => v + (i ? 14 / this.z : 0)) };
        if (!one) return X.stretch(start, sid, ids, b, box);
        const deck = X.change(start, sid, ids, (o) => ({ ...o, box: (grows && hx ? [box[0], b[1], w, b[3]] : box).map(F.round), a: grows && !hx ? X.sided(o.a, { fit: 'shrink' }) : o.a, ...(o.table && hy ? { table: { ...o.table, rows: o.table.rows.map((r) => ({ ...r, a: F.row({ ...r.a, tall: F.round((r.a.tall || 30) * h / b[3]) }) })) } } : {}) }));
        return grows || one.table ? desk.grown(start, deck) : deck;
      }, done: (deck) => desk.apply(deck) });
    }
    turn(e) {
      const { desk } = this, start = desk.deck, s = desk.slide, list = desk.objects, ids = list.map((o) => o.id), one = list.length === 1 && list[0], mid = X.middle(one ? this.boxOf(one) : X.boundsOf(start, s, list)), was = one?.a.turn || 0;
      const at = (q) => Math.atan2(q[1] - mid[1], q[0] - mid[0]) * 180 / Math.PI, from = at(this.at(e));
      this.follow(e, { busy: 'turn', step: (q, m) => {
        let t = ((was + at(q) - from) % 360 + 360) % 360;
        if (m.shiftKey) t = Math.round(t / 15) * 15; else { const near = Math.round(t / 90) * 90; if (Math.abs(t - near) < 3) t = near; else t = Math.round(t); }
        this.tip = { text: `${t % 360 > 180 ? t % 360 - 360 : t % 360}°`, at: [q[0], q[1] - 26 / this.z] };
        return X.turnBy(start, s.id, ids, t - was, mid);
      }, done: (deck) => desk.apply(deck) });
    }
    knob(e, i) {
      const { desk } = this, start = desk.deck, [o] = desk.objects, f = G.FORMS[o.a.form], k = KNOBS[o.a.form][i], b = this.boxOf(o), mid = X.middle(b);
      this.follow(e, { busy: 'knob', step: (q) => {
        let [x, y] = X.spin(q, mid, -(o.a.turn || 0)); x -= b[0]; y -= b[1];
        if (o.a.flip?.includes('h')) x = b[2] - x; if (o.a.flip?.includes('v')) y = b[3] - y;
        return X.props(start, desk.now, [o.id], { adj: k.to(G.adjOf(f, o.a.adj), x, y, b[2], b[3]).map((v) => Math.round(v * 1e4) / 1e4) });
      }, done: (deck) => desk.apply(deck) });
    }
    /** The places a line can hold on to, near the mouse. */
    hold(q, not) {
      const near = 18 / this.z, out = [];
      let best = null;
      for (const o of this.desk.slide.objects) {
        if (o.kind === 'line' || o.id === not) continue;
        const b = this.boxOf(o), [x, y] = X.spin(q, X.middle(b), -(o.a.turn || 0));
        if (x < b[0] - near || y < b[1] - near || x > b[0] + b[2] + near || y > b[1] + b[3] + near) continue;
        X.sides(b, o.a.turn).forEach((s, i) => { const d = Math.hypot(s[0] - q[0], s[1] - q[1]); out.push([...s, 0]); if (d < near && (!best || d < best.d)) best = { d, at: s, tie: [o.id, i], n: out.length - 1 }; });
      }
      if (best) out[best.n][2] = 1;
      this.spots = out;
      return best;
    }
    end(e, i) {
      const { desk } = this, start = desk.deck, [o] = desk.objects, ends = X.endsOf(o);
      this.follow(e, { busy: 'end', step: (q, m) => {
        const t = m.ctrlKey || m.metaKey ? (this.spots = null) : this.hold(q, o.id), other = ends[1 - i];
        let p = t ? t.at : q;
        if (!t) p = m.shiftKey || !o.a.bend ? straight(other, p, m.shiftKey, 5 / this.z) : p;
        return X.change(start, desk.now, [o.id], (l) => { const n = { ...l, a: X.sided(l.a, { ['tie' + i]: t?.tie }) }; return i ? X.lineOf(n, other, p) : X.lineOf(n, p, other); });
      }, done: (deck) => desk.apply(deck) });
    }
    middle(e) {
      const { desk } = this, start = desk.deck, [o] = desk.objects, [p, q] = X.endsOf(o), i = D.upright(o) ? 1 : 0;
      this.follow(e, { busy: 'end', step: (m) => { const d = q[i] - p[i]; let k = d ? (m[i] - p[i]) / d : 0.5; if (Math.abs(k - 0.5) < 0.04) k = 0.5; return X.props(start, desk.now, [o.id], { adj: k === 0.5 ? undefined : [Math.round(less(k, -4, 5) * 1000) / 1000] }); }, done: (deck) => desk.apply(deck) });
    }

    // ---- lining up ---------------------------------------------------------------------------------------------------------------------

    /** The lines at which something catches: the slide, its middle, and the edges and middles of everything else on it. */
    targets(ids) {
      const { deck } = this.desk, s = this.desk.slide, [W, H] = deck.size, near = 6 / this.z, boxes = s.objects.filter((o) => !ids.includes(o.id) && o.kind !== 'line').map((o) => X.around(X.corners(T.boxOf(deck, s, o), o.a.turn)));
      const lines = [0, 1].map((i) => { const L = [W, H][i]; return [{ v: 0 }, { v: L / 2, middle: true }, { v: L }, ...boxes.flatMap((b) => [{ v: b[i], b }, { v: b[i] + b[i + 2] / 2, b }, { v: b[i] + b[i + 2], b }])]; });
      const edge = (v, i) => { let best = null; for (const t of lines[i]) { const by = t.v - v; if (Math.abs(by) < near && (!best || Math.abs(by) < Math.abs(best.by) - 0.01)) best = { by, v: t.v, i }; } return best; };
      /** The same space as between two others that lie in a row with it. */
      const gaps = (b, i) => {
        const j = 1 - i, row = boxes.filter((c) => c[j] < b[j] + b[j + 2] && c[j] + c[j + 2] > b[j]).sort((p, q) => p[i] - q[i]), out = [], end = (c) => c[i] + c[i + 2];
        for (let k = 0; k + 1 < row.length; k++) {
          const [p, q] = [row[k], row[k + 1]], g = q[i] - end(p);
          if (g < 1) continue;
          out.push({ to: end(q) + g, spans: [[end(p), q[i]], [end(q), end(q) + g]] }, { to: p[i] - g - b[i + 2], spans: [[p[i] - g, p[i]], [end(p), q[i]]] });
          const h = (g - b[i + 2]) / 2;
          if (h > 1) out.push({ to: end(p) + h, spans: [[end(p), end(p) + h], [q[i] - h, q[i]]] });
        }
        return out;
      };
      return { edge, lines, move: (b, dx, dy, i) => {
        const at = [b[0] + dx, b[1] + dy, b[2], b[3]];
        let best = null;
        for (const k of [0.5, 0, 1]) { const t = edge(at[i] + b[i + 2] * k, i); if (t && (!best || Math.abs(t.by) < Math.abs(best.by) - 0.01)) best = t; }
        for (const g of gaps(at, i)) { const by = g.to - at[i]; if (Math.abs(by) < near && (!best || Math.abs(by) < Math.abs(best.by) - 0.5)) best = { by, i, spans: g.spans }; }
        return best;
      } };
    }
    /** Draws the lines at which it caught, through everything that lies on them. */
    show(found, box) {
      const { deck } = this.desk, s = this.desk.slide, z = this.z, svg = sv('svg', { class: 'sl-guides', width: 1, height: 1 }), at = (x, y) => `${Math.round(x * z) + 0.5} ${Math.round(y * z) + 0.5}`;
      for (const t of found) {
        if (!t) continue;
        const { i } = t, j = 1 - i;
        if (t.spans) { const y = box[j] + box[j + 2] / 2; for (const [p, q] of t.spans) { const pt = (v, d) => (i ? at(y + d, v) : at(v, y + d)); svg.append(sv('path', { d: `M${pt(p, 0)}L${pt(q, 0)}M${pt(p, -4 / z)}L${pt(p, 4 / z)}M${pt(q, -4 / z)}L${pt(q, 4 / z)}` })); } continue; }
        const all = [box, ...s.objects.filter((o) => !this.desk.sel.includes(o.id) && o.kind !== 'line').map((o) => X.around(X.corners(T.boxOf(deck, s, o), o.a.turn))).filter((b) => [0, 0.5, 1].some((k) => Math.abs(b[i] + b[i + 2] * k - t.v) < 0.02))], whole = all.length === 1;
        const from = whole ? 0 : Math.min(...all.map((b) => b[j])), to = whole ? deck.size[j] : Math.max(...all.map((b) => b[j] + b[j + 2]));
        svg.append(sv('path', { d: i ? `M${at(from, t.v)}L${at(to, t.v)}` : `M${at(t.v, from)}L${at(t.v, to)}` }));
      }
      this.guides = svg.firstChild ? svg : null;
    }

    // ---- something new --------------------------------------------------------------------------------------------------------------------

    /** Takes up a tool, such as { kind: 'shape', form: 'ellipse' }. The next drag draws it, and a click puts one of the usual size. */
    take(tool) { this.unwrite(); this.tool = tool; this.area.classList.toggle('draws', !!tool); if (tool) { this.desk.select([]); this.focus(); this.desk.tell('spoken', 'Drag on the slide to draw it. Press Enter to put it in the middle.'); } this.desk.tell('tool'); }
    usual({ kind, form }) { return kind === 'text' ? [260, 30] : kind === 'line' ? [200, 0] : ['rightArrow', 'leftArrow', 'leftRightArrow', 'chevron', 'homePlate', 'wedgeRectCallout', 'wedgeRoundRectCallout', 'wedgeEllipseCallout', 'parallelogram', 'roundRect', 'rect', 'cloud'].includes(form) ? [180, 110] : form === 'leftBrace' || form === 'rightBrace' ? [30, 140] : [130, 130]; }
    make({ kind, form, a = {} }, box) {
      const id = F.newId();
      if (kind === 'text') return F.object({ id, kind, box, a: {}, text: F.text('') });
      if (kind === 'shape') return F.object({ id, kind, box, a: { form, ...(G.FORMS[form].open ? { stroke: 'ink', thick: 2 } : { fill: 'a1' }), ...a }, text: F.text('') });
      return F.object({ id, kind, box, a: { stroke: 'ink', thick: 2, ...a } });
    }
    drawNew(e, p) {
      const { desk, tool } = this, { deck } = desk, snaps = this.targets([]), id0 = this.make(tool, [0, 0, 1, 1]), first = tool.kind === 'line' && !e.ctrlKey && this.hold(p), from = first ? first.at : [0, 1].map((i) => p[i] + (snaps.edge(p[i], i)?.by || 0));
      this.spots = null;
      const put = (o) => X.add(deck, desk.now, o);
      this.follow(e, { busy: 'draw', step: (q, m) => {
        if (tool.kind === 'line') {
          const t = m.ctrlKey ? (this.spots = null) : this.hold(q), to = t ? t.at : straight(from, q, m.shiftKey, 5 / this.z);
          return X.set(put(X.lineOf({ ...id0, a: X.sided(id0.a, { tie0: first?.tie, tie1: t?.tie }) }, from, to)), desk.now, (s) => X.follow(deck, s));
        }
        const found = m.ctrlKey ? [] : [0, 1].map((i) => snaps.edge(q[i], i)), r = q.map((v, i) => v + (found[i]?.by || 0));
        if (m.shiftKey) { const d = Math.max(Math.abs(r[0] - from[0]), Math.abs(r[1] - from[1])); r[0] = from[0] + Math.sign(r[0] - from[0] || 1) * d; r[1] = from[1] + Math.sign(r[1] - from[1] || 1) * d; }
        const box = X.around(m.altKey ? [r, [2 * from[0] - r[0], 2 * from[1] - r[1]]] : [from, r]).map(F.round);
        this.show(found, box);
        this.tip = { text: `${Math.round(box[2])} × ${Math.round(box[3])}`, at: [box[0] + box[2] / 2, box[1] + box[3] + 14 / this.z] };
        return put({ ...id0, box: [box[0], box[1], Math.max(4, box[2]), Math.max(4, box[3])] });
      }, done: (next) => { this.take(null); if (!next) return; desk.apply(next, { sel: [id0.id] }); if (tool.kind === 'text') this.write(id0.id); },
      tap: () => { const [w, h] = this.usual(tool); this.take(null); this.place(tool, tool.kind === 'text' ? [p[0], p[1] - 14] : [p[0] - w / 2, p[1] - h / 2]); } });
    }
    /** Puts one of the usual size somewhere, by default in the middle. */
    place(tool, at) {
      this.unwrite();
      const { desk } = this, { deck } = desk, [w, h] = this.usual(tool), [W, H] = deck.size, by = this.hand ? 24 * desk.slide.objects.filter((x) => x.box && !x.a.role && Math.abs(x.box[0] - x.box[1] - (W - w - H + h) / 2) < 1).length : 0, o = this.make(tool, [...(at || [(W - w) / 2 + by, (H - h) / 2 + by]).map((v, i) => F.round(less(v, 0, [W, H][i] - [w, h][i]))), w, h]);
      if (tool.kind === 'text') o.box[2] = Math.min(w, W - o.box[0]);
      desk.apply(X.add(deck, desk.now, o), { sel: [o.id] });
      if (tool.kind === 'text') this.write(o.id); else this.focus();
      return o.id;
    }
    /** Pictures that were picked, dropped or pasted. The first one goes into an empty place for a picture, if there is one. */
    async addPics(files, at) {
      const { desk } = this, sid = desk.now;
      let on = desk.objects.length === 1 && desk.objects[0].kind === 'pic' ? desk.objects[0].id : null;
      for (const f of files) {
        let p;
        if (!/^image\//.test(f.type) && !/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(f.name || '')) { desk.tell('says', `${f.name || 'This file'} isn’t a picture.`); continue; }
        try { p = await clip.picture(f); } catch (e) { desk.tell('says', e.message); continue; }
        if (desk.shut || !X.slideAt(desk.deck, sid)) return;
        this.putPic(sid, p, at, on, f.name);
        on = null;
      }
    }
    putPic(sid, p, at, on, name = '') {
      const { desk } = this, id = F.newId(), s = X.slideAt(desk.deck, sid), deck = { ...desk.deck, pics: new Map(desk.deck.pics).set(id, { type: p.type, bytes: p.bytes }) }, [W, H] = deck.size;
      const free = s.objects.find((o) => o.id === on) || (!at && s.objects.find((o) => o.kind === 'pic' && X.isEmpty(o)));
      if (free) {
        const b = T.boxOf(deck, s, free), r = p.w / p.h, q = b[2] / b[3], cut = r > q ? [0, (1 - q / r) / 2, 0, (1 - q / r) / 2] : [(1 - r / q) / 2, 0, (1 - r / q) / 2, 0];
        desk.apply(X.props(deck, sid, [free.id], { pic: id, crop: cut.some((v) => v > 0.001) ? cut.map((v) => Math.round(v * 1e4) / 1e4) : undefined, alt: undefined }), sid === desk.now ? { sel: [free.id] } : {});
        return;
      }
      const k = Math.min(1, W * 0.6 / p.w, H * 0.7 / p.h), w = p.w * k, h = p.h * k, [cx, cy] = at || [W / 2, H / 2], o = F.object({ id: F.newId(), kind: 'pic', box: [less(cx - w / 2, 0, W - w), less(cy - h / 2, 0, H - h), w, h].map(F.round), a: { pic: id } });
      desk.apply(X.add(deck, sid, o), sid === desk.now ? { sel: [o.id] } : {});
    }
    addTable(rows, cols) {
      const { desk } = this, [W, H] = desk.deck.size, w = Math.min(W * 0.8, cols * 150), h = rows * 34, roles = T.layoutOf(desk.deck, desk.slide).roles, free = desk.slide.objects.find((o) => o.a.role === 'body' && X.isEmpty(o)), b = roles.body?.box, box = b && free ? [b[0], b[1], b[2], h] : [(W - w) / 2, Math.max(20, (H - h) / 2), w, h];
      const o = F.object({ id: F.newId(), kind: 'table', box: box.map(F.round), a: {}, table: X.newTable(rows, cols) });
      desk.apply(X.add(free ? X.remove(desk.deck, desk.now, [free.id]) : desk.deck, desk.now, o), { sel: [o.id] });
      this.write(o.id);
    }

    // ---- the lines of a table ------------------------------------------------------------------------------------------------------------------

    /** The line between two columns or rows that the mouse is on. */
    border(e, o) {
      if (o.a.turn) return null;
      const near = e.pointerType === 'touch' ? 0 : 4, t = this.element(o.id)?.querySelector('table'), hit = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.localName === 'td' && t?.contains(x));
      if (!hit) return null;
      const r = hit.getBoundingClientRect(), [row, c] = hit.cell, wide = hit.colSpan, tall = hit.rowSpan;
      if (r.right - e.clientX < near) return { col: c + wide - 1 };
      if (e.clientX - r.left < near && c) return { col: c - 1 };
      if (r.bottom - e.clientY < near) return { row: row + tall - 1 };
      if (e.clientY - r.top < near && row) return { row: row - 1 };
      return null;
    }
    lines(e, o, { col, row }) {
      const { desk } = this, start = desk.deck, t = o.table, b = this.boxOf(o), p = this.at(e), sum = t.cols.reduce((n, c) => n + c.w, 0), wide = t.cols.map((c) => c.w / sum * b[2]), tall = [...this.element(o.id).querySelectorAll('tr')].map((r) => r.offsetHeight);
      this.follow(e, { busy: 'size', step: (q) => {
        const d = [q[0] - p[0], q[1] - p[1]];
        return desk.grown(start, X.change(start, desk.now, [o.id], (x) => {
          if (row !== undefined) return { ...x, table: { ...t, rows: t.rows.map((r, i) => (i === row ? { ...r, a: F.row({ ...r.a, tall: F.round(Math.max(16, tall[i] + d[1])) }) } : r)) } };
          const last = col === t.cols.length - 1, by = less(d[0], 24 - wide[col], last ? 1e4 : wide[col + 1] - 24), w = wide.map((v, i) => (i === col ? v + by : i === col + 1 ? v - by : v));
          return { ...x, box: [b[0], b[1], last ? b[2] + by : b[2], b[3]].map(F.round), table: { ...t, cols: t.cols.map((c, i) => ({ ...c, w: F.round(w[i]) })) } };
        }));
      }, done: (deck) => desk.apply(deck) });
    }
    hover(e) {
      if (this.busy || this.tool || e.pointerType === 'touch') return;
      const o = e.target.closest?.('td') && this.under(e), b = o && !this.desk.readonly && this.border(e, o), c = b ? (b.col !== undefined ? 'col-resize' : 'row-resize') : '';
      if (this.area.style.cursor !== c) { this.area.style.cursor = c; this.area.classList.toggle('lines', !!c); }
    }

    // ---- writing ----------------------------------------------------------------------------------------------------------------------------------

    /** Starts writing in an object. Without a place the cursor goes to the end, or everything is selected. */
    write(id, { x, y, all, type } = {}) {
      const { desk } = this;
      if (desk.readonly) return;
      const o = desk.slide.objects.find((q) => q.id === id), e = this.element(id);
      if (!o || !(o.text || o.table) || !e) return;
      if (this.writer?.id === id) { this.writer.focus(); return; }
      this.unwrite();
      desk.select([id]);
      desk.pause();
      const host = o.table ? e : e.querySelector('.sl-w');
      if (!host) return;
      e.classList.add('writes');
      const w = this.writer = desk.writer = new Writer(host, {
        text: o.text, table: o.table, label: nameOf(o),
        changed: (v, how) => desk.apply(X.change(desk.deck, desk.now, [id], (q) => ({ ...q, ...(o.table ? { table: v } : { text: v }) })), { how: how === 'edit' ? 'edit' : `${how} ${id}` }),
        redraw: () => { const f = this.element(id); if (f) { f.o = null; for (const h of f.querySelectorAll('.sl-w, td')) h.styleKey = ''; } this.draw(); },
        moved: () => { desk.tell('selection'); if (this.hand && !this.pinch) this.reveal(); }, pause: () => desk.pause(), undo: () => desk.undo(), redo: () => desk.redo(),
        style: (p) => { const s = X.slideAt(desk.deck, desk.now), q = s.objects.find((v) => v.id === id); return q ? this.styleAt(s, q, p) : {}; },
        files: (data) => { const f = [...data.files].filter((v) => v.type.startsWith('image/')); if (f.length) { this.unwrite(); desk.select([]); this.addPics(f); } },
        key: (k, name, mod) => this.whileWriting(k, name, mod),
      });
      Object.assign(w, { id, slide: desk.now });
      desk.listen(host, 'compositionend', () => setTimeout(() => desk.late()));
      if (all) { w.focus(); w.selectAll(); } else w.at(x, y);
      if (type) w.type(type);
      if (this.hand) { this.pinned = false; this.glide(() => { this.size(); this.reveal(true); }); }
      this.mark();
      desk.tell('selection');
    }
    styleAt(s, o, p) { if (!o.table) return T.styleOf(this.desk.deck, s, o); const at = E.placeOf(X.asDoc([o.table, X.END]), p?.id); return D.cellStyle(this.desk.deck, s, o, at?.r || 0, at?.c || 0); }
    whileWriting(e, k, mod) {
      const { desk } = this;
      if (k === 'Escape') { this.unwrite(true); this.focus(); return true; }
      if (mod && k === 'z' && !e.altKey) { if (e.shiftKey) desk.redo(); else desk.undo(); return true; }
      if (mod && k === 'y') { desk.redo(); return true; }
      if (mod && k === 'Enter') { const o = desk.objects[0], next = o?.a.role && desk.slide.objects.filter((q) => q.a.role && q.text)[desk.slide.objects.filter((q) => q.a.role && q.text).indexOf(o) + 1]; if (next) this.write(next.id); else desk.tell('new'); return true; }
      return desk.keys?.(e, k, mod, true) || false;
    }
    /** Ends writing. A text box in which nothing was written goes away again. */
    unwrite(keep) {
      const w = this.writer;
      if (!w) return;
      this.writer = null;
      w.close();
      this.desk.writer = null;
      const { desk } = this, e = this.element(w.id), s = X.slideAt(desk.deck, w.slide), o = s?.objects.find((q) => q.id === w.id);
      e?.classList.remove('writes');
      if (this.hand) { this.leaving = true; setTimeout(() => { if (this.leaving && !this.desk.shut) this.leave(); }, 260); }
      if (getSelection().rangeCount) getSelection().removeAllRanges();
      desk.pause();
      if (o?.kind === 'text' && !o.a.role && !F.wordsOf(o) && !o.a.fill && !o.a.stroke && !desk.readonly) desk.apply(X.remove(desk.deck, w.slide, [w.id]), { sel: [] });
      else { this.mark(); if (keep) desk.tell('selection'); }
      desk.late();
    }
    twice(e) {
      const { desk } = this, o = this.under(e);
      if (!o || desk.readonly || this.writer?.id === o.id) return;
      if (o.a.group && !this.unit(o).every((id) => id === o.id)) { const g = o.a.group, i = this.within ? g.indexOf(this.within) : -1; this.within = g[i + 1]; const ids = this.unit(o); desk.select(ids); return; }
      desk.select([o.id]);
      if (o.text || o.table) this.write(o.id, { x: e.clientX, y: e.clientY }); else if (o.kind === 'pic') { if (o.a.pic) this.cropOn(o.id); else desk.tell('picture', o.id); }
    }

    // ---- cropping -------------------------------------------------------------------------------------------------------------------------------------

    cropOn(id) { this.unwrite(); this.crop = id; this.desk.select([id]); this.focus(); this.mark(); this.desk.tell('spoken', 'Drag the edges to crop. Press Enter when you are done.'); }
    cropOff() { if (this.crop) { this.crop = null; this.mark(); this.desk.tell('selection'); } }
    /** How the picture lies behind its frame: the frame, and the whole picture, in the picture's own directions. */
    cropOf(o) { const [t, r, b, l] = o.a.crop || [0, 0, 0, 0], f = o.a.flip || '', h = f.includes('h'), v = f.includes('v'), box = this.boxOf(o), [x, y, w, k] = box, T0 = v ? b : t, L0 = h ? r : l, W = w / (1 - l - r), H = k / (1 - t - b); return { box, full: [x - L0 * W, y - T0 * H, W, H], h, v }; }
    cropMarks(kids, o, place) {
      const { full, box, h, v } = this.cropOf(o), turn = o.a.turn || 0, mid = X.middle(box), url = this.desk.urlOf(o.a.pic);
      const c = X.spin(X.middle(full), mid, turn), ghost = place(el('div', 'sl-ghost'), [c[0] - full[2] / 2, c[1] - full[3] / 2, full[2], full[3]], turn), img = el('img');
      img.src = url; img.alt = ''; img.draggable = false; if (h || v) img.style.transform = `scale(${h ? -1 : 1}, ${v ? -1 : 1})`;
      ghost.append(img);
      const hold = place(el('div', 'sl-hold crops'), box, turn);
      for (const [name, x, y] of HANDLES) { const b = el('div', 'sl-cut ' + name); b.dataset.grip = name; b.style.left = `${(x + 1) * 50}%`; b.style.top = `${(y + 1) * 50}%`; b.style.cursor = cursor(x, y, turn); hold.append(b); }
      kids.push(ghost, hold);
    }
    cropDrag(e, p, grip) {
      const { desk } = this, start = desk.deck, o = desk.slide.objects.find((q) => q.id === this.crop), { box: b, full: f, h, v } = this.cropOf(o), turn = o.a.turn || 0, mid = X.middle(b), p0 = X.spin(p, mid, -turn), [, hx, hy] = HANDLES.find((q) => q[0] === grip) || [0, 0, 0];
      this.follow(e, { busy: 'crop', step: (q) => {
        const l = X.spin(q, mid, -turn), d = [l[0] - p0[0], l[1] - p0[1]];
        let [x0, y0, x1, y1] = [b[0], b[1], b[0] + b[2], b[1] + b[3]], [fx, fy, fw, fh] = f;
        if (grip === 'pan') { fx = less(fx + d[0], x1 - fw, x0); fy = less(fy + d[1], y1 - fh, y0); } else {
          if (hx < 0) x0 = less(x0 + d[0], fx, x1 - 8); if (hx > 0) x1 = less(x1 + d[0], x0 + 8, fx + fw);
          if (hy < 0) y0 = less(y0 + d[1], fy, y1 - 8); if (hy > 0) y1 = less(y1 + d[1], y0 + 8, fy + fh);
        }
        const l0 = (x0 - fx) / fw, r0 = (fx + fw - x1) / fw, t0 = (y0 - fy) / fh, b0 = (fy + fh - y1) / fh, crop = [v ? b0 : t0, h ? l0 : r0, v ? t0 : b0, h ? r0 : l0].map((n) => Math.max(0, Math.round(n * 1e5) / 1e5)), w = x1 - x0, k = y1 - y0, c = X.spin([(x0 + x1) / 2, (y0 + y1) / 2], mid, turn);
        return X.change(start, desk.now, [o.id], (x) => ({ ...x, box: grip === 'pan' ? x.box : [c[0] - w / 2, c[1] - k / 2, w, k].map(F.round), a: X.sided(x.a, { crop: crop.some((n) => n > 0) ? crop : undefined }) }));
      }, done: (deck) => desk.apply(deck) });
    }

    // ---- keys ----------------------------------------------------------------------------------------------------------------------------------------------

    focus() { if (document.activeElement !== this.area) this.area.focus({ preventScroll: true }); }
    context(e) {
      const { desk } = this;
      if (this.writer && this.writer.host.contains(e.target)) return; // the browser's own menu has the spelling
      e.preventDefault();
      if (this.busy) return;
      this.stop?.();
      const o = this.under(e);
      if (o) { const ids = this.unit(o); if (!ids.every((id) => desk.sel.includes(id))) desk.select(ids); } else desk.select([]);
      desk.tell('menu', { left: e.clientX, right: e.clientX, top: e.clientY - 6, bottom: e.clientY - 6 }, this.at(e));
    }
    key(e) {
      if (e.target !== this.area || e.isComposing) return;
      const { desk } = this, mod = Writer.MAC ? e.metaKey : e.ctrlKey, k = e.key, s = desk.slide, ids = desk.sel, stop = () => { e.preventDefault(); e.stopPropagation(); };
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
      if (k === 'Escape') { if (this.tool) { stop(); this.take(null); } else if (this.crop) { stop(); this.cropOff(); } else if (ids.length) { stop(); if (this.within) { const g = this.within; this.within = null; desk.select(s.objects.filter((o) => o.a.group?.includes(g)).map((o) => o.id)); } else desk.select([]); } return; }
      if (k === 'Enter' && this.tool) { stop(); const t = this.tool; this.take(null); this.place(t); return; }
      if (k === 'Enter' && this.crop) { stop(); this.cropOff(); return; }
      if (k === 'Tab' && !mod && !e.altKey && s.objects.length) { // through the objects, and after the last one on to what comes next in the window
        const units = X.pieces(s, s.objects.map((o) => o.id)).map((u) => u.map((o) => o.id)), i = units.findIndex((u) => u.some((id) => ids.includes(id))), to = i < 0 ? (e.shiftKey ? units.length - 1 : 0) : i + (e.shiftKey ? -1 : 1);
        if (units[to]) { stop(); desk.select(units[to]); desk.tell('spoken', units[to].length > 1 ? `Group of ${units[to].length}` : nameOf(s.objects.find((o) => o.id === units[to][0]))); } else desk.select([]);
        return;
      }
      if (arrow && !mod) {
        if (!ids.length || desk.readonly) { if (!e.shiftKey && !e.altKey && !this.zoom) { stop(); desk.tell('step', arrow[0] + arrow[1]); } return; }
        stop();
        if (e.altKey) { if (arrow[0]) desk.apply(X.turnBy(desk.deck, s.id, ids, arrow[0] * (e.shiftKey ? 1 : 15)), { how: 'turn ' + ids }); return; }
        const n = e.shiftKey ? 10 : 1, free = ids.filter((id) => !s.objects.find((o) => o.id === id)?.a.lock);
        desk.apply(X.moveBy(desk.deck, s.id, free, arrow[0] * n, arrow[1] * n), { how: 'nudge ' + ids });
        return;
      }
      if (desk.readonly) return;
      if ((k === 'Delete' || k === 'Backspace') && ids.length) { stop(); desk.apply(this.removed(ids), { sel: [] }); return; }
      const one = ids.length === 1 && s.objects.find((o) => o.id === ids[0]);
      if ((k === 'Enter' || k === 'F2') && !mod && one) { stop(); if (one.text || one.table) this.write(one.id, { all: k === 'Enter' && F.wordsOf(one).length > 0 && !one.table }); else if (one.kind === 'pic') { if (one.a.pic) this.cropOn(one.id); else desk.tell('picture', one.id); } return; }
      if (k.length === 1 && !mod && !e.altKey && !e.ctrlKey && !e.metaKey && one?.text && k !== ' ') { stop(); this.write(one.id, { all: true, type: k }); }
    }
    /** A place for text or a picture that has something in it is emptied first, and only then goes away. */
    removed(ids) {
      const { desk } = this, s = desk.slide, full = desk.objects.filter((o) => o.a.role && !X.isEmpty(o)), { roles } = T.layoutOf(desk.deck, s);
      let deck = X.remove(desk.deck, s.id, ids);
      if (full.length) deck = X.set(deck, s.id, (x) => { const back = X.holders(deck, s.layout, new Set(x.objects.map((o) => o.id))).filter((o) => full.some((f) => f.a.role === o.a.role && roles[f.a.role])); return { ...x, objects: [...back, ...x.objects] }; });
      return deck;
    }
  }
  const like = (e, k, down) => ({ clientX: e.clientX, clientY: e.clientY, shiftKey: k.key === 'Shift' ? down : e.shiftKey, altKey: k.key === 'Alt' ? down : e.altKey, ctrlKey: k.key === 'Control' ? down : e.ctrlKey, metaKey: k.key === 'Meta' ? down : e.metaKey });
  const cursor = (x, y, turn) => ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round((Math.atan2(y, x) * 180 / Math.PI + turn) / 45) % 4) + 4) % 4];
  /** The other end of a line: level or upright if it is nearly so, and with Shift in steps of 45 degrees. */
  function straight(p, q, hard, near) {
    const dx = q[0] - p[0], dy = q[1] - p[1];
    if (hard) { const r = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, d = Math.abs(Math.cos(r)) > 0.9 ? Math.abs(dx) : Math.abs(Math.sin(r)) > 0.9 ? Math.abs(dy) : Math.hypot(dx, dy); return [p[0] + Math.cos(r) * d, p[1] + Math.sin(r) * d]; }
    return Math.abs(dy) < near ? [q[0], p[1]] : Math.abs(dx) < near ? [p[0], q[1]] : q;
  }
  // Where the dots for the numbers of a shape are, and what dragging one to another place makes of the numbers.
  const side = (w, h) => Math.min(w, h), across = { at: ([a], w, h) => [Math.min(a, 0.5) * side(w, h), 0], to: (l, x, y, w, h) => [less(x / side(w, h), 0, 0.5), ...l.slice(1)] }, wide = (max) => ({ at: ([a], w, h) => [Math.min(a * side(w, h), w), 0], to: (l, x, y, w, h) => [less(x / side(w, h), 0, max(w, h)), ...l.slice(1)] });
  const tail = { at: ([x, y], w, h) => [w / 2 + x * w, h / 2 + y * h], to: (l, x, y, w, h) => [x / w - 0.5, y / h - 0.5, ...l.slice(2)] };
  const point = { at: ([, b], w, h) => [w - b * side(w, h), 0], to: ([a], x, y, w, h) => [a, less((w - x) / side(w, h), 0, w / side(w, h))] }, shaft = { at: ([a, b], w, h) => [(w - b * side(w, h)) / 2, h * (1 - a) / 2], to: ([, b], x, y, w, h) => [less(1 - 2 * y / h, 0, 1), b] };
  const flat = (k, f) => ({ at: (l, w, h) => { const [x, y] = k.at(l, f === 'up' || f === 'down' ? h : w, f === 'up' || f === 'down' ? w : h); return f === 'left' ? [w - x, y] : f === 'down' ? [y, x] : f === 'up' ? [y, h - x] : [x, y]; }, to: (l, x, y, w, h) => (f === 'left' ? k.to(l, w - x, y, w, h) : f === 'down' ? k.to(l, y, x, h, w) : f === 'up' ? k.to(l, h - y, x, h, w) : k.to(l, x, y, w, h)) });
  const angle = (i) => ({ at: (l, w, h) => { const r = l[i] * Math.PI / 180; return [w / 2 + w / 2 * Math.cos(r), h / 2 + h / 2 * Math.sin(r)]; }, to: (l, x, y, w, h) => { const t = Math.round((Math.atan2((y - h / 2) / h, (x - w / 2) / w) * 180 / Math.PI + 360) % 360); return l.map((v, k) => (k === i ? t : v)); } });
  const inward = { at: ([a], w, h) => [a * side(w, h), h / 2], to: (l, x, y, w, h) => [less(x / side(w, h), 0, 0.5)] };
  const KNOBS = { roundRect: [across], round1Rect: [{ at: ([a], w, h) => [w - Math.min(a, 0.5) * side(w, h), 0], to: (l, x, y, w, h) => [less((w - x) / side(w, h), 0, 0.5)] }], round2SameRect: [across], round2DiagRect: [across], snip2SameRect: [across], octagon: [across], plus: [across], frame: [inward], donut: [inward],
    triangle: [{ at: ([a], w) => [a * w, 0], to: (l, x, y, w) => [less(x / w, 0, 1)] }], parallelogram: [wide((w, h) => w / side(w, h))], trapezoid: [wide((w, h) => w / 2 / side(w, h))], hexagon: [wide((w, h) => w / 2 / side(w, h))],
    chevron: [{ ...point, at: ([a], w, h) => [w - a * side(w, h), 0], to: (l, x, y, w, h) => [less((w - x) / side(w, h), 0, w / side(w, h))] }], homePlate: [{ at: ([a], w, h) => [w - a * side(w, h), 0], to: (l, x, y, w, h) => [less((w - x) / side(w, h), 0, w / side(w, h))] }],
    rightArrow: [point, shaft], leftArrow: [flat(point, 'left'), flat(shaft, 'left')], downArrow: [flat(point, 'down'), flat(shaft, 'down')], upArrow: [flat(point, 'up'), flat(shaft, 'up')],
    wedgeRectCallout: [tail], wedgeRoundRectCallout: [tail], wedgeEllipseCallout: [tail], pie: [angle(0), angle(1)], chord: [angle(0), angle(1)], arc: [angle(0), angle(1)], blockArc: [angle(0), angle(1)],
    can: [{ at: ([a], w, h) => [w / 2, a * side(w, h)], to: (l, x, y, w, h) => [less(y / side(w, h), 0, 0.5 * h / side(w, h))] }], cube: [{ at: ([a], w, h) => [0, a * side(w, h)], to: (l, x, y, w, h) => [less(y / side(w, h), 0, 1)] }] };

  Slides.Stage = Stage;
  Object.assign(Slides.tools, { nameOf });
})();
