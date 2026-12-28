// Finds out what a picture or a video says about itself: size, date, place and camera. It reads only the parts of a file that
// have that, so a video of two gigabytes takes no longer than a small picture. Nothing in a file is trusted. What makes no sense
// is left out, and a damaged file gives what could be read. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format;
const BLOCK = 65536;

/** A file that is read in blocks, as few as are needed. */
class Source {
  constructor(blob) { this.blob = blob; this.size = blob.size; this.blocks = new Map(); }
  async get(at, n) {
    if (!(at >= 0) || at >= this.size || n <= 0) return new Uint8Array();
    const end = Math.min(this.size, at + n), first = Math.floor(at / BLOCK), last = Math.floor((end - 1) / BLOCK);
    if (last - first > 2) return new Uint8Array(await this.blob.slice(at, end).arrayBuffer());
    for (let b = first; b <= last; b++) if (!this.blocks.has(b)) {
      if (this.blocks.size > 40) this.blocks.delete(this.blocks.keys().next().value);
      this.blocks.set(b, new Uint8Array(await this.blob.slice(b * BLOCK, (b + 1) * BLOCK).arrayBuffer()));
    }
    if (first === last) return this.blocks.get(first).subarray(at - first * BLOCK, end - first * BLOCK);
    const out = new Uint8Array(end - at);
    for (let b = first; b <= last; b++) { const from = Math.max(at, b * BLOCK), to = Math.min(end, (b + 1) * BLOCK); out.set(this.blocks.get(b).subarray(from - b * BLOCK, to - b * BLOCK), from - at); }
    return out;
  }
}
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const letters = (b, from = 0, n = b.length - from) => { let s = ''; for (let i = from; i < Math.min(b.length, from + n); i++) s += String.fromCharCode(b[i]); return s; };
const words = (b) => new TextDecoder().decode(b).replace(/\0[^]*$/, '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 120);

// ---- dates -----------------------------------------------------------------------------------------------------------

/** A clock on a wall as seconds, as if it were in Greenwich. */
function wall(y, mo, d, h = 0, mi = 0, s = 0) {
  if (!(y >= 1800 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h < 24 && mi < 60 && s < 61)) return null;
  const t = Date.UTC(y, mo - 1, d, h, mi, Math.min(s, 59)) / 1000;
  return new Date(t * 1000).getUTCDate() === d ? t : null;
}
/** `2024:03:05 14:30:12`, and how XMP and QuickTime write it. */
function dated(s) {
  const m = /^\s*(\d{4})[:\-/.](\d\d?)[:\-/.](\d\d?)(?:[T ]+(\d\d?):(\d\d)(?::(\d\d))?(?:[.,]\d+)?\s*(Z|[+-]\d\d:?\d\d)?)?/.exec(s || '');
  if (!m) return null;
  const t = wall(...m.slice(1, 7).map((x) => +(x || 0)));
  return t === null ? null : { t, ...(zoned(m[7]) !== undefined && { zone: zoned(m[7]) }) };
}
function zoned(s) { const m = /^([+-])(\d\d):?(\d\d)/.exec(s || ''); if (s === 'Z') return 0; if (!m || +m[2] > 14 || +m[3] > 59) return undefined; return (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) || 0; }

// ---- the block of EXIF, which is a TIFF file without a picture -----------------------------------------------------------------

const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
/** Everything in one directory, as tag → { type, n, at, value() }. */
function directory(b, v, at, le) {
  const out = new Map();
  if (at < 8 || at + 2 > b.length) return out;
  const n = Math.min(v.getUint16(at, le), 1000);
  for (let i = 0; i < n; i++) {
    const e = at + 2 + i * 12;
    if (e + 12 > b.length) break;
    const type = v.getUint16(e + 2, le), many = v.getUint32(e + 4, le), size = (SIZES[type] || 0) * many;
    const from = size <= 4 ? e + 8 : v.getUint32(e + 8, le);
    if (!size || from + size > b.length) continue;
    out.set(v.getUint16(e, le), { type, many, at: from, size, entry: e, text: () => words(b.subarray(from, from + size)), num: (k = 0) => {
      const p = from + k * SIZES[type];
      if (k >= many) return NaN;
      return type === 1 || type === 7 ? b[p] : type === 3 ? v.getUint16(p, le) : type === 4 ? v.getUint32(p, le) : type === 9 ? v.getInt32(p, le) : type === 5 ? v.getUint32(p, le) / v.getUint32(p + 4, le) : type === 10 ? v.getInt32(p, le) / v.getInt32(p + 4, le) : NaN;
    } });
  }
  out.next = at + 2 + n * 12 + 4 <= b.length ? at + 2 + n * 12 : 0;
  return out;
}
function tiff(b) {
  if (b.length < 14) return null;
  const v = view(b), le = b[0] === 0x49;
  if ((letters(b, 0, 2) !== 'II' && letters(b, 0, 2) !== 'MM') || v.getUint16(2, le) !== 42) return null;
  const main = directory(b, v, v.getUint32(4, le), le), sub = (tag) => (main.has(tag) ? directory(b, v, main.get(tag).num(), le) : new Map());
  return { le, v, main, exif: sub(0x8769), gps: sub(0x8825) };
}
const fine = (n, least, most) => (Number.isFinite(n) && n >= least && n <= most ? n : undefined);
function fromTiff(b, out) {
  const x = tiff(b);
  if (!x) return;
  const { main, exif, gps } = x, date = (m, tag, zone) => { const d = m.has(tag) && dated(m.get(tag).text()); if (!d) return null; const z = exif.has(zone) ? zoned(exif.get(zone).text()) : undefined; return z === undefined ? d : { ...d, zone: z }; };
  out.date ||= date(exif, 0x9003, 0x9011) || date(exif, 0x9004, 0x9012) || date(main, 0x0132, 0x9010);
  const turn = main.get(0x0112)?.num();
  if (turn >= 1 && turn <= 8) out.turn = turn;
  out.camera ||= camera(main.get(0x010f)?.text(), main.get(0x0110)?.text());
  if (exif.has(0xa434)) out.lens = exif.get(0xa434).text();
  out.exposure = fine(exif.get(0x829a)?.num(), 1e-7, 1e5); out.f = fine(exif.get(0x829d)?.num(), 0.3, 200);
  out.iso = fine(exif.get(0x8827)?.num(), 1, 1e7); out.focal = fine(exif.get(0x920a)?.num(), 0.1, 1e5); out.focal35 = fine(exif.get(0xa405)?.num(), 1, 1e5);
  if (/screenshot/i.test(exif.get(0x9286)?.text() || '')) out.screen = true;
  const part = (tag, ref, minus) => { const e = gps.get(tag); if (!e || e.many < 1) return NaN; const d = e.num(0) + (e.many > 1 ? (e.num(1) || 0) / 60 : 0) + (e.many > 2 ? (e.num(2) || 0) / 3600 : 0); return gps.get(ref)?.text()[0] === minus ? -d : d; };
  out.place ||= spot(part(2, 1, 'S'), part(4, 3, 'W'));
}
/** Some cameras write zeros when they don't know where they are. */
function spot(lat, lon) { return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon) ? [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5] : null; }
/** The name of a camera without its maker twice. */
function camera(maker, model) {
  maker = (maker || '').replace(/\b(?:corporation|corp\.?|co\.?,? ?ltd\.?|inc\.?|company|electronics|imaging)\b\.?/gi, '').replace(/[ ,]+$/, '').trim(); model = (model || '').trim();
  if (maker === maker.toUpperCase() && maker.length > 4) maker = maker[0] + maker.slice(1).toLowerCase();
  if (!model) return maker || null;
  return maker && !model.toLowerCase().startsWith(maker.toLowerCase().split(' ')[0]) ? `${maker} ${model}` : model;
}
function fromXmp(s, out) {
  if (!out.date) for (const k of ['exif:DateTimeOriginal', 'photoshop:DateCreated', 'xmp:CreateDate']) { const m = new RegExp(`${k}(?:\\s*=\\s*["']|>)([^"'<]{8,40})`).exec(s), d = m && dated(m[1]); if (d) { out.date = d; break; } }
  if (!out.place) {
    const [lat, lon] = ['Latitude', 'Longitude'].map((k) => { const m = new RegExp(`exif:GPS${k}(?:\\s*=\\s*["']|>)(\\d+),([\\d.]+)(?:,([\\d.]+))?([NSEW])`).exec(s); return m ? (+m[1] + m[2] / 60 + (m[3] || 0) / 3600) * (/[SW]/.test(m[4]) ? -1 : 1) : NaN; });
    out.place = spot(lat, lon);
  }
}

