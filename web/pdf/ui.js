// Icons, menus, small windows and messages. `h` is from ../art.js.
'use strict';

(() => {
const EASE = 'cubic-bezier(.2,.8,.2,1)', still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const MAC = /Mac|iP/.test(navigator.platform), K = (s) => (MAC ? s.replace('Ctrl+', '⌘').replace('Alt+', '⌥').replace('Shift+', '⇧') : s);

const p = (d, more = '') => `<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>${more}`;
const dots = (...l) => `<g fill="currentColor">${l.map(([x, y, r = 1.3]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`;
const DRAWN = {
  undo: p('M7.5 4 4 7.5 7.500 11M4.300 7.500h7.200a4.200 4.200 0 0 1 0 8.400H8'), redo: p('M12.500 4 16 7.500 12.500 11M15.700 7.500H8.500a4.200 4.200 0 0 0 0 8.400H12'),
  panel: p('M3 4h14v12H3zM7.800 4v12'), zoomin: p('M10 4.500v11M4.500 10h11'), zoomout: p('M4.500 10h11'), search: p('M9 14.400A5.400 5.400 0 1 0 9 3.600a5.400 5.400 0 0 0 0 10.800zM13 13l3.700 3.700'),
  select: p('m5 3 10.500 7-4.700 1-2.300 4.300z'), highlight: p('m6.500 11 6-7 3 2.700-6 7H6.500zM6.500 13.700 5 15.500M3.500 17.300h13'), underline: p('M6 3.500v5.300a4 4 0 0 0 8 0V3.500M4.500 16.500h11'), strike: p('M13.800 6.300C13.300 4.700 11.900 3.800 10 3.800c-2.200 0-3.800 1.100-3.800 2.900 0 1.300.8 2.200 2.500 2.800M3.500 10.300h13M6 13.300c.5 1.800 2 2.900 4.100 2.900 2.300 0 4-1.200 4-3 0-.5-.1-1-.4-1.400'),
  note: p('M3.500 4h13v9.500H9l-3.300 3v-3H3.500zM7 7.500h6M7 10.200h4'), text: p('M4.500 5.800V4h11v1.800M10 4v12M7.800 16h4.400'), draw: p('M3 14.500c2.500-6 5-9.500 6.500-8.500s-3 6.500-1.500 7.500 3.500-4 5-3.500-.5 3 .5 3.500 2-.5 3.500-2'), box: p('M3.500 5h13v10h-13z'), oval: p('M10 15.500c3.900 0 7-2.500 7-5.500s-3.100-5.500-7-5.500S3 7 3 10s3.100 5.500 7 5.500z'), line: p('M4 16 16 4'), arrow: p('M4 16 15.500 4.500M8.500 4.500h7v7'),
  tick: p('m4.500 10.500 3.700 3.700 7.300-8'), cross: p('m5.500 5.500 9 9M14.500 5.500l-9 9'), dot: dots([10, 10, 4]), picture: p('M3 4h14v12H3zM3.500 14l4-4.500 3 3L13 10l3.500 4', dots([12.800, 7.300, 1.2])), black: p('M3 4.500h14M3 15.500h14', '<rect x="3" y="7.500" width="10" height="5" rx=".8" fill="currentColor"/>'), crop: p('M6 2.500V14h11.500M2.500 6H14v11.500'),
  add: p('M10 4v12M4 10h12'), close: p('m5 5 10 10M15 5 5 15'), more: dots([4.500, 10, 1.5], [10, 10, 1.5], [15.500, 10, 1.5]), down: p('m6 8 4 4 4-4'), back: p('m12 5-5 5 5 5'), next: p('m8 5 5 5-5 5'), up: p('m5 12 5-5 5 5'), below: p('m5 8 5 5 5-5'), check: p('m4.500 10.500 3.700 3.700 7.300-8'),
  drop: p('M3.500 5.500h13M8.400 5.300V3.500h3.200v1.800M5.200 5.800l.7 10.700h8.200l.7-10.700'), take: p('M10 3v9M6.500 8.800 10 12.300l3.500-3.500M3.500 13v3.500h13V13'), print: p('M6 7V3.500h8V7M6 14H3.500V7h13v7H14M6 11.500h8v5H6z'), turn: p('M15.800 9.500A6 6 0 1 1 13.700 5.300M14.500 2.500v3.300h-3.300'), left: p('M4.200 9.500A6 6 0 1 0 6.300 5.300M5.500 2.500v3.300h3.300'), copy: p('M7 7h9.500v9.500H7zM13 7V3.500H3.500V13H7'), link: p('M8.500 11.500l3-3M9.500 6l1.700-1.700a3.200 3.200 0 0 1 4.500 4.500L14 10.500M10.500 14l-1.700 1.700a3.200 3.200 0 0 1-4.500-4.500L6 9.500'),
  lock: p('M4.500 9h11v7.500h-11zM7 9V6.300a3 3 0 0 1 6 0V9M10 12v1.800'), pages: p('M3 3h5.600v6H3zM11.400 3H17v6h-5.600zM3 11.400h5.600v5.600H3zM11.400 11.400H17V17h-5.600z'), list: p('M7 5h10M7 10h10M7 15h7', dots([3.600, 5, 1.1], [3.600, 10, 1.1], [3.600, 15, 1.1])), moon: p('M16 11.800A6.500 6.500 0 0 1 8.200 4a6.500 6.500 0 1 0 7.800 7.800z'), eye: p('M2.500 10S5.200 5 10 5s7.500 5 7.500 5-2.700 5-7.500 5-7.500-5-7.500-5zM10 12.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400z'), small: p('M4 8h4V4M16 8h-4V4M4 12h4v4M16 12h-4v4'), page: p('M5 2.800h6.500L15 6.300v10.900H5zM11.500 2.800v3.500H15'), clip: p('m14.500 9-5 5a2.800 2.800 0 0 1-4-4l6-6a1.900 1.900 0 0 1 2.700 2.700l-5.700 5.700'), number: p('M5 2.800h10v14.400H5zM9 13.800l1.200-.8v2.600'), send: p('M4 10h11M10.500 5.500 15 10l-4.500 4.500'),
};
/** Only ever our own drawings. */
const mark = (name) => h('span', { class: `icon alpdf-i-${name}`, html: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${DRAWN[name]}</svg>` });

let open = null;
/** Where small windows go. What isn't in the topmost dialog would lie under it. */
const home = () => [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
/** Something small next to a button. It goes away when you click somewhere else, and the button gets the focus back. */
function popup(near, content, { right = false, back = near, kind = '' } = {}) {
  closePopup(true);
  const r = near.getBoundingClientRect(), box = h('div', { class: `popup alpdf-popup ${kind}` }, content);
  home().append(box);
  near.setAttribute('aria-expanded', 'true');
  open = { box, back, near };
  if (Hand.on) Hand.sheet(box, () => { if (open?.box === box) closePopup(); });
  const w = box.offsetWidth, t = box.offsetHeight, over = r.bottom + 6 + t > innerHeight - 8 && r.top - t - 6 > 8;
  Object.assign(box.style, { left: `${Math.max(8, Math.min(right ? r.right - w : r.left, innerWidth - w - 8))}px`, top: `${Math.max(8, Math.min(over ? r.top - t - 6 : r.bottom + 6, innerHeight - t - 8))}px`, transformOrigin: `${right ? 'calc(100% - 16px)' : '16px'} ${over ? '100%' : '0'}` });
  if (!still() && !Hand.on) box.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
  (box.querySelector('[aria-checked=true]') || box.querySelector(Hand.on ? 'button:not(:disabled)' : 'button:not(:disabled), input, textarea'))?.focus({ preventScroll: true });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); e.stopPropagation(); closePopup(); } });
  return box;
}
function closePopup(quiet) {
  if (!open) return;
  const { box, back, near } = open, had = box.contains(document.activeElement);
  open = null; box.remove(); near.removeAttribute('aria-expanded');
  if (!quiet && had) back?.focus({ preventScroll: true });
}
addEventListener('pointerdown', (e) => { if (!open || open.box.contains(e.target)) return; const again = open.near.contains(e.target); closePopup(true); if (Hand.on && e.target.closest('.alpdf-view')) { e.stopPropagation(); e.preventDefault(); return; } if (again) e.target.closest('button')?.addEventListener('click', (x) => x.stopImmediatePropagation(), { once: true, capture: true }); }, true);

/** `entries` are [text, act, { on, keys, icon, off, about }], a text for a small heading, or null for a gap. */
function menu(near, entries, more = {}) {
  const box = h('div', { class: 'menu alpdf-menu', role: 'menu' });
  for (const e of entries) {
    if (e === undefined || e === false) continue;
    if (e === null) { if (box.lastElementChild && box.lastElementChild.tagName !== 'HR') box.append(h('hr')); continue; }
    if (typeof e === 'string') { box.append(h('p', {}, e)); continue; }
    const [text, act, o = {}] = e; if (Hand.on && o.off) continue;
    box.append(h('button', { type: 'button', role: o.on === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': o.on === undefined ? null : String(!!o.on), disabled: o.off, class: o.on ? 'on' : null, onclick: () => { closePopup(); act(); } }, o.icon && mark(o.icon), h('span', {}, text, o.about && h('small', {}, o.about)), o.keys && h('kbd', {}, K(o.keys))));
  }
  if (box.lastElementChild?.tagName === 'HR') box.lastElementChild.remove();
  box.addEventListener('keydown', (e) => {
    const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); e.stopPropagation(); all[(to + all.length) % all.length]?.focus(); } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey) { [...all.slice(i + 1), ...all].find((b) => b.textContent.toLowerCase().startsWith(e.key.toLowerCase()))?.focus(); e.stopPropagation(); }
  });
  return popup(near, box, more);
}
/** A window with a question. `buttons` stand at its end. */
function dialog(title, content, buttons, { kind = '', back = document.activeElement } = {}) {
  const box = h('dialog', { class: `box alpdf-box ${kind}`, 'aria-label': title }, h('h2', {}, title), content, buttons && h('div', { class: 'actions end' }, buttons));
  document.body.append(box);
  box.addEventListener('close', () => { box.remove(); if (back?.isConnected) back.focus({ preventScroll: true }); });
  box.addEventListener('keydown', (e) => e.stopPropagation());
  box.addEventListener('pointerdown', (e) => { const r = box.getBoundingClientRect(); if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close(); });
  box.showModal();
  return box;
}
function toast(text, button, act) {
  const at = home(), all = at.querySelector(':scope > .alpdf-toasts') || at.appendChild(h('div', { class: 'alpdf-toasts', role: 'status' }));
  let gone = false;
  const end = () => { if (gone) return; gone = true; if (still()) t.remove(); else t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 140 }).onfinish = () => t.remove(); };
  const t = h('div', { class: 'toast' }, h('span', {}, text), button && h('button', { type: 'button', onclick: () => { end(); act(); } }, button));
  all.replaceChildren(t);
  if (!still()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
  setTimeout(end, button ? 7000 : 4200); if (Hand.on && !button) setTimeout(() => addEventListener('pointerdown', end, { once: true, capture: true }));
}

// ---- small parts that come up again and again ---------------------------------------------------------------------------------------

const button = (text, act, cls = 'quiet', more = {}) => h('button', { type: 'button', class: cls, onclick: act, ...more }, text);
const tool = (icon, name, act, more = {}, label = Hand.on ? name.replace(/ \([^)]+\)$/, '') : name) => h('button', { type: 'button', class: 'alpdf-tool', 'aria-label': label, title: label, onclick: act, ...more }, mark(icon));
/** A text box that is as high as its text. With `single` there are no lines in it. */
function area(value, oninput, { single = false, cls = '', ...props } = {}) {
  const t = h('textarea', { rows: '1', class: `alpdf-area ${cls}`, spellcheck: 'true', autocomplete: 'off', ...props });
  t.value = value || '';
  const tall = () => { t.style.height = '0'; t.style.height = `${t.scrollHeight}px`; };
  t.tall = tall;
  t.addEventListener('input', () => { if (single && /\n/.test(t.value)) { const at = t.selectionStart; t.value = t.value.replace(/\s*\n\s*/g, ' '); t.setSelectionRange(at, at); } tall(); oninput(t.value); });
  if (single) t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) e.preventDefault(); });
  return t;
}
function toggle(text, on, act, more = {}) { const i = h('input', { type: 'checkbox', role: 'switch', ...more }); i.checked = !!on; i.addEventListener('change', () => act(i.checked)); return h('label', { class: 'alpdf-switch' }, i, h('i'), h('span', {}, text)); }
function select(options, value, act, more = {}) { const s = h('select', { class: 'alpdf-select', ...more }, options.map(([v, t]) => h('option', { value: v }, t))); s.value = value ?? ''; s.addEventListener('change', () => act(s.value)); return s; }
/** Lets something be saved as a file. */
function give(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[\\/:*?"<>|]/g, ' ') }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

/** The mark of this program: a page with one line highlighted. */
Pdf.icon = `<svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true" style="color: light-dark(#a83228, #f79a8f)"><g fill="currentColor"><path d="M6.5 4.5H16.5L21.5 9.5V23.5H6.5z" opacity=".26"/><path d="M6.5 4.5H16.5L21.5 9.5V23.5H6.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 13h8v5.5h-8z" opacity=".75"/><circle cx="6.5" cy="4.5" r="2.6"/><circle cx="21.5" cy="9.5" r="2.6"/><circle cx="21.5" cy="23.5" r="2.6"/><circle cx="6.5" cy="23.5" r="2.6"/></g></svg>`;
Pdf.ui = { K, MAC, EASE, still, mark, popup, closePopup, menu, dialog, toast, button, tool, area, toggle, select, give, isOpen: () => !!open };
})();
