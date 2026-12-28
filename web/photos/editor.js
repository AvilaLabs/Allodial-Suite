// Editing one picture: cutting, straightening, turning, light, colours and a few looks. The sums are in edit.js.
'use strict';

(() => {
const P = globalThis.Photos, E = P.editing, W = P.writer, { mark, round, button, dialog, menu } = P.ui, { ending } = P.given;
const WORK = 1500, SIDE = 16000, MOST = 120e6;

/** The edited picture as a file of its own, as { blob, name }. What the picture says about itself stays, but for the place if somebody wants that. */
async function bake(source, name, e, { place = true } = {}) {
  const said = await P.reader.read(source).catch(() => ({})), old = await W.exifOf(source).catch(() => null), b = await createImageBitmap(source);
  try {
    let [w, hh] = E.sizeOf(e, b.width, b.height); const k = Math.min(1, SIDE / Math.max(w, hh), Math.sqrt(MOST / (w * hh))); w = Math.max(1, Math.floor(w * k)); hh = Math.max(1, Math.floor(hh * k));
    const c = new OffscreenCanvas(w, hh), x = c.getContext('2d', { willReadFrequently: !E.isPlainColour(e) });
    x.imageSmoothingQuality = 'high'; E.place(x, e, b.width, b.height, w, hh); x.drawImage(b, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0);
    if (!E.isPlainColour(e)) for (let y = 0; y < hh; y += 256) { const d = x.getImageData(0, y, w, Math.min(256, hh - y)); E.tint(d.data, e); x.putImageData(d, 0, y); if (y % 1024 === 0) await new Promise((r) => setTimeout(r)); }
    const end = ending(name), type = end === 'png' ? 'image/png' : end === 'webp' ? 'image/webp' : 'image/jpeg', to = /^(?:jpe?g|jpe|jfif|png|webp)$/.test(end) ? name : `${name.replace(/\.[^.]*$/, '')}.jpg`;
    const blob = await c.convertToBlob({ type, quality: 0.92 }), exif = old && W.patched(old, { turn: 1, w, h: hh, place, small: false });
    const own = { turn: 1, date: said.date && !said.date.utc ? said.date.t : null, zone: said.date?.zone, camera: said.camera, place: place ? said.place : null };
    return { blob: await W.withExif(blob, exif && exif.length < 65000 ? exif : W.fresh(own)), name: to };
  } finally { b.close(); }
}

class Editor {
  constructor(viewer, it, blob) { Object.assign(this, { viewer, app: viewer.app, it, blob, e: { ...E.PLAIN }, past: [], next: [], tab: 'crop', ratio: '', place: true, over: false }); }
  async start() {
    const { viewer } = this, b = await createImageBitmap(this.blob), k = Math.min(1, WORK / Math.max(b.width, b.height)); this.full = [b.width, b.height];
    this.work = new OffscreenCanvas(Math.max(1, Math.round(b.width * k)), Math.max(1, Math.round(b.height * k))); const x = this.work.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, this.work.width, this.work.height); b.close();
    this.pixels = x.getImageData(0, 0, this.work.width, this.work.height); this.toned = new OffscreenCanvas(this.work.width, this.work.height); this.tonedFor = null;
    if (viewer.editor !== this) return;
    this.canvas = h('canvas', { class: 'alp-paint', 'aria-label': 'The picture with your changes', role: 'img' }); this.frame = this.makeFrame(); this.board = h('div', { class: 'alp-board' }, this.canvas, this.frame);
    viewer.stage.replaceChildren(this.board); viewer.el.classList.add('editing');
    this.undoing = round('undo', 'Undo (Ctrl+Z)', () => this.step(this.past, this.next)); this.redoing = round('redo', 'Redo (Ctrl+Shift+Z)', () => this.step(this.next, this.past));
    this.saving = button('Save', () => this.save(), 'solid'); this.bar = h('div', { class: 'alp-viewbar alp-editbar' }, round('close', 'Leave without saving', () => this.leave()), h('div', { class: 'alp-title' }, h('strong', {}, 'Edit')), h('div', { class: 'actions' }, this.compare(), this.undoing, this.redoing, this.saving, round('more', 'More ways to save', (e) => menu(e.currentTarget, [['Save as a copy', () => this.save(true), { off: E.isPlain(this.e) }]], { right: true }))));
    viewer.bar.hidden = true; viewer.el.insertBefore(this.bar, viewer.middle);
    this.tools = h('div', { class: 'alp-tools' }); viewer.panel.hidden = false; viewer.el.classList.add('informed'); viewer.panel.replaceChildren(this.tools); viewer.panel.scrollTop = 0;
    this.sees = new ResizeObserver(() => this.draw()); this.sees.observe(viewer.stage);
    this.build(); this.draw(); this.tools.querySelector('[role=tab][aria-selected=true]').focus({ preventScroll: true });
  }
  get dirty() { return !E.isPlain(this.e) || !this.place; }

  // ---- changing -------------------------------------------------------------------------------------------------------------------------

  /** `keep` says that this is a step that can be undone. While something is dragged it is only the last one. */
  set(to, keep = true) { if (keep) this.keep(); this.e = { ...this.e, ...to }; this.draw(); this.sync(); }
  keep() { const now = JSON.stringify(this.e); if (this.past.at(-1) === now) return; this.past.push(now); if (this.past.length > 300) this.past.shift(); this.next = []; }
  step(from, to) { let s; do s = from.pop(); while (s && s === JSON.stringify(this.e)); if (!s) return; to.push(JSON.stringify(this.e)); this.e = JSON.parse(s); this.draw(); this.build(); }
  sync() {
    const can = (l) => l.some((s) => s !== JSON.stringify(this.e));
    this.undoing.disabled = !can(this.past); this.redoing.disabled = !can(this.next); this.saving.disabled = !this.dirty || this.busy;
    for (const i of this.tools.querySelectorAll('input[data-of]')) { const v = this.e[i.dataset.of]; if (+i.value !== v) i.value = v; const o = i.closest('label').querySelector('output'); o.textContent = i.dataset.of === 'angle' ? `${v.toFixed(1).replace('-', '−')}°` : `${v > 0 ? '+' : ''}${Math.round(v)}`.replace('-', '−'); }
    for (const b of this.tools.querySelectorAll('[data-look]')) b.setAttribute('aria-pressed', String(b.dataset.look === this.e.look));
    const s = this.tools.querySelector('.alp-size'); if (s) s.textContent = E.sizeOf(this.e, ...this.full).join(' × ');
  }
  compare() {
    const b = h('button', { type: 'button', class: 'quiet alp-compare', title: 'Hold to see the original' }, 'Original'), on = (v) => { if (this.showsOld !== v) { this.showsOld = v; b.setAttribute('aria-pressed', String(v)); this.draw(); } };
    b.addEventListener('pointerdown', (e) => { if (!e.button) { b.setPointerCapture(e.pointerId); on(true); } }); for (const w of ['pointerup', 'pointercancel', 'blur']) b.addEventListener(w, () => on(false));
    b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); on(true); } }); b.addEventListener('keyup', () => on(false)); b.addEventListener('contextmenu', (e) => e.preventDefault());
    return b;
  }

  // ---- drawing ----------------------------------------------------------------------------------------------------------------------------

  tone() {
    if (E.isPlainColour(this.e)) return this.work;
    const now = E.COLOURS.map((k) => this.e[k]).join();
    if (this.tonedFor !== now) { this.tonedFor = now; const d = new ImageData(new Uint8ClampedArray(this.pixels.data), this.pixels.width); E.tint(d.data, this.e); this.toned.getContext('2d').putImageData(d, 0, 0); }
    return this.toned;
  }
  draw() { this.waits ||= requestAnimationFrame(() => { this.waits = 0; if (!this.over) this.paint(); }); }
  paint() {
    const S = this.viewer.stage, W0 = S.clientWidth - 48, H0 = S.clientHeight - 48, dpr = Math.min(2, devicePixelRatio), [w, hh] = [this.work.width, this.work.height], x = this.canvas.getContext('2d'); if (W0 < 40 || H0 < 40) return;
    const old = this.showsOld, crop = this.tab === 'crop' && !old, e = old ? E.PLAIN : this.e, src = old ? this.work : this.tone();
    const [W, H] = crop ? E.turnedSize(e, w, hh) : E.sizeOf(e, w, hh), k = Math.min(W0 / W, H0 / H, 3), [cw, ch] = [Math.round(W * k), Math.round(H * k)];
    Object.assign(this.board.style, { width: `${cw}px`, height: `${ch}px` }); this.canvas.width = Math.max(1, Math.round(cw * dpr)); this.canvas.height = Math.max(1, Math.round(ch * dpr)); x.imageSmoothingQuality = 'high';
    if (crop) { x.setTransform(k * dpr, 0, 0, k * dpr, cw * dpr / 2, ch * dpr / 2); x.rotate(e.angle * Math.PI / 180); x.rotate(e.turn * Math.PI / 2); if (e.flip) x.scale(-1, 1); x.drawImage(src, -w / 2, -hh / 2); } else { E.place(x, e, w, hh, this.canvas.width, this.canvas.height); x.drawImage(src, 0, 0); }
    x.setTransform(1, 0, 0, 1, 0, 0);
    this.frame.hidden = !crop; this.k = k;
    if (crop) { const f = E.frame(e, w, hh); Object.assign(this.frame.style, { left: `${(f.W / 2 + f.x - f.w / 2) * k}px`, top: `${(f.H / 2 + f.y - f.h / 2) * k}px`, width: `${f.w * k}px`, height: `${f.h * k}px` }); }
  }

  // ---- what is cut out -----------------------------------------------------------------------------------------------------------------------

  makeFrame() {
    const NAMES = { nw: 'Top left corner', ne: 'Top right corner', sw: 'Bottom left corner', se: 'Bottom right corner', n: 'Top edge', s: 'Bottom edge', w: 'Left edge', e: 'Right edge' };
    const box = h('div', { class: 'alp-frame', tabindex: '0', role: 'group', 'aria-label': 'What stays of the picture. The arrow keys move it' }, h('i'), h('i'), h('i'), h('i'), Object.entries(NAMES).map(([k, n]) => h('button', { type: 'button', class: `alp-grip ${k}`, 'data-grip': k, 'aria-label': n })));
    let from = null;
    box.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); this.keep(); from = { x: e.clientX, y: e.clientY, grip: e.target.dataset.grip || 'move', f: E.frame(this.e, this.work.width, this.work.height) }; box.setPointerCapture(e.pointerId); (e.target.dataset.grip ? e.target : box).focus({ preventScroll: true }); box.classList.add('held'); });
    box.addEventListener('pointermove', (e) => { if (from) this.pull(from.f, from.grip, (e.clientX - from.x) / this.k, (e.clientY - from.y) / this.k); });
    for (const w of ['pointerup', 'pointercancel']) box.addEventListener(w, () => { from = null; box.classList.remove('held'); this.sync(); });
    box.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || e.ctrlKey || e.metaKey) return; e.preventDefault(); e.stopPropagation(); const f = E.frame(this.e, this.work.width, this.work.height), s = (e.shiftKey ? 0.05 : 0.01) * Math.max(f.W, f.H); this.keep(); this.pull(f, e.target.dataset.grip || 'move', d[0] * s, d[1] * s); });
    return box;
  }
  get aspect() { if (!this.ratio) return 0; const [w, hh] = E.turnedSize(this.e, this.work.width, this.work.height); if (this.ratio === 'own') return w / hh; if (this.ratio === '1') return 1; const [a, b] = this.ratio.split(':'), r = a / b; return this.tall ? 1 / r : r; }
  /** Moves the frame or one of its sides, as far as there is picture. */
  pull(f, grip, dx, dy) {
    const LEAST = Math.max(12, 0.03 * Math.max(f.W, f.H)), a = this.aspect;
    let [l, t, r, b] = [f.x - f.w / 2, f.y - f.h / 2, f.x + f.w / 2, f.y + f.h / 2];
    const shape = (s) => {
      let [L, T, R, B] = [l, t, r, b]; const x = dx * s, y = dy * s;
      if (grip === 'move') { L += x; R += x; T += y; B += y; } else {
        if (grip.includes('w')) L = Math.min(R - LEAST, L + x); if (grip.includes('e')) R = Math.max(L + LEAST, R + x); if (grip[0] === 'n') T = Math.min(B - LEAST, T + y); if (grip[0] === 's') B = Math.max(T + LEAST, B + y);
        if (a) { let w = R - L, hh = B - T; if (grip === 'n' || grip === 's') w = hh * a; else if (grip === 'e' || grip === 'w') hh = w / a; else if (w / hh > a) hh = w / a; else w = hh * a; if (grip.includes('w')) L = R - w; else if (grip.includes('e')) R = L + w; else { const m = (L + R) / 2; L = m - w / 2; R = m + w / 2; } if (grip[0] === 'n') T = B - hh; else if (grip[0] === 's') B = T + hh; else { const m = (T + B) / 2; T = m - hh / 2; B = m + hh / 2; } }
      }
      return [L, T, R, B];
    }, fits = ([L, T, R, B]) => E.within((L + R) / 2, (T + B) / 2, R - L, B - T, f.W, f.H, f.angle);
    let to = shape(1);
    if (!fits(to)) {
      // Along the edge it still goes the way that is free.
      if (grip === 'move') { const far = (mx, my) => { let lo = 0, hi = 1; const at = (k) => [l + mx * k, t + my * k, r + mx * k, b + my * k]; if (fits(at(1))) return 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(at(m))) lo = m; else hi = m; } return lo; }; const x = dx * far(dx, 0); [l, r] = [l + x, r + x]; const y = dy * far(0, dy); to = [l, t + y, r, b + y]; } else { let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(shape(m))) lo = m; else hi = m; } to = shape(lo); if (!fits(to)) return; }
    }
    [l, t, r, b] = to;
    this.set({ crop: { x: (l + r) / 2 / f.W, y: (t + b) / 2 / f.H, w: (r - l) / f.W, h: (b - t) / f.H } }, false);
  }
  shape(ratio) {
    this.ratio = ratio; const a = this.aspect; if (!a) { this.sync(); return; }
    const f = E.frame({ ...this.e, crop: null }, this.work.width, this.work.height), now = E.frame(this.e, this.work.width, this.work.height), w = Math.min(f.w, f.h * a);
    this.set({ crop: { x: now.x / f.W, y: now.y / f.H, w: w / f.W, h: w / a / f.H } });
    const g = E.frame(this.e, this.work.width, this.work.height); this.set({ crop: { x: g.x / g.W, y: g.y / g.H, w: g.w / g.W, h: g.h / g.H } }, false);
  }

  // ---- the panel ------------------------------------------------------------------------------------------------------------------------------

  slider(of, name, most, step = 1) {
    const i = h('input', { type: 'range', min: String(-most), max: String(most), step: String(step), 'data-of': of, 'aria-label': name });
    i.value = this.e[of]; let held = false;
    i.addEventListener('input', () => { if (!held) { this.keep(); held = true; } this.set({ [of]: +i.value, ...(of !== 'angle' && { look: this.e.look }) }, false); }); i.addEventListener('change', () => { held = false; });
    i.addEventListener('dblclick', () => this.set({ [of]: 0 }));
    return h('label', { class: 'alp-slide' }, h('span', {}, name), h('output', {}), i);
  }
  build() {
    const tabs = [['crop', 'Cut', 'crop'], ['light', 'Light', 'light'], ['looks', 'Looks', 'looks']], go = (t) => { this.tab = t; this.build(); this.draw(); this.tools.querySelector('[aria-selected=true]').focus({ preventScroll: true }); };
    const head = h('div', { class: 'alp-tabs', role: 'tablist' }, tabs.map(([id, name, i]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === this.tab), tabindex: id === this.tab ? '0' : '-1', onclick: () => go(id) }, mark(i), name)));
    head.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); go(tabs[(tabs.findIndex((t) => t[0] === this.tab) + d + 3) % 3][0]); } });
    const body = h('div', { class: 'alp-tool', role: 'tabpanel' });
    if (this.tab === 'crop') {
      const r = h('select', { class: 'alp-in', 'aria-label': 'Shape' }, E.RATIOS.map(([v, n]) => h('option', { value: v, selected: v === this.ratio }, n))); r.addEventListener('change', () => { this.shape(r.value); this.build(); });
      body.append(h('div', { class: 'alp-row' }, button('Turn left', () => this.set(E.turnRight(E.turnRight(E.turnRight(this.e)))), 'quiet edge'), button('Turn right', () => this.set(E.turnRight(this.e)), 'quiet edge'), button('Mirror', () => this.set(E.mirror(this.e)), 'quiet edge')), this.slider('angle', 'Straighten', 45, 0.1), h('div', { class: 'alp-row' }, h('span', { class: 'alp-grow' }, 'Shape'), r, this.ratio.includes(':') && button(this.tall ? 'Wide' : 'Tall', () => { this.tall = !this.tall; this.shape(this.ratio); this.build(); }, 'quiet edge')), h('div', { class: 'alp-row alp-dim' }, h('span', { class: 'alp-grow' }, 'Size'), h('span', { class: 'alp-size' })));
    } else if (this.tab === 'light') body.append(...E.SLIDERS.map(([k, n]) => this.slider(k, n, 100)));
    else body.append(h('div', { class: 'alp-looks' }, E.LOOKS.map(([id, name]) => { const c = h('canvas', { width: '132', height: '96' }), x = c.getContext('2d', { willReadFrequently: true }), k = Math.max(132 / this.work.width, 96 / this.work.height); x.drawImage(this.work, (132 - this.work.width * k) / 2, (96 - this.work.height * k) / 2, this.work.width * k, this.work.height * k); const d = x.getImageData(0, 0, 132, 96); E.tint(d.data, E.look(E.PLAIN, id)); x.putImageData(d, 0, 0); return h('button', { type: 'button', 'data-look': id, onclick: () => this.set(E.look(this.e, id)) }, c, h('span', {}, name)); })), h('p', { class: 'alp-dim' }, 'A look moves the sliders under Light, and you can move them further there.'));
    const low = h('div', { class: 'alp-lower' });
    if (this.it.fact?.lat !== null && this.it.fact?.lat !== undefined) { const c = h('input', { type: 'checkbox' }); c.checked = !this.place; c.addEventListener('change', () => { this.place = !c.checked; this.sync(); }); low.append(h('label', { class: 'alp-tickbox' }, c, 'Leave out the place')); }
    low.append(h('p', { class: 'alp-dim' }, `The original stays in Drive as an older version. ${this.app.staysFor()}`), button('Start over', () => { this.ratio = ''; this.set({ ...E.PLAIN }); this.build(); }, 'quiet'));
    this.tools.replaceChildren(head, body, low); this.sync();
  }

  // ---- the end ------------------------------------------------------------------------------------------------------------------------------------

  async save(copy) {
    if (this.busy || (!copy && !this.dirty)) return;
    this.busy = true; this.saving.disabled = true; this.saving.textContent = 'Saving';
    try {
      const e = this.e; let out = null;
      if (!copy && this.place && E.onlyTurned(e)) { const r = await P.reader.read(this.blob), b = await W.turned(this.blob, E.exifTurn(r.turn, e)); if (b) out = { blob: b, name: this.it.name }; }
      out ??= await bake(this.blob, this.it.name, e, { place: this.place });
      if (copy) await this.app.addCopy(this.it, out); else await this.app.replace(this.it, out, this.blob, 'the edit', 'Saved');
      this.stop();
    } catch (x) { this.busy = false; this.saving.textContent = 'Save'; this.sync(); P.ui.toast(`It couldn’t be saved. ${x.message}`); }
  }
  /** Asks first if something would be lost. */
  leave(then = () => {}) {
    if (this.busy) return; if (!this.dirty) { this.stop(); then(); return; }
    const box = dialog('Leave without saving?', h('p', {}, 'What you changed on this picture isn’t saved.'), [button('Stay', () => box.close()), button('Leave', () => { box.close(); this.stop(); then(); }, 'solid')]);
  }
  stop() {
    if (this.over) return; this.over = true; const v = this.viewer; v.editor = null; this.sees?.disconnect(); cancelAnimationFrame(this.waits);
    this.bar?.remove(); v.bar.hidden = false; v.el.classList.remove('editing'); v.panel.hidden = !v.info; v.el.classList.toggle('informed', v.info); v.panel.replaceChildren();
    if (!v.over) { v.show(); v.el.focus({ preventScroll: true }); }
  }
  key(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) this.step(this.next, this.past); else this.step(this.past, this.next); } else if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); e.stopPropagation(); this.step(this.next, this.past); } else if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); this.save(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.leave(); }
  }
}
Object.assign(P, { Editor, bake });
})();
