// Mail alone, without Drive, for trying it out. It has the files in its memory only, so all of it is gone when the page is closed.
'use strict';
(() => {
  const files = new Map(), hears = new Set();
  let n = 0, calendar = null;
  const tell = () => setTimeout(() => { for (const f of hears) f(); });
  const store = {
    me: `page-${Mail.ui.token(4)}`, files,
    list: async () => [...files].map(([id, f]) => ({ id, name: f.name, size: f.bytes.length, ver: f.ver })),
    read: async (id) => { const f = files.get(id); if (!f) throw new Error('This file isn’t there.'); return f.bytes.slice(); },
    write: async (name, bytes, id = `f${String(++n).padStart(6, '0')}`) => { files.set(id, { name, bytes, ver: ++n }); return id; },
    version: (id) => files.get(id)?.ver, remove: async (id) => { files.delete(id); },
    fetch: async (id) => files.get(id).bytes,
    on: (f) => { hears.add(f); return () => hears.delete(f); }, tell,
  };
  const shelf = {
    store, worker: (name) => new Worker(name),
    keep: async (name, bytes) => { await store.write(name, bytes); },
    calendar: {
      read: async () => calendar, write: async (b) => { calendar = b; },
      open: async (el, more) => { calendar ??= Calendar.blank(); return Calendar.open(el, { name: 'Calendar', readonly: false, read: async () => calendar, save: async (b) => { calendar = b; }, rename: async () => {} }, more); },
    },
  };
  Mail.page = { shelf, start: () => (Mail.now = Mail.open(document.getElementById('alone'), shelf)) };
  Mail.page.start();
})();
