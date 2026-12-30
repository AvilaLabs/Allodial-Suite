// Everything drawn in code: the marks, the small pictures of files, and the made-up photos.
'use strict';

/** A drawing as elements. The same few are needed again and again, so each is read once and then copied. */
const drawings = new Map();
function drawing(html) {
  if (!drawings.has(html)) { const t = document.createElement('template'); t.innerHTML = html; drawings.set(html, t.content); }
  return document.importNode(drawings.get(html), true);
}
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'html') e.append(drawing(v)); // only ever our own drawings
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}

const svg = (box, inner, extra = '') =>
  `<svg viewBox="0 0 ${box} ${box}" width="${box}" height="${box}" aria-hidden="true" ${extra}>${inner}</svg>`;

const line = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
const ICON = {
  files: svg(20, `<path ${line} d="M2.8 5.2v9.6c0 .7.5 1.2 1.2 1.2h12c.7 0 1.2-.5 1.2-1.2V7.4c0-.7-.5-1.2-1.2-1.2H9.8L8 4H4c-.7 0-1.2.5-1.2 1.2Z"/>`),
  recent: svg(20, `<circle ${line} cx="10" cy="10" r="7"/><path ${line} d="M10 6v4.2l2.8 1.7"/>`),
  deleted: svg(20, `<path ${line} d="M3.5 5.5h13M8 5.3V3.5h4v1.8M5.2 5.8l.7 10.7h8.2l.7-10.7M8.4 8.8v4.6M11.6 8.8v4.6"/>`),
  storage: svg(20, `<path ${line} d="M3 3h14v14H3zM3 10.5h8M11 3v14M11 7h6"/>`),
  apps: svg(20, `<g fill="currentColor">${[4.6, 10, 15.4].flatMap((y) => [4.6, 10, 15.4].map((x) => `<circle cx="${x}" cy="${y}" r="1.55"/>`)).join('')}</g>`),
  computers: svg(20, `<path ${line} d="M4 4.2h12v8.3H4zM2 15.8h16"/>`),
  search: svg(20, `<circle ${line} cx="9" cy="9" r="5.4"/><path ${line} d="m13.2 13.2 3.6 3.6"/>`),
  meet: svg(20, `<path ${line} d="M3.6 5.6h7.200a1.600 1.600 0 0 1 1.600 1.600v5.600a1.600 1.600 0 0 1-1.600 1.600H3.600A1.600 1.600 0 0 1 2 12.800V7.200a1.600 1.600 0 0 1 1.600-1.600zM12.400 8.900 18 6v8l-5.600-2.900"/>`),
  upload: svg(20, `<path ${line} d="M10 13V3.8M6.2 7.4 10 3.6l3.8 3.8M3.6 12.6v3.8h12.8v-3.8"/>`),
  text: svg(20, `<path ${line} d="M4.500 2.800h7.500l3.500 3.500v10.900h-11zM7.300 8.200h5.400M7.300 11h5.400M7.300 13.800h3.200"/>`),
  pencil: svg(20, `<path ${line} d="M4 16l.8-3.6L13 4.2a1.6 1.6 0 0 1 2.300 0l.5.5a1.600 1.600 0 0 1 0 2.300l-8.200 8.200z"/>`),
  done: svg(20, `<path ${line} d="m4.500 10.500 3.700 3.700 7.300-8"/>`),
  add: svg(20, `<path ${line} d="M10 4v12M4 10h12"/>`),
  list: svg(20, `<path ${line} d="M3 5h14M3 10h14M3 15h14"/>`),
  pictures: svg(20, `<path ${line} d="M3 3h5.6v5.6H3zM11.4 3H17v5.6h-5.6zM3 11.4h5.6V17H3zM11.4 11.4H17V17h-5.6z"/>`),
  back: svg(20, `<path ${line} d="M12 4.5 6.5 10l5.5 5.5"/>`),
  next: svg(20, `<path ${line} d="M8 4.5 13.5 10 8 15.5"/>`),
  close: svg(20, `<path ${line} d="m5 5 10 10M15 5 5 15"/>`),
  time: svg(20, `<path ${line} d="M4.2 6.2A7 7 0 1 1 3 10M4 2.8v3.6h3.6M10 6.4V10l2.5 1.6"/>`),
  more: svg(20, `<g fill="currentColor"><circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="15.5" cy="10" r="1.5"/></g>`),
  // The marks. Their shapes differ too, so nobody needs to tell the colours apart.
  safe: svg(14, `<circle cx="7" cy="7" r="3" fill="currentColor"/>`),
  stuck: svg(14, `<path d="M3.2 1.2v12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M3.4 1.6h9L10 4.4l2.4 2.9h-9z" fill="currentColor"/>`),
  two: svg(14, `<path d="M1.5 1.5h7v8h-7z" fill="currentColor" opacity=".45"/><path d="M5.5 4.5h7v8h-7z" fill="currentColor"/>`),
  moving: svg(14, `<circle class="track" cx="7" cy="7" r="5" fill="none" stroke-width="2"/><circle class="ring" cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 7 7)"/>`),
};
// Four corner stones around a piece of land.
ICON.logo = svg(28, `<g fill="var(--accent)"><path d="M6 8.5 20.5 5 23 21.5 7.5 23z" opacity=".28"/><path d="M6 8.5 20.5 5 23 21.5 7.5 23z" fill="none" stroke="var(--accent)" stroke-width="2"/><circle cx="6" cy="8.5" r="3"/><circle cx="20.5" cy="5" r="3"/><circle cx="23" cy="21.5" r="3"/><circle cx="7.5" cy="23" r="3"/></g>`);

