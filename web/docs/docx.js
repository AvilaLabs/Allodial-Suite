// Word files. What comes in is only read: the parser below knows elements, attributes and text, and nothing that points outside
// of the file is ever fetched. What the format here can't hold is dropped or made plain (see docs/DOCS.md).
'use strict';
(() => {
  const D = typeof module !== 'undefined' ? require('./format.js') : Docs, F = D.format;
  if (typeof module !== 'undefined') { if (!D.edit) require('./edit.js'); if (!D.math) require('./math.js'); }
  const { run, look, shape, para, join, plain, slice, OBJECT, PLAIN, NORMAL, newId } = F, E = D.edit;
  const zipper = () => (typeof Zip !== 'undefined' ? Zip : require('../zip.js'));
  const bad = () => new Error('This Word file is damaged, and can’t be read.');

  // ---- XML ---------------------------------------------------------------------------------------------------------------

  const HEAD_GREY = '#f5f5f5'; // behind the first row of a table that has one for its names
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

  // Where a line across or a paragraph stands, and whether all of it was put in or taken out.
  const lineOrText = (b) => b.kind === 'p' || b.kind === 'rule', wholly = (b, k) => b.kind === 'rule' || b.runs.every((r) => r.a[k]);

  // ---- reading ---------------------------------------------------------------------------------------------------------------

  const MARKS = { yellow: '#fff3a3', green: '#cdeed6', cyan: '#c5ecec', magenta: '#fcd9e6', blue: '#d3e4ff', red: '#fcd9e6', darkBlue: '#d3e4ff', darkCyan: '#c5ecec', darkGreen: '#cdeed6', darkMagenta: '#e8dbfb', darkRed: '#fcd9e6', darkYellow: '#fff3a3', darkGray: '#e6e6e6', lightGray: '#e6e6e6', black: '#e6e6e6' };
  const MONO = /courier|consol|mono|menlo|lucida console/i, SERIF = /times|georgia|garamond|palatino|palladio|cambria(?! math)|antiqua|baskerville|bodoni|didot|caslon|constantia|schoolbook|minion|charter|tinos|iowan|(?<!sans[ -]?)serif|roman/i;
  /** How the styles look by themselves, as docs.css draws them: points, and the distance between lines as a factor of the size. */
  const GREY = '#595959', LOOKS = {
    normal: { size: 11, line: 1.5, above: 0, below: 6 }, title: { size: 26, line: 1.2, above: 0, below: 4 }, subtitle: { size: 14, line: 1.35, above: 0, below: 12, color: GREY },
    h1: { size: 20, line: 1.25, above: 16, below: 6 }, h2: { size: 15, line: 1.3, above: 12, below: 4 }, h3: { size: 12, line: 1.4, above: 9, below: 3, b: 1 }, h4: { size: 11, line: 1.4, above: 7, below: 3, b: 1, color: GREY },
    quote: { size: 11, line: 1.5, above: 0, below: 6, color: GREY }, code: { size: 10, line: 1.5, above: 0, below: 0, font: 'mono' }, caption: { size: 9, line: 1.45, above: 0, below: 6, color: GREY } };
  const WORD_LINE = 1.2; // a single line of Word is about this many times the size of the letters
  /** What a style has in this document: its own look, what the text has, and what was changed. */
  const styleIs = (all, n) => { const { font, size, color, b, i, u } = all.normal || {}, from = n === 'normal' ? {} : { font, color, b, i, u, ...(n === 'quote' ? { size } : {}) }; for (const k in from) if (from[k] === undefined) delete from[k]; return { ...from, ...LOOKS[n], ...(n === 'quote' && size ? { size } : {}), ...all[n] }; };
  const px = (twips) => twips / 15, BLACK = '#000000';
  const HEBREW = /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;
  const when = (s) => { const t = Date.parse(s || ''); return Number.isFinite(t) ? t : 0; };

  const FORMATS = [['decimal', 'lowerLetter', 'lowerRoman'], ['•', '◦', '▪']]; // how lists count, level by level
  // Letters of the two typefaces that have signs where others have letters.
  const SIGNS = { wing: { 0x28: '☎', 0x2a: '✉', 0x4a: '☺', 0x6c: '●', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x75: '◆', 0x76: '❖', 0x9f: '•', 0xa7: '▪', 0xa8: '☐', 0xd8: '➢', 0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑' }, symbol: { 0xa3: '≤', 0xa5: '∞', 0xac: '←', 0xae: '→', 0xb0: '°', 0xb1: '±', 0xb3: '≥', 0xb4: '×', 0xb7: '•', 0xb9: '≠', 0xbb: '≈' } };
  [...'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'].forEach((c, i) => { SIGNS.symbol[0x61 + i] = c; });
  for (const [a, c] of ['DΔ', 'FΦ', 'GΓ', 'LΛ', 'PΠ', 'QΘ', 'SΣ', 'WΩ', 'XΞ', 'YΨ'].map((s) => [...s])) SIGNS.symbol[a.charCodeAt(0)] = c;
  const signOf = (n, font) => (n < 0xe000 || n > 0xf8ff ? String.fromCharCode(n) : (/^wingdings$/i.test(font || '') ? SIGNS.wing : /^symbol$/i.test(font || '') ? SIGNS.symbol : {})[n & 0xff]);
  /** A number as a list writes it. */
  function counted(n, how) {
    if (/Letter$/.test(how) && n > 0) { const s = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.min(9, Math.ceil(n / 26))); return how[0] === 'u' ? s.toUpperCase() : s; }
    if (/Roman$/.test(how) && n > 0 && n < 4000) { let s = ''; for (const [v, t] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { s += t; n -= v; } return how[0] === 'u' ? s.toUpperCase() : s; }
    return how === 'decimalZero' && n < 10 ? '0' + n : String(n);
  }
  /**
   * What a file had that isn't in the document, or that looks different in it. The most important comes first. Each one is a key, and
   * what is said about it when it was there `n` times.
   */
  const some = (one, many) => (n) => (n === 1 ? `1 ${one}` : `${n.toLocaleString('en')} ${many || one + 's'}`), LEFT = {
    picture: some('picture'), chart: some('chart'), diagram: some('diagram'), equation: some('equation of an old kind', 'equations of an old kind'), object: some('file inside the document', 'files inside the document'), rows: some('row of a very long table', 'rows of very long tables'), drawing: some('drawing'), sign: some('sign of a special typeface', 'signs of a special typeface'),
    hidden: () => 'hidden text', link: some('link to a file or program', 'links to files or programs'), logoheader: () => 'the picture at the top of the pages', logofooter: () => 'the picture at the bottom of the pages', boxheader: () => 'the text box at the top of the pages', boxfooter: () => 'the text box at the bottom of the pages', firstpage: () => 'the other header or footer of the first page', evenpage: () => 'the other headers or footers of left pages', parts: () => 'the other headers or footers of some parts',
    watermark: () => 'the watermark', macro: () => 'macros', nested: (n) => (n === 1 ? 'a table inside a table, now as text' : `${n} tables inside tables, now as text`), across: () => 'landscape pages', upright: () => 'upright pages', size: () => 'the size of the pages', columns: () => 'columns in some parts', numbering: () => 'page numbers that start again or aren’t 1, 2, 3',
    list: (n, eg) => `list numbers like “${eg}”`, box: (n) => (n === 1 ? '1 text box, now between the paragraphs' : `${n} text boxes, now between the paragraphs`), float: (n) => (n === 1 ? '1 picture over or behind the text, now in it' : `${n} pictures over or behind the text, now in it`), heading: () => 'the counting of headings, now plain numbers', endnote: (n) => (n === 1 ? '1 endnote, now a footnote' : `${n} endnotes, now footnotes`),
    tab: some('line with tab stops', 'lines with tab stops'), indent: () => 'indents of first lines', caps: () => 'capitals and small capitals, now ordinary letters', border: () => 'lines or color around paragraphs', drop: () => 'large first letters', turned: () => 'turned text in tables', frame: () => 'the line around the pages', lines: () => 'numbers beside the lines' };
  // What Word and others take when nobody chose anything. Docs has letters much like these.
  const COMMON = /^(aptos|calibri|carlito|cambria|caladea|arial|helvetica|times|courier|consolas|liberation|free(sans|serif|mono)|nimbus|dejavu|noto|segoe|inter\b|georgia|symbol|wingdings|webdings|opensymbol|starsymbol|ms (gothic|mincho)|yu )/i;

  /** `left` gets what isn't in the document or looks different, in words. */
  async function read(bytes, name, left) {
    const gone = new Map(), faces = new Map(), miss = (k, eg) => { const g = gone.get(k); if (g) g[0]++; else gone.set(k, [1, eg]); };
    let files;
    try { files = await zipper().unzip(bytes, { most: 400 << 20 }); } catch { throw new Error(/^\xd0\xcf\x11\xe0/.test(String.fromCharCode(...bytes.slice(0, 4))) ? 'This is an old Word file or has a password. Save it as .docx without a password first.' : 'This Word file is damaged, and can’t be read.'); }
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
    for (const s of sheet ? all(sheet, 'style') : []) styles.set(s.a.styleId, { id: s.a.styleId, name: (val(s, 'name') || '').toLowerCase(), on: val(s, 'basedOn'), p: kid(s, 'pPr'), r: kid(s, 'rPr'), t: kid(s, 'tblPr'), parts: kids(s, 'tblStylePr'), type: s.a.type, usual: s.a.default === '1' && s.a.type === 'paragraph' });
    const chain = (id) => { const l = []; for (let s = styles.get(id); s && l.length < 20 && !l.includes(s); s = styles.get(s.on)) l.unshift(s); return l; };
    const NAMES = [[/^title$/, 'title'], [/^subtitle$/, 'subtitle'], [/^heading 1$/, 'h1'], [/^heading 2$/, 'h2'], [/^heading 3$/, 'h3'], [/^heading [4-9]$/, 'h4'], [/quote$|^quotations$/, 'quote'], [/^(code|source code|html preformatted|preformatted text|macro text|plain text)$/, 'code'], [/^(caption|image caption|table caption|figure|illustration)$/, 'caption']];
    const styleOf = (l) => { for (let i = l.length - 1; i >= 0; i--) { const n = NAMES.find(([re]) => re.test(l[i].name)); if (n) return n[1]; const o = +val(l[i].p, 'outlineLvl'); if (o >= 0 && o < 9) return 'h' + Math.min(4, o + 1); } return undefined; };
    const usual = [...styles.values()].find((s) => s.usual);
    const theme = {}, themeXml = (await loaded('theme'))?.x;
    for (const n of ['major', 'minor']) theme[n] = themeXml && all(themeXml, n + 'Font').next().value?.k.find((c) => c.n === 'latin')?.a.typeface;
    /** What run properties say, on top of `a`. */
    function props(r, a) {
      if (!r) return a;
      const o = { ...a }, set = (k, n) => { const v = on(r, n); if (v !== undefined) o[k] = v ? 1 : undefined; };
      set('b', 'b'); set('i', 'i'); set('s', 'strike'); if (on(r, 'dstrike')) o.s = 1;
      const u = kid(r, 'u'); if (u) o.u = u.a.val && u.a.val !== 'none' ? 1 : undefined;
      const c = val(r, 'color'); if (c !== undefined) o.color = c === 'auto' || /^(000000|0d0d0d)$/i.test(c) ? BLACK : /^[0-9a-f]{6}$/i.test(c) ? '#' + c.toLowerCase() : undefined;
      const h = val(r, 'highlight'); if (h !== undefined) o.mark = MARKS[h];
      const f = kid(r, 'shd')?.a.fill; if (f && h === undefined) o.mark = /^[0-9a-f]{6}$/i.test(f) && !/^ffffff$/i.test(f) ? '#' + f.toLowerCase() : undefined;
      const z = +val(r, 'sz'); if (z) o.size = z / 2;
      const v = val(r, 'vertAlign'); if (v !== undefined) o.up = v === 'superscript' ? 'super' : v === 'subscript' ? 'sub' : undefined;
      const face = kid(r, 'rFonts')?.a, m = face && (face.ascii || face.hAnsi || theme[/^major/.test(face.asciiTheme || face.hAnsiTheme || '') ? 'major' : 'minor']);
      if (m) o.face = m;
      if (face && m) { o.code = MONO.test(m) && !/courier/i.test(m) ? 1 : undefined; o.font = /courier/i.test(m) ? 'mono' : SERIF.test(m) ? 'serif' : undefined; }
      if (o.code === 1 || /courier/i.test(m || '')) { if (f && /^#(..)\1\1$/.test('#' + f)) { o.code = 1; o.font = undefined; } }
      for (const n of ['caps', 'smallCaps']) { const v = on(r, n); if (v !== undefined) o.caps = v; }
      if (on(r, 'vanish')) o.gone = true;
      return o;
    }
    const under = props(kid(kid(defs, 'rPrDefault'), 'rPr'), {}), body10 = under.size || 10;
    const lineOf = (p) => { const s = kid(p, 'spacing')?.a; return s?.line && (s.lineRule || 'auto') === 'auto' ? s.line / 240 : undefined; };
    const JC = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify', left: 'left', start: 'left' };
    /** All that a chain of styles says: how letters look, and how lines and paragraphs stand. */
    const resolved = new Map();
    function resolve(l) {
      const key = l.map((s) => s.id).join('\n');
      if (resolved.has(key)) return resolved.get(key);
      const ps = [kid(kid(defs, 'pPrDefault'), 'pPr'), ...l.map((s) => s.p)], out = { r: l.reduce((a, s) => props(s.r, a), under), line: 1, above: 0, below: 0, align: undefined };
      for (const q of ps) { const a = kid(q, 'spacing')?.a, jc = val(q, 'jc'); if (a?.before !== undefined) out.above = +a.before / 20 || 0; if (a?.after !== undefined) out.below = +a.after / 20 || 0; out.line = lineOf(q) ?? out.line; if (JC[jc]) out.align = JC[jc]; }
      out.r = { ...out.r, size: out.r.size ?? body10 };
      resolved.set(key, out);
      return out;
    }
    /** The styles of the file that stand for each style here, as they are found in the text. */
    const worn = new Map([['normal', usual ? chain(usual.id) : []]]);

    // Lists.
    const nums = new Map(), abstract = new Map(), counts = new Map(), wants = new Map(), numbering = (await loaded('numbering'))?.x;
    const levels = (x) => new Map(kids(x, 'lvl').map((l) => [+l.a.ilvl, { how: val(l, 'numFmt') || 'decimal', text: val(l, 'lvlText') || '', start: +(val(l, 'start') ?? 1), legal: on(l, 'isLgl') }]));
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
    // What was put in right after something that the same person took out is one suggestion. So are rows and looks that follow each other.
    const last = {};
    const suggestion = (x, kind = 'text') => { const key = `${x.a.author}|${x.a.date}`, l = last[kind]?.key === key ? last[kind] : (kind !== 'look' && [last.text, last.row].find((o) => o?.key === key)); if (l) return (last[kind] = l).id; last[kind] = { key, id: newId() }; doc.suggestions.set(last[kind].id, { by: x.a.author || '', at: when(x.a.date) }); return last[kind].id; };
    const media = new Map();
    async function picture(where, id, w, h, alt, more = {}) {
      const r = where.rels.get(id), path = r && !r.out && from(where.path, r.to);
      if (!path) { if (!more.quiet) miss('picture'); return null; }
      if (!media.has(path)) { const b = await take(path), p = b && F.picture(b); if (p?.w) { const pic = newId(); doc.pics.set(pic, { type: p.type, bytes: b }); media.set(path, { pic, w: p.w, h: p.h }); } else media.set(path, null); }
      const p = media.get(path);
      if (!p) { if (!more.quiet) miss('picture'); return null; }
      delete more.quiet;
      return F.thing({ pic: p.pic, w: w || p.w, h: h || p.h, alt: alt || '', ...more });
    }

    // Places that something points to. The paragraph that one is in, or the next one after it, gets its id before anything is read.
    const places = new Map(), placed = new WeakMap(), waiting = [];
    (function find(x) {
      for (const c of x.k) {
        if (!c.n) continue;
        if (c.n === 'p') { const l = waiting.splice(0); for (const b of all(c, 'bookmarkStart')) l.push(b.a.name); if (l.length) { const id = newId(); placed.set(c, id); for (const n of l) if (!places.has(n)) places.set(n, id); } } else if (c.n === 'bookmarkStart') waiting.push(c.a.name); else find(c);
      }
    })(body);
    const inside = (name) => (places.has(name) ? '#' + places.get(name) : '');
    const goes = (say) => { const m = /^\s*(?:HYPERLINK\s+(?:"([^"]+)")?\s*(?:\\l\s+"([^"]+)")?|(?:PAGE)?REF\s+(\S+)[^]*\\h)/i.exec(say || ''); return m ? (m[1] ? F.link(m[1]) : inside(m[2] || m[3])) || '' : ''; };

    /** Takes away what the style says anyway, and what this format doesn't have. */
    function tidy(l, its) {
      l = { ...l };
      const { firm } = l;
      for (const k of ['gone', 'fixed', 'firm', 'face', 'caps']) delete l[k];
      if (l.link) { l.u = undefined; l.color = undefined; }
      if (l.color === BLACK && (!its.color || its.color === BLACK)) l.color = undefined;
      if (l.size === undefined || Math.abs(l.size - its.size) < 0.26) l.size = undefined;
      for (const k of ['b', 'i', 'u', 's', 'color', 'font', 'mark', 'up', 'code']) if (l[k] === its[k] && !(firm && k === 'b')) l[k] = undefined;
      if (l.code && /^#(..)\1\1$/.test(l.mark)) l.mark = undefined; // the grey behind code is drawn anyway
      return l;
    }
    /** The runs of a paragraph. Gives a list of pieces, as a page break can stand in the middle. */
    async function runsOf(p, base, where, plainStyle) {
      const out = [[]], fields = [], after = [], put = (t, a, o) => {
        if (fields.some((f) => !f.shown) || !t) return;
        if (a.gone) { if (t.trim()) miss('hidden'); return; }
        if (!o && /[\p{L}\p{N}]/u.test(t)) { if (a.face) faces.set(a.face, (faces.get(a.face) || 0) + t.length); if (a.caps && /\p{Ll}/u.test(t)) miss('caps'); }
        if (!a.added && !a.removed) last.text = null;
        const url = fields.findLast?.((f) => f.link)?.link || a.link, l = { ...tidy({ ...a, link: url }, plainStyle), comments: open.size ? [...open] : undefined };
        if (a.was) l.was = tidy({ ...a.was, link: url }, plainStyle);
        for (const c of open) if (!o) quotes.set(c, (quotes.get(c) || '') + t);
        out[out.length - 1].push(run(F.clean(t), o ? look({ comments: l.comments, link: l.link, added: l.added, removed: l.removed, ...(o.eq !== undefined ? { size: l.size, color: l.color } : {}) }) : look(l), o));
      };
      async function walk(x, a) {
        for (const c of x.k) {
          if (!c.n) continue;
          switch (c.n) {
            case 'r': {
              const rp = kid(c, 'rPr'), st = val(rp, 'rStyle');
              let l = a.fixed ? a : { ...base, link: a.link, added: a.added, removed: a.removed };
              for (const s of chain(st)) if (!/hyperlink|footnote|endnote|annotation/.test(s.name)) l = props(s.r, l);
              const plainly = l, before = kid(rp, 'rPrChange');
              l = props(rp, l);
              if (on(rp, 'b')) l.firm = true; // bold letters in a heading that is bold already
              if (before) l = { ...l, changed: suggestion(before, 'look'), was: { ...props(kid(before, 'rPr'), plainly), firm: on(kid(before, 'rPr'), 'b') } };
              await walk(c, { ...l, fixed: true });
              break;
            }
            case 't': case 'delText': put(wordsIn(c).replace(/[\uf000-\uf0ff]/g, (s) => signOf(s.charCodeAt(0), a.face) ?? (miss('sign'), '')), a); break;
            case 'tab': put('\t', a); break;
            case 'br': if (c.a.type === 'page') { if (!fields.some((f) => !f.shown)) { out.push([]); out[out.length - 1].broke = { added: a.added, removed: a.removed }; } } else if (c.a.type !== 'column') put('\n', a); break;
            case 'cr': put('\n', a); break;
            case 'noBreakHyphen': put('\u2011', a); break;
            case 'sym': { const n = parseInt(c.a.char, 16); const s = n && signOf(n, c.a.font); if (s) put(s, a); else miss('sign'); break; }
            case 'hyperlink': { const r = c.a.id && where.rels.get(c.a.id), l = r?.out ? F.link(r.to + (c.a.anchor ? '#' + c.a.anchor : '')) : c.a.anchor ? inside(c.a.anchor) : ''; if (r?.out && r.to && !l) miss('link'); await walk(c, { ...a, link: l || a.link }); break; }
            case 'ins': case 'moveTo': await walk(c, { ...a, added: suggestion(c) }); break;
            case 'del': case 'moveFrom': await walk(c, { ...a, removed: suggestion(c) }); break;
            case 'fldChar': if (c.a.fldCharType === 'begin') { const f = kid(c, 'ffData'), box = kid(f, 'checkBox'), menu = kid(f, 'ddList'); if (box) put((on(box, 'checked') ?? on(box, 'default')) ? '☒' : '☐', a); if (menu) put(kids(menu, 'listEntry')[+(val(menu, 'result') ?? val(menu, 'default') ?? 0)]?.a.val || '', a); fields.push({ say: '' }); } else if (fields.length) { const f = fields[fields.length - 1]; if (c.a.fldCharType === 'separate' || c.a.fldCharType === 'end') { f.link ??= goes(f.say); f.shown = true; } if (c.a.fldCharType === 'end') fields.pop(); } break;
            case 'instrText': if (fields.length) fields[fields.length - 1].say += wordsIn(c); break;
            case 'fldSimple': await walk(c, { ...a, link: goes(c.a.instr) || a.link }); break;
            case 'footnoteReference': case 'endnoteReference': { const n = noteText.get(c.n.replace('Reference', '') + c.a.id); if (n && !n.id && !where.note) { n.id = newId(); if (c.n === 'endnoteReference') miss('endnote'); doc.notes.set(n.id, []); put(OBJECT, a, F.thing({ note: n.id })); } break; }
            case 'commentRangeStart': { const id = commentIds.get(c.a.id); if (id) { open.add(id); saidBy.set(id, true); } break; }
            case 'commentRangeEnd': open.delete(commentIds.get(c.a.id)); break;
            case 'commentReference': { const id = commentIds.get(c.a.id); if (id && !saidBy.has(id)) { const l = out[out.length - 1], last = l[l.length - 1]; if (last) l[l.length - 1] = run(last.t, look({ ...last.a, comments: [...(last.a.comments || []), id] }), last.o); quotes.set(id, last?.t || ''); } break; }
            case 'drawing': case 'pict': case 'object': {
              const boxes = [...all(c, 'txbxContent')].filter((b) => wordsIn(b).trim() || all(b, 'blip').next().value || all(b, 'tbl').next().value);
              if (boxes.length) { after.push(...boxes); miss('box'); for (let n = [...all(c, 'blip')].length - boxes.reduce((s, b) => s + [...all(b, 'blip')].length, 0); n > 0; n--) miss('picture'); break; }
              const ole = c.n === 'object' && all(c, 'OLEObject').next().value;
              if (ole) { const eq = /^equation/i.test(ole.a.ProgID || ''); miss(eq ? 'equation' : 'object'); if (eq) break; }
              const blip = all(c, 'blip').next().value, img = all(c, 'imagedata').next().value, size = all(c, 'extent').next().value, name = all(c, 'docPr').next().value, id = blip?.a.embed || img?.a.id;
              if (!id) { if (!ole) { if (all(c, 'chart').next().value) miss('chart'); else if (all(c, 'relIds').next().value) miss('diagram'); else if (c.n === 'drawing' || ['shape', 'line', 'rect', 'oval', 'roundrect', 'polyline', 'group'].some((n) => { const s = all(c, n).next().value; return s && !/^(t|true|1)$/.test(s.a.hr || ''); })) miss('drawing'); } break; }
              const css = img && all(c, 'shape').next().value?.a.style || '', pt = (n) => +(new RegExp(`(?:^|;)${n}:([\\d.]+)pt`).exec(css)?.[1] || 0) * 4 / 3;
              const cut = all(c, 'srcRect').next().value?.a, crop = cut && [cut.t, cut.r, cut.b, cut.l].map((v) => Math.max(0, (+v || 0) / 100000)), float = all(c, 'anchor').next().value;
              let side;
              if (float && ['wrapSquare', 'wrapTight', 'wrapThrough'].some((n) => kid(float, n))) { const h = kid(float, 'positionH'), al = h && kid(h, 'align'), off = h && kid(h, 'posOffset'); side = al ? (/right|outside/.test(wordsIn(al)) ? 'right' : 'left') : +(off ? wordsIn(off) : 0) / 9525 > 200 ? 'right' : 'left'; }
              const o = await picture(where, id, size ? size.a.cx / 9525 : pt('width'), size ? size.a.cy / 9525 : pt('height'), name?.a.descr, { crop, side, ...(ole ? { quiet: true } : {}) });
              if (o && float && kid(float, 'wrapNone')) miss('float');
              if (o) put(OBJECT, a, o);
              break;
            }
            case 'AlternateContent': await walk(kid(c, 'Choice') || kid(c, 'Fallback') || { k: [] }, a); break;
            case 'oMathPara': for (const [i, m] of kids(c, 'oMath').entries()) { if (i) put('\n', a); await walk({ k: [m] }, a); } break;
            case 'oMath': { const eq = D.math.fromOmml(c); if (!eq) miss('equation'); if (eq) put(OBJECT, { ...base, ...a, ...props(kid(all(c, 'r').next().value, 'rPr'), {}), font: undefined, code: undefined, i: undefined }, F.thing({ eq })); break; }
            case 'pPr': case 'rPr': break;
            case 'smartTag': case 'sdt': case 'sdtContent': case 'customXml': case 'dir': case 'bdo': case 'Choice': case 'Fallback': await walk(c, a); break;
          }
        }
      }
      await walk(p, {});
      return { parts: out.map((l) => join(l)), breaks: out.map((l) => l.broke), after };
    }

    const visible = (e) => !!e && !/^(nil|none)$/.test(e.a.val || 'nil');
    /** What the properties of a paragraph say about it, without counting its list on. */
    function shapeOf(pp, l, style) {
      const got = (n) => { let v = kid(pp, n); for (let i = l.length - 1; !v && i >= 0; i--) v = kid(l[i].p, n); return v; };
      const its = resolve(style ? worn.get(style) : worn.get('normal')), whole = resolve(l), a = { style }, num = got('numPr'), id = val(num, 'numId'), ilvl = +(val(num, 'ilvl') || 0), n = id !== '0' && nums.get(id), level = n && n.levels.get(ilvl);
      const rtl = on(pp, 'bidi'), turn = (v) => (rtl && (v === 'left' || v === 'right') ? (v === 'left' ? undefined : 'left') : v), align = turn(JC[got('jc')?.a.val] || whole.align);
      const line = lineOf(pp) ?? whole.line, isList = level && level.how !== 'none' && !/^h|title/.test(style || ''), base = isList && !style ? 1.5 : its.line * WORD_LINE, usualAlign = isList && !style ? undefined : its.align;
      a.align = align === usualAlign || (align === 'left' && (!usualAlign || usualAlign === 'left') && !rtl) ? undefined : align;
      if (Math.abs(line * WORD_LINE - base) > 0.06) a.line = Math.round(Math.min(4, Math.max(0.8, line * WORD_LINE)) * 20) / 20;
      if (isList) {
        const box = /^[\u2610\u2611\u2612\u25a1\uf0a8\uf06f\uf0fe\uf052]/.exec(level.text);
        a.list = level.how !== 'bullet' ? 'number' : box ? 'check' : 'bullet';
        if (box && /[\u2611\u2612\uf0fe\uf052]/.test(box[0])) a.done = 1;
        a.level = Math.min(8, ilvl) || undefined;
      } else { const i = got('ind')?.a, left = +(i?.left ?? i?.start ?? 0); a.level = Math.min(8, Math.round(px(left) / 28)) || undefined; if (style === 'quote' && a.level < 3) a.level = undefined; }
      return { a, n, ilvl, level, got };
    }
    /** What Word writes in front of a paragraph of a list, such as "2.1". */
    const labelOf = (n, ilvl) => { const c = counts.get(n.key) || [], { text, legal } = n.levels.get(ilvl); return text.replace(/%([1-9])/g, (m, d) => { const l = n.levels.get(d - 1); return l ? counted(c[d - 1] ?? l.start, legal ? 'decimal' : l.how) : ''; }).trim(); };
    /** How many fields a paragraph opens and closes, and whether one of them is a table of contents. */
    function fieldsOf(c) {
      let open = 0, toc = null;
      for (const f of all(c, 'fldChar')) open += f.a.fldCharType === 'begin' ? 1 : f.a.fldCharType === 'end' ? -1 : 0;
      const say = [...all(c, 'instrText'), ...all(c, 'delInstrText')].map(wordsIn).join('') || all(c, 'fldSimple').next().value?.a.instr || '';
      if (/^\s*TOC\b/i.test(say) && !/\\[ac]\b/i.test(say)) toc = +/\\o\s*"\s*1\s*-\s*(\d)/i.exec(say)?.[1] || 3;
      return { open, toc };
    }

    async function blocksOf(x, where, flat, cond) {
      const out = [], list = (e) => e.k.flatMap((c) => (!c.n ? [] : /^(sdt|sdtContent|customXml|ins|del|moveTo|moveFrom|AlternateContent|Choice)$/.test(c.n) ? list(c) : [c]));
      const marked = new Map(); // what somebody did to the ends of the paragraphs
      let toc = 0;
      for (const c of list(x)) {
        if (c.n === 'tbl') {
          if (toc) continue;
          if (flat) { miss('nested'); for (const t of kids(c, 'tr')) for (const d of kids(t, 'tc')) out.push(...await blocksOf(d, where, true)); continue; }
          const t = await tableOf(c, where);
          if (t) out.push(t);
          continue;
        }
        if (c.n !== 'p') continue;
        const field = !flat && fieldsOf(c);
        if (toc) { toc = Math.max(0, toc + field.open); continue; }
        if (field?.toc) { const t = {}; for (const [k, tag] of [['added', 'ins'], ['removed', 'del']]) { const m = all(c, tag).next().value; if (m) t[k] = suggestion(m); } out.push(F.mark('toc', { levels: Math.min(4, field.toc), ...t })); toc = Math.max(0, field.open); continue; }
        const pp = kid(c, 'pPr'), l = chain(val(pp, 'pStyle') ?? usual?.id), style = styleOf(l), known = l.findLastIndex?.((s) => NAMES.some(([re]) => re.test(s.name))) ?? -1;
        // The looks of a style that exists here go to that style. Those of any other style are kept on the letters.
        if (style && !worn.has(style)) worn.set(style, l.slice(0, known < 0 ? undefined : known + 1));
        const base = cond ? props(cond, resolve(l).r) : resolve(l).r, its = where.note ? resolve(l).r : resolve(worn.get(style || 'normal')).r;
        const { a, n, ilvl, level, got } = shapeOf(pp, l, style), before = kid(pp, 'pPrChange');
        if (where.note) a.line = undefined;
        if (before) { const inner = kid(before, 'pPr'), l2 = chain(val(inner, 'pStyle') ?? usual?.id), s2 = styleOf(l2); if (s2 && !worn.has(s2)) worn.set(s2, l2); a.changed = suggestion(before, 'look'); a.was = shapeOf(inner, l2, s2).a; }
        let label = '';
        if (level && !/^(none|bullet)$/.test(level.how)) {
          const c = counts.get(n.key) || counts.set(n.key, []).get(n.key);
          c.length = Math.min(c.length, ilvl + 1); c[ilvl] = n.own.delete(ilvl) || c[ilvl] === undefined ? level.start : c[ilvl] + 1;
          if (a.list !== 'number') label = labelOf(n, ilvl); // a heading: its number becomes text
          else if (!/^%\d[.)]?$/.test(level.text) || !(level.how === 'decimal' || level.how === FORMATS[0][ilvl % 3])) miss('list', labelOf(n, ilvl));
        }
        const { parts, breaks, after } = await runsOf(c, base, where, its), ends = kid(pp, 'rPr'), border = kid(pp, 'pBdr'), bare = parts.length === 1 && !parts[0].length;
        if (label && parts[0].length) { const { added, removed } = parts[0][0].a; parts[0] = join([run(F.clean(label) + ' ', look({ added, removed })), ...parts[0]]); miss('heading'); }
        if (!bare && !/^(quote|code)$/.test(style || '')) { const edges = got('pBdr'); if ((edges && ['top', 'bottom', 'left', 'right'].some((k) => visible(kid(edges, k)))) || fillOf({ k: [got('shd')].filter(Boolean) })) miss('border'); }
        if (!bare && !level) { const i = got('ind')?.a, by = +(i?.firstLine ?? 0) || +(i?.hanging ?? 0); if (by > 100 && !where.note) miss('indent'); }
        if (kid(pp, 'framePr')?.a.dropCap && !/none/.test(kid(pp, 'framePr').a.dropCap)) miss('drop');
        if (!l.some((s) => /^toc|table of/.test(s.name)) && kids(got('tabs'), 'tab').some((t) => /^(right|end|center|decimal)$/.test(t.a.val) || !/^(none)?$/.test(t.a.leader || '')) && [...all(c, 'r')].some((r) => kid(r, 'tab'))) miss('tab');
        if (on(pp, 'pageBreakBefore') && !flat && out.length) out.push({ id: newId(), kind: 'break', a: F.kinds.break({}) });
        // In Word it is the end of a paragraph that is put in or taken out. Here it is the paragraph that this end makes.
        const end = {};
        for (const [k, tag] of [['added', 'ins'], ['removed', 'del']]) { const m = kid(ends, tag); if (m) end[k] = suggestion(m); }
        const line = all(c, 'rect').next().value;
        if (bare && !flat && !a.list && !after.length && ((border && !kid(border, 'left') && (visible(kid(border, 'bottom')) || visible(kid(border, 'top')))) || (line && /^(t|true|1)$/.test(line.a.hr || '')))) {
          marked.set(out.length, end);
          out.push(F.mark('rule', {}));
          continue;
        }
        parts.forEach((runs, i) => {
          if (i && !flat) out.push({ id: newId(), kind: 'break', a: F.kinds.break(breaks[i] || {}) });
          if (!runs.length && parts.length > 1) return;
          const b = para(!i && placed.get(c) || newId(), shape(i ? { ...a, list: undefined } : a), runs);
          if (a.list === 'number' && !i) wants.set(b.id, counts.get(n.key)[ilvl]);
          out.push(b);
        });
        if (out[out.length - 1]?.kind === 'p') marked.set(out.length - 1, end);
        for (const box of after) out.push(...await blocksOf(box, where, true));
        const sect = kid(pp, 'sectPr');
        if (sect && !flat && val(sects[sects.findIndex((s) => s.x === sect) + 1]?.x, 'type') !== 'continuous') out.push({ id: newId(), kind: 'break', a: F.kinds.break({}) });
      }
      const got = new Map();
      for (const k of ['added', 'removed']) for (let i = 0; i < out.length; i++) {
        if (!marked.get(i)?.[k]) continue;
        let j = i;
        while (marked.get(j + 1)?.[k]) j++;
        const next = j + 1 < out.length && lineOrText(out[j + 1]), text = out.findIndex((b, n) => n >= i && n <= j && !wholly(b, k));
        for (let n = i; n <= j; n++) { const to = n + (next && text >= 0 && n >= text ? 1 : 0); got.set(to, { ...got.get(to), [k]: marked.get(n)[k] }); }
        i = j;
      }
      for (const [i, a] of got) out[i] = out[i].kind === 'p' ? para(out[i].id, shape({ ...out[i].a, ...a }), out[i].runs) : F.mark('rule', a, out[i].id);
      return out;
    }
    const fillOf = (p) => { const f = kid(p, 'shd')?.a.fill; return f && /^[0-9a-f]{6}$/i.test(f) && !/^ffffff$/i.test(f) ? '#' + f.toLowerCase() : undefined; };
    async function tableOf(x, where) {
      const rows = [], looks = [], marks = [], ids = [], cols = [];
      let wide = 0, across = 0, down = 0;
      const colId = (i) => (cols[i] ??= newId());
      const deep = (e, n) => e.k.flatMap((c) => (c.n === n ? [c] : /^(sdt|sdtContent|customXml|ins)$/.test(c.n) ? deep(c, n) : [])), every = deep(x, 'tr'), all2 = every.slice(0, 5000);
      for (let i = 5000; i < every.length; i++) miss('rows');
      const tp = kid(x, 'tblPr'), chained = chain(val(tp, 'tblStyle')), ours = chained.some((s) => s.name === 'allodial table'), tl = kid(tp, 'tblLook')?.a || {}, bit = (n, k) => (tl[n] !== undefined ? /^(1|true)$/.test(tl[n]) : !!(parseInt(tl.val || '0', 16) & k));
      const part = (type) => { for (let i = chained.length - 1; i >= 0; i--) { const p = chained[i].parts?.find((q) => q.a.type === type); if (p) return p; } return null; };
      const top = bit('firstRow', 0x20) ? part('firstRow') : null, bands = !bit('noHBand', 0x200) && (part('band1Horz') || part('band2Horz')), headed = !!all2.length && !!(on(kid(all2[0], 'trPr'), 'tblHeader') || top);
      const topFill = !ours && top ? fillOf(kid(top, 'tcPr')) : undefined, grey = (f) => f === HEAD_GREY;
      const above = []; // the larger cell that each column is in, from the rows so far
      for (const [r, row] of all2.entries()) {
        const rp = kid(row, 'trPr'), rid = newId(), cells = [], look = {}, skip = Math.min(60, +(val(rp, 'gridBefore') || 0));
        for (let i = 0; i < skip; i++) { colId(i); cells.push([F.empty()]); above[i] = null; }
        marks.push({});
        for (const [tag, k] of [['ins', 'added'], ['del', 'removed']]) { const m = kid(rp, tag); if (m) marks[r][k] = suggestion(m, 'row'); }
        for (const c of deep(row, 'tc')) {
          if (cells.length >= 200) break;
          if (/^(tb|bt)/i.test(val(kid(c, 'tcPr'), 'textDirection') || '')) miss('turned');
          const cp = kid(c, 'tcPr'), v = kid(cp, 'vMerge'), at = cells.length, n = Math.max(1, Math.min(60, 200 - at, +(val(cp, 'gridSpan') || 1))), goesOn = v && v.a.val !== 'restart' && above[at];
          const b = v && v.a.val !== 'restart' ? [] : await blocksOf(c, where, true, r === 0 && !ours ? kid(top, 'rPr') : null), edge = kid(cp, 'tcBorders');
          if (edge) { if (['left', 'right', 'start', 'end'].some((k) => visible(kid(edge, k)))) across++; if (['top', 'bottom'].some((k) => visible(kid(edge, k)))) down++; }
          const fill = fillOf(cp) ?? (r === 0 ? topFill : undefined), stand = { center: 'middle', bottom: 'bottom' }[val(cp, 'vAlign')], owner = goesOn || [rid, colId(at)];
          for (let i = 0; i < n; i++) {
            const id = colId(at + i), own = !i && !goesOn;
            cells.push(own && b.length ? b.filter((q) => q.kind === 'p') : [F.empty()]);
            const a = F.cell({ fill: headed && r === 0 && grey(fill) ? undefined : fill, across: own ? stand : undefined, of: own ? undefined : owner });
            if (a !== F.BARE) look[id] = a;
            above[at + i] = v ? owner : null;
          }
        }
        wide = Math.max(wide, cells.length);
        rows.push(cells); looks.push(look); ids.push(rid);
      }
      if (!wide) return null;
      const w = kids(kid(x, 'tblGrid'), 'gridCol').map((g) => Math.max(1, Math.round(px(+g.a.w || 0)))), borders = [tp, ...chained.map((s) => s.t).reverse()].map((q) => kid(q, 'tblBorders')).find(Boolean);
      const has = (...l) => l.some((k) => visible(kid(borders, k))), v = across || has('insideV'), h = down || has('insideH', 'top', 'bottom') || has('insideH');
      const same = (k) => marks[0]?.[k] && marks.every((m) => m[k] === marks[0][k]) ? marks[0][k] : undefined, all3 = { added: same('added'), removed: same('removed') };
      // In the first row everything is bold by itself.
      if (headed) rows[0] = rows[0].map((l) => (l.every((q) => q.runs.every((k) => k.a.b || !k.t.trim() || k.o)) ? l.map((q) => para(q.id, q.a, join(q.runs.map((k) => run(k.t, look({ ...k.a, b: undefined }), k.o))))) : l));
      return { id: newId(), kind: 'table', a: F.table({ head: headed ? 1 : undefined, lines: bands ? 'bands' : v ? undefined : h ? 'rows' : 'none', ...all3 }), cols: Array.from({ length: wide }, (_, i) => ({ id: colId(i), w: w.length === wide ? w[i] : 100, a: F.col({}) })),
        rows: rows.map((r, n) => ({ id: ids[n], a: F.row({ added: all3.added ? undefined : marks[n]?.added, removed: all3.removed ? undefined : marks[n]?.removed }), looks: looks[n], cells: Array.from({ length: wide }, (_, i) => r[i] || [F.empty()]) })) };
    }

    // A document can have parts with pages of their own. This format has one kind of page, so the part with the most in it decides.
    const sects = [{ x: null, n: 0 }];
    (function go(x) { for (const c of x.k) { if (!c.n) continue; const s = c.n === 'p' ? kid(kid(c, 'pPr'), 'sectPr') : c.n === 'sectPr' && x === body ? c : null; if (c.n === 'p') sects[sects.length - 1].n += 60 + wordsIn(c).length; else if (c.n !== 'sectPr') go(c); if (s) { sects[sects.length - 1].x = s; if (c.n === 'p') sects.push({ x: null, n: 0 }); } } })(body);
    if (sects.length > 1 && !sects[sects.length - 1].x) sects.pop();
    const most = sects.reduce((b, s, i) => (s.n >= sects[b].n ? i : b), 0);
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
    const sect = sects[most].x, size = kid(sect, 'pgSz')?.a, mar = kid(sect, 'pgMar')?.a, mm = (t, or) => (t === undefined ? or : Math.round(Math.min(120, Math.max(0, Math.abs(+t) / 56.6929)) * 10) / 10);
    if (size) { const w = Math.min(+size.w, +size.h), wide = +size.w > +size.h; doc.page = { size: Math.abs(w - 12240) < Math.abs(w - 11906) ? 'letter' : 'a4', ...(wide ? { wide: 1 } : {}), margins: [mm(mar?.top, 25), mm(mar?.right, 25), mm(mar?.bottom, 25), mm(mar?.left, 25)] }; }
    const SLOT = /^\s*(PAGE|NUMPAGES|SECTIONPAGES|TITLE|DATE|TIME)\b/i, SLOTS = { PAGE: '{page}', NUMPAGES: '{pages}', SECTIONPAGES: '{pages}', TITLE: '{title}', DATE: '{date}', TIME: '{date}' };
    const slotted = new Map();
    /** The header or footer of a part. One that says nothing about it has that of the part before it. */
    async function slots(kind, i = most, type = 'default') {
      let r;
      for (let k = i; k >= 0 && !r; k--) r = kids(sects[k].x, kind + 'Reference').find((x) => (x.a.type || 'default') === type);
      const rel = r && mainRels.get(r.a.id), path = rel && from(main, rel.to);
      if (!path) return ['', '', ''];
      if (!slotted.has(path)) slotted.set(path, await slotsIn(await xml(path), kind));
      return slotted.get(path);
    }
    async function slotsIn(x, kind) {
      if (!x) return ['', '', ''];
      for (const d of [...all(x, 'drawing'), ...all(x, 'pict')]) {
        if (all(d, 'textpath').next().value || /watermark/i.test(all(d, 'docPr').next().value?.a.name || all(d, 'shape').next().value?.a.id || '')) miss('watermark');
        else if ([...all(d, 'txbxContent')].some((b) => wordsIn(b).trim())) miss('box' + kind);
        else if (all(d, 'blip').next().value || all(d, 'imagedata').next().value) miss('logo' + kind);
      }
      const lines = [];
      for (const p of all(x, 'p')) {
        let s = '', say = null;
        const go = (e) => { for (const c of e.k) { if (!c.n) continue; if (c.n === 'fldChar') { if (c.a.fldCharType === 'begin') say = ''; else if (say !== null) { const f = SLOT.exec(say); if (f) { s += SLOTS[f[1].toUpperCase()]; go.skip = c.a.fldCharType !== 'end'; } say = null; if (c.a.fldCharType === 'end') go.skip = false; } else if (c.a.fldCharType === 'end') go.skip = false; } else if (c.n === 'instrText') { if (say !== null) say += wordsIn(c); } else if (c.n === 'fldSimple') { const f = SLOT.exec(c.a.instr || ''); if (f) s += SLOTS[f[1].toUpperCase()]; else go(c); } else if (/^(pPr|rPr|drawing|pict)$/.test(c.n)) continue; else if (c.n === 't') s += go.skip ? '' : wordsIn(c); else if (c.n === 'tab' || c.n === 'ptab') s += go.skip ? '' : '\t'; else go(c); } };
        go.skip = false; go(p);
        if (!s.trim()) continue;
        const jc = val(kid(p, 'pPr'), 'jc');
        lines.push(s.includes('\t') ? s.split('\t') : jc === 'center' ? ['', s] : /right|end/.test(jc || '') ? ['', '', s] : [s]);
      }
      return F.three([0, 1, 2].map((i) => lines.map((l) => (i === 2 ? l.slice(2).join(' ') : l[i] || '').trim()).filter(Boolean).join(' ')));
    }
    const columns = +(kid(sect, 'cols')?.a.num || 1);
    if (columns > 1) doc.page = { ...(doc.page || F.PAGE), columns: Math.min(3, columns) };
    // How the styles look in this file, as far as it isn't how they look here by themselves.
    for (const s of styles.values()) { const n = s.type === 'paragraph' && NAMES.find(([re]) => re.test(s.name))?.[1]; if (n && !worn.has(n)) worn.set(n, chain(s.id)); }
    const styled = {};
    for (const [n, l] of worn) {
      const x = resolve(l), usualLook = styleIs(styled, n), o = {}, near = (p, q, by) => Math.abs((p || 0) - (q || 0)) <= by, color = x.r.color === BLACK ? undefined : x.r.color;
      if (!near(x.r.size, usualLook.size, 0.26)) o.size = x.r.size;
      const font = x.r.code ? 'mono' : x.r.font; if (font !== usualLook.font) o.font = font || 'sans';
      if (color !== usualLook.color) o.color = color || BLACK;
      for (const k of ['b', 'i', 'u']) if (!!x.r[k] !== !!usualLook[k]) o[k] = x.r[k] ? 1 : 0;
      if (x.align && x.align !== 'left') o.align = x.align;
      if (!near(x.line * WORD_LINE, usualLook.line, 0.06)) o.line = Math.round(x.line * WORD_LINE * 20) / 20;
      for (const k of ['above', 'below']) if (!near(x[k], usualLook[k], 0.9)) o[k] = Math.min(120, Math.round(x[k]));
      styled[n] = o;
    }
    doc.styles = F.readStyles(styled);
    doc.header = await slots('header'); doc.footer = await slots('footer');
    // The first page: without header and footer, or with ones of its own, which this format doesn't have.
    const says = (...l) => l.flat().join('').trim(), same = says(doc.header, doc.footer);
    if (on(sects[0].x, 'titlePg')) { doc.first = 1; if (says(await slots('header', 0, 'first'), await slots('footer', 0, 'first'))) miss('firstpage'); }
    else if (most && same && !says(await slots('header', 0), await slots('footer', 0))) doc.first = 1;
    for (let i = 0; i < sects.length; i++) { const t = says(await slots('header', i), await slots('footer', i)); if (t && t !== same) { miss('parts'); break; } }
    if (on(kid((await loaded('settings'))?.x, 'settings'), 'evenAndOddHeaders')) { const t = says(await slots('header', most, 'even'), await slots('footer', most, 'even')); if (t !== same) miss('evenpage'); }
    // The pages of the other parts, and what a page has here that Docs doesn't.
    const flatOf = (s) => { const z = kid(s, 'pgSz')?.a; return z ? +z.w > +z.h : !!doc.page?.wide; }, colsOf = (s) => +(kid(s, 'cols')?.a.num || 1);
    if (size && [[210, 297], [215.9, 279.4]].every(([w, h]) => Math.abs(Math.min(+size.w, +size.h) / 56.6929 - w) > 4 || Math.abs(Math.max(+size.w, +size.h) / 56.6929 - h) > 4)) miss('size');
    for (const { x } of sects) {
      if (!x) continue;
      if (flatOf(x) !== flatOf(sect)) miss(flatOf(x) ? 'across' : 'upright');
      if (colsOf(x) !== columns || columns > 3) miss('columns');
      const p = kid(x, 'pgNumType')?.a; if (p && /\{page\}/.test(same) && (!/^[01]$/.test(p.start ?? '1') || (x !== sects[0].x && p.start !== undefined) || !/^decimal$/.test(p.fmt || 'decimal'))) miss('numbering');
      if (['top', 'bottom', 'left', 'right'].some((k) => visible(kid(kid(x, 'pgBorders'), k)))) miss('frame');
      if (kid(x, 'lnNumType')) miss('lines');
    }
    if ([...files.keys()].some((f) => /vbaProject\.bin$/i.test(f))) miss('macro');
    while (blocks.length && blocks[blocks.length - 1].kind === 'break') blocks.pop();
    if (left) {
      const all = Object.keys(LEFT).filter((k) => gone.has(k)).map((k) => LEFT[k](...gone.get(k)));
      // Typefaces that somebody chose. The most used one comes first.
      const own = [...faces].filter(([f]) => !COMMON.test(f)).sort((a, b) => b[1] - a[1]).map(([f]) => F.clean(f).slice(0, 60)), like = (f) => (MONO.test(f) ? 'as another like a typewriter' : SERIF.test(f) ? 'as another with serifs' : 'as Inter');
      if (own.length) all.push(own.length === 1 ? `the typeface ${own[0]}, shown ${like(own[0])}` : own.length < 4 ? `the typefaces ${own.slice(0, -1).join(', ')} and ${own[own.length - 1]}, shown as others` : `${own.length} typefaces, ${own[0]} first of all, shown as others`);
      left.push(...(all.length > 12 ? [...all.slice(0, 11), `${all.length - 11} smaller things`] : all));
    }
    return F.read(F.write({ ...doc, blocks: F.whole(blocks) }));
  }

  // ---- writing --------------------------------------------------------------------------------------------------------------------

  const esc = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const W14 = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" mc:Ignorable="w14 w15"';
  const WP = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"', GAP = 7.4; // between two columns, in millimetres
  const TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const twips = (mm) => Math.round(mm * 56.6929), STYLE_ID = { title: 'Title', subtitle: 'Subtitle', h1: 'Heading1', h2: 'Heading2', h3: 'Heading3', h4: 'Heading4', quote: 'Quote', code: 'Code', caption: 'Caption' };
  const STEP = 420; // how far a level of a list is moved in, 28 px

  const FONTS = { sans: 'Inter', serif: 'Georgia', mono: 'Courier New' }, face = (f) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`;
  const JCS = { left: 'left', center: 'center', right: 'right', justify: 'both' };
  /** How letters look, in the order that Word wants. Nothing is written about what isn't there. */
  const lettersXml = (a, code) => (code ? face('Consolas') : a.font ? face(FONTS[a.font]) : '') + (a.b === undefined ? '' : a.b ? '<w:b/>' : '<w:b w:val="0"/>') + (a.i === undefined ? '' : a.i ? '<w:i/>' : '<w:i w:val="0"/>') + (a.s ? '<w:strike/>' : '')
    + (a.color ? `<w:color w:val="${a.color.slice(1).toUpperCase()}"/>` : '') + (a.size ? `<w:sz w:val="${Math.round(a.size * 2)}"/><w:szCs w:val="${Math.round(a.size * 2)}"/>` : '') + (a.u ? '<w:u w:val="single"/>' : a.u === 0 ? '<w:u w:val="none"/>' : '')
    + (a.mark || code ? `<w:shd w:val="clear" w:color="auto" w:fill="${(a.mark || '#f0f0f0').slice(1).toUpperCase()}"/>` : '') + (a.up ? `<w:vertAlign w:val="${a.up === 'sub' ? 'subscript' : 'superscript'}"/>` : '');

  function stylesXml(changed, inner) {
    const is = (n) => styleIs(changed, n), sp = (a) => `<w:spacing w:before="${Math.round(a.above * 20)}" w:after="${Math.round(a.below * 20)}" w:line="${Math.round(a.line * 200)}" w:lineRule="auto"/>`, normal = is('normal');
    const one = (id, name, n, { front = '', after = '', next = 'Normal' } = {}) => { const a = is(n), { font } = a, jc = a.align || (normal.align ? 'left' : ''); return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="${next}"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr>${front}${sp(a)}${after}${jc ? `<w:jc w:val="${JCS[jc]}"/>` : ''}${/^h/.test(n) ? `<w:outlineLvl w:val="${n[1] - 1}"/>` : ''}</w:pPr><w:rPr>${lettersXml({ ...a, font: n === 'code' && font === 'mono' ? undefined : font, u: a.u || undefined }, false).replace(/^/, n === 'code' && font === 'mono' ? face('Consolas') : '')}</w:rPr></w:style>`; };
    const head = (n) => one('Heading' + n, 'heading ' + n, 'h' + n, { front: '<w:keepNext/><w:keepLines/>' }), small = (id, name, p, r2, next = id) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="${next}"/><w:uiPriority w:val="39"/><w:pPr>${p}</w:pPr><w:rPr>${r2}</w:rPr></w:style>`;
    const line = (n, c = 'D0D0D0', z = 4) => `<w:${n} w:val="single" w:sz="${z}" w:space="0" w:color="${c}"/>`;
    return `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${face(FONTS[normal.font || 'sans'])}<w:sz w:val="${normal.size * 2}"/><w:szCs w:val="${normal.size * 2}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${sp(normal)}</w:pPr></w:pPrDefault></w:docDefaults>`
      + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>${normal.align ? `<w:pPr><w:jc w:val="${JCS[normal.align]}"/></w:pPr>` : ''}<w:rPr>${lettersXml({ b: normal.b || undefined, i: normal.i || undefined, u: normal.u || undefined, color: normal.color })}</w:rPr></w:style><w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>`
      + one('Title', 'Title', 'title') + one('Subtitle', 'Subtitle', 'subtitle') + head(1) + head(2) + head(3) + head(4)
      + one('Quote', 'Quote', 'quote', { front: '<w:pBdr><w:left w:val="single" w:sz="12" w:space="12" w:color="D9D9D9"/></w:pBdr>', after: '<w:ind w:left="270"/>', next: 'Quote' }) + one('Code', 'Code', 'code', { front: '<w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/>', after: '<w:ind w:left="180" w:right="180"/>', next: 'Code' }) + one('Caption', 'caption', 'caption')
      + small('FootnoteText', 'footnote text', '<w:spacing w:before="0" w:after="40" w:line="270" w:lineRule="auto"/>', '<w:sz w:val="18"/>') + small('Header', 'header', '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>', '<w:color w:val="737373"/><w:sz w:val="18"/>')
      + [1, 2, 3, 4].map((n) => small('TOC' + n, 'toc ' + n, `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${inner}"/></w:tabs><w:spacing w:before="0" w:after="60"/>${n > 1 ? `<w:ind w:left="${(n - 1) * 240}"/>` : ''}`, '', 'Normal')).join('')
      + `<w:style w:type="table" w:styleId="AllodialTable"><w:name w:val="Allodial table"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:tblPr><w:tblStyleRowBandSize w:val="1"/></w:tblPr><w:tblStylePr w:type="firstRow"><w:rPr><w:b/></w:rPr><w:tcPr><w:tcBorders>${line('bottom', 'A0A0A0', 8)}</w:tcBorders><w:shd w:val="clear" w:color="auto" w:fill="${HEAD_GREY.slice(1).toUpperCase()}"/></w:tcPr></w:tblStylePr><w:tblStylePr w:type="band1Horz"><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/></w:tcPr></w:tblStylePr></w:style>`
      + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="11604F"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style></w:styles>';
  }

  /** `page` tells the number of the page that a heading is on, if somebody knows it. */
  async function write(doc, title = '', { page: pageFor } = {}) {
    const rels = [], files = [], enc = (name, s) => files.push({ name, data: s, modified: new Date(1980, 0, 1) }), links = new Map(), pics = new Map(), types = new Set();
    const rel = (type, to, out) => { rels.push(`<Relationship Id="rId${rels.length + 1}" Type="${type.includes(':') ? type : TYPE + type}" Target="${esc(to)}"${out ? ' TargetMode="External"' : ''}/>`); return 'rId' + rels.length; };
    let part = rel; // footnotes and headers have a list of links of their own
    const noteNo = new Map(E.noteOrder(doc).filter((n) => doc.notes.has(n)).map((n, i) => [n, i + 1])), comNo = new Map([...doc.comments.keys()].map((c, i) => [c, i])), g = pageOf(doc.page);
    let shapes = 0, changes = 1000;
    const iso = (t) => new Date(t || 0).toISOString().replace(/\.\d+Z/, 'Z');
    const by = (id) => { const q = doc.suggestions.get(id); return `w:id="${changes++}" w:author="${esc(q?.by || 'Someone')}" w:date="${iso(q?.at)}"`; };
    // Everything that something points to gets a name, and so does every heading that a table of contents lists.
    const names = new Map(), called = (id) => { if (!names.has(id)) names.set(id, `_Ref${100000 + names.size}`); return names.get(id); }, tocs = new Map(doc.blocks.filter((b) => b.kind === 'toc').map((b) => [b.id, E.tocOf(doc, b)]));
    for (const l of tocs.values()) for (const x of l) called(x.id);
    for (const l of F.stories(doc)) for (const b of l) for (const q of b.kind === 'p' ? [b] : b.kind === 'table' ? b.rows.flatMap((r) => r.cells.flat()) : []) for (const r of q.runs) if (r.a.link?.[0] === '#') called(r.a.link.slice(1));
    const place = (b) => (names.has(b.id) ? `<w:bookmarkStart w:id="${changes}" w:name="${names.get(b.id)}"/><w:bookmarkEnd w:id="${changes++}"/>` : '');
    const lettersOf = (a) => (a.link ? '<w:rStyle w:val="Hyperlink"/>' : '') + lettersXml(a, a.code);
    const runXml = (r, inside = '') => {
      const { a } = r, change = a.changed ? `<w:rPrChange ${by(a.changed)}><w:rPr>${lettersOf(a.was || {})}</w:rPr></w:rPrChange>` : '', rtl = !r.o && /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(r.t) ? '<w:rtl/>' : '', p = lettersOf(a) + rtl + change;
      const pr = p ? `<w:rPr>${p}</w:rPr>` : '';
      if (inside) return `<w:r>${pr}${inside}</w:r>`;
      const t = a.removed ? 'delText' : 't';
      return `<w:r>${pr}${r.t.split(/([\t\n])/).filter(Boolean).map((s) => (s === '\t' ? '<w:tab/>' : s === '\n' ? '<w:br/>' : `<w:${t} xml:space="preserve">${esc(s)}</w:${t}>`)).join('')}</w:r>`;
    };
    const object = (r, alone) => {
      const { o } = r;
      if (o.eq !== undefined) { const m = D.math.omml(o.eq, lettersXml({ color: r.a.color, size: r.a.size })); return alone ? `<m:oMathPara><m:oMathParaPr><m:jc m:val="${{ center: 'center', right: 'right' }[alone.align] || 'left'}"/></m:oMathParaPr>${m}</m:oMathPara>` : m; }
      if (!o.note && !o.pic) return '';
      if (o.note) return noteNo.has(o.note) ? `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${noteNo.get(o.note)}"/></w:r>` : '';
      const p = doc.pics.get(o.pic);
      if (!p) return '';
      const key = o.pic + (part === rel ? '' : ' note');
      if (!pics.has(key)) { const file = `media/${o.pic}.${p.ends || p.type.split('/')[1].replace('jpeg', 'jpg')}`; if (!files.some((f) => f.name === 'word/' + file)) files.push({ name: 'word/' + file, data: p.bytes, modified: new Date(1980, 0, 1) }); types.add(p.type); pics.set(key, part('image', file)); }
      const w = Math.round(o.w * 9525), h = Math.round(o.h * 9525), id = ++shapes;
      const cut = o.crop ? `<a:srcRect ${['t', 'r', 'b', 'l'].map((k, i) => (o.crop[i] ? `${k}="${Math.round(o.crop[i] * 100000)}"` : '')).filter(Boolean).join(' ')}/>` : '';
      const inside = `<wp:docPr id="${id}" name="Picture ${id}" descr="${esc(o.alt || '')}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${pics.get(key)}"/>${cut}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
      return `<w:r><w:drawing>${o.side ? `<wp:anchor distT="0" distB="76200" distL="152400" distR="152400" simplePos="0" relativeHeight="${251658240 + id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:align>${o.side}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${w}" cy="${h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapSquare wrapText="bothSides"/>${inside}</wp:anchor>` : `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/>${inside}</wp:inline>`}</w:drawing></w:r>`;
    };
    // A comment begins at its first letter and ends after its last, which can be paragraphs apart.
    const ends = new Map();
    let at = 0;
    for (const p of E.places(doc).all) for (const r of E.blockAt(doc, p).runs) { at++; for (const c of r.a.comments || []) if (comNo.has(c)) { if (ends.has(c)) ends.get(c)[1] = at; else ends.set(c, [at, at]); } }
    at = 0;
    const words = (runs, shape) => {
      let out = '';
      const alone = shape && runs.length === 1 && runs[0].o?.eq !== undefined && !runs[0].a.link ? shape : null;
      for (const r of runs) {
        at++;
        for (const c of r.a.comments || []) if (ends.get(c)?.[0] === at) for (const n of thread(c)) out += `<w:commentRangeStart w:id="${n}"/>`;
        let s = r.o ? object(r, alone) : runXml(r);
        if (r.a.link?.[0] === '#' && s) s = `<w:hyperlink w:anchor="${called(r.a.link.slice(1))}">${s}</w:hyperlink>`;
        else if (r.a.link && s) { const k = r.a.link + (part === rel ? '' : ' note'); if (!links.has(k)) links.set(k, part('hyperlink', r.a.link, true)); s = `<w:hyperlink r:id="${links.get(k)}">${s}</w:hyperlink>`; }
        for (const [k, tag] of [['removed', 'del'], ['added', 'ins']]) if (r.a[k] && s) s = `<w:${tag} ${by(r.a[k])}>${s}</w:${tag}>`;
        out += s;
        for (const c of r.a.comments || []) if (ends.get(c)?.[1] === at) for (const n of thread(c)) out += `<w:commentRangeEnd w:id="${n}"/><w:r><w:commentReference w:id="${n}"/></w:r>`;
      }
      return out;
    };
    // Comments. Answers are comments of their own that point to the first.
    const said = [], more = [], ids = new Map(), paraId = (n) => (0x10000000 + n).toString(16).toUpperCase();
    for (const [id, c] of doc.comments) if (ends.has(id)) { const l = []; for (const x of [c, ...c.replies]) { const n = said.length; l.push(n); const ps = x.text.split('\n'); said.push(`<w:comment w:id="${n}" w:author="${esc(x.by || 'Someone')}" w:date="${iso(x.at)}" w:initials="">${ps.map((t, i) => `<w:p${i === ps.length - 1 ? ` w14:paraId="${paraId(n + 1)}"` : ''}><w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`).join('')}</w:comment>`); more.push(`<w15:commentEx w15:paraId="${paraId(n + 1)}"${n > l[0] ? ` w15:paraIdParent="${paraId(l[0] + 1)}"` : ''} w15:done="${c.done ? 1 : 0}"/>`); } ids.set(id, l); }
    const thread = (c) => ids.get(c) || [];

    // Every list gets a number of its own, so that it starts from the beginning. `now` has the one in use for each level.
    const lists = [], now = [];
    const listOf = (a, l) => {
      now.length = Math.min(now.length, l + (a.list === 'number' ? 1 : 0));
      if (a.list !== 'number') return a.list === 'check' ? (a.done ? 4 : 3) : 1;
      if (a.start || !now[l]) { lists.push({ [l]: a.start || 1 }); now[l] = lists.length + 4; }
      return now[l];
    };
    const normal = styleIs(doc.styles, 'normal'), loose = normal.line !== 1.5 || normal.above || normal.align; // lists don't follow the text in these
    let below = null; // a paragraph right after a table gets some room above it
    const inShape = (b, a, extra, list) => {
      const l = a.level || 0, p = [], back = HEBREW.test(F.factsOf(b).text), items = a.list && !a.style;
      if (a.style) p.push(`<w:pStyle w:val="${STYLE_ID[a.style]}"/>`);
      p.push(extra);
      if (list) p.push(`<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${list}"/></w:numPr>`);
      if (back) p.push('<w:bidi/>');
      const line = a.line || (items && loose ? 1.5 : 0), low = below === b && !/^h|title/.test(a.style || '');
      if (line || a.list || low) p.push(`<w:spacing${low ? ' w:before="180"' : items && loose ? ' w:before="0"' : ''}${a.list ? ' w:after="45"' : ''}${line ? ` w:line="${Math.round(line * 200)}" w:lineRule="auto"` : ''}/>`);
      if (!a.list && l) p.push(`<w:ind w:left="${l * STEP + (a.style === 'quote' ? 270 : 0)}"/>`);
      const { align } = a;
      if (!align && items && normal.align) p.push('<w:jc w:val="left"/>');
      if (align) p.push(`<w:jc w:val="${back && align === 'left' ? 'right' : back && align === 'right' ? 'left' : JCS[align]}"/>`);
      return p.join('');
    };
    /** `ends` has what a suggestion does to the end of this paragraph. */
    const props = (b, extra = '', ends = '') => {
      const { a } = b, list = a.list && listOf(a, a.level || 0);
      if (!a.list && (F.factsOf(b).text || !a.level)) now.length = 0;
      const was = a.was || {}, s = inShape(b, a, extra, list) + ends + (a.changed ? `<w:pPrChange ${by(a.changed)}><w:pPr>${inShape(b, was, '', was.list && (was.list === 'number' ? now[was.level || 0] || 2 : was.list === 'check' ? (was.done ? 4 : 3) : 1))}</w:pPr></w:pPrChange>` : '');
      return s ? `<w:pPr>${s}</w:pPr>` : '';
    };
    /** What is done to the end of each paragraph of a list, so that taking it back in Word gives what it gives here. */
    function endsOf(list) {
      const out = new Map(), tags = { added: 'ins', removed: 'del' };
      for (const k of ['added', 'removed']) for (let i = 0; i < list.length; i++) {
        if (!lineOrText(list[i]) || !list[i].a[k]) continue;
        let j = i;
        while (j + 1 < list.length && lineOrText(list[j + 1]) && list[j + 1].a[k]) j++;
        const before = i > 0 && lineOrText(list[i - 1]), after = j + 1 < list.length && lineOrText(list[j + 1]);
        let own = j + 1; // from here on nothing else is in them, so they can go with their own ends
        while (after && own > i && wholly(list[own - 1], k)) own--;
        for (let n = i; n <= j; n++) { const to = n - (before && n < own ? 1 : 0); out.set(to, (out.get(to) || '') + `<w:${tags[k]} ${by(list[n].a[k])}/>`); }
        i = j;
      }
      return (i) => (out.has(i) ? `<w:rPr>${out.get(i)}</w:rPr>` : '');
    }
    /** The last paragraph of a cell has no space below it. */
    const tight = (s) => { if (!s) return '<w:pPr><w:spacing w:after="0"/></w:pPr>'; const [, mine, rest] = /^([^]*?)(<w:pPrChange [^]*)?$/.exec(s), t = mine.includes('w:after="45"') ? mine.replace('w:after="45"', 'w:after="0"') : mine.includes('<w:spacing') ? mine.replace('<w:spacing', '<w:spacing w:after="0"') : /<w:(ind|jc) |<w:rPr>/.test(mine) ? mine.replace(/<w:(ind|jc) |<w:rPr>/, '<w:spacing w:after="0"/>$&') : mine.includes('</w:pPr>') ? mine.replace('</w:pPr>', '<w:spacing w:after="0"/></w:pPr>') : mine + '<w:spacing w:after="0"/>'; return t + (rest || ''); };
    const broke = (a) => { const r = '<w:r><w:br w:type="page"/></w:r>', k = a?.added ? 'added' : a?.removed ? 'removed' : ''; return `<w:p>${k ? `<w:${k === 'added' ? 'ins' : 'del'} ${by(a[k])}>${r}</w:${k === 'added' ? 'ins' : 'del'}>` : r}</w:p>`; };
    const field = (say, shown, dirty) => `<w:r><w:fldChar w:fldCharType="begin"${dirty ? ' w:dirty="true"' : ''}/></w:r><w:r><w:instrText xml:space="preserve"> ${say} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${shown}`, closed = '<w:r><w:fldChar w:fldCharType="end"/></w:r>', said2 = (t) => `<w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
    function contents(b) {
      const k = b.a.added ? 'ins' : b.a.removed ? 'del' : '', own = (x) => (!k ? x : `<w:${k} ${by(b.a.added || b.a.removed)}>${k === 'ins' ? x : x.replace(/<(\/?)w:t\b/g, '<$1w:delText').replace(/<(\/?)w:instrText\b/g, '<$1w:delInstrText')}</w:${k}>`), end = k ? `<w:rPr><w:${k} ${by(b.a.added || b.a.removed)}/></w:rPr>` : '';
      const l = tocs.get(b.id), low = Math.min(...l.map((x) => x.level)), begin = own(field(`TOC \\o "1-${b.a.levels || 3}" \\h \\z \\u`, '', !pageFor));
      if (!l.length) return `<w:p>${end ? `<w:pPr>${end}</w:pPr>` : ''}${begin}${own(closed)}</w:p>`;
      return l.map((x, i) => { const n = pageFor?.(x.id), at = names.get(x.id); return `<w:p><w:pPr><w:pStyle w:val="TOC${Math.min(4, x.level - low + 1)}"/>${end}</w:pPr>${i ? '' : begin}<w:hyperlink w:anchor="${at}" w:history="1">${own(`${said2(x.text)}<w:r><w:tab/></w:r>${field(`PAGEREF ${at} \\h`, n ? said2(String(n)) : '') + closed}`)}</w:hyperlink>${i === l.length - 1 ? own(closed) : ''}</w:p>`; }).join('');
    }
    function tableXml(b) {
      const all = b.cols.reduce((n, c) => n + c.w, 0), room = Math.round((g.inner - (g.cols - 1) * GAP) / g.cols * 56.6929), w = b.cols.map((c) => Math.round(c.w / all * room)), line = (n, on) => `<w:${n} w:val="${on ? 'single' : 'nil'}"${on ? ' w:sz="4" w:space="0" w:color="D0D0D0"' : ''}/>`;
      const { head, lines } = b.a, regions = E.regionsOf(b), h = !lines || lines === 'rows', edges = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((n) => line(n, /left|right|V/.test(n) ? !lines : h)).join('');
      const cellXml = (r, i) => {
        const at = regions?.at[r][i], row = b.rows[r];
        let across = 1, merge = '', c = row.cells[i], [y, x] = [r, i];
        if (at) { across = at.across; if (at.down > 1) merge = '<w:vMerge w:val="restart"/>'; } else if (at === 0) {
          while (x > 0 && regions.at[y][x] === 0 && !(regions.at[y][x] === 0 && ownerOf(y, x)[1] === x)) x--;
          const [oy, ox] = ownerOf(r, i);
          if (ox !== i || oy === r) return '';
          across = regions.at[oy][ox].across; merge = '<w:vMerge/>'; c = [F.empty()]; y = oy; x = ox;
        }
        const a = b.rows[y].looks?.[b.cols[x].id] || F.BARE, own = row.looks?.[b.cols[i].id] || F.BARE, fill = a.fill || own.fill;
        now.length = 0;
        const ends = endsOf(c);
        return `<w:tc><w:tcPr><w:tcW w:w="${w.slice(i, i + across).reduce((p, q) => p + q, 0)}" w:type="dxa"/>${across > 1 ? `<w:gridSpan w:val="${across}"/>` : ''}${merge}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill.slice(1).toUpperCase()}"/>` : ''}${a.across ? `<w:vAlign w:val="${a.across === 'middle' ? 'center' : 'bottom'}"/>` : ''}</w:tcPr>${c.map((q, k) => { const s = props(q, '', ends(k)); return `<w:p>${k === c.length - 1 ? tight(s) : s}${place(q)}${words(q.runs, q.a)}</w:p>`; }).join('')}</w:tc>`;
      };
      const ownerOf = (r, c) => { for (let y = r; y >= 0; y--) for (let x = c; x >= 0; x--) { const p = regions.at[y][x]; if (p && y + p.down > r && x + p.across > c) return [y, x]; } return [r, c]; };
      return `<w:tbl><w:tblPr><w:tblStyle w:val="AllodialTable"/><w:tblW w:w="${room}" w:type="dxa"/><w:tblBorders>${edges}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="90" w:type="dxa"/><w:left w:w="150" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="150" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="${(0x400 | (head ? 0x20 : 0) | (lines === 'bands' ? 0 : 0x200)).toString(16).padStart(4, '0').toUpperCase()}" w:firstRow="${head ? 1 : 0}" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="${lines === 'bands' ? 0 : 1}" w:noVBand="1"/></w:tblPr><w:tblGrid>${w.map((n) => `<w:gridCol w:w="${n}"/>`).join('')}</w:tblGrid>`
        + b.rows.map((r, y) => { const p = [head && !y ? '<w:tblHeader/>' : '', ...[['added', 'ins'], ['removed', 'del']].map(([k, tag]) => { const id = r.a?.[k] || b.a[k]; return id ? `<w:${tag} ${by(id)}/>` : ''; })].join(''); return `<w:tr>${p ? `<w:trPr>${p}</w:trPr>` : ''}${r.cells.map((_, i) => cellXml(y, i)).join('')}</w:tr>`; }).join('') + '</w:tbl>';
    }
    let text = '', broken = null;
    const ends0 = endsOf(doc.blocks);
    for (const [i, b] of doc.blocks.entries()) {
      if (b.kind === 'other') continue;
      if (b.kind === 'break') { if (broken) text += broke(broken.a); broken = b; now.length = 0; if (b.a && (b.a.added || b.a.removed)) { text += broke(b.a); broken = null; } continue; }
      if (b.kind !== 'p') {
        if (broken) { text += broke(broken.a); broken = null; }
        now.length = 0;
        if (b.kind === 'table') text += tableXml(b); else if (b.kind === 'toc') text += contents(b);
        else text += `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D0D0D0"/></w:pBdr><w:spacing w:before="60" w:after="180" w:line="240" w:lineRule="auto"/>${ends0(i)}</w:pPr></w:p>`;
        now.length = 0;
        continue;
      }
      if (broken && !text) { text = broke(broken.a); broken = null; }
      below = !broken && doc.blocks[i - 1]?.kind === 'table' ? b : null;
      text += `<w:p>${props(b, broken ? '<w:pageBreakBefore/>' : '', ends0(i))}${place(b)}${words(b.runs, b.a)}</w:p>`;
      broken = null;
    }
    if (broken) text += broke(broken.a);

    // Headers and footers, with the numbers as fields.
    const slots = (l, tag) => { const FIELD = { '{page}': ['PAGE', '1'], '{pages}': ['NUMPAGES', '1'], '{title}': ['TITLE', title], '{date}': ['DATE', new Date().toLocaleDateString()] }, one = (s) => s.split(/(\{(?:pages?|title|date)\})/).filter(Boolean).map((t) => (FIELD[t] ? field(FIELD[t][0], said2(FIELD[t][1])) + closed : said2(t))).join(''); return `${HEAD}<w:${tag} ${W}><w:p><w:pPr><w:pStyle w:val="Header"/><w:tabs><w:tab w:val="center" w:pos="${Math.round(g.inner * 28.3465)}"/><w:tab w:val="right" w:pos="${Math.round(g.inner * 56.6929)}"/></w:tabs></w:pPr>${one(l[0])}${l[1] || l[2] ? '<w:r><w:tab/></w:r>' : ''}${one(l[1])}${l[2] ? '<w:r><w:tab/></w:r>' : ''}${one(l[2])}</w:p></w:${tag}>`; };
    const over = [];
    let refs = '';
    for (const [l, tag, name] of [[doc.header, 'hdr', 'header'], [doc.footer, 'ftr', 'footer']]) if (l.some(Boolean)) { enc(`word/${name}1.xml`, slots(l, tag)); over.push([`/word/${name}1.xml`, name]); refs += `<w:${name}Reference w:type="default" r:id="${rel(name, name + '1.xml')}"/>`; }
    const [t, r2, b2, l2] = doc.page.margins, [W0, H0] = g.mm;
    const sect = `<w:sectPr>${refs}<w:pgSz w:w="${twips(W0)}" w:h="${twips(H0)}"${doc.page.wide ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${twips(t)}" w:right="${twips(r2)}" w:bottom="${twips(b2)}" w:left="${twips(l2)}" w:header="${twips(t / 2.4)}" w:footer="${twips(b2 / 2.4)}" w:gutter="0"/>${g.cols > 1 ? `<w:cols w:num="${g.cols}" w:space="${twips(GAP)}"/>` : ''}${doc.first && refs ? '<w:titlePg/>' : ''}</w:sectPr>`;
    enc('word/document.xml', `${HEAD}<w:document ${W} ${R} ${WP}><w:body>${text}${sect}</w:body></w:document>`);
    enc('word/styles.xml', stylesXml(doc.styles, twips((g.inner - (g.cols - 1) * GAP) / g.cols))); rel('styles', 'styles.xml'); over.push(['/word/styles.xml', 'styles']);
    enc('word/settings.xml', `${HEAD}<w:settings ${W}>${noteNo.size ? '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' : ''}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`); rel('settings', 'settings.xml'); over.push(['/word/settings.xml', 'settings']);
    enc('word/fontTable.xml', `${HEAD}<w:fonts ${W}><w:font w:name="Inter"><w:altName w:val="Arial"/><w:family w:val="swiss"/><w:pitch w:val="variable"/></w:font><w:font w:name="Georgia"><w:altName w:val="Times New Roman"/><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font><w:font w:name="Consolas"><w:altName w:val="Courier New"/><w:family w:val="modern"/><w:pitch w:val="fixed"/></w:font></w:fonts>`); rel('fontTable', 'fontTable.xml'); over.push(['/word/fontTable.xml', 'fontTable']);
    const lvls = (f) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/>${f(i)}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(i + 1) * STEP}" w:hanging="${STEP - 60}"/></w:pPr>`).map((s, i) => s + (f === mark2 || f === mark3 ? '<w:rPr><w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="Segoe UI Symbol" w:cs="Segoe UI Symbol"/></w:rPr>' : '') + '</w:lvl>').join('');
    const bullet = (i) => `<w:numFmt w:val="bullet"/><w:lvlText w:val="${FORMATS[1][i % 3]}"/>`, number = (i) => `<w:numFmt w:val="${FORMATS[0][i % 3]}"/><w:lvlText w:val="%${i + 1}."/>`, mark2 = () => '<w:numFmt w:val="bullet"/><w:lvlText w:val="☐"/>', mark3 = () => '<w:numFmt w:val="bullet"/><w:lvlText w:val="☑"/>';
    enc('word/numbering.xml', `${HEAD}<w:numbering ${W}>${[bullet, number, mark2, mark3].map((f, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="hybridMultilevel"/>${lvls(f)}</w:abstractNum>`).join('')}${[1, 2, 3, 4].map((n) => `<w:num w:numId="${n}"><w:abstractNumId w:val="${n - 1}"/></w:num>`).join('')}${lists.map((s, i) => `<w:num w:numId="${i + 5}"><w:abstractNumId w:val="1"/>${Array.from({ length: 9 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${s[l] || 1}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`);
    rel('numbering', 'numbering.xml'); over.push(['/word/numbering.xml', 'numbering']);
    if (noteNo.size) {
      const own = [];
      part = (type, to, out) => { own.push(`<Relationship Id="rId${own.length + 1}" Type="${TYPE + type}" Target="${esc(to)}"${out ? ' TargetMode="External"' : ''}/>`); return 'rId' + own.length; };
      const list = [...noteNo].map(([id, n]) => `<w:footnote w:id="${n}">${doc.notes.get(id).map((p, i) => `<w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr>${i ? '' : '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>'}${words(p.runs)}</w:p>`).join('')}</w:footnote>`).join('');
      part = rel;
      enc('word/footnotes.xml', `${HEAD}<w:footnotes ${W} ${R} ${WP}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${list}</w:footnotes>`);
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
    return { mm, inner: Math.max(20, mm[0] - page.margins[1] - page.margins[3]), cols: page.columns || 1 };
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

  D.docx = { read, write, parse, styleIs };
  D.imports = { ...D.imports, docx: async (bytes, name, { left } = {}) => F.write(await read(bytes, name, left)) };
  D.exports = { ...D.exports, docx: async (bytes, name, how) => write(await safe(F.read(bytes)), name, how) };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
