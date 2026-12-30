// The slide show: what is in it, how it looks, playing it, and the small window where all of that is chosen. plan.js says what comes when.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, D = P.dates, { Plan, fit, room, until, trips } = P.plan, { mark, round, button, dialog, toast, still, finger } = P.ui, { KINDS, ending, count } = P.given;
const FADE = 900, LOUD = [0, 0.35, 1], SOUNDS = ['Off', 'Quiet', 'Full'], STEPS = [3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30, 45, 60, 90, 120, 180, 300, 600, 1800];
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), pixels = () => [screen.width * devicePixelRatio, screen.height * devicePixelRatio];

/** What belongs to this computer and not to the pictures: sound, when it ends, and what was shown last. A television has its own. */
const mine = { read() { let o; try { o = JSON.parse(localStorage.getItem('photos'))?.show; } catch { /* then it is as always */ } o = F.isMap(o) ? o : {}; return { sound: [0, 1, 2].includes(o.sound) ? o.sound : 0, stop: until(o.stop) || /^[1-9]\d?$/.test(o.stop) ? o.stop : '', what: F.isMap(o.what) && typeof o.what.kind === 'string' ? o.what : null }; }, write(o) { try { localStorage.setItem('photos', JSON.stringify({ ...JSON.parse(localStorage.getItem('photos') || '{}'), show: { ...mine.read(), ...o } })); } catch { /* then it is only for now */ } } };

// ---- what is in it ---------------------------------------------------------------------------------------------------------

const VIEWS = { photos: 'all', stars: 'stars', videos: 'videos', hidden: 'hidden', albums: 'all' }, NAMES = { all: 'Everything', stars: 'Favorites', videos: 'Videos', hidden: 'The archive', year: 'This year', day: 'On this day', trip: 'A trip', find: 'What was found', ids: 'The chosen ones' };
/** What somebody is looking at, as something that can be shown. */
function here(app) {
  if (app.picked.size > 1 && !app.viewer) return { kind: 'ids', ids: app.order_() };
  if (app.view === 'find') return { kind: 'find', query: app.last || '' };
  return app.album ? { kind: 'albums', ids: [app.album.id] } : { kind: VIEWS[app.view] || 'all' };
}
/** The pictures of that, as they are at this moment. */
function inside(app, w) {
  const { lib, book } = app, ids = Array.isArray(w.ids) ? w.ids : [], open = lib.list.filter((i) => !i.hide), on = (s) => { const d = D.find(s).dates[0]; return open.filter((i) => D.fits(d, i.t)); };
  switch (w.kind) {
    case 'albums': { const all = new Map(); for (const id of ids) { const a = book.album(id); if (a) for (const i of P.albums.inside(app, a)) all.set(i.id, i); } return [...all.values()]; }
    case 'ids': return ids.map((id) => lib.items.get(id)).filter(Boolean);
    case 'find': return app.shown('find', P.finding.parse(String(w.query || '')));
    case 'trip': return open.filter((i) => i.t >= w.from && i.t <= w.to);
    case 'year': return on('this year');
    case 'day': return on('on this day');
    case 'stars': return app.shown('stars');
    case 'videos': return app.shown('videos');
    case 'hidden': return app.shown('hidden');
    default: return open;
  }
}
/** As the plan wants them. If there is only one album, and it has an order of its own, that is the order. */
function entries(app, w, list) {
  const own = w.kind === 'albums' && w.ids.length === 1 && app.book.album(w.ids[0])?.by === 'own';
  return list.map((i, k) => ({ id: i.id, t: i.t, k: own ? k : i.t, is: i.is, size: i.size, video: i.video, long: i.fact?.long || 0, moves: ending(i.name) === 'gif', tall: !!i.fact?.w && i.ratio < 0.9 }));
}

// ---- how one looks ----------------------------------------------------------------------------------------------------------