// The signs of the apps, from icons.js.
if (typeof APPS !== 'undefined') for (const k of Object.keys(APPS)) ICON[`app-${k}`] = APPS[k].svg;

const icon = (name) => h('span', { class: `icon icon-${name}`, html: ICON[name] });

// ---- made-up photos ---------------------------------------------------------------------------------

function dice(seed) {
  let s = seed * 2654435761 >>> 0;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 2 ** 32);
}

const SKIES = [
  ['#f7c59f', '#ef8d7b', '#7a4b6d', '#3b2b4a', '#fff1d6'],
  ['#cfe6f2', '#9cc6dd', '#4e7f92', '#22485a', '#ffffff'],
  ['#fde7b0', '#e8b26a', '#8a7a3d', '#3f4a24', '#fffbe6'],
  ['#1f2c4d', '#3d4f7c', '#1b2540', '#0c1224', '#f4f0d8'],
  ['#dfe9dc', '#a9c7ad', '#54806a', '#23463b', '#ffffff'],
  ['#f3d3dc', '#c99bb8', '#6f5a87', '#2f2b4c', '#fff6f2'],
];
const photos = new Map();
function photo(seed) {
  if (photos.has(seed)) return photos.get(seed);
  const r = dice(seed + 11), [top, low, far, near, sun] = SKIES[seed % SKIES.length];
  const W = 960, H = 640;
  const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(
    parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${low}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/>`;
  s += `<circle cx="${140 + r() * 680}" cy="${120 + r() * 170}" r="${26 + r() * 46}" fill="${sun}" opacity=".9"/>`;
  const layers = 4 + Math.floor(r() * 2), water = r() < 0.45;
  for (let i = 0; i < layers; i++) {
    const base = 270 + i * (330 / layers) + r() * 24, high = 120 - i * 17, a = 1.2 + r() * 2.4, b = 3 + r() * 5, p = r() * 9, q = r() * 9;
    let d = `M0 ${H}`;
    for (let x = 0; x <= W; x += 16) {
      const u = x / W * Math.PI;
      d += `L${x} ${(base - high * (0.5 + 0.35 * Math.sin(u * a + p) + 0.15 * Math.sin(u * b + q)) - (i < 2 ? r() * 9 : r() * 2)).toFixed(1)}`;
    }
    s += `<path d="${d}L${W} ${H}Z" fill="${mix(mix(low, far, 0.45), near, i / (layers - 1))}"/>`;
    if (water && i === layers - 2) s += `<rect y="${H - 150}" width="${W}" height="150" fill="${mix(low, far, 0.25)}"/>`;
  }
  s += '</svg>';
  const url = 'data:image/svg+xml,' + encodeURIComponent(s);
  photos.set(seed, url);
  return url;
}

// ---- small pictures of files --------------------------------------------------------------------------

/** `kids` are the newest few files of a folder, as [file, version]. They look out of it. */
function thumb(f, v, kids = []) {
  if (f.type === 'folder')
    return h('div', { class: 'thumb folder' }, h('i'), kids.map(([k, w]) => thumb(k, w)), h('b'));
  const b = v.body || {};
  if (real && f.type === 'video') return h('div', { class: 'thumb image video plain' }, h('span', { class: 'play' }));
  if (real && f.type === 'image' && !b.thumb && !b.url) return real.later(h('div', { class: 'thumb image wait' }), f, v);
  if (f.type === 'image') return h('div', { class: 'thumb image' }, h('img', { src: b.thumb || b.url || photo(b.seed), alt: '', draggable: 'false' }));
  if (f.type === 'video') return h('div', { class: 'thumb image video' }, h('img', { src: photo(b.seed), alt: '', draggable: 'false' }), h('span', { class: 'play' }));
  const page = h('div', { class: `sheet ${f.type}` });
  if (f.type === 'text' && !(real && b.text == null)) page.textContent = (b.text || '').slice(0, 420);
  else if (f.type === 'text') return real.later(h('div', { class: 'thumb page' }, page), f, v);
  else if (b.locked) page.append(h('span', { class: 'lock', html: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M4.5 9h11v7.5h-11zM7 9V6.3a3 3 0 0 1 6 0V9M10 12v1.8"/></svg>' }), h('p', {}, b.paras[0]));
  else if (real && ours(f) && !b.paras && !b.rows && !b.broken) return real.later(h('div', { class: 'thumb page' }, page), f, v);
  else if (f.type === 'sheet' && b.rows) {
    for (const row of b.rows.slice(0, 9)) page.append(h('div', {}, row.slice(0, 3).map((c) => h('span', {}, c))));
  } else if (b.title || b.paras) {
    page.append(b.title ? h('strong', {}, b.title) : '', ...(b.paras || []).map((p) => h('p', {}, p)));
  } else page.append(h('em', {}, extension(v.name) || 'file'));
  return h('div', { class: 'thumb page' }, page);
}

const extension = (name) => (/\.([a-z0-9]{1,10})$/i.exec(name) || [])[1]?.toLowerCase() || '';
