// What Drive knows about its programs. Each is an editor for one kind of file, as docs/PROGRAMS.md describes. It gets
// bytes and gives bytes back, and everything about versions, conflicts and other computers stays here.
// A program is loaded when it is used for the first time. What is in this table is known before that, and `of` only works afterwards.
'use strict';

const PROGRAMS = {
  doc: { of: () => Docs, ending: 'aldoc', app: 'docs', name: 'Docs', blank: 'Untitled', new: 'New document', from: ['docx', 'md', 'markdown'], office: 'docx' },
  sheet: { of: () => Sheets, ending: 'alsheet', app: 'sheets', name: 'Sheets', blank: 'Untitled', new: 'New spreadsheet', from: ['xlsx', 'csv', 'tsv'], office: 'xlsx' },
  deck: { of: () => Slides, ending: 'alslides', app: 'slides', name: 'Slides', blank: 'Untitled', new: 'New presentation', from: ['pptx'], office: 'pptx' },
  form: { of: () => Forms, ending: 'alform', app: 'forms', name: 'Forms', blank: 'Untitled', new: 'New form', from: [], office: 'csv' },
  // Not a kind of its own. The file stays a PDF that every other program reads.
  pdf: { of: () => Pdf, ending: 'pdf', app: 'pdf', name: 'PDF', blank: 'Untitled', new: 'New PDF', from: [], office: 'pdf' },
  // Mail has several files that belong together, so it opens as a whole and not with one of them.
  mail: { of: () => Mail, ending: 'almail', app: 'mail', name: 'Mail', blank: 'Mail', from: [], side: true, whole: async () => (await loaded('mail')).drive.show() },
  // One of these is usually enough, so the side bar opens it at once.
  note: { of: () => Notes, ending: 'alnotes', app: 'notes', name: 'Notes', blank: 'Notes', new: 'New board of notes', from: [], office: 'zip', side: true },
  calendar: { of: () => Calendar, ending: 'alcal', app: 'calendar', name: 'Calendar', blank: 'Calendar', new: 'New calendar', from: ['ics'], office: 'ics', side: true },
  contacts: { of: () => Contacts, ending: 'alcontacts', app: 'contacts', name: 'Contacts', blank: 'Contacts', new: 'New address book', from: ['vcf', 'vcard'], office: 'vcf', side: true },
  // It shows the pictures that are in Drive, so there is only one, and nobody makes another from the menu.
  photos: { of: () => Photos, ending: 'alphotos', app: 'photos', name: 'Photos', blank: 'Photos', from: [], side: true, one: true },
  // The name and the picture of whoever this Drive belongs to. It isn't shown among the files.
  profile: { of: () => Profile, ending: 'alprofile', app: 'contacts', name: 'Profile', from: [], hidden: true, here: true },
  // What Photos has learned from the pictures. It can make both again.
  facts: { of: () => Photos.facts, ending: 'alfacts', app: 'photos', name: 'Photos', from: [] },
  previews: { of: () => Photos.small, ending: 'alpreview', app: 'photos', name: 'Photos', from: [] },
};
/** The sign of its app, in front of the name of a file. */
const signOf = (kind) => PROGRAMS[kind] && icon(`app-${PROGRAMS[kind].app}`);
const ours = (f) => !!PROGRAMS[f.type];
const programOf = (f) => PROGRAMS[f.type]?.of();
const programFor = (name) => { const e = extension(name); return Object.keys(PROGRAMS).find((k) => PROGRAMS[k].ending === e); };

