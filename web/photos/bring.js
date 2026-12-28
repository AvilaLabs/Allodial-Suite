// Pictures that come in: files, whole folders, and what Google Photos gives out as zip files. What is in Drive already doesn't come
// twice, and in the end it says what came in and what didn't.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, D = P.dates, { kindOf, count, ending } = P.given, { button, dialog } = P.ui;
const AT_ONCE = 3, HOLD = 6, TOP = 'Photos';

/** Everything that was dropped, with the folders it is in, as [{ path, file }]. */
async function dropped(data) {
  const roots = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean), plain = [...data.files], out = [];
  if (!roots.some((e) => e.isDirectory)) return plain.map((file) => ({ path: file.name, file }));
  const walk = async (e, path) => {
    if (e.isFile) { out.push({ path: `${path}${e.name}`, file: await new Promise((ok, no) => e.file(ok, no)) }); return; }
    const r = e.createReader();
    for (let some; (some = await new Promise((ok, no) => r.readEntries(ok, no))).length;) for (const k of some) await walk(k, `${path}${e.name}/`);
  };
  for (const e of roots) await walk(e, '');
  return out;
}
const chosen = (files) => [...files].map((file) => ({ path: file.webkitRelativePath || file.name, file }));

class Bring {
  constructor(app) { Object.assign(this, { app, lib: app.lib, drive: app.drive, total: 0, done: 0, stopped: false, said: 'Looking at the files', out: { came: [], had: 0, bin: 0, others: 0, bad: [], undated: 0, alone: 0, albums: new Map(), zips: 0 } }); }
  tell(s) { if (s !== undefined) this.said = s; this.app.status(); }
  stop() { this.stopped = true; this.tell('Stopping'); }

