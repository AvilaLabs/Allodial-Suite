// What a note looks like: its lines, its pictures and drawings, and the card on the board. `h`, `svg`, `line` and ICON are from
// ../art.js. What is in a note only ever becomes text, or an attribute that was checked.
'use strict';
(() => {
  const N = Notes, F = N.format, E = N.edit, S = N.find;
  const p = (d, more = '') => svg(20, `<path ${line} d="${d}"/>${more}`), dots = (...at) => `<g fill="currentColor">${at.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.15"/>`).join('')}</g>`;
  const thick = line.replace('1.6', '2');
  const DRAW = {
    note: p('M4 3.5h12v9l-4 4H4zM16 12.5h-4v4'), remind: p('M5.2 13.8h9.6c-1-1.2-1.3-2.4-1.3-4.6a3.5 3.5 0 0 0-7 0c0 2.2-.3 3.4-1.3 4.6ZM8.6 16.3c.8.7 2 .7 2.8 0M10 5.6V3.8'), label: p('M3.5 4.5h6l7 7-5 5-7-7z', dots([6.7, 7.6])), away: p('M3 4h14v3.6H3zM4.2 7.6V16h11.6V7.6M8 10.8h4'), gone: ICON.deleted, edit: p('M4 16l.8-3.6L13 4.2a1.6 1.6 0 0 1 2.3 0l.5.5a1.6 1.6 0 0 1 0 2.3L7.6 15.2zM11.5 5.7l2.8 2.8'),
    pin: p('M7 3.2h6M7.8 3.2v5L5.4 11h9.2l-2.4-2.8v-5M10 11v5.8'), pinned: svg(20, `<path ${line} fill="currentColor" d="M7.8 3.2v5L5.4 11h9.2l-2.4-2.8v-5z"/><path ${line} d="M7 3.2h6M10 11v5.8"/>`),
    check: p('M10.5 5.6h6.5M10.5 14.4h6.5M3 5.6l1.7 1.7 3-3.4M3 14.4l1.7 1.7 3-3.4'), picture: p('M3 4h14v12H3zM3 13.5l4-4 3.5 3.5 2-2 4.5 4', dots([12.8, 7.4])), draw: p('M3.4 14.6c2-6 4.4-9.6 6-8.6 2 1.3-3.6 7.4-1.6 8.4 1.8.9 4-4 5.4-3.2 1.2.7-.6 2.7.4 3.2.7.3 1.8-.3 2.8-1.2'),
    colour: p('M10 3.2c2.6 3 4.6 5.4 4.6 8a4.6 4.6 0 0 1-9.2 0c0-2.6 2-5 4.6-8Z'), text: p('M3.4 15.5 7 5.5l3.6 10M4.6 12.2h4.8M12.6 15.5l2.2-6 2.2 6M13.3 13.6h3'),
    bold: svg(20, `<path ${thick} d="M6.3 4.3h4.2a2.7 2.7 0 0 1 0 5.4H6.3zM6.3 9.7h4.9a3 3 0 0 1 0 6H6.3z"/>`), italic: p('M8.6 4.4h5M6.4 15.6h5M11.6 4.4l-3.2 11.2'), underline: p('M6 3.8v5.4a4 4 0 0 0 8 0V3.8M5 16.6h10'), strike: p('M4 10h12M13.4 6.4c-.4-1.6-1.7-2.4-3.4-2.4-2 0-3.4 1-3.4 2.6 0 .7.2 1.2.6 1.7M6.4 13.2c.3 1.8 1.7 2.8 3.6 2.8 2.1 0 3.6-1 3.6-2.8 0-.5-.1-.9-.3-1.3'),
    link: p('M8.6 11.4a3 3 0 0 0 4.3 0l2.6-2.6a3 3 0 0 0-4.3-4.3l-1 1M11.4 8.6a3 3 0 0 0-4.3 0l-2.6 2.6a3 3 0 0 0 4.3 4.3l1-1'), h1: p('M3.4 4.6v10.8M10 4.6v10.8M3.4 10H10M13.4 8.2l2.2-1.4v8.6'), h2: p('M3.4 4.6v10.8M9.4 4.6v10.8M3.4 10h6M12.6 8.6c.2-2.4 3.9-2.2 3.9.2 0 2-3.9 4-3.9 6.6h4.1'),
    bullet: p('M8 5h9M8 10h9M8 15h9', dots([4, 5], [4, 10], [4, 15])), number: p('M9 5h8M9 10h8M9 15h8M3.4 4.4 4.6 3.6v3.6M3.2 12.4c.4-.9 2-.8 2 .3 0 1-2 1.6-2 2.7h2.2'), undo: p('M4 8h8a4 4 0 0 1 0 8H8M4 8l3.5-3.5M4 8l3.5 3.5'), redo: p('M16 8H8a4 4 0 0 0 0 8h4M16 8l-3.5-3.5M16 8l-3.5 3.5'),
    leave: p('M12 5 7 10l5 5'), back: p('M4 8h8a4 4 0 0 1 0 8H7M4 8l3.5-3.5M4 8l3.5 3.5'), few: p('M3.5 6h13M6 10h8M8.5 14h3'), columns: p('M3 3h5.6v8H3zM11.4 3H17v4.4h-5.6zM3 13.6h5.6V17H3zM11.4 10H17v7h-5.6z'), grip: svg(20, dots([8, 5.5], [12, 5.5], [8, 10], [12, 10], [8, 14.5], [12, 14.5])), tick: p('m4.5 10.5 3.6 3.6 7.4-8'), down: p('m5.5 7.8 4.5 4.6 4.5-4.6'), up: p('m5.5 12.4 4.5-4.6 4.5 4.6'),
    pen: p('M5 15.4 4.4 16l.4-2.4 8-8 2 2-8 8zM11.4 7l2 2'), rub: p('m8.4 15.6-4-4a1 1 0 0 1 0-1.4l5.8-5.8a1 1 0 0 1 1.4 0l4 4a1 1 0 0 1 0 1.4l-5.8 5.8zM7.2 7.4l5.4 5.4M8 15.6h8'), menu: p('M3.5 5.5h13M3.5 10h13M3.5 14.5h13'), doc: p('M5 3h7l3.5 3.5V17H5zM12 3v3.5h3.5M7.6 10h5M7.6 13h5'), copy: p('M7 7h9.5v9.5H7zM13 7V3.5H3.5V13H7'),
  };
  const pic = (name) => h('span', { class: 'icon', html: DRAW[name] || ICON[name] });
  /** A round button with a drawing in it. */
  /** Whether fingers are what this is mostly used with. Then nothing is said about keys, and the keyboard only comes when somebody wants to type. */
  const touch = () => matchMedia('(pointer: coarse)').matches;
  const knob = (name, label, act, o = {}) => h('button', { type: 'button', class: 'nt-knob', 'aria-label': label, title: o.keys && !touch() ? `${label}  ${o.keys}` : label, onclick: act, ...o.more }, pic(name));

  // ---- letters ---------------------------------------------------------------------------------------------------------------

  /** Text with its looks. `words` are what was looked for, and they are marked. */
  function letters(runs, words = []) {
    const out = [], hits = words.length ? S.marks(F.plain(runs), words) : [];
    let at = 0;
    for (const r of runs) {
      const cls = Object.keys(r.a).filter((k) => 'bius'.includes(k)).join(' '), kids = [];
      let i = 0;
      for (const [a, z] of hits) {
        const from = Math.max(a - at, i), to = Math.min(z - at, r.t.length);
        if (from >= to) continue;
        if (from > i) kids.push(r.t.slice(i, from));
        kids.push(h('mark', {}, r.t.slice(from, to)));
        i = to;
      }
      if (i < r.t.length) kids.push(r.t.slice(i));
      out.push(...(r.a.link ? [h('a', { class: cls || null, href: r.a.link, target: '_blank', rel: 'noopener noreferrer', draggable: 'false' }, kids)] : cls ? [h('span', { class: cls }, kids)] : kids));
      at += r.t.length;
    }
    return out;
  }
  const KIND = new Set(F.KINDS), kindOf = (l) => (KIND.has(l.a.is) ? l.a.is : 'text');

  // ---- pictures and drawings -----------------------------------------------------------------------------------------------------

  const SVG = 'http://www.w3.org/2000/svg';
  function stroke(s) {
    const [c, w] = s.split(' '), e = document.createElementNS(SVG, 'path');
    e.setAttribute('class', `ink-${F.INKS.includes(c) ? c : 'ink'}`); e.setAttribute('stroke-width', w); e.setAttribute('d', N.convert.path(s));
    return e;
  }
  const parts = new WeakMap();
  /** The part of the paper that was drawn on, so that a small drawing isn't lost on a large sheet. */
  function partOf(m) {
    let b = parts.get(m);
    if (b) return b;
    let [l, t, r, d] = [m.w, m.h, 0, 0];
    for (const s of m.strokes) { const { width, points } = N.pens.read(s); for (const [x, y] of points) { l = Math.min(l, x - width); r = Math.max(r, x + width); t = Math.min(t, y - width); d = Math.max(d, y + width); } }
    if (r < l || d < t) [l, t, r, d] = [0, 0, m.w, m.h];
    const pad = 36, wide = Math.max(420, r - l + 2 * pad), tall = Math.max(wide * 0.36, d - t + 2 * pad);
    parts.set(m, b = { x: Math.round((l + r - wide) / 2), y: Math.round((t + d - tall) / 2), w: Math.round(wide), h: Math.round(tall) });
    return b;
  }
  function drawing(m) {
    const e = document.createElementNS(SVG, 'svg'), b = partOf(m);
    e.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`); e.setAttribute('class', 'nt-ink'); e.setAttribute('role', 'img'); e.setAttribute('aria-label', 'A drawing');
    e.append(...m.strokes.map(stroke));
    return e;
  }
  const seen = (m) => !m.odd;
  function media(m, url) {
    const { w, h: tall } = m.draw ? partOf(m) : m;
    return h('div', { class: `nt-pic${m.draw ? ' drawn' : w > tall * 1.2 ? ' wide' : ''}`, style: `aspect-ratio:${w}/${tall}` }, m.draw ? drawing(m) : h('img', { src: url(m.pic) || null, alt: m.alt || 'A picture', draggable: 'false', decoding: 'async' }));
  }

  // ---- times ---------------------------------------------------------------------------------------------------------------------------

  const hour = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  /** A day as people say it. */
  function daySays(d, now = new Date()) {
    const far = Math.round((new Date(d).setHours(12, 0, 0, 0) - new Date(now).setHours(12, 0, 0, 0)) / 864e5);
    if (Math.abs(far) < 2) return ['Yesterday', 'Today', 'Tomorrow'][far + 1];
    if (far > 1 && far < 7) return d.toLocaleDateString([], { weekday: 'long' });
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  }
  const timeSays = (d, now) => `${daySays(d, now)}, ${hour(d)}`;
  const EVERY = { day: 'every day', week: 'every week', month: 'every month', year: 'every year' };
  const remindSays = (r, now) => timeSays(S.fromClock(r.at), now) + (EVERY[r.every] ? `, ${EVERY[r.every]}` : '');

  // ---- the card --------------------------------------------------------------------------------------------------------------------------

  const LINES = 14, LETTERS = 700;
  /** Where a card begins to show the text, so that something that was found further down is on it. */
  function startOf(n, words) {
    if (!words.length) return 0;
    const all = E.shown(n.body, true).filter((l) => l.id), hit = all.findIndex((l) => S.marks(F.plain(l.runs), words).length);
    return hit > 7 ? hit - 1 : 0;
  }
  function chips(n, app) {
    const now = new Date(app.now()), out = [];
    if (n.remind) out.push(h('span', { class: `nt-chip${S.isDue(n, now) ? ' due' : n.remind.done ? ' past' : ''}` }, pic('remind'), h('span', {}, timeSays(S.fromClock(n.remind.at), now))));
    for (const id of n.labels.slice(0, 4)) out.push(h('span', { class: 'nt-chip' }, h('span', {}, app.board.labels.get(id) || '')));
    return out;
  }
  /** Everything a card shows. It has no actions of its own, as the board listens for all of them. */
  function card(n, app, words = []) {
    const pics = n.media.filter(seen), from = startOf(n, words), body = [], all = E.shown(n.body, true), nums = n.body.some((l) => l.a.is === 'number') ? E.numbers(n.body) : null;
    let room = LETTERS, lines = 0, cut = false, skip = from, last = all.length;
    while (last && all[last - 1].id && !all[last - 1].runs.length && !all[last - 1].a.is) last--;
    if (from) body.push(h('div', { class: 'ln more' }, '…'));
    for (const l of all.slice(0, last)) {
      if (skip && l.id) { skip--; continue; }
      if (lines >= LINES || room <= 0) { cut = true; break; }
      if (l.fold) { body.push(h('div', { class: 'ln fold' }, `${l.fold} ticked`)); lines++; continue; }
      const long = F.length(l.runs), runs = long > room ? F.slice(l.runs, 0, room) : l.runs, kind = kindOf(l);
      const e = h('div', { class: `ln ${kind}${l.a.done ? ' done' : ''}`, style: l.a.in ? `--in:${l.a.in}` : null, dir: 'auto', 'data-n': nums?.get(l.id) ? `${nums.get(l.id)}.` : null }, letters(runs, words));
      if (kind === 'check') e.prepend(h('button', { type: 'button', class: 'nt-box', role: 'checkbox', 'aria-checked': String(!!l.a.done), 'aria-label': F.plain(l.runs).slice(0, 80) || 'Empty item', tabindex: -1, 'data-tick': l.id }));
      body.push(e);
      room -= long; lines += 1 + Math.floor(long / 40);
      if (long > runs.reduce((k, r) => k + r.t.length, 0)) cut = true;
    }
    const foot = chips(n, app), away = n.gone || app.readonly;
    const e = h('article', { class: `nt-card${cut ? ' cut' : ''}`, 'data-id': n.id, 'data-color': F.COLOURS.includes(n.color) ? n.color : null, tabindex: -1 },
      pics.length ? h('div', { class: 'nt-pics' }, media(pics[0], app.url), pics.length > 1 && h('div', { class: 'nt-more' }, pics.slice(1, 4).map((m, i) => h('div', { class: 'small' }, media(m, app.url), i === 2 && pics.length > 4 && h('b', {}, `+${pics.length - 3}`))))) : null,
      n.title && h('h3', { dir: 'auto' }, letters([F.run(n.title)], words)),
      body.length ? h('div', { class: 'nt-text' }, body) : null,
      !n.title && !body.length && !pics.length && h('p', { class: 'nt-none' }, 'Empty note'),
      foot.length ? h('div', { class: 'nt-chips' }, foot) : null,
      app.readonly ? null : h('button', { type: 'button', class: 'nt-pick', 'aria-label': 'Select', title: 'Select', tabindex: -1, 'data-act': 'pick' }, pic('tick')),
      away ? null : h('div', { class: 'nt-acts' }, [['away', n.away ? 'Take out of the archive' : 'Archive'], ['more', 'More'], ['pin', n.pin ? 'Unpin' : 'Pin']].map(([k, label]) => h('button', { type: 'button', class: `nt-knob${k === 'pin' && n.pin ? ' on' : ''}`, 'aria-label': label, title: label, tabindex: -1, 'data-act': k }, pic(k === 'pin' && n.pin ? 'pinned' : k)))));
    e.setAttribute('aria-label', [F.nameOfNote(n), n.pin && 'pinned', n.remind && `reminder ${remindSays(n.remind, new Date(app.now()))}`, F.factsOf(n).boxes && `${F.factsOf(n).done} of ${F.factsOf(n).boxes} ticked`].filter(Boolean).join(', ') || 'Empty note');
    return e;
  }

  N.draw = { DRAW, touch, pic, knob, letters, kindOf, stroke, drawing, media, seen, hour, daySays, timeSays, remindSays, EVERY, startOf, chips, card };
})();
