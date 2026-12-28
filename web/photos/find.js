// Finding pictures by date, name, album, caption, camera, kind and place, and the towns near which they were taken.
// Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, D = P.dates;
const SPECIAL = { ł: 'l', ø: 'o', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', ð: 'd', þ: 'th' };
const fold = (s) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[łøđßæœıðþ]/g, (c) => SPECIAL[c]);

// ---- towns -----------------------------------------------------------------------------------------------------------

let grid = null;
function towns() {
  if (grid) return grid;
  grid = new Map();
  for (const row of (P.towns || '').split('\n')) {
    const [where, ...list] = row.split(';'), [land, state] = where.split('/');
    for (const x of list) { const [name, a, b] = x.split('|'), t = { name, land, state, lat: a / 100, lon: b / 100 }, k = `${Math.floor(t.lat)} ${Math.floor(t.lon)}`; const l = grid.get(k); if (l) l.push(t); else grid.set(k, [t]); }
  }
  return grid;
}
/** How far apart two places are, in kilometres. */
function apart(a, b, c, d) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(x))); }
const known = new Map();
/** The nearest town, as { name, land, state, km }, or null if there is none within 150 km. */
function near(lat, lon) {
  if (lat === null || lat === undefined) return null;
  const key = `${lat.toFixed(2)} ${lon.toFixed(2)}`;
  if (known.has(key)) return known.get(key);
  let best = null, km = 150;
  const wide = Math.min(180, Math.ceil(1.4 / Math.max(0.02, Math.cos(Math.min(89, Math.abs(lat) + 1.4) * Math.PI / 180))));
  for (let y = Math.floor(lat - 1.4); y <= Math.floor(lat + 1.4); y++) for (let x = Math.floor(lon) - wide; x <= Math.floor(lon) + wide; x++)
    for (const t of towns().get(`${y} ${((x + 180) % 360 + 360) % 360 - 180}`) || []) { const n = apart(lat, lon, t.lat, t.lon); if (n < km) { km = n; best = t; } }
  const out = best && { name: best.name, land: best.land, state: best.state, km: Math.round(km) };
  if (known.size > 50000) known.clear();
  known.set(key, out);
  return out;
}
/** Where that is in words. Further away than a town reaches it says so. */
const placeName = (t) => (t ? `${t.km > 25 ? 'Near ' : ''}${t.name}` : '');
const placeFull = (t) => (t ? `${t.km > 25 ? `${t.km} km from ` : ''}${t.name}, ${t.state ? `${t.state}, ` : ''}${t.land}` : '');

// ---- kinds ------------------------------------------------------------------------------------------------------------

const KINDS = [
  [/^(?:videos?|films?|movies?|clips?)$/, 'Videos', (x) => x.video],
  [/^(?:photos?|pictures?|images?)$/, 'Pictures', (x) => !x.video],
  [/^(?:screenshots?|screen shots?)$/, 'Screenshots', (x) => x.fact?.kind === 'screen'],
  [/^(?:favou?rites?|starred)$/, 'Favourites', (x) => x.star],
  [/^(?:archived?)$/, 'Archived', (x) => x.hide],
  [/^(?:edited)$/, 'Edited', (x) => x.edited],
  [/^(?:panoramas?)$/, 'Panoramas', (x) => x.fact?.w > 2.2 * x.fact?.h],
  [/^(?:undated)$/, 'Without a date of their own', (x) => x.how === P.HOW.file || !x.how],
  [/^(?:gifs?|animations?)$/, 'GIF', (x) => /\.gif$/i.test(x.name)],
  [/^(?:duplicates?|copies)$/, 'Exact copies', (x, more) => !!more.twin],
  [/^(?:albumless)$/, 'Not in an album', (x, more) => !!more.loose],
  [/^(?:heic|heif)$/, 'HEIC', (x) => /\.hei[cf]$/i.test(x.name)],
];

/** What somebody typed, as { dates, kinds, words, chips }. Each word has to be somewhere, and one of the dates has to fit. */
function parse(query, now) {
  const { dates, rest } = D.find(query, now), kinds = [], quoted = [];
  const left = rest.replace(/\b(?:not in (?:an|any) album|(?:in )?no album|without (?:an )?album)\b/gi, ' albumless ').replace(/\bexact copies\b/gi, ' copies ').replace(/"([^"]+)"/g, (m, s) => { quoted.push(fold(s)); return ' '; }).split(/[\s,]+/).filter((w) => w && !/^(?:in|from|at|of|the|and|with|near|on|my)$/.test(w));
  // Several words can be one kind.
  const words = [];
  for (let i = 0; i < left.length; i++) {
    const two = `${left[i]} ${left[i + 1] || ''}`, k2 = left[i + 1] && KINDS.find(([r]) => r.test(two)), k = k2 || KINDS.find(([r]) => r.test(left[i]));
    if (k) { kinds.push(k); if (k2) i++; } else words.push(fold(left[i]));
  }
  return { dates, kinds, words: [...quoted, ...words], chips: [...dates.map((d) => d.name), ...kinds.map((k) => k[1])] };
}
/** All the words of a picture. `albums` are the names of those it is in. */
function wordsOf(x, albums = []) {
  const t = near(x.lat, x.lon);
  return fold(`${x.name} \n${x.note || ''} \n${albums.join(' \n')} \n${x.fact?.camera || ''} \n${t ? `${t.name} ${t.state || ''} ${t.land}` : ''} \n${x.folder || ''}`);
}
/** If a picture fits. A word counts from the beginning of a word, except in names of files, where there are no gaps. */
function hits(q, x, text, more = {}) {
  if (q.dates.length) {
    const spans = q.dates.filter((d) => !d.months && !d.days), again = q.dates.filter((d) => d.months || d.days);
    if ((spans.length && !spans.some((d) => D.fits(d, x.t))) || (again.length && !again.some((d) => D.fits(d, x.t)))) return false;
  }
  if (!q.kinds.every(([, , f]) => f(x, more))) return false;
  return q.words.every((w) => { for (let i = -1; (i = text.indexOf(w, i + 1)) >= 0;) if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]) || i < x.name.length) return true; return false; });
}
/** Files with exactly the same content, as a list for each content that is there more than once. */
function copies(list) {
  const by = new Map();
  for (const x of list) if (x.is && x.size) { const k = `${x.is} ${x.size}`, l = by.get(k); if (l) l.push(x); else by.set(k, [x]); }
  return [...by.values()].filter((l) => l.length > 1);
}
P.finding = { copies, fold, near, apart, placeName, placeFull, parse, wordsOf, hits, KINDS };
})();