/** What is behind a picture that doesn't fill the screen: the same one, very small and dark. Made large again it is soft by itself. */
function behind(source, w, h) {
  const c = h_('canvas', 96, 54), s = h_('canvas', 12, 7), k = Math.max(12 / w, 7 / h), x = s.getContext('2d'), y = c.getContext('2d');
  x.imageSmoothingQuality = y.imageSmoothingQuality = 'high';
  try { x.drawImage(source, (12 - w * k) / 2, (7 - h * k) / 2, w * k, h * k); y.drawImage(s, 1, 1, 10, 5, 0, 0, 96, 54); y.fillStyle = 'rgb(0 0 0 / .42)'; y.fillRect(0, 0, 96, 54); } catch { /* it stays black */ }
  c.className = 'alps-behind'; c.setAttribute('aria-hidden', 'true');
  return c;
}
function h_(tag, w, hh) { const c = document.createElement(tag); c.width = w; c.height = hh; return c; }
/** What is said below a picture. */
function says(app, w, it, how) {
  if (how === 'none') return [];
  if (how === 'note') return it.note ? it.note.split('\n').slice(0, 3) : [];
  if (how === 'album') { const in_ = [...app.book.doc.albums.values()].filter((a) => a.pics.has(it.id)), a = in_.find((x) => w.kind === 'albums' && w.ids.includes(x.id)) || in_[0]; return a?.name ? [a.name] : []; }
  return [it.how === P.HOW.file ? '' : D.said.date(it.t), P.finding.placeName(P.finding.near(it.lat, it.lon))].filter(Boolean);
}
/** One or two pictures on their ground. Each part is { it, el, w, h }. */
function layer(app, what, set, parts) {
  const el = h('div', { class: 'alps-layer' });
  parts.forEach(({ it, el: x, w, h: hh }, i) => {
    x.classList.add('alps-it');
    if (w && !it.video) { x.style.maxWidth = `${w * 3}px`; x.style.maxHeight = `${hh * 3}px`; } // a very small one isn't blown up
    const text = says(app, what, it, set.says), pane = h('div', { class: `alps-pane ${parts.length > 1 ? (i ? 'alps-right' : 'alps-left') : ''}` }, w ? behind(x, w, hh) : '', x, text.length ? h('div', { class: 'alps-says' }, text.map((s) => h('span', {}, s))) : '');
    el.append(pane);
  });
  return el;
}
const looks = (el, set) => { el.classList.toggle('fill', !!set.fill); };
/** Brings a layer in over the one before. Gives how long that takes. */
function bring(el, set, { lasts = 7000, turn = 0, speed = 1 } = {}) {
  const calm = still() || set.turn === 'cut', ms = calm ? 0 : (set.turn === 'zoom' ? 1.4 : 1) * FADE / speed, run = [];
  if (!calm) run.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'ease-in-out' }));
  // All of the picture stays in sight, so it grows up to its size and not beyond.
  if (!calm && set.turn === 'zoom') for (const x of el.querySelectorAll('img.alps-it')) { const [a, b] = set.fill ? [1, 1.06] : [0.94, 1], way = turn % 2 ? [b, a] : [a, b]; run.push(x.animate(way.map((k) => ({ transform: `scale(${k})` })), { duration: (lasts + FADE * 2) / speed, easing: 'linear', fill: 'both' })); }
  return { ms, run };
}

// ---- playing ------------------------------------------------------------------------------------------------------------------

class Show {
  /** `first` is the picture to begin with, and `blob` its content if it is there already. `speed` lets a test play a day in a minute. */
  constructor(app, what, { first = null, blob = null, set = null, speed = 1, limit = room(navigator.deviceMemory) } = {}) {
    Object.assign(this, { app, lib: app.lib, what, speed, limit, mine: mine.read(), set: set || { ...F.SHOW, ...app.book.doc.show }, files: new Map(), layers: [], due: 0, turn: 0, paused: false, asleep: document.hidden, over: false, begun: false, lock: null, given: new Map(blob ? [[first, blob]] : []) });
    this.stage = h('div', { class: 'alps-stage' }); this.clock = h('div', { class: 'alps-clock', hidden: true }); this.said = h('div', { class: 'alps-said', role: 'status' });
    this.bar = h('div', { class: 'alps-bar', role: 'toolbar', 'aria-label': 'Slide show' });
    this.el = h('div', { class: 'alps', role: 'dialog', 'aria-label': 'Slide show', tabindex: '-1' }, this.stage, this.clock, this.said, this.bar);
    this.el.addEventListener('keydown', (e) => this.key(e)); this.hands();
    this.wide = app.root.clientWidth > app.root.clientHeight * 1.25; this.plan = new Plan({ items: this.list(), set: this.set, wide: this.wide, limit, first });
    this.end = new AbortController(); const on = (x, what_, f) => x.addEventListener(what_, f, { signal: this.end.signal });
    on(document, 'visibilitychange', () => this.sleeps(document.hidden)); on(document, 'fullscreenchange', () => { if (this.full && !document.fullscreenElement && !this.dialog) this.close(); });
    this.sees = new ResizeObserver(() => { const w = this.stage.clientWidth > this.stage.clientHeight * 1.25; if (w !== this.wide) { this.wide = w; this.plan.change(this.set, w); } });
  }
  now() { return performance.now() * this.speed; }
  list() { const { good } = fit(inside(this.app, this.what), this.set, this.limit); return entries(this.app, this.what, good); }
  get empty() { return !this.plan.items.size; }

  async open() {
    this.app.root.append(this.el); this.sees.observe(this.stage);
    looks(this.el, this.set); this.buttons(); this.el.focus({ preventScroll: true }); this.due = this.now(); this.from = this.now(); this.stopAt = until(this.mine.stop);
    if (!still()) this.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    this.awake(); this.stay(); this.tick(); this.ticking = setInterval(() => this.tick(), Math.max(10, 250 / this.speed));
    setTimeout(() => this.soon(), 160);
    try { await this.el.requestFullscreen?.(); if (this.over && document.fullscreenElement === this.el) await document.exitFullscreen(); this.full = !this.over && document.fullscreenElement === this.el; } catch { /* then the window */ }
    this.lift();
  }
  /** Until the first picture is there, its small one is. */
  async soon() {
    if (this.over || this.layers.length) return;
    const it = this.plan.coming.map((s) => this.lib.items.get(s.ids[0])).find((i) => i && !i.video), url = it && await this.lib.small(it); if (!url || this.over || this.layers.length) return;
    const img = h('img', { alt: '', class: 'soft', src: url }); try { await img.decode(); } catch { return; } if (this.over || this.layers.length) return;
    const el = layer(this.app, this.what, { ...this.set, says: 'none' }, [{ it, el: img, w: it.fact?.w || 4000, h: it.fact?.h || 3000 }]); this.stage.append(el); this.layers.push({ el, end() {} });
  }

