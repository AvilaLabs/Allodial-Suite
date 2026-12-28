// How marks and form fields look, written into the file as a drawing, so that every other program shows them the same way.
'use strict';

(() => {
const { Dict, Stream, Name, Ref, N, upright } = Pdf;
const F = (v) => { const s = (Math.abs(v) < 5e-4 ? 0 : v).toFixed(3); return s.replace(/\.?0+$/, ''); }, P = (...l) => l.map(F).join(' ');
const paint = (c, stroke) => (!c || !c.length ? '' : `${P(...c)} ${c.length === 1 ? (stroke ? 'G' : 'g') : c.length === 4 ? (stroke ? 'K' : 'k') : stroke ? 'RG' : 'rg'}\n`);
const quote = (s) => Pdf.write(s);

// ---- letters ------------------------------------------------------------------------------------------------------------------------

const plainFont = (doc, bold = false) => (doc[bold ? 'plainBold' : 'plain'] ||= new Pdf.Font(new Dict(doc, [['Type', N('Font')], ['Subtype', N('Type1')], ['BaseFont', N(bold ? 'Helvetica-Bold' : 'Helvetica')], ['Encoding', N('WinAnsiEncoding')]]), doc));
/** Which code stands for a letter in a font, if the font has it. */
function codes(font) {
  if (font.codesOf) return font.codesOf;
  const m = (font.codesOf = new Map());
  if (!font.composite && !font.procs) for (let c = 32; c < 256; c++) { let ch; try { ch = font.char(c, 1, String.fromCharCode(c)); } catch { continue; } if (ch.text.length === 1 && !m.has(ch.text) && (font.system || ch.text === ' ' || ch.shape?.length)) m.set(ch.text, c); }
  if (m.size && !m.has(' ') && font.width(32) > 0) m.set(' ', 32);
  return m;
}
const say = (font, t) => { const m = codes(font); let s = ''; for (const c of t) { const k = m.get(c) ?? (c === '\u00a0' ? m.get(' ') : c === '\u2010' || c === '\u2011' ? m.get('-') : undefined); if (k === undefined) return null; s += String.fromCharCode(k); } return s; };
const wide = (font, s, size) => { let w = 0; for (let i = 0; i < s.length; i++) w += font.width(s.charCodeAt(i)); return w * size; };
/** Fonts of the computer, for letters the font in the file hasn't got. */
const measure = (() => { let x = null; return (t, size) => { try { x ||= Pdf.context(Pdf.canvas(1, 1)); } catch { return t.length * size * 0.55; } x.font = `${size * 10}px Helvetica, Arial, sans-serif`; return x.measureText(t).width / 10; }; })();
/** Cuts text into lines that fit. `m` measures a piece. */
function wrap(text, m, width) {
  const out = [];
  for (const para of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    let line = '';
    for (const w of para.split(/(?<=\s)/)) {
      if (!line || m((line + w).trimEnd()) <= width) { line += w; } else { out.push(line.trimEnd()); line = w; }
      while (m(line.trimEnd()) > width && line.length > 1) { let k = line.length - 1; while (k > 1 && m(line.slice(0, k)) > width) k--; out.push(line.slice(0, k)); line = line.slice(k); }
    }
    out.push(line.trimEnd());
  }
  return out;
}
/** Lines of text at their places, [{ t, x, y }], as commands. Letters that no font here has become a picture. */
function letters(doc, lines, font, name, size, color, box, add, res) {
  const said = lines.map((l) => say(font, l.t));
  if (said.every((s) => s !== null)) {
    res.font.set(name, font.ref || font.dict);
    let s = `BT\n${paint(color)}/${name} ${F(size)} Tf\n`, x = 0, y = 0;
    lines.forEach((l, i) => { if (!said[i]) return; s += `${P(l.x - x, l.y - y)} Td\n${quote(said[i])} Tj\n`; x = l.x; y = l.y; });
    return s + 'ET\n';
  }
  const [x0, y0, x1, y1] = box, k = Math.min(4, 3000 / Math.max(1, x1 - x0), 3000 / Math.max(1, y1 - y0)), w = Math.max(1, Math.ceil((x1 - x0) * k)), h = Math.max(1, Math.ceil((y1 - y0) * k));
  let px;
  try { const c = Pdf.canvas(w, h), t = Pdf.context(c, { willReadFrequently: true }); t.font = `${size * k}px Helvetica, Arial, sans-serif`; t.textBaseline = 'alphabetic'; for (const l of lines) t.fillText(l.t, (l.x - x0) * k, (y1 - l.y) * k); px = t.getImageData(0, 0, w, h).data; } catch { return letters(doc, lines.map((l) => ({ ...l, t: [...l.t].map((c) => (say(font, c) === null ? '?' : c)).join('') })), say(font, '?') === null ? plainFont(doc) : font, name, size, color, box, add, res); }
  const a = new Uint8Array(w * h); for (let i = 0; i < a.length; i++) a[i] = px[4 * i + 3];
  const c = color?.length ? color : [0], one = Uint8Array.from(c, (v) => Math.round(v * 255));
  const mask = add(Pdf.stream(doc, [['Type', N('XObject')], ['Subtype', N('Image')], ['Width', w], ['Height', h], ['ColorSpace', N('DeviceGray')], ['BitsPerComponent', 8]], a));
  res.image.set('T', add(Pdf.stream(doc, [['Type', N('XObject')], ['Subtype', N('Image')], ['Width', 1], ['Height', 1], ['ColorSpace', N(c.length === 1 ? 'DeviceGray' : c.length === 4 ? 'DeviceCMYK' : 'DeviceRGB')], ['BitsPerComponent', 8], ['SMask', mask]], one)));
  return `q ${P(x1 - x0, 0, 0, y1 - y0, x0, y0)} cm /T Do Q\n`;
}
const newRes = (doc) => ({ font: new Dict(doc), image: new Dict(doc), state: new Dict(doc) });
function drawing(doc, s, box, res, matrix) {
  const r = new Dict(doc);
  if (res.font.map.size) r.set('Font', res.font); if (res.image.map.size) r.set('XObject', res.image); if (res.state.map.size) r.set('ExtGState', res.state);
  return Pdf.stream(doc, [['Type', N('XObject')], ['Subtype', N('Form')], ['BBox', box.map((v) => +F(v))], ...(matrix ? [['Matrix', matrix]] : []), ['Resources', r]], s);
}

// ---- marks --------------------------------------------------------------------------------------------------------------------------

const colorOf = (d, k = 'C') => { const l = d.list(k); return l && [1, 3, 4].includes(l.length) && l.every((v) => typeof v === 'number') ? l : null; };
const borderOf = (d) => { const b = d.dict('BS'), o = d.list('Border'); return { w: b ? b.num('W', 1) : typeof o?.[2] === 'number' ? o[2] : 1, dash: b?.name('S') === 'D' ? (b.list('D') || [3]) : Array.isArray(o?.[3]) ? o[3] : null }; };
/** A line through these points that has no corners. */
function smooth(l) {
  if (l.length < 6) return `${P(l[0], l[1])} m ${l.length === 2 ? P(l[0] + 0.01, l[1]) : P(l[2], l[3])} l\n`;
  let s = `${P(l[0], l[1])} m\n`, x = l[0], y = l[1];
  for (let i = 2; i + 3 < l.length; i += 2) { const cx = l[i], cy = l[i + 1], last = i + 5 >= l.length, ex = last ? l[i + 2] : (cx + l[i + 2]) / 2, ey = last ? l[i + 3] : (cy + l[i + 3]) / 2; s += `${P(x + 2 / 3 * (cx - x), y + 2 / 3 * (cy - y), ex + 2 / 3 * (cx - ex), ey + 2 / 3 * (cy - ey), ex, ey)} c\n`; x = ex; y = ey; }
  return s;
}
const oval = (x0, y0, x1, y1) => { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, a = (x1 - x0) / 2, b = (y1 - y0) / 2, k = 0.5523; return `${P(cx + a, cy)} m ${P(cx + a, cy + k * b, cx + k * a, cy + b, cx, cy + b)} c ${P(cx - k * a, cy + b, cx - a, cy + k * b, cx - a, cy)} c ${P(cx - a, cy - k * b, cx - k * a, cy - b, cx, cy - b)} c ${P(cx + k * a, cy - b, cx + a, cy - k * b, cx + a, cy)} c h\n`; };
/** The end of a line, like an arrow. */
function tip(kind, x, y, ux, uy, w) {
  const l = Math.max(7, 4.5 * w), p = (a, b) => P(x - ux * a - uy * b, y - uy * a + ux * b);
  if (kind === 'OpenArrow') return `${p(l, l * 0.45)} m ${P(x, y)} l ${p(l, -l * 0.45)} l S\n`;
  if (kind === 'ClosedArrow') return `${p(l, l * 0.42)} m ${P(x, y)} l ${p(l, -l * 0.42)} l h B\n`;
  if (kind === 'Butt') return `${p(0, l * 0.45)} m ${p(0, -l * 0.45)} l S\n`;
  if (kind === 'Circle') return `${oval(x - l / 3, y - l / 3, x + l / 3, y + l / 3)} B\n`;
  if (kind === 'Square') return `${P(x - l / 3, y - l / 3, 2 * l / 3, 2 * l / 3)} re B\n`;
  if (kind === 'Diamond') return `${P(x - l / 2, y)} m ${P(x, y + l / 2)} l ${P(x + l / 2, y)} l ${P(x, y - l / 2)} l h B\n`;
  return '';
}
const TICK = [[0.14, 0.5], [0.4, 0.22], [0.88, 0.8]];
/** A tick, a cross or a dot in a box, made of lines. */
function sign(kind, [x0, y0, x1, y1], color) {
  const s = Math.min(x1 - x0, y1 - y0), x = (x0 + x1 - s) / 2, y = (y0 + y1 - s) / 2, w = s * 0.13, p = ([a, b]) => P(x + a * s, y + b * s);
  if (kind === 'dot') return `${paint(color)}${oval(x + s * 0.24, y + s * 0.24, x + s * 0.76, y + s * 0.76)}f\n`;
  return `${paint(color, true)}${F(w)} w 1 J 1 j\n${kind === 'cross' ? `${p([0.2, 0.2])} m ${p([0.8, 0.8])} l ${p([0.2, 0.8])} m ${p([0.8, 0.2])} l S\n` : `${p(TICK[0])} m ${p(TICK[1])} l ${p(TICK[2])} l S\n`}`;
}
/** Where text begins in a box of its own, and how it is set. */
function freeText(d, doc) {
  const { size, color } = style(d.get('DA')), r = upright(d.numbers('Rect', 4)), pad = 2, w = r[2] - r[0] - 2 * pad, f = plainFont(doc), text = Pdf.words(d.get('Contents')), m = (t) => { const s = say(f, t); return s === null ? measure(t, size) : wide(f, s, size); };
  return { size, color, f, lines: wrap(text, m, Math.max(1, w)), m, r, pad, w, q: d.num('Q') };
}
function markLook(d, doc, add) {
  const kind = d.name('Subtype'), rect = d.numbers('Rect', 4);
  if (!rect) return null;
  const r = upright(rect), c = colorOf(d), ca = d.num('CA', 1), res = newRes(doc);
  let s = '';
  const state = (e) => { res.state.set('G', new Dict(doc, [['Type', N('ExtGState')], ...e])); return '/G gs\n'; };
  if (kind === 'Highlight') s = state([['BM', N('Multiply')], ['ca', ca], ['CA', ca]]); else if (ca < 1) s = state([['ca', ca], ['CA', ca]]);
  const qp = () => { const l = (d.list('QuadPoints') || []).filter((v) => typeof v === 'number'), out = []; for (let i = 0; i + 7 < l.length && out.length < 5000; i += 8) out.push(l.slice(i, i + 8)); return out; };
  if (kind === 'Highlight') { s += paint(c || [1, 1, 0]); for (const q of qp()) s += `${P(q[0], q[1])} m ${P(q[2], q[3])} l ${P(q[6], q[7])} l ${P(q[4], q[5])} l h f\n`; } else if (kind === 'Underline' || kind === 'StrikeOut' || kind === 'Squiggly') {
    s += paint(c || [0], true);
    for (const q of qp()) {
      const hx = q[0] - q[4], hy = q[1] - q[5], high = Math.hypot(hx, hy) || 1, k = kind === 'StrikeOut' ? 0.42 : 0.09, a = [q[4] + hx * k, q[5] + hy * k], b = [q[6] + hx * k, q[7] + hy * k];
      s += `${F(Math.max(0.6, high * 0.055))} w\n`;
      if (kind !== 'Squiggly') { s += `${P(...a)} m ${P(...b)} l S\n`; continue; }
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.min(2000, Math.max(2, Math.round(long / (high * 0.12)))), nx = hx / high * high * 0.05, ny = hy / high * high * 0.05;
      s += `${P(...a)} m\n`; for (let i = 1; i <= n; i++) s += `${P(a[0] + (b[0] - a[0]) * i / n + (i & 1 ? nx : -nx), a[1] + (b[1] - a[1]) * i / n + (i & 1 ? ny : -ny))} l\n`; s += 'S\n';
    }
  } else if (kind === 'Square' || kind === 'Circle') {
    const b = borderOf(d), i = colorOf(d, 'IC'), e = b.w / 2, x = [r[0] + e, r[1] + e, r[2] - e, r[3] - e], line = b.w > 0 && (c || !i);
    s += paint(i) + (line ? paint(c || [0], true) + `${F(b.w)} w\n` : '') + (b.dash ? `[${P(...b.dash.filter((v) => typeof v === 'number'))}] 0 d\n` : '');
    s += (kind === 'Square' ? `${P(x[0], x[1], x[2] - x[0], x[3] - x[1])} re\n` : oval(...x)) + (i && line ? 'B\n' : i ? 'f\n' : 'S\n');
  } else if (kind === 'Line' || kind === 'PolyLine' || kind === 'Polygon') {
    const l = (kind === 'Line' ? d.list('L') : d.list('Vertices'))?.filter((v) => typeof v === 'number') || [], b = borderOf(d), e = (d.list('LE') || []).map((v) => Pdf.nameOf(v)), i = colorOf(d, 'IC');
    if (l.length < 4) return null;
    s += paint(c || [0], true) + paint(i || c || [0]) + `${F(b.w)} w 1 J 1 j\n` + (b.dash ? `[${P(...b.dash.filter((v) => typeof v === 'number'))}] 0 d\n` : '');
    const way = (a, z) => { const x = l[z] - l[a], y = l[z + 1] - l[a + 1], n = Math.hypot(x, y) || 1; return [x / n, y / n]; }, n = l.length - (l.length % 2), [ax, ay] = way(2, 0), [bx, by] = way(n - 4, n - 2), short = (k) => (k === 'ClosedArrow' ? Math.max(5, 3.5 * b.w) : 0), pts = l.slice(0, n);
    pts[0] -= ax * short(e[0]); pts[1] -= ay * short(e[0]); pts[n - 2] -= bx * short(e[1]); pts[n - 1] -= by * short(e[1]);
    s += `${P(pts[0], pts[1])} m\n`; for (let k = 2; k < n; k += 2) s += `${P(pts[k], pts[k + 1])} l\n`;
    s += kind === 'Polygon' ? (i ? 'b\n' : 's\n') : 'S\n';
    if (kind !== 'Polygon') s += '[] 0 d 0 J 0 j\n' + tip(e[0], l[0], l[1], ax, ay, b.w) + tip(e[1], l[n - 2], l[n - 1], bx, by, b.w);
  } else if (kind === 'Ink') {
    s += paint(c || [0], true) + `${F(borderOf(d).w)} w 1 J 1 j\n`;
    for (const l of d.list('InkList') || []) if (Array.isArray(l)) { const p = l.map((v) => doc.get(v)).filter((v) => typeof v === 'number'); if (p.length > 1) s += smooth(p) + 'S\n'; }
  } else if (kind === 'FreeText') {
    const t = freeText(d, doc), b = d.dict('BS') || d.has('Border') ? borderOf(d).w : 0;
    if (c) s += `${paint(c)}${P(r[0], r[1], r[2] - r[0], r[3] - r[1])} re f\n`;
    if (b > 0) s += `${paint(t.color, true)}${F(b)} w ${P(r[0] + b / 2, r[1] + b / 2, r[2] - r[0] - b, r[3] - r[1] - b)} re S\n`;
    const lines = t.lines.map((l, i) => ({ t: l, x: r[0] + t.pad + (t.q ? (t.w - t.m(l)) / (t.q === 1 ? 2 : 1) : 0), y: r[3] - t.pad - t.size * (0.8 + 1.2 * i) }));
    s += letters(doc, lines, t.f, 'Helv', t.size, t.color, r, add, res);
  } else if (kind === 'Text') {
    const col = c || [1, 0.82, 0.2], x = r[0], y = r[1], w = r[2] - r[0], h = r[3] - r[1], e = Math.min(w, h) * 0.06;
    s += `${paint(col)}${paint([0.25, 0.22, 0.1], true)}${F(e)} w 1 j\n${P(x + w * 0.08, y + h * 0.28)} m ${P(x + w * 0.08, y + h * 0.92)} l ${P(x + w * 0.92, y + h * 0.92)} l ${P(x + w * 0.92, y + h * 0.28)} l ${P(x + w * 0.48, y + h * 0.28)} l ${P(x + w * 0.26, y + h * 0.06)} l ${P(x + w * 0.26, y + h * 0.28)} l h B\n`;
    for (const k of [0.73, 0.58, 0.43]) s += `${P(x + w * 0.24, y + h * k)} m ${P(x + w * (k === 0.43 ? 0.58 : 0.76), y + h * k)} l S\n`;
  } else if (kind === 'Stamp' && /^AL(tick|cross|dot)$/.test(d.name('Name') || '')) s += sign(d.name('Name').slice(2), r, c || [0]);
  else if (kind === 'Link') { const b = borderOf(d); if (!(b.w > 0) || !(c || d.has('Border') || d.has('BS'))) return null; s += `${paint(c || [0], true)}${F(b.w)} w ${b.dash ? `[${P(...b.dash.filter((v) => typeof v === 'number'))}] 0 d ` : ''}${P(r[0] + b.w / 2, r[1] + b.w / 2, r[2] - r[0] - b.w, r[3] - r[1] - b.w)} re S\n`; } else return null;
  return drawing(doc, s, r, res);
}

// ---- fields ----------------------------------------------------------------------------------------------------------------------------

/** "/Helv 12 Tf 0 g" */
function style(da) {
  const r = new Pdf.Reader(Pdf.bytes(typeof da === 'string' ? da : ''), 0), args = [], out = { font: null, size: 0, color: [0] };
  for (let i = 0; i < 200; i++) { const x = r.next(); if (x === Pdf.END) break; if (!(x instanceof Pdf.Cmd)) { args.push(x); continue; } const n = args.filter((v) => typeof v === 'number'); if (x.cmd === 'Tf') { out.font = args.find((v) => v instanceof Name)?.name ?? null; out.size = Math.abs(n[0] || 0); } else if ((x.cmd === 'g' && n.length === 1) || (x.cmd === 'rg' && n.length === 3) || (x.cmd === 'k' && n.length === 4)) out.color = n; args.length = 0; }
  return out;
}
const up = (d, k) => { for (let i = 0; d && i < 40; i++) { const v = d.get(k); if (v !== undefined) return v; d = d.dict('Parent'); } return undefined; };
/** The font a field asks for, if it has all the letters. */
function fontOf(doc, name, d, text) {
  const form = doc.root.dict('AcroForm');
  for (const r of [d.dict('DR'), form?.dict('DR'), d.dict('AP')?.get('N')?.dict?.dict('Resources')]) {
    const raw = name && r?.dict('Font')?.raw(name), f = raw && doc.get(raw);
    if (!(f instanceof Dict)) continue;
    let font; try { doc.fonts ||= new Map(); font = doc.fonts.get(f); if (!font) { font = new Pdf.Font(f, doc); doc.fonts.set(f, font); } } catch { continue; }
    if (raw instanceof Ref) font.ref = raw;
    if (say(font, text.replace(/[\r\n]/g, '')) !== null) return [font, name];
  }
  return [plainFont(doc), 'Helv'];
}
/** What a field with this value looks like. `d` is the place on the page, `opts` are the lines of a list. */
function fieldLook(d, doc, add, { value, opts = null, on = [], from = 0 } = {}) {
  const r = upright(d.numbers('Rect', 4) || [0, 0, 1, 1]), mk = d.dict('MK'), turn = ((mk?.num('R') || 0) % 360 + 360) % 360, side = turn % 180 !== 0, w = side ? r[3] - r[1] : r[2] - r[0], h = side ? r[2] - r[0] : r[3] - r[1];
  const kind = Pdf.nameOf(up(d, 'FT')), ff = up(d, 'Ff') | 0, res = newRes(doc), bg = mk && colorOf(mk, 'BG'), bc = mk && colorOf(mk, 'BC'), bs = d.dict('BS'), b = bc ? borderOf(d).w : 0, shape = bs?.name('S') || 'S';
  let s = '';
  if (bg) s += `${paint(bg)}${P(0, 0, w, h)} re f\n`;
  if (b > 0) s += shape === 'U' ? `${paint(bc, true)}${F(b)} w ${P(0, b / 2)} m ${P(w, b / 2)} l S\n` : `${paint(bc, true)}${F(b)} w ${shape === 'D' ? '[3] 0 d ' : ''}${P(b / 2, b / 2, w - b, h - b)} re S\n`;
  const st = style(up(d, 'DA') ?? doc.root.dict('AcroForm')?.get('DA')), comb = kind === 'Tx' && ff & 1 << 24 && up(d, 'MaxLen') > 0 ? up(d, 'MaxLen') : 0, many = kind === 'Tx' && !!(ff & 1 << 12), q = up(d, 'Q') ?? doc.root.dict('AcroForm')?.get('Q') ?? 0;
  let text = kind === 'Tx' && ff & 1 << 13 ? '*'.repeat((value || '').length) : String(value ?? '');
  if (!many) text = text.replace(/\s*[\r\n]+\s*/g, ' ');
  const [font, name] = fontOf(doc, st.font, d, opts ? opts.join('') : text), m = (t, z) => { const x = say(font, t); return x === null ? measure(t, z) : wide(font, x, z); };
  const pad = Math.max(1, b) + (many || opts ? 2 : 1), iw = Math.max(1, w - 2 * pad);
  let size = st.size, lines = [];
  if (opts) {
    size ||= 12;
    const lead = size * 1.16;
    opts.forEach((t, i) => { const y = h - pad - (i - from) * lead; if (i < from || y < 0) return; if (on.includes(i)) s += `0.6 0.756 0.854 rg ${P(Math.max(1, b), y - lead, w - 2 * Math.max(1, b), lead)} re f\n`; lines.push({ t, x: pad, y: y - size * 0.85 }); });
  } else if (comb) {
    size ||= Math.max(4, Math.min(h * 0.72, w / comb * 1.3, 14));
    const cell = w / comb, l = [...text].slice(0, comb), skip = q === 2 ? comb - l.length : q === 1 ? (comb - l.length) >> 1 : 0;
    l.forEach((c, i) => { if (c !== ' ') lines.push({ t: c, x: (i + skip + 0.5) * cell - m(c, size) / 2, y: (h - 0.72 * size) / 2 }); });
  } else if (many) {
    const fit = (z) => wrap(text, (t) => m(t, z), iw);
    if (!size) { size = 12; while (size > 4 && fit(size).length * size * 1.16 > h - 2 * pad) size -= 0.5; }
    lines = fit(size).map((t, i) => ({ t, x: pad + (q ? (iw - m(t, size)) / (q === 1 ? 2 : 1) : 0), y: h - pad - size * (0.86 + 1.16 * i) })).filter((l) => l.y > -size);
  } else if (text) {
    if (!size) { size = Math.max(4, Math.min(h * 0.7, 144)); const z = m(text, size); if (z > iw) size = Math.max(4, size * iw / z); size = Math.min(size, 14 > h * 0.7 ? size : Math.max(12, h * 0.6)); }
    lines = [{ t: text, x: pad + (q ? (iw - m(text, size)) / (q === 1 ? 2 : 1) : 0), y: Math.max(size * 0.22, (h - 0.72 * size) / 2) }];
  }
  s += '/Tx BMC\n';
  if (lines.length) s += `q ${P(Math.min(1, b || 1), Math.min(1, b || 1), w - 2 * Math.min(1, b || 1), h - 2 * Math.min(1, b || 1))} re W n\n${letters(doc, lines, font, name, size, st.color, [0, 0, w, h], add, res)}Q\n`;
  s += 'EMC\n';
  return drawing(doc, s, [0, 0, w, h], res, turn ? { 90: [0, 1, -1, 0, h, 0], 180: [-1, 0, 0, -1, w, h], 270: [0, -1, 1, 0, 0, w] }[turn] : null);
}
/** A box or a ring that can be ticked, in one of its two states, for files that have no drawing for it. */
function buttonLook(d, doc, on, radio) {
  const r = upright(d.numbers('Rect', 4) || [0, 0, 1, 1]), w = r[2] - r[0], h = r[3] - r[1], mk = d.dict('MK'), bg = mk && colorOf(mk, 'BG'), bc = mk && colorOf(mk, 'BC'), b = bc ? borderOf(d).w : 0, st = style(up(d, 'DA')), ca = Pdf.words(mk?.get('CA')) || (radio ? 'l' : '4');
  let s = '';
  const shape = radio && ca === 'l' ? oval(b / 2, b / 2, w - b / 2, h - b / 2) : `${P(b / 2, b / 2, w - b, h - b)} re\n`;
  if (bg) s += `${paint(bg)}${shape}f\n`; if (b > 0) s += `${paint(bc, true)}${F(b)} w ${shape}S\n`;
  if (on) s += `q\n${sign(ca === '8' ? 'cross' : ca === 'l' || ca === 'n' || ca === 'u' ? 'dot' : 'tick', [b, b, w - b, h - b], st.color)}Q\n`;
  return drawing(doc, s, [0, 0, w, h], newRes(doc));
}
/** The drawing for a mark that has none. For only showing it, nothing is written into the file. */
function makeUp(d, doc, one = (x) => x) {
  try {
    if (d.name('Subtype') !== 'Widget') return markLook(d, doc, one);
    const ft = Pdf.nameOf(up(d, 'FT')), v = up(d, 'V');
    if (ft === 'Tx') return fieldLook(d, doc, one, { value: v instanceof Stream ? Pdf.words(Pdf.raw(v.data())) : Pdf.words(v) });
    if (ft === 'Ch') { const x = Array.isArray(v) ? doc.get(v[0]) : v, o = up(d, 'Opt'); let t = Pdf.words(x); for (const e of Array.isArray(o) ? o : []) { const q = doc.get(e); if (Array.isArray(q) && Pdf.words(doc.get(q[0])) === t) t = Pdf.words(doc.get(q[1])); } return fieldLook(d, doc, one, { value: t }); }
    if (ft === 'Btn' && !((up(d, 'Ff') | 0) & 1 << 16)) return d.dict('AP')?.get('N') ? null : buttonLook(d, doc, (d.name('AS') || 'Off') !== 'Off', !!((up(d, 'Ff') | 0) & 1 << 15));
  } catch (e) { if (!(e instanceof Pdf.Trouble) && !(e instanceof TypeError) && !(e instanceof RangeError)) throw e; }
  return null;
}
Object.assign(Pdf, { makeUp, markLook, fieldLook, buttonLook, freeText, textStyle: style, above: up, wrapText: wrap, plainFont, sayIn: say, F, P });
})();
