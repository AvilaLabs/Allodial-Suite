// Stands in for Drive in the tests: a host that several computers share. Each sees the others' files after a moment, and two versions of
// a file are put together as Drive does it, with the program's `merge`.
import { createRequire } from 'node:module';
const Mail = createRequire(import.meta.url)('../files.js');
export class Shelf {
  constructor() { Object.assign(this, { files: new Map(), n: 0, written: 0, writes: 0, by: {}, computers: [], down: false }); }
  computer(me) {
    const shelf = this, hears = new Set(), mine = new Map(), read = new Map(); // what this computer last took over or wrote of each file, and what it read since
    const c = {
      me,
      list: async () => [...shelf.files].map(([id, f]) => ({ id, name: f.name, size: f.bytes.length, ver: f.ver })),
      async read(id, { later } = {}) { const f = shelf.files.get(id); if (!f) throw new Error('This file isn’t there.'); if (later) read.set(`${id} ${f.ver}`, f); else mine.set(id, f); return f.bytes.slice(); },
      knows(id, ver) { const f = read.get(`${id} ${ver}`); if (!f) throw new Error('This version was never read.'); mine.set(id, f); read.delete(`${id} ${ver}`); },
      async write(name, bytes, id) {
        if (shelf.down) throw new Error('The host can’t be reached.');
        await new Promise((r) => setTimeout(r, 1));
        shelf.written += bytes.length; shelf.writes++;
        const kind = name.split(/[ .]/)[0]; shelf.by[kind] = (shelf.by[kind] || 0) + bytes.length;
        id ??= `f${String(++shelf.n).padStart(6, '0')}`;
        const now = shelf.files.get(id), base = mine.get(id);
        let put = bytes;
        if (now && now !== base) { put = Mail.merge(base?.bytes ?? Mail.files.write(Mail.files.make(Mail.files.read(bytes).kind)), bytes, now.bytes); shelf.merged = (shelf.merged || 0) + 1; }
        const f = { name, bytes: put, ver: ++shelf.n };
        shelf.files.set(id, f);
        mine.set(id, put === bytes ? f : { ...f, bytes });
        shelf.tell(put === bytes ? c : null);
        return id;
      },
      version: (id) => shelf.files.get(id)?.bytes === mine.get(id)?.bytes ? shelf.files.get(id)?.ver : null,
      async remove(id) { if (mine.has(id) && shelf.files.has(id) && mine.get(id) !== shelf.files.get(id)) return shelf.tell(null); shelf.files.delete(id); shelf.tell(c); },
      on(f) { hears.add(f); return () => hears.delete(f); },
      hears,
    };
    shelf.computers.push(c);
    return c;
  }
  tell(but) { for (const c of this.computers) if (c !== but && !c.away) setTimeout(() => { for (const f of c.hears) f(); }, 5); }
}
