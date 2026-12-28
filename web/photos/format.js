// The file with albums, favourites, captions and corrected dates, and its shape in memory. docs/PHOTOS.md describes it.
// The pictures themselves are files of their own and aren't in here. Nothing here touches the page.
'use strict';

(() => {
const P = (globalThis.Photos = { ending: 'alphotos' });
const VERSION = 1, NOTHING = Object.freeze({}), NOBODY = Object.freeze(new Map());
const LIMIT = { bytes: 200e6, lines: 2e6, name: 300, note: 20000, members: 200000, albums: 20000, key: 200 };

// ---- ids, order and small checks ---------------------------------------------------------------------------------

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 of them, so five bits of each random byte make one without any being likelier
function newId(n = 12) { let s = ''; for (const b of crypto.getRandomValues(new Uint8Array(n))) s += LETTERS[b & 31]; return s; }
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const isId = (s) => typeof s === 'string' && /^[\w.~-]{1,64}$/.test(s) && s !== '__proto__';
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const line = (v, most = LIMIT.name) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').slice(0, most);
const text = (v, most = LIMIT.note) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, most) : '');
function shallow(v, deep = 12) { return !v || typeof v !== 'object' || (deep > 0 && Object.values(v).every((x) => shallow(x, deep - 1))); }
/** What this version doesn't know. It stays in the file, with its keys sorted so that the bytes are always the same. */
function rest(o, known) {
  let out = NOTHING;
  for (const k of Object.keys(o).sort()) if (!known.has(k) && k !== '__proto__' && o[k] !== undefined && shallow(o[k])) { if (out === NOTHING) out = {}; out[k] = o[k]; }
  return out;
}

/** The clock where a picture was taken, as `2024-03-05T14:30:12`, or only the day. */
function when(v) {
  const m = typeof v === 'string' && /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d):(\d\d))?$/.exec(v);
  if (!m) return undefined;
  const [y, mo, d, hh = 0, mi = 0, s = 0] = m.slice(1).map((x) => (x === undefined ? undefined : +x)), t = new Date(Date.UTC(2000, mo - 1, d, hh, mi, s));
  t.setUTCFullYear(y, mo - 1, d);
  return y > 0 && t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && hh < 24 && mi < 60 && s < 60 ? v : undefined;
}
const place = (v) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180 ? v.map((x) => Math.round(x * 1e5) / 1e5 + 0) : undefined);

// ---- where something stands in an album -------------------------------------------------------------------------------
// Each picture has a short text, and they are in the order of these. To move one, only its own text changes, so two computers that
// move different pictures both get what they wanted.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', N = DIGITS.length;
const isKey = (s) => typeof s === 'string' && s.length <= LIMIT.key && /^[0-9A-Za-z]*[1-9A-Za-z]$/.test(s);
/** A text that comes after `a` and before `b`. An empty one stands for the beginning, and null for the end. */
function between(a, b) {
  if (b !== null) {
    let n = 0;
    while (n < b.length && (a[n] || '0') === b[n]) n++;
    if (n) return b.slice(0, n) + between(a.slice(n), b.slice(n));
  }
  const x = a ? DIGITS.indexOf(a[0]) : 0, y = b !== null ? DIGITS.indexOf(b[0]) : N;
  if (y - x > 1) return DIGITS[(x + y) >> 1];
  if (b !== null && b.length > 1) return b[0];
  return DIGITS[x] + between(a.slice(1), null);
}
/** `n` of them between two others, evenly, so that they stay short. */
function spread(a, b, n) {
  if (n <= 0) return [];
  if (b === null && n > 0) { // at the end they count on, with room left between them
    const size = N ** 4; let at = 0;
    for (let i = 0; i < 4; i++) at = at * N + (a[i] ? DIGITS.indexOf(a[i]) : 0);
    const step = Math.min(512, Math.floor((size - 1 - at) / (n + 1)));
    if (step >= 2) return Array.from({ length: n }, (_, i) => { let v = at + step * (i + 1), s = ''; for (let k = 0; k < 4; k++) { s = DIGITS[v % N] + s; v = Math.floor(v / N); } return s.replace(/0+$/, ''); });
  }
  const m = between(a, b), left = Math.floor((n - 1) / 2);
  return [...spread(a, m, left), m, ...spread(m, b, n - 1 - left)];
}

// ---- pictures and albums ------------------------------------------------------------------------------------------------

const PIC = new Set(['pic', 'star', 'hide', 'note', 'when', 'also', 'place', 'was']), ALBUM = new Set(['album', 'name', 'note', 'cover', 'by', 'made', 'pics']), HEAD = new Set(['alphotos', 'lines', 'out', 'seen', 'show']);
const own = (o, known) => (isMap(o.more) ? rest(o.more, known) : NOTHING);

