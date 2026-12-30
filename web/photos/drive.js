// The side of Drive: what Photos gets to see of it. docs/PHOTOS.md describes the object. For files that are made up it draws the
// pictures, so that there is something to look at. Everything here uses what app.js has.
'use strict';

Photos.drive = (self, { readonly = false } = {}) => {
  const { kindOf } = Photos.given, FOLDER = 'Previews of Photos', ears = new Set(), made = new Map();
  const file = (id) => { const f = S.files.get(id); if (!f) throw new Error('This file isn’t in Drive any more.'); return f; };
  const tell = () => { for (const f of ears) f(); };
  let drawing = 0;
  const draw = () => { drawing ||= setTimeout(() => { drawing = 0; if (!document.querySelector('dialog.viewer[open]') || S.files.size < 3000) render(); }, 250); };
  /** What was changed is shown, and if it didn't work the one who asked for it hears of it. */
  const act = (list, what) => { const done = change(list, what); draw(); tell(); return Promise.resolve(done); };
  const small = (f, v) => v.body?.hash?.slice(0, 16) || (real ? '' : `made up ${v.body?.seed ?? v.body?.n ?? 0}`.slice(0, 16));
  // Which version it is. One that is still being saved has no number yet.
  const which = (v) => v.ver || v.made || (real ? undefined : v.body?.n ?? v.t);
  const bodyOf = (blob) => (real ? real.withFile(blob) : { blob, url: URL.createObjectURL(blob), n: Math.random() });

  /** Which folders are there, and each with those above it. */
  function folders() {
    const known = new Map([[null, []]]);
    const up = (id, deep = 0) => {
      if (known.has(id)) return known.get(id);
      const f = S.files.get(id), v = f && cur(f); known.set(id, null);
      const above = !v || v.gone || deep > 50 ? null : up(v.parent, deep + 1), all = above && [...above, id];
      known.set(id, all);
      return all;
    };
    return up;
  }
  async function made_up(f, v) {
    if (v.body.blob) return v.body.blob;
    if (f.type === 'video') throw new Error('This video is only made up, so there is nothing to play.');
    if (v.body.seed === undefined) throw new Error('This one is only made up.');
    const key = `${f.id} ${v.body.seed}`;
    if (!made.has(key)) made.set(key, Photos.drawn(photo(v.body.seed), v.body.seed, v.t));
    return made.get(key);
  }
  const get = async (f, v, progress) => (real ? real.blob(v, progress) : made_up(f, v));
  /** Many at once would each look for a free name among all files, so the names are only collected once. */
  function names() {
    const taken = new Map();
    for (const f of S.files.values()) { const v = cur(f); if (v && !v.gone) { let s = taken.get(v.parent); if (!s) taken.set(v.parent, (s = new Map())); s.set(v.name, f.id); } }
    return {
      folder(parent, name) { const id = taken.get(parent)?.get(name); return id && isFolder(S.files.get(id)) ? id : null; },
      free(parent, name) {
        let s = taken.get(parent); if (!s) taken.set(parent, (s = new Map()));
        const dot = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length; let to = name;
        for (let i = 2; s.has(to); i++) to = `${name.slice(0, dot)} (${i})${name.slice(dot)}`;
        return to;
      },
      put(parent, name, id) { let s = taken.get(parent); if (!s) taken.set(parent, (s = new Map())); s.set(name, id); },
    };
  }
  const typeOf = (name) => (real ? real.typeOf(name) : programFor(name) || kindOf(name) || 'zip'), idOf = () => (real ? real.newId() : `n${Math.random().toString(36).slice(2)}`);
  function create(at, name, parent, blob) {
    const to = at.free(parent, name), f = { id: idOf(), type: blob ? typeOf(to) : 'folder', v: [], sync: { state: 'safe' } };
    S.files.set(f.id, f); at.put(parent, to, f.id);
    const done = Promise.resolve(change([[f, { name: to, parent, gone: false, body: blob ? bodyOf(blob) : undefined, size: blob ? blob.size : 0 }]], 'added'));
    done.catch(() => {});
    return { id: f.id, name: to, done };
  }
  const beside = () => (cur(self) && !cur(self).gone ? cur(self).parent : null);

  return {
    readonly,
    get keeps() { return S.keep; },
    has: (id) => S.files.has(id),
    list() {
      const up = folders(), out = [];
      for (const f of S.files.values()) {
        const v = cur(f);
        if (!v || v.gone || f.side || f.type === 'folder' || !kindOf(v.name)) continue;
        const dirs = up(v.parent);
        if (!dirs) continue;
        const e = { id: f.id, name: v.name, size: v.size, time: f.v[0].t, is: small(f, v), dirs, folder: v.parent ? cur(S.files.get(v.parent)).name : '', state: f.sync.state };
        out.push(e);
      }
      return out;
    },
    folderName: (id) => { const p = pathAt(S.files, id, Infinity); return p ? p.map((x) => x.v.name).join(' / ') : ''; },
    watch(f) { ears.add(f); return () => ears.delete(f); },
    look: tell,
    get: (id, progress) => { const f = file(id); return get(f, cur(f), progress); },
    /** Puts files into folders, which are made if they aren't there. Gives { id, name, done } for each. */
    adder() { const at = names(); return { add(path, name, blob) { let parent = null; for (const n of path) parent = at.folder(parent, n) || create(at, n, parent, null).id; const x = create(at, name, parent, blob); draw(); return x; }, done: tell }; },
    save(id, blob, name) { const f = file(id), v = cur(f); return act([[f, { ...(v.gone ? home(f) : {}), body: bodyOf(blob), size: blob.size, ver: null, ...(name && name !== v.name && { name: freeName(name, v.parent, f) }) }]], 'edited'); },
    rename(id, name) { const f = file(id); return act([[f, { name: freeName(name, cur(f).parent, f) }]], 'renamed'); },
    remove: (ids) => act(ids.filter((id) => S.files.has(id)).map((id) => [file(id), { gone: true }]), 'deleted'),
    bringBack: (ids) => act(ids.filter((id) => S.files.has(id)).map((id) => [file(id), home(file(id))]), 'brought back'),
    versions(id) { const f = file(id); return f.v.filter((v) => !v.gone && v.body).map((v) => ({ t: v.t, is: small(f, v), size: v.size, act: v.act, name: v.name })); },
    /** Goes back to the newest version with this content. */
    back(id, is) { const f = file(id), v = f.v.findLast((x) => !x.gone && x.body && small(f, x) === is); if (!v) throw new Error('The version from before isn’t there any more.'); return act([[f, { ...(cur(f).gone ? home(f) : {}), body: v.body, size: v.size, ver: v.ver, name: v.name === cur(f).name ? v.name : freeName(v.name, cur(f).parent, f) }]], 'put back'); },
    // `n` says which version it is. Whoever writes says which one that goes on from, as the newest may be one that nobody here has read.
    own: {
      list(ending) { const up = folders(), out = []; for (const f of S.files.values()) { const v = cur(f); if (v && !v.gone && !f.side && f.id !== self.id && v.name.endsWith(`.${ending}`) && up(v.parent)) out.push({ id: f.id, name: v.name, size: v.size, n: which(v) }); } return out; },
      async read(id) { const f = file(id), v = cur(f), n = which(v); return { blob: await get(f, v), n }; },
      async write(id, bytes, on) { const f = file(id), made = await change([[f, { body: bodyOf(new Blob([bytes])), size: bytes.length, ver: null, on: f.waiting ? 'mine' : on, goesOn: true }]], 'edited'); return made?.[id] ?? which(cur(f)); },
      async make(name, bytes) { const at = names(), parent = at.folder(beside(), FOLDER) || create(at, FOLDER, beside(), null).id, x = create(at, name, parent, new Blob([bytes])), made = await x.done; draw(); return { id: x.id, n: made?.[x.id] ?? which(cur(file(x.id))) }; },
      remove: (ids) => act(ids.filter((id) => S.files.has(id)).map((id) => [file(id), { gone: true }]), 'deleted'),
    },
  };
};
/** A made-up picture as a file, with a date, a camera and a place like a real one. */
Photos.drawn = async (url, seed, time, says) => {
  const img = new Image(); img.src = url; await img.decode();
  const tall = seed % 5 === 3, [w, h] = tall ? [1000, 1500] : seed % 4 === 1 ? [1600, 900] : [1500, 1000], c = new OffscreenCanvas(w, h), k = Math.max(w / 960, h / 640);
  c.getContext('2d').drawImage(img, (w - 960 * k) / 2, (h - 640 * k) / 2, 960 * k, 640 * k);
  const places = [[38.78, -9.5], [47.37, 8.54], [57.4, -5.5], [44.1, 9.7]], t = Photos.dates.here(Math.floor(time / 1000)) - 5 * 86400 + (seed * 3571) % 30000;
  return Photos.writer.withExif(await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 }), Photos.writer.fresh(says || { date: t, camera: ['Pixel 8', 'NIKON D750'][seed % 2], place: places[(seed >> 2) % places.length] }));
};
