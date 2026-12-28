// Changes what a picture says about itself without touching the picture: a copy without place and camera, a picture that is
// turned, and the date and camera put back into one that was edited. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, R = P.reader, { letters, view } = R;
const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function join(...parts) { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; }
const all = async (blob) => new Uint8Array(await blob.arrayBuffer());

// ---- EXIF -------------------------------------------------------------------------------------------------------------

/** The EXIF of a picture as it is, or null. */
async function exifOf(blob) {
  const src = new R.Source(blob), x = await R.read(blob);
  return x.tiff && x.tiff[1] > 8 && x.tiff[1] < 16e6 ? (await src.get(...x.tiff)).slice() : null;
}
/**
 * The same EXIF with some of it changed. `turn` is how the picture is turned, `w` and `h` its new size, and with `place` false the
 * place is taken out. What is taken out is overwritten, as it would be in the file otherwise. That goes for the small picture in there too.
 */
function patched(tiff, { turn, w, h, place = true, small = true } = {}) {
  const b = tiff.slice(), x = R.tiff(b);
  if (!x) return null;
  const { v, le, main, exif, gps } = x, wipe = (at, n) => b.fill(0, at, Math.min(b.length, at + n));
  const set = (e, n) => { if (e) { if (e.type === 3) { v.setUint16(e.entry + 8, n, le); if (n > 65535) return; } else if (e.type === 4) v.setUint32(e.entry + 8, n, le); } };
  if (turn) set(main.get(0x0112), turn);
  if (w) { set(exif.get(0xa002), w); set(exif.get(0xa003), h); set(main.get(0x0100), w); set(main.get(0x0101), h); }
  if (!small && main.next) {
    const at = v.getUint32(main.next, le), second = R.directory(b, v, at, le), from = second.get(0x0201)?.num(), n = second.get(0x0202)?.num();
    if (from > 8 && n > 0) wipe(from, n);
    if (at >= 8 && at + 2 <= b.length) wipe(at, 2 + v.getUint16(at, le) * 12 + 4);
    v.setUint32(main.next, 0, le);
  }
  if (!place && main.has(0x8825)) {
    const at = main.get(0x8825).num(), list = [...gps.values()];
    for (const e of list) wipe(e.at, e.size);
    if (at >= 8 && at + 2 <= b.length) wipe(at, 2 + v.getUint16(at, le) * 12 + 4);
    // The ones after it move up, and the last one is left empty.
    const from = v.getUint32(4, le), n = v.getUint16(from, le), e = main.get(0x8825).entry, end = from + 2 + n * 12 + 4;
    b.copyWithin(e, e + 12, end); wipe(end - 12, 12); v.setUint16(from, n - 1, le);
  }
  return b;
}
/** A small EXIF of our own. `date` is seconds on the clock of the place, and what isn't given isn't in it. */
function fresh({ turn, date, zone, camera, place } = {}) {
  const two = (n) => String(Math.floor(n)).padStart(2, '0'), text = (tag, s) => [tag, 2, enc(`${s}\0`)], short = (tag, n) => [tag, 3, Uint8Array.of(n >> 8, n)], parts = (n) => { n = Math.round(Math.abs(n) * 360000); return join(...[Math.floor(n / 360000), 1, Math.floor(n / 6000) % 60, 1, n % 6000, 100].map(big)); };
  const main = [...(camera ? [text(0x0110, camera.replace(/[^ -~]/g, ''))] : []), short(0x0112, turn || 1)], sub = [], spot = [];
  if (date !== undefined && date !== null) { sub.push(text(0x9003, new Date(date * 1000).toISOString().slice(0, 19).replace(/-/g, ':').replace('T', ' '))); if (Number.isInteger(zone)) sub.push(text(0x9011, `${zone < 0 ? '-' : '+'}${two(Math.abs(zone) / 60)}:${two(Math.abs(zone) % 60)}`)); }
  if (place) spot.push(text(1, place[0] < 0 ? 'S' : 'N'), [2, 5, parts(place[0])], text(3, place[1] < 0 ? 'W' : 'E'), [4, 5, parts(place[1])]);
  if (sub.length) main.push([0x8769, 4, null]);
  if (spot.length) main.push([0x8825, 4, null]);
  // A list of entries, then what is too long to be in one of them.
  const sizeOf = (l) => 6 + l.reduce((n, [, , d]) => n + 12 + (d && d.length > 4 ? d.length + (d.length & 1) : 0), 0), at = { 0x8769: 8 + sizeOf(main), 0x8825: 8 + sizeOf(main) + (sub.length ? sizeOf(sub) : 0) };
  const list = (l, from) => {
    const head = [Uint8Array.of(0, l.length)], more = []; let to = from + 6 + l.length * 12;
    for (const [tag, type, d] of l) {
      const n = d ? d.length / ({ 2: 1, 3: 2, 5: 8 }[type]) : 1, e = [Uint8Array.of(tag >> 8, tag, 0, type), big(n)];
      if (!d) e.push(big(at[tag])); else if (d.length <= 4) e.push(join(d, new Uint8Array(4 - d.length))); else { e.push(big(to)); const x = d.length & 1 ? join(d, Uint8Array.of(0)) : d; more.push(x); to += x.length; }
      head.push(...e);
    }
    return join(...head, big(0), ...more);
  };
  return join(enc('MM'), Uint8Array.of(0, 42), big(8), list(main, 8), ...(sub.length ? [list(sub, at[0x8769])] : []), ...(spot.length ? [list(spot, at[0x8825])] : []));
}
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function crc(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
const big = (n) => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n), little = (n) => Uint8Array.of(n, n >>> 8, n >>> 16, n >>> 24);

