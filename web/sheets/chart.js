// Charts, drawn as SVG. What a chart is made of is in the file as plain words, and everything left out is chosen from the numbers.
//
//   type    column, bar, line, area, scatter, pie, ring, histogram or combo
//   stack   'stack' puts the series on top of each other, 'share' does too and makes every total 100%
//   series  { key: { as: 'line' | 'column' | 'area', right: true, trend: 'line' | 'curve' | 'average', colour: '#11604f' } }
//   skip    [keys of series that are left out]. A key is the name of the column, or of the row if each row is a series
//   labels, legend, xTitle, yTitle, rTitle, min, max, log, bins, across, first, heads
'use strict';

(() => {
const { Sheets } = globalThis;
const NS = 'http://www.w3.org/2000/svg', COLOURS = 8;
const el = (tag, at, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in at) if (at[k] !== null && at[k] !== undefined) e.setAttribute(k, at[k]); for (const c of kids.flat()) if (c) e.append(c); return e; };
const CHARTS = { column: 'Columns', bar: 'Bars', line: 'Lines', area: 'Area', combo: 'Columns and lines', scatter: 'Points', pie: 'Pie', ring: 'Ring', histogram: 'Spread of values' };
const TRENDS = { line: 'Straight line', curve: 'Growing curve', average: 'Moving average' };

const scale = Sheets.chartScale;
const pen = document.createElement('canvas').getContext('2d');
const wide = (s, size = 12) => { pen.font = `${size}px Inter, system-ui, sans-serif`; return pen.measureText(s).width; };
const cut = (s, w, size) => { if (wide(s, size) <= w) return s; let n = Math.min(s.length, 200); while (n > 1 && wide(s.slice(0, n) + '…', size) > w) n--; return s.slice(0, n) + '…'; };
const words = (x, y, s, more = {}) => { const t = el('text', { x, y, ...more }); t.textContent = s; return t; };
const full = (v, f) => Sheets.show(v, f && f !== '@' ? f : 'General', 15).text.trim();
const HEX = /^#[0-9a-f]{6}$/, isDark = () => document.documentElement.classList.contains('als-dark');

/** Numbers beside an axis: short, and all with the same decimals. */
function shorter(s, form, log) {
  const far = Math.max(Math.abs(s.a), Math.abs(s.b)), [by, mark] = far >= 1e12 ? [1e12, 'T'] : far >= 1e9 ? [1e9, 'B'] : far >= 1e6 ? [1e6, 'M'] : far >= 1e4 && !log ? [1e3, 'K'] : [1, ''];
  if (form && Sheets.isDate(form)) return (v) => full(v, form);
  if (form && /%/.test(form)) return (v) => full(v, s.step >= 0.01 ? '0%' : '0.0%');
  const sign = /^(?:_?\(?\[\$([^\]-]*)[^\]]*\]|_?\(?"?([$€£¥])"?)/.exec(form || ''), head = sign ? sign[1] || sign[2] : '', step = s.step / by;
  const p = Math.max(0, Math.min(8, -Math.floor(Math.log10(step) + 1e-9))), more = Math.abs(step * 10 ** p - Math.round(step * 10 ** p)) > 1e-6 ? 1 : 0, places = Number.isInteger(Sheets.fifteen(step)) ? 0 : p + more;
  return (v) => { if (log) return head + full(v, v >= 1000 ? '#,##0' : 'General'); const a = Math.abs(v) / by; return (v < 0 ? '−' : '') + head + full(a, `#,##0${places ? '.' + '0'.repeat(places) : ''}`) + (v ? mark : ''); };
}
/** A line through points, as { at(x), say }. */
function trend(kind, xs, ys) {
  const l = xs.map((x, i) => [x, ys[i]]).filter((p) => p[1] !== null && Number.isFinite(p[0]) && (kind !== 'curve' || p[1] > 0));
  if (l.length < 2) return null;
  const n = l.length, Y = (v) => (kind === 'curve' ? Math.log(v) : v), mx = l.reduce((a, p) => a + p[0], 0) / n, my = l.reduce((a, p) => a + Y(p[1]), 0) / n;
  let xy = 0, xx = 0, yy = 0; for (const [x, y] of l) { xy += (x - mx) * (Y(y) - my); xx += (x - mx) ** 2; yy += (Y(y) - my) ** 2; }
  if (!xx) return null;
  const m = xy / xx, b = my - m * mx, fit = yy ? (xy * xy) / (xx * yy) : 1;
  return { at: (x) => (kind === 'curve' ? Math.exp(m * x + b) : m * x + b), m, b, fit };
}
const moving = (ys, k) => ys.map((_, i) => { if (i < k - 1) return null; const l = ys.slice(i - k + 1, i + 1).filter((v) => v !== null); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null; });
/** Draws a chart. `say(event, title, rows)` shows what is under the mouse, with rows of [colour, name, text]. */
function chart(book, c, w, h, say) {
  const type = Object.hasOwn(CHARTS, c.type) ? c.type : 'column', svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: 'als-chart-svg', role: 'img' }), P = 16;
  const d = c.range ? Sheets.chartData(book, c) : { series: [], labels: [] }, keys = new Map(d.series.map((s) => [s.n, s.key])), own = (k) => { const x = c.series && typeof c.series === 'object' && c.series[keys.get(k)]; return x && typeof x === 'object' ? x : {}; };
  let top = P;
  if (c.title) { svg.append(words(P, P + 13, cut(String(c.title), w - 2 * P - 28, 15), { class: 'als-c-title' })); top += 32; }
  svg.setAttribute('aria-label', `${CHARTS[type]}${c.title ? ', ' + c.title : ''}. ${d.series.slice(0, 8).map((s) => { const l = s.values.filter((v) => v !== null); return `${s.name}: ${l.length} values from ${full(l.reduce((a, b) => Math.min(a, b), Infinity), s.format)} to ${full(l.reduce((a, b) => Math.max(a, b), -Infinity), s.format)}`; }).join('. ')}`);
  const empty = (t) => { svg.append(words(w / 2, h / 2, t, { 'text-anchor': 'middle' })); return svg; };
  if (!d.series.length || !d.labels.length) return empty(c.range ? 'There are no numbers in these cells' : 'The cells of this chart are gone');
  /** The colour of a series. The ninth and later ones are drawn weaker, and as broken lines. */
  const tint = (k) => { const x = own(k).colour; return HEX.test(x) ? (isDark() ? Sheets.ui.dark(x) : x) : `var(--als-c${k % COLOURS})`; }, fill = (k) => `fill:${tint(k)}${k >= COLOURS ? ';fill-opacity:.6' : ''}`, line = (k) => `stroke:${tint(k)}${k >= COLOURS ? ';stroke-dasharray:6 3' : ''}`;
  /** Names of the series in a row at the top. */
  const legend = (l) => { let x = P, y = top + 5; for (const [k, name, dash] of l) { const n = cut(name, 150), t = wide(n) + 32; if (x + t > w - P && x > P) { x = P; y += 18; } svg.append(dash ? el('path', { d: `M${x} ${y}h9`, style: line(k), class: 'als-c-path' }) : el('rect', { x, y: y - 4.5, width: 9, height: 9, rx: 3, style: fill(k) }), words(x + 14, y + 4, n)); x += t; } top = y + 19; };

  // ---- parts of a whole
  if (type === 'pie' || type === 'ring') {
    const s = d.series[0]; let l = s.values.map((v, i) => ({ v: Math.max(0, v || 0), name: d.labels[i], k: i })).filter((x) => x.v > 0);
    const sum = l.reduce((a, x) => a + x.v, 0);
    if (!sum) return empty('There is nothing above zero to show');
    if (l.length > COLOURS) { const small = new Set(l.slice().sort((a, b) => b.v - a.v).slice(COLOURS - 1)); l = [...l.filter((x) => !small.has(x)), { v: [...small].reduce((a, x) => a + x.v, 0), name: 'The rest', rest: true }]; }
    l.forEach((x, i) => { x.k = i; });
    const share = (x) => `${((x.v / sum) * 100).toFixed(1)}%`, side = w > h * 1.15, room = side ? Math.min(w * 0.46, 46 + Math.max(...l.map((x) => wide(x.name) + wide(share(x)) + 12))) : 0, line2 = side ? 0 : 20 * Math.ceil(l.length / 2), low = h - P - (side ? 0 : line2), r = Math.max(10, Math.min(low - top, w - room - 2 * P) / 2), x0 = side ? P + (w - room - 2 * P) / 2 : w / 2, y0 = top + (low - top) / 2, hole = type === 'ring' ? r * 0.62 : 0;
    let a = -Math.PI / 2; const g = el('g', { class: 'als-marks' });
    for (const x of l) {
      const b = a + (x.v / sum) * 2 * Math.PI, at = (t, q) => `${(x0 + q * Math.cos(t)).toFixed(2)} ${(y0 + q * Math.sin(t)).toFixed(2)}`, big = b - a > Math.PI ? 1 : 0, col = x.rest ? 'fill:var(--dim)' : fill(x.k);
      const path = l.length === 1 ? el('path', { d: `M${x0 - r} ${y0}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0${hole ? `M${x0 - hole} ${y0}a${hole} ${hole} 0 1 0 ${2 * hole} 0a${hole} ${hole} 0 1 0 ${-2 * hole} 0` : ''}`, style: col, 'fill-rule': 'evenodd' }) : el('path', { d: hole ? `M${at(a, r)}A${r} ${r} 0 ${big} 1 ${at(b, r)}L${at(b, hole)}A${hole} ${hole} 0 ${big} 0 ${at(a, hole)}Z` : `M${at(a, 0)}L${at(a, r)}A${r} ${r} 0 ${big} 1 ${at(b, r)}Z`, style: col, class: 'als-slice' });
      path.addEventListener('pointermove', (e) => say(e, x.name, [[x.rest ? 'var(--dim)' : tint(x.k), s.name, `${full(x.v, s.format)}, ${share(x)}`]])); path.addEventListener('pointerleave', () => say(null));
      g.append(path);
      a = b;
    }
    svg.append(g);
    if (hole > 34) svg.append(words(x0, y0 + 2, cut(full(sum, s.format), hole * 1.7, 19), { 'text-anchor': 'middle', class: 'als-c-sum' }), words(x0, y0 + 19, 'Total', { 'text-anchor': 'middle' }));
    const row = side ? Math.min(23, (h - top - P) / l.length) : 20, y1 = side ? y0 - (l.length * row) / 2 + row / 2 : low + 14;
    l.forEach((x, i) => { const X = side ? w - room - P + 8 : P + (i % 2) * ((w - 2 * P) / 2), W = side ? room - 8 : (w - 2 * P) / 2 - 12, y = y1 + (side ? i : i >> 1) * row, t = share(x); svg.append(el('rect', { x: X, y: y - 4.5, width: 9, height: 9, rx: 3, style: x.rest ? 'fill:var(--dim)' : fill(x.k) }), words(X + 16, y + 4, cut(x.name, W - 24 - wide(t))), words(X + W, y + 4, t, { 'text-anchor': 'end', class: 'als-c-value' })); });
    return svg;
  }

  // ---- everything with axes
  let list = d.series.map((s) => ({ ...s, k: s.n, as: type === 'combo' ? own(s.n).as || (s === d.series.at(-1) && d.series.length > 1 ? 'line' : 'column') : type === 'bar' ? 'column' : type, right: type !== 'bar' && type !== 'scatter' && type !== 'histogram' && !!own(s.n).right })), { labels } = d;
  if (list.every((s) => s.right)) list.forEach((s) => { s.right = false; });
  const flat = type === 'bar', points = type === 'scatter', histo = type === 'histogram'; let boxes = null, edge2 = '';
  if (histo) { const s = list[0]; boxes = Sheets.histogram(s.values.filter((v) => v !== null), c.bins >= 1 && c.bins <= 200 ? Math.round(c.bins) : 0); const f = shorter({ a: boxes.a, b: boxes.a + boxes.step * boxes.out.length, step: boxes.step }, s.format); labels = boxes.out.map((_, i) => f(Sheets.fifteen(boxes.a + i * boxes.step))); edge2 = f(Sheets.fifteen(boxes.a + boxes.out.length * boxes.step)); list = [{ ...s, values: boxes.out, as: 'column', format: '' }]; }
  const n = labels.length, stacked = !points && !histo && (c.stack === 'stack' || c.stack === 'share') && list.length > 1, piled = (s) => stacked && s.as !== 'line' && !s.right;
  // Where each stacked value begins and ends.
  if (stacked) { const all = c.stack === 'share' ? labels.map((_, i) => list.reduce((a, s) => a + (piled(s) ? Math.abs(s.values[i] || 0) : 0), 0) || 1) : null, up = Array(n).fill(0), down = Array(n).fill(0); for (const s of list) if (piled(s)) s.from = s.values.map((v, i) => { const x = (v || 0) / (all ? all[i] : 1), l = x < 0 ? down : up, a = l[i]; l[i] += x; return [a, l[i]]; }); }
  const reach = (l) => { let lo = Infinity, hi = -Infinity; for (const s of l) { const take = (v) => { if (v === null) return; if (v < lo) lo = v; if (v > hi) hi = v; }; if (s.from) for (const [a, b] of s.from) { take(a); take(b); } else for (const v of s.values) take(v); if (s.as === 'column' || s.as === 'area') take(c.log ? null : 0); } return lo > hi ? [0, 1] : [lo, hi]; };
  const plural = list.length > 1, ends = !flat && !points && !histo && list.length <= 5 && plural && list.every((s) => s.as === 'line') && w > 340 && !list.some((s) => s.right);
  const steps = (px) => Math.max(2, Math.floor(px / 46)), left = list.filter((s) => !s.right), right = list.filter((s) => s.right);
  const [lo, hi] = reach(left), share = c.stack === 'share' && stacked;
  // With few lines that end well apart, their names stand at their ends, and nobody has to look anywhere else.
  let named = null;
  if (ends && c.legend !== 'top') { const s = scale(lo, hi, steps(h - top - 40), c), y = (v) => (1 - s.to(v)) * (h - top - 40), l = list.map((q) => [q, q.values.findLast((v) => v !== null)]).map(([q, v]) => [q, y(v)]).sort((a, b) => a[1] - b[1]); if (l.every((q, i) => !i || q[1] - l[i - 1][1] >= 14) && list.every((q) => q.values.slice(-Math.max(1, Math.ceil(n * 0.05))).some((v) => v !== null))) named = l; }
  if (plural && !named && c.legend !== 'none') legend(list.map((s) => [s.k, s.name + (s.right && c.rTitle === undefined ? ' (right)' : ''), s.as === 'line' && type === 'combo']));
  const yName = flat ? c.xTitle : c.yTitle, xName = flat ? c.yTitle : c.xTitle, foot = P + 18 + (xName ? 19 : 0), y1 = h - foot;
  if (y1 - top < 30) return svg;
  const marks = el('g', { class: 'als-marks' }), over = el('g', { class: 'als-c-now', 'pointer-events': 'none' }), format = share ? '0%' : (left[0] || list[0]).format;
  const rows = (i) => list.map((s) => [tint(s.k), histo ? 'Values' : s.name, s.values[i] === null ? '' : full(s.values[i], s.format) + (share && piled(s) ? `, ${Math.round(Math.abs(s.from[i][1] - s.from[i][0]) * 1000) / 10}%` : '')]);
  const title = (i) => (histo ? `${labels[i]} to ${labels[i + 1] ?? shorter({ a: boxes.a, b: boxes.a + boxes.step * boxes.out.length, step: boxes.step }, list[0].format)(boxes.a + (i + 1) * boxes.step)}` : labels[i]);
  const valueOf = (s, v) => (share && piled(s) ? `${Math.round(v * 100)}%` : shorter({ a: 0, b: Math.abs(v), step: Math.abs(v) >= 100 || Number.isInteger(v) ? 1 : 0.01 }, s.format)(v));
  /** A bar with round corners at its end only. */
  const bar = (x, y, W, H, end, k, i) => { const q = Math.min(4, W / 2, H / 2, flat ? H / 3 : W / 3); if (!(W > 0) || !(H > 0)) return; const e = { up: `M${x} ${y + H}V${y + q}q0 ${-q} ${q} ${-q}H${x + W - q}q${q} 0 ${q} ${q}V${y + H}Z`, down: `M${x} ${y}V${y + H - q}q0 ${q} ${q} ${q}H${x + W - q}q${q} 0 ${q} ${-q}V${y}Z`, right: `M${x} ${y}H${x + W - q}q${q} 0 ${q} ${q}V${y + H - q}q0 ${q} ${-q} ${q}H${x}Z`, left: `M${x + W} ${y}H${x + q}q${-q} 0 ${-q} ${q}V${y + H - q}q0 ${q} ${q} ${q}H${x + W}Z` }[q > 0.8 ? end : ''] || `M${x} ${y}h${W}v${H}h${-W}Z`; marks.append(el('path', { d: e, style: fill(k), 'data-i': i })); };
  const last = (s, i) => !piled(s) || !list.slice(list.indexOf(s) + 1).some((q) => piled(q) && q.values[i] && Math.sign(q.values[i]) === Math.sign(s.values[i] || 0));

  if (flat) {
    const s = share ? scale(0, 1, 5, { min: lo < 0 ? undefined : 0, max: 1 }) : scale(lo, hi, Math.max(2, Math.floor(w / 110)), c), names = s.at.map(shorter(s, format, c.log)), out = c.labels ? 44 : 6;
    const room = Math.min(w * 0.36, Math.max(...labels.slice(0, 400).map((t) => wide(t))) + 10), x0 = P + room + (yName ? 18 : 0), x1 = w - P - out, X = (v) => x0 + s.to(v) * (x1 - x0), band = (y1 - top) / n, every = Math.ceil(16 / band), base = Math.max(s.a, Math.min(s.b, 0));
    s.at.forEach((v, i) => svg.append(el('path', { d: `M${X(v)} ${top}V${y1}`, class: v === 0 ? 'als-c-zero' : 'als-c-line' }), words(Math.min(X(v), w - 10 - wide(names[i]) / 2), y1 + 16, names[i], { 'text-anchor': 'middle' })));
    const m = stacked ? 1 : list.length, size = Math.min(26, (band * 0.72) / m), gap = size > 5 ? Math.min(2, size * 0.15) : 0;
    svg.append(marks);
    labels.forEach((t, i) => {
      const y = top + band * i;
      if (i % every === 0) svg.append(words(x0 - 8, y + band / 2 + 4, cut(t, room - 8), { 'text-anchor': 'end' }));
      if (band < 0.7 && i % Math.ceil(0.7 / band)) return;
      list.forEach((q, k) => { const v = q.values[i]; if (v === null) return; const [f, g] = q.from ? q.from[i] : [c.log ? s.a : base, v], a = X(Math.min(f, g)), b = X(Math.max(f, g)), Y = y + band / 2 - (size * m) / 2 + (stacked ? 0 : size * k) + gap / 2; bar(a + (q.from && f !== 0 && g > f ? 1 : 0), Y, b - a - (q.from && f !== 0 ? 1 : 0), size - gap, last(q, i) ? (g < f ? 'left' : 'right') : '', q.k, i); if (c.labels && size > 9 && !q.from) marks.append(words(g < f ? a - 5 : b + 5, Y + size / 2 + 3, valueOf(q, v), { 'text-anchor': g < f ? 'end' : 'start', class: 'als-c-value' })); else if (c.labels && q.from && b - a > wide(valueOf(q, share ? g - f : v)) + 8 && size > 13) marks.append(words((a + b) / 2, Y + size / 2 + 3.5, valueOf(q, share ? g - f : v), { 'text-anchor': 'middle', class: 'als-c-in' })); });
    });
    if (yName) svg.append(words(0, 0, cut(String(yName), y1 - top), { transform: `translate(${P + 8} ${(top + y1) / 2}) rotate(-90)`, 'text-anchor': 'middle' }));
    if (xName) svg.append(words((x0 + x1) / 2, h - 13, cut(String(xName), x1 - x0), { 'text-anchor': 'middle' }));
    const hit = el('rect', { x: P, y: top, width: w - 2 * P, height: y1 - top, class: 'als-c-over' });
    svg.append(over, hit);
    follow(svg, hit, over, marks, (x, y) => { const i = Math.max(0, Math.min(n - 1, Math.floor((y - top) / band))); return { i, title: title(i), rows: rows(i), draw: [el('rect', { x: P, y: top + band * i, width: w - 2 * P, height: band, class: 'als-c-band' })] }; }, say);
    return svg;
  }

  const S = share ? scale(0, 1, steps(y1 - top), { min: lo < 0 ? undefined : 0, max: 1 }) : scale(lo, hi, steps(y1 - top), c), names = S.at.map(shorter(S, format, c.log)), room = Math.max(...names.map((t) => wide(t))) + 10 + (yName ? 18 : 0);
  const Z = right.length ? scale(...reach(right), Math.max(2, S.at.length - 1)) : null, names2 = Z ? Z.at.map(shorter(Z, right[0].format)) : [], room2 = Z ? Math.max(...names2.map((t) => wide(t))) + 10 + (c.rTitle ? 18 : 0) : named ? Math.min(w * 0.28, Math.max(...list.map((s) => wide(s.name))) + 12) : 0;
  const x0 = P + room, x1 = w - P - room2, Y = (v) => y1 - S.to(v) * (y1 - top - 6), Y2 = (v) => y1 - Z.to(v) * (y1 - top - 6), of = (s) => (s.right ? Y2 : Y);
  S.at.forEach((v, i) => svg.append(el('path', { d: `M${x0} ${Y(v)}H${x1}`, class: v === 0 ? 'als-c-zero' : 'als-c-line' }), words(x0 - 8, Y(v) + 4, names[i], { 'text-anchor': 'end' })));
  if (Z) Z.at.forEach((v, i) => svg.append(words(x1 + 8, Y2(v) + 4, names2[i])));
  if (yName) svg.append(words(0, 0, cut(String(yName), y1 - top), { transform: `translate(${P + 8} ${(top + y1) / 2}) rotate(-90)`, 'text-anchor': 'middle' }));
  if (Z && c.rTitle) svg.append(words(0, 0, cut(String(c.rTitle), y1 - top), { transform: `translate(${w - P - 2} ${(top + y1) / 2}) rotate(-90)`, 'text-anchor': 'middle' }));
  if (xName) svg.append(words((x0 + x1) / 2, h - 13, cut(String(xName), x1 - x0), { 'text-anchor': 'middle' }));
  const id = `alsclip${++clips}`; // what lies outside of a chosen lowest or highest value isn't drawn
  svg.append(el('clipPath', { id }, el('rect', { x: x0 - 6, y: top - 8, width: x1 - x0 + 12, height: y1 - top + 9 })));
  marks.setAttribute('clip-path', `url(#${id})`);

  if (points) {
    const xs = d.xs, some = xs.filter((v) => v !== null); if (!some.length) return empty('The first column has to be numbers');
    const X0 = scale(some.reduce((a, b) => Math.min(a, b)), some.reduce((a, b) => Math.max(a, b)), Math.max(2, Math.floor((x1 - x0) / 80))), X = (v) => x0 + X0.to(v) * (x1 - x0), tick = X0.at.map(shorter(X0, d.xFormat));
    X0.at.forEach((v, i) => svg.append(el('path', { d: `M${X(v)} ${top}V${y1}`, class: 'als-c-line' }), words(Math.min(X(v), w - 10 - wide(tick[i]) / 2), y1 + 17, tick[i], { 'text-anchor': 'middle' })));
    svg.append(marks);
    const all = [], r = some.length > 2000 ? 1.8 : some.length > 300 ? 2.8 : 4;
    for (const s of list) {
      let path = ''; const seen = new Set();
      s.values.forEach((v, i) => { if (v === null || xs[i] === null) return; const x = X(xs[i]), y = Y(v), k = `${Math.round(x)},${Math.round(y)}`; all.push([x, y, s, i]); if (some.length > 2000 && seen.has(k)) return; seen.add(k); path += `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`; });
      marks.append(el('path', { d: path, style: `${fill(s.k)};fill-opacity:.72`, class: 'als-c-dots' }));
      if (own(s.k).trend) trended(s, xs, X, (v) => v);
    }
    const hit = el('rect', { x: x0, y: top, width: x1 - x0, height: y1 - top, class: 'als-c-over' });
    svg.append(over, hit);
    follow(svg, hit, over, null, (x, y) => { let best = null, near = 900; for (const p of all) { const q = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (q < near) { near = q; best = p; } } if (!best) return null; const [bx, by, s, i] = best; return { i: `${s.k},${i}`, title: d.names?.[i] || s.name, rows: [[tint(s.k), d.xName || 'Across', full(xs[i], d.xFormat)], [tint(s.k), s.name, full(s.values[i], s.format)]], draw: [el('circle', { cx: bx, cy: by, r: r + 3, class: 'als-c-ring', style: line(s.k) })] }; }, say);
    return svg;
  }

  const band = (x1 - x0) / n, middle = (i) => x0 + band * (i + 0.5), bars = list.filter((s) => s.as === 'column'), edge = !bars.length && n > 1, at = edge ? (i) => x0 + 4 + (i / (n - 1)) * (x1 - x0 - 8) : middle, stride = edge ? (x1 - x0 - 8) / (n - 1) : band;
  const longest = Math.max(...labels.slice(0, 400).map((t) => wide(t))) + 14, every = Math.max(1, Math.ceil(Math.min(longest, 96) / stride));
  if (histo) [...labels, edge2].forEach((t, i) => { if (i % every === 0) svg.append(words(Math.min(x0 + band * i, w - 10 - wide(t) / 2), y1 + 17, t, { 'text-anchor': 'middle' })); });
  else labels.forEach((t, i) => { if (i % every) return; const s = cut(t, Math.max(stride * every - 6, 24)), W = wide(s); svg.append(words(Math.max(x0 + W / 2 - 6, Math.min(w - P - W / 2, at(i))), y1 + 17, s, { 'text-anchor': 'middle' })); });
  svg.append(marks);
  if (bars.length) {
    const m = stacked ? 1 + bars.filter((s) => !piled(s)).length : bars.length, size = histo ? band : Math.min(46, (band * 0.74) / m), gap = size > 5 ? 2 : size > 2 ? 0.5 : 0, skip = Math.max(1, Math.floor(0.8 / band)); let j = 0;
    for (const q of bars) {
      const y = of(q), k = piled(q) ? 0 : stacked ? ++j : bars.indexOf(q), zero = q.right ? Math.max(Z.a, Math.min(Z.b, 0)) : c.log ? S.a : Math.max(S.a, Math.min(S.b, 0));
      for (let i = 0; i < n; i += skip) {
        let v = q.values[i]; for (let e = 1; e < skip; e++) { const o = q.values[i + e]; if (o !== null && o !== undefined && (v === null || Math.abs(o) > Math.abs(v))) v = o; }
        if (v === null) continue;
        const [f, g] = q.from ? q.from[i] : [zero, v], a = y(Math.max(f, g)), b = y(Math.min(f, g)), x = middle(i) - (size * m) / 2 + size * k + gap / 2, lift = q.from && f !== 0 ? 1.5 : 0;
        bar(x, a + (g < f ? lift : 0), Math.max(0.6, size - gap), Math.max(v ? 0.8 : 0, b - a - lift), last(q, i) ? (g < f ? 'down' : 'up') : '', q.k, i);
        if (c.labels) { const room = q.from ? size : band / (stacked ? 1 : m) - 3; let t = valueOf(q, share && q.from ? g - f : v), W = wide(t, 11); if (W > room && !share && Math.abs(v) >= 1000) { t = shorter({ a: 0, b: Math.max(Math.abs(v), 1e4), step: Math.abs(v) < 1e5 ? 100 : 1000 }, q.format)(v); if (wide(t, 11) > room) t = t.replace(/[^\d.,KMBT−]/g, ''); W = wide(t, 11); } if (q.from ? b - a > 15 && size > W + 2 : W < room + 2) svg.append(words(x + (size - gap) / 2, q.from ? (a + b) / 2 + 4 : g < f ? b + 13 : a - 5, t, { 'text-anchor': 'middle', class: q.from ? 'als-c-in' : 'als-c-value' })); }
      }
    }
  }
  for (const q of list) {
    if (q.as === 'column') { if (own(q.k).trend) trended(q, labels.map((_, i) => i), at, of(q)); continue; }
    const y = of(q), tall = (i) => (q.from ? q.from[i][1] : q.values[i]), pts = []; let run = [];
    for (let i = 0; i < n; i++) { if (q.values[i] === null && !q.from) { if (run.length) pts.push(run); run = []; continue; } run.push(i); }
    if (run.length) pts.push(run);
    const crowd = n / Math.max(1, x1 - x0) > 1.5, path = (l, f) => { // with more values than pixels, the lowest and highest of each pixel are enough
      if (!crowd) return l.map((i, k) => `${k ? 'L' : 'M'}${at(i).toFixed(1)} ${y(f(i)).toFixed(1)}`).join('');
      let out = '', px = null, a = 0, b = 0, first = true; const put = () => { if (px === null) return; out += `${first ? 'M' : 'L'}${px} ${y(a).toFixed(1)}L${px} ${y(b).toFixed(1)}`; first = false; };
      for (const i of l) { const x = Math.round(at(i)), v = f(i); if (x !== px) { put(); px = x; a = b = v; } else { if (v < a) a = v; if (v > b) b = v; } } put(); return out;
    };
    if (q.as === 'area') for (const l of pts) { const under = q.from ? (i) => q.from[i][0] : () => (q.right ? Math.max(Z.a, 0) : c.log ? S.a : Math.max(S.a, Math.min(S.b, 0))); marks.append(el('path', { d: path(l, tall) + path(l.slice().reverse(), under).replace('M', 'L') + 'Z', style: `${fill(q.k)};fill-opacity:${stacked ? 0.75 : 0.16}` })); }
    for (const l of pts) marks.append(el('path', { d: path(l, tall), style: q.as === 'area' && stacked ? `${line(q.k)};stroke:var(--main);stroke-width:1.5` : line(q.k), class: 'als-c-path' }));
    if (!stacked || q.as === 'line') for (const l of pts) if (l.length === 1 || (n <= 24 && list.length < 5)) for (const i of l) marks.append(el('circle', { cx: at(i), cy: y(q.values[i]), r: 3, style: fill(q.k), class: 'als-c-dot' }));
    if (c.labels && n <= 60 && !q.from) { const skip = Math.max(1, Math.ceil((wide(valueOf(q, hi), 11) + 8) / stride)); q.values.forEach((v, i) => { if (v !== null && (n - 1 - i) % skip === 0) svg.append(words(at(i), y(v) - 9, valueOf(q, v), { 'text-anchor': i === n - 1 && !named ? 'end' : i === 0 ? 'start' : 'middle', class: 'als-c-value' })); }); }
    if (own(q.k).trend) trended(q, labels.map((_, i) => i), at, y);
  }
  if (named) for (const [q] of named) { const i = q.values.findLastIndex((v) => v !== null); svg.append(words(at(i) + 10, Y(q.values[i]) + 4, cut(q.name, room2 - 6), { class: 'als-c-name' })); }
  const hit = el('rect', { x: x0, y: top, width: Math.max(1, x1 - x0), height: y1 - top, class: 'als-c-over' });
  svg.append(over, hit);
  follow(svg, hit, over, bars.length === list.length ? marks : null, (x) => { const i = Math.max(0, Math.min(n - 1, edge ? Math.round((x - x0 - 4) / stride) : Math.floor((x - x0) / band))); return { i, title: title(i), rows: stacked ? rows(i).reverse() : rows(i), draw: [bars.length ? el('rect', { x: x0 + band * i, y: top, width: band, height: y1 - top, class: 'als-c-band' }) : el('path', { d: `M${at(i)} ${top}V${y1}`, class: 'als-c-hair' }), ...list.filter((s) => s.as !== 'column' && s.values[i] !== null).map((s) => el('circle', { cx: at(i), cy: of(s)(s.from ? s.from[i][1] : s.values[i]), r: 4.5, style: fill(s.k), class: 'als-c-dot' }))] }; }, say);
  return svg;

  /** The line that shows where the numbers are going. */
  function trended(s, xs, X, y) {
    const kind = own(s.k).trend, map = points ? Y : y;
    if (kind === 'average') { const l = moving(s.values, Math.max(2, Math.min(s.values.length, own(s.k).over || 3))); let on = false; marks.append(el('path', { d: l.map((v, i) => { if (v === null || xs[i] === null) { on = false; return ''; } const t = `${on ? 'L' : 'M'}${X(xs[i]).toFixed(1)} ${map(v).toFixed(1)}`; on = true; return t; }).join(''), class: 'als-c-trend', style: `stroke:${tint(s.k)}` })); return; }
    const t = trend(kind, xs, s.values); if (!t) return;
    const l = xs.filter((v) => v !== null), a = l.reduce((p, q) => Math.min(p, q)), b = l.reduce((p, q) => Math.max(p, q)), m = kind === 'curve' ? 40 : 1;
    marks.append(el('path', { d: Array.from({ length: m + 1 }, (_, i) => { const x = a + ((b - a) * i) / m; return `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${map(t.at(x)).toFixed(1)}`; }).join(''), class: 'als-c-trend', style: `stroke:${tint(s.k)}` }));
  }
}
let clips = 0;
/** Shows what is nearest to the mouse, and makes everything else step back. */
function follow(svg, hit, over, marks, find, say) {
  let now = null;
  hit.addEventListener('pointermove', (e) => { const b = svg.getBoundingClientRect(), k = svg.viewBox.baseVal.width / b.width, q = find((e.clientX - b.left) * k, (e.clientY - b.top) * k); if (!q) { end(); return; } if (q.i !== now) { now = q.i; over.replaceChildren(...q.draw); } say(e, q.title, q.rows); });
  const end = () => { now = null; over.replaceChildren(); say(null); };
  hit.addEventListener('pointerleave', end);
}

