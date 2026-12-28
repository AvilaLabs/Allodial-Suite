// The file, its shape in memory, and how a name is put together. docs/CONTACTS.md describes the file. Nothing here touches the page.
'use strict';

(() => {
const C = globalThis.Contacts = { ending: 'alcontacts' };
const VERSION = 1, NONE = Object.freeze([]), NOTHING = Object.freeze({});

/** What there can be several of. Each has an id, a label and a value. */
const KINDS = ['tel', 'mail', 'addr', 'web', 'chat', 'date', 'rel', 'work', 'own'];
/** Those whose value has parts, and the parts in the order in which they are written down. */
const PARTS = { addr: ['street', 'more', 'box', 'city', 'region', 'code', 'country', 'cc'], work: ['company', 'department', 'title', 'sound'] };
const NAME = ['prefix', 'first', 'middle', 'last', 'suffix', 'nick', 'firstSound', 'middleSound', 'lastSound', 'as', 'order'];
const LIMIT = { bytes: 300e6, people: 100000, items: 500, label: 200, value: 4000, note: 200000, pic: 4e6, pics: 40, raw: 300000, raws: 500, labels: 5000 };
const PICS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

// ---- ids and sums --------------------------------------------------------------------------------------------

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 of them, so five bits of each random byte make one without any being likelier
function newId(n = 16) { let s = ''; for (const b of crypto.getRandomValues(new Uint8Array(n))) s += LETTERS[b & 31]; return s; }
const itemId = () => newId(8);
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function sum(bytes) { let c = -1; for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
/** A short name for a text, the same on every computer. */
function hash(s) { let a = 0x811c9dc5, b = 0x9e3779b9; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 0x01000193); b = Math.imul(b ^ s.charCodeAt(i), 0x85ebca6b) ^ (b >>> 13); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---- what may be in a file -------------------------------------------------------------------------------------

const isId = (s) => typeof s === 'string' && /^[\w.~-]{1,64}$/.test(s) && s !== '__proto__';
const line = (v, most = LIMIT.value) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').slice(0, most);
const text = (v, most = LIMIT.note) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, most) : '');
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function shallow(v, deep = 12) { return !v || typeof v !== 'object' || (deep > 0 && Object.values(v).every((x) => shallow(x, deep - 1))); }
/** What this version doesn't know. It stays in the file, with its keys sorted so that the bytes are always the same. */
function rest(o, known) {
  let out = NOTHING;
  for (const k of Object.keys(o).sort()) if (!known.has(k) && k !== '__proto__' && o[k] !== undefined && shallow(o[k])) { if (out === NOTHING) out = {}; out[k] = o[k]; }
  return out;
}
const isEmpty = (v) => v === undefined || v === '' || (isMap(v) ? !Object.keys(v).length : false);

/** A value of a kind, cleaned. Parts that this version doesn't know stay. */
function value(kind, v) {
  const parts = PARTS[kind];
  if (!parts) return kind === 'own' ? text(v, LIMIT.value) : line(v);
  const out = {};
  if (!isMap(v)) { const s = line(v); if (s) out[parts[0]] = s; return out; }
  for (const k of parts) { const s = k === 'street' || k === 'more' ? text(v[k], LIMIT.value) : line(v[k]); if (s) out[k] = s; }
  return Object.assign(out, rest(v, SETS[kind]));
}
const SETS = Object.fromEntries(Object.entries(PARTS).map(([k, l]) => [k, new Set(l)]));
function item(kind, label, v, more) { return { id: itemId(), label: line(label, LIMIT.label), value: value(kind, v), ...more }; }
const ITEM = new Set(['id', 'label', 'value']);

const KNOWN = new Set(['id', 'name', ...KINDS, 'labels', 'star', 'note', 'pics', 'also', 'vcard', 'gone', 'into']);
const HEAD = new Set(['alcontacts', 'sort', 'labels', 'apart', 'came', 'seen']);
const NAMES = new Set(NAME);
const time = (v) => (Number.isSafeInteger(v) && v > 0 ? v : undefined);

/** A person with everything in place. `o` may leave out anything. People are never changed, a change makes a new one. */
function person(o = {}) {
  const p = { id: isId(o.id) ? o.id : newId(), name: {} };
  if (isMap(o.name)) { for (const k of NAME) { const s = line(o.name[k]); if (s && (k !== 'order' || s === 'first' || s === 'last')) p.name[k] = s; } Object.assign(p.name, rest(o.name, NAMES)); }
  for (const kind of KINDS) {
    const l = o[kind];
    if (!Array.isArray(l) || !l.length) { p[kind] = NONE; continue; }
    const ids = new Set(), out = [];
    for (const x of l.slice(0, LIMIT.items)) {
      if (!isMap(x)) continue;
      let id = isId(x.id) ? x.id : itemId();
      for (let n = 2; ids.has(id); n++) id = `${x.id.slice(0, 50)}-${n}`;
      const v = value(kind, x.value), label = line(x.label, LIMIT.label);
      if (isEmpty(v) && !label) continue;
      ids.add(id);
      out.push({ id, label, value: v, ...rest(x, ITEM) });
    }
    p[kind] = out.length ? out : NONE;
  }
  const names = Array.isArray(o.labels) ? [...new Set(o.labels.filter(isId))].sort() : NONE;
  p.labels = names.length ? names : NONE;
  if (o.star) p.star = 1;
  p.note = text(o.note);
  const pics = Array.isArray(o.pics) ? o.pics.filter((x) => x?.data instanceof Uint8Array && x.data.length && x.data.length <= LIMIT.pic && PICS.includes(x.type)).slice(0, LIMIT.pics) : NONE;
  p.pics = pics.length ? unique(pics.map((x) => (x.sum === undefined ? { type: x.type, data: x.data, sum: sum(x.data) } : x)), picName) : NONE;
  const also = Array.isArray(o.also) ? o.also.filter((x) => Array.isArray(x) && NAMES.has(x[0]) && line(x[1])).map((x) => [x[0], line(x[1])]) : NONE;
  p.also = also.length ? unique(also, JSON.stringify).sort((a, b) => order(JSON.stringify(a), JSON.stringify(b))) : NONE;
  const raw = Array.isArray(o.vcard) ? o.vcard.filter((s) => typeof s === 'string' && s && s.length <= LIMIT.raw).map((s) => text(s, LIMIT.raw).replace(/\n/g, ' ')).slice(0, LIMIT.raws) : NONE;
  p.vcard = raw.length ? [...new Set(raw)] : NONE;
  p.gone = time(o.gone);
  p.into = p.gone && isId(o.into) ? o.into : undefined;
  p.more = isMap(o.more) ? rest(o.more, KNOWN) : NOTHING;
  return p;
}
function unique(l, key) { const had = new Set(); return l.filter((x) => { const k = key(x); return !had.has(k) && had.add(k); }); }
const picName = (x) => `${x.type} ${x.data.length} ${x.sum}`;

function make(o = {}) { return { labels: new Map(), people: new Map(), sort: undefined, came: undefined, apart: NONE, seen: {}, more: NOTHING, ...o }; }

// ---- reading and writing ------------------------------------------------------------------------------------------

const lines = new WeakMap();
/** A person as one line. It is kept, as most people stay the same from one save to the next. */
function lineOf(p) {
  let s = lines.get(p);
  if (s !== undefined) return s;
  const o = { id: p.id };
  if (!isEmpty(p.name)) o.name = p.name;
  for (const k of KINDS) if (p[k].length) o[k] = p[k].map((x) => { const { id, label, value: v, ...more } = x; return Object.keys(more).length ? [id, label, v, more] : [id, label, v]; });
  if (p.labels.length) o.labels = p.labels;
  if (p.star) o.star = 1;
  if (p.note) o.note = p.note;
  if (p.pics.length) o.pics = p.pics.map((x) => [x.type, x.data.length, x.sum]);
  if (p.also.length) o.also = p.also;
  if (p.vcard.length) o.vcard = p.vcard;
  if (p.gone) o.gone = p.gone;
  if (p.into) o.into = p.into;
  s = JSON.stringify(Object.assign(o, p.more));
  lines.set(p, s);
  return s;
}
function write(book) {
  const all = [...book.people.values()].sort((a, b) => order(a.id, b.id)), head = { alcontacts: VERSION };
  if (book.sort) head.sort = book.sort;
  if (book.labels.size) head.labels = [...book.labels.values()].sort((a, b) => order(a.id, b.id)).map(({ id, name, ...more }) => (Object.keys(more).length ? [id, name, more] : [id, name]));
  if (book.apart.length) head.apart = book.apart;
  if (book.came) head.came = book.came;
  const seen = Object.keys(book.seen).sort();
  if (seen.length) head.seen = Object.fromEntries(seen.map((k) => [k, book.seen[k]]));
  const front = new TextEncoder().encode([JSON.stringify(Object.assign(head, book.more)), ...all.map(lineOf), '', ''].join('\n'));
  const pics = all.flatMap((p) => p.pics);
  if (!pics.length) return front;
  const out = new Uint8Array(pics.reduce((n, x) => n + x.data.length, front.length));
  out.set(front);
  let at = front.length;
  for (const x of pics) { out.set(x.data, at); at += x.data.length; }
  return out;
}
const damaged = (why) => new Error(`This address book is damaged. ${why}`);
function read(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes || 0);
  if (!bytes.length) return make();
  if (bytes.length > LIMIT.bytes) throw new Error('This address book is too large to be opened here.');
  let end = -1;
  for (let i = bytes.indexOf(10); i >= 0; i = bytes.indexOf(10, i + 1)) if (bytes[i + 1] === 10) { end = i; break; }
  let all, head;
  try { all = new TextDecoder('utf-8', { fatal: true }).decode(end < 0 ? bytes : bytes.subarray(0, end)).split('\n'); head = JSON.parse(all[0]); } catch { throw new Error('This isn’t an address book, or it is damaged.'); }
  if (!isMap(head) || !Number.isInteger(head.alcontacts)) throw new Error('This isn’t an address book.');
  if (head.alcontacts > VERSION) throw new Error('This address book was written by a newer version of Contacts. Update this one to open it.');
  if (end < 0) throw damaged('It is cut off before its end.');
  if (all.length - 1 > LIMIT.people) throw new Error('This address book has too many people to be opened here.');
  const book = make({ more: rest(head, HEAD) });
  if (head.sort === 'last' || head.sort === 'first') book.sort = head.sort;
  if (Array.isArray(head.labels)) for (const x of head.labels.slice(0, LIMIT.labels)) if (Array.isArray(x) && isId(x[0]) && line(x[1], LIMIT.label)) book.labels.set(x[0], { id: x[0], name: line(x[1], LIMIT.label), ...(isMap(x[2]) ? rest(x[2], new Set(['id', 'name'])) : {}) });
  if (isMap(head.came) && shallow(head.came)) book.came = head.came;
  if (isMap(head.seen)) for (const [k, n] of Object.entries(head.seen)) if (isId(k) && Number.isSafeInteger(n) && n > 0) book.seen[k] = n;
  let at = end + 2;
  for (let i = 1; i < all.length; i++) {
    let o;
    try { o = JSON.parse(all[i]); } catch { throw damaged(`Line ${i + 1} can’t be read.`); }
    if (!isMap(o)) throw damaged(`Line ${i + 1} isn’t a person.`);
    const pics = [];
    if (Array.isArray(o.pics)) for (const x of o.pics) {
      const [type, size, check] = Array.isArray(x) ? x : [];
      if (!Number.isSafeInteger(size) || size < 0) throw damaged('A picture has no size.');
      const data = bytes.subarray(at, at + size);
      if (data.length !== size) throw damaged('It is cut off before its end.');
      at += size;
      if (sum(data) !== check) continue; // the picture alone is broken, and everything else is still good
      pics.push({ type, data, sum: check });
    }
    for (const k of KINDS) if (Array.isArray(o[k])) o[k] = o[k].filter(Array.isArray).map((x) => ({ ...(isMap(x[3]) ? x[3] : {}), id: x[0], label: x[1], value: x[2] }));
    let p = person({ ...o, pics, more: rest(o, KNOWN) });
    if (book.people.has(p.id)) p = person({ ...p, id: `${p.id.slice(0, 40)}-${hash(all[i])}` });
    book.people.set(p.id, p);
  }
  return tidy(book, head.apart);
}
/** Takes out what points to nothing. */
function tidy(book, apart = book.apart) {
  for (const p of book.people.values()) if (p.labels.length && !p.labels.every((l) => book.labels.has(l))) book.people.set(p.id, with_(p, { labels: p.labels.filter((l) => book.labels.has(l)) }));
  const pairs = Array.isArray(apart) ? apart.filter((x) => Array.isArray(x) && x.length === 2 && x[0] !== x[1] && x.every((id) => book.people.has(id))).map((x) => (x[0] < x[1] ? [x[0], x[1]] : [x[1], x[0]])) : NONE;
  book.apart = pairs.length ? unique(pairs, (x) => x.join(' ')).sort((a, b) => order(a.join(' '), b.join(' '))) : NONE;
  return book;
}
/** The same person with something else in it. */
const with_ = (p, change) => person({ ...p, ...change });
const blank = () => write(make());

