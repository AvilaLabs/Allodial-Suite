// The drawing of an Allodial Key: a piece of land with four corner stones and two fields. The same key has the same one in every app, so
// people know theirs when they see it. It comes from public data of the key, and two keys can look alike. It proves nothing.
// docs/WELCOME.md has the rules, and an app that draws it in another language keeps to the same numbers.
'use strict';

const KeyMark = (() => {
  const NS = 'viewBox="0 0 100 100" aria-hidden="true"';
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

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
  const d = (f) => `M${f.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}`;

  /** The small one, for a line of text or next to the sign of an app. */
  function small(bytes) {
    const l = land(bytes), line = (a, w, o = 1) => `<path d="${a}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;
    return `<svg ${NS}><path d="${d(l.corners)}Z" fill="currentColor" opacity=".13"/>${l.fields.map((f, i) => line(rows(f, l.ways[i], 12, 8).map(d).join(''), 3.6, 0.55)).join('')}${line(`${d(l.corners)}Z${d(l.cut)}`, 4.5)}${l.corners.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8.5" fill="currentColor"/>`).join('')}</svg>`;
  }

  const LOGO = 'M37 8H59L88 88H66.18L54 54.39A12 12 0 1 0 42 54.39L29.82 88H8Z';
  const drawn = (cls, says, html) => { const el = document.createElement('div'); el.className = cls; if (says) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', says); } el.innerHTML = html; return el; };
  /** The sign of Allodial Key. */
  const sign = () => `<svg viewBox="0 0 96 96" width="28" height="28" aria-hidden="true"><path fill="var(--key)" d="${LOGO}"/></svg>`;
  /** The sheet on which the words will be. */
  function sheet() {
    const long = [44, 30, 52, 38, 47, 33, 40, 54, 29, 45, 36, 50];
    const line = (w, i) => { const x = i > 5 ? 128 : 44, y = 62 + (i % 6) * 23 + (i % 6 > 2 ? 9 : 0); return `<path class="n" d="M${x - 14} ${y}h4"/><path class="w" pathLength="1" style="--late:${300 + i * 90}ms" d="M${x} ${y}c${w * 0.2}-7 ${w * 0.3} 6 ${w * 0.5} 0s${w * 0.3}-5 ${w * 0.5} 0"/>`; };
    return drawn('sheet', 'A sheet of paper with twelve words written by hand', `<svg viewBox="0 0 220 230"><path class="page" d="M14 10H206V220H14z"/><path class="head" d="M30 36h62"/>${long.map(line).join('')}</svg>`);
  }
  /** The key and the app that it opens. Without `bytes` nobody knows how the key looks, and its sign stands there. */
  const opened = (bytes, app) => drawn('opened', 'Your key and the app it opens', `<span class="mark">${bytes ? small(bytes) : sign()}</span><i></i><span class="sign">${app}</span>`);
  return { land, small, sign, sheet, opened, read: (hex) => hex.match(/../g).slice(0, 16).map((x) => parseInt(x, 16)) };
})();
if (typeof module !== 'undefined') module.exports = KeyMark;
