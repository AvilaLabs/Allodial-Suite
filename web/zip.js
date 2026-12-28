// Zip files, for downloading a folder and for the files of office programs. Nothing here touches the page.
//
//   await zip([{ name: 'a/b.txt', data: Blob or bytes or text, modified: Date }], { pack: true })  gives a Blob
//   await unzip(bytes)                                             gives a Map from names to a function that unpacks one
'use strict';

const Zip = (() => {
  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  function crc(bytes, c = 0) {
    c = ~c;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  }
  const BIG = 0xffffffff;
  /** Numbers, the smallest part first, as [how many bytes, number]. */
  function numbers(...list) {
    const b = new Uint8Array(list.reduce((n, [size]) => n + size, 0)), v = new DataView(b.buffer);
    let at = 0;
    for (const [size, n] of list) {
      if (size === 2) v.setUint16(at, n, true); else if (size === 4) v.setUint32(at, n, true); else v.setBigUint64(at, BigInt(n), true);
      at += size;
    }
    return b;
  }
  const through = (blob, stream) => new Response(blob.stream().pipeThrough(stream)).blob();
  /** Parts of a large file are read one after the other, so it never has to fit into memory. */
  async function sum(blob) {
    let c = 0;
    for (let at = 0; at < blob.size; at += 4 << 20) c = crc(new Uint8Array(await blob.slice(at, at + (4 << 20)).arrayBuffer()), c);
    return c;
  }

  async function zip(files, { pack = false, type = 'application/zip', progress = () => {} } = {}) {
    const parts = [], index = [];
    let at = 0;
    const put = (b) => { parts.push(b); at += b.size ?? b.length; };
    for (const [i, { name, data = '', modified = new Date() }] of files.entries()) {
      const blob = data instanceof Blob ? data : new Blob([data]), check = await sum(blob);
      const packed = pack && blob.size ? await through(blob, new CompressionStream('deflate-raw')) : blob;
      const less = packed.size < blob.size, body = less ? packed : blob, how = less ? 8 : 0;
      const n = new TextEncoder().encode(name), d = modified;
      const year = Math.min(127, Math.max(0, d.getFullYear() - 1980));
      const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, day = year << 9 | (d.getMonth() + 1) << 5 | d.getDate();
      const big = blob.size >= BIG || body.size >= BIG, far = at >= BIG, version = big || far ? 45 : 20;
      const common = [[2, 0x800], [2, how], [2, time], [2, day], [4, check], [4, big ? BIG : body.size], [4, big ? BIG : blob.size], [2, n.length]];
      const sizes = big ? [[8, blob.size], [8, body.size]] : [];
      const wide = [...sizes, ...(far ? [[8, at]] : [])], extra = wide.length ? numbers([2, 1], [2, wide.length * 8], ...wide) : new Uint8Array();
      const mine = big ? numbers([2, 1], [2, 16], ...sizes) : new Uint8Array();
      index.push(numbers([4, 0x02014b50], [2, version | 3 << 8], [2, version], ...common, [2, extra.length], [2, 0], [2, 0], [2, 0], [4, name.endsWith('/') ? 0x41ed0010 : 0x81a40000], [4, far ? BIG : at]), n, extra);
      put(numbers([4, 0x04034b50], [2, version], ...common, [2, mine.length])); put(n); put(mine); put(body);
      progress((i + 1) / files.length);
    }
    const start = at;
    index.forEach(put);
    const long = at - start, end = at, count = files.length;
    if (count >= 0xffff || start >= BIG || long >= BIG) {
      put(numbers([4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, count], [8, count], [8, long], [8, start]));
      put(numbers([4, 0x07064b50], [4, 0], [8, end], [4, 1]));
    }
    put(numbers([4, 0x06054b50], [2, 0], [2, 0], [2, Math.min(count, 0xffff)], [2, Math.min(count, 0xffff)], [4, Math.min(long, BIG)], [4, Math.min(start, BIG)], [2, 0]));
    return new Blob(parts, { type });
  }

  const bad = () => new Error('This isn’t a whole zip file.');
  /** For office files, which are small. No part may unpack to more than `most` bytes, as a tiny file could fill the memory. */
  async function unzip(bytes, { most = 256 << 20 } = {}) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = new Map();
    let end = bytes.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw bad();
    try {
      for (let i = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); i > 0; i--) {
        if (v.getUint32(at, true) !== 0x02014b50) throw bad();
        const how = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
        const [n, extra, note] = [28, 30, 32].map((o) => v.getUint16(at + o, true)), check = v.getUint32(at + 16, true), from = v.getUint32(at + 42, true);
        const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + n));
        out.set(name, async () => {
          const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), body = bytes.subarray(start, start + packed);
          if (body.length !== packed || size > most || (how !== 0 && how !== 8)) throw bad();
          const plain = new Uint8Array(size);
          let to = 0;
          if (how === 0) { if (packed !== size) throw bad(); plain.set(body); to = size; } else {
            const r = new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
            for (let c; !(c = await r.read()).done; to += c.value.length) { if (to + c.value.length > size) { r.cancel(); throw bad(); } plain.set(c.value, to); }
          }
          if (to !== size || crc(plain) !== check) throw bad();
          return plain;
        });
        at += 46 + n + extra + note;
      }
    } catch (e) { throw e instanceof RangeError ? bad() : e; }
    return out;
  }
  return { zip, unzip };
})();
if (typeof module !== 'undefined') module.exports = Zip;