/** Puts EXIF into a JPEG, PNG or WebP that has none. */
async function withExif(blob, tiff) {
  const b = await all(blob), kind = R.sniff(b), type = blob.type;
  if (!tiff) return blob;
  if (kind === 'jpeg') {
    if (tiff.length > 65000) return blob;
    const n = tiff.length + 8, app0 = b[2] === 0xff && b[3] === 0xe0 ? 4 + (b[4] << 8 | b[5]) : 2;
    return new Blob([b.subarray(0, app0), Uint8Array.of(0xff, 0xe1, n >> 8, n & 255), enc(R.EXIF), tiff, b.subarray(app0)], { type });
  }
  if (kind === 'png') { const body = join(enc('eXIf'), tiff); return new Blob([b.subarray(0, 33), big(tiff.length), body, big(crc(body)), b.subarray(33)], { type }); }
  if (kind === 'webp') {
    const x = await R.read(blob), pad = tiff.length & 1 ? Uint8Array.of(0) : new Uint8Array(), part = join(enc('EXIF'), little(tiff.length), tiff, pad);
    let body = b.subarray(12);
    if (letters(b, 12, 4) === 'VP8X') { body = body.slice(); body[8] |= 8; } else {
      const w = x.w - 1, h = x.h - 1, alpha = letters(b, 12, 4) === 'VP8L' && b[24] & 16 ? 16 : 0;
      body = join(enc('VP8X'), little(10), Uint8Array.of(8 | alpha, 0, 0, 0, w, w >> 8, w >> 16, h, h >> 8, h >> 16), body);
    }
    return new Blob([enc('RIFF'), little(4 + body.length + part.length), enc('WEBP'), body, part], { type });
  }
  return blob;
}

/** A JPEG that is turned without being packed again. `turn` is what EXIF calls it, from 1 to 8. */
async function turned(blob, turn) {
  const src = new R.Source(blob);
  if (R.sniff(await src.get(0, 16)) !== 'jpeg') return null;
  const x = await R.read(blob), old = x.tiff && (await src.get(...x.tiff));
  if (old && R.tiff(old)?.main.has(0x0112)) return new Blob([blob.slice(0, x.tiff[0]), patched(old, { turn }), blob.slice(x.tiff[0] + x.tiff[1])], { type: blob.type });
  if (old) return null; // there is EXIF without that, and no room for it
  return withExif(blob, fresh({ turn }));
}

// ---- a copy that says nothing ------------------------------------------------------------------------------------------------

