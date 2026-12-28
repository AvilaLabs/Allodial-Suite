// The outlines of shapes and lines. The names and the numbers that change them are those of PowerPoint, so a shape stays the same
// on the way there and back. Nothing here touches the page.
'use strict';
(() => {
  const S = typeof module !== 'undefined' ? require('./format.js') : Slides;
  const n = (v) => Math.round(v * 100) / 100 || 0, P = (...l) => l.map((v) => (typeof v === 'number' ? n(v) : v)).join(' ');
  const poly = (...p) => 'M' + p.map(([x, y]) => P(x, y)).join('L') + 'Z';
  /** Part of an ellipse from one angle to another, in degrees, clockwise from the right. */
  const arc = (cx, cy, rx, ry, from, to, start = 'L') => {
    const at = (d) => { const r = d * Math.PI / 180; return P(cx + rx * Math.cos(r), cy + ry * Math.sin(r)); }, sweep = to > from ? 1 : 0, span = Math.abs(to - from), half = (from + to) / 2;
    return `${start}${at(from)}A${P(rx, ry, 0, 0, sweep)} ${at(half)}A${P(rx, ry, 0, span > 360 ? 1 : 0, sweep)} ${at(to)}`;
  };
  const oval = (cx, cy, rx, ry, back) => arc(cx, cy, rx, ry, back ? 360 : 0, back ? 0 : 360, 'M') + 'Z';
  const corner = (w, h, a, b, c, d) => `M${P(a, 0)}L${P(w - b, 0)}${b ? `A${P(b, b, 0, 0, 1, w, b)}` : ''}L${P(w, h - c)}${c ? `A${P(c, c, 0, 0, 1, w - c, h)}` : ''}L${P(d, h)}${d ? `A${P(d, d, 0, 0, 1, 0, h - d)}` : ''}L${P(0, a)}${a ? `A${P(a, a, 0, 0, 1, a, 0)}` : ''}Z`;
  const star = (w, h, points, inner, spin = -90) => poly(...Array.from({ length: points * 2 }, (_, i) => { const r = (spin + i * 180 / points) * Math.PI / 180, k = i % 2 ? inner : 1; return [w / 2 + w / 2 * k * Math.cos(r), h / 2 + h / 2 * k * Math.sin(r)]; }));
  /** Points around the middle, stretched so that they fill the box. */
  const regular = (w, h, sides) => { const l = Array.from({ length: sides }, (_, i) => { const r = (-90 + i * 360 / sides) * Math.PI / 180; return [Math.cos(r), Math.sin(r)]; }), x = l.map((p) => p[0]), y = l.map((p) => p[1]), a = Math.min(...x), b = Math.min(...y), c = Math.max(...x) - a, d = Math.max(...y) - b; return poly(...l.map(([p, q]) => [(p - a) / c * w, (q - b) / d * h])); };
  const less = (v, a, b) => Math.max(a, Math.min(b, v));
  /** Boxes that say something: the outline of the box with a point that sticks out at the side where it goes to. */
  function speech(w, h, [x, y], r) {
    const px = w / 2 + x * w, py = h / 2 + y * h, up = Math.abs(y) * h >= Math.abs(x) * w * (h / w), at = (long, d) => (d < 0 ? [long * 7 / 24, long * 10 / 24] : [long * 14 / 24, long * 17 / 24]);
    const side = up ? (y > 0 ? 'b' : 't') : x > 0 ? 'r' : 'l', [a, b] = at(up ? w : h, up ? x : y), c = (cx, cy) => (r ? `A${P(r, r, 0, 0, 1, cx, cy)}` : '');
    return `M${P(r, 0)}${side === 't' ? `L${P(a, 0)}L${P(px, py)}L${P(b, 0)}` : ''}L${P(w - r, 0)}${c(w, r)}${side === 'r' ? `L${P(w, a)}L${P(px, py)}L${P(w, b)}` : ''}L${P(w, h - r)}${c(w - r, h)}${side === 'b' ? `L${P(b, h)}L${P(px, py)}L${P(a, h)}` : ''}L${P(r, h)}${c(0, h - r)}${side === 'l' ? `L${P(0, b)}L${P(px, py)}L${P(0, a)}` : ''}L${P(0, r)}${c(r, 0)}Z`;
  }
  const rightArrow = (w, h, a, b) => { const head = less(b * Math.min(w, h), 0, w), t = h * (1 - a) / 2; return [[0, t], [w - head, t], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h - t], [0, h - t]]; };
  const turned = (l, w, h, way) => l.map(([x, y]) => (way === 'left' ? [w - x, y] : way === 'down' ? [y, x] : [y, h - x]));
  const both = (w, h, a, b) => { const head = less(b * Math.min(w, h), 0, w / 2), t = h * (1 - a) / 2; return [[0, h / 2], [head, 0], [head, t], [w - head, t], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h - t], [head, h - t], [head, h]]; };

  // Each has the usual numbers, how to draw it, and how much of each side its text keeps away from.
  const NONE = [0, 0, 0, 0], ROUND = [0.146, 0.146, 0.146, 0.146], F = {};
  const form = (name, title, adj, draw, inner = () => NONE, more) => { F[name] = { name, title, adj, draw, inner: typeof inner === 'function' ? inner : () => inner, ...more }; };
  form('rect', 'Rectangle', [], (w, h) => poly([0, 0], [w, 0], [w, h], [0, h]));
  form('roundRect', 'Rounded rectangle', [0.16667], (w, h, [a]) => { const r = less(a, 0, 0.5) * Math.min(w, h); return corner(w, h, r, r, r, r); }, (w, h, [a]) => { const r = less(a, 0, 0.5) * Math.min(w, h) * 0.29; return [r / w, r / h, r / w, r / h]; });
  form('ellipse', 'Ellipse', [], (w, h) => oval(w / 2, h / 2, w / 2, h / 2), ROUND);
  form('triangle', 'Triangle', [0.5], (w, h, [a]) => poly([w * a, 0], [w, h], [0, h]), (w, h, [a]) => [a / 2, 0.5, (1 - a) / 2, 0]);
  form('rtTriangle', 'Right triangle', [], (w, h) => poly([0, 0], [w, h], [0, h]), [0.083, 0.58, 0.41, 0.083]);
  form('diamond', 'Diamond', [], (w, h) => poly([w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]), [0.25, 0.25, 0.25, 0.25]);
  form('parallelogram', 'Parallelogram', [0.25], (w, h, [a]) => { const d = less(a * Math.min(w, h), 0, w); return poly([d, 0], [w, 0], [w - d, h], [0, h]); }, [0.15, 0.1, 0.15, 0.1]);
  form('trapezoid', 'Trapezoid', [0.25], (w, h, [a]) => { const d = less(a * Math.min(w, h), 0, w / 2); return poly([d, 0], [w - d, 0], [w, h], [0, h]); }, [0.12, 0.12, 0.12, 0]);
  form('pentagon', 'Pentagon', [], (w, h) => regular(w, h, 5), [0.19, 0.24, 0.19, 0]);
  form('hexagon', 'Hexagon', [0.25], (w, h, [a]) => { const d = less(a * Math.min(w, h), 0, w / 2); return poly([d, 0], [w - d, 0], [w, h / 2], [w - d, h], [d, h], [0, h / 2]); }, [0.12, 0.12, 0.12, 0.12]);
  form('octagon', 'Octagon', [0.29289], (w, h, [a]) => { const d = less(a, 0, 0.5) * Math.min(w, h); return poly([d, 0], [w - d, 0], [w, d], [w, h - d], [w - d, h], [d, h], [0, h - d], [0, d]); }, [0.09, 0.09, 0.09, 0.09]);
  form('plus', 'Cross', [0.25], (w, h, [a]) => { const d = less(a, 0, 0.5) * Math.min(w, h); return poly([d, 0], [w - d, 0], [w - d, d], [w, d], [w, h - d], [w - d, h - d], [w - d, h], [d, h], [d, h - d], [0, h - d], [0, d], [d, d]); }, (w, h, [a]) => [0, a * Math.min(w, h) / h, 0, a * Math.min(w, h) / h]);
  for (const [k, t, a] of [[4, 'Star with 4 points', 0.125], [5, 'Star', 0.19098], [6, 'Star with 6 points', 0.28868], [8, 'Star with 8 points', 0.375], [12, 'Star with 12 points', 0.375]]) form('star' + k, t, [a], (w, h, [b]) => star(w, h, k, k === 5 ? b * 2 : less(b, 0, 0.5) * 2), [0.25, 0.3, 0.25, 0.25]);
  form('donut', 'Ring', [0.25], (w, h, [a]) => { const d = less(a, 0, 0.5) * Math.min(w, h); return oval(w / 2, h / 2, w / 2, h / 2) + oval(w / 2, h / 2, w / 2 - d, h / 2 - d, true); }, ROUND);
  form('pie', 'Slice', [0, 270], (w, h, [a, b]) => { const to = b <= a ? b + 360 : b; return `M${P(w / 2, h / 2)}${arc(w / 2, h / 2, w / 2, h / 2, a, to)}Z`; }, ROUND);
  form('chord', 'Cut circle', [45, 270], (w, h, [a, b]) => arc(w / 2, h / 2, w / 2, h / 2, a, b <= a ? b + 360 : b, 'M') + 'Z', ROUND);
  form('blockArc', 'Arch', [180, 0, 0.25], (w, h, [a, b, c]) => { const to = b <= a ? b + 360 : b, d = less(c, 0, 0.5) * Math.min(w, h); return arc(w / 2, h / 2, w / 2, h / 2, a, to, 'M') + arc(w / 2, h / 2, w / 2 - d, h / 2 - d, to, a) + 'Z'; });
  form('frame', 'Frame', [0.125], (w, h, [a]) => { const d = less(a, 0, 0.5) * Math.min(w, h); return poly([0, 0], [w, 0], [w, h], [0, h]) + poly([d, d], [d, h - d], [w - d, h - d], [w - d, d]); }, (w, h, [a]) => [a, a, a, a]);
  form('teardrop', 'Drop', [1], (w, h, [a]) => `M${P(0, h / 2)}A${P(w / 2, h / 2, 0, 0, 1, w / 2, 0)}Q${P(w / 2 + w / 4 * a, 0, w / 2 + w / 2 * a, h / 2 - h / 2 * a)}Q${P(w, h / 2 - h / 4 * a, w, h / 2)}A${P(w / 2, h / 2, 0, 0, 1, w / 2, h)}A${P(w / 2, h / 2, 0, 0, 1, 0, h / 2)}Z`, ROUND);
  form('heart', 'Heart', [], (w, h) => `M${P(w / 2, h / 4)}C${P(w * 0.708, -h / 3, w * 1.52, h / 4, w / 2, h)}C${P(-w * 0.52, h / 4, w * 0.292, -h / 3, w / 2, h / 4)}Z`, [0.17, 0.25, 0.17, 0.33]);
  form('cloud', 'Cloud', [], (w, h) => { const q = [[0.09, 0.36], [0.21, 0.1, 0.35, 0.13], [0.42, 0, 0.53, 0.07], [0.62, -0.04, 0.73, 0.06], [0.87, 0.02, 0.89, 0.18], [1.03, 0.28, 0.96, 0.45], [1.04, 0.64, 0.87, 0.7], [0.84, 0.9, 0.67, 0.86], [0.56, 1.06, 0.39, 0.93], [0.2, 0.98, 0.15, 0.8], [-0.03, 0.78, 0.05, 0.6], [-0.05, 0.42, 0.09, 0.36]]; return `M${P(q[0][0] * w, q[0][1] * h)}` + q.slice(1).map(([a, b, c, d], i) => { const [x, y] = q[i].slice(-2); return `C${P((x + (a - x) * 0.9) * w, (y + (b - y) * 0.9) * h, (c + (a - c) * 0.9) * w, (d + (b - d) * 0.9) * h, c * w, d * h)}`; }).join('') + 'Z'; }, [0.12, 0.17, 0.14, 0.18]);
  form('lightningBolt', 'Lightning', [], (w, h) => poly(...[[8472, 0], [12860, 6080], [11050, 6797], [16577, 12007], [14767, 12877], [21600, 21600], [10012, 14915], [12222, 13987], [5022, 9705], [7602, 8382], [0, 3890]].map(([x, y]) => [x / 21600 * w, y / 21600 * h])), [0.3, 0.3, 0.3, 0.3]);
  form('sun', 'Sun', [0.25], (w, h, [a]) => { const k = 0.5 - less(a, 0.125, 0.46875); let d = ''; for (let i = 0; i < 8; i++) { const r = i * Math.PI / 4, t = 0.16, at = (q, z) => [w / 2 + w * z * Math.cos(q), h / 2 + h * z * Math.sin(q)]; d += poly(at(r, 0.5), at(r + t, k + 0.045), at(r - t, k + 0.045)); } return d + oval(w / 2, h / 2, w * k, h * k); }, [0.3, 0.3, 0.3, 0.3]);
  form('moon', 'Moon', [0.5], (w, h, [a]) => { const k = less(a, 0, 0.875); return `M${P(w, 0)}A${P(w, h / 2, 0, 0, 0, w, h)}A${P(Math.max(1, w * (1 - k) * (1 + k * 0.25)), h / 2 * (1 + 0.04 * k), 0, 0, 1, w, 0)}Z`; }, [0.15, 0.2, 0.5, 0.2]);
  form('can', 'Cylinder', [0.25], (w, h, [a]) => { const r = less(a * Math.min(w, h), 0, h) / 2; return `M${P(0, r)}A${P(w / 2, r, 0, 0, 1, w, r)}L${P(w, h - r)}A${P(w / 2, r, 0, 0, 1, 0, h - r)}Z`; }, (w, h, [a]) => [0, less(a * Math.min(w, h), 0, h) / h, 0, 0], { over: (w, h, [a]) => { const r = less(a * Math.min(w, h), 0, h) / 2; return `M${P(0, r)}A${P(w / 2, r, 0, 0, 0, w, r)}`; } });
  form('cube', 'Cube', [0.25], (w, h, [a]) => { const d = less(a, 0, 1) * Math.min(w, h); return poly([0, d], [d, 0], [w, 0], [w, h - d], [w - d, h], [0, h]); }, (w, h, [a]) => [0, a * Math.min(w, h) / h, a * Math.min(w, h) / w, 0], { over: (w, h, [a]) => { const d = less(a, 0, 1) * Math.min(w, h); return `M${P(0, d)}L${P(w - d, d)}L${P(w, 0)}M${P(w - d, d)}L${P(w - d, h)}`; } });
  form('foldedCorner', 'Sheet', [0.16667], (w, h, [a]) => { const d = less(a, 0, 0.5) * Math.min(w, h); return poly([0, 0], [w, 0], [w, h - d], [w - d, h], [0, h]); }, (w, h, [a]) => [0, 0, 0, a * Math.min(w, h) / h], { over: (w, h, [a]) => { const d = less(a, 0, 0.5) * Math.min(w, h); return `M${P(w, h - d)}L${P(w - d * 0.8, h - d * 0.8)}L${P(w - d, h)}`; } });
  form('rightArrow', 'Arrow right', [0.5, 0.5], (w, h, [a, b]) => poly(...rightArrow(w, h, less(a, 0, 1), b)), (w, h, [a]) => [0, (1 - a) / 2, 0.1, (1 - a) / 2]);
  form('leftArrow', 'Arrow left', [0.5, 0.5], (w, h, [a, b]) => poly(...turned(rightArrow(w, h, less(a, 0, 1), b), w, h, 'left')), (w, h, [a]) => [0.1, (1 - a) / 2, 0, (1 - a) / 2]);
  form('downArrow', 'Arrow down', [0.5, 0.5], (w, h, [a, b]) => poly(...turned(rightArrow(h, w, less(a, 0, 1), b), w, h, 'down')), (w, h, [a]) => [(1 - a) / 2, 0, (1 - a) / 2, 0.1]);
  form('upArrow', 'Arrow up', [0.5, 0.5], (w, h, [a, b]) => poly(...turned(rightArrow(h, w, less(a, 0, 1), b), w, h, 'up')), (w, h, [a]) => [(1 - a) / 2, 0.1, (1 - a) / 2, 0]);
  form('leftRightArrow', 'Arrow both ways', [0.5, 0.5], (w, h, [a, b]) => poly(...both(w, h, less(a, 0, 1), b)), (w, h, [a]) => [0.1, (1 - a) / 2, 0.1, (1 - a) / 2]);
  form('upDownArrow', 'Arrow up and down', [0.5, 0.5], (w, h, [a, b]) => poly(...both(h, w, less(a, 0, 1), b).map(([x, y]) => [y, x])), (w, h, [a]) => [(1 - a) / 2, 0.1, (1 - a) / 2, 0.1]);
  form('chevron', 'Step', [0.5], (w, h, [a]) => { const d = less(a * Math.min(w, h), 0, w); return poly([0, 0], [w - d, 0], [w, h / 2], [w - d, h], [0, h], [d, h / 2]); }, (w, h, [a]) => { const d = less(a * Math.min(w, h), 0, w) / w; return [d, 0, d, 0]; });
  form('homePlate', 'First step', [0.5], (w, h, [a]) => { const d = less(a * Math.min(w, h), 0, w); return poly([0, 0], [w - d, 0], [w, h / 2], [w - d, h], [0, h]); }, (w, h, [a]) => [0, 0, less(a * Math.min(w, h), 0, w) / w / 2, 0]);
  form('wedgeRectCallout', 'Speech, square', [-0.20833, 0.625], (w, h, a) => speech(w, h, a, 0));
  form('wedgeRoundRectCallout', 'Speech, rounded', [-0.20833, 0.625, 0.16667], (w, h, a) => speech(w, h, a, less(a[2], 0, 0.5) * Math.min(w, h)), [0.03, 0.03, 0.03, 0.03]);
  form('wedgeEllipseCallout', 'Speech, oval', [-0.20833, 0.625], (w, h, [x, y]) => { const t = Math.atan2(y * h * w, x * w * h) * 180 / Math.PI; return `${arc(w / 2, h / 2, w / 2, h / 2, t + 11, t + 349, 'M')}L${P(w / 2 + x * w, h / 2 + y * h)}Z`; }, ROUND);
  form('round1Rect', 'One round corner', [0.16667], (w, h, [a]) => corner(w, h, 0, less(a, 0, 0.5) * Math.min(w, h), 0, 0));
  form('round2SameRect', 'Two round corners', [0.16667, 0], (w, h, [a, b]) => { const [r, q] = [a, b].map((v) => less(v, 0, 0.5) * Math.min(w, h)); return corner(w, h, r, r, q, q); });
  form('round2DiagRect', 'Leaf', [0.16667, 0], (w, h, [a, b]) => { const [r, q] = [a, b].map((v) => less(v, 0, 0.5) * Math.min(w, h)); return corner(w, h, r, q, r, q); });
  form('snip1Rect', 'One cut corner', [0.16667], (w, h, [a]) => { const d = less(a, 0, 0.5) * Math.min(w, h); return poly([0, 0], [w - d, 0], [w, d], [w, h], [0, h]); });
  form('snip2SameRect', 'Two cut corners', [0.16667, 0], (w, h, [a, b]) => { const [d, e] = [a, b].map((v) => less(v, 0, 0.5) * Math.min(w, h)); return poly([d, 0], [w - d, 0], [w, d], [w, h - e], [w - e, h], [e, h], [0, h - e], [0, d]); });
  form('leftBrace', 'Brace left', [0.08333, 0.5], (w, h, [a, b]) => { const r = less(a, 0, 0.25) * Math.min(w, h), y = h * less(b, 0.05, 0.95); return `M${P(w, 0)}A${P(w / 2, r, 0, 0, 0, w / 2, r)}L${P(w / 2, y - r)}A${P(w / 2, r, 0, 0, 1, 0, y)}A${P(w / 2, r, 0, 0, 1, w / 2, y + r)}L${P(w / 2, h - r)}A${P(w / 2, r, 0, 0, 0, w, h)}`; }, undefined, { open: true });
  form('rightBrace', 'Brace right', [0.08333, 0.5], (w, h, [a, b]) => { const r = less(a, 0, 0.25) * Math.min(w, h), y = h * less(b, 0.05, 0.95); return `M${P(0, 0)}A${P(w / 2, r, 0, 0, 1, w / 2, r)}L${P(w / 2, y - r)}A${P(w / 2, r, 0, 0, 0, w, y)}A${P(w / 2, r, 0, 0, 0, w / 2, y + r)}L${P(w / 2, h - r)}A${P(w / 2, r, 0, 0, 1, 0, h)}`; }, undefined, { open: true });
  form('arc', 'Arc', [270, 0], (w, h, [a, b]) => arc(w / 2, h / 2, w / 2, h / 2, a, b <= a ? b + 360 : b, 'M'), undefined, { open: true });
  form('leftBracket', 'Bracket left', [0.08333], (w, h, [a]) => { const r = less(a * Math.min(w, h), 0, h / 2); return `M${P(w, 0)}A${P(w, r, 0, 0, 0, 0, r)}L${P(0, h - r)}A${P(w, r, 0, 0, 0, w, h)}`; }, undefined, { open: true });
  form('rightBracket', 'Bracket right', [0.08333], (w, h, [a]) => { const r = less(a * Math.min(w, h), 0, h / 2); return `M${P(0, 0)}A${P(w, r, 0, 0, 1, w, r)}L${P(w, h - r)}A${P(w, r, 0, 0, 1, 0, h)}`; }, undefined, { open: true });
  // What the page offers, in the order in which it shows it.
  const OFFERED = ['rect', 'roundRect', 'ellipse', 'triangle', 'rtTriangle', 'diamond', 'parallelogram', 'trapezoid', 'pentagon', 'hexagon', 'octagon', 'plus', 'rightArrow', 'leftArrow', 'upArrow', 'downArrow', 'leftRightArrow', 'chevron', 'homePlate', 'wedgeRoundRectCallout', 'wedgeEllipseCallout', 'cloud', 'star5', 'star8', 'heart', 'sun', 'moon', 'lightningBolt', 'teardrop', 'donut', 'pie', 'blockArc', 'can', 'cube', 'foldedCorner', 'leftBrace', 'rightBrace', 'arc'];

  /** The numbers of a shape that are lengths or turns, with the usual ones where some are missing. */
  const adjOf = (f, adj) => f.adj.map((v, i) => adj?.[i] ?? v);
  const scaled = (d, w, h) => { let i = 0; return d.replace(/[MLCQZ]|-?[\d.]+/g, (t) => (/[A-Z]/.test(t) ? (i = 0, t) : n(parseFloat(t) * (i++ % 2 ? h : w) / 1000) + ' ')); };
  /** The outline of an object in a box of `w` by `h`. */
  function outline(a, w, h) {
    if (a.form === 'path') return { d: scaled(a.path || 'M0 0L1000 0L1000 1000L0 1000Z', w, h), open: !!a.path && !a.path.includes('Z') };
    const f = F[a.form] || F.rect, adj = adjOf(f, a.adj);
    return { d: f.draw(w, h, adj), over: f.over?.(w, h, adj), open: !!f.open };
  }
  /** How far the text of a shape stays away from its box: left, top, right, bottom. */
  function inner(a, w, h) { const f = F[a.form]; if (!f || !w || !h) return NONE; const [l, t, r, b] = f.inner(w, h, adjOf(f, a.adj)); return [l * w, t * h, r * w, b * h]; }
  /** A line from one place to another. `up` begins up or down and not to the side. */
  function lineTo([x0, y0], [x1, y1], bend, up, at = 0.5) {
    if (!bend) return `M${P(x0, y0)}L${P(x1, y1)}`;
    const mx = x0 + (x1 - x0) * at, my = y0 + (y1 - y0) * at;
    if (bend === 'elbow') return up ? `M${P(x0, y0)}L${P(x0, my)}L${P(x1, my)}L${P(x1, y1)}` : `M${P(x0, y0)}L${P(mx, y0)}L${P(mx, y1)}L${P(x1, y1)}`;
    return up ? `M${P(x0, y0)}C${P(x0, my, x1, my, x1, y1)}` : `M${P(x0, y0)}C${P(mx, y0, mx, y1, x1, y1)}`;
  }

  S.forms = { FORMS: F, OFFERED, outline, inner, lineTo, adjOf };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
