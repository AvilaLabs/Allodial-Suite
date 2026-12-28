// What comes out of a web page, Word or Google Docs, as paragraphs. The markup is read in a document of its own that is never
// shown and never runs or loads anything. Only the text, the looks this format knows and safe links are taken over.
'use strict';
(() => {
  const F = Docs.format, { run, look, shape, para, join, plain, OBJECT, PLAIN, NORMAL, newId } = F;
  const SKIP = new Set(['script', 'style', 'head', 'meta', 'title', 'link', 'template', 'noscript', 'iframe', 'object', 'embed', 'svg', 'math', 'canvas', 'video', 'audio', 'select', 'button', 'textarea', 'input', 'datalist', 'xml']);
  const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'address', 'details', 'summary', 'fieldset', 'form', 'hr', 'body', 'center']);

  /** Any way to write a colour as #rrggbb. The browser knows them all. What can be seen through is left out. */
  let brush = null;
  const known = new Map();
  function hex(v) {
    if (!v) return undefined;
    if (!known.has(v)) {
      brush ??= document.createElement('canvas').getContext('2d');
      brush.fillStyle = '#010203'; brush.fillStyle = v;
      const c = brush.fillStyle;
      if (known.size > 500) known.clear();
      known.set(v, /^#[0-9a-f]{6}$/.test(c) && c !== '#010203' ? c : undefined);
    }
    return known.get(v);
  }
  const PT = { px: 0.75, pt: 1, em: 11, rem: 12, in: 72, cm: 28.35, mm: 2.835 };
  const points = (v) => { const m = /^([\d.]+)(px|pt|r?em|in|cm|mm)$/.exec(v || ''); return m ? +m[1] * PT[m[2]] : undefined; };
  /** The look that an element gives its text. */
  function lookOf(e, a, rich) {
    const t = e.localName, s = e.style, out = { ...a };
    if (t === 'b' || t === 'strong') out.b = 1;
    if (t === 'i' || t === 'em' || t === 'cite' || t === 'var') out.i = 1;
    if (t === 'u' || t === 'ins') out.u = 1;
    if (t === 's' || t === 'strike' || t === 'del') out.s = 1;
    if (t === 'code' || t === 'kbd' || t === 'samp' || t === 'tt') out.code = 1;
    if (t === 'sup') out.up = 'super'; if (t === 'sub') out.up = 'sub';
    if (t === 'mark') out.mark = '#fff3a3';
    if (t === 'a') { const l = F.link(e.getAttribute('href') || ''); if (l) out.link = l; }
    if (!s) return out;
    const w = s.fontWeight; if (w) out.b = w === 'bold' || w === 'bolder' || +w >= 600 ? 1 : undefined;
    if (s.fontStyle) out.i = /italic|oblique/.test(s.fontStyle) ? 1 : undefined;
    const d = s.textDecorationLine || s.textDecoration; if (d) { if (/underline/.test(d)) out.u = 1; if (/line-through/.test(d)) out.s = 1; if (/none/.test(d)) out.u = out.s = undefined; }
    if (s.verticalAlign === 'super') out.up = 'super'; if (s.verticalAlign === 'sub') out.up = 'sub';
    if (out.link) out.u = undefined;
    if (!rich) return out;
    const c = hex(s.color), m = hex(s.backgroundColor), z = points(s.fontSize);
    if (s.color) out.color = c && (parseInt(c.slice(1, 3), 16) + parseInt(c.slice(3, 5), 16) + parseInt(c.slice(5, 7), 16) > 110) && !out.link ? c : undefined;
    if (s.backgroundColor) out.mark = m && m !== '#ffffff' ? m : undefined;
    if (z) out.size = z;
    return out;
  }

  const isMath = (e) => /(^|\s)(katex|mwe-math-element|MathJax)(\s|$)/.test(e.getAttribute('class') || '') || e.localName === 'mjx-container';
  function html(source) {
    const doc = new DOMParser().parseFromString(source, 'text/html'), pics = new Map(), blocks = [];
    // Sizes and colours of a web page belong to its design. Those of a document are meant.
    const word = /mso-|urn:schemas-microsoft|class="?Mso/i.test(source), rich = word || /docs-internal-guid|data-allodial/.test(source);
    let now = null, missed = 0, deep = 0;
    const end = () => { if (now) { trim(now); if (now.runs.length || now.keep) blocks.push(now); } now = null; };
    const open = (a = {}, keep) => { end(); now = { a, runs: [], keep }; };
    const say = (t, a) => { now ??= { a: {}, runs: [] }; now.runs.push(run(F.clean(t), look(a))); };
    /** Spaces at the ends and more than one in a row are only how the markup was written. */
    function trim(p) {
      if (p.pre) return;
      let space = true;
      p.runs = p.runs.map((r) => {
        if (r.o) { space = false; return r; }
        let t = r.t.replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n */g, '\n');
        if (space && t[0] === ' ') t = t.slice(1);
        if (t) space = /[ \n]$/.test(t);
        return run(t, r.a);
      }).filter((r) => r.t);
      while (p.runs.length) { const l = p.runs[p.runs.length - 1]; if (l.o || !/[ \n]$/.test(l.t)) break; p.runs[p.runs.length - 1] = run(l.t.replace(/[ \n]+$/, ''), l.a); if (!p.runs[p.runs.length - 1].t) p.runs.pop(); else break; }
    }
    function picture(e, a) {
      const p = Docs.dataPic(e.getAttribute('src'));
      if (!p) { if (/^(https?|blob|file|cid):/i.test(e.getAttribute('src') || '') && !(+e.getAttribute('width') === 1)) missed++; return; }
      const id = newId(), w = +e.getAttribute('width') || p.w, k = Math.min(1, 604 / w);
      pics.set(id, { type: p.type, bytes: p.bytes });
      now ??= { a: {}, runs: [] };
      now.runs.push(run(OBJECT, PLAIN, F.thing({ pic: id, w: w * k, h: w * p.h / p.w * k, alt: e.getAttribute('alt') || '' })));
    }
    function table(e, at) {
      const rows = [...e.querySelectorAll('tr')].filter((r) => r.closest('table') === e);
      // Where every cell stands. One that goes over rows moves those of the rows below to the side.
      const spot = [], ends = [];
      let wide = 0;
      rows.forEach((r, y) => {
        let x = 0;
        spot.push([]);
        for (const c of r.cells) {
          while (ends[x] > y) x++;
          const across = Math.min(200, c.colSpan || 1), down = Math.min(rows.length - y, c.rowSpan || 1);
          if (x + across > 200) break;
          for (let k = x; k < x + across; k++) ends[k] = y + down;
          spot[y].push({ c, x, across, down });
          x += across; wide = Math.max(wide, x);
        }
      });
      // One cell is how some programs draw a frame around text.
      if (wide === 1 && rows.length === 1) { walk(rows[0].cells[0], at); return; }
      end();
      const cap = [...e.children].find((c) => c.localName === 'caption');
      if (cap?.textContent.trim()) { open({ style: 'caption' }); walk(cap, { a: {}, p: {}, flat: 1 }); end(); }
      const cols = Array.from({ length: wide }, () => ({ id: newId(), w: 100, a: F.col({}) })), out = rows.map(() => ({ id: newId(), a: F.row({}), looks: {}, cells: cols.map(() => [F.empty()]) }));
      const head = !!rows[0].cells.length && (!!rows[0].closest('thead') || [...rows[0].cells].every((c) => c.localName === 'th'));
      spot.forEach((l, y) => l.forEach(({ c, x, across, down }) => {
        const was = blocks.length, a = lookOf(c, {}, rich);
        now = null; walk(c, { a: { ...a, mark: undefined, size: undefined, ...(c.localName === 'th' ? { b: undefined } : {}) }, p: {}, flat: 1 }); end();
        const mine = blocks.splice(was).flatMap((b) => (b.kind === 'table' ? b.rows.flatMap((x) => x.cells.flat()) : b.kind ? [] : [paraOf(b)])), side = /^(center|right)$/.exec(c.style.textAlign || c.getAttribute('align') || '')?.[1];
        if (mine.length) out[y].cells[x] = head && !y ? mine.map((p) => para(p.id, p.a, join(p.runs.map((r) => run(r.t, look({ ...r.a, b: undefined }), r.o))))) : mine;
        if (side) out[y].cells[x] = out[y].cells[x].map((p) => (p.a.align ? p : para(p.id, shape({ ...p.a, align: side }), p.runs)));
        const fill = rich && hex(c.style.backgroundColor || c.getAttribute('bgcolor')), stand = /^(middle|bottom)$/.exec(c.style.verticalAlign || c.getAttribute('valign') || '')?.[1];
        for (let r = y; r < y + down; r++) for (let k = x; k < x + across; k++) { const o = F.cell({ fill: fill && fill !== '#ffffff' ? fill : undefined, across: r === y && k === x ? stand : undefined, of: r === y && k === x ? undefined : [out[y].id, cols[x].id] }); if (o !== F.BARE) out[r].looks[cols[k].id] = o; }
      }));
      blocks.push({ id: newId(), kind: 'table', a: F.table({ head: head ? 1 : undefined }), cols, rows: out });
    }
    const paraOf = (p) => para(newId(), shape(p.a), join(p.runs));
    /** `at` has the look, what kind of paragraph this is in, and the list. */
    function walk(node, at) {
      if (deep > 400) return;
      deep++;
      for (const c of node.childNodes) {
        if (c.nodeType === 3) {
          const t = c.data.replace(/\u00a0/g, ' ');
          if (at.pre) { say(t, at.a); now.pre = true; } else if (/\S/.test(t)) say(t.replace(/[\n\r]+/g, ' '), at.a); else if (now?.runs.length) say(' ', at.a);
          continue;
        }
        if (c.nodeType !== 1) continue;
        const t = c.localName, s = c.style;
        if (t === 'math' || isMath(c)) { const m = t === 'math' ? c : c.querySelector('math'), eq = m && Docs.math.fromMathml(m); if (eq) { now ??= { a: {}, runs: [] }; now.runs.push(run(OBJECT, look({}), F.thing({ eq }))); } if (m) continue; }
        if (t === 'script' && /^math\/tex/.test(c.type)) { if (c.textContent.trim()) { now ??= { a: {}, runs: [] }; now.runs.push(run(OBJECT, look({}), F.thing({ eq: c.textContent }))); } continue; }
        if (SKIP.has(t) || s?.display === 'none' || c.hidden) continue;
        if (/mso-list:\s*ignore/i.test(c.getAttribute('style') || '')) { // the number or dot that Word writes in front
          if (now && now.a.list) now.a.list = /[\p{L}\p{N}]+[.)]/u.test(c.textContent) ? 'number' : 'bullet';
          continue;
        }
        if (t === 'br') { if (c.classList.contains('Apple-interchange-newline')) continue; if (now) say('\n', at.a); else open(at.p, true); continue; }
        if (t === 'img') { picture(c, at.a); continue; }
        const a = lookOf(c, at.a, rich);
        if (!BLOCK.has(t)) { walk(c, { ...at, a }); continue; }
        if (t === 'hr') { end(); if (/page-break-before:\s*always|break-before/i.test(c.getAttribute('style') || '')) blocks.push(F.mark('break', {})); else if (at.flat === undefined) blocks.push(F.mark('rule', {})); continue; }
        if (t === 'table') { table(c, at); continue; }
        if (t === 'ul' || t === 'ol') { end(); const box = { kind: t === 'ol' ? 'number' : 'bullet', level: at.list ? at.list.level + 1 : 0, start: +c.getAttribute('start') || 1 }; walk(c, { ...at, a, list: box }); end(); continue; }
        const p = { ...at.p }, align = /^(center|right|justify)$/.exec(s?.textAlign || c.getAttribute('align') || '')?.[1];
        if (align) p.align = align; else if (/left|start/.test(s?.textAlign)) delete p.align;
        let pre = at.pre, next = { ...at, a, p };
        if (/^h[1-6]$/.test(t)) { p.style = 'h' + Math.min(4, +t[1]); next.a = { ...a, b: undefined, size: undefined }; next.head = true; }
        if (t === 'blockquote') { p.style = 'quote'; }
        if (t === 'pre') { p.style = 'code'; pre = true; next.a = { ...a, code: undefined }; }
        if (t === 'figcaption' || t === 'caption') p.style = 'caption';
        if (t === 'center') p.align = 'center';
        if (/^Mso(Title|Subtitle|Quote)/.test(c.className)) p.style = { T: 'title', S: 'subtitle', Q: 'quote' }[c.className[3]];
        if (/^Mso(Caption)/.test(c.className) || c.classList.contains('caption')) p.style = 'caption';
        if (c.classList.contains('title')) p.style = 'title'; if (c.classList.contains('subtitle')) p.style = 'subtitle';
        next.pre = pre;
        if (t === 'li' && at.list) {
          const box = c.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox], :scope > label > input[type=checkbox]'), check = box || c.getAttribute('role') === 'checkbox', level = Math.max(at.list.level, (+c.getAttribute('aria-level') || 1) - 1);
          open({ list: check ? 'check' : at.list.kind, level: Math.min(8, level) || undefined, start: at.list.kind === 'number' && at.list.start !== 1 ? at.list.start : undefined, done: check && (box ? box.hasAttribute('checked') : c.getAttribute('aria-checked') === 'true') ? 1 : undefined, ...(p.align ? { align: p.align } : {}) }, true);
          at.list.start = 1;
          next.item = true;
          walk(c, next); end();
          continue;
        }
        const m = /mso-list:\s*l\d+\s+level(\d)/i.exec(c.getAttribute('style') || '');
        if (m) { open({ list: 'bullet', level: Math.min(8, m[1] - 1) || undefined }, false); walk(c, next); end(); continue; }
        // The first paragraph of an item is the item itself.
        if (at.item && now && !now.runs.length) { walk(c, { ...next, item: false }); if (now) now.said = true; continue; }
        const kids = [...c.children].some((k) => BLOCK.has(k.localName));
        if (!kids) open({ ...p, ...(at.list && !p.style ? { level: Math.min(8, at.list.level + 1) } : {}) }, t === 'p' || t === 'div' && c.querySelector('br')); else end();
        walk(c, next);
        if (now && pre) { splitCode(); continue; }
        end();
      }
      deep--;
    }
    function splitCode() {
      const s = plain(now.runs).replace(/^\n|\n$/g, '');
      for (const l of s.split('\n')) blocks.push({ a: { style: 'code' }, runs: l ? [run(l)] : [], keep: true });
      now = null;
    }
    walk(doc.body, { a: {}, p: {} });
    end();
    let out = blocks.map((b) => (b.kind ? b : paraOf(b)));
    if (rich) out = sizes(out);
    return { blocks: out, pics, missed };
  }
  /** Word writes a size on every letter. The most common one is what plain text looks like here. */
  function sizes(blocks) {
    const n = new Map(), all = (f) => blocks.map((b) => (b.kind === 'p' ? f(b) : b.kind === 'table' ? { ...b, rows: b.rows.map((r) => ({ ...r, cells: r.cells.map((c) => c.map(f)) })) } : b));
    all((b) => { if (!b.a.style) for (const r of b.runs) n.set(r.a.size, (n.get(r.a.size) || 0) + r.t.length); return b; });
    const usual = [...n].sort((x, y) => y[1] - x[1])[0]?.[0];
    return all((b) => para(b.id, b.a, join(b.runs.map((r) => (r.a.size && (b.a.style || Math.abs(r.a.size - usual) < 0.6) ? run(r.t, look({ ...r.a, size: undefined }), r.o) : r)))));
  }
  Docs.read.html = html;
})();
