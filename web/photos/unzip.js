// Zip files of any size, such as the parts of a Google export with 50 GB each. Only the list at the end is read, and then each
// file when it is its turn, so the whole never has to fit into memory. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos;
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const BIG = 0xffffffff, bad = (why = 'This zip file is incomplete.') => new Error(why);
const read = async (blob, at, n) => { const b = new Uint8Array(await blob.slice(at, at + n).arrayBuffer()); return [b, new DataView(b.buffer)]; };
const long = (v, at) => v.getUint32(at, true) + v.getUint32(at + 4, true) * 2 ** 32;
function named(b, utf) { if (!utf) { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('latin1').decode(b); } } return new TextDecoder().decode(b); }

/** Everything in a zip file, as [{ name, size, time, open }]. `open` gives a Blob, and says if it is damaged. */
async function list(blob) {
  const tail = Math.min(blob.size, 65557 + 20), [b, v] = await read(blob, blob.size - tail, tail);
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw bad();
  let many = v.getUint16(end + 10, true), size = v.getUint32(end + 12, true), at = v.getUint32(end + 16, true);
  if (end >= 20 && v.getUint32(end - 20, true) === 0x07064b50 && (many === 0xffff || size === BIG || at === BIG)) {
    const [, w] = await read(blob, long(v, end - 12), 56);
    if (w.byteLength < 56 || w.getUint32(0, true) !== 0x06064b50) throw bad();
    many = long(w, 32); size = long(w, 40); at = long(w, 48);
  }
  if (at + size > blob.size || size > 500e6 || many > 5e6) throw bad();
  const [c, w] = await read(blob, at, size), out = [];
  try {
    for (let i = 0, p = 0; i < many; i++) {
      if (w.getUint32(p, true) !== 0x02014b50) throw bad();
      const flags = w.getUint16(p + 8, true), how = w.getUint16(p + 10, true), clock = w.getUint16(p + 12, true), day = w.getUint16(p + 14, true), sum = w.getUint32(p + 16, true), [n, extra, note] = [28, 30, 32].map((o) => w.getUint16(p + o, true));
      let packed = w.getUint32(p + 20, true), whole = w.getUint32(p + 24, true), from = w.getUint32(p + 42, true);
      for (let q = p + 46 + n; q + 4 <= p + 46 + n + extra;) {
        const kind = w.getUint16(q, true), len = w.getUint16(q + 2, true);
        if (kind === 1) { let r = q + 4; if (whole === BIG) { whole = long(w, r); r += 8; } if (packed === BIG) { packed = long(w, r); r += 8; } if (from === BIG) from = long(w, r); }
        q += 4 + len;
      }
      const name = named(c.subarray(p + 46, p + 46 + n), flags & 0x800), time = new Date((day >> 9) + 1980, (day >> 5 & 15) - 1, day & 31, clock >> 11, clock >> 5 & 63, (clock & 31) * 2).getTime();
      if (!name.endsWith('/')) out.push({ name, size: whole, time: Number.isFinite(time) ? time : 0, open: () => open(blob, { flags, how, packed, whole, from, sum }) });
      p += 46 + n + extra + note;
    }
  } catch (e) { throw e instanceof RangeError ? bad() : e; }
  return out;
}
async function open(blob, { flags, how, packed, whole, from, sum }) {
  if (flags & 1) throw bad('It is locked with a password.');
  if (how !== 0 && how !== 8) throw bad('It is packed in a way that can’t be read here.');
  const [, v] = await read(blob, from, 30);
  if (v.byteLength < 30 || v.getUint32(0, true) !== 0x04034b50) throw bad('It is damaged.');
  const start = from + 30 + v.getUint16(26, true) + v.getUint16(28, true), body = blob.slice(start, start + packed);
  if (body.size !== packed || (how === 0 && packed !== whole)) throw bad('It is cut off.');
  const reader = (how ? body.stream().pipeThrough(new DecompressionStream('deflate-raw')) : body.stream()).getReader(), done = [];
  let c = -1, n = 0, some = [], held = 0;
  try {
    for (let x; !(x = await reader.read()).done;) {
      const b = x.value; n += b.length;
      if (n > whole) { reader.cancel(); throw bad('It is damaged.'); }
      for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
      if (how) { some.push(b); held += b.length; if (held > 16e6) { done.push(new Blob(some)); some = []; held = 0; } }
    }
  } catch (e) { throw e.constructor === Error ? e : bad('It is damaged.'); }
  if (n !== whole || (~c >>> 0) !== sum) throw bad('It is damaged.');
  return how ? new Blob([...done, ...some]) : body;
}

// ---- the hash that Drive has of each file -----------------------------------------------------------------------------------

const MOST = 1e9; // the browser needs all of a file at once for this
/** What Drive calls the content of a file, to find files that are exactly the same. Null if it is too large, or if this browser can't. */
async function hash(blob) {
  if (!globalThis.crypto?.subtle || blob.size > MOST) return null;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
P.unzip = { list, hash, MOST };
})();