  // ---- fetching ------------------------------------------------------------------------------------------------------------------

  load() {
    const now = this.now(); for (const id of this.plan.want(now, Math.max(now, this.due))) this.fetch(id);
    for (const id of this.files.keys()) if (!this.plan.have.has(id)) this.files.delete(id);
    // What Photos learns from the pictures can wait while something is on its way.
    const busy = this.plan.loading.size > 0; if (busy !== !!this.held) { this.held = busy; this.lib.paused += busy ? 1 : -1; if (!busy) this.lib.work(); }
  }
  async fetch(id) {
    const { plan } = this, it = this.lib.items.get(id); plan.begin(id, this.now()); let blob;
    try { blob = this.given.get(id) || await this.app.drive.get(id, (p) => plan.progress(id, p, this.now())); } catch (e) { plan.failed(id, !!e.later, this.now()); return; }
    this.given.delete(id); if (this.over || !plan.arrived(id, this.now())) return;
    try { const x = await this.ready(it, blob); if (this.over) return; if (plan.ready(id, x.blob.size, { moves: x.moves, tall: x.w ? x.w < x.h * 0.9 : false, ...(x.loop && { loop: x.loop }) })) this.files.set(id, x); } catch { plan.failed(id, false, this.now()); }
    this.learn(it, blob);
  }
  /** Something that nothing is known about yet needn't be fetched another time for that. */
  learn(it, blob) { const i = it ? this.lib.queue.indexOf(it) : -1; if (i < 0) return; this.lib.queue.splice(i, 1); P.looking.study(blob, it.name).then((s) => this.lib.met(it, s, it.is)).catch(() => {}); }
  /** A picture as it goes onto the screen. It isn't larger than that, so many of them fit into memory and they move smoothly. */
  async ready(it, blob) {
    const type = KINDS[ending(it.name)];
    if (it.video) { if (!blob.size) throw new Error('It is empty.'); return { blob: new Blob([blob], { type }), w: it.fact?.w, h: it.fact?.h }; }
    const r = await P.reader.read(blob).catch(() => ({})), loop = r.moves ? await P.reader.loops(blob) : 0;
    if (loop) return { blob: new Blob([blob], { type }), w: r.w, h: r.h, moves: true, loop };
    const b = await createImageBitmap(blob);
    try {
      const [W, H] = pixels(), [w, hh] = [b.width, b.height], k = this.set.fill ? Math.max(W / w, H / hh) : Math.min(W / w, H / hh);
      if (k > 0.85 && blob.size < 3e6) return { blob: new Blob([blob], { type }), w, h: hh };
      const c = new OffscreenCanvas(Math.max(1, Math.round(w * Math.min(1, k))), Math.max(1, Math.round(hh * Math.min(1, k)))), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height);
      let out = await c.convertToBlob({ type: 'image/webp', quality: 0.9 }); if (out.type !== 'image/webp') out = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
      return { blob: out, w: c.width, h: c.height };
    } finally { b.close(); }
  }

  // ---- one after the other ---------------------------------------------------------------------------------------------------------

  tick() {
    if (this.over) return;
    const now = this.now();
    if ((this.stopAt && Date.now() >= this.stopAt) || (/^\d+$/.test(this.mine.stop) && now - this.from >= this.mine.stop * 3600000)) { this.close(); return; }
    this.time(now);
    if (this.asleep) return;
    this.load(); this.watch(now);
    if (!this.paused && !this.making && now >= this.due) this.next(now);
    if (now > (this.dayAt || 0)) { this.dayAt = now + 3600000; if (this.begun) this.fresh(); } // "On this day" is another day after midnight
  }
  /** A film that ends, goes quiet at its end, or got stuck. */
  watch(now) {
    const v = this.film; if (!v || this.paused) return;
    if (v.ended) { this.due = Math.min(this.due, now); return; }
    if (this.due - now < FADE * 1.2 && !v.quiet) { v.quiet = true; this.volume(v, 0, FADE); }
    if (v.currentTime !== v.was) { v.was = v.currentTime; v.wasAt = performance.now(); } else if (performance.now() - v.wasAt > 6000) this.due = Math.min(this.due, now);
  }
  async next(now = this.now(), late = now - this.due) {
    const s = this.plan.take(now, late);
    if (!s) { if (this.plan.over || (this.empty && !this.plan.loading.size)) this.close(this.begun ? '' : 'None of these can be shown here'); else if (!this.begun && now - this.from > 9000 && now < this.plan.down && !this.told) { this.told = true; toast('There is no connection. It begins once there is one'); } return; }
    const last = this.layers.at(-1);
    if (last?.key === s.ids.join() && !last.film) { this.due = now + this.plan.lasts(s); return; } // the only one there is
    this.making = true; let l = null;
    try { l = await this.make(s); } finally { this.making = false; }
    if (this.over) { l?.end(); return; }
    if (!l) { this.due = Math.min(this.due, this.now()); if (!this.asleep) this.tick(); return; }
    this.show(s, l);
  }
  /** Makes everything that is needed for the next one, while the one before is still there. Null if something is wrong with it. */
  async make(s) {
    const parts = [], urls = [], end = () => { for (const p of parts) if (p.it.video) { p.el.pause(); p.el.removeAttribute('src'); p.el.load(); } for (const u of urls) setTimeout(() => URL.revokeObjectURL(u), 3000); };
    for (const id of s.ids) {
      const it = this.lib.items.get(id), x = this.files.get(id);
      try {
        if (!it || !x) throw new Error('It is gone.');
        const url = URL.createObjectURL(x.blob); urls.push(url);
        const el = it.video ? h('video', { playsinline: true, preload: 'auto', 'aria-label': this.app.grid.label(it) }) : h('img', { alt: it.note ? it.note.split('\n')[0] : this.app.grid.label(it), draggable: 'false' }); parts.push({ it, el, w: x.w, h: x.h });
        if (!it.video) { el.src = url; await Promise.race([el.decode(), wait(15000).then(() => { throw new Error('It takes too long.'); })]); continue; }
        el.muted = !this.mine.sound || !!this.hushed; el.volume = 0;
        await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('It takes too long.')), 12000); el.onerror = () => { clearTimeout(t); no(new Error('This browser can’t play it.')); }; el.oncanplay = () => { clearTimeout(t); ok(); }; el.src = url; });
        const p = parts.at(-1); p.w = el.videoWidth; p.h = el.videoHeight; if (!p.w) throw new Error('It has no picture.');
        const known = this.plan.items.get(id); if (known && Number.isFinite(el.duration)) known.long = el.duration;
      } catch { end(); this.plan.failed(id, false, this.now()); this.files.delete(id); return null; }
    }
    const el = layer(this.app, this.what, this.set, parts);
    return { el, end, key: s.ids.join(), ids: s.ids, film: parts[0].it.video ? parts[0].el : null, run: [] };
  }
  show(s, l) {
    const now = this.now(), old = this.layers.splice(0), lasts = this.plan.lasts(s), b = bring(l.el, this.set, { lasts, turn: this.turn++, speed: this.speed });
    l.run = b.run; l.s = s; this.layers.push(l); this.stage.append(l.el); this.begun = true; this.film = l.film; this.asked = false;
    const top = old.pop(); for (const o of old) { o.end(); o.el.remove(); }
    if (top) { if (top.film) this.volume(top.film, 0, b.ms * this.speed); this.leaves?.(); const go = this.leaves = () => { clearTimeout(t); if (this.leaves === go) this.leaves = null; top.end(); top.el.remove(); }, t = setTimeout(go, b.ms + 30); }
    if (l.film) { l.film.was = -1; l.film.wasAt = performance.now(); this.due = now + (this.set.films > 0 && this.plan.items.get(s.ids[0])?.long > this.set.films ? lasts : lasts + 5000 * this.speed); if (!this.paused && !this.asleep) this.play(l.film); } else this.due = now + lasts;
    if (this.paused || this.asleep) { this.left = this.due - now; for (const r of l.run.slice(1)) r.pause(); }
  }
  /** A browser may want somebody to press something before there is sound. Then it goes on without. */
  play(v) { v.play().then(() => { if (this.film === v) this.volume(v, this.hushed ? 0 : LOUD[this.mine.sound], FADE); }, (e) => { if (this.over || this.film !== v) return; if (e.name === 'NotAllowedError' && !v.muted) { this.hushed = v.muted = true; this.buttons(); this.say(finger() ? 'Tap the speaker for sound' : 'Press S for sound'); this.play(v); } else if (e.name !== 'AbortError') this.due = this.now(); }); }
  volume(v, to, ms) {
    clearInterval(v.fading); if (to > 0) v.muted = false; const from = v.volume, t0 = performance.now(), len = ms / this.speed;
    const step = () => { const k = len > 0 ? Math.min(1, (performance.now() - t0) / len) : 1; v.volume = from + (to - from) * k; if (k >= 1) { clearInterval(v.fading); if (!to && !this.mine.sound) v.muted = true; } };
    v.fading = setInterval(step, 40); step();
  }

  // ---- what somebody does -----------------------------------------------------------------------------------------------------------

  go(d) {
    this.awake(); if (this.making) return;
    if (d < 0) { if (!this.plan.back()) { this.say('This is the first one'); return; } }
    this.pause(false); const now = this.now(); this.due = now; if (!this.asleep) { this.load(); this.next(now, 0); }
  }
  pause(on = !this.paused) {
    if (on === this.paused) return; this.paused = on; this.halt(on || this.asleep); this.buttons();
  }
  /** Holds everything as it is, or goes on. */
  halt(on) {
    if (on === !!this.halted) return; this.halted = on; const now = this.now(), l = this.layers.at(-1);
    if (on) this.left = Math.max(0, this.due - now); else this.due = now + (this.left || 0);
    for (const r of l?.run?.slice(1) || []) on ? r.pause() : r.play();
    if (this.film) if (on) this.film.pause(); else { this.film.wasAt = performance.now(); this.play(this.film); }
  }
  /** Nobody sees a hidden window, so nothing is fetched or played for it. */
  sleeps(on) { this.asleep = on; this.halt(on || this.paused); if (!on) { this.stay(); this.fresh(); } }
  sound(n = this.hushed ? this.mine.sound || 1 : (this.mine.sound + 1) % 3) { this.hushed = false; this.mine.sound = n; mine.write({ sound: n }); this.buttons(); this.say(`Sound: ${SOUNDS[n].toLowerCase()}`); const v = this.film; if (v) { if (n) v.muted = false; this.volume(v, LOUD[n], 300); } }
  /** Other settings, while it goes on. */
  change(set, own) {
    const was = this.set; this.set = { ...F.SHOW, ...set }; if (own) { const stop = this.mine.stop; Object.assign(this.mine, own); if (own.stop !== undefined && own.stop !== stop) { this.stopAt = until(own.stop); this.from = this.now(); } if (this.film && own.sound !== undefined) this.sound(own.sound); }
    looks(this.el, this.set); if (was.fill !== this.set.fill) for (const id of [...this.plan.have.keys()]) if (!this.plan.now?.ids.includes(id)) { this.plan.have.delete(id); this.files.delete(id); }
    this.plan.change(this.set, this.wide); this.fresh(); this.time(this.now(), true);
    if (was.secs !== this.set.secs && !this.film) { const l = this.plan.now && this.plan.lasts(this.plan.now); if (l) { if (this.halted) this.left = Math.min(this.left, l); else this.due = Math.min(this.due, this.now() + l); } }
    const l = this.layers.at(-1); if (was.says !== this.set.says && l?.ids) l.el.querySelectorAll('.alps-pane').forEach((p, i) => { const it = this.lib.items.get(l.ids[i]), text = it ? says(this.app, this.what, it, this.set.says) : []; p.querySelector('.alps-says')?.remove(); if (text.length) p.append(h('div', { class: 'alps-says' }, text.map((s) => h('span', {}, s)))); });
  }
  /** Something came, went or changed. What is new joins in. */
  fresh() { if (this.over) return; clearTimeout(this.looking); this.looking = setTimeout(() => { if (this.over) return; this.plan.update(this.list()); const l = this.layers.at(-1); if (l?.ids?.some((id) => !this.plan.items.has(id))) { this.due = this.now(); if (this.halted) this.left = 0; } }, 200); }

  // ---- around it ----------------------------------------------------------------------------------------------------------------------

  /** Keeps the screen on. The browser lets go of that when the window is hidden, so it is asked for again. */
  async stay() { if (this.lock || this.asking || document.hidden) return; this.asking = true; try { const l = await navigator.wakeLock?.request('screen'); if (this.over) l?.release(); else if (l) { this.lock = l; l.addEventListener('release', () => { if (this.lock === l) this.lock = null; }); } } catch { /* the computer decides */ } this.asking = false; }
  /** The clock, and moving what stands still. A bright thing in one place for days would stay visible on some televisions. */
  time(now, at_once = false) {
    const m = Math.floor(Date.now() / 1000); if (m === this.second && !at_once) return; this.second = m;
    if (!this.lock && m % 30 === 0) this.stay();
    this.clock.hidden = !this.set.clock; if (this.set.clock) { const s = D.said.time(D.here(m)); if (this.clock.textContent !== s) this.clock.textContent = s; }
    const n = Math.floor(now / 60000); if (n !== this.minute) { this.minute = n; const a = n * 2.4; this.el.style.setProperty('--dx', (Math.cos(a) * (0.5 + (n % 5) / 10)).toFixed(2)); this.el.style.setProperty('--dy', (Math.sin(a) * (0.5 + (n % 3) / 6)).toFixed(2)); }
  }
  buttons() {
    const at = this.bar.contains(document.activeElement) ? [...this.bar.children].indexOf(document.activeElement) : -1, n = this.hushed ? 0 : this.mine.sound;
    this.bar.replaceChildren(round('back', 'Previous (←)', () => this.go(-1)), round(this.paused ? 'play' : 'pause', this.paused ? 'Go on (Space)' : 'Pause (Space)', () => this.pause()), round('next', 'Next (→)', () => this.go(1)), round(`sound${n}`, `Sound: ${SOUNDS[n].toLowerCase()} (S)`, () => this.sound()), round('tune', 'Settings', () => this.settings()), round('close', 'End (Escape)', () => this.close()));
    if (at >= 0) this.bar.children[at]?.focus({ preventScroll: true });
  }
  say(s) { this.said.textContent = s; this.said.classList.add('on'); clearTimeout(this.saying); this.saying = setTimeout(() => this.said.classList.remove('on'), 1800); }
  /** Shows the buttons and the pointer for a moment. */
  awake(ms = this.paused ? 9000 : 3200) { this.el.classList.add('awake'); clearTimeout(this.dozing); this.dozing = setTimeout(() => this.doze(), ms); }
  doze() { clearTimeout(this.dozing); this.el.classList.remove('awake'); if (this.bar.contains(document.activeElement)) this.el.focus({ preventScroll: true }); }
  // Where a page can't have the whole screen, the show lies above all else in the window. As a popover it could never have the screen, so it only becomes one then.
  lift() { if (this.full || this.over || !this.el.showPopover || this.el.popover) return; this.el.popover = 'manual'; try { this.el.showPopover(); } catch { this.el.popover = null; } }
  settings() { this.pause(true); this.dialog = window_(this.app, { show: this, done: () => { this.dialog = null; if (this.full && !document.fullscreenElement) this.el.requestFullscreen?.().catch(() => { this.full = false; this.lift(); }); this.pause(false); this.el.focus({ preventScroll: true }); this.doze(); } }); }
  hands() {
    let at = null;
    this.el.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' && (Math.abs(e.movementX) + Math.abs(e.movementY) > 1)) this.awake(); });
    follows(this.stage);
    this.stage.addEventListener('pointerdown', (e) => { at = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; });
    this.stage.addEventListener('pointerup', (e) => { if (!at || !e.isPrimary) return; const dx = e.clientX - at.x, dy = e.clientY - at.y; at = null; if (e.pointerType !== 'touch') { this.awake(); return; } if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) this.go(dx < 0 ? 1 : -1); else if (dy > 90) this.close(); else if (Math.hypot(dx, dy) < 12) this.el.classList.contains('awake') ? this.doze() : this.awake(); });
    this.stage.addEventListener('pointercancel', () => { at = null; });
  }
  /** The keys of a keyboard, and those of the remote control of a television. */
  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const list = [...this.bar.children], i = list.indexOf(document.activeElement), on = i >= 0, to = (n) => { this.awake(6000); list[(n + list.length) % list.length].focus({ preventScroll: true }); };
    if (on && (e.key === ' ' || e.key === 'Enter')) { this.awake(6000); e.stopPropagation(); return; }
    const act = { ArrowRight: () => (on ? to(i + 1) : this.go(1)), ArrowLeft: () => (on ? to(i - 1) : this.go(-1)), ArrowUp: () => to(on ? i : 1), ArrowDown: () => (on ? this.doze() : to(1)), ' ': () => { this.pause(); this.awake(); }, Enter: () => { this.pause(); this.awake(); }, s: () => this.sound(), S: () => this.sound(), Escape: () => this.close(), GoBack: () => this.close(), BrowserBack: () => this.close(),
      MediaPlayPause: () => this.pause(), MediaPlay: () => this.pause(false), MediaPause: () => this.pause(true), MediaStop: () => this.close(), MediaTrackNext: () => this.go(1), MediaTrackPrevious: () => this.go(-1), PageDown: () => this.go(1), PageUp: () => this.go(-1) }[e.key];
    if (!act) { if (e.key !== 'Tab') e.stopPropagation(); else this.awake(6000); return; }
    e.preventDefault(); e.stopPropagation(); act();
  }
  close(why = '') {
    if (this.over) return; this.over = true;
    clearInterval(this.ticking); for (const t of [this.looking, this.dozing, this.saying]) clearTimeout(t);
    this.end.abort(); this.sees.disconnect(); if (this.held) { this.lib.paused--; this.lib.work(); } this.lock?.release().catch(() => {}); this.lock = null;
    if (this.film) clearInterval(this.film.fading); this.leaves?.(); const out = document.fullscreenElement === this.el ? document.exitFullscreen().catch(() => {}) : null;
    const at = this.layers.at(-1)?.ids?.[0], end = () => { for (const l of this.layers) l.end(); this.layers = []; this.files.clear(); this.el.remove(); };
    if (still()) end(); else { this.film?.pause(); this.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }); setTimeout(end, 180); }
    this.app.showEnded(at); if (why) setTimeout(() => toast(why), out ? 250 : 0);
    // Nothing else can have the keys until the whole screen is given back.
    Promise.race([out, wait(800)]).then(() => { if (!this.app.over && !this.app.show && (this.el.contains(document.activeElement) || document.activeElement === document.body)) this.app.refocus(); });
  }
}

