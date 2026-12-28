// Small films and pictures made of boxes, put together by hand from ISO/IEC 14496-12 and Apple's QuickTime format.
const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
export const u32 = (...l) => { const b = new Uint8Array(l.length * 4), v = new DataView(b.buffer); l.forEach((n, i) => v.setUint32(i * 4, n)); return b; };
export const u16 = (...l) => { const b = new Uint8Array(l.length * 2), v = new DataView(b.buffer); l.forEach((n, i) => v.setUint16(i * 2, n)); return b; };
export const cat = (...p) => { p = p.map((x) => (typeof x === 'string' ? enc(x) : x)); const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of p) { o.set(x, at); at += x.length; } return o; };
export const box = (kind, ...p) => { const b = cat(...p); return cat(u32(b.length + 8), kind, b); };
const hdlr = (what) => box('hdlr', u32(0, 0), what, u32(0, 0, 0), '\0');
const track = (what, w, h, turned) => box('trak', box('tkhd', u32(7, 3792490212, 3792490212, 1, 0, 60000, 0, 0, 0, 0), ...(turned ? [u32(0, 0x10000, 0, 0xffff0000, 0, 0, w << 16, 0, 0x40000000)] : [u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)]), u32(w * 65536, h * 65536)), box('mdia', box('mdhd', u32(0, 3792490212, 3792490212, 1000, 60000, 0)), hdlr(what), box('minf', box('stbl', box('stco', u32(0, 0))))));
/** 3792490212 is 2024-03-05 13:30:12 in Greenwich. */
export function film({ turned = false, apple = false, android = false, walk = false, clock = 3792490212, front = false } = {}) {
  const key = (s) => box('mdta', s), val = (i, s) => cat(u32(8 + 16 + s.length, i), box('data', u32(1, 0), s));
  const more = [];
  if (android) more.push(box('udta', box('\u00a9xyz', u16(18, 5575), '+38.7139-009.1394/'), box('\u00a9mod', u16(7, 5575), 'Pixel 8')));
  if (apple) more.push(box('meta', hdlr('mdta'), box('keys', u32(0, 4), key('com.apple.quicktime.creationdate'), key('com.apple.quicktime.location.ISO6709'), key('com.apple.quicktime.make'), key('com.apple.quicktime.model')), box('ilst', val(1, '2024-03-05T14:30:12+0100'), val(2, '+38.7139-009.1394+012.345/'), val(3, 'Apple'), val(4, 'iPhone 15'))));
  const moov = box('moov', box('mvhd', u32(0, clock, clock, 1000, 62500, 0x10000, 0, 0, 0)), track('vide', 1920, 1080, turned), track('soun', 0, 0), ...(walk ? [track('meta', 0, 0)] : []), ...more), data = box('mdat', new Uint8Array(500).fill(7));
  const type = box('ftyp', apple ? 'qt  ' : 'isom', u32(512), apple ? 'qt  ' : 'mp42');
  return front ? cat(type, moov, data) : cat(type, data, moov);
}
