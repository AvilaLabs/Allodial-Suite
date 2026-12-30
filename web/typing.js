// "$$" becomes the bitcoin sign while you type, in every program. Backspace right after it gives the two dollar signs back.
// Docs, Slides and Notes keep their own text and ask `makes`. Everything else that can be written in is looked after here.
'use strict';

const Coin = (() => {
  const SIGN = '₿', KEY = 'bitcoin';
  let on = true, last = null;
  try { on = localStorage.getItem(KEY) !== 'no'; } catch {}
  /** Whether `text`, typed after `before`, makes one. Three dollar signs are somebody drawing a line of them. */
  const makes = (before, text) => on && text === '$' && /(^|[^$])\$$/.test(before);
  const field = (t) => t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && /^(text|search)$/.test(t.type));
  /** Not in formulas, code, equations or plain text files, where two dollar signs mean something else. */
  const takes = (t) => t?.isConnected && !t.closest('[data-plain]') && !(field(t) && /^\s*=/.test(t.value));
  /** What is before the cursor, and how to put something else in its place. The browser does it, so its own undo knows of it. */
  function here(t) {
    if (field(t)) {
      const at = t.selectionStart;
      if (at === null || at !== t.selectionEnd) return null;
      return { t, at, before: t.value.slice(Math.max(0, at - 3), at), put(n, s) { t.setSelectionRange(at - n, at); write(t, s); } };
    }
    const s = getSelection(), node = s.anchorNode, at = s.anchorOffset;
    if (!s.isCollapsed || node?.nodeType !== 3 || !node.parentElement?.isContentEditable) return null;
    return { t, node, at, before: node.data.slice(Math.max(0, at - 3), at), put(n, x) { s.setBaseAndExtent(node, at - n, node, at); write(t, x); } };
  }
  function write(t, s) {
    if (document.execCommand('insertText', false, s) || !field(t)) return;
    t.setRangeText(s, t.selectionStart, t.selectionEnd, 'end');
    t.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: s, bubbles: true }));
  }
  addEventListener('input', (e) => {
    if (e.inputType !== 'insertText' || e.data !== '$' || e.isComposing || !takes(e.target)) return;
    const h = here(e.target);
    if (!h || !makes(h.before.slice(0, -1), '$')) return;
    h.put(2, SIGN);
    const now = here(e.target);
    last = now?.before.endsWith(SIGN) ? now : null;
  }, true);
  addEventListener('keydown', (e) => {
    if (/^(Shift|Control|Alt|Meta|AltGraph|CapsLock)$/.test(e.key)) return;
    const was = last;
    last = null;
    if (!was || e.key !== 'Backspace' || e.ctrlKey || e.metaKey || e.altKey) return;
    const now = here(e.target);
    if (!now || now.t !== was.t || now.node !== was.node || now.at !== was.at || !now.before.endsWith(SIGN)) return;
    e.preventDefault();
    e.stopPropagation();
    now.put(1, '$$');
  }, true);
  addEventListener('pointerdown', () => { last = null; }, true);
  return { SIGN, makes, get on() { return on; }, set on(v) { on = !!v; try { localStorage.setItem(KEY, on ? 'yes' : 'no'); } catch {} } };
})();

/** A phone in somebody's hand, where a finger does everything and the keyboard takes half of the screen. Docs, Sheets, Slides and PDF look different there,
 *  and their styles go by the class `hand` of the page. It goes by the screen and not by the window, as that gets smaller with the keyboard. */