// Opened from a folder or in an app, the parts are on this device, and a program comes when it is used. A host could tell from that which
// program somebody opens and when. So a browser asks for the parts of all of them at once, always in the order of the table, before
// there is anything to open. They run when they are used or when nothing else goes on, and the host sees none of that, since a part only
// runs after it is here. The address has the version of the page in it, and a host that was replaced in between has another one and gives nothing.
const alone = () => !real || !!Phone || !!real.desktop, VERSION = document.documentElement.dataset.version;
const coming = new Map(), here = new Map();
const files = (app) => [`${app}/${app}.css`, ...PARTS[app].parts.split(' ').map((p) => `${app}/${p}.js`)].map((path) => (alone() || !VERSION ? path : `version-${VERSION}/${path}`));
const arrived = (e, where) => new Promise((ok, no) => {
  const end = (f) => () => { e.onload = e.onerror = null; f(); };
  e.onload = end(ok);
  e.onerror = end(() => no(new Error('This program can’t be loaded. Load the page again once there is a connection.')));
  where(e);
});
/** Loads the parts of an app, once. Its styles go in front of those for phones, which change some of them. */
function loadApp(app) {
  if (!alone()) askForAll();
  if (!coming.has(app)) coming.set(app, partsOf(app).catch((e) => { coming.delete(app); throw e; }));
  return coming.get(app);
}
async function partsOf(app) {
  const { needs = [], with: also = [] } = PARTS[app], first = document.querySelector('link[href="device.css"]');
  await Promise.all([here.get(app), ...needs.map(loadApp)]);
  await Promise.all(files(app).map((path) => (path.endsWith('.css') ? arrived(h('link', { rel: 'stylesheet', href: path }), (e) => first.before(e))
    : arrived(h('script', { src: path }), (e) => { e.async = false; document.body.append(e); })))); // they run in this order
  if (alone() && also.length) setTimeout(() => also.forEach((a) => loadApp(a).catch(() => {})), 500);
}
/** Eight at a time, which is more than the browser has connections. Hundreds at once can be too many for it when the computer is short of
 *  memory. What doesn't come is asked for again, whatever somebody does in the meantime. */
function askForAll() {
  if (here.size) return;
  const line = [];
  for (const app of Object.keys(PARTS)) {
    const p = Promise.all(files(app).map((path) => new Promise((ok, no) => line.push([path, ok, no]))));
    p.catch(() => {});
    here.set(app, p);
  }
  const ask = async (path) => {
    for (let n = 0; ; n++) {
      const link = h('link', { rel: 'preload', as: path.endsWith('.css') ? 'style' : 'script', fetchpriority: 'low', href: path });
      try { return await arrived(link, (e) => document.head.append(e)); } catch (e) { link.remove(); if (n === 3) throw e; }
      await new Promise((r) => setTimeout(r, 300 * 3 ** n));
    }
  };
  const next = async () => { for (let one; (one = line.shift()); ) await ask(one[0]).then(one[1], one[2]); };
  for (let i = 0; i < 8; i++) next();
}
/** In a browser all of them get ready, one at a time, and what somebody opens goes first. */
async function loadAll() {
  askForAll();
  for (const app of Object.keys(PARTS)) {
    await Promise.allSettled(coming.values());
    await new Promise((r) => (globalThis.requestIdleCallback ? requestIdleCallback(r, { timeout: 1000 }) : setTimeout(r, 50)));
    await loadApp(app).catch(() => {});
  }
}
/** The program for a kind of file, as soon as it is there. */
async function loaded(kind) { const p = PROGRAMS[kind]; if (!p.here) await loadApp(p.app); return p.of(); }
/** Which program can make a file of its own out of this one. */
const importer = (f, v) => Object.values(PROGRAMS).find((p) => !ours(f) && p.from.includes(extension(v.name)));
const withoutEnding = (name) => name.replace(/\.[^.]*$/, '') || name;