// ---- names -----------------------------------------------------------------------------------------------------------

const EAST = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー々〆・\s]+$/u, KATAKANA = /^[\p{Script=Katakana}ー・\s]+$/u;
const isEast = (s) => !!s && EAST.test(s);
/** If the family name comes first. Somebody can say so, and otherwise the letters tell. */
const familyFirst = (n) => n.order === 'last' || (n.order !== 'first' && isEast(n.last) && isEast(n.first));
function composed(n) {
  const family = familyFirst(n), core = (family ? [n.last, n.first, n.middle] : [n.first, n.middle, n.last]).filter(Boolean);
  const tight = core.length > 1 && core.every((s) => isEast(s) && !KATAKANA.test(s)), name = core.join(tight ? '' : ' ');
  const after = n.suffix ? (tight || /^(?:jr|sr|[ivx]+)\b\.?$/i.test(n.suffix) ? ' ' : name ? ', ' : '') + n.suffix : '';
  return ([n.prefix, name].filter(Boolean).join(' ') + after).trim();
}
/** What somebody is called everywhere. Without a name it is the company, an address or a number. */
function nameOf(p) { return p.name.as || composed(p.name) || p.name.nick || p.work[0]?.value.company || p.mail[0]?.value || p.tel[0]?.value || p.chat[0]?.value || ''; }
const hasName = (p) => !!(p.name.as || p.name.first || p.name.last || p.name.middle || p.name.nick);
const isCompany = (p) => !hasName(p) && !!p.work[0]?.value.company;
const soundOf = (n) => (familyFirst(n) ? [n.lastSound, n.firstSound, n.middleSound] : [n.firstSound, n.middleSound, n.lastSound]).filter(Boolean).join(' ');
/** The parts by which somebody is sorted. How it sounds only counts for letters that don't say so themselves. */
function sortParts(p, by) {
  const n = p.name, s = (k) => { const v = n[k] || ''; return n[`${k}Sound`] && isEast(v) ? n[`${k}Sound`] : v; };
  if (n.first || n.last || n.middle) return (by === 'last' || familyFirst(n) ? [s('last'), s('first'), s('middle')] : [s('first'), s('middle'), s('last')]).filter(Boolean);
  const c = p.work[0]?.value;
  return [n.as || n.nick || (c?.company && c.sound && isEast(c.company) ? c.sound : c?.company) || nameOf(p)];
}
const cutter = new Intl.Segmenter('en', { granularity: 'grapheme' });
function firstLetter(s) { for (const x of cutter.segment(s.slice(0, 40))) if (/[\p{L}\p{N}]/u.test(x.segment)) return x.segment; return ''; }
/** The letter in the circle when there is no picture. */
function initialOf(p) {
  const n = p.name, s = n.first || n.as || n.nick || n.last || p.work[0]?.value.company || p.mail[0]?.value || '', by = familyFirst(n) && n.last ? n.last : s;
  return firstLetter(by).toLocaleUpperCase().slice(0, 4);
}

