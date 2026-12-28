// What Drive asks for without opening Photos, and which files are pictures at all. Nothing here touches the page.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format;
const KINDS = { jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', '3gp': 'video/3gpp', mkv: 'video/x-matroska' };
const ending = (name) => (/\.([a-z0-9]{1,10})$/i.exec(name) || [])[1]?.toLowerCase() || '';
/** 'image' or 'video', or null if a file with this name is something else. */
const kindOf = (name) => KINDS[ending(name)]?.split('/')[0] || null;
const count = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const size = (b) => { if (b < 1000) return `${b} bytes`; const [n, u] = b < 1e6 ? [b / 1e3, 'KB'] : b < 1e9 ? [b / 1e6, 'MB'] : [b / 1e9, 'GB']; return `${n < 10 ? n.toFixed(1).replace('.0', '') : Math.round(n)} ${u}`; };

function preview(bytes) {
  const doc = F.read(bytes), albums = [...doc.albums.values()].sort((a, b) => (b.made || 0) - (a.made || 0) || F.order(a.id, b.id)), stars = [...doc.pics.values()].filter((p) => p.star).length;
  const paras = albums.slice(0, 6).map((a) => `${a.name || 'Album'}, ${a.pics.size}`);
  if (stars) paras.push(count(stars, 'favourite'));
  return { title: 'Photos', paras: paras.length ? paras : ['Your pictures by date, and in albums'] };
}
function text(bytes) { const doc = F.read(bytes); return [...[...doc.albums.values()].flatMap((a) => [a.name, a.note]), ...[...doc.pics.values()].map((p) => p.note)].filter(Boolean).join('\n'); }
Object.assign(P, { blank: () => F.write(F.make()), preview, text, imports: {}, exports: {}, given: { KINDS, ending, kindOf, count, size } });
/** What there is to see in Drive's made-up files: an album with the pictures that have these ids. */
P.sample = (ids) => { const F = P.format, doc = F.make(); doc.albums.set('sampleseaside', F.joined(F.album({ id: 'sampleseaside', name: 'By the sea', made: 1760000000000 }), ids)); doc.pics.set(ids[0], F.pic({ id: ids[0], star: 1, note: 'Before anybody else was up' })); return F.write(doc); };
})();