async function bytesOf(f, v) {
  if (real) return new Uint8Array(await (await real.blob(v)).arrayBuffer());
  // The made-up files only have what their small picture shows.
  if (ours(f)) await loaded(f.type);
  const b = v.body, out = new TextEncoder();
  return b.bytes ??= !b.title && !b.rows ? programOf(f).blank()
    : f.type === 'deck' ? Slides.sample()
    : f.type === 'form' ? Forms.write(Forms.sample())
    : f.type === 'contacts' ? Contacts.sample()
    : f.type === 'calendar' ? Calendar.sample()
    : f.type === 'pdf' ? Pdf.sample({ title: b.title, paras: b.paras })
    : f.type === 'note' ? await Notes.imports.md(out.encode([`# ${b.title}`, ...(b.paras || [])].join('\n\n')), b.title)
    : f.type === 'doc' ? await Docs.imports.md(out.encode([`# ${b.title}`, ...(b.paras || [])].join('\n\n')))
    : await Sheets.imports.csv(out.encode(b.rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n')));
}
/** `P` is a program or its line in the table. */
const holding = (P, bytes) => (real ? real.withFile(new Blob([bytes])) : { ...(P.app ? P.of() : P).preview(bytes), bytes });

/** `start` is one of the beginnings that the program offers. Without it the file is empty. */
async function newFile(kind, start) {
  if (S.view !== 'files' && S.view !== 'app') go('files');
  const p = PROGRAMS[kind];
  let P;
  try { P = await loaded(kind); } catch (e) { return void toast(e.message); }
  const bytes = start ? start.make() : P.blank(), f = add(kind, `${start?.name || p.blank}.${p.ending}`, holding(P, bytes), bytes.length);
  render();
  view(f);
}

/** Opens the one that was changed last, and makes one if there is none. Where there should be `one`, every computer opens the same. */
function openOwn(kind) {
  if (PROGRAMS[kind].whole) return PROGRAMS[kind].whole();
  const all = [...S.files.values()].filter((f) => f.type === kind && !f.side && !cur(f).gone).sort((a, b) => (PROGRAMS[kind].one ? (a.id < b.id ? -1 : 1) : cur(b).t - cur(a).t));
  if (all.length) return view(all[0]);
  go('files');
  newFile(kind);
}

/** A Word or Excel file stays as it is, and beside it comes one that can be edited here. A text file shows first how it will be read. */
async function openAsOurs(f, v) {
  const p = importer(f, v), kind = Object.keys(PROGRAMS).find((k) => PROGRAMS[k] === p), P = await loaded(kind), parent = cur(f).gone ? null : cur(f).parent;
  const old = await bytesOf(f, v), asks = kind === 'sheet' && ['csv', 'tsv'].includes(extension(v.name)), how = asks && await Sheets.askCsv(old, v.name);
  if (asks && !how) return null; // somebody looked at the preview and left it
  const left = [], bytes = asks ? await Sheets.readCsv(old, withoutEnding(v.name), how) : await P.imports[extension(v.name)](old, withoutEnding(v.name), { left });
  const made = putBeside(kind, `${withoutEnding(v.name)}.${p.ending}`, bytes, parent);
  return () => { view(made); if (left.length) tellLeft(v.name, left); };
}
/** What the file had that the copy doesn't, or shows in another way. */
function tellLeft(name, left) {
  const box = dialog();
  box.append(h('h2', {}, 'Not everything came along'), h('p', {}, `In this copy these are missing or look different. ${name} is still in Drive as it was.`),
    h('ul', { class: 'left' }, left.map((s) => h('li', {}, s[0].toUpperCase() + s.slice(1)))), h('div', { class: 'actions end' }, h('button', { class: 'solid', onclick: () => box.shut() }, 'OK')));
  box.showModal();
}
/** Puts a new file into a folder. With `said`, the promise that it is stored comes too. */
function putBeside(kind, name, bytes, parent, said) {
  const P = PROGRAMS[kind], id = real ? real.newId() : `n${Math.random().toString(36).slice(2)}`, made = { id, type: kind, v: [], sync: { state: 'safe' } };
  S.files.set(id, made);
  const stored = change([[made, { name: freeName(name, parent), parent, gone: false, body: holding(P, bytes), size: bytes.length }]], 'added');
  render();
  return said ? stored : made;
}

/** Shows a file in its program, in an element of its own. With `live` it can be edited, and `live` is called after each save. */
function runProgram(f, v, live, more = {}) {
  const P = PROGRAMS[f.type], el = h('div', { class: 'program' }), there = loaded(f.type);
  there.catch(() => {});
  // What is on the screen was made from the version `on`, and `last` is what the program and Drive both know.
  let on = v.ver || 'mine', last = v.body, open = null, over = false;
  const draft = live ? keepDrafts(f, { owes: () => !!open?.unsaved || !!f.waiting, bytes: () => open?.bytes?.(), on: () => on, says: live.says }) : null;
  const file = {
    get name() { return withoutEnding(cur(f).name); },
    readonly: !live,
    // Every save is a version that is stored whole, so a large file is saved less often.
    get pause() { return Math.max(real ? 3000 : 800, Math.min(120e3, cur(f).size / 50)); },
    read: () => bytesOf(f, v),
    async save(bytes) {
      const body = holding(P, bytes), before = last, t = performance.now();
      last = body;
      const done = change([[f, { ...(cur(f).gone ? home(f) : {}), body, size: bytes.length, ver: null, on, goesOn: true }]], 'edited'), mine = cur(f);
      live();
      let made;
      try { made = await done; } catch (e) {
        // The program tries again with everything, so this one never was.
        if (last === body) last = before;
        // A new file that never arrived stays stuck and keeps the newest there is of it.
        if (real.arrived(f)) { f.v = f.v.filter((x) => x !== mine); f.sync = { state: 'safe' }; }
        throw e;
      }
      // This one, and not whatever this window wrote last. That can be two versions put together, which the program hasn't seen.
      on = made?.[f.id] || 'mine';
      draft?.saved(t);
    },
    async rename(name) { change([[f, { name: freeName(`${name}.${P.ending}`, cur(f).parent, f) }]], 'renamed'); render(); live(); },
  };
  /** A program can put a new file beside this one, as Notes does with a document. The ending says which program it is for. */
  const add = async (bytes, name) => { const kind = programFor(name); if (kind) await putBeside(kind, name, bytes, cur(f).gone ? null : cur(f).parent, true); };
  const start = async () => {
    let it;
    try { it = await there; } catch (e) { return void el.replaceChildren(h('div', { class: 'paper none' }, h('p', {}, e.message))); }
    if (over) return;
    open = it.open(el, file, { name: Me.name() || S.computers.find((c) => c.here)?.name, add: live && add, drive: it.drive?.(f, { readonly: !live }), meet: Meetings.can() && Meetings, ...more }); Promise.resolve(open.ready).then(() => { if (!over && typeof live === 'function') live(); }, () => {}); };
  const wait = opening(f, v, null, () => { if (!over) { el.replaceChildren(); start(); } });
  if (wait) el.append(wait); else start();

  let busy = null;
  /** Another computer saved it. One side of a conflict isn't shown until both are put together. */
  async function fresh() {
    open?.look?.(); // for a program that shows more of Drive than its own file
    const now = cur(f);
    if (!live || !open || over || busy || f.waiting || f.clash || f.apart || now.gone || !now.ver || now.body === last) return;
    const back = now.act === 'put back'; // by a person, and not a save that happened to have the same in it
    busy = (async () => {
      const bytes = await bytesOf(f, now);
      if (over || f.waiting || cur(f).ver !== now.ver) return;
      if (back) { // an old version came back, so there is nothing to put together
        await open.close();
        if (f.waiting || cur(f).ver !== now.ver) return void (v = cur(f), last = v.body, on = v.ver || 'mine', start());
        [v, last, on] = [now, now.body, now.ver];
        return start();
      }
      await open.changed(bytes);
      // While a word is being put together it waits, and until then an edit still goes on from the version before.
      if (!open.editor?.composing) [last, on] = [now.body, now.ver];
    })().catch(() => {}).finally(() => { busy = null; });
    await busy;
  }
  return {
    el, fresh, bytes: () => open?.bytes?.(), menus: () => open?.menus?.(), back: () => open?.back?.(),
    save: () => open?.save?.(),
    get unsaved() { return !!open?.unsaved; },
    async close() { over = !open; await busy; await open?.close(); over = true; draft?.end(); },
  };
}

// ---- two versions become one ----------------------------------------------------------------------------------

/** Up to forty versions from before, the oldest first, as far as they can still be had. */
async function versionsBefore(...files) {
  const all = files.flatMap((f) => f.v.slice(0, -1).filter((v) => v.ver && !v.gone).map((v) => [f, v])).sort((a, b) => a[1].t - b[1].t);
  let room = 50e6;
  const some = all.slice(-40).reverse().filter(([, v]) => (room -= v.size) > 0).reverse();
  return (await Promise.all(some.map(([f, v]) => bytesOf(f, v).catch(() => null)))).filter(Boolean);
}

const joining = new Set();
/** Two computers changed one document without hearing of each other. Any window that has the files open puts both together,
 *  and as the result is the same everywhere, it doesn't matter if several do. */
async function joinVersions() {
  for (const f of S.files.values()) {
    const side = f.clash?.file, base = f.clash?.base;
    if (!ours(f) || !base || f.waiting || side.waiting || cur(f).gone || f.apart) continue;
    const mine = cur(f), other = cur(side), what = `${f.head} ${side.head}`;
    if (joining.has(what)) continue;
    joining.add(what);
    try {
      const P = await loaded(f.type), [b, one, two] = await Promise.all([bytesOf(f, base), bytesOf(f, mine), bytesOf(side, other)]);
      const bytes = P.merge(b, one, two, P.merge.wants?.(b, one, two) ? await versionsBefore(f, side) : []);
      if (f.clash?.file !== side || f.waiting || side.waiting || cur(f).ver !== mine.ver) { joining.delete(what); continue; }
      change([[f, { body: holding(P, bytes), size: bytes.length, ver: null, on: f.head, with: side.id }], [side, { gone: true }]], 'put together');
      f.clash = null;
      render();
    } catch (e) { if (e.later) joining.delete(what); } // both stay, and somebody can choose
  }
}

// Whatever happens to the window, what was typed is written down.
addEventListener('visibilitychange', () => { if (document.hidden) document.querySelector('dialog.viewer')?.program?.save(); });
addEventListener('beforeunload', (e) => { const p = document.querySelector('dialog.viewer')?.program; if (p?.unsaved) { p.save(); e.preventDefault(); } });