const TITLES = /^(?:(?:dr|prof|med|phil|jur|rer|nat|habil|mr|mrs|ms|miss|mx|sir|dame|rev|fr|hon|capt|lt|col|gen|sgt|herr|frau|hr|fr[äa]ulein|dipl|ing|mag|m|mme|mlle|sr|sra|srta|do[nñ]a?|sig|sig\.ra|dott|dott\.ssa|avv|dhr|mevr|pan|pani|mgr|judr|mudr)\.?|dipl\.?-\S+|(?:dr|prof)\.\S+)$/i;
const AFTER = /^(?:jr|sr|ii|iii|iv|phd|ph\.d|md|m\.d|mba|msc|m\.sc|bsc|b\.sc|ma|m\.a|ba|b\.a|esq|llm|ll\.m|cpa|dds|rn|pe|obe|mbe|cbe|csc)\.?$/i, OF = /^(?:de|del|della|di|da|do|dos|das|du|la|le|van|von|vom|zu|zum|zur|der|den|ter|ten|bin|ibn|al|el|af|av|st\.?)$/i;
/** A whole name cut into its parts. Ruiz, Ana and Dr. Ana María Ruiz are both understood, and one word alone is the first name. */
function splitName(s) {
  s = line(s).replace(/\s+/g, ' ').trim();
  const out = {}, after = [], before = [];
  let l = s.split(' '), last = '';
  const comma = /^([^,]+),\s*(.+)$/.exec(s);
  if (comma) { const tail = comma[2].split(/[\s,]+/); if (tail.every((w) => AFTER.test(w))) { after.push(comma[2]); l = comma[1].split(' '); } else { last = comma[1]; l = comma[2].replace(/,/g, '').split(' '); } }
  while (l.length > 1 && TITLES.test(l[0]) && !(l.length === 2 && !/\.$/.test(l[0]) && l[0].length < 3)) before.push(l.shift());
  while (l.length > 2 - !!last && AFTER.test(l[l.length - 1])) after.unshift(l.pop());
  if (before.length) out.prefix = before.join(' ');
  if (last) { out.first = l.shift(); out.last = last; if (l.length) out.middle = l.join(' '); } else if (l.length < 2) out.first = l[0] || ''; else {
    let at = l.findIndex((w, i) => i > 0 && i < l.length - 1 && OF.test(w)); if (at < 0) at = l.length - 1;
    out.first = l[0]; if (at > 1) out.middle = l.slice(1, at).join(' '); out.last = l.slice(at).join(' ');
  }
  if (after.length) out.suffix = after.join(', ');
  return out;
}

