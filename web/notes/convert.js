// Notes from elsewhere, and notes for elsewhere: Markdown, plain text, HTML, and what Google Keep gives you as a takeout.
// Nothing here needs a page. HTML is taken apart by our own code, so nothing in it can load or run.
'use strict';
(() => {
  const N = typeof module !== 'undefined' ? require('./find.js') : Notes, F = N.format, E = N.edit;
  const zipper = () => (typeof module !== 'undefined' ? require('../zip.js') : Zip);
  const { row, run, join, slice, length, plain, shape, look, NORMAL, PLAIN, lineId } = F;
  const words = (bytes) => new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8').decode(bytes).replace(/^\ufeff/, '');
  const line = (runs, a) => row(lineId(), shape(a), runs);

  // ---- plain text ----------------------------------------------------------------------------------------------------------

  /** One line of text. Boxes and dots at its start make it an item of a list. */
  function textLine(s) {
    const m = /^(\s*)(?:(?:[-*+] )?\[([ xX]?)\]|([☐□])|([☑☒✓✔✅])) ?(.*)$/u.exec(s);
    const into = (sp) => Math.min(F.DEEP, Math.floor(sp.replace(/\t/g, '    ').length / 2)) || undefined;
    if (m && (m[5] || m[2] !== undefined)) return line(m[5] ? [run(m[5])] : [], { is: 'check', in: into(m[1]), done: (m[4] || /x/i.test(m[2] || '')) && 1 });
    const b = /^(\s*)[-*+•‣◦] (.*)$/u.exec(s);
    if (b) return line(b[2] ? [run(b[2])] : [], { is: 'bullet', in: into(b[1]) });
    return line(s ? [run(s)] : []);
  }
  function fromText(s) {
    const all = F.clean(s).replace(/\n+$/, '').split('\n');
    return all.map(textLine);
  }
  const box = (l) => '    '.repeat(E.deep(l)) + (l.a.is === 'check' ? (l.a.done ? '- [x] ' : '- [ ] ') : l.a.is === 'bullet' ? '- ' : '');
  /** Lines as text, for the clipboard and for files. */
  function toText(body) { const nums = E.numbers(body); return body.map((l) => (l.a.is === 'number' ? '    '.repeat(E.deep(l)) + `${nums.get(l.id)}. ` : box(l)) + plain(l.runs)).join('\n'); }

  // ---- to Markdown ------------------------------------------------------------------------------------------------------------

  const safe = (s) => s.replace(/[\\`*_[\]<]/g, '\\$&').replace(/~~+/g, (m) => '\\~'.repeat(m.length)).replace(/!$/, '\\!').replace(/&(?=#?\w+;)/g, '\\&');
  function inlineTo(runs) {
    let out = '';
    for (const r of runs) {
      // Marks have to touch the words, so spaces at the ends go outside.
      const [, front, mid, back] = /^(\s*)([^]*?)(\s*)$/.exec(r.t);
      if (!mid) { out += r.t; continue; }
      let s = safe(mid);
      if (r.a.u) s = `<u>${s}</u>`;
      if (r.a.s) s = `~~${s}~~`;
      if (r.a.i) s = `*${s}*`;
      if (r.a.b) s = `**${s}**`;
      if (r.a.link) s = `[${s}](${r.a.link.replace(/[()\\<>]/g, (c) => '%' + c.charCodeAt(0).toString(16))})`;
      // Two marks that touch would be read as one, so an empty comment goes between. An address would take them along.
      out += front + (!front && ((/^[*~]/.test(s) && /[*~]$/.test(out)) || (/^[*~[]/.test(s) && /https?:\/\/\S*$/i.test(out))) ? '<!---->' : '') + s + back;
    }
    return out;
  }
  const first = (s) => s.replace(/^(\s*)(>|[#+-](?=\s|$|#|-)|\d+[.)](?=\s|$))/, (m, sp, c) => sp + (/\d/.test(c) ? c.slice(0, -1) + '\\' + c.slice(-1) : '\\' + c)).replace(/^(=|-{2,}|\|)/, '\\$1');
  const isHead = (l) => l.a.is === 'h1' || l.a.is === 'h2';
  /** Whether Markdown needs an empty line between two lines, or has one there that says nothing. `gap` is how many there are already. */
  const apart = (p, q, gap) => isHead(p) || isHead(q) || E.isList(p) !== E.isList(q) || (E.isList(p) && E.isList(q) && gap > 0);
  function toMarkdown(body) {
    const nums = E.numbers(body), out = [], full = (l) => plain(l.runs).trim() || E.isList(l);
    let last = null, gap = 0;
    for (const l of body) {
      if (!full(l)) { gap++; continue; }
      if (last && apart(last, l, gap)) gap++;
      for (; gap; gap--) out.push('');
      const pad = '    '.repeat(E.deep(l)), s = inlineTo(l.runs).replace(/\n/g, '  \n' + (E.isList(l) ? pad + '    ' : ''));
      if (isHead(l)) out.push((l.a.is === 'h1' ? '## ' : '### ') + inlineTo(l.runs).replace(/\n/g, ' ').trim());
      else if (E.isList(l)) out.push((l.a.is === 'number' ? `${pad}${nums.get(l.id)}. ` : box(l)) + first(s));
      else { if (last && !E.isList(last) && !isHead(last) && out[out.length - 1]) out[out.length - 1] += '  '; out.push(first(s)); }
      last = l;
    }
    return out.join('\n');
  }
  /** A whole note. Its title is a heading, and pictures are only named, with `files` as where they are. */
  function noteMarkdown(n, files) {
    const pics = files ? n.media.filter((m) => files.has(F.thingId(m))).map((m) => `![${safe(m.alt || '')}](${files.get(F.thingId(m))})`) : [];
    return [n.title.trim() && `# ${inlineTo([run(n.title.trim())])}`, pics.join('\n'), toMarkdown(n.body)].filter(Boolean).join('\n\n') + '\n';
  }

  // ---- from Markdown ------------------------------------------------------------------------------------------------------------

  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', ndash: '–', mdash: '—', euro: '€', middot: '·', bull: '•', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', deg: '°', times: '×', rarr: '→', larr: '←', eacute: 'é', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß' };
  const entity = (m, e) => { if (e[0] !== '#') return Object.hasOwn(NAMED, e) ? NAMED[e] : m; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1)); return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : n === 9 || n === 10 ? ' ' : ''; };
  const entities = (s) => s.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, entity);

  const WIDE = 20000; // a longer line is taken as it is, as looking for marks in it could take forever
  function inlineFrom(s, base = {}, level = 0) {
    if (s.length > WIDE) return [run(entities(s), look(base))];
    const out = [];
    let i = 0, buf = '';
    const flush = () => { if (buf) out.push(run(buf, look(base))); buf = ''; };
    const nested = (t, a) => { flush(); out.push(...inlineFrom(t, { ...base, ...a }, level + 1)); };
    /** Where the mark closes again: not after a space, and not behind a backslash. */
    const never = {}; // marks that don't close any more, so that it isn't looked for again
const close = (m, from) => {
      if (never[m]) return -1;
      for (let k = from; k < s.length; k++) {
        if (s[k] === '\\') { k++; continue; }
        if (!s.startsWith(m, k) || k === from || /\s/.test(s[k - 1])) continue;
        if (m.length === 1 && s[k + 1] === m) { k++; continue; }
        if (m[0] === '_' && /[\p{L}\p{N}]/u.test(s[k + m.length] || '')) continue;
        return k;
      }
      never[m] = true;
      return -1;
    };
    while (i < s.length) {
      const c = s[i], two = s.slice(i, i + 2);
      if (c === '\\' && /[!-/:-@[-`{-~]/.test(s[i + 1] || '')) { buf += s[i + 1]; i += 2; continue; }
      if (level < 12) {
        const mark = ['**', '__', '~~'].includes(two) ? two : c === '*' || c === '_' ? c : null;
        if (mark && !/\s/.test(s[i + mark.length] || ' ') && !(mark[0] === '_' && /[\p{L}\p{N}]/u.test(s[i - 1] || ''))) {
          let k = close(mark, i + mark.length);
          if (k > 0 && mark.length === 2 && s[k + 2] === mark[0] && s[k + 3] !== mark[0]) k++; // ***both***
          if (k > 0) { nested(s.slice(i + mark.length, k), mark === '~~' ? { s: 1 } : mark.length === 2 ? { b: 1 } : { i: 1 }); i = k + mark.length; continue; }
        }
        if (c === '`') { const k = s.indexOf('`', i + 1); if (k > i + 1) { buf += s.slice(i + 1, k); i = k + 1; continue; } }
        if (c === '[') {
          let d = 0, k = i + 1;
          for (const far = Math.min(s.length, i + 1000); k < far; k++) { if (s[k] === '\\') k++; else if (s[k] === '[') d++; else if (s[k] === ']' && !d--) break; }
          const m = s[k + 1] === '(' && /^\(\s*<?([^\s<>()]*(?:\([^\s<>()]*\)[^\s<>()]*)*)>?(?:\s+"[^"]*")?\s*\)/.exec(s.slice(k + 1, k + 4500)), to = m && F.link(entities(m[1]));
          if (m) { nested(s.slice(i + 1, k), to ? { link: to } : {}); i = k + 1 + m[0].length; continue; }
        }
        if (c === '<') {
          const rest = s.slice(i, i + 4200), a = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(rest), u = /^<(u|b|i|s|strong|em|del|ins)>/i.exec(rest), z = /^<!--.*?-->|^<br\s*\/?>/i.exec(rest);
          if (a && F.link(a[1])) { flush(); out.push(run(a[1], look({ ...base, link: a[1] }))); i += a[0].length; continue; }
          if (z) { if (/^<b/i.test(z[0])) buf += '\n'; i += z[0].length; continue; }
          const k = u ? s.toLowerCase().indexOf(`</${u[1].toLowerCase()}>`, i) : -1;
          if (k > 0) { nested(s.slice(i + u[0].length, k), { [{ u: 'u', ins: 'u', b: 'b', strong: 'b', i: 'i', em: 'i', s: 's', del: 's' }[u[1].toLowerCase()]]: 1 }); i = k + u[0].length + 1; continue; }
        }
        const url = c === 'h' && !base.link && !/[\p{L}\p{N}]/u.test(s[i - 1] || '') && /^https?:\/\/[^\s<>"\\]*[^\s<>"\\'.,;:!?)\]*_~]/i.exec(s.slice(i, i + 4000));
        if (url && F.link(url[0])) { flush(); out.push(run(url[0], look({ ...base, link: url[0] }))); i += url[0].length; continue; }
      }
      if (c === '&') { const m = /^&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/i.exec(s.slice(i, i + 12)); if (m) { buf += entities(m[0]); i += m[0].length; continue; } }
      buf += c; i++;
    }
    flush();
    return join(out);
  }
  /** The lines of a note from Markdown, its title, and the pictures that it names. A line stays a line. */
  function fromMarkdown(source) {
    const all = F.clean(source).split('\n'), body = [], pics = [], steps = [];
    let title = '', gap = 0, last = null, code = null;
    const put = (l, more) => { if (last) { if (gap && apart(last, l, gap)) gap--; for (; gap; gap--) body.push(line([])); } gap = 0; body.push(l); last = l; return more; };
    for (let s of all) {
      const fence = /^\s*(```+|~~~+)/.exec(s);
      if (code) { if (fence && s.trim().startsWith(code)) code = null; else put(line(s ? [run(s)] : [])); continue; }
      if (fence) { code = fence[1]; continue; }
      const data = s.length > WIDE && /^\s*!\[([^\]]{0,500})\]\((data:[^\s)]+)\)\s*$/.exec(s);
      if (data) { pics.push({ src: data[2], alt: data[1] }); continue; }
      if (s.length <= WIDE) s = s.replace(/(?<!\\)!\[((?:[^\]\\]|\\.)*)\]\(\s*<?([^\s<>)]+)>?(?:\s+"[^"]*")?\s*\)/g, (m, alt, src) => { pics.push({ src: entities(src), alt: alt.replace(/\\(.)/g, '$1') }); return ''; });
      const t = s.trimEnd();
      if (!t.trim()) { if (last) gap++; continue; }
      const head = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?$/.exec(t);
      if (head) {
        if (head[1].length === 1 && !title && !body.length) { title = plain(inlineFrom(head[2])); continue; }
        put(line(inlineFrom(head[2]), { is: head[1].length < 3 ? 'h1' : 'h2' }));
        continue;
      }
      if (/^ {0,3}([-*_])(\s*\1){2,}$/.test(t)) { if (last) gap++; continue; } // a line across
      const item = /^(\s*)(?:[-*+]|(\d{1,9})[.)])(?:\s+(.*))?$/.exec(t);
      if (item) {
        const in0 = item[1].replace(/\t/g, '    ').length;
        while (steps.length && steps[steps.length - 1] >= in0) steps.pop();
        if (!last || !E.isList(last)) steps.length = 0;
        const boxed = /^\[([ xX])\](?:\s+(.*))?$/.exec(item[3] || ''), words = boxed ? boxed[2] : item[3];
        put(line(inlineFrom(words || ''), { is: boxed ? 'check' : item[2] ? 'number' : 'bullet', done: boxed && boxed[1] !== ' ', in: Math.min(F.DEEP, steps.length) || undefined }));
        steps.push(in0);
        continue;
      }
      const words = inlineFrom(t.replace(/^\s*>\s?/, '').trimStart().replace(/\\$/, ''));
      // A line that is indented under an item goes on with it.
      if (last && E.isList(last) && !gap && /^\s/.test(s)) { body.pop(); body.push(last = row(last.id, last.a, join(last.runs, [run('\n')], words))); continue; }
      put(line(words));
    }
    return { title: F.oneLine(title), body, pics };
  }

  // ---- HTML --------------------------------------------------------------------------------------------------------------------------

  const VOID = new Set(['br', 'img', 'input', 'hr', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']), SKIP = new Set(['script', 'style', 'template', 'noscript', 'svg', 'iframe', 'object', 'title', 'math', 'select', 'textarea', 'head']);
  /** HTML as { tag, a: attributes, kids }, and text as strings. Not exact, but it never fails, never gets deep and never goes over the same part twice. */
  function tree(source) {
    const top = { tag: '', a: {}, kids: [] }, open = [top], s = String(source).slice(0, 5e7), NAME = /[a-z][a-z0-9:-]*/iy;
    let at = 0, from = 0;
    const text = (t) => { if (t) open[open.length - 1].kids.push(entities(t)); };
    const name = (i) => { NAME.lastIndex = i; return NAME.exec(s)?.[0].toLowerCase(); };
    while (at < s.length) {
      let i = s.indexOf('<', Math.max(at, from));
      if (i < 0) { text(s.slice(at)); break; }
      const ends = s[i + 1] === '/', tag = name(i + (ends ? 2 : 1));
      if (!tag) {
        if (s[i + 1] !== '!' && s[i + 1] !== '?') { from = i + 1; continue; }
        text(s.slice(at, i));
        const note = s.startsWith('<!--', i), z = s.indexOf(note ? '-->' : '>', i + 2);
        if (z < 0) break;
        at = z + (note ? 3 : 1);
        continue;
      }
      text(s.slice(at, i));
      i += tag.length + (ends ? 2 : 1);
      const a = {};
      while (i < s.length && s[i] !== '>') {
        const k = name(i);
        if (!k) { i++; continue; }
        i += k.length;
        let v = '';
        const eq = /\s*=\s*/y;
        eq.lastIndex = i;
        const m = eq.exec(s);
        if (m) {
          i += m[0].length;
          const q = s[i];
          if (q === '"' || q === "'") { const z = s.indexOf(q, i + 1); if (z < 0) i = s.length; else { v = s.slice(i + 1, z); i = z + 1; } } else { const from = i; while (i < s.length && !/[\s>]/.test(s[i])) i++; v = s.slice(from, i); }
        }
        if (!Object.hasOwn(a, k)) a[k] = k === 'src' ? v : entities(v);
      }
      if (i >= s.length) break; // it was cut off within a tag
      const shut = s[i - 1] === '/';
      at = i + 1;
      if (ends) { const k = open.findLastIndex((n) => n.tag === tag); if (k > 0) open.length = k; continue; }
      if (SKIP.has(tag) && !shut) { const end = new RegExp(`</${tag}\\s*>`, 'ig'); end.lastIndex = at; const m = end.exec(s); at = m ? end.lastIndex : tag === 'head' ? at : s.length; continue; }
      if (tag === 'li' || tag === 'p') { const k = open.findLastIndex((n) => n.tag === tag || n.tag === 'ul' || n.tag === 'ol'); if (k > 0 && open[k].tag === tag) open.length = k; }
      const node = { tag, a, kids: [] };
      open[open.length - 1].kids.push(node);
      if (!VOID.has(tag) && !shut && open.length < 200) open.push(node);
    }
    return top;
  }
  const BLOCKS = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'blockquote', 'pre', 'section', 'article', 'header', 'footer', 'main', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'address', 'body', 'html', 'hr']);
  const TAGS = { b: { b: 1 }, strong: { b: 1 }, i: { i: 1 }, em: { i: 1 }, u: { u: 1 }, ins: { u: 1 }, s: { s: 1 }, strike: { s: 1 }, del: { s: 1 } };
  const DONE = /[\u2611\u2612\u2713\u2714\u2705]/, OPEN = /[\u2610\u25a1]/;
  function lookOf(n, a) {
    let out = { ...a, ...TAGS[n.tag] };
    const css = n.a.style || '', w = /font-weight\s*:\s*(\w+)/i.exec(css), i = /font-style\s*:\s*(\w+)/i.exec(css), d = /text-decoration(?:-line)?\s*:\s*([^;]+)/i.exec(css);
    if (w) out.b = w[1] === 'bold' || w[1] === 'bolder' || +w[1] >= 600 ? 1 : undefined;
    if (i) out.i = /italic|oblique/i.test(i[1]) ? 1 : undefined;
    if (d && n.tag !== 'a') { if (/underline/.test(d[1])) out.u = 1; if (/line-through/.test(d[1])) out.s = 1; if (/none/.test(d[1])) { out.u = undefined; out.s = undefined; } }
    if (n.tag === 'a') { const link = F.link(n.a.href); if (link) out.link = link; }
    return out;
  }
  /** Lines from HTML, and the pictures in it as { src, alt }. */
  function fromHtml(source) {
    const body = [], pics = [];
    let now = null, room = 0;
    const end = () => { if (now) { const runs = tidy(now.runs); if (runs.length || now.a.is || now.br) body.push(line(runs, now.a)); now = null; } };
    const begin = (a = {}) => { end(); now = { a, runs: [] }; };
    /** Spaces as a browser shows them: one between words and none at the ends. */
    const tidy = (runs) => {
      const out = [];
      let space = true;
      for (const r of runs) {
        const t = r.pre ? r.t : r.t.replace(/[ \t\r\n\f]+/g, ' ').replace(/^ /, () => (space ? '' : ' '));
        if (!t) continue;
        out.push(run(F.clean(t.replace(/\u00a0/g, ' ')), look(r.a)));
        space = /[ \n]$/.test(t);
      }
      const l = join(out), n = length(l), t = plain(l);
      return slice(l, 0, n - (t.length - t.trimEnd().length));
    };
    const walk = (n, a, ctx) => {
      if (typeof n === 'string') { if (!now) { if (!n.trim()) return; begin(); } now.runs.push({ t: n, a, pre: ctx.pre }); return; }
      const { tag } = n;
      if (++room > 2e6) return;
      if (tag === 'br') { if (ctx.item) { if (now) now.runs.push({ t: '\n', a: {}, pre: true }); } else { if (!now) begin(); now.br = true; end(); } return; }
      if (tag === 'img') { if (n.a.src) pics.push({ src: n.a.src, alt: n.a.alt || '' }); return; }
      if (tag === 'input') { if (/^checkbox$/i.test(n.a.type || '') && now) now.a = { ...now.a, is: 'check', done: 'checked' in n.a && 1 }; return; }
      const block = BLOCKS.has(tag), b = lookOf(n, a);
      let next = ctx;
      if (tag === 'ul' || tag === 'ol') { end(); next = { ...ctx, list: tag === 'ul' ? 'bullet' : 'number', in: ctx.list ? Math.min(F.DEEP, ctx.in + 1) : 0, item: false }; }
      else if (tag === 'li') { const role = n.a['aria-checked'] ?? n.a['data-checked']; begin({ is: role !== undefined ? 'check' : ctx.list || 'bullet', done: role === 'true' && 1, in: ctx.in || undefined }); next = { ...ctx, item: true }; }
      else if (/^h[1-6]$/.test(tag)) { begin({ is: tag[1] < 3 ? 'h1' : 'h2' }); delete b.b; }
      else if (tag === 'pre') { end(); next = { ...ctx, pre: true }; }
      else if (tag === 'td' || tag === 'th') { if (now?.runs.length) now.runs.push({ t: '\t', a: {}, pre: true }); }
      else if (block && !(ctx.item && now && !now.runs.length)) { if (!ctx.item || now?.runs.length) end(); }
      for (const k of n.kids) walk(k, b, next);
      if (block) end();
    };
    walk(tree(source), {}, { in: 0 });
    end();
    // Text that came with line ends in it becomes several lines, unless it is one item of a list.
    const out = body.flatMap((l) => (!E.isList(l) && plain(l.runs).includes('\n') ? cut(l) : [l]));
    while (out.length && !length(out[out.length - 1].runs) && !out[out.length - 1].a.is) out.pop();
    for (const [i, l] of out.entries()) if (l.a.is === 'bullet' || l.a.is === undefined) { const t = plain(l.runs), c = t[0]; if (c && (DONE.test(c) || OPEN.test(c))) out[i] = row(l.id, shape({ is: 'check', in: l.a.in, done: DONE.test(c) && 1 }), slice(l.runs, /^. /u.test(t) ? 2 : 1)); }
    return { body: out, pics };
  }
  function cut(l) { const t = plain(l.runs), out = []; let at = 0; for (const s of t.split('\n')) { out.push(row(lineId(), l.a, slice(l.runs, at, at + s.length))); at += s.length + 1; } return out; }

  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /** Lines as HTML, for the clipboard. */
  function toHtml(body) {
    const words = (runs) => runs.map((r) => { let s = esc(r.t).replace(/\n/g, '<br>'); if (r.a.u) s = `<u>${s}</u>`; if (r.a.s) s = `<s>${s}</s>`; if (r.a.i) s = `<i>${s}</i>`; if (r.a.b) s = `<b>${s}</b>`; return r.a.link ? `<a href="${esc(r.a.link)}">${s}</a>` : s; }).join('');
    let out = '';
    const open = [];
    for (const l of body) {
      const d = E.isList(l) ? E.deep(l) + 1 : 0, tag = l.a.is === 'number' ? 'ol' : 'ul';
      while (open.length > d || (open.length === d && d && open[d - 1] !== tag)) out += `</${open.pop()}>`;
      while (open.length < d) { open.push(tag); out += `<${tag}>`; }
      const s = words(l.runs) || (d ? '' : '<br>');
      out += d ? `<li>${l.a.is === 'check' ? (l.a.done ? '☑ ' : '☐ ') : ''}${s}</li>` : l.a.is === 'h1' ? `<h2>${s}</h2>` : l.a.is === 'h2' ? `<h3>${s}</h3>` : `<p>${s}</p>`;
    }
    while (open.length) out += `</${open.pop()}>`;
    return '<meta charset="utf-8">' + out;
  }

  // ---- pictures ------------------------------------------------------------------------------------------------------------------------

  const SIDE = 1280, HEAVY = 320e3;
  // The worker that makes pictures smaller, for as long as there is something for it to do.
  const HERE = typeof document === 'undefined' ? '' : document.currentScript?.src, waits = new Map();
  let hand = null, asked = 0;
  function rest() { hand?.terminate(); hand = null; for (const ok of waits.values()) ok(null); waits.clear(); }
  /** What the worker says. Null if there is none, or it died or says nothing, and then the page does it itself. */
  function ask(message, over = []) {
    if (!HERE || typeof Worker === 'undefined') return Promise.resolve(null);
    try {
      if (!hand) {
        hand = new Worker(new URL('../shrink.js', HERE));
        hand.onmessage = ({ data }) => waits.get(data.n)?.(data);
        hand.onerror = (e) => { e.preventDefault?.(); rest(); };
      }
      return new Promise((ok) => {
        const n = ++asked, late = setTimeout(rest, 20000);
        waits.set(n, (x) => { clearTimeout(late); waits.delete(n); ok(x?.failed ? null : x); });
        hand.postMessage({ ...message, n }, over);
      });
    } catch { return Promise.resolve(null); }
  }
  /**
   * A picture as it goes into a board. It is drawn again and smaller, so it saves quickly, and where and with what it was taken
   * isn't in it any more. Gives null for what isn't a picture.
   */
  async function shrink(bytes, given) {
    const p = F.picture(bytes);
    if (p?.type === 'image/gif' && bytes.length < 600e3) return { ...p, bytes };
    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return p && bytes.length < 4e6 ? { ...p, bytes } : null;
    const blob = given || new Blob([bytes], { type: p?.type || '' }), made = await ask({ blob, type: p?.type, side: SIDE, heavy: HEAVY });
    if (made) { const q = made.bytes && F.picture(made.bytes); return q ? { ...q, bytes: made.bytes } : null; }
    let map;
    try { map = await createImageBitmap(blob); } catch { return null; }
    if (!map.width || !map.height) return null;
    const draw = (side) => {
      const k = Math.min(1, side / Math.max(map.width, map.height)), c = new OffscreenCanvas(Math.max(1, Math.round(map.width * k)), Math.max(1, Math.round(map.height * k))), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(map, 0, 0, c.width, c.height);
      return [c, g];
    };
    const [small, pen] = draw(48), seen = pen.getImageData(0, 0, small.width, small.height).data;
    let clear = false;
    if (p?.type !== 'image/jpeg') for (let i = 3; i < seen.length; i += 4) if (seen[i] < 250) { clear = true; break; }
    const give = async (c, type, quality) => { const b = await c.convertToBlob({ type, quality }), out = new Uint8Array(await b.arrayBuffer()), q = F.picture(out); return q && { ...q, bytes: out }; };
    let best = null;
    try {
      const [c, g] = draw(SIDE);
      if (p?.type !== 'image/jpeg') { best = await give(c, 'image/png'); if (best && best.bytes.length <= HEAVY) return best; }
      if (clear) { const w = await give(c, 'image/webp', 0.85); if (w?.type === 'image/webp') return w; }
      g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      for (const q of [0.84, 0.74, 0.64]) { best = await give(c, 'image/jpeg', q); if (best.bytes.length <= HEAVY) break; }
    } finally { map.close?.(); }
    return best;
  }
  const fromData = (src) => { const m = /^data:image\/[a-z+.-]+;base64,([a-z0-9+/=\s]+)$/i.exec(src); try { return m && Uint8Array.from(atob(m[1].replace(/\s/g, '')), (c) => c.charCodeAt(0)); } catch { return null; } };

  // ---- Google Keep ----------------------------------------------------------------------------------------------------------------------

  const COLOURS = { RED: 'rose', PINK: 'rose', ORANGE: 'clay', YELLOW: 'sand', GREEN: 'moss', TEAL: 'sea', BLUE: 'sky', CERULEAN: 'sky', PURPLE: 'iris', BROWN: 'clay', GRAY: 'stone' };
  /** One note of a takeout, as JSON. Gives { note, labels, files } or null if it is something else. */
  function fromKeep(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || !('textContent' in o || 'listContent' in o || 'title' in o) || !('isTrashed' in o || 'userEditedTimestampUsec' in o || 'isArchived' in o)) return null;
    const str = (v) => (typeof v === 'string' ? v : ''), arr = (v) => (Array.isArray(v) ? v : []), time = (v) => F.stamp(Math.round(Number(v) / 1000)) || 0;
    const rich = (html, text) => { if (!html) return null; const { body } = fromHtml(html); return body.map((l) => plain(l.runs)).join('').replace(/\s/g, '') === text.replace(/[\s\u200b]/g, '') ? body : null; };
    const items = arr(o.listContent).filter((x) => x && typeof x === 'object').map((x) => { const t = str(x.text), r = rich(str(x.textHtml), t); return row(lineId(), shape({ is: 'check', done: x.isChecked && 1 }), r?.length === 1 ? r[0].runs : t ? linked(t) : []); });
    const text = str(o.textContent), body = [...(text ? rich(str(o.textContentHtml), text) || fromText(text).map((l) => row(l.id, l.a, linked(plain(l.runs)))) : []), ...items];
    for (const a of arr(o.annotations)) { const url = F.link(str(a?.url)); if (url && !`${text}\n${items.map((l) => plain(l.runs)).join('\n')}`.includes(url)) body.push(line([run(F.oneLine(str(a.title)) || url, look({ link: url }))])); }
    const made = time(o.createdTimestampUsec), at = time(o.userEditedTimestampUsec) || made;
    return {
      note: F.note({ id: F.derive('keep', String(made), str(o.title), text, ...items.map((l) => plain(l.runs)), ...arr(o.attachments).map((a) => str(a?.filePath))), title: F.oneLine(str(o.title)), body, color: COLOURS[str(o.color).toUpperCase()], pin: o.isPinned === true ? 1 : undefined, away: o.isArchived === true ? 1 : undefined, gone: o.isTrashed === true ? Date.now() : undefined, made, at }),
      labels: arr(o.labels).map((l) => str(l?.name)).filter(Boolean), files: arr(o.attachments).map((a) => ({ src: str(a?.filePath), alt: '' })).filter((a) => a.src),
    };
  }
  /** Text whose addresses are links. */
  function linked(t) {
    const out = [];
    let at = 0;
    for (const m of t.matchAll(/https?:\/\/[^\s<>"]*[^\s<>"'.,;:!?)\]]/gi)) { if (!F.link(m[0])) continue; out.push(run(t.slice(at, m.index)), run(m[0], look({ link: m[0] }))); at = m.index + m[0].length; }
    out.push(run(t.slice(at)));
    return join(out.map((r) => run(F.clean(r.t), r.a)));
  }
  /** The same note as the web page that lies next to it in a takeout. */
  function fromKeepHtml(source) {
    const top = tree(source), is = (n, c) => (n.a?.class || '').split(/\s+/).includes(c);
    const find = (n, c, all = []) => { if (typeof n === 'string') return all; if (is(n, c)) all.push(n); else n.kids.forEach((k) => find(k, c, all)); return all; };
    const text = (n) => (typeof n === 'string' ? n : n.tag === 'br' ? '\n' : n.kids.map(text).join('')), said = (c, from) => find(from, c).map((n) => text(n).trim()).find(Boolean) || '';
    const root = find(top, 'note')[0];
    if (!root) return null;
    const items = find(root, 'listitem').map((n) => { const t = text(n), done = DONE.test(t) || is(n, 'checked'); return row(lineId(), shape({ is: 'check', done: done && 1 }), linked((find(n, 'text')[0] ? text(find(n, 'text')[0]) : t).replace(/^[\s\u2610\u2611\u2612]+/, '').trim())); });
    const content = find(root, 'content')[0], pics = [], gather = (n) => { if (typeof n === 'string') return; if (n.tag === 'img' && n.a.src) pics.push({ src: n.a.src, alt: n.a.alt || '' }); n.kids.forEach(gather); };
    gather(root);
    const body = items.length ? items : content ? text(content).trim().split('\n').map((t) => row(lineId(), NORMAL, linked(t.trim()))) : [];
    const color = (root.a.class || '').split(/\s+/).map((c) => COLOURS[c.toUpperCase()]).find(Boolean), when = Date.parse(said('heading', top).replace(/[\u202f\u00a0]/g, ' ')) || 0, title = F.oneLine(said('title', root));
    return { note: F.note({ id: F.derive('keephtml', String(when), title, ...body.map((l) => plain(l.runs))), title, body, color, pin: find(root, 'pinned').length ? 1 : undefined, away: find(root, 'archived').length ? 1 : undefined, gone: find(root, 'trashed').length ? Date.now() : undefined, made: when, at: when }), labels: find(root, 'label-name').map((n) => text(n).trim()).filter(Boolean), files: pics };
  }

  // ---- files of our own export ----------------------------------------------------------------------------------------------------------

  const day = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');
  /** What Markdown has no words for, at the top of the file, as many other programs do it. */
  function front(board, n) {
    const l = n.title.trim() ? [] : ['title: ""'];
    if (n.labels.length) l.push(`labels: [${n.labels.map((x) => JSON.stringify(board.labels.get(x))).join(', ')}]`);
    if (n.color) l.push(`color: ${n.color}`);
    if (n.pin) l.push('pinned: true');
    if (n.away) l.push('archived: true');
    if (n.remind) l.push(`reminder: ${n.remind.at}${n.remind.every ? ` every ${n.remind.every}` : ''}${n.remind.done ? ' done' : ''}`);
    if (n.made) l.push(`created: ${day(n.made)}`);
    if (n.at) l.push(`edited: ${day(n.at)}`);
    return l.length ? `---\n${l.join('\n')}\n---\n\n` : '';
  }
  function unfront(s) {
    const m = /^---\n([^]{0,20000}?)\n---(?:\n|$)/.exec(s), o = {}, labels = [];
    if (!m) return { o, labels, rest: s };
    let list = false;
    for (const l of m[1].split('\n')) {
      const kv = /^([a-z_-]+):\s*(.*)$/i.exec(l), dash = /^\s*-\s+(.+)$/.exec(l), bare = (v) => { v = v.trim(); if (v[0] === '"') try { return String(JSON.parse(v)); } catch {} return v.replace(/^['"]|['"]$/g, ''); };
      if (dash && list) { labels.push(bare(dash[1])); continue; }
      if (!kv) continue;
      const [, k, v] = [kv[0], kv[1].toLowerCase(), kv[2]];
      list = (k === 'labels' || k === 'tags') && !v;
      if ((k === 'labels' || k === 'tags') && v) labels.push(...(v.replace(/^\[|\]$/g, '').match(/"(?:[^"\\]|\\.)*"|[^,]+/g) || []).map(bare).filter(Boolean));
      else if (k === 'color') o.color = F.COLOURS.includes(v) ? v : undefined;
      else if (k === 'pinned') o.pin = v === 'true' ? 1 : undefined;
      else if (k === 'archived') o.away = v === 'true' ? 1 : undefined;
      else if (k === 'created' || k === 'date') o.made = F.stamp(Date.parse(v)) || 0;
      else if (k === 'edited' || k === 'updated') o.at = F.stamp(Date.parse(v)) || 0;
      else if (k === 'title') o.title = F.oneLine(bare(v));
      else if (k === 'reminder') { const r = /^(\S+)(?: every (\w+))?( done)?$/.exec(v); if (r) o.remind = F.remind({ at: r[1], every: r[2], done: r[3] }); }
    }
    return { o, labels, rest: s.slice(m[0].length) };
  }
  const MANY = '<!-- Allodial Notes -->', CUT = '\n\n---\n\n';
  function fromFile(kind, bytes, name) {
    const s = F.clean(words(bytes)), id = (t) => F.derive(kind, name, t);
    if (kind === 'txt') return [{ note: F.note({ id: id(s), title: F.oneLine(name), body: fromText(s).map((l) => (l.a === NORMAL ? row(l.id, l.a, linked(plain(l.runs))) : l)) }), labels: [], files: [] }];
    return (s.startsWith(MANY) ? s.slice(MANY.length).trim().split(CUT) : [s]).map((t) => {
      const { o, labels, rest } = unfront(t.trimStart()), { title, body, pics } = fromMarkdown(rest);
      return { note: F.note({ id: id(t), body, ...o, title: title || (o.title ?? (s.startsWith(MANY) ? '' : F.oneLine(name))) }), labels, files: pics };
    });
  }

  // ---- zip files of any size --------------------------------------------------------------------------------------------------------------

  // A takeout can have many GB, with everything else that Google has. Only the list at its end is read, and then each file when it
  // is its turn, so the whole never has to fit into memory.
  const SUMS = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; }), BIG = 0xffffffff;
  const broken = () => new Error('This isn’t a whole zip file. It may not have been downloaded to the end, so download it again.'), torn = () => new Error('A file in it is damaged.');
  const piece = async (blob, at, n) => { const b = new Uint8Array(await blob.slice(at, at + n).arrayBuffer()); return [b, new DataView(b.buffer)]; }, long = (v, at) => v.getUint32(at, true) + v.getUint32(at + 4, true) * 2 ** 32;
  /** What is in a zip, as [{ name, size, get }]. `get` gives the bytes of one file, and fails if it is damaged. */
  async function inZip(blob) {
    const [b, v] = await piece(blob, Math.max(0, blob.size - 65577), 65577), out = [];
    let end = b.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw broken();
    let many = v.getUint16(end + 10, true), size = v.getUint32(end + 12, true), at = v.getUint32(end + 16, true);
    if (end >= 20 && v.getUint32(end - 20, true) === 0x07064b50 && (many === 0xffff || size === BIG || at === BIG)) {
      const [, w] = await piece(blob, long(v, end - 12), 56);
      if (w.byteLength < 56 || w.getUint32(0, true) !== 0x06064b50) throw broken();
      many = long(w, 32); size = long(w, 40); at = long(w, 48);
    }
    if (at + size > blob.size) throw broken();
    if (size > 500e6 || many > 5e6) throw new Error('There are too many files in this zip file.');
    const [c, w] = await piece(blob, at, size);
    try {
      for (let i = 0, p = 0; i < many; i++) {
        if (w.getUint32(p, true) !== 0x02014b50) throw broken();
        const flags = w.getUint16(p + 8, true), how = w.getUint16(p + 10, true), sum = w.getUint32(p + 16, true), [n, extra, note] = [28, 30, 32].map((o) => w.getUint16(p + o, true)), name = new TextDecoder().decode(c.subarray(p + 46, p + 46 + n));
        let packed = w.getUint32(p + 20, true), whole = w.getUint32(p + 24, true), from = w.getUint32(p + 42, true);
        for (let q = p + 46 + n; q + 4 <= p + 46 + n + extra; q += 4 + w.getUint16(q + 2, true)) {
          if (w.getUint16(q, true) !== 1) continue;
          let r = q + 4;
          if (whole === BIG) { whole = long(w, r); r += 8; }
          if (packed === BIG) { packed = long(w, r); r += 8; }
          if (from === BIG) from = long(w, r);
        }
        out.push({ name, size: whole, get: () => one({ flags, how, sum, packed, whole, from }) });
        p += 46 + n + extra + note;
      }
    } catch (e) { throw e instanceof RangeError ? broken() : e; }
    async function one({ flags, how, sum, packed, whole, from }) {
      if (flags & 1 || (how !== 0 && how !== 8) || whole > LARGEST) throw torn();
      const [, v] = await piece(blob, from, 30);
      if (v.byteLength < 30 || v.getUint32(0, true) !== 0x04034b50) throw torn();
      const start = from + 30 + v.getUint16(26, true) + v.getUint16(28, true), body = blob.slice(start, start + packed), out = new Uint8Array(whole), r = (how ? body.stream().pipeThrough(new DecompressionStream('deflate-raw')) : body.stream()).getReader();
      let to = 0, c = -1;
      for (let x; !(x = await r.read()).done; to += x.value.length) {
        if (to + x.value.length > whole) { r.cancel().catch(() => {}); throw torn(); }
        out.set(x.value, to);
        for (const y of x.value) c = SUMS[(c ^ y) & 255] ^ (c >>> 8);
      }
      if (to !== whole || (~c >>> 0) !== sum) throw torn();
      return out;
    }
    return out;
  }

  // ---- in ---------------------------------------------------------------------------------------------------------------------------------

  const LARGEST = 80e6; // bytes of one picture or one page. What is larger isn't opened
  const base = (p) => p.split('/').pop(), stem = (p) => base(p).replace(/\.[^.]*$/, ''), ending = (p) => (/\.([a-z0-9]+)$/i.exec(p) || [])[1]?.toLowerCase() || '';
  /**
   * Notes from files, as a board of their own. `files` are { name, get }, where `get` gives the bytes. `missed` counts pictures
   * that aren't there or can't be read, and `odd` files that aren't notes. Once the pictures have `most` bytes, `over` counts those
   * that are left out. The newest notes come first, so those keep theirs. `stop` can say that nobody waits for it any more.
   */
  // The worker for the pictures ends with the reading.
  async function gather(...all) { try { return await gathered(...all); } finally { rest(); } }
  async function gathered(files, progress = () => {}, { most = Infinity, stop = () => false } = {}) {
    const all = [], out = { missed: 0, odd: 0, over: 0 }, pictures = new Map(), have = new Set(files.map((f) => f.name));
    for (const f of files) if (/^(png|jpe?g|gif|webp|bmp|heic|avif)$/.test(ending(f.name))) for (const k of [f.name, base(f.name), stem(f.name)]) if (!pictures.has(k)) pictures.set(k, f);
    let n = 0;
    for (const f of files) {
      if (stop()) return null;
      progress(0.2 * n++ / files.length);
      const kind = ending(f.name), twin = f.name.replace(/\.[^.]*$/, '.json');
      if (!['json', 'html', 'htm', 'md', 'markdown', 'txt'].includes(kind) || (kind.startsWith('htm') && have.has(twin)) || base(f.name) === 'Labels.txt') continue;
      try {
        const bytes = await f.get();
        if (kind === 'json') { const k = fromKeep(JSON.parse(words(bytes))); if (k) all.push(k); else out.odd++; }
        else if (kind.startsWith('htm')) { const k = fromKeepHtml(words(bytes)); if (k) all.push(k); else out.odd++; }
        else all.push(...fromFile(kind === 'markdown' ? 'md' : kind, bytes, stem(f.name)));
      } catch { out.odd++; }
    }
    let board = F.make(), held = 0;
    const made = new Map(), ids = new Set(), notes = [];
    // Text files have no time in them, so those stay in the order they came in. The rest goes from new to old, as Keep shows it.
    const sorted = all.map((x, i) => [x, i]).sort(([{ note: a }, i], [{ note: b }, k]) => (a.made && b.made ? b.made - a.made : 0) || i - k).map(([x]) => x);
    for (const [i, { note, labels, files: wants }] of sorted.entries()) {
      if (stop()) return null;
      progress(0.2 + 0.8 * i / all.length);
      if (ids.has(note.id)) continue;
      ids.add(note.id);
      const on = [], media = [];
      for (const l of labels) { const r = E.label(board, l); if (r) { board = r.board; on.push(r.id); } }
      for (const { src, alt } of wants) {
        let name = src;
        try { name = decodeURIComponent(src); } catch {}
        const f = pictures.get(name) || pictures.get(base(name)) || pictures.get(stem(name));
        if (!made.has(src)) made.set(src, (f || /^data:/.test(src)) ? held >= most ? OVER : await (async () => { try { return await shrink(f ? await f.get() : fromData(src)); } catch { return null; } })() : null);
        const p = made.get(src);
        if (p === OVER) { out.over++; continue; }
        if (!p) { if (!/\.svg$/.test(src)) out.missed++; continue; }
        const id = F.nameOf(p.bytes);
        if (!board.pics.has(id)) { if (held + p.bytes.length > most) { made.set(src, OVER); out.over++; continue; } held += p.bytes.length; }
        board.pics.set(id, { type: p.type, bytes: p.bytes });
        if (!media.some((m) => m.pic === id)) media.push(F.thing({ pic: id, w: p.w, h: p.h, alt }));
      }
      notes.push({ ...note, labels: F.some(on), media });
    }
    board.notes = notes;
    return { board, ...out };
  }
  const OVER = {};
  /** The files in a zip. Of a takeout with everything that Google has, only the folder of Keep is looked at. */
  async function unpack(blob) {
    const all = (await inZip(blob)).filter(({ name }) => !name.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(name)), keep = /(^|\/)Keep\/[^/]+$/;
    return all.some(({ name }) => keep.test(name) && /\.(json|html)$/i.test(name)) ? all.filter(({ name }) => keep.test(name)) : all;
  }
  /** Puts notes from elsewhere on a board, below the ones that are there. What is there already isn't added again. */
  function addAll(board, part) {
    const ids = new Set(board.notes.map((n) => n.id)), names = new Map();
    let out = board;
    const news = part.notes.filter((n) => !ids.has(n.id));
    for (const [id, name] of part.labels) if (news.some((n) => n.labels.includes(id))) { const r = E.label(out, name); out = r.board; names.set(id, r.id); }
    const pics = new Map(out.pics);
    for (const [k, v] of part.pics) if (!pics.has(k)) pics.set(k, v);
    return { board: news.length ? { ...out, pics, notes: [...out.notes, ...news.map((n) => ({ ...n, labels: F.some(n.labels.map((l) => names.get(l))) }))] } : board, ids: news.map((n) => n.id), had: part.notes.length - news.length };
  }
  /** Notes from files of any kind. A zip that comes as a `blob` isn't read as a whole. */
  async function bring(files, progress, o) {
    const all = [];
    for (const f of files) {
      if (/\.(tgz|tar\.gz|tar)$/i.test(f.name)) throw new Error('This is a .tgz file, which Notes can’t open. Ask Google for a .zip file, or unpack it and choose the files of the folder Keep.');
      if (ending(f.name) === 'zip') all.push(...await unpack(f.blob || new Blob([await f.get()]))); else all.push(f);
    }
    return gather(all, progress, o);
  }
  /** How many bytes a board has in its file, near enough. */
  const weigh = (n) => F.lineOf(n).length;
  const weight = (board) => { let n = 0; for (const id of F.used(board)) n += board.pics.get(id).bytes.length; for (const x of board.notes) n += weigh(x); return n; };
  /**
   * Divides notes over boards that have `most` bytes at the most. The first ones fit on `board`, and the others are boards of
   * their own, in the same order. `cut` counts pictures of a note that is too large for any board.
   */
  function spread(board, part, most) {
    const ids = new Set(board.notes.map((n) => n.id)), news = part.notes.filter((n) => !ids.has(n.id)), boards = [], none = new Set();
    let now = { notes: [], pics: new Set(F.used(board)) }, room = most - weight(board), left = F.MOST.notes - 1 - board.notes.length, cut = 0;
    for (let n of news) {
      const need = (has) => { let k = weigh(n); for (const id of new Set(n.media.map((m) => m.pic).filter(Boolean))) if (!has.has(id)) k += part.pics.get(id).bytes.length; return k; };
      while (need(none) > most && n.media.some((m) => m.pic)) { n = { ...n, media: n.media.slice(0, n.media.findLastIndex((m) => m.pic)) }; cut++; }
      if (need(now.pics) > room || !left) { boards.push(now); now = { notes: [], pics: new Set() }; room = most; left = F.MOST.notes - 1; }
      room -= need(now.pics); left--;
      now.notes.push(n);
      for (const m of n.media) if (m.pic) now.pics.add(m.pic);
    }
    boards.push(now);
    const [first, ...rest] = boards.map(({ notes }) => { const has = new Set(notes.flatMap((n) => n.media.map((m) => m.pic))); return { ...part, notes, pics: new Map([...part.pics].filter(([id]) => has.has(id))) }; });
    return { ...addAll(board, first), had: part.notes.length - news.length, rest: rest.map((p) => addAll(F.make(), p).board), cut };
  }
  /** The same notes without their pictures, and how many that were. A note that was only a picture goes with it. */
  function pictureless(part) {
    let left = 0;
    const notes = part.notes.map((n) => { const media = n.media.filter((m) => !m.pic); left += n.media.length - media.length; return media.length < n.media.length ? { ...n, media } : n; });
    return { part: { ...part, notes: notes.filter((n, i) => n === part.notes[i] || !F.bare(n)), pics: new Map() }, left };
  }

  // ---- out ----------------------------------------------------------------------------------------------------------------------------------

  const kept = (board) => { const l = board.notes.filter((n) => !n.gone); return [...l.filter((n) => n.pin && !n.away), ...l.filter((n) => !n.pin && !n.away), ...l.filter((n) => n.away)]; };
  /** All notes in one Markdown file, without their pictures. */
  const boardMarkdown = (board) => `${MANY}\n\n${kept(board).map((n) => (front(board, n) + noteMarkdown(n)).trim()).join(CUT)}\n`;
  const PENS = { ink: '#1a1a1a', grey: '#808080', red: '#c0392b', yellow: '#d4a017', green: '#2e7d5b', blue: '#2f6fb3', purple: '#7e57a8' };
  /** The line of a stroke, through the middle between each two points, so that it is round. */
  function path(stroke) {
    const p = stroke.split(' '), at = [];
    let x = 0, y = 0;
    for (let i = 2; i + 1 < p.length; i += 2) { x += +p[i]; y += +p[i + 1]; at.push([x, y]); }
    if (at.length === 1) return `M${at[0]}l.01 0`;
    let d = `M${at[0]}`;
    for (let i = 1; i < at.length - 1; i++) d += `Q${at[i]} ${(at[i][0] + at[i + 1][0]) / 2} ${(at[i][1] + at[i + 1][1]) / 2}`;
    return `${d}L${at[at.length - 1]}`;
  }
  const svgOf = (m) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${m.w} ${m.h}" width="${m.w}" height="${m.h}"><rect width="100%" height="100%" fill="#fff"/><g fill="none" stroke-linecap="round" stroke-linejoin="round">${m.strokes.map((s) => { const [c, w] = s.split(' '); return `<path stroke="${PENS[c] || PENS.ink}" stroke-width="${+w}" d="${path(s)}"/>`; }).join('')}</g></svg>\n`;
  /** A file for every note, with the pictures beside them. */
  async function boardZip(board) {
    const files = [], names = new Set(), pics = new Map();
    const free = (s, end) => { s = s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80).trim() || 'Note'; let t = s; for (let i = 2; names.has(`${t}${end}`.toLowerCase()); i++) t = `${s} ${i}`; names.add(`${t}${end}`.toLowerCase()); return t + end; };
    for (const n of kept(board)) {
      const folder = n.away ? 'Archive/' : '', up = n.away ? '../' : '', where = new Map(), modified = n.at ? new Date(n.at) : new Date();
      for (const m of n.media) {
        if (m.pic && board.pics.has(m.pic)) { const p = board.pics.get(m.pic); if (!pics.has(m.pic)) { pics.set(m.pic, `Pictures/${m.pic}.${p.type.split('/')[1].replace('jpeg', 'jpg')}`); files.push({ name: pics.get(m.pic), data: p.bytes, modified }); } where.set(m.pic, up + pics.get(m.pic)); }
        if (m.draw) { const name = `Pictures/${m.draw}.svg`; files.push({ name, data: svgOf(m), modified }); where.set(m.draw, up + name); }
      }
      files.push({ name: folder + free(F.nameOfNote(n, 80) || 'Note', '.md'), data: front(board, n) + noteMarkdown(n, where), modified });
    }
    return zipper().zip(files, { pack: true });
  }

  N.convert = { fromText, toText, toMarkdown, noteMarkdown, fromMarkdown, fromHtml, toHtml, tree, fromKeep, fromKeepHtml, shrink, fromData, rest, linked, gather, inZip, bring, addAll, weight, spread, pictureless, boardMarkdown, boardZip, path, svgOf, PENS, SIDE, ending, stem };
  const one = (kind) => async (bytes, name = '') => F.write((await bring([{ name: `${name || 'Notes'}.${kind}`, get: async () => (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)) }])).board);
  N.imports = Object.fromEntries(['zip', 'json', 'html', 'md', 'markdown', 'txt'].map((k) => [k, one(k)]));
  N.exports = { md: async (bytes) => new Blob([boardMarkdown(F.read(bytes))], { type: 'text/markdown' }), zip: async (bytes) => boardZip(F.read(bytes)) };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
