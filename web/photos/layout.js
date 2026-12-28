// Where each picture stands. The pictures come in their order, and this puts them in rows that fill the width, below the years,
// months and days they belong to. It only does sums, and 20,000 pictures take a few milliseconds. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, DAY = 86400;

/** From the whole of it to single days. `size` is how high a row is about, and the first two steps have squares. */
const LEVELS = [
  { name: 'Years', by: 'year', size: 38, thin: 34, square: true, gap: 2 },
  { name: 'Months', by: 'month', size: 84, thin: 62, square: true, gap: 3 },
  { name: 'Weeks', by: 'month', size: 128, thin: 92, gap: 4 },
  { name: 'Days', by: 'day', size: 196, thin: 128, gap: 5 },
  { name: 'Large', by: 'day', size: 330, thin: 250, gap: 6 },
];
const HEAD = { year: 58, month: 54, day: 32 };
const ratioOf = (x) => Math.max(0.42, Math.min(3, x.ratio || 1));

class Layout {
  constructor(items, { width, level = 3, heads = true, pad = 0 }) {
    const L = LEVELS[level], n = items.length;
    Object.assign(this, { items, width, level, L, X: new Float32Array(n), W: new Float32Array(n), rowOf: new Int32Array(n), rows: [], heads: [], height: 0 });
    this.size = Math.min(width < 640 ? L.thin : L.size, width * 0.8);
    this.y = pad;
    if (!n) return;
    if (!heads) { L.square ? this.squares(0, n) : this.lines(0, n); this.height = this.y; return; }
    // The days, months or years, one after the other.
    const key = L.by === 'year' ? (d) => d.getUTCFullYear() : (d) => d.getUTCFullYear() * 12 + d.getUTCMonth(), d = new Date();
    for (let from = 0, to; from < n; from = to) {
      d.setTime(items[from].t * 1000);
      const k = key(d), low = (L.by === 'year' ? Date.UTC(k, 0) : Date.UTC(2000, k - 24000)) / 1000;
      for (to = from + 1; to < n && items[to].t >= low; to++);
      if (from) this.y += L.by === 'day' ? 20 : 10;
      this.heads.push({ y: this.y, x: 0, w: width, kind: L.by === 'year' ? 'year' : 'month', t: items[from].t, from, to });
      this.y += HEAD[L.by === 'year' ? 'year' : 'month'];
      if (L.by === 'day') this.days(from, to); else if (L.square) this.squares(from, to); else this.lines(from, to);
    }
    this.height = this.y;
  }
  row(from, to, h) { const r = this.rows.length; this.rows.push({ y: this.y, h, from, to }); for (let i = from; i < to; i++) this.rowOf[i] = r; this.y += h + this.L.gap; }
  squares(from, to) {
    const { gap } = this.L, many = Math.max(3, Math.round((this.width + gap) / (this.size + gap))), a = (this.width - gap * (many - 1)) / many;
    for (; from < to; from += many) { const end = Math.min(to, from + many); for (let i = from; i < end; i++) { this.X[i] = (i - from) * (a + gap); this.W[i] = a; } this.row(from, end, a); }
  }
  /** Rows as high as they have to be to fill the width. Only the last one may stay shorter. */
  lines(from, to) {
    const { width, size, L: { gap } } = this;
    while (from < to) {
      let sum = 0, end = from, h = Infinity;
      while (end < to) {
        const s = sum + ratioOf(this.items[end]), next = (width - gap * (end - from)) / s;
        if (next < size && end > from && size - next > h - size) break; // it fits better without this one
        sum = s; h = next; end++;
        if (h <= size) break;
      }
      this.fill([[from, end]], h > size * 1.3 ? size : h);
      from = end;
    }
  }
  /** Several groups in one row, with room between them. */
  fill(groups, h, room = 0) {
    let x = 0; const { gap } = this.L;
    for (const [from, to] of groups) { for (let i = from; i < to; i++) { this.X[i] = x; this.W[i] = ratioOf(this.items[i]) * h; x += this.W[i] + gap; } x += room; }
    this.row(groups[0][0], groups[groups.length - 1][1], h);
  }
  /** Days with few pictures stand beside each other. */
  days(from, to) {
    const { items, width, size, L: { gap } } = this, ROOM = 14;
    let line = [], sum = 0, many = 0;
    const need = (s, n, g) => (width - gap * (n - 1) - ROOM * (g - 1)) / s;
    const flush = () => {
      if (!line.length) return;
      const h = Math.min(need(sum, many, line.length), size * 1.3), head = this.y;
      this.y += HEAD.day;
      this.fill(line, h > size * 1.29 ? size : h, ROOM);
      line.forEach(([a, b], i) => this.heads.push({ y: head, x: this.X[a], w: (i + 1 < line.length ? this.X[line[i + 1][0]] - ROOM : width) - this.X[a], kind: 'day', t: items[a].t, from: a, to: b }));
      this.y += 10; line = []; sum = many = 0;
    };
    for (let a = from, b; a < to; a = b) {
      const day = Math.floor(items[a].t / DAY);
      let s = 0;
      for (b = a; b < to && Math.floor(items[b].t / DAY) === day; b++) s += ratioOf(items[b]);
      if (line.length && need(sum + s, many + b - a, line.length + 1) < size * 0.82) flush();
      if (need(s, b - a, 1) < size * 0.82) { this.heads.push({ y: this.y, x: 0, w: width, kind: 'day', t: items[a].t, from: a, to: b }); this.y += HEAD.day; this.lines(a, b); this.y += 10; } else { line.push([a, b]); sum += s; many += b - a; }
    }
    flush();
  }

  // ---- asking ---------------------------------------------------------------------------------------------------------

  /** The first row that ends below `y`. */
  rowAt(y) { let a = 0, b = this.rows.length; while (a < b) { const m = (a + b) >> 1; if (this.rows[m].y + this.rows[m].h < y) a = m + 1; else b = m; } return a; }
  headAt(y) { let a = 0, b = this.heads.length; while (a < b) { const m = (a + b) >> 1; if (this.heads[m].y + 60 < y) a = m + 1; else b = m; } return a; }
  box(i) { const r = this.rows[this.rowOf[i]]; return { x: this.X[i], y: r.y, w: this.W[i], h: r.h }; }
  /** The picture one row up or down that is the nearest to this one. */
  beside(i, by) {
    const r = this.rowOf[i] + by, x = this.X[i] + this.W[i] / 2;
    if (r < 0) return 0;
    if (r >= this.rows.length) return this.items.length - 1;
    let best = this.rows[r].from;
    for (let k = best; k < this.rows[r].to; k++) if (Math.abs(this.X[k] + this.W[k] / 2 - x) < Math.abs(this.X[best] + this.W[best] / 2 - x)) best = k;
    return best;
  }
  /** Which picture is at a point, or the nearest one. */
  near(x, y) { if (!this.rows.length) return -1; const r = this.rows[Math.min(this.rows.length - 1, this.rowAt(y))]; let k = r.from; while (k < r.to - 1 && this.X[k] + this.W[k] + this.L.gap / 2 < x) k++; return k; }
  /** When it is at some height, as the time of the first picture there. */
  timeAt(y) { const r = this.rows[Math.min(this.rows.length - 1, this.rowAt(y))]; return r ? this.items[r.from].t : null; }
}
P.Layout = Layout;
P.LEVELS = LEVELS;
})();