// ---- addresses and dates as text ----------------------------------------------------------------------------------------

const CITY_FIRST = /^(?:us|usa|u\.s\.a?\.?|united states.*|ca|canada|au|australia|gb|uk|united kingdom|england|scotland|wales|ie|ireland|in|india|nz|new zealand)$/i;
/** An address in lines, with the postal code where it is usual. */
function addressLines(a) {
  const late = CITY_FIRST.test(a.country || a.cc || '') || (!a.country && !a.cc && !!a.region);
  const town = late ? [[a.city, a.region].filter(Boolean).join(', '), a.code].filter(Boolean).join(' ') : [[a.code, a.city].filter(Boolean).join(' '), a.region].filter(Boolean).join(', ');
  return [a.street, a.more, a.box && (/\d/.test(a.box) && !/[a-z]/i.test(a.box) ? `PO Box ${a.box}` : a.box), town, a.country].filter(Boolean).flatMap((s) => s.split('\n')).map((s) => s.trim()).filter(Boolean);
}
/** A date as { y, m, d }, each of which can be missing, or null if it isn't one. It is written 1990-05-03, or --05-03 without a year. */
function dateOf(s) {
  const m = /^(?:(\d{4})|-)-(\d\d)(?:-(\d\d))?$|^(\d{4})$/.exec(s || '');
  if (!m) return null;
  const y = +(m[1] || m[4]) || undefined, mo = +m[2] || undefined, d = +m[3] || undefined;
  if (mo > 12 || (m[2] && !mo) || (m[3] && !d) || d > new Date(Date.UTC(y || 2000, mo, 0)).getUTCDate()) return null;
  return { y, m: mo, d };
}
const two = (n) => String(n).padStart(2, '0');
const dateText = ({ y, m, d }) => (m ? `${y ? String(y).padStart(4, '0') : '-'}-${two(m)}${d ? `-${two(d)}` : ''}` : y ? String(y).padStart(4, '0') : '');
/** A link that may be clicked, or nothing. */
function linkOf(s) {
  const t = String(s).trim();
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[\w.-]+:\d+(?:\/|$)/.test(t) ? t : `https://${t}`); return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.') && !u.username ? u.href : null; } catch { return null; }
}

