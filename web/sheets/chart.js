// Charts, drawn as SVG.
'use strict';

(() => {
const { Sheets } = globalThis;
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, at, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in at) if (at[k] !== null && at[k] !== undefined) e.setAttribute(k, at[k]); for (const c of kids.flat()) if (c) e.append(c); return e; };
const COLOURS = 8;
/** Round steps that cover the numbers, with nothing at the bottom unless there is a good reason. */
function scale(lo, hi, n) {
  if (lo === hi) { if (lo === 0) hi = 1; else if (lo > 0) lo = 0; else hi = 0; }
  if (lo > 0 && lo < hi * 0.75) lo = 0;
  if (hi < 0 && hi > lo * 0.75) hi = 0;
  const raw = (hi - lo) / Math.max(1, n), p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw * 0.999);
  const a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step, at = [];
  for (let i = 0; i <= Math.round((b - a) / step); i++) at.push(Sheets.fifteen(a + i * step));
  return { a, b, at, step };
}
const pen = document.createElement('canvas').getContext('2d');
const wide = (s, size = 12) => { pen.font = `${size}px Inter, system-ui, sans-serif`; return pen.measureText(s).width; };
const cut = (s, w, size) => { if (wide(s, size) <= w) return s; let n = s.length; while (n > 1 && wide(s.slice(0, n) + '…', size) > w) n--; return s.slice(0, n) + '…'; };
const words = (x, y, s, more = {}) => { const t = el('text', { x, y, ...more }); t.textContent = s; return t; };

