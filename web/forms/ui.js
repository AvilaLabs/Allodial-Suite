// Icons, menus, small windows and messages. `h` is from ../art.js.
'use strict';

(() => {
const EASE = 'cubic-bezier(.2,.8,.2,1)', still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A finger instead of a mouse. Then things are larger, nothing speaks of keys, and the keyboard only comes when somebody wants to write. */
const touch = () => matchMedia('(pointer: coarse)').matches;
const MAC = /Mac|iP/.test(navigator.platform), K = (s) => (touch() ? s.replace(/ \((Ctrl|Alt)\+.*\)$/, '') : MAC ? s.replace('Ctrl+', '⌘').replace('Alt+', '⌥').replace('Shift+', '⇧') : s);

const p = (d, more = '') => `<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>${more}`;
const dots = (...l) => `<g fill="currentColor">${l.map(([x, y, r = 1.3]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`;
const DRAWN = {
  undo: p('M7.5 4 4 7.5 7.500 11M4.300 7.500h7.200a4.200 4.200 0 0 1 0 8.400H8'), redo: p('M12.500 4 16 7.500 12.500 11M15.700 7.500H8.500a4.200 4.200 0 0 0 0 8.400H12'),
  short: p('M3.500 8h13M3.500 12h7'), long: p('M3.500 5h13M3.500 8.400h13M3.500 11.800h13M3.500 15.200h7'), email: p('M3 5h14v10H3zM3.300 5.500 10 11l6.700-5.500'), number: p('M8 3.500 6.500 16.500M13.500 3.500 12 16.500M4 7.500h12.500M3.500 12.500H16'),
  choice: p('M10 16.500a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13z', dots([10, 10, 2.8])), choices: p('M4 4h12v12H4zM7 10.200l2.200 2.200 4-4.600'), dropdown: p('M3 5.500h14v9H3zM11.500 9l1.800 2 1.800-2'),
  scale: p('M3 10h14', dots([3.500, 10, 1.6], [10, 10, 2.6], [16.500, 10, 1.6])), rating: p('m10 3 2.100 4.500 4.900.600-3.600 3.400.900 4.900L10 14l-4.300 2.400.9-4.900L3 8.100l4.900-.600z'), grid: p('M3.500 3.500h13v13h-13zM3.500 7.800h13M3.500 12.100h13M7.800 3.500v13M12.100 3.500v13'),
  date: p('M3.500 5h13v11.500h-13zM3.500 8.700h13M7 3.200v3M13 3.200v3'), time: p('M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 6v4.200l2.800 1.700'), text: p('M4 6V4h12v2M10 4v12M7.800 16h4.400'), section: p('M3.500 3.500h13v4h-13zM3.500 12.500h13v4h-13zM8.500 10h3'), picture: p('M3 4h14v12H3zM3.500 14l4-4.500 3 3L13 10l3.500 4', dots([12.800, 7.300, 1.2])),
  add: p('M10 4v12M4 10h12'), close: p('m5 5 10 10M15 5 5 15'), more: dots([4.500, 10, 1.5], [10, 10, 1.5], [15.500, 10, 1.5]), grip: dots([7.500, 5], [12.500, 5], [7.500, 10], [12.500, 10], [7.500, 15], [12.500, 15]), down: p('m6 8 4 4 4-4'), back: p('m12 5-5 5 5 5'), next: p('m8 5 5 5-5 5'), check: p('m4.500 10.500 3.700 3.700 7.300-8'),
  twin: p('M7 7h9.500v9.500H7zM13 7V3.500H3.500V13H7'), drop: p('M3.500 5.500h13M8.400 5.300V3.500h3.200v1.800M5.200 5.800l.7 10.700h8.200l.7-10.700'), eye: p('M2.500 10S5.200 5 10 5s7.500 5 7.500 5-2.700 5-7.500 5-7.500-5-7.500-5zM10 12.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400z'), sliders: p('M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4'), up: p('M10 16V4.500M5.500 9 10 4.500 14.500 9'), below: p('M10 4v11.500M5.500 11l4.500 4.500 4.500-4.500'),
  screen: p('M3 4h14v9.500H3zM7 16.500h6'), page: p('M5 2.800h6.500L15 6.300v10.900H5zM11.500 2.800v3.500H15M7.500 10h5M7.500 13h5'), take: p('M10 3v9M6.500 8.800 10 12.300l3.500-3.500M3.500 13v3.500h13V13'), out: p('M10 12.300V3.300M6.500 6.800 10 3.300l3.500 3.500M3.500 13v3.500h13V13'), way: p('M4 4v5a3 3 0 0 0 3 3h9M13 9l3 3-3 3'), table: p('M3 4h14v12H3zM3 8h14M3 12h14M8 4v12'),
};
/** Only ever our own drawings. */
const mark = (name) => h('span', { class: `icon alf-i-${name}`, html: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${DRAWN[name]}</svg>` });

let open = null;
/** Where small windows go. What isn't in the topmost dialog would lie under it. */
const home = () => [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
/** Something small next to a button. It goes away when you click somewhere else, and the button gets the focus back. */
function popup(near, content, { right = false, back = near, kind = '' } = {}) {
  closePopup(true);
  const r = near.getBoundingClientRect(), box = h('div', { class: `popup alf-popup ${kind}` }, content);
  home().append(box);
  const w = box.offsetWidth, t = box.offsetHeight, over = r.bottom + 6 + t > innerHeight - 8 && r.top - t - 6 > 8;
  Object.assign(box.style, { left: `${Math.max(8, Math.min(right ? r.right - w : r.left, innerWidth - w - 8))}px`, top: `${Math.max(8, Math.min(over ? r.top - t - 6 : r.bottom + 6, innerHeight - t - 8))}px`, transformOrigin: `${right ? 'calc(100% - 16px)' : '16px'} ${over ? '100%' : '0'}` });
  if (!still()) box.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
  (box.querySelector('[aria-checked=true]') || box.querySelector('button:not(:disabled), input, textarea'))?.focus({ preventScroll: true });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); e.stopPropagation(); closePopup(); } });
  near.setAttribute('aria-expanded', 'true');
  open = { box, back, near };
  return box;
}
function closePopup(quiet) {
  if (!open) return;
  const { box, back, near } = open, had = box.contains(document.activeElement);
  open = null; box.remove(); near.removeAttribute('aria-expanded');
  if (!quiet && had) back?.focus({ preventScroll: true });
}
addEventListener('pointerdown', (e) => { if (!open || open.box.contains(e.target)) return; const again = open.near.contains(e.target); closePopup(true); if (e.pointerType === 'touch') eat(); else if (again) e.target.closest('button')?.addEventListener('click', (x) => x.stopImmediatePropagation(), { once: true, capture: true }); }, true);

/** A finger that touches beside a menu only closes it, and doesn't also press what is there. */
function eat() {
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, end = () => { removeEventListener('click', stop, true); removeEventListener('pointerdown', end, true); };
  addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => addEventListener('pointerdown', end, { capture: true, once: true }));
}

/** `entries` are [text, act, { on, keys, icon, off, about }], a text for a small heading, or null for a gap. */
function menu(near, entries, more = {}) {
  const box = h('div', { class: 'menu alf-menu', role: 'menu' });
  for (const e of entries) {
    if (e === undefined || e === false) continue;
    if (e === null) { if (box.lastElementChild && box.lastElementChild.tagName !== 'HR') box.append(h('hr')); continue; }
    if (typeof e === 'string') { box.append(h('p', {}, e)); continue; }
    const [text, act, o = {}] = e;
    box.append(h('button', { type: 'button', role: o.on === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': o.on === undefined ? null : String(!!o.on), disabled: o.off, class: o.on ? 'on' : null, onclick: () => { closePopup(); act(); } }, o.icon && mark(o.icon), h('span', {}, text, o.about && h('small', {}, o.about)), o.keys && (o.keys[0] === '.' || !touch()) && h('kbd', {}, K(o.keys))));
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
  const box = h('dialog', { class: `box alf-box ${kind}`, 'aria-label': title }, h('h2', {}, title), content, buttons && h('div', { class: 'actions end' }, buttons));
  document.body.append(box);
  box.addEventListener('close', () => { box.remove(); if (back?.isConnected) back.focus({ preventScroll: true }); });
  box.addEventListener('keydown', (e) => e.stopPropagation());
  box.addEventListener('pointerdown', (e) => { const r = box.getBoundingClientRect(); if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close(); });
  box.showModal();
  return box;
}
function toast(text, button, act) {
  const at = home(), all = at.querySelector(':scope > .alf-toasts') || at.appendChild(h('div', { class: 'alf-toasts', role: 'status' }));
  let gone = false;
  const end = () => { if (gone) return; gone = true; if (still()) t.remove(); else t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 140 }).onfinish = () => t.remove(); };
  const t = h('div', { class: 'toast' }, h('span', {}, text), button && h('button', { type: 'button', onclick: () => { end(); act(); } }, button));
  all.replaceChildren(t);
  if (!still()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
  setTimeout(end, button ? 7000 : 4200);
}

// ---- small parts that come up again and again ---------------------------------------------------------------------------------------

const button = (text, act, cls = 'quiet', more = {}) => h('button', { type: 'button', class: cls, onclick: act, ...more }, text);
const tool = (icon, label, act, more = {}) => h('button', { type: 'button', class: 'alf-tool', 'aria-label': label, title: label, onclick: act, ...more }, mark(icon));
/** A text box that is as high as its text. With `single` there are no lines in it. */
function area(value, oninput, { single = false, cls = '', ...props } = {}) {
  const t = h('textarea', { rows: '1', class: `alf-area ${cls}`, spellcheck: 'true', autocomplete: 'off', ...props });
  t.value = value || '';
  const tall = () => { t.style.height = '0'; t.style.height = `${t.scrollHeight}px`; };
  t.tall = tall;
  t.addEventListener('input', () => { if (single && /\n/.test(t.value)) { const at = t.selectionStart; t.value = t.value.replace(/\s*\n\s*/g, ' '); t.setSelectionRange(at, at); } tall(); oninput(t.value); });
  if (single) t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) e.preventDefault(); });
  return t;
}
function toggle(text, on, act, more = {}) { const i = h('input', { type: 'checkbox', role: 'switch', ...more }); i.checked = !!on; i.addEventListener('change', () => act(i.checked)); return h('label', { class: 'alf-switch' }, i, h('i'), h('span', {}, text)); }
function select(options, value, act, more = {}) { const s = h('select', { class: 'alf-select', ...more }, options.map(([v, t]) => h('option', { value: v }, t))); s.value = value ?? ''; s.addEventListener('change', () => act(s.value)); return s; }
/** A few words of which one is chosen. */
function chips(label, l, now, act) {
  const box = h('div', { class: 'alf-chips', role: 'radiogroup', 'aria-label': label });
  for (const [k, t] of l) box.append(h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === now), tabindex: k === now ? '0' : '-1', 'data-k': `chip:${k}`, onclick: () => act(k) }, t));
  box.addEventListener('keydown', (e) => { const i = l.findIndex(([k]) => k === now), to = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key]; if (to === undefined) return; e.preventDefault(); e.stopPropagation(); act(l[(to + l.length) % l.length][0], true); });
  return box;
}
/** Lets something be saved as a file. */
function give(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[\\/:*?"<>|]/g, ' ') }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

/** Things that change their place slide there. Call it before the change, and what it gives after it. */
function sliding(box, items = () => [...box.children]) {
  if (still()) return () => {};
  const was = new Map(items().map((e) => [e, e.getBoundingClientRect().top])), top = box.getBoundingClientRect().top;
  return (instead) => { const now = box.getBoundingClientRect().top - top; for (const e of items()) { const t = was.get(e); if (t === undefined) { if (e !== instead) e.animate([{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: EASE }); continue; } const d = t + now - e.getBoundingClientRect().top; if (Math.abs(d) > 1 && Math.abs(d) < 3000) e.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 200, easing: EASE }); } };
}
Forms.ui = { K, MAC, touch, EASE, still, mark, popup, closePopup, menu, dialog, toast, button, tool, area, toggle, select, chips, give, sliding, isOpen: () => !!open };
})();
