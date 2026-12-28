// Documents as plain text, Markdown and HTML, and the first two back again. Nothing here touches the page. Everything is escaped
// on the way out, and what comes in only ever becomes paragraphs with looks from format.js.
'use strict';
(() => {
  const D = typeof module !== 'undefined' ? require('./format.js') : Docs, F = D.format;
  const { run, look, shape, para, join, plain, slice, OBJECT, PLAIN, NORMAL, newId } = F;
  const edit = () => D.edit || require('./edit.js').edit;
  const math = () => D.math || require('./math.js').math, settled = (doc) => (doc.suggestions.size ? edit().settleAll(doc, () => true, true) : doc); // what is suggested counts as said
  /** The name that a heading has as a place in a page, the way most programs make them. */
  const slugs = (doc) => { const out = new Map(), had = new Map(); for (const h of edit().headings(doc)) { const s = h.text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-') || 'part', n = had.get(s) || 0; had.set(s, n + 1); out.set(h.id, n ? `${s}-${n}` : s); } return out; };
  const base64 = (b) => { if (typeof Buffer !== 'undefined') return Buffer.from(b).toString('base64'); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const unbase64 = (s) => Uint8Array.from(atob(s.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  /** The bytes of a picture that is written into a text as an address. */
  function dataPic(url) {
    const m = /^data:image\/[a-z0-9.+-]+;base64,([a-z0-9+/=\s]+)$/i.exec(url || '');
    if (!m) return null;
    try { const bytes = unbase64(m[1]), p = F.picture(bytes); return p && p.w && p.h ? { bytes, ...p } : null; } catch { return null; }
  }
  const numberOf = (doc) => new Map(edit().noteOrder(doc).map((n, i) => [n, i + 1]));

  // ---- plain text -------------------------------------------------------------------------------------------------------

  function text(doc, { apart = false } = {}) {
    doc = settled(doc);
    const notes = numberOf(doc), nums = edit().numbers(doc.blocks);
    const words = (b) => b.runs.map((r) => (r.o ? (r.o.note ? `[${notes.get(r.o.note)}]` : r.o.eq ?? (r.o.alt || '')) : r.t)).join('');
    const one = (b) => {
      if (b.kind === 'rule') return '———';
      if (b.kind === 'toc') return edit().tocOf(doc, b).map((h) => '  '.repeat(Math.max(0, h.level - 1)) + h.text).join('\n');
      if (b.kind !== 'p' && b.kind !== 'table') return '';
      if (b.kind === 'table') return b.rows.map((r) => r.cells.map((c) => c.map((p) => words(p)).join(' ').replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
      const mark = b.a.list === 'bullet' ? '• ' : b.a.list === 'number' ? nums.get(b.id) + ' ' : b.a.list === 'check' ? (b.a.done ? '[x] ' : '[ ] ') : '';
      return '  '.repeat(b.a.list ? b.a.level || 0 : 0) + mark + words(b);
    };
    let out = '';
    doc.blocks.forEach((b, i) => { out += one(b) + (apart && !(b.a?.list && doc.blocks[i + 1]?.a?.list) && !(b.a?.style === 'code' && doc.blocks[i + 1]?.a?.style === 'code') ? '\n\n' : '\n'); });
    const used = [...notes].filter(([n]) => doc.notes.has(n));
    if (used.length) out += (apart ? '' : '\n') + used.map(([n, k]) => `[${k}] ${doc.notes.get(n).map(words).join('\n')}\n`).join('');
    return apart ? out.replace(/\n+$/, '\n') : out;
  }
  /** Plain text. Every line is a paragraph. */
  function fromText(s) {
    return F.make({ blocks: F.clean(s).replace(/\n$/, '').split('\n').map((l) => para(newId(), NORMAL, l ? [run(l)] : [])) });
  }

  // ---- HTML ----------------------------------------------------------------------------------------------------------------

  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const TAGS = { title: 'h1', subtitle: 'p', h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', quote: 'blockquote', code: 'pre' }, CROPS = (o) => { const [t, right, b, l] = o.crop, w = o.w / (1 - l - right), h = o.h / (1 - t - b), n = (x) => Math.round(x * 10) / 10; return [`display:inline-block;overflow:hidden;width:${o.w}px;height:${o.h}px`, `max-width:none;width:${n(w)}px;height:${n(h)}px;margin:${n(-t * h)}px 0 0 ${n(-l * w)}px`]; };
  /** The styles that were changed for this document, as rules for a page. */
  const FACE = { sans: 'Inter,system-ui,sans-serif', serif: 'Georgia,serif', mono: 'ui-monospace,Consolas,monospace' };
  const worn = (styles) => Object.entries(styles).map(([n, a]) => `${{ normal: 'body', title: '.title', subtitle: '.subtitle', h1: 'h1:not(.title)', quote: 'blockquote', code: 'pre', caption: '.caption' }[n] || n}{${[a.font && `font-family:${FACE[a.font]}`, a.size && `font-size:${a.size}pt`, a.color && `color:${a.color}`, a.b !== undefined && `font-weight:${a.b ? 'bold' : 'normal'}`, a.i !== undefined && `font-style:${a.i ? 'italic' : 'normal'}`, a.u && 'text-decoration:underline', a.line && `line-height:${a.line}`, a.align && `text-align:${a.align}`, a.above !== undefined && `margin-top:${a.above}pt`, a.below !== undefined && `margin-bottom:${a.below}pt`].filter(Boolean).join(';')}}`).join('')
  const SHEET = 'body{font:16px/1.6 system-ui,sans-serif;max-width:46em;margin:3em auto;padding:0 1em;color:#111}h1,h2,h3,h4{font-weight:500;line-height:1.25}.title{font-size:2.2em;font-weight:300}.subtitle{font-size:1.2em;color:#555}p,li,blockquote,pre,td{white-space:pre-wrap;overflow-wrap:anywhere}blockquote{margin:1em 0;padding-left:1em;border-left:2px solid #ccc;color:#555}pre{margin:0;padding:0 1em;background:#f4f4f4}code{background:#f0f0f0;padding:.1em .3em;border-radius:3px}pre code{padding:0}table{border-collapse:collapse;width:100%;margin:1em 0}td{border:1px solid #ccc;padding:.4em .7em;vertical-align:top}td p{margin:0}img{max-width:100%;height:auto}th{border:1px solid #ccc;padding:.4em .7em;text-align:start;font-weight:600;background:#f5f5f5}th p{margin:0}.rows :is(td,th){border-width:1px 0}.none :is(td,th),.bands :is(td,th){border:0;background:none}.bands tr:nth-child(even){background:#f5f5f5}.caption{font-size:.82em;color:#555}hr{border:0;border-top:1px solid #ccc;margin:1.5em 0}nav a{display:block;color:inherit;text-decoration:none}ins{color:#11604f}del{color:#b3261e}.left{float:left;margin:0 1em .5em 0}.right{float:right;margin:0 0 .5em 1em}.checks{list-style:none;padding-left:1.4em}.break{break-after:page}section{margin-top:3em;border-top:1px solid #ccc;font-size:.88em}';
  /** `bare` leaves out what is around the text, for the clipboard. */
  function html(doc, title = '', bare = false) {
    const names = slugs(doc), pointed = new Map(), place = (b) => (bare ? '' : names.has(b.id) ? ` id="${esc(names.get(b.id))}"` : pointed.has(b.id) ? ` id="${pointed.get(b.id)}"` : '');
    if (!bare) for (const l of F.stories(doc)) for (const b of l) for (const q of b.kind === 'p' ? [b] : b.kind === 'table' ? b.rows.flatMap((x) => x.cells.flat()) : []) for (const x of q.runs) if (x.a.link?.[0] === '#' && !names.has(x.a.link.slice(1))) pointed.set(x.a.link.slice(1), 'place-' + x.a.link.slice(1));
    const notes = numberOf(doc);
    const words = (runs) => runs.map((r) => {
      const { a, o } = r;
      let s;
      if (o?.note) { const n = notes.get(o.note); s = bare ? '' : `<sup><a href="#note${n}" id="ref${n}">${n}</a></sup>`; } else if (o?.eq !== undefined) s = math().mathml(o.eq, runs.length === 1); else if (o?.pic) { const p = doc.pics.get(o.pic), cut = o.crop && !bare && CROPS(o), side = o.side ? ` class="${o.side}"` : ''; s = p ? `<img${cut ? ` style="${cut[1]}"` : side} src="data:${p.type};base64,${base64(p.bytes)}" alt="${esc(o.alt || '')}"${cut ? '' : ` width="${o.w}" height="${o.h}"`}>` : ''; if (s && cut) s = `<span${side} style="${cut[0]}">${s}</span>`; } else if (o) s = ''; else s = esc(r.t).replace(/\n/g, '<br>');
      if (a.code) s = `<code>${s}</code>`;
      if (a.up) s = a.up === 'sub' ? `<sub>${s}</sub>` : `<sup>${s}</sup>`;
      const css = [a.color && `color:${a.color}`, a.mark && `background-color:${a.mark}`, a.size && `font-size:${a.size}pt`, a.font && `font-family:${FACE[a.font]}`].filter(Boolean).join(';');
      if (css) s = `<span style="${css}">${s}</span>`;
      if (a.s) s = `<s>${s}</s>`;
      if (a.u) s = `<u>${s}</u>`;
      if (a.i) s = `<em>${s}</em>`;
      if (a.b) s = `<strong>${s}</strong>`;
      if (a.link?.[0] === '#') { const to = a.link.slice(1), n = names.get(to) || pointed.get(to); if (n && !bare) s = `<a href="#${esc(n)}">${s}</a>`; } else if (a.link) s = `<a href="${esc(a.link)}">${s}</a>`;
      return a.added ? `<ins>${s}</ins>` : a.removed ? `<del>${s}</del>` : s;
    }).join('');
    const list = (blocks) => {
      let out = '';
      const open = []; // the lists that are open, as [tag, level]
      const shut = (to) => { while (open.length && (to < 0 || open[open.length - 1][1] > to)) out += `</li></${open.pop()[0]}>`; };
      for (const b of blocks) {
        if (b.kind === 'p' && b.a.list) {
          const l = b.a.level || 0, tag = b.a.list === 'number' ? 'ol' : 'ul', last = () => open[open.length - 1];
          shut(l);
          if (last()?.[1] === l && (last()[0] !== tag || last()[2] !== b.a.list)) shut(l - 1 < 0 ? -1 : l - 1);
          if (last()?.[1] === l) out += '</li>'; else { out += `<${tag}${b.a.list === 'check' ? ' class="checks"' : ''}${b.a.start ? ` start="${b.a.start}"` : ''}>`; open.push([tag, l, b.a.list]); }
          out += `<li${css(b.a)}>${b.a.list === 'check' ? `<input type="checkbox"${b.a.done ? ' checked' : ''} disabled> ` : ''}${words(b.runs)}`;
          continue;
        }
        shut(-1);
        if (b.kind === 'break') out += bare ? '' : '<div class="break"></div>';
        else if (b.kind === 'rule') out += '<hr>';
        else if (b.kind === 'toc') out += bare ? '' : `<nav>${edit().tocOf(doc, b).map((h) => `<a href="#${esc(names.get(h.id))}" style="margin-left:${(h.level - 1) * 1.4}em">${esc(h.text)}</a>`).join('')}</nav>`;
        else if (b.kind === 'other') continue;
        else if (b.kind === 'table') {
          const g = edit().regionsOf(b)?.at, one = (c, r, i) => { const s = g?.[r][i], a = b.rows[r].looks?.[b.cols[i].id] || {}, t = b.a.head && !r ? 'th' : 'td', css = [a.fill && `background-color:${a.fill}`, a.across && `vertical-align:${a.across}`].filter(Boolean).join(';'); return s === 0 ? '' : `<${t}${s?.across > 1 ? ` colspan="${s.across}"` : ''}${s?.down > 1 ? ` rowspan="${s.down}"` : ''}${css ? ` style="${css}"` : ''}>${list(c)}</${t}>`; }, rows = b.rows.map((r, n) => `<tr>${r.cells.map((c, i) => one(c, n, i)).join('')}</tr>`);
          out += `<table${b.a.lines ? ` class="${b.a.lines}"` : ''}>${b.a.head ? `<thead>${rows.shift()}</thead>` : ''}<tbody>${rows.join('')}</tbody></table>`;
        }
        else { const tag = TAGS[b.a.style] || 'p', s = words(b.runs) || '<br>'; out += `<${tag}${/^((sub)?title|caption)$/.test(b.a.style) ? ` class="${b.a.style}"` : ''}${place(b)}${css(b.a)}>${tag === 'pre' ? `<code>${s}</code>` : s}</${tag}>`; }
        if (!bare) out += '\n';
      }
      shut(-1);
      return out;
    };
    const css = (a) => { const s = [a.align && `text-align:${a.align}`, a.line && `line-height:${a.line}`, !a.list && a.level && `margin-left:${a.level * 28}px`].filter(Boolean).join(';'); return s ? ` style="${s}"` : ''; };
    const body = list(doc.blocks), all = [...notes].filter(([n]) => doc.notes.has(n));
    if (bare) return `<meta charset="utf-8">${body}`;
    const under = all.length ? `<section><ol>${all.map(([n, k]) => `<li id="note${k}">${doc.notes.get(n).map((p) => words(p.runs)).join('<br>')} <a href="#ref${k}">↩</a></li>`).join('')}</ol></section>\n` : '';
    return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(title)}</title>\n<style>${SHEET}${worn(doc.styles)}</style>\n</head>\n<body>\n${body}${under}</body>\n</html>\n`;
  }

  // ---- to Markdown ------------------------------------------------------------------------------------------------------------

  function markdown(doc) {
    doc = settled(doc);
    const names = slugs(doc);
    const notes = numberOf(doc), pics = new Map(), nums = edit().numbers(doc.blocks), titled = doc.blocks.some((b) => b.a?.style === 'title') ? 1 : 0;
    const safe = (s) => s.replace(/[\\`*_[\]<]|\$(?=\S)|(?<=\S)\$/g, '\\$&').replace(/~~+/g, (m) => '\\~'.repeat(m.length)).replace(/!$/, '\\!').replace(/&(?=#?\w+;)/g, '\\&');
    const words = (runs, cell) => {
      let out = '';
      const br = cell ? '<br>' : '\\\n', punct = /[!-/:-@[-`{-~\u2010-\u2027]/, plainEnd = (c) => !c || /\s/.test(c) || punct.test(c);
      for (const [n, r] of runs.entries()) {
        const { a, o } = r;
        if (o?.note) { out += doc.notes.has(o.note) ? `[^${notes.get(o.note)}]` : ''; continue; }
        if (o?.eq !== undefined) { const t = math().latex(o.eq).replace(/\s+/g, ' ').replace(/\$/g, '\\$').trim(); if (t) out += cell ? `$${t.replace(/\|/g, '\\vert ')}$` : runs.length === 1 ? `$$${t}$$` : `$${t}$`; continue; }
        if (o && !o.pic) continue;
        if (o?.pic) { if (!doc.pics.has(o.pic)) continue; if (!pics.has(o.pic)) pics.set(o.pic, `picture${pics.size + 1}`); out += `![${safe(o.alt || '')}][${pics.get(o.pic)}]`; continue; }
        // Marks have to touch the words, so spaces at the ends go outside.
        const [, front, mid, back] = /^(\s*)([^]*?)(\s*)$/.exec(r.t), gap = (s) => s.replace(/\n/g, br);
        if (!mid) { out += gap(r.t); continue; }
        let s;
        if (a.code) { const ticks = '`'.repeat(Math.max(0, ...(mid.match(/`+/g) || []).map((x) => x.length)) + 1), t = mid.replace(/\n/g, ' '); s = ticks + (/^`|`$/.test(t) ? ` ${t} ` : t) + ticks; if (cell) s = s.replace(/\|/g, '\\|'); } else { s = safe(mid).replace(/\n/g, br); if (cell) s = s.replace(/\|/g, '\\|'); }
        if (a.up) s = a.up === 'sub' ? `<sub>${s}</sub>` : `<sup>${s}</sup>`;
        if (a.mark) s = `<mark>${s}</mark>`;
        if (a.u) s = `<u>${s}</u>`;
        // Marks next to a letter only count if they don't touch a comma or the like on the inside. Then tags say the same.
        const next = runs[n + 1], after = back || (next && (next.o || next.a !== PLAIN ? '<' : next.t[0])), stars = (a.link && (a.link[0] !== '#' || names.has(a.link.slice(1)))) || ((!punct.test(s[0]) || plainEnd(front || out[out.length - 1])) && (!punct.test(s[s.length - 1]) || plainEnd(after)));
        const wrap = (m, tag) => (stars ? m + s + m : `<${tag}>${s}</${tag}>`);
        if (a.s) s = wrap('~~', 's');
        if (a.i) s = wrap('*', 'em');
        if (a.b) s = wrap('**', 'strong');
        if (a.link?.[0] === '#') { const to = names.get(a.link.slice(1)); if (to) s = `[${s}](#${to})`; } else if (a.link) s = `[${s}](${a.link.replace(/[()\\<>]/g, (c) => '%' + c.charCodeAt(0).toString(16))})`;
        // Two marks that touch would be read as one, so an empty comment goes between.
        out += gap(front) + (/[*~]$/.test(out) && !front && /^[*~]/.test(s) ? '<!---->' : '') + s + gap(back);
      }
      return out;
    };
    const first = (s) => s.replace(/^(\s*)(>|[#+-](?=\s|$|#|-)|\d+[.)](?=\s|$))/, (m, sp, c) => sp + (/\d/.test(c) ? c.slice(0, -1) + '\\' + c.slice(-1) : '\\' + c)).replace(/^\s+/, (m) => '&nbsp;'.repeat(m.replace(/\n/g, '').length)).replace(/^(=|-{2,}|\|)/, '\\$1');
    const out = [];
    const { blocks } = doc;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.kind === 'break') { out.push('<div style="page-break-after: always"></div>', ''); continue; }
      if (b.kind === 'rule') { out.push('---', ''); continue; }
      if (b.kind === 'toc') { out.push('[TOC]', ''); continue; }
      if (b.kind === 'other') continue;
      if (b.kind === 'table') {
        const sides = b.cols.map((_, i) => { const l = new Set(b.rows.flatMap((r) => r.cells[i]).filter((p) => p.runs.length).map((p) => p.a.align)); return l.size === 1 ? { center: ' :---: |', right: ' ---: |' }[[...l][0]] || ' --- |' : ' --- |'; });
        const cell = (c) => c.map((p) => words(p.runs, true)).join('<br>').trim() || ' ', line = (r) => `| ${r.cells.map(cell).join(' | ')} |`;
        out.push(line(b.rows[0]), `|${sides.join('')}`, ...b.rows.slice(1).map(line), '');
        continue;
      }
      const { a } = b;
      if (a.style === 'code') {
        const l = [];
        for (; blocks[i]?.a?.style === 'code'; i++) l.push(plain(blocks[i].runs).replaceAll(OBJECT, ''));
        i--;
        const fence = '`'.repeat(Math.max(3, ...l.map((x) => (/^`+/.exec(x) || [''])[0].length + 1)));
        out.push(fence, ...l, fence, '');
        continue;
      }
      const s = words(b.runs);
      if (a.list) {
        const mark = a.list === 'number' ? /^\d/.test(nums.get(b.id)) ? nums.get(b.id) : `${count(blocks, i)}.` : '-', pad = '    '.repeat(a.level || 0);
        out.push(pad + mark + ' ' + (a.list === 'check' ? (a.done ? '[x] ' : '[ ] ') : '') + (first(s) || '&nbsp;').replace(/\n/g, '\n' + pad + '    '));
        if (!blocks[i + 1]?.a?.list) out.push('');
        continue;
      }
      if (!s.trim()) continue;
      const level = { title: 1, h1: 1 + titled, h2: 2 + titled, h3: 3 + titled, h4: 4 + titled }[a.style];
      if (level) out.push('#'.repeat(level) + ' ' + s.replace(/\\?\n/g, ' ').replace(/#$/, '\\#'), '');
      else if (a.style === 'quote') out.push('> ' + first(s).replace(/\n/g, '\n> '), ...(blocks[i + 1]?.a?.style === 'quote' ? ['>'] : ['']));
      else out.push(first(s), '');
    }
    for (const [n, k] of notes) if (doc.notes.has(n)) out.push(`[^${k}]: ${doc.notes.get(n).map((p) => words(p.runs)).join('\\\n').replace(/\n/g, '\n    ')}`, '');
    for (const [id, name] of pics) out.push(`[${name}]: data:${doc.pics.get(id).type};base64,${base64(doc.pics.get(id).bytes)}`, '');
    return out.join('\n').replace(/\n+$/, '\n');
  }
  function count(blocks, i) {
    let n = 1;
    const l = blocks[i].a.level || 0;
    for (let k = i - 1; k >= 0 && blocks[k].a?.list && (blocks[k].a.level || 0) >= l; k--) if ((blocks[k].a.level || 0) === l) { if (blocks[k].a.list !== 'number') break; n++; }
    return n;
  }

  // ---- from Markdown --------------------------------------------------------------------------------------------------------------

  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', ndash: '–', mdash: '—', euro: '€', middot: '·', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
  const entity = (m, e) => { if (e[0] !== '#') return NAMED[e] ?? m; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1)); return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ''; };
  const TAG_LOOK = { u: { u: 1 }, ins: { u: 1 }, mark: { mark: '#fff3a3' }, sup: { up: 'super' }, sub: { up: 'sub' }, b: { b: 1 }, strong: { b: 1 }, i: { i: 1 }, em: { i: 1 }, s: { s: 1 }, del: { s: 1 }, code: { code: 1 }, kbd: { code: 1 } };

  /** One paragraph of Markdown as runs. `refs` has the addresses and pictures that are written at the end of the text. */
  function inline(s, ctx, base = {}, deep = 0) {
    const parts = []; // text with a look, or marks that may turn out to be letters
    const say = (t, a = {}) => { if (t) parts.push({ t, a: { ...a } }); };
    let i = 0, buf = '';
    const flush = () => { say(buf); buf = ''; };
    const put = (runs) => { flush(); for (const r of runs) parts.push({ run: r, a: {} }); };
    const close = (from) => { let d = 0; for (let k = from; k < s.length; k++) { if (s[k] === '\\') k++; else if (s[k] === '[') d++; else if (s[k] === ']' && !d--) return k; } return -1; };
    while (i < s.length) {
      const c = s[i], rest = () => s.slice(i, i + 4200);
      let m;
      if (c === '\\') { if (s[i + 1] === '\n') { buf += '\n'; i += 2; while (s[i] === ' ') i++; } else if (/[!-/:-@[-`{-~]/.test(s[i + 1] || '')) { buf += s[i + 1]; i += 2; } else { buf += c; i++; } continue; }
      if (c === '`') {
        const n = /^`+/.exec(s.slice(i, i + 100))[0], at = ends(s, i + n.length, n.length);
        if (at < 0) { buf += n; i += n.length; continue; }
        let t = s.slice(i + n.length, at).replace(/\n/g, ' ');
        if (/^ .*[^ ].* $/.test(t)) t = t.slice(1, -1);
        flush(); say(t, { code: 1 }); i = at + n.length; continue;
      }
      if (c === '!' && s[i + 1] === '[') {
        const e = close(i + 2), alt = e > 0 && s.slice(i + 2, e).replace(/\\(.)/g, '$1');
        if (e > 0 && (m = /^\(\s*<?((?:[^\s()<>]|\([^\s()]*\))*)>?(?:\s+["'][^"']*["'])?\s*\)/.exec(s.slice(e + 1))) || (e > 0 && (m = /^\[([^\]]*)\]/.exec(s.slice(e + 1, e + 300))) && (m[1] = ctx.refs.get((m[1] || alt).toLowerCase())))) {
          const p = dataPic(m[1]);
          if (p) { const id = ctx.pic(p), k = Math.min(1, 604 / p.w); put([run(OBJECT, PLAIN, F.thing({ pic: id, w: p.w * k, h: p.h * k, alt }))]); } else { const l = F.link(m[1]); ctx.missed++; put(alt || l ? [run(alt || l, look({ link: l }))] : []); }
          i = e + 1 + m[0].length; continue;
        }
      }
      if (c === '[') {
        if ((m = /^\[\^([^\]\s]+)\]/.exec(s.slice(i, i + 80))) && ctx.notes.has(m[1])) { const o = ctx.note(m[1]); if (o) put([run(OBJECT, PLAIN, o)]); i += m[0].length; continue; }
        const e = close(i + 1);
        if (e > 0 && deep < 4) {
          const words = s.slice(i + 1, e), after = s.slice(e + 1, e + 4200);
          let url = null, l = 0;
          if ((m = /^\(\s*<?((?:[^\s()<>]|\([^\s()]*\))*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/.exec(after))) { url = m[1]; l = m[0].length; } else if ((m = /^\[([^\]]*)\]/.exec(after)) && ctx.refs.has((m[1] || words).toLowerCase())) { url = ctx.refs.get((m[1] || words).toLowerCase()); l = m[0].length; } else if (ctx.refs.has(words.toLowerCase())) url = ctx.refs.get(words.toLowerCase());
          if (url !== null) { const to = url[0] === '#' ? '#' + ctx.place(url.slice(1)) : F.link(url); put(inline(words, ctx, {}, deep + 1).map((r) => (to ? run(r.t, look({ ...r.a, link: to }), r.o) : r))); i = e + 1 + l; continue; }
        }
      }
      if (c === '$' && (m = /^\$\$((?:[^$\\]|\\[^])+)\$\$/.exec(rest()) || /^\$(?![\s$])((?:[^$\\]|\\[^])*?[^\s\\$]|\\.)\$(?!\d)/.exec(rest()))) { put([run(OBJECT, PLAIN, F.thing({ eq: m[1].replace(/\\\$/g, '$') }))]); i += m[0].length; continue; }
      if (c === '<') {
        if ((m = /^<((?:https?:\/\/|mailto:)[^\s<>]+|[\w.+-]+@[\w.-]+\.\w+)>/i.exec(rest()))) { const l = F.link(/^(https?|mailto):/i.test(m[1]) ? m[1] : 'mailto:' + m[1]); flush(); say(m[1].replace(/^mailto:/i, ''), l ? { link: l } : {}); i += m[0].length; continue; }
        if ((m = /^<br\s*\/?>/i.exec(rest()))) { buf += '\n'; i += m[0].length; continue; }
        if ((m = /^<!--[^]*?-->/.exec(rest()))) { flush(); parts.push({ t: '', a: {} }); i += m[0].length; continue; }
        if ((m = /^<(\/?)([a-z][a-z0-9]*)(?:\s[^<>]*)?\/?>/i.exec(rest()))) { const k = m[2].toLowerCase(); if (TAG_LOOK[k]) { flush(); parts.push({ tag: k, open: !m[1] }); } i += m[0].length; continue; }
      }
      if (c === '&' && (m = /^&(#\d{1,7}|#x[0-9a-f]{1,6}|\w{2,8});/i.exec(s.slice(i, i + 12)))) { buf += entity(m[0], m[1]).replace(/\u00a0/g, ' '); i += m[0].length; continue; }
      if ((c === '*' || c === '_' || c === '~') && (m = /^(\*+|_+|~+)/.exec(s.slice(i, i + 50)))) {
        const l = s[i - 1] ?? ' ', r = s[i + m[0].length] ?? ' ', sp = /\s/, pu = /[!-/:-@[-`{-~\u2010-\u2027]/;
        const left = !sp.test(r) && (!pu.test(r) || sp.test(l) || pu.test(l)), right = !sp.test(l) && (!pu.test(l) || sp.test(r) || pu.test(r));
        if (c === '~' && m[0].length !== 2) { buf += m[0]; i += m[0].length; continue; }
        flush();
        parts.push({ c, n: m[0].length, open: left && (c !== '_' || !right || pu.test(l)), shut: right && (c !== '_' || !left || pu.test(r)), a: {} });
        i += m[0].length; continue;
      }
      if (c === 'h' && !/\w/.test(s[i - 1] || '') && (m = /^https?:\/\/(?:(?!~~)[^\s<>\\*`[\]]|\\[!-/:-@[-`{-~])*/i.exec(rest()))) { m[0] = m[0].replace(/(?:\\?[.,;:!?"')*_~])+$/, ''); const l = F.link(m[0].replace(/\\(.)/g, '$1')); flush(); say(m[0].replace(/\\(.)/g, '$1'), l ? { link: l } : {}); i += m[0].length; continue; }
      buf += c; i++;
    }
    flush();
    // Marks in pairs. What finds no partner stays as letters.
    const add = (from, to, a) => { for (let k = from; k < to; k++) if (parts[k].a) parts[k].a = { ...a, ...parts[k].a }; };
    for (let k = 0; k < parts.length; k++) {
      const p = parts[k];
      if (!p.c || !p.shut) continue;
      for (let j = k - 1; j >= 0 && p.n > 0; j--) {
        const o = parts[j];
        if (o.c !== p.c || !o.open || !o.n) continue;
        const n = p.c === '~' ? 2 : Math.min(o.n, p.n) >= 2 ? 2 : 1;
        add(j + 1, k, p.c === '~' ? { s: 1 } : n === 2 ? { b: 1 } : { i: 1 });
        o.n -= n; p.n -= n;
        for (let q = j + 1; q < k; q++) if (parts[q].c) parts[q].open = parts[q].shut = false;
        if (o.n) j++;
      }
    }
    for (let k = 0; k < parts.length; k++) if (parts[k].tag && parts[k].open) { const e = parts.findIndex((q, j) => j > k && q.tag === parts[k].tag && !q.open); if (e > 0) add(k + 1, e, TAG_LOOK[parts[k].tag]); }
    return join(parts.flatMap((p) => { if (p.tag) return []; const a = look({ ...base, ...p.a, ...(p.run?.a || {}) }); return p.run ? [run(p.run.t, a, p.run.o)] : [run(F.clean(p.c ? p.c.repeat(p.n) : p.t), a)]; }));
  }
  function ends(s, from, n) { for (const m of s.slice(from).matchAll(/`+/g)) if (m[0].length === n) return from + m.index; return -1; }

  function fromMarkdown(source) {
    let lines = F.clean(source).split('\n').map((l) => l.replace(/^\t+/, (t) => '    '.repeat(t.length)));
    const notes = new Map(), refs = new Map(), pics = new Map(), found = new Map(), used = new Map();
    const wanted = new Map(); // the places that something points to, by their names, with the id that each will have
    const ctx = { notes, refs, missed: 0, place: (n) => { try { n = decodeURIComponent(n); } catch {} n = n.toLowerCase(); if (!wanted.has(n)) wanted.set(n, newId()); return wanted.get(n); }, pic: (p) => { const k = base64(p.bytes); if (!found.has(k)) { const id = newId(); found.set(k, id); pics.set(id, { type: p.type, bytes: p.bytes }); } return found.get(k); }, note: (n) => { if (used.has(n)) return null; used.set(n, newId()); return F.thing({ note: used.get(n) }); } };
    // Addresses and footnotes are written at the end, so they are looked for first.
    const rest = [];
    let fence = null;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], f = /^ {0,3}(`{3,}|~{3,})/.exec(l);
      if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !l.trim().slice(f[1].length)) fence = null; rest.push(l); continue; }
      if (f) { fence = f[1]; rest.push(l); continue; }
      let m = /^ {0,3}\[\^([^\]\s]+)\]:\s*(.*)$/.exec(l);
      if (m) { const t = [m[2]]; while (i + 1 < lines.length && (/^( {2,}|\t)\S/.test(lines[i + 1]) || (lines[i + 1].trim() && !/^\s*\[/.test(lines[i + 1]) && t[t.length - 1].trim() && !/^(#|>|[-*+] |\d+\. |```|\|)/.test(lines[i + 1])))) t.push(lines[++i].trim()); notes.set(m[1], t.join('\n')); continue; }
      m = /^ {0,3}\[([^\]^][^\]]*)\]:\s*<?(\S+?)>?(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*$/.exec(l);
      if (m) { refs.set(m[1].toLowerCase(), m[2]); continue; }
      rest.push(l);
    }
    lines = rest;
    const soft = (s) => s.replace(/(\\)?\n/g, (m, b) => (b ? '\\\n' : ' '));
    const blocks = [], add = (s, a = NORMAL) => { blocks.push(para(newId(), a, inline(s, ctx))); };
    const cellsOf = (l) => { const out = ['']; const t = l.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1'); for (let k = 0; k < t.length; k++) { if (t[k] === '\\' && t[k + 1] === '|') { out[out.length - 1] += '|'; k++; } else if (t[k] === '|') out.push(''); else out[out.length - 1] += t[k]; } return out.map((c) => c.trim()); };
    const starts = (l) => /^ {0,3}(#{1,6}(\s|$)|>|```|~~~|([-*_])( *\3){2,}\s*$)|^\s*([-*+]|\d{1,9}[.)])(\s|$)/.test(l) || /^<div[^>]*page-break/i.test(l.trim());
    function part(list, quote) {
      let last = 0; // the indentation of each open level of a list
      let levels = [];
      const mine = (a) => shape({ ...a, ...(quote && !a.style ? { style: 'quote' } : {}) });
      for (let i = 0; i < list.length; i++) {
        const l = list[i];
        if (!l.trim()) continue;
        let m = /^( {0,3})(`{3,}|~{3,})\s*\S*\s*$/.exec(l);
        if (m) { for (i++; i < list.length && !(list[i].trim().startsWith(m[2]) && !list[i].trim().replace(/^[`~]+/, '')); i++) blocks.push(para(newId(), shape({ style: 'code' }), list[i] ? [run(list[i])] : [])); levels = []; continue; }
        m = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*))?$/.exec(l);
        if (m && !/^\s*([-*_])( *\1){2,}\s*$/.test(l)) {
          const deep = m[1].length;
          while (levels.length && deep < levels[levels.length - 1].text && deep <= levels[levels.length - 1].at) { if (deep === levels[levels.length - 1].at) break; levels.pop(); }
          if (!levels.length || deep >= levels[levels.length - 1].text) levels.push({ at: deep, text: deep + 2, n: 0 });
          const top = levels[levels.length - 1], num = /\d/.test(m[2]);
          let text = m[3] || '', a = { list: num ? 'number' : 'bullet', level: Math.min(8, levels.length - 1) || undefined };
          const box = /^\[([ xX])\]\s+/.exec(text);
          if (box && !num) { a = { ...a, list: 'check', done: box[1] === ' ' ? undefined : 1 }; text = text.slice(box[0].length); }
          if (top.num !== num) { top.num = num; top.n = 0; }
          if (num && !top.n && parseInt(m[2]) !== 1) a.start = parseInt(m[2]) || undefined;
          top.n++;
          while (i + 1 < list.length && list[i + 1].trim() && !starts(list[i + 1])) text += '\n' + list[++i].trim();
          add(soft(text), mine(a));
          last = i;
          continue;
        }
        if (levels.length && /^ {2,}/.test(l) && last === i - 2) { // another paragraph of the same item
          let text = l.trim();
          while (i + 1 < list.length && list[i + 1].trim() && !starts(list[i + 1])) text += '\n' + list[++i].trim();
          add(soft(text), mine({ level: Math.min(8, levels.length) }));
          last = i;
          continue;
        }
        levels = [];
        if ((m = /^ {0,3}(#{1,6})\s+(.*?)(\s+#+)?\s*$/.exec(l))) { add(m[2], shape({ style: 'h' + Math.min(4, m[1].length) })); continue; }
        if (/^ {0,3}([-*_])( *\1){2,}\s*$/.test(l)) { if (!quote) blocks.push(F.mark('rule', {})); continue; }
        if (/^ {0,3}\[{1,2}_?toc_?\]{1,2}\s*$/i.test(l)) { if (!quote) blocks.push(F.mark('toc', { levels: 3 })); continue; }
        if (/^ {0,3}\$\$\s*$/.test(l)) { const to = list.findIndex((x, n) => n > i && /\$\$\s*$/.test(x)); if (to > 0) { const eq = [...list.slice(i + 1, to), list[to].replace(/\$\$\s*$/, '')].join(' ').trim(); if (eq) blocks.push(para(newId(), mine({}), [run(OBJECT, PLAIN, F.thing({ eq }))])); i = to; continue; } }
        if (/^<div[^>]*page-break-after[^>]*>\s*(<\/div>)?$/i.test(l.trim())) { if (!quote) blocks.push({ id: newId(), kind: 'break' }); continue; }
        if (/^ {0,3}>/.test(l)) { const q = []; for (; i < list.length && list[i].trim() && (/^ {0,3}>/.test(list[i]) || !starts(list[i])); i++) q.push(list[i].replace(/^ {0,3}> ?/, '')); i--; part(q, true); continue; }
        if (l.includes('|') && i + 1 < list.length && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(list[i + 1]) && list[i + 1].includes('-') && cellsOf(l).length === cellsOf(list[i + 1]).length && !quote) {
          const rows = [cellsOf(l)], head = list[i + 1];
          for (i += 2; i < list.length && list[i].includes('|') && list[i].trim(); i++) rows.push(cellsOf(list[i]));
          i--;
          const n = Math.min(200, rows[0].length), sides = cellsOf(head).map((x) => (/^:-+:$/.test(x) ? 'center' : /^-+:$/.test(x) ? 'right' : undefined));
          blocks.push({ id: newId(), kind: 'table', a: F.table({ head: 1 }), cols: Array.from({ length: n }, () => ({ id: newId(), w: 100 })), rows: rows.map((r) => ({ id: newId(), cells: Array.from({ length: n }, (_, k) => [para(newId(), shape({ align: sides[k] }), inline(r[k] || '', ctx))]) })) });
          continue;
        }
        let text = l.trim();
        let under = 0;
        while (i + 1 < list.length && list[i + 1].trim()) {
          const next = list[i + 1];
          if (/^ {0,3}(=+|-{2,})\s*$/.test(next)) { under = next.includes('=') ? 1 : 2; i++; break; }
          if (starts(next)) break;
          text += (/ {2,}$/.test(list[i]) ? '\\' : '') + '\n' + next.trim(); i++;
        }
        add(soft(text), under ? shape({ style: 'h' + under }) : mine({}));
      }
    }
    part(lines, false);
    // One big heading at the top with smaller ones below is a title.
    const heads = blocks.filter((b) => /^h\d$/.test(b.a?.style || '')), ones = heads.filter((b) => b.a.style === 'h1');
    let list = blocks;
    if (ones.length === 1 && blocks[0] === ones[0] && heads.length > 1) list = blocks.map((b) => (!/^h\d$/.test(b.a?.style || '') ? b : para(b.id, shape({ ...b.a, style: b === ones[0] ? 'title' : 'h' + (b.a.style[1] - 1) }), b.runs)));
    const texts = new Map();
    for (const [n, t] of notes) if (used.has(n)) texts.set(used.get(n), [para(newId(), NORMAL, inline(soft(t), { ...ctx, notes: new Map() }))]);
    // Links to a heading find it by the name it gets from its words.
    if (wanted.size) {
      const by = new Map(); for (const [id, n] of slugs({ blocks: list })) by.set(n.toLowerCase(), id);
      const real = new Map([...wanted].map(([n, id]) => ['#' + id, by.has(n) ? '#' + by.get(n) : undefined])), fix = (p) => (p.runs.some((x) => real.has(x.a.link)) ? para(p.id, p.a, join(p.runs.map((x) => (real.has(x.a.link) ? run(x.t, look({ ...x.a, link: real.get(x.a.link) }), x.o) : x)))) : p);
      list = list.map((b) => (b.kind === 'p' ? fix(b) : b.kind === 'table' ? { ...b, rows: b.rows.map((x) => ({ ...x, cells: x.cells.map((c) => c.map(fix)) })) } : b));
      for (const [n, l] of texts) texts.set(n, l.map(fix));
    }
    return F.make({ blocks: F.whole(list), notes: texts, pics });
  }

  D.write = { text, html, markdown };
  D.read = { text: fromText, markdown: fromMarkdown };
  D.dataPic = dataPic;
  const bytesOf = (s) => new TextEncoder().encode(s), wordsOf = (b) => new TextDecoder().decode(b).replace(/^\ufeff/, '');
  D.imports = { ...D.imports, md: async (b) => F.write(fromMarkdown(wordsOf(b))), markdown: async (b) => F.write(fromMarkdown(wordsOf(b))), txt: async (b) => F.write(fromText(wordsOf(b))) };
  D.exports = { ...D.exports,
    md: async (b) => new Blob([bytesOf(markdown(F.read(b)))], { type: 'text/markdown;charset=utf-8' }),
    html: async (b, name) => new Blob([bytesOf(html(F.read(b), name))], { type: 'text/html;charset=utf-8' }),
    txt: async (b) => new Blob([bytesOf(text(F.read(b), { apart: true }))], { type: 'text/plain;charset=utf-8' }) };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
