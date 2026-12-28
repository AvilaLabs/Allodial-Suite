// What came out of Google Photos. Beside each picture there is a small JSON file with its date, place, caption and more, under a
// name that is cut off, numbered or missing in many ways. This finds out which belongs to which. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format;
const fold = (s) => s.normalize('NFC').toLowerCase();
/** What Google adds to the name of an edited copy, in the languages that are known. */
const EDITED = ['-edited', '-effects', '-smile', '-mix', '-collage', '-bearbeitet', '-modifié', '-modifiée', '-editado', '-editada', '-modificato', '-modificata', '-bewerkt', '-redigerad', '-redigeret', '-redigert', '-edytowane', '-muokattu', '-upraveno', '-szerkesztve', '-düzenlendi', '-отредактировано', '-изменено', '-編集済み', '-已修改', '-已编辑', '-수정됨'].map((s) => s.normalize('NFC'));
/** The folders for years, which are no albums. */
const YEAR = /^(?:photos from|fotos von|fotos aus|photos de|photos du|fotos de|fotos del|foto del|foto dal|foto uit|foto['’]s uit|foton från|bilder fra|billeder fra|zdjęcia z|kuvat vuodelta|fotky z|fotografie z|fényképek|фото за|фотографии,? за|fotoğraflar)\s*(?:19|20)\d\d(?:[^\d\p{L}]*|\s*г\.?)$|^(?:19|20)\d\d\s*(?:年の写真|年的照片|년의 사진|년 사진)$/iu;
const WORD = 'supplemental-metadata';

/** The name of a JSON file without what Google added, as { base, n }. */
function jsonName(name) {
  let s = name.replace(/\.json$/i, ''), n = 0;
  const m = /\((\d+)\)$/.exec(s);
  if (m && s.length > m[0].length) { n = +m[1]; s = s.slice(0, m.index); }
  const dot = s.lastIndexOf('.'), end = s.slice(dot + 1);
  // Names are cut off after 46 letters, somewhere in this word or before it.
  if (dot > 0 && WORD.startsWith(end) && (end.length > 2 || name.length >= 45)) s = s.slice(0, dot);
  return { base: fold(s), n, cut: name.replace(/\(\d+\)(?=\.json$)/i, '').length >= 50 };
}
/** The name of a picture without its number and what was added to an edited one. */
function pictureName(name) {
  const dot = name.lastIndexOf('.'), end = dot > 0 ? name.slice(dot) : ''; let s = dot > 0 ? name.slice(0, dot) : name, n = 0, edited = false;
  const m = /\((\d+)\)$/.exec(s);
  if (m && m.index > 0) { n = +m[1]; s = s.slice(0, m.index); }
  const low = fold(s);
  for (const w of EDITED) {
    if (low.endsWith(w)) { edited = true; s = s.slice(0, -w.length); break; }
    // This is cut off too when the name is long.
    if (name.length >= 45) { const i = low.lastIndexOf('-'); if (i > 30 && low.length - i > 1 && w.startsWith(low.slice(i))) { edited = true; s = s.slice(0, i); break; } }
  }
  return { stem: fold(s), base: fold(s + end), n, edited };
}
const number = (v) => { const n = typeof v === 'string' || typeof v === 'number' ? +v : NaN; return Number.isFinite(n) ? n : null; };
/** What a JSON file says about a picture, or null if it is about something else. */
function about(o) {
  if (!F.isMap(o) || !F.isMap(o.photoTakenTime)) return null;
  const at = (g) => (F.isMap(g) && (number(g.latitude) || number(g.longitude)) ? F.place([number(g.latitude), number(g.longitude)]) : undefined), t = number(o.photoTakenTime.timestamp);
  return { title: typeof o.title === 'string' ? o.title : '', t: t !== null && Math.abs(t) < 1e10 ? Math.round(t) : null, note: F.text(o.description).trim(), star: o.favorited === true, hide: o.archived === true, gone: o.trashed === true, place: at(o.geoData) || at(o.geoDataExif) };
}
const isAlbum = (o) => F.isMap(o) && !o.photoTakenTime && typeof o.title === 'string' && ('date' in o || 'access' in o || 'description' in o || Object.keys(o).length <= 3);

/**
 * `pictures` and `jsons` are what came, each with a `path` such as `Takeout/Google Photos/Coast/a.jpg`, and a JSON file with what
 * is in it as `json`. Gives a Map from each picture to { about, album, edited }, and how many descriptions had no picture.
 */
function match(pictures, jsons) {
  const dirs = new Map(), dirOf = (path) => { const at = path.lastIndexOf('/'), k = fold(at < 0 ? '' : path.slice(0, at)); let d = dirs.get(k); if (!d) dirs.set(k, (d = { name: at < 0 ? '' : path.slice(path.lastIndexOf('/', at - 1) + 1, at), pictures: [], jsons: [], album: null })); return d; };
  const last = (path) => path.slice(path.lastIndexOf('/') + 1);
  let takeout = false;
  for (const p of pictures) dirOf(p.path).pictures.push({ p, name: last(p.path), ...pictureName(last(p.path)) });
  for (const j of jsons) {
    const a = about(j.json), d = dirOf(j.path);
    if (a) { takeout = true; d.jsons.push({ about: a, used: false, title: fold(a.title), ...jsonName(last(j.path)) }); } else if (isAlbum(j.json)) { takeout = true; const title = F.line(j.json.title).trim(); d.album = { name: title || d.name, note: F.text(j.json.description).trim() }; }
  }
  const out = new Map(); let alone = 0;
  for (const d of dirs.values()) {
    const by = new Map();
    for (const j of d.jsons) { const k = `${j.base} ${j.n}`; if (!by.has(k)) by.set(k, j); }
    const cut = d.jsons.filter((j) => j.cut), titles = new Map(), stems = new Map();
    for (const j of d.jsons) { if (!titles.has(j.title)) titles.set(j.title, j); const s = j.base.replace(/\.[^.]*$/, ''); if (!stems.has(`${s} ${j.n}`)) stems.set(`${s} ${j.n}`, j); }
    const album = d.album && !YEAR.test(d.album.name) && !YEAR.test(d.name) ? d.album : null;
    for (const x of d.pictures) {
      const j = by.get(`${x.base} ${x.n}`) || by.get(`${fold(x.name)} 0`) || cut.find((c) => c.n === x.n && c.base.length > 20 && x.base.startsWith(c.base)) || stems.get(`${x.stem} ${x.n}`) || (x.n ? null : titles.get(x.base));
      if (j) j.used = true;
      out.set(x.p, { about: j?.about || null, album, edited: x.edited });
    }
    alone += d.jsons.filter((j) => !j.used).length;
  }
  return { found: out, takeout, alone };
}
/**
 * What has to be written down about a picture because the file doesn't say it. `fact` is what the file says. A date that differs
 * by more than a time zone was corrected by somebody.
 */
function toKeep(a, fact) {
  if (!a) return {};
  const out = { ...(a.note && { note: a.note }), ...(a.star && { star: 1 }), ...(a.hide && { hide: 1 }) }, { HOW } = P;
  if (a.t !== null) {
    const off = fact.how === HOW.picture ? Math.abs(fact.t - a.t) > 15 * 3600 : fact.how === HOW.video ? Math.abs(fact.t - a.t) > 90000 : fact.how === HOW.name ? fact.day || Math.abs(fact.t - a.t) > 15 * 3600 : true;
    if (off) out.when = P.dates.toText(P.dates.here(a.t));
  }
  if (a.place && fact.lat === null) out.place = a.place;
  return out;
}
P.takeout = { match, toKeep, jsonName, pictureName, about, YEAR };
})();
