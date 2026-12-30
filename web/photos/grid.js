// The pictures in rows, of which only those near the screen are there, and the strip at the side to jump through the years.
'use strict';

(() => {
const P = globalThis.Photos, { mark, still, finger, EASE } = P.ui, { said } = P.dates;
const AROUND = 500, FLY = 150;
let count = 0;

class Grid {
  /** `app` gets open(id), pick(ids, on), and can have order(ids, before) when the pictures can be put in another order. */
  constructor(app) {
    Object.assign(this, { app, lib: app.lib, name: `alp${++count}`, items: [], index: new Map(), tiles: new Map(), bare: new Set(), heads: new Map(), layout: null, level: 3, withHeads: true, cursor: null, from: null, keys: false, end: new AbortController() });
    this.space = h('div', { class: 'alp-space', role: 'presentation' });
    this.scroll = h('div', { class: 'alp-scroll', tabindex: '0', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Pictures' }, this.space);
    this.strip = h('div', { class: 'alp-strip', 'aria-hidden': 'true' });
    this.bubble = h('div', { class: 'alp-bubble', 'aria-hidden': 'true' });
    this.el = h('div', { class: 'alp-grid' }, this.scroll, this.strip, this.bubble);
    this.scroll.addEventListener('scroll', () => { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.draw(); }); this.show(); }, { passive: true });
    this.scroll.addEventListener('keydown', (e) => this.key(e));
    this.scroll.addEventListener('focus', () => { if (!this.cursor || !this.index.has(this.cursor)) this.cursor = this.first(); });
    this.scroll.addEventListener('blur', () => this.setKeys(false));
    this.scroll.addEventListener('contextmenu', (e) => { const id = this.idAt(e.target); if (e.pointerType === 'touch') { e.preventDefault(); return; } if (id) { e.preventDefault(); this.cursor = id; app.menuFor(id, { x: e.clientX, y: e.clientY }); } });
    this.press(); this.pinch(); this.scrub();
    this.sees = new ResizeObserver(() => { if (this.width !== this.wide()) this.place(); else this.draw(); });
    this.sees.observe(this.scroll);
  }
  wide() { const s = getComputedStyle(this.scroll); return Math.max(120, this.scroll.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)); }

  // ---- what is shown ------------------------------------------------------------------------------------------------------------

  /** Shows other pictures or the same in another size. What was at the top stays there, unless it is a new list. */
  set(items, { level = this.level, heads = true, fresh = false, fly = false, at = null } = {}) {
    const was = fly ? this.boxes() : null, hold = fresh ? null : at || this.anchor();
    this.items = items; this.level = level; this.withHeads = heads;
    this.index = new Map(items.map((it, i) => [it.id, i]));
    this.place(hold, fresh);
    if (was) this.flyFrom(was);
  }
  place(hold = this.anchor(), fresh = false) {
    this.width = this.wide();
    if (!this.scroll.clientHeight) return;
    this.layout = new P.Layout(this.items, { width: this.width, level: this.level, heads: this.withHeads, pad: this.withHeads ? 0 : 4 });
    this.space.style.height = `${this.layout.height + 40}px`;
    if (fresh) this.scroll.scrollTop = 0; else if (hold) { const i = this.index.get(hold.id); if (i !== undefined) this.scroll.scrollTop = Math.max(0, this.layout.box(i).y - hold.off); }
    this.years(); this.draw(true);
  }
  /** The picture that somebody looks at, and how far below the top it is. */
  anchor() {
    if (!this.layout?.rows.length) return null;
    const top = this.scroll.scrollTop, H = this.scroll.clientHeight;
    if (top < 4) return null;
    const c = this.cursor && this.index.get(this.cursor);
    if (c !== undefined && c !== null && this.items[c]) { const b = this.layout.box(c); if (b.y + b.h > top && b.y < top + H) return { id: this.cursor, off: b.y - top }; }
    const r = this.layout.rows[Math.min(this.layout.rows.length - 1, this.layout.rowAt(top + 40))]; return { id: this.items[r.from]?.id, off: r.y - top };
  }
  draw(whole = false) {
    const L = this.layout; if (!L) return;
    const top = this.scroll.scrollTop, H = this.scroll.clientHeight, want = new Set(), see = [];
    // Somebody who flies past doesn't see what is above and below the screen, so that comes when it gets slower.
    const fast = !whole && Math.abs(top - (this.was ?? top)) > H / 2, NEAR = fast ? 40 : AROUND; this.was = top; clearTimeout(this.slow); if (fast) this.slow = setTimeout(() => this.draw(), 90);
    for (let r = L.rowAt(top - NEAR); r < L.rows.length && L.rows[r].y < top + H + NEAR; r++) { const row = L.rows[r], in_ = row.y + row.h > top && row.y < top + H; for (let i = row.from; i < row.to; i++) { want.add(this.items[i].id); if (in_) see.push(this.items[i]); } }
    for (const [id, t] of this.tiles) if (!want.has(id)) { t.remove(); this.tiles.delete(id); this.bare.delete(id); }
    const add = [];
    for (const id of want) { let t = this.tiles.get(id); const i = this.index.get(id); if (!t) { t = this.tile(this.items[i]); this.tiles.set(id, t); add.push(t); } else if (!whole) continue; this.put(t, i); }
    if (add.length) this.space.append(...add);
    if (fast) { cancelAnimationFrame(this.painting); this.painting = 0; } else this.paint(new Set(see.map((x) => x.id))); // the colors are enough for what flies past
    const heads = new Set();
    for (let n = L.headAt(top - NEAR); n < L.heads.length && L.heads[n].y < top + H + NEAR; n++) { const x = L.heads[n], k = `${x.kind}${x.t}${x.from}`; heads.add(k); let e = this.heads.get(k); if (!e) { e = this.head(x); this.heads.set(k, e); this.space.append(e); } e.x = x; Object.assign(e.style, { transform: `translate(${x.x}px,${x.y}px)`, width: `${x.w}px` }); }
    for (const [k, e] of this.heads) if (!heads.has(k)) { e.remove(); this.heads.delete(k); }
    this.seen = see; this.lib.want(see);
    if (whole) this.marks();
    clearTimeout(this.rest); this.rest = setTimeout(() => this.sharpen(), 320);
    this.where();
  }
  /** The pictures themselves, those on the screen first. When there are too many for one frame, the others come in the next. */
  paint(seen) {
    const t0 = performance.now(), list = [...this.bare]; cancelAnimationFrame(this.painting); this.painting = 0;
    if (seen) list.sort((a, b) => seen.has(b) - seen.has(a));
    for (const id of list) {
      if (performance.now() - t0 > 5) { this.bare = new Set(list.filter((x) => this.bare.has(x))); this.painting = requestAnimationFrame(() => this.paint()); return; }
      this.bare.delete(id); const t = this.tiles.get(id), it = this.lib.items.get(id); if (t && it) this.picture(t, it);
    }
  }
  put(t, i) { const b = this.layout.box(i); Object.assign(t.style, { transform: `translate(${b.x}px,${b.y}px)`, width: `${b.w}px`, height: `${b.h}px` }); t.classList.toggle('tiny', b.h < 90 || b.w < 70); t.setAttribute('aria-posinset', i + 1); t.setAttribute('aria-setsize', this.items.length); }
  head(x) {
    const text = x.kind === 'year' ? said.year(x.t) : x.kind === 'month' ? said.month(x.t) : said.brief(x.t), e = h('div', { class: `alp-head ${x.kind}`, role: 'presentation' });
    const all = () => this.items.slice(e.x.from, e.x.to).map((i) => i.id);
    e.append(h('button', { type: 'button', class: 'alp-check', tabindex: '-1', 'aria-label': `Select ${text}`, onclick: () => { const ids = all(); this.app.pick(ids, !ids.every((id) => this.app.picked.has(id))); } }, mark('check')), h('span', {}, text));
    e.all = all;
    return e;
  }
  label(it) { return [it.video ? 'Video' : 'Picture', it.note ? it.note.split('\n')[0].slice(0, 80) : '', it.how === P.HOW.file ? `added ${said.date(it.t)}` : said.full(it.t) + (it.day ? '' : `, ${said.time(it.t)}`), P.finding.placeName(P.finding.near(it.lat, it.lon)), it.star ? 'favorite' : ''].filter(Boolean).join(', '); }
  tile(it) {
    const t = h('div', { class: 'alp-tile', role: 'option', id: `${this.name}-${it.id}`, 'data-id': it.id });
    t.img = h('img', { alt: '', draggable: 'false' }); t.img.onload = () => t.classList.add('there'); t.img.onerror = () => { t.img.removeAttribute('src'); };
    t.append(t.img, h('span', { class: 'alp-check' }, mark('check')));
    this.fill(t, it, false); this.bare.add(it.id);
    return t;
  }
  /** Everything on a tile that can change. */
  fill(t, it, whole = true) {
    const hue = it.fact?.hue; if (hue && t.hue !== hue) { t.hue = hue; t.style.background = `linear-gradient(#${hue.slice(0, 3)},#${hue.slice(3)})`; }
    const now = JSON.stringify([it.star, it.video, it.fact?.long, it.fact?.none, it.t, it.note, it.name, it.state, it.lat]);
    if (t.now !== now) {
      t.now = now; t.setAttribute('aria-label', this.label(it));
      for (const e of t.querySelectorAll('.alp-star, .alp-long, .alp-none')) e.remove();
      if (it.star) t.append(h('span', { class: 'alp-star' }, mark('starred')));
      if (it.video) t.append(h('span', { class: 'alp-long' }, it.fact?.long ? said.long(it.fact.long) : '', mark('play')));
      if (it.fact?.none) t.append(h('span', { class: 'alp-none' }, mark(it.fact.none === P.NONE.damaged ? 'broken' : it.video ? 'video' : 'photos'), h('small', {}, it.name)));
    }
    if (whole) this.picture(t, it);
  }
  picture(t, it) {
    const u = this.lib.sharpNow(it, this.side(t)) || this.lib.small(it), put = (x) => { if (x && t.isConnected !== undefined && t.img.src !== x) t.img.src = x; };
    if (typeof u === 'string') put(u); else if (u) u.then((x) => { if (this.tiles.get(it.id) === t) put(x); });
  }
  side(t) { const i = this.index.get(t.dataset.id); if (i === undefined || !this.layout) return 0; const b = this.layout.box(i); return Math.min(b.w, b.h) * Math.min(2, devicePixelRatio); }
  learned(id) { const t = this.tiles.get(id), it = this.lib.items.get(id); if (t && it) this.fill(t, it); }
  refill() { for (const [id, t] of this.tiles) { const it = this.lib.items.get(id); if (it) this.fill(t, it); } }
  /** When somebody has stopped scrolling, what is on the screen gets as sharp as it can be there. */
  async sharpen() {
    const turn = (this.turn = (this.turn || 0) + 1), list = (this.seen || []).filter((it) => { const t = this.tiles.get(it.id); return t && this.side(t) > 175 && !this.lib.sharpNow(it, this.side(t)); });
    const next = async () => { for (let it; turn === this.turn && (it = list.shift());) { const t = this.tiles.get(it.id); if (!t) continue; try { const u = await this.lib.sharp(it, Math.ceil(this.side(t) / 80) * 80); if (u && this.tiles.get(it.id) === t) { const i = new Image(); i.src = u; await i.decode().catch(() => {}); if (this.tiles.get(it.id) === t) t.img.src = u; } } catch { /* the small one stays */ } } };
    this.sharpening = true; await Promise.all([next(), next(), next()]); if (turn === this.turn) this.sharpening = false;
  }
  marks() {
    const on = this.app.picked;
    this.el.classList.toggle('picking', on.size > 0);
    for (const [id, t] of this.tiles) { t.classList.toggle('on', on.has(id)); t.setAttribute('aria-selected', String(on.has(id))); t.classList.toggle('at', this.keys && id === this.cursor); }
    for (const e of this.heads.values()) e.classList.toggle('on', on.size > 0 && e.all().every((id) => on.has(id)));
    if (this.cursor && this.tiles.has(this.cursor)) this.scroll.setAttribute('aria-activedescendant', `${this.name}-${this.cursor}`); else this.scroll.removeAttribute('aria-activedescendant');
  }

  // ---- another size ------------------------------------------------------------------------------------------------------------

  boxes() { const m = new Map(); if (still()) return m; const top = this.scroll.scrollTop; for (const it of (this.seen || []).slice(0, FLY)) { const i = this.index.get(it.id); if (i !== undefined && this.layout) { const b = this.layout.box(i); m.set(it.id, { ...b, y: b.y - top }); } } return m; }
  flyFrom(was) {
    if (still() || !this.layout) return;
    const top = this.scroll.scrollTop;
    for (const it of (this.seen || []).slice(0, FLY)) {
      const t = this.tiles.get(it.id), a = was.get(it.id), b = this.layout.box(this.index.get(it.id));
      if (a) t.animate([{ transform: `translate(${a.x}px,${a.y + top}px) scale(${a.w / b.w},${a.h / b.h})` }, { transform: `translate(${b.x}px,${b.y}px)` }], { duration: 220, easing: EASE }); else t.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    }
    for (const e of this.heads.values()) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
  }
  /** Two fingers on a touch screen go one step in or out, and the picture between them stays there. */
  pinch() {
    let from = 0; const S = this.scroll, far = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    S.addEventListener('touchstart', (e) => { from = e.touches.length === 2 ? far(e.touches) : 0; if (from) this.letGo?.(); }, { passive: true });
    S.addEventListener('touchmove', (e) => {
      if (e.touches.length < 2) return; if (e.cancelable) e.preventDefault();
      if (!from) return; const [a, b] = e.touches, k = far(e.touches) / from; if (k <= 1.35 && k >= 0.74) return;
      from = far(e.touches); const s = this.space.getBoundingClientRect(), i = this.layout?.near((a.clientX + b.clientX) / 2 - s.left, (a.clientY + b.clientY) / 2 - s.top);
      this.app.zoom(k > 1 ? 1 : -1, this.items[i] && { id: this.items[i].id, off: this.layout.box(i).y - S.scrollTop });
    }, { passive: false });
    S.addEventListener('touchend', () => { from = 0; }); S.addEventListener('touchcancel', () => { from = 0; });
  }

  // ---- mouse and touch ------------------------------------------------------------------------------------------------------------

  idAt(el) { return el.closest?.('.alp-tile')?.dataset.id || null; }
  press() {
    let down = null, held = 0, skip = false, draw = null, tick = 0;
    // A finger that stays for a moment chooses a picture, and then all that it goes over. Near the edge the pictures move along.
    const over = () => {
      const r = this.space.getBoundingClientRect(), i = this.layout.near(draw.x - r.left, draw.y - r.top); if (i < 0 || i === draw.at) return; draw.at = i;
      const [a, b] = i < draw.from ? [i, draw.from] : [draw.from, i], to = new Set(draw.was); for (const x of this.items.slice(a, b + 1)) if (draw.on) to.add(x.id); else to.delete(x.id);
      this.app.pick(null, true, true); this.app.pick([...to], true);
    }, roll = () => { const r = this.scroll.getBoundingClientRect(), k = draw.y < r.top + 56 ? draw.y - r.top - 56 : draw.y > r.bottom - 56 ? draw.y - r.bottom + 56 : 0; if (k && draw.moved) { this.scroll.scrollTop += Math.max(-56, Math.min(56, k)) / 4; over(); } tick = requestAnimationFrame(roll); };
    this.letGo = () => { clearTimeout(held); cancelAnimationFrame(tick); down = draw = null; };
    this.scroll.addEventListener('touchmove', (e) => { if (!draw) return; if (e.cancelable) e.preventDefault(); draw.x = e.touches[0].clientX; draw.y = e.touches[0].clientY; draw.moved = true; over(); }, { passive: false });
    this.space.addEventListener('pointerdown', (e) => {
      const id = this.idAt(e.target); skip = false;
      if (!id || e.button) return;
      this.setKeys(false);
      down = { id, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
      if (down.touch) held = stays(() => { if (!down) return; skip = true; this.cursor = this.from = id; const i = this.index.get(id); draw = { from: i, at: i, on: !this.app.picked.has(id), was: [...this.app.picked], x: down.x, y: down.y }; this.app.pick([id], draw.on); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); down = null; roll(); }, 420);
    });
    addEventListener('pointermove', (e) => {
      if (!down) return;
      const far = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (down.touch) { if (far > 9) { clearTimeout(held); down = null; } return; }
      if (far > 6 && this.app.canDrag) { const id = down.id; down = null; skip = true; this.drag(id, e); }
    }, { signal: this.end.signal });
    for (const what of ['pointerup', 'pointercancel']) addEventListener(what, () => this.letGo(), { signal: this.end.signal });
    this.space.addEventListener('click', (e) => {
      const id = this.idAt(e.target);
      if (skip) { skip = false; return; }
      if (!id) { const head = e.target.closest('.alp-head'); if (!this.app.picked.size) return; if (e.pointerType === 'touch') { if (head && !e.target.closest('button')) head.querySelector('button').click(); } else if (!head) this.app.pick(null); return; }
      this.cursor = id;
      if (e.shiftKey && this.from) this.range(this.from, id); else if (e.target.closest('.alp-check') || this.app.picked.size || e.ctrlKey || e.metaKey) { this.app.pick([id], !this.app.picked.has(id)); this.from = id; } else this.app.open(id);
    });
  }
  range(a, b) { let [i, j] = [this.index.get(a), this.index.get(b)]; if (i === undefined || j === undefined) return; if (i > j) [i, j] = [j, i]; this.app.pick(this.items.slice(i, j + 1).map((x) => x.id), true); }
  /** Takes pictures to an album in the side bar, or to another place in this one. */
  drag(id, e) {
    const { app } = this, ids = app.picked.has(id) ? this.items.filter((x) => app.picked.has(x.id)).map((x) => x.id) : [id], src = this.tiles.get(id)?.img.src;
    const ghost = h('div', { class: 'alp-ghost' }, src && h('img', { src, alt: '' }), ids.length > 1 && h('b', {}, String(ids.length))), line = h('div', { class: 'alp-line', hidden: true });
    P.ui.home().append(ghost); this.space.append(line); document.documentElement.classList.add('alp-dragging');
    let over = null, before, x = e.clientX, y = e.clientY, tick = 0;
    for (const i of ids) this.tiles.get(i)?.classList.add('gone');
    const move = () => {
      ghost.style.transform = `translate(${x + 10}px,${y + 8}px)`;
      const el = document.elementFromPoint(x, y), to = el?.closest('[data-album]'), inside = this.scroll.contains(el);
      if (over !== to) { over?.classList.remove('over'); to?.classList.add('over'); over = to; }
      line.hidden = true; before = undefined;
      if (!to && inside && app.order) {
        const r = this.space.getBoundingClientRect(), i = this.layout.near(x - r.left, y - r.top), b = this.layout.box(i), after = x - r.left > b.x + b.w / 2, g = this.layout.L.gap / 2;
        before = after ? this.items[i + 1]?.id ?? null : this.items[i].id;
        line.hidden = false; Object.assign(line.style, { transform: `translate(${(after ? b.x + b.w + g : b.x - g) - 1.5}px,${b.y}px)`, height: `${b.h}px` });
      }
    };
    const roll = () => { const r = this.scroll.getBoundingClientRect(), k = y < r.top + 50 ? y - r.top - 50 : y > r.bottom - 50 ? y - r.bottom + 50 : 0; if (k && app.order && x > r.left && x < r.right) { this.scroll.scrollTop += k / 4; move(); } tick = requestAnimationFrame(roll); };
    const go = (v) => { x = v.clientX; y = v.clientY; move(); }, end = (v) => {
      cancelAnimationFrame(tick); removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('keydown', esc, true);
      document.documentElement.classList.remove('alp-dragging'); line.remove(); over?.classList.remove('over'); for (const i of ids) this.tiles.get(i)?.classList.remove('gone');
      const drop = v?.type === 'pointerup';
      if (drop && over) { const r = over.getBoundingClientRect(); if (!still()) ghost.animate([{ transform: ghost.style.transform }, { transform: `translate(${r.left + 10}px,${r.top}px) scale(.3)`, opacity: 0 }], { duration: 180, easing: EASE }).onfinish = () => ghost.remove(); else ghost.remove(); app.into(over.dataset.album, ids); return; }
      ghost.remove();
      if (drop && before !== undefined) app.order(ids, before);
    }, esc = (v) => { if (v.key === 'Escape') { v.preventDefault(); v.stopPropagation(); end(); } };
    addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('keydown', esc, true);
    move(); roll();
  }

  // ---- keys ----------------------------------------------------------------------------------------------------------------------------

  first() { if (!this.layout?.rows.length) return null; const r = this.layout.rows[Math.min(this.layout.rows.length - 1, this.layout.rowAt(this.scroll.scrollTop + 10))]; return this.items[r.from]?.id || null; }
  setKeys(on) { if (this.keys !== on) { this.keys = on; this.marks(); } }
  go(i, extend) {
    i = Math.max(0, Math.min(this.items.length - 1, i));
    const id = this.items[i]?.id; if (!id) return;
    if (extend) { this.from ??= this.cursor; const all = this.reach || []; this.app.pick(all, false, true); const [a, b] = [this.index.get(this.from), i].sort((x, y) => x - y); this.reach = this.items.slice(a, b + 1).map((x) => x.id); this.app.pick(this.reach, true); } else { this.from = id; this.reach = null; }
    this.cursor = id; this.see(id); this.keys = true; this.marks();
  }
  see(id, middle) {
    const i = this.index.get(id); if (i === undefined || !this.layout) return;
    const b = this.layout.box(i), H = this.scroll.clientHeight, top = this.scroll.scrollTop, r = this.layout.rowOf[i], room = this.withHeads && r && this.layout.rows[r - 1].y + this.layout.rows[r - 1].h + 20 < b.y ? 60 : 10;
    if (middle && (b.y < top || b.y + b.h > top + H)) this.scroll.scrollTop = b.y + b.h / 2 - H / 2; else if (b.y - room < top) this.scroll.scrollTop = b.y - (r ? room : 1000); else if (b.y + b.h + 10 > top + H) this.scroll.scrollTop = b.y + b.h + 10 - H;
    this.draw();
  }
  key(e) {
    if (e.ctrlKey || e.metaKey) return;
    const at = this.index.get(this.cursor) ?? 0, L = this.layout; if (!L || !this.items.length) return;
    const page = () => Math.max(1, Math.floor(this.scroll.clientHeight / (this.layout.size + 20)));
    let to;
    if (e.altKey) { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const big = L.heads.filter((x) => x.kind !== 'day'), i = big.findIndex((x) => at >= x.from && at < x.to); to = big[Math.max(0, Math.min(big.length - 1, i + (e.key === 'ArrowDown' ? 1 : at > big[i]?.from ? 0 : -1)))]?.from; }
    else to = { ArrowRight: () => at + 1, ArrowLeft: () => at - 1, ArrowDown: () => L.beside(at, 1), ArrowUp: () => L.beside(at, -1), PageDown: () => L.beside(at, page()), PageUp: () => L.beside(at, -page()), Home: () => 0, End: () => this.items.length - 1 }[e.key]?.();
    if (to !== undefined) { e.preventDefault(); return this.keys || e.shiftKey ? this.go(to, e.shiftKey) : this.go(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key) ? at : to); } // the first arrow shows where one is
    if (e.key === 'Enter') { e.preventDefault(); this.app.open(this.items[at].id); } else if (e.key === ' ') { e.preventDefault(); this.keys = true; this.cursor = this.from = this.items[at].id; this.app.pick([this.cursor], !this.app.picked.has(this.cursor)); }
  }
  boxOf(id) { return this.tiles.get(id)?.getBoundingClientRect() || null; }

  // ---- the strip with the years ----------------------------------------------------------------------------------------------------------

  years() {
    const L = this.layout, H = this.scroll.clientHeight, on = this.withHeads && this.items.length > 1 && L.height > H * 2.2;
    this.el.classList.toggle('striped', on); this.strip.replaceChildren(); this.marksY = [];
    if (!on) return;
    let last = -99, y0 = null; const room = H - 24, d = new Date(), all = L.heads.filter((x) => x.kind !== 'day');
    for (const x of all) { d.setTime(x.t * 1000); const y = d.getUTCFullYear(), at = 12 + x.y / L.height * room; if (y !== y0) { y0 = y; if (at - last > 20) { this.strip.append(h('span', { style: `top:${at}px` }, String(y))); last = at; continue; } } if (at - last > 9 && L.L.by !== 'year') { this.strip.append(h('i', { style: `top:${at}px` })); last = Math.max(last, at - 11); } }
    this.dot = h('b', {}, mark('scrub')); this.strip.append(this.dot); this.where();
  }
  where() { if (!this.dot || !this.layout) return; const H = this.scroll.clientHeight; this.dot.style.transform = `translateY(${12 + this.scroll.scrollTop / Math.max(1, this.layout.height + 40 - H) * (H - 24)}px)`; }
  say(y, t) { this.bubble.textContent = t === null ? '' : said.short(t); this.bubble.style.transform = `translateY(${Math.max(16, Math.min(this.el.clientHeight - 16, y)) - 14}px)`; }
  /** While somebody scrolls fast it says where they are. */
  show() {
    const now = performance.now(), top = this.scroll.scrollTop, fast = Math.abs(top - (this.lastTop || 0)) / Math.max(1, now - (this.lastTime || 0)) > 3; this.lastTop = top; this.lastTime = now;
    if (!this.el.classList.contains('striped') || this.scrubbing) return;
    this.strip.classList.add('on'); clearTimeout(this.fade); this.fade = setTimeout(() => this.strip.classList.remove('on'), 1500); // a finger only finds it while something moves
    if (fast) this.bubble.classList.add('on');
    if (!this.bubble.classList.contains('on')) return;
    const H = this.scroll.clientHeight; this.say(12 + top / Math.max(1, this.layout.height + 40 - H) * (H - 24), this.layout.timeAt(top + 60));
    clearTimeout(this.quiet); this.quiet = setTimeout(() => this.bubble.classList.remove('on'), 700);
  }
  scrub() {
    const to = (e, go) => { const r = this.strip.getBoundingClientRect(), k = Math.max(0, Math.min(1, (e.clientY - r.top - 12) / (r.height - 24))), y = k * this.layout.height; if (go) this.scroll.scrollTop = k * (this.layout.height + 40 - this.scroll.clientHeight); this.say(e.clientY - r.top, this.layout.timeAt(go ? this.scroll.scrollTop + 60 : y)); this.bubble.classList.add('on'); };
    follows(this.strip);
    this.strip.addEventListener('pointerdown', (e) => { if (e.button || !this.layout) return; e.preventDefault(); this.scrubbing = true; clearTimeout(this.fade); this.strip.classList.add('on', 'held'); this.strip.setPointerCapture(e.pointerId); to(e, true); });
    this.strip.addEventListener('pointermove', (e) => { if (this.layout) to(e, this.scrubbing); });
    for (const what of ['pointerup', 'pointercancel']) this.strip.addEventListener(what, () => { this.scrubbing = false; this.strip.classList.remove('held'); this.show(); });
    this.strip.addEventListener('pointerleave', () => { if (!this.scrubbing) this.bubble.classList.remove('on'); });
  }
  over() { this.end.abort(); this.letGo(); clearTimeout(this.fade); this.sees.disconnect(); clearTimeout(this.rest); clearTimeout(this.quiet); clearTimeout(this.slow); cancelAnimationFrame(this.frame); cancelAnimationFrame(this.painting); this.turn = -1; }
}
P.Grid = Grid;
})();
