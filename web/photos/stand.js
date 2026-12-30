// A Drive in memory, for Photos on a page of its own and for the tests. It has the same object as drive.js gives, with files that
// are only there until the page is closed.
'use strict';

/** `slow` is how long everything takes, in milliseconds. */
Photos.stand = (start = [], { slow = 0, keeps = 30, readonly = false } = {}) => {
  const files = new Map(), dirs = new Map(), ears = new Set(), { kindOf } = Photos.given, wait = () => new Promise((r) => setTimeout(r, slow));
  let n = 0, down = null; const tell = () => { for (const f of ears) f(); };
  const hashed = async (b) => (await Photos.unzip.hash(b) || `none ${++n}`).slice(0, 16), put = async (f, blob, act, name = f.name) => { if (typeof blob === 'function') blob = await blob(); const v = { blob, name, size: blob.size, t: Date.now(), act, is: '', n: ++n, gone: false }; f.v.push(v); f.name = name; f.gone = false; v.is = await hashed(blob); if (slow) await wait(); tell(); };
  const cur = (f) => f.v.at(-1), file = (id) => { const f = files.get(id); if (!f) throw new Error('This file isn’t in Drive any more.'); return f; };
  const folder = (parent, name) => { for (const [id, d] of dirs) if (d.parent === parent && d.name === name) return id; const id = `d${++n}`; dirs.set(id, { name, parent }); return id; }, up = (id) => (id ? [...up(dirs.get(id).parent), id] : []);
  const free = (parent, name) => { const had = new Set([...files.values()].filter((f) => !f.gone && f.parent === parent).map((f) => f.name)), dot = name.lastIndexOf('.'); let to = name; for (let i = 2; had.has(to); i++) to = `${name.slice(0, dot)} (${i})${name.slice(dot)}`; return to; };
  const make = (path, name, blob, o = {}) => { const parent = path.reduce((p, x) => folder(p, x), null), f = { id: o.id || `p${++n}`, name: o.exact ? name : free(parent, name), parent, v: [], gone: false, time: o.time || Date.now() }; files.set(f.id, f); if (o.is) { f.v.push({ blob, name: f.name, size: o.size ?? blob.size, t: f.time, act: 'added', is: o.is, n: ++n }); return { id: f.id, name: f.name, done: Promise.resolve() }; } return { id: f.id, name: f.name, done: put(f, blob, 'added') }; };
  const mine = (id, blob) => put(file(id), blob, 'edited');
  for (const s of start) make(s.path || [], s.name, s.blob, { exact: true, ...s });
  const drive = {
    readonly, keeps, files, has: (id) => files.has(id), fail: (why) => { down = why; }, gets: 0,
    list: () => { const out = []; for (const f of files.values()) if (!f.gone && f.v.length && kindOf(f.name)) { const d = up(f.parent); out.push({ id: f.id, name: f.name, size: cur(f).size, time: f.time, is: cur(f).is, dirs: d, folder: f.parent ? dirs.get(f.parent).name : '', state: 'safe' }); } return out; },
    folderName: (id) => up(id).map((d) => dirs.get(d).name).join(' / '), watch: (f) => { ears.add(f); return () => ears.delete(f); }, look: tell,
    get: async (id) => { drive.gets++; if (slow) await wait(); if (down) throw Object.assign(new Error(down), { later: true }); const b = cur(file(id)).blob; return typeof b === 'function' ? b() : b; },
    adder: () => ({ add: (path, name, blob) => make(path, name, blob), done: tell }),
    save: (id, blob, name) => { const f = file(id); return put(f, blob, 'edited', name || f.name); },
    remove: async (ids) => { for (const id of ids) file(id).gone = true; tell(); }, bringBack: async (ids) => { for (const id of ids) file(id).gone = false; tell(); }, forget: (id) => { files.delete(id); tell(); },
    versions: (id) => file(id).v.map(({ t, is, size, act, name }) => ({ t, is, size, act, name })),
    back: (id, is) => { const f = file(id), v = f.v.findLast((x) => x.is === is); if (!v) throw new Error('The version from before isn’t there any more.'); return put(f, v.blob, 'put back', v.name); },
    own: {
      list: (end) => [...files.values()].filter((f) => !f.gone && f.v.length && f.name.endsWith(`.${end}`)).map((f) => ({ id: f.id, name: f.name, size: cur(f).size, n: cur(f).n })),
      read: async (id) => { if (slow) await wait(); const { blob, n } = cur(file(id)); return { blob, n }; }, write: async (id, bytes) => { await mine(id, new Blob([bytes])); return cur(file(id)).n; }, make: async (name, bytes) => { const x = make(['Previews of Photos'], name, new Blob([bytes])); await x.done; return { id: x.id, n: cur(file(x.id)).n }; }, remove: async (ids) => { for (const id of ids) file(id).gone = true; tell(); },
    },
  };
  return drive;
};
/** Made-up pictures over some years, each a real JPEG that is drawn when somebody asks for it. */
Photos.madeUp = (many = 60, seed = 1) => {
  const names = ['Pixel 8', 'NIKON D750', 'Pixel 8', 'iPhone 13'], places = [[38.78, -9.5], [47.37, 8.54], [57.4, -5.5], [44.1, 9.7], [40.71, -74.0], null, null], out = []; let t = Date.UTC(2026, 10, 14, 15, 20) / 1000, left = 0, where = null, r = seed * 7919 >>> 0; const rnd = () => ((r = Math.imul(r ^ (r >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 2 ** 32);
  for (let i = 0; i < many; i++) {
    if (!left) { left = 1 + Math.floor(rnd() ** 2 * 14); t -= Math.floor((0.5 + rnd() * 26) * 86400 * Math.min(1, 700 / many)); where = places[Math.floor(rnd() * places.length)]; }
    left--; t -= Math.floor(rnd() * 2400); const d = new Date(t * 1000).toISOString().replace(/[-:]/g, '').slice(0, 15).replace('T', '_'), s = Math.floor(rnd() * 900), camera = names[Math.floor(rnd() * 4)], when = t; let made = null;
    const spot = where && where.map((x) => x + (rnd() - 0.5) / 60), blob = () => (made ||= Photos.drawn(photo(s), s, 0, { date: when, camera, place: spot }));
    out.push({ id: `m${i}`, path: ['Photos', String(new Date(t * 1000).getUTCFullYear())], name: `IMG_${d}.jpg`, blob, size: 2e6 + Math.floor(rnd() * 3e6), is: `m${i}s${s}`.padEnd(16, 'x').slice(0, 16), time: t * 1000 });
  }
  return out;
};