/** What somebody said about one picture. These are never changed, a change makes a new one. */
function pic(o) {
  const p = { id: o.id, star: o.star ? 1 : 0, hide: o.hide ? 1 : 0, note: text(o.note), when: when(o.when), also: undefined, place: place(o.place), was: typeof o.was === 'string' && /^[\w-]{1,80}$/.test(o.was) ? o.was : undefined, more: own(o, PIC) };
  const also = Array.isArray(o.also) ? [...new Set(o.also.map(when).filter((d) => d && d !== p.when))].sort() : [];
  if (also.length && p.when) p.also = also.slice(0, 20);
  return p;
}
const isPlain = (p) => !p.star && !p.hide && !p.note && !p.when && !p.place && !p.was && p.more === NOTHING;
function album(o) {
  const pics = new Map();
  for (const [id, key] of o.pics || NOBODY) if (isId(id) && pics.size < LIMIT.members) pics.set(id, isKey(key) ? key : '');
  return { id: o.id, name: line(o.name), note: text(o.note), cover: isId(o.cover) ? o.cover : undefined, by: o.by === 'own' ? 'own' : undefined, made: Number.isSafeInteger(o.made) && o.made > 0 ? o.made : undefined, pics, more: own(o, ALBUM) };
}
const changed = (o, to) => ({ ...o, ...to });
function make(o = {}) { return { pics: new Map(), albums: new Map(), out: [], seen: {}, show: NOTHING, more: NOTHING, ...o }; }

/** How a slide show looks if nobody said anything, and what else each setting can be. */
const SHOW = Object.freeze({ secs: 7, order: 'mixed', turn: 'fade', fill: 0, pairs: 1, films: 0, says: 'place', clock: 0, again: 1 });
const whole = (from, to) => (v) => Number.isInteger(v) && v >= from && v <= to, of = (...l) => (v) => l.includes(v), CAN = { secs: whole(2, 3600), order: of('mixed', 'old', 'new'), turn: of('fade', 'zoom', 'cut'), fill: of(0, 1), pairs: of(0, 1), films: whole(-1, 3600), says: of('none', 'place', 'note', 'album'), clock: of(0, 1), again: of(0, 1) };
/** Only what is different from that is kept, and what this version doesn't know. */
function show(o) {
  const out = {};
  if (isMap(o)) for (const k of Object.keys(o).sort()) if (k !== '__proto__' && (Object.hasOwn(SHOW, k) ? CAN[k](o[k]) && o[k] !== SHOW[k] : o[k] !== undefined && shallow(o[k]))) out[k] = o[k];
  return Object.keys(out).length ? out : NOTHING;
}

/** The pictures of an album in their order. `time` gives when one was taken. The first come first, and new ones go to the end if somebody chose the order. */
function sorted(a, time = () => 0) {
  const by = new Map([...a.pics.keys()].map((id) => [id, time(id)])), date = (x, y) => by.get(x) - by.get(y) || order(x, y);
  const all = [...a.pics.keys()];
  if (a.by !== 'own') return all.sort(date);
  return all.sort((x, y) => { const [k, l] = [a.pics.get(x), a.pics.get(y)]; return k && l ? order(k, l) || order(x, y) : k ? -1 : l ? 1 : date(x, y); });
}
/** The album with some pictures moved in front of another one, or to the end. `now` is the order as somebody sees it. */
function moved(a, now, ids, before = null) {
  const go = new Set(ids), stay = now.filter((id) => !go.has(id)), pics = new Map(a.pics), at = before === null || go.has(before) ? stay.length : stay.indexOf(before);
  const keys = stay.map((id) => pics.get(id)), whole = a.by !== 'own' || keys.some((k, i) => !k || (i && keys[i - 1] >= k) || k.length > 40);
  const want = [...stay.slice(0, at < 0 ? stay.length : at), ...now.filter((id) => go.has(id)), ...(at < 0 ? [] : stay.slice(at))];
  if (whole) { const k = spread('', null, want.length); want.forEach((id, i) => pics.set(id, k[i])); }
  else { const i = want.indexOf(now.find((id) => go.has(id))), k = spread(i ? pics.get(want[i - 1]) : '', i + go.size < want.length ? pics.get(want[i + go.size]) : null, go.size); for (let j = 0; j < k.length; j++) pics.set(want[i + j], k[j]); }
  return changed(a, { by: 'own', pics });
}
/** The album with more pictures in it. In an order that somebody chose they go to the end. */
function joined(a, ids) {
  const pics = new Map(a.pics), fresh = ids.filter((id) => !pics.has(id));
  if (!fresh.length) return a;
  const last = [...pics.values()].reduce((x, y) => (x > y ? x : y), ''), keys = a.by === 'own' ? spread(last, null, fresh.length) : [];
  fresh.forEach((id, i) => pics.set(id, keys[i] || ''));
  return changed(a, { pics });
}
function without(a, ids) { const pics = new Map(a.pics); for (const id of ids) pics.delete(id); return changed(a, { pics, cover: pics.has(a.cover) ? a.cover : undefined }); }

