// Presenting, the view for the person who speaks, and paper. The slides are shown in an element of this page, full screen if the
// browser allows it, so it needs no other page and no connection.
'use strict';
(() => {
  const F = Slides.format, X = Slides.edit, T = Slides.themes, D = Slides.draw, { Around, tools } = Slides, { EASE, prefs, prefer } = tools, { pic, still } = Slides.ui;
  const NOTE = { size: 20, weight: 400, face: 'sans', ink: 'ink', dot: 'ink', align: 'left', line: 1.5, track: 0, above: 0, below: 6, pad: [0, 0, 0, 0], fit: 'none' };
  const finger = () => !matchMedia('(any-pointer: fine)').matches && matchMedia('(any-pointer: coarse)').matches;
  const inApp = () => typeof Phone !== 'undefined' && !!Phone; // the app hides the bars of the phone by itself
  const clock = (ms) => { const s = Math.floor(ms / 1000), m = Math.floor(s / 60); return `${m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };

  // ---- what can be seen after some clicks -------------------------------------------------------------------------------------

  /** The elements a step is about: an object, or some of its paragraphs. */
  const partsOf = (over, { step, para }) => { const e = over.querySelector(`:scope > .sl-o[data-id="${CSS.escape(step.a.on)}"]`); return !e ? [] : para ? para.map((id) => e.querySelector(`.sl-p[data-id="${CSS.escape(id)}"]`)).filter(Boolean) : [e]; };
  /** Puts a slide in the state it is in after click number `n`. */
  function stateOf(face, slide, n) {
    const over = face.children[2], all = X.clicks(slide), seen = new Map();
    for (const e of over.querySelectorAll('.waits')) e.classList.remove('waits');
    all.forEach((l, i) => { for (const p of l) for (const e of partsOf(over, p)) { const out = !!p.step.a.out; if (!seen.has(e)) seen.set(e, out); if (i <= n) seen.set(e, !out); } });
    for (const [e, on] of seen) e.classList.toggle('waits', !on);
    return all.length - 1;
  }
  const AWAY = { left: 'translateX(-60px)', right: 'translateX(60px)', top: 'translateY(-60px)', bottom: 'translateY(60px)' };

  class Show {
    constructor(desk, { first, speaker }) {
      const { deck } = desk;
      Object.assign(this, { desk, deck, black: null, typed: '', began: Date.now(), held: 0, end: new AbortController(), running: [] });
      this.slides = deck.slides.filter((s) => !s.a.skip);
      if (!this.slides.length) this.slides = deck.slides;
      const from = first ? 0 : desk.index, at = this.slides.findIndex((s) => deck.slides.indexOf(s) >= from);
      this.i = at < 0 ? this.slides.length - 1 : at; this.n = 0;
      this.wall = h('div', { class: 'sl-wall' });
      this.page = h('div', { class: 'sl-screen' }, this.wall);
      follows(this.page);
      this.dot = h('div', { class: 'sl-laser', hidden: true });
      this.cover = h('div', { class: 'sl-cover', hidden: true });
      const b = (icon, label, act, k) => h('button', { type: 'button', 'aria-label': label, title: k ? `${label}  ${k}` : label, onclick: (e) => { e.stopPropagation(); act(); } }, pic(icon));
      this.count = h('span', { class: 'count' });
      this.bar = h('div', { class: 'sl-show-bar' }, b('before', 'Back', () => this.go(-1)), this.count, b('next', 'Next', () => this.go(1)), this.laser = b('motion', 'Pointer', () => this.pointer(), 'L'), this.fuller = b('fuller', 'Full screen', () => this.fullScreen(), 'F'), b('notes', 'Your notes', () => this.speak(), 'S'), b('close', 'End', () => this.close(), 'Esc'));
      this.box = h('dialog', { class: 'sl-show', 'aria-label': 'Presentation' }, this.page, this.dot, this.cover, this.bar, this.heard = h('div', { class: 'sl-aside', 'aria-live': 'polite' }));
      desk.root.append(this.box);
      desk.around.showing = this;
      this.box.showModal();
      const on = (t, names, f, o) => { for (const n of names.split(' ')) t.addEventListener(n, f, { signal: this.end.signal, ...o }); };
      on(this.box, 'cancel', (e) => { e.preventDefault(); e.stopPropagation(); });
      on(this.box, 'keydown', (e) => this.key(e));
      on(this.box, 'click', (e) => this.click(e));
      on(this.box, 'contextmenu', (e) => e.preventDefault());
      on(this.box, 'pointermove', (e) => this.moved(e));
      on(this.box, 'touchstart', (e) => { const t = e.touches[0]; this.touch = e.touches.length === 1 ? [t.clientX, t.clientY] : null; }, { passive: true });
      on(this.box, 'touchend', (e) => { const t = e.changedTouches[0], s = this.touch; this.touch = null; if (!s) return; const dx = t.clientX - s[0], dy = t.clientY - s[1]; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { this.swiped = Date.now(); this.go(dx < 0 ? 1 : -1); } });
      on(window, 'resize', () => this.size());
      on(window, 'pagehide', () => this.other?.close());
      on(document, 'fullscreenchange', () => { this.fuller.hidden = inApp() || !!document.fullscreenElement; if (document.fullscreenElement === this.box) this.full = true; else if (this.full) { this.full = false; if (Date.now() - (this.opened || 0) > 1500) this.close(); } });
      this.fuller.hidden = inApp() || !document.fullscreenEnabled;
      desk.on('close', () => this.close());
      if (speaker) this.speak(); else this.fullScreen();
      this.size();
      this.draw('cut');
      this.moved();
      this.box.tabIndex = -1; this.box.focus();
    }
    fullScreen() { if (inApp()) return; if (document.fullscreenElement) document.exitFullscreen?.(); else this.box.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {}); }
    get slide() { return this.slides[this.i]; }
    size() {
      const [W, H] = this.deck.size, w = this.page.clientWidth, k = this.page.clientHeight;
      this.z = Math.min(w / W, k / H) || 1;
      Object.assign(this.wall.style, { width: `${W}px`, height: `${H}px`, transform: `translate(${(w - W * this.z) / 2}px, ${(k - H * this.z) / 2}px) scale(${this.z})` });
    }

    // ---- going on -----------------------------------------------------------------------------------------------------------------

    /** Shows the slide. `how` is how it comes in: `cut` or what the slide says. */
    draw(how) {
      this.settle();
      const s = this.slide, old = this.face, face = this.face = h('div'), i = this.deck.slides.indexOf(s);
      D.slide(face, this.deck, s, i, { url: this.desk.url, live: true });
      this.wall.append(face);
      D.fitAll(face);
      const last = stateOf(face, s, this.n), kind = still() ? 'cut' : how;
      this.last = last;
      const gone = () => old?.remove();
      if (!old || !kind || kind === 'cut') gone();
      else if (kind === 'fade') this.play(face, [{ opacity: 0 }, { opacity: 1 }], 320, 'ease').then(gone);
      else if (kind === 'push' || kind === 'pull') { const d = kind === 'push' ? 1 : -1; this.play(old, [{ transform: 'none' }, { transform: `translateX(${-100 * d}%)` }], 420, EASE); this.play(face, [{ transform: `translateX(${100 * d}%)` }, { transform: 'none' }], 420, EASE).then(gone); }
      else if (kind === 'move') this.glide(old, face).then(gone);
      if (this.n === 0) this.build(0);
      this.heard.textContent = `${this.i + 1} of ${this.slides.length}. ${F.titleOf(s) || ''}`;
      this.told();
    }
    play(e, frames, duration, easing, delay = 0) { const a = e.animate(frames, { duration, easing, delay, fill: 'both' }), entry = { a, done: a.finished.catch(() => {}) }; this.running.push(entry); return entry.done.then(() => { this.running = this.running.filter((x) => x !== entry); a.cancel(); }); }
    /** Whoever is faster than an animation sees the end of it. */
    settle() { for (const { a } of this.running) a.finish(); this.running = []; for (const e of [...this.wall.children]) if (e !== this.face) e.remove(); }
    /** What is on both slides goes from its old place to the new one, and the rest fades. */
    glide(old, face) {
      const time = 550, ease = 'cubic-bezier(.45,.05,.15,1)', from = new Map([...old.children[2].children].filter((e) => !e.classList.contains('waits')).map((e) => [e.dataset.id, e])), all = [];
      all.push(this.play(face.children[0], [{ opacity: 0 }, { opacity: 1 }], time, 'ease'), this.play(face.children[1], [{ opacity: 0 }, { opacity: 1 }], time, 'ease'));
      const place = (e) => { const { left, top, width, height } = e.style; return [left, top, width, height].map(parseFloat); }, letters = (e) => { const q = e.querySelector('.sl-w'); return q ? parseFloat(getComputedStyle(q.querySelector('.sl-p') || q).fontSize) : 0; };
      for (const e of face.children[2].children) {
        const was = from.get(e.dataset.id);
        if (e.classList.contains('waits')) continue;
        if (!was || was.o.kind !== e.o.kind) { all.push(this.play(e, [{ opacity: 0 }, { opacity: e.style.opacity || 1 }], time, 'ease')); continue; }
        from.delete(e.dataset.id);
        const [x0, y0, w0, h0] = place(was), [x1, y1, w1, h1] = place(e), t0 = was.o.a.turn || 0, t1 = e.o.a.turn || 0, d = ((t1 - t0 + 540) % 360) - 180, words = e.o.kind === 'text' && !e.o.a.fill, k = words ? letters(was) / letters(e) || 1 : 0, sx = words ? k : w1 ? w0 / w1 : 1, sy = words ? k : h1 ? h0 / h1 : 1;
        const flat = words && !t0 && !t1, move = (dx, dy, t, a, b) => `translate(${dx}px, ${dy}px) rotate(${t}deg) scale(${a}, ${b})`, dx = flat ? x0 - x1 : x0 + w0 / 2 - x1 - w1 / 2, dy = flat ? y0 - y1 : y0 + h0 / 2 - y1 - h1 / 2, same = was.o === e.o || (JSON.stringify(was.o.text) === JSON.stringify(e.o.text) && JSON.stringify({ ...was.o.a, turn: 0 }) === JSON.stringify({ ...e.o.a, turn: 0 }));
        if (flat) e.style.transformOrigin = was.style.transformOrigin = '0 0';
        const solid = e.style.opacity || 1;
        all.push(this.play(e, [{ transform: move(dx, dy, t1 - d, sx, sy), ...(same ? {} : { opacity: 0 }) }, { transform: move(0, 0, t1, 1, 1), ...(same ? {} : { opacity: solid }) }], time, ease));
        if (same) was.style.visibility = 'hidden'; else all.push(this.play(was, [{ transform: move(0, 0, t0, 1, 1), opacity: was.style.opacity || 1 }, { transform: move(-dx, -dy, t0 + d, 1 / (sx || 1), 1 / (sy || 1)), opacity: 0 }], time, ease));
      }
      for (const e of from.values()) all.push(this.play(e, [{ opacity: e.style.opacity || 1 }, { opacity: 0 }], time * 0.6, 'ease'));
      return Promise.all(all);
    }
    /** Lets everything come that belongs to one click. */
    build(n) {
      const over = this.face.children[2];
      let at = 0;
      for (const p of X.clicks(this.slide)[n] || []) {
        const { how = 'appear', from = 'bottom', out } = p.step.a, long = how === 'appear' || still() ? 0 : how === 'fade' ? 300 : 380;
        if (p.after) at += this.lastLong || 0;
        this.lastLong = long;
        for (const e of partsOf(over, p)) {
          if (!long) { if (at && !still()) { e.classList.add('waits'); this.play(e, [{}, {}], 1, 'linear', at).then(() => e.classList.toggle('waits', !!out)); } else e.classList.toggle('waits', !!out); continue; }
          e.classList.remove('waits');
          const solid = e.style.opacity || 1, turn = e.style.transform, away = { opacity: 0, ...(how === 'move' ? { transform: `${AWAY[from]} ${turn}` } : {}) }, here = { opacity: solid, ...(how === 'move' ? { transform: turn || 'none' } : {}) };
          this.play(e, out ? [here, away] : [away, here], long, out ? 'ease-in' : EASE, at).then(() => { if (out) e.classList.add('waits'); });
        }
      }
      this.lastLong = 0;
    }
    go(d) {
      if (this.black) { this.dark(null); return; }
      this.settle();
      if (this.over) { if (d > 0) this.close(); else { this.over = false; this.cover.hidden = true; this.told(); } return; }
      if (d > 0) {
        if (this.n < this.last) { this.n++; this.build(this.n); this.told(); return; }
        if (this.i === this.slides.length - 1) { this.over = true; this.cover.className = 'sl-cover'; this.cover.textContent = 'That was the last slide'; this.cover.hidden = false; this.told(); return; }
        this.i++; this.n = 0;
        this.draw(this.slide.a.trans);
      } else {
        if (this.n > 0) { this.n--; stateOf(this.face, this.slide, this.n); this.told(); return; }
        if (!this.i) return;
        const { trans } = this.slide.a;
        this.i--;
        this.n = X.clicks(this.slide).length - 1;
        this.draw(trans === 'push' ? 'pull' : trans);
      }
    }
    to(i) { if (i < 0 || i >= this.slides.length) return; if (this.over) { this.over = false; this.cover.hidden = true; } this.dark(null); this.i = i; this.n = 0; this.draw('cut'); }
    dark(v) { this.black = v; if (!this.over) { this.cover.className = `sl-cover ${v || ''}`; this.cover.textContent = ''; this.cover.hidden = !v; } this.told(); }
    /** What follows from where it is now: the number, the timer of the slide, and the speaker's view. */
    told() {
      this.count.textContent = `${this.i + 1} / ${this.slides.length}`;
      clearTimeout(this.next);
      const { wait } = this.slide.a;
      if (wait && !this.over && !this.black && !(this.i === this.slides.length - 1 && this.n >= this.last)) this.next = setTimeout(() => this.go(1), wait * 1000);
      this.drawSpeaker();
    }

    // ---- keys, mouse, touch ---------------------------------------------------------------------------------------------------------------

    key(e) {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey || e.altKey) { if (!'cC'.includes(e.key)) e.preventDefault(); return; }
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'Tab') return;
      if (this.asks && k === 'Escape') { e.preventDefault(); this.unask(); return; }
      if ((k === 'Enter' || k === ' ') && e.target.closest?.('button, a')) return;
      e.preventDefault();
      if (k !== 's') this.unask();
      if (/^\d$/.test(k)) { this.typed = (this.typed + k).slice(-4); return; }
      if (k === 'Enter' && this.typed) { const s = this.deck.slides[+this.typed - 1]; this.typed = ''; if (s) { const i = this.slides.indexOf(s); if (i >= 0) this.to(i); } return; }
      this.typed = '';
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(k)) { if (!e.repeat || k.startsWith('Arrow')) this.go(e.shiftKey && k === ' ' ? -1 : 1); } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(k)) this.go(-1);
      else if (k === 'Home') this.to(0); else if (k === 'End') this.to(this.slides.length - 1);
      else if (k === 'b' || k === '.') this.dark(this.black === 'black' ? null : 'black'); else if (k === 'w' || k === ',') this.dark(this.black === 'white' ? null : 'white');
      else if (k === 'l') this.pointer(); else if (k === 's') this.speak(); else if (k === 'f' || k === 'F11') this.fullScreen();
      else if (k === 'Escape' || k === 'F5') this.close();
    }
    /** Where a link leads. An address opens beside this window, and a slide is gone to. */
    follow(e) {
      const a = e.target.closest?.('[data-to], a[href], [data-go]');
      if (!a) return false;
      const to = a.dataset.to || (a.dataset.go?.[0] === '#' && a.dataset.go.slice(1));
      if (to) { e.preventDefault(); const i = this.slides.findIndex((s) => s.id === to); if (i >= 0) this.to(i); return true; }
      if (a.dataset.go) { const url = F.docs.link(a.dataset.go); if (url) h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }).click(); }
      return true;
    }
    click(e) {
      if (e.target.closest('.sl-show-bar, .sl-speaker, .sl-who') && !e.target.closest('.sl-screen')) return;
      if (this.asks) { this.unask(); return; }
      if (Date.now() - (this.swiped || 0) < 500) return;
      if (!this.black && !this.over && this.follow(e)) return;
      this.go(matchMedia('(pointer: coarse)').matches && e.clientX < innerWidth * 0.25 ? -1 : 1);
    }
    pointer(on = !this.points) { this.points = on; this.laser.setAttribute('aria-pressed', String(on)); this.box.classList.toggle('points', on); if (!on) this.dot.hidden = true; }
    moved(e) {
      this.box.classList.remove('idle');
      clearTimeout(this.idle);
      if (finger() || !this.bar.matches(':hover')) this.idle = setTimeout(() => this.box.classList.add('idle'), 2400);
      if (e && this.points) this.lase(e.clientX, e.clientY);
    }
    lase(x, y) { this.dot.hidden = x === null; if (x !== null) this.dot.style.transform = `translate(${x}px, ${y}px)`; }

    // ---- for the person who speaks ---------------------------------------------------------------------------------------------------------------

    /** The notes come in a window of their own and never beside the slide without asking, as the screen with the slide is the one that others see. */
    speak() {
      if (this.asks) { this.unask(); return; }
      if (this.view) { const { other } = this; this.unspeak(); other?.close(); return; }
      this.agreed = false;
      this.opened = Date.now();
      let w = null;
      // On a phone a second window would only lie over the first.
      if (!finger()) try { w = window.open('', '', 'popup,width=1040,height=720'); } catch {}
      if (!w || w.closed) { this.ask(); return; }
      this.other = w;
      const d = w.document, v = this.view = this.build2();
      d.title = `Notes, ${this.desk.file.name}`;
      d.documentElement.lang = 'en';
      for (const l of document.querySelectorAll('link[rel=stylesheet]')) { const c = d.createElement('link'); c.rel = 'stylesheet'; c.href = l.href; c.addEventListener('load', () => this.drawSpeaker()); d.head.append(c); }
      d.body.className = 'sl-speaker-window';
      d.body.append(v);
      w.addEventListener('keydown', (e) => this.key(e));
      w.addEventListener('resize', () => this.drawSpeaker());
      w.addEventListener('pagehide', () => { if (this.other === w) this.unspeak(); });
      w.focus();
      this.spoken();
    }
    /** There is only this screen, so whoever speaks decides. */
    ask() {
      const web = /^(http|file)/.test(location.protocol) && !finger(), no = h('button', { type: 'button', class: 'quiet', onclick: () => this.unask() }, 'Cancel');
      this.box.append(this.asks = h('div', { class: 'sl-who', role: 'alertdialog', 'aria-labelledby': 'sl-who', 'aria-describedby': 'sl-who-why' }, h('h2', { id: 'sl-who' }, 'Everybody who sees this screen would see your notes'),
        h('p', { id: 'sl-who-why' }, `A second window couldn’t be opened, so your notes can only be next to the slide.${web ? ' If your browser held the window back, allow it there and try again.' : ''}`),
        h('div', { class: 'actions end' }, no, h('button', { type: 'button', class: 'solid', onclick: () => { this.unask(); this.agreed = true; this.box.classList.add('beside'); this.box.append(this.view = this.build2()); this.spoken(); } }, 'Show them here'))));
      no.focus();
    }
    unask() { if (!this.asks) return; this.asks.remove(); this.asks = null; if (!this.gone) this.box.focus(); }
    spoken() { this.tick = setInterval(() => { this.time(); if (this.other && this.was !== this.apart) this.drawSpeaker(); }, 300); this.size(); this.drawSpeaker(); }
    unspeak() { clearInterval(this.tick); this.view?.remove(); this.view = null; this.other = null; this.box.classList.remove('beside'); this.size(); if (!this.gone) this.box.focus(); }
    /** Whether the notes are on another screen than the slides. A program around the page can know it and says so in `Slides.apart`. Otherwise
     *  it is seen from where the two screens begin. Two that show the same are one, and a browser that keeps your screens to itself always says
     *  that there is one, so the window has a button as well. */
    get apart() {
      if (!this.other) return false;
      if (typeof Slides.apart === 'boolean') return Slides.apart;
      const a = window.screen, b = this.other.screen;
      return a.isExtended !== false && ['availLeft', 'availTop'].some((k) => Number.isFinite(a[k]) && Number.isFinite(b[k]) && a[k] !== b[k]);
    }
    build2() {
      const b = (icon, label, act) => h('button', { type: 'button', class: 'round', 'aria-label': label, title: label, onclick: (e) => { e.stopPropagation(); act(); } }, pic(icon));
      this.v = { now: h('div', { class: 'mini' }), then: h('div', { class: 'mini' }), notes: h('div', { class: 'said' }), time: h('b', { class: 'time', role: 'timer' }), clock: h('span'), of: h('span'), stop: h('button', { type: 'button', class: 'quiet', onclick: (e) => { e.stopPropagation(); if (this.paused) { this.began += Date.now() - this.paused; this.paused = 0; } else this.paused = Date.now(); this.time(); } }, 'Pause') };
      const { v } = this;
      v.hides = h('div', { class: 'hides' }, h('h2', {}, 'Is this the screen that only you see?'), h('p', {}, 'The slides may be on this one too, and then everybody would see your notes. Move this window to your own screen first. If the browser notices that, your notes appear by themselves.'),
        h('button', { type: 'button', class: 'quiet', onclick: (e) => { e.stopPropagation(); this.agreed = true; this.drawSpeaker(); } }, 'Show my notes here'));
      v.open = h('p', { class: 'open', role: 'note' }, 'Whoever sees this screen sees your notes');
      const frame = h('div', { class: 'now' }, v.now);
      frame.addEventListener('pointermove', (e) => { if (!this.points) return; const r = v.now.getBoundingClientRect(), p = this.wall.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; if (x < 0 || y < 0 || x > 1 || y > 1) this.lase(null); else this.lase(p.left + x * p.width, p.top + y * p.height); });
      frame.addEventListener('pointerleave', () => { if (this.points) this.lase(null); });
      frame.addEventListener('click', () => this.go(1));
      const size = (d) => { prefer('noteSize', Math.max(12, Math.min(48, (prefs.noteSize || 20) + d))); this.drawSpeaker(); };
      return h('div', { class: 'sl-speaker' }, h('header', {}, v.time, v.stop, h('button', { type: 'button', class: 'quiet', onclick: (e) => { e.stopPropagation(); this.began = Date.now(); if (this.paused) this.paused = this.began; this.time(); } }, 'From zero'), v.open, h('span', { class: 'gap' }), v.clock), frame, h('div', { class: 'then' }, h('p', {}, 'Next'), v.then),
        h('div', { class: 'notes' }, h('div', { class: 'tools' }, b('before', 'Back', () => this.go(-1)), v.of, b('next', 'Next', () => this.go(1)), b('motion', 'Pointer', () => this.pointer()), b('eye', 'Black screen', () => this.dark(this.black ? null : 'black')), h('span', { class: 'gap' }), h('button', { type: 'button', class: 'round', 'aria-label': 'Smaller notes', onclick: (e) => { e.stopPropagation(); size(-2); } }, 'A−'), h('button', { type: 'button', class: 'round', 'aria-label': 'Larger notes', onclick: (e) => { e.stopPropagation(); size(2); } }, 'A+'), b('close', 'End', () => this.close())), v.notes), v.hides);
    }
    time() { const { v } = this; if (!v) return; v.time.textContent = clock((this.paused || Date.now()) - this.began); v.stop.textContent = this.paused ? 'Go on' : 'Pause'; v.clock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
    drawSpeaker() {
      const { v, deck } = this;
      if (!this.view || !v) return;
      const apart = this.was = this.apart;
      if (apart) this.agreed = false; // that was for the screen it was on
      const hides = !apart && !this.agreed;
      v.hides.hidden = !hides; v.open.hidden = hides || apart;
      if (hides) { v.notes.replaceChildren(); v.notes.styleKey = ''; v.now.replaceChildren(); v.then.replaceChildren(); v.now.key = v.then.key = null; return; }
      const o = { url: this.desk.url }, more = this.n < this.last, next = more ? this.slide : this.slides[this.i + 1], draw = (e, s, n) => { const room = e.parentElement, wide = Math.max(80, Math.min(room.clientWidth, (room.clientHeight - (room.className === 'then' ? 30 : 0)) * deck.size[0] / deck.size[1])); e.key = null; D.small(e, deck, s, deck.slides.indexOf(s), wide, o); stateOf(e.firstChild, s, n); };
      v.of.textContent = `${this.i + 1} of ${this.slides.length}`;
      v.now.hidden = false;
      draw(v.now, this.slide, this.n);
      v.now.classList.toggle('off', !!(this.black || this.over));
      v.then.hidden = !next; v.then.previousSibling.textContent = next ? (more ? 'Next on this slide' : 'Next') : 'The last slide';
      if (next) draw(v.then, next, more ? this.n + 1 : 0);
      const { notes } = this.slide, bare = !F.docs.plain(notes.flatMap((p) => p.runs)).trim();
      v.notes.styleKey = `${this.i} ${prefs.noteSize}`;
      D.dress(v.notes, deck, NOTE);
      v.notes.style.color = ''; v.notes.style.fontFamily = '';
      if (bare) v.notes.replaceChildren(h('p', { class: 'none' }, 'No notes for this slide')); else { if (!v.notes.firstChild?.b) v.notes.replaceChildren(); D.paras(v.notes, deck, { ...NOTE, size: prefs.noteSize || 20 }, notes, true); }
      this.time();
    }
    close() {
      if (this.gone) return;
      this.gone = true;
      clearTimeout(this.next); clearTimeout(this.idle);
      const { other, desk, slide } = this;
      this.unask(); this.unspeak(); other?.close();
      this.end.abort();
      if (document.fullscreenElement === this.box) document.exitFullscreen?.();
      this.box.close(); this.box.remove();
      desk.around.showing = null;
      if (desk.shut) return;
      if (desk.deck.slides.some((s) => s.id === slide.id) && desk.now !== slide.id) desk.go(slide.id);
      desk.stage.focus();
    }
  }
  Slides.show = (desk, o = {}) => { desk.tell('settle'); if (desk.around.showing) return desk.around.showing; return new Show(desk, o); };

  // ---- paper -------------------------------------------------------------------------------------------------------------------------

  Around.more.push(function print(desk) {
    /** Puts one page for each slide into the document. Everything else is hidden on paper by the style sheet. */
    const sheets = ({ notes, skipped } = {}) => {
      this.unprint();
      const { deck } = desk, [W, H] = deck.size, paper = this.paper = h('div', { class: `sl-print${notes ? ' noted' : ''}` }), list = deck.slides.filter((s) => skipped || !s.a.skip), k = notes ? 640 / W : 1;
      paper.append(h('style', {}, notes ? '@page { size: A4; margin: 0; }' : `@page { size: ${W}px ${H}px; margin: 0; }`));
      document.body.append(paper);
      for (const s of list) {
        const e = h('div'), page = h('div', { class: 'leaf', style: notes ? null : `width:${W}px;height:${H}px` }, h('div', { class: 'cut', style: `width:${W * k}px;height:${H * k}px` }, e));
        if (notes) e.style.transform = `scale(${k})`;
        paper.append(page);
        D.slide(e, deck, s, deck.slides.indexOf(s), { url: desk.url, live: true });
        D.fitAll(e);
        if (notes) { const t = h('div', { class: 'said' }); t.styleKey = ''; page.append(t); D.dress(t, deck, NOTE); t.style.color = '#111111'; t.style.fontFamily = ''; D.paras(t, deck, { ...NOTE, size: 14 }, s.notes, true); }
      }
      return paper;
    };
    this.unprint = () => { this.paper?.remove(); this.paper = null; this.printing = false; };
    this.print = () => {
      desk.tell('settle');
      const skips = desk.deck.slides.some((s) => s.a.skip), kind = (v, t, on) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'kind', value: v, checked: on ? true : null }), h('span', {}, t)), all = h('input', { type: 'checkbox' });
      const box = this.dialog('Print or save as PDF', h('form', { class: 'sl-form', onsubmit: async (e) => {
        e.preventDefault();
        const o = { notes: new FormData(e.target).get('kind') === 'notes', skipped: all.checked };
        box.close();
        this.printing = true;
        const paper = sheets(o), name = document.title;
        await Promise.all([...paper.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
        document.title = desk.file.name; // the name of the PDF
        try { window.print(); } finally { document.title = name; }
        // Where printing goes on in the background it's still needed, and is taken away when somebody goes on working.
        if (this.paper) for (const n of ['pointerdown', 'keydown']) document.addEventListener(n, () => { if (this.paper === paper) this.unprint(); }, { once: true, signal: desk.end.signal });
      } }, h('p', {}, 'For a PDF, choose “Save as PDF” as the printer.'), kind('slides', 'One slide on each page', true), kind('notes', 'Slides with your notes below'), skips && h('label', { class: 'check' }, all, h('span', {}, 'Skipped slides too')), h('div', { class: 'actions end' }, h('button', { class: 'quiet', type: 'button', onclick: () => box.close() }, 'Cancel'), h('button', { class: 'solid' }, 'Print'))));
    };
    desk.listen(window, 'beforeprint', () => { if (!this.printing && !this.showing && desk.root.offsetParent) sheets(); });
    desk.listen(window, 'afterprint', () => this.unprint());
    desk.on('close', () => this.unprint());
    this.sheets = sheets;
  });
})();