// ---- where it is chosen ---------------------------------------------------------------------------------------------------------------

let names = 0;
const lasting = (s) => (s < 60 ? `${s} seconds` : s === 60 ? '1 minute' : s === 90 ? '1½ minutes' : `${s / 60} minutes`);
/** Some words of which one is chosen. */
function pick(label, options, value, on) {
  const name = `alps${++names}`;
  return h('div', { class: 'alps-pick', role: 'radiogroup', 'aria-label': label }, options.map(([v, text]) => { const i = h('input', { type: 'radio', name }); i.checked = v === value; i.addEventListener('change', () => on(v)); return h('label', {}, i, h('span', {}, text)); }));
}
function select(label, options, value, on) { const s = h('select', { class: 'alp-in', 'aria-label': label }, options.map(([v, text]) => h('option', { value: String(v) }, text))); s.value = String(value); s.addEventListener('change', () => on(options.find(([v]) => String(v) === s.value)[0])); return s; }
const row = (label, ...inside_) => h('div', { class: 'alps-row' }, h('span', {}, label), h('div', {}, inside_));
const tick = (text, value, on) => { const c = h('input', { type: 'checkbox' }); c.checked = !!value; c.addEventListener('change', () => on(c.checked ? 1 : 0)); return h('label', { class: 'alps-check' }, c, text); };