// ---- reading and writing --------------------------------------------------------------------------------------------------

const lines = new WeakMap();
/** One of them as a line. It is kept, as most stay the same from one save to the next. */
function lineOf(x) {
  let s = lines.get(x);
  if (s !== undefined) return s;
  const o = x.pics ? { album: x.id } : { pic: x.id };
  if (x.pics) {
    if (x.name) o.name = x.name;
    if (x.note) o.note = x.note;
    if (x.cover) o.cover = x.cover;
    if (x.by) o.by = x.by;
    if (x.made) o.made = x.made;
    if (x.pics.size) o.pics = [...x.pics].sort((a, b) => order(a[0], b[0])).map(([id, key]) => (key ? [id, key] : id));
  } else for (const k of ['star', 'hide', 'note', 'when', 'also', 'place', 'was']) if (x[k]) o[k] = x[k];
  s = JSON.stringify(Object.assign(o, x.more));
  lines.set(x, s);
  return s;
}
function write(doc) {
  const sorted = (m) => [...m.values()].sort((a, b) => order(a.id, b.id)), all = [...sorted(doc.albums), ...sorted(doc.pics)], head = { alphotos: VERSION, lines: all.length };
  if (doc.out.length) head.out = doc.out;
  const seen = Object.keys(doc.seen).sort();
  if (seen.length) head.seen = Object.fromEntries(seen.map((k) => [k, doc.seen[k]]));
  if (Object.keys(doc.show).length) head.show = doc.show;
  return new TextEncoder().encode([JSON.stringify(Object.assign(head, doc.more)), ...all.map(lineOf), ''].join('\n'));
}
const damaged = (why) => new Error(`This file of Photos is damaged. ${why} Your pictures aren’t in it, and nothing happened to them.`);
function read(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes || 0);
  if (!bytes.length) return make();
  if (bytes.length > LIMIT.bytes) throw new Error('This file is too large to be opened here.');
  let all, head;
  try { all = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split('\n'); head = JSON.parse(all[0]); } catch { throw new Error('This isn’t a file of Photos, or it is damaged.'); }
  if (!isMap(head) || !Number.isInteger(head.alphotos) || head.alphotos < 1) throw new Error('This isn’t a file of Photos.');
  if (head.alphotos > VERSION) throw new Error('This file was written by a newer version of Photos. Update this one to open it.');
  if (all.pop() !== '' || (Number.isInteger(head.lines) && all.length - 1 !== head.lines)) throw damaged('It is cut off before its end.');
  if (all.length > LIMIT.lines) throw new Error('This file is too large to be opened here.');
  const doc = make({ more: rest(head, HEAD), show: show(head.show) });
  if (Array.isArray(head.out)) doc.out = [...new Set(head.out.filter(isId))].sort();
  if (isMap(head.seen)) for (const [k, n] of Object.entries(head.seen)) if (isId(k) && Number.isSafeInteger(n) && n > 0) doc.seen[k] = n;
  for (let i = 1; i < all.length; i++) {
    let o;
    try { o = JSON.parse(all[i]); } catch { throw damaged(`Line ${i + 1} can’t be read.`); }
    if (!isMap(o)) throw damaged(`Line ${i + 1} is something else.`);
    if (isId(o.album)) {
      if (doc.albums.size >= LIMIT.albums || doc.albums.has(o.album)) continue;
      const pics = Array.isArray(o.pics) ? o.pics.map((x) => (Array.isArray(x) ? [x[0], x[1]] : [x, ''])) : [];
      doc.albums.set(o.album, album({ ...o, id: o.album, pics, more: rest(o, ALBUM) }));
    } else if (isId(o.pic)) { const p = pic({ ...o, id: o.pic, more: rest(o, PIC) }); if (!isPlain(p)) doc.pics.set(o.pic, p); }
    else (doc.odd ||= []).push(all[i]);
  }
  // A kind of line that this version doesn't know would be lost, so such a file is only looked at.
  if (doc.odd) throw new Error('This file has something in it that this version of Photos doesn’t know. Update it to open the file.');
  return doc;
}

const EMPTY = (id) => pic({ id });
P.format = { SHOW, show, VERSION, LIMIT, NOTHING, newId, order, isId, isMap, line, text, rest, when, place, between, spread, pic, album, isPlain, changed, make, sorted, moved, joined, without, lineOf, write, read, EMPTY };
})();