  async run(list) {
    const { out } = this, pictures = [], jsons = [];
    for (const { path, file } of list) {
      if (this.stopped) break;
      if (ending(path) === 'zip') {
        this.tell(`Opening ${file.name}`);
        try { for (const e of await P.unzip.list(file)) this.sort(e.name, { size: e.size, time: e.time, get: e.open }, pictures, jsons); out.zips++; } catch (e) { out.bad.push([file.name, e.message]); }
      } else this.sort(path, { size: file.size, time: file.lastModified, get: async () => file }, pictures, jsons);
    }
    this.tell('Reading the descriptions');
    for (let i = 0; i < jsons.length && !this.stopped; i += 40) await Promise.all(jsons.slice(i, i + 40).map(async (j) => { try { j.json = JSON.parse(await (await j.get()).text()); } catch { j.json = null; } }));
    const m = P.takeout.match(pictures, jsons.filter((j) => j.json));
    this.takeout = m.takeout; out.alone = m.alone;
    this.total = pictures.length; this.tell('');
    const have = new Map(); for (const it of this.drive.list()) if (it.is) have.set(it.is, it.id);
    for (const [is, id] of this.app.brought) if (this.lib.items.has(id)) have.set(is, id);
    this.have = have; this.adder = this.drive.adder(); this.coming = new Set(); this.says = [];
    const next = async () => { for (let p; !this.stopped && (p = pictures.shift());) { try { await this.one(p, m.found.get(p)); } catch (e) { out.bad.push([p.path.split('/').at(-1), e.message]); } this.done++; this.tell(''); } };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    await Promise.all(this.coming);
    this.adder.done?.(); this.lib.refresh();
    this.finish();
    return out;
  }
  sort(path, o, pictures, jsons) {
    const name = path.split('/').at(-1);
    if (/^(?:\.|__MACOSX|Thumbs\.db$|desktop\.ini$)/i.test(name) || /(?:^|\/)__MACOSX\//.test(path)) return;
    if (kindOf(name)) pictures.push({ path, name, ...o }); else if (ending(name) === 'json' && o.size < 2e6) jsons.push({ path, ...o }); else if (!/\.html?$/i.test(name)) this.out.others++;
  }
  async one(p, { about, album } = {}) {
    const { out } = this;
    if (about?.gone) { out.bin++; return; }
    const blob = await p.get();
    if (!blob.size) throw new Error('It is empty.');
    const is = (await P.unzip.hash(blob))?.slice(0, 16) || '';
    // The same picture can come twice at the same moment, so who is first says so before anything is waited for.
    const id0 = is ? await this.have.get(is) : null;
    let id = id0, fact;
    if (id) { out.had++; fact = this.lib.facts.facts.get(id) || P.fact({ id, how: 1, t: about?.t ?? 0, lat: 0, lon: 1 }); } else {
      let tell; if (is) this.have.set(is, new Promise((r) => (tell = r)));
      try {
        while (this.coming.size >= HOLD) await Promise.race(this.coming);
        const s = await P.looking.study(blob, p.name), first = P.looking.factOf({ id: 'x', name: p.name, time: p.time || Date.now(), is }, s), t = about?.t !== null && about?.t !== undefined && first.how !== P.HOW.picture ? D.here(about.t) : P.wallOf(first);
        if (first.how === P.HOW.file && !about) out.undated++;
        const made = this.adder.add(this.folder(p.path, t), p.name, blob);
        id = made.id; fact = { ...first, id }; out.came.push(id);
        const done = made.done.catch((e) => { out.bad.push([p.name, e.message]); out.came = out.came.filter((x) => x !== id); }).finally(() => this.coming.delete(done)); this.coming.add(done);
        this.lib.met({ id, name: made.name, time: p.time || Date.now(), is }, s, is);
        if (is) { this.have.set(is, id); this.app.brought.set(is, id); }
        tell?.(id);
      } catch (e) { this.have.delete(is); tell?.(null); throw e; }
    }
    this.says.push({ id, keep: P.takeout.toKeep(about, fact), album });
  }
  /** Loose pictures and those from Google go into a folder for the year, and folders stay as they are. */
  folder(path, t) { const dirs = path.split('/').slice(0, -1).filter((d) => d && d !== '..' && d !== '.').map((d) => F.line(d, 120)); return this.takeout || !dirs.length ? [TOP, D.said.year(t)] : dirs[0] === TOP ? dirs : [TOP, ...dirs]; }
  /** Captions, dates and albums, in one step that can be undone together with the pictures. */
  finish() {
    const { book } = this.app, pics = new Map(), albums = new Map(), byName = new Map([...book.doc.albums.values()].map((a) => [a.name, a]));
    for (const { id, keep, album } of this.says) {
      if (!this.drive.has(id)) continue;
      const p = pics.get(id) || book.pic(id), to = F.pic({ ...p, note: p.note || keep.note, star: p.star || keep.star, hide: p.hide || keep.hide, when: p.when || keep.when, place: p.place || keep.place });
      if (F.lineOf(to) !== F.lineOf(p)) pics.set(id, to);
      if (album) { const a = byName.get(album.name) || F.album({ id: F.newId(), name: album.name, note: album.note, made: Date.now() }), b = F.joined(a, [id]); byName.set(album.name, b); albums.set(b.id, b); }
    }
    for (const a of albums.values()) this.out.albums.set(a.name, a.pics.size);
    const ids = this.out.came;
    if (ids.length || pics.size || albums.size) book.change({ pics: [...pics.values()], albums: [...albums.values()] }, { what: 'bringing them in', act: ids.length ? { undo: () => this.drive.remove(ids), redo: () => this.drive.bringBack(ids) } : undefined });
  }
}
/** What came in and what didn't, in plain words. */
function report(app, b) {
  const { out } = b, n = out.came.length, says = [], left = b.total - b.done;
  says.push(h('p', { class: 'alp-lead' }, n ? `${count(n, 'picture or video', 'pictures and videos')} came in.` : 'Nothing new came in.'));
  const line = (s) => says.push(h('li', {}, s)), many = (k, one, more) => k && line(`${k.toLocaleString('en')} ${k === 1 ? one : more}`);
  many(out.had, 'was in Drive already, so it didn’t come again.', 'were in Drive already, so they didn’t come again.');
  many(out.undated, 'has no date of its own. It stands where the date of its file is.', 'have no date of their own. They stand where the date of their file is.');
  many(out.bin, 'was in the bin at Google and was left out.', 'were in the bin at Google and were left out.');
  many(out.others, 'other file isn’t a picture or a video and was left out.', 'other files aren’t pictures or videos and were left out.');
  many(out.alone, 'description from Google has no picture here. It may be in another part, so bring in all parts together.', 'descriptions from Google have no picture here. They may be in another part, so bring in all parts together.');
  if (out.albums.size) line(`Albums: ${[...out.albums].slice(0, 12).map(([a, k]) => `${a || 'Album'} (${k})`).join(', ')}${out.albums.size > 12 ? ` and ${out.albums.size - 12} more` : ''}`);
  if (left > 0) line(`${count(left, 'file')} didn’t come, as you stopped it.`);
  const bad = out.bad.length > 0 && h('details', { open: out.bad.length < 6 }, h('summary', {}, `${count(out.bad.length, 'file')} couldn’t be brought in`), h('ul', { class: 'alp-bad' }, out.bad.slice(0, 200).map(([name, why]) => h('li', {}, h('strong', {}, name), ` ${why}`)), out.bad.length > 200 && h('li', {}, `and ${out.bad.length - 200} more`)));
  const list = says.slice(1), box = dialog(b.stopped ? 'Stopped' : 'Finished', h('div', { class: 'alp-report' }, says[0], list.length > 0 && h('ul', {}, list), bad), [n > 0 && button('Undo all of it', () => { box.close(); app.undo(); }), button('Done', () => box.close(), 'solid')].filter(Boolean));
  box.lastElementChild.lastElementChild.focus();
}
P.bring = { Bring, dropped, chosen, report };
})();
