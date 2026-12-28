// Drawing with a pen, a finger or the mouse. Every stroke goes into the note at once, so there is nothing to keep at the end.
'use strict';
(() => {
  const N = Notes, F = N.format, D = N.draw, { EASE } = N;
  const NAMES = { ink: 'Black', grey: 'Grey', red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue', purple: 'Purple' }, WIDTHS = [['Thin', 4], ['Middle', 9], ['Thick', 22]], WIDE = 1000, POINTS = 3000;

  /** The points of a stroke that matter, by Douglas and Peucker, without calling itself. */
  function simple(p, off) {
    const keep = new Uint8Array(p.length), todo = [[0, p.length - 1]];
    keep[0] = keep[p.length - 1] = 1;
    while (todo.length) {
      const [a, z] = todo.pop(), [ax, ay] = p[a], dx = p[z][0] - ax, dy = p[z][1] - ay, long = Math.hypot(dx, dy);
      let far = off, at = 0;
      for (let i = a + 1; i < z; i++) { const d = long ? Math.abs(dy * (p[i][0] - ax) - dx * (p[i][1] - ay)) / long : Math.hypot(p[i][0] - ax, p[i][1] - ay); if (d > far) { far = d; at = i; } }
      if (at) { keep[at] = 1; todo.push([a, at], [at, z]); }
    }
    return p.filter((_, i) => keep[i]);
  }
  const write = (pen, width, points) => { let x = 0, y = 0; return [pen, width, ...points.flatMap(([a, b]) => { const o = [a - x, b - y]; x = a; y = b; return o; })].join(' '); };
  function read(stroke) { const p = stroke.split(' '), out = []; let x = 0, y = 0; for (let i = 2; i + 1 < p.length; i += 2) out.push([x += +p[i], y += +p[i + 1]]); return { width: +p[1], points: out }; }
  /** If a stroke comes near the line from `a` to `b`. */
  function touches(stroke, a, b, reach) {
    const { width, points: p } = read(stroke), r = reach + width / 2, steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
    for (let k = 0; k <= steps; k++) {
      const x = a[0] + (b[0] - a[0]) * k / steps, y = a[1] + (b[1] - a[1]) * k / steps;
      for (let i = 0; i < p.length; i++) {
        const [px, py] = p[i], [qx, qy] = p[i + 1] || p[i], dx = qx - px, dy = qy - py, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / l)) : 0;
        if (Math.hypot(x - px - t * dx, y - py - t * dy) < r) return true;
      }
    }
    return false;
  }

  class Pen {
    constructor(writer, id) {
      const { app } = writer, had = writer.note.media.find((m) => m.draw === id);
      Object.assign(this, { writer, app, id: id || F.newId(), ink: app.prefs.ink || 'ink', width: app.prefs.width || 4, rub: false, end: new AbortController() });
      this.sheet = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.sheet.setAttribute('class', 'nt-ink'); this.sheet.setAttribute('role', 'img'); this.sheet.setAttribute('aria-label', 'What you draw');
      this.hold = h('div', { class: 'nt-sheet' }, this.sheet);
      const b = (name, label, act, keys, more = {}) => D.knob(name, label, act, { keys, more: { 'data-do': name, ...more } });
      this.inks = F.INKS.map((c) => h('button', { type: 'button', class: `nt-dot ink-${c}`, 'aria-label': NAMES[c], title: NAMES[c], 'aria-pressed': 'false', 'data-ink': c, onclick: () => { this.ink = c; this.rub = false; app.prefer('ink', c); this.refresh(); } }));
      this.widths = WIDTHS.map(([label, w]) => h('button', { type: 'button', class: 'nt-knob nt-width', 'aria-label': label, title: label, 'aria-pressed': 'false', 'data-w': w, onclick: () => { this.width = w; this.rub = false; app.prefer('width', w); this.refresh(); } }, h('i', { style: `--h:${Math.max(2, w / 2)}px` })));
      this.root = h('div', { class: 'nt-pen', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Drawing' }, h('div', { class: 'nt-pens', role: 'toolbar', 'aria-label': 'Pens' }, this.inks, h('i'), this.widths, h('i'), b('rub', 'Rubber', () => { this.rub = !this.rub; this.refresh(); }, 'E', { 'aria-pressed': 'false' }), b('undo', 'Undo', () => app.undo(), 'Ctrl+Z'), b('redo', 'Redo', () => app.redo(), 'Ctrl+Y'), h('button', { type: 'button', class: 'quiet edge nt-shut', onclick: () => this.close() }, 'Done')), this.hold);
      app.root.append(this.root);
      const room = this.hold.getBoundingClientRect();
      this.w = had?.w || WIDE; this.h = had?.h || Math.max(500, Math.min(1600, Math.round(WIDE * (room.height - 24) / (room.width - 24))));
      this.sheet.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`);
      this.sheet.style.aspectRatio = `${this.w}/${this.h}`; this.sheet.style.setProperty('--r', this.w / this.h);
      if (!app.still()) this.root.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 170, easing: EASE });
      const o = { signal: this.end.signal };
      this.sheet.addEventListener('pointerdown', (e) => this.down(e), o);
      this.sheet.addEventListener('touchmove', (e) => e.preventDefault(), { ...o, passive: false });
      this.root.addEventListener('keydown', (e) => this.onKey(e), o);
      this.refresh(); this.show();
      this.root.querySelector('button').focus({ preventScroll: true });
    }
    get strokes() { return this.writer.note.media.find((m) => m.draw === this.id)?.strokes || []; }
    show() {
      const all = this.strokes, had = new Map([...this.sheet.children].map((e) => [e.s, e]));
      this.sheet.replaceChildren(...all.map((s) => { let e = had.get(s); if (!e) { e = D.stroke(s); e.s = s; } return e; }));
    }
    refresh() {
      for (const b of this.inks) b.setAttribute('aria-pressed', String(!this.rub && b.dataset.ink === this.ink));
      for (const b of this.widths) b.setAttribute('aria-pressed', String(!this.rub && +b.dataset.w === this.width));
      this.root.querySelector('[data-do=rub]').setAttribute('aria-pressed', String(this.rub));
      this.sheet.classList.toggle('rubs', this.rub);
    }
    set(strokes) {
      const { writer: w } = this, { media } = w.note, i = media.findIndex((m) => m.draw === this.id);
      this.app.closeGroup();
      if (i < 0) { if (strokes.length) w.set({ media: [...media, F.thing({ draw: this.id, w: this.w, h: this.h, strokes })] }); } else w.set({ media: strokes.length ? media.map((m, k) => (k === i ? { ...m, strokes } : m)) : media.filter((_, k) => k !== i) });
      this.show();
    }
    down(e) {
      if (e.button || this.busy) return;
      e.preventDefault();
      this.busy = true;
      const { sheet } = this, box = sheet.getBoundingClientRect(), k = this.w / box.width, end = new AbortController(), o = { signal: end.signal }, eraser = this.rub || e.buttons === 32;
      const at = (m) => [Math.round(Math.max(0, Math.min(this.w, (m.clientX - box.left) * k))), Math.round(Math.max(0, Math.min(this.h, (m.clientY - box.top) * k)))];
      const points = [at(e)], gone = new Set();
      let path = null, last = points[0];
      const draw = () => { path?.remove(); path = D.stroke(write(this.ink, this.width, points)); sheet.append(path); };
      const rub = (to) => { for (const el of sheet.children) if (!gone.has(el.s) && touches(el.s, last, to, 9 * k)) { gone.add(el.s); el.classList.add('gone'); } last = to; };
      if (eraser) rub(last); else draw();
      try { sheet.setPointerCapture(e.pointerId); } catch {}
      sheet.addEventListener('pointermove', (m) => {
        if (m.pointerId !== e.pointerId) return;
        for (const c of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) { const p = at(c); if (eraser) rub(p); else { const q = points[points.length - 1]; if ((p[0] !== q[0] || p[1] !== q[1]) && points.length < POINTS) points.push(p); } }
        if (!eraser) draw();
      }, o);
      const over = (keep) => {
        end.abort(); this.busy = false;
        path?.remove();
        if (!keep) return this.show();
        if (eraser) { if (gone.size) this.set(this.strokes.filter((s) => !gone.has(s))); return; }
        const s = write(this.ink, this.width, simple(points, 0.6 * k + 0.4));
        if (F.thing({ draw: this.id, w: this.w, h: this.h, strokes: [s] }).strokes.length && this.strokes.length < F.MOST.strokes) this.set([...this.strokes.filter((x) => x !== s), s]); else this.show();
      };
      sheet.addEventListener('pointerup', (m) => m.pointerId === e.pointerId && over(true), o);
      sheet.addEventListener('pointercancel', (m) => m.pointerId === e.pointerId && over(false), o);
    }
    onKey(e) {
      const mod = N.tools.MAC ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (k === 'escape') { stop(); this.close(); } else if (mod && k === 'z') { stop(); if (e.shiftKey) this.app.redo(); else this.app.undo(); } else if (mod && k === 'y') { stop(); this.app.redo(); } else if (!mod && k === 'e') { stop(); this.rub = !this.rub; this.refresh(); }
      else if (k === 'tab' || /^arrow(left|right)$/.test(k)) { stop(); const all = [...this.root.querySelectorAll('button')], i = all.indexOf(document.activeElement); all[(i + ((k === 'tab' ? e.shiftKey : k === 'arrowleft') ? -1 : 1) + all.length) % all.length].focus(); }
      e.stopPropagation();
    }
    close() {
      if (this.end.signal.aborted) return;
      this.end.abort();
      this.writer.pen = null;
      const done = () => this.root.remove();
      if (this.app.still()) done(); else this.root.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.98)' }], { duration: 130, easing: 'ease-in', fill: 'forwards' }).finished.then(done, done);
      if (!this.writer.shut) this.writer.focus();
    }
  }
  N.Pen = Pen;
  N.pens = { simple, write, read, touches };
})();