function chart(book, c, w, h, say) {
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: 'als-chart-svg', role: 'img' });
  const d = c.range ? Sheets.chartData(book, c) : { series: [], labels: [] }, P = 16;
  let top = P;
  if (c.title) { svg.append(words(P, P + 13, cut(c.title, w - 2 * P, 15), { class: 'als-c-title' })); top += 30; }
  svg.setAttribute('aria-label', `${{ column: 'Column', bar: 'Bar', line: 'Line', pie: 'Pie' }[c.type] || 'Column'} chart${c.title ? ', ' + c.title : ''}, ${d.series.map((s) => s.name).join(', ')}`);
  const plural = d.series.length > 1;
  if (!d.series.length || !d.labels.length) { svg.append(words(w / 2, h / 2, c.range ? 'There are no numbers in these cells' : 'The cells of this chart are gone', { 'text-anchor': 'middle' })); return svg; }
  const full = (v, f) => Sheets.show(v, f && f !== '@' ? f : 'General', 15).text.trim();
  const hint = (e, i, s) => { e.addEventListener('pointermove', (ev) => say(ev, d.labels[i], s.map((x) => [x.n, x.name, x.v === null ? '' : full(x.v, x.format)]))); e.addEventListener('pointerleave', () => say(null)); return e; };

  if (c.type === 'pie') {
    const s = d.series[0]; let l = s.values.map((v, i) => ({ v: Math.max(0, v || 0), name: d.labels[i], i })).filter((x) => x.v > 0);
    const sum = l.reduce((a, x) => a + x.v, 0);
    if (!sum) { svg.append(words(w / 2, h / 2, 'There is nothing above zero to show', { 'text-anchor': 'middle' })); return svg; }
    if (l.length > 8) { const small = l.slice().sort((a, b) => b.v - a.v).slice(7), set = new Set(small); l = [...l.filter((x) => !set.has(x)), { v: small.reduce((a, x) => a + x.v, 0), name: 'The rest', i: -1 }]; }
    const side = w > h * 1.15, room = side ? Math.min(w * 0.42, 40 + Math.max(...l.map((x) => wide(x.name) + 44))) : 0, R = Math.min(h - top - P, w - room - 2 * P) / 2, x0 = side ? P + R + Math.max(0, (w - room - 2 * P - 2 * R) / 2) : w / 2, y0 = top + (h - top - P) / 2;
    let a = -Math.PI / 2;
    const g = el('g', {});
    l.forEach((x, k) => {
      const b = a + (x.v / sum) * 2 * Math.PI, at = (t, r) => `${(x0 + r * Math.cos(t)).toFixed(2)} ${(y0 + r * Math.sin(t)).toFixed(2)}`, big = b - a > Math.PI ? 1 : 0;
      const path = l.length === 1 ? el('circle', { cx: x0, cy: y0, r: R, class: 'als-c0' }) : el('path', { d: `M${at(a, 0)}L${at(a, R)}A${R} ${R} 0 ${big} 1 ${at(b, R)}Z`, class: `als-c${k % COLOURS} als-slice` });
      path.addEventListener('pointermove', (e) => say(e, x.name, [[k % COLOURS, s.name, `${full(x.v, s.format)}, ${Math.round(x.v / sum * 1000) / 10}%`]])); path.addEventListener('pointerleave', () => say(null));
      g.append(path);
      if (x.v / sum > 0.07 && R > 45) g.append(words(x0 + R * 0.66 * Math.cos((a + b) / 2), y0 + R * 0.66 * Math.sin((a + b) / 2) + 4, `${Math.round(x.v / sum * 100)}%`, { 'text-anchor': 'middle', class: 'als-c-in' }));
      a = b;
    });
    svg.append(g);
    if (side) { const line = Math.min(22, (h - top - P) / l.length), y = y0 - (l.length * line) / 2 + line / 2; l.forEach((x, k) => svg.append(el('circle', { cx: w - room - P + 14, cy: y + k * line, r: 4.5, class: `als-c${k % COLOURS}` }), words(w - room - P + 26, y + k * line + 4, cut(x.name, room - 26)))); }
    return svg;
  }

  if (plural) { let x = P; const l = d.series.map((s) => cut(s.name, 150)); let y = top + 5; l.forEach((n, i) => { const k = wide(n) + 34; if (x + k > w - P && x > P) { x = P; y += 18; } svg.append(el('circle', { cx: x + 4, cy: y, r: 4.5, class: `als-c${i % COLOURS}` }), words(x + 14, y + 4, n)); x += k; }); top = y + 18; }
  const all = d.series.flatMap((s) => s.values).filter((v) => v !== null), lo = all.reduce((a, b) => Math.min(a, b), Infinity), hi = all.reduce((a, b) => Math.max(a, b), -Infinity), flat = c.type === 'bar', n = d.labels.length;
  const s = scale(c.type === 'line' ? lo : Math.min(0, lo), c.type === 'line' ? hi : Math.max(0, hi), flat ? Math.max(2, Math.floor(w / 110)) : Math.max(2, Math.floor((h - top) / 46)));
  const form = d.series[0].format, short = (v) => { const a = Math.abs(v), big = s.b - s.a >= 1e6 || a >= 1e6; if (form && Sheets.isDate(form)) return full(v, form); if (form && /%/.test(form)) return full(v, s.step >= 0.01 ? '0%' : '0.0%'); const sign = /^(?:\[\$([^\]-]*)[^\]]*\]|"?([$€£¥])"?)/.exec(form || ''), head = sign ? sign[1] || sign[2] : ''; return (v < 0 ? '-' : '') + head + (big ? full(a / 1e6, '#,##0.##').replace(/\.$/, '') + (a ? 'M' : '') : full(a, Number.isInteger(s.step) ? '#,##0' : '0.' + '0'.repeat(Math.min(8, Math.max(1, -Math.floor(Math.log10(s.step) + 1e-9)) + (Math.abs(s.step / 10 ** Math.floor(Math.log10(s.step)) - 2.5) < 0.01 ? 1 : 0))))); };
  const names = s.at.map(short);
  if (flat) {
    const room = Math.min(w * 0.35, Math.max(...d.labels.slice(0, 200).map((t) => wide(t))) + 10), x0 = P + room, x1 = w - P - 6, y1 = h - P - 18, X = (v) => x0 + ((v - s.a) / (s.b - s.a)) * (x1 - x0), band = (y1 - top) / n, every = Math.ceil(16 / band);
    s.at.forEach((v, i) => svg.append(el('path', { d: `M${X(v)} ${top}V${y1}`, class: v === 0 ? 'als-c-zero' : 'als-c-line' }), words(X(v), y1 + 16, names[i], { 'text-anchor': 'middle' })));
    const bar = Math.min(26, (band * 0.72) / d.series.length);
    d.labels.forEach((t, i) => {
      const y = top + band * i;
      if (i % every === 0) svg.append(words(x0 - 8, y + band / 2 + 4, cut(t, room - 8), { 'text-anchor': 'end' }));
      d.series.forEach((q, k) => { const v = q.values[i]; if (v === null) return; const a = X(Math.min(0, v)), b = X(Math.max(0, v)); svg.append(el('rect', { x: a, y: y + band / 2 - (bar * d.series.length) / 2 + bar * k + 0.5, width: Math.max(0.5, b - a), height: Math.max(0.5, bar - 1), rx: Math.min(2, bar / 4), class: `als-c${k % COLOURS}` })); });
      svg.append(hint(el('rect', { x: P, y, width: w - 2 * P, height: band, class: 'als-c-over' }), i, d.series.map((q, k) => ({ n: k % COLOURS, name: q.name, v: q.values[i], format: q.format }))));
    });
    return svg;
  }
  const x0 = P + Math.max(...names.map((t) => wide(t))) + 10, x1 = w - P, y1 = h - P - 18, Y = (v) => y1 - ((v - s.a) / (s.b - s.a)) * (y1 - top - 6), band = (x1 - x0) / n;
  s.at.forEach((v, i) => svg.append(el('path', { d: `M${x0} ${Y(v)}H${x1}`, class: v === 0 ? 'als-c-zero' : 'als-c-line' }), words(x0 - 8, Y(v) + 4, names[i], { 'text-anchor': 'end' })));
  const longest = Math.max(...d.labels.slice(0, 400).map((t) => wide(t))) + 12, every = Math.max(1, Math.ceil(Math.min(longest, 90) / band));
  d.labels.forEach((t, i) => { if (i % every === 0) svg.append(words(x0 + band * (i + 0.5), y1 + 17, cut(t, Math.max(band * every - 6, 24)), { 'text-anchor': 'middle' })); });
  if (c.type === 'line') d.series.forEach((q, k) => {
    let path = '', on = false; const dots = [];
    q.values.forEach((v, i) => { if (v === null) { on = false; return; } const x = x0 + band * (i + 0.5), y = Y(v); path += `${on ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; if (n <= 40 || (!on && (q.values[i + 1] ?? null) === null)) dots.push(el('circle', { cx: x, cy: y, r: 2.6, class: `als-c${k % COLOURS}` })); on = true; });
    svg.append(el('path', { d: path, class: `als-c-path als-s${k % COLOURS}` }), ...dots);
  });
  else { const bar = Math.min(46, (band * 0.72) / d.series.length); d.labels.forEach((t, i) => d.series.forEach((q, k) => { const v = q.values[i]; if (v === null) return; const a = Y(Math.max(0, v)), b = Y(Math.min(0, v)); svg.append(el('rect', { x: x0 + band * (i + 0.5) - (bar * d.series.length) / 2 + bar * k + 0.5, y: a, width: Math.max(0.5, bar - 1), height: Math.max(0.5, b - a), rx: Math.min(2, bar / 4), class: `als-c${k % COLOURS}` })); })); }
  if (n <= 2000) d.labels.forEach((t, i) => svg.append(hint(el('rect', { x: x0 + band * i, y: top, width: band, height: y1 - top, class: 'als-c-over' }), i, d.series.map((q, k) => ({ n: k % COLOURS, name: q.name, v: q.values[i], format: q.format })))));
  return svg;
}
Sheets.chart = chart;
})();
