// Icons, small windows, menus and messages, and the circle with a picture or a letter.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format;
const EASE = 'cubic-bezier(.2,.8,.2,1)', still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Whether fingers are what this is mostly used with. Then nothing is said about keys, and holding a row chooses it. */
const touch = () => matchMedia('(pointer: coarse)').matches;

// ---- icons, drawn like the ones in art.js -----------------------------------------------------------------------------------

const p = (d, more = '') => `<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>${more}`;
const DRAWN = {
  person: p('M10 9.6a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2zM4 16.5c.4-3 2.8-4.7 6-4.7s5.6 1.7 6 4.7'),
  people: p('M7.5 9.6a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.600zM2.5 16c.3-2.7 2.3-4.2 5-4.200s4.7 1.5 5 4.200M13 4.300a2.6 2.6 0 0 1 0 5M14.3 12c1.8.4 3 1.8 3.2 4'), star: p('m10 3.2 2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z'),
  starred: '<path fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="m10 3.2 2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z"/>',
  label: p('M3.5 4v5.200l7.3 7.3 5.7-5.700L9.2 3.500H4a.5.5 0 0 0-.5.5z', '<circle cx="7" cy="7" r="1.1" fill="currentColor"/>'), cake: p('M4 16.500v-5.200c0-.8.6-1.3 1.3-1.300h9.400c.7 0 1.3.5 1.3 1.300v5.200zM4 13.200c1 0 1.2.9 2 .9s1.1-.9 2-.9 1.1.9 2 .9 1.1-.9 2-.9 1.1.9 2 .9 1.1-.9 2-.9M10 10V7.200M10 4.800V3.5'),
  same: p('M8 12.500a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 16.500a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z'), bin: p('M3.5 5.500h13M8 5.300V3.500h4v1.800M5.2 5.800l.7 10.700h8.200l.7-10.700M8.4 8.800v4.600M11.6 8.800v4.6'),
  phone: p('M6.3 3.5 8 7.2 6.3 8.700c.9 2.2 2.5 3.9 4.9 5l1.6-1.7 3.7 1.700c0 1.8-1.1 2.9-2.7 2.800C8.4 16 4 11.5 3.5 6.200c-.1-1.6 1-2.7 2.8-2.700z'), mail: p('M3 5h14v10.500H3zM3.3 5.5 10 11l6.7-5.5'), home: p('M3.5 9.2 10 3.800l6.5 5.400M5.2 8v8h9.600V8'), web: p('M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM3 10h14M10 3c2 2 3 4.3 3 7s-1 5-3 7c-2-2-3-4.3-3-7s1-5 3-7z'), chat: p('M3.5 4.500h13v9H9l-3.5 3v-3h-2z'),
  date: p('M3.5 5h13v11.500h-13zM3.5 8.500h13M7 3.200V6M13 3.200V6'), rel: p('M10 16S3.5 12.4 3.5 8A3.4 3.4 0 0 1 10 6.7 3.4 3.4 0 0 1 16.5 8c0 4.4-6.5 8-6.5 8z'), work: p('M3 7h14v9H3zM7.5 7V4.500h5V7M3 11h14'), own: p('M4 5h12M4 10h12M4 15h7'), note: p('M4 4h12v8.500L12.5 16H4zM16 12.500h-3.500V16M7 7.500h6M7 10.500h3'),
  add: p('M10 4v12M4 10h12'), close: p('m5 5 10 10M15 5 5 15'), more: '<g fill="currentColor"><circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="15.5" cy="10" r="1.5"/></g>', back: p('m12 5-5 5 5 5'), down: p('m6 8 4 4 4-4'), check: p('m4.5 10.5 3.7 3.7 7.3-8'), search: p('M9 14.400A5.4 5.4 0 1 0 9 3.600a5.4 5.4 0 0 0 0 10.800zM13.2 13.200l3.6 3.6'),
  edit: p('M4 16l.8-3.3 8.7-8.7 2.5 2.5-8.7 8.700zM11.7 5.800l2.5 2.5'), copy: p('M7.5 7.500h9v9h-9zM4.8 12.500H3.500v-9h9v1.3'), qr: p('M3.5 3.500h5v5h-5zM11.5 3.500h5v5h-5zM3.5 11.500h5v5h-5zM11.5 11.500h2v2h-2zM16.5 11.500v2M14.5 16.500h2M11.5 16.500v-.1'), print: p('M6 7.500v-4h8v4M6 13.500H3.500v-6h13v6H14M6 11.500h8v5H6z'),
  into: p('M10 3.500V12M6.8 9l3.2 3.200L13.2 9M3.5 13v3.500h13V13'), out: p('M10 12V3.500M6.8 6.5 10 3.300l3.2 3.200M3.5 13v3.500h13V13'), undo: p('M7.5 4 4 7.5 7.5 11M4.3 7.500h7.200a4.2 4.2 0 0 1 0 8.400H8'), redo: p('M12.5 4 16 7.5 12.5 11M15.7 7.500H8.500a4.2 4.2 0 0 0 0 8.400H12'), paste: p('M6 4.500H4.500v12h11v-12H14M7 3.200h6v2.800H7zM7.5 9.500h5M7.5 12.500h3'), camera: p('M3 6.500h3.200L7.5 4.500h5l1.3 2H17v9H3zM10 13.300a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.200z'), join: p('M4 4.500c0 4 6 3.5 6 8v4M16 4.500c0 4-6 3.5-6 8M7.5 14l2.5 2.5 2.5-2.5'),
};
const mark = (name) => { const s = document.createElement('span'); s.className = `icon alc-i alc-i-${name}`; s.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${DRAWN[name]}</svg>`; return s; }; // only ever our own drawings
const round = (name, label, act, more = {}) => h('button', { type: 'button', class: `round ${more.kind || ''}`, 'aria-label': label, title: more.keys && !touch() ? `${label} (${more.keys})` : label, 'aria-pressed': more.on === undefined ? null : String(!!more.on), 'aria-haspopup': more.menu ? 'menu' : null, disabled: more.off, onclick: act }, mark(name));
const button = (text, act, kind = 'quiet', name) => h('button', { type: 'button', class: kind + (name ? ' alc-with' : ''), onclick: act }, name && mark(name), text);

// ---- pictures and letters -----------------------------------------------------------------------------------------------------------

const urls = new Map();
/** A picture is one that this page made from the file. Nothing is ever fetched for it. */
function urlOf(pic) { const k = F.picName(pic); let u = urls.get(k); if (!u) urls.set(k, (u = URL.createObjectURL(new Blob([pic.data], { type: pic.type })))); return u; }
function forget() { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); }
function avatar(person, size = '') {
  const box = h('span', { class: `alc-face ${size} ${F.isCompany(person) ? 'firm' : ''}`, 'aria-hidden': 'true' });
  if (person.pics.length) { const i = h('img', { src: urlOf(person.pics[0]), alt: '', draggable: 'false' }); i.onerror = () => { i.remove(); letter(); }; box.append(i); } else letter();
  function letter() {
    const l = F.initialOf(person);
    if (l) { box.dataset.hue = parseInt(F.hash(F.nameOf(person)).slice(-5), 36) % 8; box.append(l); } else { box.dataset.hue = 'none'; box.append(mark('person')); }
  }
  return box;
}

// ---- windows --------------------------------------------------------------------------------------------------------------------

let open = null;
/** Where small windows go. If the book is in a dialog they have to be in it too, or they would lie under it. */
const home = () => [...document.querySelectorAll('dialog[open]')].findLast((d) => d.querySelector('.alc')) || document.body;
function popup(near, content, { right = false, back = near instanceof Element ? near : null, kind = '' } = {}) {
  closePopup();
  const r = near instanceof Element ? near.getBoundingClientRect() : { left: near.x, right: near.x, top: near.y, bottom: near.y };
  const box = h('div', { class: `popup alc-popup ${kind}` }, content);
  const top = near instanceof Element && near.closest('dialog.alc-box'); (top || home()).append(box);
  const w = box.offsetWidth, t = box.offsetHeight, over = r.bottom + 6 + t > innerHeight - 8 && r.top - t - 6 > 8;
  Object.assign(box.style, { left: Math.max(8, Math.min(right ? r.right - w : r.left, innerWidth - w - 8)) + 'px', top: Math.max(8, Math.min(over ? r.top - t - 6 : r.bottom + 6, innerHeight - t - 8)) + 'px', transformOrigin: `${right ? 'calc(100% - 16px)' : '16px'} ${over ? '100%' : '0'}` });
  if (!still()) box.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
  (box.querySelector(touch() ? 'button:not(:disabled)' : 'input, textarea, button:not(:disabled)'))?.focus({ preventScroll: true });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closePopup(); } });
  if (near instanceof Element) near.setAttribute('aria-expanded', 'true');
  open = { box, back, near };
  return box;
}
function closePopup(quiet) {
  if (!open) return;
  const { box, back, near } = open, had = box.contains(document.activeElement);
  open = null; box.remove();
  if (near instanceof Element) near.removeAttribute('aria-expanded');
  if (!quiet && had) back?.focus({ preventScroll: true });
}
addEventListener('pointerdown', (e) => { if (open && !open.box.contains(e.target)) { const again = open.near instanceof Element && open.near.contains(e.target); closePopup(true); if (again) e.target.closest('button')?.addEventListener('click', (x) => x.stopImmediatePropagation(), { once: true, capture: true });
  // A finger beside a small window only closes it. What lies there isn't pressed as well.
  else if (e.pointerType === 'touch' && !e.target.closest('dialog.alc-box')) { const eat = (x) => { x.preventDefault(); x.stopImmediatePropagation(); }; addEventListener('click', eat, { once: true, capture: true }); addEventListener('pointerup', () => setTimeout(() => removeEventListener('click', eat, true), 60), { once: true }); addEventListener('pointercancel', () => removeEventListener('click', eat, true), { once: true }); }
} }, true);

/** `entries` are [text, act, { on, keys, icon, off, danger, check }], a string for a small heading, or null for a line. */
function menu(near, entries, more = {}) {
  const box = h('div', { class: 'menu alc-menu', role: 'menu' });
  for (const e of entries) {
    if (e === undefined || e === false) continue;
    if (e === null) { if (box.lastElementChild && box.lastElementChild.tagName !== 'HR') box.append(h('hr')); continue; }
    if (typeof e === 'string') { box.append(h('p', {}, e)); continue; }
    const [text, act, o = {}] = e, tick = o.check !== undefined;
    box.append(h('button', { type: 'button', role: tick ? 'menuitemcheckbox' : o.on === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': tick ? String(o.check === null ? 'mixed' : !!o.check) : o.on === undefined ? null : String(!!o.on), disabled: o.off, class: `${o.on ? 'on' : ''} ${o.danger ? 'danger' : ''}`, onclick: () => { closePopup(); act(); } }, tick ? h('span', { class: `alc-tick ${o.check === null ? 'some' : o.check ? 'on' : ''}` }, mark('check')) : o.icon && mark(o.icon), h('span', { class: 'alc-grow' }, text), o.num && h('small', {}, o.num), o.keys && !touch() && h('kbd', {}, o.keys)));
  }
  if (box.lastElementChild?.tagName === 'HR') box.lastElementChild.remove();
  box.addEventListener('keydown', (e) => {
    const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); e.stopPropagation(); all[(to + all.length) % all.length]?.focus(); } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { const f = [...all.slice(i + 1), ...all].find((b) => b.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase())); if (e.key !== ' ') { f?.focus(); e.stopPropagation(); } }
  });
  return popup(near, box, more);
}
function dialog(title, content, buttons, { wide = false, back = document.activeElement } = {}) {
  closePopup(true);
  const box = h('dialog', { class: `box alc-box ${wide ? 'wide' : ''}`, 'aria-label': title }, h('h2', {}, title), content);
  if (buttons) box.append(h('div', { class: 'actions end' }, buttons));
  document.body.append(box);
  box.addEventListener('close', () => { closePopup(true); box.remove(); if (back?.isConnected) back.focus({ preventScroll: true }); });
  box.addEventListener('keydown', (e) => e.stopPropagation());
  let down = false; const out = (e) => { const r = box.getBoundingClientRect(); return e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
  box.addEventListener('pointerdown', (e) => { down = out(e); }); box.addEventListener('click', (e) => { if (down && out(e) && !box.dataset.stays) box.close(); });
  box.showModal();
  return box;
}
function toast(text, button, act) {
  const at = home(), toasts = at.querySelector(':scope > .alc-toasts') || at.appendChild(h('div', { class: 'alc-toasts', role: 'status' }));
  let gone = false;
  const end = () => { if (gone) return; gone = true; if (still()) t.remove(); else t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 140 }).onfinish = () => t.remove(); };
  const t = h('div', { class: 'toast' }, h('span', {}, text), button && h('button', { type: 'button', onclick: () => { end(); act(); } }, button));
  toasts.replaceChildren(t);
  if (!still()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
  setTimeout(end, button ? 7000 : 4200);
}

// ---- words ---------------------------------------------------------------------------------------------------------------------------

const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const locale = () => navigator.languages?.length ? [...navigator.languages] : undefined;
/** A date as people read it where they are, or as it was written if it isn't one. */
function dateSaid(v) {
  const d = F.dateOf(v);
  if (!d) return v;
  if (!d.m) return String(d.y);
  return new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', month: 'long', ...(d.d && { day: 'numeric' }), ...(d.y && { year: 'numeric' }) }).format(Date.UTC(d.y || 2000, d.m - 1, d.d || 1));
}
/** A number with gaps, if it was written without any. Nothing in the file changes. */
function phoneSaid(v) { return /^\+?\d{7,15}$/.test(v) ? v.replace(/^(\+\d{2})?(\d{3})(\d{3})(\d+)$/, (m, a, b, c, d) => [a, b, c, d].filter(Boolean).join(' ')) : v; }
/** A text with the found letters marked. */
function marked(text, words) {
  const out = [], S = C.finding; let at = 0;
  if (!words?.length || !text) return [text];
  const chars = [...text], folded = chars.map((c) => S.fold(c)), all = folded.join(''), from = []; folded.forEach((f, i) => { for (let k = 0; k < f.length; k++) from.push(i); });
  const hit = new Uint8Array(chars.length);
  for (const w of words) { let i = -1; for (let k = 0; (k = all.indexOf(w, k)) >= 0; k++) { if (k === 0 || /[\s@.,\-(/+]/.test(all[k - 1])) { i = k; break; } if (i < 0) i = k; } if (i >= 0) for (let k = 0; k < w.length; k++) hit[from[i + k]] = 1; }
  while (at < chars.length) { let e = at; while (e < chars.length && hit[e] === hit[at]) e++; const s = chars.slice(at, e).join(''); out.push(hit[at] ? h('mark', {}, s) : s); at = e; }
  return out;
}
async function copy(text, what = 'Copied') { try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('This couldn’t be copied'); } }
/** Hands somebody a file. */
function give(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim() || 'contacts' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

C.ui = { mark, round, button, avatar, urlOf, forget, home, popup, closePopup, menu, dialog, toast, upper, locale, dateSaid, phoneSaid, marked, copy, give, still, touch, EASE };
})();
