// Paragraphs, tables and pictures as elements of the page. Everything is built with text nodes, never from markup.
'use strict';
(() => {
  const F = Docs.format, { slice, length, OBJECT, PLAIN } = F;
  const RIGHT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/, LETTER = /\p{L}/u, ways = new WeakMap();
  /** Whether a paragraph is read from the right, which its first letter says. */
  function fromRight(b) {
    if (!ways.has(b)) { const m = LETTER.exec(F.factsOf(b).text.slice(0, 400)); ways.set(b, !!m && RIGHT.test(m[0])); }
    return ways.get(b);
  }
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

  /** What a comment or a suggested edit adds to a thing. */
  function marks(e, a) {
    if (a.comments) { e.classList.add('said'); e.dataset.c = a.comments.join(' '); }
    if (a.added) e.classList.add('added'); if (a.removed) e.classList.add('removed');
    if (a.added || a.removed || a.changed) e.dataset.s = a.added || a.removed || a.changed;
    return e;
  }
  /** One run as one node. `c` gives the number of a footnote and the address of a picture. `alone` is for an equation in a line of its own. */
  function node(r, c, alone) {
    const { a, o } = r;
    if (o?.pic) {
      const img = document.createElement('img'), url = c.pic(o.pic), side = o.side ? ' side ' + o.side : '';
      if (url) img.src = url;
      img.alt = o.alt || '';
      img.draggable = false;
      let e = img;
      if (o.crop) { // the picture is larger than the window it is seen through
        const [t, r2, b, l] = o.crop, w = 1 - l - r2, h = 1 - t - b;
        img.style.cssText = `position:absolute;width:${100 / w}%;height:${100 / h}%;left:${-l / w * 100}%;top:${-t / h * 100}%;max-width:none`;
        e = document.createElement('span');
        e.contentEditable = 'false';
        e.append(img);
      }
      e.className = `pic${o.crop ? ' cut-out' : ''}${side}`;
      e.dataset.o = 'pic';
      e.style.cssText = `width:${o.w}px;aspect-ratio:${o.w}/${o.h}`;
      return marks(e, a);
    }
    if (o && !o.note) {
      const s = document.createElement('span');
      s.dataset.o = o.eq === undefined ? 'other' : 'eq'; s.className = o.eq === undefined ? 'odd' : 'eq' + (o.eq ? '' : ' none');
      s.contentEditable = 'false';
      if (o.eq === undefined) s.append('Made by a newer version'); else if (o.eq) s.innerHTML = Docs.math.draw(o.eq, !!alone).svg; else s.append('Equation');
      if (a.size) s.style.fontSize = `${a.size}pt`;
      if (a.color) s.style.color = ink(a.color);
      return marks(s, a);
    }
    if (o?.note) {
      const s = document.createElement('sup');
      s.className = 'ref';
      marks(s, a);
      s.dataset.o = 'note'; s.dataset.note = o.note;
      s.contentEditable = 'false';
      s.dataset.n = c.note(o.note);
      s.setAttribute('role', 'link');
      s.setAttribute('aria-label', `Footnote ${c.note(o.note)}`);
      return s;
    }
    if (a === PLAIN) return document.createTextNode(r.t);
    const e = document.createElement(a.link ? 'a' : a.code ? 'code' : a.up ? (a.up === 'sub' ? 'sub' : 'sup') : 'span'), k = [];
    if (a.link) { e.href = a.link; if (a.link[0] !== '#') { e.rel = 'noopener noreferrer'; e.target = '_blank'; } e.draggable = false; }
    if (a.font) k.push(a.font);
    if (a.b) k.push('b'); if (a.i) k.push('i'); if (a.code) k.push('code'); if (a.up) k.push(a.up);
    if (a.u || a.added) k.push('u'); if (a.s || a.removed) k.push('s');
    if (a.added) k.push('added'); if (a.removed) k.push('removed');
    if (a.changed) k.push('changed');
    if (a.added || a.removed || a.changed) e.dataset.s = a.added || a.removed || a.changed;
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
    const alone = runs.length === 1 && runs[0].o?.eq !== undefined, was = e.alone;
    e.alone = alone;
    if (was !== alone && (was || alone)) e.runs = null;
    const old = e.runs || [], kids = e.childNodes, need = !open && (!runs.length || /\n$/.test(runs[runs.length - 1].t));
    const whole = kids.length === old.length + (e.lastChild?.dataset?.fill === undefined ? 0 : 1) && old.every((r, i) => (r.o ? kids[i].dataset?.o : kids[i].childNodes.length === (kids[i].nodeType === 3 ? 0 : 1) && words(kids[i]).data === r.t));
    const same = (r, q) => r && q && r.a === q.a && r.o === q.o && (!r.o?.note || kids[old.indexOf(r)]?.dataset.n === String(c.note(r.o.note)));
    if (!whole) e.replaceChildren(...runs.map((r) => node(r, c, alone)));
    else {
      if (e.lastChild?.dataset?.fill !== undefined) e.lastChild.remove();
      let i = 0, n = old.length, m = runs.length;
      while (i < n && i < m && same(old[i], runs[i])) { type(words(kids[i]), old[i], runs[i]); i++; }
      while (n > i && m > i && same(old[n - 1], runs[m - 1])) { n--; m--; type(words(kids[n]), old[n], runs[m]); }
      for (let k = i; k < n; k++) kids[i].remove();
      const next = kids[i] || null;
      for (let k = i; k < m; k++) e.insertBefore(node(runs[k], c, alone), next);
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
    if (a.added) k += ' came'; if (a.removed) k += ' went'; if (a.changed) k += ' changed';
    if (e.className !== k) e.className = k;
    if (e.dataset.id !== b.id) e.dataset.id = b.id;
    const s = (a.level ? `--level:${a.level};` : '') + (a.align ? `text-align:${a.align};` : '') + (a.line ? `--line:${a.line};` : '');
    if ((e.look || '') !== s) { e.style.cssText = s; e.look = s; }
    const back = fromRight(b);
    if ((e.dir === 'rtl') !== back) { if (back) e.dir = 'rtl'; else e.removeAttribute('dir'); }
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
  /**
   * Rows r0 to r1. `cut` says for a row that is taller than a page which paragraphs of each cell are here. `head` shows the first row
   * again above the others, as a picture of it that can't be written in. `loose` is for cells over so many rows that they don't fit on a
   * page: every row stands for itself then, and only the lines between them are left out.
   */
  function table(b, { r0 = 0, r1 = b.rows.length, cut, head, loose } = {}, c, e) {
    const all = Docs.edit.regionsOf(b), wide = b.cols.reduce((n, k) => n + k.w, 0);
    /** How large the cell at a place is, or null if another one covers it. One whose beginning is on the page before goes on here, empty. */
    const at = (r, k) => {
      const s = all ? all.at[r][k] : null;
      if (s === null) return { down: 1, across: 1 };
      if (s) return { down: loose ? 1 : Math.min(s.down, r1 - r), across: s.across };
      if (r > r0 && !loose) return null;
      for (let i = r; i >= 0; i--) for (let j = k; j >= 0; j--) { const q = all.at[i][j]; if (q && i + q.down > r && j + q.across > k) return j === k ? { down: loose ? 1 : Math.min(q.down - (r - i), r1 - r), across: q.across, empty: true } : null; }
      return null;
    };
    const shape = b.cols.map((k) => k.id + k.w).join() + b.rows.slice(r0, r1).map((r) => r.id).join() + (all ? JSON.stringify(all.at.slice(r0, r1)) + r0 + !!loose : '');
    if (e?.shape !== shape || e.localName !== 'table') {
      e = document.createElement('table');
      e.shape = shape; e.cells2 = [];
      const group = document.createElement('colgroup'), body = document.createElement('tbody');
      for (const k of b.cols) { const col = document.createElement('col'); col.style.width = `${k.w / wide * 100}%`; group.append(col); }
      for (let r = r0; r < r1; r++) {
        const tr = document.createElement('tr'), list = [];
        b.cols.forEach((k, i) => {
          const s = at(r, i);
          if (!s) { list.push(null); return; }
          const td = document.createElement('td');
          td.dataset.col = k.id; td.r = r; td.c = i; td.none = s.empty; td.across = s.across; td.down = s.down;
          if (s.down > 1) td.rowSpan = s.down; if (s.across > 1) td.colSpan = s.across;
          td.className = [s.empty && loose && r > r0 && 'on', !i && 'edge'].filter(Boolean).join(' '); list.push(td); tr.append(td);
        });
        e.cells2.push(list); body.append(tr);
      }
      e.append(group, body);
    }
    const a = b.a || {}, body = e.querySelector('tbody:not(.again)');
    const name = 'grid' + (a.lines ? ' ' + a.lines : '') + (a.head ? ' headed' : '') + (r0 > 0 || cut?.some((k) => k.on) ? ' goes-on' : '') + (a.added ? ' came' : a.removed ? ' went' : '');
    if (e.className !== name) e.className = name;
    e.dataset.id = b.id;
    for (let r = r0; r < r1; r++) {
      const row = b.rows[r], tr = body.children[r - r0], k = [a.head && !r && !cut && 'head', r % 2 === (a.head ? 0 : 1) && 'band', row.a?.added && 'came', row.a?.removed && 'went'].filter(Boolean).join(' ');
      if (tr.className !== k) tr.className = k;
      row.cells.forEach((l, i) => {
        const td = e.cells2[r - r0][i];
        if (!td) return;
        const q = row.looks?.[b.cols[i].id], css = q && (q.fill || q.across) ? `${q.fill ? `background:${wash(q.fill)};` : ''}${q.across ? `vertical-align:${q.across};` : ''}` : '';
        if ((td.look || '') !== css) { td.style.cssText = css; td.look = css; }
        if (!td.none) kids(td, cut ? cut[i].parts : l.map((p, j) => ({ b: p, first: !j })), c);
      });
    }
    let again = e.querySelector('.again');
    if (head && again?.of !== b.rows[0]) {
      again?.remove();
      const t = table(b, { r0: 0, r1: 1 }, c);
      again = t.lastChild;
      again.className = 'again'; again.contentEditable = 'false'; again.setAttribute('aria-hidden', 'true'); again.of = b.rows[0];
      for (const x of again.querySelectorAll('.para')) { x.classList.remove('para'); x.classList.add('para-again'); delete x.dataset.id; x.b = null; }
      e.insertBefore(again, body);
    } else if (!head) again?.remove();
    e.r0 = r0; e.r1 = r1; e.b = b;
    return e;
  }
  const still = (e, name) => { if (e?.className.split(' ')[0] === name) return e; e = document.createElement('div'); e.contentEditable = 'false'; return e; };
  const suggested = (b) => (b.a?.added ? ' came' : b.a?.removed ? ' went' : '');
  function rule(b, e) { e = still(e, 'rule'); e.className = 'rule' + suggested(b); e.setAttribute('role', 'separator'); e.dataset.id = b.id; e.b = b; return e; }
  function other(b, e) { e = still(e, 'unknown'); e.className = 'unknown'; if (!e.firstChild) e.append('This part was made by a newer version. It stays in the file.'); e.dataset.id = b.id; e.b = b; return e; }
  /** The headings with their pages. layout.js puts them into `heads`. */
  function toc(b, { r0 = 0, r1 = b.heads?.length || 0 } = {}, c, e) {
    e = still(e, 'toc');
    e.className = 'toc' + suggested(b) + (r0 ? ' goes-on' : '') + (r1 < (b.heads?.length || 0) ? ' cut' : '');
    e.setAttribute('role', 'navigation'); e.setAttribute('aria-label', 'Contents');
    e.dataset.id = b.id; e.b = b;
    const list = (b.heads || []).slice(r0, r1), low = Math.min(...(b.heads || []).map((x) => x.level));
    while (e.children.length > Math.max(1, list.length)) e.lastChild.remove();
    if (!list.length) { if (!e.firstChild?.classList.contains('none')) { const p = document.createElement('p'); p.className = 'none'; p.append('The headings of the document will be listed here.'); e.replaceChildren(p); } return e; }
    if (e.firstChild?.classList.contains('none')) e.replaceChildren();
    list.forEach((x, i) => {
      let l = e.children[i];
      if (!l) { l = document.createElement('a'); l.draggable = false; for (const k of ['say', 'dots', 'at']) { const s = document.createElement('span'); s.className = k; l.append(s); } e.append(l); }
      const page = c.page?.(x.id) || '', css = `--deep:${x.level - low}`;
      l.dataset.to = x.id; l.setAttribute('href', '#' + x.id);
      if (l.style.cssText !== css) l.style.cssText = css;
      if (l.children[0].textContent !== x.text) l.children[0].textContent = x.text;
      if (l.children[2].textContent !== String(page)) l.children[2].textContent = page;
    });
    return e;
  }
  function pageBreak(b, e) {
    if (!e?.classList.contains('break')) { e = document.createElement('div'); e.contentEditable = 'false'; e.append('Page break'); }
    e.className = 'break' + suggested(b);
    e.dataset.id = b.id; e.b = b;
    return e;
  }
  const one = (p, c, e) => (p.b.kind === 'p' ? paragraph(p.b, p, c, e) : p.b.kind === 'table' ? table(p.b, p, c, e) : p.b.kind === 'toc' ? toc(p.b, p, c, e) : p.b.kind === 'rule' ? rule(p.b, e) : p.b.kind === 'break' ? pageBreak(p.b, e) : other(p.b, e));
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

  Docs.draw = { paragraph, table, fromRight, pageBreak, kids, one, node, ink, wash };
})();
