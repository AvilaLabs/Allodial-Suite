// Word files. What comes in is only read: the parser below knows elements, attributes and text, and nothing that points outside
// of the file is ever fetched. What the format here can't hold is dropped or made plain (see docs/DOCS.md).
'use strict';
(() => {
  const D = typeof module !== 'undefined' ? require('./format.js') : Docs, F = D.format;
  if (typeof module !== 'undefined' && !D.edit) require('./edit.js');
  const { run, look, shape, para, join, plain, slice, OBJECT, PLAIN, NORMAL, newId } = F, E = D.edit;
  const zipper = () => (typeof Zip !== 'undefined' ? Zip : require('../zip.js'));
  const bad = () => new Error('This Word file is damaged, and can’t be read.');

  // ---- XML ---------------------------------------------------------------------------------------------------------------

  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const plainOf = (s) => (s.includes('&') ? s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, x, n) => { if (n) return NAMED[n] ?? ''; const c = d ? +d : parseInt(x, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }) : s);
  /** An element is { n: name without its prefix, a: attributes, k: what is inside }. Text is a string. */
  function parse(s) {
    const top = { n: '', a: {}, k: [] }, open = [top];
    let at = 0;
    while (at < s.length) {
      const lt = s.indexOf('<', at), here = open[open.length - 1];
      if (lt < 0) break;
      if (lt > at) here.k.push(plainOf(s.slice(at, lt)));
      if (s.startsWith('<!--', lt)) { at = s.indexOf('-->', lt) + 3; if (at < 3) throw bad(); continue; }
      if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); if (e < 0) throw bad(); here.k.push(s.slice(lt + 9, e)); at = e + 3; continue; }
      if (s[lt + 1] === '?') { at = s.indexOf('?>', lt) + 2; if (at < 2) throw bad(); continue; }
      if (s[lt + 1] === '!') throw bad(); // no file of Word has one of these, and they are how a small file becomes a huge one
      if (s[lt + 1] === '/') { const e = s.indexOf('>', lt); if (e < 0 || open.length < 2) throw bad(); open.pop(); at = e + 1; continue; }
      let e = lt + 1;
      const a = {}, name = /[^\s/>]+/y;
      name.lastIndex = e;
      const m = name.exec(s);
      if (!m) throw bad();
      e = name.lastIndex;
      const one = /\s*([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
      for (;;) { one.lastIndex = e; const q = one.exec(s); if (!q) break; e = one.lastIndex; const k = q[1]; a[k.slice(k.indexOf(':') + 1)] = plainOf(q[2] ?? q[3]); }
      const end = s.indexOf('>', e);
      if (end < 0) throw bad();
      const x = { n: m[0].slice(m[0].indexOf(':') + 1), a, k: [] };
      here.k.push(x);
      if (s[end - 1] !== '/') { open.push(x); if (open.length > 2000) throw bad(); }
      at = end + 1;
    }
    return top;
  }
  const kid = (x, n) => x?.k.find((c) => c.n === n), kids = (x, n) => (x ? x.k.filter((c) => c.n === n) : []);
  const val = (x, n) => kid(x, n)?.a.val;
  const on = (x, n) => { const e = kid(x, n); return e ? !/^(0|false|off|none)$/.test(e.a.val ?? '1') : undefined; };
  function* all(x, n) { for (const c of x.k) if (c.n) { if (c.n === n) yield c; else yield* all(c, n); } }
  const wordsIn = (x) => x.k.map((c) => (typeof c === 'string' ? c : wordsIn(c))).join('');

  // ---- reading ---------------------------------------------------------------------------------------------------------------

  const MARKS = { yellow: '#fff3a3', green: '#cdeed6', cyan: '#c5ecec', magenta: '#fcd9e6', blue: '#d3e4ff', red: '#fcd9e6', darkBlue: '#d3e4ff', darkCyan: '#c5ecec', darkGreen: '#cdeed6', darkMagenta: '#e8dbfb', darkRed: '#fcd9e6', darkYellow: '#fff3a3', darkGray: '#e6e6e6', lightGray: '#e6e6e6', black: '#e6e6e6' };
  const MONO = /courier|consol|mono|menlo|lucida console/i;
  const px = (twips) => twips / 15;
  const when = (s) => { const t = Date.parse(s || ''); return Number.isFinite(t) ? t : 0; };

  async function read(bytes, name) {
    let files;
    try { files = await zipper().unzip(bytes, { most: 400 << 20 }); } catch { throw new Error(/^\xd0\xcf\x11\xe0/.test(String.fromCharCode(...bytes.slice(0, 4))) ? 'This is a file of an old Word, or one with a password. Save it as .docx first.' : 'This Word file is damaged, and can’t be read.'); }
    const take = async (path) => { const f = files.get(path); if (!f) return null; try { const b = await f(); return b instanceof Uint8Array ? b : new Uint8Array(await new Response(b).arrayBuffer()); } catch { throw bad(); } };
    const xml = async (path) => { const b = await take(path); return b && parse(new TextDecoder(b[0] === 0xff ? 'utf-16le' : b[0] === 0xfe ? 'utf-16be' : 'utf-8').decode(b)); };
    const rels = async (path) => { const i = path.lastIndexOf('/') + 1, out = new Map(), x = await xml(`${path.slice(0, i)}_rels/${path.slice(i)}.rels`); for (const r of x ? all(x, 'Relationship') : []) out.set(r.a.Id, { to: r.a.Target || '', out: r.a.TargetMode === 'External', type: (r.a.Type || '').split('/').pop() }); return out; };
    const from = (base, to) => { if (to[0] === '/') return to.slice(1); const l = base.split('/').slice(0, -1); for (const p of to.split('/')) if (p === '..') l.pop(); else if (p !== '.') l.push(p); return l.join('/'); };
    const first = [...(await rels('')).values()].find((r) => r.type === 'officeDocument'), main = first ? from('', first.to) : 'word/document.xml';
    const body = kid(kid(await xml(main), 'document'), 'body');
    if (!body) throw bad();
    const mainRels = await rels(main), part = (type) => { const r = [...mainRels.values()].find((x) => x.type === type && !x.out); return r && from(main, r.to); };
    const loaded = async (type) => { const p = part(type); const x = p && await xml(p); return x ? { x, rels: await rels(p), path: p } : null; };
    const doc = F.make({ blocks: [] });

    // Styles. Each one adds to the one that it is based on.
    const styles = new Map(), sheet = (await loaded('styles'))?.x, defs = kid(sheet && kid(sheet, 'styles'), 'docDefaults');
    for (const s of sheet ? all(sheet, 'style') : []) styles.set(s.a.styleId, { id: s.a.styleId, name: (val(s, 'name') || '').toLowerCase(), on: val(s, 'basedOn'), p: kid(s, 'pPr'), r: kid(s, 'rPr'), usual: s.a.default === '1' && s.a.type === 'paragraph' });
    const chain = (id) => { const l = []; for (let s = styles.get(id); s && l.length < 20 && !l.includes(s); s = styles.get(s.on)) l.unshift(s); return l; };
    const NAMES = [[/^title$/, 'title'], [/^subtitle$/, 'subtitle'], [/^heading 1$/, 'h1'], [/^heading 2$/, 'h2'], [/^heading 3$/, 'h3'], [/^heading [4-9]$/, 'h4'], [/quote$|^quotations$/, 'quote'], [/^(code|source code|html preformatted|preformatted text|macro text|plain text)$/, 'code']];
    const styleOf = (l) => { for (let i = l.length - 1; i >= 0; i--) { const n = NAMES.find(([re]) => re.test(l[i].name)); if (n) return n[1]; const o = +val(l[i].p, 'outlineLvl'); if (o >= 0 && o < 9) return 'h' + Math.min(4, o + 1); } return undefined; };
    const usual = [...styles.values()].find((s) => s.usual);
    /** What run properties say, on top of `a`. */
    function props(r, a) {
      if (!r) return a;
      const o = { ...a }, set = (k, n) => { const v = on(r, n); if (v !== undefined) o[k] = v ? 1 : undefined; };
      set('b', 'b'); set('i', 'i'); set('s', 'strike'); if (on(r, 'dstrike')) o.s = 1;
      const u = kid(r, 'u'); if (u) o.u = u.a.val && u.a.val !== 'none' ? 1 : undefined;
      const c = val(r, 'color'); if (c !== undefined) o.color = /^[0-9a-f]{6}$/i.test(c) && !/^(000000|0d0d0d)$/i.test(c) ? '#' + c.toLowerCase() : undefined;
      const h = val(r, 'highlight'); if (h !== undefined) o.mark = MARKS[h];
      const f = kid(r, 'shd')?.a.fill; if (f && h === undefined) o.mark = /^[0-9a-f]{6}$/i.test(f) && !/^ffffff$/i.test(f) ? '#' + f.toLowerCase() : undefined;
      const z = +val(r, 'sz'); if (z) o.size = z / 2;
      const v = val(r, 'vertAlign'); if (v !== undefined) o.up = v === 'superscript' ? 'super' : v === 'subscript' ? 'sub' : undefined;
      const m = kid(r, 'rFonts')?.a.ascii; if (m) o.code = MONO.test(m) ? 1 : undefined;
      if (on(r, 'vanish')) o.gone = true;
      return o;
    }
    const ground = props(usual?.r, props(kid(kid(defs, 'rPrDefault'), 'rPr'), {})), body11 = ground.size || 10;
    const lineOf = (p) => { const s = kid(p, 'spacing')?.a; return s?.line && (s.lineRule || 'auto') === 'auto' ? s.line / 240 : undefined; };
    const ground2 = lineOf(usual?.p) ?? lineOf(kid(kid(defs, 'pPrDefault'), 'pPr')) ?? 1;

    // Lists.
    const nums = new Map(), abstract = new Map(), counts = new Map(), wants = new Map(), numbering = (await loaded('numbering'))?.x;
    const levels = (x) => new Map(kids(x, 'lvl').map((l) => [+l.a.ilvl, { how: val(l, 'numFmt') || 'decimal', text: val(l, 'lvlText') || '', start: +(val(l, 'start') ?? 1) }]));
    for (const x of numbering ? all(numbering, 'abstractNum') : []) abstract.set(x.a.abstractNumId, levels(x));
    for (const x of numbering ? kids(kid(numbering, 'numbering'), 'num') : []) {
      const l = new Map(abstract.get(val(x, 'abstractNumId')) || []);
      const own = new Set(); // the levels that start again where this list is first used
      for (const o of kids(x, 'lvlOverride')) { const i = +o.a.ilvl, more = levels(o).get(i), s = val(o, 'startOverride'); if (s !== undefined) own.add(i); l.set(i, { ...(l.get(i) || { how: 'decimal', text: '', start: 1 }), ...more, ...(s !== undefined ? { start: +s } : {}) }); }
      nums.set(x.a.numId, { levels: l, own, key: val(x, 'abstractNumId') });
    }

    // Notes, comments and what they are about.
    const noteXml = { footnote: await loaded('footnotes'), endnote: await loaded('endnotes') }, noteText = new Map(), commentIds = new Map(), saidBy = new Map();
    for (const k of ['footnote', 'endnote']) for (const n of noteXml[k] ? all(noteXml[k].x, k) : []) if (!n.a.type || n.a.type === 'normal') noteText.set(k + n.a.id, { n, part: noteXml[k] });
    const said = await loaded('comments'), more = await loaded('commentsExtended'), above = new Map(), done = new Set(), byPara = new Map();
    for (const c of more ? all(more.x, 'commentEx') : []) { if (c.a.paraIdParent) above.set(c.a.paraId, c.a.paraIdParent); if (/^(1|true)$/.test(c.a.done || '')) done.add(c.a.paraId); }
    for (const c of said ? all(said.x, 'comment') : []) {
      const ps = [...all(c, 'p')], one = { by: c.a.author || '', at: when(c.a.date), text: ps.map((p) => [...all(p, 't')].map(wordsIn).join('')).join('\n') }, mine = ps.map((p) => p.a.paraId).filter(Boolean), last = mine[mine.length - 1], up = byPara.get(above.get(last));
      if (up) { doc.comments.get(up).replies.push({ id: newId(), ...one }); for (const p of mine) byPara.set(p, up); continue; }
      const id = newId();
      commentIds.set(c.a.id, id);
      for (const p of mine) byPara.set(p, id);
      doc.comments.set(id, { id, ...one, quote: '', ...(done.has(last) ? { done: 1 } : {}), replies: [] });
    }
    const open = new Set(), quotes = new Map();
    let last = null; // what was put in right after something that the same person took out is one suggestion
    const suggestion = (x) => { const key = `${x.a.author}|${x.a.date}`; if (last?.key !== key) { last = { key, id: newId() }; doc.suggestions.set(last.id, { by: x.a.author || '', at: when(x.a.date) }); } return last.id; };
    let missed = 0;
    const media = new Map();
    async function picture(where, id, w, h, alt) {
      const r = where.rels.get(id), path = r && !r.out && from(where.path, r.to);
      if (!path) { missed++; return null; }
      if (!media.has(path)) { const b = await take(path), p = b && F.picture(b); if (p?.w) { const pic = newId(); doc.pics.set(pic, { type: p.type, bytes: b }); media.set(path, { pic, w: p.w, h: p.h }); } else media.set(path, null); }
      const p = media.get(path);
      if (!p) { missed++; return null; }
      return F.thing({ pic: p.pic, w: w || p.w, h: h || p.h, alt: alt || '' });
    }

    /** The runs of a paragraph. Gives a list of pieces, as a page break can stand in the middle. */
    async function runsOf(p, base, where, plainStyle) {
      const out = [[]], fields = [], after = [], put = (t, a, o) => {
        if (fields.some((f) => !f.shown) || !t) return;
        const l = { ...a, comments: open.size ? [...open] : undefined };
        if (l.gone) return;
        delete l.gone; delete l.fixed;
        if (!l.added && !l.removed) last = null;
        const url = fields.findLast?.((f) => f.link)?.link;
        if (url) l.link = url;
        if (l.link) { l.u = undefined; l.color = undefined; }
        if (l.size === undefined || Math.abs(l.size - plainStyle.size) < 0.26) l.size = undefined;
        if (l.color === plainStyle.color) l.color = undefined;
        if (l.code && /^#(..)\1\1$/.test(l.mark)) l.mark = undefined; // the grey behind code is drawn anyway
        if (plainStyle.code) l.code = undefined;
        for (const c of open) if (!o) quotes.set(c, (quotes.get(c) || '') + t);
        out[out.length - 1].push(run(F.clean(t), o ? look({ comments: l.comments, link: l.link, added: l.added, removed: l.removed }) : look(l), o));
      };
      async function walk(x, a) {
        for (const c of x.k) {
          if (!c.n) continue;
          switch (c.n) {
            case 'r': {
              const rp = kid(c, 'rPr'), st = val(rp, 'rStyle');
              let l = a.fixed ? a : { ...base, link: a.link, added: a.added, removed: a.removed };
              for (const s of chain(st)) if (!/hyperlink|footnote|endnote|annotation/.test(s.name)) l = props(s.r, l);
              l = props(rp, l);
              await walk(c, { ...l, fixed: true });
              break;
            }
            case 't': case 'delText': put(wordsIn(c), a); break;
            case 'tab': put('\t', a); break;
            case 'br': if (c.a.type === 'page') { if (!fields.some((f) => !f.shown)) out.push([]); } else if (c.a.type !== 'column') put('\n', a); break;
            case 'cr': put('\n', a); break;
            case 'noBreakHyphen': put('\u2011', a); break;
            case 'sym': { const n = parseInt(c.a.char, 16); if (n && (n < 0xe000 || n > 0xf8ff)) put(String.fromCharCode(n), a); break; }
            case 'hyperlink': { const r = c.a.id && where.rels.get(c.a.id), l = r?.out ? F.link(r.to + (c.a.anchor ? '#' + c.a.anchor : '')) : ''; await walk(c, { ...a, link: l || a.link }); break; }
            case 'ins': case 'moveTo': await walk(c, { ...a, added: suggestion(c) }); break;
            case 'del': case 'moveFrom': await walk(c, { ...a, removed: suggestion(c) }); break;
            case 'fldChar': if (c.a.fldCharType === 'begin') fields.push({ say: '' }); else if (fields.length) { const f = fields[fields.length - 1]; if (c.a.fldCharType === 'separate' || c.a.fldCharType === 'end') { f.link ??= F.link(/^\s*HYPERLINK\s+"([^"]+)"/i.exec(f.say)?.[1] || ''); f.shown = true; } if (c.a.fldCharType === 'end') fields.pop(); } break;
            case 'instrText': if (fields.length) fields[fields.length - 1].say += wordsIn(c); break;
            case 'fldSimple': await walk(c, { ...a, link: F.link(/^\s*HYPERLINK\s+"([^"]+)"/i.exec(c.a.instr || '')?.[1] || '') || a.link }); break;
            case 'footnoteReference': case 'endnoteReference': { const n = noteText.get(c.n.replace('Reference', '') + c.a.id); if (n && !n.id && !where.note) { n.id = newId(); doc.notes.set(n.id, []); put(OBJECT, a, F.thing({ note: n.id })); } break; }
            case 'commentRangeStart': { const id = commentIds.get(c.a.id); if (id) { open.add(id); saidBy.set(id, true); } break; }
            case 'commentRangeEnd': open.delete(commentIds.get(c.a.id)); break;
            case 'commentReference': { const id = commentIds.get(c.a.id); if (id && !saidBy.has(id)) { const l = out[out.length - 1], last = l[l.length - 1]; if (last) l[l.length - 1] = run(last.t, look({ ...last.a, comments: [...(last.a.comments || []), id] }), last.o); quotes.set(id, last?.t || ''); } break; }
            case 'drawing': case 'pict': case 'object': {
              const boxes = [...all(c, 'txbxContent')];
              if (boxes.length) { after.push(...boxes); break; }
              const blip = all(c, 'blip').next().value, img = all(c, 'imagedata').next().value, size = all(c, 'extent').next().value, name = all(c, 'docPr').next().value, id = blip?.a.embed || img?.a.id;
              if (!id) { if (c.n === 'drawing') missed++; break; }
              const css = img && all(c, 'shape').next().value?.a.style || '', pt = (n) => +(new RegExp(`(?:^|;)${n}:([\\d.]+)pt`).exec(css)?.[1] || 0) * 4 / 3;
              const o = await picture(where, id, size ? size.a.cx / 9525 : pt('width'), size ? size.a.cy / 9525 : pt('height'), name?.a.descr);
              if (o) put(OBJECT, a, o);
              break;
            }
            case 'AlternateContent': await walk(kid(c, 'Choice') || kid(c, 'Fallback') || { k: [] }, a); break;
            case 'oMath': case 'oMathPara': put([...all(c, 't')].map(wordsIn).join(''), a); break;
            case 'pPr': case 'rPr': break;
            case 'smartTag': case 'sdt': case 'sdtContent': case 'customXml': case 'dir': case 'bdo': case 'Choice': case 'Fallback': await walk(c, a); break;
          }
        }
      }
      await walk(p, {});
      return { parts: out.map((l) => join(l)), after };
    }

    async function blocksOf(x, where, flat) {
      const out = [], list = (e) => e.k.flatMap((c) => (!c.n ? [] : /^(sdt|sdtContent|customXml|ins|del|moveTo|moveFrom|AlternateContent|Choice)$/.test(c.n) ? list(c) : [c]));
      for (const c of list(x)) {
        if (c.n === 'tbl') {
          if (flat) { for (const t of kids(c, 'tr')) for (const d of kids(t, 'tc')) out.push(...await blocksOf(d, where, true)); continue; }
          const t = await tableOf(c, where);
          if (t) out.push(t);
          continue;
        }
        if (c.n !== 'p') continue;
        const pp = kid(c, 'pPr'), l = chain(val(pp, 'pStyle') ?? usual?.id), style = styleOf(l), known = l.findLastIndex?.((s) => NAMES.some(([re]) => re.test(s.name))) ?? -1;
        // The looks of a style that exists here are left to it. Those of any other style are kept.
        let base = props(kid(kid(defs, 'rPrDefault'), 'rPr'), {}), its = { size: body11, color: ground.color };
        for (const [i, s] of l.entries()) { base = props(s.r, base); if (style && i === Math.max(known, 0)) { its = { ...base, size: base.size ?? body11 }; base = {}; } }
        if (where.note) { its = { ...base, size: base.size ?? body11 }; base = {}; }
        its.code = style === 'code';
        const got = (n) => { let v = kid(pp, n); for (let i = l.length - 1; !v && i >= 0; i--) v = kid(l[i].p, n); return v; };
        const a = { style }, jc = got('jc')?.a.val, num = got('numPr'), id = val(num, 'numId'), ilvl = +(val(num, 'ilvl') || 0), n = id !== '0' && nums.get(id);
        a.align = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }[jc];
        const line = lineOf(pp) ?? l.reduceRight((v, s) => v ?? lineOf(s.p), undefined), rate = line && line / ground2;
        if (rate && Math.abs(rate - 1) > 0.12 && !style) a.line = Math.round(Math.min(3, Math.max(1, rate * 1.5)) * 20) / 20;
        const level = n && n.levels.get(ilvl);
        if (level && level.how !== 'none' && !/^h|title/.test(style || '')) {
          const box = /^[\u2610\u2611\u2612\u25a1\uf0a8\uf06f\uf0fe\uf052]/.exec(level.text);
          a.list = level.how !== 'bullet' ? 'number' : box ? 'check' : 'bullet';
          if (box && /[\u2611\u2612\uf0fe\uf052]/.test(box[0])) a.done = 1;
          a.level = Math.min(8, ilvl) || undefined;
          if (a.list === 'number') { const c = counts.get(n.key) || counts.set(n.key, []).get(n.key); c.length = Math.min(c.length, ilvl + 1); c[ilvl] = n.own.delete(ilvl) || c[ilvl] === undefined ? level.start : c[ilvl] + 1; }
        } else { const i = got('ind')?.a, left = +(i?.left ?? i?.start ?? 0); a.level = Math.min(8, Math.round(px(left) / 28)) || undefined; if (style === 'quote' && a.level < 3) a.level = undefined; }
        const { parts, after } = await runsOf(c, base, where, its);
        if (on(pp, 'pageBreakBefore') && !flat && out.length) out.push({ id: newId(), kind: 'break' });
        parts.forEach((runs, i) => {
          if (i && !flat) out.push({ id: newId(), kind: 'break' });
          if (!runs.length && parts.length > 1) return;
          const b = para(newId(), shape(i ? { ...a, list: undefined } : a), runs);
          if (a.list === 'number' && !i) wants.set(b.id, counts.get(n.key)[ilvl]);
          out.push(b);
        });
        for (const box of after) out.push(...await blocksOf(box, where, true));
        const sect = kid(pp, 'sectPr');
        if (sect && !flat && val(sect, 'type') !== 'continuous') out.push({ id: newId(), kind: 'break' });
      }
      return out;
    }
    async function tableOf(x, where) {
      const rows = [];
      let wide = 0;
      const deep = (e, n) => e.k.flatMap((c) => (c.n === n ? [c] : /^(sdt|sdtContent|customXml|ins)$/.test(c.n) ? deep(c, n) : []));
      for (const r of deep(x, 'tr').slice(0, 5000)) {
        const cells = Array.from({ length: Math.min(60, +(val(kid(r, 'trPr'), 'gridBefore') || 0)) }, () => [F.empty()]);
        for (const c of deep(r, 'tc')) {
          if (cells.length >= 200) break;
          const cp = kid(c, 'tcPr'), v = kid(cp, 'vMerge'), b = v && v.a.val !== 'restart' ? [] : await blocksOf(c, where, true);
          cells.push(b.length ? b.filter((q) => q.kind === 'p') : [F.empty()]);
          for (let n = 1; n < Math.min(60, +(val(cp, 'gridSpan') || 1)); n++) cells.push([F.empty()]);
        }
        wide = Math.max(wide, cells.length);
        rows.push(cells);
      }
      if (!wide) return null;
      const w = kids(kid(x, 'tblGrid'), 'gridCol').map((g) => Math.max(1, Math.round(px(+g.a.w || 0))));
      return { id: newId(), kind: 'table', cols: Array.from({ length: wide }, (_, i) => ({ id: newId(), w: w.length === wide ? w[i] : 100 })), rows: rows.map((r) => ({ id: newId(), cells: Array.from({ length: wide }, (_, i) => r[i] || [F.empty()]) })) };
    }

    const where = { rels: mainRels, path: main };
    let blocks = await blocksOf(body, where, false);
    for (const n of noteText.values()) if (n.id) {
      open.clear();
      const l = (await blocksOf(n.n, { ...n.part, note: true }, true)).map((p) => para(p.id, NORMAL, join(p.runs.map((r, i) => (i ? r : run(r.t.replace(/^\s+/, ''), r.a, r.o)))).filter((r) => r.t)));
      doc.notes.set(n.id, l.length ? l : [F.empty()]);
    }
    for (const [id, c] of doc.comments) if (!saidBy.has(id) && !quotes.has(id)) doc.comments.delete(id); else doc.comments.set(id, { ...c, quote: (quotes.get(id) || '').replaceAll(OBJECT, '').slice(0, 300) });
    // A number that Word would give and that wouldn't come out here is written down.
    const settle = (list) => {
      const c = [];
      return list.map((b) => {
        if (b.kind !== 'p' || !b.a.list) { if (b.kind !== 'p' || F.factsOf(b).text || !b.a.level) c.length = 0; return b; }
        const l = b.a.level || 0;
        c.length = Math.min(c.length, l + (b.a.list === 'number' ? 1 : 0));
        if (b.a.list !== 'number') return b;
        const next = (c[l] || 0) + 1, want = wants.get(b.id) ?? next;
        c[l] = want;
        return want === next || want < 1 ? b : para(b.id, shape({ ...b.a, start: want }), b.runs);
      });
    };
    blocks = settle(blocks).map((b) => (b.kind === 'table' ? { ...b, rows: b.rows.map((r) => ({ ...r, cells: r.cells.map(settle) })) } : b));

    // The page.
    const sect = kid(body, 'sectPr'), size = kid(sect, 'pgSz')?.a, mar = kid(sect, 'pgMar')?.a, mm = (t, or) => (t === undefined ? or : Math.round(Math.min(120, Math.max(0, Math.abs(+t) / 56.6929)) * 10) / 10);
    if (size) { const w = Math.min(+size.w, +size.h), wide = +size.w > +size.h; doc.page = { size: Math.abs(w - 12240) < Math.abs(w - 11906) ? 'letter' : 'a4', ...(wide ? { wide: 1 } : {}), margins: [mm(mar?.top, 25), mm(mar?.right, 25), mm(mar?.bottom, 25), mm(mar?.left, 25)] }; }
    async function slots(kind) {
      const r = kids(sect, kind + 'Reference').find((x) => (x.a.type || 'default') === 'default'), rel = r && mainRels.get(r.a.id), x = rel && await xml(from(main, rel.to));
      if (!x) return ['', '', ''];
      const lines = [];
      for (const p of all(x, 'p')) {
        let s = '', say = null;
        const go = (e) => { for (const c of e.k) { if (!c.n) continue; if (c.n === 'fldChar') { if (c.a.fldCharType === 'begin') say = ''; else if (say !== null) { const f = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/i.exec(say); if (f) { s += f[1].toUpperCase() === 'PAGE' ? '{page}' : '{pages}'; go.skip = c.a.fldCharType !== 'end'; } say = null; if (c.a.fldCharType === 'end') go.skip = false; } else if (c.a.fldCharType === 'end') go.skip = false; } else if (c.n === 'instrText') { if (say !== null) say += wordsIn(c); } else if (c.n === 'fldSimple') { const f = /^\s*(PAGE|NUMPAGES)\b/i.exec(c.a.instr || ''); if (f) s += f[1].toUpperCase() === 'PAGE' ? '{page}' : '{pages}'; else go(c); } else if (/^(pPr|rPr|drawing|pict)$/.test(c.n)) continue; else if (c.n === 't') s += go.skip ? '' : wordsIn(c); else if (c.n === 'tab' || c.n === 'ptab') s += go.skip ? '' : '\t'; else go(c); } };
        go.skip = false; go(p);
        if (!s.trim()) continue;
        const jc = val(kid(p, 'pPr'), 'jc');
        lines.push(s.includes('\t') ? s.split('\t') : jc === 'center' ? ['', s] : /right|end/.test(jc || '') ? ['', '', s] : [s]);
      }
      return F.three([0, 1, 2].map((i) => lines.map((l) => (i === 2 ? l.slice(2).join(' ') : l[i] || '').trim()).filter(Boolean).join(' ')));
    }
    doc.header = await slots('header'); doc.footer = await slots('footer');
    if (on(sect, 'titlePg')) doc.first = 1;
    while (blocks.length && blocks[blocks.length - 1].kind === 'break') blocks.pop();
    const done2 = F.read(F.write({ ...doc, blocks: F.whole(blocks) }));
    done2.missed = missed;
    return done2;
  }

  // ---- writing --------------------------------------------------------------------------------------------------------------------

  const esc = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const W14 = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" mc:Ignorable="w14 w15"';
  const TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const twips = (mm) => Math.round(mm * 56.6929), STYLE_ID = { title: 'Title', subtitle: 'Subtitle', h1: 'Heading1', h2: 'Heading2', h3: 'Heading3', h4: 'Heading4', quote: 'Quote', code: 'Code' };
  const STEP = 420; // how far a level of a list is moved in, 28 px

  function stylesXml() {
    const sp = (before, after, line) => `<w:spacing w:before="${before}" w:after="${after}" w:line="${line}" w:lineRule="auto"/>`;
    const one = (id, name, p, r, next = 'Normal') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="${next}"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr>${p}</w:pPr><w:rPr>${r}</w:rPr></w:style>`;
    const head = (n, before, after, line, r) => one('Heading' + n, 'heading ' + n, `<w:keepNext/><w:keepLines/>${sp(before, after, line)}<w:outlineLvl w:val="${n - 1}"/>`, r);
    return `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Inter" w:hAnsi="Inter" w:cs="Inter"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${sp(0, 120, 300)}</w:pPr></w:pPrDefault></w:docDefaults>`
      + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
      + one('Title', 'Title', sp(0, 90, 240), '<w:spacing w:val="-10"/><w:sz w:val="52"/>') + one('Subtitle', 'Subtitle', sp(0, 240, 270), '<w:color w:val="595959"/><w:sz w:val="28"/>')
      + head(1, 330, 120, 250, '<w:sz w:val="40"/>') + head(2, 240, 90, 260, '<w:sz w:val="30"/>') + head(3, 180, 60, 280, '<w:b/><w:sz w:val="24"/>') + head(4, 150, 60, 280, '<w:b/><w:color w:val="595959"/>')
      + one('Quote', 'Quote', '<w:pBdr><w:left w:val="single" w:sz="12" w:space="12" w:color="D9D9D9"/></w:pBdr><w:ind w:left="270"/>', '<w:color w:val="595959"/>', 'Quote') + one('Code', 'Code', `<w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/>${sp(0, 0, 300)}<w:ind w:left="180" w:right="180"/>`, '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/>', 'Code')
      + one('FootnoteText', 'footnote text', sp(0, 40, 270), '<w:sz w:val="18"/>', 'FootnoteText') + one('Header', 'header', sp(0, 0, 240), '<w:color w:val="737373"/><w:sz w:val="18"/>', 'Header')
      + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="11604F"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style></w:styles>';
  }

  async function write(doc, title = '') {
    const rels = [], files = [], enc = (name, s) => files.push({ name, data: s, modified: new Date(1980, 0, 1) }), links = new Map(), pics = new Map(), types = new Set();
    const rel = (type, to, out) => { rels.push(`<Relationship Id="rId${rels.length + 1}" Type="${type.includes(':') ? type : TYPE + type}" Target="${esc(to)}"${out ? ' TargetMode="External"' : ''}/>`); return 'rId' + rels.length; };
    let part = rel; // footnotes and headers have a list of links of their own
    const noteNo = new Map(E.noteOrder(doc).filter((n) => doc.notes.has(n)).map((n, i) => [n, i + 1])), comNo = new Map([...doc.comments.keys()].map((c, i) => [c, i])), g = pageOf(doc.page);
    let shapes = 0, changes = 1000;
    const iso = (t) => new Date(t || 0).toISOString().replace(/\.\d+Z/, 'Z');
    const runXml = (r, inside = '') => {
      const { a } = r, p = [];
      if (a.link) p.push('<w:rStyle w:val="Hyperlink"/>');
      if (a.code) p.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>');
      if (a.b) p.push('<w:b/>'); if (a.i) p.push('<w:i/>'); if (a.s) p.push('<w:strike/>');
      if (a.color) p.push(`<w:color w:val="${a.color.slice(1).toUpperCase()}"/>`);
      if (a.size) p.push(`<w:sz w:val="${Math.round(a.size * 2)}"/><w:szCs w:val="${Math.round(a.size * 2)}"/>`);
      if (a.u) p.push('<w:u w:val="single"/>');
      if (a.mark || a.code) p.push(`<w:shd w:val="clear" w:color="auto" w:fill="${(a.mark || '#f0f0f0').slice(1).toUpperCase()}"/>`);
      if (a.up) p.push(`<w:vertAlign w:val="${a.up === 'sub' ? 'subscript' : 'superscript'}"/>`);
      const pr = p.length ? `<w:rPr>${p.join('')}</w:rPr>` : '';
      if (inside) return `<w:r>${pr}${inside}</w:r>`;
      const t = a.removed ? 'delText' : 't';
      return `<w:r>${pr}${r.t.split(/([\t\n])/).filter(Boolean).map((s) => (s === '\t' ? '<w:tab/>' : s === '\n' ? '<w:br/>' : `<w:${t} xml:space="preserve">${esc(s)}</w:${t}>`)).join('')}</w:r>`;
    };
    const object = (r) => {
      const { o } = r;
      if (o.note) return noteNo.has(o.note) ? `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${noteNo.get(o.note)}"/></w:r>` : '';
      const p = doc.pics.get(o.pic);
      if (!p) return '';
      const key = o.pic + (part === rel ? '' : ' note');
      if (!pics.has(key)) { const file = `media/${o.pic}.${p.ends || p.type.split('/')[1].replace('jpeg', 'jpg')}`; if (!files.some((f) => f.name === 'word/' + file)) files.push({ name: 'word/' + file, data: p.bytes, modified: new Date(1980, 0, 1) }); types.add(p.type); pics.set(key, part('image', file)); }
      const w = Math.round(o.w * 9525), h = Math.round(o.h * 9525), id = ++shapes;
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${esc(o.alt || '')}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${pics.get(key)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };
    // A comment begins at its first letter and ends after its last, which can be paragraphs apart.
    const ends = new Map();
    let at = 0;
    for (const p of E.places(doc).all) for (const r of E.blockAt(doc, p).runs) { at++; for (const c of r.a.comments || []) if (comNo.has(c)) { if (ends.has(c)) ends.get(c)[1] = at; else ends.set(c, [at, at]); } }
    at = 0;
    const words = (runs) => {
      let out = '';
      for (const r of runs) {
        at++;
        for (const c of r.a.comments || []) if (ends.get(c)?.[0] === at) for (const n of thread(c)) out += `<w:commentRangeStart w:id="${n}"/>`;
        let s = r.o ? object(r) : runXml(r);
        if (r.a.link && s) { const k = r.a.link + (part === rel ? '' : ' note'); if (!links.has(k)) links.set(k, part('hyperlink', r.a.link, true)); s = `<w:hyperlink r:id="${links.get(k)}">${s}</w:hyperlink>`; }
        for (const [k, tag] of [['removed', 'del'], ['added', 'ins']]) if (r.a[k]) { const q = doc.suggestions.get(r.a[k]); s = `<w:${tag} w:id="${changes++}" w:author="${esc(q?.by || 'Somebody')}" w:date="${iso(q?.at)}">${s}</w:${tag}>`; }
        out += s;
        for (const c of r.a.comments || []) if (ends.get(c)?.[1] === at) for (const n of thread(c)) out += `<w:commentRangeEnd w:id="${n}"/><w:r><w:commentReference w:id="${n}"/></w:r>`;
      }
      return out;
    };
    // Comments. Answers are comments of their own that point to the first.
    const said = [], more = [], ids = new Map(), paraId = (n) => (0x10000000 + n).toString(16).toUpperCase();
    for (const [id, c] of doc.comments) if (ends.has(id)) { const l = []; for (const x of [c, ...c.replies]) { const n = said.length; l.push(n); const ps = x.text.split('\n'); said.push(`<w:comment w:id="${n}" w:author="${esc(x.by || 'Somebody')}" w:date="${iso(x.at)}" w:initials="">${ps.map((t, i) => `<w:p${i === ps.length - 1 ? ` w14:paraId="${paraId(n + 1)}"` : ''}><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`).join('')}</w:comment>`); more.push(`<w15:commentEx w15:paraId="${paraId(n + 1)}"${n > l[0] ? ` w15:paraIdParent="${paraId(l[0] + 1)}"` : ''} w15:done="${c.done ? 1 : 0}"/>`); } ids.set(id, l); }
    const thread = (c) => ids.get(c) || [];

    // Every list gets a number of its own, so that it starts from the beginning. `now` has the one in use for each level.
    const lists = [], now = [];
    const listOf = (a, l) => {
      now.length = Math.min(now.length, l + (a.list === 'number' ? 1 : 0));
      if (a.list !== 'number') return a.list === 'check' ? (a.done ? 4 : 3) : 1;
      if (a.start || !now[l]) { lists.push({ [l]: a.start || 1 }); now[l] = lists.length + 4; }
      return now[l];
    };
    const props = (b, extra = '', style) => {
      const { a } = b, l = a.level || 0, p = [];
      if (style || a.style) p.push(`<w:pStyle w:val="${style || STYLE_ID[a.style]}"/>`);
      p.push(extra);
      if (a.list) p.push(`<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${listOf(a, l)}"/></w:numPr>`);
      else if (F.factsOf(b).text || !l) now.length = 0;
      if (a.line) p.push(`<w:spacing${a.list ? ' w:after="45"' : ''} w:line="${Math.round(a.line * 200)}" w:lineRule="auto"/>`); else if (a.list) p.push('<w:spacing w:after="45"/>');
      if (!a.list && l) p.push(`<w:ind w:left="${l * STEP + (a.style === 'quote' ? 270 : 0)}"/>`);
      if (a.align) p.push(`<w:jc w:val="${a.align === 'justify' ? 'both' : a.align}"/>`);
      const s = p.join('');
      return s ? `<w:pPr>${s}</w:pPr>` : '';
    };
    /** The last paragraph of a cell has no space below it. */
    const tight = (s) => (!s ? '<w:pPr><w:spacing w:after="0"/></w:pPr>' : s.includes('w:after="45"') ? s.replace('w:after="45"', 'w:after="0"') : s.includes('<w:spacing') ? s.replace('<w:spacing', '<w:spacing w:after="0"') : /<w:(ind|jc) /.test(s) ? s.replace(/<w:(ind|jc) /, '<w:spacing w:after="0"/>$&') : s.replace('</w:pPr>', '<w:spacing w:after="0"/></w:pPr>'));
    let text = '', broken = false;
    for (const b of doc.blocks) {
      if (b.kind === 'break') { if (broken) text += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'; broken = true; now.length = 0; continue; }
      if (b.kind === 'table') {
        if (broken) { text += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'; broken = false; }
        now.length = 0;
        const all = b.cols.reduce((n, c) => n + c.w, 0), room = Math.round(g.inner * 56.6929), w = b.cols.map((c) => Math.round(c.w / all * room)), line = (n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="D0D0D0"/>`;
        text += `<w:tbl><w:tblPr><w:tblW w:w="${room}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(line).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="90" w:type="dxa"/><w:left w:w="150" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="150" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${w.map((n) => `<w:gridCol w:w="${n}"/>`).join('')}</w:tblGrid>`
          + b.rows.map((r) => `<w:tr>${r.cells.map((c, i) => { now.length = 0; return `<w:tc><w:tcPr><w:tcW w:w="${w[i]}" w:type="dxa"/></w:tcPr>${c.map((q, k) => `<w:p>${k === c.length - 1 ? tight(props(q)) : props(q)}${words(q.runs)}</w:p>`).join('')}</w:tc>`; }).join('')}</w:tr>`).join('') + '</w:tbl>';
        now.length = 0;
        continue;
      }
      if (broken && !text) { text = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'; broken = false; }
      text += `<w:p>${props(b, broken ? '<w:pageBreakBefore/>' : '')}${words(b.runs)}</w:p>`;
      broken = false;
    }
    if (broken) text += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

    // Headers and footers, with the numbers as fields.
    const slots = (l, tag) => { const field = (s) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${s} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`, one = (s) => s.split(/(\{pages?\})/).filter(Boolean).map((t) => (t === '{page}' ? field('PAGE') : t === '{pages}' ? field('NUMPAGES') : `<w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`)).join(''); return `${HEAD}<w:${tag} ${W}><w:p><w:pPr><w:pStyle w:val="Header"/><w:tabs><w:tab w:val="center" w:pos="${Math.round(g.inner * 28.3465)}"/><w:tab w:val="right" w:pos="${Math.round(g.inner * 56.6929)}"/></w:tabs></w:pPr>${one(l[0])}${l[1] || l[2] ? '<w:r><w:tab/></w:r>' : ''}${one(l[1])}${l[2] ? '<w:r><w:tab/></w:r>' : ''}${one(l[2])}</w:p></w:${tag}>`; };
    const over = [];
    let refs = '';
    for (const [l, tag, name] of [[doc.header, 'hdr', 'header'], [doc.footer, 'ftr', 'footer']]) if (l.some(Boolean)) { enc(`word/${name}1.xml`, slots(l, tag)); over.push([`/word/${name}1.xml`, name]); refs += `<w:${name}Reference w:type="default" r:id="${rel(name, name + '1.xml')}"/>`; }
    const [t, r2, b2, l2] = doc.page.margins, [W0, H0] = g.mm;
    const sect = `<w:sectPr>${refs}<w:pgSz w:w="${twips(W0)}" w:h="${twips(H0)}"${doc.page.wide ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${twips(t)}" w:right="${twips(r2)}" w:bottom="${twips(b2)}" w:left="${twips(l2)}" w:header="${twips(t / 2.4)}" w:footer="${twips(b2 / 2.4)}" w:gutter="0"/>${doc.first && refs ? '<w:titlePg/>' : ''}</w:sectPr>`;
    enc('word/document.xml', `${HEAD}<w:document ${W} ${R} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${text}${sect}</w:body></w:document>`);
    enc('word/styles.xml', stylesXml()); rel('styles', 'styles.xml'); over.push(['/word/styles.xml', 'styles']);
    enc('word/settings.xml', `${HEAD}<w:settings ${W}>${noteNo.size ? '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' : ''}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`); rel('settings', 'settings.xml'); over.push(['/word/settings.xml', 'settings']);
    enc('word/fontTable.xml', `${HEAD}<w:fonts ${W}><w:font w:name="Inter"><w:altName w:val="Arial"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font><w:font w:name="Consolas"><w:altName w:val="Courier New"/><w:family w:val="modern"/><w:pitch w:val="fixed"/></w:font></w:fonts>`); rel('fontTable', 'fontTable.xml'); over.push(['/word/fontTable.xml', 'fontTable']);
    const FORMATS = [['decimal', 'lowerLetter', 'lowerRoman'], ['•', '◦', '▪']];
    const lvls = (f) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/>${f(i)}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(i + 1) * STEP}" w:hanging="${STEP - 60}"/></w:pPr>`).map((s, i) => s + (f === mark2 || f === mark3 ? '<w:rPr><w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="Segoe UI Symbol" w:cs="Segoe UI Symbol"/></w:rPr>' : '') + '</w:lvl>').join('');
    const bullet = (i) => `<w:numFmt w:val="bullet"/><w:lvlText w:val="${FORMATS[1][i % 3]}"/>`, number = (i) => `<w:numFmt w:val="${FORMATS[0][i % 3]}"/><w:lvlText w:val="%${i + 1}."/>`, mark2 = () => '<w:numFmt w:val="bullet"/><w:lvlText w:val="☐"/>', mark3 = () => '<w:numFmt w:val="bullet"/><w:lvlText w:val="☑"/>';
    enc('word/numbering.xml', `${HEAD}<w:numbering ${W}>${[bullet, number, mark2, mark3].map((f, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="hybridMultilevel"/>${lvls(f)}</w:abstractNum>`).join('')}${[1, 2, 3, 4].map((n) => `<w:num w:numId="${n}"><w:abstractNumId w:val="${n - 1}"/></w:num>`).join('')}${lists.map((s, i) => `<w:num w:numId="${i + 5}"><w:abstractNumId w:val="1"/>${Array.from({ length: 9 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${s[l] || 1}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`);
    rel('numbering', 'numbering.xml'); over.push(['/word/numbering.xml', 'numbering']);
    if (noteNo.size) {
      const own = [];
      part = (type, to, out) => { own.push(`<Relationship Id="rId${own.length + 1}" Type="${TYPE + type}" Target="${esc(to)}"${out ? ' TargetMode="External"' : ''}/>`); return 'rId' + own.length; };
      const list = [...noteNo].map(([id, n]) => `<w:footnote w:id="${n}">${doc.notes.get(id).map((p, i) => `<w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr>${i ? '' : '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>'}${words(p.runs)}</w:p>`).join('')}</w:footnote>`).join('');
      part = rel;
      enc('word/footnotes.xml', `${HEAD}<w:footnotes ${W} ${R} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${list}</w:footnotes>`);
      if (own.length) enc('word/_rels/footnotes.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${own.join('')}</Relationships>`);
      rel('footnotes', 'footnotes.xml'); over.push(['/word/footnotes.xml', 'footnotes']);
    }
    if (said.length) {
      enc('word/comments.xml', `${HEAD}<w:comments ${W} ${W14}>${said.join('')}</w:comments>`); rel('comments', 'comments.xml'); over.push(['/word/comments.xml', 'comments']);
      enc('word/commentsExtended.xml', `${HEAD}<w15:commentsEx ${W14}>${more.join('')}</w15:commentsEx>`); rel('http://schemas.microsoft.com/office/2011/relationships/commentsExtended', 'commentsExtended.xml'); over.push(['/word/commentsExtended.xml', 'commentsExtended']);
    }
    enc('word/_rels/document.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
    enc('docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title></cp:coreProperties>`);
    enc('_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${TYPE}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
    const kinds = { styles: 'styles', settings: 'settings', fontTable: 'fontTable', numbering: 'numbering', footnotes: 'footnotes', comments: 'comments', header: 'header', footer: 'footer', commentsExtended: 'commentsExtended' };
    files.unshift({ name: '[Content_Types].xml', modified: new Date(1980, 0, 1), data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...types].map((y) => `<Default Extension="${y.split('/')[1].replace('jpeg', 'jpg')}" ContentType="${y}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${over.map(([p, k]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kinds[k]}+xml"/>`).join('')}</Types>` });
    return zipper().zip(files, { pack: true, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  /** The sheet in millimetres, and how wide the text on it is. */
  function pageOf(page) {
    const [w, h] = { a4: [210, 297], letter: [215.9, 279.4] }[page.size], mm = page.wide ? [h, w] : [w, h];
    return { mm, inner: Math.max(20, mm[0] - page.margins[1] - page.margins[3]) };
  }
  /** Word can't show WebP pictures, so the browser makes them PNG first. */
  async function safe(doc) {
    if (typeof createImageBitmap === 'undefined' || ![...doc.pics.values()].some((p) => p.type === 'image/webp')) return doc;
    const pics = new Map(doc.pics);
    for (const [id, p] of pics) if (p.type === 'image/webp') try {
      const b = await createImageBitmap(new Blob([p.bytes], { type: p.type })), c = document.createElement('canvas');
      c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0);
      const out = await new Promise((r) => c.toBlob(r, 'image/png'));
      pics.set(id, { type: 'image/png', bytes: new Uint8Array(await out.arrayBuffer()) });
    } catch { /* it goes out as it is */ }
    return { ...doc, pics };
  }

  D.docx = { read, write, parse };
  D.imports = { ...D.imports, docx: async (bytes, name) => F.write(await read(bytes, name)) };
  D.exports = { ...D.exports, docx: async (bytes, name) => write(await safe(F.read(bytes)), name) };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
