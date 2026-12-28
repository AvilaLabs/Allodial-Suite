// One picture in the whole window: the ones beside it, zooming, videos, a slide show, and what is known about it.
'use strict';

(() => {
const P = globalThis.Photos, D = P.dates, { mark, round, button, fly, still, EASE } = P.ui, { KINDS, ending } = P.given;
const SHOW = 5000;

class Viewer {
  /** `items` are all that can be gone through, `id` is the one to begin with. */
  constructor(app, items, id) {
    Object.assign(this, { app, lib: app.lib, items, at: Math.max(0, items.findIndex((i) => i.id === id)), blobs: new Map(), k: 1, x: 0, y: 0, info: app.infoOpen, over: false });
    this.stage = h('div', { class: 'alp-stage' });
    this.title = h('div', { class: 'alp-title' });
    this.acts = h('div', { class: 'actions' });
    this.bar = h('div', { class: 'alp-viewbar' }, round('back', 'Back to the pictures', () => this.close()), this.title, this.acts);
    this.panel = h('aside', { class: 'alp-panel', hidden: true, 'aria-label': 'Details' });
    this.prev = round('back', 'Previous picture', () => this.step(-1)); this.next = round('next', 'Next picture', () => this.step(1));
    this.prev.classList.add('alp-prev'); this.next.classList.add('alp-next');
    this.middle = h('div', { class: 'alp-middle' }, this.stage, this.prev, this.next);
    this.el = h('div', { class: 'alp-view', role: 'dialog', 'aria-label': 'Picture', tabindex: '-1' }, h('div', { class: 'alp-black' }), this.bar, this.middle, this.panel);
    this.el.addEventListener('keydown', (e) => this.key(e));
    this.sees = new ResizeObserver(() => this.fit()); this.sees.observe(this.stage);
    this.gestures();
  }
  get it() { return this.items[this.at]; }
  open(from) {
    this.app.root.append(this.el);
    this.panel.hidden = !this.info; this.el.classList.toggle('informed', this.info);
    this.show(); this.el.focus({ preventScroll: true });
    if (!still()) { this.el.querySelector('.alp-black').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); this.bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); if (from && this.shot) { const to = this.shot.getBoundingClientRect(); this.el.classList.add('flying'); fly(this.shot, from, to).then(() => this.el.classList.remove('flying')); } }
  }
  close(fast) {
    if (this.over) return;
    if (this.editor) { this.editor.leave(() => this.close(fast)); return; }
    this.endShow(); const it = this.it, a = this.app;
    this.stage.querySelector('video')?.pause();
    this.over = true; this.sees.disconnect(); a.viewer = null;
    if (it) { a.grid.cursor = it.id; a.grid.see(it.id, true); }
    const end = () => { this.el.remove(); for (const b of this.blobs.values()) if (b.url) URL.revokeObjectURL(b.url); this.blobs.clear(); }, to = it && a.grid.boxOf(it.id);
    a.grid.scroll.focus({ preventScroll: true }); a.grid.marks();
    if (fast || still() || !to || !this.shot) { end(); return; }
    this.el.classList.add('leaving');
    const from = this.shot.getBoundingClientRect(), k = Math.max(to.width / from.width, to.height / from.height), x = to.left + to.width / 2 - from.left - from.width / 2, y = to.top + to.height / 2 - from.top - from.height / 2, cx = Math.max(0, (from.width - to.width / k) / 2), cy = Math.max(0, (from.height - to.height / k) / 2);
    this.shot.style.transform = 'none'; this.k = 1;
    this.shot.animate([{ transform: 'none', clipPath: 'inset(0)' }, { transform: `translate(${x}px,${y}px) scale(${k})`, clipPath: `inset(${cy}px ${cx}px round ${4 / k}px)` }], { duration: 200, easing: 'cubic-bezier(.4,0,.4,1)', fill: 'forwards' }).onfinish = end;
    setTimeout(end, 400);
  }

  // ---- the picture ---------------------------------------------------------------------------------------------------------------

  /** Fetches a picture, and the ones beside it before somebody wants them. */
  load(it) {
    let b = this.blobs.get(it.id);
    if (b && b.is === it.is && b.time === it.time) return b.ready;
    if (b?.url) URL.revokeObjectURL(b.url);
    b = { is: it.is, time: it.time, url: null, blob: null };
    b.ready = this.lib.drive.get(it.id, (p) => { if (this.it === it) this.progress(p); }).then((blob) => { if (this.over) return b; b.blob = blob; b.url = URL.createObjectURL(new Blob([blob], { type: KINDS[ending(it.name)] })); return b; });
    b.ready.catch(() => { if (this.blobs.get(it.id) === b) this.blobs.delete(it.id); });
    this.blobs.set(it.id, b);
    return b.ready;
  }
  progress(p) { let e = this.stage.querySelector('.alp-progress'); if (!e) this.stage.append((e = h('div', { class: 'alp-progress' }, h('i')))); e.firstChild.style.width = `${p * 100}%`; if (p >= 1) e.remove(); }
  show(way = 0) {
    const it = this.it; if (!it) { this.close(true); return; }
    this.k = 1; this.x = this.y = 0;
    this.head();
    const box = h('div', { class: 'alp-shot' }), small = this.lib.sharps.get(it.id)?.url || this.lib.small(it), hue = it.fact?.hue;
    if (hue) box.style.background = `linear-gradient(#${hue.slice(0, 3)},#${hue.slice(3)})`;
    const first = h('img', { alt: '', draggable: 'false', class: 'soft' }); if (typeof small === 'string') first.src = small; else small?.then((u) => { if (u && first.isConnected) first.src = u; });
    box.append(first);
    this.shot = box; this.stage.replaceChildren(box); this.fit();
    if (way && !still()) box.animate([{ transform: `translateX(${way * 60}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 190, easing: EASE });
    this.load(it).then(async (b) => {
      if (this.shot !== box || !b.url) return;
      if (it.video) return this.video(box, b, it);
      const img = h('img', { alt: it.note ? it.note.split('\n')[0] : this.app.grid.label(it), draggable: 'false' }); img.src = b.url;
      try { await img.decode(); } catch { return this.cannot(box, it); }
      if (this.shot !== box) return;
      this.w = img.naturalWidth; this.h = img.naturalHeight; box.dataset.ready = '1'; box.append(img); this.fit(); first.remove(); box.style.background = 'none';
      if (it.fact?.none || !it.fact) this.lib.queue.some((q) => q.id === it.id) || this.lib.failed.delete(it.id);
      if (!it.said) { it.said = await P.reader.read(b.blob).catch(() => ({})); if (this.it === it) this.details(); }
      for (const n of [1, -1]) { const o = this.items[this.at + n]; if (o && !o.video && o.size < 40e6 && this.shot === box) this.load(o).catch(() => {}); }
      for (const [id, x] of this.blobs) if (!this.items.slice(Math.max(0, this.at - 2), this.at + 3).some((i) => i.id === id)) { if (x.url) URL.revokeObjectURL(x.url); this.blobs.delete(id); }
    }).catch((e) => { if (this.shot === box) this.trouble(box, 'It can’t be fetched right now.', e.message, () => this.show()); });
    this.details();
  }
  video(box, b, it) {
    const v = h('video', { controls: true, playsinline: true, autoplay: true, src: b.url, 'aria-label': this.app.grid.label(it) });
    v.addEventListener('error', () => { if (this.shot === box) this.cannot(box, it); });
    v.addEventListener('loadedmetadata', () => { if (this.shot !== box) return; this.w = v.videoWidth || 16; this.h = v.videoHeight || 9; box.dataset.ready = '1'; this.fit(); });
    v.addEventListener('ended', () => { if (this.playing) this.turnPage(); });
    v.addEventListener('keydown', (e) => { if (['ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault(); });
    box.replaceChildren(v); box.style.background = '#000';
    if (it.fact?.none === P.NONE.large) P.looking.study(b.blob, it.name).then((s) => this.lib.met(it, s)).catch(() => {});
  }
  cannot(box, it) { const kind = ending(it.name).toUpperCase(); this.trouble(box, `This browser can’t show ${/^HEI[CF]$/.test(kind) ? 'HEIC pictures' : `this ${kind} file`}.`, 'The file is kept safely all the same, and you can open it in another program.'); }
  trouble(box, first, then, again) { box.replaceChildren(h('div', { class: 'alp-trouble' }, mark('photos'), h('h2', {}, first), h('p', {}, then), h('div', {}, again && button('Try again', again, 'quiet edge'), button('Download', () => this.app.download([this.it.id]), 'quiet edge')))); box.classList.add('told'); box.style.background = 'none'; box.removeAttribute('style'); }
  /** The picture as large as there is room, and then as somebody zoomed it. */
  fit() {
    const box = this.shot; if (!box || this.editor || box.classList.contains('told')) return;
    const it = this.it, W = this.stage.clientWidth, H = this.stage.clientHeight, [w, hh] = box.dataset.ready ? [this.w, this.h] : it.fact?.w && it.fact?.h ? [it.fact.w, it.fact.h] : [3000 * it.ratio, 3000], k = Math.min(W / w, H / hh, it.video ? 4 : 1);
    Object.assign(box.style, { width: `${w * k}px`, height: `${hh * k}px`, left: `${(W - w * k) / 2}px`, top: `${(H - hh * k) / 2}px` });
    this.base = { w: w * k, h: hh * k, most: Math.max(4, 3 / k) }; this.move();
  }
  move(smooth) {
    if (!this.shot || !this.base) return;
    const W = this.stage.clientWidth, H = this.stage.clientHeight, mx = Math.max(0, (this.base.w * this.k - W) / 2), my = Math.max(0, (this.base.h * this.k - H) / 2);
    this.x = Math.max(-mx, Math.min(mx, this.x)); this.y = Math.max(-my, Math.min(my, this.y));
    this.shot.style.transition = smooth && !still() ? `transform .18s ${EASE}` : 'none';
    this.shot.style.transform = this.k === 1 ? 'none' : `translate(${this.x}px,${this.y}px) scale(${this.k})`;
    this.el.classList.toggle('zoomed', this.k > 1);
  }
  /** Zooms so that what is under the point stays there. */
  zoom(k, px, py, smooth = true) {
    if (this.it.video || !this.base || this.shot.classList.contains('told')) return;
    k = Math.max(1, Math.min(this.base.most, k));
    const r = this.stage.getBoundingClientRect(), cx = (px ?? r.left + r.width / 2) - r.left - r.width / 2, cy = (py ?? r.top + r.height / 2) - r.top - r.height / 2, f = k / this.k;
    this.x = cx - (cx - this.x) * f; this.y = cy - (cy - this.y) * f; this.k = k; this.move(smooth);
  }
  gestures() {
    const at = new Map(); let one = null, two = null;
    const s = this.stage, mid = () => { const [a, b] = [...at.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
    s.addEventListener('pointerdown', (e) => {
      if (e.button || this.editor || e.target.closest('video, button')) return;
      at.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (at.size === 1) one = { x: e.clientX, y: e.clientY, px: this.x, py: this.y, t: performance.now(), dx: 0, dy: 0 }; else if (at.size === 2) { two = { ...mid(), k: this.k }; one = null; this.shot.style.translate = ''; }
      s.setPointerCapture(e.pointerId);
    });
    s.addEventListener('pointermove', (e) => {
      if (!at.has(e.pointerId)) return;
      at.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (two && at.size === 2) { const m = mid(); this.zoom(two.k * m.d / two.d, m.x, m.y, false); this.x += m.x - two.x; this.y += m.y - two.y; two.x = m.x; two.y = m.y; this.move(); return; }
      if (!one) return;
      one.dx = e.clientX - one.x; one.dy = e.clientY - one.y;
      if (this.k > 1) { this.x = one.px + one.dx; this.y = one.py + one.dy; this.move(); } else if (e.pointerType === 'touch') this.shot.style.translate = Math.abs(one.dx) > Math.abs(one.dy) ? `${one.dx}px 0` : `0 ${Math.max(0, one.dy)}px`;
    });
    const up = (e) => {
      if (!at.delete(e.pointerId)) return;
      if (two) { two = null; if (this.k < 1.05) { this.k = 1; this.move(true); } return; }
      if (!one || e.pointerType !== 'touch' || this.k > 1) { one = null; return; }
      const { dx, dy, t } = one, quick = performance.now() - t < 250; one = null; this.shot.style.translate = '';
      if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > (quick ? 30 : 90)) this.step(dx < 0 ? 1 : -1); else if (dy > (quick ? 50 : 130)) this.close();
    };
    s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up);
    s.addEventListener('dblclick', (e) => { if (this.editor || e.target.closest('video, button')) return; this.k > 1 ? this.zoom(1) : this.zoom(Math.max(2, Math.min(this.base.most, this.w / this.base.w)), e.clientX, e.clientY); });
    // Two fingers on a trackpad that move apart come as a wheel with this key. The wheel itself only moves what is larger than the window.
    s.addEventListener('wheel', (e) => { if (this.editor) return; if (e.ctrlKey) { e.preventDefault(); this.zoom(this.k * Math.exp(-e.deltaY / 120), e.clientX, e.clientY, false); } else if (this.k > 1) { e.preventDefault(); this.x -= e.deltaX; this.y -= e.deltaY; this.move(); } }, { passive: false });
  }
  step(d) { if (this.editor) return; const to = this.at + d; if (to < 0 || to >= this.items.length) return; this.stage.querySelector('video')?.pause(); this.at = to; this.app.grid.cursor = this.it.id; this.show(this.playing ? 0 : d); if (!this.el.contains(document.activeElement)) this.el.focus({ preventScroll: true }); }

  // ---- around it ----------------------------------------------------------------------------------------------------------------------

  head() {
    const it = this.it, { app } = this, near = P.finding.near(it.lat, it.lon), ro = app.readonly;
    this.title.replaceChildren(h('strong', {}, it.how === P.HOW.file ? `Added ${D.said.date(it.t)}` : D.said.date(it.t) + (it.day ? '' : `, ${D.said.time(it.t)}`)), h('span', {}, [P.finding.placeName(near), it.note.split('\n')[0]].filter(Boolean).join(' · ') || it.name));
    this.acts.replaceChildren(...[
      !ro && round(it.star ? 'starred' : 'star', it.star ? 'Not a favourite any more' : 'Favourite', () => app.star([it.id]), { 'aria-pressed': String(!!it.star) }),
      !ro && !it.video && round('edit', 'Edit', () => this.edit()),
      round('info', 'Details', () => this.toggleInfo(), { 'aria-pressed': String(this.info) }),
      !ro && round('bin', 'Delete', () => app.remove([it.id])),
      round('more', 'More', (e) => app.menuFor(it.id, e.currentTarget, true)),
    ].filter(Boolean));
    this.prev.disabled = this.at === 0; this.next.disabled = this.at === this.items.length - 1;
    this.el.setAttribute('aria-label', app.grid.label(it));
  }
  details() { if (this.info && !this.editor && !this.panel.contains(document.activeElement?.closest?.('.alp-note'))) this.panel.replaceChildren(round('close', 'Close the details', () => this.toggleInfo(), { class: 'round alp-shut' }), P.known(this.app, this.it, this.it.said)); }
  toggleInfo() { this.info = this.app.infoOpen = !this.info; this.panel.hidden = !this.info; this.el.classList.toggle('informed', this.info); this.head(); this.panel.replaceChildren(); this.details(); if (this.info && !still()) this.panel.animate([{ transform: 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: EASE }); if (!this.info) this.el.focus({ preventScroll: true }); }
  /** Something changed, here or on another computer. */
  fresh(items) {
    const now = this.it; if (!now) return;
    const i = items.findIndex((x) => x.id === now.id), old = this.blobs.get(now.id);
    if (i < 0) { if (this.editor) { if (this.lib.items.has(now.id)) return; this.editor.stop(); } this.items = items; if (!items.length) { this.close(true); return; } this.at = Math.min(this.at, items.length - 1); this.show(1); return; }
    this.items = items; this.at = i; this.head();
    if (this.editor) return;
    if (old && old.is !== this.it.is && old.is && this.it.is) { this.it.said = null; this.show(); } else this.details();
  }
  async edit() {
    if (this.editor || this.it.video || this.app.readonly) return;
    const it = this.it; this.endShow();
    if (!/^(?:jpe?g|jpe|jfif|png|webp|avif|bmp)$/.test(ending(it.name))) { P.ui.toast(ending(it.name) === 'gif' ? 'GIF pictures can’t be edited here, as they can move' : 'This kind of picture can’t be edited here'); return; }
    let b; try { b = await this.load(it); } catch (e) { P.ui.toast(e.message); return; }
    if (this.it !== it || this.editor) return;
    if (it.said?.moves) { P.ui.toast('This picture moves, so it can’t be edited here'); return; }
    this.zoom(1, undefined, undefined, false);
    this.editor = new P.Editor(this, it, b.blob);
    try { await this.editor.start(); } catch { this.editor?.stop(); P.ui.toast('This browser can’t open this picture for editing'); }
  }

  // ---- slide show -------------------------------------------------------------------------------------------------------------------------

  async play() {
    if (this.playing) { this.endShow(); return; }
    this.playing = true; this.el.classList.add('playing'); this.endAt = h('button', { type: 'button', class: 'alp-end quiet', onclick: () => this.endShow() }, 'End'); this.el.append(this.endAt);
    try { await this.app.root.requestFullscreen?.(); } catch { /* the window is large enough */ }
    this.app.root.addEventListener('fullscreenchange', () => { if (this.playing && !document.fullscreenElement) this.endShow(); }, { once: false });
    this.el.focus({ preventScroll: true }); this.ticking();
  }
  ticking() { clearTimeout(this.tick); if (this.playing && !this.it.video) this.tick = setTimeout(() => this.turnPage(), SHOW); }
  async turnPage() {
    if (!this.playing) return;
    const to = this.at + 1 < this.items.length ? this.at + 1 : 0, it = this.items[to]; if (to === this.at) return;
    await this.load(it).catch(() => {}); if (!this.playing) return;
    const old = this.shot.cloneNode(true); this.at = to; this.show();
    if (!still() && old.querySelector('img')) { old.classList.add('old'); this.stage.append(old); old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700 }).onfinish = () => old.remove(); }
    this.ticking();
  }
  endShow() { if (!this.playing) return; this.playing = false; clearTimeout(this.tick); this.el.classList.remove('playing'); this.endAt?.remove(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }
  key(e) {
    if (this.editor) { this.editor.key(e); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || /^(?:TEXTAREA|INPUT)$/.test(e.target.tagName)) return;
    const v = this.stage.querySelector('video'), { app } = this, id = this.it.id, ro = app.readonly;
    const act = { ArrowLeft: () => (this.k > 1 ? (this.x += 80, this.move(true)) : this.step(-1)), ArrowRight: () => (this.k > 1 ? (this.x -= 80, this.move(true)) : this.step(1)), ArrowUp: () => this.k > 1 && (this.y += 80, this.move(true)), ArrowDown: () => this.k > 1 && (this.y -= 80, this.move(true)), Home: () => this.step(-this.at), End: () => this.step(this.items.length - 1 - this.at),
      Escape: () => (this.playing ? this.endShow() : this.k > 1 ? this.zoom(1) : this.close()), ' ': () => (v ? (v.paused ? v.play().catch(() => {}) : v.pause()) : this.play()), '+': () => this.zoom(this.k * 1.5), '=': () => this.zoom(this.k * 1.5), '-': () => this.zoom(this.k / 1.5), 0: () => this.zoom(1),
      i: () => this.toggleInfo(), f: () => ro || app.star([id]), a: () => ro || app.archive([id]), e: () => this.edit(), r: () => ro || app.turn([id], 1), R: () => ro || app.turn([id], 3), Delete: () => ro || app.remove([id]), l: () => ro || app.albumMenu(this.acts.lastElementChild, [id]) }[e.key];
    if (!act || (e.target.closest('button') && (e.key === ' ' || e.key === 'Enter'))) return;
    e.preventDefault(); e.stopPropagation(); act();
  }
}
P.Viewer = Viewer;
})();