/** The labels that are offered. Any other word can be one too. For messages the label is the service. */
C.LABELS = {
  tel: ['mobile', 'home', 'work', 'main', 'work mobile', 'home fax', 'work fax', 'pager', 'other'], mail: ['home', 'work', 'other'], addr: ['home', 'work', 'other'], web: ['home page', 'work', 'blog', 'profile', 'other'],
  chat: ['Signal', 'WhatsApp', 'Matrix', 'Telegram', 'Threema', 'Jabber', 'Skype', 'Discord', 'Mastodon', 'Instagram', 'LinkedIn', 'Nostr'], date: ['birthday', 'anniversary', 'other'],
  rel: ['partner', 'spouse', 'child', 'mother', 'father', 'parent', 'sister', 'brother', 'relative', 'friend', 'manager', 'assistant', 'referred by'], work: [], own: [],
};

Object.assign(C, { blank });
C.format = { VERSION, KINDS, PARTS, NAME, LIMIT, PICS, NONE, NOTHING, KNOWN, newId, itemId, hash, sum, order, line, text, isMap, isEmpty, value, item, person, make, with: with_, unique, picName, lineOf, read, write, tidy, rest, isEast, familyFirst, composed, nameOf, hasName, isCompany, soundOf, sortParts, firstLetter, initialOf, addressLines, dateOf, dateText, linkOf, splitName, pairOf: two };
})();
