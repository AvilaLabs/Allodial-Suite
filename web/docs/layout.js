// Cuts a document into pages. The browser says how tall a paragraph is and where its lines end, and everything after that is
// adding up numbers, so a change on page 3 of 300 costs almost nothing.
//
// A page starts at a spot: { i: block, k: letters of it that were on the page before, r: row of a table, cut: where each cell goes on, notes: footnotes that go on }.
// With columns, every column is a page here, and `cols` of them make a sheet. Text beside a picture is measured with something as large
// as the rest of the picture next to it. A picture with text beside it never goes over the end of a page, so no page starts with half of one.
// If a page after a change starts at the same spot as an old one, all the old pages after it are still right.
'use strict';
(() => {
  const F = Docs.format, { length, slice, factsOf, OBJECT } = F;
  const MM = 96 / 25.4, SIZE = { a4: [210, 297], letter: [215.9, 279.4] }, LOOSE = 0.6;
  const HEADING = /^(title|subtitle|h\d)$/;

  /** Where the letter at `i` begins and ends. An emoji and a letter with marks on it are several places long, and are never cut. */
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter() : null;
  function letterAt(s, i) {
    if (!seg || (s.charCodeAt(i) < 0x300 && !(s.charCodeAt(i + 1) >= 0x300))) return [i, i + 1];
    const from = Math.max(0, i - 40), q = seg.segment(s.slice(from, i + 40)).containing(i - from);
    return q ? [from + q.index, from + q.index + q.segment.length] : [i, i + 1];
  }

  /** Lengths on the page, in pixels. */
  function geometry(page) {
    const [w, h] = page.wide ? [...SIZE[page.size]].reverse() : SIZE[page.size], m = page.margins.map((x) => x * MM), W = w * MM, H = h * MM;
    // Margins that leave no room would leave no place to write.
    const x = Math.min(1, (W - 120) / (m[1] + m[3] || 1)), y = Math.min(1, (H - 160) / (m[0] + m[2] || 1));
    const [top, right, bottom, left] = [m[0] * y, m[1] * x, m[2] * y, m[3] * x];
    const cols = page.columns || 1, gap = cols > 1 ? 28 : 0, w1 = (W - left - right - gap * (cols - 1)) / cols;
    return { W, H, top, right, bottom, left, cols, gap, inner: W - left - right, w: w1, h: H - top - bottom, name: page.size === 'a4' ? 'A4' : 'letter', mm: [w, h] };
  }

  /** A picture that text goes around. */
  const floats = (b) => b.kind === 'p' && !b.a.list && !/^(quote|code)$/.test(b.a.style || '') && factsOf(b).pics.length > 0 && b.runs.some((r) => r.o?.side);
  const NO = [null, null];

  class Layout {
    /** `box` is an element that is never seen, where things are measured. `c` is what draw.js needs. */
    constructor(box, c) {
      this.box = box; this.c = c; this.pages = []; this.rest = []; this.list = []; this.spot = null; this.known = new WeakMap(); this.noted = new WeakMap(); this.cuts = new WeakMap(); this.near = new WeakMap(); this.heads = '';
    }
    get done() { return !this.spot; }

    // ---- measuring --------------------------------------------------------------------------------------------------

    /** How a kind of paragraph is spaced. The style sheet says it once, and it's remembered. */
    kind(e, a, small) {
      const key = `${small} ${e.localName} ${a.style} ${a.list} ${a.line}`; // what is measured is in the box, so the style sheet knows it
      if (!this.kinds.has(key)) { const s = getComputedStyle(e); this.kinds.set(key, { pt: parseFloat(s.paddingTop), pb: parseFloat(s.paddingBottom), lh: parseFloat(s.lineHeight) }); }
      return this.kinds.get(key);
    }
    /** Puts blocks into the hidden box. A picture has text beside it only in the text itself, not in a cell or a footnote. */
    into(els, width, small, beside) {
      const { box } = this;
      box.style.width = `${width}px`;
      box.classList.toggle('notes', small);
      box.classList.toggle('flat', small || this.flow || width !== this.g.w);
      box.classList.toggle('free', !!beside);
      const before = beside ? beside.flatMap((s, i) => { if (!s) return []; const e = document.createElement('div'); e.style.cssText = `float:${i ? 'right' : 'left'};width:${s.w}px;height:${s.h}px`; return [e]; }) : [];
      box.replaceChildren(...before, ...els);
      this.held = null;
      this.shims = before.length;
    }
    /** What is left of the pictures beside a paragraph under its end, on the left and on the right. */
    rests(e, beside) {
      const end = e.getBoundingClientRect(), top = end.top, out = beside ? beside.map((s) => (s && s.h > end.height + 0.5 ? { w: s.w, h: s.h - end.height } : null)) : [null, null];
      let far = 0;
      for (const f of e.querySelectorAll('.side')) {
        const r = f.getBoundingClientRect(), z = getComputedStyle(f), i = z.float === 'right' ? 1 : 0, low = r.bottom + parseFloat(z.marginBottom);
        if (z.float === 'none') continue;
        far = Math.max(far, low - top);
        if (low > end.bottom + 0.5 && (!out[i] || out[i].h < low - end.bottom)) out[i] = { w: r.width + parseFloat(z.marginLeft) + parseFloat(z.marginRight), h: low - end.bottom };
      }
      return { over: out[0] || out[1] ? out : NO, far };
    }
    /** Measures some blocks in one go. The browser only has to lay them out once. */
    take(blocks, width = this.g.w, small = false) {
      const all = blocks.filter((b) => b.kind !== 'break' && this.known.get(b)?.width !== width);
      if (!all.length) return;
      const els = all.map((b) => Docs.draw.one({ b }, this.c));
      this.into(els, width, small);
      const high = els.map((e) => e.getBoundingClientRect().height);
      all.forEach((b, n) => {
        if (b.kind === 'table') { // How the browser divides the width among the columns has to be asked, as a hair less can move a word to the next line.
          const all = Docs.edit.regionsOf(b), high2 = () => [...els[n].tBodies[0].rows].map((r) => r.getBoundingClientRect().height);
          let rows = high2(), loose = false;
          if (all) { // rows held together by a cell that is higher than a page
            let sum = 0;
            loose = rows.some((h, r) => (sum = all.tied[r] ? sum + h : h) > this.g.h * 0.8 && (all.tied[r] || all.tied[r + 1]));
            if (loose) { const e = Docs.draw.table(b, { loose }, this.c); els[n].replaceWith(e); els[n] = e; rows = high2(); high[n] = e.getBoundingClientRect().height; }
          }
          let line = els[n].tBodies[0].rows[0];
          if (all) { line = document.createElement('tr'); for (const _ of b.cols) line.append(document.createElement('td')); els[n].tBodies[0].prepend(line); } // a row without larger cells
          const widths = [...line.cells].map((c) => { const f = c.firstChild; if (f) return f.getBoundingClientRect().width; const z = getComputedStyle(c); return c.getBoundingClientRect().width - parseFloat(z.paddingLeft) - parseFloat(z.paddingRight) - 1; });
          if (all) line.remove();
          this.known.set(b, { width, h: high[n], rows, widths, loose, tied: loose ? undefined : all?.tied, head: b.a?.head && b.rows.length > 1 && !all?.tied[1] && !b.rows[0].cells.some((l) => l.some((p) => factsOf(p).notes.length)) && rows[0] < this.g.h * 0.3 ? rows[0] : 0 });
          return;
        }
        if (b.kind !== 'p') { const l = els[n].firstElementChild; this.known.set(b, { width, h: high[n], lh: b.kind === 'toc' && l ? l.getBoundingClientRect().height : 0 }); return; }
        const { pt, pb, lh } = this.kind(els[n], b.a, small), side = floats(b) && width === this.g.w && !small && !this.flow, even = !b.runs.some((r) => (r.o && !r.o.note) || r.a.size);
        this.known.set(b, { width, small, h: high[n], pt, pb, lh, even, n: even ? Math.max(1, Math.round((high[n] - pt - pb) / lh)) : 0, tops: [0], starts: [0], ...(side ? this.rests(els[n]) : { over: NO, far: 0 }) });
      });
    }
    /** The same for one paragraph that stands beside what is left of a picture. */
    byside(b, beside) {
      const key = JSON.stringify(beside), was = this.near.get(b);
      if (was?.key === key && was.m.width === this.g.w) return was.m;
      const e = Docs.draw.paragraph(b, {}, this.c);
      this.into([e], this.g.w, false, beside);
      const { pt, pb, lh } = this.kind(e, b.a, false), m = { width: this.g.w, small: false, h: e.getBoundingClientRect().bottom - this.box.getBoundingClientRect().top, pt, pb, lh, even: false, n: 0, tops: [0], starts: [0], beside, ...this.rests(e, beside) };
      this.near.set(b, { key, m });
      return m;
    }
    of(b, width = this.g.w, small = false) {
      if (this.known.get(b)?.width !== width) {
        const i = this.list.indexOf(b);
        this.take(i >= 0 && width === this.g.w ? this.list.slice(i, i + 80) : [b], width, small);
      }
      return this.known.get(b);
    }
    /** Shows one paragraph in the hidden box, for looking at its lines. */
    hold(b, m) {
      if (this.held !== m) {
        this.into([Docs.draw.paragraph(b, {}, this.c)], m.width, !!m.small, m.beside || (m.far ? NO : undefined));
        this.held = m;
      }
      return this.box.lastChild;
    }
    /** The middle of a letter, from the top of the paragraph. */
    middle(e, b, i, m) {
      const range = this.range ??= document.createRange();
      let at = 0;
      for (let k = 0; k < b.runs.length; k++) {
        const r = b.runs[k];
        if (i < at + r.t.length) {
          const n = e.childNodes[k];
          if (r.o) { const q = n.getBoundingClientRect(); return r.o.side && m?.far ? null : !r.o.note ? q.bottom - 2 : q.top + q.height / 2; }
          const t = n.nodeType === 3 ? n : n.firstChild;
          range.setStart(t, i - at); range.setEnd(t, Math.min(t.data.length, Math.max(i - at + 1, letterAt(r.t, i - at)[1])));
          const all = range.getClientRects(), q = all[all.length - 1];
          return q ? q.top + q.height / 2 : null;
        }
        at += r.t.length;
      }
      return null;
    }
    /** For a paragraph with letters of several sizes or pictures: where its lines are. */
    uneven(b, m) {
      if (m.n) return;
      const e = this.hold(b, m), long = length(b.runs), starts = [0];
      let bottom = -1, at = 0, right = 0;
      b.runs.forEach((r, k) => {
        const n = e.childNodes[k], from = at;
        at += r.t.length;
        if (r.o?.side && m.far) return; // it isn't in a line
        const range = this.range ??= document.createRange();
        range.selectNode(n);
        const rects = n.nodeType === 1 && r.o ? [n.getBoundingClientRect()] : [...range.getClientRects()].filter((q) => q.width || q.height);
        for (const q of rects) {
          const mid = r.o && !r.o.note ? q.bottom - 3 : q.top + q.height / 2;
          if (bottom >= 0 && mid > bottom - 1 && q.left < right + 1) {
            // The first letter of this run that is on the new line.
            let lo = from, hi = at;
            while (lo < hi) { const x = lo + hi >> 1, z = r.o ? x : from + letterAt(r.t, x - from)[0], y = r.o ? mid : this.middle(e, b, z, m); if (y === null || y < q.top) lo = x + 1; else hi = z; }
            if (lo > starts[starts.length - 1] && lo < long) starts.push(lo);
            bottom = q.bottom;
          } else bottom = Math.max(bottom, q.bottom);
          right = q.right;
        }
      });
      m.starts = starts; m.n = starts.length; m.tops = [0];
    }
    /** How far the top of line `k` is below the top of the first. */
    top(b, m, k) {
      if (m.even) return k * m.lh;
      this.uneven(b, m);
      if (k >= m.n) return m.h - m.pt - m.pb;
      return m.tops[k] ??= this.height(b, m, 0, m.starts[k]);
    }
    height(b, m, from, to) {
      this.into([Docs.draw.paragraph(b, { from, to }, this.c)], m.width, !!m.small, m.beside || (m.far ? NO : undefined));
      return this.box.lastChild.getBoundingClientRect().height - (from ? 0 : m.pt) - (to < length(b.runs) ? 0 : m.pb);
    }
    /** How many letters are before line `k`. */
    start(b, m, k) {
      if (!m.even) this.uneven(b, m);
      if (k <= 0) return 0;
      if (k >= m.n) return length(b.runs);
      if (m.starts[k] !== undefined) return m.starts[k];
      const e = this.hold(b, m), y = e.getBoundingClientRect().top + m.pt + k * m.lh, text = F.plain(b.runs);
      let lo = 0, hi = length(b.runs);
      for (let j = k - 1; j >= 0; j--) if (m.starts[j] !== undefined) { lo = m.starts[j]; break; }
      while (lo < hi) {
        const x = lo + hi >> 1, z = letterAt(text, x)[0], mid = this.middle(e, b, z, m);
        if (mid === null || mid < y) lo = x + 1; else hi = z;
      }
      return m.starts[k] = lo;
    }
    lines(b, m) { if (!m.even) this.uneven(b, m); return m.n; }

    /** How many lines, at most `n`, are not taller than `room`. */
    most(b, m, room, n) {
      if (m.even) return Math.max(0, Math.min(n, Math.floor((room + LOOSE) / m.lh)));
      let lo = 0, hi = n;
      while (lo < hi) { const x = lo + hi + 1 >> 1; if (this.top(b, m, x) <= room + LOOSE) lo = x; else hi = x - 1; }
      return lo;
    }
    /** What is left of a paragraph after `k` letters. It is measured by itself, as its lines can end elsewhere than they did in the whole. */
    left(b, k) {
      if (!k) return b;
      let all = this.cuts.get(b);
      if (!all) this.cuts.set(b, all = new Map());
      if (!all.has(k)) all.set(k, F.para(b.id, b.a, slice(b.runs, k, length(b.runs))));
      return all.get(k);
    }

    /**
     * As much of a row of paragraphs as fits into `room`, from a spot { j, k }. Used for footnotes and tall cells.
     * Gives { parts, h, on: where it goes on or null }.
     */
    fit(list, at, room, width, small, force) {
      const parts = [];
      let { j, k } = at || { j: 0, k: 0 }, y = 0, tail = 0; // the space under the last paragraph, which a cell leaves out
      this.take(list, width, small);
      for (; j < list.length; j++, k = 0) {
        const b = this.left(list[j], k), m = this.of(b, width, small), n = this.lines(b, m), pt = k || !parts.length ? 0 : m.pt, all = this.top(b, m, n), first = !parts.length;
        let e = y + pt + all <= room + LOOSE ? n : this.most(b, m, room - y - pt, n - 1);
        // In a narrow cell a word that is cut in the middle can wrap in another way than the whole word did.
        if (e > 1 && e < n && this.height(b, m, 0, Math.max(1, this.start(b, m, e))) > room - y - pt + LOOSE) e--;
        if (!e && force && first) e = 1;
        if (e >= n) { parts.push({ b: list[j], from: k, to: length(list[j].runs), first }); y += pt + all + m.pb; tail = m.pb; continue; }
        if (e) { tail = 0; const to = k + Math.max(1, this.start(b, m, e)); parts.push({ b: list[j], from: k, to, first }); y += pt + this.top(b, m, e); k = to; }
        return { parts, h: y, tail, on: { j, k } };
      }
      return { parts, h: y, tail, on: null };
    }
    /** After a list and after code there is a little more room than between their lines. */
    after(list, i) {
      const a = list[i].a, next = list[i + 1];
      return !next || next.kind === 'break' ? 0 : !a ? 0 : a.style === 'code' ? (next.a?.style === 'code' ? 0 : 10) : a.list && !next.a?.list ? 5 : 0;
    }

    // ---- one page -----------------------------------------------------------------------------------------------------------

    /** The footnotes of some letters, by their place in the text. */
    refs(b, from = 0, to = Infinity) {
      if (!factsOf(b).notes.length) return [];
      const out = [];
      let at = 0;
      for (const r of b.runs) { if (r.o?.note && at >= from && at < to) out.push(r.o.note); at += r.t.length; }
      return out;
    }
    noteHeight(id) {
      const list = this.doc.notes.get(id);
      if (!list) return 0;
      let m = this.noted.get(list);
      if (!m || m.width !== this.g.w) this.noted.set(list, m = { width: this.g.w, h: this.fit(list, null, Infinity, this.g.w - NOTE, true).h });
      return m.h;
    }
    page(at) {
      if (this.flow) return this.piece(at);
      const { list } = this, H = this.g.h, items = [];
      let { i, k = 0, r = 0, cut = null } = at, y = 0, end = false, used = 0;
      const seen = [], on = at.notes || [];
      for (const n of on) used += this.fit(this.doc.notes.get(n.id) || [], n.at, H * 0.7 - used, this.g.w - NOTE, true, true).h;
      const LINE = 16.5; // of a footnote
      /** Whether these footnotes fit under `y`. A long one may go on over the page if at least three lines of it are here. */
      const room = (more, y, force) => {
        const all = [...seen, ...more];
        if (!all.length && !on.length) return y <= H + LOOSE;
        let left = H - y - RULE - used;
        for (const [n, id] of all.entries()) { const h = this.noteHeight(id); if (h > left + LOOSE) return n === all.length - 1 && more.length > 0 && (force ? left > LINE : h > H * 0.35 && left > LINE * 3); left -= h; }
        return left >= -LOOSE;
      };
      /** The part of a row that is taller than a page. Its footnotes need some of the room. */
      const high = (cells) => EDGE + Math.max(...cells.map((c) => c.h - c.tail)) + (cells.some((c) => c.on) ? 0 : AFTER - 1);
      const within = (cells) => cells.flatMap((c) => c.parts.flatMap((p) => this.refs(p.b, p.from, p.to)));
      const tall = (row, cut, widths) => {
        const go = (room) => row.map((l, c) => (cut && !cut[c] ? { parts: [], h: 0, tail: 0, on: null } : this.fit(l, cut?.[c], room, broad(widths, c), false, true)));
        const cells = go(H - EDGE), ids = within(cells);
        return ids.length || on.length ? go(H - EDGE - RULE - used - Math.min(H * 0.35, ids.reduce((n, id) => n + this.noteHeight(id), 0))) : cells;
      };
      /** The width of the text in a cell that may go over several columns. */
      const broad = (widths, c) => { const s = Docs.edit.regionsOf(list[i])?.at[r]?.[c]; return s && s.across > 1 ? widths.slice(c, c + s.across).reduce((n, w) => n + w, 0) + 21 * (s.across - 1) : widths[c]; };
      let beside = NO; // what is left of the pictures that the text goes around
      const under = () => Math.max(beside[0]?.h || 0, beside[1]?.h || 0);
      while (i < list.length && !end) {
        const b = list[i];
        if (beside !== NO && b.kind !== 'p') { const d = under(); y += d; items[items.length - 1].h += d; beside = NO; } // everything else begins below the picture
        if (b.kind === 'rule' || b.kind === 'other') {
          const m = this.of(b);
          if (!items.length || room([], y + m.h)) { items.push({ b, i, h: m.h }); y += m.h; i++; } else end = true;
          continue;
        }
        if (b.kind === 'toc') { // one line for each heading
          const m = this.of(b), n = b.heads.length, r0 = r;
          if (!n || !m.lh) { if (!items.length || room([], y + m.h)) { items.push({ b, i, h: m.h }); y += m.h; i++; } else end = true; continue; }
          let e = Math.floor((H - y - (on.length || seen.length ? RULE + used + seen.reduce((n, id) => n + this.noteHeight(id), 0) : 0) + LOOSE) / m.lh);
          if (!items.length) e = Math.max(1, e);
          r = Math.min(n, r0 + Math.max(0, e));
          if (r > r0) { const h = (r - r0) * m.lh + (r === n ? TOC : 0); items.push({ b, i, r0, r1: r, h }); y += h; }
          if (r >= n) { r = 0; i++; } else end = true;
          continue;
        }
        if (b.kind === 'break') { items.push({ b, i, h: 0 }); i++; end = i < list.length; break; }
        if (b.kind === 'table') {
          const m = this.of(b), r0 = r, { widths } = m, head = r0 && !cut && !items.length ? m.head : 0; // the first row again
          if (cut) { // the rest of a row that began on the page before
            const cells = tall(b.rows[r].cells, cut, widths);
            items.push({ b, i, r0: r, r1: r + 1, loose: m.loose, cut: cells.map((c, n) => ({ parts: c.parts, on: !!cut[n] })), h: high(cells) });
            seen.push(...within(cells));
            y += high(cells);
            cut = cells.some((c) => c.on) ? cells.map((c) => c.on) : null;
            if (cut) { end = true; break; }
            r++;
            if (r >= b.rows.length) { r = 0; i++; }
            continue;
          }
          const top = y;
          let whole = true;
          y += head;
          for (; r < b.rows.length; r++) {
            const more = b.rows[r].cells.flatMap((l) => l.flatMap((p) => this.refs(p)));
            const alone = !items.length && r === r0;
            let tall2 = m.rows[r]; // rows that a larger cell holds together
            if (m.tied && !m.tied[r]) for (let q = r + 1; m.tied[q]; q++) tall2 += m.rows[q];
            if (!r && m.head) tall2 += m.rows[1]; // the header never stands alone at the end of a page
            if (tall2 > H - head) tall2 = m.rows[r];
            if (!room(more, y + tall2, alone)) {
              if (!alone) { end = true; break; }
              if (head) { y -= head; whole = false; }
              const cells = tall(b.rows[r].cells, null, widths);
              items.push({ b, i, r0: r, r1: r + 1, loose: m.loose, cut: cells.map((c) => ({ parts: c.parts, on: false })), h: high(cells) });
              cut = cells.some((c) => c.on) ? cells.map((c) => c.on) : null;
              if (!cut) r++;
              whole = false; end = true;
              break;
            }
            y += m.rows[r]; seen.push(...more);
          }
          if (r > r0 && whole) items.push({ b, i, r0, r1: r, loose: m.loose, head: !!head, h: y - top + AFTER });
          if (r >= b.rows.length) { r = 0; i++; y += AFTER; } else if (y === top + head && !cut && items.length) { y = top; break; }
          continue;
        }
        const x = this.left(b, k), m = beside === NO ? this.of(x) : this.byside(x, beside), n = this.lines(x, m), first = !items.length, pt = first || k ? 0 : m.pt, all = this.refs(b, k), long = this.top(x, m, n);
        const whole = () => { const end = this.after(list, i), h = pt + long + m.pb + end; items.push({ b, i, from: k, to: length(b.runs), first, end, h }); seen.push(...all); y += h; i++; k = 0; beside = m.over === NO || !end ? m.over : m.over.map((s) => (s && s.h > end ? { w: s.w, h: s.h - end } : null)); if (!beside[0] && !beside[1]) beside = NO; };
        const deep = Math.max(long, m.far - m.pt, m.over === NO ? 0 : m.h - m.pt + Math.max(m.over[0]?.h || 0, m.over[1]?.h || 0));
        if (room(all, y + pt + deep, first && n === 1)) { whole(); continue; }
        let e = this.most(x, m, H - y - pt, n - 1);
        const to = () => k + Math.max(1, this.start(x, m, e)), refs = () => (all.length ? this.refs(b, k, to()) : all);
        while (e > 0 && !room(refs(), y + pt + this.top(x, m, e), false)) e--;
        // Never one line alone at the bottom or the top, and a heading stays in one piece.
        if (n - e === 1 && e > 0) e--;
        if ((!k && e < 2) || HEADING.test(b.a.style) || (m.far && y + pt + m.far - m.pt > H + LOOSE)) e = 0;
        if (!e && first) e = Math.max(1, this.most(x, m, H - y - pt - (on.length || all.length ? RULE + used + LINE * 2 : 0), n - 1));
        if (e >= n) whole(); else if (e > 0) { beside = NO; const z = to(); seen.push(...refs()); items.push({ b, i, from: k, to: z, first, h: pt + this.top(x, m, e) }); k = z; }
        end = true;
      }
      const far = i; // the last block that had a say in where this page ends
      // A heading goes to the next page together with what it's for.
      if (i < list.length && !k && !r && !cut) while (items.length > 1) {
        const l = items[items.length - 1];
        if (l.b.kind !== 'p' || !HEADING.test(l.b.a.style) || l.from) break;
        items.pop(); i = l.i; beside = NO;
      }
      const notes = [], next = [];
      let free = H - this.bottom(items) - under() - RULE;
      const put = (id, from, room, force) => {
        const f = this.fit(this.doc.notes.get(id) || [], from, room, this.g.w - NOTE, true, force);
        if (f.parts.length) notes.push({ id, parts: f.parts, on: !!from });
        if (f.on) next.push({ id, at: f.on });
        free -= f.h;
      };
      for (const n of on) if (next.length) next.push(n); else put(n.id, n.at, Math.min(free, H * 0.7), !notes.length);
      const mine = items.flatMap((p) => (p.b.kind === 'p' ? this.refs(p.b, p.from, p.to) : p.b.kind === 'table' ? (p.cut ? p.cut.flatMap((c) => c.parts.flatMap((q) => this.refs(q.b, q.from, q.to))) : p.b.rows.slice(p.r0, p.r1).flatMap((row) => row.cells.flatMap((l) => l.flatMap((q) => this.refs(q))))) : []));
      for (const id of mine) if (next.length) next.push({ id, at: null }); else put(id, null, free, !notes.length);
      const more = i < list.length || next.length;
      return { start: at, far, items, notes, next: more ? { i, k, r, cut, notes: next.length ? next : undefined } : null };
    }
    /** Where the text of a page ends. */
    bottom(items) { return items.reduce((n, p) => n + p.h, 0); }
    /** Without pages: pieces of about a screen or two, so that a long text doesn't have to be in the page at once. */
    piece(at) {
      const { list } = this, items = [];
      let { i } = at, h = 0;
      for (; i < list.length && h < 1800; i++) {
        const b = list[i], m = b.kind === 'break' ? { h: BREAK } : this.of(b);
        const end = b.kind === 'p' ? this.after(list, i) : 0;
        const high = m.h + (b.kind === 'table' ? AFTER : end);
        items.push({ b, i, from: 0, to: Infinity, end, h: high });
        h += high;
      }
      let notes = [];
      if (i >= list.length) {
        const ids = Docs.edit.noteOrder(this.doc).filter((n) => this.doc.notes.has(n));
        notes = ids.map((id) => ({ id, parts: this.doc.notes.get(id).map((b, n) => ({ b, first: !n })) }));
        if (ids.length) h += RULE + ids.reduce((n, id) => n + this.noteHeight(id), 0);
      }
      return { start: at, far: i, items, notes, h, next: i < list.length ? { i } : null };
    }

    // ---- all of them ------------------------------------------------------------------------------------------------------------

    /** Takes a new document. Nothing is counted yet, `run` does that. */
    set(doc, { flow = 0 } = {}) {
      const g = flow ? { W: flow, w: flow, inner: flow, cols: 1, gap: 0, h: Infinity, H: 0, top: 0, bottom: 0, left: 0, right: 0 } : geometry(doc.page), old = this.doc;
      const fresh = !old || !this.g || g.w !== this.g.w || g.h !== this.g.h || g.top !== this.g.top || g.left !== this.g.left || g.cols !== this.g.cols || !!flow !== this.flow || old.styles !== doc.styles;
      const was = this.list, list = this.listed(doc);
      if (!fresh && was === list && old.notes === doc.notes) { this.doc = doc; return; }
      this.doc = doc; this.g = g; this.flow = !!flow; this.list = list;
      if (fresh) { if (!old || g.w !== this.wide || g.h !== this.tall || old.styles !== doc.styles) { this.known = new WeakMap(); this.noted = new WeakMap(); this.near = new WeakMap(); this.kinds = new Map(); } this.wide = g.w; this.tall = g.h; this.pages = []; this.rest = []; this.spot = { i: 0 }; return; }
      let p = 0, s = 0;
      const n = Math.min(was.length, list.length);
      while (p < n && was[p] === list[p]) p++;
      while (s < n - p && was[was.length - 1 - s] === list[list.length - 1 - s]) s++;
      if (old.notes !== doc.notes) list.forEach((b, i) => { if (factsOf(b).notes.some((x) => old.notes.get(x) !== doc.notes.get(x))) { p = Math.min(p, i); s = Math.min(s, list.length - 1 - i); } });
      if (p === list.length && was.length === list.length) return;
      // Pages up to the one before the change stay. The later ones are kept until it's known whether they still begin the same.
      const all = [...this.pages, ...this.rest], shift = list.length - was.length;
      let from = 0;
      while (from + 1 < all.length && all[from].far < p && from + 1 < this.pages.length) from++;
      const spot = this.pages.length ? all[from].start : this.spot || { i: 0 };
      const same = was.length - s; // the first old block of the part at the end that is the same
      const late = this.rest.length && this.same !== Infinity ? this.same + shift : 0; // a change before this one that isn't counted yet
      this.rest = all.slice(this.pages.length ? from + 1 : 0).filter((q) => q.start.i >= same);
      for (const q of this.rest) { q.start = { ...q.start, i: q.start.i + shift }; q.far += shift; if (q.next) q.next = { ...q.next, i: q.next.i + shift }; for (const x of q.items) x.i += shift; }
      this.pages = all.slice(0, Math.min(from, this.pages.length));
      this.spot = spot;
      this.same = Math.max(list.length - s, late);
    }
    /** The blocks, with the headings in every table of contents. If a heading changes, that is a new block for the layout. */
    listed(doc) {
      if (this.from === doc.blocks) return this.list;
      this.from = doc.blocks;
      if (!doc.blocks.some((b) => b.kind === 'toc')) return doc.blocks;
      const all = Docs.edit.headings(doc), sig = JSON.stringify(all), old = this.heads === sig ? this.tocs : new Map();
      this.heads = sig; this.tocs = new Map();
      return doc.blocks.map((b) => { if (b.kind !== 'toc') return b; const x = old.get(b) || { ...b, heads: Docs.edit.tocOf(doc, b) }; this.tocs.set(b, x); return x; });
    }
    /** The number of the sheet a paragraph starts on, as far as that is known without counting. */
    sheetOf(id) {
      const p = Docs.edit.places(this.doc).by.get(id), { pages } = this;
      if (!p || (this.spot && !this.rest.length && this.spot.i <= p.i)) return 0;
      const all = this.spot ? [...pages, ...this.rest] : pages;
      let lo = 0, hi = all.length - 1;
      while (lo < hi) { const m = lo + hi + 1 >> 1; if (all[m].start.i <= p.i) lo = m; else hi = m - 1; }
      while (lo > 0 && all[lo].start.i === p.i && (all[lo].start.k || all[lo].blank)) lo--;
      return Math.floor(lo / this.g.cols) + 1;
    }
    /** Counts on until page `upto` is there, or the time is over. */
    run(upto = Infinity, until = Infinity) {
      const eq = (a, b) => a.i === b.i && (a.k || 0) === (b.k || 0) && (a.r || 0) === (b.r || 0) && !a.cut && !b.cut && !a.notes && !b.notes;
      while (this.spot && (this.pages.length <= upto) && performance.now() < until) {
        const p = this.page(this.spot);
        p.col = this.pages.length % (this.g.cols || 1);
        this.pages.push(p);
        this.spot = p.next;
        // A page break in a column leaves the other columns of the sheet empty.
        if (p.next && this.g.cols > 1 && p.items[p.items.length - 1]?.b.kind === 'break') while (this.pages.length % this.g.cols) this.pages.push({ start: p.next, far: p.far, items: [], notes: [], next: p.next, blank: true, col: this.pages.length % this.g.cols });
        if (!p.next) { this.rest = []; break; }
        while (this.rest.length && (this.rest[0].start.i < p.next.i || (this.rest[0].start.i === p.next.i && (this.rest[0].start.k || 0) < (p.next.k || 0)))) this.rest.shift();
        if (this.rest.length && this.rest[0].col === this.pages.length % (this.g.cols || 1) && !this.rest[0].blank && p.next.i >= this.same && eq(this.rest[0].start, p.next)) { this.join(); break; }
      }
      return this.done;
    }
    join() {
      const last = this.rest[this.rest.length - 1];
      for (const q of this.rest) this.pages.push(q);
      this.rest = [];
      this.spot = last.next;
      this.same = Infinity;
    }
    /** How many pages there are, or about how many while it's still counting. */
    get count() {
      if (this.done) return this.pages.length;
      const done = this.pages.length, i = this.spot.i;
      if (this.rest.length) return done + this.rest.length;
      let a = 0, b = 0;
      this.list.forEach((x, n) => { const s = factsOf(x).text.length + 40; if (n < i) a += s; else b += s; });
      return done + Math.max(1, Math.round(done && a ? b / a * done : b / 2600));
    }
    /** The page a place is on. Counts on if it has to. */
    find(p, at = 0) {
      if (p.story) { for (let n = 0; ; n++) { if (n >= this.pages.length) { if (this.done) return Math.max(0, n - 1); this.run(n); } const q = this.pages[n]; if (q?.notes.some((x) => x.id === p.story && x.parts.some((y) => y.b.id === p.id && at <= (y.to ?? Infinity)))) return n; } }
      while (this.spot && this.spot.i <= p.i) this.run(this.pages.length);
      if (!this.pages.length) return 0;
      let lo = 0, hi = this.pages.length - 1;
      while (lo < hi) { const m = lo + hi + 1 >> 1; if (this.pages[m].start.i <= p.i) lo = m; else hi = m - 1; }
      while (lo > 0 && this.pages[lo].start.i === p.i && !this.has(this.pages[lo], p, at)) lo--;
      while (lo > 0 && this.pages[lo].blank) lo--;
      return lo;
    }
    has(page, p, at) {
      return page.items.some((x) => x.i === p.i && (x.b.kind === 'p' ? at >= x.from && (at < x.to || x.to >= length(x.b.runs)) : p.r === undefined || (p.r >= x.r0 && p.r < x.r1 && (!x.cut || x.cut[p.c].parts.some((y) => y.b.id === p.id && at >= y.from && at <= y.to)))));
    }
  }
  const RULE = 17, NOTE = 22, EDGE = 14, AFTER = 11, BREAK = 26, TOC = 12;
  Docs.Layout = Layout;
  Docs.geometry = geometry;
})();
