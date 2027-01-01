// What is drawn on the pages on which somebody gets their Allodial Key: a login that turns into one button, the sites that could accept a key,
// the points that become the 12 words, the small ones for what follows from the key, and a shop that nobody has. web/first.js says what stands
// beside them, and `says` makes elements out of that. The drawing of the key itself is in web/keymark.js. Messages has the same in KeyArt.java.
'use strict';

const KeyArt = (() => {
  const quietly = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (x) => Math.max(0, Math.min(1, x)), part = (t, a, b) => clamp((t - a) / (b - a)), soft = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const el = (cls, html, says) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; if (says) { e.setAttribute('role', 'img'); e.setAttribute('aria-label', says); } return e; };
  const LOGO = '<path d="M37 8H59L88 88H66.18L54 54.39A12 12 0 1 0 42 54.39L29.82 88H8Z"/>';

  /** Points that go from one place to another, over everything in `box`. `at(i, ms)` gives [x, y, radius, alpha]. */
  function points(box, count, ms, at, done) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), w = box.clientWidth, t = box.clientHeight, dpr = Math.min(3, devicePixelRatio || 1);
    c.className = 'points'; c.width = w * dpr; c.height = t * dpr; c.setAttribute('aria-hidden', 'true');
    box.append(c);
    const start = performance.now();
    const step = (now) => {
      if (!c.isConnected) return;
      const p = now - start;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, t); g.fillStyle = getComputedStyle(box).getPropertyValue('--point') || '#e39468';
      for (let i = 0; i < count; i++) { const [x, y, r, a] = at(i, p); if (a > 0) { g.globalAlpha = a; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } }
      if (p < ms) requestAnimationFrame(step); else { c.remove(); done?.(); }
    };
    requestAnimationFrame(step);
  }
  const random = (n) => { const r = crypto.getRandomValues(new Uint32Array(n)); return (i) => r[i] / 2 ** 32; };
  /** `n` places around the edge of a box, evenly spaced. */
  function around({ x, y, w, h }, n) {
    const all = 2 * (w + h);
    return Array.from({ length: n }, (_, i) => { let s = (i / n) * all; if (s < w) return [x + s, y]; s -= w; if (s < h) return [x + w, y + s]; s -= h; if (s < w) return [x + w - s, y + h]; return [x, y + h - (s - w)]; });
  }
  const inside = (box, e) => { const a = box.getBoundingClientRect(), b = e.getBoundingClientRect(), k = box.clientWidth / a.width || 1; return { x: (b.x - a.x) * k, y: (b.y - a.y) * k, w: b.width * k, h: b.height * k }; };

  /** The login that everybody knows. It falls apart, and one button is left in its place. Pressing that does `go`. It stays a picture for screen
   *  readers and the keyboard, as the button that goes on stands beside it. */
  function login(go) {
    const e = el('login', `<div class="old"><b>Sign in</b><span class="f">Email</span><span class="f">Password</span><small>Forgot password?</small><span class="f go">Sign in</span></div>
      <div class="new"><svg viewBox="0 0 96 96">${LOGO}</svg>Continue with your Allodial Key</div>`, 'A login with an email and a password falls apart. One button is left, Continue with your Allodial Key.');
    e.querySelector('.new').onclick = go;
    if (quietly()) { e.classList.add('changed'); return e; }
    setTimeout(() => {
      if (!e.isConnected) return;
      const from = [...e.querySelectorAll('.f')].flatMap((f) => around(inside(e, f), 42)).concat([[0, 0], [0, 0]]), to = around(inside(e, e.querySelector('.new')), 128), r = random(384);
      from[126] = from[0]; from[127] = from[60];
      e.classList.add('breaks');
      points(e, 128, 1900, (i, ms) => {
        const wide = soft(part(ms, 0, 850)), home = soft(part(ms, 700 + r(i) * 250, 1450 + r(i) * 250));
        const away = [from[i][0] + (r(i + 128) - 0.5) * 210 * wide, from[i][1] + (r(i + 256) - 0.5) * 190 * wide], p = mix(away, to[i], home);
        return [p[0], p[1], 1.7, 0.95 * (1 - part(ms, 1720, 1900))];
      });
      setTimeout(() => e.classList.add('changed'), 1560);
    }, 1700);
    return e;
  }

  // ---- the sites -------------------------------------------------------------------------------------------------------------------------

  const line = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  const SITES = [
    ['Shop', line('M4 9H24L22 26H6ZM9 12V8a5 5 0 0 1 10 0v4')], ['News', line('M3 5H25V25H3ZM7 10H21M7 15H13M7 20H13M17 15H21V20H17Z')], ['Forum', line('M3 5H19V15H9L5 19V15H3ZM23 11H25V22H23V26L19 22H11V19')],
    ['Bank', line('M3 11 14 4 25 11ZM6 14V21M11.3 14V21M16.7 14V21M22 14V21M3 25H25')], null, ['Doctor', line('M10 4H18V10H24V18H18V24H10V18H4V10H10Z')],
    ['Game', line('M8 8H20A5 5 0 0 1 25 14L24 21 19 18H9L4 21 3 14A5 5 0 0 1 8 8ZM9 11V15M7 13H11M19 13H19.1')], ['Tickets', line('M3 8H25V12A2.5 2.5 0 0 0 25 17V21H3V17A2.5 2.5 0 0 0 3 12ZM17 8V21')], ['School', line('M2 11 14 5 26 11 14 17ZM7 14V21C11 24 17 24 21 21V14')],
  ];
  const some = (i, j, k) => { let v = Math.imul(i + 64, 374761393) ^ Math.imul(j + 64, 668265263) ^ Math.imul(k + 1, 1274126177); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 2 ** 32; };
  const W = 100, H = 82, corner = (i, j) => [i * W + (some(i, j, 5) - 0.5) * 11, j * H + (some(i, j, 6) - 0.5) * 9], n = (p) => p.map((v) => v.toFixed(1)).join(' ');
  /** Plots with a site on each and the Allodial apps in the middle. With `rows` 2 the first row stays away, for a small phone. */
  function sites(apps, rows = 3) {
    const from = 3 - rows;
    let far = '', all = '', turn = 0;
    for (let i = -5; i < 9; i++) for (let j = -6; j < 10; j++) far += `M${n(corner(i, j))}L${n(corner(i + 1, j))}M${n(corner(i, j))}L${n(corner(i, j + 1))}`;
    const signs = Object.values(apps);
    for (let j = from; j < 3; j++) for (let i = 0; i < 3; i++) {
      const site = SITES[j * 3 + i], c = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)], ground = `<path class="plot" d="M${c.map(n).join('L')}Z"/>`, x = i * W + W / 2, y = j * H + H / 2;
      if (!site) all += `<g class="ours">${ground}<text x="${x}" y="${y - 23}" text-anchor="middle">Allodial apps</text>${signs.map((a, k) => `<g transform="translate(${x - 38 + (k % 4) * 20.5} ${y - 16 + Math.floor(k / 4) * 17}) scale(.52)" color="${a.dark}">${a.svg.replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/color="[^"]*"/, '')}</g>`).join('')}</g>`;
      else all += `<g class="site" style="--turn:${1000 + 380 * turn++}ms">${ground}<g transform="translate(${x - 40} ${y - 31})"><rect class="page" width="80" height="62" rx="5"/><path class="rule" d="M0 15H80"/><text x="7" y="11">${site[0]}</text><g class="sign" transform="translate(5 23) scale(.95)">${site[1]}</g>
        <g class="ask"><rect x="38" y="21" width="36" height="8.5" rx="2"/><rect x="38" y="32.5" width="36" height="8.5" rx="2"/><rect class="go" x="38" y="45" width="22" height="9" rx="4.5"/></g>
        <g class="takes"><rect x="38" y="30" width="36" height="16" rx="8"/><g transform="translate(42.5 33) scale(.105)">${LOGO}</g><path d="M56 38H69"/></g></g></g>`;
    }
    const e = el('sites', `<svg viewBox="-3 ${from * H - 3} 306 ${rows * H + 6}" aria-hidden="true"><path class="far" d="${far}"/>${all}</svg>`, 'Eight kinds of sites around the Allodial apps, among them a shop, a bank and a school. Their login turns into a key, one after the other.');
    if (quietly()) e.classList.add('lit'); else setTimeout(() => e.classList.add('lit'), 60);
    return e;
  }

  // ---- the words -------------------------------------------------------------------------------------------------------------------------

  /** 128 points, each a yes or a no, go to where the words are, 11 for each word and 7 for the last. The other 4 of that one are worked out
   *  from the rest. Then the points are the words, and the land closes around them. `l` is the land and already on the page. */
  function become(l, settled) {
    const box = l.parentElement, words = [...l.querySelectorAll('li b')], r = random(128 * 4);
    if (quietly()) { [1, 2, 3, 4].forEach((k) => l.set(k)); return settled(); }
    l.classList.add('forms');
    const spots = words.map((w) => inside(box, w)), w = box.clientWidth, t = box.clientHeight;
    points(box, 128, 2500, (i, ms) => {
      const word = Math.floor(i / 11), k = i % 11, s = spots[word], many = word === 11 ? 7 : 11, late = word * 45;
      const end = [s.x + ((k + 0.5) / many) * s.w, s.y + s.h / 2 + (some(word, k, 2) - 0.5) * 9], begin = [6 + r(i) * (w - 12), 6 + r(i + 128) * (t - 12)];
      const go = soft(part(ms, 480 + r(i + 256) * 160, 1250 + late + r(i + 256) * 160)), p = mix(begin, end, go), on = ms > 480 || (r(i + 384) * 2 ** 20 >> (Math.floor(ms / 70) % 20)) & 1;
      return [p[0], p[1], 2.1 - 0.5 * go, (on ? 0.9 : 0.2) * (1 - part(ms, 1500 + late, 1760 + late))];
    });
    words.forEach((e, i) => setTimeout(() => e.parentElement.classList.add('there'), 1480 + i * 45));
    [1, 2, 3, 4].forEach((k) => setTimeout(() => l.set(k), 2050 + k * 130));
    setTimeout(settled, 2350);
  }

  // ---- what follows from the key ---------------------------------------------------------------------------------------------------------

  const small = (inner) => `<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  const person = (x, y) => `<circle cx="${x}" cy="${y}" r="3.6"/><path d="M${x - 6} ${y + 12}c0-8 12-8 12 0"/>`, key = (x, y, s) => `<g class="mine" stroke="none" transform="translate(${x} ${y}) scale(${s})">${LOGO}</g>`;
  const WHY = {
    number: small('<rect x="13" y="5" width="22" height="38" rx="4"/><path d="M19 17h.1M24 17h.1M29 17h.1M19 23h.1M24 23h.1M29 23h.1M19 29h.1M24 29h.1M29 29h.1" stroke-width="3"/><path class="mine" d="M7 41 41 7"/>'),
    sealed: small(`${person(8, 17)}${person(40, 17)}<g class="mine"><rect x="18" y="20" width="12" height="10" rx="2"/><path d="M20.5 20v-3a3.5 3.5 0 0 1 7 0v3"/></g>`),
    apart: small(`${key(3, 15, 0.19)}<path class="mine" d="M23 20h.1M26.5 16.5h.1M30 13h.1M24 24h.1M28.5 24h.1M33 24h.1M23 28h.1M26.5 31.5h.1M30 35h.1"/><circle cx="39" cy="9" r="4"/><path d="M35 20h8v8h-8z"/><path d="M39 34.5 43.5 42h-9z"/>`),
    reset: small('<rect x="7" y="14" width="34" height="20" rx="4"/><path d="M15 24h.1M22 24h.1M29 24h.1" stroke-width="3.5"/><path class="mine" d="M7 41 41 7"/>'),
    file: small('<path d="M12 5H28L36 13V43H12ZM28 5V13H36"/><g class="mine"><rect x="18" y="26" width="12" height="10" rx="2"/><path d="M20.5 26v-3a3.5 3.5 0 0 1 7 0v3"/></g>'),
    paper: small(`<path d="M10 6H38V42H10Z"/><path class="mine" d="M16 15H22M27 15H33M16 23H22M27 23H33M16 31H22M27 31H33"/>`),
  };
  /** A page of somebody else, so it doesn't look like ours. `go` is what its button does, and without it somebody is signed in already. */
  function shop(go) {
    const button = go && h('button', { class: 'withkey', autofocus: true, onclick: go, html: `<svg viewBox="0 0 96 96" aria-hidden="true">${LOGO}</svg>Continue with your Allodial Key` });
    return h('div', { class: 'shop' }, h('div', { class: 'top' }, h('b', {}, 'Sample shop'), h('span', {}, go ? 'Sign in' : 'You’re signed in')),
      h('div', { class: 'mid' }, go ? [h('p', {}, 'No email and no password needed'), button] : [h('p', {}, 'Welcome. The shop knows you as'), h('code', {}, '7c1e 09ab f3d2 58e0'), h('p', {}, 'This key is only for this shop.')]));
  }

  /** The title and the body of a page of web/first.js. `does` has a function for each choice and link. */
  function says(page, does = {}) {
    const out = [h('h1', {}, page.title)];
    let group = null, last = '';
    const into = (kind, make) => { if (last !== kind) out.push(group = make()); return group; };
    for (const b of page.body) {
      const kind = ['why', 'way', 'strong', 'ask', 'note', 'link', 'text'].find((k) => b[k]);
      if (kind === 'why') into(kind, () => h('ul', { class: 'why' })).append(h('li', {}, h('span', { class: 'what', html: WHY[b.why] }), h('span', {}, h('strong', {}, b.title), ` ${b.text}`)));
      else if (kind === 'way') into(kind, () => h('div', { class: 'ways' })).append(h('button', { class: 'way', onclick: does[b.does] }, h('strong', {}, b.way), h('span', {}, b.text)));
      else if (kind === 'link') out.push(h('p', {}, h('button', { class: 'link', onclick: does[b.does] }, b.link)));
      else out.push(h('p', { class: kind === 'text' ? null : kind }, b[kind]));
      last = kind;
    }
    return out;
  }
  return { login, sites, become, shop, says, SITES, WHY };
})();
if (typeof module !== 'undefined') module.exports = KeyArt;