const Hand = (() => {
  // Some browsers don't tell scripts the true size of the screen, but their styles know it.
  const finger = matchMedia('(pointer: coarse)'), little = matchMedia('(max-device-width: 599.9px), (max-device-height: 599.9px)'), calm = matchMedia('(prefers-reduced-motion: reduce)'), EASY = 'cubic-bezier(.2,.8,.2,1)';
  let on = false;
  const look = () => { on = finger.matches && little.matches; document.documentElement.classList.toggle('hand', on); };
  look();
  finger.addEventListener('change', look); little.addEventListener('change', look);
  /** Makes `e` a panel at the lower edge. It comes up from there, and goes when somebody pulls it down. `shut` takes it out of the page. */
  function sheet(e, shut, { still } = {}) {
    e.classList.add('handsheet');
    if (!still && !calm.matches) e.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 200, easing: EASY });
    let from = null, by = 0, pulls = false, t = 0, last = 0;
    const inner = (x) => { for (; x && x !== e; x = x.parentElement) if (x.scrollTop > 0) return true; return e.scrollTop > 0; };
    e.addEventListener('touchstart', (v) => { const o = v.touches[0]; from = v.touches.length === 1 && !inner(v.target) && !v.target.closest('input, textarea, select, [data-drags]') ? [o.clientX, o.clientY] : null; by = 0; pulls = false; }, { passive: true });
    e.addEventListener('touchmove', (v) => {
      if (!from) return;
      const o = v.touches[0], dx = o.clientX - from[0], dy = o.clientY - from[1];
      if (!pulls) { if (Math.abs(dx) > 8 || dy < -4) { from = null; return; } if (dy < 6) return; pulls = true; }
      if (v.cancelable) v.preventDefault();
      last = (dy - by) / Math.max(1, v.timeStamp - t); t = v.timeStamp;
      by = Math.max(0, dy);
      e.style.transform = `translateY(${by}px)`;
    }, { passive: false });
    const end = () => {
      if (!pulls) return;
      const go = by > Math.min(110, e.offsetHeight * 0.4) || last > 0.6;
      from = null; pulls = false;
      e.style.transform = '';
      const down = `translateY(${by}px)`;
      if (calm.matches) { if (go) shut(); return; }
      const a = e.animate([{ transform: down }, { transform: go ? 'translateY(100%)' : 'none' }], { duration: go ? 150 : 180, easing: EASY, fill: go ? 'forwards' : 'none' });
      if (go) a.onfinish = shut;
    };
    e.addEventListener('touchend', end); e.addEventListener('touchcancel', end);
    return e;
  }
  return { get on() { return on; }, get finger() { return finger.matches; }, sheet };
})();

/** Calls `f` once a finger has stayed where it is for `ms`. It is used like setTimeout, and clearTimeout ends it. A page that was busy may not have
 *  heard yet that the finger is gone, and then a short tap would count as one that stays. So it only counts when the page has just kept up for a moment. */
const stays = (() => {
  let gone = 0, from = null;
  const listen = (what, f) => addEventListener(what, f, { capture: true, passive: true });
  listen('pointerdown', (e) => { if (e.isPrimary) from = [e.clientX, e.clientY]; });
  listen('pointermove', (e) => { if (from && e.isPrimary && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) { from = null; gone++; } });
  for (const what of ['pointerup', 'pointercancel']) listen(what, () => { from = null; gone++; });
  return (f, ms) => {
    const began = performance.now(), n = gone;
    let last = began, calm = 0;
    const id = setInterval(() => {
      const t = performance.now();
      calm = t - last < 40 ? calm + 1 : 0;
      last = t;
      if (n !== gone) clearInterval(id);
      else if (t - began >= ms - 5 && (calm > 1 || t - began > ms + 500)) { clearInterval(id); f(); }
    }, 30);
    return id;
  };
})();

/** For something that follows a finger itself. The browser would take a quick end of that for a throw, and then the next tap only stops the throw and does nothing. */
const follows = (e) => e.addEventListener('touchmove', (v) => { if (v.cancelable) v.preventDefault(); }, { passive: false });

/** Shows the buttons `extra` in a bar as far as there is room. `rest` opens a list with all of them, and goes when none is missing.
 *  Gives a function that looks again, for when something else in the bar came or went. */
function fitBar(bar, extra, rest) {
  let wide = -1;
  for (const b of extra) b.append(document.createElement('b'), ''), b.querySelector('b').textContent = b.dataset.word;
  const fit = () => {
    if (!bar.clientWidth) return;
    for (const b of extra) b.hidden = false;
    rest.hidden = true;
    bar.classList.add('worded'); // with their names if there is a lot of room
    if (bar.scrollWidth <= bar.clientWidth) return;
    bar.classList.remove('worded');
    if (bar.scrollWidth <= bar.clientWidth) return;
    rest.hidden = false;
    for (let i = extra.length - 1; i >= 0 && bar.scrollWidth > bar.clientWidth; i--) extra[i].hidden = true;
  };
  new ResizeObserver(() => { if (bar.clientWidth !== wide) { wide = bar.clientWidth; fit(); } }).observe(bar);
  return fit;
}
