// What a font in a file says about each letter: how wide it is, which text it stands for, and its shape. If the shapes aren't
// in the file, it says which font of this computer comes closest.
'use strict';

(() => {
const { Dict, Stream, Reader, Cmd, END, Name, nameOf, isName, letterOf, nameFor, ENCODING, METRICS } = Pdf;

// ---- from codes to numbers and to text ---------------------------------------------------------------------------------------------

const num = (s) => { let v = 0; for (let i = 0; i < s.length; i++) v = v * 256 + s.charCodeAt(i); return v; };
const utf16 = (s) => { let t = ''; for (let i = 0; i + 1 < s.length; i += 2) t += String.fromCharCode(s.charCodeAt(i) << 8 | s.charCodeAt(i + 1)); return s.length === 1 ? s : t; };

class CMap {
  constructor() { this.spaces = []; this.one = new Map(); this.ranges = []; this.text = new Map(); this.textRanges = []; this.vertical = false; this.base = null; }
  static read(b, doc, deep = 0) {
    const m = new CMap(), r = new Reader(b);
    let last = null, before = null, left = 500000;
    for (;;) {
      const x = r.next();
      if (x === END || --left < 0) break;
      if (x instanceof Cmd) {
        const many = (f) => { for (;;) { const a = r.next(); if (a === END || a instanceof Cmd || --left < 0) break; f(a); } };
        if (x.cmd === 'begincodespacerange') many((a) => { const z = r.next(); if (typeof a === 'string' && typeof z === 'string') m.spaces.push([a.length, num(a), num(z), a, z]); });
        else if (x.cmd === 'begincidchar') many((a) => { const c = r.next(); if (typeof a === 'string' && typeof c === 'number') m.one.set(a.length * 2 ** 32 + num(a), c); });
        else if (x.cmd === 'begincidrange') many((a) => { const z = r.next(), c = r.next(); if (typeof a === 'string' && typeof z === 'string' && typeof c === 'number') m.ranges.push([a.length, num(a), num(z), c]); });
        else if (x.cmd === 'beginbfchar') many((a) => { const t = r.next(); if (typeof a === 'string') m.text.set(num(a), typeof t === 'string' ? utf16(t) : t instanceof Name ? letterOf(t.name) || '' : ''); });
        else if (x.cmd === 'beginbfrange') many((a) => { const z = r.next(), t = r.next(); if (typeof a !== 'string' || typeof z !== 'string') return; const from = num(a); if (Array.isArray(t)) t.forEach((q, i) => typeof q === 'string' && m.text.set(from + i, utf16(q))); else if (typeof t === 'string') m.textRanges.push([from, num(z), utf16(t)]); });
        else if (x.cmd === 'usecmap' && last instanceof Name) m.base = CMap.named(last.name);
        else if (x.cmd === 'def' && isName(before, 'WMode')) m.vertical = last === 1;
        continue;
      }
      before = last; last = x;
    }
    m.ranges.sort((a, b) => a[1] - b[1]); m.textRanges.sort((a, b) => a[0] - b[0]);
    return m;
  }
  static named(name) {
    const m = new CMap();
    m.vertical = /-V$/.test(name);
    if (/^Identity/.test(name)) { m.same = true; return m; }
    // The letters of these are known to the browser. The numbers of the glyphs aren't, so it works with the letters.
    const old = /^(90|83pv|Add|Ext)|RKSJ/.test(name) ? 'shift_jis' : /^(GBK|GB|GBpc)/.test(name) && !/^UniGB/.test(name) ? 'gb18030' : /^(B5|HK|ETen|ETHK)/.test(name) ? 'big5' : /^(KSC|KSCms|KSCpc)/.test(name) ? 'euc-kr' : /^EUC-/.test(name) ? 'euc-jp' : null;
    if (old) m.old = new TextDecoder(old); else if (/^Uni.*UTF8/.test(name)) m.uni = 8; else if (/^Uni.*UTF32/.test(name)) m.uni = 32; else if (/^Uni/.test(name)) m.uni = 16; else { m.same = true; m.strange = true; }
    m.kind = old;
    return m;
  }
  /** Takes the next code out of a string: [how many bytes, code]. */
  next(s, i) {
    if (this.same) return [Math.min(2, s.length - i), num(s.substr(i, 2))];
    const c = s.charCodeAt(i);
    if (this.uni === 16) return c >= 0xd8 && c < 0xdc ? [4, num(s.substr(i, 4))] : [2, num(s.substr(i, 2))];
    if (this.uni === 8) { const n = c < 128 ? 1 : c < 224 ? 2 : c < 240 ? 3 : 4; return [n, num(s.substr(i, n))]; }
    if (this.uni === 32) return [4, num(s.substr(i, 4))];
    if (this.old) return c < 128 || (this.kind === 'shift_jis' && c >= 0xa0 && c < 0xe0) ? [1, c] : [2, num(s.substr(i, 2))];
    let code = 0;
    for (let n = 1; n <= 4 && i + n <= s.length; n++) {
      code = code * 256 + s.charCodeAt(i + n - 1);
      for (const [l, , , a, z] of this.spaces) if (l === n) { let ok = true; for (let k = 0; k < n && ok; k++) { const b = s.charCodeAt(i + k); ok = b >= a.charCodeAt(k) && b <= z.charCodeAt(k); } if (ok) return [n, code]; }
    }
    if (this.base && !this.spaces.length) return this.base.next(s, i);
    const n = this.spaces.length ? Math.min(...this.spaces.map((q) => q[0])) : 2;
    return [Math.min(n, s.length - i), num(s.substr(i, n))];
  }
  id(n, code) {
    if (this.same) return code;
    const v = this.one.get(n * 2 ** 32 + code);
    if (v !== undefined) return v;
    for (const [l, a, z, c] of this.ranges) if (l === n && code >= a && code <= z) return c + code - a;
    return this.base ? this.base.id(n, code) : 0;
  }
  /** The text, if this kind of code says it. */
  letters(s) { if (this.uni === 16) return utf16(s); if (this.uni === 8) return new TextDecoder().decode(Pdf.bytes(s)); if (this.uni === 32) { const c = num(s); return c < 0x110000 ? String.fromCodePoint(c) : ''; } if (this.old) return this.old.decode(Pdf.bytes(s)); return null; }
  says(code) {
    const t = this.text.get(code);
    if (t !== undefined) return t;
    let a = 0, z = this.textRanges.length - 1;
    while (a <= z) { const m = a + z >> 1, [lo, hi, s] = this.textRanges[m]; if (code < lo) z = m - 1; else if (code > hi) a = m + 1; else { const d = code - lo; if (!d || !s) return s; const c = s.codePointAt(s.length - (/[\udc00-\udfff]$/.test(s) ? 2 : 1)) + d; return c < 0x110000 ? s.slice(0, /[\udc00-\udfff]$/.test(s) ? -2 : -1) + String.fromCodePoint(c) : s; } }
    return undefined;
  }
}

// ---- fonts of this computer -----------------------------------------------------------------------------------------------------------

/** Which of the fonts that everybody has a name means, and how it looks. */
function known(name, flags = 0) {
  const s = (name || '').replace(/^[A-Z]{6}\+/, ''), low = s.toLowerCase();
  const bold = /bold|black|heavy|demi|semibold|,b/.test(low) || !!(flags & 1 << 18), italic = /ital|obli|slant|kursiv/.test(low) || !!(flags & 64);
  const kind = /^symbol/.test(low) ? 'Symbol' : /dingbats/.test(low) ? 'ZapfDingbats' : /cour|mono|consol|typewriter|fixed/.test(low) || flags & 1 ? 'Courier' : /times|roman|serif(?!.*sans)|georgia|garamond|palat|bookman|cambria|minion|century|caslon|cmr|nimbusrom|song|ming|batang/.test(low) && !/sans/.test(low) || (flags & 2 && !/arial|helvet|sans|calibri|verdana|tahoma/.test(low)) ? 'Times' : 'Helvetica';
  const metrics = kind === 'Times' ? (bold ? (italic ? 'Times-BoldItalic' : 'Times-Bold') : italic ? 'Times-Italic' : 'Times-Roman') : kind === 'Helvetica' ? (bold ? 'Helvetica-Bold' : 'Helvetica') : kind;
  const own = s.replace(/[-,].*$/, '').replace(/(PS)?MT$|PS$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^\w ]/g, '').trim();
  const rest = { Times: '"Times New Roman", Times, "Liberation Serif", Tinos, "Nimbus Roman", serif', Helvetica: 'Arial, Helvetica, "Liberation Sans", Arimo, "Nimbus Sans", sans-serif', Courier: '"Courier New", Courier, "Liberation Mono", Cousine, "Nimbus Mono PS", monospace', Symbol: '"Standard Symbols PS", "Times New Roman", "DejaVu Sans", "Segoe UI Symbol", serif', ZapfDingbats: '"D050000L", "Zapf Dingbats", "DejaVu Sans", "Segoe UI Symbol", "Noto Sans Symbols2", sans-serif' }[kind];
  const same = /^(times|times new roman|arial|helvetica|courier|courier new|symbol|zapf dingbats|)$/i.test(own);
  return { kind, bold, italic, metrics, css: (size) => `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${same ? '' : `"${own}", `}${rest}` };
}

// ---- a font of the file ---------------------------------------------------------------------------------------------------------------------

function program(d) {
  const s = d?.get('FontFile2', 'FontFile3', 'FontFile');
  if (!(s instanceof Stream)) return null;
  const b = s.data(64 << 20), tag = Pdf.raw(b, 0, Math.min(4, b.length));
  if (tag === '\0\x01\0\0' || tag === 'true' || tag === 'OTTO' || tag === 'ttcf') return new Pdf.TrueType(b);
  if (tag.startsWith('%!') || b[0] === 128) return new Pdf.Type1(b);
  if (b[0] === 1 && b[1] < 10) return new Pdf.Cff(b);
  return Pdf.find(b, 'eexec', 0, Math.min(b.length, 100000)) > 0 ? new Pdf.Type1(b) : new Pdf.TrueType(b);
}

class Font {
  constructor(d, doc) {
    this.dict = d; this.doc = doc; this.chars = new Map();
    this.sub = d.name('Subtype') || 'Type1';
    this.name = d.name('BaseFont') || d.name('Name') || '';
    const tu = d.get('ToUnicode');
    if (tu instanceof Stream) try { this.toText = CMap.read(tu.data(16 << 20), doc); } catch {}
    this.composite = this.sub === 'Type0';
    this.vertical = false;
    if (this.sub === 'Type3') this.type3(); else if (this.composite) this.many(); else this.simple();
  }
  open(fd) { try { this.file = program(fd); } catch { this.file = null; } this.flags = fd?.num('Flags') || 0; if (!this.file) this.system = known(this.name, this.flags); }

  encoding(builtin) {
    const e = this.dict.get('Encoding'), base = e instanceof Name ? e.name : e instanceof Dict ? e.name('BaseEncoding') : null;
    this.named = !!(base && ENCODING[base]);
    const list = [...(this.named ? ENCODING[base] : builtin || (this.system?.kind === 'Symbol' ? ENCODING.Symbol : this.system?.kind === 'ZapfDingbats' ? ENCODING.ZapfDingbats : ENCODING.StandardEncoding))];
    this.differs = new Set();
    if (e instanceof Dict) { let c = 0; for (const x of e.list('Differences') || []) if (typeof x === 'number') c = x; else if (x instanceof Name) { if (c >= 0 && c < 256) { list[c] = x.name; this.differs.add(c); } c++; } }
    this.names = list;
  }
  simple() {
    const d = this.dict, fd = d.dict('FontDescriptor');
    this.open(fd);
    const f = this.file;
    this.encoding(f instanceof Pdf.TrueType ? f.cff?.encoding : f?.encoding);
    const w = d.list('Widths'), first = d.num('FirstChar'), miss = fd?.num('MissingWidth') || 0;
    const m = !w && METRICS[this.system?.metrics || known(this.name).metrics], mono = /Cour|Mono/.test(this.name);
    this.width = (c) => { const v = w?.[c - first]; if (typeof v === 'number') return v / 1000; if (w) return miss / 1000; if (f) { const a = this.programWidth(c); if (a != null) return a; } return mono ? 0.6 : (m?.get(this.names[c]) ?? miss ?? 0) / 1000; };
  }
  programWidth(c) { const g = this.glyph(c); return g == null ? null : this.file.advance(g); }
  /** Which shape in the font a code means. */
  glyph(c) {
    const f = this.file, n = this.names[c];
    if (f instanceof Pdf.Type1) { if (f.codes.has(n)) return n; const o = f.encoding[c]; return f.codes.has(o) ? o : '.notdef'; }
    if (f instanceof Pdf.Cff || (f.cff && !f.tables.cmap)) {
      const k = f.cff || f;
      if (k.cid) return c;
      return k.byName.get(n) ?? k.byName.get(k.encoding[c]) ?? this.alike(k.byName, n) ?? 0;
    }
    const direct = () => { const m = f.cmap(3, 0); if (m) { const g = m.find.at(c) || m.find.at(0xf000 | c) || m.find.at(0xf100 | c) || m.find.at(0xf200 | c); if (g) return g; } const q = f.cmap(1, 0); return q ? q.find.at(c) : 0; };
    const byName = () => {
      if (!n || n === '.notdef') return 0;
      const t = letterOf(n), u = t && t.codePointAt(0), m = f.cmap(3, 1) || f.cmap(0) || f.cmap(3, 10);
      if (u && m) { const g = m.find.at(u) || (u === 0xa0 ? m.find.at(32) : u === 0x2126 ? m.find.at(0x3a9) : u === 0x3bc ? m.find.at(0xb5) : u === 0x2206 ? m.find.at(0x394) : 0); if (g) return g; }
      const mac = f.cmap(1, 0);
      if (mac) { const k = ENCODING.MacRomanEncoding.indexOf(n); if (k > 0) { const g = mac.find.at(k); if (g) return g; } }
      return f.names.get(n) || (/^(g|glyph|cid|gid)(\d+)$/i.test(n) ? Math.min(f.count - 1, +/\d+$/.exec(n)[0]) : 0);
    };
    const symbol = !!(this.flags & 4) || !!f.cmap(3, 0), e = this.dict.has('Encoding');
    if (symbol && f.cmap(3, 0) && !this.differs.has(c)) return direct() || byName();
    if (e || !symbol) return byName() || direct() || (f.cmaps.length ? 0 : c);
    return direct() || byName() || (f.cmaps.length ? 0 : c);
  }
  alike(map, n) { const t = n && letterOf(n); if (!t) return undefined; if (!this.letters) { this.letters = new Map(); for (const [k, g] of map) { const l = letterOf(k); if (l && !this.letters.has(l)) this.letters.set(l, g); } } return this.letters.get(t); }

  many() {
    const d = this.dict, k = d.list('DescendantFonts')?.[0], e = d.get('Encoding');
    const kid = k instanceof Dict ? k : new Dict(this.doc);
    this.kid = kid;
    this.name = kid.name('BaseFont') || this.name;
    const fd = kid.dict('FontDescriptor');
    this.open(fd);
    this.map = e instanceof Stream ? CMap.read(e.data(16 << 20), this.doc) : CMap.named(nameOf(e) || 'Identity-H');
    if (e instanceof Stream) { const u = e.dict.get('UseCMap'); if (u instanceof Name) this.map.base ??= CMap.named(u.name); if (e.dict.num('WMode') === 1) this.map.vertical = true; }
    this.vertical = this.map.vertical;
    const g = kid.get('CIDToGIDMap');
    if (g instanceof Stream) this.toGlyph = g.data(1 << 20);
    const wide = new Map(), l = kid.list('W') || [], dw = kid.num('DW', 1000);
    for (let i = 0, left = 300000; i < l.length; ) {
      const a = l[i], b = l[i + 1];
      if (Array.isArray(b)) { b.forEach((w, n) => { w = this.doc.get(w); if (typeof w === 'number') wide.set(a + n, w); }); i += 2; } else { const w = l[i + 2]; if (typeof w === 'number') for (let c = a; c <= b && left-- > 0; c++) wide.set(c, w); i += 3; }
    }
    this.width = (c) => (wide.get(c) ?? dw) / 1000;
    if (this.vertical) {
      const high = new Map(), v = kid.list('W2') || [], dv = kid.numbers('DW2', 2) || [880, -1000];
      for (let i = 0, left = 100000; i < v.length; ) { const a = v[i], b = v[i + 1]; if (Array.isArray(b)) { for (let n = 0; n + 2 < b.length; n += 3) high.set(a + n / 3, [b[n], b[n + 1], b[n + 2]]); i += 2; } else { for (let c = a; c <= b && left-- > 0; c++) high.set(c, [v[i + 2], v[i + 3], v[i + 4]]); i += 5; } }
      this.down = (c) => { const h = high.get(c); return h ? [h[0] / 1000, h[1] / 1000, h[2] / 1000] : [dv[1] / 1000, this.width(c) / 2, dv[0] / 1000]; };
    }
    if (this.system) { const o = kid.dict('CIDSystemInfo')?.get('Ordering'); this.cjk = /^(Japan|GB|CNS|Korea|KR)/.test(o || ''); }
  }
  type3() {
    this.encoding(new Array(256).fill(''));
    const d = this.dict, w = d.list('Widths') || [], first = d.num('FirstChar'), m = d.numbers('FontMatrix', 6) || [0.001, 0, 0, 0.001, 0, 0];
    this.matrix = m; this.procs = d.dict('CharProcs'); this.system = null;
    this.width = (c) => { const v = w[c - first]; return typeof v === 'number' ? v * m[0] : 0; };
  }

  /** Everything about one code. `s` is how it stands in the string. */
  char(code, n, s) {
    const key = code + n * 2 ** 33, had = this.chars.get(key);
    if (had) return had;
    const c = { code, n, wide: 0, text: '', shape: null, blank: n === 1 && code === 32 };
    let text = this.toText?.says(code);
    if (text !== undefined && /^[\0\ufffd]*$/.test(text) && text !== '') text = undefined;
    if (this.composite) {
      const f = this.file, id = this.map.id(n, code), said = this.map.letters(s);
      c.id = id;
      c.wide = this.width(id);
      if (this.vertical) c.down = this.down(id);
      text ??= said ?? undefined;
      if (f) {
        let g = id;
        if (this.toGlyph) g = this.toGlyph[2 * id] << 8 | this.toGlyph[2 * id + 1];
        else if (f instanceof Pdf.Cff || f.cff) { const k = f.cff || f; g = k.cid ? k.byId.get(id) ?? 0 : id; } else if (said != null && f instanceof Pdf.TrueType) g = f.forLetter(said.codePointAt(0) || 0);
        c.shape = f.shape(g);
        c.glyph = g;
        if (text === undefined && f instanceof Pdf.TrueType) text = this.backwards(g);
      } else if (text === undefined && this.map.same) this.lost = true; // nobody can tell which letter that is
    } else {
      c.wide = this.width(code);
      const name = this.names[code];
      if (this.procs) c.proc = this.procs.get(name) instanceof Stream ? this.procs.get(name) : null;
      else if (this.file) { const g = this.glyph(code); c.glyph = g; c.shape = this.file.shape(g); }
      if (text === undefined) {
        const own = letterOf(name, this.system?.kind === 'ZapfDingbats' || /Dingbats/.test(this.name));
        text = own ?? undefined;
        if (text === undefined && this.file instanceof Pdf.TrueType) text = this.backwards(c.glyph);
        if (text === undefined && !this.procs && code >= 32 && code < 127) text = String.fromCharCode(code);
      }
      if (this.system) c.show = letterOf(name, this.system.kind === 'ZapfDingbats') ?? text;
    }
    c.text = text ?? '';
    if (this.system?.kind === 'Symbol') c.show = { phi: 'ϕ', phi1: 'φ', mu: 'μ' }[this.names?.[code]] ?? c.show;
    if (this.system) c.show = (c.show ?? c.text).replace(/[\ue000-\uf8ff]/g, '');
    if (!c.blank && c.text === ' ') c.gap = true;
    if (this.chars.size > 70000) this.chars.clear();
    this.chars.set(key, c);
    return c;
  }
  /** From a glyph to its letter, if the font can say. */
  backwards(g) { if (!this.letterOfGlyph) { const m = (this.letterOfGlyph = new Map()), t = this.file.cmap(3, 10) || this.file.cmap(3, 1) || this.file.cmap(0); t?.find.all((u, i) => { if (!m.has(i) && u >= 32 && !(u >= 0xe000 && u < 0xf900)) m.set(i, String.fromCodePoint(u)); }); } return this.letterOfGlyph.get(g); }
  /** The letters of a string, as it stands in the drawing. */
  read(s) {
    const out = [];
    if (!this.composite) { for (let i = 0; i < s.length; i++) out.push(this.char(s.charCodeAt(i), 1, s[i])); return out; }
    for (let i = 0; i < s.length; ) { const [n, code] = this.map.next(s, i); out.push(this.char(code, Math.max(1, n), s.substr(i, n))); i += Math.max(1, n); }
    return out;
  }
}
Object.assign(Pdf, { Font, CMap, known, nameFor });
})();
