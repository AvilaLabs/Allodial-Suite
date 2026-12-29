// The drawing of an Allodial Key: a piece of land with four corner stones and two fields. The same key has the same one in every app, so
// people know theirs when they see it. It comes from public data of the key, and two keys can look alike. It proves nothing.
// docs/WELCOME.md has the rules, and an app that draws it in another language keeps to the same numbers.
'use strict';

const KeyMark = (() => {
  const POINTS = 128, TIME = 2000, SMALL = 44; // a point for each random bit in 12 words
  const NS = 'viewBox="0 0 100 100" aria-hidden="true"';
  const clamp = (x) => Math.max(0, Math.min(1, x)), part = (t, a, b) => clamp((t - a) / (b - a));
  const soft = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2), out = (x) => 1 - (1 - x) ** 3;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  /** How far a point is inside of a field, which goes round clockwise. Less than nothing is outside. */
  const inside = (f, [x, y]) => Math.min(...f.map((a, i) => { const b = f[(i + 1) % f.length], dx = b[0] - a[0], dy = b[1] - a[1]; return (dx * (y - a[1]) - dy * (x - a[0])) / Math.hypot(dx, dy); }));
  /** The land of 16 bytes, on a square of 100. */
  function land(bytes) {
    const b = bytes.map((v) => v / 255), to = (x, y, i) => [x + (b[i] - 0.5) * 17, y + (b[i + 1] - 0.5) * 17];
    const c = [to(17, 19, 0), to(83, 17, 2), to(84, 83, 4), to(16, 82, 6)], s = 0.36 + b[9] * 0.28, e = 0.36 + b[10] * 0.28;
    const side = bytes[8] & 1, cut = side ? [mix(c[0], c[3], s), mix(c[1], c[2], e)] : [mix(c[0], c[1], s), mix(c[3], c[2], e)];
    const fields = side ? [[c[0], c[1], cut[1], cut[0]], [cut[0], cut[1], c[2], c[3]]] : [[c[0], cut[0], cut[1], c[3]], [cut[0], c[1], c[2], cut[1]]];
    const first = bytes[11] % 6, ways = [first, (first + 1 + (bytes[12] % 5)) % 6].map((k) => (k * Math.PI) / 6);
    return { corners: c, cut, fields, ways };
  }
  /** The rows of one field, `gap` from each other. Each is a line that is cut off where it comes near a border. */
  function rows(field, way, gap, edge) {
    const m = [0, 1].map((k) => field.reduce((s, p) => s + p[k], 0) / 4), ux = Math.cos(way), uy = Math.sin(way), all = [];
    for (let r = -Math.ceil(75 / gap); r * gap <= 75; r++) {
      const o = [m[0] - uy * r * gap, m[1] + ux * r * gap];
      let from = -150, to = 150;
      field.forEach((a, i) => {
        const b = field[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
        const now = dx * (o[1] - a[1]) - dy * (o[0] - a[0]) - edge, grows = dx * uy - dy * ux;
        if (Math.abs(grows) < 1e-9) { if (now < 0) to = -151; } else if (grows > 0) from = Math.max(from, -now / grows); else to = Math.min(to, -now / grows);
      });
      if (to - from > 3) all.push([from, to].map((k) => [o[0] + ux * k, o[1] + uy * k]));
    }
    return all;
  }
  /** The 124 points that aren't stones, along the rows. */
  function sown(l) {
    for (let s = 8; ; s -= 0.04) {
      const all = l.fields.flatMap((f, i) => rows(f, l.ways[i], s * 1.45, 5.5).flatMap(([a, z]) => { const n = Math.floor(Math.hypot(z[0] - a[0], z[1] - a[1]) / s); return Array.from({ length: n + 1 }, (_, k) => mix(a, z, n ? k / n : 0.5)); }));
      if (all.length >= POINTS - 4) return all.map((p) => [p, Math.max(...l.fields.map((f) => inside(f, p)))]).sort((a, b) => b[1] - a[1]).slice(0, POINTS - 4).map(([p]) => p);
    }
  }
  const d = (f) => `M${f.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}`;

  /** The small one, for a line of text or next to the sign of an app. */
  function small(bytes) {
    const l = land(bytes), line = (a, w, o = 1) => `<path d="${a}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;
    return `<svg ${NS}><path d="${d(l.corners)}Z" fill="currentColor" opacity=".13"/>${l.fields.map((f, i) => line(rows(f, l.ways[i], 12, 8).map(d).join(''), 3.6, 0.55)).join('')}${line(`${d(l.corners)}Z${d(l.cut)}`, 4.5)}${l.corners.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8.5" fill="currentColor"/>`).join('')}</svg>`;
  }

  /** The large one on a canvas. `form()` lets it take shape out of 128 points that lie anywhere, and tells when it is done. */
  function large(bytes, { width = 320, height = 280, size = 250 } = {}) {
    const el = document.createElement('canvas'), g = el.getContext('2d'), l = land(bytes), dpr = Math.max(1, Math.min(3, devicePixelRatio || 1));
    el.width = width * dpr; el.height = height * dpr; el.style.cssText = `width:${width}px;height:${height}px`; el.className = 'keymark';
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'The drawing of your key, a piece of land between four stones');
    const u = size / 100, ox = (width - size) / 2, oy = (height - size) / 2, at = ([x, y]) => [ox + x * u, oy + y * u];
    const ends = [...l.corners, ...sown(l)].map(at), mid = [width / 2, height / 2];
    // Other numbers than those of the key, which are nobody's business, not even on the own screen.
    const r = crypto.getRandomValues(new Uint32Array(POINTS * 4)), some = (i, k) => r[i * 4 + k] / 2 ** 32;
    const begins = ends.map((_, i) => [6 + some(i, 0) * (width - 12), 6 + some(i, 1) * (height - 12)]);
    let last = TIME;
    function draw(ms) {
      last = ms;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, width, height);
      g.fillStyle = g.strokeStyle = getComputedStyle(el).color; g.lineCap = g.lineJoin = 'round';
      const corners = ends.slice(0, 4), press = 1 + 0.035 * Math.sin(Math.PI * part(ms, 1560, 1860));
      g.translate(...mid); g.scale(press, press); g.translate(-mid[0], -mid[1]);
      const path = (list) => { g.beginPath(); list.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); };
      g.globalAlpha = 0.1 * out(part(ms, 1500, 1900)); path(corners); g.fill();
      g.globalAlpha = 1; g.lineWidth = 0.016 * size;
      const line = (a, b, t) => { if (t > 0) { path([a, mix(a, b, t)]); g.stroke(); } };
      corners.forEach((c, i) => line(c, corners[(i + 1) % 4], soft(part(ms, 1050, 1520))));
      line(...l.cut.map(at), soft(part(ms, 1250, 1580)));
      ends.forEach((e, i) => {
        const stone = i < 4, late = stone ? 0 : some(i, 2) * 260, t = soft(part(ms, 420 + late, (stone ? 1000 : 1120) + late)), shake = (1 - t) * 1.6;
        const p = mix(begins[i], e, t), on = ms > 420 || (r[i * 4 + 3] >> (Math.floor(ms / 70) % 32)) & 1; // each is a yes or a no until it settles
        g.globalAlpha = stone ? 1 : on ? 0.9 - 0.2 * t : 0.22;
        g.beginPath(); g.arc(p[0] + Math.sin(ms / 38 + i) * shake, p[1] + Math.cos(ms / 44 + i * 2) * shake, stone ? 2.1 + (0.044 * size - 2.1) * out(part(ms, 860, 1180)) : 2.1 - (2.1 - 0.0125 * size) * t, 0, 7); g.fill();
      });
      g.globalAlpha = 1;
    }
    el.form = (settled) => new Promise((done) => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { draw(TIME); settled?.(); return done(); }
      const start = performance.now(); let told = false;
      const step = (now) => {
        const ms = Math.min(TIME, now - start);
        draw(ms);
        if (!told && ms >= 1560) { told = true; settled?.(); }
        if (ms < TIME && el.isConnected) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    el.draw = (ms = TIME) => draw(ms);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => el.isConnected && draw(last));
    return el;
  }
  return { land, sown, small, large, TIME, SMALL, POINTS, read: (hex) => hex.match(/../g).slice(0, 16).map((x) => parseInt(x, 16)) };
})();
if (typeof module !== 'undefined') module.exports = KeyMark;
