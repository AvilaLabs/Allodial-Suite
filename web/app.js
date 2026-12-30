// Allodial Drive. With a host behind it the files are real, and `real` carries every change to it. Opened as a
// file from a folder it shows made-up ones, to click around in, and nothing leaves the page.
'use strict';

const quietMotion = matchMedia('(prefers-reduced-motion: reduce)');
const still = () => quietMotion.matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

const HERE = Phone ? 'This phone' : real?.desktop ? 'This app' : 'This browser';
const S = {
  files: real ? new Map() : madeUpFiles(),
  computers: real ? [] : COMPUTERS.map((c) => ({ ...c })),
  view: 'files', folder: null, kind: null, layout: 'pictures', sort: 'name', sortApp: 'when', down: false, query: '',
  picked: new Set(), last: null,
  time: Infinity, tape: null, keep: 30, who: real ? null : '7a1f30c95be2486d11f07ac3942e6b58d0c7e19f',
  online: true, ready: !real, safe: !real, trouble: null,
};

const now = () => Date.now();
// In the middle of a sentence.
const where = (by) => (by === HERE ? HERE.replace('T', 't') : by);
const when = (t) => words.when(t).replace(/^[TYJ]/, (c) => c.toLowerCase());
const $ = (q, e = document) => e.querySelector(q);
const cur = (f) => at(f, Infinity);
const isFolder = (f) => f.type === 'folder';
/** What isn't shown among the files: the other side of a conflict, and what Drive keeps for itself. */
const unseen = (f) => f.side || PROGRAMS[f.type]?.hidden;
const LISTS = ['files', 'recent', 'deleted', 'app']; // the places that show files

// ---- changing things ----------------------------------------------------------------------------------

/** Adds a version to each file. Nothing is ever replaced, which is also why everything can be undone. */
function change(list, act, by = HERE) {
  const done = [];
  for (const [f, patch] of list) {
    const t = Math.max(now(), (f.v[f.v.length - 1]?.t || 0) + 1), was = cur(f);
    if (real && was && !f.waiting && !real.arrived(f)) { // it never got there, so it goes as a new file, with all that was changed since
      if (patch.gone) { S.files.delete(f.id); f.sync = { state: 'safe' }; continue; }
      f.v = [{ ...was, ...patch, t, by, act: 'added', on: null, goesOn: false }];
      done.push([f, undefined, cur(f), cur(f)]);
      continue;
    }
    f.v.push({ ...(was || {}), ...patch, t, by, act });
    done.push([f, was, patch, cur(f)]);
    if (!real && f.sync.state !== 'stuck') send(f, patch.body || act === 'added' ? cur(f).size : 0);
  }
  if (real && done.length) return real.change(done);
}

function undoable(list, act, said) {
  const before = list.map(([f]) => [f, { ...cur(f) }]);
  change(list, act);
  render();
  toast(said, 'Undo', () => {
    change(before.map(([f, v]) => [f, { name: v.name, parent: v.parent, gone: v.gone, body: v.body, size: v.size, ver: v.ver }]), 'put back');
    render();
  });
}

function freeName(name, parent, self) {
  const taken = new Set([...S.files.values()].filter((f) => f !== self && cur(f) && !cur(f).gone && cur(f).parent === parent).map((f) => cur(f).name));
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length;
  for (let i = 2; ; i++) {
    const other = `${name.slice(0, dot)} (${i})${name.slice(dot)}`;
    if (!taken.has(other)) return other;
  }
}

function inside(id, folder) {
  for (let n = id; n; n = cur(S.files.get(n)).parent) if (n === folder) return true;
  return false;
}

function moveTo(ids, parent) {
  const list = ids.map((id) => S.files.get(id)).filter((f) => cur(f).parent !== parent && !inside(parent, f.id));
  if (!list.length) return;
  const where = parent ? cur(S.files.get(parent)).name : 'Files';
  undoable(list.map((f) => [f, { parent, name: freeName(cur(f).name, parent, f) }]), 'moved',
    `${list.length === 1 ? cur(list[0]).name : words.count(list.length, 'file')} moved to ${where}`);
}

function remove(ids) {
  const list = ids.map((id) => S.files.get(id));
  S.picked.clear();
  undoable(list.map((f) => [f, { gone: true }]), 'deleted', `${list.length === 1 ? cur(list[0]).name : words.count(list.length, 'file')} deleted`);
}

/** Where something goes that comes back. Its folder may be gone by now. */
function home(f) {
  const there = cur(f).parent === null || pathAt(S.files, cur(f).parent, Infinity), parent = there ? cur(f).parent : null;
  return { gone: false, parent, name: freeName(cur(f).name, parent, f) };
}

function bringBack(ids) {
  const list = ids.map((id) => S.files.get(id));
  S.picked.clear();
  undoable(list.map((f) => [f, home(f)]), 'brought back', `${list.length === 1 ? cur(list[0]).name : words.count(list.length, 'file')} brought back`);
}

function add(type, name, body, size) {
  const id = real ? real.newId() : 'n' + Math.random().toString(36).slice(2), parent = S.view === 'files' ? S.folder : null;
  const f = { id, type, v: [], sync: { state: 'safe' } };
  S.files.set(id, f);
  change([[f, { name: freeName(name, parent), parent, gone: false, body, size }]], 'added');
  return f;
}

async function addReal(list) {
  if (S.view !== 'files') go('files');
  if (real) {
    list.forEach((file) => add(real.typeOf(file.name), file.name, real.withFile(file), file.size));
    return render();
  }
  for (const file of list) {
    const type = /^image\//.test(file.type) ? 'image' : /^text\/|json|xml/.test(file.type) || /\.(md|txt|csv)$/i.test(file.name) ? 'text' : 'zip';
    const body = type === 'image' ? { url: URL.createObjectURL(file) } : type === 'text' ? { text: (await file.text()).slice(0, 200e3) } : { real: true };
    add(type, file.name, body, file.size);
  }
  render();
}

/** Whole folders can be dropped too. Each is made here before what is in it. */
async function addDropped(data) {
  if (!real) return addReal([...data.files]);
  if (S.view !== 'files') go('files');
  const top = S.folder, made = new Map([['', top]]);
  for (const [path, file] of await real.dropped(data)) {
    const parent = made.get(path.slice(0, -1).join('/')), name = freeName(path.at(-1), parent);
    const f = { id: real.newId(), type: file ? real.typeOf(name) : 'folder', v: [], sync: { state: 'safe' } };
    S.files.set(f.id, f);
    if (!file) made.set(path.join('/'), f.id);
    change([[f, { name, parent, gone: false, body: file ? real.withFile(file) : undefined, size: file ? file.size : 0 }]], 'added');
  }
  render();
}

const download = (f, v = cur(f)) => {
  if (!real) return toast('In the real one, this saves the file to your computer');
  real.save(f, v).catch((e) => toast(e.message));
};
/** One file as it is, and folders or several things in one zip file. */
async function downloads(ids) {
  const picked = ids.map((id) => S.files.get(id));
  if (!real || (picked.length === 1 && !isFolder(picked[0]))) return download(picked[0]);
  const list = [], add = (f, path) => {
    const v = cur(f), name = path + v.name;
    if (!isFolder(f)) return void list.push({ name, f, v, modified: new Date(v.t) });
    list.push({ name: name + '/', modified: new Date(v.t) });
    for (const c of S.files.values()) if (!cur(c).gone && cur(c).parent === f.id) add(c, name + '/');
  };
  picked.forEach((f) => add(f, ''));
  let stop = false, n = 0;
  const files = list.filter((e) => e.f), said = toast(`Getting ${words.count(files.length, 'file')}`, 'Cancel', () => { stop = true; }, true);
  try {
    const todo = [...files];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let e; !stop && (e = todo.shift()); said.say(`Getting ${words.count(files.length, 'file')}, ${Math.floor((++n / files.length) * 100)} %`)) e.data = await real.blob(e.v);
    }));
    if (stop) return;
    said.say('Putting them into one file');
    const whole = await Zip.zip(list);
    if (stop) return;
    real.give(whole, `${picked.length === 1 ? cur(picked[0]).name : 'Allodial Drive'}.zip`);
    said.end();
  } catch (e) { stop = true; said.end(); toast(e.message); }
}

// ---- looking inside files -----------------------------------------------------------------------------

/** What can be read in a file, or null if there is nothing or it is too large to look at. */
const readable = (f, v) => (f.type === 'text' && v.size < 4e6) || (ours(f) && !PROGRAMS[f.type].whole && v.size < 2e7) || (real && importer(f, v) && v.size < 4e6);
async function textIn(f, v) {
  if (f.type === 'text') return v.body.text ?? (await real.blob(v)).text();
  const [bytes, P] = await Promise.all([bytesOf(f, v), loaded(ours(f) ? f.type : Object.keys(PROGRAMS).find((k) => PROGRAMS[k] === importer(f, v)))]);
  return P.text(ours(f) ? bytes : await P.imports[extension(v.name)](bytes, v.name));
}

const looks = { busy: 0, left: 0, wait: 0, soon: 0, missed: 0 };
/** Goes through the files while somebody searches, the newest first. What was read once stays in this window's memory. */
async function lookInside() {
  if (looks.busy) return;
  const todo = () => (S.query.length < 2 ? [] : [...S.files.values()].filter((f) => !unseen(f) && !isFolder(f)).map((f) => ({ f, v: at(f, S.time) }))
    .filter(({ f, v }) => v?.body && v.body.inside === undefined && (!v.gone || S.view === 'deleted') && (real || v.body.text != null || ours(f)) && readable(f, v))).sort((a, b) => b.v.t - a.v.t);
  const list = todo();
  looks.missed = 0;
  looks.left = list.length;
  if (!list.length) return;
  looks.busy = 4;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let e; S.query && (e = list.shift()); ) {
      try { e.v.body.inside = (await textIn(e.f, e.v)).replace(/\s+/g, ' '); } catch (x) { if (x.later) looks.missed++; else e.v.body.inside = ''; }
      looks.left = list.length;
      looks.wait ||= setTimeout(() => { looks.wait = 0; if (S.query) render(); }, 120);
    }
    looks.busy--;
  }));
  looks.left = 0;
  if (S.query) render();
}
/** Where the words are in a file, with a little of what is around them. */
function found(v) {
  const s = v.body?.inside, i = S.query.length < 2 || !s ? -1 : s.toLowerCase().indexOf(S.query.toLowerCase());
  if (i < 0) return null;
  const from = i < 14 ? 0 : s.indexOf(' ', i - 14) + 1 || i, start = from > i ? i : from;
  return [start ? '… ' : '', s.slice(start, i), h('mark', {}, s.slice(i, i + S.query.length)), s.slice(i + S.query.length, i + 90)];
}

// ---- pretending to send -------------------------------------------------------------------------------

function send(f, size) {
  // What counts is how it looks: a small change takes a moment, a large file takes a while.
  f.sync = { state: 'moving', p: 0, long: Math.min(14e3, 900 + size / 1.5e6 * 1000) };
}

let beat = performance.now();
if (!real) setInterval(() => {
  const n = performance.now(), d = n - beat;
  beat = n;
  let done = false, busy = false;
  for (const f of S.files.values()) {
    if (f.sync.state !== 'moving') continue;
    busy = true;
    if (!S.online) continue;
    f.sync.p = Math.min(1, f.sync.p + d / f.sync.long);
    if (f.sync.p === 1) { f.sync = { state: 'safe' }; done = true; }
    marks(f);
  }
  if (done || busy !== S.busy) { S.busy = busy; status(); }
}, 120);

const words2body = (text) => (real ? real.withText(text) : { text });
const uploading = () => [...S.files.values()].filter((f) => f.sync.state === 'moving');
addEventListener('beforeunload', (e) => { if (uploading().some((f) => (real ? f.waiting : f.sync.long > 3000))) e.preventDefault(); });

function markOf(f) {
  if (S.view === 'deleted') return null;
  if (S.time !== Infinity) return h('span', { class: 'mark none' });
  const name = f.clash ? 'two' : f.sync.state;
  const says = { two: 'Two versions. Choose one', safe: 'Safe', moving: S.online ? 'On its way' : 'Waiting for a connection', stuck: 'Stuck. See why' }[name];
  const alert = name === 'two' || name === 'stuck';
  const m = h(alert ? 'button' : 'span', { class: `mark ${name}`, title: says, 'aria-label': says, role: alert ? null : 'img', html: ICON[name], tabindex: alert ? -1 : null });
  if (name === 'moving') m.style.setProperty('--p', f.sync.p * 100);
  if (alert) m.addEventListener('click', (e) => { e.stopPropagation(); name === 'two' ? openClash(f) : why(f, m); });
  return m;
}

function marks(f) {
  const old = items.get(f.id)?.querySelector('.mark');
  if (!old) return;
  if (old.classList.contains('moving') && f.sync.state === 'moving') return old.style.setProperty('--p', f.sync.p * 100);
  const m = markOf(f);
  old.replaceWith(m);
  if (f.sync.state === 'safe' && !still()) m.animate([{ transform: 'scale(2.2)' }, { transform: 'none' }], { duration: 320, easing: EASE });
}

// ---- the window ---------------------------------------------------------------------------------------

