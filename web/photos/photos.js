// Allodial Photos: the window around the pictures, and everything somebody can do with them.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, D = P.dates, A = P.albums, { mark, round, button, menu, dialog, toast, still, finger } = P.ui, { count, ending } = P.given;
const PLACES = { photos: ['Photos', 'photos'], stars: ['Favorites', 'star'], videos: ['Videos', 'video'], hidden: ['Archive', 'archive'], albums: ['Albums', 'albums'] };
const NOTHING = {
  photos: ['No pictures yet', 'Pictures and videos that are in Drive show up here by themselves. You can also add some from this computer.'], stars: ['No favorites yet', 'Press the star on a picture, or F.'], videos: ['No videos yet', 'Videos that are in Drive show up here.'], hidden: ['Nothing is archived', 'What you archive leaves the timeline. It stays in Drive and in your albums.'],
  find: ['Nothing found', 'Try a date like march 2024 or last summer, or a name, an album, a caption, a camera or a town.'], album: ['Nothing in this album yet', 'Choose pictures, or drag them here from the timeline.'],
};

// The same for somebody with a finger.
const TOUCHED = {
  photos: ['No pictures yet', 'Pictures and videos that are in Drive show up here by themselves. You can also add some from this device.'], stars: ['No favorites yet', 'Open a picture and tap its star.'], album: ['Nothing in this album yet', 'Choose the pictures that belong in it.'],
};

