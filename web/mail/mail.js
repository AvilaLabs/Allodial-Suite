// Allodial Mail as somebody sees it: the places, the list, the conversation, and what one does with them.
//   Mail.open(element, shelf) → { save, unsaved, close }
// `shelf` is described in docs/MAIL.md. It has the files of Mail, and what Drive and the calendar offer.
'use strict';

Mail.BOXES = [['inbox', 'Inbox'], ['starred', 'Starred', 'star'], ['sent', 'Sent'], ['drafts', 'Drafts'], ['archive', 'Archive'], ['junk', 'Junk'], ['trash', 'Bin']];
Mail.boxName = (b) => Mail.BOXES.find(([x]) => x === b)?.[1] ?? (b.startsWith('l:') ? b.slice(b.indexOf('/') + 1) : b);

Mail.App = class {
  constructor(root, shelf) {
    const { pic, round, button, Layer, key } = Mail.ui;
    Object.assign(this, { root, shelf, view: 'inbox', acct: null, query: '', picked: new Set(), items: [], at: -1, open: null, letters: [], done: [], undone: [], offs: [] });
    root.classList.add('almail');
    this.layer = new Layer(root);
    this.workers = Mail.workers(shelf.worker);
    this.box = new Mail.Box(shelf.store);
    this.search = h('input', { type: 'search', placeholder: 'Search your mail', 'aria-label': 'Search your mail', spellcheck: 'false', oninput: () => this.searched() });
    this.search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (this.search.value) { this.search.value = ''; this.searched(); } else this.list.focus(); } if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); this.list.focus(); this.move(0, true); } });
    this.places = h('nav', { 'aria-label': 'Places' });
    this.tabs = h('div', { class: 'almail-tabs', role: 'tablist' }, ['Mail', 'Calendar'].map((n) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(n === 'Mail'), onclick: () => this.tab(n) }, pic(n.toLowerCase()), n)));
    this.tabs.hidden = !(shelf.calendar && typeof Calendar === 'object');
    this.state = h('button', { type: 'button', class: 'almail-state', onclick: () => this.stateMenu() });
    this.side = h('div', { class: 'almail-side' }, h('div', { class: 'almail-head' }, shelf.leave ? round('back', 'Back to Drive', () => this.leave()) : null, h('span', { class: 'brand' }, shelf.leave ? null : icon(ICON['app-mail'] ? 'app-mail' : 'logo'), 'Allodial Mail')), this.tabs, h('button', { type: 'button', class: 'almail-new', onclick: () => this.write(), title: key('c') }, pic('write'), 'Write'), this.places, h('div', { class: 'almail-low' }, this.state, h('button', { type: 'button', class: 'almail-place', onclick: () => Mail.Setup.settings(this) }, pic('settings'), 'Settings')));
    this.bar = h('div', { class: 'almail-bar' });
    this.rows = h('div', { class: 'almail-rows' });
    this.list = h('div', { class: 'almail-list', role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Conversations', tabindex: 0, onscroll: () => this.drawRows() }, this.rows);
    this.note = h('div', { class: 'almail-empty' });
    this.pane = h('section', { class: 'almail-pane', role: 'main', tabindex: -1 });
    this.mid = h('section', { class: 'almail-mid' }, h('div', { class: 'almail-top' }, round('menu', 'Places', () => this.root.classList.toggle('side')), h('label', { class: 'search' }, pic('search'), this.search, h('kbd', {}, '/'))), this.bar, this.list, this.note);
    this.cal = h('div', { class: 'almail-cal', hidden: true });
    this.shell = h('div', { class: 'almail-shell' }, this.side, this.mid, this.pane, this.cal);
    this.shade = h('div', { class: 'almail-shade', onclick: () => this.root.classList.remove('side') });
    root.prepend(this.shell, this.shade, h('button', { type: 'button', class: 'almail-float', 'aria-label': 'Write a mail', onclick: () => this.write() }, pic('write')));
    this.list.addEventListener('click', (e) => this.clicked(e)); this.fingers();
    this.list.addEventListener('focus', () => { if (this.list.matches(':focus-visible') && this.at < 0 && this.items.length) { this.at = 0; this.drawRows(true); } });
    this.offs.push(this.box.on((w) => this.soon(w)));
    const listen = (t, n, f, o) => { t.addEventListener(n, f, o); this.offs.push(() => t.removeEventListener(n, f, o)); };
    // A button that had the focus can be gone after what it did, and the keys still belong to Mail then.
    listen(document, 'keydown', (e) => { if (root.contains(e.target) || (e.target === document.body && [...document.querySelectorAll('dialog[open]')].every((d) => d.contains(root)))) this.key(e); });
    listen(globalThis, 'online', () => this.sync?.now()); listen(globalThis, 'offline', () => this.drawState());
    listen(document, 'visibilitychange', () => { if (document.hidden) this.save().catch(() => {}); else this.sync?.now(); });
    const size = new ResizeObserver(() => { // A phone on its side is wide, and has no height for more than one thing.
      const w = root.clientWidth, narrow = w < 760 || (w < 1000 && root.clientHeight < 460 && Mail.ui.touch()); this.root.classList.toggle('narrow', narrow); this.root.classList.toggle('middle', !narrow && w < 1080); this.drawBar(); this.drawRows(); });
    size.observe(root); this.offs.push(() => size.disconnect());
    const dark = matchMedia('(prefers-color-scheme: dark)'), again = () => { if (this.open) this.show(this.open, true); };
    listen(dark, 'change', again);
    this.draw();
    this.ready = this.begin();
  }
  async begin() {
    try { await this.box.open(); } catch (e) { this.box.ready = true; this.box.trouble(e); }
    if (this.over) return;
    this.draw();
    // Only one window of a computer talks to the providers. The others follow through the files, as another computer would.
    const start = () => { if (!this.over) { this.sync = new Mail.Sync(this.box, this.workers, { online: () => navigator.onLine !== false }); this.offs.push(this.sync.on((m) => this.heard(m))); this.drawState(); } };
    if (!navigator.locks) return start();
    navigator.locks.request(`allodial-mail ${this.box.me}`, () => { if (this.over) return; start(); return new Promise((r) => { this.release = r; }); }).catch((e) => console.warn(e));
  }
  async close() {
    this.writer?.close();
    this.over = true;
    this.sync?.stop();
    this.calendar?.close();
    await this.calendar?.closing;
    try { await this.box.close(); this.box.empty(); } finally {
      this.release?.(); this.workers.stop(); this.layer.end();
      for (const f of this.offs) f();
      for (const l of this.letters) l.gone();
      this.root.classList.remove('almail', 'narrow', 'middle', 'side', 'reading'); this.root.replaceChildren();
    }
  }
  async leave() { if (this.writer) this.writer.close(); this.shelf.leave(); }
  save() { this.writer?.save(); this.calendar?.save?.(); return this.box.save(true); }
  get unsaved() { return !!(this.writer?.unsaved || this.box.owed || this.calendar?.unsaved); }

  // ---- what is said ------------------------------------------------------------------------------------------------------------------------

  heard(m) {
    if (m === 'state' || m === 'post') return this.drawState();
    if (m.refused) this.layer.toast(m.refused);
    if (m.sent) this.layer.toast('Sent');
  }
  soon(w) {
    this.news = new Set([...this.news || [], ...w]);
    if (this.waits || this.over) return;
    this.waits = true;
    // Many changes at once are drawn once, and in a window that isn't seen a little later.
    const go = () => { this.waits = false; const n = this.news; this.news = null; if (!this.over) this.draw(n); };
    if (document.hidden) setTimeout(go, 200); else requestAnimationFrame(go);
  }
  mine(a) { return this.box.accounts.some((x) => x.mail.toLowerCase() === String(a).toLowerCase()); }
  nameFor(p) { return !p ? 'Nobody' : this.mine(p[0]) ? 'You' : Mail.ui.nameOf(p); }
  /** Everybody who is in the mails, with how often one wrote to them. */
  get people() {
    const n = this.box.mails.size;
    if (this.met && Math.abs(n - this.met.n) < Math.max(20, n / 50)) return this.met;
    const all = new Map(), names = new Map(), add = ([a, name], w, d) => { const k = a.toLowerCase(); let p = all.get(k); if (!p) all.set(k, (p = { a, name: '', n: 0, last: 0, sent: 0 })); p.n += w; if (w > 1) p.sent++; if (name && d >= p.last) p.name = name; p.last = Math.max(p.last, d); };
    for (const m of this.box.mails.values()) { if (m.boxes.includes('junk')) continue; if (m.about.f[0] && this.mine(m.about.f[0][0])) { for (const k of ['t', 'c', 'b']) for (const p of m.about[k] || []) if (p[0]) add(p, 5, m.about.d); } else if (m.about.f[0]?.[0] && !m.about.l) add(m.about.f[0], 1, m.about.d); }
    for (const p of all.values()) if (p.name && (p.sent || p.n > 2)) { const f = Mail.signs.flat(p.name); names.set(f, [...names.get(f) || [], p.a]); }
    return (this.met = { n, all, names });
  }
  known(name) { return this.people.names.get(name) || []; }
  /** The address books, read again only if one of them has changed. */
  async contacts() {
    const c = this.shelf.contacts;
    if (!c || typeof Contacts === 'undefined') return null;
    const v = c.version();
    if (this.book?.v !== v) this.book = { v, look: c.read().then((all) => (all.length ? Contacts.lookup(...all) : null)) };
    return this.book.look;
  }
  async suggest(q) {
    const f = Mail.signs.flat(q), words = f.split(' ').filter(Boolean), out = new Map(), fits = (a, n) => { const t = `${Mail.signs.flat(n || '')} ${a.toLowerCase()}`; return a.toLowerCase().startsWith(q.toLowerCase()) || (words.length && words.every((w) => t.split(/[ @.]/).some((x) => x.startsWith(w)))); };
    // Contacts are a program of their own, and Mail also works without them.
    try { for (const c of (await this.contacts())?.emails(q, { limit: 8 }) ?? []) if (Mail.address(c.address)) out.set(c.address.toLowerCase(), [c.address, c.name].filter(Boolean)); } catch (e) { console.warn(e); }
    const l = [];
    for (const p of this.people.all.values()) if (!out.has(p.a.toLowerCase()) && Mail.address(p.a) && fits(p.a, p.name)) l.push(p);
    l.sort((a, b) => b.n - a.n || b.last - a.last);
    return [...out.values(), ...l.slice(0, 8).map((p) => [p.a, p.name].filter(Boolean))];
  }

  // ---- drawing --------------------------------------------------------------------------------------------------------------------------------

  draw(what = null) {
    const none = this.box.ready && !this.box.accounts.length;
    this.root.classList.toggle('none', none);
    if (none) { if (!this.firstPage) this.shell.before(this.firstPage = Mail.Setup.first(this)); } else { this.firstPage?.remove(); this.firstPage = null; }
    if (this.acct && !this.box.accounts.some((a) => a.id === this.acct)) this.acct = null;
    this.drawPlaces(); this.fill(); this.drawBar(); this.drawRows(true); this.drawState();
    if (this.open && (!what || what.has('mail') || what.has('wish'))) this.refresh();
    if (!this.open && !this.pane.firstChild) this.nothing();
  }
  /** The folders and labels of the accounts that are shown, in order. */
  folders(acct = this.acct) {
    const many = this.box.accounts.length > 1 && !acct;
    return [...this.box.folders.values()].filter((f) => !f.hide && !f.role && (!acct || f.a === acct) && this.box.accounts.some((a) => a.id === f.a)).map((f) => ({ id: f.label ? `l:${f.a}/${f.name}` : `f:${f.id}`, name: f.name.replace(/^INBOX[./]/i, ''), f, note: many ? this.box.accounts.find((a) => a.id === f.a).mail : '' })).sort((a, b) => a.name.localeCompare(b.name));
  }
  /** The list and the conversation take turns, as there is only room for one. */
  get single() { return this.root.matches('.narrow,.middle'); }
  title(b = this.view, q = this.query) { return q ? 'Found' : b === 'outbox' ? 'On the way' : Mail.BOXES.find(([x]) => x === b)?.[1] ?? this.folders(null).find((f) => f.id === b)?.name ?? Mail.boxName(b); }
  drawPlaces() {
    const { pic } = Mail.ui, { box } = this, drafts = box.all('drafts', 'd:').length, waits = box.all('drafts', 'o:');
    const place = (id, name, image, n, note) => h('button', { type: 'button', class: 'almail-place', 'aria-current': !this.query && this.view === id ? 'page' : null, title: note || null, onclick: () => this.go(id), 'data-place': id }, pic(image), h('span', {}, name), n ? h('b', {}, n.toLocaleString('en')) : null);
    const l = Mail.BOXES.map(([id, name, image]) => place(id, name, image || id, id === 'inbox' ? box.unread('inbox', this.acct) : id === 'drafts' ? drafts : 0));
    if (waits.length) l.splice(3, 0, place('outbox', 'On the way', 'clock', waits.length));
    const own = this.folders().map(({ id, name, f, note }) => { const deep = f.between ? name.split(f.between).length - 1 : 0, p = place(id, deep ? name.split(f.between).at(-1) : name, f.label ? 'label' : 'folder', box.unread(id, this.acct), [name, note].filter(Boolean).join(', ')); p.style.paddingLeft = `${12 + deep * 14}px`; return p; });
    const who = box.accounts.length > 1 ? h('div', { class: 'almail-accounts' }, [null, ...box.accounts].map((a) => h('button', { type: 'button', class: 'almail-place', 'aria-pressed': String(this.acct === (a?.id ?? null)), onclick: () => { this.acct = a?.id ?? null; this.go(this.view.includes(':') ? 'inbox' : this.view); } }, h('span', {}, a ? a.mail : 'All accounts')))) : null;
    const focus = this.places.contains(document.activeElement) ? document.activeElement.dataset.place : null;
    const can = box.accounts.length ? h('button', { type: 'button', class: 'almail-place dim', onclick: () => this.newFolder() }, pic('write'), 'New folder') : null;
    this.places.replaceChildren(...[who, ...l, own.length ? h('hr') : null, ...own, can].filter(Boolean));
    if (focus) this.places.querySelector(`[data-place="${CSS.escape(focus)}"]`)?.focus();
  }
  stateOf(id) {
    const a = this.sync?.accounts.get(id);
    if (!a) return { say: this.sync ? 'Not connected' : 'Another window of Mail keeps it in step' };
    if (a.state === 'login') return { say: a.why || 'The password isn’t right any more.', bad: true, login: true };
    if (a.state === 'wait') return { say: navigator.onLine === false ? 'Without a connection. What you do is carried out later.' : `${a.why || 'No connection.'} Mail tries again by itself.`, bad: true };
    if (a.state !== 'on') return { say: 'Connecting' };
    if (a.todo > a.done) return { say: `Getting older mail, ${(a.todo - a.done).toLocaleString('en')} to go`, busy: a.done / a.todo };
    return { say: a.checked ? `In step since ${Mail.ui.time(a.checked)}` : 'Looking for new mail' };
  }
  drawState() {
    if (!this.state) return;
    const l = this.box.accounts.map((a) => [a, this.stateOf(a.id)]), bad = l.find(([, s]) => s.bad), busy = l.find(([, s]) => s.busy !== undefined);
    const say = this.box.problem ? 'Drive can’t store this at the moment' : bad ? (bad[1].login ? `${bad[0].mail} needs its password` : bad[1].say) : busy ? busy[1].say : l[0]?.[1].say ?? '';
    this.state.textContent = say; this.state.classList.toggle('bad', !!(bad || this.box.problem)); this.state.hidden = !say;
  }
  stateMenu() {
    const l = this.box.accounts.flatMap((a) => { const s = this.stateOf(a.id); return [[a.mail, () => (s.login ? Mail.Setup.connect(this, a) : this.sync?.now()), { note: s.say }]]; });
    this.layer.menu(this.state, [...l, null, ['Look for new mail now', () => this.sync?.now(), { off: !this.sync }], ...(this.box.problem ? [[`Try to store it again`, () => this.box.save(true).catch((e) => this.layer.toast(e.message)), { note: this.box.problem.message }]] : [])], { above: true });
  }

  // ---- the list ---------------------------------------------------------------------------------------------------------------------------------

  go(view) { this.tab('Mail'); if (this.search.value) this.search.value = ''; Object.assign(this, { view, query: '', at: -1 }); this.picked.clear(); this.root.classList.remove('side'); this.shut(); this.list.scrollTop = 0; this.draw(); }
  searched() { clearTimeout(this.typing); this.typing = setTimeout(() => { this.query = this.search.value.trim(); this.picked.clear(); this.at = -1; this.list.scrollTop = 0; this.draw(); }, this.box.mails.size > 30000 ? 180 : 60); }
  fill() {
    const { box } = this; box.tie();
    const had = this.items[this.at]?.id, drafts = (p) => box.all('drafts', p).filter((d) => !this.acct || d.acct === this.acct).sort((a, b) => b.t - a.t).map((d) => ({ id: p + d.id, d, out: p === 'o:', last: d.t }));
    if (!this.query && this.view === 'outbox') this.items = drafts('o:');
    else {
      const l = this.query ? box.find(this.query, this.acct) : box.list(this.view, this.acct);
      this.elsewhere = (this.query && l.more) || 0;
      this.items = [...(!this.query && this.view === 'drafts' ? drafts('d:') : [])].concat(l.map((x) => ({ id: x.th.id, th: x.th, last: x.last })));
    }
    if (had && this.items[this.at]?.id !== had) { const i = this.items.findIndex((x) => x.id === had); this.at = i >= 0 ? i : Math.min(this.at, this.items.length - 1); }
    if (this.picked.size) { const now = new Set(this.items.map((x) => x.id)); for (const id of this.picked) if (!now.has(id)) this.picked.delete(id); }
    this.rows.style.height = `${this.items.length * Mail.App.ROW}px`;
    const none = !this.items.length, say = !box.ready ? 'Opening your mail' : this.query ? 'Nothing was found.' : this.sync && [...this.sync.accounts.values()].some((a) => a.state === 'connecting' || a.first) ? 'Looking for your mail' : { inbox: 'Nothing new. You have read everything.', trash: 'The bin is empty.', junk: 'No junk.', drafts: 'No drafts.' }[this.view] || 'Nothing is here.';
    this.note.hidden = !none; this.list.hidden = none; this.note.textContent = none && this.box.accounts.length ? say : '';
  }
  /** How high a row is, which mail.css has too. */
  static get ROW() { return Mail.ui.touch() ? 76 : 66; }
  drawRows(all = false) {
    if (this.list.hidden) return;
    const R = Mail.App.ROW, from = Math.max(0, Math.floor(this.list.scrollTop / R) - 6), to = Math.min(this.items.length, Math.ceil((this.list.scrollTop + (this.list.clientHeight || 800)) / R) + 6), had = this.drawn ??= new Map(), now = new Map();
    for (let i = from; i < to; i++) {
      const x = this.items[i], sign = this.signOf(x, i);
      let e = had.get(x.id);
      const was = e?.i;
      if (!e || e.sign !== sign) { const el = this.row(x, i); el.sign = sign; if (e) e.replaceWith(el); else this.rows.append(el); e = el; }
      if (e.i !== i) { e.i = i; e.style.transform = `translateY(${i * R}px)`; if (was >= 0 && was !== i && performance.now() < this.gliding) e.animate([{ translate: `0 ${(was - i) * R}px` }, { translate: '0 0' }], { duration: 180, easing: Mail.ui.EASE }); }
      now.set(x.id, e);
    }
    for (const [id, e] of had) if (!now.has(id)) e.remove();
    this.drawn = now;
    const at = this.items[this.at] && now.get(this.items[this.at].id);
    if (at) this.list.setAttribute('aria-activedescendant', at.id); else this.list.removeAttribute('aria-activedescendant');
  }
  /** Which mails of a conversation count here. A search for a place means that place, and the bin and junk too. */
  get where() { return !this.query ? this.view : /\b(in|label):/i.test(this.query) ? 'any' : undefined; }
  mailsOf(x) { return x.th ? (x.of ??= this.box.of(x.th, this.where)) : []; }
  signOf(x, i) { const l = this.mailsOf(x); return `${this.box.accounts.length} ${this.query ? 'q' : this.view} ${this.acct} ${x.last} ${i === this.at} ${this.picked.has(x.id)} ${this.open === x.id} ${x.d ? `${x.d.t} ${x.d.state}` : l.map((m) => `${m.id}${+m.seen}${+m.star}${+!!m.answered}${m.boxes.length}`).join()}`; }
  row(x, i) {
    const { pic, short, nameOf } = Mail.ui, picked = this.picked.has(x.id), id = `almail-r${(this.count = (this.count || 0) + 1)}`;
    const make = (cls, from, date, subject, snip, extra = [], face = '') => h('div', { class: `almail-item ${cls}${picked ? ' picked' : ''}${i === this.at ? ' at' : ''}${this.open === x.id ? ' shown' : ''}`, role: 'option', id, 'aria-selected': String(picked || this.open === x.id), 'data-id': x.id },
      h('span', { class: 'almail-tick', 'data-do': 'pick', title: 'Pick' }, picked ? pic('check') : Mail.ui.touch() ? h('b', {}, face) : null), h('span', { class: 'almail-names' }, from), h('time', {}, date), h('span', { class: 'almail-words' }, h('span', { class: 'almail-subject' }, subject), snip ? h('span', { class: 'almail-snip' }, snip) : null), h('span', { class: 'almail-marks' }, extra));
    if (x.d) {
      const d = x.d, to = [...d.to || [], ...d.cc || [], ...d.bcc || []].map(nameOf).join(', ') || 'To nobody yet', body = String(d.text || d.html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').slice(0, 160);
      const say = x.out ? { waiting: d.why ? `${d.why} Mail tries again.` : d.by !== this.box.me ? `It waits for the ${Mail.ui.touch() ? 'device' : 'computer'} where it was written` : `Goes out ${d.when > Date.now() + 60e3 ? `on ${Mail.ui.long(d.when)}` : 'in a moment'}`, going: 'On its way', unsure: d.why, refused: d.why }[d.state] : body;
      return make(x.out && ['unsure', 'refused'].includes(d.state) ? 'bad' : 'draft', x.out ? to : [h('em', {}, 'Draft '), to], short(d.t), d.subject || 'No subject', say, [], pic(x.out ? 'clock' : 'drafts'));
    }
    const l = this.mailsOf(x), last = l.at(-1), inbox = l.filter((m) => !this.mine(m.about.f[0]?.[0])), unread = l.some((m) => !m.seen), names = [...new Set((this.view === 'sent' && !this.query ? l.flatMap((m) => m.about.t || []) : (inbox.length ? l : l).map((m) => m.about.f[0])).filter(Boolean).map((p) => this.nameFor(p)))];
    if (!last) return make('', '', '', '', '');
    const newest = inbox.at(-1) || last, star = l.some((m) => m.star), files = l.some((m) => m.about.a), date = l.some((m) => m.about.k), acct = this.box.accounts.length > 1 && !this.acct ? this.box.accounts.find((a) => a.id === last.acct)?.mail : '', tags = [...new Set(l.flatMap((m) => m.boxes))].filter((b) => b.startsWith('l:') && b !== this.view).map((b) => Mail.boxName(b)).slice(0, 2), first = names.length > 3 ? [names[0], '…', ...names.slice(-2)] : names;
    return make(unread ? 'unread' : '', [first.map((n) => (names.length > 1 ? n.split(/[ @]/)[0] : n)).join(', ') || 'Nobody', l.length > 1 ? h('small', {}, String(l.length)) : null], short(x.last), [this.query ? h('i', {}, `${this.placeName(last)} `) : null, ...tags.map((t) => h('i', {}, t)), l[0].about.s || 'No subject'], newest.about.p, [acct ? h('small', { title: acct }, acct.split('@')[1]) : null, last.answered ? pic('reply') : null, date ? pic('calendar') : null, files ? pic('clip') : null, h('span', { class: `almail-star${star ? ' on' : ''}`, 'data-do': 'star', title: star ? 'Take the star away' : 'Star' }, pic(star ? 'starred' : 'star'))], (/[\p{L}\p{N}]/u.exec(names.find((n) => n !== 'You') || names[0] || '')?.[0] || '?').toUpperCase());
  }
  placeName(m) { const b = m.boxes.find((x) => x !== 'archive' && !x.startsWith('l:')) ?? m.boxes[0]; return b ? this.title(b, '') : ''; }
  clicked(e) {
    // A row that was drawn again between pressing and letting go is still the one that was meant.
    const target = e.target.closest('.almail-item') ? e.target : document.elementFromPoint(e.clientX, e.clientY), el = target?.closest('.almail-item');
    if (!el) return;
    const i = this.items.findIndex((x) => x.id === el.dataset.id), x = this.items[i], what = target.closest('[data-do]')?.dataset.do;
    if (!x) return;
    if (what === 'star' && x.th) return this.star(x);
    if (e.shiftKey && this.at >= 0) { for (let k = Math.min(i, this.at); k <= Math.max(i, this.at); k++) this.picked.add(this.items[k].id); getSelection()?.removeAllRanges(); this.at = i; return this.redraw(); }
    this.at = i;
    if (what === 'pick' || e.ctrlKey || e.metaKey || (this.picked.size && !what)) { if (this.picked.has(x.id)) this.picked.delete(x.id); else this.picked.add(x.id); return this.redraw(); }
    this.enter(x);
  }
  redraw() { this.drawBar(); this.drawRows(); }
  enter(x) {
    if (x.d) return x.out ? this.waiting(x.d) : this.write(x.d.id, x.d);
    this.show(x.id);
    this.root.classList.add('reading');
  }
  move(by, first = false) {
    if (!this.items.length) return;
    this.at = Math.max(0, Math.min(this.items.length - 1, first ? 0 : this.at + by));
    const R = Mail.App.ROW, y = this.at * R, l = this.list;
    if (y < l.scrollTop) l.scrollTop = y; else if (y + R > l.scrollTop + l.clientHeight) l.scrollTop = y + R - l.clientHeight;
    this.redraw();
    if (this.open && !this.single && this.items[this.at].th) this.show(this.items[this.at].id);
  }
  star(x) { const l = this.mailsOf(x), on = l.some((m) => m.star); this.act(on ? l.filter((m) => m.star) : [l.at(-1)], { star: on ? 0 : 1 }); }

  // ---- what one does --------------------------------------------------------------------------------------------------------------------------------

  /** The conversations that are picked, or the one that is open, or the one that the cursor is at. */
  chosen() { const l = this.picked.size ? this.items.filter((x) => this.picked.has(x.id)) : this.items.filter((x) => x.id === this.open); return (l.length ? l : [this.items[this.at]]).filter((x) => x?.th); }
  act(mails, what, said) {
    if (!mails.length) return;
    const run = () => this.box.act(mails, what), back = run(), entry = { back, run };
    this.done.push(entry); this.undone = [];
    if (this.done.length > 100) this.done.shift();
    if (said) this.layer.toast(said, 'Undo', () => this.undo(entry));
  }
  undo(entry = this.done.at(-1)) { if (!entry || !this.done.includes(entry)) return this.layer.toast('There is nothing to undo'); this.done = this.done.filter((x) => x !== entry); entry.back(); this.undone.push(entry); this.layer.toast('Undone'); }
  redo() { const e = this.undone.pop(); if (!e) return; e.back = e.run(); this.done.push(e); this.layer.toast('Done again'); }
  do(what, said, list = this.chosen()) {
    if (!list.length) return;
    // In the bin and in junk only what is there is meant, and otherwise the whole conversation.
    const mails = list.flatMap((x) => this.mailsOf(x)).filter((m) => !what.to || !['archive', 'inbox'].includes(what.to) || !m.boxes.every((b) => ['sent', 'drafts'].includes(b))), open = list.some((x) => x.id === this.open), leaves = what.to && what.to !== this.view, next = open && leaves ? this.items.slice(this.items.findIndex((x) => x.id === this.open) + 1).find((x) => x.th && !list.includes(x)) : null;
    this.picked.clear();
    this.act(mails, what, said && `${list.length === 1 ? 'Conversation' : `${list.length} conversations`} ${said}`);
    if (open && leaves) { if (next && !this.single) this.show(next.id); else this.shut(); }
    this.redraw();
  }
  archive(l) { if (['trash', 'junk', 'archive'].includes(this.view) && !this.query) this.do({ to: 'inbox' }, 'moved to the inbox', l); else this.do({ to: 'archive' }, 'archived', l); }
  remove(l) {
    const some = l ?? this.chosen(), drafts = this.items.filter((x) => x.d && !x.out && (this.picked.size ? this.picked.has(x.id) : x === this.items[this.at] && !this.open));
    if (drafts.length) { for (const { d } of drafts) this.box.keep('drafts', `d:${d.id}`, null); this.picked.clear(); this.layer.toast(drafts.length === 1 ? 'The draft is gone' : `${drafts.length} drafts are gone`, 'Undo', () => { for (const { d: { id, t, ...d } } of drafts) this.box.keep('drafts', `d:${id}`, d); }); }
    if (!some.length) return;
    if (this.view === 'trash' && !this.query) this.layer.ask('Delete for good?', `${some.length === 1 ? 'This conversation is' : `${some.length} conversations are`} deleted at your provider too, and nobody can bring ${some.length === 1 ? 'it' : 'them'} back.`, 'Delete', () => { const m = some.flatMap((x) => this.mailsOf(x)); this.shut(); this.picked.clear(); this.box.act(m, { to: 'gone' }); this.done = []; this.redraw(); });
    else this.do({ to: 'trash' }, 'moved to the bin', some);
  }
  junk(l) { if (this.view === 'junk' && !this.query) this.do({ to: 'inbox' }, 'moved to the inbox. It isn’t junk', l); else this.do({ to: 'junk' }, 'moved to junk', l); }
  unread(l = this.chosen()) { const m = l.flatMap((x) => this.mailsOf(x)), all = m.every((x) => x.seen); this.act(all ? l.map((x) => this.mailsOf(x).at(-1)) : m.filter((x) => !x.seen), { see: +!all }); if (all) this.kept = this.open; this.redraw(); }
  unreadFrom(m) { const l = this.shownMails(), i = l.indexOf(m); this.kept = this.open; this.act(l.slice(i), { see: 0 }, 'Marked as unread'); if (this.single) this.shut(); }
  moveMenu(near) {
    const some = this.chosen(), accts = new Set(some.flatMap((x) => this.mailsOf(x).map((m) => m.acct)));
    if (!some.length) return;
    if (accts.size > 1) return this.layer.toast('These are in different accounts, so they can’t go into one folder');
    const a = [...accts][0], gmail = this.box.isGmail(a), to = [['inbox', 'Inbox'], ['archive', 'Archive'], ['junk', 'Junk'], ['trash', 'Bin']].filter(([b]) => b !== this.view).map(([b, n]) => [n, () => this.do({ to: b }, `moved to ${n.toLowerCase()}`, some)]);
    const all = [...to, ...this.folders(a).map(({ id, name }) => [name, () => (gmail ? this.do({ add: [Mail.boxName(id)], to: 'archive' }, `moved to ${name}`, some) : this.do({ to: id }, `moved to ${name}`, some))])];
    this.layer.pick(near, 'Move to', (q) => all.filter(([n]) => n.toLowerCase().includes(q.toLowerCase())));
  }
  labelMenu(near) {
    const some = this.chosen().filter((x) => this.mailsOf(x).some((m) => this.box.isGmail(m.acct)));
    if (!some.length) return this.moveMenu(near);
    const mails = some.flatMap((x) => this.mailsOf(x)), a = mails[0].acct, l = this.folders(a).filter((f) => f.f.label);
    this.layer.pick(near, 'Label', (q) => { const all = l.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).map(({ id, name }) => { const on = mails.every((m) => m.boxes.includes(id)); return [name, () => this.act(mails.filter((m) => m.acct === a), on ? { del: [name] } : { add: [name] }, on ? `${name} taken away` : `Labelled ${name}`), { on }]; }); return q && !l.some((f) => f.name.toLowerCase() === q.toLowerCase()) ? [...all, [`Make “${q}”`, async () => { await this.changeFolder(a, 'make', q); this.act(mails.filter((m) => m.acct === a), { add: [q] }); }]] : all; });
  }
  async changeFolder(a, how, name, to) { const s = this.sync?.accounts.get(a); try { if (!s?.up) throw Mail.trouble('There is no connection to your provider at the moment.'); await s.change(how, name, to); } catch (e) { this.layer.toast(e.message); } }
  newFolder(f = null) {
    const { button } = Mail.ui, list = this.box.accounts, input = h('input', { type: 'text', 'aria-label': 'Name', maxlength: 100 }), who = list.length > 1 && !f ? h('select', { 'aria-label': 'Account' }, list.map((a) => h('option', { value: a.id, selected: a.id === this.acct }, a.mail))) : null;
    input.value = f?.name || '';
    const go = () => {
      const n = input.value.trim(), a = f?.f.a ?? who?.value ?? list[0].id;
      if (!n) return;
      box.close();
      const under = [...this.box.folders.values()].find((x) => x.a === a && /^INBOX.+/i.test(x.name));
      this.changeFolder(a, f ? 'rename' : 'make', f ? f.f.name : under && !/^INBOX/i.test(n) ? `INBOX${under.between}${n}` : n, f ? n : undefined);
    };
    const box = this.layer.dialog(f ? 'Rename it' : 'New folder', [h('label', { class: 'almail-ask' }, h('span', {}, 'Name'), input), who ? h('label', { class: 'almail-ask' }, h('span', {}, 'Account'), who) : ''], [button('Cancel', () => box.close()), button(f ? 'Rename' : 'Make it', go, 'solid')]);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    input.focus();
  }

  drawBar() {
    const { round, button, many } = Mail.ui, n = this.picked.size, v = this.query ? '' : this.view, focus = this.bar.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null, own = !this.query && this.folders(null).find((f) => f.id === this.view);
    const sign = JSON.stringify([n, v, this.query, this.items.length, this.title(), this.elsewhere, this.slim]);
    if (sign === this.barSign) return;
    this.barSign = sign;
    if (n) this.bar.replaceChildren(round('close', 'Pick none', () => { this.picked.clear(); this.redraw(); }, 'Esc'), h('strong', {}, `${n.toLocaleString('en')} picked`), h('span', { class: 'actions' }, ...(n < this.items.length && !this.slim ? [button('All', () => { for (const x of this.items) this.picked.add(x.id); this.redraw(); })] : []), ...(['drafts', 'outbox'].includes(v) ? [round('trash', 'Throw away', () => this.remove())] : this.tools())));
    else this.bar.replaceChildren(h('h1', {}, this.title()), h('small', {}, this.items.length ? this.query ? many(this.items.length, this.box.apart ? 'mail' : 'conversation') : this.items.length.toLocaleString('en') : ''), h('span', { class: 'actions' }, this.query && this.elsewhere ? button(`${this.elsewhere.toLocaleString('en')} more in the bin or junk`, () => { this.search.value = `${this.query} in:anywhere`; this.searched(); }) : null, own ? round('more', 'This folder', (e) => this.layer.menu(e.currentTarget, [['Rename', () => this.newFolder(own)], ['Delete', () => this.layer.ask(`Delete ${own.name}?`, own.f.label ? 'The label goes away. The mails that have it stay.' : 'Your provider deletes the folder with all mails in it.', 'Delete', () => { this.changeFolder(own.f.a, 'delete', own.f.name); this.go('inbox'); })]])) : null, v === 'trash' && this.items.length ? button('Empty', () => { this.picked = new Set(this.items.map((x) => x.id)); this.remove(this.items.filter((x) => x.th)); this.picked.clear(); }) : null));
    if (focus) this.bar.querySelector(`[aria-label="${CSS.escape(focus)}"]`)?.focus();
  }
  /** On a phone there is room for the few that are used most, and the others are in a menu. */
  get slim() { return Mail.ui.touch() && this.root.matches('.narrow'); }
  rest(near) {
    const v = this.query ? '' : this.view, open = !this.picked.size && this.open, i = open ? this.items.findIndex((x) => x.id === open) : -1;
    this.layer.menu(near, [this.picked.size > 0 && this.picked.size < this.items.length && ['Pick all', () => { for (const x of this.items) this.picked.add(x.id); this.redraw(); }], v !== 'trash' && [v === 'junk' ? 'This isn’t junk' : 'Junk', () => this.junk()], ['Move', () => this.moveMenu(near)], this.box.accounts.some((a) => this.box.isGmail(a.id)) && ['Labels', () => this.labelMenu(near)], ['Print', () => this.print()],
      ...(open ? [null, ['Newer', () => this.step(-1), { off: !this.items[i - 1]?.th }], ['Older', () => this.step(1), { off: !this.items[i + 1]?.th }]] : [])], { focus: false });
  }
  tools() {
    const { round } = Mail.ui, v = this.query ? '' : this.view, back = ['trash', 'junk', 'archive'].includes(v);
    if (this.slim) return [round(back ? 'inbox' : 'archive', back ? 'Move to the inbox' : 'Archive', () => this.archive()), round('trash', v === 'trash' ? 'Delete for good' : 'Move to the bin', () => this.remove()), round('unread', 'Read or unread', () => { const open = this.open; this.unread(); if (open && !this.picked.size && this.kept) this.shut(); }), round('more', 'More', (e) => this.rest(e.currentTarget))];
    return [round(back ? 'inbox' : 'archive', back ? 'Move to the inbox' : 'Archive', () => this.archive(), 'e'), round('trash', v === 'trash' ? 'Delete for good' : 'Move to the bin', () => this.remove(), '#'), v === 'trash' ? null : round('junk', v === 'junk' ? 'This isn’t junk' : 'Junk', () => this.junk(), '!'), round('unread', 'Read or unread', () => this.unread(), 'Shift+U'), round('move', 'Move', (e) => this.moveMenu(e.currentTarget), 'v'), this.box.accounts.some((a) => this.box.isGmail(a.id)) ? round('label', 'Labels', (e) => this.labelMenu(e.currentTarget), 'l') : null].filter(Boolean);
  }

  // ---- a conversation ------------------------------------------------------------------------------------------------------------------------------------

  shownMails() { const x = this.box.threads.get(this.open) ?? [...this.box.threads.values()].find((t) => t.ids.includes?.(this.open)); return x ? this.box.of(x, this.where) : []; }
  nothing() { this.pane.replaceChildren(h('div', { class: 'almail-idle' }, this.box.accounts.length ? 'Choose a conversation to read it here.' : '')); }
  shut() { for (const l of this.letters) l.gone(); this.letters = []; this.open = null; this.kept = null; this.root.classList.remove('reading'); clearTimeout(this.seeing); this.nothing(); this.drawRows(); }
  show(id, again = false) {
    if (this.open === id && !again) return;
    for (const l of this.letters) l.gone();
    this.open = id;
    if (!again) this.kept = null;
    const mails = this.shownMails(), { round } = Mail.ui;
    if (!mails.length) return this.shut();
    const first = mails.findIndex((m) => !m.seen), last = mails.length - 1;
    this.letters = mails.map((m, i) => new Mail.Letter(this, m, i === last || (first >= 0 && i >= first) || m.star));
    const old = this.letters.filter((l) => !l.open), fold = old.length > 4 && !this.letters.slice(1, old.length - 1).some((l) => l.open) ? this.letters.slice(1, old.length - 1) : [];
    const names = mails[0].about.s || 'No subject', tags = [...new Set(mails.flatMap((m) => m.boxes))].filter((b) => b.startsWith('l:') || b.startsWith('f:')).map((b) => this.folders(null).find((f) => f.id === b)?.name).filter(Boolean);
    const body = h('div', { class: 'almail-thread' }, h('header', { class: 'almail-threadhead' }, h('h2', {}, names), tags.map((t) => h('i', {}, t))), this.letters.map((l) => l.el));
    if (fold.length) { for (const l of fold) l.el.hidden = true; const b = h('button', { type: 'button', class: 'almail-fold', onclick: () => { b.remove(); for (const l of fold) l.el.hidden = false; } }, `${fold.length} mails between`); this.letters[0].el.after(b); }
    const m = mails.findLast((x) => !this.mine(x.about.f[0]?.[0])) || mails[last], people = this.others(m).length > 1;
    body.append(h('div', { class: 'almail-reply' }, Mail.ui.button('Reply', () => this.answer(m, 'reply'), 'quiet edge'), people ? Mail.ui.button('Reply to all', () => this.answer(m, 'all'), 'quiet edge') : null, Mail.ui.button('Forward', () => this.answer(mails[last], 'forward'), 'quiet edge')));
    const scroll = this.scroll = h('div', { class: 'almail-scroll', tabindex: 0, 'aria-label': names }, body);
    this.pane.replaceChildren(h('div', { class: 'almail-panebar' }, round('back', 'Back to the list', () => this.shut(), 'u'), ...(this.slim ? [h('span', { class: 'gap' }), ...this.tools()] : [...this.tools(), h('span', { class: 'gap' }), round('back', 'Newer', () => this.step(-1), 'k'), round('next', 'Older', () => this.step(1), 'j')])), scroll);
    this.sideways(scroll);
    if (!again) {
      if (!Mail.ui.still()) body.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' });
      const to = this.letters.find((l) => l.open);
      if (to && to !== this.letters[0]) requestAnimationFrame(() => { scroll.scrollTop = Math.max(0, to.el.offsetTop - 60); });
    }
    this.shownSign = this.threadSign(mails);
    this.drawRows();
    this.see();
  }
  threadSign(l) { return l.map((m) => m.id).join(); }
  /** Read is what was open for a moment, and not what one only passed by. */
  see() { clearTimeout(this.seeing); const id = this.open; this.seeing = setTimeout(() => { if (this.over || this.open !== id || this.kept === id || document.hidden) return; const l = this.shownMails().filter((m) => !m.seen); if (l.length) this.box.act(l, { see: 1 }); }, 700); }
  refresh() {
    const l = this.shownMails();
    if (!l.length) { this.shut(); return; }
    // A new answer comes below, and what one is reading stays where it is.
    if (this.threadSign(l) !== this.shownSign) { const y = this.scroll.scrollTop; this.show(this.open, true); this.scroll.scrollTop = y; return; }
    for (const x of this.letters) { const s = `${x.m.star}`; if (x.sign !== undefined && x.sign !== s) x.marks(); x.sign = s; }
  }
  /** Prints what is picked, or what is open, or one mail. It goes into a page of its own, in which nothing can run or load either. */
  async print(mails = this.chosen().flatMap((x) => this.mailsOf(x))) {
    if (!mails.length) return this.layer.toast('Choose what to print first');
    if (mails.length > 200) return this.layer.toast('That is more than 200 mails. Pick fewer of them.');
    try { await Mail.print(this, mails); } catch (e) { this.layer.toast(e.message); }
  }
  step(by) { const i = this.items.findIndex((x) => x.id === this.open), x = this.items[i + by]; if (x?.th) { this.at = i + by; this.show(x.id); this.move(0); } }

  // ---- writing ----------------------------------------------------------------------------------------------------------------------------------------------

  others(m) { const l = [...(m.about.y?.length ? m.about.y : m.about.f), ...m.about.t || [], ...m.about.c || []], seen = new Set(); return l.filter(([a]) => a && !this.mine(a) && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase())); }
  /** Opens the window for writing. A draft that is open already is kept first. */
  write(id = null, d = null) {
    if (!this.box.accounts.length) return null;
    if (this.writer) { if (this.writer.id === id) { this.writer.focus(); return this.writer; } this.writer.close(); }
    const acct = d?.acct ?? this.acct ?? this.box.accounts[0].id, sign = this.box.accounts.find((a) => a.id === acct)?.sign, { id: _, t, ...rest } = d || {};
    const w = (this.writer = new Mail.Writer(this, id ?? Mail.ui.token(8), { html: sign && !id ? `<div><br></div><div>${Mail.rich.esc(sign).replace(/\n/g, '<br>')}</div>` : '', ...rest, acct }));
    this.root.append(w.el);
    if (!Mail.ui.still()) w.el.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: Mail.ui.EASE });
    w.focus();
    return w;
  }
  closed(w) { w.el.remove(); if (this.writer === w) this.writer = null; (this.open ? this.scroll : this.list)?.focus({ preventScroll: true }); }
  mailto(u) {
    let x; try { x = new URL(u); } catch { return; }
    if (x.protocol !== 'mailto:') return;
    const q = x.searchParams, list = (s) => Mail.peopleIn(s || '').good;
    let path = ''; try { path = decodeURIComponent(x.pathname); } catch {}
    this.write(null, { to: list(path), cc: list(q.get('cc')), bcc: list(q.get('bcc')), subject: (q.get('subject') || '').replace(/[\r\n]+/g, ' ').slice(0, 500), html: q.get('body') ? Mail.rich.plain(q.get('body').slice(0, 20000)) : '' });
  }
  async answer(m, how) {
    const { box } = this, a = m.about, R = Mail.rich, own = this.mine(a.f[0]?.[0]);
    let c = null;
    try { c = await Mail.contents(this, m); } catch (e) { this.layer.toast(e.message); }
    const files = [], pictures = new Map();
    // The mail that goes along is the cleaned one. For passing it on its pictures and files come with it.
    let html = '';
    for (const s of c?.shown || []) html += s.html.replace(/<details class="q">(<summary[^>]*>•••<\/summary>)?/g, '<div>').replace(/<\/details>/g, '</div>').replace(/<img([^>]*?) data-picture="(\d+)"/g, (_, more, n) => { const id = s.pictures[+n], f = how === 'forward' && c.of(id); if (!f) return `<img${more}`; pictures.set(id, f); return `<img${more} src="cid:${id.replace(/[^\w.@-]/g, '_')}"`; });
    const text = (c?.shown || []).map((s) => s.text.trim()).join('\n\n').slice(0, 200e3);
    if (html.length > 400e3) html = R.plain(text);
    const person = (l) => (l || []).map(([x, n]) => (n ? `${n} <${x}>` : x)).join(', '), line = `On ${Mail.ui.long(a.d)}, ${person(a.f.slice(0, 1))} wrote:`;
    const old = c ? { html, text, line, head: ['---------- Forwarded mail ----------', `From: ${person(a.f)}`, `Date: ${Mail.ui.long(a.d)}`, `Subject: ${a.s}`, `To: ${person(a.t)}`, ...(a.c?.length ? [`Cc: ${person(a.c)}`] : [])].join('\n') } : null;
    const base = a.s.replace(/^(\s*(re|fwd?|aw|wg)\s*(\[\d+\])?:\s*)+/i, ''), back = own ? a.t || [] : a.y?.length ? a.y : a.f.slice(0, 1), all = this.others(m), first = back.map(([x]) => x.toLowerCase());
    const acct = box.accounts.find((x) => x.id === m.acct) || box.accounts[0], sign = acct.sign ? `<div><br></div><div>${R.esc(acct.sign).replace(/\n/g, '<br>')}</div>` : '';
    const d = how === 'forward' ? { subject: `Fwd: ${base}`, to: [] } : { subject: `Re: ${base}`, to: back, cc: how === 'all' ? all.filter(([x]) => !first.includes(x.toLowerCase())) : [], answers: a.i, before: [...a.r || [], a.i].filter(Boolean).slice(-30) };
    const w = this.write(null, { ...d, acct: acct.id, how, of: m.id, old, html: sign });
    if (how !== 'forward' || !c) return w;
    for (const f of c.files) {
      const inside = pictures.has(f.id);
      if (!inside && !c.attached.includes(f)) continue;
      const x = { name: f.name || 'File', kind: f.kind, size: f.size, busy: true, ...(inside ? { cid: f.id.replace(/[^\w.@-]/g, '_') } : {}) };
      w.d.files.push(x); w.drawFiles();
      try { const b = await c.bytes(f); x.part = await box.store.write(`Draft ${w.id} ${Mail.ui.token(4)}.almail`, Mail.files.write(Mail.files.make('part', new Map(), [b], { name: x.name }))); x.size = b.length; delete x.busy; } catch (e) { w.d.files = w.d.files.filter((y) => y !== x); this.layer.toast(`${x.name} couldn’t be added. ${e.message}`); }
      if (!w.over) { w.drawFiles(); w.changed(); }
    }
    return w;
  }

  /** Puts a mail on its way. For a few seconds it can be taken back, and the row in the file is all that is needed for that. */
  post(d, said, when = 0, draft = null) {
    const { box } = this, a = box.accounts.find((x) => x.id === d.acct) || box.accounts[0], wait = box.setting('undo', 10), id = Mail.ui.token(8), now = Date.now(), due = when || now + wait * 1000;
    const { t, old, ...rest } = d;
    box.keep('drafts', `o:${id}`, { to: [], cc: [], bcc: [], files: [], html: '', ...rest, acct: a.id, by: box.me, state: 'waiting', when: due, made: now, mid: `${Mail.ui.token(16)}@${a.mail.split('@')[1]}` });
    // Another window may be the one that is connected, and it learns of this from the file.
    box.save().catch(() => {});
    const back = () => { const o = box.all('drafts', 'o:').find((x) => x.id === id); if (!o || o.state !== 'waiting') return this.layer.toast('It has gone out already'); this.takeBack(o, draft); };
    this.layer.toast(when ? `It goes out on ${Mail.ui.long(when)}` : said || 'Sending', 'Undo', back, when ? 7000 : wait * 1000 - 300);
  }
  takeBack(o, id = null) { this.box.keep('drafts', `o:${o.id}`, null); if (!o.draft) return; const n = id ?? Mail.ui.token(8); this.box.keep('drafts', `d:${n}`, o.draft); this.write(n, o.draft); }
  waiting(o) {
    const { button } = Mail.ui, away = o.by !== this.box.me && o.state === 'waiting', bad = ['unsure', 'refused'].includes(o.state);
    const again = () => { box.close(); const { id, t, tries, not, why, ...d } = o; this.box.keep('drafts', `o:${id}`, { ...d, by: this.box.me, state: 'waiting', when: Date.now() }); };
    const box = this.layer.dialog(o.subject || 'No subject', [h('p', {}, `To ${Mail.everybody(o).join(', ')}`), h('p', {}, o.state === 'unsure' ? `${o.why} Look into Sent at your provider before you send it again.` : o.why || (away ? `It waits for the ${Mail.ui.touch() ? 'device' : 'computer'} where it was written. Mail has to be open there.` : `It goes out on ${Mail.ui.long(o.when)}, if Mail is open on ${Mail.ui.here()} then.`))],
      [o.draft ? button('Back to the drafts', () => { box.close(); this.takeBack(o); }) : button('Throw it away', () => { box.close(); this.box.keep('drafts', `o:${o.id}`, null); }), button(bad || away ? 'Send from here' : 'Send now', again, 'solid', { disabled: o.state === 'going' })]);
  }

  disconnect(id) {
    const { box } = this;
    box.keep('accounts', `a:${id}`, null);
    for (const n of [...box.one.state.rows.keys(), ...box.one.changes.rows.keys()]) if (n.slice(2).split('/')[0] === id) box.set(n, null);
    box.clear(id).catch((e) => box.trouble(e));
    this.shut();
  }
  give(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_') }); this.root.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); }

  // ---- the calendar --------------------------------------------------------------------------------------------------------------------------------------------

  /** The calendar is a program of its own. Here it is beside the mail, over the same file. With `show` it opens at that event. */
  async tab(name, show) {
    const on = name === 'Calendar';
    if (on === !this.cal.hidden) return;
    this.cal.hidden = !on; this.root.classList.toggle('cal', on); this.root.classList.remove('side');
    [...this.tabs.children].forEach((b) => b.setAttribute('aria-selected', String(b.textContent === name)));
    if (!on) { const c = this.calendar; this.calendar = null; await (this.calClosing = c?.close?.()); return; }
    await this.calClosing;
    if (this.cal.hidden || this.calendar) return;
    try {
      this.calendar = await this.shelf.calendar.open(this.cal, {
        show,
        me: this.box.accounts.map((a) => ({ mail: a.mail, name: a.name || '' })),
        send: ({ method, ics, to, subject, text }) => { this.write(null, { to: to.map((p) => (typeof p === 'string' ? [p] : [p.mail, p.name].filter(Boolean))), subject, html: Mail.rich.plain(text || ''), calendar: [method, ics] }); },
      });
    } catch (e) { this.cal.replaceChildren(h('p', { class: 'almail-none' }, e.message)); }
  }

  // ---- fingers ---------------------------------------------------------------------------------------------------------------------------------------------

  /** A row goes aside to the archive or the bin, holding it picks it, and pulling the list down looks for new mail. */
  fingers() {
    const { push } = Mail.ui, down = (way, sign) => (way === 'y' && sign > 0 && this.list.scrollTop <= 0 && this.sync ? this.pull() : null);
    push(this.list, (way, sign, target) => (way === 'x' ? this.aside(target.closest?.('.almail-item')) : down(way, sign)), (target) => {
      const x = this.items.find((i) => i.id === target.closest?.('.almail-item')?.dataset.id);
      if (!x) return false;
      if (!this.picked.delete(x.id)) this.picked.add(x.id);
      this.redraw(); return true;
    });
    push(this.note, down);
  }
  aside(el) {
    const { pic, still, EASE } = Mail.ui, i = this.items.findIndex((y) => y.id === el?.dataset.id), x = this.items[i];
    if (!x || x.out || this.picked.size) return null;
    const v = this.query ? '' : this.view, back = ['trash', 'junk', 'archive'].includes(v), W = el.offsetWidth, under = h('div', { class: 'almail-under' });
    const ways = { 1: x.th && [back ? 'inbox' : 'archive', () => this.archive([x])], '-1': ['trash', () => { if (x.d) this.at = i; this.remove(x.d ? [] : [x]); }] };
    under.style.transform = el.style.transform; el.before(under); el.classList.add('pushed');
    let to = 0;
    const home = () => { under.remove(); el.classList.remove('pushed'); el.style.translate = el.style.visibility = ''; };
    return {
      move: (d) => {
        const s = Math.sign(d) || 1, way = ways[s];
        if (s !== to) { to = s; under.replaceChildren(way ? pic(way[0]) : ''); under.className = `almail-under${s < 0 ? ' almail-tobin' : ''}`; }
        under.classList.toggle('go', !!way && Math.abs(d) > W * 0.3);
        el.style.translate = `${way ? d : d / 6}px 0`;
      },
      end: (d, speed) => {
        const s = Math.sign(d), way = ways[s], go = way && (Math.abs(d) > W * 0.3 || (Math.abs(d) > 40 && speed * s > 0.5)), asks = v === 'trash' && s < 0, from = el.style.translate || '0 0', then = go && !asks ? `${s * W}px 0` : '0 0';
        const done = () => {
          if (go && !asks) { el.style.translate = then; el.style.visibility = 'hidden'; this.gliding = performance.now() + 600; if (still()) under.remove(); else under.animate({ opacity: 0 }, { duration: 140 }).onfinish = () => under.remove(); setTimeout(home, 500); } else home();
          if (go) way[1]();
        };
        if (still()) done(); else el.animate([{ translate: from }, { translate: then }], { duration: 150, easing: EASE }).onfinish = done;
      },
    };
  }
  pull() {
    const { pic, still, EASE } = Mail.ui, el = h('div', { class: 'almail-pull', 'aria-hidden': 'true' }, pic('again')), y = (d) => Math.max(0, Math.min(84, d * 0.5));
    if (this.mid.querySelector('.almail-pull')) return null;
    this.mid.append(el);
    const away = () => { if (still()) el.remove(); else el.animate({ opacity: 0, scale: 0.6 }, { duration: 140, easing: EASE }).onfinish = () => el.remove(); };
    return {
      move: (d) => { el.style.translate = `0 ${y(d)}px`; el.style.opacity = Math.min(1, y(d) / 40); el.firstChild.style.rotate = `${y(d) * 3}deg`; el.classList.toggle('go', y(d) > 56); },
      end: (d) => { if (y(d) <= 56) return away(); el.style.translate = '0 56px'; el.classList.add('on'); this.look().then(away); },
    };
  }
  /** Looks for new mail, and is done when all accounts have looked, or can't. */
  async look() {
    const t = this.box.now(), all = () => [...this.sync?.accounts.values() ?? []];
    this.sync?.now();
    for (let i = 0; i < 50 && !this.over; i++) { await new Promise((r) => { setTimeout(r, i ? 160 : 600); }); if (all().every((a) => a.checked >= t || (a.state !== 'on' && a.state !== 'connecting'))) break; }
    if (!this.over && all().some((a) => ['wait', 'login'].includes(a.state))) this.layer.toast(this.state.textContent);
  }
  /** What is read goes aside for the next one. A mail that is wider than the screen moves itself. */
  sideways(el, wide = () => false) {
    const { push, still, EASE } = Mail.ui;
    push(el, (way) => {
      const body = this.scroll?.firstChild, i = this.items.findIndex((x) => x.id === this.open);
      if (way !== 'x' || !this.slim || !body || i < 0 || wide()) return null;
      const W = this.pane.clientWidth, next = (d) => this.items[i - Math.sign(d)]?.th;
      return {
        move: (d) => { body.style.translate = `${next(d) ? d : d / 6}px 0`; body.style.opacity = next(d) ? 1 - Math.min(0.7, Math.abs(d) / W) : ''; },
        end: (d, speed) => {
          const s = Math.sign(d), go = d && next(d) && (Math.abs(d) > W * 0.35 || (Math.abs(d) > 40 && speed * s > 0.5)), from = { translate: body.style.translate || '0 0', opacity: body.style.opacity || 1 };
          const done = () => { body.style.translate = body.style.opacity = ''; if (!go || this.over) return; this.step(-s); if (!still()) this.scroll?.firstChild?.animate([{ translate: `${-s * 60}px 0`, opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 170, easing: EASE }); };
          if (still()) done(); else body.animate([from, go ? { translate: `${s * W}px 0`, opacity: 0 } : { translate: '0 0', opacity: 1 }], { duration: 130, easing: EASE }).onfinish = done;
        },
      };
    });
  }
  /** For the back button of a phone. Says if there was something to close. */
  back() {
    if (this.writer) this.writer.close();
    else if (this.root.classList.contains('side')) this.root.classList.remove('side');
    else if (!this.cal.hidden) { if (!this.calendar?.back?.()) this.tab('Mail'); }
    else if (this.picked.size) { this.picked.clear(); this.redraw(); }
    else if (this.open && this.single) this.shut();
    else if (this.search.value) { this.search.value = ''; this.search.blur(); this.searched(); }
    else if (this.view !== 'inbox' && !this.root.classList.contains('none')) this.go('inbox');
    else return false;
    return true;
  }

  // ---- keys ------------------------------------------------------------------------------------------------------------------------------------------------------

  key(e) {
    const t = e.target, typing = t.closest?.('input,textarea,select,[contenteditable=true],dialog,.almail-popup,.almail-writer');
    if (this.root.classList.contains('none') || typing || !this.cal.hidden) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key;
    if (mod && !e.altKey && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && k.toLowerCase() === 'p' && !e.shiftKey && !e.altKey) { e.preventDefault(); this.print(); return; }
    if (mod && k.toLowerCase() === 'a' && (this.list.contains(t))) { e.preventDefault(); for (const x of this.items) this.picked.add(x.id); this.redraw(); return; }
    if (mod || e.altKey) return;
    const near = this.pane.querySelector('.almail-panebar .almail-i-move')?.parentElement ?? this.bar;
    if (this.g) { this.g = false; const to = { i: 'inbox', s: 'starred', t: 'sent', d: 'drafts', a: 'archive', c: 'cal' }[k]; if (to) { e.preventDefault(); if (to === 'cal') { if (!this.tabs.hidden) this.tab('Calendar'); } else { this.go(to); this.list.focus(); } return; } }
    const m = this.open ? this.shownMails() : [], last = m.findLast((x) => !this.mine(x.about.f[0]?.[0])) || m.at(-1), inList = t === this.list;
    const run = {
      c: () => this.write(), '/': () => { this.search.focus(); this.search.select(); }, j: () => (this.open ? this.step(1) : this.move(1)), k: () => (this.open ? this.step(-1) : this.move(-1)), o: () => this.items[this.at] && this.enter(this.items[this.at]), u: () => { this.shut(); this.list.focus(); },
      x: () => { const x = this.items[this.at]; if (x) { if (!this.picked.delete(x.id)) this.picked.add(x.id); this.redraw(); } }, e: () => this.archive(), '#': () => this.remove(), Delete: () => this.remove(), '!': () => this.junk(), s: () => { const [x] = this.chosen(); if (x) this.star(x); }, z: () => this.undo(), Z: () => this.redo(),
      r: () => last && this.answer(last, 'reply'), a: () => last && this.answer(last, 'all'), f: () => last && this.answer(m.at(-1), 'forward'), I: () => this.act(this.chosen().flatMap((x) => this.mailsOf(x)).filter((x) => !x.seen), { see: 1 }), U: () => { const l = this.chosen(); this.kept = this.open; this.act(l.map((x) => this.mailsOf(x).at(-1)), { see: 0 }); },
      v: () => this.moveMenu(near), l: () => this.labelMenu(near), g: () => { this.g = true; setTimeout(() => { this.g = false; }, 1200); }, '?': () => Mail.Setup.keys(this),
      Escape: () => { if (this.picked.size) { this.picked.clear(); this.redraw(); } else if (this.open) { this.shut(); this.list.focus(); } },
      ...(inList ? { ArrowDown: () => this.move(1), ArrowUp: () => this.move(-1), Home: () => this.move(-1e9), End: () => this.move(1e9), PageDown: () => this.move(8), PageUp: () => this.move(-8), Enter: () => this.items[this.at] && this.enter(this.items[this.at]), ' ': () => { const x = this.items[this.at]; if (x) { if (!this.picked.delete(x.id)) this.picked.add(x.id); this.redraw(); } } } : {}),
    }[k];
    if (run) { e.preventDefault(); run(); }
  }
};

Mail.open = (element, shelf) => { const app = new Mail.App(element, shelf); return { app, ready: app.ready, save: () => app.save(), get unsaved() { return app.unsaved; }, back: () => app.back(), close: () => app.close() }; };