/** A chart as a picture, with the colours it has now. Resolves to a Blob. */
async function picture(svg, kind = 'png', times = 2) {
  const own = svg.cloneNode(true), from = [svg, ...svg.querySelectorAll('*')], to = [own, ...own.querySelectorAll('*')];
  from.forEach((e, i) => { const s = getComputedStyle(e); if (/^(path|rect|circle|text)$/.test(e.tagName)) { let t = `fill:${s.fill};fill-opacity:${s.fillOpacity};stroke:${s.stroke};stroke-width:${s.strokeWidth};stroke-dasharray:${s.strokeDasharray};stroke-linejoin:${s.strokeLinejoin};stroke-linecap:${s.strokeLinecap}`; if (e.tagName === 'text') t += `;font:${s.fontWeight} ${s.fontSize} Inter,system-ui,sans-serif`; to[i].setAttribute('style', t); } });
  for (const e of own.querySelectorAll('.als-c-over, .als-c-now')) e.remove();
  own.removeAttribute('class'); own.setAttribute('xmlns', NS);
  const w = +svg.getAttribute('width'), h = +svg.getAttribute('height'), back = getComputedStyle(svg.closest('.als-chart') || document.body).backgroundColor;
  own.prepend(el('rect', { width: w, height: h, style: `fill:${back}` }));
  const file = new Blob([new XMLSerializer().serializeToString(own)], { type: 'image/svg+xml' });
  if (kind === 'svg') return file;
  const img = new Image(), url = URL.createObjectURL(file);
  try {
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('The picture couldn’t be made')); img.src = url; });
    const c = document.createElement('canvas'); c.width = w * times; c.height = h * times; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
Object.assign(Sheets, { chart, CHARTS, TRENDS, chartPicture: picture, chartTrend: trend });
})();
