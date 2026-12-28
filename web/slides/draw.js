// Draws slides as elements of the page: in the editor, as small pictures, on paper and on the wall it is always this. What is in a
// file only becomes text, numbers in styles, and outlines made of numbers. An element isn't made again if its object is still the same.
'use strict';
(() => {
  const F = Slides.format, T = Slides.themes, G = Slides.forms, E = Slides.edit, NS = 'http://www.w3.org/2000/svg';
  const el = (tag, name, ...kids) => { const e = document.createElement(tag); if (name) e.className = name; e.append(...kids.filter((k) => k != null)); return e; };
  const sv = (tag, at = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in at) if (at[k] != null) e.setAttribute(k, at[k]); e.append(...kids); return e; };
  let count = 0;
  /** Puts these into an element and takes everything else out. What is there already isn't moved, so it keeps the keyboard. */
  function sync(e, kids) {
    const want = new Set(kids);
    for (const c of [...e.childNodes]) if (!want.has(c)) c.remove();
    let at = e.firstChild;
    for (const k of kids) if (k === at) at = at.nextSibling; else e.insertBefore(k, at);
  }

  /** A fill as a style of the page. */
  const cssFill = (deck, f) => (!f || f === 'none' ? 'transparent' : Array.isArray(f) ? `linear-gradient(${f[0]}deg, ${f.slice(1).map((c) => T.colour(deck, c)).join(', ')})` : T.colour(deck, f));
  /** A fill as an attribute of a drawing. Colours that run into each other need a definition beside it. */
  function paintOf(deck, f, svg, w, h) {
    if (!f || f === 'none') return 'none';
    if (!Array.isArray(f)) return T.colour(deck, f);
    const id = `sl-g${++count}`, r = (f[0] - 90) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), long = Math.abs(w * c) + Math.abs(h * s), l = f.slice(1);
    svg.append(sv('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: w / 2 - c * long / 2, y1: h / 2 - s * long / 2, x2: w / 2 + c * long / 2, y2: h / 2 + s * long / 2 }, ...l.map((v, i) => sv('stop', { offset: i / (l.length - 1), 'stop-color': T.colour(deck, v) }))));
    return `url(#${id})`;
  }
  const DASH = { dash: (t) => `${t * 3.2} ${t * 2.4}`, dot: (t) => `0.01 ${t * 2.2}` };
  const strokeOf = (deck, a, usual) => { const c = a.stroke || usual, t = a.thick ?? 1.5; return !c || c === 'none' || !t ? {} : { stroke: T.colour(deck, c), 'stroke-width': t, 'stroke-linejoin': 'round', ...(a.dash ? { 'stroke-dasharray': DASH[a.dash](t), ...(a.dash === 'dot' ? { 'stroke-linecap': 'round' } : {}) } : {}) }; };

  // ---- text -------------------------------------------------------------------------------------------------------------

  const SIGNS = ['•', '–', '•', '–', '•', '–', '•', '–', '•'];
  const heavy = (s, bold) => (bold === undefined ? s.weight : bold ? (s.weight >= 600 ? 900 : 700) : 400);
  /** Paragraphs as elements. `e.b` of each is the paragraph it shows. */
  function para(deck, s, p, number, live) {
    const e = el('div', 'sl-p'), base = T.sizeAt(s, p.a.level), first = p.runs[0]?.a.pt || base, st = e.style, deep = (p.a.level || 0) + (p.a.list ? 1 : 0);
    e.b = p; e.dataset.id = p.id;
    st.fontSize = `calc(var(--k, 1) * ${first}px)`;
    const align = p.a.align || s.align;
    if (align !== 'left') st.textAlign = align;
    st.lineHeight = p.a.line || s.line;
    const above = p.a.above ?? s.above, below = p.a.below ?? s.below;
    if (above) st.paddingTop = `calc(var(--k, 1) * ${above}px)`;
    if (below) st.paddingBottom = `calc(var(--k, 1) * ${below}px)`;
    if (deep) st.paddingInlineStart = `${deep * 1.15}em`;
    if (p.a.list) { e.dataset.sign = p.a.list === 'number' ? number || '1.' : p.a.sign || SIGNS[p.a.level || 0]; e.classList.add(p.a.list); if (p.a.level) e.setAttribute('aria-level', p.a.level + 1); }
    for (const r of p.runs) {
      const a = r.a, x = el(live && a.link ? 'a' : 'span', a.link ? 'sl-link' : ''), y = x.style;
      x.textContent = r.t;
      if (a.pt && a.pt !== first) y.fontSize = `calc(var(--k, 1) * ${a.pt}px)`;
      if (a.bold !== undefined) y.fontWeight = heavy(s, a.bold);
      if (a.slant !== undefined) y.fontStyle = a.slant ? 'italic' : 'normal';
      const line = [a.u && 'underline', a.s && 'line-through'].filter(Boolean).join(' ');
      if (line) y.textDecoration = line;
      if (a.ink) y.color = T.colour(deck, a.ink);
      if (a.mark) { y.backgroundColor = a.mark; if (!a.ink) y.color = '#111111'; }
      if (a.face) y.fontFamily = T.css(a.face);
      if (a.up) x.classList.add(a.up);
      if (live && a.link) { if (a.link[0] === '#') x.dataset.to = a.link.slice(1); else Object.assign(x, { href: a.link, target: '_blank', rel: 'noopener noreferrer' }); }
      e.append(x);
    }
    if (!p.runs.length || F.plain([p]).endsWith('\n')) { const b = el('br'); b.dataset.fill = ''; e.append(b); }
    return e;
  }
  function dress(e, deck, s) {
    const st = e.style;
    st.fontFamily = T.css(s.face); st.fontWeight = s.weight; st.color = T.colour(deck, s.ink); st.letterSpacing = s.track ? `${s.track}em` : '';
    st.fontStyle = s.i ? 'italic' : ''; st.textDecoration = s.u ? 'underline' : ''; st.textTransform = s.upper ? 'uppercase' : '';
    st.setProperty('--dot', T.colour(deck, s.dot));
  }
  /** Brings the paragraphs in an element in line with the text. Those that are still the same stay. */
  function paras(into, deck, s, text, live) {
    const numbers = F.edit.numbers(text), had = new Map([...into.children].map((c) => [c.b?.id, c])), key = into.styleKey;
    let at = into.firstChild;
    for (const p of text) {
      let e = had.get(p.id);
      const n = numbers.get(p.id);
      if (!e || e.b !== p || e.n !== n || e.key !== key) { const f = para(deck, s, p, n, live); f.n = n; f.key = key; if (e) { if (e === at) at = f; e.replaceWith(f); } e = f; }
      had.delete(p.id);
      if (e === at) at = at.nextSibling; else into.insertBefore(e, at);
    }
    for (const e of had.values()) e.remove();
  }

  // ---- objects --------------------------------------------------------------------------------------------------------------

  /** How the text in a cell looks. A cell with a colour gets letters that can be read on it. */
  function cellStyle(deck, slide, o, r, c) {
    const s = T.styleOf(deck, slide, { ...o, a: { ...o.a, role: undefined } }), t = o.table, look = t.rows[r].looks?.[t.cols[c].id] || {}, head = t.a.head && r === 0;
    const back = look.paint;
    return { ...s, size: 16, line: 1.25, pad: [9, 6, 9, 6], fit: 'none', weight: head ? 600 : 400, ink: back ? T.inkOn(deck, back) : s.ink, across: look.across || 'top' };
  }
  const frameOf = (t) => JSON.stringify([t.a, t.cols, t.rows.map((r) => [r.id, r.a, r.looks])]);
  function drawTable(e, deck, slide, o, live, fresh) {
    const now = e.grid?.parentNode === e && !fresh ? e.o?.table : null, look = frameOf(o.table);
    if (now && e.look === look && !F.edit.regionsOf(now) && !F.edit.regionsOf(o.table)) { // only the words are other ones
      for (const td of e.grid.querySelectorAll('td')) { const [r, c] = td.cell, text = o.table.rows[r].cells[c]; if (now.rows[r].cells[c] !== text) paras(td, deck, cellStyle(deck, slide, o, r, c), text, live); }
      return;
    }
    const t = o.table, all = F.edit.regionsOf(t), sum = t.cols.reduce((n, c) => n + c.w, 0), grid = el('table', `sl-table ${t.a.lines || 'grid'}${t.a.head ? ' headed' : ''}`), body = el('tbody');
    grid.style.setProperty('--rule', T.colour(deck, T.inkOn(deck, T.fillOf(deck, slide)) === 'bg' ? 'bg~40' : 'dim~60')); grid.style.setProperty('--strong', T.colour(deck, T.inkOn(deck, T.fillOf(deck, slide)))); grid.style.setProperty('--band', T.colour(deck, 'dim~90'));
    grid.append(el('colgroup', '', ...t.cols.map((c) => { const k = el('col'); k.style.width = `${c.w / sum * 100}%`; return k; })));
    t.rows.forEach((row, r) => {
      const tr = el('tr', r % 2 ? 'band' : '');
      tr.style.height = `${row.a.tall || 30}px`; tr.dataset.row = row.id;
      row.cells.forEach((text, c) => {
        const reach = all?.at[r][c];
        if (reach === 0) return;
        const td = el('td'), s = cellStyle(deck, slide, o, r, c), look = row.looks?.[t.cols[c].id];
        td.dataset.at = `${r} ${c}`; td.cell = [r, c];
        if (reach) { td.rowSpan = reach.down; td.colSpan = reach.across; }
        if (look?.paint) td.style.background = cssFill(deck, look.paint);
        td.style.verticalAlign = s.across; td.style.padding = `${s.pad[1]}px ${s.pad[2]}px ${s.pad[3]}px ${s.pad[0]}px`;
        dress(td, deck, s);
        td.styleKey = '';
        paras(td, deck, s, text, live);
        tr.append(td);
      });
      body.append(tr);
    });
    grid.append(body);
    e.replaceChildren(grid);
    Object.assign(e, { grid, look });
  }
  const head = (deck, p, q, a, kind) => {
    const t = Math.max(a.thick ?? 1.5, 0.75), r = Math.atan2(q[1] - p[1], q[0] - p[0]), long = 6 + t * 2.4, c = T.colour(deck, a.stroke || 'ink');
    if (kind === 'dot') return sv('circle', { cx: q[0], cy: q[1], r: 1.5 + t * 1.5, fill: c });
    const at = (d, w) => `${q[0] - Math.cos(r) * d - Math.sin(r) * w} ${q[1] - Math.sin(r) * d + Math.cos(r) * w}`;
    return sv('path', { d: `M${q[0]} ${q[1]}L${at(long, long * 0.46)}L${at(long * 0.82, 0)}L${at(long, -long * 0.46)}Z`, fill: c });
  };
  /** Whether a line with a bend leaves its first end up or down. */
  const upright = (o) => (o.a.tie0 ? o.a.tie0[1] % 2 === 0 : o.a.tie1 ? o.a.tie1[1] % 2 === 0 : o.a.form === 'v');
  function drawLine(e, deck, o) {
    const [x, y, w, h] = o.box, ends = E.endsOf(o).map((p) => [p[0] - x, p[1] - y]), a = o.a, up = upright(o), svg = sv('svg', { width: Math.max(1, w), height: Math.max(1, h), 'aria-hidden': 'true' });
    const [p, q] = ends, line = strokeOf(deck, a, 'ink'), t = a.thick ?? 1.5, arrow = 6 + t * 2.4, toward = (from, to) => { const d = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1; return [to[0] - (to[0] - from[0]) / d * arrow * 0.6, to[1] - (to[1] - from[1]) / d * arrow * 0.6]; };
    // The line stops inside of its arrow head, so that the tip stays sharp.
    const near = a.bend ? (up ? [[p[0], p[1] + Math.sign(q[1] - p[1])], [q[0], q[1] - Math.sign(q[1] - p[1])]] : [[p[0] + Math.sign(q[0] - p[0]), p[1]], [q[0] - Math.sign(q[0] - p[0]), q[1]]]) : [q, p];
    const from = a.start === 'arrow' ? toward(near[0], p) : p, to = a.end === 'arrow' ? toward(near[1], q) : q;
    const d = G.lineTo(from, to, a.bend, up, a.adj?.[0]);
    svg.append(sv('path', { d, class: 'sl-hit', stroke: 'transparent', 'stroke-width': Math.max(14, t + 8), fill: 'none' }), sv('path', { d, fill: 'none', ...line }));
    if (a.start && a.start !== 'none') svg.append(head(deck, near[0], p, a, a.start));
    if (a.end && a.end !== 'none') svg.append(head(deck, near[1], q, a, a.end));
    e.replaceChildren(svg);
  }
  function drawPic(e, deck, slide, o, w, h, ctx) {
    const a = o.a, src = a.pic && ctx.url(a.pic);
    if (!src) {
      if (ctx.edit) { const b = el('div', 'sl-empty', el('span', '', a.pic ? 'This picture is missing' : 'Add a picture')); if (a.role) b.style.color = T.colour(deck, T.inkOn(deck, T.fillOf(deck, slide))); e.replaceChildren(b); } else e.replaceChildren();
      return;
    }
    let img = e.querySelector('img');
    if (!img || img.src !== src) { img = el('img'); img.src = src; img.draggable = false; }
    img.alt = a.alt || '';
    const [t, r, b, l] = a.crop || [0, 0, 0, 0], hold = el('div', 'sl-pic', img), kw = 1 / (1 - l - r), kh = 1 / (1 - t - b);
    Object.assign(img.style, { width: `${kw * 100}%`, height: `${kh * 100}%`, left: `${-l * kw * 100}%`, top: `${-t * kh * 100}%`, transform: a.flip ? `scale(${a.flip.includes('h') ? -1 : 1}, ${a.flip.includes('v') ? -1 : 1})` : '' });
    if (a.flip) img.style.transformOrigin = `${(l + (1 - l - r) / 2) * 100}% ${(t + (1 - t - b) / 2) * 100}%`;
    const d = a.form && a.form !== 'rect' ? G.outline(a, w, h).d : '';
    if (d) hold.style.clipPath = `path("${d}")`;
    const line = strokeOf(deck, a);
    e.replaceChildren(hold, ...(line.stroke ? [sv('svg', { width: w, height: h, 'aria-hidden': 'true' }, sv('path', { d: d || G.outline({ form: 'rect' }, w, h).d, fill: 'none', ...line }))] : []));
  }
  function drawText(e, deck, slide, o, w, h, ctx) {
    const s = T.styleOf(deck, slide, o), a = o.a, shape = o.kind === 'shape', kids = [];
    if (shape || (a.fill && a.fill !== 'none') || (a.stroke && a.stroke !== 'none')) {
      const svg = sv('svg', { width: Math.max(1, w), height: Math.max(1, h), 'aria-hidden': 'true' }), { d, over, open } = G.outline(shape ? a : { form: 'rect' }, w, h), line = strokeOf(deck, a), paint = open ? 'none' : paintOf(deck, a.fill, svg, w, h);
      svg.append(sv('path', { d, fill: paint, 'fill-rule': 'evenodd', ...(a.clear ? { 'fill-opacity': 1 - a.clear / 100 } : {}), ...line, ...(open && !line.stroke ? { stroke: T.colour(deck, a.fill && a.fill !== 'none' ? (Array.isArray(a.fill) ? a.fill[1] : a.fill) : 'ink'), 'stroke-width': 1.5 } : {}) }));
      if (over) svg.append(sv('path', { d: over, fill: 'none', stroke: line.stroke || (T.inkOn(deck, a.fill) === 'bg' ? '#ffffff' : '#000000'), 'stroke-width': line['stroke-width'] || 1, ...(line.stroke ? {} : { 'stroke-opacity': 0.35 }) }));
      if (a.flip) svg.style.transform = `scale(${a.flip.includes('h') ? -1 : 1}, ${a.flip.includes('v') ? -1 : 1})`;
      kids.push(svg);
    }
    const bare = !F.wordsOf(o), prompt = ctx.edit && bare && a.role && T.PROMPTS[a.role];
    let hold = e.querySelector(':scope > .sl-t');
    if (!(shape && bare && !ctx.edit)) {
      if (!hold) hold = el('div', 'sl-t', el('div', 'sl-w'));
      const pad = shape ? G.inner(a, w, h).map((v, i) => v + s.pad[i]) : s.pad, box = hold.firstChild;
      Object.assign(hold.style, { left: `${pad[0]}px`, top: `${pad[1]}px`, right: `${pad[2]}px`, bottom: `${pad[3]}px`, justifyContent: { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[s.across] });
      box.styleKey = `${ctx.key} ${JSON.stringify(s)}`;
      dress(box, deck, s);
      if (prompt) { box.dataset.prompt = prompt; box.style.setProperty('--size', `${T.sizeAt(s)}px`); } else delete box.dataset.prompt;
      paras(box, deck, s, o.text, ctx.live);
      box.classList.toggle('bare', bare);
      box.room = s.fit === 'shrink' ? Math.max(8, h - pad[1] - pad[3]) : 0;
      kids.push(hold);
    }
    sync(e, kids);
  }
  /** Fills the element of one object, if anything but its place has changed. */
  function drawObject(e, deck, slide, o, ctx) {
    const [x, y, w, h] = T.boxOf(deck, slide, o), a = o.a, st = e.style, was = e.o, key = `${ctx.key} ${a.role ? slide.layout : ''} ${slide.a.fill || ''}`, same = was && e.key === key && e.wide === w && e.high === h;
    st.left = `${x}px`; st.top = `${y}px`; st.width = `${w}px`; st.height = `${h}px`;
    st.transform = a.turn ? `rotate(${a.turn}deg)` : '';
    st.opacity = a.see === undefined ? '' : a.see / 100;
    if (e.o === o && same) return;
    e.dataset.id = o.id; e.className = `sl-o ${o.kind}${a.shade ? ' shade' : ''}${ctx.edit && o.kind === 'shape' && (!a.fill || a.fill === 'none') && !F.wordsOf(o) ? ' hollow' : ''}${e.classList.contains('writes') ? ' writes' : ''}`;
    if (o.kind === 'line') { const l = { ...o, box: [x, y, w, h] }; if (!(same && was.a === a)) drawLine(e, deck, l); } else if (o.kind === 'pic') { if (!(same && was.a === a)) drawPic(e, deck, slide, o, w, h, ctx); } else if (o.kind === 'table') { if (!(same && was.table === o.table && was.a === a)) drawTable(e, deck, slide, o, ctx.live, e.key !== key); } else if (o.text) { if (!(same && was.text === o.text && was.a === a)) { drawText(e, deck, slide, o, w, h, ctx); e.unfit = true; } } else e.replaceChildren(ctx.edit ? el('div', 'sl-empty odd', el('span', '', 'Made by a newer version')) : '');
    if (ctx.live && a.link) { e.dataset.go = a.link; e.classList.add('goes'); }
    Object.assign(e, { o, key, wide: w, high: h });
  }

  const sizes = new WeakMap();
  /** Makes letters smaller until they fit. It has to be in the page for that, so it comes after drawing. */
  function fit(e) {
    if (!e.unfit) return;
    e.unfit = false;
    const box = e.querySelector(':scope > .sl-t > .sl-w');
    if (!box) return;
    if (!box.room) { box.style.removeProperty('--k'); return; }
    const key = `${box.styleKey} ${e.wide} ${box.room}`, all = sizes.get(e.o.text) || new Map();
    let k = all.get(key);
    if (k === undefined) {
      const fits = (v) => { box.style.setProperty('--k', v); return box.offsetHeight <= box.room + 1; };
      k = 1;
      if (!fits(1)) { let a = 0.25, b = 1; for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (fits(m)) a = m; else b = m; } k = Math.floor(a * 100) / 100; }
      if (document.fonts?.status === 'loaded') { all.set(key, k); sizes.set(e.o.text, all); }
    }
    box.style.setProperty('--k', k);
    box.k = k;
  }

  // ---- slides ------------------------------------------------------------------------------------------------------------------

  const names = new WeakMap();
  const nameOf = (o) => { if (!names.has(o)) names.set(o, ++count); return names.get(o); };
  /** `edit` shows what is still empty, `live` makes links that can be clicked, and `url` gives the address of a picture. */
  const context = (deck, o) => ({ ...o, key: `${nameOf(deck.theme)} ${deck.size}${o.live ? ' live' : ''}${o.edit ? ' edit' : ''}` });
  function objects(into, deck, slide, list, ctx) {
    const had = new Map([...into.children].map((e) => [e.dataset.id, e]));
    let at = into.firstChild;
    for (const o of list) {
      let e = had.get(o.id);
      if (e && e.o?.kind !== o.kind) e = null;
      if (e) had.delete(o.id); else { e = el('div', 'sl-o'); e.dataset.id = o.id; }
      drawObject(e, deck, slide, o, ctx);
      if (e === at) at = at.nextSibling; else into.insertBefore(e, at);
    }
    for (const e of had.values()) e.remove();
  }
  /** The number and the line at the bottom, if the deck has them. */
  function small(deck, slide, i) {
    const l = T.layoutOf(deck, slide), out = [];
    if (slide.a.bare) return out;
    const put = (role, s) => { if (s && l.roles[role]) out.push(F.object({ id: 'sl-' + role, kind: 'text', a: { role, fit: 'none' }, text: [F.para('p', F.docs.NORMAL, [F.run(s)])] })); };
    if (deck.numbers) put('number', String(i + 1));
    put('footer', deck.footer);
    return out;
  }
  /** Draws a slide into an element of its own size, 960 by 540. */
  function slide(e, deck, s, i, o) {
    const ctx = context(deck, o), l = T.layoutOf(deck, s), [W, H] = deck.size;
    if (!e.firstChild) e.append(el('div', 'sl-back'), el('div', 'sl-under'), el('div', 'sl-over'));
    e.classList.add('sl-slide');
    e.style.width = `${W}px`; e.style.height = `${H}px`;
    const [back, under, over] = e.children, src = s.a.back && ctx.url(s.a.back);
    back.style.background = src ? `center / cover url("${src}")` : cssFill(deck, T.fillOf(deck, s));
    objects(under, deck, s, [...l.objects, ...small(deck, s, i)], { ...ctx, edit: false });
    objects(over, deck, s, s.objects, ctx);
    e.s = s; e.deck = deck;
    return e;
  }
  const fitAll = (e) => { for (const x of e.querySelectorAll('.sl-o')) fit(x); };
  /** A small slide as wide as it is asked to be. It is drawn again only if something on it changed. */
  function small2(e, deck, s, i, wide, o) {
    const [W, H] = deck.size;
    let inner = e.firstChild;
    if (!inner) e.append(inner = el('div'));
    const key = `${nameOf(deck.theme)} ${deck.numbers} ${deck.footer} ${nameOf(deck.layouts)} ${i} ${deck.size} ${wide}`;
    if (e.key === key && e.s === s) return e;
    e.style.width = `${wide}px`; e.style.height = `${Math.round(wide * H / W)}px`;
    inner.style.transform = `scale(${wide / W})`;
    slide(inner, deck, s, i, o);
    if (e.isConnected) { fitAll(inner); e.key = key; e.s = s; }
    return e;
  }

  Slides.draw = { el, sv, cssFill, paras, dress, cellStyle, objects, drawObject, fit, fitAll, slide, small: small2, context, upright };
})();
