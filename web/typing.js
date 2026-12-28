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
