// Writes objects, and whole files. The same objects always give the same bytes, on every computer.
'use strict';

(() => {
const { Name, Ref, Dict, Stream, Reader, Doc, N, bytes, join, raw, deflate, Trouble } = Pdf;

function number(v) { if (!isFinite(v)) return '0'; if (Number.isInteger(v)) return Math.abs(v) < 1e15 ? String(v) : '0'; const s = v.toFixed(Math.abs(v) < 0.01 ? 8 : 5).replace(/0+$/, '').replace(/\.$/, ''); return s === '-0' ? '0' : s; }
const nameText = (s) => '/' + s.replace(/[^!-~]|[()<>[\]{}/%#]/g, (c) => '#' + (c.charCodeAt(0) & 255).toString(16).toUpperCase().padStart(2, '0'));
function stringText(s) {
  let odd = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 32 || c > 126) odd++; }
  if (odd > s.length / 4) { let t = '<'; for (let i = 0; i < s.length; i++) t += (s.charCodeAt(i) & 255).toString(16).padStart(2, '0'); return t + '>'; }
  return '(' + s.replace(/[\\()\r\n]|[^ -~]/g, (c) => (c === '\r' ? '\\r' : c === '\n' ? '\\n' : c > '~' || c < ' ' ? '\\' + (c.charCodeAt(0) & 255).toString(8).padStart(3, '0') : '\\' + c)) + ')';
}
/** An object as text with one letter for each byte. `sorted` puts the keys in order, to compare two of them. */
function write(x, sorted) {
  if (x === null || x === undefined) return 'null';
  if (typeof x === 'number') return number(x);
  if (typeof x === 'boolean') return String(x);
  if (typeof x === 'string') return stringText(x);
  if (x instanceof Name) return nameText(x.name);
  if (x instanceof Ref) return `${x.num} ${x.gen} R`;
  if (Array.isArray(x)) return '[' + x.map((v) => write(v, sorted)).join(' ') + ']';
  if (x instanceof Dict) { const e = [...x.map]; if (sorted) e.sort((a, b) => (a[0] < b[0] ? -1 : 1)); return '<<' + e.map(([k, v]) => { const t = write(v, sorted); return nameText(k) + (/^[/<([]/.test(t) ? '' : ' ') + t; }).join('') + '>>'; }
  if (x instanceof Stream) return write(x.dict, sorted) + 'stream\n' + raw(x.body) + '\nendstream';
  return 'null';
}
/** The bytes of an object. Streams aren't turned into text on the way. */
function toBytes(x) {
  if (!(x instanceof Stream)) return bytes(write(x));
  const d = x.dict.copy().set('Length', x.body.length);
  return join([bytes(write(d) + 'stream\n'), x.body, bytes('\nendstream')]);
}
function parseObject(b, doc) { const r = new Reader(b, 0, doc), x = r.next(); return doc.streamAt(r, x); }
/** A stream with these bytes, packed if that makes it smaller. */
function stream(doc, entries, b, pack = true) {
  const d = new Dict(doc, entries);
  if (typeof b === 'string') b = bytes(b);
  if (pack && b.length > 60) { const z = deflate(b); if (z.length < b.length) { d.set('Filter', N('FlateDecode')); b = z; } }
  return new Stream(d.set('Length', b.length), b);
}
/** Sixteen bytes that are others for every other file. This isn't meant to keep anything safe. */
function mark(b) {
  const h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (let i = 0; i < b.length; i++) { const k = i & 3; h[k] = Math.imul(h[k] ^ b[i] ^ (i & 0xff00) >> 8, 16777619); }
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) h[k] = Math.imul(h[k] ^ h[(k + 1) & 3] >>> 13, 0x5bd1e995);
  return h.map((v) => String.fromCharCode(v >>> 24, v >>> 16 & 255, v >>> 8 & 255, v & 255)).join('');
}
const be = (v, n) => { const o = []; for (let i = n - 1; i >= 0; i--) o.push(Math.floor(v / 256 ** i) & 255); return o; };

/** Puts what changed behind the file as it is, so that everything before stays as it was, byte for byte. */
function append(doc, changed, trailer = doc.trailer) {
  if (doc.lock) throw new Trouble('Nothing can be written behind an encrypted file.');
  const list = [...changed].filter(([, x]) => x !== undefined).sort((a, b) => a[0] - b[0]);
  if (!list.length) return doc.whole;
  const parts = [doc.whole], at = [], start = doc.b.length;
  let n = start;
  const put = (b) => { if (typeof b === 'string') b = bytes(b); parts.push(b); n += b.length; };
  put('\n');
  for (const [num, x] of list) { if (x === null) { at.push([num, 0, 65535, false]); continue; } const g = doc.table.get(num)?.[2] ? 0 : doc.table.get(num)?.[1] || 0; at.push([num, n, g, true]); put(`${num} ${g} obj\n`); put(toBytes(x)); put('\nendobj\n'); }
  const t = trailer.copy(), size = Math.max(doc.top + 1, ...list.map(([k]) => k + 1)), id = t.list('ID');
  for (const k of ['Prev', 'XRefStm', 'Type', 'W', 'Index', 'Filter', 'DecodeParms', 'Length', 'Size']) t.map.delete(k);
  const new_ = mark(join(parts.slice(1)));
  t.set('ID', [typeof id?.[0] === 'string' ? id[0] : new_, new_]).set('Prev', doc.last);
  const x0 = n;
  if (doc.style === 'stream') {
    const num = size;
    at.push([num, x0, 0, true]);
    const index = [], rows = [];
    for (const [k, o, g, on] of at) { if (index.length && index[index.length - 2] + index[index.length - 1] === k) index[index.length - 1]++; else index.push(k, 1); rows.push(on ? 1 : 0, ...be(o, 5), ...be(on ? g : 0, 2)); }
    const s = stream(doc, [['Type', N('XRef')], ...t.map], new Uint8Array(rows));
    s.dict.set('Size', num + 1).set('W', [1, 5, 2]).set('Index', index);
    put(`${num} 0 obj\n`); put(toBytes(s)); put('\nendobj\n');
  } else {
    put('xref\n');
    if (!at.some((e) => !e[3])) put('0 0\n');
    for (let i = 0; i < at.length; ) { let k = i; while (k + 1 < at.length && at[k + 1][0] === at[k][0] + 1) k++; put(`${at[i][0]} ${k - i + 1}\n`); for (; i <= k; i++) put(`${String(at[i][1]).padStart(10, '0')} ${String(at[i][2]).padStart(5, '0')} ${at[i][3] ? 'n' : 'f'} \n`); }
    t.set('Size', size);
    put(`trailer\n${write(t)}\n`);
  }
  put(`startxref\n${x0}\n%%EOF\n`);
  return join(parts);
}

/** Everything that can be reached from the trailer, by its number. */
function reached(doc, trailer = doc.trailer, skip = null) {
  const seen = new Set(), todo = [];
  for (const k of ['Root', 'Info']) todo.push(trailer.raw(k));
  while (todo.length) {
    const x = todo.pop();
    if (x instanceof Ref) { if (seen.has(x.num) || skip?.has(x.num)) continue; const v = doc.object(x.num); if (v === null || v === undefined) continue; seen.add(x.num); todo.push(v); } else if (Array.isArray(x)) { for (const v of x) if (v !== null && typeof v === 'object') todo.push(v); } else if (x instanceof Dict) { for (const v of x.map.values()) if (v !== null && typeof v === 'object') todo.push(v); } else if (x instanceof Stream) todo.push(x.dict);
  }
  return seen;
}
/** A new file with only what is still used, so nothing from before is left in it. The numbers of the objects stay. */
function whole(doc, { trailer = doc.trailer, pack = true, change = (x) => x, skip = null } = {}) {
  const nums = [...reached(doc, trailer, skip)].sort((a, b) => a - b), parts = [], at = new Map();
  let n = 0;
  const put = (b) => { if (typeof b === 'string') b = bytes(b); parts.push(b); n += b.length; };
  put('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
  // References to what isn't there are left alone, they mean nothing.
  let top = nums[nums.length - 1] || 0;
  let small = [];
  const flush = () => {
    if (!small.length) return;
    const num = ++top, heads = [], bodies = [];
    let o = 0;
    small.forEach(([k, b], i) => { heads.push(`${k} ${o}`); bodies.push(b, bytes('\n')); at.set(k, [2, num, i]); o += b.length + 1; });
    const head = bytes(heads.join(' ') + '\n'), s = stream(doc, [['Type', N('ObjStm')], ['N', small.length], ['First', head.length]], join([head, ...bodies]), pack);
    at.set(num, [1, n, 0]); put(`${num} 0 obj\n`); put(toBytes(s)); put('\nendobj\n');
    small = [];
  };
  const later = [], fresh = (x) => renew(x, skip);
  for (const k of nums) {
    let x = change(doc.object(k), k);
    if (x instanceof Stream) {
      x = new Stream(fresh(x.dict), x.body);
      if (pack && !x.dict.has('Filter') && x.body.length > 60) { const e = [...x.dict.map].filter(([q]) => q !== 'Length' && q !== 'DecodeParms'); x = stream(doc, e, x.body); }
      at.set(k, [1, n, 0]); put(`${k} 0 obj\n`); put(toBytes(x)); put('\nendobj\n');
    } else if (pack) later.push([k, bytes(write(fresh(x)))]); else { at.set(k, [1, n, 0]); put(`${k} 0 obj\n${write(fresh(x))}\nendobj\n`); }
  }
  for (const e of later) { small.push(e); if (small.length >= 200) flush(); }
  flush();
  const id = trailer.list('ID'), t = [['Type', N('XRef')], ['Root', trailer.raw('Root')]];
  if (trailer.has('Info')) t.push(['Info', trailer.raw('Info')]);
  const new_ = mark(join(parts));
  t.push(['ID', [typeof id?.[0] === 'string' ? id[0] : new_, new_]]);
  const num = top + 1, rows = new Uint8Array((num + 1) * 8), x0 = n;
  at.set(num, [1, x0, 0]);
  for (let k = 0; k <= num; k++) { const e = at.get(k); rows.set(e ? [e[0], ...be(e[1], 5), ...be(e[2], 2)] : [0, 0, 0, 0, 0, 0, k ? 0 : 255, k ? 0 : 255], k * 8); }
  const s = stream(doc, t.map(([k, v]) => [k, fresh(v)]), rows);
  s.dict.set('Size', num + 1).set('W', [1, 5, 2]);
  put(`${num} 0 obj\n`); put(toBytes(s)); put(`\nendobj\nstartxref\n${x0}\n%%EOF\n`);
  return join(parts);
}
/** In a file that is written anew every object begins at its first generation. */
function renew(x, skip) {
  if (x instanceof Ref) return skip?.has(x.num) ? null : x.gen ? new Ref(x.num, 0) : x;
  if (Array.isArray(x)) return x.map((v) => renew(v, skip));
  if (x instanceof Dict) { const d = new Dict(x.doc); for (const [k, v] of x.map) d.set(k, renew(v, skip)); return d; }
  return x;
}
Object.assign(Pdf, { write, toBytes, parseObject, stream, append, whole, reached, fileMark: mark });
})();
