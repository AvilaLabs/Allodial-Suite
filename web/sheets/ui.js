// Small windows, menus, messages, icons, and colours that also work in the dark.
'use strict';

(() => {
const { Sheets } = globalThis;
const EASE = 'cubic-bezier(.2,.8,.2,1)', still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- icons, drawn like the ones in art.js -----------------------------------------------------------------------------------

const p = (d, more = '') => `<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>${more}`;
const DRAWN = {
  undo: p('M7.5 4 4 7.5 7.5 11M4.3 7.5h7.2a4.2 4.2 0 0 1 0 8.4H8'), redo: p('M12.5 4 16 7.5 12.5 11M15.7 7.5H8.5a4.2 4.2 0 0 0 0 8.4H12'),
  look: p('m3 15.500 4-11 4 11M4.300 12h5.400M13.500 6.500h4M13.500 11h4M13.500 15.500h4'),
  bold: p('M6 4h4.6a2.9 2.9 0 0 1 0 5.8H6zM6 9.8h5.4a3.1 3.1 0 0 1 0 6.2H6z'), italic: p('M8.5 4H14M6 16h5.5M11.4 4 8.6 16'), underline: p('M6 3.5v5.7a4 4 0 0 0 8 0V3.5M5 16.8h10'), strike: p('M13.8 6.2C13.2 4.7 11.8 4 10 4 7.9 4 6.3 5 6.3 6.9c0 3.9 7.7 2.3 7.7 6.2 0 1.9-1.7 2.9-4 2.9-2 0-3.5-.8-4-2.4M3.5 10h13'),
  ink: p('m5.8 12.5 4.2-9 4.2 9M7.3 9.6h5.4', '<path class="als-tint" d="M4 16.5h12" stroke-width="2.6" stroke-linecap="round" fill="none"/>'), fill: p('m9 3.5 6 6-5.2 5.2a1.5 1.5 0 0 1-2.1 0L4.3 11.3a1.5 1.5 0 0 1 0-2.1zM3.9 10.2h10.4', '<path class="als-tint" d="M17 12.5s1.4 1.8 1.4 2.8a1.4 1.4 0 0 1-2.8 0c0-1 1.4-2.8 1.4-2.8z" fill="currentColor" stroke="none"/>'),
  edges: p('M3.5 3.5h13v13h-13zM10 3.5v13M3.5 10h13'), join: p('M3.5 4.5h13v11h-13zM6 10h3M14 10h-3M7.7 8.3 9.4 10l-1.7 1.7M12.3 8.3 10.6 10l1.7 1.7'),
  left: p('M3.5 5h13M3.5 10h8M3.5 15h11'), center: p('M3.5 5h13M6 10h8M4.5 15h11'), right: p('M3.5 5h13M8.5 10h8M5.5 15h11'),
  top: p('M4 3.5h12M10 16.5V7M7 9.7 10 6.7l3 3'), middle: p('M4 10h12M10 2.5v4.3M8.2 5.2 10 7l1.8-1.8M10 17.5v-4.3M8.2 14.8 10 13l1.8 1.8'), bottom: p('M4 16.5h12M10 3.5V13M7 10.3l3 3 3-3'),
  wrap: p('M3.5 5h13M3.5 10h10.3a2.5 2.5 0 0 1 0 5H10M11.7 13.3 10 15l1.7 1.7M3.5 15h3'), filter: p('M3.5 5h13l-5 6v5l-3-1.5V11z'), sum: p('M14.5 6V4h-9l5 6-5 6h9v-2'),
  column: p('M3.5 16.5h13M6 13.5V9M10 13.5v-9M14 13.5V7'), bar: p('M3.5 3.5v13M6.5 6H11M6.5 10h9M6.5 14h6.5'), line: p('M3.5 16.5h13M4.5 12.5l3.6-4 3.3 2.5 4.6-6'), pie: p('M10 3.5a6.5 6.5 0 1 0 6.5 6.5H10z M13 3.6A6.5 6.5 0 0 1 16.4 7H13z'),
  less: p('M4.2 14.5h.1M8 8a2 2 0 0 1 4 0v4.5a2 2 0 0 1-4 0zM17 17h-4M14.6 15.4 13 17l1.6 1.6'), extra: p('M3 14.5h.1M5.5 8a1.8 1.8 0 0 1 3.6 0v4.5a1.8 1.8 0 0 1-3.6 0zM11.4 8a1.8 1.8 0 0 1 3.6 0v4.5a1.8 1.8 0 0 1-3.6 0zM13 17h4M15.4 15.4 17 17l-1.6 1.6'),
  percent: p('M15 5 5 15M6.3 8a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4zM13.7 15.4a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4z'), down: p('m6 8 4 4 4-4'), up: p('m6 12 4-4 4 4'), search: p('M9 14.4A5.4 5.4 0 1 0 9 3.6a5.4 5.4 0 0 0 0 10.8zM13.2 13.2l3.6 3.6'),
  back: p('m12 5-5 5 5 5'), left2: p('m12 5-5 5 5 5'), right2: p('m8 5 5 5-5 5'), pick: p('M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4M8 10h4M10 8v4'), scale: p('M3.5 5.5h13v9h-13zM7.8 5.5v9M12.2 5.5v9', '<path d="M8.6 6.3h2.8v7.4H8.6z" fill="currentColor" opacity=".35"/><path d="M13 6.3h2.7v7.4H13z" fill="currentColor" opacity=".8"/>'), date: p('M3.5 5h13v11.5h-13zM3.5 8.7h13M7 3.2v3M13 3.2v3'), twin: p('M7 7h9.5v9.5H7zM13 7V3.5H3.5V13H7'), icons: p('M4 13.5 7 7l3 6.5M13.5 5.5v9M11.5 12.5l2 2 2-2'), list: p('M7.5 5h9M7.5 10h9M7.5 15h9M3.7 5h.1M3.7 10h.1M3.7 15h.1'), box: p('M6 3.5h8A2.5 2.5 0 0 1 16.5 6v8a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 14V6A2.5 2.5 0 0 1 6 3.5zM6.8 10.3l2.3 2.3 4.3-4.8'),
  eye: p('M2.5 10S5.2 5 10 5s7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5zM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z'), eyeoff: p('M4.6 6.8A13 13 0 0 0 2.5 10s2.7 5 7.5 5c1.2 0 2.300-.3 3.200-.8M8 5.200A8 8 0 0 1 10 5c4.800 0 7.500 5 7.500 5a13 13 0 0 1-1.800 2.500M3.500 3.500l13 13'), table: p('M3.5 4h13v12h-13zM3.5 8h13M8 8v8M3.5 12h13', '<path d="M3.500 4h13v4h-13z" fill="currentColor" opacity=".3"/>'), pivot: p('M3.5 3.5h13v13h-13zM3.5 7.500h13M7.500 3.500v13M10.500 13h3v-3M12.200 11.300l1.300-1.300'), talk: p('M4 4h12v9H9.500L6 16v-3H4z'), guard: p('M10 3.200 4.500 5.300v4.200c0 3.500 2.300 6 5.500 7.300 3.200-1.300 5.500-3.800 5.500-7.300V5.300z'), print: p('M6 7.500v-4h8v4M6 14H3.500V7.500h13V14H14M6 11.500h8v5H6z'),
  area: p('M3.5 16.5h13M4 13l4-5 3.500 2.500L16 5', '<path d="M4 13l4-5 3.500 2.500L16 5v11H4z" fill="currentColor" opacity=".25"/>'), combo: p('M3.5 16.5h13M6 16.500V12M10 16.500v-6M14 16.500v-4M4.500 8l4-2.500 3 1.500L16 3.500'), scatter: p('M3.500 3.500v13h13', '<g fill="currentColor"><circle cx="7" cy="12.500" r="1.400"/><circle cx="9.500" cy="8.500" r="1.400"/><circle cx="13" cy="10.500" r="1.400"/><circle cx="14.500" cy="5.500" r="1.400"/></g>'), ring: p('M10 3.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM10 7.300a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400zM10 3.500v3.800M12.700 10h3.800'), histogram: p('M3.500 16.500h13M4.500 16.500v-3h3v3M7.500 13.500V7h2.700v9.500M10.200 7V4.500h2.700v12M12.900 11h2.700v5.500'),
  note: p('M4 4h12v8.5L12.5 16H4zM16 12.5h-3.5V16M7 7.5h6M7 10.5h3'), add: p('M10 4v12M4 10h12'), close: p('m5 5 10 10M15 5 5 15'), more: '<g fill="currentColor"><circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="15.5" cy="10" r="1.5"/></g>', check: p('m4.5 10.5 3.7 3.7 7.3-8'), freeze: p('M3.5 3.5h13v13h-13zM3.5 8h13M8 3.5v13'), drop: p('M3.5 5.5h13M8.4 5.3V3.5h3.2v1.8M5.2 5.8l.7 10.7h8.2l.7-10.7'),
};
const mark = (name) => { const s = document.createElement('span'); s.className = `icon als-icon als-i-${name}`; s.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${DRAWN[name]}</svg>`; return s; }; // only ever our own drawings

// ---- windows --------------------------------------------------------------------------------------------------------------------

let open = null;
/** Where small windows go. If the sheet is in a dialog they have to be in it too, or they would lie under it. */
const home = () => [...document.querySelectorAll('dialog[open]')].findLast((d) => d.querySelector('.als')) || document.body;
/** Something small next to a button or a point. It goes away when you click somewhere else, and `back` gets the focus. */
function popup(near, content, { up = false, right = false, back = null, focus = true, kind = '', shut } = {}) {
  closePopup();
  const r = near instanceof Element ? near.getBoundingClientRect() : { left: near.x, right: near.x + (near.w || 0), top: near.y, bottom: near.y + (near.h || 0) };
  const box = h('div', { class: `popup als-popup ${kind}` }, content), me = { box, back, near, shut };
  home().append(box);
  const w = box.offsetWidth, t = box.offsetHeight, over = up || (r.bottom + 6 + t > innerHeight - 8 && r.top - t - 6 > 8);
  if (Hand.on) Hand.sheet(box, () => closePopup());
  else Object.assign(box.style, { left: Math.max(8, Math.min(right ? r.right - w : r.left, innerWidth - w - 8)) + 'px', top: Math.max(8, Math.min(over ? r.top - t - 6 : r.bottom + 6, innerHeight - t - 8)) + 'px', transformOrigin: over ? '16px 100%' : '16px 0' });
  if (!still() && !Hand.on) box.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
  if (focus) (box.querySelector(Hand.on ? 'textarea' : '[autofocus]') || box.querySelector(Hand.on ? 'button:not(:disabled)' : 'input:not([type=color]), textarea, button:not(:disabled)'))?.focus({ preventScroll: true });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePopup(); } });
  if (near instanceof Element) near.setAttribute('aria-expanded', 'true');
  open = me;
  return box;
}
function closePopup(quiet) {
  if (!open) return;
  const { box, back, near, shut } = open;
  open = null;
  const had = box.contains(document.activeElement);
  box.remove();
  if (near instanceof Element) near.removeAttribute('aria-expanded');
  shut?.();
  if (!quiet && had) back?.focus({ preventScroll: true });
}
addEventListener('pointerdown', (e) => { if (open && !open.box.contains(e.target)) { const again = open.near instanceof Element && open.near.contains(e.target); closePopup(true); if (Hand.on && e.target.closest('.als-grid')) { const no = (x) => { x.stopPropagation(); x.preventDefault(); }; addEventListener('click', no, { capture: true, once: true }); setTimeout(() => removeEventListener('click', no, true), 400); }  if (again) e.target.closest('button')?.addEventListener('click', (x) => { x.stopImmediatePropagation(); }, { once: true, capture: true }); } }, true);

/** `entries` are [text, act, { on, keys, icon, off, danger }], a string for a small heading, or null for a gap. */
function menu(near, entries, more = {}) {
  const box = h('div', { class: 'menu als-menu', role: 'menu' });
  const pics = entries.some((e) => Array.isArray(e) && e[2]?.icon); // then the texts of all of them begin at the same place
  for (const e of entries) {
    if (e === undefined || e === false) continue;
    if (e === null) { if (box.lastElementChild && box.lastElementChild.tagName !== 'HR') box.append(h('hr')); continue; }
    if (typeof e === 'string') { box.append(h('p', {}, e)); continue; }
    if (e instanceof Element) { box.append(e); continue; }
    const [text, act, o = {}] = e;
    box.append(h('button', { role: o.on === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': o.on === undefined ? null : String(!!o.on), disabled: o.off, class: o.on ? 'on' : null, onclick: () => { closePopup(); act(); } }, o.icon ? mark(o.icon) : pics && h('span', { class: 'icon als-icon als-none' }), h('span', {}, text), o.keys && h('kbd', {}, o.keys)));
  }
  box.addEventListener('keydown', (e) => {
    const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); e.stopPropagation(); all[(to + all.length) % all.length]?.focus(); } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { const f = [...all.slice(i + 1), ...all].find((b) => b.textContent.toLowerCase().startsWith(e.key.toLowerCase())); f?.focus(); e.stopPropagation(); }
  });
  return popup(near, box, more);
}
function dialog(title, content, buttons, back) {
  const box = h('dialog', { class: 'box als-box', 'aria-label': title }, h('h2', {}, title), content);
  if (buttons) box.append(h('div', { class: 'actions end' }, buttons));
  document.body.append(box);
  box.addEventListener('close', () => { box.remove(); back?.focus({ preventScroll: true }); });
  box.addEventListener('keydown', (e) => e.stopPropagation());
  box.addEventListener('pointerdown', (e) => { const r = box.getBoundingClientRect(); if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close(); });
  box.showModal();
  return box;
}
function toast(text, button, act) {
  const at = home(), toasts = at.querySelector(':scope > .als-toasts') || at.appendChild(h('div', { class: 'als-toasts', role: 'status' }));
  let gone = false;
  const end = () => { if (gone) return; gone = true; if (still()) t.remove(); else t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 140 }).onfinish = () => t.remove(); };
  const t = h('div', { class: 'toast' }, h('span', {}, text), button && h('button', { onclick: () => { end(); act(); } }, button));
  toasts.replaceChildren(t);
  if (!still()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
  setTimeout(end, button ? 7000 : 4200);
}

// ---- colours -----------------------------------------------------------------------------------------------------------------------

function toHsl(x) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo; if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)), k = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4; return [k * 60, s, l]; }
function fromHsl(a, s, l) { const c = (1 - Math.abs(2 * l - 1)) * s, f = (n) => { const k = (n + a / 60) % 6; return Math.round((l + c * (Math.max(0, Math.min(1, Math.abs(k - 3) - 1)) - 0.5)) * 255); }; return '#' + [0, 4, 2].map((n) => Math.max(0, Math.min(255, f(n))).toString(16).padStart(2, '0')).join(''); }
const turned = new Map();
/** A colour somebody chose on white paper, the way it looks on a dark one. Light becomes dark and the hue stays. */
function dark(x, area) {
  const key = area ? x + '+' : x; let y = turned.get(key);
  if (y === undefined) { const [a, s, l] = toHsl(x), k = 0.925 - l * 0.835; turned.set(key, (y = fromHsl(a, s * (l > 0.75 ? 0.62 : area && s > 0.25 && k > 0.56 ? 0.6 : 0.85), area && s > 0.25 ? Math.min(k, 0.56) : k))); } // a whole area of a bright colour would glare
  return y;
}
const PALETTE = [
  ['#000000', '#434343', '#737373', '#a6a6a6', '#cccccc', '#e2e2e2', '#f3f3f3', '#ffffff'],
  ['#b3261e', '#b06000', '#8a6d00', '#11604f', '#0f6b8a', '#2456a6', '#5b3fa0', '#9c2f6f'],
  ['#e5746a', '#eba45c', '#e3c34a', '#63b39d', '#66b4cc', '#7ba3e0', '#a48be0', '#d97fb2'],
  ['#fbdcd8', '#fde8cf', '#fdf3c4', '#d5ede6', '#d6edf4', '#dbe7fa', '#e6dffa', '#f8dcec'],
];
/** A small box with colours to choose from. `pick(null)` means none. */
function colours(now, none, pick) {
  const own = h('input', { type: 'color', value: now || '#11604f', 'aria-label': 'Another color' });
  own.addEventListener('change', () => { closePopup(); pick(own.value.toLowerCase()); });
  const box = h('div', { class: 'als-colours' }, h('button', { class: 'quiet als-none', onclick: () => { closePopup(); pick(null); } }, none), PALETTE.map((l) => h('div', {}, l.map((c) => { const b = h('button', { class: 'als-colour', 'aria-label': c, title: c, 'aria-pressed': String(c === now), onclick: () => { closePopup(); pick(c); } }); b.style.background = document.documentElement.classList.contains('als-dark') ? dark(c) : c; return b; }))), h('label', { class: 'quiet' }, own, 'Another color'));
  box.addEventListener('keydown', (e) => { const all = [...box.querySelectorAll('.als-colour')], i = all.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + 8, ArrowUp: i - 8 }[e.key]; if (i >= 0 && to !== undefined) { e.preventDefault(); all[to]?.focus(); } });
  return box;
}

Sheets.ui = { mark, popup, closePopup, menu, dialog, toast, dark, colours, still, EASE, isOpen: () => !!open };
})();
