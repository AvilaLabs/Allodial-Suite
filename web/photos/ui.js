// Icons, small windows, menus and messages of Photos.
'use strict';

(() => {
const P = globalThis.Photos;
const EASE = 'cubic-bezier(.2,.8,.2,1)', still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Whether fingers are what this is mostly used with. Then nothing is said about keys and dragging. */
const finger = () => matchMedia('(pointer: coarse)').matches;

const p = (d, more = '') => `<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>${more}`, STAR = 'm10 3.2 2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z';
const DRAWN = {
  photos: p('M3 4.5h14v11H3zM3.3 13.5l4-4 3 3 2.2-2.2 4.2 4', '<circle cx="12.7" cy="7.6" r="1.2" fill="currentColor"/>'), star: p(STAR), starred: `<path fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="${STAR}"/>`,
  video: p('M3 5h9.5v10H3zM12.5 8.700l4.500-2.700v8l-4.500-2.700'), archive: p('M3 4h14v3.500H3zM4.200 7.500V16h11.600V7.500M8 10.500h4'), album: p('M5.500 3h9M4.200 5.500h11.600M3 8h14v9H3z'), albums: p('M3 6.500h10.500V17H3zM6 3.500h11V14'),
  scrub: p('m6.500 7.500 3.500-3.500 3.500 3.500M6.500 12.500l3.500 3.500 3.500-3.500'), add: p('M10 4v12M4 10h12'), more: '<g fill="currentColor"><circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="15.5" cy="10" r="1.5"/></g>', close: p('m5 5 10 10M15 5 5 15'), back: p('M12 4.500 6.500 10l5.500 5.500'), next: p('M8 4.500 13.500 10 8 15.500'),
  search: p('m13.200 13.200 3.600 3.600', '<circle cx="9" cy="9" r="5.4" fill="none" stroke="currentColor" stroke-width="1.6"/>'), check: p('m4.500 10.500 3.500 3.500 7.500-8'), down: p('m6 8 4 4 4-4'), bin: p('M3.500 5.500h13M8 5.300V3.500h4v1.800M5.200 5.800l.7 10.700h8.200l.7-10.700M8.400 8.800v4.600M11.600 8.800v4.600'),
  plus: p('M5 10h10M10 5v10'), minus: p('M5 10h10'), info: p('M10 9v5', '<circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="6.4" r="1" fill="currentColor"/>'), edit: p('m4 16 .8-3.500L13.500 3.800l2.700 2.700L7.500 15.200zM11.700 5.600l2.700 2.700'),
  play: '<path fill="currentColor" d="M6.500 4.200v11.600l9-5.800z"/>', pause: '<path fill="currentColor" d="M5.500 4.500h3v11h-3zM11.500 4.500h3v11h-3z"/>', turn: p('M15.800 8.500A6.200 6.200 0 1 0 16 12M16.200 4.500v4.200H12'), flip: p('M10 3v14M7.500 6 3 14.500h4.500zM12.500 6l4.500 8.500h-4.500z'), crop: p('M5.500 2.500v12h12M2.500 5.500h12v12'),
  light: p('M10 3v1.500M10 15.500V17M3 10h1.500M15.500 10H17M5 5l1 1M14 14l1 1M15 5l-1 1M6 14l-1 1', '<circle cx="10" cy="10" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/>'), looks: p('M3.500 12.500a4 4 0 1 0 8 0 4 4 0 0 0-8 0zM8.500 12.500a4 4 0 1 0 8 0 4 4 0 0 0-8 0zM6 7.500a4 4 0 1 0 8 0 4 4 0 0 0-8 0z'),
  save: p('M10 3.500v9M6.200 9l3.800 3.800L13.800 9M4 16.500h12'), share: p('M10 12V3.500M6.500 6.500 10 3l3.500 3.500M5.500 9.500H4V17h12V9.500h-1.500'), undo: p('M7 4.500 3.500 8 7 11.500M3.800 8h7.700a4.200 4.200 0 0 1 0 8.400H8'), redo: p('M13 4.500 16.500 8 13 11.500M16.200 8H8.500a4.200 4.200 0 0 0 0 8.400H12'), place: p('M10 17s5.500-4.700 5.500-9a5.500 5.500 0 0 0-11 0c0 4.300 5.500 9 5.500 9z', '<circle cx="10" cy="8" r="1.700" fill="currentColor"/>'),
  sound0: p('M3.500 8v4h2.700l3.800 3V5L6.200 8zM13 8l4 4M17 8l-4 4'), sound1: p('M3.500 8v4h2.700l3.800 3V5L6.200 8zM12.800 8a3 3 0 0 1 0 4'), sound2: p('M3.500 8v4h2.700l3.800 3V5L6.200 8zM12.800 8a3 3 0 0 1 0 4M15 5.800a6 6 0 0 1 0 8.400'), tune: p('M3 6h7M14 6h3M3 14h3M10 14h7', '<circle cx="12" cy="6" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="14" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
  camera: p('M3 6h3l1.300-2h5.400L14 6h3v10H3z', '<circle cx="10" cy="10.700" r="2.800" fill="none" stroke="currentColor" stroke-width="1.600"/>'), date: p('M3.500 5h13v11.500h-13zM3.500 8.500h13M7 3v3.200M13 3v3.200'), file: p('M5 3h6.500L15 6.500V17H5zM11.300 3.200v3.500h3.500'), text: p('M4 5.500h12M4 10h12M4 14.500h7'), folder: p('M2.800 5.200v9.600c0 .7.5 1.200 1.200 1.200h12c.7 0 1.200-.5 1.200-1.200V7.400c0-.7-.5-1.200-1.200-1.200H9.800L8 4H4c-.7 0-1.200.5-1.200 1.200z'), broken: p('M3 4.500h14v11H3zM8.500 4.500l2 4-2.500 2.500 2.500 4.500'),
};
const mark = (name) => h('span', { class: 'alp-i', 'aria-hidden': 'true', html: `<svg viewBox="0 0 20 20" width="20" height="20">${DRAWN[name] || ''}</svg>` });
const round = (name, said, act, more = {}, title = finger() ? said.replace(/ \([^)]*\)$/, '') : said) => h('button', { type: 'button', class: 'round', 'aria-label': title, title, onclick: act, ...more }, mark(name));
const button = (text, act, kind = 'quiet', name) => h('button', { type: 'button', class: kind + (name ? ' alp-with' : ''), onclick: act }, name && mark(name), text);

// ---- windows ----------------------------------------------------------------------------------------------------------------

let open = null;
/** Where small windows go. If Photos is in a dialog they have to be in it too, or they would lie under it. */
const home = () => [...document.querySelectorAll('dialog[open]')].findLast((d) => d.querySelector('.alp')) || document.body;
function popup(near, content, { right = false, back = near instanceof Element ? near : null, kind = '' } = {}) {
  closePopup();
  const r = near instanceof Element ? near.getBoundingClientRect() : { left: near.x, right: near.x, top: near.y, bottom: near.y }, dark = near instanceof Element && near.closest('.alp-view');
  const box = h('div', { class: `popup alp-popup ${kind} ${dark ? 'dark' : ''}` }, content);
  (document.fullscreenElement || (near instanceof Element && near.closest('dialog.alp-box')) || home()).append(box);
  const w = box.offsetWidth, t = box.offsetHeight, over = r.bottom + 6 + t > innerHeight - 8 && r.top - t - 6 > 8;
  Object.assign(box.style, { left: Math.max(8, Math.min(right ? r.right - w : r.left, innerWidth - w - 8)) + 'px', top: Math.max(8, Math.min(over ? r.top - t - 6 : r.bottom + 6, innerHeight - t - 8)) + 'px', transformOrigin: `${right ? 'calc(100% - 16px)' : '16px'} ${over ? '100%' : '0'}` });
  if (!still()) box.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
  box.querySelector('input, textarea, button:not(:disabled)')?.focus({ preventScroll: true });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Tab' && box.querySelector('.menu'))) { e.preventDefault(); e.stopPropagation(); closePopup(); } });
  if (near instanceof Element) near.setAttribute('aria-expanded', 'true');
  open = { box, back, near };
  return box;
}
function closePopup(quiet) {
  if (!open) return false;
  const { box, back, near } = open, had = box.contains(document.activeElement);
  open = null; box.remove();
  if (near instanceof Element) near.removeAttribute('aria-expanded');
  if (!quiet && had) back?.focus({ preventScroll: true });
  return true;
}
// The press that closes a menu doesn't also open it again.
addEventListener('pointerdown', (e) => { if (open && !open.box.contains(e.target)) { const again = open.near instanceof Element && open.near.contains(e.target); closePopup(true); if (e.pointerType === 'touch') { const no = (x) => { x.stopPropagation(); x.preventDefault(); }; addEventListener('click', no, { once: true, capture: true }); addEventListener('pointerdown', () => removeEventListener('click', no, true), { once: true, capture: true }); } else if (again) e.target.closest('button')?.addEventListener('click', (x) => x.stopImmediatePropagation(), { once: true, capture: true }); } }, true);

/** `entries` are [text, act, { on, keys, icon, off, danger, check }], a string for a small heading, or null for a line. */
function menu(near, entries, more = {}) {
  const box = h('div', { class: 'menu alp-menu', role: 'menu' });
  for (const e of entries) {
    if (!e && e !== null) continue;
    if (e === null) { if (box.lastElementChild && box.lastElementChild.tagName !== 'HR') box.append(h('hr')); continue; }
    if (typeof e === 'string') { box.append(h('p', {}, e)); continue; }
    const [text, act, o = {}] = e, tick = o.check !== undefined;
    box.append(h('button', { type: 'button', role: tick ? 'menuitemcheckbox' : o.on === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': tick ? String(o.check === null ? 'mixed' : !!o.check) : o.on === undefined ? null : String(!!o.on), disabled: !!o.off, class: `${o.on ? 'on' : ''} ${o.danger ? 'danger' : ''}`, onclick: () => { closePopup(); act(); } }, tick ? h('span', { class: `alp-tick ${o.check === null ? 'some' : o.check ? 'on' : ''}` }, mark('check')) : o.icon && mark(o.icon), h('span', { class: 'alp-grow' }, text), o.num !== undefined && h('small', {}, String(o.num)), o.keys && h('kbd', {}, o.keys)));
  }
  if (box.lastElementChild?.tagName === 'HR') box.lastElementChild.remove();
  box.addEventListener('keydown', (e) => {
    const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[(to + all.length) % all.length]?.focus(); } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey) [...all.slice(i + 1), ...all].find((b) => b.querySelector('.alp-grow').textContent.toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
    e.stopPropagation();
  });
  return popup(near, box, more);
}
function dialog(title, content, buttons, { wide = false, back = document.activeElement, stays = false } = {}) {
  closePopup(true);
  const box = h('dialog', { class: `box alp-box ${wide ? 'wide' : ''}`, 'aria-label': title }, h('h2', {}, title), content);
  if (buttons) box.append(h('div', { class: 'actions end' }, buttons));
  document.body.append(box);
  box.addEventListener('close', () => { closePopup(true); box.remove(); if (back?.isConnected) back.focus({ preventScroll: true }); });
  box.addEventListener('keydown', (e) => e.stopPropagation());
  box.addEventListener('cancel', (e) => { if (stays) e.preventDefault(); });
  let down = false; const out = (e) => { const r = box.getBoundingClientRect(); return e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
  box.addEventListener('pointerdown', (e) => { down = out(e); }); box.addEventListener('click', (e) => { if (down && out(e) && !stays) box.close(); });
  box.showModal();
  return box;
}
function toast(text, label, act) {
  const at = document.fullscreenElement || home(), toasts = at.querySelector(':scope > .alp-toasts') || at.appendChild(h('div', { class: 'alp-toasts', role: 'status' }));
  let gone = false, wait = 0;
  const end = () => { if (gone) return; gone = true; if (still()) t.remove(); else t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 140 }).onfinish = () => t.remove(); };
  const t = h('div', { class: 'toast' }, h('span', {}, text), label && h('button', { type: 'button', onclick: () => { end(); act(); } }, label));
  toasts.replaceChildren(t);
  if (!still()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
  wait = setTimeout(end, label ? 7000 : 4200);
  t.addEventListener('pointerenter', () => clearTimeout(wait)); t.addEventListener('pointerleave', () => { wait = setTimeout(end, 2500); });
}
/** Moves a thing from where it was to where it is. */
function fly(el, from, to, ms = 230) {
  if (still() || !from || !to || !to.width) return Promise.resolve();
  const k = Math.max(from.width / to.width, from.height / to.height), x = from.left + from.width / 2 - to.left - to.width / 2, y = from.top + from.height / 2 - to.top - to.height / 2, cx = Math.max(0, (to.width - from.width / k) / 2), cy = Math.max(0, (to.height - from.height / k) / 2);
  return el.animate([{ transform: `translate(${x}px,${y}px) scale(${k})`, clipPath: `inset(${cy}px ${cx}px round ${4 / k}px)` }, { transform: 'none', clipPath: 'inset(0px 0px round 0px)' }], { duration: ms, easing: EASE }).finished.catch(() => {});
}
function give(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim() || 'picture' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

P.ui = { mark, round, button, home, popup, closePopup, get isOpen() { return !!open; }, menu, dialog, toast, fly, give, still, finger, EASE };
})();