// ---- pictures ------------------------------------------------------------------------------------------------------------

const EXIF = 'Exif\0\0', XMP = 'http://ns.adobe.com/xap/1.0/\0';
/** The parts of a JPEG before the picture itself, as [marker, where its content begins, how long that is]. */
async function* segments(src) {
  for (let at = 2, n = 0; n < 2000; n++) {
    let b = await src.get(at, 4);
    while (b[0] === 0xff && b[1] === 0xff) b = await src.get(++at, 4);
    if (b.length < 4 || b[0] !== 0xff || b[1] === 0xd9) return;
    const size = b[2] << 8 | b[3];
    if (size < 2) return;
    yield [b[1], at + 4, size - 2, at];
    if (b[1] === 0xda) return;
    at += 2 + size;
  }
}
async function jpeg(src, out) {
  for await (const [m, at, n] of segments(src)) {
    if (m === 0xe1) {
      const head = letters(await src.get(at, 30));
      if (head.startsWith(EXIF)) { out.tiff ||= [at + 6, n - 6]; fromTiff(await src.get(at + 6, n - 6), out); } else if (head.startsWith(XMP)) out.xmp ||= [at + 29, n - 29];
    } else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { const b = await src.get(at, 5); out.h = b[1] << 8 | b[2]; out.w = b[3] << 8 | b[4]; }
  }
  if (out.xmp) fromXmp(new TextDecoder().decode(await src.get(...out.xmp)), out);
}
async function png(src, out) {
  let later = ''; // EXIF comes first, wherever it is in the file
  for (let at = 8, n = 0; n < 5000; n++) {
    const b = await src.get(at, 8);
    if (b.length < 8) break;
    const size = view(b).getUint32(0), kind = letters(b, 4, 4), body = () => src.get(at + 8, Math.min(size, 4e6));
    if (kind === 'IHDR') { const v = view(await body()); out.w = v.getUint32(0); out.h = v.getUint32(4); }
    else if (kind === 'eXIf') { out.tiff ||= [at + 8, size]; fromTiff(await body(), out); }
    else if (kind === 'acTL') out.moves = true;
    else if (kind === 'tEXt') { const s = letters(await body()); if (/^(?:Creation Time|DateTimeOriginal|exif:DateTimeOriginal)\0/.test(s)) out.date ||= dated(s.slice(s.indexOf('\0') + 1)); }
    else if (kind === 'iTXt') { const s = new TextDecoder().decode(await body()); if (s.startsWith('XML:com.adobe.xmp\0\0')) later = s; }
    else if (kind === 'IEND') break;
    at += 12 + size;
  }
  if (later) fromXmp(later, out);
}
async function webp(src, out) {
  let later = '';
  for (let at = 12, n = 0; n < 5000 && at < src.size; n++) {
    const b = await src.get(at, 8);
    if (b.length < 8) break;
    const size = view(b).getUint32(4, true), kind = letters(b, 0, 4), body = (most = size) => src.get(at + 8, Math.min(size, most, 4e6));
    if (kind === 'VP8X') { const c = await body(10); out.moves = !!(c[0] & 2); out.w = 1 + (c[4] | c[5] << 8 | c[6] << 16); out.h = 1 + (c[7] | c[8] << 8 | c[9] << 16); }
    else if (kind === 'VP8 ' && !out.w) { const c = await body(10); out.w = (c[6] | c[7] << 8) & 0x3fff; out.h = (c[8] | c[9] << 8) & 0x3fff; }
    else if (kind === 'VP8L' && !out.w) { const c = await body(5), x = view(c).getUint32(1, true); out.w = 1 + (x & 0x3fff); out.h = 1 + (x >>> 14 & 0x3fff); }
    else if (kind === 'EXIF') { const c = await body(), skip = letters(c, 0, 6) === EXIF ? 6 : 0; out.tiff ||= [at + 8 + skip, size - skip]; fromTiff(c.subarray(skip), out); }
    else if (kind === 'XMP ') later = new TextDecoder().decode(await body());
    at += 8 + size + (size & 1);
  }
  if (later) fromXmp(later, out);
}