/** A little one with the small pictures, so that somebody sees what the settings do. Nothing is fetched for it. */
class Sample {
  constructor(app) { Object.assign(this, { app, n: 0, list: [] }); this.stage = h('div', { class: 'alps-stage' }); this.clock = h('div', { class: 'alps-clock' }); this.el = h('div', { class: 'alps alps-sample', 'aria-hidden': 'true' }, this.stage, this.clock); this.on = setInterval(() => { if (this.el.isConnected) this.next(); else if (this.was) clearInterval(this.on); }, 2600); }
  set(what, set, items) { const key = items.slice(0, 40).map((i) => i.id).join(); this.what = what; this.how = set; looks(this.el, set); this.clock.textContent = set.clock ? D.said.time(D.here(Date.now() / 1000)) : ''; if (key !== this.key) { this.key = key; this.n = 0; this.list = items.filter((i) => !i.video && i.fact && !i.fact.none).slice(0, 40); } this.next(); }
  async next() {
    this.was = true; const { list, app } = this; if (!list.length) { this.stage.replaceChildren(); return; }
    const it = list[this.n % list.length], up = (i) => i?.fact?.w && i.ratio < 0.9, two = this.how.pairs && up(it) && list.length > 1 ? list.find((x) => x !== it && up(x)) : null, run = (this.run = (this.run || 0) + 1), parts = [];
    for (const i of [it, two].filter(Boolean)) { const url = app.lib.sharpNow(i, 200) || await app.lib.small(i); if (!url) continue; const el = h('img', { alt: '', src: url }); try { await el.decode(); } catch { continue; } parts.push({ it: i, el, w: 4000 * i.ratio, h: 4000 }); }
    if (run !== this.run || !parts.length) { if (!parts.length) this.n++; return; }
    const el = layer(app, this.what, this.how, parts), b = bring(el, this.how, { lasts: 2600, turn: this.n++ }); this.stage.append(el);
    setTimeout(() => { while (this.stage.firstChild && this.stage.firstChild !== el && el.isConnected) this.stage.firstChild.remove(); }, b.ms + 30);
  }
}

