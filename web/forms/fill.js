// A form as somebody sees who fills it in. It is the same in the builder, in the preview, on this computer, and in the page that is sent.
'use strict';

Forms.share(function fill(Forms) {
  const { FAMILY, listed, nameOf, titleOf, scaleOf, parts, after, way, fits, value, problem, readNumber, inWords, isRight, isScored, link, checkOf } = Forms;

  function make(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(9)) if (c != null && c !== false) e.append(c);
    return e;
  }
  function drawn(path, box = 20) {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    for (const [k, v] of [['viewBox', `0 0 ${box} ${box}`], ['aria-hidden', 'true']]) s.setAttribute(k, v);
    p.setAttribute('d', path); s.append(p);
    return s;
  }
  const STAR = 'M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.400L2.800 9.500l6.400-.8z';
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let count = 0;

  /** Text with its lines, where addresses can be followed. It is never read as markup. */
  function prose(text, cls) {
    const box = make('div', { class: cls });
    for (const [i, one] of text.split('\n').entries()) {
      if (i) box.append(make('br'));
      for (const w of one.split(/(\s+)/)) {
        const end = w.length < 1000 ? /[.,;:!?)\]}'"”’]*$/.exec(w)[0].length : 0, core = end ? w.slice(0, -end) : w, open = /^[(["'“‘]*/.exec(core)[0].length, at = core.slice(open);
        const to = at.length > 1000 ? null : /^https?:\/\/./i.test(at) ? link(at) : /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(at) ? link(`mailto:${at}`) : null;
        if (to) box.append(core.slice(0, open), make('a', { href: to, target: '_blank', rel: 'noopener noreferrer' }, at), w.slice(core.length)); else box.append(w);
      }
    }
    return box;
  }
  function picture(doc, id, alt) { const p = doc.pictures[id]; return p ? make('img', { class: 'alf-pic', src: `data:${p[0]};base64,${p[1]}`, alt: alt || '', draggable: 'false' }) : null; }
  const shuffled = (l) => { l = [...l]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };

  // ---- one question ----------------------------------------------------------------------------------------------------------------

  /** While a button of the mouse is down nothing new is said, or what is being clicked would move away from under it. */
  let held = null;

  /**
   * A question with what it takes to answer it. `read()` gives { v, wrong }: the answer, or why what is typed isn't one yet. With
   * `still` nothing can be typed, which is how the builder shows the questions that aren't being edited.
   */
  function question(doc, id, item, { v, frozen = false, changed = () => {}, named = 'h3' } = {}) {
    const n = `alf${++count}`, off = frozen ? { tabindex: '-1' } : {}, say = make('p', { class: 'alf-wrong', id: `${n}e`, hidden: true });
    const title = make(named, { class: 'alf-ask', id: `${n}t` }, item.title || (frozen ? make('span', { class: 'alf-faint' }, 'Question') : titleOf(item)), item.need && make('span', { class: 'alf-need', 'aria-hidden': 'true' }, '\u00a0*'));
    const about = item.about && prose(item.about, 'alf-about'); if (about) about.id = `${n}a`;
    const tied = { 'aria-labelledby': `${n}t`, 'aria-describedby': `${about ? `${n}a ` : ''}${n}e` }, need = item.need ? { 'aria-required': 'true' } : {};
    const el = make('div', { class: `alf-q alf-is-${item.kind}`, 'data-id': id }, title, about, picture(doc, item.pic, item.alt));
    let read = () => ({}), first = null, reset = () => {};
    const told = () => { reset.show?.(); changed(id); };

    /** Boxes or circles with a text, and maybe one where somebody can write their own. */
    function choose(many, l) {
      const box = make('div', { class: 'alf-options', role: many ? 'group' : 'radiogroup', ...tied, ...(many ? {} : need) }), all = [], has = Array.isArray(v) ? v : [];
      let own = null;
      for (const [k, x] of l) {
        const i = make('input', { type: many ? 'checkbox' : 'radio', name: n, value: k, ...off }); i.checked = has.includes(k); all.push(i);
        box.append(make('label', { class: 'alf-option' }, i, make('span', {}, nameOf(item, 'options', k)), frozen && x.go && make('i', { class: 'alf-faint', 'data-go': x.go })));
      }
      if (item.other) {
        const was = has.find((x) => typeof x !== 'string'), i = make('input', { type: many ? 'checkbox' : 'radio', name: n, value: '', 'aria-label': 'Other', ...off }), t = make('input', { class: 'alf-in', type: 'text', maxlength: '2000', 'aria-label': 'Other, in your own words', autocomplete: 'off', ...off });
        i.checked = !!was; t.value = was?.other || ''; own = { i, t };
        t.addEventListener('input', () => { if (t.value && !i.checked) i.checked = true; told(); }); i.addEventListener('change', () => { if (i.checked) t.focus(); });
        box.append(make('div', { class: 'alf-option alf-own' }, make('label', {}, i, make('span', {}, 'Other')), t));
      }
      first = () => box.querySelector('input:checked') || box.querySelector('input');
      read = () => { const l = all.filter((i) => i.checked).map((i) => i.value); if (own?.i.checked) { if (!own.t.value.trim()) return { v: l.length ? l : undefined, wrong: 'Write what you mean by “Other”, or choose something else.' }; l.push({ other: own.t.value.trim() }); } return { v: l.length ? l : undefined }; };
      box.addEventListener('change', told);
      return box;
    }
    /** Buttons in a row of which one can be pressed, for numbers and stars. */
    function row(l, cls, inside) {
      const box = make('div', { class: cls, role: 'radiogroup', ...tied, ...need }), all = [];
      for (const x of l) { const i = make('input', { type: 'radio', name: n, value: String(x), ...off, 'aria-label': inside.name(x) }); i.checked = v === x; all.push(i); box.append(make('label', {}, i, inside.draw(x))); }
      const paint = () => { const now = all.findIndex((i) => i.checked); all.forEach((i, k) => i.parentNode.classList.toggle('on', inside.upTo ? k <= now : k === now)); };
      first = () => all.find((i) => i.checked) || all[0]; paint();
      read = () => { const i = all.find((x) => x.checked); return { v: i ? +i.value : undefined }; };
      box.addEventListener('change', () => { paint(); told(); }); box.paint = paint;
      return box;
    }
    const input = (props) => { const i = make('input', { class: 'alf-in', autocomplete: 'off', ...tied, ...need, ...off, ...props }); first = () => i; i.addEventListener('input', told); return i; };
    const c = checkOf(item);

    switch (item.kind) {
      case 'short': case 'email': {
        const i = input(item.kind === 'email' ? { type: 'email', inputmode: 'email', autocapitalize: 'none', spellcheck: 'false', maxlength: '320' } : { type: 'text', maxlength: '2000', inputmode: { digits: 'numeric', phone: 'tel', web: 'url' }[c?.how] });
        i.value = typeof v === 'string' ? v : ''; el.append(i); read = () => ({ v: value(i.value.trim()) }); break;
      }
      case 'long': {
        const i = make('textarea', { class: 'alf-in', rows: '4', maxlength: '20000', ...tied, ...need, ...off }), tall = () => { i.style.height = 'auto'; i.style.height = `${Math.min(520, i.scrollHeight + 2)}px`; };
        i.value = typeof v === 'string' ? v : ''; i.addEventListener('input', () => { tall(); told(); }); first = () => i; el.append(i); read = () => ({ v: value(i.value.trim()) }); break;
      }
      case 'number': { // written as a text, since a box for numbers changes when somebody scrolls over it
        const i = input({ type: 'text', inputmode: 'decimal', maxlength: '40', class: 'alf-in alf-narrow' });
        i.value = typeof v === 'number' ? String(v) : ''; el.append(i); read = () => { const s = i.value.trim(); if (!s) return {}; const x = readNumber(s); return { v: x.value, wrong: x.wrong }; }; break;
      }
      case 'date': case 'time': {
        const i = input({ type: item.kind, class: 'alf-in alf-narrow', min: c?.min, max: c?.max });
        i.value = typeof v === 'string' ? v : ''; el.append(i); read = () => (i.validity.badInput ? { wrong: item.kind === 'date' ? 'The date isn’t complete, or there is no such day.' : 'The time isn’t complete.' } : { v: i.value ? i.value.slice(0, item.kind === 'time' ? 5 : 10) : undefined }); break;
      }
      case 'choice': case 'choices': { const l = listed(item.options); el.append(choose(item.kind === 'choices', item.mix && !frozen ? shuffled(l) : l)); break; }
      case 'dropdown': {
        const l = listed(item.options), all = item.mix && !frozen ? shuffled(l) : l, has = Array.isArray(v) ? v[0] : undefined;
        const s = make('select', { class: 'alf-in', ...tied, ...need, ...off }, make('option', { value: '' }, 'Choose'), all.map(([k]) => make('option', { value: `=${k}` }, nameOf(item, 'options', k))), item.other && make('option', { value: 'other' }, 'Other'));
        const t = make('input', { class: 'alf-in', type: 'text', maxlength: '2000', 'aria-label': 'Other, in your own words', autocomplete: 'off', hidden: true });
        s.value = typeof has === 'string' ? `=${has}` : has ? 'other' : ''; if (s.selectedIndex < 0) s.value = ''; if (has?.other) { t.value = has.other; t.hidden = false; }
        s.addEventListener('change', () => { t.hidden = s.value !== 'other'; if (!t.hidden) t.focus(); told(); }); t.addEventListener('input', told);
        first = () => (t.hidden ? s : t); el.append(s, t);
        read = () => (s.value === 'other' ? t.value.trim() ? { v: [{ other: t.value.trim() }] } : { wrong: 'Write what you mean by “Other”, or choose something else.' } : { v: s.value ? [s.value.slice(1)] : undefined });
        break;
      }
      case 'scale': {
        const [from, to] = scaleOf(item), l = Array.from({ length: to - from + 1 }, (_, i) => from + i);
        const box = row(l, 'alf-scale', { name: (x) => `${x}${x === from && item.low ? `, ${item.low}` : x === to && item.high ? `, ${item.high}` : ''}`, draw: (x) => make('span', {}, String(x)) }); if (l.length > 7) box.classList.add('alf-far');
        el.append(box, (item.low || item.high) && make('div', { class: 'alf-ends', 'aria-hidden': 'true' }, make('span', {}, item.low || ''), make('span', {}, item.high || ''))); break;
      }
      case 'rating': { const [, to] = scaleOf(item); el.append(row(Array.from({ length: to }, (_, i) => i + 1), 'alf-stars', { upTo: true, name: (x) => `${x} of ${to} stars`, draw: () => drawn(STAR, 24) })); break; }
      case 'grid': {
        const rows = listed(item.rows), cols = listed(item.cols), all = [], has = v && fits(item, v) ? v : {};
        const box = make('div', { class: 'alf-grid', role: 'group', ...tied }, make('div', { class: 'alf-grid-head', 'aria-hidden': 'true' }, make('span'), cols.map(([c]) => make('span', {}, nameOf(item, 'cols', c)))));
        for (const [r] of rows) box.append(make('div', { class: 'alf-grid-row', role: item.many ? 'group' : 'radiogroup', 'aria-labelledby': `${n}${r}`, ...(item.many ? {} : need) }, make('span', { id: `${n}${r}`, class: 'alf-grid-name' }, nameOf(item, 'rows', r)),
          cols.map(([c]) => { const i = make('input', { type: item.many ? 'checkbox' : 'radio', name: n + r, value: c, ...off }); i.checked = !!has[r]?.includes(c); all.push([r, i]); return make('label', {}, i, make('span', {}, nameOf(item, 'cols', c))); })));
        box.style.setProperty('--cols', cols.length || 1); first = () => { const open = rows.find(([r]) => !all.some(([k, i]) => k === r && i.checked)); return (all.find(([k]) => k === open?.[0]) || all[0])?.[1]; };
        box.addEventListener('change', told); read = () => { const out = {}; for (const [r, i] of all) if (i.checked) (out[r] ??= []).push(i.value); return { v: Object.keys(out).length ? out : undefined }; }; el.append(box); break;
      }
      default:
    }
    // What was chosen by mistake can be taken back where an answer isn't needed. A circle alone can't be emptied again.
    if (!frozen && !item.need && ['choice', 'scale', 'rating', 'grid'].includes(item.kind) && !(item.kind === 'grid' && item.many)) {
      const b = make('button', { class: 'alf-clear', type: 'button', onclick: () => { for (const i of el.querySelectorAll('input')) { if (i.type === 'text') i.value = ''; else i.checked = false; } el.querySelector('.alf-stars, .alf-scale')?.paint(); told(); first()?.focus(); } }, 'Clear');
      reset.show = () => { b.classList.toggle('on', !!el.querySelector('input:checked')); b.tabIndex = b.classList.contains('on') ? 0 : -1; }; el.append(b); reset.show();
    }
    el.append(say);
    let shown = false;
    /** Says what is wrong, or that nothing is. Without `all` a question that is still empty isn't blamed for it. */
    function check(all) {
      const { v: now, wrong } = read(), text = wrong || (now === undefined && !all ? '' : problem(item, now));
      shown = !!text; say.textContent = text; say.hidden = !text; el.classList.toggle('alf-bad', shown);
      for (const i of el.querySelectorAll('input, textarea, select, [role=radiogroup]')) if (text) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid');
      return !text;
    }
    if (!frozen) {
      el.addEventListener('focusout', (e) => { if (el.contains(e.relatedTarget)) return; const look = () => { if (read().v !== undefined) check(); }; if (held) held.push(look); else look(); });
      for (const e of ['input', 'change']) el.addEventListener(e, () => { if (shown) check(true); });
    }
    return { el, id, item, read: () => read(), check, focus: () => { const f = first?.(); (f || el).focus({ preventScroll: true }); el.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' }); } };
  }
  /** A title with a text or a picture, without a question. */
  const note = (doc, id, item) => make('div', { class: 'alf-q alf-note', 'data-id': id }, item.title && make('h3', { class: 'alf-ask' }, item.title), item.about && prose(item.about, 'alf-about'), picture(doc, item.pic, item.alt));

  // ---- the whole form ---------------------------------------------------------------------------------------------------------------------

  /**
   * Shows a form to be filled in. `finish(values)` is called at the end and can give more to show beneath the thanks. If it fails, the
   * answers stay on the screen and it says why.
   */
  function fillIn(host, doc, { title = '', last = 'Done', finish = async () => null, over = null, onchange = () => {} } = {}) {
    const root = make('div', { class: 'alf-fill' }), inner = make('div', { class: 'alf-page' }), live = make('p', { class: 'alf-live', role: 'status' });
    const bar = make('div', { class: 'alf-steps', hidden: true }, make('span', {}), make('div', { class: 'alf-track', 'aria-hidden': 'true' }, make('i')));
    let all, cards, trail, busy, done, begun;
    root.append(bar, inner, live); host.append(root);
    root.addEventListener('pointerdown', () => { if (held) return; const l = held = []; for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => setTimeout(() => { if (held === l) held = null; l.splice(0).forEach((f) => f()); }), { once: true }); }, true);

    const card = (i) => {
      if (cards.has(i)) return cards.get(i);
      const p = all[i], qs = [], head = make(i ? 'h2' : 'h1', { tabindex: '-1' }, p.title || (i ? `Part ${i + 1}` : title || 'Form')), says = make('p', { class: 'alf-wrong', role: 'alert', hidden: true });
      const el = make('div', { class: 'alf-part' }, make('header', {}, head, p.about && prose(p.about, 'alf-about'), picture(doc, p.pic, p.alt)), p.items.map(([id, o]) => { if (!FAMILY[o.kind]) return note(doc, id, o); const q = question(doc, id, o, { changed: () => { begun = true; says.hidden = true; foot(); steps(); onchange(); } }); qs.push(q); return q.el; }));
      if (p.items.some(([, o]) => o.need)) el.firstChild.append(make('p', { class: 'alf-hint' }, 'Questions with a * need an answer.'));
      const back = make('button', { class: 'quiet', type: 'button', onclick: () => { trail.pop(); show(-1); } }, 'Back'), next = make('button', { class: 'solid', type: 'button', onclick: () => go(i) });
      const again = make('button', { class: 'quiet alf-over', type: 'button', onclick: () => { if (again.dataset.sure) { reset(); return; } again.dataset.sure = '1'; again.textContent = 'Clear all answers?'; setTimeout(() => { delete again.dataset.sure; again.textContent = 'Start over'; }, 4000); } }, 'Start over');
      const foot = () => { next.textContent = after(all, i, values(false)) < 0 ? last : 'Next'; again.hidden = !begun; };
      el.append(says, make('div', { class: 'alf-foot' }, i !== trail[0] && back, next, again));
      const c = { el, qs, head, says, foot, next }; cards.set(i, c); foot();
      return c;
    };
    /** The answers so far. At the end only those count that are on the way somebody took, but none of the others are forgotten. */
    function values(only = true) { const out = {}; for (const [i, c] of cards) if (!only || trail.includes(i)) for (const q of c.qs) { const { v } = q.read(); if (v !== undefined) out[q.id] = v; } return out; }
    function steps() {
      const i = trail[trail.length - 1], ahead = way(all, values(false), i).length - 1, n = trail.length, of = n + ahead;
      bar.hidden = done || all.length < 2; bar.firstChild.textContent = `Part ${n} of ${of}`; bar.querySelector('i').style.width = `${(n - 1) / of * 100}%`;
    }
    function show(way = 0) {
      const i = trail[trail.length - 1], c = card(i);
      c.foot(); steps(); inner.replaceChildren(c.el);
      if (!way) return;
      root.scrollIntoView({ block: 'start' }); c.head.focus({ preventScroll: true }); live.textContent = bar.firstChild.textContent;
      if (!still()) c.el.animate([{ opacity: 0, transform: `translateX(${way * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    async function go(i) {
      if (busy) return;
      const c = cards.get(i), bad = c.qs.filter((q) => !q.check(true));
      if (bad.length) { c.says.hidden = false; c.says.textContent = bad.length === 1 ? 'One answer needs another look.' : `${bad.length} answers need another look.`; bad[0].focus(); return; }
      const to = after(all, i, values());
      if (to >= 0) { trail.push(to); show(1); return; }
      busy = true; c.next.disabled = true;
      const v = values();
      let more;
      try { more = await finish(v); } catch (e) { c.says.hidden = false; c.says.textContent = e.message; busy = false; c.next.disabled = false; return; }
      busy = false; c.next.disabled = false; begun = false; end(v, more);
    }
    function end(v, more) {
      done = true; steps();
      const head = make('h1', { tabindex: '-1' }, 'Thank you'), f = doc.form;
      inner.replaceChildren(make('div', { class: 'alf-part alf-end' }, make('header', {}, head, f.thanks && prose(f.thanks, 'alf-about')), f.quiz && f.show && marks(doc, v), more, over && make('div', { class: 'alf-foot' }, make('button', { class: 'solid', type: 'button', onclick: reset }, over))));
      root.scrollIntoView({ block: 'start' }); head.focus({ preventScroll: true });
    }
    function reset() { all = parts(doc); cards = new Map(); trail = [0]; busy = done = begun = false; live.textContent = ''; show(0); root.scrollIntoView({ block: 'start' }); }
    /** Back to the answers after they were handed in, to change them. */
    function edit() { done = false; trail = [0]; for (const c of cards.values()) c.foot(); show(-1); }
    reset();
    return { el: root, values, reset, edit, get begun() { return begun; }, get done() { return done; }, focus: () => cards.get(trail[trail.length - 1])?.head.focus({ preventScroll: true }), end: () => root.remove() };
  }
  /** The points at the end of a quiz, with what would have been right. */
  function marks(doc, v) {
    const { got, of } = Forms.score(doc, v), all = parts(doc);
    if (!of) return null;
    return make('div', { class: 'alf-marks' }, make('p', { class: 'alf-points' }, `You have ${got} of ${Forms.plural(of, 'point')}.`), way(all, v).flatMap((i) => all[i].items).filter(([, o]) => isScored(o)).map(([id, o]) => {
      const ok = isRight(o, v[id]);
      return make('div', { class: `alf-mark ${ok ? 'ok' : 'no'}` }, make('h3', {}, titleOf(o)), make('p', {}, make('b', {}, ok ? 'Right' : 'Not right'), v[id] === undefined ? 'No answer' : inWords(o, v[id])), !ok && make('p', { class: 'alf-faint' }, `Right would be ${rightWords(o)}`), o.why && prose(o.why, 'alf-about'));
    }));
  }
  const rightWords = (o) => (FAMILY[o.kind] === 'choice' ? inWords(o, o.right) : o.right.map((r) => (typeof r === 'number' ? String(r) : inWords(o, r))).join(' or '));

  Object.assign(Forms, { question, note, fillIn, prose, picture, rightWords, drawn, STAR });

  Forms.STYLE = `
.alf-fill { container-type: inline-size; min-height: 100%; background: var(--main); color: var(--ink); font-size: 16px; line-height: 1.5; overflow-wrap: anywhere; }
.alf-page { width: min(100%, 712px); margin: 0 auto; padding: 56px 36px 96px; }
.alf-part > header { margin-bottom: 40px; }
.alf-part :is(h1, h2) { font-weight: 400; letter-spacing: -.02em; line-height: 1.25; outline: 0; }
.alf-part h1 { font-size: 32px; } .alf-part h2 { font-size: 26px; }
.alf-about { color: var(--mid); white-space: normal; } .alf-part > header .alf-about { margin-top: 10px; }
.alf-about a, .alf-sent a { color: var(--accent); text-underline-offset: 3px; }
.alf-hint { color: var(--dim); font-size: 14px; margin-top: 14px; }
.alf-faint { color: var(--dim); font-style: normal; }
.alf-need { color: var(--red); }
.alf-q { position: relative; margin: 0 0 38px; }
.alf-q > .alf-about { font-size: 15px; margin-top: 2px; }
.alf-ask { font-size: 17px; font-weight: 500; letter-spacing: -.01em; line-height: 1.4; }
.alf-q > :is(.alf-in, .alf-options, .alf-scale, .alf-stars, .alf-grid) { margin-top: 14px; }
.alf-pic { display: block; max-width: 100%; max-height: 440px; border-radius: 14px; margin-top: 16px; }
.alf-in { display: block; width: 100%; min-height: 46px; padding: 10px 15px; border: 0; border-radius: 13px; background: var(--main); color: inherit; font: inherit; box-shadow: inset 0 0 0 1px light-dark(#c9c9c9, #4a4a4a); outline: 0; appearance: none; transition: box-shadow .12s; }
.alf-in:hover { box-shadow: inset 0 0 0 1px var(--dim); }
.alf-in:focus { box-shadow: inset 0 0 0 2px var(--accent); }
.alf-in + .alf-in { margin-top: 10px; }
.alf-in option { background: var(--main); color: var(--ink); }
.alf-narrow { width: min(100%, 240px); }
textarea.alf-in { resize: none; line-height: 1.5; }
select.alf-in { cursor: pointer; padding-right: 40px; background: var(--main) linear-gradient(45deg, #0000 50%, var(--dim) 50%) no-repeat calc(100% - 21px) 55% / 6px 6px; background-image: linear-gradient(45deg, #0000 50%, var(--dim) 50%), linear-gradient(-45deg, #0000 50%, var(--dim) 50%); background-position: calc(100% - 21px) 55%, calc(100% - 15px) 55%; }
.alf-fill input:is([type=radio], [type=checkbox]) { width: 19px; height: 19px; margin: 0; flex: none; accent-color: var(--accent); cursor: pointer; }
.alf-options { display: grid; gap: 2px; margin-inline: -12px; }
.alf-option { display: flex; align-items: center; gap: 13px; min-height: 46px; padding: 9px 12px; border-radius: 13px; cursor: pointer; transition: background .12s; }
.alf-option:hover, .alf-option:has(input:focus-visible) { background: var(--hover); }
.alf-option > span { min-width: 0; }
.alf-own { cursor: default; padding-block: 4px; } .alf-own > label { display: flex; align-items: center; gap: 13px; cursor: pointer; padding: 6px 0; } .alf-own .alf-in { flex: 1; width: 40px; min-height: 38px; padding-block: 6px; }
.alf-scale { display: flex; gap: 6px; }
.alf-scale label { position: relative; flex: 1; min-width: 0; max-width: 78px; min-height: 46px; display: grid; place-items: center; border-radius: 13px; box-shadow: inset 0 0 0 1px light-dark(#c9c9c9, #4a4a4a); cursor: pointer; font-variant-numeric: tabular-nums; transition: background .12s, color .12s, box-shadow .12s; }
.alf-scale label:hover { background: var(--hover); box-shadow: inset 0 0 0 1px var(--dim); }
.alf-scale label.on { background: var(--accent); color: var(--main); box-shadow: none; font-weight: 500; }
.alf-fill :is(.alf-scale, .alf-stars) input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; }
:is(.alf-scale, .alf-stars) label:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.alf-ends { display: flex; justify-content: space-between; gap: 24px; color: var(--mid); font-size: 14px; margin-top: 8px; } .alf-ends span:last-child { text-align: right; }
.alf-stars { display: flex; flex-wrap: wrap; gap: 2px; margin-left: -7px; }
.alf-stars label { position: relative; width: 46px; height: 46px; display: grid; place-items: center; border-radius: 13px; cursor: pointer; }
.alf-stars svg { width: 30px; height: 30px; fill: none; stroke: light-dark(#9a9a9a, #777); stroke-width: 1.5; stroke-linejoin: round; transition: fill .12s, stroke .12s, transform .15s; }
.alf-stars label.on svg { fill: var(--accent); stroke: var(--accent); }
.alf-stars label:hover svg { transform: scale(1.1); stroke: var(--accent); }
.alf-grid-head, .alf-grid-row { display: grid; grid-template-columns: minmax(96px, 1.5fr) repeat(var(--cols), minmax(0, 1fr)); align-items: center; }
.alf-grid-head { color: var(--mid); font-size: 14px; line-height: 1.3; text-align: center; padding-bottom: 8px; align-items: end; } .alf-grid-head span { padding: 0 4px; }
.alf-grid-row { border-top: 1px solid var(--line); min-height: 50px; } .alf-grid-row > label { align-self: stretch; display: grid; place-items: center; cursor: pointer; border-radius: 10px; } .alf-grid-row > label:hover { background: var(--hover); }
.alf-grid-row label span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.alf-grid-name { padding: 10px 10px 10px 0; }
.alf-wrong { display: flex; gap: 8px; color: var(--red); font-size: 15px; margin-top: 10px; } .alf-q > .alf-wrong::before { content: '!'; flex: none; width: 18px; height: 18px; margin-top: 2px; border-radius: 50%; background: var(--red); color: var(--main); font-size: 12px; font-weight: 600; line-height: 18px; text-align: center; }
.alf-bad > .alf-in { box-shadow: inset 0 0 0 2px var(--red); }
.alf-clear { position: absolute; right: -10px; top: -3px; padding: 4px 10px; border: 0; border-radius: 99px; background: none; color: var(--dim); font: inherit; font-size: 14px; cursor: pointer; opacity: 0; pointer-events: none; transition: opacity .15s; } .alf-clear.on { opacity: 1; pointer-events: auto; } .alf-clear:hover { background: var(--on); color: var(--ink); }
.alf-q:has(> .alf-clear.on) .alf-ask { padding-right: 56px; }
.alf-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 44px; } .alf-foot button { font-size: 16px; padding: 11px 22px; } .alf-foot .solid { padding-inline: 28px; } .alf-foot .alf-over { margin-left: auto; font-size: 14px; }
.alf-foot .quiet:first-child { margin-left: -14px; }
.alf-steps { position: sticky; top: 0; z-index: 2; background: var(--main); color: var(--dim); font-size: 13px; }
.alf-steps > span { position: absolute; left: 0; right: 0; top: 14px; width: min(100%, 712px); margin: 0 auto; padding: 0 36px; }
.alf-track { height: 3px; background: var(--on); } .alf-track i { display: block; height: 100%; width: 0; background: var(--accent); border-radius: 0 3px 3px 0; transition: width .25s cubic-bezier(.2,.8,.2,1); }
.alf-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.alf-end > header { margin-bottom: 26px; }
.alf-marks { margin-top: 8px; } .alf-points { font-size: 20px; letter-spacing: -.01em; margin-bottom: 20px; }
.alf-mark { padding: 16px 0; border-top: 1px solid var(--line); } .alf-mark h3 { font-size: 16px; font-weight: 500; } .alf-mark b { font-weight: 500; margin-right: 10px; } .alf-mark.ok b { color: var(--accent); } .alf-mark.no b { color: var(--red); }
@container (max-width: 600px) {
  .alf-page { padding: 40px 20px 72px; } .alf-steps > span { padding: 0 20px; } .alf-part > header { margin-bottom: 32px; }
  .alf-part h1 { font-size: 27px; } .alf-part h2 { font-size: 23px; }
  .alf-scale { gap: 5px; } .alf-far { display: grid; grid-template-columns: repeat(6, 1fr); } .alf-far label { max-width: none; }
  .alf-grid-head { display: none; } .alf-grid-row { display: block; padding: 12px 0 6px; } .alf-grid-name { display: block; padding: 0 0 4px; font-weight: 500; }
  .alf-grid-row > label { display: flex; align-items: center; justify-content: flex-start; gap: 13px; min-height: 44px; margin-inline: -10px; padding: 6px 10px; } .alf-grid-row label span { position: static; width: auto; height: auto; clip-path: none; }
}
@media (hover: none) { .alf-option:hover, .alf-grid-row > label:hover, .alf-clear:hover { background: none; } .alf-scale label:not(.on):hover { background: none; box-shadow: inset 0 0 0 1px light-dark(#c9c9c9, #4a4a4a); } .alf-stars label:hover svg { transform: none; } .alf-stars label:not(.on):hover svg { stroke: light-dark(#9a9a9a, #777); } }
@media (pointer: coarse) { .alf-clear { top: -13px; min-height: 44px; min-width: 48px; } .alf-own .alf-in, .alf-foot button { min-height: 46px; } .alf-grid-row > label { min-height: 48px; } }
@media (prefers-reduced-motion: reduce) { .alf-fill * { transition: none !important; animation: none !important; } }
`;
});
