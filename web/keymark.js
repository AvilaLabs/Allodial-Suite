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
  /** The 124 points that aren't stones, along the rows. If there are more, those nearest to a border go, and of equal ones the last. They are
   *  compared in thousandths, so that rounding doesn't choose another one in another app. */
  function sown(l) {
    for (let s = 8; ; s -= 0.04) {
      const all = l.fields.flatMap((f, i) => rows(f, l.ways[i], s * 1.45, 5.5).flatMap(([a, z]) => { const n = Math.floor(Math.hypot(z[0] - a[0], z[1] - a[1]) / s); return Array.from({ length: n + 1 }, (_, k) => mix(a, z, n ? k / n : 0.5)); }));
      if (all.length >= POINTS - 4) return all.map((p) => [p, Math.round(Math.max(...l.fields.map((f) => inside(f, p))) * 1000)]).sort((a, b) => b[1] - a[1]).slice(0, POINTS - 4).map(([p]) => p);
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
  /** One key and the twelve apps are the first plots with light on a map that goes on past every edge. `apps` are the signs from icons.js.
   *  The camera draws back once, with the class `wide`, and rests there. */
  const LOGO = 'M37 8H59L88 88H66.18L54 54.39A12 12 0 1 0 42 54.39L29.82 88H8Z', FAR = [[7, -2], [-7, 4]];
  const MAP = { x: [-16, 19], y: [-17, 21] }; // plots, of which the apps have 0 to 3 and 0 to 2, and the key the three columns before them
  const some = (i, j, k) => { let v = Math.imul(i + 64, 374761393) ^ Math.imul(j + 64, 668265263) ^ Math.imul(k + 1, 1274126177); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 2 ** 32; };
  const loose = (i, j) => [i * 10 + (some(i, j, 0) - 0.5) * 2.8, j * 10 + (some(i, j, 1) - 0.5) * 2.8];
  /** The sides of the plot of the key are straight, as in its drawing, so what lies along them is on the line. */
  const stone = (i, j) => (i < -3 || i > 0 || j < 0 || j > 3 ? loose(i, j) : j === 0 || j === 3 ? mix(loose(-3, j), loose(0, j), (i + 3) / 3) : i === -3 || i === 0 ? mix(loose(i, 0), loose(i, 3), j / 3) : loose(i, j));
  const plot = (i, j) => [stone(i, j), stone(i + 1, j), stone(i + 1, j + 1), stone(i, j + 1)];
  const keys = (i, j) => i >= -3 && i < 0 && j >= 0 && j < 3, lit = (i, j) => i >= 0 && i < 4 && j >= 0 && j < 3;
  function map(apps) {
    let lines = '', dots = '', shade = '';
    const dot = ([x, y], r) => `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    // Two plots without a border between them are one larger one, which only happens where it is dark.
    const open = (i, j, a, b, k) => (keys(i, j) && keys(a, b)) || (!keys(i, j) && !lit(i, j) && !keys(a, b) && !lit(a, b) && some(i, j, k) < 0.2);
    for (let i = MAP.x[0]; i < MAP.x[1]; i++) for (let j = MAP.y[0]; j < MAP.y[1]; j++) {
      const p = stone(i, j);
      if (!open(i, j, i, j - 1, 2)) lines += d([p, stone(i + 1, j)]);
      if (!open(i, j, i - 1, j, 3)) lines += d([p, stone(i, j + 1)]);
      if (!(i > -3 && i < 0 && j > 0 && j < 3)) dots += dot(p, 0.34);
      if (!keys(i, j) && !lit(i, j) && some(i, j, 4) < 0.3) shade += `${d(plot(i, j))}Z`;
    }
    const around = [[-3, 0], [0, 0], [0, 3], [-3, 3]].map(([i, j]) => stone(i, j));
    const mine = `<g class="mine"><path class="ground" d="${d(around)}Z"/>${around.map((p) => `<path d="${dot(p, 0.95)}"/>`).join('')}<g transform="translate(-24.6 5.4) scale(.2)"><path d="${LOGO}"/></g></g>`;
    const all = Object.values(apps).map((a, k) => {
      const i = k % 4, j = Math.floor(k / 4), f = plot(i, j), m = [0, 1].map((n) => f.reduce((t, p) => t + p[n], 0) / 4);
      return `<g class="app" style="--late:${i * 110 + Math.abs(j - 1) * 70}ms" color="${a.dark}"><path class="ground" d="${d(f)}Z"/><g transform="translate(${(m[0] - 3.15).toFixed(2)} ${(m[1] - 3.15).toFixed(2)}) scale(.225)">${a.svg.replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/color="[^"]*"/, '')}</g></g>`;
    }).join('');
    const el = document.createElement('div');
    el.className = 'keymap'; el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'A map of plots of land. One key and twelve apps have light, and the many others around them are still dark.');
    el.innerHTML = `<svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><radialGradient id="keylight"><stop stop-color="#e39468" stop-opacity=".15"/><stop offset="1" stop-color="#e39468" stop-opacity="0"/></radialGradient></defs><g class="camera"><g transform="translate(-5 -15)"><ellipse cx="0" cy="15" rx="74" ry="56" fill="url(#keylight)"/><path class="shade" d="${shade}"/><path class="lines" d="${lines}"/><path class="dots" d="${dots}"/>${FAR.map(([i, j], k) => `<path class="far" style="--late:${k * 260}ms" d="${d(plot(i, j))}Z"/>`).join('')}${all}${mine}</g></g></svg>`;
    // It opens the apps, and then one sees how much more land there is. With motion off it is all there at once.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) el.classList.add('lit', 'wide');
    else { setTimeout(() => el.classList.add('lit'), 500); setTimeout(() => el.classList.add('wide'), 1500); }
    return el;
  }
  const drawn = (cls, says, html) => { const el = document.createElement('div'); el.className = cls; if (says) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', says); } el.innerHTML = html; return el; };
  /** The sign of Allodial Key. */
  const sign = () => `<svg viewBox="0 0 96 96" width="28" height="28" aria-hidden="true"><path fill="var(--key)" d="${LOGO}"/></svg>`;
  /** The sheet on which the words will be. */
  function sheet() {
    const long = [44, 30, 52, 38, 47, 33, 40, 54, 29, 45, 36, 50];
    const line = (w, i) => { const x = i > 5 ? 128 : 44, y = 66 + (i % 6) * 24; return `<path class="n" d="M${x - 14} ${y}h4"/><path class="w" pathLength="1" style="--late:${300 + i * 90}ms" d="M${x} ${y}c${w * 0.2}-7 ${w * 0.3} 6 ${w * 0.5} 0s${w * 0.3}-5 ${w * 0.5} 0"/>`; };
    return drawn('sheet', 'A sheet of paper with twelve words written by hand', `<svg viewBox="0 0 220 230"><path class="page" d="M14 10H206V220H14z"/><path class="head" d="M30 36h62"/>${long.map(line).join('')}</svg>`);
  }
  /** The key and the app that it opens. Without `bytes` nobody knows how the key looks, and its sign stands there. */
  const opened = (bytes, app) => drawn('opened', 'Your key, and the app that it opens', `<span class="mark">${bytes ? small(bytes) : sign()}</span><i></i><span class="sign">${app}</span>`);
  return { land, sown, small, large, map, sign, sheet, opened, TIME, SMALL, POINTS, read: (hex) => hex.match(/../g).slice(0, 16).map((x) => parseInt(x, 16)) };
})();
if (typeof module !== 'undefined') module.exports = KeyMark;
