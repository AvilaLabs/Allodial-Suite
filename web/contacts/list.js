// The list. Only the rows that can be seen are in the page, so 10,000 people scroll as well as ten.
'use strict';

(() => {
const C = globalThis.Contacts, { mark, avatar, marked, still, touch } = C.ui, ROW = 56, HEAD = 34;
let made = 0;

class List {
  /** `on` has open(id), pick(id, how), menu(id, at) and move(id). */
  constructor(on) {
    Object.assign(this, { on, rows: [], tops: new Float64Array(1), drawn: new Map(), cur: null, picked: new Set(), name: `alc-list-${++made}` });
    this.space = h('div', { class: 'alc-space' });
    this.box = h('div', { class: 'alc-scroll', role: 'listbox', tabindex: '0', 'aria-label': 'People', 'aria-multiselectable': 'true' }, this.space);
    this.stuck = h('div', { class: 'alc-stuck', 'aria-hidden': 'true' });
    this.side = h('div', { class: 'alc-side', 'aria-hidden': 'true' });
    this.bubble = h('div', { class: 'alc-bubble', 'aria-hidden': 'true', hidden: true });
    this.el = h('div', { class: 'alc-listbox' }, this.box, this.stuck, this.side, this.bubble);
    this.box.addEventListener('scroll', () => this.draw(), { passive: true });
    this.watch = new ResizeObserver(() => { this.letters(); this.draw(); });
    this.watch.observe(this.box);
    // A finger that stays on somebody chooses them, as on every phone.
    this.space.addEventListener('pointerdown', (e) => {
      const r = e.target.closest('.alc-row'); if (e.pointerType !== 'touch' || !e.isPrimary || !r) return;
      const end = () => { clearTimeout(wait); for (const n of ['pointerup', 'pointercancel']) removeEventListener(n, end); removeEventListener('pointermove', move); setTimeout(() => { this.held = undefined; }, 60); }, move = (m) => { if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 9) clearTimeout(wait); };
      this.held = false;
      const wait = stays(() => { this.held = true; if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(12); this.on.click(r.dataset.id, { toggle: true }); }, 420);
      for (const n of ['pointerup', 'pointercancel']) addEventListener(n, end);
      addEventListener('pointermove', move);
    });
    this.space.addEventListener('click', (e) => { const r = e.target.closest('.alc-row'); if (r && !this.held) this.on.click(r.dataset.id, { toggle: e.ctrlKey || e.metaKey || !!e.target.closest('.alc-pick'), range: e.shiftKey }); });
    this.space.addEventListener('pointerdown', (e) => { if (e.shiftKey) e.preventDefault(); });
    this.space.addEventListener('contextmenu', (e) => { const r = e.target.closest('.alc-row'); if (r) { e.preventDefault(); if (this.held !== undefined || e.pointerType === 'touch') return; this.on.menu(r.dataset.id, { x: e.clientX, y: e.clientY }); } });
    const at = (e) => { const all = [...this.side.children]; let best = null; for (const s of all) { const r = s.getBoundingClientRect(); if (e.clientY >= r.top || !best) best = s; } if (best) this.jump(best.dataset.letter); };
    follows(this.side);
    this.side.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); this.side.setPointerCapture(e.pointerId); this.sliding = true; at(e); });
    this.side.addEventListener('pointermove', (e) => { if (this.sliding) at(e); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) this.side.addEventListener(n, () => { this.sliding = false; this.bubble.hidden = true; });
  }
  /** `rows` are { head } or { id, p, name, sub, right }. People have to be in the order in which they are shown. */
  set(rows, { letters = false, words, empty } = {}) {
    this.rows = rows; this.words = words; this.at = new Map(); this.ids = [];
    this.tops = new Float64Array(rows.length + 1);
    rows.forEach((r, i) => { this.tops[i + 1] = this.tops[i] + (r.head ? HEAD : ROW); if (r.id) { this.at.set(r.id, i); this.ids.push(r.id); } });
    this.heads = letters ? rows.map((r, i) => [r.head, i]).filter((x) => x[0]) : [];
    this.sticky = rows.some((r) => r.head);
    this.space.style.height = `${this.tops[rows.length] + 12}px`;
    this.space.replaceChildren(); this.drawn.clear();
    if (empty && !rows.length) this.space.append(h('div', { class: 'alc-none' }, empty));
    this.el.classList.toggle('lettered', this.heads.length > 3);
    this.letters(); this.draw();
  }
  letters() {
    const room = Math.floor((this.box.clientHeight - (touch() ? 110 : 24)) / 15), all = this.heads?.length > 3 ? this.heads.map((x) => x[0]) : [];
    const some = all.length <= room ? all : all.filter((_, i) => i === 0 || i === all.length - 1 || Math.floor(i * room / all.length) !== Math.floor((i - 1) * room / all.length));
    if (this.shown === some.join(' ')) return;
    this.shown = some.join(' ');
    this.side.replaceChildren(...some.map((l) => h('span', { 'data-letter': l }, l)));
  }
  jump(letter) {
    const i = this.heads.find((x) => x[0] === letter)?.[1]; if (i === undefined) return;
    this.box.scrollTop = this.tops[i]; this.bubble.textContent = letter; this.bubble.hidden = false;
  }
  find(y) { let a = 0, b = this.rows.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.tops[m] <= y) a = m; else b = m - 1; } return a; }
  draw() {
    const top = this.box.scrollTop, tall = this.box.clientHeight || 600;
    if (this.rows.length) {
      const from = Math.max(0, this.find(top) - 6), to = Math.min(this.rows.length - 1, this.find(top + tall) + 6);
      for (const [i, e] of this.drawn) if (i < from || i > to) { e.remove(); this.drawn.delete(i); }
      for (let i = from; i <= to; i++) if (!this.drawn.has(i)) { const e = this.row(this.rows[i], i); e.style.transform = `translateY(${this.tops[i]}px)`; this.drawn.set(i, e); this.space.append(e); }
    }
    // The letter of the people at the top stays there until the next one pushes it away.
    let head = null, next = Infinity;
    if (this.sticky && top > 0) { let i = this.find(top); while (i >= 0 && !this.rows[i].head) i--; if (i >= 0) { head = this.rows[i].head; let k = i + 1; while (k < this.rows.length && !this.rows[k].head && this.tops[k] < top + HEAD) k++; if (this.rows[k]?.head) next = this.tops[k] - top; } }
    this.stuck.hidden = !head;
    if (head) { this.stuck.textContent = head; this.stuck.style.transform = next < HEAD ? `translateY(${next - HEAD}px)` : ''; }
  }
  row(r, i) {
    if (r.head) return h('div', { class: 'alc-head', role: 'presentation' }, r.head);
    const on = this.picked.has(r.id), e = h('div', { class: `alc-row ${on ? 'picked' : ''} ${r.id === this.cur ? 'cur' : ''}`, role: 'option', id: `${this.name}-${r.id}`, 'data-id': r.id, 'aria-selected': String(on || (!this.picked.size && r.id === this.cur)), 'aria-setsize': this.ids.length, 'aria-posinset': this.ids.indexOf(r.id) + 1 },
      h('span', { class: 'alc-pick', title: 'Choose' }, avatar(r.p), r.p2 && avatar(r.p2), h('span', { class: 'alc-check' }, mark('check'))),
      h('span', { class: 'alc-two' }, h('b', { dir: 'auto' }, r.name ? marked(r.name, this.words) : h('i', {}, 'No name')), r.sub && h('small', { dir: 'auto' }, r.subMarked ? marked(r.sub, this.words) : r.sub)), r.right && h('span', { class: 'alc-right' }, r.right));
    return e;
  }
  /** Shows who is open and who is chosen, without drawing anything else. */
  mark(cur, picked) {
    this.cur = cur; this.picked = picked;
    this.el.classList.toggle('picking', picked.size > 0);
    for (const [i, e] of this.drawn) { const id = this.rows[i].id; if (!id) continue; const on = picked.has(id); e.classList.toggle('picked', on); e.classList.toggle('cur', id === cur); e.setAttribute('aria-selected', String(on || (!picked.size && id === cur))); }
    if (cur && this.at?.has(cur)) this.box.setAttribute('aria-activedescendant', `${this.name}-${cur}`); else this.box.removeAttribute('aria-activedescendant');
  }
  see(id, middle) {
    const i = this.at?.get(id); if (i === undefined) return;
    const top = this.tops[i], b = this.box, over = this.sticky ? HEAD : 0;
    if (middle && (top < b.scrollTop + over || top + ROW > b.scrollTop + b.clientHeight)) b.scrollTop = top - b.clientHeight / 2 + ROW / 2;
    else if (top - over < b.scrollTop) b.scrollTop = i === 1 ? 0 : top - over; else if (top + ROW + 8 > b.scrollTop + b.clientHeight) b.scrollTop = top + ROW + 8 - b.clientHeight;
    this.draw();
  }
  get page() { return Math.max(1, Math.floor(this.box.clientHeight / ROW) - 1); }
  end() { this.watch.disconnect(); }
}
C.List = List;
})();