const cannot = (why) => new Error(why);
/** Where a JPEG ends. Phones put more pictures or a film behind it, and those have a place too. */
function jpegEnd(b, at) {
  for (; at + 1 < b.length; at++) if (b[at] === 0xff) {
    const m = b[at + 1];
    if (m === 0xd9) return at + 2;
    if (m === 0 || m === 0xff || (m >= 0xd0 && m <= 0xd7)) continue;
    const n = b[at + 2] << 8 | b[at + 3]; // more parts between the scans of one that gets sharper as it loads
    at += n + 1;
  }
  return b.length;
}
async function bareJpeg(blob, keep) {
  const b = await all(blob), src = new R.Source(blob), out = [b.subarray(0, 2)], x = await R.read(blob);
  let scan = 0;
  const tiff = keep || x.turn > 1 ? fresh({ turn: x.turn, ...keep }) : null;
  if (tiff) out.push(Uint8Array.of(0xff, 0xe1, (tiff.length + 8) >> 8, (tiff.length + 8) & 255), enc(R.EXIF), tiff);
  for await (const [m, at, n, from] of R.segments(src)) {
    if (m === 0xda) { scan = from; break; }
    const head = letters(b, at, 12), colour = m === 0xe2 && head.startsWith('ICC_PROFILE\0');
    if ((m >= 0xe0 && m <= 0xef && !(m === 0xe0 && head.startsWith('JFIF\0')) && m !== 0xee && !colour) || m === 0xfe) continue;
    out.push(b.subarray(from, at + n));
  }
  if (!scan) throw cannot('This picture is damaged, so what it says can’t be taken out.');
  const n = b[scan + 2] << 8 | b[scan + 3];
  out.push(b.subarray(scan, jpegEnd(b, scan + 2 + n)));
  return new Blob(out, { type: 'image/jpeg' });
}
async function barePng(blob, keep) {
  const b = await all(blob), v = view(b), out = [b.subarray(0, 8)], x = await R.read(blob);
  for (let at = 8; at + 12 <= b.length;) {
    const n = v.getUint32(at), kind = letters(b, at + 4, 4), end = at + 12 + n;
    if (end > b.length) throw cannot('This picture is damaged, so what it says can’t be taken out.');
    // Only what is needed to draw it stays.
    if (/^(?:IHDR|PLTE|IDAT|IEND|tRNS|gAMA|cHRM|sRGB|iCCP|cICP|mDCV|cLLI|sBIT|bKGD|pHYs|acTL|fcTL|fdAT)$/.test(kind)) out.push(b.subarray(at, end));
    at = end;
    if (kind === 'IEND') break;
  }
  const clean = new Blob(out, { type: 'image/png' });
  return keep || x.turn > 1 ? withExif(clean, fresh({ turn: x.turn, ...keep })) : clean;
}
async function bareWebp(blob, keep) {
  const b = await all(blob), v = view(b), out = [], x = await R.read(blob);
  for (let at = 12; at + 8 <= b.length;) {
    const n = v.getUint32(at + 4, true), kind = letters(b, at, 4), end = at + 8 + n + (n & 1);
    if (/^(?:VP8 |VP8L|ALPH|ANIM|ANMF|ICCP)$/.test(kind)) out.push(b.subarray(at, end));
    else if (kind === 'VP8X') { const c = b.slice(at, end); c[8] &= ~12; out.push(c); }
    at = end;
  }
  const size = out.reduce((n, p) => n + p.length, 4), clean = new Blob([enc('RIFF'), little(size), enc('WEBP'), ...out], { type: 'image/webp' });
  return keep || x.turn > 1 ? withExif(clean, fresh({ turn: x.turn, ...keep })) : clean;
}
async function bareGif(blob) {
  const b = await all(blob), out = [], skip = (at) => { while (at < b.length && b[at]) at += b[at] + 1; return at + 1; };
  let at = 13 + (b[10] & 128 ? 3 << ((b[10] & 7) + 1) : 0);
  out.push(b.subarray(0, at));
  while (at < b.length && b[at] !== 0x3b) {
    const from = at;
    if (b[at] === 0x21) { const kind = b[at + 1], app = letters(b, at + 3, 11); at = skip(at + 2); if (kind === 0xf9 || (kind === 0xff && /^(?:NETSCAPE2|ANIMEXTS1)\.0$/.test(app))) out.push(b.subarray(from, at)); }
    else if (b[at] === 0x2c) { at = skip(at + 10 + (b[at + 9] & 128 ? 3 << ((b[at + 9] & 7) + 1) : 0) + 1); out.push(b.subarray(from, at)); }
    else throw cannot('This picture is damaged, so what it says can’t be taken out.');
  }
  return new Blob([...out, Uint8Array.of(0x3b)], { type: 'image/gif' });
}
/** In a HEIC or AVIF file the picture is found by its position, so what it says is overwritten and nothing moves. */
async function bareHeif(blob) {
  const src = new R.Source(blob), holes = [];
  let seen = false;
  for await (const [kind, from, to] of R.top(src)) {
    if (kind === 'meta') { seen = true; for (const x of R.items(await src.get(from, to - from), from).list.values()) if (x.type === 'Exif' || x.type === 'mime' || x.type === 'uri ') { if (!x.parts?.length) throw cannot('What this picture says about itself can’t be found, so it can’t be taken out.'); holes.push(...x.parts); } }
    else if (kind === 'uuid' || kind === 'udta') holes.push([from, to - from]);
    else if (kind === 'moov') throw cannot('This picture moves, and what those say can’t be taken out yet.');
  }
  if (!seen) throw cannot('This picture is damaged, so what it says can’t be taken out.');
  return filled(blob, holes);
}
function filled(blob, holes, type = blob.type) {
  const parts = []; let at = 0;
  for (const [from, n] of holes.sort((a, b) => a[0] - b[0])) { const to = Math.min(blob.size, from + n); if (from < at) { if (to <= at) continue; parts.push(new Uint8Array(to - at)); at = to; continue; } parts.push(blob.slice(at, from), new Uint8Array(to - from)); at = to; }
  return new Blob([...parts, blob.slice(at)], { type });
}
/** The parts of a film that have a place or a camera become empty ones of the same length, as everything in it is found by its position. */
async function bareFilm(blob) {
  const src = new R.Source(blob), parts = []; let at = 0, seen = false;
  const free = (b, from, start, to) => { b.set(enc('free'), start + 4); b.fill(0, from, to); };
  for await (const [kind, from, to, start] of R.top(src)) {
    if (kind === 'uuid' || kind === 'udta' || kind === 'meta') { const b = (await src.get(start, to - start)).slice(); free(b, from - start, 0, b.length); parts.push(blob.slice(at, start), b); at = to; continue; }
    if (kind === 'moof') throw cannot('This video is in many small parts, and what those say can’t be taken out yet.');
    if (kind !== 'moov') continue;
    seen = true;
    if (to - from > 64e6) throw cannot('This video is too large for that.');
    const b = (await src.get(from, to - from)).slice();
    const walk = (f, t, deep) => {
      for (const [k, g, e, s] of [...R.boxes(b, f, t)]) {
        if (k === 'udta' || k === 'meta' || k === 'uuid') free(b, g, s, e);
        else if (k === 'mvhd' || k === 'tkhd' || k === 'mdhd') b.fill(0, g + 4, g + (b[g] === 1 ? 20 : 12)); // when it was made and changed
        else if (k === 'trak') { const x = R.inside(b, ['mdia', 'hdlr'], g, e), what = x ? letters(b, x[0] + 8, 4) : ''; if (!/^(?:vide|soun|text|sbtl|subt|clcp|auxv)$/.test(what)) throw cannot('This video has more than picture and sound in it, such as the way that was walked. That can’t be taken out yet.'); walk(g, e, deep + 1); }
        else if (k === 'mdia' && deep < 5) walk(g, e, deep + 1);
      }
    };
    walk(0, b.length, 0);
    parts.push(blob.slice(at, from), b); at = to;
  }
  if (!seen) throw cannot('This video is damaged, so what it says can’t be taken out.');
  return new Blob([...parts, blob.slice(at)], { type: blob.type || 'video/mp4' });
}
/** A copy without place, camera, captions and everything else that isn't the picture. `keep` can have { date, zone }, which only some kinds can keep. */
async function bare(blob, keep) {
  const kind = R.sniff(new Uint8Array(await blob.slice(0, 64).arrayBuffer()));
  const how = { jpeg: bareJpeg, png: barePng, webp: bareWebp, gif: bareGif, heic: bareHeif, avif: bareHeif, mp4: bareFilm }[kind];
  if (kind === 'bmp') return blob; // it has no room for any of this
  if (!how) throw cannot('What this kind of file says about itself can’t be taken out yet.');
  return how(blob, keep);
}
const canDate = (name) => /\.(?:jpe?g|jpe|png|webp)$/i.test(name);
P.writer = { exifOf, patched, fresh, withExif, turned, bare, canDate, join, crc };
})();
