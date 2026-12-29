// What stands around the slide: the bar, menus, colours, links, finding, and all keys. `h`, `svg`, `line` and ICON are from ../art.js.
'use strict';
(() => {
  const F = Slides.format, X = Slides.edit, T = Slides.themes, D = Slides.draw, G = Slides.forms, E = F.edit, { Writer, Stage, clip, tools } = Slides, { quiet, EASE } = tools, { MAC } = Writer;
  const p = (d, more = '') => svg(20, `<path ${line} d="${d}"/>${more}`), thick = line.replace('1.6', '2');
  const DRAW = {
    undo: p('M4 8h8a4 4 0 0 1 0 8H8M4 8l3.5-3.5M4 8l3.5 3.5'), redo: p('M16 8H8a4 4 0 0 0 0 8h4M16 8l-3.5-3.5M16 8l-3.5 3.5'), down: p('m5.5 7.8 4.5 4.6 4.5-4.6'),
    text: p('M4.5 6V4.2h11V6M10 4.2v11.6M7.8 15.8h4.4'), picture: p('M3 4h14v12H3zM3 13.6l4-4 3.4 3.4 2-2L17 15.2', '<circle cx="12.8" cy="7.6" r="1.3" fill="currentColor"/>'), shape: p('M3.4 7.6h8v8.8h-8z', `<circle ${line} cx="12.6" cy="7.4" r="4.2"/>`), line: p('M4 16 15.4 4.6M10.6 4.4h5v5'), table: p('M3 4h14v12H3zM3 8h14M8 4v12M12.6 4v12'),
    fill: p('M8.6 3.4 3.8 8.2a1 1 0 0 0 0 1.4l3.8 3.8a1 1 0 0 0 1.4 0l5-5zM4 9h8.8M16.2 11.4c1 1.4 1.4 2 1.4 2.7a1.4 1.4 0 0 1-2.8 0c0-.7.4-1.3 1.4-2.7Z', '<path class="with" fill="none" stroke-width="2.4" stroke-linecap="round" d="M4 17.4h9"/>'), stroke: p('m5 12.6 8.2-8.2 2.4 2.4-8.2 8.2-3 .6z', '<path class="with" fill="none" stroke-width="2.4" stroke-linecap="round" d="M4 17.6h12"/>'), look: p('m3 15.500 4-11 4 11M4.300 12h5.400M13.500 6.500h4M13.500 11h4M13.500 15.500h4'), goes: p('m8 5.500 4.500 4.500L8 14.500'), indent: p('M3.500 5h13M9 10h7.500M3.500 15h13M3.500 8l2.200 2-2.200 2'), outdent: p('M3.500 5h13M9 10h7.500M3.500 15h13M5.700 8 3.500 10l2.200 2'), weight: p('M3.5 4.6h13', '<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M4 9.4h12"/><path fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" d="M4.6 15h10.8"/>'),
    bold: svg(20, `<path ${thick} d="M6.3 4.3h4.2a2.7 2.7 0 0 1 0 5.4H6.3zM6.3 9.7h4.9a3 3 0 0 1 0 6H6.3z"/>`), slant: p('M8.6 4.4h5M6.4 15.6h5M11.6 4.4l-3.2 11.2'), underline: p('M6 3.8v5.4a4 4 0 0 0 8 0V3.8M5 16.6h10'), ink: p('M6.4 12.4 10 3.6l3.6 8.8M7.6 9.6h4.8', '<path class="with" fill="none" stroke-width="2.4" stroke-linecap="round" d="M5 16.6h10"/>'),
    link: p('M8.6 11.4a3 3 0 0 0 4.3 0l2.6-2.6a3 3 0 0 0-4.3-4.3l-1 1M11.4 8.6a3 3 0 0 0-4.3 0l-2.6 2.6a3 3 0 0 0 4.3 4.3l1-1'),
    left: p('M3.5 5h13M3.5 8.4h8M3.5 11.8h13M3.5 15.2h8'), center: p('M3.5 5h13M6 8.4h8M3.5 11.8h13M6 15.2h8'), right: p('M3.5 5h13M8.5 8.4h8M3.5 11.8h13M8.5 15.2h8'), justify: p('M3.5 5h13M3.5 8.4h13M3.5 11.8h13M3.5 15.2h13'),
    bullet: p('M8 5h9M8 10h9M8 15h9', '<g fill="currentColor"><circle cx="4" cy="5" r="1.2"/><circle cx="4" cy="10" r="1.2"/><circle cx="4" cy="15" r="1.2"/></g>'), number: p('M9 5h8M9 10h8M9 15h8M3.4 4.4 4.6 3.6v3.6M3.2 12.4c.4-.9 2-.8 2 .3 0 1-2 1.6-2 2.7h2.2'),
    crop: p('M6 2.8V14h11.2M2.8 6H14v11.2'), motion: p('M3 6.4h4.4M2.4 10h3.8M3 13.6h4.4', `<circle ${line} cx="12.6" cy="10" r="4.4"/>`), arrange: p('M3 3.4v13.2M6 5h7v3.6H6zM6 11.4h11V15H6z'), play: p('M6.4 4v12l9.4-6z'), notes: p('M3.4 4h13.2v9.4H3.4zM6 16.6h8'), theme: p('M10 3a7 7 0 1 0 0 14c1.2 0 1.6-.8 1.3-1.7-.4-1.2.3-2.1 1.5-2.100H15a2 2 0 0 0 2-2.200C16.6 6 13.7 3 10 3Z', '<g fill="currentColor"><circle cx="6.8" cy="9" r="1"/><circle cx="9.6" cy="6.3" r="1"/><circle cx="13" cy="7.6" r="1"/></g>'),
    alLeft: p('M3.4 3.4v13.2M6 6h10v3H6zM6 11.600h6v3H6z'), alCenter: p('M10 3.400v2.600M10 9v2.600M10 14.600v2M4.5 6h11v3h-11zM6.5 11.600h7v3h-7z'), alRight: p('M16.6 3.400v13.200M4 6h10v3H4zM8 11.600h6v3H8z'), alTop: p('M3.4 3.400h13.200M6 6h3v10H6zM11.6 6h3v6h-3z'), alMiddle: p('M3.4 10H6M9 10h2.600M14.6 10h2M6 4.500h3v11H6zM11.6 6.500h3v7h-3z'), alBottom: p('M3.4 16.600h13.200M6 4h3v10H6zM11.6 8h3v6h-3z'),
    spreadX: p('M3.4 3.400v13.200M16.6 3.400v13.200M8 6h4v8H8z'), spreadY: p('M3.4 3.400h13.200M3.4 16.600h13.200M6 8h8v4H6z'), front: p('M7 7h9.600v9.600H7z', '<path fill="currentColor" d="M3 3h9v9H3z"/>'), back: p('M3.4 3.400H13V13H3.400z', '<path fill="currentColor" opacity=".35" d="M8 8h9v9H8z"/>'), forward: p('M10 16V4.500M5.5 9 10 4.5 14.5 9'), backward: p('M10 4v11.500M5.5 11l4.5 4.5 4.5-4.5'), flipH: p('M10 3v14M7.4 5.500v9L3 14.500zM12.6 5.500v9l4.4 0z'), flipV: p('M3 10h14M5.5 7.400h9L14.5 3zM5.5 12.600h9l0 4.400z'),
    top: p('M3.5 3.600h13M10 16V7M6.6 10.2 10 6.800l3.4 3.4'), middle: p('M3.5 10h13M10 2.600v4M8 5l2 2 2-2M10 17.400v-4M8 15l2-2 2 2'), bottom: p('M3.5 16.400h13M10 4v9M6.6 9.800l3.4 3.4 3.4-3.4'), remove: ICON.deleted, fuller: p('M3.6 7.4V3.600h3.8M12.6 3.600h3.8v3.800M16.4 12.600v3.800h-3.800M7.4 16.400H3.600v-3.800'), before: ICON.back, eye: p('M2.6 10S5.3 5.2 10 5.2 17.4 10 17.4 10 14.7 14.8 10 14.8 2.6 10 2.6 10Z', `<circle ${line} cx="10" cy="10" r="2.2"/>`),
  };
  const pic = (name) => h('span', { class: 'icon', html: DRAW[name] || ICON[name] });
  const key = (s) => (MAC ? s.replace('Ctrl+', '⌘').replace('Alt+', '⌥').replace('Shift+', '⇧') : s);
  const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 44, 54, 66, 80, 96, 120];
  const still = () => quiet.matches;
  const mine = 'button:not(:disabled), input, select, textarea, [tabindex="0"]';

  class Around {
    static more = [];
    constructor(desk) {
      Object.assign(this, { desk, ui: tools });
      desk.around = this; this.hand = Hand.on;
      const stage = this.stage = new Stage(desk);
      this.bar = h('div', { class: 'sl-bar', role: 'toolbar', 'aria-label': 'Slide' });
      this.main = h('div', { class: 'sl-main' });
      this.main.append(stage.area);
      this.spoken = h('div', { class: 'sl-aside', 'aria-live': 'polite' });
      desk.root.append(this.bar, this.main, this.spoken);
      desk.root.classList.toggle('readonly', desk.readonly); desk.root.classList.toggle('sl-hand', this.hand);
      this.build();
      this.bar.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // the text keeps the cursor
      this.bar.addEventListener('keydown', (e) => {
        const all = [...this.bar.querySelectorAll('button:not(:disabled)')].filter((b) => b.offsetParent), i = all.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key];
        if (to !== undefined && i >= 0) { e.preventDefault(); e.stopPropagation(); this.roam(all[(to + all.length) % all.length], true); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.back(); }
      });
      desk.on('selection', () => this.soon()); desk.on('changed', () => this.soon()); desk.on('tool', () => this.soon());
      desk.on('says', (t) => this.say(t)); desk.on('spoken', (t) => { this.spoken.textContent = t; });
      desk.on('menu', (near, at) => this.context(near, at));
      desk.on('picture', (id) => { desk.select([id]); this.pickPic(); });
      desk.on('new', () => this.newSlide());
      desk.on('scrolled', () => { if (this.popped?.floats) this.shut(); });
      desk.on('close', () => { this.shut(); this.observer?.disconnect(); });
      desk.on('changed', () => this.left());
      desk.keys = (e, k, mod, writing) => this.keyed(e, k, mod, writing);
      desk.listen(document, 'pointerdown', (e) => { if (this.popped && !this.popped.contains(e.target) && !this.popped.from?.contains?.(e.target)) { this.shut(); if (this.hand && desk.root.contains(e.target)) this.only(e); } }, { capture: true });
      desk.listen(desk.root, 'keydown', (e) => {
        if (e.key === 'Escape' && (this.popped || this.find)) { e.preventDefault(); e.stopPropagation(); if (this.popped) { this.shut(); this.back(); } else this.findShut(); return; }
        if (e.target.closest('dialog') || e.isComposing) return;
        const mod = MAC ? e.metaKey : e.ctrlKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if (e.target.closest('input, select, textarea') && !(mod && 'fhp'.includes(k)) && k !== 'F5') return;
        if (this.keyed(e, k, mod, false)) { e.preventDefault(); e.stopPropagation(); }
      });
      for (const n of ['beforecopy', 'beforecut', 'beforepaste']) desk.listen(desk.root, n, (e) => { if (!e.target.closest('input, textarea, .sl-writes')) e.preventDefault(); });
      desk.listen(document, 'copy cut paste', (e) => this.clipboard(e));
      desk.on('sized', () => { if (this.find) this.hits(); });
      for (const f of Around.more) f.call(this, desk);
    }
    listing() { return !!document.activeElement?.closest?.('.sl-list'); }
    /** Back to where one was working. */
    back() { if (this.desk.writer) this.desk.writer.focus(); else this.stage.focus(); }

    // ---- the bar ----------------------------------------------------------------------------------------------------------------

    build() {
      if (this.hand) { this.handBar(); return; }
      const { desk } = this, b = (name, label, act, k, o = {}) => h('button', { type: 'button', 'aria-label': label, title: k ? `${label}  ${key(k)}` : label, 'data-do': name, tabindex: -1, onclick: (e) => act(e.currentTarget, e), ...o }, pic(o.draw || name));
      const list = (name, label, act, k, o) => { const e = b(name, label, act, k, { 'aria-haspopup': 'true', 'aria-expanded': 'false', ...o }); e.append(h('span', { class: 'icon down', html: DRAW.down })); return e; };
      const words = (name, label, act, o) => h('button', { type: 'button', class: 'worded', 'data-do': name, tabindex: -1, onclick: (e) => act(e.currentTarget), ...o }, label);
      const drop = (cls, name, label, act) => h('button', { type: 'button', class: cls, 'data-do': name, 'aria-label': label, title: label, 'aria-haspopup': 'true', 'aria-expanded': 'false', tabindex: -1, onclick: (e) => act(e.currentTarget) }, h('span', {}, ''), h('span', { class: 'icon down', html: DRAW.down }));
      const part = (name, ...kids) => { const e = h('div', { class: 'part', role: 'group', 'data-part': name }, kids); this.parts[name] = e; return e; }, state = { 'aria-pressed': 'false' }, insert = (kind) => (e, ev) => this.tool({ kind }, ev);
      this.parts = {}; this.b = {};
      const show = h('button', { type: 'button', class: 'solid', 'data-do': 'show', title: `Present  ${key('Ctrl+F5')}`, tabindex: -1, onclick: () => this.present() }, pic('play'), h('span', {}, 'Present'));
      const end = [h('span', { class: 'gap' }), desk.readonly ? null : b('motion', 'Motion', () => this.panel('motion'), '', state), desk.readonly ? null : b('arrange', 'Arrange', () => this.panel('arrange'), '', state), b('search', 'Find', () => this.findOpen(), 'Ctrl+F'), b('more', 'More', (e) => this.more(e), '', { 'aria-haspopup': 'true' }), show].filter(Boolean);
      if (desk.readonly) this.bar.append(...end);
      else this.bar.append(
        part('start', h('div', { class: 'twin' }, b('new', 'New slide', () => this.newSlide(), 'Ctrl+M', { draw: 'add' }), b('kinds', 'New slide with a layout', (e) => this.layouts(e, (l) => this.newSlide(l)), '', { draw: 'down', 'aria-haspopup': 'true' })), b('undo', 'Undo', () => desk.undo(), 'Ctrl+Z'), b('redo', 'Redo', () => desk.redo(), 'Ctrl+Y')),
        part('insert', b('text', 'Text box', insert('text'), 'T', state), b('picture', 'Picture', () => { desk.select([]); this.pickPic(); }), list('shape', 'Shape', (e) => this.shapes(e), '', state), list('line', 'Line', (e) => this.lineKinds(e), 'L', state), b('table', 'Table', (e) => this.tableSizes(e), '', { 'aria-haspopup': 'true' })),
        part('none', words('layout', 'Layout', (e) => this.layouts(e, (l) => desk.apply(X.setLayout(desk.deck, desk.picked, l)), desk.slide.layout), { 'aria-haspopup': 'true' }), words('ground', 'Background', (e) => this.ground(e), { 'aria-haspopup': 'true' }), words('theme', 'Theme', () => this.panel('theme'), state)),
        part('crop', words('crop', 'Crop', () => { if (this.stage.crop) this.stage.cropOff(); else this.stage.cropOn(desk.sel[0]); this.soon(); }, state), words('swap', 'Replace', () => this.pickPic())),
        part('cells', words('cells', 'Rows and columns', (e) => this.cells(e), { 'aria-haspopup': 'true' })),
        part('look', b('fill', 'Fill', (e) => this.fills(e), '', { 'aria-haspopup': 'true' }), b('stroke', 'Line color', (e) => this.strokes(e), '', { 'aria-haspopup': 'true' }), b('weight', 'Line style', (e) => this.weights(e), '', { 'aria-haspopup': 'true' })),
        part('type', drop('wide', 'face', 'Typeface', (e) => this.faces(e)), drop('small', 'size', 'Text size', (e) => this.sizes(e)), b('bold', 'Bold', () => this.toggle('bold'), 'Ctrl+B', state), b('slant', 'Italic', () => this.toggle('slant'), 'Ctrl+I', state), b('underline', 'Underline', () => this.toggle('u'), 'Ctrl+U', state), b('ink', 'Text color', (e) => this.inks(e), '', { 'aria-haspopup': 'true' }), list('left', 'Alignment', (e) => this.aligns(e)), b('bullet', 'Bulleted list', () => this.lists('bullet'), 'Ctrl+Shift+8', state), b('number', 'Numbered list', () => this.lists('number'), 'Ctrl+Shift+7', state), b('link', 'Link', () => this.link(), 'Ctrl+K')),
        ...end);
      for (const e of this.bar.querySelectorAll('[data-do]')) this.b[e.dataset.do] = e;
      this.roam(this.bar.querySelector('button'));
    }
    /** Tab enters the bar once, and the arrows move inside of it. */
    roam(e, focus) { for (const o of this.bar.querySelectorAll('[tabindex="0"]')) o.tabIndex = -1; e.tabIndex = 0; if (focus) { e.focus(); e.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } }
    soon() { this.waits ||= requestAnimationFrame(() => { this.waits = 0; if (!this.desk.shut) this.refresh(); }); }
    refresh() {
      if (this.hand) { this.handRefresh(); this.tell('refresh'); return; }
      const { desk, b, stage } = this, list = desk.objects, kinds = new Set(list.map((o) => o.kind)), one = list.length === 1 && list[0], put = (e, v) => { if (e.textContent !== v) e.textContent = v; }, press = (n, v) => b[n]?.setAttribute('aria-pressed', String(!!v));
      if (!desk.readonly) {
        const worded = list.some((o) => o.text || o.table), { parts } = this;
        if (this.bar.classList.toggle('picked', !!list.length) !== this.had) { this.had = !!list.length; this.bar.scrollLeft = 0; }
        parts.none.hidden = !!list.length; parts.look.hidden = !list.length; parts.type.hidden = !worded; parts.crop.hidden = !(one && one.kind === 'pic' && one.a.pic); parts.cells.hidden = !(one && one.kind === 'table' && desk.writer);
        b.undo.disabled = !desk.undos.length; b.redo.disabled = !desk.redos.length;
        b.fill.hidden = !list.some((o) => ['shape', 'text'].includes(o.kind) || (o.kind === 'table' && desk.writer)); b.stroke.hidden = b.weight.hidden = !list.some((o) => ['shape', 'text', 'line', 'pic'].includes(o.kind)) || kinds.has('table');
        press('text', stage.tool?.kind === 'text'); press('shape', stage.tool?.kind === 'shape'); press('line', stage.tool?.kind === 'line'); press('crop', !!stage.crop);
        if (list.length) { const a = list[0].a, css = (v) => (v && v !== 'none' ? T.colour(desk.deck, Array.isArray(v) ? v[1] : v) : 'transparent'); b.fill.style.setProperty('--with', css(one?.kind === 'table' ? this.cellLook()?.paint : a.fill)); b.stroke.style.setProperty('--with', css(a.stroke)); }
        if (worded) {
          const n = this.now(), al = n.para.align || n.style.align || 'left', name = T.FACES.find(([k]) => k === n.face)?.[1] || n.face;
          put(b.face.firstChild, name); put(b.size.firstChild, String(n.pt));
          press('bold', n.bold); press('slant', n.slant); press('underline', n.u); press('bullet', n.para.list === 'bullet'); press('number', n.para.list === 'number');
          b.ink.style.setProperty('--with', T.colour(desk.deck, n.ink));
          if (this.al !== al) { this.al = al; b.left.firstChild.innerHTML = DRAW[al]; }
        }
        press('motion', this.side?.name === 'motion'); press('arrange', this.side?.name === 'arrange'); press('theme', this.side?.name === 'theme');
      }
      if (this.bar.scrollWidth <= this.bar.clientWidth) this.bar.scrollLeft = 0;
      this.tell('refresh');
    }
    /** Lets the lists, panels and notes know. */
    hear(name, f) { ((this.ears ??= {})[name] ??= []).push(f); }
    tell(name, ...a) { for (const f of this.ears?.[name] || []) f(...a); }

    say(text) {
      this.says?.remove();
      const t = h('div', { class: 'sl-says', role: 'status' }, h('div', { class: 'toast' }, h('span', {}, text)));
      this.says = t;
      this.desk.root.append(t);
      if (!still()) t.firstChild.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: EASE });
      setTimeout(() => { if (still()) t.remove(); else t.firstChild.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140 }).onfinish = () => t.remove(); }, Math.max(4200, text.length * 60));
    }

    // ---- menus --------------------------------------------------------------------------------------------------------------------

    shut() { const l = this.popped; if (!l) return; this.popped = null; l.from?.setAttribute?.('aria-expanded', 'false'); l.remove(); }
    pop(near, content, { floats, focus = true, end } = {}) {
      this.shut();
      const r = near.getBoundingClientRect ? near.getBoundingClientRect() : near, e = h('div', { class: 'sl-pop' }, content);
      e.from = near.getBoundingClientRect ? near : null; e.floats = floats;
      if (e.from?.hasAttribute?.('aria-haspopup')) e.from.setAttribute('aria-expanded', 'true');
      this.popped = e;
      this.desk.root.append(e);
      if (this.hand) { e.floats = false; Hand.sheet(e, () => { if (this.popped === e) { this.shut(); this.back(); } }); if (focus) (e.querySelector('.sl-ask input') || e.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true }); return e; }
      const w = e.offsetWidth, t = e.offsetHeight, up = r.bottom + 6 + t > innerHeight - 8 && r.top - t - 6 > 8;
      Object.assign(e.style, { left: `${Math.max(8, Math.min(end ? r.right - w : r.left, innerWidth - w - 8))}px`, top: `${Math.max(8, up ? r.top - t - 6 : Math.min(r.bottom + 6, innerHeight - t - 8))}px`, transformOrigin: `${end ? w - 16 : 16}px ${up ? '100%' : '0'}` });
      if (!still()) e.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
      if (focus) (e.querySelector('input:not([type=color]), [aria-pressed=true], button.on') || e.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
      return e;
    }
    /** Opens what belongs to a button, or closes it if it's open. */
    twice(near) { if (this.popped?.from === near && near.isConnected) { this.shut(); this.back(); return true; } return false; }
    /** Lines as [text, what to do, { on, keys, off, stays }], or null for a line between. */
    menu(near, lines, o) {
      if (this.twice(near)) return;
      const box = h('div', { class: 'sl-menu', role: 'menu' }, lines.filter((l) => l !== false && !(this.hand && l?.[2]?.off)).map((l) => (l ? h('button', { type: 'button', role: 'menuitem', disabled: l[2]?.off, class: [l[2]?.class, l[2]?.on && 'on'].filter(Boolean).join(' ') || null, style: l[2]?.style, onclick: () => { this.shut(); if (!l[2]?.stays) this.back(); l[1](near); } }, l[2]?.icon && pic(l[2].icon), l[2]?.on ? h('span', {}, l[0]) : l[0], !this.hand && l[2]?.keys && h('small', {}, key(l[2].keys))) : h('hr'))));
      box.addEventListener('keydown', (e) => {
        const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), n = all.length;
        const to = { ArrowDown: i + 1, ArrowUp: i - 1 + n, Home: 0, End: n - 1 }[e.key] ?? (e.key.length === 1 && !e.ctrlKey && !e.metaKey ? all.findIndex((_, k) => all[(i + 1 + k) % n].textContent.toLowerCase().startsWith(e.key.toLowerCase())) + i + 1 : undefined);
        if (e.key === 'Tab') { e.preventDefault(); this.shut(); this.back(); } else if (to !== undefined && to > -1) { e.preventDefault(); e.stopPropagation(); all[to % n]?.focus(); }
      });
      return this.pop(near, box, o);
    }
    /** Small buttons in rows, where the arrows go in all four directions. */
    grid(box, wide) {
      box.addEventListener('keydown', (k) => { const l = [...box.querySelectorAll('button')], i = l.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + wide, ArrowUp: i - wide }[k.key]; if (to !== undefined && i >= 0) { k.preventDefault(); k.stopPropagation(); l[Math.max(0, Math.min(l.length - 1, to))].focus(); } });
      return box;
    }
    dialog(title, ...kids) {
      this.shut();
      const box = h('dialog', { class: 'box', 'aria-label': title }, h('h2', {}, title), kids);
      this.desk.root.append(box);
      box.addEventListener('close', () => { box.remove(); if (!this.desk.shut) this.back(); });
      box.addEventListener('cancel', (e) => e.stopPropagation());
      box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); box.close(); } });
      box.addEventListener('pointerdown', (e) => { const r = box.getBoundingClientRect(); if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close(); });
      box.showModal();
      return box;
    }

    /** What a PowerPoint file had that isn't here is said above the slide until somebody has read it. */
    left() {
      const { missed } = this.desk.deck;
      if (!missed) { this.strip?.remove(); this.strip = null; return; }
      if (this.strip) return;
      const list = () => this.dialog('Not everything came along', h('p', {}, 'The PowerPoint file has some things that Slides doesn’t have, or keeps in a simpler way. They are still in the file you opened.'), h('ul', { class: 'sl-missed' }, missed.map((m) => h('li', {}, m[0].toUpperCase() + m.slice(1)))), h('div', { class: 'actions end' }, h('button', { class: 'solid', type: 'button', onclick: (e) => e.target.closest('dialog').close() }, 'OK')));
      this.main.prepend(this.strip = h('div', { class: 'sl-strip', role: 'status' }, h('span', {}, 'Some things in the PowerPoint file couldn’t be brought along as they were.'), h('button', { class: 'quiet', type: 'button', onclick: list }, 'Show them'), h('button', { class: 'quiet', type: 'button', onclick: () => { this.desk.noticed(); this.back(); } }, 'Hide')));
    }

    // ---- new things -----------------------------------------------------------------------------------------------------------------

    newSlide(layout) {
      const { desk } = this, now = T.layoutOf(desk.deck, desk.slide), kind = layout || (now.a.kind === 'title' || now.a.kind === 'section' ? T.layoutsOf(desk.deck).find(([id]) => T.layoutOf(desk.deck, id).a.kind === 'content')?.[0] || 'content' : desk.slide.layout), s = X.newSlide(desk.deck, kind);
      desk.tell('unwrite');
      desk.apply(X.insert(desk.deck, desk.index + 1, s), { now: s.id });
      this.stage.focus();
      const first = s.objects.find((o) => o.text);
      if (first && !matchMedia('(pointer: coarse)').matches) desk.select([first.id]);
    }
    /** With the keyboard it goes right to the middle, and with the mouse you draw it. */
    tool(t, e) { if (this.hand) { this.stage.place(t); return; } if (this.stage.tool?.kind === t.kind && !t.form) { this.stage.take(null); return; } if (e && e.detail === 0) this.stage.place(t); else this.stage.take(t); }
    pickPic() { const { desk } = this, i = h('input', { type: 'file', accept: 'image/*', multiple: desk.objects.length === 1 ? null : true, onchange: () => { this.stage.focus(); this.stage.addPics([...i.files]); } }); i.click(); }
    shapes(near) {
      if (this.twice(near)) return;
      const box = this.grid(h('div', { class: 'sl-shapes' }, G.OFFERED.map((f) => { const wide = ['rect', 'roundRect', 'parallelogram', 'rightArrow', 'leftArrow', 'leftRightArrow', 'chevron', 'homePlate', 'wedgeRoundRectCallout', 'wedgeEllipseCallout', 'cloud', 'trapezoid'].includes(f), thin = ['leftBrace', 'rightBrace', 'can', 'upArrow', 'downArrow'].includes(f), w = thin ? 11 : 20, t = wide ? 14 : 20, { d, over } = G.outline({ form: f, ...(f.includes('Callout') ? { adj: [-0.208, 0.72] } : {}) }, w, wide && f.includes('Callout') ? 12 : t); return h('button', { type: 'button', 'aria-label': G.FORMS[f].title, title: G.FORMS[f].title, onclick: (e) => { this.shut(); this.tool({ kind: 'shape', form: f }, e); if (e.detail) this.stage.focus(); } }, h('span', { class: 'icon', html: `<svg viewBox="${-(24 - w) / 2} ${-(24 - t) / 2} 24 24"><path ${line.replace('1.6', '1.3')} d="${d}${over || ''}"/></svg>` })); })), 8);
      this.pop(near, box);
    }
    lineKinds(near) {
      if (this.twice(near)) return;
      const all = [['Line', {}], ['Arrow', { end: 'arrow' }], ['Arrow both ways', { start: 'arrow', end: 'arrow' }], ['Elbow', { bend: 'elbow' }], ['Elbow with an arrow', { bend: 'elbow', end: 'arrow' }], ['Curve', { bend: 'curve' }], ['Curve with an arrow', { bend: 'curve', end: 'arrow' }]];
      this.pop(near, this.menuBox(all.map(([n, a]) => [n, (e) => this.tool({ kind: 'line', form: n, a }, e), lineIcon(a)])));
    }
    menuBox(lines) { const box = h('div', { class: 'sl-menu', role: 'menu' }, lines.map(([n, f, icon, on]) => h('button', { type: 'button', role: 'menuitem', class: on ? 'on' : null, onclick: (e) => { this.shut(); f(e); } }, h('span', { class: 'icon', html: icon }), h('span', {}, n)))); return this.grid(box, 1); }
    /** How many rows and columns, by moving over a small grid. The arrow keys do it too. */
    tableSizes(near) {
      if (this.twice(near)) return;
      let r = 3, c = 3;
      const cells = Array.from({ length: 64 }, () => h('b')), says = h('p', { 'aria-live': 'polite' }), show = () => { cells.forEach((b, i) => { b.className = i % 8 < c && Math.floor(i / 8) < r ? 'on' : ''; }); says.textContent = `${c} by ${r}`; };
      const put = () => { this.shut(); this.stage.addTable(r, c); }, grid = h('div', { tabindex: 0, role: 'application', 'aria-label': 'Columns and rows' }, cells), box = h('div', { class: 'sl-sizes' }, grid, says);
      grid.addEventListener('pointermove', (e) => { const i = cells.indexOf(e.target); if (i >= 0) { c = i % 8 + 1; r = Math.floor(i / 8) + 1; show(); } });
      grid.addEventListener('click', (e) => { const i = cells.indexOf(e.target); if (i >= 0) { c = i % 8 + 1; r = Math.floor(i / 8) + 1; } put(); });
      grid.addEventListener('keydown', (e) => { const d = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); r = Math.max(1, Math.min(8, r + d[0])); c = Math.max(1, Math.min(8, c + d[1])); show(); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); put(); } });
      show();
      this.pop(near, box);
      grid.focus();
    }
    /** The layouts as small slides, drawn with the theme of the deck. */
    layouts(near, act, now) {
      if (this.twice(near)) return;
      const { desk } = this, { deck } = desk, box = this.grid(h('div', { class: 'sl-layouts' }), 3), wide = this.hand ? (innerHeight < 500 ? 136 : Math.floor((Math.min(innerWidth, 640) - 76) / 3)) : innerWidth < 440 ? 96 : 116;
      for (const [id, name] of T.layoutsOf(deck)) {
        const thumb = h('div', { class: 'mini', style: `width:${wide}px;height:${Math.round(wide * deck.size[1] / deck.size[0])}px` }), s = X.newSlide(deck, id);
        box.append(h('button', { type: 'button', 'aria-label': name, 'aria-pressed': String(id === now), onclick: () => { this.shut(); this.back(); act(id); } }, thumb, h('span', {}, name)));
        s.objects = s.objects.map((o) => (o.text ? { ...o, text: o.a.role === 'title' ? F.text('Title') : /^body/.test(o.a.role) ? F.text('What there is to say', 'What follows from it', 'And what comes next') : F.text('A line below it') } : o));
        thumb.draws = () => D.small(thumb, deck, s, 0, wide, { url: desk.url, edit: false });
      }
      this.pop(near, box);
      for (const e of box.querySelectorAll('.mini')) e.draws();
    }

    // ---- colours ---------------------------------------------------------------------------------------------------------------------------

    /** The colours of the theme with lighter and darker ones, and any other. `two` offers colours that run into each other. */
    colours(near, now, set, { none, two, more } = {}) {
      if (this.twice(near)) return;
      const { deck } = this.desk, flat = Array.isArray(now) ? now[1] : now, box = h('div', { class: 'sl-colours' });
      const pick = (v) => { this.shut(); set(v); this.back(); }, name = (c, t) => `${T.SLOT_NAMES[c]}${t ? `, ${t} %` : ''}`;
      const swatches = (chosen, f) => this.grid(h('div', { class: 'grid' }, ['', '~30', '~60', '~80'].flatMap((t) => T.SLOTS.map((c) => h('button', { type: 'button', 'aria-label': name(c, t.slice(1)), title: name(c, t.slice(1)), 'aria-pressed': String(chosen === c + t), style: `background:${T.colour(deck, c + t)}`, onclick: () => f(c + t) })))), T.SLOTS.length);
      const other = (chosen, f) => { const hex = h('input', { type: 'text', value: T.colour(deck, chosen && chosen !== 'none' ? chosen : 'a1'), 'aria-label': 'Color as a number', spellcheck: 'false', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = F.hex(hex.value.trim().replace(/^#?/, '#')); if (v) f(v); } } }), well = h('input', { type: 'color', value: hex.value, 'aria-label': 'Any color', onchange: () => f(well.value), oninput: () => { hex.value = well.value; } }); return h('div', { class: 'other' }, well, hex); };
      const plain = () => { box.replaceChildren(...[swatches(flat, pick), other(flat, pick), none && h('button', { type: 'button', class: 'plainly', 'aria-pressed': String(!now || now === 'none'), onclick: () => pick(none[1]) }, none[0]), two && h('button', { type: 'button', class: 'plainly', onclick: () => runs() }, 'Two colors'), more].filter(Boolean)); };
      const runs = () => {
        const g = Array.isArray(now) ? [...now] : [90, flat && flat !== 'none' ? flat : 'a1', flat && flat !== 'none' && !flat.includes('~') && flat[0] !== '#' ? flat + '~60' : 'a2'];
        let which = 1;
        const draw = () => {
          const ends = h('div', { class: 'ends' }, [1, 2].map((i) => h('button', { type: 'button', 'aria-label': i === 1 ? 'First color' : 'Second color', 'aria-pressed': String(which === i), style: `background:${T.colour(deck, g[i])}`, onclick: () => { which = i; draw(); } })), [[90, 'Left to right', '→'], [180, 'Top to bottom', '↓'], [135, 'To the lower corner', '↘'], [45, 'To the upper corner', '↗']].map(([a, n, t]) => h('button', { type: 'button', class: 'dir', 'aria-label': n, title: n, 'aria-pressed': String(g[0] === a), onclick: () => { g[0] = a; set([...g]); draw(); } }, t)));
          const f = (v) => { g[which] = v; set([...g]); draw(); };
          box.replaceChildren(ends, swatches(g[which], f), other(g[which], f), h('button', { type: 'button', class: 'plainly', onclick: () => { pick(g[1]); } }, 'One color'));
        };
        if (!Array.isArray(now)) set([...g]);
        draw();
        box.querySelector('button').focus();
      };
      if (two && Array.isArray(now)) { this.pop(near, box); runs(); } else { plain(); this.pop(near, box, { focus: false }); (box.querySelector('[aria-pressed=true]') || box.querySelector('button')).focus({ preventScroll: true }); }
    }
    props(c, how) { const { desk } = this; desk.apply(X.props(desk.deck, desk.now, desk.sel, c), { how }); }
    cellLook() { const w = this.desk.writer; return w?.table ? E.cellLook(w.doc, w.sel) : null; }
    fills(near) {
      const { desk } = this, o = desk.objects.find((x) => x.kind !== 'pic' && x.kind !== 'line');
      if (o?.kind === 'table') { this.colours(near, this.cellLook()?.paint, (v) => desk.writer.apply(this.cellPaint(v)), { none: ['No fill', undefined] }); return; }
      this.colours(near, o?.a.fill, (v) => this.props((x) => (x.kind === 'line' || x.kind === 'pic' ? {} : { fill: v, clear: undefined })), { none: ['No fill', undefined], two: true });
    }
    cellPaint(v) { const { writer: w } = this.desk; return E.lookCells(w.doc, w.sel, { paint: v }); }
    strokes(near) { const o = this.desk.objects[0], line = o?.kind === 'line'; this.colours(near, o?.a.stroke, (v) => this.props((x) => ({ stroke: v || undefined, ...(v && !x.a.thick ? { thick: 2 } : {}) })), line ? {} : { none: ['No line', undefined] }); }
    weights(near) {
      if (this.twice(near)) return;
      const { desk } = this, a = desk.objects[0].a, isLine = desk.objects.every((o) => o.kind === 'line'), put = (c) => () => this.props((o) => ({ ...c, ...(o.a.stroke ? {} : { stroke: 'ink' }) })), row = (label, all) => h('div', { class: 'lane', role: 'group', 'aria-label': label }, h('span', {}, label), h('div', { class: 'set' }, all.map(([n, c, html, on]) => h('button', { type: 'button', 'aria-label': n, title: n, 'aria-pressed': String(!!on), onclick: () => { put(c)(); this.shut(); this.weights(near); } }, html.startsWith('<') ? h('span', { class: 'icon', html }) : html))));
      const t = a.thick ?? 1.5, ends = (k) => [['None', { [k]: undefined }, '–', !a[k] || a[k] === 'none'], ['Arrow', { [k]: 'arrow' }, lineIcon({ [k]: 'arrow' }), a[k] === 'arrow'], ['Dot', { [k]: 'dot' }, lineIcon({ [k]: 'dot' }), a[k] === 'dot']];
      const box = this.grid(h('div', { class: 'sl-weights' }, row('Thickness', [1, 2, 3, 4.5, 6, 10].map((v) => [`${v} points`, { thick: v }, String(v), v === t])), row('Kind', [['Even', { dash: undefined }, lineIcon({}), !a.dash], ['Dashes', { dash: 'dash' }, lineIcon({ dash: '4 3' }), a.dash === 'dash'], ['Dots', { dash: 'dot' }, lineIcon({ dash: '.1 3.6' }), a.dash === 'dot']]), isLine && row('Start', ends('start')), isLine && row('End', ends('end')), isLine && row('Way', [['Straight', { bend: undefined, adj: undefined }, lineIcon({}), !a.bend], ['Elbow', { bend: 'elbow' }, lineIcon({ bend: 'elbow' }), a.bend === 'elbow'], ['Curve', { bend: 'curve' }, lineIcon({ bend: 'curve' }), a.bend === 'curve']])), 6);
      this.pop(near, box);
    }
    ground(near) {
      const { desk } = this, fill = (v) => desk.apply(X.slideProps(desk.deck, desk.picked, { fill: v, back: v ? undefined : desk.slide.a.back })), file = () => { const i = h('input', { type: 'file', accept: 'image/*', onchange: async () => { try { const q = await clip.picture(i.files[0]), id = F.newId(); desk.apply(X.slideProps({ ...desk.deck, pics: new Map(desk.deck.pics).set(id, { type: q.type, bytes: q.bytes }) }, desk.picked, { back: id, fill: undefined })); } catch (e) { this.say(e.message); } } }); i.click(); };
      this.colours(near, desk.slide.a.fill, fill, { two: true, none: ['As in the theme', undefined], more: h('div', { class: 'also' }, h('button', { type: 'button', class: 'plainly', onclick: () => { this.shut(); file(); } }, 'A picture'), desk.slide.a.back && h('button', { type: 'button', class: 'plainly', onclick: () => { this.shut(); desk.apply(X.slideProps(desk.deck, desk.picked, { back: undefined })); this.back(); } }, 'No picture'), h('button', { type: 'button', class: 'plainly', onclick: () => { this.shut(); const { fill: f, back } = desk.slide.a; desk.apply(X.slideProps(desk.deck, desk.deck.slides.map((s) => s.id), { fill: f, back })); this.say('Every slide has this background now'); this.back(); } }, 'Use it on every slide')) });
    }

    // ---- text -----------------------------------------------------------------------------------------------------------------------------------

    /** How the text looks where the cursor is, or in the first selected object. */
    now() {
      const { desk, stage } = this, w = desk.writer, o = w ? desk.slide.objects.find((x) => x.id === w.id) || null : desk.objects.find((x) => x.text || x.table);
      const blocks = o ? o.text || o.table.rows.flatMap((r) => r.cells.flat()) : [], para = w ? w.para() : blocks.find((q) => q.runs.length) || blocks[0], look = w ? w.now() : para?.runs[0]?.a || {}, style = o ? stage.styleAt(desk.slide, o, para) : { size: 14, weight: 400, face: 'sans', ink: 'ink', align: 'left', line: 1.3 };
      return { para: para?.a || {}, look, style, bold: look.bold ?? (style.weight >= 600 ? 1 : 0), slant: look.slant ?? (style.i ? 1 : 0), u: look.u, ink: look.ink || style.ink, face: look.face || style.face, pt: look.pt || T.sizeAt(style, para?.a.level) };
    }
    look(c, how) { const { desk } = this; if (desk.writer) desk.writer.look(c); else desk.apply(X.change(desk.deck, desk.now, desk.sel, (o) => X.lookAll(o, c)), { how }); }
    paras(c) { const { desk } = this; if (desk.writer) desk.writer.paras(c); else desk.apply(X.change(desk.deck, desk.now, desk.sel, (o) => X.shapeAll(o, c))); }
    toggle(name) {
      const { desk } = this, n = this.now(), base = name === 'bold' ? n.style.weight >= 600 : name === 'slant' ? !!n.style.i : false;
      if (desk.writer) { desk.writer.toggle(name); return; }
      const on = !n[name];
      this.look({ [name]: on === base ? undefined : name === 'u' ? 1 : on ? 1 : 0 });
    }
    lists(kind) { const { desk } = this; if (desk.writer) { desk.writer.do('toggleList', kind); return; } const on = this.now().para.list === kind; this.paras((a) => ({ list: on ? undefined : kind, level: on ? undefined : a.level })); }
    faces(near) {
      const now = this.now(), { deck } = this.desk, used = new Set(T.FACES.map(([k]) => k)), extra = new Set();
      for (const s of deck.slides) for (const o of s.objects) for (const q of o.text || []) for (const r of q.runs) if (r.a.face && !used.has(r.a.face)) extra.add(r.a.face);
      this.menu(near, [...T.FACES, ...[...extra].slice(0, 12).map((f) => [f, f])].map(([k, n]) => [n, () => this.look({ face: k === now.style.face ? undefined : k }), { on: k === now.face, style: `font-family:${T.css(k)}` }]));
    }
    sizes(near) {
      const now = this.now(), base = T.sizeAt(now.style, now.para.level), set = (n) => { this.shut(); if (n >= 4 && n <= 400) this.look({ pt: n === base ? undefined : n }); this.back(); };
      const input = h('input', { type: 'text', inputmode: 'decimal', value: String(now.pt), 'aria-label': 'Text size', onkeydown: (k) => { if (k.key === 'Enter') { k.preventDefault(); set(Math.round(parseFloat(input.value.replace(',', '.')) * 2) / 2); } } });
      if (this.menu(near, SIZES.map((n) => [String(n), () => set(n), { on: n === now.pt }]))) { this.popped.firstChild.prepend(h('div', { class: 'sl-size' }, input)); this.popped.firstChild.classList.add('narrow'); input.focus({ preventScroll: true }); input.select(); }
    }
    grow(d) {
      const { desk } = this, next = (n) => (d > 0 ? SIZES.find((s) => s > n) || Math.min(400, n + 20) : SIZES.findLast((s) => s < n) || Math.max(4, n - 1)), n = this.now();
      if (desk.writer) { if (E.shut(desk.writer.sel)) desk.writer.look({ pt: next(n.pt) }); else desk.writer.apply(E.letters(desk.writer.doc, desk.writer.sel, (a) => ({ pt: next(a.pt || n.pt) }))); return; }
      desk.apply(X.change(desk.deck, desk.now, desk.sel, (o, s) => X.paras(o, (q) => { const base = T.sizeAt(this.stage.styleAt(s, o, q), q.a.level); return F.para(q.id, q.a, F.docs.join(q.runs.map((r) => F.run(r.t, F.look({ ...r.a, pt: next(r.a.pt || base) }))))); })), { how: 'size' });
    }
    inks(near) { const n = this.now(); this.colours(near, n.ink, (v) => this.look({ ink: v }), { none: ['Usual color', undefined], more: h('div', { class: 'marks' }, h('span', {}, 'Highlight'), [['None', undefined], ['Yellow', '#fff3a3'], ['Green', '#cdeed6'], ['Blue', '#d3e4ff'], ['Pink', '#fcd9e6']].map(([t, v]) => h('button', { type: 'button', 'aria-label': `Highlight ${t.toLowerCase()}`, title: t, 'aria-pressed': String((n.look.mark || undefined) === v), class: v ? null : 'no', style: v ? `background:${v}` : null, onclick: () => { this.shut(); this.look({ mark: v }); } }))) }); }
    aligns(near) {
      const n = this.now(), al = n.para.align || n.style.align, set = (v) => () => this.paras({ align: v === n.style.align ? undefined : v }), line = n.para.line || n.style.line, gap = (v) => () => this.paras({ line: v });
      const o = this.desk.objects.find((x) => x.text), at = o && (o.a.across || n.style.across), up = (v) => () => this.props({ across: v });
      this.menu(near, [['Left', set('left'), { on: al === 'left', icon: 'left', keys: 'Ctrl+Shift+L' }], ['Center', set('center'), { on: al === 'center', icon: 'center', keys: 'Ctrl+Shift+E' }], ['Right', set('right'), { on: al === 'right', icon: 'right', keys: 'Ctrl+Shift+R' }], ['Justified', set('justify'), { on: al === 'justify', icon: 'justify', keys: 'Ctrl+Shift+J' }], ...(o ? [null, ['Top', up('top'), { on: at === 'top', icon: 'top' }], ['Middle', up('middle'), { on: at === 'middle', icon: 'middle' }], ['Bottom', up('bottom'), { on: at === 'bottom', icon: 'bottom' }]] : []), null, ...[['Close lines', 1], ['Usual lines', undefined], ['Open lines', 1.6], ['Double lines', 2]].map(([t, v]) => [t, gap(v), { on: v ? line === v : ![1, 1.6, 2].includes(line) }])]);
    }
    /** Links some words, or a whole object, with an address or a slide. */
    link() {
      const { desk } = this, w = desk.writer, sel = w?.sel, [one] = desk.objects;
      if (desk.readonly || (!w && !one)) return;
      const now = (w ? w.now().link : one.a.link) || '', { slides } = desk.deck, title = (s) => `${slides.indexOf(s) + 1}. ${F.titleOf(s) || 'Slide'}`, named = (v) => { const s = slides.find((x) => '#' + x.id === v); return s ? title(s) : ''; };
      const input = h('input', { type: 'text', inputmode: 'url', value: now[0] === '#' ? named(now) : now, placeholder: 'Address, or a slide', 'aria-label': 'Address', spellcheck: 'false', autocapitalize: 'off' }), list = h('div', { class: 'sl-menu inner' });
      const fill = () => { const v = input.value.trim().toLowerCase(), all = F.docs.link(v) ? [] : slides.filter((s) => v === '' || input.value === named(now) || title(s).toLowerCase().includes(v)).slice(0, 7); list.replaceChildren(...all.map((s) => h('button', { type: 'button', onclick: () => save('#' + s.id) }, title(s)))); list.hidden = !all.length; };
      const save = (to) => {
        const v = input.value.trim(), L = F.docs.link, url = to || (now[0] === '#' && v === named(now) ? now : !v ? undefined : L(v) || L(/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(v) ? 'mailto:' + v : /^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(v) ? 'https://' + v : ''));
        if (v && !url) { this.say('Only addresses of web pages and mail can be linked'); return; }
        this.shut();
        if (!w) { this.props({ link: url }); this.stage.focus(); return; }
        w.sel = sel;
        if (E.shut(sel)) { const m = this.around(w); if (m) { w.apply(E.letters(w.doc, m, () => ({ link: url }))); } else if (url) { const t = to ? F.titleOf(slides.find((s) => '#' + s.id === to)) || 'Slide' : v; w.apply(E.type(w.doc, sel, t, F.look({ ...w.now(), link: url }))); } } else w.apply(E.letters(w.doc, sel, () => ({ link: url })));
        w.focus();
      };
      const r = w && getSelection().rangeCount && getSelection().getRangeAt(0).getBoundingClientRect(), near = r && (r.width || r.height) ? r : this.stage.element(desk.sel[0]).getBoundingClientRect();
      input.addEventListener('input', fill); input.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && !list.hidden) { e.preventDefault(); list.firstChild.focus(); } });
      this.grid(list, 1);
      fill();
      this.pop({ left: near.left, right: near.right, top: near.top, bottom: near.bottom }, h('div', {}, h('form', { class: 'sl-ask', onsubmit: (e) => { e.preventDefault(); save(); } }, input, h('button', { class: 'solid' }, now ? 'Change' : 'Link'), now && h('button', { type: 'button', class: 'quiet', onclick: () => { input.value = ''; save(); } }, 'Remove')), list), { floats: true });
      input.select();
    }
    /** The whole link around the cursor. */
    around(w) { const l = w.now().link, b = w.para(); if (!l) return null; let n = 0, a = null, z = 0; for (const r of b.runs) { const end = n + r.t.length; if (r.a.link === l) { if (a === null) a = n; z = end; if (w.sel.h.at <= end && w.sel.h.at >= a) { /* goes on */ } } else if (a !== null) { if (w.sel.h.at <= z) break; a = null; } n = end; } return a === null ? null : { a: { id: b.id, at: a }, h: { id: b.id, at: z } }; }
    cells(near) {
      const { writer: w } = this.desk, o = this.desk.objects[0], t = o.table, act = (name, ...a) => () => w.do(name, ...a), at = E.placeOf(w.doc, w.sel.h.id), lines = (v) => () => this.setTable({ lines: v }), look = this.cellLook() || {};
      this.menu(near, [['Row above', act('addRow', 0)], ['Row below', act('addRow', 1)], ['Column before', act('addColumn', 0)], ['Column after', act('addColumn', 1)], null, ['Delete row', act('dropRow'), { off: t.rows.length < 2 }], ['Delete column', act('dropColumn'), { off: t.cols.length < 2 }], null, ['Join cells', act('joinCells'), { off: E.placeOf(w.doc, w.sel.a.id)?.c === at.c && E.placeOf(w.doc, w.sel.a.id)?.r === at.r }], ['Split cell', act('splitCells'), { off: !E.canSplit?.(w.doc, w.sel) }], ['Same width for all columns', () => this.setTable({}, (x) => ({ ...x, cols: x.cols.map((c) => ({ ...c, w: 100 })) }))], null, ...[['Text at the top', 'top'], ['Text in the middle', 'middle'], ['Text at the bottom', 'bottom']].map(([n, v]) => [n, () => w.apply(E.lookCells(w.doc, w.sel, { across: v === 'top' ? undefined : v })), { on: (look.across || 'top') === v }]), null,
        ['First row is a heading', () => this.setTable({ head: t.a.head ? undefined : 1 }), { on: t.a.head }], ['All lines', lines(undefined), { on: !t.a.lines }], ['Lines between rows', lines('rows'), { on: t.a.lines === 'rows' }], ['Striped rows', lines('bands'), { on: t.a.lines === 'bands' }], ['No lines', lines('none'), { on: t.a.lines === 'none' }]]);
    }
    setTable(a, f = (x) => x) { const { desk } = this; desk.apply(X.change(desk.deck, desk.now, desk.sel, (o) => (o.table ? { ...o, table: f({ ...o.table, a: F.table({ ...o.table.a, ...a }) }) } : o))); desk.writer?.focus(); }

    // ---- more --------------------------------------------------------------------------------------------------------------------------------------------

    /** What can be done, under the names that people know from other programs, as [name, lines for a menu]. */
    menus() {
      const { desk, b, stage } = this, list = desk.objects, any = !list.length, k = (s) => key(s), bar = (n) => b[n] && b[n].offsetParent ? b[n] : this.bar, look = (n, name, on, s) => [name, () => { this.toggle(n); this.back(); }, on, null, { keys: s && k(s), off: any && !desk.writer }], now = list.length || desk.writer ? this.now() : null;
      return [
        ['File', [['Slide size', () => this.setup()], ['Print or save as PDF', () => this.print(), false, null, { keys: k('Ctrl+P') }], ['Download as PowerPoint', () => this.download('pptx')]]],
        ['Edit', [['Undo', () => desk.undo(), false, null, { keys: k('Ctrl+Z'), off: !desk.undos.length }], ['Redo', () => desk.redo(), false, null, { keys: k('Ctrl+Y'), off: !desk.redos.length }], '-', ['Double', () => this.double(), false, null, { keys: k('Ctrl+D') }], ['Delete the slide', () => desk.apply(X.removeSlides(desk.deck, desk.picked))], '-', ['Find and replace', () => this.findOpen(true), false, null, { keys: k('Ctrl+H') }]]],
        ['View', [['Present', () => this.present(), false, null, { keys: k('Ctrl+F5') }], ['Present from the start', () => this.present(true)], '-', ['Notes', () => this.notesOn(), this.notesShown()], ['Zoom', () => this.zooms(this.b.more)], ['Fit to window', () => { stage.zoom = 0; stage.size(); }, !stage.zoom], '-', ['Keyboard shortcuts', () => this.shortcuts()]]],
        ['Insert', [['New slide', () => this.newSlide(), false, null, { keys: k('Ctrl+M') }], ['New slide with a layout', () => this.layouts(bar('kinds'), (l) => this.newSlide(l))], '-', ['Text box', () => this.tool({ kind: 'text' }), false, null, { keys: 'T' }], ['Picture', () => { desk.select([]); this.pickPic(); }], ['Shape', () => { desk.select([]); this.refresh(); this.shapes(bar('shape')); }], ['Line', () => { desk.select([]); this.refresh(); this.lineKinds(bar('line')); }], ['Table', () => { desk.select([]); this.refresh(); this.tableSizes(bar('table')); }], '-', ['Slide numbers and footer', () => this.footer()], ['Link', () => this.link(), false, null, { keys: k('Ctrl+K'), off: any && !desk.writer }]]],
        ['Slide', [['Theme', () => this.panel('theme')], ['Layout', () => { desk.select([]); this.refresh(); this.layouts(bar('layout'), (l) => desk.apply(X.setLayout(desk.deck, desk.picked, l)), desk.slide.layout); }], ['Background', () => { desk.select([]); this.refresh(); this.ground(bar('ground')); }], '-', ['Motion', () => this.panel('motion')]]],
        ['Format', [look('bold', 'Bold', now?.bold, 'Ctrl+B'), look('slant', 'Italic', now?.slant, 'Ctrl+I'), look('u', 'Underline', now?.u, 'Ctrl+U'), '-', ...[['bullet', 'Bulleted list', 'Ctrl+Shift+8'], ['number', 'Numbered list', 'Ctrl+Shift+7']].map(([n, name, s]) => [name, () => { this.lists(n); this.back(); }, now?.para.list === n, null, { keys: k(s), off: any && !desk.writer }]), '-', ['Arrange', () => this.panel('arrange')], ['Group', () => this.group(), false, null, { off: list.length < 2 }], '-', ['$$ becomes ₿', () => { Coin.on = !Coin.on; this.back(); }, Coin.on]]],
      ];
    }
    more(near) {
      const { desk } = this, ro = desk.readonly;
      this.menu(near, [ro ? false : ['Theme', () => this.panel('theme'), { stays: true }], ro ? false : ['Slide size', () => this.setup(), { stays: true }], ro ? false : ['Slide numbers and footer', () => this.footer(), { stays: true }], ['Notes', () => this.notesOn(), { on: this.notesShown(), stays: true }], ro ? false : null,
        ro ? false : ['Find and replace', () => this.findOpen(true), { keys: 'Ctrl+H', stays: true }], ['Zoom', () => this.zooms(near), { stays: true }], ['Keyboard shortcuts', () => this.shortcuts(), { stays: true }], null,
        ['Present from the start', () => this.present(true), { stays: true }], ['Print or save as PDF', () => this.print(), { keys: 'Ctrl+P', stays: true }], ['Download as PowerPoint', () => this.download('pptx'), { stays: true }]], { end: true });
    }
    zooms(near) { const { stage } = this; this.menu(near, [['Fit to window', 0], ...[0.5, 0.75, 1, 1.5, 2, 3].map((z) => [`${z * 100} %`, z])].map(([n, z]) => [n, () => { stage.zoom = z; stage.size(); }, { on: stage.zoom === z }]), { end: true }); }
    setup() {
      const { desk } = this, [W, H] = desk.deck.size, box = this.dialog('Slide size', h('p', {}, 'Everything on the slides is moved and scaled to fit.'), h('div', { class: 'sl-choices' }, [['Wide, 16 to 9', [960, 540]], ['16 to 10', [960, 600]], ['4 to 3', [720, 540]], ['Square', [720, 720]], ['Upright, 9 to 16', [540, 960]], ['A4 paper', [842, 595]]].map(([n, s]) => h('button', { type: 'button', 'aria-pressed': String(s[0] === W && s[1] === H), onclick: () => { box.close(); this.resize(s); } }, h('i', { style: `width:${Math.round(s[0] / 26)}px;height:${Math.round(s[1] / 26)}px` }), h('span', {}, n)))), h('div', { class: 'actions end' }, h('button', { class: 'quiet', type: 'button', onclick: () => box.close() }, 'Close')));
    }
    resize([W, H]) {
      const { desk } = this, old = desk.deck, [w, k] = old.size, z = Math.min(W / w, H / k), ox = (W - w * z) / 2, oy = (H - k * z) / 2;
      if (w === W && k === H) return;
      let deck = { ...old, size: [W, H] };
      deck = { ...deck, slides: old.slides.map((s) => X.follow(deck, { ...s, objects: s.objects.map((o) => (o.box ? { ...X.paras(o, (q) => F.para(q.id, q.a, q.runs.map((r) => (r.a.pt ? F.run(r.t, F.look({ ...r.a, pt: Math.max(4, Math.round(r.a.pt * z * 2) / 2) })) : r)))), box: [ox + o.box[0] * z, oy + o.box[1] * z, o.box[2] * z, o.box[3] * z].map(F.round) } : o)) })) };
      desk.apply(deck);
    }
    footer() {
      const { desk } = this, { deck } = desk, on = h('input', { type: 'checkbox', checked: deck.numbers ? true : null }), text = h('input', { type: 'text', value: deck.footer || '', placeholder: 'Nothing', maxlength: 300, 'aria-label': 'Footer' }), here = h('input', { type: 'checkbox', checked: desk.slide.a.bare ? true : null });
      const box = this.dialog('Slide numbers and footer', h('form', { class: 'sl-form', onsubmit: (e) => { e.preventDefault(); const next = { ...desk.deck, numbers: on.checked ? 1 : undefined, footer: text.value.trim() || undefined }; box.close(); desk.apply(X.slideProps(next, desk.picked, { bare: here.checked ? 1 : undefined })); } }, h('label', { class: 'check' }, on, h('span', {}, 'Number on every slide')), h('label', {}, h('span', {}, 'Footer'), text), h('label', { class: 'check' }, here, h('span', {}, desk.picked.length > 1 ? 'Not on the selected slides' : 'Not on this slide')), h('div', { class: 'actions end' }, h('button', { class: 'quiet', type: 'button', onclick: () => box.close() }, 'Cancel'), h('button', { class: 'solid' }, 'Done'))));
    }
    shortcuts() {
      const all = [['New slide', 'Ctrl+M'], ['Duplicate', 'Ctrl+D'], ['Group, ungroup', 'Ctrl+G  Ctrl+Shift+G'], ['To the front, to the back', 'Ctrl+Shift+↑  Ctrl+Shift+↓'], ['Forward, backward', 'Ctrl+↑  Ctrl+↓'], ['Move by a little, by more', '← → ↑ ↓  Shift+←'], ['Turn', 'Alt+←  Alt+→'], ['Next object', 'Tab'], ['Write in it', 'Enter'], ['Stop writing', 'Esc'], ['Bold, italic, underline', 'Ctrl+B  Ctrl+I  Ctrl+U'], ['Larger, smaller', 'Ctrl+Shift+>  Ctrl+Shift+<'], ['List, numbered list', 'Ctrl+Shift+8  Ctrl+Shift+7'], ['Link', 'Ctrl+K'], ['Find, replace', 'Ctrl+F  Ctrl+H'], ['Present', 'Ctrl+F5'], ['While dragging', 'Shift straight or even'], ['', 'Alt a copy, or from the middle'], ['', 'Ctrl without catching on']];
      const box = this.dialog('Keyboard shortcuts', h('dl', { class: 'sl-keys' }, all.flatMap(([n, k]) => [h('dt', {}, n), h('dd', {}, k.split('  ').map((x) => h('kbd', {}, key(x))))])), h('div', { class: 'actions end' }, h('button', { class: 'solid', type: 'button', onclick: () => box.close() }, 'Close')));
    }
    async download(kind) {
      const { desk } = this;
      desk.tell('settle');
      try {
        const out = await Slides.exports[kind](F.write(desk.deck), desk.file.name), a = h('a', { href: URL.createObjectURL(out), download: `${desk.file.name}.${kind}` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        if (out.missed?.length) this.dialog('Not everything came along', h('p', {}, 'PowerPoint doesn’t have these.'), h('ul', { class: 'sl-missed' }, out.missed.map((m) => h('li', {}, m))));
      } catch (e) { this.say(e.message); }
    }
    present(first) { Slides.show(this.desk, { first }); }
    context(near, at) {
      const { desk, stage } = this, list = desk.objects, s = desk.slide, ro = desk.readonly, one = list.length === 1 && list[0], order = (how) => () => desk.apply(X.stack(desk.deck, s.id, desk.sel, how));
      if (ro) return;
      if (this.hand) { this.handMenu(near, at); return; }
      if (!list.length) { this.menu(near, [['Paste', () => this.pasteAgain(at), { off: !this.held, keys: 'Ctrl+V' }], ['Select all', () => desk.select(s.objects.map((o) => o.id)), { keys: 'Ctrl+A' }], null, ['Text box here', () => stage.place({ kind: 'text' }, at), { stays: true }], ['Background', () => this.ground(this.b.ground?.offsetParent ? this.b.ground : near), { stays: true }], ['Theme', () => this.panel('theme'), { stays: true }]]); return; }
      this.menu(near, [['Cut', () => this.hold(true), { keys: 'Ctrl+X' }], ['Copy', () => this.hold(), { keys: 'Ctrl+C' }], ['Paste', () => this.pasteAgain(at), { off: !this.held, keys: 'Ctrl+V' }], ['Duplicate', () => this.double(), { keys: 'Ctrl+D' }], ['Delete', () => desk.apply(stage.removed(desk.sel), { sel: [] }), { keys: 'Del' }], null,
        one?.kind === 'pic' && one.a.pic && ['Crop', () => stage.cropOn(one.id)], one?.kind === 'pic' && one.a.pic && one.a.crop && ['Whole picture', () => this.uncrop(one)], one?.kind === 'pic' && ['Replace picture', () => this.pickPic()],
        ['To the front', order('front'), { keys: 'Ctrl+Shift+↑' }], ['Forward', order('up'), { keys: 'Ctrl+↑' }], ['Backward', order('down'), { keys: 'Ctrl+↓' }], ['To the back', order('back'), { keys: 'Ctrl+Shift+↓' }], null,
        list.length > 1 && ['Group', () => this.group(), { keys: 'Ctrl+G' }], list.some((o) => o.a.group) && ['Ungroup', () => this.group(true), { keys: 'Ctrl+Shift+G' }], ['Link', () => this.link(), { keys: 'Ctrl+K', stays: true }], [list.every((o) => o.a.lock) ? 'Unlock' : 'Lock', () => this.props({ lock: list.every((o) => o.a.lock) ? undefined : 1 })], ['Motion', () => this.panel('motion', true), { stays: true }], ['Arrange', () => this.panel('arrange', true), { stays: true }]].filter((l) => l !== false && l !== undefined));
    }
    uncrop(o) { const { desk, stage } = this, { full } = stage.cropOf(o), c = X.spin(X.middle(full), X.middle(stage.boxOf(o)), o.a.turn || 0); desk.apply(X.change(desk.deck, desk.now, [o.id], (x) => ({ ...x, box: [c[0] - full[2] / 2, c[1] - full[3] / 2, full[2], full[3]].map(F.round), a: X.sided(x.a, { crop: undefined }) }))); }
    group(off) { const { desk } = this; desk.apply((off ? X.ungroup : X.group)(desk.deck, desk.now, desk.sel)); this.stage.within = null; }
    double() {
      const { desk } = this;
      if (this.listing() || !desk.sel.length) { const { deck, ids } = X.duplicate(desk.deck, desk.picked); desk.apply(deck, { now: ids[0], picked: ids }); return; }
      const out = X.pasteObjects(desk.deck, desk.now, F.read(X.copy(desk.deck, desk.now, desk.sel)));
      desk.apply(out.deck, { sel: out.ids });
    }

    // ---- copying --------------------------------------------------------------------------------------------------------------------------------------------

    /** What would be copied: the selected objects, or the slides if the list is where you are. */
    part() { const { desk } = this, slides = this.listing() || !desk.sel.length; return { slides, bytes: slides ? X.copySlides(desk.deck, desk.picked) : X.copy(desk.deck, desk.now, desk.sel) }; }
    hold(cut) { this.held = this.part(); if (cut) this.cut(this.held); }
    cut({ slides }) { const { desk } = this; if (slides) desk.apply(X.removeSlides(desk.deck, desk.picked)); else desk.apply(this.stage.removed(desk.sel), { sel: [] }); }
    clipboard(e) {
      const { desk } = this, at = document.activeElement;
      if (!desk.deck || desk.shut || this.showing || !desk.root.contains(at === document.body ? desk.root : at) || at.closest?.('input, textarea, dialog.box, .sl-writes') || !desk.root.offsetParent) return;
      if (e.type === 'paste') { if (!desk.readonly) { e.preventDefault(); this.paste(e.clipboardData); } return; }
      e.preventDefault();
      const part = this.held = this.part(), deck = F.read(part.bytes), { slides } = deck, text = slides.map((s) => s.objects.map(F.wordsOf).filter(Boolean).join('\n')).join('\n\n');
      e.clipboardData.setData('text/plain', text);
      e.clipboardData.setData('text/html', clip.html(slides.flatMap((s) => s.objects.flatMap((o) => o.text || (o.table ? [o.table] : [])))));
      if (part.bytes.length < 24 << 20) e.clipboardData.setData(clip.OURS, clip.base64(part.bytes));
      if (e.type === 'cut' && !desk.readonly) this.cut(part);
    }
    paste(data) {
      const mine = data.getData(clip.OURS), files = [...data.files].filter((f) => f.type.startsWith('image/')), html = data.getData('text/html'), text = data.getData('text/plain').replace(/\r\n?/g, '\n');
      if (mine) try { this.put(F.read(clip.unbase64(mine))); return; } catch {}
      if (files.length) { this.desk.select([]); this.stage.addPics(files); return; }
      const table = html && clip.table(html);
      if (table) { this.putObject({ kind: 'table', a: {}, table }, Math.min(this.desk.deck.size[0] * 0.8, table.cols.length * 130), table.rows.length * 32); return; }
      const blocks = (html && clip.blocks(html)) || (text.trim() ? F.text(...text.replace(/\n$/, '').split('\n')) : null);
      if (blocks?.some((b) => b.runs.length)) this.putObject({ kind: 'text', a: {}, text: blocks }, Math.min(560, Math.max(160, Math.max(...blocks.map((b) => F.plain([b]).length)) * 10)), 30);
    }
    putObject(o, w, k) { const { desk } = this, [W, H] = desk.deck.size, n = F.object({ id: F.newId(), box: [(W - w) / 2, Math.max(20, (H - k) / 2 - (o.text ? 40 : 0)), w, k].map(F.round), ...o }); desk.apply(X.add(desk.deck, desk.now, n), { sel: [n.id] }); this.stage.focus(); }
    pasteAgain(at) { if (this.held) this.put(F.read(this.held.bytes), at); }
    put(from, at) {
      const { desk } = this;
      if (from.more.clip === 'slides') { const last = Math.max(...desk.picked.map((id) => desk.deck.slides.findIndex((s) => s.id === id))), out = X.pasteSlides(desk.deck, last + 1, from); desk.apply(out.deck, { now: out.ids[0], picked: out.ids }); return; }
      const out = X.pasteObjects(desk.deck, desk.now, from);
      let { deck } = out;
      if (at && out.ids.length) { const s = X.slideAt(deck, desk.now), b = X.boundsOf(deck, s, s.objects.filter((o) => out.ids.includes(o.id))); deck = X.moveBy(deck, desk.now, out.ids, at[0] - b[0] - b[2] / 2, at[1] - b[1] - b[3] / 2); }
      desk.apply(deck, { sel: out.ids });
    }

    // ---- keys ---------------------------------------------------------------------------------------------------------------------------------------------------

    keyed(e, k, mod, writing) {
      const { desk, stage } = this, { shiftKey: shift, altKey: alt } = e, ro = desk.readonly, list = this.listing(), stack = (how) => { if (desk.sel.length) desk.apply(X.stack(desk.deck, desk.now, desk.sel, how)); };
      if (k === 'F5' || (mod && !alt && k === 'F5')) { this.present(!mod && !shift); return true; }
      if (!mod) {
        if (writing || alt || e.ctrlKey || e.metaKey) return false;
        if (e.target === stage.area && !desk.sel.length && !ro) { if (k === 't') { this.tool({ kind: 'text' }); return true; } if (k === 'l') { this.tool({ kind: 'line', form: 'Line', a: {} }); return true; } if (k === 'r') { this.tool({ kind: 'shape', form: 'rect' }); return true; } if (k === 'o') { this.tool({ kind: 'shape', form: 'ellipse' }); return true; } }
        if (!desk.sel.length && !list && e.target === stage.area && ['PageDown', 'PageUp', 'Home', 'End'].includes(k)) { this.step({ PageDown: 1, PageUp: -1, Home: -1e9, End: 1e9 }[k]); return true; }
        return false;
      }
      if (alt) return false;
      if (k === 'f') { this.findOpen(); return true; } if (k === 'h') { this.findOpen(!ro); return true; } if (k === 'p') { this.print(); return true; }
      if (k === 's' && !shift) { Promise.resolve(desk.save()).then(() => { if (!desk.failed) this.say('Saved'); }); return true; }
      if (ro) return false;
      if (k === 'k') { this.link(); return true; } if (k === 'm' && !shift) { this.newSlide(); return true; }
      if (shift && (k === '>' || k === '.' || e.code === 'Period')) { this.grow(1); return true; } if (shift && (k === '<' || k === ',' || e.code === 'Comma')) { this.grow(-1); return true; }
      if (writing) return false;
      if (k === 'z') { if (shift) desk.redo(); else desk.undo(); return true; } if (k === 'y') { desk.redo(); return true; }
      if (k === 'd') { this.double(); return true; } if (k === 'g') { this.group(shift); return true; }
      if (k === 'a' && !list) { desk.select(desk.slide.objects.map((o) => o.id)); return true; }
      if ((k === 'ArrowUp' || k === 'ArrowDown') && !list && desk.sel.length) { stack(shift ? (k === 'ArrowUp' ? 'front' : 'back') : k === 'ArrowUp' ? 'up' : 'down'); return true; }
      if (desk.objects.some((o) => o.text || o.table)) {
        const on = { b: 'bold', i: 'slant', u: 'u' }[k];
        if (on && !shift) { this.toggle(on); return true; }
        if (shift && 'lerj'.includes(k)) { this.paras({ align: { l: 'left', e: 'center', r: 'right', j: 'justify' }[k] }); return true; }
        if (shift && (e.code === 'Digit7' || e.code === 'Digit8')) { this.lists(e.code === 'Digit8' ? 'bullet' : 'number'); return true; }
      }
      return false;
    }
    step(d) { const { desk } = this, { slides } = desk.deck, to = slides[Math.max(0, Math.min(slides.length - 1, desk.index + d))]; if (to.id !== desk.now) desk.go(to.id); }

    // ---- finding ----------------------------------------------------------------------------------------------------------------------------------------------------

    findOpen(more) {
      const { desk } = this, w = desk.writer, picked = w && !E.shut(w.sel) && w.sel.a.id === w.sel.h.id ? E.textIn(w.doc, w.sel) : '';
      if (!this.find) {
        const act = (name, label, f) => h('button', { type: 'button', class: 'round', 'aria-label': label, title: label, onclick: f }, pic(name)), enter = (f) => (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); f(e); } };
        const words = h('input', { placeholder: 'Find', 'aria-label': 'Find', spellcheck: 'false', oninput: () => this.search(true), onkeydown: enter((e) => this.hop(e.shiftKey ? -1 : 1)) }), says = h('span', { 'aria-live': 'polite' }), other = h('input', { placeholder: 'Replace with', 'aria-label': 'Replace with', spellcheck: 'false', onkeydown: enter(() => this.swap()) });
        const exact = h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': 'Match capital letters', title: 'Match capital letters', class: 'round', onclick: () => { exact.setAttribute('aria-pressed', String(exact.getAttribute('aria-pressed') !== 'true')); this.search(true); } }, 'Aa'), row = h('div', {}, other, h('button', { type: 'button', onclick: () => this.swap() }, 'Replace'), h('button', { type: 'button', onclick: () => this.swap(true) }, 'All'));
        this.find = Object.assign(h('div', { class: 'sl-find', role: 'search' }, h('div', {}, words, says, exact, act('forward', 'Previous', () => this.hop(-1)), act('backward', 'Next', () => this.hop(1)), act('close', 'Close', () => this.findShut())), row), { words, says, other, exact, row, all: [], n: -1 });
        desk.root.append(this.find);
        if (!still()) this.find.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: EASE });
      }
      desk.tell('unwrite');
      this.find.row.hidden = !more && !this.hand;
      if (picked && picked.length < 200) this.find.words.value = picked;
      this.find.words.focus(); this.find.words.select();
      this.search(true);
    }
    findShut() { this.find?.remove(); this.find = null; if (this.hand && this.stage.found) { this.stage.found = false; this.stage.zoom = 0; this.stage.size(); } this.hits(); this.stage.focus(); }
    /** Looks again. With `jump` it goes to the first one from the slide on that is shown. */
    search(jump) {
      const { find: f, desk } = this;
      if (!f) return;
      f.all = f.words.value ? X.find(desk.deck, f.words.value, { exact: f.exact.getAttribute('aria-pressed') === 'true' }) : [];
      if (jump) { const i = desk.index, order = (m) => desk.deck.slides.findIndex((s) => s.id === m.slide); f.n = f.all.length ? Math.max(0, f.all.findIndex((m) => order(m) >= i)) : -1; if (f.n >= 0) this.toHit(); } else f.n = Math.min(f.n, f.all.length - 1);
      f.says.textContent = f.words.value ? (f.all.length ? `${f.n + 1} of ${f.all.length}` : 'Nothing') : '';
      this.hits();
    }
    toHit() { const { find: f, desk } = this, m = f.all[f.n]; if (m && m.slide !== desk.now) desk.go(m.slide); f.says.textContent = `${f.n + 1} of ${f.all.length}`; this.hits(); if (m && !m.on) this.notesOn(true); }
    hop(d) { const { find: f } = this; if (!f.all.length) return; f.n = (f.n + d + f.all.length) % f.all.length; this.toHit(); }
    swap(all) {
      const { find: f, desk } = this, m = f.all[f.n];
      if (!m || desk.readonly) return;
      const n = f.all.length, at = f.n;
      desk.pause();
      desk.apply(X.replace(desk.deck, all ? f.all : [m], f.other.value));
      desk.pause();
      this.search(false);
      if (all) this.say(n === 1 ? 'One was replaced' : `${n} were replaced`); else { f.n = f.all.length ? at % f.all.length : -1; if (f.n >= 0) this.toHit(); }
    }
    /** Marks what was found on the slide and in the notes. */
    hits() {
      const { find: f, desk, stage } = this;
      this.marked?.remove(); this.marked = null;
      if (!f?.all.length) return;
      const box = h('div', { class: 'sl-hits' }), page = stage.page.getBoundingClientRect();
      f.all.forEach((m, i) => {
        if (m.slide !== desk.now) return;
        const e = (m.on ? stage.element(m.on) : this.notes)?.querySelector(`.sl-p[data-id="${CSS.escape(m.id)}"]`);
        if (!e) return;
        const at = (n) => { for (const c of e.childNodes) { const t = c.firstChild; if (!t) continue; if (n <= t.data.length) return [t, n]; n -= t.data.length; } return [e, 0]; }, r = document.createRange();
        r.setStart(...at(m.from)); r.setEnd(...at(m.to));
        if (m.on) for (const q of r.getClientRects()) box.append(h('i', { class: i === f.n ? 'now' : null, style: `left:${q.left - page.left}px;top:${q.top - page.top}px;width:${q.width}px;height:${q.height}px` }));
      });
      stage.page.append(box);
      this.marked = box;
      if (this.hand) this.stage.toFound(box.querySelector('.now'));
    }
  }
  const lineIcon = ({ bend, start, end, dash }) => `<svg viewBox="0 0 24 24"><path ${line} ${dash ? `stroke-dasharray="${dash}"` : ''} d="${bend === 'elbow' ? 'M4 18h8V6h8' : bend === 'curve' ? 'M4 18c9 0 7-12 16-12' : 'M4 18 20 6'}"/>${[[start, 4, 18, bend ? 180 : 143], [end, 20, 6, bend ? 0 : -37]].map(([k, x, y, t]) => (k === 'arrow' ? `<path ${line} transform="translate(${x} ${y}) rotate(${t})" d="M-5-4 0 0l-5 4"/>` : k === 'dot' ? `<circle cx="${x}" cy="${y}" r="2.6" fill="currentColor"/>` : '')).join('')}</svg>`;

  Slides.Around = Around;
  Slides.ui = { DRAW, pic, key, still, mine };
  /** An empty deck in each theme, shown with the name of the theme as its title. */
  Slides.starts = Object.values(Slides.themes.THEMES).map(({ name, title, about }) => {
    const F = Slides.format, deck = () => Slides.edit.setTheme(F.read(Slides.blank()), { name });
    return { name: title, what: about, make: () => F.write(deck()), look() {
      const d = deck(), s = d.slides[0], e = h('div', { class: 'mini' });
      Slides.draw.small(e, d, { ...s, objects: s.objects.map((o) => (o.a.role === 'title' ? { ...o, text: F.text(title) } : o)) }, 0, 136, { url: () => '', edit: false });
      return h('div', { class: 'thumb wide' }, e);
    } };
  });
})();
