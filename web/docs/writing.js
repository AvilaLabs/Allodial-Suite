// The writing mode: the text as one quiet column over the whole screen, and nothing else. How it looks is remembered on this computer and is
// never a part of the document.
'use strict';
(() => {
  const D = Docs, E = D.edit, { Around, ui: { p, pic, key, still, EASE, DRAW }, tools: { prefs, prefer } } = D;
  const NARROW = 700, REST = 2600, SIZES = [0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2.1, 2.5];
  // Widths are for letters of the usual size, and grow with them, so a line keeps its number of letters: about 55, 68 and 85.
  const CHOICES = { column: [['short', 'Short'], ['middle', 'Middle'], ['long', 'Long']], face: [['', 'As it is'], ['sans', 'Plain'], ['serif', 'Serif'], ['mono', 'Typewriter']], tone: [['', 'As the device'], ['light', 'Light'], ['paper', 'Paper'], ['dark', 'Dark']], dim: [['', 'Everything'], ['para', 'Paragraph'], ['sentence', 'Sentence']] };
  const WIDE = { short: 410, middle: 500, long: 620 };

  Object.assign(DRAW, {
    write: p('M3.5 7V3.500H7M13 3.500h3.500V7M16.500 13v3.500H13M7 16.500H3.500V13M7 8.500h6M7 11.500h4'), leave: p('M7 3.500V7H3.500M16.500 7H13V3.500M13 16.500V13h3.500M3.500 13H7v3.500'),
    letters: svg(20, `<path ${line} d="M2.800 14.500 6.600 5l3.800 9.500M4.100 11.400h5M17 9v5.500"/><circle cx="14.600" cy="11.800" r="2.600" ${line}/>`),
  });

  /** What was chosen on this computer. Whatever else is there is left out. */
  function chosen() {
    const w = prefs.write && typeof prefs.write === 'object' ? prefs.write : {}, one = (k, or) => (CHOICES[k].some(([v]) => v === w[k]) ? w[k] : or);
    return { size: SIZES.includes(w.size) ? w.size : innerWidth < NARROW ? 1.1 : 1.25, column: one('column', 'middle'), face: one('face', ''), tone: one('tone', ''), dim: one('dim', ''), middle: !!w.middle, count: !!w.count };
  }
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : null;
  /** Where the sentence around a letter begins and ends. */
  function sentence(text, at) {
    if (seg) { const s = seg.segment(text).containing(Math.max(0, Math.min(at, text.length) - 1)); return s ? [s.index, s.index + s.segment.length] : [0, text.length]; }
    let from = 0;
    for (const m of text.matchAll(/[.!?…]["'”’)]*\s+/g)) { const end = m.index + m[0].length; if (end >= at) return [from, end]; from = end; }
    return [from, text.length];
  }

  Object.assign(Around.prototype, {
    /** Goes into the writing mode, or out of it. */
    write(on = !this.writes) {
      const { ed } = this;
      if (ed.readonly || on === !!this.writes) return;
      ed.settle();
      this.shut();
      if (this.find) this.findShut();
      this.unslash();
      if (on) {
        if (this.side) { this.outline(); this.hadSide = true; }
        this.writes = { top: ed.scroller.scrollTop, doc: ed.doc, sel: ed.sel, wide: ed.wide, typewriter: ed.typewriter, full: false };
        this.writeAs = chosen();
        this.unfolded?.clear();
        this.strip ??= this.makeStrip();
        ed.root.append(this.strip);
        this.dress(ed.anchor());
        this.wake();
        this.fullScreen();
      } else {
        const was = this.writes;
        this.writes = null;
        this.unfolded?.clear();
        clearTimeout(this.sleeps);
        const at = ed.anchor(), from = this.leftEdge();
        this.strip.remove();
        for (const n of ['write', 'awake', 'tone', 'face', 'counts', 'busy']) delete ed.root.dataset[n];
        ed.typewriter = was.typewriter;
        ed.asColumn(null);
        this.dim();
        if (this.hadSide) { this.hadSide = false; this.outline(); }
        ed.resize();
        ed.show({ top: at });
        // Nothing was done, so it's where it was to the pixel.
        if (was.doc === ed.doc && was.wide === ed.wide && JSON.stringify(was.sel) === JSON.stringify(ed.sel)) { ed.scroller.scrollTop = was.top; ed.draw(ed.range()); }
        this.glide(from);
        if (document.fullscreenElement === ed.root) document.exitFullscreen?.()?.catch?.(() => {});
      }
      this.b.write?.setAttribute('aria-pressed', String(on));
      this.stale = true; this.soon();
      ed.focus();
      ed.tell('spoken', on ? 'Writing mode. Escape leaves it.' : 'Writing mode is off');
    },
    /** The whole screen, where that is allowed. Where it isn't, the text still fills the window. */
    async fullScreen() {
      const { root } = this.ed, me = this.writes;
      try { await root.requestFullscreen?.({ navigationUI: 'hide' }); } catch { return; }
      if (document.fullscreenElement !== root) return;
      if (this.writes === me) me.full = true; else document.exitFullscreen?.()?.catch?.(() => {});
    },
    /** Puts on what was chosen. `at` is what stays where it is on the screen. */
    dress(at) {
      const { ed, writeAs: w } = this, from = this.leftEdge(), set = (n, v) => { if (v) ed.root.dataset[n] = v; else delete ed.root.dataset[n]; };
      set('write', 'on'); set('tone', w.tone); set('face', w.face); set('counts', w.count && 'on');
      ed.typewriter = w.middle;
      ed.asColumn({ size: w.size, column: WIDE[w.column], face: w.face });
      ed.resize();
      ed.show({ top: at });
      this.dim();
      this.stateText();
      this.glide(from);
    },
    writeLook(change) {
      this.writeAs = { ...this.writeAs, ...change };
      prefer('write', { ...prefs.write, ...change });
      this.dress(this.ed.anchor());
      if (change.middle) this.ed.show({ follow: true });
    },
    leftEdge() { return this.ed.desk.getBoundingClientRect().left + (this.ed.flowing ? 0 : this.ed.layout.g.left * this.ed.scale); },
    /** The text goes to its new place instead of jumping there. */
    glide(from) {
      if (still()) return;
      const d = Math.max(-48, Math.min(48, from - this.leftEdge()));
      this.ed.desk.animate([{ opacity: 0, translate: `${d}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 200, easing: EASE });
    },

    // ---- the strip that comes with the mouse -------------------------------------------------------------------------------------

    makeStrip() {
      const b = (name, label, act, k, o = {}) => h('button', { type: 'button', 'data-do': name, 'aria-label': label, title: k ? `${label}  ${key(k)}` : label, onclick: (e) => act(e.currentTarget), ...o }, pic(name));
      const strip = h('div', { class: 'docs-strip', role: 'toolbar', 'aria-label': 'Writing mode' }, this.addCard && b('pin', 'Note beside the text', () => this.addCard(), 'Ctrl+Alt+N'), b('letters', 'How it looks', (e) => this.writePanel(e), '', { 'aria-haspopup': 'true', 'aria-expanded': 'false' }), b('leave', 'Leave the writing mode', () => this.write(false), 'Esc'));
      strip.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
      strip.addEventListener('keydown', (e) => { const all = [...strip.children], i = all.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key]; if (to !== undefined && i >= 0) { e.preventDefault(); all[(to + all.length) % all.length].focus(); } });
      return strip;
    },
    wake() {
      const { root } = this.ed;
      root.dataset.awake = 'on'; delete root.dataset.busy;
      clearTimeout(this.sleeps);
      this.sleeps = setTimeout(() => { if (!this.writes) return; if (this.popped || this.strip.matches(':hover, :focus-within')) this.wake(); else this.rest(); }, REST);
    },
    rest() { clearTimeout(this.sleeps); delete this.ed.root.dataset.awake; },
    writePanel(near) {
      if (this.popped?.from === near) { this.shut(); this.ed.focus(); return; }
      const row = (label, ...e) => h('div', { class: 'choice', role: 'group', 'aria-label': label }, h('span', {}, label), e);
      const pick = (k) => { const box = h('div', { class: 'docs-pick' }, CHOICES[k].map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(this.writeAs[k] === v), onclick: (e) => { for (const x of box.children) x.setAttribute('aria-pressed', String(x === e.currentTarget)); this.writeLook({ [k]: v }); } }, n))); return box; };
      const turn = (label, k) => h('label', { class: 'choice' }, h('span', {}, label), h('input', { type: 'checkbox', role: 'switch', checked: this.writeAs[k], onchange: (e) => this.writeLook({ [k]: e.target.checked }) }));
      const says = h('b', { 'aria-live': 'polite' }), step = (d) => { const i = SIZES.indexOf(this.writeAs.size) + d; if (SIZES[i]) this.writeLook({ size: SIZES[i] }); show(); }, less = h('button', { type: 'button', 'aria-label': 'Smaller text', onclick: () => step(-1) }, 'A'), larger = h('button', { type: 'button', class: 'large', 'aria-label': 'Larger text', onclick: () => step(1) }, 'A');
      const show = () => { const i = SIZES.indexOf(this.writeAs.size); says.textContent = `${Math.round(this.writeAs.size * 100)}%`; less.disabled = !i; larger.disabled = i === SIZES.length - 1; };
      show();
      this.pop(near, h('div', { class: 'docs-writes' }, row('Text size', h('div', { class: 'docs-steps' }, less, says, larger)), row('Length of lines', pick('column')), row('Typeface', pick('face')), row('Colors', pick('tone')), row('Show clearly', pick('dim')), turn('Keep the line in the middle', 'middle'), turn('Show the number of words', 'count')), { end: true });
    },

    // ---- dimming ----------------------------------------------------------------------------------------------------------------------

    /** Everything but the paragraph or the sentence with the cursor. Nothing is dimmed while something is selected, as then you look at all of it. */
    dim() {
      const { ed } = this, what = this.writes && this.writeAs.dim, on = what && E.shut(ed.sel), { id, at } = ed.sel.h;
      this.dims ??= (() => { const s = document.createElement('style'); ed.root.append(s); return s; })();
      const css = on ? `.docs-edit.${ed.own} .para:not([data-id="${CSS.escape(id)}"]),.docs-edit.${ed.own} .flow>:not(.para,.grid){opacity:.32}` : '';
      if (this.dims.textContent !== css) this.dims.textContent = css;
      if (!window.Highlight || !CSS.highlights) return;
      if (on && what === 'sentence') {
        const b = E.get(ed.doc, id), text = b ? D.format.plain(b.runs) : '', [from, to] = sentence(text, at);
        CSS.highlights.set('docs-dim', new Highlight(...ed.ranges(id, 0, from), ...ed.ranges(id, to, text.length)));
      } else if (this.dimmed) CSS.highlights.delete('docs-dim');
      this.dimmed = on && what === 'sentence';
    },
  });

  Around.more.push(function (ed) {
    if (ed.readonly) return;
    const b = h('button', { type: 'button', 'aria-label': 'Writing mode', title: `Writing mode  ${key('Ctrl+Shift+F')}`, 'data-do': 'write', 'aria-pressed': 'false', tabindex: -1, onclick: () => this.write() }, pic('write'));
    this.b.write = b;
    if (!Hand.on) this.b.more.before(b); // on a phone it is one of the things behind the last button
    ed.on('selection', () => { if (this.writes) this.dim(); });
    ed.on('drawn', () => { if (this.writes && this.writeAs.dim) this.dim(); });
    let x = 0, y = 0;
    // The browser also reports a mouse that lies still, whenever something moves under it.
    ed.listen(ed.root, 'pointermove pointerdown', (e) => { if (!this.writes) return; const far = Math.hypot(e.clientX - x, e.clientY - y); if (e.type === 'pointermove' && far < 4) return; x = e.clientX; y = e.clientY; this.wake(); });
    ed.listen(ed.edit, 'beforeinput', () => { if (this.writes) { this.rest(); ed.root.dataset.busy = 'on'; } });
    ed.listen(document, 'fullscreenchange', () => { if (this.writes?.full && document.fullscreenElement !== ed.root) this.write(false); });
    ed.listen(ed.root, 'keydown', (e) => {
      if (e.defaultPrevented || (e.key === 'Escape' && (this.popped || this.find)) || e.target.closest('.docs-edit, dialog')) return;
      if ((e.key === 'Escape' && this.writes) || ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f')) { e.preventDefault(); e.stopPropagation(); this.write(e.key === 'Escape' ? false : undefined); }
    });
  });
  D.writing = { sentence };
})();