const items = new Map(); // the files that are drawn, each with its element
const list = h('div', { id: 'list', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Files', tabindex: 0 });
const page = h('div', { id: 'page' });
const head = h('div', { id: 'head' });
const begin = h('section', { id: 'begin', 'aria-label': 'New', hidden: true });
const main = h('main', {}, head, h('div', { id: 'scroll' }, begin, list, page));
const foot = h('footer', { id: 'foot' });
const search = h('input', { type: 'search', placeholder: 'Search your files', 'aria-label': 'Search your files', spellcheck: 'false' });
const picker = h('input', { type: 'file', multiple: true, hidden: true });
picker.addEventListener('change', () => { addReal([...picker.files]); picker.value = ''; });
search.addEventListener('input', () => {
  S.query = search.value.trim();
  if (S.query && !LISTS.includes(S.view)) S.view = 'files';
  S.picked.clear();
  render();
  clearTimeout(looks.soon);
  looks.soon = setTimeout(lookInside, 150);
});

const PLACES = [['files', 'Files'], ['recent', 'Recent'], ['deleted', 'Deleted'], ['storage', 'Storage']];
const nav = h('nav', { 'aria-label': 'Places' }, PLACES.map(([id, name]) => h('button', { 'data-go': id, onclick: () => go(id) }, icon(id), h('span', {}, name))));
const OWN = Object.entries(PROGRAMS).filter(([, p]) => p.new || p.side);
/** Most people have one calendar and many documents, so one opens at once and the other shows a page with all of them. */
/** A program has the color of its sign, also in the menus and questions that lie over it. */
function tint(app = [...document.querySelectorAll('body > dialog.viewer')].pop()?.app ?? (S.view === 'app' ? PROGRAMS[S.kind]?.app : null)) {
  const on = document.documentElement.dataset;
  if (!app) delete on.app; else if (on.app !== app) on.app = app;
}
new MutationObserver(() => tint()).observe(document.body, { childList: true });
const openApp = (k) => (PROGRAMS[k].side ? openOwn(k) : goApp(k));
/** The favourites. All the others are behind the nine dots at the top. */
const own = h('nav', { class: 'own', 'aria-label': 'Programs' });
function drawOwn() {
  own.replaceChildren(...Me.apps().map((k) => h('button', { onclick: () => openApp(k), 'data-side': k, 'aria-current': S.view === 'app' && S.kind === k ? '' : null }, signOf(k), h('span', {}, PROGRAMS[k].name))));
}
const narrow = matchMedia('(max-width: 760px)');
const side = h('aside', {},
  h('div', { class: 'brand' }, icon('logo'), h('span', {}, 'Allodial Drive')),
  h('button', { class: 'add', onclick: (e) => adding(e.currentTarget) }, icon('add'), h('span', {}, 'Add')),
  nav, own,
  h('div', { class: 'low' },
    h('button', { 'data-go': 'computers', onclick: () => go('computers') }, icon('computers'), h('span', {}, Phone ? 'Phone' : 'Computers')),
    !real && h('button', { class: 'demo', onclick: (e) => menu(e.currentTarget, [
      ['Show the first start', () => firstStart()],
      [S.online ? 'Lose the connection' : 'Connect again', () => { S.online = !S.online; render(); }],
      ['Change a file on the laptop', elsewhere],
      ['Change dark and light', darkLight],
      ['Reset the made-up files', () => { S.files = madeUpFiles(); S.computers = COMPUTERS.map((c) => ({ ...c })); S.online = true; go('files'); }],
    ], true) }, h('span', {}, 'Try things out')),
    h('p', {}, real ? '' : 'Made-up files. Nothing leaves this page.')));
const notice = () => { $('.low p', side).textContent = { try: 'A try-out with test words that everybody knows. Not for your own files.', words: 'An early version. Keep another copy of your files.' }[['app', 'device'].includes(S.how) ? 'words' : S.how] || ''; };
function darkLight() { document.documentElement.style.colorScheme = dark() ? 'light' : 'dark'; }
const dark = () => { const c = document.documentElement.style.colorScheme; return c ? c === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
$('#app').append(side, h('div', { id: 'top' }, h('label', { class: 'search' }, icon('search'), search, h('kbd', {}, '/')),
  programsButton(), Me.face), main, foot, picker);

function go(place, folder = null, from = null, kind = null) {
  leaveTime(true);
  // Somebody who goes back to a folder from one inside of it is where they were.
  const { view, folder: old, query } = S, box = $('#scroll'), was = view === 'files' && !query;
  const up = was && place === 'files' && old && old !== folder && (!folder || pathAt(S.files, old, Infinity)?.some((p) => p.f.id === folder));
  if (was) tops.set(old, box.scrollTop);
  Object.assign(S, { view: place, folder, kind, query: '', last: null });
  search.value = '';
  S.picked.clear();
  render({ from, fresh: true });
  if (up) box.scrollTop = tops.get(folder) || 0;
}
const tops = new Map();

/** The page of a program: its files wherever they are, and what a new one can start with. */
const goApp = (kind) => go('app', null, null, kind);
const belongs = ({ f, v }, kind) => f.type === kind || PROGRAMS[kind] === importer(f, v);

function shown() {
  const all = [...S.files.values()].filter((f) => !unseen(f)).map((f) => ({ f, v: at(f, S.time) })).filter((i) => i.v);
  const q = S.query.toLowerCase(), has = (v) => v.name.toLowerCase().includes(q) || found(v);
  let out;
  if (S.view === 'deleted') out = all.filter((i) => i.v.gone && (!q || has(i.v)));
  else {
    out = all.filter((i) => !i.v.gone);
    if (S.view === 'app') out = out.filter((i) => belongs(i, S.kind) && pathAt(S.files, i.f.id, S.time));
    if (q) out = out.filter((i) => has(i.v) && pathAt(S.files, i.f.id, S.time));
    else if (S.view === 'app');
    else if (S.view === 'recent') out = out.filter((i) => !isFolder(i.f) && pathAt(S.files, i.f.id, S.time)).sort((a, b) => b.v.t - a.v.t).slice(0, 24);
    else out = S.folder && !pathAt(S.files, S.folder, S.time) ? [] : out.filter((i) => i.v.parent === S.folder);
  }
  if (S.view === 'recent' && !q) return out;
  if (S.view === 'deleted') return out.sort((a, b) => b.v.t - a.v.t);
  const count = { when: whenOf, size: sizeOf }[sorting()], much = count && new Map(out.map((i) => [i, count(i.f)]));
  const by = count ? (a, b) => much.get(b) - much.get(a) : (a, b) => inOrder(a.v.name, b.v.name);
  return out.sort((a, b) => isFolder(b.f) - isFolder(a.f) || (S.down ? -by(a, b) : by(a, b)) || by(a, b));
}

/** The page of a program begins with the newest, and a folder with A. Each keeps what somebody chose for it. */
const sorting = () => (S.view === 'app' ? S.sortApp : S.sort);

const inOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

/** What is in each folder at the time that is shown, as [file, version]. While the list is drawn it is made at most once for all of it. */
let within = null, once = false;
function contents() {
  if (within) return within;
  const all = new Map();
  for (const f of S.files.values()) { const v = at(f, S.time); if (!v || v.gone) continue; const l = all.get(v.parent); if (l) l.push([f, v]); else all.set(v.parent, [[f, v]]); }
  if (once) within = all;
  return all;
}
function atOnce(f) { once = true; try { return f(); } finally { once = false; within = null; } }

function sizeOf(f, all) {
  if (!isFolder(f)) return at(f, S.time)?.size || 0;
  let n = 0;
  for (const [c] of (all ??= contents()).get(f.id) || []) n += sizeOf(c, all);
  return n;
}

/** When something last changed. For a folder that is the newest change of anything in it. */
function whenOf(f, v = at(f, S.time), all) {
  if (!isFolder(f) || v.gone) return v.t;
  let t = v.t;
  for (const [c, w] of (all ??= contents()).get(f.id) || []) t = Math.max(t, whenOf(c, w, all));
  return t;
}

/** Draws what should be there, and lets everything glide from where it was. */
function render({ from = null, fresh = false } = {}) {
  const files = LISTS.includes(S.view);
  const want = files ? atOnce(shown) : [];
  there = want; places = new Map(want.map((i, n) => [i.f.id, n]));
  for (const id of [...S.picked]) if (!places.has(id)) S.picked.delete(id);

  const before = new Map();
  if (!fresh) for (const [id, el] of items) before.set(id, [el.getBoundingClientRect(), el.firstChild.getBoundingClientRect()]);
  const scroll = $('#scroll');
  const box = scroll.getBoundingClientRect();
  const near = (r) => r.bottom > box.top - 200 && r.top < box.bottom + 200;

  for (const [id, el] of items) if (!places.has(id)) {
    const r = before.get(id)?.[0];
    if (r && near(r) && !still() && !el.dataset.taken) {
      const ghost = el.cloneNode(true);
      ghost.removeAttribute('id');
      ghost.className += ' ghost';
      Object.assign(ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      ghost.dataset.layout = list.dataset.layout;
      document.body.append(ghost);
      ghost.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.94)' }], { duration: 150, easing: 'ease-out' }).onfinish = () => ghost.remove();
    }
    el.remove();
    items.delete(id);
  }

  list.dataset.layout = S.layout;
  list.dataset.view = S.view;
  list.hidden = !files;
  document.body.classList.toggle('then', S.time !== Infinity);
  // Of many only those are drawn that somebody can see, and those close to them.
  many = want.length > MANY;
  list.classList.toggle('far', many);
  if (many) measure(); else { grid = null; list.style.height = ''; atOnce(() => draw(want.map((_, n) => n), true)); }
  if (fresh) scroll.scrollTop = 0;
  fillNear(true);

  if (fresh) {
    if (!still()) {
      const target = files ? list : page, b = target.getBoundingClientRect();
      const origin = from ? `${from.left + from.width / 2 - b.left}px ${from.top + from.height / 2 - b.top}px` : '50% 0';
      target.animate([{ opacity: 0, transform: from ? 'scale(.9)' : 'translateY(6px)', transformOrigin: origin }, { opacity: 1, transform: 'none', transformOrigin: origin }], { duration: 190, easing: EASE });
    }
  } else if (!still()) {
    // First all of them stop, then all are measured, and then they move. In turns the browser would lay out the page again for each.
    const drawn = [...items], parts = new Set(drawn.flatMap(([, el]) => [el, el.firstChild]));
    for (const a of list.getAnimations({ subtree: true })) if (parts.has(a.effect.target) && !a.effect.pseudoElement) a.cancel();
    const now = drawn.map(([id, el]) => [el, el.getBoundingClientRect(), el.firstChild.getBoundingClientRect(), before.get(id)]);
    for (const [el, b, tb, old] of now) {
      if (!old) { if (near(b)) el.animate([{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE }); continue; }
      const [a, ta] = old;
      if (!near(a) && !near(b)) continue;
      const dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) + Math.abs(dy) > 0.5) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 280, easing: EASE });
      if (Math.abs(ta.width - tb.width) > 1) {
        const tx = ta.left - a.left - (tb.left - b.left), ty = ta.top - a.top - (tb.top - b.top);
        el.firstChild.animate([{ transformOrigin: '0 0', transform: `translate(${tx}px,${ty}px) scale(${ta.width / tb.width},${ta.height / tb.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 280, easing: EASE });
      }
    }
  }

  beginnings();
  page.hidden = files && want.length > 0;
  page.className = '';
  if (S.view === 'storage') storagePage();
  else if (S.view === 'computers') computersPage();
  else if (!want.length) page.replaceChildren(emptiness()), (page.className = 'empty');
  header(want);
  status();
  Me.look();
  tint();
  for (const b of side.querySelectorAll('[data-go]')) b.toggleAttribute('aria-current', b.dataset.go === S.view);
  for (const b of own.children) b.toggleAttribute('aria-current', S.view === 'app' && b.dataset.side === S.kind);
  search.placeholder = S.view === 'app' ? `Search in ${PROGRAMS[S.kind].name}` : 'Search your files';
}

/** What a new file of a program can start with, above the ones that are there. */
function beginnings() {
  const kind = S.view === 'app' && !S.query && S.time === Infinity ? S.kind : null, p = PROGRAMS[kind];
  begin.hidden = !kind;
  if (!kind || begin.dataset.kind === kind) return;
  begin.dataset.kind = kind;
  const card = (name, what, picture, act) => h('button', { type: 'button', title: what || null, onclick: act }, picture, h('span', {}, name));
  const cards = h('div', { class: 'cards' }, card(p.new, '', h('div', { class: 'thumb new' }, icon('add')), () => newFile(kind)));
  begin.replaceChildren(h('h2', {}, 'Start something new'), cards);
  loaded(kind).then((P) => cards.append(...(P.starts || []).map((x) => card(x.name, x.what, x.look?.() || thumb({ type: kind }, { name: x.name, body: P.preview(x.make()) }), () => newFile(kind, x)))),
    () => { if (begin.dataset.kind === kind) begin.dataset.kind = ''; }); // it is tried again the next time
}

const newest = (f) => (contents().get(f.id) || []).filter(([c]) => !isFolder(c) && !unseen(c)).sort((a, b) => b[1].t - a[1].t).slice(0, 2).reverse();

const MANY = 300, AROUND = 900; // from so many files on only those near the screen are drawn, and that is how far beyond its edge they are ready, in pixels
let there = [], places = new Map(), many = false; // every file of the list as { f, v }, and which one it is
let grid = null, near = {}, slower = 0, carried = []; // how the files stand, which of them are drawn, and which are being dragged
const order = () => there.map((i) => i.f.id);

/** Measures how high a file is and how many are beside each other. Every place follows from that, also of those that aren't drawn. */
function measure() {
  if (!many || list.hidden) return;
  if (!list.firstChild) atOnce(() => draw([0]));
  const css = getComputedStyle(list), rows = css.display === 'grid', cols = rows ? css.gridTemplateColumns.split(' ').length : 1, gap = rows ? parseFloat(css.rowGap) || 0 : 0;
  const tall = parseFloat(getComputedStyle(list.firstChild).height), step = tall + gap; // the first that is drawn is as high as what is in it, and the others are as high as that
  grid = { cols, gap, step };
  list.style.setProperty('--tall', `${tall}px`);
  list.style.setProperty('--wide', `calc((100% - ${(cols - 1) * gap}px) / ${cols})`);
  list.style.height = `${Math.ceil(there.length / cols) * step - gap}px`;
}
/** Puts the file with the number `n` where it belongs. A screen reader hears which of how many it is. */
function stand(el, n) {
  el.style.top = grid ? `${Math.floor(n / grid.cols) * grid.step}px` : '';
  el.style.left = grid ? `calc((100% + ${grid.gap}px) / ${grid.cols} * ${n % grid.cols})` : '';
  for (const [name, value] of [['aria-posinset', n + 1], ['aria-setsize', there.length]]) many ? el.setAttribute(name, value) : el.removeAttribute(name);
}
/** Draws the files with these numbers, which go upwards, between those that are there. With `again` it also looks at what is in those. */
function draw(numbers, again) {
  let spot = list.firstElementChild;
  for (const n of numbers) {
    const i = there[n], id = i.f.id; let el = items.get(id); const is = !!el;
    if (!is) items.set(id, (el = h('div', { class: 'item', role: 'option', id: 'i-' + id, 'data-id': id })));
    el.of = i;
    if (!is || again) { stand(el, n); fill(el, i); el.classList.toggle('away', carried.includes(id)); }
    if (!again) while (spot && places.get(spot.dataset.id) < n) spot = spot.nextElementSibling;
    if (spot === el) spot = spot.nextElementSibling; else list.insertBefore(el, spot);
  }
}
/** The item of a file. It is drawn if it wasn't. */
function itemOf(id) { if (!items.has(id) && places.has(id)) atOnce(() => draw([places.get(id)])); return items.get(id); }
/** Scrolls so far that a file can be seen. */
function reveal(id) { itemOf(id)?.scrollIntoView({ block: 'nearest' }); fillNear(); }
/** Draws what is in sight or close to it, and lets go of what is far away. The one that was picked last stays, since a screen reader is at it, and so does one with the cursor in it. */
function fillNear(again) {
  if (!many || list.hidden) return;
  const scroll = $('#scroll'), top = scroll.scrollTop - (list.offsetTop - (list.offsetParent === scroll ? 0 : scroll.offsetTop)), { cols, step } = grid;
  // While the list flies past, only what the next moment shows is drawn. The rest follows when it is slower.
  const by = top - near.top, flies = !again && Math.abs(by) > scroll.clientHeight / 4, up = flies ? Math.max(0, -by) : AROUND, down = flies ? Math.max(0, by) : AROUND;
  const a = Math.max(0, Math.floor((top - Math.min(up, AROUND)) / step)) * cols, b = Math.min(there.length, Math.ceil((top + scroll.clientHeight + Math.min(down, AROUND)) / step) * cols);
  clearTimeout(slower);
  if (flies) slower = setTimeout(fillNear, 80);
  near.top = top;
  if (!again && a === near.a && b === near.b) return;
  near = { a, b, top };
  const numbers = [];
  for (const [id, el] of items) {
    const n = places.get(id);
    if (n >= a && n < b) continue;
    if (id === S.last || el.contains(document.activeElement)) numbers.push(n); else { el.remove(); items.delete(id); }
  }
  for (let n = a; n < b; n++) numbers.push(n);
  atOnce(() => draw(numbers.sort((x, y) => x - y), again));
}

function fill(el, { f, v }) {
  const then = S.time !== Infinity, key = `${f.v.indexOf(v)} ${v.name} ${v.parent} ${v.body?.n} ${f.type} ${S.view} ${then} ${f.clash ? 1 : 0} ${f.sync.state} ${S.online} ${S.query} ${v.body?.inside === undefined}`;
  const picked = S.picked.has(f.id);
  el.classList.toggle('picked', picked);
  el.setAttribute('aria-selected', picked);
  if (el.dataset.key === key && !isFolder(f)) { $('.when', el).textContent = words.when(v.t); return; }
  el.dataset.key = key;
  const says = S.query && found(v), where = says || (S.query || S.view !== 'files' ? pathOf(v.parent) : '');
  el.classList.toggle('inside', !!says);
  el.replaceChildren(thumb(f, v, isFolder(f) ? newest(f) : []),
    h('div', { class: 'name' }, markOf(f), signOf(f.type), h('span', { title: v.name }, ...lit(v.name))),
    h('div', { class: 'where' }, where),
    h('div', { class: 'when' }, S.view === 'deleted' ? `Deleted ${when(v.t)}` : words.when(whenOf(f, v))),
    h('div', { class: 'size' }, isFolder(f) ? words.size(sizeOf(f)).replace('0 bytes', 'Empty') : words.size(v.size)));
}

function lit(name) {
  const i = S.query ? name.toLowerCase().indexOf(S.query.toLowerCase()) : -1;
  return i < 0 ? [name] : [name.slice(0, i), h('mark', {}, name.slice(i, i + S.query.length)), name.slice(i + S.query.length)];
}

const pathOf = (parent) => ['Files', ...(pathAt(S.files, parent, S.time) || []).map((p) => p.v.name)].join(' / ');

function emptiness() {
  if (!S.ready) return h('div', {}, h('p', {}, S.trouble || 'Opening your files'));
  const [big, small] = S.query && looks.left ? ['Looking inside your files', `${words.count(looks.left, 'file')} left`] : S.query && looks.missed ? [`Nothing has “${S.query}” in it so far`, `${words.count(looks.missed, 'file')} couldn’t be looked into without a connection.`] : S.query ? [`Nothing has “${S.query}” in it`, 'Search looks at the names of all your files, and inside the ones made of text.']
    : S.view === 'deleted' ? ['Nothing is deleted', S.keep ? `What you delete waits here for ${kept()}.` : 'What you delete waits here until you remove it for good.']
    : S.time !== Infinity ? ['Nothing was here yet', 'Pull the tape to a later day.']
    : S.view === 'recent' ? ['Nothing yet', 'Files you add or change show up here.']
    : S.view === 'app' ? ['Nothing here yet', `Everything you make with ${PROGRAMS[S.kind].name} shows up here, whichever folder it is in.`]
    : ['This folder is empty', Phone ? 'The button with the plus adds something.' : 'Drop files here, or use Add.'];
  return h('div', {}, h('h2', {}, big), h('p', {}, small));
}

function header(want) {
  const picked = [...S.picked].map((id) => S.files.get(id)), then = S.time !== Infinity;
  const button = (text, act, more = {}) => h('button', { class: 'quiet', onclick: act, ...more }, text);
  // The path stays where it is while something is picked, because it is also where things can be dropped.
  let left, right = [];
  if (S.view === 'files' && !S.query) {
    const path = S.folder ? pathAt(S.files, S.folder, then ? S.time : Infinity) || pathAt(S.files, S.folder, Infinity) || [] : [];
    const crumb = (id, name, last) => last ? h('h1', {}, name) : [h('button', { 'data-drop': id || 'top', onclick: () => (then ? (S.folder = id, render()) : go('files', id)) }, name), h('i', {}, '/')];
    left = h('div', { class: 'title path' }, crumb(null, 'Files', !path.length), path.map((p, i) => crumb(p.f.id, p.v.name, i === path.length - 1)));
  } else if (S.view === 'app' && !S.query) left = h('div', { class: 'title of' }, signOf(S.kind), h('h1', {}, PROGRAMS[S.kind].name));
  else left = h('div', { class: 'title' }, h('h1', {}, S.query ? words.count(want.length, 'match', 'matches') : { recent: 'Recent', deleted: 'Deleted', storage: 'Storage', computers: Phone ? 'This phone' : 'Computers' }[S.view]), S.query && looks.left && want.length ? h('span', { class: 'many' }, `Looking inside ${words.count(looks.left, 'more file')}`) : '');
  if (picked.length && !then) {
    const one = picked.length === 1 && picked[0], ids = picked.map((f) => f.id);
    right = S.view === 'deleted'
      ? [button('Bring back', () => bringBack(ids), { class: 'solid' }), button('Remove for good', () => forGood(ids))]
      : [one && button('Open', () => openFile(one)), one && !isFolder(one) && button('History', () => view(one, true)), one && button('Rename', () => rename(one)),
        button('Move', () => chooseFolder(ids)), button('Download', () => downloads(ids)), button('Delete', () => remove(ids))];
    if (!one) right.unshift(h('span', { class: 'many' }, `${picked.length} selected`));
    right.push(h('button', { class: 'round', 'aria-label': 'Clear the selection', onclick: () => { S.picked.clear(); render(); } }, icon('close')));
  } else {
    if (['files', 'app'].includes(S.view) && want.length) {
      const names = { name: 'Name', when: 'Newest first', size: 'Largest first' };
      right.push(h('button', { class: 'quiet', onclick: (e) => menu(e.currentTarget, Object.entries(names).map(([k, n]) => [n, () => { S.down = sorting() === k && !S.down; S[S.view === 'app' ? 'sortApp' : 'sort'] = k; render(); }, sorting() === k])) }, `Sort: ${names[sorting()].toLowerCase()}`));
    }
    if (LISTS.includes(S.view)) right.push(h('div', { class: 'switch', role: 'group', 'aria-label': 'Layout' }, [['pictures', 'Pictures'], ['list', 'List']].map(([k, n]) =>
      h('button', { 'aria-pressed': String(S.layout === k), 'aria-label': n, title: n, onclick: () => { S.layout = k; render(); } }, icon(k)))));
  }
  head.replaceChildren(left, h('div', { class: 'actions' }, right));
}

// A button that is replaced between pressing and letting go does nothing.
let pressed = 0;
addEventListener('pointerdown', () => { clearTimeout(pressed); pressed = setTimeout(() => { pressed = 0; }, 2000); }, true);
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { clearTimeout(pressed); setTimeout(() => { pressed = 0; }); }, true);

function status() {
  if (S.tape) return;
  Servers.says();
  const all = [...S.files.values()], n = uploading().length;
  const wrong = all.filter((f) => cur(f) && !cur(f).gone && f.sync.state === 'stuck'), two = all.filter((f) => f.clash && !cur(f).gone);
  const key = S.over && h('button', { class: 'alert stuck', onclick: () => { newer = null; newKeyThere(true); } }, 'Use it');
  const one = (list, text, act, kind) => list.length && h('button', { class: `alert ${kind}`, onclick: act }, text);
  const line = Servers.status(n) || (!S.online ? ['stuck', n ? `No connection. ${words.count(n, 'change')} ${n === 1 ? 'is' : 'are'} waiting here` : 'No connection. You can go on working']
    : n ? ['moving', `${words.count(n, 'file')} on ${n === 1 ? 'its' : 'their'} way`]
    : S.over ? ['stuck', `${HERE} needs the new key`]
    : S.trouble ? ['stuck', S.trouble]
    : !S.ready ? ['moving', 'Opening']
    : !S.safe && !wrong.length ? ['moving', 'Making sure that everything is stored']
    : ['safe', wrong.length || two.length ? 'The rest is safe' : 'Everything is safe']);
  const sig = JSON.stringify([S.over, line, wrong.length, two.length]);
  if (foot.dataset.sig === sig) return;
  if (pressed) return void setTimeout(status, 50);
  foot.dataset.sig = sig;
  foot.className = '';
  foot.replaceChildren(
    h('div', { class: 'state', role: 'status' }, h('span', { class: `mark ${line[0]}${line[0] === 'moving' ? ' spin' : ''}`, html: ICON[line[0]] }), h('span', {}, line[1])),
    key || '',
    one(wrong, `${wrong.length} stuck`, () => { const f = wrong[0]; show(f); why(f, itemOf(f.id)?.querySelector('.mark') || foot); }, 'stuck') || '',
    one(two, `${two.length} with two versions`, () => openClash(two[0]), 'two') || '',
    h('button', { class: 'back-in-time', 'aria-label': 'Go back in time', onclick: enterTime }, icon('time'), h('span', {}, 'Go back in time')));
}

/** Goes to where a file is and picks it. */
function show(f) {
  if (S.view !== 'files' || S.folder !== cur(f).parent || S.query) go('files', cur(f).parent);
  S.picked = new Set([f.id]);
  render();
  reveal(f.id);
}

// ---- the whole folder at another time --------------------------------------------------------------------

/**
 * A program saves every few seconds while somebody writes. All of that is one step back in time, until there is a break of
 * ten minutes, an hour is over or something else happens. It says when each step begins and ends.
 */
function stepsOf(all) {
  const steps = [];
  let last;
  for (const e of [...all].sort((a, b) => a.v.t - b.v.t)) {
    const step = steps[steps.length - 1], more = last && last.f === e.f && last.v.act === 'edited' && e.v.act === 'edited';
    if (more && e.v.t - last.v.t < 10 * MINUTE && e.v.t - step[0] < HOUR) step[1] = e.v.t; else steps.push([e.v.t, e.v.t]);
    last = e;
  }
  return steps;
}

function enterTime() {
  toasts.replaceChildren(); // they would cover the tape
  if (!['files', 'recent'].includes(S.view) || S.query) go('files');
  if (S.view === 'recent') go('files');
  S.picked.clear();
  const all = [...S.files.values()].filter((f) => !unseen(f)).flatMap((f) => f.v.map((v) => ({ f, v }))).sort((a, b) => a.v.t - b.v.t);
  const title = h('strong', {}), what = h('span', {}), ok = h('button', { class: 'solid', onclick: putBack }, 'Put everything back to this');
  let sig = '';
  const move = (t) => {
    S.time = t;
    const last = [...all].reverse().find((e) => e.v.t <= t);
    title.textContent = t === Infinity ? 'Now' : words.moment(t);
    what.textContent = t === Infinity ? 'Pull the tape to see everything as it was' : last ? `Last change until then: ${last.v.name} ${last.v.act} on ${where(last.v.by)}` : 'Before the first file';
    ok.disabled = t === Infinity;
    const next = all.filter((e) => e.v.t <= t).length + (t === Infinity ? 'n' : '');
    if (next !== sig) { sig = next; render(); }
  };
  S.tape = makeTape({ events: all.map((e) => e.v.t), steps: stepsOf(all), from: real ? Math.min(...all.map((e) => e.v.t), now() - MINUTE) - 1000 : now() - 90 * DAY, label: 'Time', onmove: move });
  foot.dataset.sig = '';
  foot.className = 'time';
  foot.replaceChildren(h('div', { class: 'moment' }, h('div', { 'aria-live': 'polite' }, title, what),
    h('div', { class: 'actions' },
      h('button', { class: 'round', 'aria-label': 'One change back', title: 'One change back', onclick: () => S.tape.step(true) }, icon('back')),
      h('button', { class: 'round', 'aria-label': 'One change forward', title: 'One change forward', onclick: () => S.tape.step(false) }, icon('next')),
      ok, h('button', { class: 'quiet', onclick: () => leaveTime() }, 'Back to now'))), S.tape.el);
  if (!still()) foot.animate([{ transform: 'translateY(70%)' }, { transform: 'none' }], { duration: 260, easing: EASE });
  move(Infinity);
  S.tape.el.focus({ preventScroll: true });
}

function leaveTime(silent) {
  if (!S.tape) return;
  S.tape.end();
  S.tape = null;
  S.time = Infinity;
  foot.dataset.sig = '';
  if (!silent) render(); else document.body.classList.remove('then');
  if (!still()) foot.animate([{ transform: 'translateY(30%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: EASE });
}

function backTo(t) {
  const list = [];
  for (const f of S.files.values()) {
    const then = at(f, t), n = cur(f), gone = !then || then.gone;
    if (gone && n.gone) continue;
    if (gone !== n.gone || then.name !== n.name || then.parent !== n.parent || then.body !== n.body || then.size !== n.size)
      list.push([f, gone ? { gone: true } : { name: then.name, parent: then.parent, body: then.body, size: then.size, ver: then.ver, gone: false }]);
  }
  return list;
}

function putBack() {
  const t = S.time, list = backTo(t);
  S.tape.end(); S.tape = null; S.time = Infinity; foot.dataset.sig = '';
  if (!list.length) { render(); return toast('It already looks like that'); }
  undoable(list, 'put back', `${words.count(list.length, 'file')} put back to ${words.moment(t)}`);
}

// ---- opening a file ----------------------------------------------------------------------------------------

/** Not called `open`, since that would take the place of the browser's own. */
function openFile(f) {
  if (isFolder(f)) {
    if (S.view === 'deleted') return;
    const r = itemOf(f.id)?.firstChild.getBoundingClientRect();
    if (S.time !== Infinity) { S.folder = f.id; return render(); }
    return go('files', f.id, r);
  }
  view(f);
}

/** Stands where the file will be until it has arrived. */
function opening(f, v, edit, then) {
  if (then && (!real || real.isOpen(f, v.body))) return null;
  const ring = h('span', { class: 'mark moving spin', html: ICON.moving }), says = h('p', {}, 'Opening');
  const box = h('div', { class: 'paper none wait' }, ring, says);
  real.open(f, v, (p) => { ring.classList.remove('spin'); ring.style.setProperty('--p', p * 100); }).then(() => {
    if (!box.isConnected) return;
    if (then) return then();
    const now = paper(f, v, edit);
    box.replaceWith(now);
    if (!still()) now.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    if (now.tagName === 'TEXTAREA' && !now.value) now.focus();
  }, (e) => { ring.className = 'mark stuck'; ring.innerHTML = ICON.stuck; says.textContent = e.message; });
  return box;
}

function paper(f, v, edit) {
  const b = v.body || {};
  if (real && !real.isOpen(f, b)) return opening(f, v, edit);
  if (real && f.type === 'video') return h('video', { class: 'photo real', src: b.url, controls: true, 'aria-label': v.name });
  if (f.type === 'image') return h('img', { class: `photo${b.url ? ' real' : ''}`, src: b.url || photo(b.seed), alt: v.name, draggable: 'false' });
  if (f.type === 'text') {
    if (!edit) return h('div', { class: 'paper text' }, b.text || '');
    const area = h('textarea', { class: 'paper text', spellcheck: 'false', 'aria-label': v.name, placeholder: 'Write something' });
    area.value = b.text || '';
    let wait = 0, on = v.ver || 'mine', first = 0;
    const draft = keepDrafts(f, { owes: () => !!wait || !!f.waiting, bytes: () => new TextEncoder().encode(area.value), on: () => on, says: edit.says });
    area.end = () => draft.end();
    const save = () => {
      clearTimeout(wait);
      first = 0;
      if (!wait || area.value === cur(f).body.text) return void (wait = 0);
      wait = 0;
      change([[f, { ...(cur(f).gone ? home(f) : {}), body: words2body(area.value), size: new Blob([area.value]).size, ver: null, on }]], 'edited');
      on = 'mine';
      edit();
    };
    // After a pause, and at the latest after ten seconds for somebody who never makes one.
    area.addEventListener('input', () => { clearTimeout(wait); first ||= performance.now(); wait = setTimeout(save, Math.max(0, Math.min(real ? 2000 : 900, first + 1e4 - performance.now()))); draft.look(); });
    // What another computer writes shows up here, unless something is being typed. What is typed says which
    // version it goes on from, so nothing that came in between gets lost.
    area.fresh = async () => {
      const b = cur(f).body;
      if (f.clash || f.waiting) return;
      try { await real.open(f, cur(f)); } catch { return; }
      if (wait || cur(f).body !== b || f.waiting) return;
      on = f.head;
      if (area.value === b.text) return;
      const [from, to] = [area.selectionStart, area.selectionEnd], top = area.scrollTop;
      area.value = b.text;
      area.setSelectionRange(from, to);
      area.scrollTop = top;
    };
    area.addEventListener('blur', save);
    return area;
  }
  const p = importer(f, v);
  if (p) {
    const says = h('p', {}, `A copy that you can edit here goes beside it. This one stays as it is.`);
    const make = h('button', { class: 'solid', onclick: async () => {
      make.disabled = true;
      try { const show = await openAsOurs(f, v); if (!show) { make.disabled = false; return; } await make.closest('dialog.viewer').leave(true); show(); } catch (e) { make.disabled = false; says.textContent = `It can’t be read. ${e.message}`; }
    } }, `Open in ${p.name}`);
    return h('div', { class: 'paper none' }, thumb(f, v), h('h2', {}, v.name), says, h('div', { class: 'actions' }, h('button', { class: 'quiet edge', onclick: () => download(f, v) }, 'Download'), make));
  }
  const says = f.type === 'video' ? 'It isn’t completely stored yet, so it can’t play here.' : Phone ? 'This kind of file opens in another app.' : 'This kind of file opens in a program on your computer.';
  return h('div', { class: 'paper none' }, thumb(f, v), h('h2', {}, v.name), h('p', {}, says), h('button', { class: 'solid', onclick: () => download(f, v) }, 'Download'));
}

function view(f, history = false) {
  if (PROGRAMS[f.type]?.whole) return PROGRAMS[f.type].whole();
  const from = itemOf(f.id)?.firstChild.getBoundingClientRect();
  const past = S.time;
  let tape = null, t = past, sig = '';
  const stage = h('div', { class: 'stage' }), bar = h('div', { class: 'viewbar' }), low = h('div', { class: 'viewlow' });
  const box = h('dialog', { class: 'viewer', 'aria-label': cur(f).name }, bar, stage, low);
  box.app = PROGRAMS[f.type]?.app ?? 'drive';
  tint(box.app); // some of them read their colors before they are on the page
  const around = there.map((i) => i.f).filter((o) => !isFolder(o));

  let program = null;
  const sheet = () => {
    const v = at(f, t) || f.v[0];
    stage.firstChild?.end?.();
    program?.close().catch(() => {});
    program = null;
    box.classList.toggle('full', ours(f));
    if (ours(f)) {
      box.program = program = runProgram(f, v, t === Infinity && S.view !== 'deleted' && !history && topbar);
      return stage.replaceChildren(program.el);
    }
    box.program = null;
    stage.replaceChildren(paper(f, v, t === Infinity && S.view !== 'deleted' && !history && topbar));
  };
  // The bar keeps its buttons, and only what they say changes. One that is replaced while somebody presses it does nothing.
  const step = async (d) => { const o = around[(around.indexOf(f) + d + around.length) % around.length]; if (await close(true)) view(o); };
  const shown = () => at(f, t) || f.v[0], name = h('h1', {}), about = h('span', {}), state = h('span', { class: 'saves' }), actions = h('div', { class: 'actions' });
  const steps = [h('button', { class: 'round', 'aria-label': 'Previous file', onclick: () => step(-1) }, icon('back')), h('button', { class: 'round', 'aria-label': 'Next file', onclick: () => step(1) }, icon('next'))];
  const versions = h('button', { class: 'quiet', onclick: async () => { document.activeElement?.blur(); if (!await put()) return; history = !history; low.className = 'viewlow'; t = Infinity; draw(); } });
  const toOurs = h('button', { class: 'quiet', onclick: async () => {
    document.activeElement?.blur();
    try { const show = await openAsOurs(f, at(f, t)); if (!show) return; await close(true); show(); } catch (e) { toast(`It can’t be read. ${e.message}`); }
  } });
  const save = h('button', { class: 'quiet', onclick: () => download(f, shown()) }, 'Download');
  const row = menuRow(() => {
    if (!program || history || t !== Infinity || S.view === 'deleted') return [];
    const more = program.menus?.() || [];
    return [['File', fileLines(f, { leave: () => close(true), history: () => versions.click(), retitle, more: more.find(([n]) => n === 'File')?.[1] })], ...more.filter(([n]) => n !== 'File')];
  });
  // On a phone there is only room for the first menu.
  const dots = h('button', { class: 'round dots', 'aria-label': 'What to do with this file', 'aria-haspopup': 'menu', onclick: () => menu(dots, row.lines('File')) }, icon('more'));
  /** The name is changed where it stands. */
  function retitle() {
    const v = cur(f), end = extension(v.name), field = h('input', { type: 'text', value: withoutEnding(v.name), 'aria-label': 'New name', spellcheck: 'false' });
    let over = false;
    const done = (keep) => {
      if (over) return;
      over = true; field.replaceWith(name);
      const to = field.value.trim().replaceAll('/', '-');
      if (keep && to && to !== withoutEnding(v.name)) { change([[f, { name: freeName(end ? `${to}.${end}` : to, cur(f).parent, f) }]], 'renamed'); render(); topbar(); }
    };
    field.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.preventDefault(); done(false); } });
    field.addEventListener('blur', () => done(true));
    name.replaceWith(field); field.focus(); field.select();
  }
  name.addEventListener('click', () => { if (row.children.length) retitle(); });
  bar.append(h('button', { class: 'round', 'aria-label': 'Close', onclick: () => close() }, icon('close')), PROGRAMS[f.type]?.new
    ? h('button', { class: 'sign', 'aria-label': `All of ${PROGRAMS[f.type].name}`, title: `All of ${PROGRAMS[f.type].name}`, onclick: async () => { if (await close(true)) goApp(f.type); } }, signOf(f.type)) : signOf(f.type) ?? '', h('div', { class: 'title' }, name, h('div', {}, about, state), row), actions, programsButton(() => close(true)));
  const SAYS = { owed: 'Not saved yet', kept: Phone ? 'Draft kept' : 'Draft kept on this computer', safe: 'Saved' };
  topbar.says = (s) => { state.textContent = SAYS[s]; state.dataset.is = s; };
  function topbar() {
    const v = shown(), other = real && f.type === 'text' && !history && importer(f, v);
    name.textContent = v.name;
    about.textContent = `${words.size(v.size)}, ${v.act} on ${where(v.by)}, ${when(v.t)}`;
    versions.textContent = history ? 'Close history' : `History (${stepsOf(f.v.map((v) => ({ f, v }))).length})`;
    versions.setAttribute('aria-pressed', String(history));
    if (other) toOurs.textContent = `Open in ${other.name}`;
    row.draw();
    bar.classList.toggle('menued', !!row.children.length);
    const all = [...(around.length > 1 && !history ? steps : []), past === Infinity && versions, other && toOurs, (real || !history) && save, row.children.length && dots].filter(Boolean);
    if (all.length !== actions.children.length || all.some((e, i) => e !== actions.children[i])) actions.replaceChildren(...all);
  }
  function draw() {
    tape?.end();
    tape = null;
    topbar();
    sheet();
    low.replaceChildren();
    if (!history) return;
    const title = h('strong', {}), what = h('span', {});
    const ok = h('button', { class: 'solid', onclick: async () => {
      const v = at(f, t);
      if (!await close(true)) return;
      undoable([[f, { body: v.body, size: v.size, name: v.name, ver: v.ver }]], 'put back', `${v.name} is back to ${words.moment(v.t)}`);
    } }, 'Bring this version back');
    const move = (time) => {
      t = time === Infinity ? Infinity : Math.max(time, f.v[0].t);
      const v = at(f, t), n = f.v.indexOf(v);
      title.textContent = v === cur(f) ? 'Now' : words.moment(v.t);
      what.textContent = `${v.act[0].toUpperCase()}${v.act.slice(1)} on ${where(v.by)}${v === cur(f) ? `, ${words.moment(v.t)}` : ''}`;
      ok.disabled = v === cur(f) || v.gone;
      if (sig === n) return;
      const first = sig === '';
      sig = n;
      topbar(); sheet();
      if (!first && !still()) stage.firstChild.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    };
    sig = '';
    tape = makeTape({ events: f.v.map((v) => v.t), steps: stepsOf(f.v.map((v) => ({ f, v }))), from: Math.min(f.v[0].t - 1, now() - MINUTE), label: 'Versions', onmove: move });
    low.replaceChildren(h('div', { class: 'moment' }, h('div', { 'aria-live': 'polite' }, title, what), h('div', { class: 'actions' },
      h('button', { class: 'round', 'aria-label': 'Older version', onclick: () => tape.step(true) }, icon('back')),
      h('button', { class: 'round', 'aria-label': 'Newer version', onclick: () => tape.step(false) }, icon('next')), ok)), tape.el);
    move(Infinity);
    tape.el.focus({ preventScroll: true });
    if (!still()) low.animate([{ transform: 'translateY(60%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: EASE });
  }
  /** What was typed is written down before the program goes. If that fails it stays, as nothing else has it. */
  async function put() {
    stage.firstChild?.end?.();
    try { await program?.close(); } catch (e) { toast(e.message); return false; }
    program = box.program = null;
    return true;
  }
  let closing = false;
  async function close(fast) {
    if (closing) return false;
    closing = true;
    document.activeElement?.blur();
    if (program && !await put()) return closing = false;
    tape?.end();
    const end = () => { box.close(); box.remove(); };
    const to = itemOf(f.id)?.firstChild.getBoundingClientRect(), el = stage.firstChild;
    render();
    if (fast || still() || !to || !el) { end(); return true; }
    const a = el.getBoundingClientRect();
    box.classList.add('leaving');
    el.animate([{ transform: 'none' }, { transform: fit(a, to), opacity: 0.2 }], { duration: 190, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }).onfinish = end;
    return true;
  }
  box.leave = close;
  box.file = f.id;
  box.back = () => (history ? versions.click() : close());
  const fit = (a, b) => `translate(${b.left + b.width / 2 - a.left - a.width / 2}px,${b.top + b.height / 2 - a.top - a.height / 2}px) scale(${Math.max(0.05, b.width / a.width)})`;
  box.addEventListener('cancel', (e) => { if (e.target !== box) return; e.preventDefault(); if (!program || history) close(); });
  // A browser may also close it by itself, when Escape is pressed twice without a click in between.
  box.addEventListener('close', async () => { if (closing) return; closing = true; tape?.end(); await put(); render(); box.remove(); });
  box.addEventListener('click', (e) => { if (e.target === stage) close(); });
  box.addEventListener('keydown', (e) => {
    if (program && !history) { if (e.key === 'Escape') e.preventDefault(); return; }
    if (e.target.tagName === 'TEXTAREA' || history || around.length < 2) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') bar.querySelector(e.key === 'ArrowLeft' ? '[aria-label^=Prev]' : '[aria-label^=Next]')?.click();
  });
  // It was changed somewhere else while it is open here.
  let drawn = cur(f);
  box.fresh = () => {
    const v = cur(f);
    if (program) { topbar(); return program.fresh(); }
    if (history || t !== Infinity || v.gone || (v.body === drawn.body && v.name === drawn.name)) return;
    const other = v.body !== drawn.body;
    drawn = v;
    topbar();
    if (other && stage.firstChild.tagName !== 'TEXTAREA') sheet();
  };
  document.body.append(box);
  box.showModal();
  draw();
  if (f.type === 'text' && cur(f).body.text === '') stage.querySelector('textarea')?.focus();
  if (from && !still()) {
    const el = stage.firstChild, a = el.getBoundingClientRect();
    el.animate([{ transform: fit(a, from), opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: EASE });
  }
}

// ---- two versions -------------------------------------------------------------------------------------------

/** Which lines of `a` aren't in `b`, by the longest run of lines that both have. */
function only(a, b) {
  const L = a.map(() => new Array(b.length + 1).fill(0)).concat([new Array(b.length + 1).fill(0)]);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = new Set();
  for (let i = 0, j = 0; i < a.length; ) {
    if (a[i] === b[j]) i++, j++;
    else if (j < b.length && L[i][j + 1] >= L[i + 1][j]) j++;
    else out.add(i++);
  }
  return out;
}

async function openClash(f) {
  if (real) {
    if (f.type === 'text') try { await Promise.all([real.open(f, cur(f)), real.open(f, f.clash)]); } catch (e) { return toast(e.message); }
    if (f.type !== 'text' || !f.clash) return f.clash && openOther(f);
  }
  const mine = cur(f), other = f.clash, one = mine.body.text.split('\n'), two = other.body.text.split('\n');
  const box = dialog('wide');
  const side = (v, a, b, act) => {
    const marks = only(a, b);
    return h('div', { class: 'side' }, h('div', { class: 'by' }, h('strong', {}, v.by), h('span', {}, words.when(v.t))),
      h('div', { class: 'paper text' }, a.map((l, i) => h('div', { class: marks.has(i) && l ? 'only' : null }, l || '\u00a0'))),
      h('button', { class: 'solid', onclick: act }, 'Keep this one'));
  };
  const settle = (list, said) => {
    if (real) { box.shut(); return chosen(f, other, list && (list.body === mine.body ? 'mine' : 'other'), said); }
    const clash = f.clash, long = f.v.length;
    f.clash = null;
    box.shut();
    if (list) { // both go into the history, and the chosen one goes last
      f.v.push({ ...mine, body: other.body, size: other.size, t: other.t, by: other.by, act: 'edited' });
      change([[f, list]], 'chosen');
    }
    render();
    toast(said, 'Undo', () => {
      f.clash = clash;
      f.v.length = long;
      if (extra) change([[extra, { gone: true }]], 'deleted');
      render();
    });
  };
  let extra = null;
  box.append(h('h2', {}, `${mine.name} was changed in two places`), h('p', {}, 'Neither computer knew about the other yet, so both are kept. ' + (real ? 'The one you don’t choose goes to the deleted files.' : 'Whatever you choose, the other one stays in the history.')),
    h('div', { class: 'sides' },
      side(mine, one, two, () => settle({ body: mine.body, size: mine.size }, `Kept the one from ${mine.by}`)),
      side(other, two, one, () => settle({ body: other.body, size: other.size }, `Kept the one from ${other.by}`))),
    h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Decide later'),
      h('button', { class: 'quiet', onclick: () => {
        if (real) return settle(null, 'Kept both, as two files');
        extra = { id: 'k' + now(), type: f.type, v: [], sync: { state: 'safe' } };
        S.files.set(extra.id, extra);
        change([[extra, { name: freeName(mine.name.replace(/(\.\w+)?$/, ` (${other.by})$1`), mine.parent), parent: mine.parent, gone: false, body: other.body, size: other.size }]], 'added');
        settle(null, 'Kept both, as two files');
      } }, 'Keep both as two files')));
  box.showModal();
}

/** The other version is a file of its own, which isn't shown beside this one until somebody decides. */
function chosen(f, other, which, said) {
  const o = other.file;
  const list = which === 'mine' ? [[o, { gone: true }]]
    : which === 'other' ? [[f, { body: other.body, size: other.size, ver: other.ver, of: o.id }], [o, { gone: true }]]
    : [[o, { name: freeName(cur(f).name.replace(/(\.\w+)?$/, ` (${other.by})$1`), cur(f).parent) }]];
  f.clash = null;
  o.side = false;
  change(list, which === 'other' ? 'chosen' : which ? 'deleted' : 'renamed');
  render();
  toast(said);
}

/** Two versions of something that can't be compared line by line. */
function openOther(f) {
  const mine = cur(f), other = f.clash, box = dialog('wide');
  const side = (v, which) => h('div', { class: 'side' }, h('div', { class: 'by' }, h('strong', {}, v.by), h('span', {}, `${words.size(v.size)}, ${when(v.t)}`)),
    h('div', { class: 'paper pic' }, thumb(f, v)), h('button', { class: 'quiet edge', onclick: () => download(f, v) }, 'Download'),
    h('button', { class: 'solid', onclick: () => { box.shut(); chosen(f, other, which, `Kept the one from ${where(v.by)}`); } }, 'Keep this one'));
  box.append(h('h2', {}, `${mine.name} was changed in two places`), h('p', {}, 'Neither computer knew about the other yet, so both are kept. The one you don’t choose goes to the deleted files.'),
    h('div', { class: 'sides' }, side(mine, 'mine'), side(other, 'other')),
    h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Decide later'),
      h('button', { class: 'quiet', onclick: () => { box.shut(); chosen(f, other, null, 'Kept both, as two files'); } }, 'Keep both as two files')));
  box.showModal();
}

/** Why a file is stuck, next to its flag. */
function why(f, near) {
  popup(near, h('div', { class: 'why' }, h('strong', {}, cur(f).name), h('p', {}, f.sync.why),
    h('button', { class: 'solid', onclick: () => {
      closePopup();
      if (f.sync.again) f.sync.again();
      else f.sync = { state: 'moving', p: f.sync.p || 0, long: 9000 };
      render();
    } }, f.sync.fix)));
}

// ---- storage -------------------------------------------------------------------------------------------------

/** Cuts a rectangle into pieces whose areas match the sizes, as square as they get. */
function parcels(list, x, y, w, t) {
  const out = [], total = list.reduce((n, i) => n + i.size, 0), area = w * t;
  let rest = list.filter((i) => i.size > 0).sort((a, b) => b.size - a.size).map((i) => ({ ...i, a: i.size / total * area }));
  while (rest.length) {
    const short = Math.min(w, t);
    let row = [], sum = 0, worst = Infinity;
    for (const i of rest) {
      const s = sum + i.a, bad = Math.max(...[...row, i].map((r) => Math.max(short * short * r.a / (s * s), (s * s) / (short * short * r.a))));
      if (bad > worst) break;
      row.push(i); sum = s; worst = bad;
    }
    const thick = sum / short;
    let at = 0;
    for (const i of row) {
      const long = i.a / thick;
      out.push(w >= t ? { ...i, x, y: y + at, w: thick, h: long } : { ...i, x: x + at, y, w: long, h: thick });
      at += long;
    }
    if (w >= t) { x += thick; w -= thick; } else { y += thick; t -= thick; }
    rest = rest.slice(row.length);
  }
  return out;
}

const land = new Map();
function storagePage() {
  page.className = 'storage';
  let map = $('.land', page);
  if (!map) {
    land.clear();
    page.replaceChildren(h('div', { class: 'at' }), h('p', { class: 'sum' }), (map = h('div', { class: 'land' })), h('div', { class: 'free' }));
  }
  const live = [], dead = [];
  let old = 0;
  for (const f of S.files.values()) {
    if (isFolder(f)) continue;
    const v = cur(f), there = pathAt(S.files, f.id, Infinity);
    there ? live.push({ id: f.id, f, name: v.name, size: v.size }) : dead.push({ id: f.id, f, name: v.name, size: whole(f) });
    if (there && !f.trimmed) old += f.v.slice(0, -1).filter((o, i) => o.body !== f.v[i + 1].body || o.size !== f.v[i + 1].size).reduce((n, o) => n + (o.size || 0), 0);
  }
  const sum = (l) => l.reduce((n, i) => n + i.size, 0), used = sum(live) + sum(dead) + old;
  const at = Servers.section({ files: sum(live), old, gone: sum(dead) });
  $('.at', page).replaceChildren(at || '');
  $('.sum', page).textContent = !used ? 'Nothing is stored yet.' : at ? 'The larger the plot, the more it takes. Click one to go there.' : `${words.size(used)} ${real ? '' : `of ${words.size(QUOTA)} `}used. The larger the plot, the more it takes. Click one to go there.`;
  const W = map.clientWidth || 900, H = Math.max(260, Math.min(460, innerHeight - 330));
  map.style.height = H + 'px';
  const small = live.filter((i) => i.size < used / 160), big = live.filter((i) => i.size >= used / 160);
  const plots = [...big, small.length && { id: 'small', name: words.count(small.length, 'smaller file'), size: sum(small) },
    dead.length && { id: 'gone', name: 'Deleted files', size: sum(dead), kind: 'gone' }].filter(Boolean);
  const seen = new Set(plots.map((p) => p.id));
  for (const [id, el] of land) if (!seen.has(id)) { el.style.opacity = 0; land.delete(id); setTimeout(() => el.remove(), 250); }
  for (const p of parcels(plots, 0, 0, W, H)) {
    let el = land.get(p.id);
    if (!el) {
      land.set(p.id, (el = h('button', { class: `plot ${p.kind || ''}`, onclick: () => (p.f ? show(p.f) : p.id === 'gone' ? go('deleted') : (S.sort = 'size', go('files'))) }, h('span', {}), h('small', {}))));
      map.append(el);
    }
    $('span', el).textContent = p.name;
    $('small', el).textContent = words.size(p.size);
    el.title = `${p.name}, ${words.size(p.size)}`;
    el.classList.toggle('tiny', p.w < 90 || p.h < 46);
    Object.assign(el.style, { left: p.x + 'px', top: p.y + 'px', width: p.w + 'px', height: p.h + 'px' });
  }
  $('.free', page).replaceChildren(
    dead.length ? h('div', {}, h('p', {}, h('strong', {}, `Deleted files, ${words.size(sum(dead))}`), S.keep ? `They can be brought back for ${kept()}.` : 'They can be brought back until you remove them for good.'),
      h('button', { class: 'quiet edge', onclick: () => forGood([...S.files.values()].filter((f) => cur(f).gone).map((f) => f.id)) }, 'Remove for good')) : '',
    old > 0 ? h('div', {}, h('p', {}, h('strong', {}, `Old versions, ${words.size(old)}`), 'They are what lets you go back in time.'), h('button', { class: 'quiet edge', onclick: () => noOld(old) }, 'Remove old versions')) : '',
    h('div', {}, h('p', {}, h('strong', {}, S.keep ? `Kept for ${kept()}` : 'Kept forever'), S.keep ? 'Old versions and deleted files go after that. What is saved while you write goes after a day, except the last of it.' : 'Every old version and every deleted file stays, and so does each save while you write. That takes much more room.'),
      h('button', { class: 'quiet edge', onclick: (e) => menu(e.currentTarget, [...KEEPS].map(([days, name]) => [name[0].toUpperCase() + name.slice(1), () => keepFor(days), days === S.keep]), true) }, 'Change')));
}

const KEEPS = new Map([[30, '30 days'], [365, 'a year'], [0, 'forever']]);
const kept = () => KEEPS.get(S.keep) || `${S.keep} days`;
function keepFor(days) {
  const go = async () => {
    try { await real?.keepFor(days); } catch (e) { return toast(e.message); }
    S.keep = days;
    render();
    toast(days ? `Old versions stay for ${KEEPS.get(days)}` : 'Old versions stay forever');
  };
  if (days === S.keep) return;
  if (!days || (S.keep && days > S.keep)) return go();
  ask(`Keep old versions for ${KEEPS.get(days)}?`, `Older ones are removed, and so are files that you deleted longer ago.${real ? ` ${LATER}` : ''}`, 'Remove what is older', go);
}

/** Something deleted, with what was in it when it was. What was deleted before that is there by itself. */
function gone(ids) {
  const under = (f) => { for (let n = f; n; n = S.files.get(cur(n).parent)) { if (ids.includes(n.id)) return true; if (cur(n).gone) return false; } return false; };
  return [...S.files.values()].filter(under);
}
/** What all the versions of a file take, where the same contents count once. */
const whole = (f) => [...new Map(f.v.filter((v) => v.body).map((v) => [v.body, v.size || 0])).values()].reduce((n, s) => n + s, 0);
const LATER = 'The host waits 30 days before it deletes anything, so nobody who steals a computer of yours can destroy your files before you notice. After that they can’t be brought back, not even with your key.';

function forGood(ids) {
  const all = gone(ids), n = all.reduce((s, f) => s + whole(f), 0), one = ids.length === 1;
  const what = one ? cur(S.files.get(ids[0])).name : words.count(ids.length, 'file');
  ask(`Remove ${what} for good?`, real ? `This frees ${words.size(n)}. ${LATER}` : `This frees ${words.size(n)}. Nobody can bring ${one ? 'it' : 'them'} back after that, not even with your key.`, 'Remove for good', () => {
    S.picked.clear();
    if (real) return letGo(all.map((f) => f.id), `${what} removed for good`);
    all.forEach((f) => S.files.delete(f.id));
    render();
    toast(`${words.size(n)} freed`);
  });
}

function noOld(size) {
  const all = [...S.files.values()].filter((f) => !isFolder(f) && pathAt(S.files, f.id, Infinity));
  ask('Remove old versions?', `This frees ${words.size(size)}. You keep every file as it is now, and can’t go back to how they were before.${real ? ` ${LATER}` : ''}`, 'Remove old versions', () => {
    if (real) return letGo(all.map((f) => f.id), 'Old versions removed');
    for (const f of all) { f.v = f.v.slice(-1); f.trimmed = true; }
    render();
    toast(`${words.size(size)} freed`);
  });
}

async function letGo(ids, said) {
  const go = async (is) => { try { await real.letGo(ids, is); render(); return true; } catch (e) { toast(e.message); } };
  if (await go(true)) toast(said, 'Undo', () => go(false));
}

// ---- computers -------------------------------------------------------------------------------------------------

function computersPage() {
  page.className = 'computers';
  if (real) return realComputers();
  page.replaceChildren(h('p', { class: 'sum' }, 'These can open your files. Add another by opening Drive on it with your key.'),
    h('div', { class: 'rows' }, S.computers.map((c) => h('div', { class: 'row' }, icon('computers'),
      h('div', {}, h('strong', {}, c.name), h('span', {}, c.what)),
      h('span', { class: 'seen' }, c.seen ? `Last seen ${words.when(now() - c.seen * HOUR).replace(/^[TYJ]/, (x) => x.toLowerCase())}` : 'You are here'),
      c.seen ? h('button', { class: 'quiet edge', onclick: () => stolen(c) }, 'It was stolen') : h('span', {})))),
    h('div', { class: 'conn' }, h('strong', {}, 'Connection'), h('p', {}, 'This browser is connected directly. The server can see where you are and when you are on, and never what your files are or what they are called.')));
}

function realComputers() {
  if (Phone) return page.replaceChildren(...Phone.panel());
  const day = (t) => { const d = Math.round((new Date(now()).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
  const row = (c) => h('div', { class: 'row' }, icon('computers'),
    h('div', {}, h('strong', {}, c.name), h('span', {}, c.here ? HERE : c.id === real.desktop?.folder?.id ? 'The folder on this computer' : `Number ${c.id % 256}`)),
    h('span', { class: 'seen' }, c.here ? 'You are here' : `Last seen ${day(c.seen)}`),
    c.here || c.id === real.desktop?.folder?.id ? h('span', {}) : c.behind ? h('span', { class: 'seen' }, 'No new key yet') : h('button', { class: 'quiet edge', onclick: () => stolen(c) }, 'It was stolen'));
  const old = S.computers.filter((c) => !c.here && c.seen < now() - 30 * DAY), rows = h('div', { class: 'rows' });
  const fill = () => rows.replaceChildren(...S.computers.filter((c) => S.allComputers || !old.includes(c)).map(row),
    ...(old.length && !S.allComputers ? [h('button', { class: 'quiet', onclick: () => { S.allComputers = true; fill(); } }, `Show ${words.count(old.length, 'computer')} not seen for a month`)] : []));
  fill();
  page.replaceChildren(h('p', { class: 'sum' }, 'These have changed something here, or keep a copy in a folder. A browser that has forgotten its storage counts as a new one.'),
    rows,
    ...(Servers.can() ? [h('div', { class: 'conn' }, h('button', { class: 'quiet edge', onclick: () => Servers.sheet('computers') }, 'Add another computer'))] : []),
    Device.section(),
    ...[Kind.section()].filter(Boolean),
    ...(real.desktop ? [folderHere()] : []),
    h('div', { class: 'conn' }, h('strong', {}, 'Connection'), h('p', {}, Servers.can() ? Servers.connection() : 'The host is a program on this computer. It gets everything sealed, and never sees what your files are or what they are called.')),
    h('div', { class: 'conn' }, h('strong', {}, HERE), h('p', {}, ['words', 'device'].includes(S.how) && !S.kept ? 'Your key is kept here, locked with your password, and Drive asks for that each time it starts. While it’s open, somebody else who can use it can read your files.' : S.kept ? 'The key to your files is in the keyring of this computer, which opens with your login. Somebody else who can use your computer after that can read them.' : 'It doesn’t keep the key to your files, so Drive asks for it each time it starts. While it’s open, somebody else who can use it can read them.'), h('button', { class: 'quiet edge', onclick: forgetHere }, 'Forget everything here')));
}

/** What the settings say about the key: where it was made, as far as this app knows. A browser that has lost its note says less. */
const Kind = (() => {
  const NOTE = 'allodial-key-kind', it = Phone ? 'phone' : 'computer';
  const is = (kind) => { try { kind ? localStorage.setItem(NOTE, kind) : localStorage.removeItem(NOTE); } catch {} };
  const now = () => { if (S.how !== 'words') return S.how; try { return localStorage.getItem(NOTE) || 'used'; } catch { return 'used'; } };
  function what() {
    const box = dialog(), p = (t) => h('p', {}, t);
    box.append(h('h2', {}, FIRST.kinds.what), p(`It is a small piece of hardware with its own screen and buttons, used for nothing else. Your key shows up there and nowhere else, so a program that takes over your ${it} never sees it. You can make one from a small board that anybody can buy.`),
      p('It’s also as new as this, and the project doesn’t recommend it for a key that matters yet.'), h('div', { class: 'actions end' }, h('button', { class: 'solid', onclick: () => box.shut() }, 'Close')));
    box.showModal();
  }
  /** `move` is what leads away from a hot seed, once there is a way. */
  function section(move) {
    if (S.how === 'try') return null;
    const k = FIRST.kind(now(), 'Drive', it);
    return h('div', { class: 'conn kind' }, h('strong', {}, FIRST.kinds.title), h('p', {}, h('b', {}, k.title)), h('p', {}, k.text, k.later && ` ${k.later}`), h('p', {}, `Keep it on paper. ${FIRST.asked}`),
      k.move && move && h('button', { class: 'quiet edge', onclick: move }, k.move), h('button', { class: 'link', onclick: what }, FIRST.kinds.what));
  }
  return { is, now, section };
})();

/** The folder that the desktop app keeps the same. */
function folderHere() {
  const f = real.desktop.folder, box = h('div', { class: 'conn' }, h('strong', {}, 'Folder on this computer'));
  const say = (t) => t[0].toUpperCase() + t.slice(1), button = (t, onclick) => h('button', { class: 'quiet edge', onclick }, t);
  if (!f?.at) box.append(h('p', {}, 'Your files can also be in a folder, where every program on this computer can open them. What you change there shows here, and the other way round. They aren’t encrypted in it.'), button('Choose a folder', real.desktop.choose));
  else box.append(h('p', {}, h('span', { class: 'path' }, f.at), ` has ${words.count(f.files, 'file')}, ${words.size(f.bytes)}. ${f.safe ? 'All of it is safe.' : f.trouble ? '' : 'Some of it is on its way.'}`), h('div', { class: 'both' }, button('Open it', real.desktop.show), button('Stop keeping it', () =>
    ask('Stop keeping this folder?', `The files in ${f.at} stay there. What you change in it no longer comes here, and what you change here no longer goes there.`, 'Stop', real.desktop.stop))));
  if (f?.trouble) box.append(h('p', { class: 'hint', role: 'alert' }, `${say(f.trouble)}.`.replace(/\.\.$/, '.')));
  return box;
}

/** What is kept for the other apps goes with the key. */
async function leaveKey() { if (Phone) await Phone.both.forget(); return real.keys.leave(); }
function forgetHere(unsure) {
  const away = Servers.away();
  const back = { words: 'You can open them again with your key.', app: 'You can open them again with your Allodial Key.', device: 'You can open them again with your key, or with another device where Drive is open.' }[S.how] || '';
  ask('Forget everything here?', `${unsure ? `What ${away ? 'hasn’t reached the server' : 'isn’t saved'} yet is lost. ` : S.safe && S.online ? '' : away ? 'Not everything has reached the server yet, and what hasn’t is lost. ' : 'Not everything is saved yet, and what isn’t is lost. '}${HERE} forgets the key and what it knows about your files. ${real.desktop?.folder?.at ? 'The files in your folder stay there, but they aren’t kept the same any more.' : 'The files stay where they are.'} ${back}`, 'Forget it', () => { Kind.is(null); return leaveKey(); });
}

function stolen(c) {
  const box = dialog(), all = [...S.files.values()].flatMap((f) => f.v.map((v) => v.t)), it = real ? c.name + (S.computers.some((o) => o !== c && o.name === c.name) ? ` (number ${c.id % 256})` : '') : `the ${c.name.toLowerCase()}`, It = it[0].toUpperCase() + it.slice(1);
  let t = Math.max(0, now() - 3 * HOUR);
  const said = h('strong', {}), tape = makeTape({ events: all, from: now() - 30 * DAY, label: 'When you last had it', onmove: (x) => { t = x === Infinity ? now() : x; said.textContent = x === Infinity ? 'Just now' : words.moment(x); } });
  const first = h('div', {}, h('h2', {}, `When did you last have ${it}?`), h('p', {}, 'Everything that was changed after that moment is put back, by you as well. If you aren’t sure, choose a little earlier. Nothing is lost by it, since every version stays.'),
    h('div', { class: 'pick' }, said, tape.el), h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Cancel'), h('button', { class: 'quiet', onclick: () => { tape.end(); t = null; second(); } }, 'Put nothing back'), h('button', { class: 'solid', onclick: second }, 'Continue')));
  box.append(first);
  box.showModal();
  locking = true;
  tape.to(t);
  function second() {
    if (real) return theNextKey(box, it, lock);
    box.replaceChildren(h('h2', {}, 'Make a new key'), h('p', {}, `Drive gets a new one out of your Allodial Key, and that isn’t on ${it}. What was already on it can still be read by whoever has it. Nothing new can.`),
      h('div', { class: 'ways' }, h('button', { class: 'way', onclick: work }, h('strong', {}, 'Use Allodial Key'), h('span', {}, 'The app asks if Drive may have it')), h('button', { class: 'way', onclick: work }, h('strong', {}, 'Type my key'), h('span', {}, 'It’s used once and then forgotten'))),
      h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Cancel')));
  }
  function lock(trouble) {
    box.replaceChildren(h('h2', {}, `Lock out ${it}?`), h('p', {}, `Drive goes on with a new key, and ${it} doesn’t have it. Whoever has that computer sees nothing new and can’t change anything here. What was already on it can still be read.`),
      h('p', {}, t == null ? 'No file is put back.' : `All files go back to ${words.moment(t)}.`), h('p', {}, 'Your other computers need the new key as well. Drive asks for it when you open it there.'),
      ...(trouble ? [h('p', { class: 'hint', role: 'alert' }, trouble)] : []),
      h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Cancel'), h('button', { class: 'solid danger', onclick: go }, trouble ? 'Try again' : 'Lock it out')));
    const others = 'Open Drive on your other computers and use the new key there too.';
    let back = false; // the files had to leave the server first
    async function go(e, only) {
      box.replaceChildren(h('h2', {}, 'One moment'), h('ol', { class: 'steps' }, h('li', {}, h('span', { class: 'mark moving spin', html: ICON.moving }), t == null ? 'Changing the key' : only ? 'Putting files back' : 'Changing the key and putting files back')));
      let n;
      try { n = await real.nextKey(t, only); } catch (e) { if (!only) return lock(e.message); n = -1; }
      if (n.taken) return Servers.taken(box, it, () => { back = true; go(); }, n.taken);
      if (n < 0) return void box.replaceChildren(h('h2', {}, `${It} is locked out`), h('p', { role: 'alert' }, `The files couldn’t be put back yet${Servers.away() ? ', maybe because the server didn’t answer' : ''}. The key is changed all the same.`), h('p', {}, others),
        h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Leave them'), h('button', { class: 'solid', onclick: () => go(null, true) }, 'Put them back')));
      box.replaceChildren(h('h2', {}, `${It} is locked out`), h('p', {}, `${n ? `${words.count(n, 'file')} and folders went back to how they were.`.replace('1 file and folders', '1 file') : 'No file had to be put back.'} ${others}`), back ? Servers.left() : '',
        h('div', { class: 'actions end' }, h('button', { class: 'solid', onclick: () => box.shut() }, 'Done')));
    }
  }
  function work() {
    const steps = ['Making the new key', `Locking out ${it}`, ...(t == null ? [] : [`Putting files back to ${words.moment(t)}`])].map((s) => h('li', {}, h('span', { class: 'mark moving spin', html: ICON.moving }), s));
    box.replaceChildren(h('h2', {}, 'One moment'), h('ol', { class: 'steps' }, steps));
    const list = t == null ? [] : backTo(t);
    steps.forEach((li, i) => setTimeout(() => {
      li.classList.add('done'); li.firstChild.className = 'mark safe'; li.firstChild.innerHTML = ICON.safe;
      if (i < steps.length - 1) return;
      S.computers = S.computers.filter((o) => o !== c);
      if (list.length) change(list, 'put back');
      box.replaceChildren(h('h2', {}, `${It} is locked out`), h('p', {}, `${list.length ? words.count(list.length, 'file') + ' went back to how they were.' : 'No file had to be put back.'} Your other computers ask for your key once, and then go on as before.`),
        h('div', { class: 'actions end' }, h('button', { class: 'solid', onclick: () => { box.shut(); render(); } }, 'Done')));
      render();
    }, 700 * (i + 1)));
  }
  box.addEventListener('close', () => { tape.end(); locking = false; });
}

/** The next key, from where the first one came from. It asks for it in `box`, and `then` goes on. */
function theNextKey(box, it, then, how = S.how) {
  if (how === 'try' || S.given) return then();
  const cancel = h('button', { class: 'quiet', onclick: () => box.shut() }, 'Cancel'), only = it ? `, and those aren’t on ${it}` : '';
  // This one got its key from another device, so nobody knows yet where the words are.
  if (how === 'device' && Phone) how = 'words'; // the app isn't there on a phone
  if (how === 'device') return void box.replaceChildren(h('h2', {}, 'Where is your key?'), h('p', {}, `The new key comes from your Allodial Key${only}.`), h('div', { class: 'ways' }, way('In the Allodial Key app', 'Also if you have a signing device', () => theNextKey(box, it, then, 'app')), way('On paper', 'Type your key, which is 12 or 24 words', () => theNextKey(box, it, then, 'words'))), h('div', { class: 'actions end' }, cancel));
  if (how === 'words') {
    const f = wordsField(async (w) => { await real.keys.words(w); then(); });
    box.replaceChildren(h('h2', {}, 'Type your key'), h('p', {}, `The new one for Drive comes from it${only}. The app uses it once and then forgets it.`), h('p', { class: 'note' }, FIRST.asked), h('div', { class: 'typing' }, f.area, f.hint), h('div', { class: 'actions end' }, cancel, f.ok));
    return f.area.focus();
  }
  const spot = h('div', { class: 'typing' }), show = (...kids) => spot.replaceChildren(...kids);
  show.here = () => spot.isConnected;
  let act = null;
  const tried = new Set(); // the numbers it was asked for, since each can take a confirmation
  const next = h('button', { class: 'solid', onclick: () => act() }, it ? 'I replaced it' : 'Continue');
  const ask = (earlier = []) => { next.remove(); earlier.forEach((n) => tried.add(n)); fromApp(show, then, no, but, earlier).catch((e) => no(e.message)); };
  const wait = (label, go, ...kids) => { show(...kids); next.textContent = label; act = go; actions.append(next); };
  const tell = (big, small, label, go) => { [title.textContent, why.textContent] = [big, small]; wait(label, go); };
  const no = (why) => wait('Try again', () => ask(), h('p', { class: 'hint', role: 'alert' }, why));
  /** The key isn't enough. Nothing goes on under a new one unless the one in use came along, since that shows whose it is. */
  function but(is, m) {
    const missing = m.missing.filter((n) => !tried.has(n));
    if (is === 'older') {
      if (!tried.has(S.number)) return tell('The key you have now is missing', 'Drive only takes a new key if the one you have now comes with it, because that shows that both are yours. Allodial Key can look for it, and your signing device may ask you to confirm it.', 'Ask for it', () => ask([S.number]));
      return tell('This doesn’t have your key', `Whatever answered as Allodial Key doesn’t have the key that your files are under, so nothing was changed. Try it with the Allodial Key that you use for Drive. If you have another Allodial Key by now and no computer has the old one any more, download your files now while Drive is open${S.kept ? '' : ', because it can’t open them again after that'}.`, 'Try again', () => { tried.clear(); ask(); });
    }
    if (is === 'between' && missing.length) return tell('Your key was replaced more than once', 'Your other computers may have one from in between, and Allodial Key can give those too. If they come from your signing device, you confirm each of them.', 'Ask for them', () => ask(missing));
    waiting(m);
  }
  /** Another computer goes on with a new key, and it is none of these. Most of the time it only isn't done yet. */
  function waiting(m, looked) {
    const again = async () => { next.remove(); try { const r = await real.keys.again(); r.key === 'ready' ? then() : waiting(r, true); } catch (e) { no(e.message); } };
    if (!looked && !tried.size) return tell('Your other computer isn’t done yet', 'It has begun to use a new key, and that isn’t one of those that Allodial Key gave. Give it a moment.', 'Look again', again);
    const others = m.have.filter((n) => !tried.has(n));
    if (others.length) return tell('It has a key that isn’t here', 'Two computers can give their keys the same number. Allodial Key can look for more of them, and your signing device asks you to confirm each one. If your other computer is still busy, wait for it and look again.', 'Ask for more', () => ask(others));
    tell('No other key was found', 'Your other computer may have stopped in the middle. You can go on with your newest key, and it follows once it gets that one too. If it did finish with another key, what is on it won’t come here.', 'Use the newest key', async () => { await real.keys.begin(); then(); });
  }
  act = () => ask();
  const actions = h('div', { class: 'actions end' }, cancel, next);
  const title = h('h2', {}, it ? 'Replace the key in Allodial Key first' : 'Say yes in the Allodial Key app'), why = h('p', {}, it ? `Do that on its Device page. The new one comes from your signing device or from the key on your paper${only}. Then come back here.` : 'It has the new key, and it asks if Allodial Suite may have it.');
  box.replaceChildren(title, why, spot, actions);
  next.focus();
}

/** Another computer has gone on with a new key, and this browser hears nothing until it has it too. */
let newer = null, locking = false;
function newKeyThere(over) {
  if (!over) { newer?.shut(); return void (newer = null); }
  if (newer || locking) return; // locking a computer out takes the new key itself
  const box = (newer = dialog());
  const first = (trouble) => box.replaceChildren(h('h2', {}, 'There is a new key'), h('p', {}, S.newer ? 'You replaced the key in Allodial Key. Your files here are still under the one from before, so whoever has that one can still read them. If a computer was stolen, use “It was stolen” on the Computers page instead. That also puts back what was changed since.' : `One of your computers was reported stolen, and your files go on under a new key. ${HERE} needs it too before it shows anything new. What you change here until then comes along.`),
    ...(trouble ? [h('p', { class: 'hint', role: 'alert' }, trouble)] : []),
    h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Later'), h('button', { class: 'solid', autofocus: true, onclick: () => theNextKey(box, null, use) }, trouble ? 'Try again' : 'Use the new key')));
  async function use() {
    box.replaceChildren(h('h2', {}, 'One moment'), h('ol', { class: 'steps' }, h('li', {}, h('span', { class: 'mark moving spin', html: ICON.moving }), 'Changing the key')));
    try {
      const n = await real.nextKey(null);
      if (n.taken) return Servers.taken(box, null, use, n.taken);
      box.shut();
      toast(`${HERE} has the new key`);
    } catch (e) { first(e.message); }
  }
  first();
  box.showModal();
}

/** A change that comes in from another computer while you watch. */
function elsewhere() {
  const f = [...S.files.values()].find((o) => o.type === 'folder' && cur(o).name === 'Work'), id = 'e' + now();
  const file = { id, type: 'text', v: [], sync: { state: 'safe' } };
  S.files.set(id, file);
  go('files');
  setTimeout(() => {
    const n = [...S.files.values()].filter((o) => /^From the laptop/.test(cur(o)?.name || '')).length;
    change([[file, { name: freeName(`From the laptop${n ? ' ' + (n + 1) : ''}.txt`, null), parent: null, gone: false, size: 40, body: { text: 'Written on the laptop just now.' } }]], 'added', 'Laptop');
    file.sync = { state: 'safe' };
    render();
  }, 600);
  return f;
}

// ---- the first start ---------------------------------------------------------------------------------------------

const EXAMPLE = 'legal winner thank year wave sausage worth useful legal winner thank yellow'.split(' ');
const waitingFor = (what) => h('div', { class: 'waiting' }, h('span', { class: 'mark moving spin', html: ICON.moving }), what);
const way = (big, small, act, main) => h('button', { class: `way${main ? ' main' : ''}`, onclick: act }, h('strong', {}, big), small && h('span', {}, small));

/** Asks the Allodial Key app. `show` puts what it is given where it belongs, and `ok` or `no` comes when there is an
 *  answer. `but` comes if the keys aren't enough, with what is wrong and which numbers are there or missing. With `shows` the keys aren't
 *  used, and only show that somebody may add a device. */
async function fromApp(show, ok, no, but, earlier, shows) {
  let over = false;
  const heard = (is, why, m) => { if (over || !show.here()) return; over = true; is === 'ready' ? ok() : is === 'no' ? no(why) : but(is, m); };
  const url = await real.keys.askApp(heard, earlier, shows), link = h('a', { href: url, target: '_blank', rel: 'opener' }, 'Ask again');
  show(waitingFor('Waiting for your key'), h('p', { class: 'note' }, 'Nothing opened, or the page can’t be reached? Start the Allodial Key app on this computer, and then ', link, '. If it says that it doesn’t know the request, it needs an update.'));
  if (real.desktop) real.desktop.ask(url);
  else window.open(url, '_blank');
}

/** Words that somebody types in. `use` gets them, and what it throws is shown. */
function wordsField(use, then = 'Continue') {
  const area = Phone ? KeyWords.pad() : h('textarea', { rows: 3, placeholder: 'The words, with spaces between them', 'aria-label': 'Your key', autofocus: true, spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off' });
  const say = (n) => (real ? `${words.count(n, 'word')}. There should be 12 or 24.` : `${words.count(n, 'word')}. There should be 12 or 24. Don’t type real ones here.`);
  const hint = h('p', { class: 'hint', 'aria-live': 'polite' }, real ? '\u00a0' : 'This is a try-out. Don’t type a real key here.');
  const ok = h('button', { class: 'solid', disabled: true, onclick: async () => {
    ok.disabled = true;
    try { await use(area.value); area.value = ''; } catch (e) { hint.textContent = `${e.message[0].toUpperCase()}${e.message.slice(1).replace(/\.$/, '')}.`; ok.disabled = false; }
  } }, then);
  area.addEventListener('input', () => { const n = area.value.trim().split(/\s+/).filter(Boolean).length; ok.disabled = ![12, 24].includes(n); hint.textContent = ok.disabled ? say(n) : 'Complete.'; if (!ok.disabled) ok.scrollIntoView({ block: 'nearest' }); });
  area.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!ok.disabled) ok.click(); } });
  return { area, hint, ok };
}

let starting = null, askWhose = null, askPlace = null;
/** At the first start it is about whose files these are. Later on it only takes the key again, which came from `how` and
 *  has this `number` there. */
function firstStart(how, number) {
  leaveTime(true);
  const card = h('div', { class: 'card' }), brand = h('div', { class: 'brand' }), box = h('dialog', { class: 'start' }, brand, card);
  document.body.append(box);
  box.showModal();
  box.addEventListener('cancel', (e) => { e.preventDefault(); if (!real) done(); });
  box.addEventListener('close', () => box.remove());
  /** Whoever is busy with their key is with Allodial Key, and it is dark there. The app and its light come back afterwards. */
  const room = (ofKey) => {
    if (brand.firstChild && box.classList.contains('key') === ofKey) return;
    box.classList.toggle('key', ofKey);
    brand.replaceChildren(ofKey ? h('i', { class: 'icon', html: KeyMark.sign() }) : icon('logo'), h('span', {}, ofKey ? 'Allodial Key' : 'Allodial Drive'));
    if (!still()) brand.animate([{ opacity: 0 }, { opacity: 1 }], 320);
  };
  /** A page with one drawing, which stands beside the words or above them. */
  const scene = (drawing, ...kids) => { step(h('div', { class: 'draw' }, drawing), h('div', { class: 'says' }, kids.flat().filter(Boolean))); card.classList.add('scene'); };
  const step = (...kids) => {
    card.className = 'card';
    card.replaceChildren(...kids.flat().filter(Boolean));
    if (!still()) card.animate([{ opacity: 0, transform: 'translateX(14px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
    (card.querySelector('[autofocus]') || card.querySelector('button'))?.focus({ preventScroll: true });
  };
  const back = (to) => h('button', { class: 'quiet', onclick: to }, 'Back');
  let fresh = real ? null : EXAMPLE; // the words of a new key, and never the example ones for somebody's own files
  let newHere = false; // whether the key that is in use now was made here
  let asked = []; // which of them were asked for
  let mark = real ? null : KeyMark.read('194072edd49d7aaa9e1a9893e1633828'), seen = false; // what the drawing of the key is made from, and whether somebody has seen its words come
  const it = Phone ? 'phone' : 'computer';

  let near = null; // whether Messages is on this phone, which can have the same key
  function welcome() {
    room(false);
    if (Phone && real && !near) return Phone.both.look('messages').then((is) => { near = is; if (box.isConnected && !card.firstChild) welcome(); });
    const say = [h('h1', {}, 'Your files, and only yours'), h('p', {}, 'You don’t sign up with anybody here. One key of your own opens every Allodial app.')];
    if (near?.there) return step(say, h('div', { class: 'ways' }, way('Use the key from Allodial Messages', 'It’s on this phone, and you don’t type your key', fetched), way('Use another key', null, other)), early());
    step(say,
      h('div', { class: 'ways' }, way('I’ve used an Allodial app before', 'On this or any other device. Use the same key', have), way('This is my first one', 'Get your Allodial Key. Have a pen and paper ready', first),
        Servers.can() && (Servers.chosen() ? null : way('My files are on a server', 'Connect with its code first', atServer))), Servers.chosen() && h('p', { class: 'note', role: 'status' }, `Connected to ${Servers.address(Servers.chosen())}.`), early());
  }
  const atServer = () => { room(false); Servers.first({ step, back: welcome, then: welcome }); };
  const early = () => real && h('p', { class: 'note' }, 'This is an early version that nobody outside the project has reviewed, so keep another copy of what you put in. You can also ', h('button', { class: 'link', onclick: () => { opening(); real.keys.look(); } }, 'look around'), ' with test words that everybody knows.');
  function other() {
    room(false);
    step(h('h1', {}, 'Another key'), h('div', { class: 'ways' }, way('I’ve used an Allodial app before', 'On this or any other device. Use the same key', have), way('This is my first one', 'Get your Allodial Key. Have a pen and paper ready', first)),
      h('div', { class: 'actions' }, back(welcome)));
  }
  /** Messages asks somebody whether Drive may have its part, and that page is one of Messages. */
  async function fetched() {
    const r = await Phone.both.fetch();
    if (r.not) return none(r.not);
    if (!r.part) return; // somebody said no
    mark = KeyMark.read(r.drawing);
    try { await use(() => real.keys.handed(r.part), (ready) => too(ready), true); } catch (e) { none(3, e.message); }
  }
  /** Why there was none: 1 it has none, 2 somebody wants another key here, 3 it can't be read, 4 one of the two apps is too old for the other. */
  function none(why, wrong) {
    room(false);
    step(h('h1', {}, why === 2 ? 'You wanted another key here' : why === 3 ? 'The answer of Messages can’t be read' : why === 4 ? 'Update both apps first' : 'Messages has nothing for Drive'),
      h('p', {}, why === 2 ? 'That’s what you chose in Messages. So Drive gets a key of its own, with its own sheet of paper.' : why === 3 ? wrong || 'Nothing was used of it. The key on your paper opens Drive too.'
        : why === 4 ? 'Messages and Drive are from different versions, so update both and try again. Or type the key from your paper, which opens Drive too.'
        : 'Maybe Messages isn’t set up yet, or it has given Drive its part before. It also keeps none if the phone had no screen lock, if you turned it off, or if Messages got its key from another app itself. The key on your paper opens Drive too.'),
      h('div', { class: 'ways' }, why === 2 && way('Get another key', 'Have a pen and paper ready', first), way('Type my key', 'From the paper with the one that you want to use here', () => typed(back(() => none(why, wrong)))), why !== 2 && way('I have no key yet', 'Get your Allodial Key. Have a pen and paper ready', first)),
      h('div', { class: 'actions' }, back(welcome)));
  }
  /** The key came from Messages, and nobody has seen the words here. */
  function too(ready) {
    room(false);
    scene(KeyMark.opened(mark, APPS.drive.svg), h('h1', {}, 'Your Allodial Key opens this too'), h('p', {}, 'It’s the same key as in Messages. Drive got its own part of it, and you didn’t have to type it.'),
      h('p', {}, 'Your key is still only on your paper. We never ask you for it.'),
      h('p', { class: 'note' }, Servers.chosen() ? 'Your files are on your server, and your key opens them on every computer.' : 'For now your files are only on this phone. Your key doesn’t bring them back, so keep another copy of them.'),
      h('div', { class: 'actions' }, h('span', {}), h('button', { class: 'solid', autofocus: true, onclick: () => (ready() ? done() : opening()) }, 'Open Drive')));
  }
  /** One quiet line. Whoever doesn't press it has the part kept. */
  const advanced = (to) => Phone && real && h('button', { class: 'link advanced', onclick: () => share(to) }, 'Advanced');
  async function share(to) {
    const { APPS: others, look, choose } = Phone.both, all = await Promise.all(Object.keys(others).map(look));
    room(true);
    step(h('h1', {}, 'Our other apps and this key'), h('p', {}, 'This is about what they get if you install them.'),
      h('div', { class: 'ways' }, Object.entries(others).map(([app, o], n) => way(o.name, o.choices[all[n].choice][0], () => one(app, o, all[n])))), h('div', { class: 'actions' }, back(to)));
    function one(app, o, is) {
      room(true);
      step(h('h1', {}, `${o.name} and this key`), h('p', {}, is.can ? `${o.name} is another app from us. This is about what it gets if you install it.` : o.lock),
        h('div', { class: 'ways' }, o.choices.map(([name, small], i) => { const w = way(name, small, async () => { await choose(app, i); share(to); }); w.setAttribute('aria-pressed', String(i === is.choice)); return w; })), h('div', { class: 'actions' }, back(() => share(to))));
    }
  }
  /** The page that comes `by` pages after this one. web/first.js has the order and what they say. */
  const beside = (name, by) => FIRST.order[FIRST.order.indexOf(name) + by];
  const turn = (name) => (name === 'words' ? create() : name === 'prove' ? prove() : plain(name));
  const first = () => turn(FIRST.order[0]);
  const DRAWN = { login: KeyArt.login, sites: () => KeyArt.sites(APPS, box.clientWidth <= 560 && box.clientHeight <= 790 ? 2 : 3), sheet: KeyMark.sheet, opened: () => [KeyMark.opened(mark, APPS.drive.svg)],
    words: () => KeyWords.land(fresh, KeyMark.land(mark).corners) };
  /** One of them with its drawing. `does` is what its choices do, and `low` stands at the bottom. */
  function page(name, does, more, ...low) {
    const p = FIRST.page(name, 'Drive', it), drawing = more.drawing || DRAWN[p.drawing]?.(), all = [KeyArt.says(p, does), more.also, h('div', { class: 'actions' }, low.flat())].flat();
    if (!drawing) return step(all);
    scene(drawing, all);
    if (p.caption) card.querySelector('.draw').append(h('div', { class: 'caption' }, p.caption));
    card.classList.add(`on-${p.drawing}`);
    return drawing;
  }
  const next = (name, to) => h('button', { class: 'solid', autofocus: true, onclick: to }, FIRST.page(name, 'Drive', it).next);
  function plain(name) {
    room(true);
    const here = () => plain(name), on = () => turn(beside(name, 1));
    page(name, { make: on, signer }, {}, back(beside(name, -1) ? () => turn(beside(name, -1)) : welcome), FIRST[name].next ? next(name, on) : advanced(here));
  }
  const where = () => turn('where');
  /** `to` is where somebody came from who has a key already. */
  function signer(to) {
    if (typeof to !== 'function') to = null;
    step(h('h1', {}, 'What a signing device is'),
      h('p', {}, `It is a small piece of hardware with its own screen and buttons, used for nothing else. Your key shows up there and nowhere else, so a program that takes over your ${it} never sees it. You can make one from a small board that anybody can buy.`),
      !to && h('p', {}, Phone ? 'You prepare it once on a computer, with the Allodial Key app, and open Drive there with it. After that you can add this phone from there, and you don’t type your key on either.' : 'The Allodial Key app on this computer prepares the board and leads you through writing your key down. Come back here when it’s done.'),
      h('p', { class: 'note' }, 'It’s for what has to stay safe for many years. It’s also as new as this, and the project doesn’t recommend it for a key that matters yet.'),
      h('div', { class: 'actions' }, back(to || where), !to && h('button', { class: 'solid', onclick: Phone ? device : key }, 'It’s ready')));
  }
  async function create() {
    if (!fresh) try {
      const list = await real.keys.newWords();
      [mark, fresh] = [KeyMark.read(await real.keys.drawing(list)), list.split(' ')];
    } catch (e) {
      return step(h('h1', {}, 'No key was made'), h('p', { role: 'alert' }, `It didn’t work, because ${e.message}. Try it in another browser or on another computer.`), h('div', { class: 'actions' }, back(where)));
    }
    theWords();
  }
  /** The moment in which somebody gets their key. 128 points become the words, once, because the words are the key. */
  function theWords() {
    const example = !real && h('p', { class: 'note' }, 'These are example words, the same for everybody.');
    room(true);
    const land = page('words', {}, { also: example }, back(() => turn(beside('words', -1))), next('words', () => turn(beside('words', 1))));
    if (!real) card.querySelector('.says > .note').remove(); // nobody picked them just now
    if (seen) return [1, 2, 3, 4].forEach((n) => setTimeout(() => land.set(n), still() ? 0 : 60 + n * 110));
    seen = true;
    const says = card.querySelector('.says');
    if (!still()) says.classList.add('waits');
    requestAnimationFrame(() => KeyArt.become(land, () => { says.classList.remove('waits'); if (Phone) Phone.tick(); }));
  }
  function have() {
    room(true);
    step(h('h1', {}, 'Where is your key?'), h('div', { class: 'ways' }, !Phone && way('In the Allodial Key app, or on a signing device', 'The app on this computer asks if Drive may open', key), real && way('In Drive on another device', 'Each of the two reads a code from the other', device), way('On paper', 'Type your key, which is 12 or 24 words', typed), way('I’m not sure', 'What to look for', unsure)),
      Phone && h('p', { class: 'note' }, 'Is it on a signing device? Open Drive with it on your computer, and choose the first way here. Don’t type its key into this phone.'), h('div', { class: 'actions' }, back(welcome)));
  }
  function unsure() {
    step(h('h1', {}, 'What to look for'), h('p', {}, 'A sheet of paper with 12 or 24 words in a row, or a small device with a screen.'), h('p', {}, 'Or an Allodial app that still opens, on any phone or computer that you’ve used. It can let this one in.'),
      h('div', { class: 'ways' }, way('I found something', null, have), way('There is nothing anywhere', null, nowhere)), h('div', { class: 'actions' }, back(have)));
  }
  function nowhere() {
    step(h('h1', {}, 'Then nobody can bring it back'), h('p', {}, 'What that key opened stays closed. We can’t open it either, and anybody who says they can is lying to you.'), h('p', {}, 'You can make a new key. It starts with nothing in it.'),
      h('div', { class: 'actions' }, back(unsure), h('button', { class: 'solid', onclick: first }, 'Make a new key')));
  }
  const device = () => { room(false); Device.signIn({ step, back: have, words: typed, choose }); };
  /** `now` says what it is for, and `but` goes on when the answer isn't enough, or gives a reason why nothing can. */
  function asking(title, now, to, but, earlier, instead) {
    const spot = h('div', { class: 'spot' }), show = (...kids) => spot.replaceChildren(...kids);
    show.here = () => spot.isConnected;
    step(h('h1', {}, title), h('p', {}, now), spot, h('div', { class: 'actions' }, to));
    const no = (why) => show(h('p', { class: 'hint', role: 'alert' }, why), h('button', { class: 'quiet edge', onclick: () => asking(title, now, to, but, earlier, instead) }, 'Try again'));
    fromApp(show, opening, no, (is, m) => { const why = but(is, m); if (why) { no(why); if (instead) spot.lastChild.onclick = instead; } }, earlier).catch((e) => no(e.message));
  }
  const CONFIRM = 'Say yes in the Allodial Key app', MAY = 'It asks if Allodial Suite may open here. Your key stays where it is.';
  function key() {
    if (real) return asking(CONFIRM, MAY, back(have), (_, m) => unused(m));
    step(h('h1', {}, CONFIRM), h('p', {}, MAY), waitingFor('Waiting for your key'), h('div', { class: 'actions' }, back(have)));
    const here = card.firstChild;
    setTimeout(() => card.firstChild === here && server(), 2200);
  }
  /** Drive is open with a new key and has written nothing yet. An answer doesn't say who made it, so only the person can. */
  function whose({ files, names }) {
    room(false);
    const no = h('button', { class: 'quiet', onclick: leaveKey }, files ? 'No, they aren’t' : 'No, or I’m not sure'), yes = (label) => h('button', { class: 'solid', onclick: () => { opening(); real.keys.begin(); } }, label);
    if (files) return step(h('h1', {}, 'Are these your files?'), h('p', {}, files > names.length ? `The key that came opens ${words.count(files, 'file')}. These were changed last.` : `The key that came opens ${files > 1 ? 'these files' : 'this file'}.`), h('ul', { class: 'found' }, names.map((n) => h('li', {}, n))),
      h('p', { class: 'note' }, 'If you don’t know them, the key isn’t yours. Somebody else who uses this computer may have answered instead of Allodial Key.'), h('div', { class: 'actions' }, no, yes('Yes, open them')));
    step(h('h1', {}, 'Did your own Allodial Key answer?'), h('p', {}, 'There are no files under the key that came. That’s right if you’re new here.'),
      h('p', { class: 'note' }, 'If you do have files in Drive, or if somebody else uses this computer and you didn’t start Allodial Key yourself, say no. Whoever made this key can read everything you put in.'), h('div', { class: 'actions' }, no, yes('Yes, it’s mine')));
  }
  askWhose = whose;
  /** A server only takes what is under a key once somebody has said that it may. A key that was made here just now can't be the wrong one. */
  askPlace = () => {
    if (newHere && !S.place.failed) return void real.storage('begin');
    room(false);
    Servers.stranger({ step, opening, leave: leaveKey });
  };
  /** The app has replaced its key at some time, and none that it gave was used here. It is asked for one more at a time, and
   *  only for those below `low`, as it gave the others. */
  function unused(m, low = Infinity) {
    room(false);
    const n = m.missing.find((n) => n < low);
    const none = way('No, start with nothing', 'If this is your first time here', () => { opening(); real.keys.begin(); }, true);
    if (n == null) return step(h('h1', {}, 'Nothing was found'), h('p', {}, 'No file here belongs to any key that this Allodial Key has given.'), h('div', { class: 'ways' }, none), h('div', { class: 'actions' }, back(welcome)));
    step(h('h1', {}, 'Have you used Drive before?'), h('p', {}, 'Your Allodial Key has replaced its everyday key at some time, and nothing here belongs to the one it has now. Files from before may be under an earlier one.'),
      h('div', { class: 'ways' }, none, way('Yes, look for my files', 'With an earlier key. Your signing device may ask you to confirm that', () => asking('Confirm the earlier key', 'Drive looks if your files are under that one.', back(welcome), (_, m) => unused(m, n), [n]))),
      h('div', { class: 'actions' }, back(welcome)));
  }
  /** It was open here before, and the key isn't kept. */
  function again() {
    room(false);
    const why = `${HERE} doesn’t keep your key, so Drive asks for it each time it starts.`, other = h('button', { class: 'quiet', onclick: () => { S.how = how; forgetHere(true); } }, 'Forget everything here');
    if (how === 'words' || how === 'device') return S.password ? unlock() : typed(other);
    step(h('h1', {}, 'Open your files'), h('p', {}, why), h('div', { class: 'ways' }, way('Use Allodial Key', 'The app asks if Drive may open', () => asking(CONFIRM, MAY, back(again), (_, m) => older(m)), true)), h('div', { class: 'actions' }, other));
  }
  function older(m) {
    room(false);
    const [big, small] = m.newest > number ? ['Your key was replaced', 'What is here is still under an earlier one. Drive needs that one a last time, and then goes on with the new one.'] : ['That key doesn’t open your files', 'If this is the Allodial Key that you use for Drive, it may have another key with the same number, and Drive can ask for that.'];
    step(h('h1', {}, big), h('p', {}, `${small} Your signing device may ask you to confirm it.`),
      h('div', { class: 'actions' }, back(again), h('button', { class: 'solid', autofocus: true, onclick: () => asking('Confirm the earlier key', 'Drive opens your files with it.', back(again), () => 'This Allodial Key doesn’t have the key that your files here are under. That is so if it’s somebody else’s, or if your Allodial Key was replaced by another one. If Drive is open on another computer, use the new key there first, and then forget everything here and open it again.', [number], again) }, 'Continue')));
  }
  /** A few of them have to come back from the paper, and others each time somebody has looked at the words again. */
  function prove() {
    asked = KeyWords.some(12, 3, asked);
    const f = Phone ? KeyWords.pad(asked) : KeyWords.fields(asked), hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0');
    const wrong = () => f.list().findIndex((w, i) => w !== fresh[asked[i] - 1]), go = () => choose(fresh.join(' '), create, true), says = FIRST.page('prove', 'Drive', it, asked);
    const tell = (i) => { const w = f.list()[i]; hint.textContent = w ? `“${w}” isn’t word ${asked[i]}. Look at your paper, or go back to the words.` : `Word ${asked[i]} is missing, or it isn’t one that a key can have.`; f.wrong(i); };
    const ok = h('button', { class: 'solid', onclick: () => { const i = wrong(); if (i < 0) go(); else tell(i); } }, says.next);
    // With the letters of the page a word is whole or not there. It says at once if one is wrong, and goes on by itself after the last.
    f.addEventListener('input', () => {
      hint.textContent = '\u00a0';
      if (!Phone) return;
      const i = f.list().findIndex((w, i) => w && w !== fresh[asked[i] - 1]);
      if (i >= 0) tell(i); else if (wrong() < 0) setTimeout(() => f.isConnected && fresh && wrong() < 0 && go(), still() ? 0 : 450);
    });
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok.click(); } });
    step(KeyArt.says(says), f, hint, h('div', { class: 'actions' }, back(() => turn(beside('prove', -1))), !Phone && ok));
  }
  /** The key is in use by now, and nothing here has the words any more. What comes next is in the order of web/first.js too. */
  function after(ready, name = beside('prove', 1)) {
    if (name === 'opens') return opens(ready);
    room(true);
    page(name, { signer: () => signer(() => after(ready, name)) }, {}, h('span', {}), next(name, () => after(ready, beside(name, 1))));
  }
  function opens(ready) {
    room(false);
    page('opens', { shop: () => shop(ready) }, {}, h('span', {}), next('opens', () => (ready() ? done() : opening())));
  }
  /** Signing in to a site that doesn't exist. Nobody has to come here, and nothing of the key is used. */
  function shop(ready, inside) {
    const name = inside ? 'shopped' : 'shop';
    room(false);
    page(name, {}, { drawing: KeyArt.shop(inside ? null : () => shop(ready, true)) }, inside ? [h('span', {}), next(name, () => (ready() ? done() : opening()))] : back(() => opens(ready)));
  }
  /** Words that open nothing may be the wrong ones, and only the drawing says so. */
  function nothing() {
    if (S.files.size || !S.online || S.computers.some((c) => !c.here)) return done();
    room(false);
    scene(KeyMark.opened(mark, APPS.drive.svg), h('h1', {}, 'Your Allodial Key opens this too'), h('p', {}, 'Is this the drawing that you know from your other apps? If it’s another one, you typed another key.'),
      h('p', {}, Servers.away() ? 'There are no files here yet.' : 'There are no files here yet. For now each phone and computer keeps its own.'),
      h('div', { class: 'actions' }, h('button', { class: 'quiet', onclick: leaveKey }, 'Try another key'), h('button', { class: 'solid', autofocus: true, onclick: done }, 'Open Drive')));
  }
  /** `list` is the words, or what takes the key of another device or app. `made` is whether the key is new, or the page that comes then. */
  async function use(list, made, handed) {
    let ready = false;
    newHere = !!made && typeof list === 'string';
    starting = () => { ready = true; }; // it can be open before the words are answered
    try { await (typeof list === 'function' ? list() : real.keys.words(list)); } catch (e) { starting = done; throw e; }
    // What the other apps need can only be made as long as the words are here. Nothing here depends on it.
    if (Phone && !how && typeof list === 'string') {
      for (const app of Object.keys(Phone.both.APPS)) await real.keys.forApp(app, list).then((part) => Phone.both.keep(app, part)).catch(console.warn);
    }
    if (Phone && !how) Phone.both.have(!handed);
    fresh = null;
    Kind.is(typeof list === 'function' ? 'given' : made ? 'made' : 'typed');
    const then = made ? () => (typeof made === 'function' ? made : after)(() => ready) : typeof list === 'string' && !how ? nothing : done;
    if (ready || made) return then();
    opening();
    starting = then;
  }
  /** The words are typed once. After that a password opens Drive here, unless the keyring of the computer keeps the key. */
  async function choose(list, to, made) {
    if (S.kept) return use(list, made);
    const [one, two] = ['Password', 'The same again'].map((what, i) => h('input', { type: 'password', class: 'secret', placeholder: what, 'aria-label': what, autofocus: !i, autocomplete: 'new-password' }));
    const hint = h('p', { class: 'hint', 'aria-live': 'polite' }, 'At least 12 characters. A few words that nobody would guess are good.');
    const ok = h('button', { class: 'solid', onclick: async () => {
      const p = one.value;
      const wrong = p.length < 12 ? 'Take at least 12 characters.' : new Set(p).size < 5 ? 'That one is too easy to guess.' : p !== two.value ? 'The two aren’t the same.' : null;
      if (wrong) { hint.textContent = wrong; return (p === two.value || wrong[0] !== 'T' ? one : two).focus(); }
      if (!real) return server();
      ok.disabled = true;
      try { await real.keys.choose(p); one.value = two.value = ''; await use(list, made); } catch (e) { hint.textContent = e.message; ok.disabled = false; }
    } }, 'Continue');
    for (const f of [one, two]) f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); f === one && !two.value ? two.focus() : ok.click(); } });
    step(h('h1', {}, 'Choose a password'), h('p', {}, `It opens Drive in this ${real?.desktop ? 'app' : 'browser'} from now on, so you don’t type your key each time. If you forget it, your key still opens everything.`), one, two, hint, h('div', { class: 'actions' }, back(to), ok));
  }
  function unlock() {
    room(false);
    const field = h('input', { type: 'password', class: 'secret', placeholder: 'Password', 'aria-label': 'Password', autofocus: true, autocomplete: 'current-password' }), hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0');
    const ok = h('button', { class: 'solid', onclick: async () => {
      if (!field.value) return field.focus();
      ok.disabled = true;
      hint.textContent = 'One moment';
      try { await real.keys.password(field.value); field.value = ''; opening(); } catch (e) { hint.textContent = e.message; ok.disabled = false; field.focus(); field.select(); }
    } }, 'Open');
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!ok.disabled) ok.click(); } });
    step(h('h1', {}, 'Welcome back'), field, hint, h('div', { class: 'actions' }, h('button', { class: 'quiet', onclick: () => (how === 'device' ? forgot() : typed(back(again))) }, 'I forgot it'), ok));
  }
  /** Whoever signed in with another device may not have the words here. */
  function forgot() {
    room(false);
    step(h('h1', {}, 'Without the password'), h('div', { class: 'ways' }, way('Type your key', 'It’s 12 or 24 words', () => typed(back(forgot)), true), way('Sign in with another device again', `${HERE} has to forget everything first`, () => { S.how = how; forgetHere(true); })), h('div', { class: 'actions' }, back(again)));
  }
  function typed(left) {
    const to = left instanceof Node ? left : back(have);
    const f = wordsField(async (list) => { if (real) { await real.keys.check(list); mark = KeyMark.read(await real.keys.drawing(list)); } choose(list, () => typed(left)); });
    step(h('h1', {}, 'Type your key'), h('p', {}, Phone ? 'These letters belong to the app, so no other app sees your key. If it’s for a signing device, leave it on paper. This app can’t use one yet.' : 'It’s 12 or 24 words. If it’s for a signing device, use the Allodial Key app and leave the key on paper.'), h('p', { class: 'note' }, FIRST.asked), f.area, f.hint, h('div', { class: 'actions' }, to, !how && advanced(() => typed(left)), f.ok));
  }
  function opening() {
    room(false);
    starting = done;
    step(h('h1', {}, 'Opening your files'), waitingFor(Phone ? 'One moment' : 'Looking for them at the server'));
  }
  function server() {
    room(false);
    const own = h('input', { type: 'text', placeholder: 'drive.example.org', 'aria-label': 'Address of your server', spellcheck: 'false' });
    const pick = (on) => { ours.setAttribute('aria-checked', !on); mine.setAttribute('aria-checked', on); if (on) own.focus(); };
    const ours = h('button', { class: 'way', role: 'radio', 'aria-checked': 'true', onclick: () => pick(false) }, h('strong', {}, 'Avila Labs'), h('span', {}, 'Nothing to set up'));
    const mine = h('div', { class: 'way', role: 'radio', tabindex: 0, 'aria-checked': 'false', onclick: () => pick(true) }, h('strong', {}, 'Another server'), own);
    step(h('h1', {}, 'Where should the sealed files be kept?'), h('p', {}, 'The server stores them and can’t read them. You can move to another one whenever you like.'), h('div', { class: 'ways', role: 'radiogroup' }, ours, mine), h('div', { class: 'actions' }, h('span', {}), h('button', { class: 'solid', onclick: done }, 'Open Drive')));
  }
  function done() {
    const end = () => { box.close(); box.remove(); };
    starting = null;
    go('files');
    if (still()) return end();
    [...items.values()].forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateY(26px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: 120 + i * 22, easing: EASE, fill: 'backwards' }));
    box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-in', fill: 'forwards' }).onfinish = end;
  }
  how === 'sure' || how === 'place' ? step(waitingFor('Opening your files')) : how ? again() : welcome();
  starting = done; // another window may be the one where it is opened
}

// ---- small windows, menus and messages ------------------------------------------------------------------------------

function dialog(kind = '') {
  const box = h('dialog', { class: `box ${kind}` });
  document.body.append(box);
  box.shut = () => { box.close(); };
  box.addEventListener('close', () => box.remove());
  box.addEventListener('pointerdown', (e) => {
    const r = box.getBoundingClientRect();
    if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.shut();
  });
  return box;
}

function ask(title, text, yes, act) {
  const box = dialog();
  box.append(h('h2', {}, title), h('p', {}, text), h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Cancel'), h('button', { class: 'solid danger', onclick: () => { box.shut(); act(); } }, yes)));
  box.showModal();
}

function chooseFolder(ids) {
  const box = dialog(), folders = [...S.files.values()].filter((f) => isFolder(f) && pathAt(S.files, f.id, Infinity) && !ids.some((id) => inside(f.id, id)));
  const row = (id, name, deep) => h('button', { class: 'pickfolder', style: `padding-left:${12 + deep * 22}px`, disabled: ids.every((i) => cur(S.files.get(i)).parent === id), onclick: () => { box.shut(); S.picked.clear(); moveTo(ids, id); } }, icon('files'), name);
  const tree = (parent, deep) => folders.filter((f) => cur(f).parent === parent).sort((a, b) => cur(a).name.localeCompare(cur(b).name)).flatMap((f) => [row(f.id, cur(f).name, deep), ...tree(f.id, deep + 1)]);
  box.append(h('h2', {}, `Move ${ids.length === 1 ? cur(S.files.get(ids[0])).name : words.count(ids.length, 'file')} to`), h('div', { class: 'tree' }, row(null, 'Files', 0), tree(null, 1)), h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.shut() }, 'Cancel')));
  box.showModal();
}

let popped = null;
function closePopup() { const p = popped; popped = null; p?.ending?.(); p?.remove(); }
function popup(near, content, up) {
  closePopup();
  const r = near instanceof Element ? near.getBoundingClientRect() : { left: near.x, right: near.x, top: near.y, bottom: near.y };
  popped = h('div', { class: 'popup' }, content);
  // Over an open file the page behind it can't be reached, so it goes into the window of the file.
  (near instanceof Element && near.closest('dialog') || document.body).append(popped);
  popped.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); const b = popped?.back; closePopup(); b?.focus?.({ preventScroll: true }); });
  const w = popped.offsetWidth, t = popped.offsetHeight, over = up || r.bottom + 6 + t > innerHeight - 8;
  Object.assign(popped.style, { left: Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px', top: Math.max(8, over ? r.top - t - 6 : r.bottom + 6) + 'px', transformOrigin: over ? '16px 100%' : '16px 0' });
  if (!still()) popped.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 130, easing: EASE });
  popped.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  popped.back = near instanceof Element ? near : list;
}
addEventListener('pointerdown', (e) => { if (popped && !popped.contains(e.target)) closePopup(); }, true);

/** Lines as [text, what happens, if it is on, whose sign, { keys, off }], and '-' for a line across. */
function menu(near, entries, up) {
  const list = entries.filter(Boolean).filter((x, i, all) => x !== '-' || (i && i < all.length - 1 && all[i - 1] !== '-'));
  const box = h('div', { class: 'menu', role: 'menu' }, list.map((x) => {
    if (x === '-') return h('hr');
    const [text, act, on, kind, { keys, off } = {}] = x;
    return h('button', { role: 'menuitem', class: on ? 'on' : null, disabled: !!off, onclick: () => { closePopup(); act(); } }, kind && signOf(kind), h('span', {}, text), keys && h('kbd', {}, keys));
  }));
  box.addEventListener('keydown', (e) => {
    const all = [...box.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus(); }
  });
  popup(near, box, up);
}

const toasts = h('div', { id: 'toasts', role: 'status' });
document.body.append(toasts);
/** With `stay` it is there until it is told to end. */
function toast(text, button, act, stay) {
  const said = h('span', {}, text), t = h('div', { class: 'toast' }, said, button && h('button', { onclick: () => { end(); act(); } }, button));
  let gone = false;
  const end = () => { if (gone) return; gone = true; if (still()) return t.remove(); t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 140 }).onfinish = () => t.remove(); };
  toasts.replaceChildren(t);
  if (!still()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
  if (stay) return { say: (s) => { said.textContent = s; }, end };
  let wait = setTimeout(end, button ? 7000 : 3200);
  t.addEventListener('pointerenter', () => clearTimeout(wait));
  t.addEventListener('pointerleave', () => { wait = setTimeout(end, 2500); });
}

function rename(f) {
  const name = itemOf(f.id)?.querySelector('.name span:last-child');
  if (!name) return;
  const old = cur(f).name, input = h('input', { value: old, 'aria-label': 'New name', spellcheck: 'false' });
  let over = false;
  const end = (keep) => {
    if (over) return;
    over = true;
    input.replaceWith(name);
    const to = input.value.trim().replaceAll('/', '-');
    if (keep && to && to !== old) undoable([[f, { name: freeName(to, cur(f).parent, f) }]], 'renamed', `Renamed to ${to}`);
    list.focus({ preventScroll: true });
  };
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
  input.addEventListener('blur', () => end(true));
  for (const n of ['click', 'dblclick', 'pointerdown']) input.addEventListener(n, (e) => e.stopPropagation());
  name.replaceWith(input);
  input.focus();
  const dot = isFolder(f) ? -1 : old.lastIndexOf('.');
  input.setSelectionRange(0, dot > 0 ? dot : old.length);
}

// ---- picking, dragging and keys ------------------------------------------------------------------------------------

function pick(id, e) {
  const all = order();
  if (e.shiftKey && S.last && all.includes(S.last)) {
    const [a, b] = [all.indexOf(S.last), all.indexOf(id)].sort((x, y) => x - y);
    S.picked = new Set(all.slice(a, b + 1));
  } else if (e.ctrlKey || e.metaKey) { S.picked.has(id) ? S.picked.delete(id) : S.picked.add(id); S.last = id; }
  else { S.picked = new Set([id]); S.last = id; }
  picks();
}
function picks() {
  for (const [id, el] of items) if (el.classList.contains('picked') !== S.picked.has(id)) { el.classList.toggle('picked'); el.setAttribute('aria-selected', S.picked.has(id)); }
  if (S.last) list.setAttribute('aria-activedescendant', 'i-' + S.last);
  header(there);
}

const canDrag = () => S.time === Infinity && S.view !== 'deleted';
list.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.item');
  if (!el || e.button || e.target.closest('.mark.stuck, .mark.two, input')) return;
  const id = el.dataset.id, touch = e.pointerType === 'touch';
  list.focus({ preventScroll: true });
  if (touch) return; // a finger scrolls, and a tap opens
  if (!S.picked.has(id) || e.shiftKey || e.ctrlKey || e.metaKey) pick(id, e);
  const x0 = e.clientX, y0 = e.clientY;
  let ghost = null, target = null, frame = 0, x = x0, y = y0, gx = x0, gy = y0;
  const start = () => {
    const ids = [...S.picked];
    ghost = h('div', { class: 'carried' }, ids.slice(0, 3).reverse().map((i) => S.files.get(i)).map((f) => thumb(f, cur(f))), ids.length > 1 && h('b', {}, String(ids.length)));
    document.body.append(ghost);
    document.body.classList.add('dragging');
    carried = ids; ids.forEach((i) => items.get(i)?.classList.add('away'));
    const follow = () => {
      const k = still() ? 1 : 0.38;
      gx += (x - gx) * k; gy += (y - gy) * k;
      ghost.style.transform = `translate(${gx - 34}px,${gy - 26}px) rotate(${Math.max(-7, Math.min(7, (x - gx) * 0.18))}deg)`;
      frame = requestAnimationFrame(follow);
    };
    follow();
  };
  const move = (m) => {
    x = m.clientX; y = m.clientY;
    if (!ghost && canDrag() && Math.hypot(x - x0, y - y0) > 6) start();
    if (!ghost) return;
    const under = document.elementFromPoint(x, y), it = under?.closest?.('.item'), crumb = under?.closest?.('[data-drop]');
    const f = it && S.files.get(it.dataset.id);
    const next = crumb || (f && isFolder(f) && !S.picked.has(f.id) ? it : null) || (under?.closest?.('[data-go=deleted]') ?? null);
    if (next !== target) { target?.classList.remove('over'); target = next; target?.classList.add('over'); }
  };
  const up = (u) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    removeEventListener('keydown', esc, true);
    if (!ghost) { if (u.type === 'pointerup' && !e.shiftKey && !e.ctrlKey && !e.metaKey && S.picked.size > 1) pick(id, e); return; }
    cancelAnimationFrame(frame);
    document.body.classList.remove('dragging');
    const ids = [...S.picked], g = ghost, to = u.type === 'pointerup' ? target : null;
    target?.classList.remove('over');
    const goal = (to || itemOf(id) || el).getBoundingClientRect();
    const end = () => { g.remove(); carried = []; ids.forEach((i) => items.get(i)?.classList.remove('away')); };
    if (still()) end();
    else g.animate([{ transform: g.style.transform }, { transform: `translate(${goal.left + goal.width / 2 - 34}px,${goal.top + goal.height / 3 - 26}px) scale(${to ? 0.2 : 1})`, opacity: to ? 0 : 1 }], { duration: 190, easing: EASE }).onfinish = end;
    if (!to) return;
    ids.forEach((i) => { const it = items.get(i); if (it) it.dataset.taken = '1'; });
    S.picked.clear();
    if (to.dataset.go === 'deleted') remove(ids);
    else moveTo(ids, to.dataset.drop === 'top' ? null : to.dataset.drop || to.dataset.id);
  };
  const esc = (k) => { if (k.key === 'Escape') { k.stopPropagation(); up({ type: 'cancel' }); } };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  addEventListener('keydown', esc, true);
});
list.addEventListener('dragstart', (e) => e.preventDefault());
// Something may come from elsewhere in between and move all of them. Then the file that was pressed first is the one that is meant.
let meant = null, apart = -1e4;
list.addEventListener('mousedown', (e) => { if (e.detail === 1) meant = e.target.closest('.item')?.dataset.id; });
list.addEventListener('mouseup', () => { apart = performance.now(); });
list.addEventListener('dblclick', (e) => { const f = S.files.get(meant || e.target.closest('.item')?.dataset.id); if (f && !e.target.closest('.mark')) openFile(f); });
list.addEventListener('click', (e) => { const el = e.target.closest('.item'); if (el && e.pointerType === 'touch') openFile(S.files.get(el.dataset.id)); });
$('#scroll').addEventListener('pointerdown', (e) => { if (!e.target.closest('.item, #page, button') && S.picked.size) { S.picked.clear(); picks(); } });
list.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const el = e.target.closest('.item');
  if (!el || S.time !== Infinity) return;
  const f = S.files.get(el.dataset.id);
  if (!S.picked.has(f.id)) pick(f.id, {});
  const ids = [...S.picked], one = ids.length === 1;
  menu({ x: e.clientX, y: e.clientY }, S.view === 'deleted' ? [['Bring back', () => bringBack(ids)], ['Remove for good', () => forGood(ids)]] : [
    one && ['Open', () => openFile(f)], one && !isFolder(f) && ['History', () => view(f, true)], one && ['Rename', () => rename(f)], ['Move', () => chooseFolder(ids)],
    one && (S.view !== 'files' || S.query) && ['Show where it is', () => show(f)], ['Download', () => downloads(ids)], Servers.entry('Save to the cloud', 'file'), ['Delete', () => remove(ids)]]);
});

let typed = { t: -1e4, s: '' };
addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') {
    if (popped) { const b = popped.back; closePopup(); b?.focus?.({ preventScroll: true }); }
    else if (S.tape) leaveTime();
    else if (S.query || document.activeElement === search) { search.value = S.query = ''; render(); list.focus(); }
    else if (S.picked.size) { S.picked.clear(); picks(); }
    return;
  }
  if (/INPUT|TEXTAREA/.test(e.target.tagName)) { if (e.target === search && e.key === 'ArrowDown') { e.preventDefault(); list.focus(); } else return; }
  if (e.key === '/' && !e.ctrlKey) { e.preventDefault(); return search.focus(); }
  if (popped || (e.target !== list && e.target !== document.body && e.key !== 'ArrowDown')) return;
  const all = order(), ids = [...S.picked], f = S.files.get(S.last);
  const cols = S.layout === 'pictures' ? getComputedStyle(list).gridTemplateColumns.split(' ').length : 1;
  // The first letters of a name go to it. Until somebody stops typing, a space is one of them.
  const t = performance.now(), more = t - typed.t < 900 && typed.s;
  const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols, Home: -Infinity, End: Infinity }[e.key];
  if (d && all.length) {
    e.preventDefault();
    const i = all.indexOf(S.last), n = i < 0 && d !== Infinity ? 0 : Math.max(0, Math.min(all.length - 1, i + d));
    if (e.shiftKey && i >= 0) { for (const id of Number.isFinite(d) ? [all[n]] : all.slice(Math.min(i, n), Math.max(i, n) + 1)) S.picked.add(id); S.last = all[n]; picks(); } else pick(all[n], {});
    reveal(all[n]);
  } else if ((e.key === 'Enter' || (e.key === ' ' && !more)) && ids.length === 1) { e.preventDefault(); openFile(f); }
  else if (e.key === 'Delete' && ids.length && canDrag()) remove(ids);
  else if (e.key === 'F2' && ids.length === 1 && canDrag()) { e.preventDefault(); rename(f); }
  else if (e.key === 'Backspace' && S.view === 'files' && S.folder) { e.preventDefault(); go('files', cur(S.files.get(S.folder)).parent); }
  else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); S.picked = new Set(all); picks(); }
  else if (e.key.length === 1 && (e.key !== ' ' || more) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    typed = { t, s: (more || '') + e.key.toLowerCase() };
    const to = all.find((id, n) => there[n].v.name.toLowerCase().startsWith(typed.s));
    if (to) { pick(to, {}); reveal(to); }
  }
});

// Files can be dropped in. The made-up version keeps them in this page.
let over = 0;
addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { over++; document.body.classList.add('dropping'); } });
addEventListener('dragleave', () => { if (over && !--over) document.body.classList.remove('dropping'); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); over = 0; document.body.classList.remove('dropping'); if (e.dataTransfer.files.length) addDropped(e.dataTransfer); });
let sized = 0, wide = 0;
const resized = () => { if (many) { measure(); fillNear(true); } };
new ResizeObserver(([{ contentRect: { width } }]) => { if (width !== wide) { wide = width; requestAnimationFrame(resized); } }).observe(list);
addEventListener('resize', () => { cancelAnimationFrame(sized); sized = requestAnimationFrame(() => { if (S.view === 'storage') storagePage(); resized(); }); });
$('#scroll').addEventListener('scroll', () => fillNear(), { passive: true });

render({ fresh: true });
list.focus({ preventScroll: true });
if (real) follow();
else if (location.hash === '#start') firstStart();

/** Shows what comes from the engine as it comes. */
function follow() {
  let view = null, wait = 0, next = 0, frame = 0;
  if (!alone()) loadAll(); // the page has nothing else to do until the first files come
  const take = () => {
    clearTimeout(wait);
    // Nothing moves away under somebody who is naming, pressing or dragging something.
    if (pressed) return void (wait = setTimeout(take, 50));
    if (performance.now() - apart < 500) return void (wait = setTimeout(take, 100)); // a second press may follow
    if (list.querySelector('input') || document.body.classList.contains('dragging')) return void (wait = setTimeout(take, 300));
    const t = performance.now();
    if (t < next) return void (wait = setTimeout(take, next - t));
    const first = !S.ready;
    real.merge(S.files, view);
    S.computers = view.computers.map(([id, name, seen, behind]) => ({ id, name, behind, seen: seen * 1000, here: id === view.me }))
      .sort((a, b) => b.here - a.here || b.seen - a.seen);
    [S.ready, S.keep] = [true, view.keep];
    // Behind a program that covers everything nobody sees the list. It is drawn when the program closes.
    if (first || !document.querySelector('dialog.viewer:is(.full, .almail-viewer)')) render({ fresh: first });
    else status();
    if (first) { starting?.(); Phone?.ready(); Device.arrived(); bringDrafts().catch((e) => console.warn(e)); }
    if (S.query) lookInside();
    joinVersions();
    for (const el of document.querySelectorAll('dialog.viewer textarea')) el.fresh?.();
    document.querySelector('dialog.viewer')?.fresh?.();
    next = performance.now() + (performance.now() - t) * 4; // so there is always time left for the person
  };
  if (real.desktop) {
    real.desktop.changed = () => { if (S.view === 'computers') render(); };
    real.desktop.saved = () => toast('It is in your folder for downloads');
    addEventListener('keydown', (e) => { if (e.ctrlKey && (e.key === 'q' || e.key === 'w')) { e.preventDefault(); real.desktop.close(); } });
  }
  real.start({
    view: (v) => { view = v; take(); },
    state: (s) => { S.online = s.online; S.safe = s.safe; S.trouble = s.notes[0] ? s.notes[0][0].toUpperCase() + s.notes[0].slice(1) : null; S.over = s.over || s.newer; S.newer = s.newer && !s.over; S.given = s.newer; S.kept = s.kept; S.password = s.password; const other = Servers.changed(s.place); S.place = s.place; if (other && (S.view === 'storage' || S.view === 'computers')) render(); S.generation = s.generation; S.number = s.number; S.sharing = s.sharing; if (s.who && s.who !== S.who) { S.who = s.who; Me.draw(); } real.desktop?.follow(s.generation); S.ready || !S.trouble ? status() : render(); newKeyThere(S.over); if (S.how !== s.how) { S.how = s.how; notice(); } if (s.needs && !starting) firstStart(s.needs === 'new' ? null : s.needs, s.number); if (s.needs === 'sure') askWhose(s.found); if (s.needs === 'place') askPlace(); },
    sync: (which, p) => {
      for (const id of which) {
        const f = id.sync ? id : S.files.get(id);
        if (p != null && f) f.sync = { state: 'moving', p: p * 0.9 };
        if (f) marks(f);
      }
      frame ||= requestAnimationFrame(() => { frame = 0; status(); });
    },
  });
}
