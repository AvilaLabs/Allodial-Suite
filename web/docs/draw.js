// Paragraphs, tables and pictures as elements of the page. Everything is built with text nodes, never from markup.
'use strict';
(() => {
  const F = Docs.format, { slice, length, OBJECT, PLAIN } = F;
  const TAG = { title: 'h1', h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', quote: 'blockquote', code: 'pre' };

  /** A colour that somebody chose on white paper, for the dark page: as far from the background as it was from the white. */
  const shades = new Map();
  function dark(hex, back) {
    const key = hex + back;
    if (shades.has(key)) return shades.get(key);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, t = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const to = back ? 0.1 + (1 - l) * 0.75 : Math.max(0.12, 0.95 - l * 0.6);
    const out = `hsl(${Math.round(t * 60)} ${Math.round(Math.min(1, s) * (back ? 55 : 80))}% ${Math.round((back ? Math.min(to, 0.45) : to) * 100)}%)`;
    shades.set(key, out);
    return out;
  }
  const ink = (hex) => `light-dark(${hex}, ${dark(hex)})`, wash = (hex) => `light-dark(${hex}, ${dark(hex, true)})`;

  /** One run as one node. `c` gives the number of a footnote and the address of a picture. */
  function node(r, c) {
    const { a, o } = r;
    if (o?.pic) {
      const img = document.createElement('img'), url = c.pic(o.pic);
      if (url) img.src = url;
      img.alt = o.alt || '';
      img.draggable = false;
      img.className = 'pic' + (a.comments ? ' said' : '');
      img.dataset.o = 'pic';
      img.style.cssText = `width:${o.w}px;aspect-ratio:${o.w}/${o.h}`;
      if (a.comments) img.dataset.c = a.comments.join(' ');
      return img;
    }
    if (o?.note) {
      const s = document.createElement('sup');
      s.className = 'ref' + (a.comments ? ' said' : '');
      s.dataset.o = 'note'; s.dataset.note = o.note;
      if (a.comments) s.dataset.c = a.comments.join(' ');
      s.contentEditable = 'false';
      s.dataset.n = c.note(o.note);
      s.setAttribute('role', 'link');
      s.setAttribute('aria-label', `Footnote ${c.note(o.note)}`);
      return s;
    }
    if (a === PLAIN) return document.createTextNode(r.t);
    const e = document.createElement(a.link ? 'a' : a.code ? 'code' : a.up ? (a.up === 'sub' ? 'sub' : 'sup') : 'span'), k = [];
    if (a.link) { e.href = a.link; e.rel = 'noopener noreferrer'; e.target = '_blank'; e.draggable = false; }
    if (a.b) k.push('b'); if (a.i) k.push('i'); if (a.code) k.push('code'); if (a.up) k.push(a.up);
    if (a.u || a.added) k.push('u'); if (a.s || a.removed) k.push('s');
    if (a.added) k.push('added'); if (a.removed) k.push('removed');
    if (a.added || a.removed) e.dataset.s = a.added || a.removed;
    if (a.comments) { k.push('said'); e.dataset.c = a.comments.join(' '); }
    if (k.length) e.className = k.join(' ');
    if (a.color) e.style.color = ink(a.color);
    if (a.mark) e.style.background = wash(a.mark);
    if (a.size) e.style.fontSize = `${a.size}pt`;
    e.append(r.t);
    return e;
  }
  /** The browser needs something to put the cursor on in an empty line. */
  function filler() { const b = document.createElement('br'); b.dataset.fill = ''; return b; }
  const words = (n) => (n.nodeType === 3 ? n : n.firstChild);

  /** Makes an element show some runs, changing as little as it can, so that the cursor and the keyboard don't notice. */
  function fill(e, runs, c, open) {
    const old = e.runs || [], kids = e.childNodes, need = !open && (!runs.length || /\n$/.test(runs[runs.length - 1].t));
    const whole = kids.length === old.length + (e.lastChild?.dataset?.fill === undefined ? 0 : 1) && old.every((r, i) => (r.o ? kids[i].dataset?.o : kids[i].childNodes.length === (kids[i].nodeType === 3 ? 0 : 1) && words(kids[i]).data === r.t));
    const same = (r, q) => r && q && r.a === q.a && r.o === q.o && (!r.o?.note || kids[old.indexOf(r)]?.dataset.n === String(c.note(r.o.note)));
    if (!whole) e.replaceChildren(...runs.map((r) => node(r, c)));
    else {
      if (e.lastChild?.dataset?.fill !== undefined) e.lastChild.remove();
      let i = 0, n = old.length, m = runs.length;
      while (i < n && i < m && same(old[i], runs[i])) { type(words(kids[i]), old[i], runs[i]); i++; }
      while (n > i && m > i && same(old[n - 1], runs[m - 1])) { n--; m--; type(words(kids[n]), old[n], runs[m]); }
      for (let k = i; k < n; k++) kids[i].remove();
      const next = kids[i] || null;
      for (let k = i; k < m; k++) e.insertBefore(node(runs[k], c), next);
    }
    if (need) e.append(filler());
    e.runs = runs;
  }
  function type(t, r, q) {
    if (r.t === q.t || r.o) return;
    let i = 0, n = r.t.length, m = q.t.length;
    while (i < n && i < m && r.t[i] === q.t[i]) i++;
    while (n > i && m > i && r.t[n - 1] === q.t[m - 1]) { n--; m--; }
    t.replaceData(i, n - i, q.t.slice(i, m));
  }

  /** `part` says which letters of it are on this page: { from, to, first }. */
  function paragraph(b, part, c, e) {
    const { a } = b, tag = TAG[a.style] || 'p', long = length(b.runs), { from = 0, to = long, first } = part;
    if (e?.localName !== tag) { e = document.createElement(tag); }
    let k = 'para';
    if (a.style) k += ' ' + a.style;
    if (a.list) k += ' item ' + a.list + (a.done ? ' done' : '');
    if (first || from > 0) k += ' first';
    if (from > 0) k += ' goes-on';
    if (to < long) k += ' cut'; else if (part.end) k += ' end';
    if (e.className !== k) e.className = k;
    if (e.dataset.id !== b.id) e.dataset.id = b.id;
    const s = (a.level ? `--level:${a.level};` : '') + (a.align ? `text-align:${a.align};` : '') + (a.line ? `--line:${a.line};` : '');
    if ((e.look || '') !== s) { e.style.cssText = s; e.look = s; }
    const n = a.list === 'number' ? c.number(b.id) : undefined;
    if (e.dataset.n !== n) { if (n === undefined) delete e.dataset.n; else e.dataset.n = n; }
    const role = a.list ? 'listitem' : null;
    if (e.getAttribute('role') !== role) { if (role) e.setAttribute('role', role); else e.removeAttribute('role'); }
    if (a.list) e.setAttribute('aria-level', (a.level || 0) + 1);
    if (a.list === 'check') e.setAttribute('aria-label', a.done ? 'Done' : 'Not done'); else if (e.hasAttribute('aria-label')) e.removeAttribute('aria-label');
    fill(e, from > 0 || to < long ? slice(b.runs, from, to) : b.runs, c, to < long);
    e.from = from; e.to = to; e.b = b;
    return e;
  }
  /** Rows r0 to r1. `cut` says for a row that is taller than a page which paragraphs of each cell are here. */
  function table(b, { r0 = 0, r1 = b.rows.length, cut } = {}, c, e) {
    const shape = b.cols.map((k) => k.id + k.w).join() + b.rows.slice(r0, r1).map((r) => r.id).join();
    if (e?.shape !== shape || e.localName !== 'table') {
      e = document.createElement('table');
      e.shape = shape;
      const all = b.cols.reduce((n, k) => n + k.w, 0), group = document.createElement('colgroup'), body = document.createElement('tbody');
      for (const k of b.cols) { const col = document.createElement('col'); col.style.width = `${k.w / all * 100}%`; group.append(col); }
      for (let r = r0; r < r1; r++) { const tr = document.createElement('tr'); for (const k of b.cols) { const td = document.createElement('td'); td.dataset.col = k.id; tr.append(td); } body.append(tr); }
      e.append(group, body);
    }
    e.className = 'grid' + (r0 > 0 || cut?.some((k) => k.on) ? ' goes-on' : '');
    e.dataset.id = b.id;
    for (let r = r0; r < r1; r++) b.rows[r].cells.forEach((l, k) => {
      const td = e.lastChild.children[r - r0].children[k], parts = cut ? cut[k].parts : l.map((p, j) => ({ b: p, first: !j }));
      kids(td, parts, c);
    });
    e.r0 = r0; e.r1 = r1; e.b = b;
    return e;
  }
  function pageBreak(b, e) {
    if (!e?.classList.contains('break')) { e = document.createElement('div'); e.className = 'break'; e.contentEditable = 'false'; e.append('Page break'); }
    e.dataset.id = b.id; e.b = b;
    return e;
  }
  const one = (p, c, e) => (p.b.kind === 'p' ? paragraph(p.b, p, c, e) : p.b.kind === 'table' ? table(p.b, p, c, e) : pageBreak(p.b, e));
  /** Makes `box` hold exactly these parts, keeping the elements that are there already. `spare` has more of them, from other pages. */
  function kids(box, parts, c, spare) {
    const have = new Map();
    for (const e of box.children) if (e.b) have.set(e.b.id, e);
    let at = box.firstChild;
    for (const p of parts) {
      let e = have.get(p.b.id);
      if (e) have.delete(p.b.id); else if (spare?.has(p.b.id)) { e = spare.get(p.b.id); spare.delete(p.b.id); }
      const now = one(p, c, e);
      if (now === at) { at = at.nextSibling; continue; }
      box.insertBefore(now, at);
      if (e && e !== now) { if (e === at) at = e.nextSibling; e.remove(); }
    }
    while (at) { const next = at.nextSibling; at.remove(); at = next; }
  }

  Docs.draw = { paragraph, table, pageBreak, kids, one, node, ink, wash };
})();