class App {
  constructor(element, file, bytes, drive) {
    Object.assign(this, { file, drive, book: new P.Book(file, bytes), picked: new Set(), view: 'photos', query: '', level: 3, infoOpen: false, viewer: null, show: null, choosing: null, job: null, brought: new Map(), over: false, tops: new Map() });
    this.readonly = this.book.readonly; this.canDrag = !this.readonly;
    this.lib = new P.Library(drive, this.book); this.grid = new P.Grid(this);
    this.input = h('input', { type: 'search', placeholder: finger() ? 'Search your pictures' : 'Search by date, place, album or name', 'aria-label': 'Search your pictures', spellcheck: 'false', autocomplete: 'off' });
    this.chips = h('span', { class: 'alp-chips', 'aria-live': 'polite' });
    this.nav = h('nav', { class: 'alp-nav', 'aria-label': 'What to show' }); this.head = h('header', { class: 'alp-top' }); this.body = h('div', { class: 'alp-body' }, this.grid.el); this.low = h('div', { class: 'alp-low', role: 'status' }); this.bottom = h('nav', { class: 'alp-foot', hidden: true, 'aria-label': 'Photos' });
    this.files = h('input', { type: 'file', multiple: true, hidden: true, accept: `${Object.keys(P.given.KINDS).map((k) => `.${k}`).join()},.zip,.json` }); this.folder = h('input', { type: 'file', webkitdirectory: true, hidden: true });
    this.shots = h('input', { type: 'file', multiple: true, hidden: true, accept: 'image/*,video/*' }); // with only these a phone shows its pictures, and not its folders
    for (const i of [this.files, this.folder, this.shots]) i.addEventListener('change', () => { const l = P.bring.chosen(i.files); i.value = ''; this.bring(l); });
    this.root = h('div', { class: 'alp', tabindex: '-1' }, this.nav, h('div', { class: 'alp-main' }, this.head, this.body, this.low, this.bottom), this.files, this.folder, this.shots);
    element.replaceChildren(this.root);
    this.search = h('label', { class: 'search alp-search' }, mark('search'), this.input, this.chips, round('close', 'Clear the search', () => { this.input.value = ''; this.find(''); this.input.focus(); }, { class: 'round alp-clear' }));
    this.input.addEventListener('input', () => { clearTimeout(this.typing); this.typing = setTimeout(() => this.find(this.input.value), 160); });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); this.find(this.input.value); this.grid.scroll.focus(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (this.input.value) { this.input.value = ''; this.find(''); } else this.grid.scroll.focus(); } else if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); });
    this.root.addEventListener('keydown', (e) => this.key(e));
    // When the button that somebody pressed is gone, the page has the focus, and the keys still mean this window.
    this.end = new AbortController(); document.addEventListener('keydown', (e) => { if (e.defaultPrevented || this.root.contains(e.target) || !e.target.contains?.(this.root) || P.ui.isOpen) return; if (this.show) { this.show.key(e); return; } if (this.viewer) this.viewer.key(e); if (!e.defaultPrevented) this.key(e); }, { signal: this.end.signal });
    this.drops();
    this.sees = new ResizeObserver(() => { if (this.shape()) { this.top(); this.viewer?.head(); } }); this.sees.observe(this.root);
    this.book.on('changed', () => { this.lib.said(); }); this.book.on('says', (s) => toast(s));
    this.lib.on('changed', () => { this.fresh(); this.show?.fresh(); }); this.lib.on('learned', (id) => this.grid.learned(id)); this.lib.on('learning', () => this.status());
    this.shape();
    this.top(); this.side();
    this.ready = this.gather().then(() => this.lib.start()).then(() => { if (!this.over) { this.known = true; this.fresh(true); this.grid.scroll.focus({ preventScroll: true }); } });
  }
  /** Two computers can each have made a file for Photos. Everything goes into this one. */
  async gather() { if (this.readonly) return; for (const f of this.drive.own.list(P.ending)) try { this.book.absorb(new Uint8Array(await (await this.drive.own.read(f.id)).blob.arrayBuffer())); await this.book.save(); if (!this.book.failed) await this.drive.own.remove([f.id]); } catch { /* it stays where it is */ } }

  /** What there is room for: `thin` has no side bar. `foot` has the places and what can be done at the bottom, for a thumb, and `tight` is
   *  when the keyboard is there too. `flat` is a phone on its side. Says if that is another one than before. */
  shape() {
    const { clientWidth: w, clientHeight: h_ } = this.root, touch = finger(), now = { thin: w < 760 || (touch && h_ < 480), foot: touch && w < 760 && (h_ >= 460 || w < 500), flat: touch && w >= 500 && h_ < 460, tight: h_ < 460 }, was = JSON.stringify([this.thin, this.foot, this.flat, this.tight]);
    Object.assign(this, now); for (const k in now) this.root.classList.toggle(k, now[k]);
    return was !== JSON.stringify(Object.values(now));
  }

  // ---- what is shown ------------------------------------------------------------------------------------------------------------------

  shown(v = this.view, q = this.asked) {
    const { list } = this.lib;
    if (v === 'find') { const names = new Map(); if (!q) return []; for (const a of this.book.doc.albums.values()) for (const id of a.pics.keys()) { const l = names.get(id); if (l) l.push(a.name); else names.set(id, [a.name]); } const twins = new Set(q.kinds.some((k) => k[1] === 'Exact copies') ? P.finding.copies(list).flat().map((i) => i.id) : []); return list.filter((i) => P.finding.hits(q, i, P.finding.wordsOf(i, names.get(i.id)), { loose: !names.has(i.id), twin: twins.has(i.id) })); }
    if (v.startsWith('album:')) { const a = this.book.album(v.slice(6)); return a ? A.inside(this, a) : []; }
    return list.filter({ photos: (i) => !i.hide, stars: (i) => i.star, videos: (i) => i.video && !i.hide, hidden: (i) => i.hide }[v] || (() => false));
  }
  get copying() { return this.view === 'find' && this.items?.length > 0 && !!this.asked?.kinds.some((k) => k[1] === 'Exact copies'); }
  get album() { return this.view.startsWith('album:') ? this.book.album(this.view.slice(6)) : null; }
  /** Everything again, with what was at the top still there. */
  fresh(first = false, how = {}) {
    if (this.over || (!this.known && !first)) return;
    if (this.view.startsWith('album:') && !this.album) { this.view = 'albums'; first = true; }
    for (const id of this.picked) if (!this.lib.items.has(id)) this.picked.delete(id);
    const page = this.view === 'albums';
    if (page) { const at = this.body.scrollTop, on = document.activeElement?.dataset?.open; this.body.replaceChildren(A.page(this)); this.body.scrollTop = first ? 0 : at; if (on) this.body.querySelector(`[data-open="${on}"]`)?.focus({ preventScroll: true }); this.items = []; } else {
      if (!this.body.contains(this.grid.el)) this.body.replaceChildren(this.grid.el);
      this.items = this.shown(); this.canOrder();
      this.grid.set(this.items, { level: this.level, heads: !this.album, fresh: first, ...how }); this.grid.refill();
      this.body.querySelector('.alp-empty')?.remove();
      if (!this.items.length) this.body.append(this.empty());
      this.viewer?.fresh(this.items);
    }
    this.body.classList.toggle('scrolls', page);
    this.top(); this.side(); this.status();
  }
  canOrder() { const a = this.album; this.order = a && !this.readonly ? (ids, before) => { const now = this.items.map((i) => i.id), b = this.album; this.change({ albums: [F.moved(b, now, ids, before)] }, 'the order', b.by === 'own' ? '' : 'The album has your own order now', { fly: true }); } : null; }
  empty() { const k = this.album ? 'album' : this.view, touch = finger(), [a, b] = (touch && TOUCHED[k]) || NOTHING[k] || NOTHING.photos, p = h('div', { class: 'alp-empty' }, mark(k === 'album' ? 'album' : PLACES[k]?.[1] || 'search'), h('h2', {}, a), h('p', {}, b)); if (k === 'photos' && !this.readonly) p.append(h('div', { class: 'actions' }, button('Add pictures', () => (touch ? this.shots : this.files).click(), 'solid'), !touch && button('Add a folder', () => this.folder.click(), 'quiet edge')), h('p', { class: 'alp-dim' }, touch ? 'New pictures from your camera don’t come here by themselves yet.' : 'There is no backup from a phone yet. Copy its pictures to this computer first, and then add them here.')); if (k === 'album' && !this.readonly) p.append(h('div', { class: 'actions' }, button('Choose pictures', () => this.choose(), 'solid'))); return p; }
  go(view) {
    if (this.viewer) this.viewer.close(true); if (this.viewer) return;
    if (this.grid.scroll.isConnected) this.tops.set(this.view, this.grid.scroll.scrollTop);
    const same = view === this.view; this.view = view; this.picked.clear(); this.grid.from = null;
    if (view !== 'find' && this.input.value) { this.input.value = ''; this.asked = null; this.chips.replaceChildren(); this.search.classList.remove('full'); }
    this.fresh(true);
    if (!same && !still()) this.body.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
    if (view !== 'albums') { const t = view === 'photos' && !same ? this.tops.get(view) : 0; if (t) this.grid.scroll.scrollTop = t; this.grid.scroll.focus({ preventScroll: true }); } else this.body.querySelector('button')?.focus({ preventScroll: true });
  }
  find(s) {
    clearTimeout(this.typing); s = s.trim(); this.search.classList.toggle('full', !!s);
    if (!s) { this.chips.replaceChildren(); this.asked = null; if (this.view === 'find') { this.view = this.before || 'photos'; this.fresh(true); const t = this.tops.get(this.view); if (t) this.grid.scroll.scrollTop = t; } return; }
    if (this.view !== 'find') { this.before = this.view; this.tops.set(this.view, this.grid.scroll.scrollTop); this.view = 'find'; }
    if (s === this.last && this.asked) return; this.last = s; this.asked = P.finding.parse(s);
    this.chips.replaceChildren(...this.asked.chips.map((c) => h('span', {}, c)));
    this.fresh(true);
  }
  /** Types it into the search, so that somebody sees how to ask for it. */
  ask(s) { this.input.value = s; this.last = null; this.find(s); this.grid.scroll.focus({ preventScroll: true }); }
  /** Of files with the same content all but one, and never one that is in an album, a favourite or has a caption of its own. */
  extras() {
    const inside = new Set([...this.book.doc.albums.values()].flatMap((a) => [...a.pics.keys()])), says = (i) => inside.has(i.id) || i.star || i.note || i.hide, out = [];
    for (const l of P.finding.copies(this.items)) { const free = l.filter((i) => !says(i)).sort((a, b) => a.time - b.time || F.order(a.id, b.id)); out.push(...(free.length === l.length ? free.slice(1) : free)); }
    this.pick(null); this.pick(out.map((i) => i.id), true); toast(out.length ? 'One of each stays. Look through them before you delete' : 'Each of these is in an album or has something of its own, so none is chosen');
  }
  zoom(by, at) { const to = Math.max(0, Math.min(P.LEVELS.length - 1, this.level + by)); if (to === this.level || this.view === 'albums') return; this.level = to; this.grid.set(this.items, { level: to, heads: !this.album, fly: true, at }); this.top(); }

  // ---- around it --------------------------------------------------------------------------------------------------------------------------

  side() {
    const here = this.view, at = (v, name, icon, more = {}, n) => h('button', { type: 'button', 'aria-current': here === v ? 'page' : null, onclick: () => this.go(v), ...more }, mark(icon), h('span', { class: 'alp-grow' }, name), n !== undefined && h('small', {}, n.toLocaleString('en'))), list = A.sorted(this), sig = JSON.stringify([here, this.thin, list.map(({ a, n }) => [a.id, a.name, n])]);
    if (sig === this.sig) return; this.sig = sig;
    const old = this.nav.querySelector('.alp-list')?.scrollTop || 0, on = document.activeElement?.closest?.('.alp-nav') && document.activeElement.textContent;
    this.nav.replaceChildren(...[!this.readonly && h('button', { type: 'button', class: 'alp-add', 'aria-haspopup': 'menu', onclick: (e) => this.adding(e.currentTarget) }, mark('add'), 'Add'), ...Object.entries(PLACES).map(([v, [n, i]]) => at(v, n, i, v === 'albums' && !this.readonly ? { 'data-album': 'new' } : {})),
      h('div', { class: 'alp-list' }, list.map(({ a, n }) => at(`album:${a.id}`, a.name || 'Album', 'album', this.readonly ? {} : { 'data-album': a.id, oncontextmenu: (e) => { e.preventDefault(); A.albumActs(this, a.id, { x: e.clientX, y: e.clientY }); } }, n)))].filter(Boolean));
    this.nav.querySelector('.alp-list').scrollTop = old; if (on) [...this.nav.querySelectorAll('button')].find((b) => b.textContent === on)?.focus({ preventScroll: true });
  }
  adding(near) {
    const touch = finger(), box = menu(near, [touch && ['Pictures', () => this.shots.click(), { icon: 'photos' }], ['Files', () => this.files.click(), { icon: 'file' }], !touch && ['A folder', () => this.folder.click(), { icon: 'folder' }], ['From Google Photos', () => this.google(), { icon: 'save' }], null, ['New album', () => A.name(this, []), { icon: 'album' }]], { right: touch });
    if (!touch) box.querySelector('.menu').append(h('p', { class: 'alp-hint' }, 'You can also drop files and folders here. There is no backup from a phone yet.'));
  }
  google() { const box = dialog('From Google Photos', h('div', {}, h('p', {}, 'Ask for your pictures at takeout.google.com. Choose only Google Photos, and zip files. You get one or more of them.'), h('p', {}, 'Then choose all of them here together, without unpacking them. The description of a picture is sometimes in another part than the picture.'), h('p', {}, 'Dates, captions, places, favorites, albums and the archive come along. What is in the bin at Google doesn’t, and neither do comments and shared links.')), [button('Cancel', () => box.close()), button('Choose the files', () => { box.close(); this.files.click(); }, 'solid')]); }
  top() {
    const n = this.picked.size, a = this.album, ro = this.readonly, { thin, foot } = this, focus = document.activeElement, had = this.head.contains(focus) && focus !== this.input && focus.getAttribute('aria-label');
    this.head.classList.toggle('picks', n > 0 || !!this.choosing);
    if (this.choosing || n) {
      const ids = () => this.order_(), to = this.choosing && this.book.album(this.choosing);
      this.head.replaceChildren(...[round('close', this.choosing ? 'Stop choosing' : 'Choose none (Escape)', () => (this.choosing ? this.chosen(false) : this.pick(null))), h('div', { class: 'alp-title', 'aria-live': 'polite' }, h('strong', {}, n || !this.choosing ? `${n.toLocaleString('en')} chosen` : `Choose pictures for ${to?.name || 'the album'}`)),
        h('div', { class: 'actions' }, this.choosing ? button('Add', () => this.chosen(true), 'solid') : [!ro && !foot && round('star', 'Favorite (F)', () => this.star(ids())), !ro && !foot && round('add', 'Put into an album (L)', (e) => this.albumMenu(e.currentTarget, ids())), !ro && !thin && round('archive', this.view === 'hidden' ? 'Take out of the archive (A)' : 'Archive (A)', () => this.archive(ids())), !thin && round('save', 'Download', () => this.download(ids())), !ro && !foot && round('bin', 'Delete', () => this.remove(ids())), round('more', 'More', (e) => this.actsFor(ids(), e.currentTarget))].filter(Boolean))].filter(Boolean));
    } else {
      const name = this.view === 'find' ? 'Found' : a ? a.name || 'Album' : PLACES[this.view][0], many = this.view === 'albums' ? count(this.book.doc.albums.size, 'album') : !this.known ? '' : a ? [count(this.items?.length || 0, 'picture'), A.spanOf(this.items || [])].filter(Boolean).join(', ') : (this.items?.length || 0).toLocaleString('en');
      const title = thin ? h('button', { type: 'button', class: 'alp-title drop', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [...Object.entries(PLACES).map(([v, [t, i]]) => [t, () => this.go(v), { icon: i, on: v === this.view }]), null, ...A.sorted(this).map(({ a: x }) => [x.name || 'Album', () => this.go(`album:${x.id}`), { icon: 'album', on: this.view === `album:${x.id}` }])], { kind: 'long' }) }, h('strong', {}, name), h('small', {}, many), mark('down')) : h('div', { class: 'alp-title' }, h('strong', {}, name), h('small', {}, many));
      const acts = [this.copying && !ro && !thin && button('Choose the extra copies', () => this.extras(), 'quiet'), a && !ro && (thin ? round('add', 'Choose pictures', () => this.choose()) : button('Choose pictures', () => this.choose(), 'quiet')), this.view !== 'albums' && !foot && round('play', 'Slide show', () => this.play(), { disabled: !this.items?.length }), a && round('more', 'More for this album', (e) => A.albumActs(this, a.id, e.currentTarget)), this.view !== 'albums' && !foot && round('minus', 'Smaller (−)', () => this.zoom(-1), { disabled: this.level === 0 }), this.view !== 'albums' && !foot && round('plus', 'Larger (+)', () => this.zoom(1), { disabled: this.level === P.LEVELS.length - 1 }), !a && round('more', 'More', (e) => this.more(e.currentTarget)), thin && !foot && !ro && round('add', 'Add', (e) => this.adding(e.currentTarget), { class: 'round alp-new' })];
      this.head.replaceChildren(title, this.search, h('div', { class: 'actions' }, acts.filter(Boolean)));
      if (focus === this.input) this.input.focus({ preventScroll: true });
    }
    this.low_();
    if (had) [...this.head.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === had)?.focus({ preventScroll: true });
  }
  /** The bottom of a phone, where a thumb is: where to go, or what to do with what is chosen. */
  low_() {
    const n = this.picked.size, ro = this.readonly, ids = () => this.order_(), one = (name, icon, act, more = {}) => h('button', { type: 'button', onclick: act, ...more }, mark(icon), h('span', {}, name)); this.bottom.hidden = !this.foot || !!this.choosing || (this.tight && !n); if (this.bottom.hidden) return;
    const go = (v, name = PLACES[v][0]) => one(name, PLACES[v][1], () => (this.view === v ? this.grid.scroll.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' }) : this.go(v)), { 'aria-current': (v === 'albums' && this.album ? v : this.view) === v ? 'page' : null });
    this.bottom.replaceChildren(...(n ? [!ro && one('Favorite', 'star', () => this.star(ids())), !ro && one('Album', 'add', (e) => this.albumMenu(e.currentTarget, ids())), !ro && one(this.view === 'hidden' ? 'Take out' : 'Archive', 'archive', () => this.archive(ids())), one('Save', 'save', () => this.download(ids())), !ro && one('Delete', 'bin', () => this.remove(ids()))]
      : [go('photos'), go('stars'), go('albums'), !ro && one('Add', 'add', (e) => this.adding(e.currentTarget), { 'aria-haspopup': 'menu' })]).filter(Boolean));
  }
  order_() { return (this.items || []).filter((i) => this.picked.has(i.id)).map((i) => i.id); }
  more(near) { const some = this.foot && this.view !== 'albums'; menu(near, [['Slide show…', () => P.show.open(this), { icon: 'play', off: !this.lib.list.length }], some && ['Larger pictures', () => this.zoom(1), { icon: 'plus', off: this.level === P.LEVELS.length - 1 }], some && ['Smaller pictures', () => this.zoom(-1), { icon: 'minus', off: this.level === 0 }], ['Choose all', () => this.pick(this.items.map((i) => i.id), true), { icon: 'check', keys: 'Ctrl+A', off: !this.items?.length }], this.copying && !this.readonly && ['Choose the extra copies', () => this.extras(), { icon: 'check' }], null, ['Not in an album', () => this.ask('not in an album'), { icon: 'album' }], ['Exact copies', () => this.ask('exact copies'), { icon: 'albums' }], null, ['Undo', () => this.undo(), { icon: 'undo', keys: 'Ctrl+Z', off: !this.book.undos.length }], ['Redo', () => this.redo(), { icon: 'redo', keys: 'Ctrl+Y', off: !this.book.redos.length }], null, !this.readonly && ['Folders in the timeline', () => this.folders(), { icon: 'folder' }], typeof Servers !== 'undefined' && Servers.entry('Back up my photos', 'photos'), !finger() && ['Keys', () => this.keys(), { icon: 'text' }]], { right: true }); }
  status() {
    if (this.over) return;
    const j = this.job, left = this.lib.left, bad = this.lib.failed.size, say = j ? j.said || `Bringing in ${Math.min(j.total, j.done + 1).toLocaleString('en')} of ${j.total.toLocaleString('en')}` : left > 2 ? `Reading ${count(left, 'picture')}` : bad ? `${count(bad, 'picture')} can’t be fetched right now` : '';
    if (say === this.saidLow) return; this.saidLow = say;
    this.low.classList.toggle('on', !!say);
    this.low.replaceChildren(say && h('span', {}, say), j && !j.stopped ? button('Stop', () => j.stop(), 'quiet alp-small') : '', !j && bad ? button('Try again', () => { this.lib.failed.clear(); this.lib.refresh(); }, 'quiet alp-small') : '');
  }
  keys() { const rows = [['Arrow keys', 'Go to another picture'], ['Enter', 'Open it'], ['Space', 'Choose it, or play in the large view'], ['Shift and arrows', 'Choose several'], ['Alt and up or down', 'Next month or year'], ['+ and −', 'Larger and smaller'], ['/', 'Search'], ['F', 'Favorite'], ['L', 'Put into an album'], ['A', 'Archive'], ['I', 'Details'], ['E', 'Edit'], ['R', 'Turn right, and left with Shift'], ['Delete', 'Delete'], ['Ctrl+Z, Ctrl+Y', 'Undo and redo'], ['Escape', 'Back']], box = dialog('Keys', h('dl', { class: 'alp-keys' }, rows.flatMap(([a, b]) => [h('dt', {}, h('kbd', {}, a)), h('dd', {}, b)])), [button('Done', () => box.close(), 'solid')]); }
  /** Folders with things that aren't photos, such as icons or scans, can stay out of the timeline. */
  folders() {
    const n = new Map(); for (const f of this.drive.list()) for (const d of f.dirs) n.set(d, (n.get(d) || 0) + 1);
    for (const d of this.book.doc.out) if (!n.has(d)) n.set(d, 0);
    const list = [...n].map(([id, k]) => ({ id, k, name: this.drive.folderName(id) })).filter((x) => x.name).sort((a, b) => F.order(a.name.toLowerCase(), b.name.toLowerCase())), out = new Set(this.book.doc.out);
    const box = dialog('Folders in the timeline', h('div', {}, h('p', {}, 'Pictures in folders that aren’t ticked don’t show up in Photos. They stay in Drive.'), h('div', { class: 'alp-folders' }, list.length ? list.map((x) => { const c = h('input', { type: 'checkbox' }); c.checked = !out.has(x.id); c.addEventListener('change', () => (c.checked ? out.delete(x.id) : out.add(x.id))); return h('label', {}, c, h('span', { class: 'alp-grow' }, x.name), h('small', {}, x.k.toLocaleString('en'))); }) : h('p', {}, 'No picture is in a folder.'))), [button('Cancel', () => box.close()), button('Use these', () => { box.close(); this.change({ out: [...out] }, 'the folders'); }, 'solid')]);
  }

  // ---- choosing ---------------------------------------------------------------------------------------------------------------------------------

  /** Null chooses none. */
  pick(ids, on = true, quiet = false) { if (ids === null) this.picked.clear(); else for (const id of ids) if (on) this.picked.add(id); else this.picked.delete(id); if (quiet) return; this.grid.marks(); this.top(); }
  choose() { this.choosing = this.album.id; this.view = 'photos'; this.picked.clear(); this.fresh(true); this.grid.scroll.focus({ preventScroll: true }); }
  chosen(yes) { const id = this.choosing, ids = this.order_(); this.choosing = null; if (yes && ids.length) this.into(id, ids, true); this.go(`album:${id}`); }
  into(album, ids, quiet) {
    if (album === 'new') { A.name(this, ids); return; }
    const a = this.book.album(album); if (!a) return; const n = ids.filter((id) => !a.pics.has(id)).length;
    if (!n) { toast(`${ids.length === 1 ? 'It is' : 'They are'} in ${a.name || 'the album'} already`); return; }
    this.change({ albums: [F.joined(a, ids)] }, 'the album', quiet ? '' : `${count(n, 'picture')} added to ${a.name || 'the album'}`); if (!this.choosing) this.pick(null);
  }
  albumMenu(near, ids) { A.pickMenu(this, near, ids); }

  // ---- doing something --------------------------------------------------------------------------------------------------------------------------------

  /** What somebody says about pictures, with a way back. */
  change(to, what, said, how) { if (!this.book.change(to, { what })) return; if (how) { this.fresh(false, how); } if (said) toast(said, 'Undo', () => this.undo()); }
  async undo() { try { const s = await this.book.undo(); toast(s ? `Undone: ${s.what}` : 'There is nothing to undo', s && 'Redo', () => this.redo()); } catch (e) { toast(`It couldn’t be undone. ${e.message}`); } }
  async redo() { try { const s = await this.book.redo(); toast(s ? `Done again: ${s.what}` : 'There is nothing to do again'); } catch (e) { toast(`It couldn’t be done again. ${e.message}`); } }
  star(ids) { const on = ids.some((id) => !this.book.pic(id).star); this.change({ pics: ids.map((id) => F.pic({ ...this.book.pic(id), star: on })) }, on ? 'the favorite' : 'taking the star away', this.viewer ? '' : on ? `${count(ids.length, 'picture')} added to the favorites` : 'Not a favorite any more'); }
  archive(ids) { const on = ids.some((id) => !this.book.pic(id).hide); this.pick(null); this.change({ pics: ids.map((id) => F.pic({ ...this.book.pic(id), hide: on })) }, on ? 'archiving' : 'taking it out of the archive', on ? `${count(ids.length, 'picture')} archived. Still in Drive and in your albums` : `${count(ids.length, 'picture')} back in the timeline`); }
  /** Deletes the files themselves, and says so. */
  async remove(ids) {
    const n = ids.length, inside = [...this.book.doc.albums.values()].filter((a) => ids.some((id) => a.pics.has(id))).length;
    try { this.pick(null); const done = this.drive.remove(ids); this.lib.refresh(); this.book.change({}, { what: 'deleting', act: { undo: async () => { await this.drive.bringBack(ids); this.lib.refresh(); }, redo: async () => { await this.drive.remove(ids); this.lib.refresh(); } } }); toast(`${count(n, 'file')} deleted from Drive${inside && this.album ? ', and so from all albums' : ''}`, 'Undo', () => this.undo()); await done; } catch (e) { toast(`It couldn’t be deleted. ${e.message}`); this.lib.refresh(); }
  }
  /** How long the picture from before can be had. */
  staysFor() { const d = this.drive.keeps; return d ? `Drive keeps older versions for ${d === 365 ? 'a year' : `${d} days`}. You can change that in Drive, under Storage.` : 'Drive keeps older versions for ever.'; }
  /** Writes another content into the same file, and what was in it can come back. */
  async replace(it, { blob, name }, old, what, said) {
    const { drive, lib, book } = this, before = { is: it.is, name: it.name, was: book.pic(it.id).was };
    const put = async (b, n) => { const s = await P.looking.study(b, n); const done = drive.save(it.id, b, n); lib.refresh(); const now = lib.items.get(it.id); if (now) lib.met(now, s, now.is); await done; };
    const back = async () => { const s = await P.looking.study(old, before.name); let done; try { done = drive.back(it.id, before.is || '-'); } catch { done = drive.save(it.id, old, before.name); } lib.refresh(); const now = lib.items.get(it.id); if (now) lib.met(now, s, now.is); await done; };
    await put(blob, name);
    book.change({ pics: [F.pic({ ...book.pic(it.id), was: before.was || before.is || undefined })] }, { what, act: { undo: back, redo: () => put(blob, name) } });
    if (said) toast(said, 'Undo', () => this.undo());
  }
  async addCopy(it, { blob, name }) {
    const a = this.drive.adder(), dirs = it.dirs.map((d) => this.drive.folderName(d).split(' / ').at(-1)), end = name.lastIndexOf('.'), made = a.add(dirs, `${name.slice(0, end)} edited${name.slice(end)}`, blob), s = await P.looking.study(blob, made.name);
    this.lib.met({ id: made.id, name: made.name, time: Date.now(), is: '' }, s, ''); a.done?.(); this.lib.refresh();
    const p = this.book.pic(it.id), albums = [...this.book.doc.albums.values()].filter((x) => x.pics.has(it.id)).map((x) => F.joined(x, [made.id]));
    this.book.change({ pics: [F.pic({ id: made.id, note: p.note, when: p.when || (it.how === P.HOW.file ? D.toText(it.t) : undefined), place: p.place })], albums }, { what: 'the copy', act: { undo: () => this.drive.remove([made.id]), redo: () => this.drive.bringBack([made.id]) } });
    await made.done; toast(`Saved as ${made.name}`, 'Undo', () => this.undo());
  }
  async original(id) {
    const it = this.lib.items.get(id), p = this.book.pic(id); if (!p.was) return;
    try { const old = await this.drive.get(id), { is, name } = it; const go = async () => { await this.drive.back(id, p.was); this.lib.refresh(); }; await go(); this.book.change({ pics: [F.pic({ ...p, was: undefined })] }, { what: 'going back to the original', act: { undo: async () => { try { await this.drive.back(id, is || '-'); } catch { await this.drive.save(id, old, name); } this.lib.refresh(); }, redo: go } }); toast('This is the original again', 'Undo', () => this.undo()); } catch (e) { toast(`That didn’t work. ${e.message}`); }
  }
  /** Quarters to the right. A JPEG only gets another note about how it stands, so nothing gets worse. */
  async turn(ids, n) {
    if (this.turning) return; this.turning = true; let bad = 0;
    try { for (const id of ids) { const it = this.lib.items.get(id); if (!it || it.video || !/^(?:jpe?g|jpe|jfif|png|webp)$/.test(ending(it.name))) { bad++; continue; } const blob = await this.drive.get(id), r = await P.reader.read(blob); if (r.moves) { bad++; continue; } const e = { ...P.editing.PLAIN, turn: n }, b = await P.writer.turned(blob, P.editing.exifTurn(r.turn, e)); await this.replace(it, b ? { blob: b, name: it.name } : await P.bake(blob, it.name, e), blob, 'turning'); } } catch (e) { toast(`It couldn’t be turned. ${e.message}`); } finally { this.turning = false; }
    if (bad) toast(ids.length === bad ? 'This kind of file can’t be turned here' : `${count(bad, 'file')} can’t be turned here`);
  }
  async download(ids, name = 'Pictures') {
    const list = ids.map((id) => this.lib.items.get(id)).filter(Boolean);
    try { if (list.length === 1) { P.ui.give(await this.drive.get(list[0].id), list[0].name); return; } toast(`Getting ${count(list.length, 'file')}`); await this.pack(await Promise.all(list.map(async (it) => ({ name: it.name, data: await this.drive.get(it.id), modified: new Date(it.t * 1000) }))), name); } catch (e) { toast(`It couldn’t be downloaded. ${e.message}`); }
  }
  async pack(files, name) { const had = new Set(); for (const f of files) { const dot = f.name.lastIndexOf('.'); let n = f.name; for (let i = 2; had.has(n); i++) n = `${f.name.slice(0, dot)} (${i})${f.name.slice(dot)}`; had.add(n); f.name = n; } P.ui.give(await Zip.zip(files), `${name || 'Pictures'}.zip`); }
  /** A copy for somebody else that has only the picture in it. */
  bareCopy(ids) {
    const list = ids.map((id) => this.lib.items.get(id)).filter(Boolean), c = h('input', { type: 'checkbox' }), says = h('p', { class: 'alp-says', role: 'alert' }), dates = list.some((i) => P.writer.canDate(i.name));
    const ok = button('Save the copy', async () => {
      ok.disabled = true; says.textContent = ''; const out = [], bad = [];
      for (const it of list) try { const blob = await this.drive.get(it.id), b = await P.writer.bare(blob, c.checked && P.writer.canDate(it.name) && it.how !== P.HOW.file ? { date: it.t, zone: it.pic.when ? null : it.fact?.zone } : undefined), r = await P.reader.read(b); if (r.place || r.camera || r.lens || (!c.checked && r.date)) throw new Error('Something was still in it.'); out.push({ name: it.name, data: b, ...(!c.checked && { modified: new Date(2000, 0, 1) }) }); } catch (e) { bad.push(`${it.name}. ${e.message}`); }
      if (out.length === 1) P.ui.give(out[0].data, out[0].name); else if (out.length) await this.pack(out, 'Pictures');
      if (bad.length) { ok.disabled = false; says.textContent = `${out.length ? 'The others are saved, but not these' : 'It wasn’t saved'}: ${bad.slice(0, 4).join(' ')}${bad.length > 4 ? ` And ${bad.length - 4} more.` : ''}`; } else { box.close(); toast(out.length === 1 ? 'The copy is saved' : 'The copies are saved'); }
    }, 'solid'), box = dialog('Save a copy without details', h('div', {}, h('p', {}, `The copy has only the picture in it. The place, the camera, captions and everything else that ${list.length === 1 ? 'the file says about itself' : 'the files say about themselves'} is taken out. The picture itself stays exactly the same.`), dates && h('label', { class: 'alp-tickbox' }, c, 'Leave the date in'), h('p', { class: 'alp-dim' }, 'The name of the file stays, and it can have a date in it. What can be seen in the picture can still tell where it was taken.'), says), [button('Cancel', () => box.close()), ok]);
  }

  // ---- menus and keys ------------------------------------------------------------------------------------------------------------------------------------------

  open(id) { if (this.viewer) return; const list = this.items; this.viewer = new P.Viewer(this, list, id); this.viewer.open(this.grid.boxOf(id)); }
  /** A slide show of what is shown here, with the settings from last time. In the order of a timeline it begins where that is. */
  play({ what = P.show.here(this), first = null, blob = null, set = null } = {}) {
    if (this.show || this.viewer?.editor) return;
    if (!P.show.inside(this, what).length) { toast('There is nothing to show here'); return; }
    if (!first && (set || this.book.doc.show).order && (set || this.book.doc.show).order !== 'mixed' && this.view !== 'albums' && this.grid.scroll.scrollTop > 100) first = this.grid.first();
    this.show = new P.show.Show(this, what, { first, blob, set }); this.show.open();
  }
  showEnded(id) { this.show = null; this.ended = performance.now(); const it = this.lib.items.get(id); if (this.viewer) this.viewer.goTo(id); else if (it && this.view !== 'albums') { this.grid.cursor = id; this.grid.see(id, true); this.grid.marks(); } this.refocus(); }
  refocus() { (this.viewer?.el || (this.view === 'albums' ? this.body.querySelector('button') : this.grid.scroll))?.focus({ preventScroll: true }); }
  menuFor(id, near, single = false) { this.actsFor(!single && this.picked.has(id) ? this.order_() : [id], near, single); }
  actsFor(ids, near, single) {
    const list = ids.map((id) => this.lib.items.get(id)).filter(Boolean), one = list.length === 1 ? list[0] : null, ro = this.readonly, a = this.album, on = near instanceof Element; if (!list.length) return;
    const stars = list.every((i) => i.star), hid = list.every((i) => i.hide), still_ = list.some((i) => !i.video);
    menu(near, [one && !single && ['Open', () => this.open(one.id), { icon: 'photos', keys: 'Enter' }], single && ['Play as a slide show', () => this.viewer.play(), { icon: 'play', keys: 'Space' }], single && ['Slide show…', () => P.show.open(this), { icon: 'tune' }], !single && list.length > 1 && ['Play as a slide show', () => this.play({ what: { kind: 'ids', ids } }), { icon: 'play' }], !single && list.length > 1 && ['Slide show…', () => P.show.open(this, { what: { kind: 'ids', ids } }), { icon: 'tune' }], null,
      !ro && ['Put into an album', () => this.albumMenu(on ? near : { x: near.x, y: near.y }, ids), { icon: 'add', keys: 'L' }], !ro && a && ['Take out of this album', () => { this.pick(null); this.change({ albums: [F.without(a, ids)] }, 'taking them out', `Taken out of ${a.name || 'the album'}. Still in Photos`); }, { icon: 'minus' }], finger() && this.order && list.length < this.items.length && ['Move to the front', () => { this.pick(null); this.order(ids, this.items.find((i) => !ids.includes(i.id)).id); }, { icon: 'undo' }], finger() && this.order && list.length < this.items.length && ['Move to the end', () => { this.pick(null); this.order(ids, null); }, { icon: 'redo' }], !ro && a && one && ['Use as the cover', () => this.change({ albums: [F.changed(a, { cover: one.id })] }, 'the cover', 'This is the cover now'), { icon: 'album' }], null,
      !ro && !single && [stars ? 'Not a favorite any more' : 'Favorite', () => this.star(ids), { icon: 'star', keys: 'F' }], !ro && [hid ? 'Take out of the archive' : 'Archive', () => this.archive(ids), { icon: 'archive', keys: 'A' }], !ro && ['Change the date', () => P.dateDialog(this, ids), { icon: 'date' }], !ro && still_ && ['Turn right', () => this.turn(ids, 1), { icon: 'turn', keys: 'R' }], null,
      ['Download', () => this.download(ids), { icon: 'save' }], ['Save a copy without details', () => this.bareCopy(ids), { icon: 'share' }], null, !ro && ['Delete', () => this.remove(ids), { icon: 'bin', keys: 'Del', danger: true }]], { right: on });
  }
  key(e) {
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); if (this.viewer?.editor) return;
    if (ctrl && k === 'z' && e.target.tagName !== 'TEXTAREA' && e.target !== this.input) { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
    if (ctrl && k === 'y' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); this.redo(); return; }
    if (this.viewer || /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (ctrl && k === 'a' && this.view !== 'albums') { e.preventDefault(); this.pick(this.items.map((i) => i.id), true); return; }
    if (ctrl || e.altKey) return;
    const ids = this.picked.size ? this.order_() : this.grid.keys && this.grid.cursor && this.view !== 'albums' ? [this.grid.cursor] : [], ro = this.readonly || !ids.length;
    const act = { '/': () => { if (!this.search.isConnected) this.pick(null); this.input.focus(); }, '+': () => this.zoom(1), '=': () => this.zoom(1), '-': () => this.zoom(-1), Escape: () => (this.picked.size ? this.pick(null) : this.choosing ? this.chosen(false) : this.view === 'find' ? this.find((this.input.value = '')) : this.album ? this.go('albums') : null), Delete: () => ro || this.remove(ids), f: () => ro || this.star(ids), a: () => ro || this.archive(ids), r: () => ro || this.turn(ids, 1), R: () => ro || this.turn(ids, 3), l: () => ro || this.albumMenu(this.head.querySelector('[aria-label^="Put into"]') || this.near(ids[0]), ids), '?': () => this.keys() }[e.key];
    if (act) { e.preventDefault(); act(); }
  }
  near(id) { const r = this.grid.boxOf(id); return r ? { x: r.left + 10, y: r.top + 10 } : { x: 100, y: 100 }; }

  /** What the back button of a phone goes back from. Says if there was anything. */
  back() {
    if (this.show || performance.now() - (this.ended || -1e4) < 500) { this.show?.close(); return true; } // leaving the whole screen may have ended it already
    if (this.viewer) { const v = this.viewer; if (v.editor) v.editor.leave(); else if (v.info) v.toggleInfo(); else v.close(); return true; }
    if (this.picked.size) this.pick(null); else if (this.choosing) this.chosen(false); else if (this.view === 'find') this.find((this.input.value = '')); else if (this.album) this.go('albums'); else if (this.view !== 'photos') this.go('photos'); else return false;
    return true;
  }

  // ---- bringing in ------------------------------------------------------------------------------------------------------------------------------------------------

  drops() {
    let deep = 0; const files = (e) => e.dataTransfer?.types.includes('Files'), off = () => { deep = 0; this.root.classList.remove('over'); };
    this.root.addEventListener('dragenter', (e) => { if (!files(e)) return; e.preventDefault(); e.stopPropagation(); deep++; if (!this.readonly) this.root.classList.add('over'); });
    this.root.addEventListener('dragover', (e) => { if (files(e)) { e.preventDefault(); e.stopPropagation(); } }); this.root.addEventListener('dragleave', (e) => { if (files(e)) { e.stopPropagation(); if (--deep <= 0) off(); } });
    this.root.addEventListener('drop', async (e) => { if (!files(e)) return; e.preventDefault(); e.stopPropagation(); off(); if (!this.readonly) this.bring(await P.bring.dropped(e.dataTransfer)); });
  }
  async bring(list) {
    if (!list.length || this.readonly) return; if (this.job) { toast('Wait until the others are in'); return; }
    const j = (this.job = new P.bring.Bring(this)); this.lib.paused++;
    try { const out = await j.run(list); this.job = null; this.lib.paused--; this.status(); this.lib.work(); this.fresh(); if (!this.over) P.bring.report(this, j); return out; } catch (e) { this.job = null; this.lib.paused--; this.status(); toast(`That didn’t work. ${e.message}`); }
  }

  // ---- the end ------------------------------------------------------------------------------------------------------------------------------------------------------

  get unsaved() { return this.book.unsaved || !!this.job || !!this.viewer?.editor?.dirty; }
  async close() {
    if (this.over) return;
    if (this.job) throw new Error('Pictures are still coming in. Wait until they are here, or press Stop.');
    if (this.viewer?.editor?.dirty) throw new Error('You are still editing a picture. Save it or leave it first.');
    await this.book.close();
    this.over = true; P.ui.closePopup(true); this.show?.close(); this.viewer?.close(true); this.grid.over(); this.sees.disconnect(); this.end.abort(); clearTimeout(this.typing);
    await this.lib.close(); this.root.remove();
  }
}

P.open = function open(element, file, options = {}) {
  let app = null, over = false; const early = [];
  const drive = options.drive || P.emptyDrive();
  const ready = (async () => {
    try { const bytes = await file.read(); if (over) return; app = new App(element, file, bytes, drive); for (const b of early.splice(0)) app.book.changed(b); await app.ready; } catch (e) { if (!over) element.replaceChildren(h('div', { class: 'alp alp-broken' }, h('div', { class: 'alp-empty' }, P.ui.mark('photos'), h('h2', {}, 'Photos can’t open this file'), h('p', {}, e.message)))); if (app) throw e; }
  })();
  return { ready, get app() { return app; }, changed: (bytes) => { if (app) app.book.changed(bytes); else early.push(bytes); }, look: () => app?.lib.look(), save: async () => { await app?.book.save(); app?.lib.flush().catch(() => {}); }, get unsaved() { return !!app?.unsaved; }, bytes: () => app?.book.bytes(), back: () => !!app?.back(), async close() { if (app) await app.close(); over = true; } };
};
/** Photos without a Drive has albums and nothing in them. */
P.emptyDrive = () => ({ readonly: true, keeps: 0, has: () => false, list: () => [], folderName: () => '', watch: () => () => {}, get: async () => { throw new Error('There is no Drive here.'); }, adder: () => ({ add() { throw new Error('There is no Drive here.'); } }), versions: () => [], own: { list: () => [], read: async () => new Blob([]), write: async () => {}, make: async () => '', remove() {} } });
P.App = App;
})();
