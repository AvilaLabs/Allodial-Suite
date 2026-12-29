// The address book on the screen: what is shown where, choosing, the keyboard, and what a program gives to Drive.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, S = C.finding, { mark, round, button, menu, dialog, toast, upper, still, touch, EASE } = C.ui, { count, alive } = C.given, P = C.panels;
const WIDE = 1060, THIN = 720, MAC = /Mac|iP(?:hone|ad)/.test(navigator.platform), CTRL = MAC ? '⌘' : 'Ctrl+', DAY = 864e5;

class App {
  constructor(element, file, bytes) {
    Object.assign(this, { file, view: { kind: 'all' }, q: '', cur: null, picked: new Set(), end: new AbortController(), arranged: null });
    this.book = new C.Book(file, bytes);
    this.list = new C.List({ click: (id, how) => this.click(id, how), menu: (id, at) => this.rowMenu(id, at) });
    this.nav = h('nav', { class: 'alc-nav', 'aria-label': 'What to show' });
    this.search = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search everybody', spellcheck: 'false', autocomplete: 'off', maxlength: '200' });
    this.clear = h('button', { type: 'button', class: 'alc-clear', 'aria-label': 'Clear the search', hidden: true, onclick: () => { this.find(''); this.search.focus(); } }, mark('close'));
    this.title = h('button', { type: 'button', class: 'alc-title', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [...this.places().map((x) => (x ? [x.text, x.act, { icon: x.icon, on: x.on, num: x.n }] : null)), !this.book.readonly && ['New label', () => this.newLabel(), { icon: 'add' }]]) });
    this.tools = h('div', { class: 'alc-tools' });
    this.middle = h('section', { class: 'alc-middle', 'aria-label': 'List' },
      h('div', { class: 'alc-find' }, h('label', { class: 'search' }, mark('search'), this.search, this.clear, h('kbd', { 'aria-hidden': 'true' }, '/')), !this.book.readonly && h('button', { type: 'button', class: 'round alc-new', 'aria-label': 'Add somebody', title: touch() ? 'Add somebody' : 'Add somebody (Alt+N)', onclick: () => this.add() }, mark('add'))),
      h('div', { class: 'alc-over' }, this.title, this.tools), this.list.el);
    this.bar = h('div', { class: 'alc-personbar' }); this.pane = h('div', { class: 'alc-pane' });
    this.right = h('section', { class: 'alc-right2', 'aria-label': 'Person' }, this.bar, this.pane);
    this.status = h('div', { class: 'alc-hidden', role: 'status' });
    this.root = h('div', { class: 'alc' }, this.nav, this.middle, this.right, this.status);
    element.replaceChildren(this.root);
    this.wire();
    this.width();
    this.refresh(); this.drawPane();
    this.book.on('changed', (ids, from) => this.changed(ids, from));
    this.book.on('says', (s) => toast(s));
    this.countSame();
    const came = this.book.doc.came;
    if (Array.isArray(came?.said) && came.said.length) { P.report(came.said.filter((s) => typeof s === 'string').slice(0, 30)); this.book.change({ came: undefined }, { undo: false }); }
  }
  wire() {
    const on = (t, n, f, o) => t.addEventListener(n, f, { signal: this.end.signal, ...o });
    this.watch = new ResizeObserver(() => this.width()); this.watch.observe(this.root);
    on(this.search, 'input', () => this.findSoon());
    on(this.search, 'keydown', (e) => {
      if (e.key.length > 1 && e.key !== 'Backspace' && e.key !== 'Delete') this.asks?.();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); this.move(e.key === 'ArrowDown' ? 1 : -1); } else if (e.key === 'Enter') { e.preventDefault(); if (!this.cur || !this.list.at.has(this.cur)) this.move(0); this.enter(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (this.q) this.find(''); else this.list.box.focus(); }
    });
    on(document, 'keydown', (e) => this.key(e));
    on(this.root, 'dragover', (e) => { if (e.dataTransfer?.types.includes('Files') && !this.book.readonly) { e.preventDefault(); e.stopPropagation(); this.root.classList.add('over'); } });
    on(this.root, 'dragleave', (e) => { if (!this.root.contains(e.relatedTarget)) this.root.classList.remove('over'); });
    on(this.root, 'drop', (e) => { this.root.classList.remove('over'); const f = e.dataTransfer?.files[0]; if (!f || this.book.readonly) return; e.preventDefault(); e.stopPropagation(); if (/^image\//.test(f.type) && this.form) P.crop(f, (pic) => this.form.write({ pics: [pic, ...this.form.p.pics.slice(1)] })); else this.bring(f); });
  }
  width() { const w = this.root.clientWidth || innerWidth, was = this.size; this.size = w >= WIDE ? 'wide' : w >= THIN ? 'mid' : 'thin'; if (was === this.size) return; this.root.classList.remove('wide', 'mid', 'thin'); this.root.classList.add(this.size); this.side(this.at || 'list', true); if (was) { this.drawBar(); this.drawTop(); this.drawNav(); } }

  // ---- what is shown ------------------------------------------------------------------------------------------------------------

  get sort() { return this.book.doc.sort === 'last' ? 'last' : 'first'; }
  /** Everybody who isn't deleted, in order. */
  everybody() { const d = this.book.doc; if (this.arranged?.people !== d.people || this.arranged.by !== this.sort) this.arranged = { people: d.people, by: this.sort, rows: S.usual().arrange(alive(d), this.sort) }; return this.arranged.rows; }
  left(p) { const n = Math.max(0, Math.ceil((p.gone + C.KEPT * DAY - Date.now()) / DAY)); return n > 1 ? `${n} more days` : 'one more day'; }
  sub(p) { const w = p.work[0]?.value; return w && !F.isCompany(p) ? [w.title, w.company].filter(Boolean).join(', ') : ''; }
  rows() {
    const { kind, label } = this.view, star = (p) => p.star && kind !== 'star' && mark('starred');
    if (kind === 'birthdays') {
      const out = [], had = new Map(), now = new Date(); let head = '';
      for (const u of C.given.upcoming(alive(this.book.doc))) {
        const date = new Date(u.on), again = u.days > 300 && date.getUTCMonth() === now.getMonth(), month = new Intl.DateTimeFormat(C.ui.locale(), { month: 'long', ...(again && { year: 'numeric' }), timeZone: 'UTC' }).format(date);
        const name = u.days === 0 ? 'Today' : u.days === 1 ? 'Tomorrow' : u.days < 7 ? 'In the next days' : month, n = had.get(u.p.id) || 0; had.set(u.p.id, n + 1);
        if (name !== head) out.push({ head: (head = name) });
        const day = new Intl.DateTimeFormat(C.ui.locale(), { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date), born = S.fold(u.label) === 'birthday';
        out.push({ id: u.p.id + (n ? `+${n}` : ''), p: u.p, name: F.nameOf(u.p), sub: [day, born ? (u.turns ? `turns ${u.turns}` : '') : upper(u.label || 'Date') + (u.turns ? `, ${count(u.turns, 'year')}` : '')].filter(Boolean).join(', ') });
      }
      return { rows: out, title: 'Birthdays', empty: 'No birthdays yet. Add one to somebody and you see here when it comes round.' };
    }
    if (kind === 'same') { const g = this.groups ||= C.same.find(this.book.doc); return { rows: g.map((x) => ({ id: x.people[0].id, p: x.people[0], p2: x.people[1], name: F.nameOf(x.people[0]) || 'No name', sub: `${x.people.length > 2 ? `${x.people.length} people with ` : ''}${x.why}` })), title: 'Duplicates', empty: 'Nobody is in here twice, as far as one can tell.' }; }
    if (kind === 'gone') return { rows: [...this.book.doc.people.values()].filter((p) => p.gone).sort((a, b) => b.gone - a.gone || F.order(a.id, b.id)).map((p) => ({ id: p.id, p, name: F.nameOf(p), sub: p.into && this.book.get(p.into) ? `Joined with ${F.nameOf(this.book.get(p.into))}` : `Kept for ${this.left(p)}` })), title: 'Deleted', empty: `Nobody is deleted. Who you delete stays here for ${C.KEPT} days.` };
    let all = this.everybody();
    if (kind === 'star') all = all.filter((x) => x.p.star); else if (kind === 'label') all = all.filter((x) => x.p.labels.includes(label));
    const title = kind === 'star' ? 'Favorites' : kind === 'label' ? this.book.doc.labels.get(label)?.name || 'Label' : 'Everybody';
    const out = []; let head;
    for (const x of all) { if (x.letter !== head && all.length > 12) out.push({ head: x.letter }); head = x.letter; const { p } = x, app = this; out.push({ id: p.id, p, get name() { return F.nameOf(p); }, get sub() { return app.sub(p); }, get right() { return star(p); } }); }
    return { rows: out, title, letters: true, empty: kind === 'star' ? `No favorites yet. ${touch() ? 'Tap' : 'Click'} the star of somebody you often need.` : kind === 'label' ? 'Nobody has this label yet.' : null };
  }
  found() {
    // Only the rows in sight are asked for their words.
    const app = this, q = S.query(this.q), hits = S.search(this.everybody().map((x) => x.p), this.q);
    return { title: hits.length ? count(hits.length, 'person', 'people') : 'Nobody', words: q.words, empty: h('div', {}, h('p', {}, `Nobody has “${this.q.trim()}”.`), !this.book.readonly && button('Add somebody', () => this.add(this.q.trim()), 'quiet edge')), rows: hits.map((p) => ({ id: p.id, p, get name() { return F.nameOf(p); }, get said() { const why = hits.length < 2000 ? S.reason(p, q) : null; return why && !(why[0] === 'work' && F.isCompany(p)) && (why[0] === 'note' ? why[1] : C.person.line(...why).replace(/\n/g, ', ')); }, get sub() { return this.said || app.sub(p); }, get subMarked() { return !!this.said; }, get right() { return p.star && mark('starred'); } })) };
  }
  /** Draws the list again, with whoever is at the top still there. */
  refresh() {
    const b = this.list.box, top = b.scrollTop, i = this.list.rows.length ? this.list.find(top) : 0, near = this.list.rows.slice(i).find((r) => r.id)?.id, was = near && this.list.tops[this.list.at.get(near)] - top;
    const r = this.q.trim() ? this.found() : this.rows();
    for (const id of this.picked) if (!this.book.get(id) || (this.book.get(id).gone && this.view.kind !== 'gone')) this.picked.delete(id);
    this.list.set(r.rows, { letters: r.letters, words: r.words, empty: r.empty ?? this.welcome() });
    if (near && this.list.at.has(near)) { b.scrollTop = Math.max(0, this.list.tops[this.list.at.get(near)] - was); this.list.draw(); }
    this.titled = r.title; this.n = this.list.ids.length;
    this.list.mark(this.cur, this.picked);
    this.drawTop(); this.drawNav();
  }
  welcome() {
    if (this.book.readonly) return 'Nobody is in this book yet.';
    return h('div', {}, h('p', {}, 'Nobody is in this book yet.'), button('Add somebody', () => this.add(), 'solid'), button('Import a file', () => this.choose(), 'quiet edge'), h('small', {}, 'A vCard or CSV file from Google, Apple, Outlook or a phone.' + (touch() ? '' : ' You can also drop it here.')));
  }
  places() {
    const { kind, label } = this.view, d = this.book.doc, n = (f) => { let k = 0; for (const p of d.people.values()) if (f(p)) k++; return k ? k.toLocaleString('en') : ''; }, at = (k, icon, text, num) => ({ kind: k, icon, text, n: num, on: !this.q && kind === k, act: () => this.go({ kind: k }) });
    const per = new Map(); for (const p of d.people.values()) if (!p.gone) for (const l of p.labels) per.set(l, (per.get(l) || 0) + 1);
    const labels = [...d.labels.values()].sort((a, b) => S.usual().compare(a.name, b.name) || F.order(a.id, b.id));
    return [at('all', 'people', 'Everybody', n((p) => !p.gone)), at('star', 'star', 'Favorites', n((p) => p.star && !p.gone)), at('birthdays', 'cake', 'Birthdays', ''), at('same', 'same', 'Duplicates', this.groups?.length ? String(this.groups.length) : ''), at('gone', 'bin', 'Deleted', n((p) => p.gone)), null,
      ...labels.map((l) => ({ icon: 'label', text: l.name, n: per.get(l.id) ? per.get(l.id).toLocaleString('en') : '', on: !this.q && kind === 'label' && label === l.id, act: () => this.go({ kind: 'label', label: l.id }), label: l }))];
  }
  drawNav() {
    if (this.size !== 'wide') return;
    const now = [this.book.doc, this.view, !this.q, this.groups]; if (this.navs?.every((x, i) => x === now[i])) return; this.navs = now; // a search changes nothing in it
    const ro = this.book.readonly, focus = this.nav.contains(document.activeElement) ? document.activeElement.dataset.place : null, top = this.nav.querySelector('.alc-places')?.scrollTop || 0;
    this.nav.replaceChildren(...[!ro && button('Add somebody', () => this.add(), 'solid alc-add1', 'add'), h('div', { class: 'alc-places' }, this.places().map((x) => (x ? h('div', { class: 'alc-place' }, h('button', { type: 'button', 'data-place': x.label?.id || x.kind, 'aria-current': x.on ? 'page' : null, onclick: x.act }, mark(x.icon), h('span', { class: 'alc-grow', dir: 'auto' }, x.text), h('small', {}, x.n)), x.label && !ro && h('button', { type: 'button', class: 'alc-dots', 'aria-label': `Change the label ${x.text}`, 'aria-haspopup': 'menu', onclick: (e) => this.labelMenu(e.currentTarget, x.label) }, mark('more'))) : h('h2', {}, 'Labels'))), !ro && h('div', { class: 'alc-place' }, h('button', { type: 'button', class: 'alc-soft', onclick: () => this.newLabel() }, mark('add'), h('span', {}, 'New label')))), !ro && button('Import a file', () => this.choose(), 'quiet', 'into')].filter(Boolean));
    this.nav.querySelector('.alc-places').scrollTop = top;
    if (focus) this.nav.querySelector(`[data-place="${CSS.escape(focus)}"]`)?.focus();
  }
  drawTop() {
    const ro = this.book.readonly, n = this.picked.size;
    this.title.replaceChildren(...[h('span', { dir: 'auto' }, n ? `${n.toLocaleString('en')} chosen` : this.titled), !n && !this.q.trim() && this.n > 0 && h('small', {}, this.n.toLocaleString('en')), !n && mark('down')].filter(Boolean));
    this.title.disabled = !!n || this.size === 'wide';
    const l = [...this.picked];
    if (n && this.view.kind === 'gone' && !this.q) this.tools.replaceChildren(button('Restore', () => this.restore(l)), round('close', 'Choose nobody', () => this.pickNone(), { keys: 'Esc' }));
    else if (n) this.tools.replaceChildren(...[!ro && round('star', 'Favorite', () => this.star(l)), !ro && round('label', 'Labels', (e) => menu(e.currentTarget, this.labelEntries(l.map((id) => this.book.get(id)), null)), { menu: true }), round('mail', 'Write to all of them', () => this.write(l)), round('more', 'More', (e) => menu(e.currentTarget, this.manyMenu(l), { right: true }), { menu: true }), round('close', 'Choose nobody', () => this.pickNone(), { keys: 'Esc' })].filter(Boolean));
    else this.tools.replaceChildren(round('more', 'More', (e) => menu(e.currentTarget, this.mainMenu(), { right: true }), { menu: true }));
    this.clear.hidden = !this.q; this.search.closest('label').classList.toggle('full', !!this.q);
  }
  mainMenu() {
    const ro = this.book.readonly, b = this.book, shown = () => this.list.ids.map((id) => b.get(id)), some = this.list.ids.length > 0 && this.view.kind !== 'same';
    return [!ro && ['Import a file', () => this.choose(), { icon: 'into' }], some && ['Export', () => this.export(shown(), this.titled), { icon: 'out' }], some && ['Print', () => this.print(), { icon: 'print', keys: `${CTRL}P` }], some && ['Choose all of them', () => this.pickAll(), { icon: 'check', keys: `${CTRL}A` }], !ro && this.view.kind === 'gone' && some && ['Delete all of them for good', () => this.erase([...this.list.ids]), { icon: 'bin', danger: true }], null, ...(!ro && !this.q && this.view.kind === 'label' && this.size !== 'wide' ? this.labelLines(b.doc.labels.get(this.view.label)) : []), null, 'In order of', ['First name', () => this.change({ sort: undefined }, { what: 'the order' }), { on: this.sort === 'first' }], ['Last name', () => this.change({ sort: 'last' }, { what: 'the order' }), { on: this.sort === 'last' }], null, !ro && ['Undo', () => this.undo(), { icon: 'undo', keys: `${CTRL}Z`, off: !b.undos.length }], !ro && ['Redo', () => this.redo(), { icon: 'redo', keys: MAC ? '⇧⌘Z' : 'Ctrl+Y', off: !b.redos.length }], typeof Servers !== 'undefined' && Servers.entry('Have it on my other computers', 'others') || false, !touch() && ['Keyboard', () => this.help(), { icon: 'own' }]].filter((x) => x !== false);
  }
  manyMenu(l) { const ro = this.book.readonly, all = l.map((id) => this.book.get(id)); return [!ro && l.length > 1 && l.length < 9 && ['Join them', () => this.beside({ people: all }), { icon: 'join' }], ['Export', () => this.export(all, 'Chosen people'), { icon: 'out' }], ['Print', () => P.print(this, all, 'Chosen people'), { icon: 'print' }], null, !ro && ['Delete', () => this.remove(l), { icon: 'bin', danger: true }]]; }
  rowMenu(id, at) { const p = this.book.get(id), ro = this.book.readonly; if (this.view.kind === 'same') return; if (p.gone) { menu(at, [!ro && ['Restore', () => this.restore([id])], !ro && ['Delete for good', () => this.erase([id]), { danger: true }]]); return; } menu(at, [['Open', () => this.open(id, true)], !ro && ['Edit', () => { this.open(id, true); this.edit(); }, { icon: 'edit' }], !ro && [p.star ? 'No favorite any more' : 'Favorite', () => this.star([id]), { icon: p.star ? 'starred' : 'star' }], ['QR code', () => P.qr(p), { icon: 'qr' }], ['Choose', () => this.click(id, { toggle: true }), { icon: 'check' }], null, !ro && ['Delete', () => this.remove([id]), { icon: 'bin', danger: true }]]); }

  // ---- the person ------------------------------------------------------------------------------------------------------------------

  drawBar() {
    const p = this.cur && this.book.get(this.cur), ro = this.book.readonly, back = this.size === 'thin' && round('back', 'Back to the list', () => this.back(), { keys: 'Esc' });
    if (this.form) this.bar.replaceChildren(...[!touch() && back, h('span', { class: 'alc-grow' }), button('Cancel', () => this.cancel()), h('button', { type: 'button', class: 'solid', title: touch() ? 'Done' : `Done (${CTRL}Enter)`, onclick: () => this.done() }, 'Done')].filter(Boolean));
    else if (this.group) this.bar.replaceChildren(...[back].filter(Boolean));
    else if (!p) this.bar.replaceChildren(...[back].filter(Boolean));
    else this.bar.replaceChildren(...[back, h('span', { class: 'alc-grow' }), !ro && !p.gone && round(p.star ? 'starred' : 'star', 'Favorite', () => this.star([p.id]), { on: !!p.star }), !ro && !p.gone && round('edit', 'Edit', () => this.edit(), { keys: 'F2' }), !p.gone && round('more', 'More', (e) => menu(e.currentTarget, [[touch() ? 'QR code' : 'QR code for a phone', () => P.qr(p), { icon: 'qr' }], ['Save as a vCard', () => this.export([p], F.nameOf(p), 'vcf'), { icon: 'out' }], ['Print', () => P.paper(this, [p], F.nameOf(p), 'cards'), { icon: 'print' }], null, ...(ro ? [] : ['Labels', ...this.labelEntries([p]), null, ['Delete', () => this.remove([p.id]), { icon: 'bin', danger: true, keys: 'Del' }]])], { right: true }), { menu: true })].filter(Boolean));
  }
  drawPane(fade) {
    const p = this.cur && this.book.get(this.cur), top = fade ? 0 : this.pane.scrollTop;
    this.drawBar();
    if (this.form) { if (this.form.el.parentNode !== this.pane) this.pane.replaceChildren(this.form.el); } else if (this.group) this.pane.replaceChildren(P.compare(this, this.group));
    else if (p) this.pane.replaceChildren(C.person.show(this, p));
    else this.pane.replaceChildren(h('p', { class: 'alc-nobody' }, this.book.doc.people.size ? 'Choose somebody from the list' : ''));
    this.pane.scrollTop = top;
    if (fade && !still() && this.size !== 'thin') this.pane.firstChild?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
  }
  /** On a phone the list and the person take turns. */
  side(to, now) {
    const was = this.at; this.at = to;
    const thin = this.size === 'thin';
    this.root.classList.toggle('at-person', to === 'person');
    this.middle.inert = thin && to === 'person'; this.right.inert = thin && to === 'list';
    if (!thin || now || was === to || still()) return;
    const x = to === 'person' ? 1 : -1, o = { duration: 220, easing: EASE };
    this.right.animate([{ transform: `translateX(${x > 0 ? 100 : 0}%)`, visibility: 'visible' }, { transform: `translateX(${x > 0 ? 0 : 100}%)`, visibility: 'visible' }], o);
    this.middle.animate([{ transform: `translateX(${x > 0 ? 0 : -24}%)`, visibility: 'visible' }, { transform: `translateX(${x > 0 ? -24 : 0}%)`, visibility: 'visible' }], o);
  }
  open(id, go) {
    if (this.form && this.form.id !== id) this.done();
    const other = this.cur !== id || this.group; this.cur = id;
    this.group = this.view.kind === 'same' && !this.q ? this.groups?.find((g) => g.people[0].id === id) || null : null;
    this.list.mark(id, this.picked); this.list.see(id);
    if (other) this.drawPane(true);
    if (go) this.side('person');
  }
  enter() { if (!this.cur || !this.book.get(this.cur)) return; this.side('person'); (this.pane.querySelector('h1') || this.pane.querySelector('button, input'))?.focus(); }
  back() { if (this.form) this.done(); this.side('list'); this.list.box.focus({ preventScroll: true }); }
  go(view, id) {
    if (this.form) this.done();
    this.view = view; this.group = null; this.picked.clear(); this.anchor = null; this.q = this.search.value = '';
    if (view.kind === 'same') this.groups = C.same.find(this.book.doc);
    this.list.rows = []; this.list.box.scrollTop = 0; this.refresh();
    if (id) { this.cur = null; this.open(id, true); this.list.see(id, true); return; }
    this.side('list');
    if (this.size !== 'thin' && this.list.ids.length && (view.kind === 'same' || !this.list.at.has(this.cur))) { this.cur = null; this.open(this.list.ids[0]); } else if (!this.list.at.has(this.cur)) { this.cur = null; this.list.mark(null, this.picked); this.drawPane(true); } else this.drawPane();
  }
  /** The letter shows first, and who is found after it. */
  findSoon() { if (this.asks) return; const now = (this.asks = () => { if (this.asks === now && !this.end.signal.aborted) this.find(this.search.value); }); requestAnimationFrame(() => setTimeout(now)); }
  find(q) { this.asks = null; this.q = q; if (this.search.value !== q) this.search.value = q; const { group } = this; this.group = null; this.list.rows = []; this.list.box.scrollTop = 0; this.refresh(); if (q.trim()) this.status.textContent = this.titled; if (group && !this.form) this.drawPane(); if (!q && this.cur) this.list.see(this.cur, true); }

  // ---- choosing ----------------------------------------------------------------------------------------------------------------------

  click(id, { toggle, range } = {}) {
    if (this.view.kind === 'same' && !this.q) { this.open(id, true); return; }
    if (range) { this.range(this.anchor || this.cur || id, id); return; }
    if (toggle) { if (this.picked.has(id)) this.picked.delete(id); else this.picked.add(id); this.anchor = id; this.pickDrawn(); return; }
    this.anchor = id;
    if (this.picked.size && (this.size === 'thin' || touch())) { this.click(id, { toggle: true }); return; } // as on every phone
    this.picked.clear(); this.pickDrawn(); this.open(id, true);
  }
  range(a, b) { const { ids } = this.list, [i, j] = [ids.indexOf(a), ids.indexOf(b)].sort((x, y) => x - y); if (i < 0) return; this.picked = new Set(ids.slice(i, j + 1)); this.pickDrawn(); }
  pickAll() { this.picked = new Set(this.list.ids); this.pickDrawn(); }
  pickNone() { this.picked.clear(); this.pickDrawn(); this.list.box.focus({ preventScroll: true }); }
  pickDrawn() { this.list.mark(this.cur, this.picked); this.drawTop(); if (this.picked.size) this.status.textContent = `${this.picked.size} chosen`; }
  move(by, extend) {
    const { ids } = this.list, last = ids.length - 1; if (last < 0) return;
    const i = ids.indexOf(this.cur), to = i < 0 ? (by === Infinity || (by < 0 && by > -Infinity) ? last : 0) : Math.max(0, Math.min(last, i + by));
    if (extend) this.anchor ||= this.cur; else this.anchor = ids[to];
    this.open(ids[to]);
    if (extend) this.range(this.anchor, ids[to]); else if (this.picked.size) { this.picked.clear(); this.pickDrawn(); }
  }

  // ---- changing ------------------------------------------------------------------------------------------------------------------------

  change(to, o) { return this.book.change(to, o); }
  /** Something in the book is different, by our own doing or from another computer. */
  changed(ids, from) {
    this.groups = this.view.kind === 'same' ? C.same.find(this.book.doc) : null;
    const draw = () => {
      this.slow = 0; if (this.end.signal.aborted) return;
      if (this.view.kind === 'label' && !this.book.doc.labels.has(this.view.label)) { this.go({ kind: 'all' }); return; }
      this.refresh();
      if (this.view.kind === 'same' && !this.q && !this.form) { const g = this.groups.find((x) => x.people[0].id === this.cur) || this.groups[0]; if (this.group && (!g || F.lineOf(g.people[0]) !== F.lineOf(this.group.people[0]) || g.people.length !== this.group.people.length)) { this.group = g || null; this.cur = g?.people[0].id || null; this.list.mark(this.cur, this.picked); this.drawPane(true); } }
    };
    if (this.book.doc.people.size > 1500 && this.form && !from) this.slow ||= setTimeout(draw, 250); else draw(); // a long list isn't put in order for every letter
    if (this.form) { this.form.refresh(); if (from && !this.book.get(this.form.id) && this.form.saved) this.drop(); } else if (this.cur && ids.includes(this.cur.split('+')[0]) && !this.group) { if (!this.book.get(this.cur)) this.cur = null; this.drawPane(); } else if (!this.cur) this.drawBar();
    this.countSame();
  }
  countSame() { clearTimeout(this.counting); this.counting = setTimeout(() => { if (this.end.signal.aborted || this.groups) return; this.groups = C.same.find(this.book.doc); this.drawNav(); }, this.book.doc.people.size > 1500 ? 1500 : 300); }
  undo() { const u = this.book.undo(); if (!u) return; this.shown(u); toast(`Undone: ${u.what}`, 'Redo', () => this.redo()); }
  redo() { const u = this.book.redo(); if (!u) return; this.shown(u); toast(`Done again: ${u.what}`, 'Undo', () => this.undo()); }
  shown({ ids }) { const id = ids.find((i) => this.book.get(i) && !this.book.get(i).gone && this.list.at.has(i)); if (id && ids.length < 20 && !this.form && !this.group) this.open(id); }
  said(text) { toast(text, 'Undo', () => this.undo()); }

  add(name = '') {
    if (this.book.readonly) return;
    if (this.form) this.done();
    const label = this.view.kind === 'label' && !this.q ? [this.view.label] : [], star = this.view.kind === 'star' && !this.q ? 1 : 0;
    this.before = this.cur; this.group = null;
    const parts = name && !/^[\d+\s()/.-]+$/.test(name) && !name.includes('@') ? { name: F.splitName(name) } : name.includes('@') ? { mail: [F.item('mail', '', name)] } : name ? { tel: [F.item('tel', 'mobile', name)] } : {};
    const p = F.person({ labels: label, star, ...parts });
    this.form = new C.person.Form(this, p, true); this.cur = p.id;
    if (name) this.form.write({});
    this.list.mark(null, this.picked); this.drawPane(true); this.side('person');
    this.form.names.get('first').addEventListener('blur', () => this.form?.split());
    this.form.names.get(name && parts.name ? 'last' : 'first').focus();
  }
  edit() { const p = this.cur && this.book.get(this.cur); if (!p || p.gone || this.book.readonly || this.form) return; this.book.settle(); this.form = new C.person.Form(this, p, false); this.drawPane(true); if (touch()) { this.pane.tabIndex = -1; this.pane.focus({ preventScroll: true }); return; } // the keyboard comes when somebody taps a field
    (this.form.names.get('first') || this.form.el.querySelector('input'))?.focus(); }
  /** The form goes. What was typed is in the book already. */
  done() {
    const f = this.form; if (!f) return;
    if (f.fresh) f.split();
    this.form = null; this.book.settle();
    const p = this.book.get(f.id);
    if (p && f.empty(p)) { this.change({ people: [F.with(p, { gone: Date.now() })] }, { what: 'the empty entry' }); }
    if (this.slow) { clearTimeout(this.slow); this.slow = 0; }
    this.refresh(); this.leave(f, !!p && !f.empty(p));
  }
  cancel() { const f = this.form; if (!f) return; this.form = null; this.book.revert(f.key); this.refresh(); this.leave(f, !!this.book.get(f.id)); }
  drop() { this.form = null; this.cur = null; this.drawPane(); }
  leave(f, there) {
    if (there) { this.cur = f.id; this.list.mark(f.id, this.picked); this.list.see(f.id, true); this.drawPane(); } else { this.cur = this.before && this.book.get(this.before) ? this.before : null; this.list.mark(this.cur, this.picked); this.drawPane(); if (this.size === 'thin') this.side('list'); }
    if (this.size === 'thin' && there) this.pane.querySelector('h1')?.focus({ preventScroll: true }); else this.list.box.focus({ preventScroll: true });
  }
  star(l) { const all = l.map((id) => this.book.get(id)), on = !all.every((p) => p.star); this.change({ people: all.map((p) => F.with(p, { star: on })) }, { what: 'the favorites' }); }
  next(l) { const { ids } = this.list, gone = new Set(l), i = ids.indexOf(this.cur); if (!gone.has(this.cur)) return this.cur; return ids.slice(i + 1).find((x) => !gone.has(x)) || ids.slice(0, Math.max(0, i)).findLast((x) => !gone.has(x)) || null; }
  remove(l) {
    if (this.book.readonly || !l.length) return;
    if (this.form) this.done();
    const next = this.next(l), at = Date.now(), name = l.length === 1 ? F.nameOf(this.book.get(l[0])) || 'This entry' : '';
    this.cur = next; this.picked.clear(); this.change({ people: l.map((id) => F.with(this.book.get(id), { gone: at })) }, { what: 'deleting' });
    this.drawPane(true); this.side('list'); this.said(name ? `${name} was deleted` : `${count(l.length, 'person', 'people')} were deleted`);
  }
  restore(l) { this.picked.clear(); const next = this.next(l); this.cur = next; this.change({ people: l.map((id) => F.with(this.book.get(id), { gone: undefined, into: undefined })) }, { what: 'restoring' }); this.drawPane(true); if (!next) this.side('list'); this.said(l.length === 1 ? `${F.nameOf(this.book.get(l[0])) || 'It'} is back` : `${l.length} people are back`); }
  erase(l) { const box = dialog(l.length === 1 ? 'Delete for good?' : `Delete ${l.length} people for good?`, h('p', {}, `This also takes them out of the other ${touch() ? 'devices' : 'computers'} that have this book. Older versions of the file in Drive still have them.`), [button('Keep', () => box.close()), button('Delete', () => { box.close(); this.picked.clear(); this.cur = this.next(l); this.change({ away: l }, { what: 'deleting for good' }); this.drawPane(true); if (!this.cur) this.side('list'); }, 'solid danger')]); }
  join(chosen, one) {
    const at = Date.now(), [first, ...others] = chosen, was = this.view.kind, group = this.group;
    this.picked.clear(); if (was !== 'same') { this.group = null; this.cur = first.id; }
    this.change({ people: [one, ...others.map((p) => F.with(p, { gone: at, into: first.id }))] }, { what: 'joining' });
    if (this.group === group && was === 'same') { this.group = this.groups[0] || null; this.cur = this.group?.people[0].id || null; this.list.mark(this.cur, this.picked); }
    this.drawPane(true); if (this.size === 'thin') this.side(was === 'same' ? 'list' : 'person'); this.said(`${F.nameOf(one)} is one person now`);
  }
  apart(people) {
    const pairs = [...this.book.doc.apart]; people.forEach((a, i) => people.slice(i + 1).forEach((b) => pairs.push([a.id, b.id])));
    this.change({ apart: pairs }, { what: 'keeping them apart' }); if (this.view.kind !== 'same') { this.group = null; this.cur = people[0].id; }
    this.drawPane(true); if (this.size === 'thin') this.side('list'); this.said('You aren’t asked about them again');
  }
  beside(group) { this.group = group; this.picked.clear(); this.pickDrawn(); this.drawPane(true); this.side('person'); }
  write(l) { const all = l.map((id) => this.book.get(id)).filter((p) => p.mail.length), to = all.map((p) => p.mail[0].value).filter((m) => C.person.LINK.mail(m)); if (!to.length) { toast('None of them has an email address'); return; } if (to.length < l.length) toast(`${count(l.length - to.length, 'person has', 'people have')} no email address`); h('a', { href: to.length > 1 ? `mailto:?bcc=${to.map(encodeURI).join(',')}` : `mailto:${encodeURI(to[0])}` }).click(); }
  qr(id) { P.qr(this.book.get(id)); }

  // ---- labels ---------------------------------------------------------------------------------------------------------------------------------

  /** Lines for a menu, with a tick for the labels that these people have. */
  labelEntries(people, put) {
    const set = put || null, all = [...this.book.doc.labels.values()].sort((a, b) => S.usual().compare(a.name, b.name)), ids = people.map((p) => p.id);
    const turn = (id, on) => { const now = (i) => this.book.get(i) || people.find((p) => p.id === i); if (set) { const p = now(ids[0]); set(on ? [...p.labels, id] : p.labels.filter((x) => x !== id)); } else this.change({ people: ids.map(now).map((p) => F.with(p, { labels: on ? [...p.labels, id] : p.labels.filter((x) => x !== id) })) }, { what: 'the labels' }); };
    return [...all.map((l) => { const n = people.filter((p) => p.labels.includes(l.id)).length, on = n === people.length ? true : n ? null : false; return [l.name, () => turn(l.id, on !== true), { check: on }]; }), ['New label', () => this.newLabel((id) => turn(id, true)), { icon: 'add' }]];
  }
  ask(title, value, go, act) { const i = h('input', { class: 'alc-in', value, 'aria-label': title, maxlength: '100', dir: 'auto' }), yes = () => { const v = F.line(i.value, F.LIMIT.label).trim(); if (!v) return; box.close(); act(v); }; i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); yes(); } }); const box = dialog(title, h('div', {}, i), [button('Cancel', () => box.close()), button(go, yes, 'solid')]); i.focus(); i.select(); }
  newLabel(then) { this.ask('New label', '', 'Make it', (name) => { const has = [...this.book.doc.labels.values()].find((l) => l.name.toLowerCase() === name.toLowerCase()), id = has?.id || F.itemId(); if (!has) this.change({ labels: new Map(this.book.doc.labels).set(id, { id, name }) }, { what: 'the new label' }); if (typeof then === 'function') then(id); else this.go({ kind: 'label', label: id }); }); }
  labelMenu(near, l) { menu(near, this.labelLines(l)); }
  labelLines(l) { return [['Rename', () => this.ask('Rename the label', l.name, 'Rename', (name) => this.change({ labels: new Map(this.book.doc.labels).set(l.id, { ...l, name }) }, { what: 'the label' })), { icon: 'edit' }], ['Delete the label', () => { const m = new Map(this.book.doc.labels); m.delete(l.id); this.change({ labels: m }, { what: 'deleting the label' }); this.said(`The label ${l.name} is gone. The people are still here`); }, { icon: 'bin', danger: true }]]; }

  // ---- in and out ---------------------------------------------------------------------------------------------------------------------------------

  choose() { const i = h('input', { type: 'file', accept: '.vcf,.vcard,.csv,.tsv,.txt,.alcontacts', hidden: true }); i.addEventListener('change', () => { if (i.files[0]) this.bring(i.files[0]); i.remove(); }); this.root.append(i); i.click(); }
  choosePicture(take) { const i = h('input', { type: 'file', accept: 'image/*', hidden: true }); i.addEventListener('change', () => { if (i.files[0]) P.crop(i.files[0], take); i.remove(); }); this.root.append(i); i.click(); }
  async bring(f) {
    if (this.form) this.done();
    let found; const end = /\.(\w+)$/.exec(f.name)?.[1].toLowerCase() || '';
    try {
      if (f.size > 200e6) throw new Error('It is too large.');
      const bytes = new Uint8Array(await f.arrayBuffer()), start = new TextDecoder().decode(bytes.subarray(0, 400)).replace(/\0/g, '');
      if (end === C.ending) { const b = F.read(bytes); found = { people: alive(b).map((person) => ({ person, labels: person.labels.map((l) => b.labels.get(l).name) })), problems: [], all: alive(b).length }; } else if (/^(?:vcf|vcard)$/.test(end) || /^\W*BEGIN:VCARD/i.test(start)) found = await C.vcard.read(bytes, { small: C.given.small }); else { const table = await P.askCsv(bytes, f.name); if (!table) return; found = C.csv.people(table); }
    } catch (e) { toast(`${f.name} can’t be read. ${e.message}`); return; }
    found.people = found.people.map((x) => (this.book.get(x.person.id) ? { ...x, person: F.person({ ...x.person, id: undefined }) } : x));
    const r = C.given.ready(this.book.doc, found), yes = /^(?:csv|tsv|txt)$/.test(end) && r.people.length ? { label: '' } : await P.askCards(r, f.name);
    if (!yes || !r.people.length) return;
    const labels = new Map(this.book.doc.labels); for (const l of r.labels) labels.set(l.id, l);
    let { people } = r;
    if (yes.label) { const l = [...labels.values()].find((x) => x.name === yes.label) || { id: F.itemId(), name: yes.label }; labels.set(l.id, l); people = people.map((p) => F.with(p, { labels: [...p.labels, l.id] })); }
    this.change({ people, labels }, { what: `importing ${f.name}` });
    this.go({ kind: 'all' }); if (r.said.length > 1) P.report(r.said); else this.said(r.said[0].replace(/\.$/, ''));
  }
  export(people, title, kind) {
    const book = { ...this.book.doc, people: new Map(people.map((p) => [p.id, F.with(p, { gone: undefined })])) }, name = this.view.kind === 'all' && !this.q && people.length > 1 ? this.file.name.replace(/\.alcontacts$/, '') : title;
    const save = (k) => { let blob; if (k === 'csv') { const { text, guarded, left } = C.csv.write(book); blob = new Blob(['\ufeff', text], { type: C.given.KIND.csv }); const s = [guarded && `${count(guarded, 'field')} got a ’ in front, because a spreadsheet could have run ${guarded === 1 ? 'it' : 'them'} as a formula`, left && 'Pictures and a few other things don’t fit into a table'].filter(Boolean); if (s.length) toast(s.join('. ')); } else blob = new Blob([C.vcard.write(book, { version: k === 'vcf4' ? 4 : 3 })], { type: C.given.KIND.vcf }); C.ui.give(blob, `${name}.${k === 'csv' ? 'csv' : 'vcf'}`); };
    if (kind) { save(kind); return; }
    const pick = (k, text, about) => h('button', { type: 'button', class: 'alc-choice', onclick: () => { box.close(); save(k); } }, h('b', {}, text), h('small', {}, about));
    const box = dialog(`Export ${count(people.length, 'person', 'people')}`, h('div', { class: 'alc-choices' }, pick('vcf', 'vCard', 'For phones, Google, Apple and Outlook, with pictures'), pick('vcf4', 'vCard 4.0', 'The newest kind, which fewer programs read'), pick('csv', 'Table', 'A CSV file for a spreadsheet')), [button('Cancel', () => box.close())]);
  }
  print() { const l = (this.picked.size ? [...this.picked] : this.list.ids).map((id) => this.book.get(id)); if (l.length) P.print(this, l, this.picked.size ? 'Chosen people' : this.q ? `“${this.q.trim()}”` : this.titled); }
  /** Something was pasted. It goes into the person who is open in the form, or into a new one. */
  paste(text) { if (!this.form) this.add(); const f = this.form; P.askText(text, f.p, (c) => { if (this.form !== f) return; f.write(c); for (const k of Object.keys(f.p.name)) if (k !== 'order') f.names0.add(k); f.drawNames(); f.drawRows(); f.drawNote(); f.drawMore(); f.drawFace(); }); }

  // ---- keys ------------------------------------------------------------------------------------------------------------------------------------------

  key(e) {
    const t = e.target, inside = this.root.contains(t), typing = t.closest?.('input, textarea, select'), mod = e.ctrlKey || e.metaKey, k = e.key;
    if (e.defaultPrevented || e.isComposing || (!inside && t !== document.body && !(t.tagName === 'DIALOG' && t.contains(this.root))) || document.querySelector('dialog.alc-box[open]')) return;
    const yes = () => { e.preventDefault(); e.stopPropagation(); };
    if (mod && !e.altKey && k.toLowerCase() === 'f') { yes(); this.search.focus(); this.search.select(); return; }
    if (mod && !e.altKey && k.toLowerCase() === 'p') { yes(); this.print(); return; }
    if (mod && !e.altKey && k.toLowerCase() === 's') { yes(); this.book.save(); return; }
    if (e.altKey && !mod && e.code === 'KeyN') { yes(); this.add(); return; }
    if (this.form) { if (k === 'Escape') { yes(); this.done(); } else if (mod && k === 'Enter') { yes(); this.done(); } return; }
    if (mod && !e.altKey && !typing && k.toLowerCase() === 'z') { yes(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && !e.altKey && !typing && k.toLowerCase() === 'y') { yes(); this.redo(); return; }
    if (k === 'F2') { yes(); this.edit(); return; }
    if (typing) return;
    if (k === 'Escape') { if (this.picked.size) { yes(); this.pickNone(); } else if (this.size === 'thin' && this.at === 'person') { yes(); this.back(); } else if (this.q) { yes(); this.find(''); } else if (this.right.contains(t)) { yes(); this.list.box.focus(); } return; }
    if (mod && k.toLowerCase() === 'a') { yes(); if (this.view.kind !== 'same') this.pickAll(); return; }
    const free = !t.closest?.('button, a, summary, [role=region]') && !this.pane.contains(t);
    if (!mod && !e.altKey && free) {
      const by = { ArrowDown: 1, ArrowUp: -1, PageDown: this.list.page, PageUp: -this.list.page, Home: -Infinity, End: Infinity }[k];
      if (by) { yes(); this.move(by, e.shiftKey && this.view.kind !== 'same'); return; }
      if (k === 'Enter') { yes(); this.enter(); return; }
      if (k === ' ') { yes(); if (this.cur && this.view.kind !== 'same') this.click(this.cur, { toggle: true }); return; }
    }
    if (k === 'Delete' && !mod && this.view.kind !== 'same') { yes(); const l = this.picked.size ? [...this.picked] : this.cur ? [this.cur] : []; if (this.view.kind === 'gone' && !this.q) { if (l.length) this.erase(l); } else this.remove(l); return; }
    if (k === '/' && !mod && !e.altKey) { yes(); this.search.focus(); this.search.select(); return; }
    if (k === '?' && !mod) { yes(); this.help(); return; }
    if (free && !mod && !e.altKey && k.length === 1 && k !== ' ') { yes(); this.search.focus(); this.find(this.q + k); } // typing on the list searches
  }
  /** For the back button of a phone. Says if there was something to go back from. */
  goBack() {
    const box = [...document.querySelectorAll('dialog.alc-box[open]')].at(-1);
    if (document.querySelector('.alc-popup')) C.ui.closePopup(true);
    else if (box) box.close();
    else if (this.form) this.done();
    else if (this.size === 'thin' && this.at === 'person') this.back();
    else if (this.picked.size) this.pickNone();
    else if (this.q) { this.find(''); this.list.box.focus({ preventScroll: true }); }
    else if (this.view.kind !== 'all') this.go({ kind: 'all' });
    else return false;
    return true;
  }
  help() { const row = (a, b) => h('div', {}, h('kbd', {}, a), h('span', {}, b)), box = dialog('Keyboard', h('div', { class: 'alc-keys' }, [['/', 'Search, or just type'], ['Alt+N', 'Add somebody'], ['↑ ↓', 'Go through the list'], ['Enter', 'Go to the person'], ['F2', 'Edit'], [`${CTRL}Enter`, 'Done with editing, and so does Esc'], ['Space', 'Choose'], ['Shift+↑ ↓', 'Choose several'], [`${CTRL}A`, 'Choose all of them'], ['Delete', 'Delete'], [`${CTRL}Z`, 'Undo'], [`${CTRL}P`, 'Print']].map((x) => row(...x))), [button('Close', () => box.close(), 'solid')]); }

  async close() {
    if (this.form) this.done();
    await this.book.close();
    this.end.abort(); clearTimeout(this.counting); clearTimeout(this.slow); this.watch.disconnect(); this.list.end(); C.ui.closePopup(true);
    document.querySelector('.alc-print')?.remove(); this.root.remove(); C.ui.forget();
  }
}

/** Opens a book in an element, as docs/PROGRAMS.md says. */
function open(element, file, options = {}) {
  let app = null, late = null, shut = false;
  const ready = (async () => { const bytes = await file.read(); if (shut) return; app = new App(element, file, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0)); program.app = app; if (late) app.book.changed(late); if (options.person && app.book.get(options.person)) app.open(options.person, true); else if (app.size !== 'thin' && app.list.ids.length) app.open(app.list.ids[0]); app.list.box.focus({ preventScroll: true }); })();
  ready.catch((e) => { element.replaceChildren(h('div', { class: 'alc alc-broken' }, h('p', {}, e.message))); });
  const program = {
    ready, app: null,
    back: () => !!app && !shut && app.goBack(),
    changed(bytes) { if (app) app.book.changed(bytes); else late = bytes; },
    async save() { await ready; await app?.book.save(); },
    get unsaved() { return !!app?.book.unsaved; },
    bytes: () => app?.book.bytes(),
    async close() { shut = true; await ready.catch(() => {}); if (app) await app.close(); else element.replaceChildren(); },
  };
  return program;
}
Object.assign(C, { open, App });
})();