// ---- boxes, which HEIC, AVIF, MP4 and MOV are made of ---------------------------------------------------------------------------

/** The boxes in some bytes, as [kind, from, to], where both are about the content. */
function* boxes(b, from = 0, to = b.length) {
  const v = view(b);
  for (let n = 0; from + 8 <= to && n < 20000; n++) {
    let size = v.getUint32(from), head = 8;
    if (size === 1) { if (from + 16 > to) return; size = v.getUint32(from + 8) * 2 ** 32 + v.getUint32(from + 12); head = 16; } else if (size === 0) size = to - from;
    if (size < head || from + size > to) return;
    yield [letters(b, from + 4, 4), from + head, from + size, from];
    from += size;
  }
}
const inside = (b, path, from = 0, to = b.length) => { for (const kind of path) { let found = null; for (const x of boxes(b, from, to)) if (x[0] === kind) { found = x; break; } if (!found) return null; [, from, to] = found; } return [from, to]; };
/** The boxes at the top of a file. What is large isn't read. */
async function* top(src) {
  for (let at = 0, n = 0; at + 8 <= src.size && n < 2000; n++) {
    const b = await src.get(at, 16), v = view(b);
    let size = v.getUint32(0), head = 8;
    if (size === 1 && b.length === 16) { size = v.getUint32(8) * 2 ** 32 + v.getUint32(12); head = 16; } else if (size === 0) size = src.size - at;
    if (size < head) return;
    yield [letters(b, 4, 4), at + head, Math.min(src.size, at + size), at];
    at += size;
  }
}
/** What the index of a HEIC or AVIF file says, with where in the file each thing is. */
function items(b, where) {
  const v = view(b), list = new Map(), u = (at, n) => (n === 0 ? 0 : n === 2 ? v.getUint16(at) : n === 4 ? v.getUint32(at) : v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4));
  let main = null, idat = null, props = [], uses = new Map();
  for (const [kind, from, to] of boxes(b, 4)) {
    const version = b[from];
    if (kind === 'pitm') main = u(from + 4, version ? 4 : 2);
    else if (kind === 'idat') idat = where + from;
    else if (kind === 'iinf') { for (const [k, f, t] of boxes(b, from + (version ? 8 : 6), to)) if (k === 'infe' && b[f] >= 2) { const wide = b[f] > 2, id = u(f + 4, wide ? 4 : 2), at = f + (wide ? 10 : 8), type = letters(b, at, 4); list.set(id, { ...list.get(id), type, about: letters(b, at + 4, t - at - 4) }); } }
    else if (kind === 'iloc') {
      const [a, c] = [b[from + 4], b[from + 5]], [off, len, base, idx] = [a >> 4, a & 15, c >> 4, version ? c & 15 : 0];
      let at = from + 6; const n = u(at, version > 1 ? 4 : 2); at += version > 1 ? 4 : 2;
      for (let i = 0; i < n && at < to; i++) {
        const id = u(at, version > 1 ? 4 : 2); at += version > 1 ? 4 : 2;
        const how = version ? u(at, 2) & 15 : 0; at += version ? 2 : 0;
        at += 2; const start = u(at, base); at += base;
        const many = u(at, 2), parts = []; at += 2;
        for (let k = 0; k < many && at < to; k++) { at += idx; const o = u(at, off); at += off; parts.push([start + o, u(at, len)]); at += len; }
        list.set(id, { ...list.get(id), how, parts });
      }
    } else if (kind === 'iprp') for (const [k, f, t] of boxes(b, from, to)) {
      if (k === 'ipco') props = [...boxes(b, f, t)];
      else if (k === 'ipma') { let at = f + 8; const wide = b[f + 3] & 1; for (let n = u(f + 4, 4); n > 0 && at < t; n--) { const id = u(at, b[f] ? 4 : 2); at += b[f] ? 4 : 2; const l = []; for (let c = b[at++]; c > 0; c--) { l.push(wide ? u(at, 2) & 0x7fff : b[at] & 0x7f); at += wide ? 2 : 1; } uses.set(id, l); } }
    }
  }
  for (const x of list.values()) if (x.how === 1 && x.parts) x.parts = idat === null ? [] : x.parts.map(([o, n]) => [idat + o, n]);
  return { main, list, props, uses, u };
}
async function heif(src, out) {
  for await (const [kind, from, to] of top(src)) if (kind === 'meta') {
    const b = await src.get(from, Math.min(to - from, 16e6)), { main, list, props, uses, u } = items(b, from);
    for (const i of uses.get(main) || []) { const p = props[i - 1]; if (!p) continue; if (p[0] === 'ispe') { out.w = u(p[1] + 4, 4); out.h = u(p[1] + 8, 4); } else if (p[0] === 'irot') out.quarter = b[p[1]] & 3; }
    for (const x of list.values()) if (x.type === 'Exif' && x.parts?.length) {
      const [at, n] = x.parts[0], c = await src.get(at, Math.min(n, 4e6));
      if (c.length > 8) { const skip = 4 + view(c).getUint32(0); out.tiff ||= [at + skip, n - skip]; fromTiff(c.subarray(skip), out); }
    } else if (x.type === 'mime' && x.parts?.length && x.about.includes('rdf+xml')) fromXmp(new TextDecoder().decode(await src.get(x.parts[0][0], Math.min(x.parts[0][1], 4e6))), out);
    out.turn = undefined; // here the picture says itself how it is turned, and what EXIF says about that doesn't count
    if (out.quarter & 1) [out.w, out.h] = [out.h, out.w];
    return;
  }
}
async function film(src, out) {
  for await (const [kind, from, to] of top(src)) if (kind === 'moov') {
    const b = await src.get(from, Math.min(to - from, 64e6)), v = view(b), big = (at) => v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4);
    let clock = null;
    for (const [k, f, t] of boxes(b)) {
      if (k === 'mvhd') {
        const long = b[f] === 1, made = long ? big(f + 4) : v.getUint32(f + 4), rate = v.getUint32(f + (long ? 20 : 12)), n = long ? big(f + 24) : v.getUint32(f + 16);
        if (rate && n < 2 ** 52) out.long = Math.round(n / rate * 10) / 10;
        const s = made - 2082844800; // since 1904, in Greenwich
        if (s > 0 && s < 7258118400) clock = s;
      } else if (k === 'trak') {
        const head = inside(b, ['tkhd'], f, t), hdlr = inside(b, ['mdia', 'hdlr'], f, t);
        if (!head || (hdlr && letters(b, hdlr[0] + 8, 4) !== 'vide') || out.w) continue;
        const m = head[0] + (b[head[0]] === 1 ? 52 : 40), [w, h] = [v.getUint32(m + 36) >>> 16, v.getUint32(m + 40) >>> 16], flat = Math.abs(v.getInt32(m)) >= Math.abs(v.getInt32(m + 4));
        [out.w, out.h] = flat ? [w, h] : [h, w];
      } else if (k === 'udta') { for (const [q, g, e] of boxes(b, f, t)) if (q === '\u00a9xyz') out.place ||= iso6709(letters(b, g + 4, e - g - 4)); else if (q === '\u00a9mak' || q === '\u00a9mod') out[q === '\u00a9mak' ? 'maker' : 'model'] = words(b.subarray(g + 4, e)); else if (q === 'meta') apple(b, g + 4, e, out); }
      else if (k === 'meta') apple(b, f, t, out);
    }
    if (!out.date && clock !== null) out.date = { t: clock, utc: true };
    out.camera ||= camera(out.maker, out.model);
    return;
  }
}
/** Names and values the way QuickTime keeps them. */
function apple(b, from, to, out) {
  if (letters(b, from + 4, 4) !== 'hdlr' && letters(b, from + 8, 4) === 'hdlr') from += 4;
  const keys = inside(b, ['keys'], from, to), list = inside(b, ['ilst'], from, to), v = view(b);
  if (!keys || !list) return;
  const names = [...boxes(b, keys[0] + 8, keys[1])].map(([, f, t]) => letters(b, f, t - f));
  for (const [, f, t, at] of boxes(b, ...list)) {
    const name = names[v.getUint32(at + 4) - 1] || '', d = inside(b, ['data'], f, t);
    if (!d) continue;
    const s = words(b.subarray(d[0] + 8, d[1]));
    if (name.endsWith('.creationdate')) out.date = dated(s) || out.date;
    else if (name.endsWith('.location.ISO6709')) out.place = iso6709(s) || out.place;
    else if (name.endsWith('.make')) out.maker = s; else if (name.endsWith('.model')) out.model = s;
  }
}
function iso6709(s) { const m = /([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(s || ''); return m ? spot(+m[1], +m[2]) : null; }

// ---- any of them -----------------------------------------------------------------------------------------------------------

/** What kind of file it really is, whatever its name says. */
function sniff(b) {
  const s = letters(b, 0, 16);
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (s.startsWith('\x89PNG\r\n')) return 'png';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('BM')) return 'bmp';
  if (s.slice(4, 8) === 'ftyp') { const brand = s.slice(8, 12); return /^avi[fs]$/.test(brand) ? 'avif' : /^(?:hei|hev|mif|msf)/.test(brand) ? (letters(b).includes('avif') ? 'avif' : 'heic') : 'mp4'; }
  if (/^(?:moov|mdat|wide|free|skip)$/.test(s.slice(4, 8))) return 'mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  return null;
}
/**
 * Everything a file says about itself: { kind, w, h, turn, date: { t, zone, utc }, place, camera, lens, exposure, f, iso, focal, long, moves }.
 * `w` and `h` are how it is shown, so already turned. `t` is the clock at the place in seconds, or with `utc` a moment.
 */
async function read(blob) {
  const src = new Source(blob), out = { kind: sniff(await src.get(0, 64)), date: null, place: null, camera: null };
  try {
    if (out.kind === 'jpeg') await jpeg(src, out); else if (out.kind === 'png') await png(src, out); else if (out.kind === 'webp') await webp(src, out);
    else if (out.kind === 'heic' || out.kind === 'avif') await heif(src, out); else if (out.kind === 'mp4') await film(src, out);
    else if (out.kind === 'gif') { const v = view(await src.get(0, 10)); out.w = v.getUint16(6, true); out.h = v.getUint16(8, true); out.moves = true; }
    else if (out.kind === 'bmp') { const v = view(await src.get(0, 26)); out.w = Math.abs(v.getInt32(18, true)); out.h = Math.abs(v.getInt32(22, true)); }
  } catch (e) { if (!(e instanceof RangeError)) throw e; out.damaged = true; }
  if (out.turn > 4) [out.w, out.h] = [out.h, out.w];
  if (!(out.w > 0 && out.h > 0 && out.w < 1e6 && out.h < 1e6)) out.w = out.h = undefined;
  return out;
}
/** How long a picture that moves goes on until it begins again, in seconds. 0 if it doesn't move, or if that can't be told. */
async function loops(blob) {
  const b = new Uint8Array(await blob.arrayBuffer()), v = view(b), kind = sniff(b.subarray(0, 64)), gaps = [], put = (ms) => gaps.push(ms <= 10 ? 100 : ms); // browsers take very short ones for a tenth of a second
  try {
    if (kind === 'gif') {
      const table = (x) => (x & 0x80 ? 3 * 2 ** ((x & 7) + 1) : 0); let at = 13 + table(b[10]), gap = 0;
      const past = () => { while (b[at]) at += b[at] + 1; at++; };
      while (at < b.length && b[at] !== 0x3b) if (b[at] === 0x21) { if (b[at + 1] === 0xf9) gap = v.getUint16(at + 4, true) * 10; at += 2; past(); } else if (b[at] === 0x2c) { put(gap); gap = 0; at += 10 + table(b[at + 9]) + 1; past(); } else break;
    } else if (kind === 'webp') for (let at = 12; at + 8 <= b.length;) { const n = v.getUint32(at + 4, true); if (letters(b, at, 4) === 'ANMF') put(v.getUint32(at + 19, true) >>> 8); at += 8 + n + (n & 1); }
    else if (kind === 'png') for (let at = 8; at + 8 <= b.length;) { const n = v.getUint32(at); if (letters(b, at + 4, 4) === 'fcTL') put(1000 * v.getUint16(at + 28) / (v.getUint16(at + 30) || 100)); at += 12 + n; }
  } catch (e) { if (!(e instanceof RangeError)) throw e; }
  return gaps.length > 1 ? gaps.reduce((x, y) => x + y, 0) / 1000 : 0;
}
Object.assign(P, { reader: { Source, read, loops, sniff, tiff, directory, segments, boxes, inside, top, items, letters, view, wall, dated, spot, camera, EXIF, XMP, SIZES } });
})();
