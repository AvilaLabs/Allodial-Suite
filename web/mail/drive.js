// Mail inside of Drive. Its files are ordinary files of Drive in a folder that Mail looks after, and Drive encrypts them, sends them
// and brings the changes of other computers. Mail finds them by how they end, so the folder can be renamed or moved.
'use strict';

Mail.drive = (() => {
  let shown = null;
  const hears = new Set(), seen = new Map(); // the version of each file that Mail knows
  const mine = () => [...S.files.values()].filter((f) => f.type === 'mail' && !f.side && cur(f) && !cur(f).gone && pathAt(S.files, f.id, Infinity));
  const verOf = (f) => cur(f).ver || (seen.get(f.id) ?? 'mine');

  /** The folder in which the other files of Mail are, or a new one. */
  function folder() {
    const has = mine().map((f) => cur(f).parent).find((p) => p && S.files.get(p)) ?? [...S.files.values()].find((f) => isFolder(f) && !cur(f).gone && cur(f).parent === null && cur(f).name === 'Mail')?.id;
    if (has) return has;
    const id = real ? real.newId() : Mail.ui.token(8), f = { id, type: 'folder', v: [], sync: { state: 'safe' } };
    S.files.set(id, f);
    change([[f, { name: freeName('Mail', null), parent: null, gone: false, body: undefined, size: 0 }]], 'added');
    return id;
  }
  async function put(type, name, bytes, parent, P = Mail) {
    const id = real ? real.newId() : Mail.ui.token(8), f = { id, type, v: [], sync: { state: 'safe' } }, body = type === 'mail' || programOf(f) ? holding(P, bytes) : real ? real.withFile(new Blob([bytes])) : { bytes, text: '' };
    S.files.set(id, f);
    try {
      const made = await change([[f, { name: type === 'mail' ? name : freeName(name, parent), parent, gone: false, body, size: bytes.length }]], 'added');
      seen.set(id, made?.[id] ?? 'mine');
      return id;
    } catch (e) { S.files.delete(id); throw e; } // Mail tries again with everything, so this one never was
  }
  /** Goes on from the version that was read last. If another computer was faster, Drive has both and puts them together with `merge`. */
  async function save(f, bytes, P = Mail) {
    const body = holding(P, bytes), done = change([[f, { ...(cur(f).gone ? home(f) : {}), body, size: bytes.length, ver: null, on: seen.get(f.id) ?? cur(f).ver ?? 'mine', goesOn: true }]], 'edited'), now = cur(f);
    try { const made = await done; seen.set(f.id, made?.[f.id] ?? 'mine'); } catch (e) { f.v = f.v.filter((v) => v !== now); f.sync = { state: 'safe' }; throw e; }
  }
  async function read(f) {
    const v = cur(f);
    if (!v || v.gone) throw new Error('This file isn’t there any more.');
    const bytes = await bytesOf(f, v);
    seen.set(f.id, v.ver || (seen.get(f.id) ?? 'mine'));
    return bytes;
  }

  const store = {
    get me() { return !real ? 'here' : number() === undefined ? other : `computer ${number()}`; },
    list: async () => mine().map((f) => ({ id: f.id, name: cur(f).name, size: cur(f).size, ver: verOf(f) })),
    /** Mail says with `knows` when it has taken over what it read. Until then it goes on from the version before. While this window writes the file,
     *  it reads what was there before. */
    read: async (id) => { const f = S.files.get(id), v = f && (cur(f).gone ? null : f.v.findLast((v) => v.ver) ?? cur(f)); if (!v) throw new Error('This file isn’t there.'); return bytesOf(f, v); },
    knows: (id, ver) => { seen.set(id, ver); },
    async write(name, bytes, id) { const f = id && S.files.get(id); if (f) { await save(f, bytes); return id; } return put('mail', name, bytes, folder()); },
    version: (id) => seen.get(id),
    /** If another window has written it since, that isn't in the memory yet, so it stays and is read again. */
    async remove(id) { const f = S.files.get(id); if (f && seen.has(id) && verOf(f) !== seen.get(id)) return void setTimeout(() => { for (const h of hears) h(); }); if (f && !cur(f).gone) await change([[f, { gone: true }]], 'deleted'); },
    fetch: async (id) => { const f = S.files.get(id); if (!f) throw new Error('This file isn’t in Drive any more.'); return bytesOf(f, cur(f)); },
    on: (f) => { hears.add(f); return () => hears.delete(f); },
  };

  const books = () => { const k = typeof Contacts === 'undefined' ? null : Object.keys(PROGRAMS).find((x) => PROGRAMS[x].of === Contacts); return k ? [...S.files.values()].filter((f) => f.type === k && !f.side && !cur(f).gone) : []; };
  const contacts = { version: () => books().map((f) => `${f.id} ${cur(f).ver} ${cur(f).t}`).join(), read: async () => { const out = []; for (const f of books()) try { out.push(await bytesOf(f, cur(f))); } catch (e) { console.warn(e); } return out; } };

  /** The calendar that was changed last. Mail and the calendar's own window have the same file. */
  const kind = () => (typeof Calendar === 'undefined' ? null : Object.keys(PROGRAMS).find((k) => PROGRAMS[k].of === Calendar));
  const book = () => [...S.files.values()].filter((f) => f.type === kind() && !f.side && !cur(f).gone).sort((a, b) => cur(b).t - cur(a).t)[0];
  const calendar = {
    read: async () => { const f = book(); return f ? read(f) : null; },
    write: async (bytes) => { const f = book(); if (f) await save(f, bytes, Calendar); else await put(kind(), `${PROGRAMS[kind()].blank}.${Calendar.ending}`, bytes, null, Calendar); },
    async open(el, more) {
      if (!book()) await calendar.write(Calendar.blank());
      const f = book(), run = runProgram(f, cur(f), () => {}, more);
      run.el.style.height = '100%';
      el.replaceChildren(run.el);
      shown.calendar = run;
      return { save: () => run.save(), get unsaved() { return run.unsaved; }, back: () => run.back?.(), close: async () => { await run.close(); if (shown) shown.calendar = null; el.replaceChildren(); } };
    },
  };

  const shelf = {
    store, contacts,
    get calendar() { return kind() ? calendar : null; },
    /** A file out of a mail becomes a file in Drive, at the top. */
    keep: async (name, bytes) => { const clean = name.replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_').slice(0, 200) || 'File', type = real ? real.typeOf(clean) : 'zip'; await put(type, clean, bytes, null, PROGRAMS[type]?.of); render(); },
    files: () => [...S.files.values()].filter((f) => !isFolder(f) && !f.side && f.type !== 'mail' && !cur(f).gone && pathAt(S.files, f.id, Infinity)).sort((a, b) => cur(b).t - cur(a).t).map((f) => ({ id: f.id, name: cur(f).name, size: cur(f).size, where: pathOf(cur(f).parent) })),
    leave: () => hide(),
  };

  const number = () => S.computers.find((c) => c.here)?.id;
  let soon = null, since = 0, other = null;
  function show() {
    if (shown) return;
    // Two computers mustn't take each other for one, so Mail needs the number that Drive gives each of them. A new computer gets it
    // when it writes for the first time, which is the folder of Mail then. Without a connection it takes a name of its own for now.
    if (real && number() === undefined && !other) {
      since ||= Date.now();
      if (S.ready && !mine().length && !S.mail) { S.mail = true; folder(); render(); }
      if ((S.ready && mine().length) || Date.now() - since > 6000) other = `new ${Mail.ui.token(6)}`;
      soon ??= setTimeout(() => { soon = null; show(); }, 80);
      return;
    }
    since = 0;
    const root = h('div', { style: 'height:100%' }), box = h('dialog', { class: 'viewer almail-viewer', 'aria-label': 'Mail' }, root);
    box.app = 'mail';
    box.addEventListener('cancel', (e) => e.preventDefault()); // Escape has other things to do in Mail
    document.body.append(box);
    box.showModal();
    shown = { box, calendar: null, title: document.title, open: Mail.open(root, shelf) };
    document.title = 'Allodial Mail';
    // Drive asks for these two when the window goes away, as it does with every program.
    box.program = { save: () => shown?.open.save().catch(() => {}), get unsaved() { return !!shown?.open.unsaved; }, back: () => !!shown?.open.back() };
    box.fresh = () => { for (const f of hears) f(); shown?.calendar?.fresh(); };
  }
  async function hide() {
    if (!shown || shown.leaving) return;
    shown.leaving = true;
    try { await shown.open.close(); } catch (e) { toast(e.message); }
    document.title = shown.title;
    shown.box.close(); shown.box.remove();
    shown = null;
    render();
  }
  return { show, hide, shelf, get shown() { return shown; } };
})();
