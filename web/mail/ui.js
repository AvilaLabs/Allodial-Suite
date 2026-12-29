// Icons, menus, small windows, messages and dates. `h` is from ../art.js.
'use strict';

Mail.ui = (() => {
  const EASE = 'cubic-bezier(.2,.8,.2,1)', still = () => matchMedia('(prefers-reduced-motion: reduce)').matches, MAC = /Mac|iPhone|iPad/.test(navigator.platform);
  const p = (d, more = '') => `<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>${more}`;
  const DRAWN = {
    inbox: p('M3 11.500 5 4.500h10l2 7v4H3zM3 11.500h4l1 2h4l1-2h4'), star: p('m10 3 2.100 4.500 4.900.600-3.600 3.400.900 4.900-4.300-2.400-4.300 2.400.900-4.900L3 8.100l4.900-.600z'),
    starred: '<path fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="m10 3 2.100 4.500 4.900.600-3.600 3.400.900 4.900-4.300-2.400-4.300 2.400.900-4.900L3 8.100l4.900-.600z"/>',
    sent: p('M17 3 3 8.500l5.500 2.500L11 16.500zM17 3 8.500 11'), drafts: p('M4 16l.800-3.500L13 4.300l2.700 2.700-8.200 8.200zM11.500 5.800l2.700 2.700'), archive: p('M3 4h14v3.500H3zM4.200 7.500V16h11.600V7.500M8 10.500h4'),
    junk: p('M7 3h6l4 4v6l-4 4H7l-4-4V7zM10 6.500V10.500M10 13.400v.1'), trash: p('M3.500 5.500h13M8 5.300V3.500h4v1.800M5.200 5.800l.700 10.700h8.200l.700-10.700M8.400 8.800v4.600M11.600 8.800v4.600'), folder: p('M2.800 5.200v9.600c0 .7.5 1.200 1.200 1.200h12c.7 0 1.200-.5 1.200-1.200V7.400c0-.7-.5-1.200-1.200-1.200H9.800L8 4H4c-.7 0-1.200.5-1.200 1.200Z'),
    label: p('M3.500 3.500h6l7 7-6 6-7-7zM6.700 6.700v.1'), write: p('M10 4v12M4 10h12'), search: p('M9 14.400A5.400 5.400 0 1 0 9 3.600a5.400 5.400 0 0 0 0 10.800M13.200 13.200l3.600 3.600'), close: p('m5 5 10 10M15 5 5 15'), back: p('M12 4.500 6.500 10l5.500 5.500'), next: p('M8 4.500 13.500 10 8 15.500'), down: p('m5.500 7.800 4.500 4.600 4.500-4.600'),
    more: '<g fill="currentColor"><circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="15.5" cy="10" r="1.5"/></g>', unread: p('M3 5h14v10H3zM3.300 5.500 10 11l6.700-5.500'), read: p('M3 8l7-4.500L17 8v8H3zM3.300 8.300 10 12.500l6.700-4.200'), move: p('M2.800 5.200v9.600c0 .7.5 1.200 1.200 1.200h12c.7 0 1.200-.5 1.200-1.200V7.400c0-.7-.5-1.200-1.200-1.200H9.800L8 4H4c-.7 0-1.200.5-1.200 1.200ZM8 11h4.500M10.800 9l2 2-2 2'),
    reply: p('M8 4.500 3.500 9 8 13.500M3.800 9H11a5.500 5.500 0 0 1 5.500 5.500v1'), all: p('M6 4.500 1.800 9 6 13.500M10 4.500 5.800 9l4.200 4.500M6.200 9H12a5.500 5.500 0 0 1 5.500 5.500v1'), forward: p('M12 4.500 16.500 9 12 13.500M16.200 9H9a5.500 5.500 0 0 0-5.500 5.500v1'), clip: p('m15.800 9.500-6.300 6.200a3.800 3.800 0 0 1-5.400-5.400L10.600 4a2.500 2.500 0 0 1 3.600 3.600l-6.400 6.300a1.300 1.300 0 0 1-1.800-1.800l5.800-5.700'),
    calendar: p('M3.500 5h13v11.500h-13zM3.500 8.500h13M7 3v3.500M13 3v3.500'), mail: p('M3 5h14v10H3zM3.300 5.500 10 11l6.700-5.500'), settings: p('M3 6h7.500M14 6h3M3 14h3M9.500 14H17M12.200 7.800a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600M7.800 15.800a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600'),
    bold: p('M6 4h4.600a2.900 2.900 0 0 1 0 5.800H6zM6 9.800h5.400a3.100 3.100 0 0 1 0 6.200H6z'), italic: p('M8.500 4H14M6 16h5.500M11.400 4 8.600 16'), underline: p('M6 3.500v5.700a4 4 0 0 0 8 0V3.500M5 16.800h10'), bullet: p('M8 5h9M8 10h9M8 15h9', '<g fill="currentColor"><circle cx="4" cy="5" r="1.2"/><circle cx="4" cy="10" r="1.2"/><circle cx="4" cy="15" r="1.2"/></g>'), number: p('M9 5h8M9 10h8M9 15h8M3.400 4.400 4.600 3.600v3.600M3.200 12.600c.4-.9 2-.8 2 .3 0 1-2 1.600-2 2.700h2.200'),
    quote: p('M4 4v12M8 6h9M8 10h9M8 14h5'), link: p('M8.600 11.400a3 3 0 0 0 4.300 0l2.600-2.600a3 3 0 0 0-4.300-4.300l-1 1M11.400 8.600a3 3 0 0 0-4.300 0l-2.600 2.600a3 3 0 0 0 4.300 4.300l1-1'), plain: p('M5 4.500h10M10 4.500V12M4 16 16 4M7.500 16h4'), undo: p('M7.500 4 4 7.500 7.500 11M4.300 7.500h7.200a4.200 4.200 0 0 1 0 8.400H8'), warn: p('M10 3.500 17.500 16h-15zM10 8.500v3.500M10 14v.1'), file: p('M5 3h6.500L15 6.500V17H5zM11.500 3v3.500H15'), save: p('M10 3.500V12M6.500 8.800 10 12.300l3.500-3.500M4 16h12'), menu: p('M3 5h14M3 10h14M3 15h14'), check: p('m4.500 10.500 3.500 3.500 7.500-8'), small: p('M4 14h12'), again: p('M15.800 8.500A6.200 6.200 0 1 0 16 12M16.200 4.500v4.200H12'), clock: p('M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14M10 6v4.200l2.800 1.700'), min: p('M4 15h12'),
  };
  /** Whether fingers are what this is mostly used with. Then nothing is said about keys, and rows and mails can be pushed aside. */
  const touch = () => matchMedia('(pointer: coarse)').matches, here = () => (!touch() ? 'this computer' : Math.min(screen.width, screen.height) < 600 ? 'this phone' : 'this tablet');
  /** Follows one finger. As soon as it's clear where it goes, `begin(way, sign, target)` with the way 'x' or 'y' gives { move(d), end(d, speed) }, or nothing,
   *  and then the page scrolls as always. `hold(target)` is for a finger that stays, and says if it did something. */
  function push(el, begin, hold) {
    let from = null, run = null, held = false, wait = 0;
    const off = (way) => { clearTimeout(wait); const r = run; run = from = null; r?.end(way ? r.d : 0, way ? r.speed : 0); };
    el.addEventListener('touchstart', (e) => {
      off(); held = false;
      if (e.touches.length > 1 || !touch()) return;
      const t = e.touches[0];
      from = { x: t.screenX, y: t.screenY, target: e.target };
      // What is touched hears of the finger to the end, also when it was drawn again and isn't in the page any more.
      for (const [n, f] of all) e.target.addEventListener(n, f, { passive: false });
      if (hold) wait = setTimeout(() => { if (from && !run && hold(from.target)) { held = true; from = null; if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(12); } }, 450);
    }, { passive: true });
    const move = (e) => {
      if (held) { if (e.cancelable) e.preventDefault(); return; }
      if (!from) return;
      const t = e.touches[0], x = t.screenX - from.x, y = t.screenY - from.y;
      if (!run) {
        if (Math.hypot(x, y) < 8) return;
        clearTimeout(wait);
        const way = Math.abs(x) > Math.abs(y) * 1.3 ? 'x' : 'y', r = e.cancelable && begin(way, Math.sign(way === 'x' ? x : y), from.target);
        if (!r) { from = null; return; }
        run = { ...r, way, d: 0, speed: 0, t: e.timeStamp, zero: Math.sign(way === 'x' ? x : y) * 8 };
      }
      if (e.cancelable) e.preventDefault();
      const d = (run.way === 'x' ? x : y) - run.zero, ms = Math.max(1, e.timeStamp - run.t);
      run.speed = run.speed * 0.4 + ((d - run.d) / ms) * 0.6; run.d = d; run.t = e.timeStamp;
      run.move(d);
    };
    const end = (e) => { if ((held || run) && e.cancelable) e.preventDefault(); if (run && e.timeStamp - run.t > 120) run.speed = 0; over(e, 1); }, over = (e, way = 0) => { held = false; for (const [n, f] of all) e.currentTarget.removeEventListener(n, f); off(way); }, all = [['touchmove', move], ['touchend', end], ['touchcancel', (e) => over(e)]];
    el.addEventListener('contextmenu', (e) => { if (e.pointerType === 'touch' && hold) e.preventDefault(); });
  }
  const pic = (n) => h('span', { class: `icon almail-i-${n}`, html: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${DRAWN[n] || ''}</svg>` });
  const key = (s) => (MAC ? s.replace('Ctrl+', '⌘').replace('Shift+', '⇧') : s);
  /** A round button with only a picture, and its name and key for everybody who asks. */
  const round = (n, name, act, k = '', more = {}) => h('button', { type: 'button', class: 'round', 'aria-label': name, title: k && !touch() ? `${name} (${key(k)})` : name, onclick: act, ...more }, pic(n));
  const button = (text, act, kind = 'quiet', more = {}) => h('button', { type: 'button', class: kind, onclick: act, ...more }, text);

  /** Everything that floats above belongs to the element of Mail, so it goes when Mail is closed. */
  class Layer {
    constructor(root) { this.root = root; this.said = h('div', { class: 'almail-toasts', role: 'status' }); root.append(this.said); this.down = (e) => {
      if (!this.up || this.up.contains(e.target)) return;
      this.shut(false);
      if (e.pointerType !== 'touch') return;
      // The tap that closes a menu doesn't open what is under it as well.
      const no = (x) => { x.stopPropagation(); x.preventDefault(); };
      addEventListener('click', no, { once: true, capture: true }); addEventListener('pointerdown', () => removeEventListener('click', no, true), { once: true, capture: true });
    }; addEventListener('pointerdown', this.down, true); }
    end() { removeEventListener('pointerdown', this.down, true); this.shut(false); for (const d of this.root.querySelectorAll('dialog')) d.close(); }
    shut(back = true) { const u = this.up; this.up = null; u?.remove(); if (u && back) u.back?.focus?.({ preventScroll: true }); u?.over?.(); }
    popup(near, content, { focus = true, above = false, wide = false, over } = {}) {
      this.shut(false);
      const r = near instanceof Element ? near.getBoundingClientRect() : { left: near.x, right: near.x, top: near.y, bottom: near.y }, u = (this.up = h('div', { class: 'popup almail-popup' }, content));
      u.back = near instanceof Element ? near : document.activeElement; u.over = over;
      // Inside of an open dialog it has to be a part of it, or it would be behind.
      (near.closest?.('dialog') || this.root).append(u);
      if (wide) u.style.width = `${r.right - r.left}px`;
      const w = u.offsetWidth, t = u.offsetHeight, o = near.closest?.('dialog')?.getBoundingClientRect(), top = above || r.bottom + 6 + t > innerHeight - 8;
      Object.assign(u.style, { left: `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`, top: `${Math.max(8, top ? r.top - t - 6 : r.bottom + 6)}px`, transformOrigin: top ? '16px 100%' : '16px 0' });
      if (o && !CSS.supports('position', 'fixed')) u.style.position = 'absolute';
      if (!still()) u.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
      u.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.shut(); } });
      if (focus) u.querySelector('input,button:not(:disabled)')?.focus({ preventScroll: true });
      return u;
    }
    /** Entries are [text, act, { on, off, note, icon }], and null is a line between. */
    menu(near, entries, o = {}) {
      const box = h('div', { class: 'menu', role: 'menu' }, entries.filter((e) => e !== undefined && e !== false).map((e) => (e ? h('button', { type: 'button', role: e[2]?.on === undefined ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': e[2]?.on === undefined ? null : String(!!e[2].on), class: e[2]?.on ? 'on' : null, disabled: e[2]?.off, onclick: () => { this.shut(); e[1](); } }, e[0], e[2]?.note && h('small', {}, e[2].note)) : h('hr'))));
      box.addEventListener('keydown', (e) => { const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); e.stopPropagation(); all[(to + all.length) % all.length].focus(); } if (e.key === 'Tab') this.shut(); });
      return this.popup(near, box, o);
    }
    /** A list to choose from by typing. `find(text)` gives [text, act, note]. */
    pick(near, hint, find, o = {}) {
      const input = h('input', { type: 'text', placeholder: hint, 'aria-label': hint, spellcheck: 'false' }), list = h('div', { class: 'menu' }), show = () => { list.replaceChildren(...find(input.value.trim()).slice(0, 60).map(([t, act, more]) => h('button', { type: 'button', class: more?.on ? 'on' : null, onclick: () => { this.shut(); act(); } }, t, more?.note && h('small', {}, more.note)))); };
      const box = h('div', { class: 'almail-pick' }, input, list);
      input.addEventListener('input', show);
      box.addEventListener('keydown', (e) => { const all = [...list.children], i = all.indexOf(document.activeElement); if (e.key === 'Enter' && i < 0) { e.preventDefault(); all[0]?.click(); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = i + (e.key === 'ArrowDown' ? 1 : -1); (n < 0 ? input : all[Math.min(n, all.length - 1)])?.focus(); } e.stopPropagation(); if (e.key === 'Escape') this.shut(); });
      show();
      return this.popup(near, box, { focus: !touch(), ...o });
    }
    dialog(title, content, buttons = [], { wide = false, shut } = {}) {
      const box = h('dialog', { class: `box${wide ? ' wide' : ''}`, 'aria-label': title }, h('h2', {}, title), ...[content].flat(), buttons.length ? h('div', { class: 'actions end' }, buttons) : null), back = document.activeElement;
      this.shut(false);
      this.root.append(box);
      box.addEventListener('close', () => { box.remove(); shut?.(); if (back?.isConnected) back.focus?.({ preventScroll: true }); });
      box.addEventListener('pointerdown', (e) => { const r = box.getBoundingClientRect(); if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close(); });
      box.addEventListener('keydown', (e) => e.stopPropagation());
      box.showModal();
      return box;
    }
    ask(title, text, yes, act) { const box = this.dialog(title, h('p', {}, text), [button('Cancel', () => box.close()), button(yes, () => { box.close(); act(); }, 'solid danger')]); }
    toast(text, name, act, ms = name ? 7000 : 3600) {
      const t = h('div', { class: 'toast' }, h('span', {}, text), name && button(name, () => { end(); act(); }, ''));
      let gone = false;
      const end = () => { if (gone) return; gone = true; clearTimeout(wait); if (still()) t.remove(); else t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 140 }).onfinish = () => t.remove(); };
      this.said.replaceChildren(t);
      if (!still()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
      let wait = setTimeout(end, ms);
      t.addEventListener('pointerenter', () => clearTimeout(wait)); t.addEventListener('pointerleave', () => { wait = setTimeout(end, 2500); });
      return { end, say: (s) => { t.firstChild.textContent = s; } };
    }
  }

  const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), midnight = (n = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime(); };
  const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2020, m, 15).toLocaleDateString('en-GB', { month: 'short' })); // asking for each row takes longer than drawing it
  /** Short, for a list. */
  function short(t) {
    if (!t) return '';
    const d = new Date(t);
    if (t >= midnight() && t < midnight(1)) return time(t);
    if (t >= midnight(-6) && t < midnight()) return d.toLocaleDateString('en', { weekday: 'short' });
    return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`}`;
  }
  const long = (t) => (t ? `${new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}, ${time(t)}` : 'No date');
  const size = (n) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1e3)} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`);
  const many = (n, one) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;
  const nameOf = ([mail, name] = ['']) => (name || mail || 'Nobody').replace(/^["']|["']$/g, '');
  const token = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { EASE, still, touch, here, push, MAC, pic, key, round, button, Layer, time, midnight, short, long, size, many, nameOf, token };
})();