/** All settings on one screen. With `show` they are for one that is running. */
function window_(app, { what = here(app), show = null, done = null } = {}) {
  const own = mine.read(), set = { ...F.SHOW, ...app.book.doc.show }, albums = P.albums.sorted(app).filter((x) => x.n), far = show ? [] : trips(app.lib.list), limit = room(navigator.deviceMemory);
  if (!show && what.kind === 'all' && own.what && inside(app, own.what).length) what = own.what;
  const sample = show ? null : new Sample(app), sum = h('p', { class: 'alps-sum', role: 'status' }), listed = h('div', { class: 'alps-what', role: 'group', 'aria-label': 'What to show' }); let ok = null, items = [];
  const save = () => app.book.change({ show: { ...app.book.doc.show, ...set } }, { undo: false }), changed = () => { if (show) { save(); show.change(set, own); } fresh(); };
  const fresh = () => {
    const w = show ? show.what : what, f = fit(inside(app, w), set, limit), films = f.good.filter((i) => i.video).length, n = f.good.length - films, secs = entries(app, w, f.good).reduce((s, i) => s + (i.video ? (set.films > 0 ? Math.min(set.films, i.long || 20) : i.long || 20) : set.secs), 0); items = f.good;
    const parts = [n && count(n, 'picture'), films && count(films, 'video')].filter(Boolean).join(' and '), big = f.large.filter((i) => i.video).length;
    sum.replaceChildren(...[f.good.length ? `${parts}, ${secs < 90 ? 'about a minute' : secs < 5400 ? `about ${Math.round(secs / 60)} minutes` : `about ${Math.round(secs / 3600)} hours`}.` : 'There is nothing to show here.', f.large.length && `${big === f.large.length ? count(big, 'video') : count(f.large.length, 'file')} ${f.large.length === 1 ? 'is' : 'are'} too large for this.`, f.broken.length && `${count(f.broken.length, 'file')} can’t be shown by this browser.`].filter(Boolean).map((s) => h('span', {}, s)));
    if (ok) ok.disabled = !f.good.length;
    sample?.set(w, set, set.order === 'old' ? [...f.good].sort((a, b) => a.t - b.t) : f.good);
  };
  const put = (k) => (v) => { set[k] = v; changed(); }, mineTo = (k) => (v) => { own[k] = v; mine.write({ [k]: v }); changed(); };
  if (!show) {
    const name = `alps${++names}`, was = here(app), one = [...(['ids', 'find', 'videos', 'hidden'].includes(was.kind) ? [was] : []), { kind: 'all' }, { kind: 'stars' }, { kind: 'year' }, { kind: 'day' }, ...far.map((x) => ({ kind: 'trip', from: x.from, to: x.to, name: [P.finding.placeName(P.finding.near(x.lat, x.lon)).replace(/^Near /, ''), D.said.short(x.from)].filter(Boolean).join(', ') }))];
    if (what.kind === 'trip' && !one.some((w) => w.from === what.from && w.to === what.to)) one.push(what);
    const same = (a, b) => a.kind === b.kind && a.from === b.from && a.to === b.to, boxes = [], radios = [];
    for (const w of one) { const n = inside(app, w).length; if (!n && w.kind !== 'all') continue; const i = h('input', { type: 'radio', name }); i.checked = same(w, what); radios.push(i); i.addEventListener('change', () => { what = w; for (const b of boxes) b.checked = false; fresh(); }); listed.append(h('label', {}, i, h('span', { class: 'alp-grow' }, w.name || (w.kind === 'find' ? `Found: ${w.query}` : NAMES[w.kind])), h('small', {}, n.toLocaleString('en')))); }
    if (albums.length) listed.append(h('p', {}, 'Albums'));
    for (const { a, n } of albums) { const c = h('input', { type: 'checkbox' }); c.checked = what.kind === 'albums' && what.ids.includes(a.id); boxes.push(c); c.addEventListener('change', () => { const ids = albums.filter((x, k) => boxes[k].checked).map((x) => x.a.id); what = ids.length ? { kind: 'albums', ids } : { kind: 'all' }; for (const r of radios) r.checked = false; if (!ids.length) { const k = radios.find((r) => r.nextSibling.textContent === NAMES.all); if (k) k.checked = true; } fresh(); }); listed.append(h('label', {}, c, h('span', { class: 'alp-grow' }, a.name || 'Album'), h('small', {}, n.toLocaleString('en')))); }
  }
  const at = STEPS.reduce((b, s, i) => (Math.abs(s - set.secs) < Math.abs(STEPS[b] - set.secs) ? i : b), 0), out = h('output', {}, lasting(set.secs)), range = h('input', { type: 'range', min: '0', max: String(STEPS.length - 1), value: String(at), 'aria-label': 'How long each picture stays', 'aria-valuetext': lasting(set.secs) }); range.value = String(at);
  range.addEventListener('input', () => { set.secs = STEPS[range.value]; out.textContent = lasting(set.secs); range.setAttribute('aria-valuetext', out.textContent); }); range.addEventListener('change', changed);
  const clock = h('input', { type: 'time', class: 'alp-in', 'aria-label': 'When it ends', hidden: !until(own.stop) }); clock.value = until(own.stop) ? own.stop.padStart(5, '0') : '23:00'; clock.addEventListener('change', () => { if (until(clock.value)) mineTo('stop')(clock.value); });
  const ends = select('When it ends', [['', set.again ? 'When you end it' : 'After the last one'], ['1', 'After an hour'], ['2', 'After 2 hours'], ['4', 'After 4 hours'], ['8', 'After 8 hours'], ['at', 'At a time']], until(own.stop) ? 'at' : own.stop, (v) => { clock.hidden = v !== 'at'; mineTo('stop')(v === 'at' ? clock.value : v); });
  if (!ends.value) ends.value = '';
  const filmsOf = [[0, 'Play all of each'], [10, 'Up to 10 seconds'], [30, 'Up to 30 seconds'], [60, 'Up to a minute'], [-1, 'Leave them out']]; if (!filmsOf.some(([v]) => v === set.films)) filmsOf.splice(1, 0, [set.films, `Up to ${lasting(set.films)}`]);
  const how = h('div', { class: 'alps-how' },
    row('Each for', range, out),
    row('Order', pick('Order', [['mixed', 'Shuffled'], ['old', 'In order'], ['new', 'Newest']], set.order, put('order'))),
    row('Change', pick('Change', [['fade', 'Fade'], ['zoom', 'Slow zoom'], ['cut', 'Cut']], set.turn, put('turn'))),
    row('Size', pick('Size', [[0, 'Whole picture'], [1, 'Fill the screen']], set.fill, put('fill'))),
    row('Videos', select('Videos', filmsOf, set.films, put('films'))),
    row('Sound', pick('Sound of videos', SOUNDS.map((s, i) => [i, s]), own.sound, mineTo('sound'))),
    row('Text', select('Text', [['none', 'None'], ['place', 'Date and place'], ['note', 'Caption'], ['album', 'Album']], set.says, put('says'))),
    row('Ends', ends, clock),
    h('div', { class: 'alps-ticks' }, tick('Upright pictures in pairs', set.pairs, put('pairs')), tick('Go round again', set.again, (v) => { ends.options[0].textContent = v ? 'When you end it' : 'After the last one'; put('again')(v); }), tick('Clock', set.clock, put('clock'))));
  const start = () => { save(); mine.write({ what: what.kind === 'ids' || what.kind === 'find' ? own.what : what }); box.close(); app.play({ what, set: { ...set } }); };
  const box = dialog('Slide show', h('div', { class: `alps-set ${show ? 'only' : ''}` }, show ? '' : h('div', { class: 'alps-side' }, sample.el, sum, listed), how), show ? [button('Done', () => box.close(), 'solid')] : [button('Cancel', () => box.close()), (ok = button('Start', start, 'solid'))], { wide: !show });
  box.classList.add('alps-box'); box.addEventListener('close', () => { clearInterval(sample?.on); done?.(); });
  fresh(); (ok || range).focus({ preventScroll: true }); listed.querySelector('input:checked')?.scrollIntoView?.({ block: 'nearest' });
  return box;
}
P.show = { Show, open: window_, here, inside };
})();
